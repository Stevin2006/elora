import asyncio
import sys
from pathlib import Path

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

for candidate in (Path(__file__).parents[2] / "services" / "api", Path("/app")):
    if (candidate / "elora").is_dir():
        sys.path.insert(0, str(candidate))
        break

from elora.config import get_settings  # noqa: E402
from elora.models import Base  # noqa: E402


def run(connection):
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


async def main():
    engine = create_async_engine(get_settings().database_url, poolclass=NullPool)
    async with engine.connect() as conn:
        await conn.run_sync(run)
        await conn.commit()
    await engine.dispose()


asyncio.run(main())
