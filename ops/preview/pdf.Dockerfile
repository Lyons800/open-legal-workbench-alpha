# The converter has no API, database or model credentials. Keep this image separate.
FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS wheel
COPY ops/preview/pdf-wheel.json ops/preview/pdf-install.py /build/
RUN python -I -S -B /build/pdf-install.py

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
    && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY --from=wheel /pdf-package /pdf-package
COPY LICENSE NOTICE /usr/share/doc/pdf-text/
COPY services/documents/pdf/extract_pdf.py ops/preview/pdf-text.py /converter/
RUN chmod -R a+rX /converter /usr/share/doc/pdf-text \
    && mkdir -p /run/pdf-text && chown 1000:1000 /run/pdf-text && chmod 0700 /run/pdf-text
USER 1000:1000
HEALTHCHECK --interval=10s --start-period=10s --timeout=3s --retries=3 CMD ["python3", "-ISB", "/converter/pdf-text.py", "health"]
ENTRYPOINT ["python3", "-ISB", "/converter/pdf-text.py"]
