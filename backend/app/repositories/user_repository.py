"""User, profile, JWT revocation, and password reset token repository."""

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.database.models import PasswordResetToken, RevokedToken, User, UserProfile


class UserRepository:
    """Data access methods for User, UserProfile, RevokedToken, and PasswordResetToken."""

    @staticmethod
    def get_by_id(db: Session, user_id: int) -> Optional[User]:
        return db.query(User).filter(User.id == user_id).first()

    @staticmethod
    def get_by_email(db: Session, email: str) -> Optional[User]:
        return db.query(User).filter(User.email == email.lower().strip()).first()

    @staticmethod
    def create_user(
        db: Session,
        full_name: str,
        email: str,
        password_hash: str,
        auth_provider: str = "local",
        email_verified: bool = False,
        role: str = "user",
        avatar_url: Optional[str] = None,
    ) -> User:
        user = User(
            full_name=full_name.strip(),
            email=email.lower().strip(),
            password_hash=password_hash,
            auth_provider=auth_provider or "local",
            email_verified=email_verified,
            role=role or "user",
            avatar_url=avatar_url,
        )
        db.add(user)
        db.flush()

        profile = UserProfile(user_id=user.id, available_equipment=[], preferences={})
        db.add(profile)
        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def update_password_hash(db: Session, user: User, new_password_hash: str) -> User:
        user.password_hash = new_password_hash
        user.auth_provider = "local"
        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def create_password_reset_token(
        db: Session,
        user_id: int,
        token_hash: str,
        expires_at: datetime,
    ) -> PasswordResetToken:
        now = datetime.now(timezone.utc)
        # Invalidate any previously issued active reset tokens for this user
        (
            db.query(PasswordResetToken)
            .filter(
                PasswordResetToken.user_id == user_id,
                PasswordResetToken.used_at.is_(None),
            )
            .update({"used_at": now}, synchronize_session=False)
        )
        record = PasswordResetToken(
            user_id=user_id,
            token_hash=token_hash,
            expires_at=expires_at,
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return record

    @staticmethod
    def get_valid_password_reset_token(
        db: Session, token_hash: str
    ) -> Optional[PasswordResetToken]:
        record = (
            db.query(PasswordResetToken)
            .filter(
                PasswordResetToken.token_hash == token_hash,
                PasswordResetToken.used_at.is_(None),
            )
            .first()
        )
        if record is None:
            return None
        expires_at = record.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= datetime.now(timezone.utc):
            return None
        return record

    @staticmethod
    def mark_password_reset_token_used(db: Session, record: PasswordResetToken) -> None:
        record.used_at = datetime.now(timezone.utc)
        db.commit()

    @staticmethod
    def get_or_create_profile(db: Session, user_id: int) -> UserProfile:
        profile = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
        if profile is None:
            profile = UserProfile(user_id=user_id, available_equipment=[], preferences={})
            db.add(profile)
            db.commit()
            db.refresh(profile)
        return profile

    @staticmethod
    def revoke_token(db: Session, jti: str, expires_at: datetime) -> None:
        if db.query(RevokedToken).filter(RevokedToken.jti == jti).first() is None:
            db.add(
                RevokedToken(
                    jti=jti,
                    expires_at=expires_at,
                    revoked_at=datetime.now(timezone.utc),
                )
            )
            db.commit()
