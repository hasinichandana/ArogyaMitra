"""Exercise posture/rep tracking session and exercise visual database routes."""

from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.database import get_db
from app.database.models import ExerciseItem, User
from app.database.schemas import ExerciseItemOut, ExerciseSessionCreateRequest, ExerciseSessionOut
from app.repositories.workout_repository import WorkoutRepository
from app.utils.responses import success_response

router = APIRouter(prefix="/exercise", tags=["Exercise Sessions & Catalog"])


@router.get("/catalog")
def search_exercise_catalog(
    q: str = Query(default="", max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    equipment: Optional[str] = Query(default=None, max_length=60),
    difficulty: Optional[str] = Query(default=None, max_length=30),
    limit: int = Query(default=60, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(ExerciseItem)
    if q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                ExerciseItem.name.ilike(term),
                ExerciseItem.category.ilike(term),
                ExerciseItem.target_muscle.ilike(term),
                ExerciseItem.equipment.ilike(term),
                ExerciseItem.aliases.ilike(term),
            )
        )
    if category and category.strip() and category.strip().lower() != "all":
        cat_clean = category.strip()
        query = query.filter(
            or_(
                ExerciseItem.category.ilike(cat_clean),
                ExerciseItem.equipment.ilike(cat_clean),
                ExerciseItem.target_muscle.ilike(f"%{cat_clean}%"),
            )
        )
    if equipment and equipment.strip() and equipment.strip().lower() != "all":
        query = query.filter(ExerciseItem.equipment.ilike(equipment.strip()))
    if difficulty and difficulty.strip() and difficulty.strip().lower() != "all":
        query = query.filter(ExerciseItem.difficulty.ilike(difficulty.strip()))

    total = query.count()
    items = query.order_by(ExerciseItem.category.asc(), ExerciseItem.name.asc()).offset(offset).limit(limit).all()
    return {
        "success": True,
        "message": "Exercise catalog retrieved successfully",
        "data": [ExerciseItemOut.model_validate(i).model_dump(mode="json") for i in items],
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


@router.get("/categories")
def list_exercise_categories(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cats = sorted({r[0] for r in db.query(ExerciseItem.category).distinct().all() if r[0]})
    eqs = sorted({r[0] for r in db.query(ExerciseItem.equipment).distinct().all() if r[0]})
    return success_response(
        message="Exercise categories retrieved successfully",
        data={"categories": cats, "equipment": eqs},
    )


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def log_exercise_session(
    payload: ExerciseSessionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = WorkoutRepository.create_exercise_session(
        db=db,
        user_id=current_user.id,
        exercise_type=payload.exercise_type.strip(),
        reps=payload.reps,
        duration_seconds=payload.duration_seconds,
        average_knee_angle=payload.average_knee_angle,
    )
    return success_response(
        message="Exercise session logged successfully",
        data=ExerciseSessionOut.model_validate(session).model_dump(mode="json"),
        status_code=status.HTTP_201_CREATED,
    )


@router.get("/sessions")
def list_exercise_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sessions = WorkoutRepository.list_exercise_sessions(db, current_user.id)
    return success_response(
        message="Exercise sessions retrieved successfully",
        data=[ExerciseSessionOut.model_validate(s).model_dump(mode="json") for s in sessions],
    )
