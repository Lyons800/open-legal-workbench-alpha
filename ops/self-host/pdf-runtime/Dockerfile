# Separate product-PDF candidate context; historical container assets are unchanged.
FROM --platform=linux/amd64 node:24.22.1-trixie-slim@sha256:c8c4a7483bb04544293c82a3eecc3081c37ff5dfedcaf819d60e6e4aaad35b12 AS node
FROM --platform=linux/amd64 debian:trixie-slim@sha256:1e1a22175fbf1b32157ddaf0219e1db4e5401fab2b94ed285add64d18587cd2d AS runtime-base
RUN rm -f /etc/apt/sources.list /etc/apt/sources.list.d/* \
 && printf '%s\n' \
 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261031T000000Z/ trixie main' \
 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian/20261031T000000Z/ trixie-updates main' \
 'deb [check-valid-until=no] http://snapshot.debian.org/archive/debian-security/20261031T000000Z/ trixie-security main' > /etc/apt/sources.list \
 && apt-get update \
 && apt-get install --yes --no-install-recommends bubblewrap=0.12.0-1~deb13u1 ca-certificates=20250419+deb13u1 libatomic1=14.2.0-19 libstdc++6=14.2.0-19 python3=3.13.5-1 util-linux=2.41.5-0+deb13u1 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 10001 workbench \
 && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin workbench
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/LICENSE /usr/local/share/node/LICENSE

FROM runtime-base AS closure-build
ARG SOURCE_COMMIT
RUN apt-get update \
 && apt-get install --yes --no-install-recommends binutils=2.44-3 gcc=4:14.2.0-1 libc6-dev=2.41-12+deb13u4 \
 && rm -rf /var/lib/apt/lists/*
COPY product/ /opt/product/
COPY input/pypdf.whl /build-input/pypdf.whl
RUN mkdir -p /opt/container/bin \
 && chmod 0555 /opt/product \
 && node --input-type=module -e "import {verifyPdfProductContext} from '/opt/product/ops/self-host/pdf-runtime/verify-context.mjs';await verifyPdfProductContext('/opt/product',process.argv[1]);" "$SOURCE_COMMIT" \
 && node /opt/product/scripts/pdf-runtime-assembly.mjs --output /opt/pdf-runtime --wheel /build-input/pypdf.whl --profile container --trusted-bootstrap-output /opt/container/bin/pdf-parser-bootstrap

FROM runtime-base AS candidate
ARG SOURCE_COMMIT
LABEL org.opencontainers.image.revision="$SOURCE_COMMIT"
COPY product/ /opt/product/
COPY --from=closure-build /opt/pdf-runtime/ /opt/pdf-runtime/
COPY --from=closure-build /opt/container/bin/pdf-parser-bootstrap /opt/container/bin/pdf-parser-bootstrap
RUN printf '%s\n' "$SOURCE_COMMIT" > /opt/container/pdf-source-commit \
 && chmod 0444 /opt/container/pdf-source-commit \
 && chmod 0555 /opt/product /opt/pdf-runtime \
 && test "$(node --version)" = v24.22.1
USER 10001:10001
WORKDIR /opt/product
ENTRYPOINT ["/usr/local/bin/node","/opt/product/ops/self-host/pdf-runtime/run-container.mjs"]
