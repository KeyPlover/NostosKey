"""One approval, one fixed offline development job. No user-controlled command or output."""
import hmac
import os
import secrets
import subprocess
import sys
import tempfile

# A separate Python process receives a synthetic credential and proves possession
# to the local verifier. Neither the challenge nor the proof is an MCP result.
WORKER = """
import hmac, sys
data = sys.stdin.buffer.read(65)
if len(data) != 64:
    raise SystemExit(1)
sys.stdout.buffer.write(hmac.digest(data[:32], data[32:], 'sha256'))
"""


def inject(policy):
    if "inject-dev" not in policy.scopes or not policy.active():
        raise PermissionError
    # Exclusive creation also serializes two MCP processes using the same launch.
    # A failed attempt consumes its approval. A retry requires a fresh grant.
    fd = os.open(policy.root / (policy.grant + ".used"),
                 os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600)
    os.close(fd)
    policy.audit("run_dev_probe", True, phase="dispatch")
    with tempfile.TemporaryDirectory() as work:
        key, challenge = secrets.token_bytes(32), secrets.token_bytes(32)
        if not policy.active():
            raise PermissionError
        child = subprocess.run([sys.executable, "-ISB", "-c", WORKER],
                               input=key + challenge, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, env={}, cwd=work,
                               timeout=5, close_fds=True, check=True)
        if not hmac.compare_digest(child.stdout, hmac.digest(key, challenge, "sha256")):
            raise PermissionError
    return {"job": "dev_probe", "synthetic": True, "verified": True}
