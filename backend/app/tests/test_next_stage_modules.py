"""Comprehensive integration tests for all ArogyaMitra Next-Stage modules."""

from types import SimpleNamespace
from unittest.mock import patch

from app.services.food_intelligence_service import FoodIntelligenceService
from app.services.product_service import ProductService
from app.tests.conftest import register_and_get_headers


def test_smart_calorie_summary_and_custom_meal_type(test_client):
    headers = register_and_get_headers(test_client, email="calorie_user@example.com")

    # Configure biometrics & custom goals
    prof = test_client.put(
        "/api/v1/profile",
        headers=headers,
        json={
            "age": 24,
            "gender": "male",
            "height_cm": 175,
            "weight_kg": 72,
            "target_weight_kg": 68,
            "fitness_goal": "fat_loss",
            "daily_calorie_goal": 2100,
            "daily_protein_goal": 130,
        },
    )
    assert prof.status_code == 200, prof.text
    assert prof.json()["data"]["daily_calorie_goal"] == 2100

    # Log a food with a custom meal category ("pre_workout")
    log_resp = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={
            "food_name": "Boiled Eggs",
            "meal_type": "pre_workout",
            "quantity": 2,
            "calories": 156,
            "protein": 12.6,
            "carbohydrates": 1.1,
            "fats": 10.6,
            "fiber": 0.0,
        },
    )
    assert log_resp.status_code == 201, log_resp.text

    summary = test_client.get("/api/v1/nutrition/summary", headers=headers)
    assert summary.status_code == 200, summary.text
    data = summary.json()["data"]
    assert data["goals"]["calories"] == 2100
    assert data["goals"]["protein"] == 130
    assert data["consumed"]["calories"] == 156.0
    assert data["remaining_calories"] == 1944.0
    assert any(m["meal_type"] == "pre_workout" for m in data["meal_wise"])
    assert len(data["weekly_history"]) == 7


def test_food_image_scanner_grounding_and_save_workflow(test_client, monkeypatch):
    headers = register_and_get_headers(test_client, email="scanner_user@example.com")

    # Invalid file type must fail with 400
    bad_upload = test_client.post(
        "/api/v1/nutrition/scan-image",
        headers=headers,
        files={"image": ("notes.txt", b"hello", "text/plain")},
        data={"meal_type": "lunch"},
    )
    assert bad_upload.status_code == 400

    # Mock vision recognition returning items present in foods.json
    def fake_vision(self, image_bytes, mime_type, meal_hint=""):
        return (
            "gemini:gemini-2.5-flash",
            [
                {
                    "food_name": "Boiled Eggs",
                    "estimated_serving": "2 eggs",
                    "portion_multiplier": 2.0,
                },
                {
                    "food_name": "Steamed White Rice",
                    "estimated_serving": "1 bowl",
                    "portion_multiplier": 1.0,
                },
            ],
        )

    monkeypatch.setattr(FoodIntelligenceService, "_identify_foods_via_vision", fake_vision)

    scan_resp = test_client.post(
        "/api/v1/nutrition/scan-image",
        headers=headers,
        files={"image": ("thali.jpg", b"\xff\xd8\xff\xe0fakejpegbytes", "image/jpeg")},
        data={"meal_type": "lunch", "meal_hint": "eggs and rice"},
    )
    assert scan_resp.status_code == 200, scan_resp.text
    scan = scan_resp.json()["data"]
    assert scan["id"] is None  # scan history is NOT persisted until confirmed
    assert scan["is_estimate"] is True
    assert len(scan["detected_items"]) == 2
    assert scan["detected_items"][0]["confidence"] == "high"
    assert "estimation_warning" in scan["detected_items"][0]
    assert scan["total_calories"] > 0
    assert 1 <= scan["nutrition_score"] <= 100
    assert scan["saved_to_logs"] is False
    assert test_client.get("/api/v1/nutrition/scan-history", headers=headers).json()["data"] == []

    # Edit quantities and confirm -> persists scan history AND food_logs
    edited_items = scan["detected_items"]
    edited_items[0]["portion_multiplier"] = 3.0
    save_resp = test_client.post(
        "/api/v1/nutrition/scan-confirm",
        headers=headers,
        json={
            "meal_type": "lunch",
            "image_filename": scan["image_filename"],
            "vision_provider": scan["vision_provider"],
            "items": edited_items,
        },
    )
    assert save_resp.status_code == 201, save_resp.text
    assert save_resp.json()["data"]["analysis"]["saved_to_logs"] is True
    assert len(save_resp.json()["data"]["saved_food_log_ids"]) == 2

    # Verify history and saved food logs persist
    hist_resp = test_client.get("/api/v1/nutrition/scan-history", headers=headers)
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()["data"]) == 1

    logs_resp = test_client.get("/api/v1/nutrition/logs", headers=headers)
    assert logs_resp.status_code == 200
    assert len(logs_resp.json()["data"]) == 2


def test_food_scanner_missing_credentials_returns_503(test_client, monkeypatch):
    headers = register_and_get_headers(test_client, email="missing_vision@example.com")
    from app.services import food_intelligence_service as fis

    monkeypatch.setattr(
        fis,
        "get_settings",
        lambda: SimpleNamespace(
            GEMINI_API_KEY="",
            GROQ_VISION_MODEL="",
            GROQ_API_KEY="",
            GROQ_MODEL="openai/gpt-oss-120b",
            GROQ_WHISPER_MODEL="whisper-large-v3-turbo",
            GROQ_BASE_URL="https://api.groq.com/openai/v1",
            GROQ_TIMEOUT_SECONDS=45.0,
            MAX_UPLOAD_IMAGE_BYTES=5242880,
        ),
    )
    resp = test_client.post(
        "/api/v1/nutrition/scan-image",
        headers=headers,
        files={"image": ("meal.jpg", b"\xff\xd8\xff\xe0jpegbytes", "image/jpeg")},
        data={"meal_type": "lunch"},
    )
    assert resp.status_code == 503
    assert "not configured" in resp.json()["message"].lower()


def test_voice_food_parse_transcribe_and_confirm(test_client, monkeypatch):
    headers = register_and_get_headers(test_client, email="voice_user@example.com")

    # Test exact breakfast idli/sambar parsing WITHOUT auto-saving
    parse_resp = test_client.post(
        "/api/v1/nutrition/voice-parse",
        headers=headers,
        json={"transcript": "I ate two idlis and one cup of sambar for breakfast."},
    )
    assert parse_resp.status_code == 200, parse_resp.text
    parsed = parse_resp.json()["data"]
    assert parsed["detected_meal_type"] == "breakfast"
    assert len(parsed["parsed_items"]) == 2
    assert any("idli" in i["matched_name"].lower() for i in parsed["parsed_items"])
    assert any("sambar" in i["matched_name"].lower() for i in parsed["parsed_items"])
    # Nothing saved to food_logs before confirmation
    assert test_client.get("/api/v1/nutrition/logs", headers=headers).json()["data"] == []

    confirm_resp = test_client.post(
        "/api/v1/nutrition/voice-confirm",
        headers=headers,
        json={
            "voice_log_id": parsed["id"],
            "meal_type": parsed["detected_meal_type"],
            "items": parsed["parsed_items"],
        },
    )
    assert confirm_resp.status_code == 201, confirm_resp.text
    assert len(confirm_resp.json()["data"]["saved_food_log_ids"]) == 2
    assert len(test_client.get("/api/v1/nutrition/logs", headers=headers).json()["data"]) == 2

    # Also test audio transcription endpoint & empty upload validation
    bad_audio = test_client.post(
        "/api/v1/nutrition/voice-transcribe",
        headers=headers,
        files={"audio": ("empty.webm", b"", "audio/webm")},
        data={"meal_type": "snack"},
    )
    assert bad_audio.status_code == 400

    monkeypatch.setattr(
        FoodIntelligenceService,
        "transcribe_audio_with_groq",
        lambda self, audio_bytes, filename="v.webm": "1 Apple",
    )
    audio_resp = test_client.post(
        "/api/v1/nutrition/voice-transcribe",
        headers=headers,
        files={"audio": ("meal.webm", b"RIFFfakeaudio", "audio/webm")},
        data={"meal_type": "snack"},
    )
    assert audio_resp.status_code == 200, audio_resp.text
    assert audio_resp.json()["data"]["raw_transcript"] == "1 Apple"


def test_ai_mentor_voice_transcribe_incomplete_and_timeout(test_client, monkeypatch):
    headers = register_and_get_headers(test_client, email="mentor_voice@example.com")

    # Unauthorized request must be rejected
    unauth = test_client.post(
        "/api/v1/ai/chat/transcribe",
        files={"audio": ("q.webm", b"fakeaudio", "audio/webm")},
    )
    assert unauth.status_code == 401

    # Invalid empty audio must return 400
    empty_audio = test_client.post(
        "/api/v1/ai/chat/transcribe",
        headers=headers,
        files={"audio": ("q.webm", b"", "audio/webm")},
    )
    assert empty_audio.status_code == 400

    monkeypatch.setattr(
        FoodIntelligenceService,
        "transcribe_audio_with_groq",
        lambda self, audio_bytes, filename="chat_voice.webm": "How much protein do I need daily?",
    )
    trans_resp = test_client.post(
        "/api/v1/ai/chat/transcribe",
        headers=headers,
        files={"audio": ("q.webm", b"RIFFaudio", "audio/webm")},
    )
    assert trans_resp.status_code == 200, trans_resp.text
    assert trans_resp.json()["data"]["transcript"] == "How much protein do I need daily?"

    # Simulate truncated response reaching max_completion_tokens on continuation too -> is_incomplete=True
    from app.services.groq_service import GroqServiceError
    from app.main import app
    from app.services.groq_service import get_groq_service

    class TruncatingGroq:
        def generate_text_with_meta(self, **_kwargs):
            return {
                "content": "Start with 1.6g/kg daily protein across four meals",
                "finish_reason": "length",
                "is_incomplete": True,
            }

    orig_override = app.dependency_overrides[get_groq_service]
    app.dependency_overrides[get_groq_service] = lambda: TruncatingGroq()
    try:
        inc_resp = test_client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Give me a protein guide", "include_rag": False},
        )
        assert inc_resp.status_code == 200, inc_resp.text
        assert inc_resp.json()["data"]["is_incomplete"] is True

        class TimeoutGroq:
            def generate_text_with_meta(self, **_kwargs):
                raise GroqServiceError(
                    message="AI service timed out. Please try again.",
                    status_code=504,
                    errors={"ai": "Request timed out"},
                )

        app.dependency_overrides[get_groq_service] = lambda: TimeoutGroq()
        to_resp = test_client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Trigger timeout", "include_rag": False},
        )
        assert to_resp.status_code == 504
    finally:
        app.dependency_overrides[get_groq_service] = orig_override


def test_barcode_lookup_openfoodfacts_manual_and_compare(test_client):
    headers = register_and_get_headers(test_client, email="barcode_user@example.com")

    # Search seeded Indian packaged products
    search_resp = test_client.get("/api/v1/products/search?q=", headers=headers)
    assert search_resp.status_code == 200, search_resp.text
    seeded = search_resp.json()["data"]
    assert len(seeded) >= 5

    # Direct barcode hit from seeded catalog
    first_barcode = seeded[0]["barcode"]
    hit_resp = test_client.get(f"/api/v1/products/barcode/{first_barcode}", headers=headers)
    assert hit_resp.status_code == 200, hit_resp.text
    assert hit_resp.json()["data"]["found"] is True
    assert hit_resp.json()["data"]["product"]["barcode"] == first_barcode

    # Mocked Open Food Facts lookup -> persists into local packaged_products cache
    mock_off_response = SimpleNamespace(
        status_code=200,
        json=lambda: {
            "status": 1,
            "product": {
                "product_name": "Amul Protein Buttermilk",
                "brands": "Amul",
                "serving_size": "200ml",
                "ingredients_text": "Milk solids, water, spices",
                "allergens_tags": ["en:milk"],
                "nutriments": {
                    "energy-kcal_100g": 54,
                    "proteins_100g": 7.5,
                    "carbohydrates_100g": 3.5,
                    "fat_100g": 1.0,
                    "saturated-fat_100g": 0.6,
                    "sugars_100g": 2.8,
                    "fiber_100g": 0.2,
                    "sodium_100g": 0.09,
                },
            },
        },
    )
    with patch("app.services.product_service.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.get.return_value = mock_off_response
        off_resp = test_client.get("/api/v1/products/barcode/8901262999999", headers=headers)
    assert off_resp.status_code == 200, off_resp.text
    assert off_resp.json()["data"]["found"] is True
    assert off_resp.json()["data"]["product"]["product_name"] == "Amul Protein Buttermilk"

    # Missing product returns found=False cleanly
    mock_missing = SimpleNamespace(status_code=200, json=lambda: {"status": 0})
    with patch("app.services.product_service.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.get.return_value = mock_missing
        miss_resp = test_client.get("/api/v1/products/barcode/0000000000001", headers=headers)
    assert miss_resp.status_code == 200
    assert miss_resp.json()["data"]["found"] is False

    # Manual entry & comparison
    manual_resp = test_client.post(
        "/api/v1/products",
        headers=headers,
        json={
            "barcode": "8900001122334",
            "product_name": "High Fiber Millet Biscuits",
            "brand": "Local Co",
            "serving_size": "30g",
            "calories_100g": 410,
            "protein_100g": 11.0,
            "fiber_100g": 8.0,
            "sugar_100g": 4.0,
            "saturated_fat_100g": 1.4,
            "sodium_mg_100g": 110,
            "allergens": ["gluten"],
        },
    )
    assert manual_resp.status_code == 201, manual_resp.text
    manual_id = manual_resp.json()["data"]["id"]

    cmp_resp = test_client.post(
        "/api/v1/products/compare",
        headers=headers,
        json={"product_ids": [seeded[0]["id"], manual_id]},
    )
    assert cmp_resp.status_code == 201, cmp_resp.text
    cmp_data = cmp_resp.json()["data"]
    assert cmp_data["summary"]["winner_product_id"] in (seeded[0]["id"], manual_id)
    assert len(cmp_data["products"]) == 2


def test_weekly_diet_with_grocery_list_and_dining_out_assistant(test_client):
    headers = register_and_get_headers(test_client, email="diet_dining@example.com")

    weekly_resp = test_client.post(
        "/api/v1/diet-plans/generate",
        headers=headers,
        json={
            "fitness_goal": "fat_loss",
            "daily_budget": 200,
            "dietary_preference": "vegetarian",
            "number_of_meals": 3,
            "plan_period": "weekly",
            "hostel_friendly": True,
            "portion_scale": 1.0,
        },
    )
    assert weekly_resp.status_code == 201, weekly_resp.text
    plan_json = weekly_resp.json()["data"]["plan_json"]
    assert plan_json["plan_period"] == "weekly"
    assert len(plan_json["grocery_list"]) >= 1
    assert len(plan_json["grocery_items"]) == len(plan_json["grocery_list"])
    assert isinstance(plan_json["weekly_plan"], list)
    assert plan_json["weekly_estimated_cost"] > 0
    assert abs(
        sum(g["estimated_cost_inr"] for g in plan_json["grocery_items"])
        - plan_json["weekly_estimated_cost"]
    ) < 0.05

    # Reject negative portion_scale cleanly
    bad_portion = test_client.post(
        "/api/v1/diet-plans/generate",
        headers=headers,
        json={"fitness_goal": "fat_loss", "daily_budget": 200, "portion_scale": -1.0},
    )
    assert bad_portion.status_code == 422

    search_dining = test_client.get("/api/v1/dining/search?q=chicken", headers=headers)
    assert search_dining.status_code == 200, search_dining.text

    rec_dining = test_client.post(
        "/api/v1/dining/recommend",
        headers=headers,
        json={
            "meal_name": "Paneer Tikka",
            "restaurant_type": "North Indian Dhaba",
        },
    )
    assert rec_dining.status_code == 200, rec_dining.text
    assert rec_dining.json()["data"]["is_estimate"] is True


def test_wellness_water_steps_sleep_measurements_coach_streaks_and_reminders(test_client):
    headers = register_and_get_headers(test_client, email="wellness_user@example.com")

    # Hydration logs + goal update + delete
    w1 = test_client.post("/api/v1/wellness/water", headers=headers, json={"amount_ml": 500})
    assert w1.status_code == 201, w1.text
    w2 = test_client.post("/api/v1/wellness/water", headers=headers, json={"amount_ml": 300})
    assert w2.status_code == 201
    wg = test_client.put("/api/v1/wellness/water/goal", headers=headers, json={"goal_ml": 3000})
    assert wg.status_code == 200

    water_sum = test_client.get("/api/v1/wellness/water", headers=headers)
    assert water_sum.status_code == 200
    assert water_sum.json()["data"]["today_ml"] == 800
    assert water_sum.json()["data"]["goal_ml"] == 3000

    del_w = test_client.delete(f"/api/v1/wellness/water/{w2.json()['data']['id']}", headers=headers)
    assert del_w.status_code == 200

    # Steps (manual & wearable_sync) and sleep
    st1 = test_client.post(
        "/api/v1/wellness/steps",
        headers=headers,
        json={"steps": 6500, "source": "manual"},
    )
    assert st1.status_code == 201
    st2 = test_client.post(
        "/api/v1/wellness/steps",
        headers=headers,
        json={"steps": 2200, "source": "wearable_sync", "device_name": "NoiseFit"},
    )
    assert st2.status_code == 201
    steps_sum = test_client.get("/api/v1/wellness/steps", headers=headers)
    assert steps_sum.json()["data"]["today_steps"] == 8700

    sl = test_client.post(
        "/api/v1/wellness/sleep",
        headers=headers,
        json={"duration_hours": 7.5, "quality_rating": 4, "source": "manual"},
    )
    assert sl.status_code == 201
    sleep_sum = test_client.get("/api/v1/wellness/sleep", headers=headers)
    assert sleep_sum.json()["data"]["latest_sleep_hours"] == 7.5

    # Body measurements
    meas = test_client.post(
        "/api/v1/wellness/measurements",
        headers=headers,
        json={"waist_cm": 81.5, "chest_cm": 98.0, "notes": "Morning fasted"},
    )
    assert meas.status_code == 201
    meas_list = test_client.get("/api/v1/wellness/measurements", headers=headers)
    assert len(meas_list.json()["data"]) == 1
    assert meas_list.json()["data"][0]["waist_cm"] == 81.5

    # Coach generation & history
    c1 = test_client.post(
        "/api/v1/coach/generate",
        headers=headers,
        json={"energy_mode": "low_energy", "recommendation_type": "daily"},
    )
    assert c1.status_code == 201, c1.text
    c_hist = test_client.get("/api/v1/coach/history", headers=headers)
    assert len(c_hist.json()["data"]) == 1

    # Streaks & Achievements (log a completed workout -> unlocks 'first_workout')
    sa = test_client.get("/api/v1/coach/streaks-achievements", headers=headers)
    assert sa.status_code == 200
    assert sa.json()["data"]["streaks"]["current_logging_streak"] >= 1
    assert any(b["badge_code"] == "first_workout" for b in sa.json()["data"]["achievements"]) is False

    w_gen = test_client.post(
        "/api/v1/workouts/generate",
        headers=headers,
        json={
            "fitness_goal": "fat_loss",
            "experience_level": "beginner",
            "days_per_week": 3,
            "available_equipment": ["bodyweight"],
            "duration_minutes": 40,
        },
    )
    assert w_gen.status_code == 201, w_gen.text
    w_id = w_gen.json()["data"]["id"]
    from datetime import date
    comp = test_client.post(
        f"/api/v1/workouts/{w_id}/complete",
        headers=headers,
        json={"scheduled_date": date.today().isoformat(), "completed": True, "duration_minutes": 40},
    )
    assert comp.status_code == 201, comp.text
    sa2 = test_client.get("/api/v1/coach/streaks-achievements", headers=headers)
    assert any(b["badge_code"] == "first_workout" for b in sa2.json()["data"]["achievements"])
    assert sa2.json()["data"]["streaks"]["current_workout_streak"] >= 1

    # Upgraded Dashboard telemetry
    dash = test_client.get("/api/v1/progress/dashboard", headers=headers)
    assert dash.status_code == 200
    d = dash.json()["data"]
    assert d["water_today"]["today_ml"] == 500
    assert d["steps_today"]["today_steps"] == 8700
    assert d["sleep_latest"]["latest_sleep_hours"] == 7.5
    assert "streaks" in d

    # Smart reminders + 30-min deduplication
    rem_list = test_client.get("/api/v1/reminders", headers=headers)
    assert len(rem_list.json()["data"]) == 6
    rem_upd = test_client.put(
        "/api/v1/reminders",
        headers=headers,
        json={
            "reminder_type": "water",
            "enabled": True,
            "reminder_time": "10:00",
            "timezone": "Asia/Kolkata",
            "label": "Drink 250ml water",
        },
    )
    assert rem_upd.status_code == 200
    assert rem_upd.json()["data"]["enabled"] is True

    n1 = test_client.post(
        "/api/v1/reminders/log",
        headers=headers,
        json={
            "reminder_type": "water",
            "title": "Hydration Alert",
            "body": "Drink 250ml now",
            "status": "sent",
        },
    )
    assert n1.status_code == 201
    assert n1.json()["data"]["status"] == "sent"

    n2 = test_client.post(
        "/api/v1/reminders/log",
        headers=headers,
        json={
            "reminder_type": "water",
            "title": "Hydration Alert",
            "body": "Drink 250ml now",
            "status": "sent",
        },
    )
    assert n2.status_code == 201
    assert n2.json()["data"]["status"] == "deduplicated"


def test_cross_user_isolation_on_next_stage_modules(test_client, monkeypatch):
    headers_a = register_and_get_headers(test_client, email="iso_user_a@example.com")
    headers_b = register_and_get_headers(test_client, email="iso_user_b@example.com")

    monkeypatch.setattr(
        FoodIntelligenceService,
        "_identify_foods_via_vision",
        lambda self, image_bytes, mime_type, meal_hint="": (
            "gemini:gemini-2.5-flash",
            [{"food_name": "Banana", "estimated_serving": "1", "portion_multiplier": 1.0}],
        ),
    )

    scan_a = test_client.post(
        "/api/v1/nutrition/scan-confirm",
        headers=headers_a,
        json={
            "meal_type": "snack",
            "image_filename": "meal.jpg",
            "vision_provider": "gemini:gemini-2.5-flash",
            "items": [{"food_name": "Banana", "estimated_serving": "1", "portion_multiplier": 1.0}],
        },
    )
    assert scan_a.status_code == 201, scan_a.text
    scan_id_a = scan_a.json()["data"]["analysis"]["id"]

    # User B cannot see or save User A's scan
    b_hist = test_client.get("/api/v1/nutrition/scan-history", headers=headers_b)
    assert b_hist.json()["data"] == []

    b_save = test_client.post(
        f"/api/v1/nutrition/scan-history/{scan_id_a}/save",
        headers=headers_b,
        json={"meal_type": "snack", "items": scan_a.json()["data"]["analysis"]["detected_items"]},
    )
    assert b_save.status_code == 404

    # User A water log cannot be deleted by User B
    water_a = test_client.post("/api/v1/wellness/water", headers=headers_a, json={"amount_ml": 250})
    water_id_a = water_a.json()["data"]["id"]
    b_del = test_client.delete(f"/api/v1/wellness/water/{water_id_a}", headers=headers_b)
    assert b_del.status_code == 404

    # User B cannot see User A's measurements, coach history, or reminder history
    test_client.post(
        "/api/v1/wellness/measurements",
        headers=headers_a,
        json={"waist_cm": 80.0},
    )
    assert test_client.get("/api/v1/wellness/measurements", headers=headers_b).json()["data"] == []
    test_client.post(
        "/api/v1/coach/generate",
        headers=headers_a,
        json={"energy_mode": "normal", "recommendation_type": "daily"},
    )
    assert test_client.get("/api/v1/coach/history", headers=headers_b).json()["data"] == []


def test_universal_voice_command_workout_followups_and_routing(test_client, monkeypatch):
    headers = register_and_get_headers(test_client, email="voice_assistant@example.com")

    # Requires authentication
    assert test_client.post("/api/v1/ai/voice-command", json={"transcript": "open dashboard"}).status_code == 401

    # Set profile fitness_goal = weight_loss
    test_client.put(
        "/api/v1/profile",
        headers=headers,
        json={"fitness_goal": "weight_loss", "workout_experience": "beginner", "daily_food_budget": 180},
    )

    # Provide a dynamic MockGroq generator returning N days as requested
    from app.main import app
    from app.services.groq_service import get_groq_service, GroqServiceError
    from app.tests.conftest import MockGroqService

    class DynamicMockGroq(MockGroqService):
        def generate_json(self, system_prompt, user_prompt, temperature=0.3, max_tokens=2400):
            if "weekly_schedule" in (system_prompt + user_prompt).lower():
                import re
                m = re.search(r"EXACTLY\s+(\d+)\s+workout day", user_prompt)
                n_days = int(m.group(1)) if m else 3
                return {
                    "title": f"{n_days}-Day Weight Loss Plan",
                    "coaching_tips": ["Warm up well."],
                    "weekly_schedule": [
                        {
                            "day": f"Day {i}",
                            "workout_title": f"Session {i}",
                            "focus": "Weight Loss",
                            "warmup": "5 min walk",
                            "cooldown": "5 min stretch",
                            "exercises": [
                                {
                                    "exercise_name": "Bodyweight Squat",
                                    "sets": 3,
                                    "repetitions": "12-15",
                                    "rest_duration": "60 seconds",
                                    "exercise_instructions": "Keep chest upright.",
                                    "muscle_group": "Legs",
                                    "difficulty": "intermediate",
                                }
                            ],
                        }
                        for i in range(1, n_days + 1)
                    ],
                }
            return super().generate_json(system_prompt, user_prompt, temperature, max_tokens)

    orig_groq = app.dependency_overrides[get_groq_service]
    app.dependency_overrides[get_groq_service] = lambda: DynamicMockGroq()
    try:
        # 1. Exact user natural-language workout request
        exact_prompt = (
            "I want a perfect workout plan so create a workout plan for 6 days "
            "with a duration of 40 minutes and the experience level is intermediate."
        )
        r1 = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": exact_prompt},
        )
        assert r1.status_code == 200, r1.text
        d1 = r1.json()["data"]
        assert d1["intent"] == "create_workout_plan"
        assert d1["parameters"]["days"] == 6
        assert d1["parameters"]["duration_minutes"] == 40
        assert d1["parameters"]["experience_level"] == "intermediate"
        assert d1["parameters"]["goal"] == "weight_loss"
        assert d1["result_type"] == "workout_plan"
        assert len(d1["result_data"]["plan_json"]["weekly_schedule"]) == 6
        assert d1["result_data"]["is_saved"] is False
        # Not saved to workouts DB before confirmation
        assert test_client.get("/api/v1/workouts", headers=headers).json()["data"] == []

        # Save preview explicitly
        save_w = test_client.post(
            "/api/v1/workouts/save",
            headers=headers,
            json={
                "title": d1["result_data"]["title"],
                "goal": d1["result_data"]["goal"],
                "experience_level": d1["result_data"]["experience_level"],
                "plan_json": d1["result_data"]["plan_json"],
            },
        )
        assert save_w.status_code == 201, save_w.text
        assert len(test_client.get("/api/v1/workouts", headers=headers).json()["data"]) == 1

        # 2. Conversational follow-ups preserving duration=40 & goal=weight_loss
        r2 = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Make it 5 days instead.", "conversation_context": d1["conversation_context"]},
        )
        assert r2.status_code == 200
        d2 = r2.json()["data"]
        assert d2["intent"] == "create_workout_plan"
        assert d2["parameters"]["days"] == 5
        assert d2["parameters"]["duration_minutes"] == 40
        assert d2["parameters"]["experience_level"] == "intermediate"
        assert len(d2["result_data"]["plan_json"]["weekly_schedule"]) == 5

        r3 = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Make it beginner friendly.", "conversation_context": d2["conversation_context"]},
        )
        assert r3.status_code == 200
        d3 = r3.json()["data"]
        assert d3["parameters"]["days"] == 5
        assert d3["parameters"]["experience_level"] == "beginner"

        # 3. Diet plan weekly + hostel-friendly + save confirmation
        diet_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Make a weekly diet plan under 1500 rupees for my hostel."},
        )
        assert diet_r.status_code == 200, diet_r.text
        dd = diet_r.json()["data"]
        assert dd["intent"] == "create_diet_plan"
        assert dd["parameters"]["plan_period"] == "weekly"
        assert dd["parameters"]["hostel_friendly"] is True
        assert dd["result_type"] == "diet_plan"
        assert test_client.get("/api/v1/diet-plans", headers=headers).json()["data"] == []

        save_d = test_client.post(
            "/api/v1/diet-plans/save",
            headers=headers,
            json={
                "title": dd["result_data"]["title"],
                "budget": dd["result_data"]["budget"],
                "plan_json": dd["result_data"]["plan_json"],
            },
        )
        assert save_d.status_code == 201, save_d.text
        assert len(test_client.get("/api/v1/diet-plans", headers=headers).json()["data"]) == 1

        # 4. Food logging, water, progress, calories, sleep, steps, coach, AI mentor
        food_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Log two idlis and one cup of sambar for breakfast."},
        )
        assert food_r.json()["data"]["intent"] == "log_food"
        assert food_r.json()["data"]["requires_confirmation"] is True
        assert food_r.json()["data"]["result_data"]["detected_meal_type"] == "breakfast"

        water_q = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "How much water have I consumed today?"},
        )
        assert water_q.json()["data"]["intent"] == "show_water"

        water_log = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Log 500 ml water"},
        )
        assert water_log.json()["data"]["intent"] == "log_water"
        assert water_log.json()["data"]["requires_confirmation"] is True
        assert water_log.json()["data"]["parameters"]["amount_ml"] == 500

        prog_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Show my workout progress."},
        )
        assert prog_r.json()["data"]["intent"] == "show_progress"

        cal_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Tell me how many calories I burned today."},
        )
        assert cal_r.json()["data"]["intent"] == "show_calories"

        sleep_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Show my sleep data"},
        )
        assert sleep_r.json()["data"]["intent"] == "show_sleep_data"

        steps_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Show my steps today"},
        )
        assert steps_r.json()["data"]["intent"] == "show_steps"

        # 5. Missing/invalid parameters & unrelated command
        neg_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Create a workout plan for -3 days"},
        )
        assert neg_r.json()["data"]["status"] == "clarification_needed"

        unsup_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Order a pizza with extra cheese"},
        )
        assert unsup_r.json()["data"]["intent"] == "unsupported"
        assert unsup_r.json()["data"]["status"] == "unsupported"

        # 6. Whisper upstream API error returns 502 cleanly
        monkeypatch.setattr(
            FoodIntelligenceService,
            "transcribe_audio_with_groq",
            lambda self, audio_bytes, filename="v.webm": (_ for _ in ()).throw(
                GroqServiceError("Voice transcription failed.", status_code=502, errors={"voice": "502"})
            ),
        )
        wh_err = test_client.post(
            "/api/v1/ai/chat/transcribe",
            headers=headers,
            files={"audio": ("bad.webm", b"bytes", "audio/webm")},
        )
        assert wh_err.status_code == 502

        # 7. Groq AI NLU failure falls back cleanly for read-only progress query
        class FailingNLUGroq(MockGroqService):
            def generate_json(self, *args, **kwargs):
                raise GroqServiceError("Timeout", status_code=504, errors={"ai": "timeout"})

        app.dependency_overrides[get_groq_service] = lambda: FailingNLUGroq()
        fb_r = test_client.post(
            "/api/v1/ai/voice-command",
            headers=headers,
            json={"transcript": "Show my workout progress."},
        )
        assert fb_r.status_code == 200
        assert fb_r.json()["data"]["intent"] == "show_progress"
    finally:
        app.dependency_overrides[get_groq_service] = orig_groq



def test_portion_math_and_voice_quantity_accuracy(test_client):
    headers = register_and_get_headers(test_client, email="portion_user@example.com")

    # Search Apple by name and Hindi alias 'seb'
    search_resp = test_client.get("/api/v1/nutrition/search?q=Apple", headers=headers)
    assert search_resp.status_code == 200
    foods = search_resp.json()["data"]
    apple = next(f for f in foods if f["name"].lower().startswith("apple"))
    assert apple["image_url"] == "/images/foods/apple.webp"
    assert apple["serving_grams"] == 182.0

    # Alias search ('seb' -> Apple, 'kela' -> Banana)
    seb_resp = test_client.get("/api/v1/nutrition/search?q=seb", headers=headers)
    assert seb_resp.status_code == 200
    assert any("Apple" in f["name"] for f in seb_resp.json()["data"])

    kela_resp = test_client.get("/api/v1/nutrition/search?q=kela", headers=headers)
    assert kela_resp.status_code == 200
    assert any("Banana" in f["name"] for f in kela_resp.json()["data"])

    # Log 1 apple, 2 apples, 0.5 apple and confirm exact weights & calories
    log1 = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": apple["id"], "quantity": 1, "unit": "piece", "meal_type": "snack"},
    )
    assert log1.status_code == 201, log1.text
    d1 = log1.json()["data"]
    assert d1["servings_count"] == 1.0
    assert d1["estimated_grams"] == 182.0
    assert d1["calories"] == apple["calories"]

    log2 = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": apple["id"], "quantity": 2, "unit": "piece", "meal_type": "breakfast"},
    )
    assert log2.status_code == 201, log2.text
    d2 = log2.json()["data"]
    assert d2["servings_count"] == 2.0
    assert d2["estimated_grams"] == 364.0
    assert abs(d2["calories"] - round(apple["calories"] * 2, 1)) <= 0.2

    log_half = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": apple["id"], "quantity": 0.5, "unit": "piece", "meal_type": "snack"},
    )
    assert log_half.status_code == 201
    dh = log_half.json()["data"]
    assert dh["estimated_grams"] == 91.0
    assert abs(dh["calories"] - round(apple["calories"] * 0.5, 1)) <= 0.2

    # Test gram/ml unit logging: 150 g chicken & 200 ml milk
    chicken_res = test_client.get("/api/v1/nutrition/search?q=Chicken+Breast", headers=headers)
    chicken = chicken_res.json()["data"][0]
    log_chk = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": chicken["id"], "quantity": 150, "unit": "g", "meal_type": "lunch"},
    )
    assert log_chk.status_code == 201
    assert log_chk.json()["data"]["estimated_grams"] == 150.0

    milk_res = test_client.get("/api/v1/nutrition/search?q=Milk", headers=headers)
    milk = milk_res.json()["data"][0]
    log_milk = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": milk["id"], "quantity": 200, "unit": "ml", "meal_type": "breakfast"},
    )
    assert log_milk.status_code == 201
    assert log_milk.json()["data"]["estimated_grams"] == 200.0

    # Voice parse exact quantity test (ensuring no 2.35 bug!)
    voice_res = test_client.post(
        "/api/v1/nutrition/voice-parse",
        headers=headers,
        json={"transcript": "I ate two apples and one banana for breakfast.", "meal_type": "breakfast"},
    )
    assert voice_res.status_code == 200, voice_res.text
    parsed_items = voice_res.json()["data"]["parsed_items"]
    apple_item = next(i for i in parsed_items if "apple" in i["matched_name"].lower())
    banana_item = next(i for i in parsed_items if "banana" in i["matched_name"].lower())
    assert apple_item["quantity"] == 2
    assert apple_item["estimated_grams"] == 364.0
    assert banana_item["quantity"] == 1


def test_food_pagination_duplicate_conflict_and_seed_idempotency(test_client):
    from app.database.database import get_db
    from app.main import app

    headers = register_and_get_headers(test_client, email="catalog_user@example.com")

    page1 = test_client.get("/api/v1/nutrition/search?limit=15&offset=0", headers=headers)
    assert page1.status_code == 200
    body1 = page1.json()
    assert len(body1["data"]) == 15
    assert body1["meta"]["total"] >= 200

    page2 = test_client.get("/api/v1/nutrition/search?limit=15&offset=15", headers=headers)
    assert page2.status_code == 200
    assert page2.json()["data"][0]["id"] != body1["data"][0]["id"]

    # Create custom food and verify duplicate check returns HTTP 409
    custom_payload = {
        "name": "Grandma Ragi Ladoo",
        "category": "Snacks",
        "serving_size": "1 piece (40g)",
        "calories": 145,
        "protein": 3.2,
        "carbohydrates": 22.0,
        "fats": 4.8,
        "fiber": 2.4,
        "approximate_cost": 12.0,
    }
    c1 = test_client.post("/api/v1/nutrition/foods", headers=headers, json=custom_payload)
    assert c1.status_code == 201, c1.text
    custom_id = c1.json()["data"]["id"]

    c_dup = test_client.post("/api/v1/nutrition/foods", headers=headers, json=custom_payload)
    assert c_dup.status_code == 409

    # Log custom food and verify seed_reference_data preserves custom food & log
    log_resp = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers,
        json={"food_item_id": custom_id, "quantity": 2, "unit": "piece", "meal_type": "snack"},
    )
    assert log_resp.status_code == 201

    from app.database.seed import seed_reference_data

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        seed_reference_data(db)
    finally:
        db_gen.close()

    check_custom = test_client.get("/api/v1/nutrition/search?q=Grandma+Ragi+Ladoo", headers=headers)
    assert any(f["id"] == custom_id for f in check_custom.json()["data"])
    check_logs = test_client.get("/api/v1/nutrition/logs", headers=headers)
    assert any(l["food_item_id"] == custom_id for l in check_logs.json()["data"])


def test_exercise_catalog_and_categories_endpoints(test_client):
    headers = register_and_get_headers(test_client, email="exercise_cat_user@example.com")

    cat_res = test_client.get("/api/v1/exercise/categories", headers=headers)
    assert cat_res.status_code == 200, cat_res.text
    categories = [c.lower() for c in cat_res.json()["data"]["categories"]]
    assert len(categories) >= 18
    assert "chest" in categories and "legs" in categories and "core" in categories

    list_res = test_client.get("/api/v1/exercise/catalog?limit=20&offset=0", headers=headers)
    assert list_res.status_code == 200
    data = list_res.json()
    assert data["meta"]["total"] >= 35
    assert any(item["image_url"] and item["image_url"].endswith(".webp") for item in data["data"])
    assert not any(item["image_url"] and item["image_url"].endswith(".svg") for item in data["data"])

    search_res = test_client.get("/api/v1/exercise/catalog?q=Squat", headers=headers)
    assert search_res.status_code == 200
    assert any("squat" in item["name"].lower() for item in search_res.json()["data"])


def test_barcode_lookup_suggestions_and_openfoodfacts_image_url(test_client):
    headers = register_and_get_headers(test_client, email="barcode_v2_user@example.com")

    # Mock Open Food Facts miss -> returns search_suggestions safely
    mock_missing = SimpleNamespace(status_code=200, json=lambda: {"status": 0})
    with patch("app.services.product_service.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.get.return_value = mock_missing
        miss_resp = test_client.get("/api/v1/products/barcode/9999999999999", headers=headers)
    assert miss_resp.status_code == 200
    miss_data = miss_resp.json()["data"]
    assert miss_data["found"] is False
    assert isinstance(miss_data["search_suggestions"], list)
    assert len(miss_data["search_suggestions"]) >= 1

    # Mock Open Food Facts v2 hit -> persists image_url cleanly
    mock_hit = SimpleNamespace(
        status_code=200,
        json=lambda: {
            "status": 1,
            "product": {
                "product_name": "High Protein Almond Drink",
                "brands": "PureFit",
                "serving_size": "250 ml",
                "image_front_url": "https://images.openfoodfacts.org/example.jpg",
                "nutriments": {
                    "energy-kcal_100g": 45,
                    "proteins_100g": 3.5,
                    "carbohydrates_100g": 1.2,
                    "fat_100g": 2.8,
                    "sugars_100g": 0.4,
                },
            },
        },
    )
    with patch("app.services.product_service.httpx.Client") as mock_client_cls:
        mock_client_cls.return_value.__enter__.return_value.get.return_value = mock_hit
        hit_resp = test_client.get("/api/v1/products/barcode/8901234500001", headers=headers)
    assert hit_resp.status_code == 200
    prod = hit_resp.json()["data"]["product"]
    assert prod["product_name"] == "High Protein Almond Drink"
    assert prod["image_url"] == "https://images.openfoodfacts.org/example.jpg"



def test_groq_vision_model_request_format_and_provider_error_distinction(test_client, monkeypatch):
    import app.services.food_intelligence_service as fis

    headers = register_and_get_headers(test_client, email="groq_vision_test@example.com")

    monkeypatch.setattr(
        fis,
        "get_settings",
        lambda: SimpleNamespace(
            GEMINI_API_KEY="",
            GROQ_VISION_MODEL="qwen/qwen3.8-27b",
            GROQ_API_KEY="gsk-test-placeholder",
            GROQ_MODEL="openai/gpt-oss-120b",
            GROQ_WHISPER_MODEL="whisper-large-v3-turbo",
            GROQ_BASE_URL="https://api.groq.com/openai/v1",
            GROQ_TIMEOUT_SECONDS=45.0,
            MAX_UPLOAD_IMAGE_BYTES=5242880,
        ),
    )

    from app.main import app
    from app.services.groq_service import GroqService, GroqServiceError, get_groq_service

    captured_payloads = []
    orig_override = app.dependency_overrides.get(get_groq_service)

    class FakeVisionGroq(GroqService):
        def _post_chat_completion(self, payload):
            captured_payloads.append(payload)
            return {
                "choices": [
                    {
                        "message": {
                            "content": (
                                '{"items": [{"food_name": "Apple (Medium)", "estimated_serving": "1 piece (182g)", '
                                '"quantity": 1, "unit": "piece", "calories": 95, "protein": 0.5, '
                                '"carbohydrates": 25, "fats": 0.3, "confidence": 0.92}]}'
                            )
                        }
                    }
                ]
            }

    class FailingVisionGroq(GroqService):
        def _post_chat_completion(self, payload):
            raise GroqServiceError(
                message="Failed to generate AI response from provider.",
                status_code=502,
                errors={"ai": "Upstream status 500"},
            )

    try:
        app.dependency_overrides[get_groq_service] = lambda: FakeVisionGroq(api_key="gsk-test-placeholder")
        ok_resp = test_client.post(
            "/api/v1/nutrition/scan-image",
            headers=headers,
            files={"image": ("apple.jpg", b"\xff\xd8\xff\xe0jpegbytes", "image/jpeg")},
            data={"meal_type": "snack"},
        )
        assert ok_resp.status_code == 200, ok_resp.text
        body = ok_resp.json()["data"]
        assert body["vision_provider"] == "groq:qwen/qwen3.8-27b"
        assert body["is_estimate"] is True
        assert body["detected_items"][0]["confidence"] == "high"
        assert captured_payloads[0]["model"] == "qwen/qwen3.8-27b"
        content_parts = captured_payloads[0]["messages"][0]["content"]
        assert any(
            p.get("type") == "image_url" and p["image_url"]["url"].startswith("data:image/jpeg;base64,")
            for p in content_parts
        )

        # Simulate upstream failure when configured -> must NOT emit "not configured" 503
        app.dependency_overrides[get_groq_service] = lambda: FailingVisionGroq(api_key="gsk-test-placeholder")
        err_resp = test_client.post(
            "/api/v1/nutrition/scan-image",
            headers=headers,
            files={"image": ("apple.jpg", b"\xff\xd8\xff\xe0jpegbytes", "image/jpeg")},
            data={"meal_type": "snack"},
        )
        assert err_resp.status_code == 502
        assert "not configured" not in err_resp.json()["message"].lower()
    finally:
        if orig_override is not None:
            app.dependency_overrides[get_groq_service] = orig_override
        else:
            app.dependency_overrides.pop(get_groq_service, None)
