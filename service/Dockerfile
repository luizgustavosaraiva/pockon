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
RUN case $TARGETARCH in \
      amd64) sum=d0f96c8b65c6cd0974fada22737e337de81bc8cd2abbec2e39caf358b1eec5fc file=linux-x64-shared-no-tts ;; \
      arm64) sum=4e3734f82bc1379fd91f219f5869c7e9d03b7a4f7561907d8abca4849c51a789 file=linux-aarch64-shared-cpu ;; \
    esac && /get.sh $sum https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-v1.13.8-$file.tar.bz2 sherpa.tar.bz2
FROM oven/bun:1.5.0 AS programs
COPY --from=downloads /tmp/get /programs
RUN cd /programs && for p in codex codex-code-mode-host; do tar -xzf $p.tar.gz && install -m 755 $p-*-unknown-linux-musl bin/$p && rm $p-*-unknown-linux-musl $p.tar.gz; done

# Who hears on this server (docs/voice.md): TinyASR, small, whole in the image; and the program that runs Parakeet, whose model
# is only brought when the person asks for it (server/src/voice/local.ts).
FROM --platform=$BUILDPLATFORM alpine/git:v2.56.1 AS tinyasr
COPY local/get.sh /
RUN /get.sh /tinyasr
FROM --platform=$BUILDPLATFORM rust:1-slim-trixie AS hearer
WORKDIR /hear
COPY --from=tinyasr /tinyasr/Cargo.toml /tinyasr/LICENSE tinyasr/
COPY --from=tinyasr /tinyasr/src tinyasr/src
COPY local/Cargo.toml local/Cargo.lock ./
COPY local/src src
RUN cargo test --locked
ARG TARGETARCH
# One file that needs no library, linked by Rust's own linker: this also makes the one for arm64 here.
RUN case $TARGETARCH in amd64) t=x86_64 ;; arm64) t=aarch64 ;; esac; t=$t-unknown-linux-musl \
 && rustup target add $t && RUSTFLAGS="-C linker=rust-lld" cargo build --locked --release --target $t \
 && mkdir -p /out/licenses && cp target/$t/release/pockon-hear /out/ && cp tinyasr/LICENSE /out/licenses/tinyasr.txt
COPY local/licenses /out/licenses/
COPY --from=tinyasr /tinyasr/models/en-es-it-pt.tzf /tinyasr/models/fr-de.tzf /tinyasr/models/silero_vad.onnx /out/
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0 AS parakeet
ARG TARGETARCH
WORKDIR /tmp
COPY --from=downloads /tmp/sherpa.tar.bz2 ./
RUN apt-get update -q && apt-get install -yq --no-install-recommends bzip2 \
 && mkdir -p sherpa /out/parakeet && tar -xjf sherpa.tar.bz2 -C sherpa --strip-components=1 \
 && cd sherpa && install -Dm 755 bin/sherpa-onnx-offline /out/parakeet/bin/sherpa-onnx-offline && install -Dm 644 lib/libonnxruntime.so /out/parakeet/lib/libonnxruntime.so

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 WEB_DIR=/app/web MIGRATIONS_DIR=/app/drizzle LIBRARY_DIR=/app/library PLANS_DIR=/data/plans LOCAL_DIR=/app/local MODELS_DIR=/data/models
COPY --from=programs /programs/bin /usr/local/bin
COPY --from=hearer /out local
COPY --from=parakeet /out local
COPY --from=build /out/server.js /out/worker.js ./
COPY --from=build /app/server/drizzle drizzle
COPY --from=build /app/server/library library
COPY --from=build /app/web/dist web
# The sign-ins of the AI plans, and a model brought to hear on this server: mount a volume here, or each update of the container
# asks for them again.
RUN mkdir -p /data/plans && chown -R bun:bun /data && chmod -R 700 /data
VOLUME /data
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD bun -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "server.js"]
