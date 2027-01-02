FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig*.json ./
COPY src ./src
COPY shared ./shared
COPY server ./server
COPY test ./test
ARG APP_PROFILE=demo
ARG VITE_WADE_DEMO=0
ARG VITE_WADE_MANUAL_ONLY=0
RUN case "$APP_PROFILE:$VITE_WADE_DEMO:$VITE_WADE_MANUAL_ONLY" in \
    pilot:0:0) npm run build:pilot && mv dist-pilot dist ;; \
    demo:0:0) npm run build ;; \
    demo:1:0|demo:1:1) npm run build && test -s dist/wade-demo.json ;; \
    *) echo "Invalid or mixed LexiGuide build profiles" >&2; exit 1 ;; esac

FROM python:3.11-slim-bookworm
WORKDIR /app
ARG APP_PROFILE=demo
ENV APP_PROFILE=${APP_PROFILE} \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONPATH=/app/backend \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-chi-tra tesseract-ocr-chi-sim \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o 10001 -g 10001 /app/data
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv==0.11.12 \
    && uv sync --locked --no-dev --no-install-project
COPY backend/lexiguide ./backend/lexiguide
COPY shared/seed-shelf.json ./backend/lexiguide/content/seed-shelf.json
RUN .venv/bin/python -c 'from zoneinfo import ZoneInfo; from lexiguide.pack_catalog import CATALOG; ZoneInfo("Asia/Hong_Kong"); assert CATALOG.packs'
COPY skills ./skills
COPY prompts ./prompts
COPY --from=frontend /app/dist ./dist
USER 10001:10001
CMD ["/app/.venv/bin/python", "-m", "lexiguide"]
