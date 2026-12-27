"""Completes links recorded before Elora worked out what follows from them, such as a brother who has one parent only.

    python -m elora.old_links            shows what is missing
    python -m elora.old_links --write    adds it, marked as worked out and not confirmed

Run it once: a worked-out link that someone removed since would come back."""
import asyncio
import sys
import uuid

from sqlalchemy import select, true
from sqlalchemy.ext.asyncio import AsyncSession

from .db import session
from .models import FamilyMembership, FamilyNetwork, RelationshipClaim, User
from .routers.relationships import _family_graph, complete, lock_family


async def run(db: AsyncSession, write: bool, only: uuid.UUID | None = None) -> list[str]:
    visitors = select(FamilyMembership.family_network_id).join(User, User.id == FamilyMembership.user_id).where(
        User.demo_id.is_not(None))
    out = []
    for fid, name in (await db.execute(select(FamilyNetwork.id, FamilyNetwork.name).where(
            FamilyNetwork.id.not_in(visitors), (FamilyNetwork.id == only) if only else true()).order_by(FamilyNetwork.created_at))).all():
        await lock_family(db, fid)
        graph, known = await _family_graph(db, fid)
        claims = await db.scalars(select(RelationshipClaim).where(
            RelationshipClaim.family_network_id == fid, RelationshipClaim.visibility == "NETWORK",
            RelationshipClaim.verification_status != "DISPUTED").order_by(RelationshipClaim.created_at))
        for c in list(claims):
            for e in await complete(db, c, graph, known):
                out.append(f"{name}: {graph.nodes[e.source].name} {e.type} {graph.nodes[e.target].name}")
    await (db.commit() if write else db.rollback())
    return out


async def main(write: bool) -> None:
    async with session() as db:
        lines = await run(db, write)
    print("\n".join(lines) or "Nothing is missing.")
    print("Added." if write and lines else "Nothing was changed.")


if __name__ == "__main__":
    asyncio.run(main("--write" in sys.argv[1:]))
