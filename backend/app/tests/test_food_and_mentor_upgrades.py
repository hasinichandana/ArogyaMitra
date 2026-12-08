"""Tests for expanded Indian food dataset, custom foods, food logs, and AI Mentor accuracy."""

from pathlib import Path
from unittest.mock import patch

from app.database.models import UserProfile
from app.services.chat_service import clean_mentor_reply
from app.services.groq_service import GroqService
from app.services.rag_service import RAGService
from app.services.vector_store_service import ChromaVectorStore
from app.tests.conftest import MockEmbeddingService, register_and_get_headers
from app.utils.nutrition_math import compute_profile_nutrition_metrics


def test_expanded_indian_food_db_categories_custom_and_logs(test_client):
    headers_a = register_and_get_headers(test_client, email="fooda@example.com")
    headers_b = register_and_get_headers(test_client, email="foodb@example.com")

    # Full search without artificial 25-item limit
    all_foods = test_client.get("/api/v1/nutrition/search?q=", headers=headers_a)
    assert all_foods.status_code == 200
    items = all_foods.json()["data"]
    assert len(items) >= 75

    # Categories endpoint covers all Indian food groups
    cats_resp = test_client.get("/api/v1/nutrition/categories", headers=headers_a)
    assert cats_resp.status_code == 200
    cats = set(cats_resp.json()["data"])
    assert {
        "Rice & Grains",
        "South Indian Breakfast",
        "Roti & Breads",
        "Dals & Legumes",
        "Curries & Vegetables",
        "Fruits",
        "Eggs, Poultry & Fish",
        "Dairy & Soy",
        "Nuts & Seeds",
        "Indian Snacks",
        "Beverages",
        "Hostel & Mess Foods",
    }.issubset(cats)

    # Category filter search
    dal_resp = test_client.get(
        "/api/v1/nutrition/search?category=Dals%20%26%20Legumes",
        headers=headers_a,
    )
    assert dal_resp.status_code == 200
    assert len(dal_resp.json()["data"]) >= 7
    assert all(i["category"] == "Dals & Legumes" for i in dal_resp.json()["data"])

    # Custom food creation & isolation
    custom = test_client.post(
        "/api/v1/nutrition/foods",
        headers=headers_a,
        json={
            "name": "Arogya Special Sprout Bowl",
            "category": "Custom",
            "serving_size": "1 bowl (200g)",
            "calories": 210,
            "protein": 15.0,
            "carbohydrates": 28.0,
            "fats": 3.5,
            "fiber": 7.0,
            "approximate_cost": 30,
        },
    )
    assert custom.status_code == 201
    custom_id = custom.json()["data"]["id"]

    search_a = test_client.get(
        "/api/v1/nutrition/search?q=Arogya%20Special", headers=headers_a
    ).json()["data"]
    search_b = test_client.get(
        "/api/v1/nutrition/search?q=Arogya%20Special", headers=headers_b
    ).json()["data"]
    assert len(search_a) == 1
    assert len(search_b) == 0

    # Food logging with serving multiplier calculates exact macros & persists
    log_resp = test_client.post(
        "/api/v1/nutrition/logs",
        headers=headers_a,
        json={"food_item_id": custom_id, "servings_count": 2.0, "meal_type": "lunch"},
    )
    assert log_resp.status_code == 201
    logged = log_resp.json()["data"]
    assert logged["calories"] == 420.0
    assert logged["protein"] == 30.0
    assert logged["fiber"] == 14.0

    logs_list = test_client.get("/api/v1/nutrition/logs", headers=headers_a)
    assert logs_list.status_code == 200 and len(logs_list.json()["data"]) == 1

    del_resp = test_client.delete(
        f"/api/v1/nutrition/logs/{logged['id']}", headers=headers_a
    )
    assert del_resp.status_code == 200
    assert len(test_client.get("/api/v1/nutrition/logs", headers=headers_a).json()["data"]) == 0


def test_nutrition_math_and_mentor_citation_cleanup():
    # Missing biometrics must NOT be invented
    partial = UserProfile(user_id=1, weight_kg=70.0)
    res_partial = compute_profile_nutrition_metrics(partial)
    assert res_partial["has_complete_biometrics"] is False
    assert set(res_partial["missing_fields"]) == {"height_cm", "age", "gender"}
    assert res_partial["bmr_kcal"] is None

    # Complete biometrics + underweight target warning
    full = UserProfile(
        user_id=2,
        age=24,
        gender="female",
        height_cm=165.0,
        weight_kg=58.0,
        target_weight_kg=45.0,
        fitness_goal="weight_loss",
        activity_level="moderate",
    )
    res_full = compute_profile_nutrition_metrics(full)
    assert res_full["has_complete_biometrics"] is True
    assert res_full["bmr_kcal"] == 1330
    assert res_full["recommended_calories"] >= 1200
    assert res_full["target_weight_warning"] is not None
    assert "underweight" in res_full["target_weight_warning"].lower()

    # Citation cleaner strips internal markdown file names
    dirty = "Keep knees aligned over toes [Source: exercise_instructions.md] and see nutrition_basics.md."
    cleaned = clean_mentor_reply(dirty)
    assert ".md" not in cleaned
    assert "Source:" not in cleaned


def test_groq_finish_reason_length_triggers_continuation():
    svc = GroqService(api_key="test-key", model="openai/gpt-oss-120b")
    responses = [
        {"choices": [{"finish_reason": "length", "message": {"content": "Part one of the plan"}}]},
        {"choices": [{"finish_reason": "stop", "message": {"content": "and part two finished cleanly."}}]},
    ]
    with patch.object(svc, "_post_chat_completion", side_effect=responses) as mock_post:
        full_text = svc.generate_text("Be concise.", [{"role": "user", "content": "Help"}])
        assert mock_post.call_count == 2
        assert full_text == "Part one of the plan and part two finished cleanly."


def test_chromadb_persistence_across_restart_and_metadata_filtering(tmp_path: Path):
    embedder = MockEmbeddingService()
    store_1 = ChromaVectorStore(tmp_path / "vector_data")
    rag_1 = RAGService(embedding_service=embedder, vector_store=store_1)
    indexed = rag_1.index_knowledge_base(force_rebuild=True)
    assert indexed >= 20

    # Simulate backend restart by instantiating a fresh ChromaVectorStore from the same disk path
    store_2 = ChromaVectorStore(tmp_path / "vector_data")
    assert store_2.is_initialized() is True
    rag_2 = RAGService(embedding_service=embedder, vector_store=store_2)

    nutrition_hits = rag_2.retrieve("protein soya budget", top_k=3, topic="nutrition")
    assert len(nutrition_hits) >= 1
    assert all(hit["topic"] == "nutrition" for hit in nutrition_hits)
    assert all(hit["source"] == "nutrition_basics.md" for hit in nutrition_hits)

    workout_hits = rag_2.retrieve("squat knee depth", top_k=2, source="exercise_instructions.md")
    assert len(workout_hits) >= 1
    assert all(hit["source"] == "exercise_instructions.md" for hit in workout_hits)


def test_rag_startup_deferral_and_chromadb_no_default_embedding_function(tmp_path: Path):
    import inspect
    import app.main as app_main

    # Startup lifespan must not eagerly invoke RAG indexing on cold boot
    assert "index_knowledge_base" not in inspect.getsource(app_main.lifespan)
    assert "get_rag_service" not in inspect.getsource(app_main.lifespan)

    # ChromaVectorStore must pass embedding_function=None to avoid loading duplicate ONNX models
    store = ChromaVectorStore(tmp_path / "no_default_ef")
    col = store._get_collection()
    assert getattr(col, "_embedding_function", None) is None


def test_onnx_embedding_backend_without_pytorch(tmp_path: Path):
    import numpy as np
    from unittest.mock import MagicMock
    from app.services.embedding_service import EmbeddingService

    svc = EmbeddingService(model_name="sentence-transformers/all-MiniLM-L6-v2")
    fake_enc = MagicMock()
    fake_enc.ids = [101, 2023, 102]
    fake_enc.attention_mask = [1, 1, 1]
    fake_enc.type_ids = [0, 0, 0]

    fake_tok = MagicMock()
    fake_tok.encode_batch.return_value = [fake_enc]

    fake_sess = MagicMock()
    # Shape (batch=1, seq=3, hidden=4)
    fake_sess.run.return_value = [np.array([[[1.0, 0.0, 0.0, 0.0], [1.0, 2.0, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0]]], dtype=np.float32)]

    svc._tokenizer = fake_tok
    svc._model = fake_sess
    svc._onnx_input_names = {"input_ids", "attention_mask", "token_type_ids"}
    svc._backend = "onnx"

    vec = svc.embed_query("protein intake")
    assert vec.shape == (4,)
    assert vec.dtype == np.float32
    assert abs(float(np.linalg.norm(vec)) - 1.0) < 1e-5
    fake_sess.run.assert_called_once()
