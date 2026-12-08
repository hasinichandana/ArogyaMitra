"""Comprehensive tests for email/password JWT auth, password change/reset, revocation, and isolation."""

from datetime import datetime, timedelta, timezone

from app.core.security import (
    create_access_token,
    generate_password_reset_token,
    hash_reset_token,
)
from app.database.database import get_db
from app.database.models import PasswordResetToken, User
from app.main import app


def _auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_public_endpoints_and_missing_token_protection(test_client):
    assert test_client.get("/api/v1/health").status_code == 200
    assert test_client.get("/health").status_code == 200

    # Removed Firebase routes must no longer exist
    assert test_client.post("/api/v1/auth/firebase/sync").status_code in (404, 405)

    for path in (
        "/api/v1/auth/me",
        "/api/v1/nutrition/summary",
        "/api/v1/workouts",
        "/api/v1/progress/dashboard",
        "/api/v1/profile",
        "/api/v1/diet-plans",
        "/api/v1/ai/chat/history",
    ):
        r = test_client.get(path)
        assert r.status_code == 401, f"Expected 401 on {path}, got {r.status_code}"


def test_registration_login_validation_duplicate_and_revocation(test_client):
    # Weak password rejected cleanly
    weak = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice", "email": "alice.jwt@example.com", "password": "onlyletters"},
    )
    assert weak.status_code == 422

    # Valid registration assigns default role='user'
    reg = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice JWT", "email": "alice.jwt@example.com", "password": "StrongPass123"},
    )
    assert reg.status_code == 201
    token = reg.json()["data"]["access_token"]
    assert reg.json()["data"]["user"]["role"] == "user"
    assert "firebase_uid" not in reg.json()["data"]["user"]

    # Duplicate email rejected cleanly
    dup = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice Two", "email": "alice.jwt@example.com", "password": "StrongPass123"},
    )
    assert dup.status_code == 409

    # Wrong password rejected
    bad_login = test_client.post(
        "/api/v1/auth/login",
        json={"email": "alice.jwt@example.com", "password": "WrongPassword99"},
    )
    assert bad_login.status_code == 401

    # Valid login works
    good_login = test_client.post(
        "/api/v1/auth/login",
        json={"email": "alice.jwt@example.com", "password": "StrongPass123"},
    )
    assert good_login.status_code == 200
    login_token = good_login.json()["data"]["access_token"]

    # Protected endpoint works before logout
    me = test_client.get("/api/v1/auth/me", headers=_auth_headers(login_token))
    assert me.status_code == 200
    assert me.json()["data"]["email"] == "alice.jwt@example.com"

    # Logout revokes JWT; protected calls fail with 401 afterwards
    lo = test_client.post("/api/v1/auth/logout", headers=_auth_headers(login_token))
    assert lo.status_code == 200
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers(login_token)).status_code == 401

    # Still valid initial token remains usable until expired/logged out, expired JWT rejected
    expired_token, _, _ = create_access_token(
        subject=reg.json()["data"]["user"]["id"],
        expires_minutes=-5,
    )
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers(expired_token)).status_code == 401
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers("malformed.jwt.value")).status_code == 401
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers(token)).status_code == 200


def test_change_password_and_single_use_forgot_reset_password_flow(test_client, monkeypatch):
    reg = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "Bob Reset", "email": "bob.reset@example.com", "password": "InitPass123"},
    )
    assert reg.status_code == 201
    token = reg.json()["data"]["access_token"]
    user_id = reg.json()["data"]["user"]["id"]

    # Wrong current password rejected
    bad_cp = test_client.post(
        "/api/v1/auth/change-password",
        headers=_auth_headers(token),
        json={"current_password": "WrongInit99", "new_password": "UpdatedPass456"},
    )
    assert bad_cp.status_code == 400

    # Valid password change rotates token & revokes old token
    good_cp = test_client.post(
        "/api/v1/auth/change-password",
        headers=_auth_headers(token),
        json={"current_password": "InitPass123", "new_password": "UpdatedPass456"},
    )
    assert good_cp.status_code == 200
    new_token = good_cp.json()["data"]["access_token"]
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers(token)).status_code == 401
    assert test_client.get("/api/v1/auth/me", headers=_auth_headers(new_token)).status_code == 200

    # Old password fails, new password succeeds
    assert (
        test_client.post(
            "/api/v1/auth/login",
            json={"email": "bob.reset@example.com", "password": "InitPass123"},
        ).status_code
        == 401
    )
    assert (
        test_client.post(
            "/api/v1/auth/login",
            json={"email": "bob.reset@example.com", "password": "UpdatedPass456"},
        ).status_code
        == 200
    )

    # Capture reset token through monkeypatched EmailService (never exposed in HTTP response)
    captured = {}

    def fake_send(recipient_email, recipient_name, reset_token, expires_minutes):
        captured["email"] = recipient_email
        captured["token"] = reset_token
        from app.services.email_service import EmailDeliveryResult

        return EmailDeliveryResult(configured=True, sent=True, detail="mocked")

    monkeypatch.setattr("app.api.routes.auth.EmailService.is_configured", lambda: True)
    monkeypatch.setattr("app.api.routes.auth.EmailService.send_password_reset_email", fake_send)

    fp = test_client.post("/api/v1/auth/forgot-password", json={"email": "bob.reset@example.com"})
    assert fp.status_code == 200
    assert fp.json()["data"]["email_sent"] is True
    raw_reset_token = captured["token"]
    assert raw_reset_token not in fp.text

    # Single-use reset succeeds
    rp = test_client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "FinalReset789"},
    )
    assert rp.status_code == 200

    # Reusing the same reset token must fail
    rp_reuse = test_client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "AnotherPass111"},
    )
    assert rp_reuse.status_code == 400

    # Expired reset token must fail
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        expired_raw, expired_hash = generate_password_reset_token()
        db.add(
            PasswordResetToken(
                user_id=user_id,
                token_hash=expired_hash,
                expires_at=datetime.now(timezone.utc) - timedelta(minutes=5),
            )
        )
        db.commit()
    finally:
        db.close()

    rp_exp = test_client.post(
        "/api/v1/auth/reset-password",
        json={"token": expired_raw, "new_password": "AnotherPass222"},
    )
    assert rp_exp.status_code == 400

    # New password works for login
    final_login = test_client.post(
        "/api/v1/auth/login",
        json={"email": "bob.reset@example.com", "password": "FinalReset789"},
    )
    assert final_login.status_code == 200


def test_role_preservation_and_cross_user_isolation(test_client):
    u1 = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "User One", "email": "u1.iso@example.com", "password": "UserPass123"},
    ).json()["data"]
    u2 = test_client.post(
        "/api/v1/auth/register",
        json={"full_name": "User Two", "email": "u2.iso@example.com", "password": "UserPass123"},
    ).json()["data"]

    # Elevate u1 role directly in DB to verify backend respects stored role rather than frontend payload
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        user1 = db.query(User).filter(User.id == u1["user"]["id"]).first()
        user1.role = "coach"
        db.commit()
    finally:
        db.close()

    relogin = test_client.post(
        "/api/v1/auth/login",
        json={"email": "u1.iso@example.com", "password": "UserPass123"},
    )
    assert relogin.json()["data"]["user"]["role"] == "coach"

    # Cross-user nutrition isolation
    test_client.post(
        "/api/v1/nutrition/custom-food",
        headers=_auth_headers(u1["access_token"]),
        json={
            "name": "Coach Secret Shake",
            "serving_size": "1 glass",
            "calories": 220,
            "protein": 24,
            "carbohydrates": 18,
            "fats": 5,
        },
    )
    u2_foods = test_client.get(
        "/api/v1/nutrition/search?q=Coach%20Secret%20Shake",
        headers=_auth_headers(u2["access_token"]),
    )
    assert u2_foods.status_code == 200
    assert len(u2_foods.json()["data"]) == 0
