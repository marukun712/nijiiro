FROM oven/bun:1
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY tsconfig.json ./
COPY src ./src

ENV DATA_DIR=/data
ENV PORT=8080
EXPOSE 8080

USER bun
CMD ["bun", "run", "src/server/main.ts"]
