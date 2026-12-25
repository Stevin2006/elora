"""Usernames: how someone who isn't a relative finds you."""
import re
import secrets
import unicodedata
from typing import Annotated

from pydantic import AfterValidator, BeforeValidator

RESERVED = {"admin", "april", "elora", "help", "moderator", "security", "support", "system", "team"}
SHAPE = re.compile(r"[a-z][a-z0-9_]*(\.[a-z0-9_]+)*")


def tidy(raw) -> str:
    return raw.strip().removeprefix("@").lower() if isinstance(raw, str) else raw


def check(name: str) -> str:
    if not 3 <= len(name) <= 30 or not SHAPE.fullmatch(name):
        raise ValueError("Use 3 to 30 English letters, numbers, dots or underscores, starting with a letter")
    if name in RESERVED:
        raise ValueError("That username isn't available")
    return name


Username = Annotated[str, BeforeValidator(tidy), AfterValidator(check)]


def suggest(display_name: str) -> str:
    """A first username: the name and random digits. Without the digits, a stranger typing a common name would find
    people who never told them their username. Names in other scripts start with "member"."""
    plain = unicodedata.normalize("NFKD", display_name).encode("ascii", "ignore").decode().lower()
    name = re.sub(r"[^a-z0-9]+", ".", plain).strip(".")[:24].strip(".")
    if not SHAPE.fullmatch(name):
        name = "member"
    return f"{name}.{secrets.randbelow(90000) + 10000}"
