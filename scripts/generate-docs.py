"""Rebuilds docs/API_REFERENCE.md and the table list in docs/DATABASE_SCHEMA.md from the code.

    scripts/dev.sh python scripts/generate-docs.py
"""
from collections import defaultdict
from pathlib import Path

from elora.main import app
from elora.models import Base

DOCS = Path(__file__).parents[1] / "docs"
MARK = "<!-- generated below: scripts/generate-docs.py -->"


def ref(schema: dict | None) -> str:
    if not schema:
        return ""
    if "$ref" in schema:
        return f"`{schema['$ref'].rsplit('/', 1)[-1]}`"
    if schema.get("type") == "array":
        return f"list of {ref(schema.get('items'))}"
    return ""


def api() -> str:
    doc, groups = app.openapi(), defaultdict(list)
    for path, methods in doc["paths"].items():
        for method, op in methods.items():
            body = op.get("requestBody", {}).get("content", {}).get("application/json", {}).get("schema")
            good = next((r for code, r in op["responses"].items() if code.startswith("2")), {})
            out = good.get("content", {}).get("application/json", {}).get("schema")
            what = (op.get("description") or op.get("summary") or "").strip().split("\n")[0].replace("|", "\\|")
            groups[(op.get("tags") or ["other"])[0]].append(
                f"| `{method.upper()}` | `{path}` | {what} | {ref(body)} | {ref(out)} |")
    parts = ["# API reference", "",
             "Generated from the running code by `scripts/generate-docs.py`; don't edit by hand. Full request and "
             "response shapes are in `packages/shared-types/openapi.json`, and at `http://localhost:8000/docs` in "
             "development.", "",
             "Send `Authorization: Bearer <access token>`. Errors are always "
             "`{\"error\": {\"code\", \"message\", \"details\"}}`. Something you may not see answers 404, not 403, so "
             "its existence isn't revealed.", "",
             "The two WebSockets aren't part of OpenAPI. `/ws` carries live updates and `/ws/april-voice` carries speech. "
             "Both take the access token in the first frame, never in the address.", ""]
    for name, rows in sorted(groups.items()):
        parts += [f"## {name.capitalize()}", "", "| Method | Path | What it does | Body | Returns |", "|---|---|---|---|---|",
                  *rows, ""]
    return "\n".join(parts)


def tables() -> str:
    parts = [MARK, "", "## Every table", ""]
    for t in sorted(Base.metadata.sorted_tables, key=lambda t: t.name):
        cols = [f"`{c.name}`" + (" (key)" if c.primary_key else "")
                + (f" → {next(iter(c.foreign_keys)).target_fullname.split('.')[0]}" if c.foreign_keys else "")
                for c in t.columns]
        parts += [f"**{t.name}**: {', '.join(cols)}", ""]
    return "\n".join(parts)


(DOCS / "API_REFERENCE.md").write_text(api())
schema = DOCS / "DATABASE_SCHEMA.md"
schema.write_text(schema.read_text().split(MARK)[0].rstrip() + "\n\n" + tables())
