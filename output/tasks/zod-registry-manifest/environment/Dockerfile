FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.12.1 --activate

WORKDIR /workspace

RUN git clone --filter=blob:none https://github.com/colinhacks/zod.git /workspace \
    && git checkout e8e206fa33ac5fe7ce20a2beb12d57b1cb3df653 \
    && pnpm install --frozen-lockfile
