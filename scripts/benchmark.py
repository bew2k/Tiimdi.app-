"""Geo-search performance benchmark: PostGIS (GiST R-Tree) vs Redis cache.

Run inside the container:
    docker compose exec api python scripts/benchmark.py
"""
import asyncio
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import cache, db, ranking


def _pct(vals: list[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return round(s[idx], 3)


async def run_benchmark(lat: float = 43.2352, lon: float = 76.9094, radius: int = 1000, iterations: int = 30) -> dict:
    pg_times: list[float] = []
    redis_times: list[float] = []
    explain_plan: list[str] = []

    # 1. PostGIS query plan (checks that the GiST index is used)
    async with db.pool.acquire() as con:
        rows = await con.fetch(
            f"""EXPLAIN ANALYZE
                {db.DEAL_SELECT.format(extra=", ST_Distance(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography) AS distance_m")}
                WHERE {db.ACTIVE}
                  AND ST_DWithin(v.geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography, $3)
                ORDER BY distance_m""",
            lat, lon, float(radius),
        )
        explain_plan = [r[0] for r in rows]

    # 2. Time cold queries (PostGIS + ranking.enrich)
    sample_payload = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        deals = await db.deals_nearby(lat, lon, radius, None, None)
        deals = ranking.enrich(deals, radius, None)
        deals.sort(key=ranking.SORTS["best"])
        sample_payload = deals[:20]
        pg_times.append((time.perf_counter() - t0) * 1000.0)

    # 3. Time queries served from the Redis cache
    bench_key = f"bench:{lat:.4f}:{lon:.4f}:{radius}"
    await cache.cache_set(bench_key, sample_payload)
    redis_ok = await cache.ping()
    if redis_ok:
        for _ in range(iterations):
            t0 = time.perf_counter()
            _ = await cache.cache_get(bench_key)
            redis_times.append((time.perf_counter() - t0) * 1000.0)

    pg_avg = round(statistics.mean(pg_times), 3) if pg_times else 0.0
    rd_avg = round(statistics.mean(redis_times), 3) if redis_times else 0.0
    speedup = round(pg_avg / rd_avg, 2) if (rd_avg > 0) else None
    uses_gist = any("venues_geom_gix" in line for line in explain_plan)

    return {
        "iterations": iterations,
        "deals_found": len(sample_payload),
        "redis_available": redis_ok,
        "uses_gist_index": uses_gist,
        "postgis_ms": {"avg": pg_avg, "p50": _pct(pg_times, 50), "p95": _pct(pg_times, 95)},
        "redis_ms": {"avg": rd_avg, "p50": _pct(redis_times, 50), "p95": _pct(redis_times, 95)} if redis_ok else None,
        "speedup_factor": speedup,
        "explain_head": explain_plan[:8],
    }


SCALE_SQL = """SELECT id, ST_Distance(geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography) AS d
FROM bench_venues
WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography, $3)
ORDER BY d"""


async def run_scale_benchmark(sizes=(1_000, 10_000, 100_000, 1_000_000), radii=(300, 700, 1500),
                              iterations: int = 50, seed: int = 42) -> list[dict]:
    """Scale benchmark: N random points across Almaty in a separate bench_venues table.

    For every N and radius: ST_DWithin query time with the GiST index, without it (seq scan)
    and a Redis cache hit with the same result (median and p95, ms). The table is dropped afterwards.
    """
    import json
    import random

    rng = random.Random(seed)
    out = []
    async with db.pool.acquire() as con:
        for n in sizes:
            await con.execute("DROP TABLE IF EXISTS bench_venues")
            await con.execute("CREATE TABLE bench_venues (id SERIAL PRIMARY KEY, geom geography(Point,4326) NOT NULL)")
            # Almaty, roughly: 43.17..43.32 N, 76.80..77.05 E
            await con.execute(
                """INSERT INTO bench_venues (geom)
                   SELECT ST_SetSRID(ST_MakePoint(76.80 + random()*0.25, 43.17 + random()*0.15), 4326)::geography
                   FROM generate_series(1, $1)""", n)
            await con.execute("CREATE INDEX bench_venues_gix ON bench_venues USING GIST (geom)")
            await con.execute("ANALYZE bench_venues")
            for radius in radii:
                points = [(43.2352 + rng.uniform(-0.03, 0.03), 76.9094 + rng.uniform(-0.04, 0.04))
                          for _ in range(iterations)]
                row = {"rows": n, "radius_m": radius}
                plan = await con.fetch("EXPLAIN " + SCALE_SQL, points[0][0], points[0][1], float(radius))
                row["plan_uses_gist"] = any("bench_venues_gix" in r[0] for r in plan)
                for mode in ("gist", "seq"):
                    times, found = [], []
                    # A separate query text per mode: asyncpg caches prepared statements,
                    # and without this the seq mode would reuse the ready plan with the index.
                    sql = SCALE_SQL + f" /* {mode} */"
                    async with con.transaction():
                        if mode == "seq":
                            await con.execute("SET LOCAL enable_indexscan = off")
                            await con.execute("SET LOCAL enable_bitmapscan = off")
                        plan = await con.fetch("EXPLAIN " + sql, points[0][0], points[0][1], float(radius))
                        row[mode + "_plan"] = " | ".join(r[0].strip() for r in plan[:3])
                        await con.fetch(sql, points[0][0], points[0][1], float(radius))   # warm-up
                        for lat, lon in points:
                            t0 = time.perf_counter()
                            res = await con.fetch(sql, lat, lon, float(radius))
                            times.append((time.perf_counter() - t0) * 1000.0)
                            found.append(len(res))
                    row[mode] = {"median_ms": round(statistics.median(times), 3), "p95_ms": _pct(times, 95)}
                    row["avg_found"] = round(statistics.mean(found), 1)
                payload = [dict(r) for r in await con.fetch(SCALE_SQL, points[0][0], points[0][1], float(radius))][:100]
                if await cache.ping():
                    key = f"bench:scale:{n}:{radius}"
                    await cache.raw_set(key, payload, ttl=120)
                    times = []
                    for _ in range(iterations):
                        t0 = time.perf_counter()
                        await cache.raw_get(key)
                        times.append((time.perf_counter() - t0) * 1000.0)
                    row["redis"] = {"median_ms": round(statistics.median(times), 3), "p95_ms": _pct(times, 95)}
                row["speedup_gist_vs_seq"] = round(row["seq"]["median_ms"] / row["gist"]["median_ms"], 1) \
                    if row["gist"]["median_ms"] else None
                out.append(row)
                print(json.dumps(row), flush=True)
        await con.execute("DROP TABLE IF EXISTS bench_venues")
    return out


async def _cli() -> None:
    await db.init_db()
    await cache.init_cache()
    try:
        if "--scale" in sys.argv:
            print("=== Tiimdi scale benchmark: ST_DWithin with GiST vs sequential scan vs Redis ===")
            rows = await run_scale_benchmark()
            print("\n| rows | radius, m | found | GiST median / p95, ms | Seq scan median / p95, ms | Redis median, ms | GiST speed-up |")
            print("|---|---|---|---|---|---|---|")
            for r in rows:
                rd = r.get("redis", {}).get("median_ms", "—")
                print(f"| {r['rows']:,} | {r['radius_m']} | {r['avg_found']} | {r['gist']['median_ms']} / {r['gist']['p95_ms']} "
                      f"| {r['seq']['median_ms']} / {r['seq']['p95_ms']} | {rd} | {r['speedup_gist_vs_seq']}× |")
            return
        res = await run_benchmark()
        print("=== Tiimdi Benchmark: PostGIS (GiST) vs Redis Cache ===")
        print(f"Iterations: {res['iterations']}, Deals matched: {res['deals_found']}")
        print(f"GiST index in plan: {res['uses_gist_index']}")
        print(f"PostGIS + ranking: avg={res['postgis_ms']['avg']} ms, p50={res['postgis_ms']['p50']} ms, p95={res['postgis_ms']['p95']} ms")
        if res["redis_ms"]:
            print(f"Redis cache hit:   avg={res['redis_ms']['avg']} ms, p50={res['redis_ms']['p50']} ms, p95={res['redis_ms']['p95']} ms")
            print(f"Speedup:           {res['speedup_factor']}x")
        else:
            print("Redis cache hit:   unavailable")
        print("\nEXPLAIN ANALYZE (head):")
        for line in res["explain_head"]:
            print(" ", line)
    finally:
        await cache.close_cache()
        await db.close_db()


if __name__ == "__main__":
    asyncio.run(_cli())
