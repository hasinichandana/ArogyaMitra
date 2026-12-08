"""Tests for progress tracking, AI chat, RAG retrieval (FAISS & ChromaDB), and data isolation."""

from pathlib import Path

from app.services.rag_service import RAGService
from app.services.vector_store_service import ChromaVectorStore, FaissVectorStore
from app.tests.conftest import MockEmbeddingService, register_and_get_headers


def test_progress_tracking_and_exercise_sessions(test_client):
    headers = register_and_get_headers(test_client)

    # Log weights
    w1 = test_client.post("/api/v1/progress/weight", headers=headers, json={"weight_kg": 75.0})
    w2 = test_client.post("/api/v1/progress/weight", headers=headers, json={"weight_kg": 73.8})
    assert w1.status_code == 201
    assert w2.status_code == 201

    wh = test_client.get("/api/v1/progress/weight-history", headers=headers)
    assert wh.status_code == 200
    assert len(wh.json()["data"]) == 2

    # Generate & complete workout
    gen = test_client.post("/api/v1/workouts/generate", headers=headers, json={})
    plan_id = gen.json()["data"]["id"]
    test_client.post(
        f"/api/v1/workouts/{plan_id}/complete",
        headers=headers,
        json={"duration_minutes": 40, "completed": True},
    )

    workout_hist = test_client.get("/api/v1/progress/workout-history", headers=headers)
    assert workout_hist.status_code == 200
    assert len(workout_hist.json()["data"]) == 1

    # Log exercise session
    ex = test_client.post(
        "/api/v1/exercise/sessions",
        headers=headers,
        json={
            "exercise_type": "squat",
            "reps": 25,
            "duration_seconds": 120,
            "average_knee_angle": 92.5,
        },
    )
    assert ex.status_code == 201
    assert ex.json()["data"]["reps"] == 25

    # Dashboard & AI Report
    dash = test_client.get("/api/v1/progress/dashboard", headers=headers)
    assert dash.status_code == 200
    assert dash.json()["data"]["total_workouts_completed"] == 1
    assert dash.json()["data"]["current_weight_kg"] == 73.8
    assert dash.json()["data"]["total_tracked_reps"] == 25

    report = test_client.get("/api/v1/progress/report", headers=headers)
    assert report.status_code == 200
    assert "motivational_message" in report.json()["data"]


def test_ai_chat_and_rag_retrieval(test_client, tmp_path: Path):
    headers = register_and_get_headers(test_client)

    # Create new conversation
    new_conv = test_client.post(
        "/api/v1/ai/chat/new",
        headers=headers,
        json={"title": "Squat Form Help"},
    )
    assert new_conv.status_code == 201
    conv_id = new_conv.json()["data"]["id"]

    # Send message using RAG
    chat = test_client.post(
        "/api/v1/ai/chat",
        headers=headers,
        json={
            "conversation_id": conv_id,
            "message": "How deep should my knee angle be during a squat?",
            "include_rag": True,
        },
    )
    assert chat.status_code == 200
    chat_data = chat.json()["data"]
    assert chat_data["conversation_id"] == conv_id
    assert len(chat_data["retrieved_sources"]) >= 1
    assert any("exercise_instructions" in s["source"] for s in chat_data["retrieved_sources"])

    # Chat history
    history = test_client.get("/api/v1/ai/chat/history", headers=headers)
    assert history.status_code == 200
    assert len(history.json()["data"]) == 1
    assert len(history.json()["data"][0]["messages"]) == 2

    # Direct RAG unit test for both FAISS and ChromaDB + missing index handling
    empty_faiss = FaissVectorStore(tmp_path / "empty_store")
    assert empty_faiss.search(MockEmbeddingService().embed_query("squat"), top_k=3) == []

    chroma_rag = RAGService(
        embedding_service=MockEmbeddingService(),
        vector_store=ChromaVectorStore(tmp_path / "chroma_store"),
    )
    indexed_count = chroma_rag.index_knowledge_base(force_rebuild=True)
    assert indexed_count > 0
    chroma_hits = chroma_rag.retrieve("How much protein and soya chunks on a budget?", top_k=3)
    assert len(chroma_hits) >= 1


def test_authorization_and_cross_user_data_isolation(test_client):
    user_a_headers = register_and_get_headers(
        test_client, email="usera@example.com", full_name="User A"
    )
    user_b_headers = register_and_get_headers(
        test_client, email="userb@example.com", full_name="User B"
    )

    # User A creates workout, schedule, diet plan, and chat conversation
    workout_id = test_client.post("/api/v1/workouts/generate", headers=user_a_headers, json={}).json()["data"]["id"]
    sched_id = test_client.post(
        "/api/v1/schedule",
        headers=user_a_headers,
        json={"workout_plan_id": workout_id, "workout_date": "2026-12-12"},
    ).json()["data"]["id"]
    diet_id = test_client.post(
        "/api/v1/diet-plans/generate", headers=user_a_headers, json={}
    ).json()["data"]["id"]
    conv_id = test_client.post(
        "/api/v1/ai/chat/new", headers=user_a_headers, json={"title": "Private Chat"}
    ).json()["data"]["id"]

    # User B must NOT be able to read, modify, or delete User A's records
    assert test_client.get(f"/api/v1/workouts/{workout_id}", headers=user_b_headers).status_code == 404
    assert test_client.put(
        f"/api/v1/workouts/{workout_id}", headers=user_b_headers, json={"title": "Hijacked"}
    ).status_code == 404
    assert test_client.delete(f"/api/v1/workouts/{workout_id}", headers=user_b_headers).status_code == 404
    assert test_client.post(
        f"/api/v1/workouts/{workout_id}/complete", headers=user_b_headers, json={}
    ).status_code == 404

    assert test_client.put(
        f"/api/v1/schedule/{sched_id}", headers=user_b_headers, json={"status": "skipped"}
    ).status_code == 404
    assert test_client.delete(f"/api/v1/schedule/{sched_id}", headers=user_b_headers).status_code == 404
    assert test_client.post(
        "/api/v1/schedule",
        headers=user_b_headers,
        json={"workout_plan_id": workout_id, "workout_date": "2026-12-15"},
    ).status_code == 404

    assert test_client.get(f"/api/v1/diet-plans/{diet_id}", headers=user_b_headers).status_code == 404
    assert test_client.delete(f"/api/v1/diet-plans/{diet_id}", headers=user_b_headers).status_code == 404

    assert test_client.post(
        "/api/v1/ai/chat",
        headers=user_b_headers,
        json={"conversation_id": conv_id, "message": "Snooping"},
    ).status_code == 404
    assert len(test_client.get("/api/v1/ai/chat/history", headers=user_b_headers).json()["data"]) == 0
