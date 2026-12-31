# syntax=docker/dockerfile:1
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

# The programs of the AI plans (docs/ai-plans.md), as their makers publish them and checked against their checksums. To
# update one: its version, and the checksums from https://downloads.claude.ai/claude-code-releases/<version>/manifest.json
# or from the release at https://github.com/openai/codex/releases.
FROM --platform=$BUILDPLATFORM curlimages/curl:8.17.0 AS downloads
ARG TARGETARCH
WORKDIR /tmp
COPY get.sh /
RUN mkdir -p get/bin && case $TARGETARCH in \
      amd64) sum=b4867406bbf4053e627d466a46dde08b509962e4f0cd240deefc08ed440617d5 arch=x64 ;; \
      arm64) sum=8e28298e689f84b8fbe66f09ecf9acade601a50383a2bf4631bb33dd1c21c401 arch=arm64 ;; \
    esac && /get.sh $sum https://downloads.claude.ai/claude-code-releases/2.1.358/linux-$arch/claude get/bin/claude && chmod 755 get/bin/claude
RUN case $TARGETARCH in \
      amd64) sum=ce7f935d57c42f85e579062da33705e99bd1f88dd174d2abd866db077e63d22c arch=x86_64 ;; \
      arm64) sum=191243322a421a9d6004051abae7258438566b726ac748d91a10c6aaf01bfeff arch=aarch64 ;; \
    esac && /get.sh $sum https://github.com/openai/codex/releases/download/rust-v0.177.4/codex-$arch-unknown-linux-musl.tar.gz get/codex.tar.gz
RUN case $TARGETARCH in \
      amd64) sum=cef25d7c09536ee5cf7584e8fb0ace45c8ea589079919c6fcdc1dcca9a8190ae arch=x86_64 ;; \
      arm64) sum=5137c24c435d6f1b1bc6961eb76774633e9672d4ae0ae4df915d021f2dac4dc4 arch=aarch64 ;; \
    esac && /get.sh $sum https://github.com/openai/codex/releases/download/rust-v0.177.4/codex-code-mode-host-$arch-unknown-linux-musl.tar.gz get/codex-code-mode-host.tar.gz
FROM oven/bun:1.5.0 AS programs
COPY --from=downloads /tmp/get /programs
RUN cd /programs && for p in codex codex-code-mode-host; do tar -xzf $p.tar.gz && install -m 755 $p-*-unknown-linux-musl bin/$p && rm $p-*-unknown-linux-musl $p.tar.gz; done

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 WEB_DIR=/app/web MIGRATIONS_DIR=/app/drizzle LIBRARY_DIR=/app/library PLANS_DIR=/data/plans
COPY --from=programs /programs/bin /usr/local/bin
COPY --from=build /out/server.js /out/worker.js ./
COPY --from=build /app/server/drizzle drizzle
COPY --from=build /app/server/library library
COPY --from=build /app/web/dist web
# The sign-ins of the AI plans: mount a volume here, or each update of the container asks for them again.
RUN mkdir -p /data/plans && chown -R bun:bun /data && chmod -R 700 /data
VOLUME /data
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD bun -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "server.js"]
