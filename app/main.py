import hashlib
import logging
import os
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import ai, auth, cache, db, ml, ranking
from .config import ANDROID_CERT_SHA256, ANDROID_PACKAGE, CORS_ORIGINS, SUPPORT_TELEGRAM, SUPPORT_WHATSAPP, TRUST_PROXY
from .profanity import has_profanity

log = logging.getLogger("tiimdi.api")

Category = Literal["canteen", "fastfood", "cafe", "bakery", "grocery", "coffee"]
Sort = Literal["best", "ml", "price", "distance", "discount"]
DealType = Literal["regular", "surprise_box", "happy_hour"]
STATIC = os.path.join(os.path.dirname(__file__), "..", "static")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.init_db()
    await cache.init_cache()
    try:
        await ml.startup()                 # load the trained ranking model (or train the first one)
    except Exception:
        log.exception("ML ranking did not start, the formula is used")
    yield
    await cache.close_cache()
    await db.close_db()


app = FastAPI(
    title="Tiimdi API",
    description=("Geo-contextual food deals recommendation platform: PostGIS (ST_DWithin + GiST), Redis, "
                 "a ranking formula and a Learning-to-Rank ML model, AI chat, JWT + RBAC. Data is mock data from CSV."),
    version="0.26.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Device-Id"],
)
app.mount("/static", StaticFiles(directory=STATIC), name="static")

# Content Security Policy for the app pages: scripts and styles only from this site (plus the MapLibre CDN fallback),
# map tiles only from OpenFreeMap, the system font (no font CDN), no framing by other sites.
# Swagger UI (/docs, /redoc) loads its own scripts from a CDN, so it gets only the basic headers.
CSP = ("default-src 'self'; "
       "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; "
       "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; "
       "font-src 'self'; "
       "img-src 'self' data: blob: https:; "
       "connect-src 'self' https://tiles.openfreemap.org; "
       "worker-src 'self' blob:; child-src blob:; manifest-src 'self'; "
       "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")
_NO_CSP = ("/docs", "/redoc", "/openapi.json")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    h = response.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    h.setdefault("X-Frame-Options", "DENY")
    h.setdefault("Permissions-Policy", "geolocation=(self), camera=(), microphone=(), payment=(), usb=()")
    h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    if not request.url.path.startswith(_NO_CSP):
        h.setdefault("Content-Security-Policy", CSP)
    https = request.url.scheme == "https" or (TRUST_PROXY and request.headers.get("x-forwarded-proto", "") == "https")
    if https:
        h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response

_DEVICE = re.compile(r"^[A-Za-z0-9-]{16,64}$")


def author_key(request: Request) -> str:
    """Who left the review: device ID from the X-Device-Id header, otherwise the client address.
    Without account login this protects against accidental repeats, not against deliberate vote/review stuffing."""
    d = request.headers.get("x-device-id", "")
    if _DEVICE.match(d):
        return "d:" + d
    # without a device ID the address is used, but only as a hash: raw IP addresses are not stored
    return "ip:" + hashlib.sha256(("tiimdi:" + client_id(request)).encode()).hexdigest()[:24]


def client_id(request: Request) -> str:
    """Client identifier for rate limits and upvotes.

    In Docker and behind a proxy all requests arrive via the proxy, so request.client.host is the same for everyone:
    without this, "1 upvote per day" and "10 deals per minute" would apply to all users at once.
    We take the last address from X-Forwarded-For: our proxy appends it, so the client cannot forge it.
    """
    if TRUST_PROXY:
        xff = request.headers.get("x-forwarded-for", "")
        last = xff.split(",")[-1].strip()
        if last:
            return last[:64]
    return request.client.host if request.client else "unknown"


Lat = Query(..., ge=-90, le=90, description="Latitude, e.g. 43.2352")
Lon = Query(..., ge=-180, le=180, description="Longitude, e.g. 76.9094")


async def _soft_user(request: Request) -> dict | None:
    """The user from the token if there is a valid one; otherwise None (a bad token must not break the feed)."""
    try:
        return await auth.get_optional_user(request)
    except HTTPException:
        return None


async def _ml_ranked(lat, lon, radius, category, max_price, deal_type, limit, budget, affinity):
    """Candidates from the cache/PostGIS (shared by everyone), then personal ML re-ranking on the fly."""
    key = f"n:{lat:.4f}:{lon:.4f}:{radius}:{category}:{max_price}:{deal_type}:ml-candidates"
    deals = await cache.cache_get(key)
    cached = deals is not None
    if deals is None:
        deals = ranking.enrich(await db.deals_nearby(lat, lon, radius, category, max_price, deal_type), radius)
        await cache.cache_set(key, deals)
    deals = ml.rerank(deals, radius=radius, budget=budget, affinity=affinity)
    return deals[:limit], cached


async def _ranked(lat, lon, radius, category, max_price, sort, limit, budget=None, deal_type=None):
    """Shared by /deals/nearby, /deals/trending, /recommend. Cached in Redis."""
    if sort == "ml":                       # model not trained or failed validation: honestly answer with the formula
        sort = "best"
    key = f"n:{lat:.4f}:{lon:.4f}:{radius}:{category}:{max_price}:{deal_type}:{sort}:{limit}:{budget}"
    hit = await cache.cache_get(key)
    if hit is not None:
        return hit, True
    deals = await db.deals_nearby(lat, lon, radius, category, max_price, deal_type)
    deals = ranking.enrich(deals, radius, budget)
    deals.sort(key=ranking.SORTS[sort])
    deals = deals[:limit]
    await cache.cache_set(key, deals)
    return deals, False


@app.get("/health", tags=["system"])
async def health():
    return {"status": "ok", "redis": await cache.ping(), "ai": await ai.status(),
            "demo_accounts": auth.DEMO_ENABLED}


@app.get("/deals/nearby", tags=["deals"], summary="Deals within a radius (PostGIS ST_DWithin); sort=ml for ML ranking")
async def deals_nearby(
    request: Request,
    lat: float = Lat, lon: float = Lon,
    radius: int = Query(500, ge=50, le=5000, description="meters"),
    category: Category | None = None,
    max_price: int | None = Query(None, ge=0, description="₸, filter such as 'up to 1000 ₸'"),
    deal_type: DealType | None = Query(None, description="regular | surprise_box | happy_hour"),
    sort: Sort = "best",
    limit: int = Query(20, ge=1, le=100),
    budget: int | None = Query(None, ge=100, le=100000, description="₸, the user's budget (a feature of the ML model)"),
):
    if sort == "ml" and ml.ACTIVE is not None:
        user = await _soft_user(request)
        counts = await db.category_affinity(user["id"] if user else None, author_key(request))
        deals, cached = await _ml_ranked(lat, lon, radius, category, max_price, deal_type, limit,
                                         budget, ml.affinity_from_counts(counts))
        return {"count": len(deals), "cached": cached, "ranker": "ml", "items": deals}
    deals, cached = await _ranked(lat, lon, radius, category, max_price, sort, limit, deal_type=deal_type)
    return {"count": len(deals), "cached": cached, "ranker": "formula", "items": deals}


@app.get("/deals/trending", tags=["deals"], summary="Trending nearby: top by value score")
async def trending(lat: float = Lat, lon: float = Lon,
                   radius: int = Query(1000, ge=50, le=5000), limit: int = Query(5, ge=1, le=20)):
    deals, cached = await _ranked(lat, lon, radius, None, None, "best", limit)
    return {"count": len(deals), "cached": cached, "items": deals}


@app.get("/recommend", tags=["deals"], summary="Advice on 'what to get for your budget' (rules, optionally AI)")
async def recommend(lat: float = Lat, lon: float = Lon,
                    budget: int = Query(1200, ge=100, description="₸"),
                    radius: int = Query(1000, ge=50, le=5000),
                    use_ai: bool = Query(False, alias="ai", description="Explanation from AI (cached in Redis)")):
    deals, cached = await _ranked(lat, lon, radius, None, budget, "best", 3, budget)
    if not deals:
        return {"advice": "В этом радиусе нет акций под ваш бюджет — попробуйте увеличить радиус.",
                "items": [], "cached": cached, "advice_source": "rules"}
    advice, source = ranking.advice(deals[0], budget), "rules"
    if use_ai:
        key = "ai:adv:" + hashlib.sha256(
            f"{ai.cache_tag()}|{budget}|{[(d['id'], d['title'], d['price'], d['upvotes']) for d in deals]}".encode()).hexdigest()
        text = await cache.raw_get(key)
        if text is None:
            try:
                text = await ai.explain(deals, budget)
                await cache.raw_set(key, text, ttl=600)
            except ai.AIError:
                text = None                       # AI failed -> silently fall back to the rules
            except Exception:
                log.exception("Сбой при получении совета от ИИ")
                text = None                       # whatever happens, we still return the rule-based advice
        if text:
            advice, source = text, "ai"
    return {"advice": advice, "items": deals, "cached": cached, "advice_source": source}


@app.get("/deals/{deal_id}", tags=["deals"])
async def deal_detail(deal_id: int, user: dict | None = Depends(auth.get_optional_user)):
    d = await db.get_deal(deal_id)
    if not d:
        raise HTTPException(404, "Deal not found")
    if d["status"] != "active":
        # Deals under moderation or rejected are visible only to moderators, admins, the author and the venue owner
        allowed = bool(user) and (user["role"] in auth.STAFF_ROLES or user["id"] in (
            (await db.get_deal_access(deal_id)) or {}).values())
        if not allowed:
            raise HTTPException(404, "Deal not found")
    return d


@app.get("/venues/nearby", tags=["venues"])
async def venues_nearby(lat: float = Lat, lon: float = Lon,
                        radius: int = Query(500, ge=50, le=5000)):
    items = await db.venues_nearby(lat, lon, radius)
    for v in items:
        v["distance_m"] = round(v["distance_m"])
    return {"count": len(items), "items": items}


@app.get("/menu/search", tags=["venues"], summary="Search dishes in the menus of venues within a radius")
async def menu_search(
    q: str = Query(..., min_length=1, max_length=80, description="Dish name, e.g. лагман"),
    lat: float = Lat, lon: float = Lon,
    radius: int = Query(1000, ge=50, le=5000),
    max_price: int | None = Query(None, ge=0),
):
    items = await db.search_menu(lat, lon, radius, q, max_price)
    return {"count": len(items), "query": q, "items": items}


class VenueIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    category: Category
    address: str | None = None
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    hours: str | None = Field(None, max_length=40)
    phone: str | None = Field(None, max_length=40)


class DealIn(BaseModel):
    venue_id: int
    title: str = Field(min_length=3, max_length=160)
    price: int = Field(ge=0, le=100000, description="₸")
    old_price: int | None = Field(None, ge=0, le=100000)
    description: str | None = Field(None, max_length=500)
    ends_at: datetime | None = None
    deal_type: DealType = "regular"


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=6, max_length=128)
    email: str | None = Field(None, max_length=120, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    display_name: str | None = Field(None, max_length=40)

    @field_validator("email", mode="before")
    @classmethod
    def _empty_email(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class LoginIn(BaseModel):
    login: str | None = Field(None, min_length=1, max_length=120)
    username: str | None = Field(None, min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=128)


@app.post("/auth/register", status_code=201, tags=["auth"], summary="Register a user")
async def register(body: RegisterIn, request: Request):
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:reg:{ip}", limit=10, window=3600):
        raise HTTPException(429, "Слишком много регистраций, попробуйте позже")
    if has_profanity(body.username) or (body.display_name and has_profanity(body.display_name)):
        raise HTTPException(400, "Имя содержит недопустимые слова")
    pw_hash = auth.hash_password(body.password)
    user = await db.create_user(body.username, body.email, body.display_name, pw_hash, role="user")
    if not user:
        raise HTTPException(409, "Пользователь с таким логином или email уже существует")
    token = auth.create_access_token(user["id"], user["role"])
    return {"access_token": token, "token_type": "bearer", "user": user}


@app.post("/auth/login", tags=["auth"], summary="Log in with username/email and password")
async def login(body: LoginIn, request: Request):
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:login:{ip}", limit=20, window=60):
        raise HTTPException(429, "Слишком много попыток входа, подождите минуту")
    ident = (body.login or body.username or "").strip()
    if not ident:
        raise HTTPException(422, "Укажите логин или email")
    user = await db.get_user_by_login(ident)
    if not user or not auth.verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Неверный логин или пароль")
    if auth.is_demo_staff(user["username"]) and auth.via_public_tunnel(request):
        # the demo admin and demo moderator passwords are public: these dashboards are closed to internet links
        raise HTTPException(403, "Демо-кабинеты модератора и админа открываются только на ноутбуке")
    user_pub = {k: v for k, v in user.items() if k != "password_hash"}
    token = auth.create_access_token(user["id"], user["role"])
    return {"access_token": token, "token_type": "bearer", "user": user_pub}


@app.get("/auth/demo-accounts", tags=["auth"], summary="Demo accounts for the quick-login buttons (DEMO_ACCOUNTS=1 only)")
async def demo_accounts(request: Request):
    if not auth.DEMO_ENABLED:
        raise HTTPException(404, "Демо-режим выключен")
    remote = auth.via_public_tunnel(request)
    return {"items": [{k: u[k] for k in ("username", "password", "label", "role")}
                      for u in auth.DEMO_USERS if not (remote and u["role"] in auth.STAFF_ROLES)]}


@app.get("/auth/me", tags=["auth"], summary="Current user's profile and points")
async def auth_me(user: dict = Depends(auth.get_current_user)):
    stats = await db.get_user_profile_stats(user["id"])
    return {**user, "stats": stats}


class DeleteAccountIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


@app.delete("/auth/me", tags=["auth"], summary="Delete the current account and its personal data (password required)")
async def delete_me(body: DeleteAccountIn, user: dict = Depends(auth.get_current_user)):
    if not await cache.rate_limit(f"rl:del:{user['id']}", limit=5, window=600):
        raise HTTPException(429, "Слишком много попыток, подождите несколько минут")
    if auth.DEMO_ENABLED and any(u["username"] == user["username"] for u in auth.DEMO_USERS):
        raise HTTPException(403, "Демо-аккаунт удалить нельзя")
    pw_hash = await db.get_password_hash(user["id"])
    # 403, not 401: a wrong password must not sign the person out of the app
    if not pw_hash or not auth.verify_password(body.password, pw_hash):
        raise HTTPException(403, "Неверный пароль")
    res = await db.delete_user(user["id"])
    if res == "last_admin":
        raise HTTPException(409, "Это единственный администратор: сначала назначьте другого")
    if res == "not_found":
        raise HTTPException(404, "User not found")
    await cache.invalidate()                      # reviews and ratings in cached answers may have changed
    return {"deleted": True}


@app.get("/favorites", tags=["favorites"], summary="User's saved deals")
async def get_favorites(user: dict = Depends(auth.get_current_user)):
    return {"items": await db.list_favorites(user["id"])}


@app.post("/favorites/{deal_id}", status_code=201, tags=["favorites"])
async def add_favorite(deal_id: int, user: dict = Depends(auth.get_current_user)):
    ok = await db.save_favorite(user["id"], deal_id)
    if ok is None:
        raise HTTPException(404, "Deal not found")
    return {"deal_id": deal_id, "saved": True}


@app.delete("/favorites/{deal_id}", tags=["favorites"])
async def del_favorite(deal_id: int, user: dict = Depends(auth.get_current_user)):
    await db.remove_favorite(user["id"], deal_id)
    return {"deal_id": deal_id, "saved": False}


@app.post("/venues", status_code=201, tags=["venues"], summary="Register a venue (business/mod/admin)")
async def add_venue(v: VenueIn, user: dict = Depends(auth.require_roles("business", "mod", "admin"))):
    created = await db.create_venue(v.name, v.category, v.address, v.lat, v.lon,
                                    owner_id=user["id"], hours=v.hours, phone=v.phone)
    await cache.invalidate()
    return created


@app.post("/deals", status_code=201, tags=["deals"], summary="Add a deal (business/mod/admin)")
async def add_deal(body: DealIn, request: Request,
                   user: dict = Depends(auth.require_roles("business", "mod", "admin"))):
    if body.old_price is not None and body.old_price < body.price:
        raise HTTPException(422, "old_price must be >= price")
    ends_at = body.ends_at
    if ends_at is not None:
        if ends_at.tzinfo is None:                  # a time without a timezone is treated as UTC
            ends_at = ends_at.replace(tzinfo=timezone.utc)
        if ends_at <= datetime.now(timezone.utc):
            raise HTTPException(422, "ends_at must be in the future")
    venue = await db.get_venue_owner(body.venue_id)
    if not venue:
        raise HTTPException(404, "Venue not found")
    if user["role"] == "business" and venue["owner_id"] != user["id"]:
        raise HTTPException(403, "Можно добавлять акции только для своего заведения")
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:deal:{ip}", limit=10, window=60):
        raise HTTPException(429, "Too many requests, try again in a minute")
    status = "pending" if user["role"] == "business" else "active"
    d = await db.create_deal(body.venue_id, body.title, body.price, body.old_price,
                             body.description, ends_at, status=status, created_by=user["id"],
                             deal_type=body.deal_type)
    await db.add_points(user["id"], 10)
    if status == "active":
        await cache.invalidate()
    return d


@app.post("/deals/{deal_id}/upvote", tags=["deals"], summary="Confirm the price")
async def upvote(deal_id: int, request: Request, user: dict | None = Depends(auth.get_optional_user)):
    ip = client_id(request)
    if user is not None:
        n, already = await db.upvote(deal_id, user_id=user["id"])
        if already:
            raise HTTPException(409, "Already upvoted")
        if n is None:
            raise HTTPException(404, "Deal not found")
    else:
        if not await cache.first_time(f"uv:{deal_id}:{ip}"):
            raise HTTPException(409, "Already upvoted")
        n, _ = await db.upvote(deal_id, user_id=None)
        if n is None:
            raise HTTPException(404, "Deal not found")
    await db.log_event(user["id"] if user else None, author_key(request), "upvote", deal_id=deal_id)
    await cache.invalidate()
    return {"deal_id": deal_id, "upvotes": n}


MAX_IMG = 5 * 1024 * 1024
IMG_TYPES = {"image/jpeg", "image/png", "image/webp"}


def _sniff(b: bytes) -> str | None:
    if b[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp"
    return None


@app.get("/ai/status", tags=["ai"])
async def ai_status():
    return await ai.status()


@app.post("/menu/extract", tags=["ai"], summary="Menu photo -> list of items (business/mod/admin, saves nothing)")
async def menu_extract(request: Request, file: UploadFile = File(...),
                       user: dict = Depends(auth.require_roles("business", "mod", "admin"))):
    # Dashboards only: every call spends the paid/free AI quota
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:menu:{ip}", limit=5, window=60):
        raise HTTPException(429, "Слишком часто, подождите минуту")
    data = await file.read(MAX_IMG + 1)
    if len(data) > MAX_IMG:
        raise HTTPException(413, "Файл больше 5 МБ")
    mime = _sniff(data)
    if mime not in IMG_TYPES:                    # trust the content, not the file extension
        raise HTTPException(415, "Нужно фото JPEG, PNG или WebP")
    key = f"ai:menu:{ai.cache_tag()}:{hashlib.sha256(data).hexdigest()}"
    hit = await cache.raw_get(key)
    if hit:
        return {**hit, "cached": True}
    try:
        res = await ai.extract_menu(data, mime)
    except ai.AIError as e:
        raise HTTPException(e.status, str(e))
    await cache.raw_set(key, res, ttl=86400)
    return {**res, "cached": False}


class MenuItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price: int = Field(ge=0, le=100000)
    category: str = Field("other", max_length=20)


class MenuIn(BaseModel):
    items: list[MenuItemIn] = Field(min_length=1, max_length=200)
    replace: bool = False


@app.post("/venues/{venue_id}/menu", status_code=201, tags=["venues"], summary="Save the venue's menu (business/mod/admin)")
async def save_menu(venue_id: int, body: MenuIn,
                    user: dict = Depends(auth.require_roles("business", "mod", "admin"))):
    venue = await db.get_venue_owner(venue_id)
    if not venue:
        raise HTTPException(404, "Venue not found")
    if user["role"] == "business" and venue["owner_id"] != user["id"]:
        raise HTTPException(403, "Можно редактировать меню только своего заведения")
    cats = ai.MENU_CATEGORIES
    rows = [(i.name.strip(), i.price, i.category if i.category in cats else "other") for i in body.items]
    n = await db.save_menu(venue_id, rows, body.replace)
    await db.add_points(user["id"], 5)
    return {"venue_id": venue_id, "saved": n}


@app.get("/venues/{venue_id}/menu", tags=["venues"])
async def get_menu(venue_id: int):
    items = await db.get_menu(venue_id)
    return {"count": len(items), "items": items}


class ReviewIn(BaseModel):
    author: str = Field(min_length=1, max_length=30)
    rating: int = Field(ge=1, le=5)
    body: str = Field(min_length=3, max_length=500)


@app.get("/venues/{venue_id}/reviews", tags=["reviews"])
async def venue_reviews(venue_id: int):
    return await db.get_reviews(venue_id)


@app.post("/venues/{venue_id}/reviews", status_code=201, tags=["reviews"], summary="Leave a review")
async def add_review(venue_id: int, body: ReviewIn, request: Request, response: Response,
                     user: dict | None = Depends(auth.get_optional_user)):
    if not await cache.rate_limit(f"rl:review:{client_id(request)}", limit=5, window=60):
        raise HTTPException(429, "Слишком часто, подождите минуту")
    key = f"u:{user['id']}" if user else author_key(request)
    if await db.is_author_blocked(key):
        raise HTTPException(403, "Модератор ограничил публикацию отзывов с этого устройства или аккаунта")
    if not await cache.rate_limit(f"rl:review:day:{key}", limit=20, window=86400):
        raise HTTPException(429, "Слишком много отзывов за сутки")
    author_name = (user.get("display_name") or user["username"]) if user else body.author.strip()
    if has_profanity(body.body) or has_profanity(author_name):
        raise HTTPException(400, "Отзыв содержит недопустимые слова")
    r = await db.create_review(venue_id, author_name, body.rating, body.body.strip(), key,
                               user_id=user["id"] if user else None)
    if r is None:
        raise HTTPException(404, "Venue not found")
    await cache.invalidate()                      # the venue's rating changed: invalidate the results cache
    response.status_code = 200 if r["updated"] else 201
    return r


@app.post("/reviews/{review_id}/report", tags=["reviews"], summary="Report a review")
async def report_review(review_id: int, request: Request):
    if not await cache.rate_limit(f"rl:rep:{client_id(request)}", limit=10, window=3600):
        raise HTTPException(429, "Слишком много жалоб, попробуйте позже")
    cnt = await db.report_review(review_id)
    if cnt is None:
        raise HTTPException(404, "Review not found")
    return {"id": review_id, "reports_count": cnt}


class BizRequestIn(BaseModel):
    venue_name: str = Field(min_length=2, max_length=120)
    address: str | None = Field(None, max_length=200)
    phone: str | None = Field(None, max_length=40)
    contact_name: str | None = Field(None, max_length=60)
    comment: str | None = Field(None, max_length=500)


@app.post("/business-requests", status_code=201, tags=["business"],
          summary="Venue application: the 'business' role is granted by a moderator after review")
async def business_request(body: BizRequestIn, request: Request,
                           user: dict | None = Depends(auth.get_optional_user)):
    if not await cache.rate_limit(f"rl:biz:{client_id(request)}", limit=3, window=3600):
        raise HTTPException(429, "Слишком много заявок, попробуйте позже")
    rid = await db.create_business_request(body.venue_name.strip(), body.address, body.phone,
                                           body.contact_name, body.comment,
                                           user_id=user["id"] if user else None)
    return {"id": rid, "status": "pending"}


# ---------------------------------------------------------------- business, moderation, admin
class DecisionIn(BaseModel):
    decision: Literal["approved", "rejected"]


class DealStatusIn(BaseModel):
    status: Literal["active", "pending", "rejected"]


class ReviewVisibilityIn(BaseModel):
    status: Literal["visible", "hidden"]


class RoleIn(BaseModel):
    role: Literal["user", "business", "mod", "admin"]


@app.get("/business/analytics", tags=["business"], summary="Business dashboard analytics")
async def business_analytics(user: dict = Depends(auth.require_roles("business", "admin"))):
    return await db.get_business_analytics(user["id"], is_admin=(user["role"] == "admin"))


@app.get("/mod/business-requests", tags=["moderation"])
async def mod_list_requests(status: Literal["pending", "approved", "rejected", "all"] = "pending",
                            user: dict = Depends(auth.require_roles("mod", "admin"))):
    return {"items": await db.list_business_requests(status)}


@app.post("/mod/business-requests/{request_id}/decision", tags=["moderation"])
async def mod_decide_request(request_id: int, body: DecisionIn,
                             user: dict = Depends(auth.require_roles("mod", "admin"))):
    res = await db.decide_business_request(request_id, body.decision, user["id"])
    if not res:
        raise HTTPException(404, "Business request not found")
    return res


@app.get("/mod/deals", tags=["moderation"])
async def mod_list_deals(status: Literal["pending", "active", "rejected", "all"] = "pending",
                         user: dict = Depends(auth.require_roles("mod", "admin"))):
    return {"items": await db.list_deals_for_mod(status)}


@app.post("/mod/deals/{deal_id}/status", tags=["moderation"])
async def mod_set_deal_status(deal_id: int, body: DealStatusIn,
                              user: dict = Depends(auth.require_roles("mod", "admin"))):
    res = await db.set_deal_status(deal_id, body.status)
    if not res:
        raise HTTPException(404, "Deal not found")
    await cache.invalidate()
    return res


@app.get("/mod/reviews", tags=["moderation"])
async def mod_list_reviews(user: dict = Depends(auth.require_roles("mod", "admin"))):
    return {"items": await db.list_reviews_for_mod()}


@app.post("/mod/reviews/{review_id}/visibility", tags=["moderation"])
async def mod_review_visibility(review_id: int, body: ReviewVisibilityIn,
                                user: dict = Depends(auth.require_roles("mod", "admin"))):
    res = await db.set_review_status(review_id, body.status)
    if not res:
        raise HTTPException(404, "Review not found")
    await cache.invalidate()
    return res


@app.post("/mod/reviews/{review_id}/block-author", tags=["moderation"],
          summary="Block a review's author: hide their reviews, stop new ones, lock an ordinary account")
async def mod_block_author(review_id: int, user: dict = Depends(auth.require_roles("mod", "admin"))):
    res = await db.block_review_author(review_id, user["id"])
    if not res:
        raise HTTPException(404, "Review not found")
    await cache.invalidate()
    return res


@app.get("/admin/users", tags=["admin"])
async def admin_list_users(user: dict = Depends(auth.require_roles("admin"))):
    return {"items": await db.list_users_for_admin()}


@app.post("/admin/users/{user_id}/role", tags=["admin"])
async def admin_set_role(user_id: int, body: RoleIn,
                         user: dict = Depends(auth.require_roles("admin"))):
    if user_id == user["id"]:
        raise HTTPException(400, "Нельзя менять собственную роль: так можно остаться без администратора")
    res = await db.set_user_role(user_id, body.role)
    if not res:
        raise HTTPException(404, "User not found")
    return res


class EventIn(BaseModel):
    event_type: Literal["view", "click", "upvote", "save"]
    deal_id: int | None = None
    venue_id: int | None = None
    position: int | None = Field(None, ge=0, le=500)
    score: float | None = None
    # impression context: the ML model uses it to restore distance and budget during training
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    radius: int | None = Field(None, ge=50, le=5000)
    budget: int | None = Field(None, ge=100, le=100000)


@app.post("/events", status_code=201, tags=["ml"], summary="Log events for learning-to-rank (LTR) training")
async def track_event(body: EventIn, request: Request,
                      user: dict | None = Depends(auth.get_optional_user)):
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:ev:{ip}", limit=120, window=60):
        raise HTTPException(429, "Too many events")
    # privacy: the search point is stored rounded to ~100 m, enough for the distance feature of the model
    ctx = {"lat": None if body.lat is None else round(body.lat, 3), "lon": None if body.lon is None else round(body.lon, 3),
           "radius": body.radius, "budget": body.budget}
    eid = await db.log_event(
        user["id"] if user else None, author_key(request),
        body.event_type, body.deal_id, body.venue_id, body.position, body.score, ctx=ctx)
    if eid is None:
        raise HTTPException(404, "Deal or venue not found")
    return {"id": eid, "logged": True}


@app.get("/ml/model", tags=["ml"], summary="Active ML ranking model: metrics and coefficients")
async def ml_model():
    return ml.public_info()


@app.post("/admin/ml/train", tags=["ml"], summary="Retrain the ML model (simulation + real events)")
async def ml_train(sessions: int = Query(4000, ge=500, le=20000),
                   seed: int = Query(42, ge=0, le=10**6),
                   include_real: bool = Query(True, description="add impressions and clicks from interaction_events"),
                   user: dict = Depends(auth.require_roles("admin"))):
    try:
        rep = await ml.train(n_sessions=sessions, seed=seed, include_real=include_real)
    except ValueError as e:
        raise HTTPException(409, str(e))
    await cache.invalidate()
    return rep


@app.get("/admin/events/summary", tags=["ml"], summary="Interaction summary and CTR for ML")
async def events_summary(limit: int = Query(100, ge=1, le=500),
                         user: dict = Depends(auth.require_roles("mod", "admin"))):
    return await db.get_events_summary(limit)


@app.get("/admin/benchmark", tags=["system"], summary="Benchmark: PostGIS (GiST) vs Redis")
async def admin_benchmark(lat: float = 43.2352, lon: float = 76.9094,
                          radius: int = Query(1000, ge=100, le=5000),
                          iterations: int = Query(20, ge=5, le=100),
                          user: dict = Depends(auth.require_roles("admin"))):
    from scripts.benchmark import run_benchmark
    return await run_benchmark(lat=lat, lon=lon, radius=radius, iterations=iterations)


@app.get("/admin/overview", tags=["admin"], summary="Live backend overview for the admin panel")
async def admin_overview(user: dict = Depends(auth.require_roles("mod", "admin"))):
    counts = await db.get_system_overview()
    events = await db.get_events_summary(20)
    return {
        "counts": counts,
        "ctr": events["ctr"],
        "events_by_type": events["counts"],
        "redis": await cache.ping(),
        "ai": await ai.status(),
    }


class AskIn(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    lat: float = Field(43.2352, ge=-90, le=90)
    lon: float = Field(76.9094, ge=-180, le=180)
    radius: int = Field(1000, ge=50, le=5000)
    budget: int = Field(1200, ge=100, le=100000)


@app.post("/ai/ask", tags=["ai"], summary="AI chat: food, prices, combos and help, based on real data")
async def ai_ask(body: AskIn, request: Request):
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:ask:{ip}", limit=25, window=60):
        raise HTTPException(429, "Слишком много запросов к ИИ, подождите минуту")
    intent = ai.parse_food_query(body.query)
    deals, _ = await _ranked(body.lat, body.lon, body.radius, None, None, "best", 50)
    venues = await db.venues_nearby(body.lat, body.lon, body.radius)
    for v in venues:
        v["distance_m"] = round(v["distance_m"])
    menu_hits: list[dict] = []
    for term in intent["terms"][:5]:
        hits = await db.search_menu(body.lat, body.lon, body.radius, term, limit=15)
        menu_hits.extend(hits)
    return await ai.answer_query(body.query, deals, menu_hits, venues, default_budget=body.budget)


@app.get("/combo/suggest", tags=["deals"], summary="Smart combo of the day for a budget")
async def combo_suggest(
    lat: float = Lat, lon: float = Lon,
    budget: int = Query(1200, ge=200, le=50000),
    radius: int = Query(1000, ge=50, le=5000),
):
    deals, _ = await _ranked(lat, lon, radius, None, None, "best", 40)
    venues = await db.venues_nearby(lat, lon, radius)
    combo = ai.build_combo(deals, venues, budget=budget)
    return {"budget": budget, "combo": combo}


class SupportIn(BaseModel):
    message: str = Field(min_length=3, max_length=600)
    topic: Literal["general", "wrong_price", "business", "bug"] = "general"
    contact: str | None = Field(None, max_length=120)


class SupportResolveIn(BaseModel):
    reply: str | None = Field(None, max_length=400)


@app.post("/support", status_code=201, tags=["support"], summary="Contact support")
async def submit_support(body: SupportIn, request: Request,
                         user: dict | None = Depends(auth.get_optional_user)):
    ip = client_id(request)
    if not await cache.rate_limit(f"rl:sup:{ip}", limit=5, window=60):
        raise HTTPException(429, "Слишком много обращений, подождите минуту")
    if has_profanity(body.message):
        raise HTTPException(400, "Сообщение содержит недопустимые слова")
    return await db.create_support_ticket(
        user["id"] if user else None, author_key(request),
        body.contact.strip() if body.contact else None,
        body.topic, body.message.strip())


@app.get("/mod/support", tags=["moderation"], summary="Support ticket queue")
async def mod_list_support(user: dict = Depends(auth.require_roles("mod", "admin"))):
    return {"items": await db.list_support_tickets()}


@app.post("/mod/support/{ticket_id}/resolve", tags=["moderation"], summary="Resolve a support ticket")
async def mod_resolve_support(ticket_id: int, body: SupportResolveIn,
                              user: dict = Depends(auth.require_roles("mod", "admin"))):
    res = await db.resolve_support_ticket(ticket_id, body.reply.strip() if body.reply else None)
    if not res:
        raise HTTPException(404, "Ticket not found")
    return res


@app.get("/", include_in_schema=False)
async def index():
    # no-cache: the browser always checks for a fresh version of the UI after an update
    return FileResponse(os.path.join(STATIC, "index.html"), headers={"Cache-Control": "no-cache"})


@app.get("/privacy", include_in_schema=False)
async def privacy_policy():
    return FileResponse(os.path.join(STATIC, "privacy.html"), headers={"Cache-Control": "no-cache"})


@app.get("/terms", include_in_schema=False)
async def terms_of_use():
    return FileResponse(os.path.join(STATIC, "terms.html"), headers={"Cache-Control": "no-cache"})


@app.get("/manifest.webmanifest", include_in_schema=False)
async def web_manifest():
    return FileResponse(os.path.join(STATIC, "manifest.webmanifest"), media_type="application/manifest+json")


@app.get("/sw.js", include_in_schema=False)
async def service_worker():
    # served from the root so the worker controls the whole app; no-cache so updates arrive quickly
    return FileResponse(os.path.join(STATIC, "sw.js"), media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/app-config", tags=["system"], summary="Public app settings: support contacts")
async def app_config():
    """Telegram / WhatsApp contacts for the Settings screen; empty strings when the operator has not set them."""
    return {"support": {"telegram": SUPPORT_TELEGRAM, "whatsapp": SUPPORT_WHATSAPP}}


@app.get("/.well-known/assetlinks.json", include_in_schema=False)
async def asset_links():
    """Digital Asset Links for the Google Play wrapper (Trusted Web Activity). Off until both env vars are set."""
    if not (ANDROID_PACKAGE and ANDROID_CERT_SHA256):
        raise HTTPException(404, "Not configured")
    return JSONResponse([{"relation": ["delegate_permission/common.handle_all_urls"],
                          "target": {"namespace": "android_app", "package_name": ANDROID_PACKAGE,
                                     "sha256_cert_fingerprints": ANDROID_CERT_SHA256}}])
