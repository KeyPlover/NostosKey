#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 lab/prepare_sdk.py --verify
image=$(sed -n 's/^VW = "\(.*\)"/\1/p' kplo)
browser=$(sed -n 's/^BROWSER = "\(.*\)"/\1/p' kplo)
edge=$(awk '/image: caddy@/{print $2}' studio/compose.yaml)
tmp=$(mktemp -d)
ids=()
cleanup(){
  for id in "${ids[@]}"; do docker rm -fv "$id" >/dev/null 2>&1 || true; done
  rm -f "$tmp/Caddyfile" "$tmp/source.caddy"
  rmdir "$tmp"
}
trap cleanup EXIT
network=none
for port in 9080 9081;do
  id=$(docker run --pull=never --rm -d --network "$network" --log-driver none --tmpfs /data:mode=0700 \
    -e ROCKET_PORT="$port" -e DOMAIN=https://127.0.0.1:8443 \
    -e DISABLE_ICON_DOWNLOAD=true -e SIGNUPS_ALLOWED=true \
    -v "$PWD/web/items:/web-vault/kp:ro" -v "$PWD/web/style.css:/web-vault/base.css:ro" "$image")
  ids+=("$id")
  network="container:${ids[0]}"
done
# HTTP upstream is confined to this shared, networkless loopback namespace.
python3 studio/migration.py source.test | sed 's@reverse_proxy https://source.test@reverse_proxy http://127.0.0.1:9080@' >"$tmp/source.caddy"
cat >"$tmp/Caddyfile" <<'EOF'
{
 admin off
 auto_https disable_redirects
}
https://127.0.0.1:8443 {
 tls internal
 import /etc/caddy/source.caddy
 handle {
  reverse_proxy 127.0.0.1:9081
 }
}
https://127.0.0.1:9443 {
 tls internal
 reverse_proxy 127.0.0.1:9080
}
EOF
proxy=$(docker run --pull=never --rm -d --network "$network" --tmpfs /data --tmpfs /config \
  -v "$tmp:/etc/caddy:ro" "$edge")
ids+=("$proxy")
for port in 8443 9443;do
  for i in {1..40};do
    if docker exec "$id" curl -kfSs "https://127.0.0.1:$port/alive" >/dev/null 2>&1; then break; fi
    sleep .25
  done
  docker exec "$id" curl -kfSs "https://127.0.0.1:$port/alive" >/dev/null || { docker logs "$proxy" 2>&1|tail -4;exit 1; }
done
docker run --rm --pull=never --network "$network" --log-driver none --read-only \
  --security-opt=no-new-privileges --tmpfs /tmp:mode=1777 --shm-size=256m \
  -v "$PWD/tests:/tests:ro" "$browser" python -Bu /tests/cross_server.py
