FROM node:22-bookworm-slim AS build

WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./

ENV VITE_PURCHASING_ENABLED=true
ENV VITE_PAYMENT_TEST_MODE=true
ENV VITE_PROMO_ENABLED=false
ENV VITE_USE_MOCKS=false
ENV VITE_DEV_HALL_FIXTURE=false
ENV VITE_BOT_USERNAME=pokrovka_test_bot
ENV VITE_APP_SHORT_NAME=app
ENV VITE_API_URL=""

RUN npm run build

FROM python:3.13-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app /app/backend/app
COPY frontend/src/dev/hall-reference.json /app/frontend/src/dev/hall-reference.json
COPY --from=build /build/dist /app/frontend/dist

WORKDIR /app/backend

CMD ["sh", "-c", "exec python -m uvicorn app.railway_app:app --host 0.0.0.0 --port ${PORT:-8080}"]
