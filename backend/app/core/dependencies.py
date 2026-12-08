"""FastAPI dependencies for JWT authentication, token revocation, RBAC, and rate limiting."""

from collections import defaultdict, deque
from datetime import datetime, timezone
from threading import Lock
from typing import Callable, Deque, Dict

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import TokenValidationError, decode_access_token
from app.database.database import get_db
from app.database.models import RevokedToken, User

bearer_scheme = HTTPBearer(auto_error=False)


class InMemoryRateLimiter:
    """Thread-safe sliding window rate limiter keyed by user ID."""

    def __init__(self) -> None:
        self._buckets: Dict[int, Deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check_rate_limit(self, user_id: int, limit_per_minute: int) -> None:
        now = datetime.now(timezone.utc).timestamp()
        window_start = now - 60.0
        with self._lock:
            bucket = self._buckets[user_id]
            while bucket and bucket[0] < window_start:
                bucket.popleft()
            if len(bucket) >= limit_per_minute:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="AI request rate limit exceeded. Please wait a minute before trying again.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


ai_rate_limiter = InMemoryRateLimiter()


def get_current_token_payload(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> dict:
    """Validate Bearer HS256 JWT and verify it has not been revoked."""
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not credentials.credentials.strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    raw_token = credentials.credentials.strip()
    try:
        payload = decode_access_token(raw_token)
    except TokenValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc

    jti = payload.get("jti")
    if jti and db.query(RevokedToken).filter(RevokedToken.jti == jti).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked. Please log in again.",
        )
    return payload


def get_current_user(
    payload: dict = Depends(get_current_token_payload),
    db: Session = Depends(get_db),
) -> User:
    """Resolve authenticated User from verified JWT payload."""
    sub = payload.get("sub")
    try:
        user_id = int(sub)
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject.",
        ) from exc

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
        )
    return user


def require_role(*allowed_roles: str) -> Callable[[User], User]:
    """Role-based access dependency preserving User.role server-side."""
    normalized = {r.strip().lower() for r in allowed_roles if r.strip()}

    def _checker(current_user: User = Depends(get_current_user)) -> User:
        if (current_user.role or "user").strip().lower() not in normalized:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this resource.",
            )
        return current_user

    return _checker


def enforce_ai_rate_limit(current_user: User = Depends(get_current_user)) -> User:
    """Protect AI endpoints against excessive requests per user."""
    settings = get_settings()
    ai_rate_limiter.check_rate_limit(
        user_id=current_user.id,
        limit_per_minute=settings.AI_RATE_LIMIT_PER_MINUTE,
    )
    return current_user
