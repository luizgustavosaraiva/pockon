# The Pockon service in one container: the Hono server, which also serves the built dashboard.
# Build from this folder: docker build -t pockon-service service/
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY server/package.json server/
COPY web/package.json web/
RUN bun install --frozen-lockfile
COPY . .
RUN cd web && bun run build
# The server and everything it imports in one file: the final image needs no node_modules.
RUN bun build server/src/index.ts --target bun --minify-syntax --minify-whitespace --outfile /out/server.js \
 && bun build server/src/translator/worker.ts --target bun --minify-syntax --minify-whitespace --outfile /out/worker.js

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 WEB_DIR=/app/web MIGRATIONS_DIR=/app/drizzle LIBRARY_DIR=/app/library
COPY --from=build /out/server.js /out/worker.js ./
COPY --from=build /app/server/drizzle drizzle
COPY --from=build /app/server/library library
COPY --from=build /app/web/dist web
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD bun -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "server.js"]
