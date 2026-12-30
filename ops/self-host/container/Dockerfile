# Build context is the generated, fixed container context. The bundle is a separate verified context.
FROM --platform=linux/amd64 node:24.22.1-trixie-slim@sha256:c8c4a7483bb04544293c82a3eecc3081c37ff5dfedcaf819d60e6e4aaad35b12 AS node
FROM --platform=linux/amd64 debian:trixie-slim@sha256:1e1a22175fbf1b32157ddaf0219e1db4e5401fab2b94ed285add64d18587cd2d AS runtime-base

# HTTP transports authenticated Debian metadata/packages; signatures remain required. Only the
# expiry check is disabled for this frozen signed archive, never signature or digest verification.
RUN rm -f /etc/apt/sources.list /etc/apt/sources.list.d/* \
    && printf '%s\n' \
       'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261031T000000Z/ trixie main' \
       'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261031T000000Z/ trixie-updates main' \
       'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian-security/20261031T000000Z/ trixie-security main' \
       > /etc/apt/sources.list \
    && apt-get update \
    && apt-get install --yes --no-install-recommends \
       bubblewrap=0.12.0-1~deb13u1 \
       ca-certificates=20250419+deb13u1 \
       libatomic1=14.2.0-19 \
       libstdc++6=14.2.0-19 \
       python3=3.13.5-1 \
       util-linux=2.41.5-0+deb13u1 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 workbench \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin workbench

FROM runtime-base AS parser-bootstrap-build
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
       binutils=2.44-3 \
       gcc=4:14.2.0-1 \
       libc6-dev=2.41-12+deb13u4 \
    && rm -rf /var/lib/apt/lists/*
COPY parser-bootstrap.c runtime-lock.json os-inventory.py /build/
RUN /usr/bin/python3 -I -B /build/os-inventory.py --bootstrap-build

FROM runtime-base AS runtime
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/LICENSE /usr/local/share/node/LICENSE
COPY --from=parser-bootstrap-build /build/output/parser-bootstrap /opt/container/bin/parser-bootstrap
COPY --from=parser-bootstrap-build /build/output/parser-bootstrap-build.json /opt/container/parser-bootstrap-build.json
COPY --from=bundle / /opt/workbench/
COPY runtime-lock.json container-metadata.json os-inventory.py parser-bootstrap.c healthcheck.mjs run.mjs /opt/container/
COPY Dockerfile .dockerignore /opt/container/
COPY security/ /opt/container/security/

LABEL org.opencontainers.image.revision="@@SOURCE_COMMIT@@" \
      org.openlegalworkbench.bundle-manifest-sha256="@@BUNDLE_MANIFEST_SHA256@@"

RUN chmod 0755 /opt/workbench \
    && chmod -R a-w /opt/container \
    && /usr/local/bin/node /opt/workbench/ops/self-host/verify-release.mjs /opt/workbench \
    && /usr/bin/python3 -I -B /opt/container/os-inventory.py /opt/container/os-inventory.json \
    && chmod 0444 /opt/container/os-inventory.json \
    && test "$(/usr/local/bin/node --version)" = v24.22.1

ENV NODE_ENV=production LEGAL_BIND_HOST=0.0.0.0 LEGAL_PORT=4310
WORKDIR /opt/workbench
USER 10001:10001
EXPOSE 4310
STOPSIGNAL SIGTERM
# Worker and one-shot operators override/disable this API-specific healthcheck explicitly.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
    CMD ["/usr/local/bin/node", "/opt/container/healthcheck.mjs"]
ENTRYPOINT ["/usr/local/bin/node", "/opt/container/run.mjs"]
CMD ["api"]
