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


async def _cli() -> None:
    await db.init_db()
    await cache.init_cache()
    try:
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
