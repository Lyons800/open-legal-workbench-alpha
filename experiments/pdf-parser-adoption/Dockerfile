# Candidate-only proof context; no product intake or application runtime change.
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
FROM runtime-base AS bootstrap-build
RUN apt-get update \
 && apt-get install --yes --no-install-recommends binutils=2.44-3 gcc=4:14.2.0-1 libc6-dev=2.41-12+deb13u4 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=bundle container-bootstrap.c runtime-lock.json /build/
COPY build-bootstrap.py /build/
RUN /usr/bin/python3 -I -B /build/build-bootstrap.py
FROM runtime-base AS proof
COPY --from=bundle / /proof/
COPY --from=bootstrap-build /build/output/ /opt/pdf-proof-bootstrap/
COPY image-inventory.py /opt/pdf-proof-bootstrap/
RUN /usr/bin/python3 -I -B /opt/pdf-proof-bootstrap/image-inventory.py \
 && chmod -R a-w /proof /opt/pdf-proof-bootstrap
USER 10001:10001
WORKDIR /proof
ENTRYPOINT ["/usr/bin/python3", "-I", "-B", "/proof/run.py"]
