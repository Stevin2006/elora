# One image for the API, the worker and migrations; only the command differs.
FROM python:3.12-slim AS deps
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv
WORKDIR /deps
COPY services/api/pyproject.toml services/api/uv.lock ./
RUN UV_PROJECT_ENVIRONMENT=/venv UV_LINK_MODE=copy uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim
# ffmpeg normalises recordings and strips metadata from video.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --no-create-home elora
COPY --from=deps /venv /venv
WORKDIR /app
COPY services/api/elora ./elora
COPY database ./database
ENV PATH=/venv/bin:$PATH PYTHONPATH=/app PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER elora
# Browsers still say Asia/Calcutta. Debian's own list leaves old names out; the tzdata package has them.
RUN python -c "from zoneinfo import ZoneInfo; ZoneInfo('Asia/Calcutta')"
EXPOSE 8000
CMD ["uvicorn", "elora.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
