# syntax=docker/dockerfile:1
# The agent's computer (docs/computer.md): where it runs commands and keeps files, apart from the service and its
# secrets. The same image is the computer (`computer.ts`) and its door (`door.ts`).
FROM node:24-slim AS node

FROM oven/bun:1.5.0-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      bash ca-certificates curl file findutils git jq poppler-utils procps ripgrep tini unzip util-linux zip \
      fonts-dejavu-core fonts-liberation \
      python3 python3-pip python3-venv python3-bs4 python3-docx python3-lxml python3-matplotlib python3-numpy \
      python3-openpyxl python3-pandas python3-pil python3-pypdf python3-reportlab python3-requests python3-xlsxwriter \
 && rm -rf /var/lib/apt/lists/* \
 # Nothing that changes who a program is.
 && find / -xdev -perm /6000 -type f -exec chmod a-s {} +
# Debian's npm does not give the door its pass.
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
WORKDIR /app
COPY computer.ts door.ts hand.ts ./
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD bun -e "fetch('http://127.0.0.1:4000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# Something has to bury what a command leaves behind, or the dead count against the limit of the living.
ENTRYPOINT ["tini", "--"]
CMD ["bun", "computer.ts"]
