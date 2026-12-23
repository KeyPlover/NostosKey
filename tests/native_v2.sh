#!/bin/sh
# A separate in-memory database keeps this trial independent of the UI suite.
set -eu
cd "$(dirname "$0")/.."
python3 lab/prepare_sdk.py --verify
image=$(sed -n 's/^VW = "\(.*\)"/\1/p' kplo)
browser=$(sed -n 's/^BROWSER = "\(.*\)"/\1/p' kplo)
id=$(docker run --pull=never --rm -d --network none --log-driver none --tmpfs /data:mode=0700 \
  -e ROCKET_PORT=8443 -e DOMAIN=https://127.0.0.1:8443 \
  -e 'ROCKET_TLS={certs="/data/cert.pem",key="/data/key.pem"}' \
  -e DISABLE_ICON_DOWNLOAD=true -e SIGNUPS_ALLOWED=true \
  -v "$PWD/lab/start-vault.sh:/init.sh:ro" -v "$PWD/web/items:/web-vault/kp:ro" \
  -v "$PWD/web/style.css:/web-vault/base.css:ro" "$image" sh /init.sh)
trap 'docker rm -fv "$id" >/dev/null 2>&1 || true' EXIT
for i in $(seq 1 60); do
  if docker exec "$id" curl -fsS --cacert /data/cert.pem https://localhost:8443/alive >/dev/null 2>&1; then break; fi
  sleep .25
done
docker run --rm --pull=never --network "container:$id" --log-driver none \
  --security-opt=no-new-privileges --read-only --tmpfs /tmp:mode=1777 --shm-size=256m \
  -v "$PWD/tests/native_v2.py:/test.py:ro" "$browser" python -Bu /test.py
