"""Tests for nutrition search, diet plan generation/CRUD, and AI mess assistant."""

from app.tests.conftest import register_and_get_headers


def test_nutrition_search_and_diet_plans(test_client):
    headers = register_and_get_headers(test_client)

    # Search seeded food items
    search = test_client.get("/api/v1/nutrition/search?q=Paneer", headers=headers)
    assert search.status_code == 200
    items = search.json()["data"]
    assert len(items) >= 1
    assert any("Paneer" in item["name"] for item in items)

    # Generate diet plan
    gen = test_client.post(
        "/api/v1/diet-plans/generate",
        headers=headers,
        json={
            "fitness_goal": "muscle_gain",
            "daily_budget": 180,
            "dietary_preference": "vegetarian",
            "number_of_meals": 4,
        },
    )
    assert gen.status_code == 201
    diet = gen.json()["data"]
    diet_id = diet["id"]
    assert diet["budget"] == 180
    assert len(diet["plan_json"]["meals"]) >= 1
    first_meal = diet["plan_json"]["meals"][0]
    assert {
        "meal_type",
        "food_items",
        "serving_sizes",
        "estimated_calories",
        "protein",
        "carbohydrates",
        "fat",
        "approximate_cost",
        "preparation_instructions",
    }.issubset(first_meal.keys())

    # List, Get, Delete
    assert len(test_client.get("/api/v1/diet-plans", headers=headers).json()["data"]) == 1
    assert test_client.get(f"/api/v1/diet-plans/{diet_id}", headers=headers).status_code == 200
    assert test_client.delete(f"/api/v1/diet-plans/{diet_id}", headers=headers).status_code == 200
    assert test_client.get(f"/api/v1/diet-plans/{diet_id}", headers=headers).status_code == 404


def test_mess_menu_and_grounded_recommendations(test_client):
    headers = register_and_get_headers(test_client)

    menu_resp = test_client.get("/api/v1/mess/menu?day=Monday", headers=headers)
    assert menu_resp.status_code == 200
    menu_items = menu_resp.json()["data"]
    assert len(menu_items) >= 1
    valid_ids = {item["id"] for item in menu_items}

    rec_resp = test_client.post(
        "/api/v1/mess/recommend",
        headers=headers,
        json={
            "available_day": "Monday",
            "dietary_preference": "vegetarian",
            "max_budget": 150,
            "fitness_goal": "fat_loss",
        },
    )
    assert rec_resp.status_code == 200
    recs = rec_resp.json()["data"]["recommendations"]
    assert len(recs) >= 1
    # Ensure AI recommendations strictly reference existing mess menu items
    for rec in recs:
        assert rec["id"] in valid_ids
