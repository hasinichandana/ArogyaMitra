"""Shared pytest fixtures, isolated test DB, and mocked Groq/Embedding helpers."""

from pathlib import Path
from typing import Any, Dict, List

import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.core.dependencies import ai_rate_limiter
from app.database.database import Base, get_db
from app.database.seed import seed_reference_data
from app.main import app
from app.services.groq_service import get_groq_service
from app.services.rag_service import RAGService, get_rag_service
from app.services.vector_store_service import FaissVectorStore


class MockGroqService:
    """Deterministic mock for GroqService returning schema-compliant responses."""

    def generate_text(
        self,
        system_prompt: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.5,
        max_tokens: int = 1200,
    ) -> str:
        last_msg = messages[-1]["content"] if messages else ""
        return (
            f"Great question about '{last_msg[:40]}'! Keep your core braced, maintain steady "
            "breathing, and focus on consistent progressive overload."
        )

    def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.3,
        max_tokens: int = 2400,
    ) -> Dict[str, Any]:
        lower = (system_prompt + "\n" + user_prompt).lower()

        if "weekly_schedule" in lower:
            return {
                "title": "Mock 3-Day Strength & Fat Loss Plan",
                "coaching_tips": ["Warm up for 5 minutes.", "Track weights weekly."],
                "weekly_schedule": [
                    {
                        "day": "Day 1 - Monday",
                        "workout_title": "Full Body Foundation",
                        "focus": "Strength",
                        "warmup": "5 min brisk walk and dynamic stretches",
                        "cooldown": "5 min static stretching",
                        "exercises": [
                            {
                                "exercise_name": "Bodyweight Squat",
                                "sets": 3,
                                "repetitions": "12-15",
                                "rest_duration": "60 seconds",
                                "exercise_instructions": "Keep chest upright and lower thighs parallel to floor.",
                                "muscle_group": "Quadriceps & Glutes",
                                "difficulty": "beginner",
                            },
                            {
                                "exercise_name": "Push-Up",
                                "sets": 3,
                                "repetitions": "10-12",
                                "rest_duration": "60 seconds",
                                "exercise_instructions": "Maintain a straight line from head to heels.",
                                "muscle_group": "Chest & Triceps",
                                "difficulty": "beginner",
                            },
                        ],
                    }
                ],
            }

        if "number_of_meals" in lower or "estimated_calories" in lower:
            return {
                "title": "Mock Budget High-Protein Plan",
                "nutrition_notes": ["Drink 3L water daily."],
                "meals": [
                    {
                        "meal_type": "Breakfast",
                        "food_items": ["Rolled Oats", "Boiled Eggs"],
                        "serving_sizes": ["50g", "2 eggs"],
                        "estimated_calories": 345,
                        "protein": 19.5,
                        "carbohydrates": 35.1,
                        "fat": 14.5,
                        "approximate_cost": 34,
                        "preparation_instructions": "Cook oats in water and serve with boiled eggs.",
                    },
                    {
                        "meal_type": "Lunch",
                        "food_items": ["Moong Dal", "Whole Wheat Roti"],
                        "serving_sizes": ["1 bowl", "2 rotis"],
                        "estimated_calories": 422,
                        "protein": 21.2,
                        "carbohydrates": 80.0,
                        "fat": 2.6,
                        "approximate_cost": 32,
                        "preparation_instructions": "Simmer dal with turmeric and serve with rotis.",
                    },
                ],
            }

        if "recommended_item_ids" in lower:
            return {
                "summary": "Selected protein-rich options within your budget from today's mess menu.",
                "recommended_item_ids": [1, 2],
                "meal_reasoning": {
                    "Poha with Sprouts & Tea": "Good complex carbs and plant protein for morning energy."
                },
            }

        return {
            "summary": "Solid weekly consistency with steady weight progress.",
            "highlights": ["Completed scheduled workouts", "Logged body weight consistently"],
            "focus_areas": ["Aim for 1.6g/kg daily protein", "Maintain 7-8 hours of sleep"],
            "motivational_message": "Your consistency is paying off—keep showing up!",
        }


class MockEmbeddingService:
    """Fast deterministic embedding generator for offline unit/integration tests."""

    DIM = 16

    def embed_texts(self, texts: List[str]) -> np.ndarray:
        vectors = []
        for text in texts:
            vec = np.zeros(self.DIM, dtype=np.float32)
            lower = text.lower()
            keywords = [
                ("squat", 0),
                ("knee", 1),
                ("push", 2),
                ("protein", 3),
                ("budget", 4),
                ("sleep", 5),
                ("recovery", 6),
                ("overload", 7),
                ("calorie", 8),
                ("soya", 9),
                ("plank", 10),
                ("bmi", 11),
                ("tdee", 12),
                ("warmup", 13),
                ("hydration", 14),
                ("muscle", 15),
            ]
            for kw, idx in keywords:
                if kw in lower:
                    vec[idx] += 1.0
            if np.linalg.norm(vec) == 0:
                vec[0] = 1.0
            vec = vec / np.linalg.norm(vec)
            vectors.append(vec)
        return np.asarray(vectors, dtype=np.float32)

    def embed_query(self, query: str) -> np.ndarray:
        return self.embed_texts([query])[0]


@pytest.fixture()
def test_client(tmp_path: Path):
    """Provide a TestClient backed by an isolated SQLite DB, mocked Groq, and temp FAISS RAG."""
    db_path = tmp_path / "test_arogyamitra.db"
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _pragma(dbapi_conn, _rec):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        seed_reference_data(db)
    finally:
        db.close()

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    rag = RAGService(
        embedding_service=MockEmbeddingService(),
        vector_store=FaissVectorStore(tmp_path / "vectors"),
    )
    rag.index_knowledge_base(force_rebuild=True)

    mock_groq = MockGroqService()
    ai_rate_limiter.reset()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_groq_service] = lambda: mock_groq
    app.dependency_overrides[get_rag_service] = lambda: rag

    with TestClient(app) as client:
        yield client

    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def register_and_get_headers(
    client: TestClient,
    email: str = "aarav@example.com",
    full_name: str = "Aarav Sharma",
    password: str = "StrongPass123!",
) -> Dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"full_name": full_name, "email": email, "password": password},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["data"]["access_token"]
    return {"Authorization": f"Bearer {token}"}
