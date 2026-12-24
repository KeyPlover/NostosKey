#!/bin/sh
# A separate in-memory database keeps this trial independent of the UI suite.
set -eu
cd "$(dirname "$0")/.."
python3 lab/prepare_sdk.py --verify
archive=${1:?Supply the pinned OSS Chrome 2026.11.2 archive}
echo "cc2b928a0eb132266b60f495a672e3f3e46b5900b0033ce13546beb49004c28d  $archive" | sha256sum -c -
EXT=$(mktemp -d)
trap 'rm -rf -- "$EXT"' EXIT
unzip -qo "$archive" -d "$EXT"
image=$(sed -n 's/^VW = "\(.*\)"/\1/p' kplo)
browser=$(sed -n 's/^BROWSER = "\(.*\)"/\1/p' kplo)
id=$(docker run --pull=never --rm -d --network none --log-driver none --tmpfs /data:mode=0700 \
  -e ROCKET_PORT=8443 -e DOMAIN=https://127.0.0.1:8443 \
  -e 'ROCKET_TLS={certs="/data/cert.pem",key="/data/key.pem"}' \
  -e DISABLE_ICON_DOWNLOAD=true -e SIGNUPS_ALLOWED=true \
  -v "$PWD/lab/start-vault.sh:/init.sh:ro" -v "$PWD/web/items:/web-vault/kp:ro" \
  -v "$PWD/web/style.css:/web-vault/base.css:ro" "$image" sh /init.sh)
trap 'docker rm -fv "$id" >/dev/null 2>&1 || true; rm -rf -- "$EXT"' EXIT
for i in $(seq 1 60); do
  if docker exec "$id" curl -fsS --cacert /data/cert.pem https://localhost:8443/alive >/dev/null 2>&1; then break; fi
  sleep .25
done
docker run --rm --pull=never --network "container:$id" --log-driver none \
  --security-opt=no-new-privileges --read-only -e HOME=/tmp --tmpfs /tmp:mode=1777 --shm-size=256m \
  -v "$PWD/tests:/tests:ro" -v "$EXT:/ext:ro" "$browser" timeout -k 2 260 xvfb-run -a python -Bu /tests/extension.py
