from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from .config import get_settings

_engine = None
_maker: async_sessionmaker[AsyncSession] | None = None


def configure(url: str | None = None, null_pool: bool = False) -> None:
    """Create the engine. Workers use NullPool because each job runs in its own event loop."""
    global _engine, _maker
    kw = {"poolclass": NullPool} if null_pool else {"pool_size": 10, "max_overflow": 20, "pool_pre_ping": True}
    _engine = create_async_engine(url or get_settings().database_url, **kw)
    _maker = async_sessionmaker(_engine, expire_on_commit=False)


def engine():
    if _engine is None:
        configure()
    return _engine


@asynccontextmanager
async def session() -> AsyncIterator[AsyncSession]:
    if _maker is None:
        configure()
    async with _maker() as s:
        yield s


async def get_db() -> AsyncIterator[AsyncSession]:
    async with session() as s:
        yield s
