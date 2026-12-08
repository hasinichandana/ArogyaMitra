"""Fitness, workout, schedule, and exercise session repositories."""

from typing import List, Optional

from sqlalchemy.orm import Session

from app.database.models import ExerciseSession, ScheduledWorkout, WorkoutLog, WorkoutPlan


class WorkoutRepository:
    """Data access for WorkoutPlan, WorkoutLog, ScheduledWorkout, and ExerciseSession."""

    @staticmethod
    def create_plan(
        db: Session,
        user_id: int,
        title: str,
        goal: str,
        experience_level: str,
        plan_json: dict,
    ) -> WorkoutPlan:
        plan = WorkoutPlan(
            user_id=user_id,
            title=title,
            goal=goal,
            experience_level=experience_level,
            plan_json=plan_json,
        )
        db.add(plan)
        db.commit()
        db.refresh(plan)
        return plan

    @staticmethod
    def list_plans(db: Session, user_id: int) -> List[WorkoutPlan]:
        return (
            db.query(WorkoutPlan)
            .filter(WorkoutPlan.user_id == user_id)
            .order_by(WorkoutPlan.created_at.desc(), WorkoutPlan.id.desc())
            .all()
        )

    @staticmethod
    def get_plan(db: Session, user_id: int, plan_id: int) -> Optional[WorkoutPlan]:
        return (
            db.query(WorkoutPlan)
            .filter(WorkoutPlan.id == plan_id, WorkoutPlan.user_id == user_id)
            .first()
        )

    @staticmethod
    def delete_plan(db: Session, plan: WorkoutPlan) -> None:
        db.delete(plan)
        db.commit()

    @staticmethod
    def create_log(
        db: Session,
        user_id: int,
        workout_plan_id: int,
        scheduled_date,
        completed: bool,
        duration_minutes: int,
        notes: Optional[str],
    ) -> WorkoutLog:
        log = WorkoutLog(
            user_id=user_id,
            workout_plan_id=workout_plan_id,
            scheduled_date=scheduled_date,
            completed=completed,
            duration_minutes=duration_minutes,
            notes=notes,
        )
        db.add(log)
        db.commit()
        db.refresh(log)
        return log

    @staticmethod
    def list_logs(db: Session, user_id: int) -> List[WorkoutLog]:
        return (
            db.query(WorkoutLog)
            .filter(WorkoutLog.user_id == user_id)
            .order_by(WorkoutLog.scheduled_date.desc(), WorkoutLog.id.desc())
            .all()
        )

    @staticmethod
    def list_scheduled(db: Session, user_id: int) -> List[ScheduledWorkout]:
        return (
            db.query(ScheduledWorkout)
            .filter(ScheduledWorkout.user_id == user_id)
            .order_by(ScheduledWorkout.workout_date.asc(), ScheduledWorkout.id.asc())
            .all()
        )

    @staticmethod
    def get_scheduled(db: Session, user_id: int, schedule_id: int) -> Optional[ScheduledWorkout]:
        return (
            db.query(ScheduledWorkout)
            .filter(ScheduledWorkout.id == schedule_id, ScheduledWorkout.user_id == user_id)
            .first()
        )

    @staticmethod
    def create_scheduled(
        db: Session,
        user_id: int,
        workout_plan_id: int,
        workout_date,
        status: str,
        reminder_time: Optional[str],
    ) -> ScheduledWorkout:
        item = ScheduledWorkout(
            user_id=user_id,
            workout_plan_id=workout_plan_id,
            workout_date=workout_date,
            status=status,
            reminder_time=reminder_time,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item

    @staticmethod
    def create_exercise_session(
        db: Session,
        user_id: int,
        exercise_type: str,
        reps: int,
        duration_seconds: int,
        average_knee_angle: Optional[float],
    ) -> ExerciseSession:
        session = ExerciseSession(
            user_id=user_id,
            exercise_type=exercise_type,
            reps=reps,
            duration_seconds=duration_seconds,
            average_knee_angle=average_knee_angle,
        )
        db.add(session)
        db.commit()
        db.refresh(session)
        return session

    @staticmethod
    def list_exercise_sessions(db: Session, user_id: int) -> List[ExerciseSession]:
        return (
            db.query(ExerciseSession)
            .filter(ExerciseSession.user_id == user_id)
            .order_by(ExerciseSession.created_at.desc())
            .all()
        )
