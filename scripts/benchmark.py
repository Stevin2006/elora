"""Measures Elora's own speed against a running, seeded stack. No AI provider time is included.

    scripts/dev.sh python scripts/benchmark.py [--each 60] [--json out.json]

Reports what a client on this machine sees, at modest load (5 people at once). Run scripts/reset-login-limits.sh first if sign-in is refused. It is not a capacity test.
"""
import argparse
import asyncio
import json
import os
import platform
import statistics
import time
import uuid
from pathlib import Path

import httpx
import websockets

BASE = os.environ.get("ELORA_API", "http://localhost:8000")
DEMO = json.loads((Path(__file__).parents[1] / "database/seeds/demo_accounts.json").read_text())
PEOPLE = ["ananya", "kamala", "suresh", "radha", "arjun"]


def p95(values):
    return statistics.quantiles(values, n=20)[-1]


async def sign_in(c, who):
    r = await c.post("/api/v1/auth/login", json={"identifier": f"{who}@example.com", "password": DEMO["password"]})
    r.raise_for_status()
    return {"authorization": f"Bearer {r.json()['access_token']}"}


async def timed(c, path, headers, out, n, method="GET", **kw):
    for _ in range(n):
        start = time.perf_counter()
        r = await c.request(method, path, headers=headers, **kw)
        ms = (time.perf_counter() - start) * 1000
        r.raise_for_status()
        out.append(ms)


async def together(c, path, heads, each, method="GET", **kw):
    """Everyone asks at once, each again as soon as they get an answer. Stays inside the 600-a-minute personal limit."""
    out = []
    await asyncio.gather(*(timed(c, path, h, out, each, method, **kw) for h in heads))
    return out


async def delivery(c, sender, receiver, conversation, n):
    """From pressing send to the other person's socket receiving the event."""
    out, problem = [], []
    async with websockets.connect(BASE.replace("http", "ws") + "/ws") as ws:
        await ws.send(json.dumps({"token": receiver["authorization"].split()[1]}))
        while json.loads(await ws.recv())["type"] != "ready":
            pass
        for i in range(n):
            start = time.perf_counter()
            post = asyncio.create_task(c.post(f"/api/v1/conversations/{conversation}/messages", headers=sender, json={
                "client_id": str(uuid.uuid4()), "body": f"Benchmark {i}", "media_ids": [], "voice": False}))
            post.add_done_callback(lambda t: None if t.exception() or t.result().is_success else problem.append(t.result().text))
            try:
                while json.loads(await asyncio.wait_for(ws.recv(), 10))["type"] != "message.new":
                    pass
            except TimeoutError:
                raise SystemExit(f"Message never arrived. {problem or 'The send succeeded.'}") from None
            out.append((time.perf_counter() - start) * 1000)
            (await post).raise_for_status()
            await asyncio.sleep(0.05)
    return out


async def main():
    a = argparse.ArgumentParser()
    a.add_argument("--each", type=int, default=60, help="requests per person per screen; wait a minute between runs")
    a.add_argument("--json")
    args = a.parse_args()
    async with httpx.AsyncClient(base_url=BASE, timeout=30) as c:
        heads = [await sign_in(c, w) for w in PEOPLE]
        me = heads[0]
        tree = (await c.get("/api/v1/relationships/tree", headers=me)).json()
        mine = {n["user_id"]: n["id"] for n in tree["nodes"] if n["user_id"]}
        kamala = (await c.get("/api/v1/users/me", headers=heads[1])).json()
        chat = (await c.post("/api/v1/conversations/direct", headers=me, json={"user_id": kamala["id"]})).json()["id"]
        rows = []

        def add(name, values, target):
            rows.append({"measure": name, "n": len(values), "p50_ms": round(statistics.median(values), 1),
                         "p95_ms": round(p95(values), 1), "target_ms": target, "met": p95(values) < target})
        for name, path in [("Feed", "/api/v1/feed"), ("Conversation list", "/api/v1/conversations"),
                           ("Family tree", "/api/v1/relationships/tree"), ("Stories", "/api/v1/stories")]:
            add(name, await together(c, path, heads, args.each), 300)
        add("Chat history", await together(c, f"/api/v1/conversations/{chat}/messages", heads[:2], args.each), 300)
        add("Relationship between two people",
            await together(c, f"/api/v1/relationships/with/{mine[kamala['id']]}", [me, heads[2]], args.each), 200)
        add("Message delivery to another person", await delivery(c, me, heads[1], chat, 40), 500)
        add("April finds and lists sources (no model)",
            await together(c, "/api/v1/april/ask", heads, 15, "POST", json={"text": "What happened in the family this week?"}), 1000)
        path = f"/api/v1/april/briefing/{mine[kamala['id']]}"
        (await c.get(path, headers=me)).raise_for_status()
        cached = []
        await timed(c, path, me, cached, 40)
        add("Pre-call briefing, cached", cached, 300)
    print(f"{platform.machine()}, {os.cpu_count()} cores, {len(PEOPLE)} people at once\n")
    print(f"{'':42}{'n':>6}{'p50':>9}{'p95':>9}{'target':>9}")
    for r in rows:
        print(f"{r['measure']:42}{r['n']:>6}{r['p50_ms']:>9}{r['p95_ms']:>9}{r['target_ms']:>9}  {'ok' if r['met'] else 'OVER'}")
    if args.json:
        Path(args.json).write_text(json.dumps(rows, indent=1))  # noqa: ASYNC240


asyncio.run(main())
