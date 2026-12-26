"""The invented family as shared accounts, for development and tests. The people are in `elora/demo/family.py`.

    scripts/dev.sh python database/seeds/demo.py            # create once, does nothing if already there
    scripts/dev.sh python database/seeds/demo.py --reset    # remove the demo accounts and create them again
"""
import argparse
import asyncio
import json
import sys
from pathlib import Path

from sqlalchemy import func, select

from elora import jobs, storage
from elora.config import get_settings
from elora.db import session
from elora.demo import visits
from elora.demo.family import FAMILIES, PEOPLE, Seed
from elora.graph import ensure_schema
from elora.infra import enqueue
from elora.models import OutboxEvent, User
from elora.security import hash_password

CONFIG = json.loads((Path(__file__).parent / "demo_accounts.json").read_text())


def email(key: str) -> str:
    return f"{key}@{CONFIG['domain']}"


async def drain() -> int:
    done = 0
    while ids := await jobs.claim_ready():
        for i in ids:
            await jobs.process(i)
        done += len(ids)
    return done


async def main(reset: bool) -> int:
    if get_settings().elora_env == "production":
        print("Refusing to create demo accounts with a published password in production.")
        return 1
    await storage.ensure_bucket()
    await ensure_schema()
    async with session() as db:
        exists = list(await db.scalars(select(User.id).where(User.email.in_([email(k) for k in PEOPLE]))))
        if exists and not reset:
            print("Demo data is already there. Use --reset to recreate it.")
            return 0
        await visits.remove(db, exists)
        seed = Seed(db, email=email, username=lambda name: name.lower().replace(" ", ".").replace("'", ""),
                    password_hash=hash_password(CONFIG["password"]))
        await seed.build()
        for kind, i in seed.docs:
            await enqueue(db, "index", {"type": kind, "id": i})
        await db.commit()
    done = await drain()
    async with session() as db:
        stuck = await db.scalar(select(func.count()).select_from(OutboxEvent).where(OutboxEvent.status != "DONE",
                                                                                   OutboxEvent.attempts > 0))
    print(f"Created {len(PEOPLE)} people in {len(FAMILIES)} families; processed {done} background jobs"
          + (f", {stuck} still finishing in the worker" if stuck else "") + ".")
    print(f"Sign in as {email('ananya')} (password in database/seeds/demo_accounts.json).")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--reset", action="store_true")
    sys.exit(asyncio.run(main(ap.parse_args().reset)))
