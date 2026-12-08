"""Authentication routes: email/password register, login, logout, profile, and password management."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.dependencies import get_current_token_payload, get_current_user
from app.core.security import (
    create_access_token,
    generate_password_reset_token,
    hash_password,
    hash_reset_token,
    verify_password,
)
from app.database.database import get_db
from app.database.models import User
from app.database.schemas import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserOut,
)
from app.repositories.user_repository import UserRepository
from app.services.email_service import EmailService
from app.utils.responses import AppError, success_response

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    existing = UserRepository.get_by_email(db, payload.email)
    if existing is not None:
        raise AppError(
            message="An account with this email already exists.",
            status_code=status.HTTP_409_CONFLICT,
            errors={"email": "Email is already registered"},
        )

    pw_hash = hash_password(payload.password)
    user = UserRepository.create_user(
        db=db,
        full_name=payload.full_name,
        email=payload.email,
        password_hash=pw_hash,
        auth_provider="local",
        role="user",
    )

    settings = get_settings()
    token, _, _ = create_access_token(subject=user.id)
    user_data = UserOut.model_validate(user).model_dump(mode="json")

    return success_response(
        message="User registered successfully",
        data={
            "access_token": token,
            "token_type": "bearer",
            "expires_in_minutes": settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES,
            "user": user_data,
        },
        status_code=status.HTTP_201_CREATED,
    )


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = UserRepository.get_by_email(db, payload.email)
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(
            message="Invalid email or password.",
            status_code=status.HTTP_401_UNAUTHORIZED,
            errors={"auth": "Invalid credentials"},
        )

    settings = get_settings()
    token, _, _ = create_access_token(subject=user.id)
    user_data = UserOut.model_validate(user).model_dump(mode="json")

    return success_response(
        message="Login successful",
        data={
            "access_token": token,
            "token_type": "bearer",
            "expires_in_minutes": settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES,
            "user": user_data,
        },
    )


@router.post("/logout")
def logout(
    token_payload: dict = Depends(get_current_token_payload),
    db: Session = Depends(get_db),
):
    jti = token_payload.get("jti")
    exp = token_payload.get("exp")
    if jti and exp:
        expires_at = datetime.fromtimestamp(int(exp), tz=timezone.utc)
        UserRepository.revoke_token(db, jti=jti, expires_at=expires_at)

    return success_response(message="Logged out successfully", data={})


@router.get("/me")
def get_me(current_user: User = Depends(get_current_user)):
    return success_response(
        message="Authenticated user retrieved successfully",
        data=UserOut.model_validate(current_user).model_dump(mode="json"),
    )


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    token_payload: dict = Depends(get_current_token_payload),
    db: Session = Depends(get_db),
):
    """Verify current password and update the user's bcrypt password hash."""
    if not verify_password(payload.current_password, current_user.password_hash):
        raise AppError(
            message="Current password is incorrect.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"current_password": "Incorrect current password"},
        )

    if verify_password(payload.new_password, current_user.password_hash):
        raise AppError(
            message="New password must be different from your current password.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"new_password": "Must differ from current password"},
        )

    UserRepository.update_password_hash(db, current_user, hash_password(payload.new_password))

    # Issue a fresh access token and revoke the previous one for session hygiene
    old_jti = token_payload.get("jti")
    old_exp = token_payload.get("exp")
    if old_jti and old_exp:
        UserRepository.revoke_token(
            db, jti=old_jti, expires_at=datetime.fromtimestamp(int(old_exp), tz=timezone.utc)
        )
    new_token, _, _ = create_access_token(subject=current_user.id)
    settings = get_settings()

    return success_response(
        message="Password updated successfully",
        data={
            "access_token": new_token,
            "token_type": "bearer",
            "expires_in_minutes": settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES,
        },
    )


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Initiate a single-use expiring password reset flow via configured SMTP email delivery."""
    settings = get_settings()
    email_configured = EmailService.is_configured()
    user = UserRepository.get_by_email(db, payload.email)

    delivery_sent = False
    if user is not None:
        raw_token, token_hash = generate_password_reset_token()
        expires_at = datetime.now(timezone.utc) + timedelta(
            minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
        )
        UserRepository.create_password_reset_token(
            db=db,
            user_id=user.id,
            token_hash=token_hash,
            expires_at=expires_at,
        )
        result = EmailService.send_password_reset_email(
            recipient_email=user.email,
            recipient_name=user.full_name,
            reset_token=raw_token,
            expires_minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
        )
        delivery_sent = result.sent

    return success_response(
        message=(
            "If an account exists for that email, password reset instructions have been sent."
            if email_configured
            else "Password reset token created, but SMTP email delivery is not configured yet on the server."
        ),
        data={
            "email_delivery_configured": email_configured,
            "email_sent": delivery_sent,
        },
    )


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Validate an expiring single-use reset token and update user password."""
    token_hash = hash_reset_token(payload.token)
    record = UserRepository.get_valid_password_reset_token(db, token_hash)
    if record is None:
        raise AppError(
            message="Password reset token is invalid, expired, or has already been used.",
            status_code=status.HTTP_400_BAD_REQUEST,
            errors={"token": "Invalid or expired reset token"},
        )

    user = UserRepository.get_by_id(db, record.user_id)
    if user is None:
        raise AppError(
            message="Account associated with reset token was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            errors={"token": "Account not found"},
        )

    UserRepository.update_password_hash(db, user, hash_password(payload.new_password))
    UserRepository.mark_password_reset_token_used(db, record)

    return success_response(
        message="Password has been reset successfully. You can now sign in with your new password.",
        data={},
    )
