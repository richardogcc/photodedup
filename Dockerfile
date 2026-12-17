# ---------------------------------------------------------------------------
# Stage 1: Build React + Tailwind CSS v4 frontend with pnpm
# ---------------------------------------------------------------------------
FROM node:22-slim AS frontend-builder

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@latest --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vite.config.ts index.html ./
RUN pnpm install --frozen-lockfile

COPY src ./src
RUN pnpm build

# ---------------------------------------------------------------------------
# Stage 2: Build lightweight Rust server (zero GTK/WebKit dependencies)
# ---------------------------------------------------------------------------
FROM rust:1-slim-bookworm AS backend-builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libc6-dev pkg-config \
    && rm -rf /var/lib/apt/lists/*

COPY crates/photodedup-core ./crates/photodedup-core
COPY server ./server

WORKDIR /app/server
RUN cargo build --release

# ---------------------------------------------------------------------------
# Stage 3: Minimal runtime image for Ugreen NAS (amd64 / arm64)
# ---------------------------------------------------------------------------
FROM debian:bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates tzdata ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=backend-builder /app/server/target/release/photodedup-server /usr/local/bin/photodedup-server
COPY --from=frontend-builder /app/dist /app/dist

RUN mkdir -p /photos /data

ENV PORT=8484 \
    PHOTOS_ROOT=/photos \
    CACHE_DIR=/data \
    STATIC_DIR=/app/dist

EXPOSE 8484

VOLUME ["/photos", "/data"]

CMD ["/usr/local/bin/photodedup-server"]
