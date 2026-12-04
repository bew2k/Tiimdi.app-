"""JWT authentication, password hashing (bcrypt), role-based access control and demo accounts."""
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request

from . import db
from .config import DEMO_ACCOUNTS, JWT_ALG, JWT_EXPIRE_HOURS, JWT_SECRET

ROLES = ("user", "business", "mod", "admin")
STAFF_ROLES = ("mod", "admin")

# Signing secret. If JWT_SECRET is unset, a random temporary one is used until the DB starts,
# then db.init_db() swaps in this install's permanent secret (set_secret).
_secret = JWT_SECRET or secrets.token_urlsafe(48)


def set_secret(value: str) -> None:
    global _secret
    _secret = value


# ---------------------------------------------------------------- demo accounts (local demos)
# The only place where demo accounts are listed: seeding (db.seed_users), locking with
# DEMO_ACCOUNTS=0 and the quick-login buttons (GET /auth/demo-accounts) all take the list from here.
DEMO_ENABLED = DEMO_ACCOUNTS
DEMO_USERS = (
    {"username": "student", "email": "student@tiimdi.kz", "display_name": "Студент",
     "password": "Stud1234!", "role": "user", "label": "🎓 Студент"},
    {"username": "business", "email": "biz@tiimdi.kz", "display_name": "Бизнес",
     "password": "Biz12345!", "role": "business", "label": "🍽️ Ресторан"},
    {"username": "moderator", "email": "mod@tiimdi.kz", "display_name": "Модератор",
     "password": "Mod12345!", "role": "mod", "label": "🛡️ Модератор"},
    {"username": "admin", "email": "admin@tiimdi.kz", "display_name": "Администратор",
     "password": "Admin123!", "role": "admin", "label": "⚙️ Админ + API"},
)
DEMO_LOCKED_HASH = "!demo-disabled"   # not a bcrypt hash: no password ever matches it


def is_demo_staff(username: str) -> bool:
    """Demo moderator or admin account (their passwords are public, from the docs)."""
    return DEMO_ENABLED and any(u["username"] == username and u["role"] in STAFF_ROLES for u in DEMO_USERS)


def via_public_tunnel(request: Request) -> bool:
    """The request came from the internet through the Cloudflare tunnel (the phone link).

    Cloudflare itself adds the CF-Connecting-IP and CF-Ray headers to every request and overwrites
    any sent by the client, so they cannot be removed to pretend to be the local machine.
    """
    return bool(request.headers.get("cf-connecting-ip") or request.headers.get("cf-ray"))


# ---------------------------------------------------------------- passwords and tokens
def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: int, role: str) -> str:
    """Create a signed HS256 JWT access token."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=JWT_EXPIRE_HOURS)).timestamp()),
    }
    return jwt.encode(payload, _secret, algorithm=JWT_ALG)


def decode_token(token: str) -> dict:
    """Decode and validate a JWT access token."""
    try:
        return jwt.decode(token, _secret, algorithms=[JWT_ALG])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Срок действия токена истёк")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Недействительный токен")


def _extract_bearer(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return None


async def get_optional_user(request: Request) -> dict | None:
    """Return the authenticated user dict if a valid Bearer token is present, else None."""
    token = _extract_bearer(request)
    if not token:
        return None
    payload = decode_token(token)
    try:
        user_id = int(payload["sub"])
    except (KeyError, ValueError, TypeError):
        raise HTTPException(401, "Некорректный токен")
    user = await db.get_user_by_id(user_id)
    if not user:
        raise HTTPException(401, "Пользователь не найден")
    if user.pop("disabled", False):            # demo account locked (DEMO_ACCOUNTS=0): old tokens are invalid
        raise HTTPException(401, "Аккаунт отключён")
    valid_after = user.pop("tokens_valid_after", None)
    if valid_after is not None and int(payload.get("iat", 0)) < int(valid_after.timestamp()):
        raise HTTPException(401, "Сессия устарела, войдите заново")
    if is_demo_staff(user["username"]) and via_public_tunnel(request):
        raise HTTPException(403, "Демо-кабинеты модератора и админа открываются только на ноутбуке")
    return user


async def get_current_user(request: Request) -> dict:
    """Require a valid JWT Bearer token and return the current user."""
    user = await get_optional_user(request)
    if not user:
        raise HTTPException(401, "Требуется авторизация")
    return user


def require_roles(*allowed_roles: str):
    """FastAPI dependency enforcing that the authenticated user has one of `allowed_roles`."""
    async def _dep(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in allowed_roles:
            raise HTTPException(403, "Недостаточно прав")
        return user
    return _dep
