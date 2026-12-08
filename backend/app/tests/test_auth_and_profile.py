"""Tests for authentication, JWT security, logout revocation, and profile CRUD."""

from app.tests.conftest import register_and_get_headers


def test_register_login_me_and_logout(test_client):
    # Register
    reg = test_client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Verma",
            "email": "priya@example.com",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    reg_body = reg.json()
    assert reg_body["success"] is True
    assert reg_body["data"]["user"]["email"] == "priya@example.com"
    assert "password_hash" not in reg_body["data"]["user"]
    token = reg_body["data"]["access_token"]

    # Duplicate email handling
    dup = test_client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Duplicate",
            "email": "priya@example.com",
            "password": "Password123!",
        },
    )
    assert dup.status_code == 409
    assert dup.json()["success"] is False

    # Invalid email validation
    bad_email = test_client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Bad Email",
            "email": "not-an-email",
            "password": "Password123!",
        },
    )
    assert bad_email.status_code == 422
    assert bad_email.json()["success"] is False

    # Login
    login = test_client.post(
        "/api/v1/auth/login",
        json={"email": "priya@example.com", "password": "Password123!"},
    )
    assert login.status_code == 200
    login_token = login.json()["data"]["access_token"]
    headers = {"Authorization": f"Bearer {login_token}"}

    # Current user endpoint
    me = test_client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["data"]["email"] == "priya@example.com"

    # Invalid password
    bad_login = test_client.post(
        "/api/v1/auth/login",
        json={"email": "priya@example.com", "password": "WrongPassword!"},
    )
    assert bad_login.status_code == 401

    # Logout revokes the token
    logout = test_client.post("/api/v1/auth/logout", headers=headers)
    assert logout.status_code == 200

    me_after_logout = test_client.get("/api/v1/auth/me", headers=headers)
    assert me_after_logout.status_code == 401

    # Unauthenticated access rejected
    assert test_client.get("/api/v1/profile").status_code == 401


def test_profile_crud_and_validation(test_client):
    headers = register_and_get_headers(test_client)

    get_resp = test_client.get("/api/v1/profile", headers=headers)
    assert get_resp.status_code == 200
    assert get_resp.json()["success"] is True

    update_resp = test_client.put(
        "/api/v1/profile",
        headers=headers,
        json={
            "age": 24,
            "gender": "male",
            "height_cm": 175,
            "weight_kg": 76.5,
            "target_weight_kg": 70.0,
            "fitness_goal": "fat_loss",
            "activity_level": "moderate",
            "workout_experience": "intermediate",
            "dietary_preference": "vegetarian",
            "daily_food_budget": 220,
            "available_equipment": ["dumbbells", "pullup_bar"],
            "workout_days_per_week": 5,
            "workout_duration_minutes": 50,
            "preferences": {"preferred_time": "morning"},
        },
    )
    assert update_resp.status_code == 200
    data = update_resp.json()["data"]
    assert data["age"] == 24
    assert data["fitness_goal"] == "fat_loss"
    assert data["available_equipment"] == ["dumbbells", "pullup_bar"]
    assert data["daily_food_budget"] == 220

    # Validation check for unrealistic values
    invalid_resp = test_client.put(
        "/api/v1/profile",
        headers=headers,
        json={"age": 5, "workout_days_per_week": 10},
    )
    assert invalid_resp.status_code == 422
    assert invalid_resp.json()["success"] is False
