"""Water hydration, steps, sleep, body measurements, streaks, achievements, and reminders service."""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import status
from sqlalchemy.orm import Session

from app.database.models import (
    BodyMeasurement,
    FoodLog,
    NotificationLog,
    ReminderPreference,
    SleepLog,
    StepLog,
    User,
    UserAchievement,
    UserProfile,
    UserStreak,
    WaterLog,
    WeightLog,
    WorkoutLog,
)
from app.repositories.user_repository import UserRepository
from app.utils.responses import AppError

DEFAULT_REMINDERS = [
    {"reminder_type": "workout", "reminder_time": "07:00", "label": "Daily Workout Session"},
    {"reminder_type": "meal", "reminder_time": "13:00", "label": "Log Lunch & Track Macros"},
    {"reminder_type": "water", "reminder_time": "10:30", "label": "Hydration Check-In"},
    {"reminder_type": "sleep", "reminder_time": "22:30", "label": "Wind Down for Sleep Goal"},
    {"reminder_type": "activity", "reminder_time": "18:00", "label": "Daily Step Goal Check"},
    {"reminder_type": "coach", "reminder_time": "08:30", "label": "AI Coach Daily Action Plan"},
]


def recommend_hydration_goal_ml(profile: UserProfile) -> Tuple[int, str]:
    """Compute personalized hydration target from user preference or weight without claiming medical prescription."""
    if profile.daily_water_goal_ml:
        return int(profile.daily_water_goal_ml), "Custom user hydration target"
    if profile.weight_kg:
        # General wellness heuristic ~35 ml per kg, bounded safely for everyday adults
        est = int(round((profile.weight_kg * 35) / 50) * 50)
        bounded = max(1800, min(4200, est))
        return bounded, f"Estimated from body weight ({profile.weight_kg} kg × 35 ml/kg; adjust for climate & activity)"
    return 2500, "General adult baseline (set your weight or customize your own goal)"


def _compute_consecutive_streak(dates: List[date], today: date) -> Tuple[int, int]:
    """Return (current_streak, longest_streak) from a sorted/unsorted list of dates."""
    if not dates:
        return 0, 0
    unique_dates = sorted(set(dates))

    longest = 1
    run = 1
    for i in range(1, len(unique_dates)):
        if (unique_dates[i] - unique_dates[i - 1]).days == 1:
            run += 1
            longest = max(longest, run)
        else:
            run = 1

    # Current streak is active if logged today or yesterday
    current = 0
    cursor = today if today in unique_dates else (today - timedelta(days=1))
    date_set = set(unique_dates)
    while cursor in date_set:
        current += 1
        cursor = cursor - timedelta(days=1)

    return current, longest


class WellnessService:
    """Manages hydration, steps, sleep, measurements, streaks, achievements, and reminders."""

    # ------------------------------------------------------------------
    # WATER TRACKER
    # ------------------------------------------------------------------
    def get_water_summary(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        goal_ml, goal_note = recommend_hydration_goal_ml(profile)

        logs = (
            db.query(WaterLog)
            .filter(WaterLog.user_id == user.id)
            .order_by(WaterLog.logged_at.desc(), WaterLog.id.desc())
            .limit(300)
            .all()
        )
        today = datetime.now(timezone.utc).date()
        today_ml = sum(l.amount_ml for l in logs if l.logged_at.date() == today)

        weekly = []
        for offset in range(6, -1, -1):
            d = today - timedelta(days=offset)
            day_total = sum(l.amount_ml for l in logs if l.logged_at.date() == d)
            weekly.append({"date": d.isoformat(), "amount_ml": day_total, "goal_ml": goal_ml})

        return {
            "date": today.isoformat(),
            "goal_ml": goal_ml,
            "goal_note": goal_note,
            "today_ml": today_ml,
            "remaining_ml": max(0, goal_ml - today_ml),
            "progress_pct": min(100.0, round((today_ml / max(goal_ml, 1)) * 100.0, 1)),
            "weekly_history": weekly,
            "logs": [
                {
                    "id": l.id,
                    "amount_ml": l.amount_ml,
                    "logged_at": l.logged_at.isoformat(),
                }
                for l in logs[:25]
            ],
        }

    def add_water_log(self, db: Session, user: User, amount_ml: int) -> WaterLog:
        entry = WaterLog(user_id=user.id, amount_ml=amount_ml)
        db.add(entry)
        db.commit()
        db.refresh(entry)
        self.refresh_streaks_and_achievements(db, user.id)
        return entry

    def delete_water_log(self, db: Session, user: User, log_id: int) -> None:
        entry = (
            db.query(WaterLog)
            .filter(WaterLog.id == log_id, WaterLog.user_id == user.id)
            .first()
        )
        if entry is None:
            raise AppError(
                message="Water log not found.",
                status_code=status.HTTP_404_NOT_FOUND,
                errors={"water_log_id": "Not found"},
            )
        db.delete(entry)
        db.commit()

    def update_water_goal(self, db: Session, user: User, goal_ml: int) -> int:
        profile = UserRepository.get_or_create_profile(db, user.id)
        profile.daily_water_goal_ml = goal_ml
        db.commit()
        return goal_ml

    # ------------------------------------------------------------------
    # STEPS & SLEEP TRACKING
    # ------------------------------------------------------------------
    def get_steps_summary(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        goal = profile.daily_step_goal or 8000
        logs = (
            db.query(StepLog)
            .filter(StepLog.user_id == user.id)
            .order_by(StepLog.step_date.desc(), StepLog.id.desc())
            .limit(120)
            .all()
        )
        today = datetime.now(timezone.utc).date()
        today_steps = sum(l.steps for l in logs if l.step_date == today)

        weekly = []
        for offset in range(6, -1, -1):
            d = today - timedelta(days=offset)
            day_steps = sum(l.steps for l in logs if l.step_date == d)
            weekly.append({"date": d.isoformat(), "steps": day_steps, "goal": goal})

        return {
            "date": today.isoformat(),
            "daily_goal": goal,
            "today_steps": today_steps,
            "progress_pct": min(100.0, round((today_steps / max(goal, 1)) * 100.0, 1)),
            "weekly_history": weekly,
            "logs": [
                {
                    "id": l.id,
                    "steps": l.steps,
                    "step_date": str(l.step_date),
                    "source": l.source,
                    "device_name": l.device_name,
                    "created_at": l.created_at.isoformat(),
                }
                for l in logs[:30]
            ],
        }

    def log_steps(
        self,
        db: Session,
        user: User,
        steps: int,
        step_date: Optional[date] = None,
        source: str = "manual",
        device_name: Optional[str] = None,
    ) -> StepLog:
        entry = StepLog(
            user_id=user.id,
            steps=steps,
            step_date=step_date or datetime.now(timezone.utc).date(),
            source=source,
            device_name=device_name,
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        self.refresh_streaks_and_achievements(db, user.id)
        return entry

    def get_sleep_summary(self, db: Session, user: User) -> Dict[str, Any]:
        profile = UserRepository.get_or_create_profile(db, user.id)
        goal = profile.sleep_goal_hours or 7.5
        logs = (
            db.query(SleepLog)
            .filter(SleepLog.user_id == user.id)
            .order_by(SleepLog.sleep_date.desc(), SleepLog.id.desc())
            .limit(120)
            .all()
        )
        today = datetime.now(timezone.utc).date()
        latest = logs[0] if logs else None

        weekly = []
        for offset in range(6, -1, -1):
            d = today - timedelta(days=offset)
            day_logs = [l for l in logs if l.sleep_date == d]
            hours = round(sum(l.duration_hours for l in day_logs), 2)
            weekly.append({"date": d.isoformat(), "duration_hours": hours, "goal": goal})

        valid_days = [w["duration_hours"] for w in weekly if w["duration_hours"] > 0]
        avg_hours = round(sum(valid_days) / len(valid_days), 2) if valid_days else 0.0

        return {
            "sleep_goal_hours": goal,
            "latest_sleep_hours": latest.duration_hours if latest else None,
            "weekly_average_hours": avg_hours,
            "weekly_history": weekly,
            "logs": [
                {
                    "id": l.id,
                    "duration_hours": l.duration_hours,
                    "sleep_date": str(l.sleep_date),
                    "quality_rating": l.quality_rating,
                    "source": l.source,
                    "notes": l.notes,
                    "created_at": l.created_at.isoformat(),
                }
                for l in logs[:30]
            ],
        }

    def log_sleep(
        self,
        db: Session,
        user: User,
        duration_hours: float,
        sleep_date: Optional[date] = None,
        quality_rating: Optional[int] = None,
        source: str = "manual",
        notes: Optional[str] = None,
    ) -> SleepLog:
        entry = SleepLog(
            user_id=user.id,
            duration_hours=duration_hours,
            sleep_date=sleep_date or datetime.now(timezone.utc).date(),
            quality_rating=quality_rating,
            source=source,
            notes=notes,
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        self.refresh_streaks_and_achievements(db, user.id)
        return entry

    # ------------------------------------------------------------------
    # BODY MEASUREMENTS
    # ------------------------------------------------------------------
    def add_measurement(self, db: Session, user: User, data: Dict[str, Any]) -> BodyMeasurement:
        entry = BodyMeasurement(user_id=user.id, **data)
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry

    def list_measurements(self, db: Session, user: User) -> List[Dict[str, Any]]:
        rows = (
            db.query(BodyMeasurement)
            .filter(BodyMeasurement.user_id == user.id)
            .order_by(BodyMeasurement.measured_at.desc(), BodyMeasurement.id.desc())
            .limit(50)
            .all()
        )
        return [
            {
                "id": r.id,
                "waist_cm": r.waist_cm,
                "chest_cm": r.chest_cm,
                "hip_cm": r.hip_cm,
                "arm_cm": r.arm_cm,
                "thigh_cm": r.thigh_cm,
                "notes": r.notes,
                "measured_at": r.measured_at.isoformat(),
            }
            for r in rows
        ]

    # ------------------------------------------------------------------
    # STREAKS & ACHIEVEMENTS (Strictly from stored records)
    # ------------------------------------------------------------------
    def refresh_streaks_and_achievements(self, db: Session, user_id: int) -> Dict[str, Any]:
        today = datetime.now(timezone.utc).date()

        workout_logs = (
            db.query(WorkoutLog)
            .filter(WorkoutLog.user_id == user_id, WorkoutLog.completed.is_(True))
            .all()
        )
        workout_dates = [w.scheduled_date for w in workout_logs]
        w_cur, w_long = _compute_consecutive_streak(workout_dates, today)

        food_dates = [
            f.logged_at.date()
            for f in db.query(FoodLog).filter(FoodLog.user_id == user_id).all()
        ]
        water_dates = [
            w.logged_at.date()
            for w in db.query(WaterLog).filter(WaterLog.user_id == user_id).all()
        ]
        step_dates = [
            s.step_date
            for s in db.query(StepLog).filter(StepLog.user_id == user_id).all()
        ]
        sleep_dates = [
            s.sleep_date
            for s in db.query(SleepLog).filter(SleepLog.user_id == user_id).all()
        ]
        weight_dates = [
            w.logged_at.date()
            for w in db.query(WeightLog).filter(WeightLog.user_id == user_id).all()
        ]

        all_activity_dates = (
            workout_dates + food_dates + water_dates + step_dates + sleep_dates + weight_dates
        )
        l_cur, l_long = _compute_consecutive_streak(all_activity_dates, today)

        streak = db.query(UserStreak).filter(UserStreak.user_id == user_id).first()
        changed = False
        if streak is None:
            streak = UserStreak(user_id=user_id)
            db.add(streak)
            changed = True

        new_longest_w = max(streak.longest_workout_streak or 0, w_long)
        new_longest_l = max(streak.longest_logging_streak or 0, l_long)
        last_w = max(workout_dates) if workout_dates else None
        last_l = max(all_activity_dates) if all_activity_dates else None

        if (
            streak.current_workout_streak != w_cur
            or streak.longest_workout_streak != new_longest_w
            or streak.current_logging_streak != l_cur
            or streak.longest_logging_streak != new_longest_l
            or streak.last_workout_date != last_w
            or streak.last_log_date != last_l
        ):
            streak.current_workout_streak = w_cur
            streak.longest_workout_streak = new_longest_w
            streak.current_logging_streak = l_cur
            streak.longest_logging_streak = new_longest_l
            streak.last_workout_date = last_w
            streak.last_log_date = last_l
            changed = True

        # Evaluate safe, verified milestone badges
        existing_codes = {
            a.badge_code
            for a in db.query(UserAchievement).filter(UserAchievement.user_id == user_id).all()
        }
        candidates = []
        total_workouts = len(workout_logs)
        distinct_active_days = len(set(all_activity_dates))

        if total_workouts >= 1:
            candidates.append(
                ("first_workout", "First Workout Completed", "Completed your first logged workout session.")
            )
        if total_workouts >= 5:
            candidates.append(
                ("five_workouts", "Five Workouts Strong", "Completed 5 workouts with steady consistency.")
            )
        if total_workouts >= 10:
            candidates.append(
                ("ten_workouts", "Ten Workout Milestone", "Completed 10 training sessions.")
            )
        if l_long >= 7:
            candidates.append(
                ("seven_day_logging_streak", "7-Day Tracking Streak", "Logged fitness, food, or wellness activity for 7 consecutive days.")
            )
        if len(set(water_dates)) >= 5:
            candidates.append(
                ("hydration_habit", "Hydration Builder", "Tracked daily water intake across 5+ days.")
            )
        if distinct_active_days >= 30:
            candidates.append(
                ("monthly_consistent_tracker", "30-Day Consistency", "Recorded healthy habits across 30 distinct days.")
            )

        for code, title, desc in candidates:
            if code not in existing_codes:
                db.add(
                    UserAchievement(
                        user_id=user_id,
                        badge_code=code,
                        title=title,
                        description=desc,
                    )
                )
                changed = True

        if changed:
            db.commit()
            db.refresh(streak)
        achievements = (
            db.query(UserAchievement)
            .filter(UserAchievement.user_id == user_id)
            .order_by(UserAchievement.earned_at.desc())
            .all()
        )
        return {
            "streaks": {
                "current_workout_streak": streak.current_workout_streak,
                "longest_workout_streak": streak.longest_workout_streak,
                "current_logging_streak": streak.current_logging_streak,
                "longest_logging_streak": streak.longest_logging_streak,
                "last_workout_date": str(streak.last_workout_date) if streak.last_workout_date else None,
                "last_log_date": str(streak.last_log_date) if streak.last_log_date else None,
            },
            "achievements": [
                {
                    "id": a.id,
                    "badge_code": a.badge_code,
                    "title": a.title,
                    "description": a.description,
                    "earned_at": a.earned_at.isoformat(),
                }
                for a in achievements
            ],
        }

    # ------------------------------------------------------------------
    # SMART REMINDERS & NOTIFICATION HISTORY
    # ------------------------------------------------------------------
    def get_or_init_reminders(self, db: Session, user: User) -> List[Dict[str, Any]]:
        rows = (
            db.query(ReminderPreference)
            .filter(ReminderPreference.user_id == user.id)
            .all()
        )
        existing_types = {r.reminder_type for r in rows}
        added = False
        for default in DEFAULT_REMINDERS:
            if default["reminder_type"] not in existing_types:
                db.add(ReminderPreference(user_id=user.id, **default, enabled=False))
                added = True
        if added:
            db.commit()
            rows = (
                db.query(ReminderPreference)
                .filter(ReminderPreference.user_id == user.id)
                .all()
            )
        rows.sort(key=lambda r: r.reminder_type)
        return [
            {
                "id": r.id,
                "reminder_type": r.reminder_type,
                "enabled": r.enabled,
                "reminder_time": r.reminder_time,
                "timezone": r.timezone,
                "label": r.label,
                "updated_at": r.updated_at.isoformat(),
            }
            for r in rows
        ]

    def update_reminder(self, db: Session, user: User, data: Dict[str, Any]) -> Dict[str, Any]:
        pref = (
            db.query(ReminderPreference)
            .filter(
                ReminderPreference.user_id == user.id,
                ReminderPreference.reminder_type == data["reminder_type"],
            )
            .first()
        )
        if pref is None:
            pref = ReminderPreference(user_id=user.id, **data)
            db.add(pref)
        else:
            pref.enabled = data["enabled"]
            pref.reminder_time = data["reminder_time"]
            pref.timezone = data["timezone"]
            if data.get("label") is not None:
                pref.label = data["label"]
        db.commit()
        db.refresh(pref)
        return {
            "id": pref.id,
            "reminder_type": pref.reminder_type,
            "enabled": pref.enabled,
            "reminder_time": pref.reminder_time,
            "timezone": pref.timezone,
            "label": pref.label,
            "updated_at": pref.updated_at.isoformat(),
        }

    def log_notification(
        self,
        db: Session,
        user: User,
        reminder_type: str,
        title: str,
        body: str,
        status_label: str = "sent",
    ) -> Dict[str, Any]:
        # Prevent duplicate notifications of same type+title within last 30 minutes
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=30)
        recent_dup = (
            db.query(NotificationLog)
            .filter(
                NotificationLog.user_id == user.id,
                NotificationLog.reminder_type == reminder_type,
                NotificationLog.title == title,
                NotificationLog.created_at >= cutoff,
            )
            .first()
        )
        if recent_dup is not None:
            return {
                "id": recent_dup.id,
                "reminder_type": recent_dup.reminder_type,
                "title": recent_dup.title,
                "body": recent_dup.body,
                "status": "deduplicated",
                "created_at": recent_dup.created_at.isoformat(),
            }

        entry = NotificationLog(
            user_id=user.id,
            reminder_type=reminder_type,
            title=title,
            body=body,
            status=status_label,
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return {
            "id": entry.id,
            "reminder_type": entry.reminder_type,
            "title": entry.title,
            "body": entry.body,
            "status": entry.status,
            "created_at": entry.created_at.isoformat(),
        }

    def list_notification_history(self, db: Session, user: User) -> List[Dict[str, Any]]:
        rows = (
            db.query(NotificationLog)
            .filter(NotificationLog.user_id == user.id)
            .order_by(NotificationLog.created_at.desc(), NotificationLog.id.desc())
            .limit(40)
            .all()
        )
        return [
            {
                "id": r.id,
                "reminder_type": r.reminder_type,
                "title": r.title,
                "body": r.body,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
