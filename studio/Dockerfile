FROM python@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b
WORKDIR /app
RUN pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: qrcode==8.2 fido2==2.3.0 cryptography==51.0.1 cffi==2.1.1 pycparser==3.12
COPY lab/ lab/
COPY web/ web/
COPY examples/project.json examples/
COPY studio/ studio/
RUN python lab/prepare_sdk.py --verify
ARG VAULT_HOST
RUN sed -i '/src="\/app.js"/i\    <script defer src="/kit.js"></script><script defer src="/setup.js"></script>' web/index.html && sed -i "s|https://127.0.0.1:8443|https://$VAULT_HOST|g" web/app.js
ENV PYTHONDONTWRITEBYTECODE=1 KP_CHANNELS=/channels
USER 10001:10001
CMD ["python","-m","studio.server"]
