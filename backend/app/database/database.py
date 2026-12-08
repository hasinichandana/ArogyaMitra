"""SQLAlchemy database engine, session management, and initialization."""

from contextlib import contextmanager
import os
from pathlib import Path
import tempfile
import time
from typing import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy models."""


def _build_engine(database_url: str) -> Engine:
    connect_args = {}
    pool_kwargs = {}
    if database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
        # Ensure parent directory exists for file-based SQLite databases
        if database_url.startswith("sqlite:///") and ":memory:" not in database_url:
            db_path = Path(database_url.replace("sqlite:///", "", 1))
            if db_path.parent:
                db_path.parent.mkdir(parents=True, exist_ok=True)
            # File SQLite with WAL mode should not cap concurrent FastAPI handlers to 15 QueuePool slots
            pool_kwargs["poolclass"] = NullPool

    engine = create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        future=True,
        **pool_kwargs,
    )

    if database_url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA busy_timeout=15000")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA temp_store=MEMORY")
            cursor.execute("PRAGMA cache_size=-32000")
            cursor.close()

    return engine


settings = get_settings()
engine = _build_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, class_=Session)


def get_db() -> Generator[Session, None, None]:
    """Yield a SQLAlchemy database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _migrate_sqlite_columns(target_engine: Engine) -> None:
    """Safely add newly introduced columns on existing SQLite databases."""
    if not str(target_engine.url).startswith("sqlite"):
        return
    with target_engine.begin() as conn:
        food_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(food_items)").fetchall()
        }
        if food_cols:
            food_migrations = [
                ("category", "VARCHAR(80) NOT NULL DEFAULT 'General'"),
                ("fiber", "FLOAT NOT NULL DEFAULT 0.0"),
                ("sugar", "FLOAT NOT NULL DEFAULT 0.0"),
                ("sodium_mg", "FLOAT NOT NULL DEFAULT 0.0"),
                ("aliases", "TEXT"),
                ("base_unit", "VARCHAR(20) NOT NULL DEFAULT 'serving'"),
                ("base_serving_amount", "FLOAT NOT NULL DEFAULT 1.0"),
                ("base_serving_unit", "VARCHAR(40) NOT NULL DEFAULT 'serving'"),
                ("serving_grams", "FLOAT"),
                ("serving_options_json", "JSON"),
                ("image_url", "VARCHAR(255)"),
                ("data_source", "VARCHAR(120) NOT NULL DEFAULT 'ICMR-NIN / USDA FoodData Central'"),
                ("data_confidence", "VARCHAR(30) NOT NULL DEFAULT 'verified'"),
                ("is_custom", "BOOLEAN NOT NULL DEFAULT 0"),
                ("user_id", "INTEGER REFERENCES users(id) ON DELETE CASCADE"),
            ]
            for col_name, col_def in food_migrations:
                if col_name not in food_cols:
                    conn.exec_driver_sql(f"ALTER TABLE food_items ADD COLUMN {col_name} {col_def}")
            conn.exec_driver_sql(
                "CREATE INDEX IF NOT EXISTS ix_food_items_category ON food_items (category)"
            )
            conn.exec_driver_sql(
                "CREATE INDEX IF NOT EXISTS ix_food_items_user_custom ON food_items (is_custom, user_id)"
            )

        food_log_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(food_logs)").fetchall()
        }
        if food_log_cols:
            for col_name, col_def in [
                ("unit_label", "VARCHAR(40)"),
                ("estimated_grams", "FLOAT"),
                ("sugar", "FLOAT NOT NULL DEFAULT 0.0"),
                ("sodium_mg", "FLOAT NOT NULL DEFAULT 0.0"),
                ("image_url", "VARCHAR(255)"),
            ]:
                if col_name not in food_log_cols:
                    conn.exec_driver_sql(f"ALTER TABLE food_logs ADD COLUMN {col_name} {col_def}")

        product_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(packaged_products)").fetchall()
        }
        if product_cols and "image_url" not in product_cols:
            conn.exec_driver_sql("ALTER TABLE packaged_products ADD COLUMN image_url VARCHAR(500)")

        profile_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(user_profiles)").fetchall()
        }
        if profile_cols:
            if "daily_calorie_goal" not in profile_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE user_profiles ADD COLUMN daily_calorie_goal INTEGER"
                )
            if "daily_protein_goal" not in profile_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE user_profiles ADD COLUMN daily_protein_goal INTEGER"
                )
            if "daily_water_goal_ml" not in profile_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE user_profiles ADD COLUMN daily_water_goal_ml INTEGER"
                )
            if "daily_step_goal" not in profile_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE user_profiles ADD COLUMN daily_step_goal INTEGER DEFAULT 8000"
                )
            if "sleep_goal_hours" not in profile_cols:
                conn.exec_driver_sql(
                    "ALTER TABLE user_profiles ADD COLUMN sleep_goal_hours FLOAT DEFAULT 7.5"
                )

        ex_info = conn.exec_driver_sql("PRAGMA table_info(exercise_items)").fetchall()
        for row in ex_info:
            if row[1] == "image_url" and row[3] == 1:
                from app.database.models import ExerciseItem

                conn.exec_driver_sql("DROP TABLE exercise_items")
                ExerciseItem.__table__.create(bind=conn)
                break

        user_cols = {
            row[1]
            for row in conn.exec_driver_sql("PRAGMA table_info(users)").fetchall()
        }
        if user_cols:
            for col_name, col_def in [
                ("auth_provider", "VARCHAR(40) NOT NULL DEFAULT 'local'"),
                ("role", "VARCHAR(30) NOT NULL DEFAULT 'user'"),
                ("email_verified", "BOOLEAN NOT NULL DEFAULT 0"),
                ("avatar_url", "VARCHAR(500)"),
            ]:
                if col_name not in user_cols:
                    conn.exec_driver_sql(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}")
            # Safely migrate any legacy provider rows to local email/password without deleting records
            conn.exec_driver_sql(
                "UPDATE users SET auth_provider = 'local' WHERE auth_provider != 'local'"
            )


@contextmanager
def startup_lock(lock_name: str = "arogyamitra_startup.lock") -> Generator[None, None, None]:
    """Serialize multi-worker SQLite/ChromaDB cold initialization across processes."""
    lock_path = Path(tempfile.gettempdir()) / lock_name
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o644)
    try:
        if os.name == "nt":
            import msvcrt

            deadline = time.monotonic() + 30.0
            while True:
                try:
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.05)
        else:
            import fcntl

            fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        try:
            if os.name == "nt":
                import msvcrt

                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(fd, fcntl.LOCK_UN)
        except OSError:
            pass
        os.close(fd)


def init_db(target_engine: Engine | None = None) -> None:
    """Create all database tables and apply safe SQLite column additions."""
    from app.database import models  # noqa: F401 - ensure all models are registered

    resolved_engine = target_engine or engine
    with startup_lock("arogyamitra_db_init.lock"):
        Base.metadata.create_all(bind=resolved_engine)
        _migrate_sqlite_columns(resolved_engine)
