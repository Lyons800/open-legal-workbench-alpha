FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS base
WORKDIR /workbench

FROM base AS manifests
RUN npm install --global pnpm@10.20.0 --ignore-scripts --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

FROM manifests AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig*.json LICENSE NOTICE ./
COPY packages/ packages/
COPY apps/ apps/
COPY scripts/ scripts/
COPY services/document-candidates/ services/document-candidates/
RUN pnpm build \
    && rm -rf apps/server/dist/test-support apps/server/dist/infrastructure/identity/testing \
    && find apps/server/dist packages/contracts/dist apps/web/dist \
    \( -name '*.map' -o -name '*.d.ts' -o -name '*.test.js' \) -delete

FROM manifests AS dependencies
RUN pnpm --filter @open-legal-workbench/server... install --prod --frozen-lockfile --ignore-scripts

# Keep npm, Corepack, Yarn and the build dependency tree out of both runtime images.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS node-runtime
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
    && apt-get install -y --no-install-recommends libstdc++6 ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 1000 node && useradd --no-create-home --uid 1000 --gid 1000 node
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=base /usr/local/LICENSE /usr/local/share/doc/node/LICENSE
WORKDIR /workbench

FROM node-runtime AS answers
COPY LICENSE NOTICE ./
COPY scripts/local-answer-worker.mjs scripts/local-answer-worker-providers.mjs scripts/
RUN chmod -R a+rX LICENSE NOTICE scripts \
    && install -d -o node -g node -m 0700 /run/answers
USER node
HEALTHCHECK --interval=5s --timeout=3s --retries=6 CMD ["node", "-e", "require('node:net').connect('/run/answers/ai.sock').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"]
CMD ["node", "scripts/local-answer-worker.mjs", "/run/answers/ai.sock"]

# Compose initializes the socket-only cluster as postgres. No root entrypoint or user switch.
FROM postgres:17-trixie@sha256:00bac32e99d4924150fa2a55aa5ae7ef0cea493b04f9484af55219ca20152a57 AS pg-files
RUN rm /usr/local/bin/gosu /usr/local/bin/docker-entrypoint.sh \
    /usr/local/bin/docker-ensure-initdb.sh /usr/local/bin/docker-enforce-initdb.sh \
    && rm -f /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem

# Copy the final filesystem so removed utilities are absent from distributed layers.
FROM scratch AS database
COPY --from=pg-files / /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/lib/postgresql/17/bin \
    PGDATA=/var/lib/postgresql/data LANG=en_US.utf8
STOPSIGNAL SIGINT
USER postgres
ENTRYPOINT ["postgres"]
CMD ["-c", "listen_addresses="]

FROM node-runtime AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*
COPY LICENSE NOTICE ./
COPY scripts/licenses/openid-client-6.8.8/ notices/openid-client/
COPY --from=dependencies /workbench/node_modules node_modules/
COPY --from=dependencies /workbench/apps/server apps/server/
COPY --from=dependencies /workbench/packages/contracts packages/contracts/
COPY --from=build /workbench/apps/server/dist apps/server/dist/
COPY --from=build /workbench/packages/contracts/dist packages/contracts/dist/
COPY --from=build /workbench/apps/web/dist apps/web/dist/
COPY services/documents/ services/documents/
COPY ops/preview/setup.mjs apps/server/preview-setup.mjs
# A checkout with umask 077 must also work for the unprivileged runtime user.
RUN chmod -R a+rX LICENSE NOTICE services notices apps/server/preview-setup.mjs \
    && chmod a+r apps/server/package.json packages/contracts/package.json \
    && install -d -o node -g node -m 0700 /run/pdf-text /run/answers
USER node
CMD ["node", "apps/server/dist/development/main.js"]
