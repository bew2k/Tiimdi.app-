"""FastAPI integration tests (TestClient): JWT auth, RBAC, moderation, menu search and deal types."""
import time
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app import auth, main


class FakeState:
    def __init__(self):
        self.users = {
            1: {"id": 1, "username": "admin", "email": "admin@tiimdi.kz", "display_name": "Админ",
                "password_hash": auth.hash_password("Admin123!"), "role": "admin", "points": 0,
                "created_at": datetime.now(timezone.utc)},
            2: {"id": 2, "username": "business", "email": "biz@tiimdi.kz", "display_name": "Бизнес",
                "password_hash": auth.hash_password("Biz12345!"), "role": "business", "points": 0,
                "created_at": datetime.now(timezone.utc)},
            3: {"id": 3, "username": "student", "email": "st@uni.edu.kz", "display_name": "Студент",
                "password_hash": auth.hash_password("Pass1234!"), "role": "user", "points": 0,
                "created_at": datetime.now(timezone.utc)},
            4: {"id": 4, "username": "moderator", "email": "mod@tiimdi.kz", "display_name": "Модератор",
                "password_hash": auth.hash_password("Mod12345!"), "role": "mod", "points": 0,
                "created_at": datetime.now(timezone.utc)},
        }
        self.next_uid = 5
        self.venues = {
            16: {"id": 16, "name": "Panini Corner", "category": "fastfood", "owner_id": 2, "verified": True},
            17: {"id": 17, "name": "Other place", "category": "cafe", "owner_id": 99, "verified": True},
        }
        self.deals = {
            1: {"id": 1, "venue_id": 16, "venue_name": "Panini Corner", "category": "fastfood",
                "title": "Набор-сюрприз", "price": 650, "old_price": 1400, "description": "Бокс",
                "upvotes": 4, "status": "active", "deal_type": "surprise_box",
                "lat": 43.2345, "lon": 76.9067, "distance_m": 120.0, "rating": 4.6,
                "ends_at": None, "address": "ул. Тестовая 10", "venue_photo": None,
                "venue_menu_photo": None, "venue_hours": "08:00-20:00", "venue_phone": None,
                "venue_verified": True, "created_by": 2},
        }
        self.next_did = 2
        self.biz_requests = {
            1: {"id": 1, "venue_name": "New Cafe", "address": "ул. Тестовая 1", "phone": "+7700",
                "contact_name": "Студент", "comment": None, "status": "pending", "user_id": 3,
                "username": "student", "created_at": datetime.now(timezone.utc)},
        }
        self.reviews = {
            1: {"id": 1, "venue_id": 16, "venue_name": "Panini Corner", "author": "Гость",
                "rating": 2, "body": "Спам", "status": "visible", "reports_count": 0,
                "created_at": datetime.now(timezone.utc)},
        }
        self.favorites: set[tuple[int, int]] = set()
        self.upvotes: set[tuple[int, int]] = set()
        self.events: list[dict] = []
        self.tickets: list[dict] = []


class APIIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.st = FakeState()
        self._orig = {}

        def patch(mod, name, fn):
            self._orig[(mod, name)] = getattr(mod, name)
            setattr(mod, name, fn)

        async def noop(*a, **kw): return None
        async def always_true(*a, **kw): return True
        async def cache_miss(*a, **kw): return None

        patch(main.db, "init_db", noop)
        patch(main.db, "close_db", noop)
        patch(main.cache, "init_cache", noop)
        patch(main.cache, "close_cache", noop)
        patch(main.cache, "ping", always_true)
        patch(main.cache, "cache_get", cache_miss)
        patch(main.cache, "cache_set", noop)
        patch(main.cache, "invalidate", noop)
        patch(main.cache, "rate_limit", always_true)
        patch(main.cache, "first_time", always_true)

        async def get_user_by_id(uid):
            u = self.st.users.get(uid)
            return {k: v for k, v in u.items() if k != "password_hash"} if u else None

        async def get_user_by_login(login):
            for u in self.st.users.values():
                if u["username"].lower() == login.lower() or (u["email"] and u["email"].lower() == login.lower()):
                    return dict(u)
            return None

        async def create_user(username, email, display_name, password_hash, role="user"):
            for u in self.st.users.values():
                if u["username"].lower() == username.lower():
                    return None
            uid = self.st.next_uid
            self.st.next_uid += 1
            u = {"id": uid, "username": username, "email": email, "display_name": display_name or username,
                 "password_hash": password_hash, "role": role, "points": 0, "created_at": datetime.now(timezone.utc)}
            self.st.users[uid] = u
            return {k: v for k, v in u.items() if k != "password_hash"}

        async def get_user_profile_stats(uid):
            return {"saved_count": sum(1 for u, _ in self.st.favorites if u == uid),
                    "upvotes_count": sum(1 for _, u in self.st.upvotes if u == uid),
                    "deals_count": 0, "my_deals": []}

        async def add_points(uid, delta):
            self.st.users[uid]["points"] += delta
            return self.st.users[uid]["points"]

        async def get_venue_owner(vid):
            return self.st.venues.get(vid)

        async def create_venue(name, category, address, lat, lon, owner_id=None, hours=None, phone=None):
            vid = max(self.st.venues) + 1
            v = {"id": vid, "name": name, "category": category, "address": address,
                 "rating": 4.0, "lat": lat, "lon": lon, "owner_id": owner_id, "hours": hours, "phone": phone, "verified": False}
            self.st.venues[vid] = v
            return v

        async def create_deal(venue_id, title, price, old_price, description, ends_at, status="active", created_by=None, deal_type="regular"):
            did = self.st.next_did
            self.st.next_did += 1
            v = self.st.venues[venue_id]
            d = {"id": did, "venue_id": venue_id, "venue_name": v["name"], "category": v["category"],
                 "title": title, "price": price, "old_price": old_price, "description": description,
                 "upvotes": 0, "status": status, "deal_type": deal_type, "lat": 43.235, "lon": 76.909,
                 "distance_m": 50.0, "rating": 4.5, "ends_at": ends_at, "created_by": created_by}
            self.st.deals[did] = d
            return d

        async def deals_nearby(lat, lon, radius, category, max_price, deal_type=None):
            return [dict(d) for d in self.st.deals.values()
                    if d["status"] == "active"
                    and (not category or d["category"] == category)
                    and (max_price is None or d["price"] <= max_price)
                    and (not deal_type or d["deal_type"] == deal_type)]

        async def search_menu(lat, lon, radius, query, max_price=None, limit=40):
            if "лагман" in query.lower():
                return [{"item_id": 10, "dish_name": "Лагман уйгурский", "price": 1600, "dish_category": "main",
                         "venue_id": 25, "venue_name": "Лагман-хаус", "venue_category": "canteen",
                         "distance_m": 210}]
            return []

        async def save_menu(vid, rows, replace): return len(rows)

        async def save_favorite(uid, did):
            if did not in self.st.deals:
                return None
            self.st.favorites.add((uid, did))
            return True

        async def list_favorites(uid):
            return [{**self.st.deals[d], "discount_pct": 54} for u, d in self.st.favorites if u == uid and d in self.st.deals]

        async def remove_favorite(uid, did):
            self.st.favorites.discard((uid, did))

        async def upvote(did, user_id=None):
            if did not in self.st.deals:
                return None, False
            if user_id is not None:
                if (did, user_id) in self.st.upvotes:
                    return 0, True
                self.st.upvotes.add((did, user_id))
                self.st.users[user_id]["points"] += 2
            self.st.deals[did]["upvotes"] += 1
            return self.st.deals[did]["upvotes"], False

        async def list_business_requests(status="pending"):
            return [r for r in self.st.biz_requests.values() if status == "all" or r["status"] == status]

        async def decide_business_request(rid, decision, reviewer_id):
            r = self.st.biz_requests.get(rid)
            if not r:
                return None
            r["status"] = decision
            if decision == "approved" and r["user_id"] in self.st.users:
                self.st.users[r["user_id"]]["role"] = "business"
            return {"id": rid, "venue_name": r["venue_name"], "status": decision, "user_id": r["user_id"]}

        async def list_deals_for_mod(status="pending"):
            return [d for d in self.st.deals.values() if status == "all" or d["status"] == status]

        async def set_deal_status(did, status):
            d = self.st.deals.get(did)
            if not d:
                return None
            d["status"] = status
            return {"id": did, "title": d["title"], "status": status}

        async def report_review(rid):
            r = self.st.reviews.get(rid)
            if not r:
                return None
            r["reports_count"] += 1
            return r["reports_count"]

        async def list_reviews_for_mod(limit=50):
            return list(self.st.reviews.values())

        async def set_review_status(rid, status):
            r = self.st.reviews.get(rid)
            if not r:
                return None
            r["status"] = status
            return {"id": rid, "venue_id": r["venue_id"], "status": status}

        async def list_users_for_admin(limit=100):
            return [{k: v for k, v in u.items() if k != "password_hash"} for u in self.st.users.values()]

        async def set_user_role(uid, role):
            u = self.st.users.get(uid)
            if not u:
                return None
            u["role"] = role
            return {"id": uid, "username": u["username"], "role": role}

        async def log_event(uid, ckey, etype, deal_id=None, venue_id=None, position=None, score=None, ctx=None):
            if (deal_id is not None and deal_id not in self.st.deals) or (venue_id is not None and venue_id not in self.st.venues):
                return None                                   # like a ForeignKeyViolation in the real DB
            eid = len(self.st.events) + 1
            self.st.events.append({"id": eid, "event_type": etype, "deal_id": deal_id,
                                   "venue_id": venue_id, "position": position, "score": score,
                                   "created_at": datetime.now(timezone.utc)})
            return eid

        async def get_events_summary(limit=100):
            counts = {}
            for e in self.st.events:
                counts[e["event_type"]] = counts.get(e["event_type"], 0) + 1
            return {"counts": counts, "ctr": 0.0, "recent": self.st.events[-limit:]}

        async def venues_nearby(lat, lon, radius):
            return [
                {"id": 16, "name": "Panini Corner", "category": "fastfood", "distance_m": 120.0, "active_deals": 1,
                 "menu_items": [{"name": "Донер классический", "price": 700, "category": "main"},
                                {"name": "Чай чёрный", "price": 250, "category": "drink"}]},
            ]

        async def create_support_ticket(uid, ckey, contact, topic, message):
            t = {"id": len(self.st.tickets) + 1, "user_id": uid, "username": None, "contact": contact,
                 "topic": topic, "message": message, "status": "open", "admin_reply": None,
                 "created_at": datetime.now(timezone.utc)}
            self.st.tickets.append(t)
            return t

        async def list_support_tickets(limit=50):
            return list(self.st.tickets)

        async def resolve_support_ticket(tid, reply=None):
            for t in self.st.tickets:
                if t["id"] == tid:
                    t["status"] = "resolved"
                    t["admin_reply"] = reply
                    return {"id": tid, "status": "resolved", "admin_reply": reply}
            return None

        async def get_deal(did):
            d = self.st.deals.get(did)
            return {k: v for k, v in d.items() if k != "created_by"} if d else None

        async def get_deal_access(did):
            d = self.st.deals.get(did)
            if not d:
                return None
            return {"created_by": d.get("created_by"), "owner_id": self.st.venues[d["venue_id"]]["owner_id"]}

        async def get_system_overview():
            return {"venues": len(self.st.venues), "active_deals": len(self.st.deals), "pending_deals": 0,
                    "menu_items": 2, "users": len(self.st.users), "reviews": len(self.st.reviews),
                    "open_tickets": sum(1 for t in self.st.tickets if t["status"] == "open"),
                    "events": len(self.st.events)}

        for name, fn in [
            ("get_user_by_id", get_user_by_id), ("get_user_by_login", get_user_by_login),
            ("create_user", create_user), ("get_user_profile_stats", get_user_profile_stats),
            ("add_points", add_points), ("get_venue_owner", get_venue_owner),
            ("create_venue", create_venue), ("create_deal", create_deal),
            ("deals_nearby", deals_nearby), ("venues_nearby", venues_nearby), ("search_menu", search_menu),
            ("save_menu", save_menu), ("save_favorite", save_favorite),
            ("list_favorites", list_favorites), ("remove_favorite", remove_favorite),
            ("upvote", upvote), ("list_business_requests", list_business_requests),
            ("decide_business_request", decide_business_request), ("list_deals_for_mod", list_deals_for_mod),
            ("set_deal_status", set_deal_status), ("report_review", report_review),
            ("list_reviews_for_mod", list_reviews_for_mod), ("set_review_status", set_review_status),
            ("list_users_for_admin", list_users_for_admin), ("set_user_role", set_user_role),
            ("log_event", log_event), ("get_events_summary", get_events_summary),
            ("create_support_ticket", create_support_ticket), ("list_support_tickets", list_support_tickets),
            ("resolve_support_ticket", resolve_support_ticket), ("get_system_overview", get_system_overview),
            ("get_deal", get_deal), ("get_deal_access", get_deal_access),
        ]:
            patch(main.db, name, fn)
        self._set(auth, "DEMO_ENABLED", False)        # as on a server by default; tests enable it explicitly

        self.client = TestClient(main.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        for (mod, name), orig in self._orig.items():
            setattr(mod, name, orig)

    def _set(self, mod, name, value):
        self._orig.setdefault((mod, name), getattr(mod, name))
        setattr(mod, name, value)

    def _login(self, username, password, headers=None):
        r = self.client.post("/auth/login", json={"login": username, "password": password}, headers=headers or {})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["access_token"]

    # ---------------------------------------------------------------- v0.23 fixes
    def test_demo_accounts_hidden_when_demo_mode_off(self):
        self.assertFalse(self.client.get("/health").json()["demo_accounts"])
        self.assertEqual(self.client.get("/auth/demo-accounts").status_code, 404)

    def test_demo_accounts_listed_and_staff_blocked_through_tunnel(self):
        self._set(auth, "DEMO_ENABLED", True)
        self.assertTrue(self.client.get("/health").json()["demo_accounts"])
        local = self.client.get("/auth/demo-accounts").json()["items"]
        self.assertEqual({a["username"] for a in local}, {"student", "business", "moderator", "admin"})

        tunnel = {"CF-Connecting-IP": "203.0.113.5", "CF-Ray": "abc123"}
        remote = self.client.get("/auth/demo-accounts", headers=tunnel).json()["items"]
        self.assertEqual({a["username"] for a in remote}, {"student", "business"})

        # The demo admin cannot log in via the internet link, but can on the local machine
        r = self.client.post("/auth/login", json={"login": "admin", "password": "Admin123!"}, headers=tunnel)
        self.assertEqual(r.status_code, 403)
        atok = self._login("admin", "Admin123!")
        self.assertEqual(self.client.get("/admin/users", headers={"Authorization": f"Bearer {atok}"}).status_code, 200)
        # ...and their token cannot be used through the tunnel
        self.assertEqual(self.client.get("/admin/users", headers={"Authorization": f"Bearer {atok}", **tunnel}).status_code, 403)
        # A regular demo student can log in through the tunnel
        self._login("student", "Pass1234!", headers=tunnel)

    def test_disabled_account_token_is_rejected(self):
        tok = self._login("student", "Pass1234!")
        self.st.users[3]["disabled"] = True               # this is how get_user_by_id marks a locked demo account
        self.assertEqual(self.client.get("/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code, 401)

    def test_tokens_issued_before_reset_are_rejected(self):
        tok = self._login("admin", "Admin123!")
        hdr = {"Authorization": f"Bearer {tok}"}
        self.assertEqual(self.client.get("/auth/me", headers=hdr).status_code, 200)
        # password changed (e.g. the demo admin became a real one): tokens issued earlier are invalid
        self.st.users[1]["tokens_valid_after"] = datetime.fromtimestamp(time.time() + 5, timezone.utc)
        self.assertEqual(self.client.get("/auth/me", headers=hdr).status_code, 401)

    def test_token_signed_with_other_secret_is_rejected(self):
        tok = self._login("student", "Pass1234!")
        old = auth._secret
        try:
            auth.set_secret("another-installation-secret-" + "x" * 20)
            self.assertEqual(self.client.get("/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code, 401)
        finally:
            auth.set_secret(old)

    def test_admin_cannot_change_own_role(self):
        hdr = {"Authorization": f"Bearer {self._login('admin', 'Admin123!')}"}
        self.assertEqual(self.client.post("/admin/users/1/role", json={"role": "user"}, headers=hdr).status_code, 400)
        self.assertEqual(self.st.users[1]["role"], "admin")
        self.assertEqual(self.client.post("/admin/users/3/role", json={"role": "business"}, headers=hdr).status_code, 200)

    def test_event_for_unknown_deal_is_404_not_500(self):
        self.assertEqual(self.client.post("/events", json={"event_type": "view", "deal_id": 999}).status_code, 404)
        self.assertEqual(self.client.post("/events", json={"event_type": "view", "deal_id": 1}).status_code, 201)

    def test_unpublished_deal_visible_only_to_author_and_staff(self):
        btok = self._login("business", "Biz12345!")
        did = self.client.post("/deals", json={"venue_id": 16, "title": "Новая акция", "price": 900},
                               headers={"Authorization": f"Bearer {btok}"}).json()["id"]
        self.assertEqual(self.client.get(f"/deals/{did}").status_code, 404)
        stok = self._login("student", "Pass1234!")
        self.assertEqual(self.client.get(f"/deals/{did}", headers={"Authorization": f"Bearer {stok}"}).status_code, 404)
        self.assertEqual(self.client.get(f"/deals/{did}", headers={"Authorization": f"Bearer {btok}"}).status_code, 200)
        mtok = self._login("moderator", "Mod12345!")
        self.assertEqual(self.client.get(f"/deals/{did}", headers={"Authorization": f"Bearer {mtok}"}).status_code, 200)
        self.assertEqual(self.client.get("/deals/1").status_code, 200)       # an active deal is visible to everyone

    def test_register_validates_email(self):
        bad = self.client.post("/auth/register", json={"username": "new_user", "password": "Password1", "email": "admin"})
        self.assertEqual(bad.status_code, 422)
        ok = self.client.post("/auth/register", json={"username": "new_user", "password": "Password1", "email": ""})
        self.assertEqual(ok.status_code, 201)
        self.assertIsNone(ok.json()["user"]["email"])

    def test_menu_photo_recognition_requires_business_role(self):
        files = {"file": ("menu.png", b"\x89PNG\r\n\x1a\n" + b"0" * 32, "image/png")}
        self.assertEqual(self.client.post("/menu/extract", files=files).status_code, 401)
        utok = self._login("student", "Pass1234!")
        self.assertEqual(self.client.post("/menu/extract", files=files,
                                          headers={"Authorization": f"Bearer {utok}"}).status_code, 403)

    def test_register_login_and_me(self):
        r = self.client.post("/auth/register", json={"username": "new_student", "password": "Password1"})
        self.assertEqual(r.status_code, 201)
        tok = r.json()["access_token"]
        self.assertEqual(r.json()["user"]["role"], "user")

        me = self.client.get("/auth/me", headers={"Authorization": f"Bearer {tok}"})
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["username"], "new_student")

        dup = self.client.post("/auth/register", json={"username": "new_student", "password": "Password1"})
        self.assertEqual(dup.status_code, 409)

        bad = self.client.post("/auth/login", json={"login": "new_student", "password": "wrong"})
        self.assertEqual(bad.status_code, 401)

    def test_rbac_protects_write_endpoints(self):
        # Anonymous -> 401
        r = self.client.post("/venues", json={"name": "Cafe", "category": "cafe", "lat": 43.23, "lon": 76.90})
        self.assertEqual(r.status_code, 401)

        # Regular user -> 403
        utok = self._login("student", "Pass1234!")
        r2 = self.client.post("/deals", json={"venue_id": 16, "title": "Скидка", "price": 500},
                              headers={"Authorization": f"Bearer {utok}"})
        self.assertEqual(r2.status_code, 403)

        # Business cannot edit someone else's venue -> 403
        btok = self._login("business", "Biz12345!")
        r3 = self.client.post("/deals", json={"venue_id": 17, "title": "Чужое", "price": 500},
                              headers={"Authorization": f"Bearer {btok}"})
        self.assertEqual(r3.status_code, 403)

        # Business can create deal on own venue -> 201 with status='pending' and deal_type='happy_hour'
        r4 = self.client.post("/deals", json={
            "venue_id": 16, "title": "Ланч-бокс", "price": 700, "old_price": 1200, "deal_type": "happy_hour"
        }, headers={"Authorization": f"Bearer {btok}"})
        self.assertEqual(r4.status_code, 201)
        self.assertEqual(r4.json()["status"], "pending")
        self.assertEqual(r4.json()["deal_type"], "happy_hour")

    def test_moderation_workflow_and_admin_roles(self):
        mtok = self._login("moderator", "Mod12345!")
        btok = self._login("business", "Biz12345!")

        # Business creates pending deal
        created = self.client.post("/deals", json={"venue_id": 16, "title": "Комбо дня", "price": 800},
                                   headers={"Authorization": f"Bearer {btok}"}).json()
        did = created["id"]

        # Moderator approves business request -> student becomes business
        dec = self.client.post("/mod/business-requests/1/decision", json={"decision": "approved"},
                               headers={"Authorization": f"Bearer {mtok}"})
        self.assertEqual(dec.status_code, 200)
        self.assertEqual(self.st.users[3]["role"], "business")

        # Moderator activates deal
        act = self.client.post(f"/mod/deals/{did}/status", json={"status": "active"},
                               headers={"Authorization": f"Bearer {mtok}"})
        self.assertEqual(act.status_code, 200)
        self.assertEqual(act.json()["status"], "active")

        # Report + hide review
        rep = self.client.post("/reviews/1/report")
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(rep.json()["reports_count"], 1)
        vis = self.client.post("/mod/reviews/1/visibility", json={"status": "hidden"},
                               headers={"Authorization": f"Bearer {mtok}"})
        self.assertEqual(vis.status_code, 200)
        self.assertEqual(vis.json()["status"], "hidden")

    def test_menu_search_deal_types_favorites_and_events(self):
        # Menu search
        ms = self.client.get("/menu/search", params={"q": "лагман", "lat": 43.2352, "lon": 76.9094})
        self.assertEqual(ms.status_code, 200)
        self.assertEqual(ms.json()["count"], 1)
        self.assertEqual(ms.json()["items"][0]["dish_name"], "Лагман уйгурский")

        # Deal type filter
        sb = self.client.get("/deals/nearby", params={"lat": 43.2352, "lon": 76.9094, "deal_type": "surprise_box"})
        self.assertEqual(sb.status_code, 200)
        self.assertEqual(sb.json()["count"], 1)
        self.assertEqual(sb.json()["items"][0]["deal_type"], "surprise_box")

        # Favorites & Upvote & Events
        utok = self._login("student", "Pass1234!")
        hdr = {"Authorization": f"Bearer {utok}"}
        self.assertEqual(self.client.post("/favorites/1", headers=hdr).status_code, 201)
        self.assertEqual(len(self.client.get("/favorites", headers=hdr).json()["items"]), 1)
        self.assertEqual(self.client.post("/deals/1/upvote", headers=hdr).status_code, 200)
        self.assertEqual(self.client.post("/deals/1/upvote", headers=hdr).status_code, 409)
        self.assertEqual(self.client.post("/events", json={"event_type": "click", "deal_id": 1}, headers=hdr).status_code, 201)
        self.assertEqual(self.client.delete("/favorites/1", headers=hdr).status_code, 200)

    def test_ai_chat_combo_support_and_admin_overview(self):
        # AI chat food query
        ask = self.client.post("/ai/ask", json={"query": "хочу донер до 1000 тг"})
        self.assertEqual(ask.status_code, 200)
        data = ask.json()
        self.assertIn("650", data["reply"])
        self.assertTrue(len(data["deals"]) >= 1)

        # AI chat support query
        sup_ask = self.client.post("/ai/ask", json={"query": "нужна поддержка"})
        self.assertEqual(sup_ask.status_code, 200)
        self.assertTrue(sup_ask.json()["show_support_form"])

        # Combo suggest
        cmb = self.client.get("/combo/suggest", params={"lat": 43.2352, "lon": 76.9094, "budget": 1200})
        self.assertEqual(cmb.status_code, 200)
        self.assertIsNotNone(cmb.json()["combo"])

        # Support ticket lifecycle + Admin overview
        sup = self.client.post("/support", json={"topic": "bug", "message": "Тестовое обращение"})
        self.assertEqual(sup.status_code, 201)
        tid = sup.json()["id"]

        atok = self._login("admin", "Admin123!")
        hdr = {"Authorization": f"Bearer {atok}"}
        self.assertEqual(len(self.client.get("/mod/support", headers=hdr).json()["items"]), 1)
        res = self.client.post(f"/mod/support/{tid}/resolve", json={"reply": "Ок"}, headers=hdr)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "resolved")
        ov = self.client.get("/admin/overview", headers=hdr)
        self.assertEqual(ov.status_code, 200)
        self.assertIn("counts", ov.json())

    # ---------------------------------------------------------------- ML ranking (v0.24)
    def test_ml_sort_falls_back_to_formula_without_model(self):
        self._set(main.ml, "ACTIVE", None)
        r = self.client.get("/deals/nearby", params={"lat": 43.2352, "lon": 76.9094, "sort": "ml"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["ranker"], "formula")
        self.assertIn("score_parts", r.json()["items"][0])
        self.assertFalse(self.client.get("/ml/model").json()["active"])

    def test_ml_sort_uses_active_model_with_personal_affinity(self):
        try:
            from test_ml import catalog
        except ImportError:
            from tests.test_ml import catalog
        model, rep = main.ml.train_evaluate(catalog(), n_sessions=600, seed=4)
        self._set(main.ml, "ACTIVE", model)
        self._set(main.ml, "ACTIVE_INFO", {"id": 1, "created_at": None, "report": rep})
        seen = {}

        async def category_affinity(uid, ckey):
            seen["key"] = ckey
            return {"fastfood": 5}
        self._set(main.db, "category_affinity", category_affinity)
        r = self.client.get("/deals/nearby", params={"lat": 43.2352, "lon": 76.9094, "sort": "ml", "budget": 1500},
                            headers={"X-Device-Id": "device-1234567890abcdef"})
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertEqual(body["ranker"], "ml")
        self.assertIn("ml_score", body["items"][0])
        self.assertEqual(seen["key"], "d:device-1234567890abcdef")
        info = self.client.get("/ml/model").json()
        self.assertTrue(info["active"])
        self.assertIn("ndcg@5", info["metrics"]["ml"])

    def test_ml_training_requires_admin(self):
        stok = self._login("student", "Pass1234!")
        r = self.client.post("/admin/ml/train", headers={"Authorization": f"Bearer {stok}"})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.post("/admin/ml/train").status_code, 401)

    def test_event_context_is_stored(self):
        stored = {}

        async def log_event(uid, ckey, etype, deal_id=None, venue_id=None, position=None, score=None, ctx=None):
            stored.update(ctx or {})
            return 1
        self._set(main.db, "log_event", log_event)
        r = self.client.post("/events", json={"event_type": "view", "deal_id": 1, "position": 0,
                                              "lat": 43.2352, "lon": 76.9094, "radius": 800, "budget": 1200})
        self.assertEqual(r.status_code, 201)
        # the search point is stored rounded to ~100 m (privacy)
        self.assertEqual(stored, {"lat": 43.235, "lon": 76.909, "radius": 800, "budget": 1200})

    # ---------------------------------------------------------------- v0.25: store readiness
    def _fake_deletion(self):
        async def get_password_hash(uid):
            u = self.st.users.get(uid)
            return u["password_hash"] if u else None

        async def delete_user(uid):
            u = self.st.users.get(uid)
            if not u:
                return "not_found"
            if u["role"] == "admin" and not any(x["role"] == "admin" and x["id"] != uid for x in self.st.users.values()):
                return "last_admin"
            del self.st.users[uid]
            return "deleted"
        self._set(main.db, "get_password_hash", get_password_hash)
        self._set(main.db, "delete_user", delete_user)

    def test_account_deletion_requires_password_and_removes_the_account(self):
        self._fake_deletion()
        tok = self.client.post("/auth/register", json={"username": "leaver", "password": "Password1"}).json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        self.assertEqual(self.client.request("DELETE", "/auth/me", json={"password": "Password1"}).status_code, 401)
        wrong = self.client.request("DELETE", "/auth/me", json={"password": "nope"}, headers=h)
        self.assertEqual(wrong.status_code, 403)       # not 401: a typo must not sign the person out
        ok = self.client.request("DELETE", "/auth/me", json={"password": "Password1"}, headers=h)
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(ok.json(), {"deleted": True})
        self.assertEqual(self.client.get("/auth/me", headers=h).status_code, 401)
        self.assertEqual(self.client.post("/auth/login", json={"login": "leaver", "password": "Password1"}).status_code, 401)

    def test_last_admin_and_demo_accounts_cannot_be_deleted(self):
        self._fake_deletion()
        atok = self._login("admin", "Admin123!")
        r = self.client.request("DELETE", "/auth/me", json={"password": "Admin123!"}, headers={"Authorization": f"Bearer {atok}"})
        self.assertEqual(r.status_code, 409)
        self._set(auth, "DEMO_ENABLED", True)
        btok = self._login("business", "Biz12345!")
        r = self.client.request("DELETE", "/auth/me", json={"password": "Biz12345!"}, headers={"Authorization": f"Bearer {btok}"})
        self.assertEqual(r.status_code, 403)
        self.assertIn(2, self.st.users)

    def test_security_headers(self):
        r = self.client.get("/health")
        self.assertEqual(r.headers["x-content-type-options"], "nosniff")
        self.assertEqual(r.headers["x-frame-options"], "DENY")
        csp = r.headers["content-security-policy"]
        self.assertIn("frame-ancestors 'none'", csp)
        self.assertIn("https://tiles.openfreemap.org", csp)
        self.assertNotIn("strict-transport-security", r.headers)         # plain http in tests
        self.assertNotIn("content-security-policy", self.client.get("/docs").headers)   # Swagger loads a CDN

    def test_legal_pages_and_installable_app_files(self):
        for path, text in (("/", "manifest.webmanifest"), ("/privacy", "Политика конфиденциальности"),
                           ("/terms", "Условия использования")):
            r = self.client.get(path)
            self.assertEqual(r.status_code, 200, path)
            self.assertIn(text, r.text)
        m = self.client.get("/manifest.webmanifest")
        self.assertEqual(m.status_code, 200)
        self.assertIn("application/manifest+json", m.headers["content-type"])
        man = m.json()
        self.assertEqual(man["start_url"], "/")
        self.assertTrue(any("maskable" in i.get("purpose", "") for i in man["icons"]))
        sw = self.client.get("/sw.js")
        self.assertEqual(sw.status_code, 200)
        self.assertIn("javascript", sw.headers["content-type"])
        for icon in man["icons"]:
            self.assertEqual(self.client.get(icon["src"]).status_code, 200, icon["src"])

    def test_moderator_can_block_a_review_author(self):
        blocked = set()

        async def block_review_author(rid, mod_id):
            r = self.st.reviews.get(rid)
            if not r:
                return None
            blocked.add("d:" + "a" * 32)
            r["status"] = "hidden"
            return {"review_id": rid, "account_locked": False}

        async def is_author_blocked(key):
            return key in blocked

        async def create_review(venue_id, author, rating, body, key, user_id=None):
            return {"id": 2, "venue_id": venue_id, "updated": False}
        self._set(main.db, "block_review_author", block_review_author)
        self._set(main.db, "is_author_blocked", is_author_blocked)
        self._set(main.db, "create_review", create_review)
        dev = {"x-device-id": "a" * 32}
        review = {"author": "Гость", "rating": 5, "body": "Очень вкусно и недорого"}
        self.assertEqual(self.client.post("/venues/16/reviews", json=review, headers=dev).status_code, 201)

        utok = self._login("student", "Pass1234!")
        self.assertEqual(self.client.post("/mod/reviews/1/block-author",
                                          headers={"Authorization": f"Bearer {utok}"}).status_code, 403)
        mh = {"Authorization": f"Bearer {self._login('moderator', 'Mod12345!')}"}
        self.assertEqual(self.client.post("/mod/reviews/99/block-author", headers=mh).status_code, 404)
        r = self.client.post("/mod/reviews/1/block-author", headers=mh)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self.st.reviews[1]["status"], "hidden")
        # the blocked device cannot post new reviews
        self.assertEqual(self.client.post("/venues/16/reviews", json=review, headers=dev).status_code, 403)

    def test_app_config_shows_support_contacts_only_when_set(self):
        self._set(main, "SUPPORT_TELEGRAM", "")
        self._set(main, "SUPPORT_WHATSAPP", "")
        self.assertEqual(self.client.get("/app-config").json(), {"support": {"telegram": "", "whatsapp": ""}})
        self._set(main, "SUPPORT_TELEGRAM", "tiimdi_help")
        self._set(main, "SUPPORT_WHATSAPP", "77000000000")
        self.assertEqual(self.client.get("/app-config").json()["support"], {"telegram": "tiimdi_help", "whatsapp": "77000000000"})

    def test_csp_does_not_allow_font_cdns(self):
        csp = self.client.get("/").headers["content-security-policy"]
        self.assertNotIn("fonts.googleapis.com", csp)
        self.assertNotIn("fonts.gstatic.com", csp)

    def test_asset_links_only_when_configured(self):
        self.assertEqual(self.client.get("/.well-known/assetlinks.json").status_code, 404)
        self._set(main, "ANDROID_PACKAGE", "app.tiimdi.twa")
        self._set(main, "ANDROID_CERT_SHA256", ["AA:BB"])
        r = self.client.get("/.well-known/assetlinks.json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()[0]["target"]["package_name"], "app.tiimdi.twa")


if __name__ == "__main__":
    unittest.main()
