FROM rust:1.83-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY backend ./backend
RUN cargo build --release -p gjsoftware-backend

FROM debian:bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/gjsoftware-backend /usr/local/bin/gjsoftware-backend
ENV GJ_BIND_ADDR=0.0.0.0:8080
ENV GJ_DB_PATH=/app/data/gjsoftware.db
EXPOSE 8080
CMD ["gjsoftware-backend"]
