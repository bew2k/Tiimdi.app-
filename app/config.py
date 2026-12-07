import os
import re


def _int(name: str, default: int) -> int:
    """Number from an environment variable; empty string or garbage -> default value."""
    try:
        return int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


def _flag(name: str, default: bool) -> bool:
    v = os.getenv(name, "").strip().lower()
    return default if not v else v in ("1", "true", "yes", "on")


DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://tiimdi:tiimdi@localhost:5432/tiimdi")
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
DATA_DIR = os.getenv("DATA_DIR", os.path.join(os.path.dirname(__file__), "..", "data"))
CACHE_TTL = _int("CACHE_TTL", 60)

# Allowed CORS origins (comma-separated). By default only the app's own local address.
_cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000")
CORS_ORIGINS = [o.strip() for o in _cors_raw.split(",") if o.strip()]

# Behind a reverse proxy (nginx, Caddy) the real client IP is in X-Forwarded-For.
# Off by default (False), so X-Forwarded-For cannot be forged when the API is exposed directly.
TRUST_PROXY = _flag("TRUST_PROXY", False)

# --- Authentication (JWT) ---
# Token signing secret. If unset, a random one is generated on first start and stored in the DB
# (table app_secrets): every install has its own, so tokens cannot be forged from a known string.
# The old default value from earlier versions is treated as "not set".
_OLD_DEFAULT_SECRET = "tiimdi-dev-secret-change-in-production"
JWT_SECRET = os.getenv("JWT_SECRET", "").strip()
if JWT_SECRET == _OLD_DEFAULT_SECRET:
    JWT_SECRET = ""
JWT_ALG = "HS256"
JWT_EXPIRE_HOURS = _int("JWT_EXPIRE_HOURS", 72)

# Demo accounts (admin, moderator, business, student) with public passwords, for local demos.
# OFF by default. Set DEMO_ACCOUNTS=1 only on a local machine.
# A server on the internet must run with DEMO_ACCOUNTS=0: the demo accounts are then locked.
DEMO_ACCOUNTS = _flag("DEMO_ACCOUNTS", False)

# Real administrator for a server (optional): created at startup if this login does not exist yet.
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "").strip()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")

# --- AI (see app/ai.py and .env.example) ---
AI_PROVIDER = os.getenv("AI_PROVIDER", "mock")      # mock | openai_compat
AI_BASE_URL = os.getenv("AI_BASE_URL", "")
AI_API_KEY = os.getenv("AI_API_KEY", "")
AI_MODEL = os.getenv("AI_MODEL", "")
AI_TIMEOUT = _float("AI_TIMEOUT", 45)               # seconds, request with a menu photo
AI_TEXT_TIMEOUT = _float("AI_TEXT_TIMEOUT", 8)      # seconds, short text advice
AI_DAILY_LIMIT = _int("AI_DAILY_LIMIT", 200)        # calls per day per provider; 0 = no limit

# Fallback provider (optional): used if the primary is unavailable or its limit is exhausted.
AI_FALLBACK_BASE_URL = os.getenv("AI_FALLBACK_BASE_URL", "")
AI_FALLBACK_API_KEY = os.getenv("AI_FALLBACK_API_KEY", "")
AI_FALLBACK_MODEL = os.getenv("AI_FALLBACK_MODEL", "")
AI_FALLBACK_VISION = _flag("AI_FALLBACK_VISION", False)   # whether the fallback model can read photos

# Fictional venues for development (data/demo).
SHOW_DEMO_DATA = _flag("SHOW_DEMO_DATA", False)

# --- Mobile store wrappers (see docs/STORES.md) ---
# Google Play (Trusted Web Activity): the Android package name and the SHA-256 fingerprint(s) of the signing key.
# When both are set, /.well-known/assetlinks.json proves that the app and this site belong together.
ANDROID_PACKAGE = os.getenv("ANDROID_PACKAGE", "").strip()
ANDROID_CERT_SHA256 = [x.strip() for x in os.getenv("ANDROID_CERT_SHA256", "").split(",") if x.strip()]

# --- Support contacts shown in Settings (instead of an in-app form) ---
# SUPPORT_TELEGRAM: a Telegram username without "@"; SUPPORT_WHATSAPP: a phone number in international format.
# Anything that does not look like a username / phone number is ignored, so a typo never turns into a broken link.
_tg = os.getenv("SUPPORT_TELEGRAM", "").strip().lstrip("@")
SUPPORT_TELEGRAM = _tg if re.fullmatch(r"[A-Za-z0-9_]{5,32}", _tg) else ""
_wa = re.sub(r"\D", "", os.getenv("SUPPORT_WHATSAPP", ""))
SUPPORT_WHATSAPP = _wa if 7 <= len(_wa) <= 15 else ""
