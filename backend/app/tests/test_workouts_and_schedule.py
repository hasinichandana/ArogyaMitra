"""Tests for workout generation, saving, CRUD, completion, and schedule CRUD."""

from app.tests.conftest import register_and_get_headers


def test_workout_generation_crud_and_completion(test_client):
    headers = register_and_get_headers(test_client)

    # Generate AI workout plan
    gen = test_client.post(
        "/api/v1/workouts/generate",
        headers=headers,
        json={
            "fitness_goal": "strength",
            "experience_level": "beginner",
            "available_equipment": ["bodyweight"],
            "workout_days_per_week": 3,
            "workout_duration_minutes": 40,
        },
    )
    assert gen.status_code == 201
    plan = gen.json()["data"]
    plan_id = plan["id"]
    assert plan["goal"] == "strength"
    assert len(plan["plan_json"]["weekly_schedule"]) >= 1
    first_ex = plan["plan_json"]["weekly_schedule"][0]["exercises"][0]
    assert {
        "exercise_name",
        "sets",
        "repetitions",
        "rest_duration",
        "exercise_instructions",
        "muscle_group",
        "difficulty",
    }.issubset(first_ex.keys())

    # List & Get
    listed = test_client.get("/api/v1/workouts", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()["data"]) == 1

    fetched = test_client.get(f"/api/v1/workouts/{plan_id}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["data"]["id"] == plan_id

    # Update
    updated = test_client.put(
        f"/api/v1/workouts/{plan_id}",
        headers=headers,
        json={"title": "Updated Strength Routine"},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["title"] == "Updated Strength Routine"

    # Complete
    completed = test_client.post(
        f"/api/v1/workouts/{plan_id}/complete",
        headers=headers,
        json={"duration_minutes": 45, "completed": True, "notes": "Felt strong!"},
    )
    assert completed.status_code == 201
    assert completed.json()["data"]["completed"] is True

    # Delete
    deleted = test_client.delete(f"/api/v1/workouts/{plan_id}", headers=headers)
    assert deleted.status_code == 200
    assert test_client.get(f"/api/v1/workouts/{plan_id}", headers=headers).status_code == 404


def test_schedule_crud(test_client):
    headers = register_and_get_headers(test_client)

    gen = test_client.post("/api/v1/workouts/generate", headers=headers, json={})
    plan_id = gen.json()["data"]["id"]

    created = test_client.post(
        "/api/v1/schedule",
        headers=headers,
        json={
            "workout_plan_id": plan_id,
            "workout_date": "2026-12-10",
            "status": "scheduled",
            "reminder_time": "07:00",
        },
    )
    assert created.status_code == 201
    sched_id = created.json()["data"]["id"]

    listed = test_client.get("/api/v1/schedule", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()["data"]) == 1

    updated = test_client.put(
        f"/api/v1/schedule/{sched_id}",
        headers=headers,
        json={"status": "completed", "reminder_time": "07:30"},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["status"] == "completed"

    deleted = test_client.delete(f"/api/v1/schedule/{sched_id}", headers=headers)
    assert deleted.status_code == 200
    assert len(test_client.get("/api/v1/schedule", headers=headers).json()["data"]) == 0
