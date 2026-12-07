"""PostgreSQL/PostGIS access: pool, schema, CSV seeding, geo queries."""
import asyncio
import csv
import json
import logging
import os
import secrets

import asyncpg

from .config import ADMIN_PASSWORD, ADMIN_USERNAME, DATABASE_URL, DATA_DIR, JWT_SECRET, SHOW_DEMO_DATA

log = logging.getLogger("tiimdi.db")
pool: asyncpg.Pool | None = None


async def init_db(retries: int = 30, delay: float = 2.0) -> None:
    """Connects to the DB with retries: on first start Postgres is still initializing
    and at first answers "connection refused" or "starting up"."""
    global pool
    for attempt in range(1, retries + 1):
        try:
            pool = await asyncpg.create_pool(DATABASE_URL, min_size=1, max_size=10)
            break
        except (OSError, asyncpg.PostgresError, asyncio.TimeoutError) as e:
            if attempt == retries:
                raise
            log.warning("БД ещё не готова (%s), попытка %d/%d", e.__class__.__name__, attempt, retries)
            await asyncio.sleep(delay)
    schema = open(os.path.join(os.path.dirname(__file__), "schema.sql"), encoding="utf-8").read()
    async with pool.acquire() as con:
        await con.execute(schema)
        await load_jwt_secret(con)
        await seed_users(con)
        await seed_admin(con)
        await seed_if_empty(con)
        await hide_bad_reviews(con)
        # privacy: interaction events are kept for 12 months, then deleted
        await con.execute("DELETE FROM interaction_events WHERE created_at < now() - interval '365 days'")


async def load_jwt_secret(con: asyncpg.Connection) -> None:
    """If JWT_SECRET is not set in .env, takes this install's secret from the DB (creates a random one on first start)."""
    if JWT_SECRET:
        return
    from . import auth
    await con.execute(
        "INSERT INTO app_secrets (key, value) VALUES ('jwt', $1) ON CONFLICT (key) DO NOTHING",
        secrets.token_urlsafe(48))
    auth.set_secret(await con.fetchval("SELECT value FROM app_secrets WHERE key='jwt'"))


async def seed_users(con: asyncpg.Connection) -> None:
    """Demo accounts for local demos (the list is in auth.DEMO_USERS).

    DEMO_ACCOUNTS=1: they are created (or unlocked, if they were disabled before).
    DEMO_ACCOUNTS=0: if an account still has its public demo password, it is locked: login is impossible
    and its old tokens stop working. An account whose password was changed is left alone.
    """
    from . import auth
    if auth.DEMO_ENABLED:
        for u in auth.DEMO_USERS:
            try:
                await con.execute(
                    """INSERT INTO users (username, email, display_name, password_hash, role)
                       VALUES ($1,$2,$3,$4,$5)
                       ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash
                       WHERE users.password_hash = $6""",
                    u["username"], u["email"], u["display_name"], auth.hash_password(u["password"]), u["role"],
                    auth.DEMO_LOCKED_HASH)
            except asyncpg.UniqueViolationError:
                log.warning("Демо-аккаунт %s не создан: email уже занят", u["username"])
        log.warning("ДЕМО-РЕЖИМ: включены демо-аккаунты с паролями из документации. "
                    "На сервере в интернете поставьте DEMO_ACCOUNTS=0.")
        return
    passwords = {u["username"]: u["password"] for u in auth.DEMO_USERS}
    rows = await con.fetch("SELECT id, username, password_hash FROM users WHERE username = ANY($1::text[])",
                           list(passwords))
    to_lock = [r["id"] for r in rows if auth.verify_password(passwords[r["username"]], r["password_hash"])]
    if to_lock:
        await con.execute("UPDATE users SET password_hash=$2, tokens_valid_after=now() WHERE id = ANY($1::int[])",
                          to_lock, auth.DEMO_LOCKED_HASH)
        log.warning("DEMO_ACCOUNTS=0: заблокировано демо-аккаунтов: %d", len(to_lock))


async def seed_admin(con: asyncpg.Connection) -> None:
    """Real administrator from ADMIN_USERNAME / ADMIN_PASSWORD (for a server where demo accounts are off)."""
    if not ADMIN_USERNAME:
        return
    from .auth import DEMO_LOCKED_HASH, hash_password, verify_password
    if len(ADMIN_PASSWORD) < 10:
        log.error("ADMIN_PASSWORD короче 10 символов: администратор %s не создан", ADMIN_USERNAME)
        return
    row = await con.fetchrow("SELECT id, password_hash, role FROM users WHERE lower(username) = lower($1)",
                             ADMIN_USERNAME)
    if row is None:
        await con.execute(
            "INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, 'Администратор', $2, 'admin')",
            ADMIN_USERNAME, hash_password(ADMIN_PASSWORD))
        log.warning("Создан администратор %s", ADMIN_USERNAME)
    elif row["password_hash"] == DEMO_LOCKED_HASH:
        # The login belongs to a locked demo account (e.g. admin): take it over for the real admin.
        # tokens_valid_after: tokens issued earlier to the demo admin do not work for the real admin
        await con.execute("UPDATE users SET password_hash=$2, role='admin', tokens_valid_after=now() WHERE id=$1",
                          row["id"], hash_password(ADMIN_PASSWORD))
        log.warning("Демо-аккаунт %s стал настоящим администратором с паролем из ADMIN_PASSWORD", ADMIN_USERNAME)
    elif row["role"] != "admin":
        # Promote only if the password matches: otherwise a stranger could have registered this login in advance
        if verify_password(ADMIN_PASSWORD, row["password_hash"]):
            await con.execute("UPDATE users SET role='admin' WHERE id=$1", row["id"])
        else:
            log.error("Логин %s уже занят другим пользователем: права администратора не выданы", ADMIN_USERNAME)


async def hide_bad_reviews(con: asyncpg.Connection) -> None:
    """Reviews left before the filter existed are re-checked at startup: bad ones are hidden."""
    from .profanity import has_profanity
    rows = await con.fetch("SELECT id, author, body FROM reviews WHERE status='visible'")
    bad = [r["id"] for r in rows if has_profanity(r["body"]) or has_profanity(r["author"])]
    if bad:
        await con.execute("UPDATE reviews SET status='hidden' WHERE id = ANY($1::int[])", bad)
        await recompute_rating(con, None)


async def close_db() -> None:
    if pool:
        await pool.close()


async def seed_if_empty(con: asyncpg.Connection) -> None:
    """Mock data from CSV. Does not overwrite existing venues or menus added via the API."""
    with open(os.path.join(DATA_DIR, "venues.csv"), encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    demo_path = os.path.join(DATA_DIR, "demo", "venues.csv")
    demo_rows = []
    if os.path.exists(demo_path):
        with open(demo_path, encoding="utf-8") as f:
            demo_rows = list(csv.DictReader(f))
    if SHOW_DEMO_DATA:
        rows = demo_rows + rows
    else:   # fictional venues are also removed from an already existing database
        if demo_rows:
            await con.execute("DELETE FROM venues WHERE id = ANY($1::int[])", [int(r["id"]) for r in demo_rows])
    new_ids = set()
    for r in rows:
        ins = await con.fetchval(
            """INSERT INTO venues (id, name, category, address, rating, geom, hours, phone, photo_url, menu_photo_url)
               VALUES ($1,$2,$3,$4,$5, ST_SetSRID(ST_MakePoint($6,$7),4326)::geography, $8, $9, $10, $11)
               ON CONFLICT (id) DO NOTHING
               RETURNING id""",
            int(r["id"]), r["name"], r["category"], r["address"], float(r["rating"]) if r.get("rating") else None,
            float(r["lon"]), float(r["lat"]), r.get("hours") or None, r.get("phone") or None, r.get("photo_url") or None, r.get("menu_photo") or None)
        if ins is not None:
            new_ids.add(int(r["id"]))
    await con.execute("SELECT setval('venues_id_seq', COALESCE((SELECT max(id) FROM venues), 1))")
    from . import auth
    # Venues 16-25 are given to the demo restaurant only in demo mode: otherwise a stranger could
    # register the "business" login and get someone else's venues.
    biz_id = await con.fetchval("SELECT id FROM users WHERE username='business'") if auth.DEMO_ENABLED else None
    if biz_id:
        await con.execute("UPDATE venues SET owner_id=$1 WHERE id BETWEEN 16 AND 25 AND owner_id IS NULL", biz_id)
    await con.execute("UPDATE venues SET base_rating = rating WHERE base_rating IS NULL")
    await recompute_rating(con, None)
    deals_empty = not await con.fetchval("SELECT EXISTS(SELECT 1 FROM deals)")
    has_special_types = await con.fetchval("SELECT EXISTS(SELECT 1 FROM deals WHERE deal_type IN ('surprise_box','happy_hour'))")
    if deals_empty or new_ids or not has_special_types:
        deal_files = [os.path.join(DATA_DIR, "deals.csv")]
        if SHOW_DEMO_DATA:
            deal_files.append(os.path.join(DATA_DIR, "demo", "deals.csv"))
        for path in deal_files:
            if not os.path.exists(path):
                continue
            with open(path, encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    vid = int(r["venue_id"])
                    dtype = (r.get("deal_type") or "regular").strip()
                    if vid not in new_ids and not deals_empty and dtype not in ("surprise_box", "happy_hour"):
                        continue
                    if await con.fetchval("SELECT 1 FROM deals WHERE venue_id=$1 AND title=$2", vid, r["title"]):
                        continue
                    if not await con.fetchval("SELECT 1 FROM venues WHERE id=$1", vid):
                        continue
                    await con.execute(
                        """INSERT INTO deals (venue_id, title, price, old_price, description, upvotes, deal_type)
                           VALUES ($1,$2,$3,$4,$5,$6,$7)""",
                        vid, r["title"], int(r["price"]),
                        int(r["old_price"]) if r["old_price"] else None, r["description"], int(r["upvotes"]), dtype)
    # Databases created before deal types existed store seeded deals as regular: take the type from the CSV
    # (only for seeded deals, never for deals created through the API).
    with open(os.path.join(DATA_DIR, "deals.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            dtype = (r.get("deal_type") or "regular").strip()
            if dtype != "regular":
                await con.execute(
                    "UPDATE deals SET deal_type=$3 WHERE venue_id=$1 AND title=$2 AND created_by IS NULL AND deal_type='regular'",
                    int(r["venue_id"]), r["title"], dtype)
    menu_path = os.path.join(DATA_DIR, "menu.csv")
    if os.path.exists(menu_path):
        # Seed the menu only for venues that have no items yet (do not overwrite edits made via the API)
        with open(menu_path, encoding="utf-8") as f:
            menu_rows = list(csv.DictReader(f))
        by_venue: dict[int, list] = {}
        for r in menu_rows:
            by_venue.setdefault(int(r["venue_id"]), []).append((r["name"], int(r["price"]), r["category"] or "other"))
        for vid, items in by_venue.items():
            if not await con.fetchval("SELECT EXISTS(SELECT 1 FROM venues WHERE id=$1)", vid):
                continue
            if await con.fetchval("SELECT EXISTS(SELECT 1 FROM menu_items WHERE venue_id=$1)", vid):
                continue
            await con.executemany(
                "INSERT INTO menu_items (venue_id, name, price, category) VALUES ($1,$2,$3,$4)",
                [(vid, n, p, c) for n, p, c in items])


DEAL_SELECT = """
SELECT d.id, d.title, d.price, d.old_price, d.description, d.upvotes, d.ends_at, d.deal_type,
       v.id AS venue_id, v.name AS venue_name, v.category, v.address, v.rating,
       ST_Y(v.geom::geometry) AS lat, ST_X(v.geom::geometry) AS lon,
       d.status, v.photo_url AS venue_photo, v.menu_photo_url AS venue_menu_photo, v.hours AS venue_hours, v.phone AS venue_phone, v.verified AS venue_verified
       {extra}
FROM deals d JOIN venues v ON v.id = d.venue_id
"""
ACTIVE = "d.status='active' AND d.starts_at <= now() AND (d.ends_at IS NULL OR d.ends_at > now())"


async def deals_nearby(lat: float, lon: float, radius: int, category: str | None,
                       max_price: int | None, deal_type: str | None = None) -> list[dict]:
    """ST_DWithin uses the GiST index; ST_Distance gives metres on the sphere (geography).
    Returns all active deals within the radius without an early LIMIT, so ranking.py
    computes the score over the full result set."""
    sql = DEAL_SELECT.format(
        extra=", ST_Distance(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography) AS distance_m"
    ) + f"""WHERE {ACTIVE}
        AND ST_DWithin(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography, $3)
        AND ($4::text IS NULL OR v.category = $4)
        AND ($5::int IS NULL OR d.price <= $5)
        AND ($6::text IS NULL OR d.deal_type = $6)
        ORDER BY distance_m"""
    async with pool.acquire() as con:
        rows = await con.fetch(sql, lat, lon, float(radius), category, max_price, deal_type)
    return [dict(r) for r in rows]


async def get_deal(deal_id: int) -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow(DEAL_SELECT.format(extra="") + "WHERE d.id=$1", deal_id)
    return dict(r) if r else None


async def venues_nearby(lat: float, lon: float, radius: int) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT v.id, v.name, v.category, v.address, v.rating, v.photo_url, v.menu_photo_url, v.hours, v.phone, v.verified, v.owner_id,
                      ST_Y(v.geom::geometry) AS lat, ST_X(v.geom::geometry) AS lon,
                      ST_Distance(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography) AS distance_m,
                      (SELECT count(*) FROM deals d WHERE d.venue_id=v.id AND """ + ACTIVE + """) AS active_deals
               FROM venues v
               WHERE ST_DWithin(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography, $3)
               ORDER BY distance_m""",
            lat, lon, float(radius))
        venues = [dict(r) for r in rows]
        if venues:
            vids = [v["id"] for v in venues]
            mrows = await con.fetch(
                "SELECT venue_id, name, price, category FROM menu_items WHERE venue_id = ANY($1::int[]) ORDER BY price",
                vids)
            by_v: dict[int, list] = {}
            for mr in mrows:
                by_v.setdefault(mr["venue_id"], []).append({"name": mr["name"], "price": mr["price"], "category": mr["category"]})
            for v in venues:
                v["menu_items"] = by_v.get(v["id"], [])
    return venues


async def search_menu(lat: float, lon: float, radius: int, query: str,
                      max_price: int | None = None, limit: int = 40) -> list[dict]:
    """Search dishes in the menu_items of venues within the given radius (PostGIS ST_DWithin)."""
    q = f"%{query.strip()}%"
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT m.id AS item_id, m.name AS dish_name, m.price, m.category AS dish_category,
                      v.id AS venue_id, v.name AS venue_name, v.category AS venue_category,
                      v.address, v.rating, v.photo_url AS venue_photo, v.menu_photo_url AS venue_menu_photo,
                      v.hours AS venue_hours, v.phone AS venue_phone, v.verified AS venue_verified,
                      ST_Y(v.geom::geometry) AS lat, ST_X(v.geom::geometry) AS lon,
                      ST_Distance(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography) AS distance_m
               FROM menu_items m
               JOIN venues v ON v.id = m.venue_id
               WHERE ST_DWithin(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography, $3)
                 AND m.name ILIKE $4
                 AND ($5::int IS NULL OR m.price <= $5)
               ORDER BY distance_m, m.price
               LIMIT $6""",
            lat, lon, float(radius), q, max_price, limit)
    out = []
    for r in rows:
        d = dict(r)
        d["distance_m"] = round(d["distance_m"])
        out.append(d)
    return out


async def get_deal_access(deal_id: int) -> dict | None:
    """Who may see an unpublished deal: its author and the venue owner."""
    async with pool.acquire() as con:
        r = await con.fetchrow(
            "SELECT d.created_by, v.owner_id FROM deals d JOIN venues v ON v.id = d.venue_id WHERE d.id=$1", deal_id)
    return dict(r) if r else None


async def get_venue_owner(venue_id: int) -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow("SELECT id, owner_id, verified FROM venues WHERE id=$1", venue_id)
    return dict(r) if r else None


async def create_venue(name: str, category: str, address: str | None, lat: float, lon: float,
                       owner_id: int | None = None, hours: str | None = None, phone: str | None = None) -> dict:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            """INSERT INTO venues (name, category, address, geom, owner_id, hours, phone)
               VALUES ($1,$2,$3, ST_SetSRID(ST_MakePoint($5,$4),4326)::geography, $6, $7, $8)
               RETURNING id, name, category, address, rating, owner_id, hours, phone, verified""",
            name, category, address, lat, lon, owner_id, hours, phone)
    return {**dict(r), "lat": lat, "lon": lon}


async def create_deal(venue_id: int, title: str, price: int, old_price: int | None,
                      description: str | None, ends_at, status: str = "active",
                      created_by: int | None = None, deal_type: str = "regular") -> dict | None:
    async with pool.acquire() as con:
        if not await con.fetchval("SELECT 1 FROM venues WHERE id=$1", venue_id):
            return None
        new_id = await con.fetchval(
            """INSERT INTO deals (venue_id, title, price, old_price, description, ends_at, status, created_by, deal_type)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id""",
            venue_id, title, price, old_price, description, ends_at, status, created_by, deal_type)
    return await get_deal(new_id)


async def upvote(deal_id: int, user_id: int | None = None) -> tuple[int | None, bool]:
    """Returns (new_upvotes | None_if_missing, already_upvoted)."""
    async with pool.acquire() as con:
        if not await con.fetchval("SELECT 1 FROM deals WHERE id=$1", deal_id):
            return None, False
        if user_id is not None:
            async with con.transaction():
                ins = await con.fetchval(
                    "INSERT INTO deal_upvotes (deal_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1",
                    deal_id, user_id)
                if not ins:
                    return 0, True
                n = await con.fetchval(
                    "UPDATE deals SET upvotes = upvotes + 1 WHERE id=$1 RETURNING upvotes", deal_id)
                await con.execute("UPDATE users SET points = points + 2 WHERE id=$1", user_id)
                return n, False
        n = await con.fetchval(
            "UPDATE deals SET upvotes = upvotes + 1 WHERE id=$1 RETURNING upvotes", deal_id)
        return n, False


async def save_menu(venue_id: int, items: list[tuple], replace: bool) -> int | None:
    """items: [(name, price, category), ...]. None if the venue does not exist."""
    async with pool.acquire() as con:
        if not await con.fetchval("SELECT 1 FROM venues WHERE id=$1", venue_id):
            return None
        async with con.transaction():
            if replace:
                await con.execute("DELETE FROM menu_items WHERE venue_id=$1", venue_id)
            await con.executemany(
                "INSERT INTO menu_items (venue_id, name, price, category) VALUES ($1,$2,$3,$4)",
                [(venue_id, *it) for it in items])
    return len(items)


async def get_menu(venue_id: int) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            "SELECT id, name, price, category FROM menu_items WHERE venue_id=$1 ORDER BY category, name", venue_id)
    return [dict(r) for r in rows]


RATING_PRIOR = 5   # "weight" of the base rating: this many reviews are needed for reviews to outweigh it by half


async def recompute_rating(con: asyncpg.Connection, venue_id: int | None) -> None:
    """Final rating = (5·base + sum of scores) / (5 + number of scores). A single review shifts the rating only slightly."""
    await con.execute(
        """UPDATE venues v SET rating = ROUND(
               ($2::numeric * COALESCE(v.base_rating, v.rating)
                + COALESCE((SELECT sum(r.rating) FROM reviews r WHERE r.venue_id = v.id AND r.status = 'visible'), 0))::numeric
               / ($2::numeric + (SELECT count(*) FROM reviews r WHERE r.venue_id = v.id AND r.status = 'visible')), 1)
           WHERE ($1::int IS NULL OR v.id = $1)""", venue_id, RATING_PRIOR)


async def get_reviews(venue_id: int, limit: int = 50) -> dict:
    async with pool.acquire() as con:
        rows = await con.fetch(
            "SELECT id, author, rating, body, created_at FROM reviews WHERE venue_id=$1 AND status='visible' "
            "ORDER BY created_at DESC LIMIT $2", venue_id, limit)
        agg = await con.fetchrow(
            "SELECT count(*) AS n, avg(rating) AS avg FROM reviews WHERE venue_id=$1 AND status='visible'", venue_id)
        shown = await con.fetchval("SELECT rating FROM venues WHERE id=$1", venue_id)
    return {"count": agg["n"], "avg": round(float(agg["avg"]), 1) if agg["avg"] is not None else None,
            "rating": float(shown) if shown is not None else None,
            "items": [dict(r) for r in rows]}


async def create_review(venue_id: int, author: str, rating: int, body: str, author_key: str,
                        user_id: int | None = None) -> dict | None:
    """One review per venue per device: resubmitting updates the previous one. Field updated = True."""
    async with pool.acquire() as con:
        if not await con.fetchval("SELECT 1 FROM venues WHERE id=$1", venue_id):
            return None
        r = await con.fetchrow(
            """INSERT INTO reviews (venue_id, author, rating, body, author_key, user_id) VALUES ($1,$2,$3,$4,$5,$6)
               ON CONFLICT (venue_id, author_key) DO UPDATE
                 SET author=EXCLUDED.author, rating=EXCLUDED.rating, body=EXCLUDED.body, user_id=COALESCE(EXCLUDED.user_id, reviews.user_id), created_at=now()
               RETURNING id, author, rating, body, created_at, (xmax <> 0) AS updated""",
            venue_id, author, rating, body, author_key, user_id)
        await recompute_rating(con, venue_id)
    return dict(r)


async def create_business_request(venue_name: str, address, phone, contact_name, comment,
                                  user_id: int | None = None) -> int:
    async with pool.acquire() as con:
        return await con.fetchval(
            "INSERT INTO business_requests (venue_name, address, phone, contact_name, comment, user_id) "
            "VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", venue_name, address, phone, contact_name, comment, user_id)


# ---------------------------------------------------------------- users, auth, favorites
async def get_user_by_id(user_id: int) -> dict | None:
    """disabled = True for locked demo accounts (auth.get_optional_user rejects them)."""
    async with pool.acquire() as con:
        r = await con.fetchrow(
            """SELECT id, username, email, display_name, role, points, created_at,
                      (password_hash LIKE '!%') AS disabled, tokens_valid_after
               FROM users WHERE id=$1""", user_id)
    return dict(r) if r else None


async def get_user_by_login(login: str) -> dict | None:
    """Login by username or email. If both match different people, the exact username wins."""
    async with pool.acquire() as con:
        r = await con.fetchrow(
            """SELECT id, username, email, display_name, password_hash, role, points, created_at
               FROM users WHERE lower(username) = lower($1) OR (email IS NOT NULL AND lower(email) = lower($1))
               ORDER BY (username = $1) DESC, (lower(username) = lower($1)) DESC, id
               LIMIT 1""",
            login.strip())
    return dict(r) if r else None


async def create_user(username: str, email: str | None, display_name: str | None,
                      password_hash: str, role: str = "user") -> dict | None:
    """None if the username or email is already taken. The check is case-insensitive and "crosswise"
    (one user's username cannot equal another user's email), so login by username/email is unambiguous."""
    async with pool.acquire() as con:
        taken = await con.fetchval(
            """SELECT EXISTS(SELECT 1 FROM users
                 WHERE lower(username) = lower($1) OR lower(email) = lower($1)
                    OR ($2::text IS NOT NULL AND (lower(email) = lower($2) OR lower(username) = lower($2))))""",
            username.strip(), email.strip() if email else None)
        if taken:
            return None
        try:
            r = await con.fetchrow(
                """INSERT INTO users (username, email, display_name, password_hash, role)
                   VALUES ($1,$2,$3,$4,$5)
                   RETURNING id, username, email, display_name, role, points, created_at""",
                username.strip(), email.strip() if email else None,
                (display_name or username).strip(), password_hash, role)
            return dict(r)
        except asyncpg.UniqueViolationError:
            return None


async def get_password_hash(user_id: int) -> str | None:
    async with pool.acquire() as con:
        return await con.fetchval("SELECT password_hash FROM users WHERE id=$1", user_id)


async def delete_user(user_id: int) -> str:
    """Delete an account and the personal data linked to it (account deletion required by App Store and Google Play).

    Saved deals and price confirmations go with the user (ON DELETE CASCADE). Reviews, support tickets, venue
    requests and interaction events of the user are deleted. Venues and deals a business created stay, without
    an owner (they are public business listings). The last working administrator cannot be deleted.
    Returns "deleted", "not_found" or "last_admin".
    """
    async with pool.acquire() as con:
        async with con.transaction():
            role = await con.fetchval("SELECT role FROM users WHERE id=$1 FOR UPDATE", user_id)
            if role is None:
                return "not_found"
            if role == "admin":
                others = await con.fetchval(
                    "SELECT count(*) FROM users WHERE role='admin' AND id<>$1 AND password_hash NOT LIKE '!%'", user_id)
                if not others:
                    return "last_admin"
            await con.execute("DELETE FROM reviews WHERE user_id=$1", user_id)
            await con.execute("DELETE FROM support_tickets WHERE user_id=$1", user_id)
            await con.execute("DELETE FROM business_requests WHERE user_id=$1", user_id)
            await con.execute("DELETE FROM interaction_events WHERE user_id=$1", user_id)
            await con.execute("DELETE FROM users WHERE id=$1", user_id)
    return "deleted"


async def add_points(user_id: int, delta: int) -> int:
    async with pool.acquire() as con:
        return await con.fetchval(
            "UPDATE users SET points = GREATEST(0, points + $2) WHERE id=$1 RETURNING points",
            user_id, delta) or 0


async def get_user_profile_stats(user_id: int) -> dict:
    async with pool.acquire() as con:
        saved_count = await con.fetchval("SELECT count(*) FROM saved_deals WHERE user_id=$1", user_id)
        upvotes_count = await con.fetchval("SELECT count(*) FROM deal_upvotes WHERE user_id=$1", user_id)
        deals_rows = await con.fetch(
            """SELECT d.id, d.title, d.price, d.status, v.name AS venue_name
               FROM deals d JOIN venues v ON v.id = d.venue_id
               WHERE d.created_by=$1 OR v.owner_id=$1
               ORDER BY d.created_at DESC LIMIT 20""",
            user_id)
    return {
        "saved_count": saved_count,
        "upvotes_count": upvotes_count,
        "deals_count": len(deals_rows),
        "my_deals": [dict(r) for r in deals_rows],
    }


async def list_favorites(user_id: int) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            DEAL_SELECT.format(extra=", s.created_at AS saved_at")
            + "JOIN saved_deals s ON s.deal_id = d.id WHERE s.user_id=$1 ORDER BY s.created_at DESC",
            user_id)
    out = []
    for r in rows:
        d = dict(r)
        d["discount_pct"] = round(((d["old_price"] - d["price"]) / d["old_price"]) * 100) if d["old_price"] else 0
        out.append(d)
    return out


async def save_favorite(user_id: int, deal_id: int) -> bool | None:
    async with pool.acquire() as con:
        if not await con.fetchval("SELECT 1 FROM deals WHERE id=$1", deal_id):
            return None
        await con.execute(
            "INSERT INTO saved_deals (user_id, deal_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
            user_id, deal_id)
    return True


async def remove_favorite(user_id: int, deal_id: int) -> None:
    async with pool.acquire() as con:
        await con.execute("DELETE FROM saved_deals WHERE user_id=$1 AND deal_id=$2", user_id, deal_id)


# ---------------------------------------------------------------- moderation, admin, analytics
async def list_business_requests(status: str = "pending") -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT br.id, br.venue_name, br.address, br.phone, br.contact_name, br.comment,
                      br.status, br.user_id, br.created_at, u.username
               FROM business_requests br LEFT JOIN users u ON u.id = br.user_id
               WHERE ($1::text IS NULL OR br.status = $1)
               ORDER BY br.created_at DESC LIMIT 50""",
            None if status == "all" else status)
    return [dict(r) for r in rows]


async def decide_business_request(request_id: int, decision: str, reviewer_id: int) -> dict | None:
    async with pool.acquire() as con:
        async with con.transaction():
            r = await con.fetchrow(
                """UPDATE business_requests
                   SET status=$2, reviewed_by=$3, reviewed_at=now()
                   WHERE id=$1
                   RETURNING id, venue_name, status, user_id""",
                request_id, decision, reviewer_id)
            if not r:
                return None
            if decision == "approved" and r["user_id"]:
                await con.execute(
                    "UPDATE users SET role='business' WHERE id=$1 AND role='user'",
                    r["user_id"])
    return dict(r)


async def list_deals_for_mod(status: str = "pending") -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            DEAL_SELECT.format(extra="")
            + "WHERE ($1::text IS NULL OR d.status=$1) ORDER BY d.created_at DESC LIMIT 50",
            None if status == "all" else status)
    return [dict(r) for r in rows]


async def set_deal_status(deal_id: int, status: str) -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            "UPDATE deals SET status=$2 WHERE id=$1 RETURNING id, title, status",
            deal_id, status)
    return dict(r) if r else None


async def report_review(review_id: int) -> int | None:
    async with pool.acquire() as con:
        return await con.fetchval(
            "UPDATE reviews SET reports_count = reports_count + 1 WHERE id=$1 RETURNING reports_count",
            review_id)


async def list_reviews_for_mod(limit: int = 50) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT r.id, r.venue_id, v.name AS venue_name, r.author, r.rating, r.body,
                      r.status, r.reports_count, r.created_at
               FROM reviews r JOIN venues v ON v.id = r.venue_id
               ORDER BY (r.reports_count > 0) DESC, r.reports_count DESC, r.created_at DESC
               LIMIT $1""",
            limit)
    return [dict(r) for r in rows]


async def is_author_blocked(author_key: str) -> bool:
    async with pool.acquire() as con:
        return bool(await con.fetchval("SELECT 1 FROM blocked_authors WHERE author_key=$1", author_key))


async def block_review_author(review_id: int, moderator_id: int) -> dict | None:
    """Block the author of a review: no new reviews from this device or account, all their reviews are hidden,
    and an ordinary account (user or business) is locked the same way as a disabled demo account
    (password hash prefixed with "!", old tokens revoked). None if there is no such review."""
    async with pool.acquire() as con:
        async with con.transaction():
            r = await con.fetchrow("SELECT author_key, user_id FROM reviews WHERE id=$1", review_id)
            if not r:
                return None
            keys = [k for k in (r["author_key"], f"u:{r['user_id']}" if r["user_id"] is not None else None) if k]
            for k in keys:
                await con.execute("INSERT INTO blocked_authors (author_key, blocked_by) VALUES ($1,$2) ON CONFLICT DO NOTHING",
                                  k, moderator_id)
            await con.execute("UPDATE reviews SET status='hidden' WHERE id=$1 OR author_key = ANY($2::text[])"
                              " OR ($3::int IS NOT NULL AND user_id=$3)", review_id, keys, r["user_id"])
            locked = False
            if r["user_id"] is not None:
                locked = bool(await con.fetchval(
                    "UPDATE users SET password_hash = '!blocked:' || password_hash, tokens_valid_after = now() "
                    "WHERE id=$1 AND role IN ('user', 'business') AND password_hash NOT LIKE '!%' RETURNING 1",
                    r["user_id"]))
    return {"review_id": review_id, "account_locked": locked}


async def set_review_status(review_id: int, status: str) -> dict | None:
    async with pool.acquire() as con:
        async with con.transaction():
            r = await con.fetchrow(
                "UPDATE reviews SET status=$2 WHERE id=$1 RETURNING id, venue_id, status",
                review_id, status)
            if not r:
                return None
            await recompute_rating(con, r["venue_id"])
    return dict(r)


async def list_users_for_admin(limit: int = 100) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            "SELECT id, username, email, display_name, role, points, created_at FROM users ORDER BY id LIMIT $1",
            limit)
    return [dict(r) for r in rows]


async def set_user_role(user_id: int, role: str) -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            "UPDATE users SET role=$2 WHERE id=$1 RETURNING id, username, role",
            user_id, role)
    return dict(r) if r else None


async def get_business_analytics(user_id: int, is_admin: bool = False) -> dict:
    async with pool.acquire() as con:
        where = "TRUE" if is_admin else "(v.owner_id = $1 OR d.created_by = $1)"
        args = [] if is_admin else [user_id]
        row = await con.fetchrow(
            f"""SELECT count(d.id) AS deals_total,
                       count(d.id) FILTER (WHERE d.status = 'active') AS active_deals,
                       count(d.id) FILTER (WHERE d.status IN ('pending','moderation')) AS pending_deals,
                       COALESCE(sum(d.upvotes), 0) AS upvotes_total
                FROM deals d JOIN venues v ON v.id = d.venue_id
                WHERE {where}""",
            *args)
        ev_where = "TRUE" if is_admin else "(v.owner_id = $1 OR d.created_by = $1)"
        ev_row = await con.fetchrow(
            f"""SELECT count(*) FILTER (WHERE e.event_type = 'view') AS views_total,
                       count(*) FILTER (WHERE e.event_type = 'click') AS clicks_total
                FROM interaction_events e
                LEFT JOIN deals d ON d.id = e.deal_id
                LEFT JOIN venues v ON v.id = COALESCE(e.venue_id, d.venue_id)
                WHERE {ev_where}""",
            *args)
    return {**dict(row), "views_total": ev_row["views_total"], "clicks_total": ev_row["clicks_total"]}


# ---------------------------------------------------------------- ML interaction events
async def log_event(user_id: int | None, client_key: str, event_type: str,
                    deal_id: int | None = None, venue_id: int | None = None,
                    position: int | None = None, score: float | None = None,
                    ctx: dict | None = None) -> int | None:
    """None if there is no deal or venue with this id (this used to cause a 500 error).
    ctx: the user's lat, lon, radius and budget at the moment of the impression (needed to train the ML ranking)."""
    ctx = ctx or {}
    async with pool.acquire() as con:
        try:
            return await con.fetchval(
                """INSERT INTO interaction_events
                     (user_id, client_key, event_type, deal_id, venue_id, position, score, lat, lon, radius, budget)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id""",
                user_id, client_key, event_type, deal_id, venue_id, position, score,
                ctx.get("lat"), ctx.get("lon"), ctx.get("radius"), ctx.get("budget"))
        except asyncpg.ForeignKeyViolationError:
            return None


async def category_affinity(user_id: int | None, client_key: str | None) -> dict:
    """How many times the user (or device) opened, saved and confirmed deals of each category
    in the last 90 days. This is the personalization feature of the ML ranking."""
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT v.category, count(*) AS n
               FROM interaction_events e
               JOIN deals d ON d.id = e.deal_id JOIN venues v ON v.id = d.venue_id
               WHERE e.event_type IN ('click', 'save', 'upvote')
                 AND e.created_at > now() - interval '90 days'
                 AND (($1::int IS NOT NULL AND e.user_id = $1) OR ($2::text IS NOT NULL AND e.client_key = $2))
               GROUP BY v.category""",
            user_id, client_key)
    return {r["category"]: r["n"] for r in rows}


async def ml_catalog() -> list[dict]:
    """All active deals with venue coordinates: the catalog for the session simulator."""
    async with pool.acquire() as con:
        rows = await con.fetch(DEAL_SELECT.format(extra="") + f"WHERE {ACTIVE}")
    return [dict(r) for r in rows]


async def ml_real_impressions(limit: int = 50000) -> list[dict]:
    """Real impressions from the log: deal features at training time, the impression context and whether
    the same device clicked / saved / confirmed the same deal within 30 minutes."""
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT e.position, e.radius, e.budget, e.created_at,
                      d.price, d.old_price, d.upvotes, d.deal_type, v.category, v.rating, v.hours AS venue_hours,
                      ST_Distance(v.geom, ST_SetSRID(ST_MakePoint(e.lon, e.lat), 4326)::geography) AS distance_m,
                      EXISTS (SELECT 1 FROM interaction_events c
                              WHERE c.deal_id = e.deal_id AND c.client_key = e.client_key
                                AND c.event_type IN ('click', 'save', 'upvote')
                                AND c.created_at >= e.created_at
                                AND c.created_at < e.created_at + interval '30 minutes') AS clicked
               FROM interaction_events e
               JOIN deals d ON d.id = e.deal_id JOIN venues v ON v.id = d.venue_id
               WHERE e.event_type = 'view' AND e.lat IS NOT NULL AND e.lon IS NOT NULL AND e.position IS NOT NULL
               ORDER BY e.id DESC LIMIT $1""",
            limit)
    return [dict(r) for r in rows]


async def ml_save_model(algo: str, payload: dict, metrics: dict, active: bool) -> dict:
    async with pool.acquire() as con:
        async with con.transaction():
            if active:
                await con.execute("UPDATE ml_models SET active = false WHERE active")
            r = await con.fetchrow(
                """INSERT INTO ml_models (algo, payload, metrics, active) VALUES ($1, $2::jsonb, $3::jsonb, $4)
                   RETURNING id, created_at""",
                algo, json.dumps(payload), json.dumps(metrics, default=str), active)
    return dict(r)


async def ml_load_active() -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            "SELECT id, algo, payload, metrics, created_at FROM ml_models WHERE active ORDER BY id DESC LIMIT 1")
    if not r:
        return None
    d = dict(r)
    for k in ("payload", "metrics"):
        if isinstance(d[k], str):
            d[k] = json.loads(d[k])
    return d


async def get_events_summary(limit: int = 100) -> dict:
    async with pool.acquire() as con:
        counts = await con.fetch(
            "SELECT event_type, count(*) AS cnt FROM interaction_events GROUP BY event_type")
        recent = await con.fetch(
            """SELECT e.id, e.event_type, e.deal_id, e.venue_id, e.position, e.score, e.created_at
               FROM interaction_events e ORDER BY e.id DESC LIMIT $1""",
            limit)
    by_type = {r["event_type"]: r["cnt"] for r in counts}
    views = by_type.get("view", 0)
    clicks = by_type.get("click", 0)
    return {
        "counts": by_type,
        "ctr": round(clicks / views, 4) if views else 0.0,
        "recent": [dict(r) for r in recent],
    }


# ---------------------------------------------------------------- support tickets & system overview
async def create_support_ticket(user_id: int | None, client_key: str, contact: str | None,
                                topic: str, message: str) -> dict:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            """INSERT INTO support_tickets (user_id, client_key, contact, topic, message)
               VALUES ($1,$2,$3,$4,$5)
               RETURNING id, topic, message, status, created_at""",
            user_id, client_key, contact, topic, message)
    return dict(r)


async def list_support_tickets(limit: int = 50) -> list[dict]:
    async with pool.acquire() as con:
        rows = await con.fetch(
            """SELECT t.id, t.user_id, u.username, t.contact, t.topic, t.message,
                      t.status, t.admin_reply, t.created_at
               FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id
               ORDER BY (t.status = 'open') DESC, t.created_at DESC LIMIT $1""",
            limit)
    return [dict(r) for r in rows]


async def resolve_support_ticket(ticket_id: int, reply: str | None = None) -> dict | None:
    async with pool.acquire() as con:
        r = await con.fetchrow(
            """UPDATE support_tickets SET status='resolved', admin_reply=COALESCE($2, admin_reply)
               WHERE id=$1 RETURNING id, status, admin_reply""",
            ticket_id, reply)
    return dict(r) if r else None


async def get_system_overview() -> dict:
    async with pool.acquire() as con:
        row = await con.fetchrow(
            """SELECT (SELECT count(*) FROM venues) AS venues,
                      (SELECT count(*) FROM deals WHERE status='active') AS active_deals,
                      (SELECT count(*) FROM deals WHERE status IN ('pending','moderation')) AS pending_deals,
                      (SELECT count(*) FROM menu_items) AS menu_items,
                      (SELECT count(*) FROM users) AS users,
                      (SELECT count(*) FROM reviews WHERE status='visible') AS reviews,
                      (SELECT count(*) FROM support_tickets WHERE status='open') AS open_tickets,
                      (SELECT count(*) FROM interaction_events) AS events""")
    return dict(row)
