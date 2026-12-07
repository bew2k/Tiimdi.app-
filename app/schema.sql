CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    email         TEXT UNIQUE,
    display_name  TEXT,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'business', 'mod', 'admin')),
    points        INT NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ DEFAULT now()
);
-- tokens issued before this moment are invalid (demo account locked, password changed)
ALTER TABLE users ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS venues (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL,
    category    TEXT NOT NULL,              -- cafe | fastfood | canteen | bakery | grocery | coffee
    address     TEXT,
    rating      NUMERIC(2,1) DEFAULT 4.0,
    geom        geography(Point, 4326) NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE venues ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS menu_photo_url TEXT;   -- photo of the paper menu
ALTER TABLE venues ADD COLUMN IF NOT EXISTS hours TEXT;           -- '08:00-20:00'
ALTER TABLE venues ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT false;   -- confirmed by a moderator
ALTER TABLE venues ADD COLUMN IF NOT EXISTS owner_id INT REFERENCES users(id) ON DELETE SET NULL;
-- GiST (R-Tree) index makes ST_DWithin fast
CREATE INDEX IF NOT EXISTS venues_geom_gix ON venues USING GIST (geom);

CREATE TABLE IF NOT EXISTS deals (
    id          SERIAL PRIMARY KEY,
    venue_id    INT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    price       INT NOT NULL CHECK (price >= 0),      -- KZT
    old_price   INT CHECK (old_price IS NULL OR old_price >= price),
    description TEXT,
    upvotes     INT NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'active',        -- active | pending | moderation | rejected
    starts_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    ends_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE deals ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS deal_type TEXT NOT NULL DEFAULT 'regular';
CREATE INDEX IF NOT EXISTS deals_venue_idx ON deals(venue_id);

CREATE TABLE IF NOT EXISTS menu_items (
    id          SERIAL PRIMARY KEY,
    venue_id    INT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    price       INT NOT NULL CHECK (price >= 0),      -- KZT
    category    TEXT NOT NULL DEFAULT 'other',
    created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS menu_items_venue_idx ON menu_items(venue_id);

CREATE TABLE IF NOT EXISTS reviews (
    id          SERIAL PRIMARY KEY,
    venue_id    INT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    author      TEXT NOT NULL,
    rating      INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'visible',      -- visible | hidden (moderator)
    created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reviews_venue_idx ON reviews(venue_id);
-- one review per venue per device (resubmitting replaces the previous one)
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS author_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS reviews_one_per_author ON reviews(venue_id, author_key);
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS reports_count INT NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
-- base venue rating: the final rating is smoothed by reviews, a single review barely changes it
ALTER TABLE venues ADD COLUMN IF NOT EXISTS base_rating NUMERIC(2,1);

-- venue applications: the "business" role is granted only by a moderator after review
CREATE TABLE IF NOT EXISTS business_requests (
    id            SERIAL PRIMARY KEY,
    venue_name    TEXT NOT NULL,
    address       TEXT,
    phone         TEXT,
    contact_name  TEXT,
    comment       TEXT,
    status        TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | rejected
    created_at    TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE business_requests ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE business_requests ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE business_requests ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS saved_deals (
    user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    deal_id    INT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (user_id, deal_id)
);

CREATE TABLE IF NOT EXISTS deal_upvotes (
    deal_id    INT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (deal_id, user_id)
);

CREATE TABLE IF NOT EXISTS interaction_events (
    id         BIGSERIAL PRIMARY KEY,
    user_id    INT REFERENCES users(id) ON DELETE SET NULL,
    client_key TEXT NOT NULL,
    deal_id    INT REFERENCES deals(id) ON DELETE CASCADE,
    venue_id   INT REFERENCES venues(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (event_type IN ('view', 'click', 'upvote', 'save')),
    position   INT,
    score      REAL,
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_deal_idx ON interaction_events(deal_id, event_type);
-- impression context for training the ML ranking: where the user was, which radius and budget
ALTER TABLE interaction_events ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE interaction_events ADD COLUMN IF NOT EXISTS lon DOUBLE PRECISION;
ALTER TABLE interaction_events ADD COLUMN IF NOT EXISTS radius INT;
ALTER TABLE interaction_events ADD COLUMN IF NOT EXISTS budget INT;
CREATE INDEX IF NOT EXISTS events_client_idx ON interaction_events(client_key, created_at);

-- trained ranking models (app/ml.py): weights, offline evaluation metrics, the active model
CREATE TABLE IF NOT EXISTS ml_models (
    id          SERIAL PRIMARY KEY,
    algo        TEXT NOT NULL,
    payload     JSONB NOT NULL,
    metrics     JSONB NOT NULL,
    active      BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_tickets (
    id          SERIAL PRIMARY KEY,
    user_id     INT REFERENCES users(id) ON DELETE SET NULL,
    client_key  TEXT NOT NULL,
    contact     TEXT,
    topic       TEXT NOT NULL DEFAULT 'general',
    message     TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    admin_reply TEXT,
    created_at  TIMESTAMPTZ DEFAULT now()
);

-- secrets of this install (currently only the JWT signing key, if JWT_SECRET is not set in .env)
CREATE TABLE IF NOT EXISTS app_secrets (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- review authors blocked by moderators: device "d:...", hashed address "ip:..." or account "u:..."
CREATE TABLE IF NOT EXISTS blocked_authors (
    author_key TEXT PRIMARY KEY,
    blocked_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
