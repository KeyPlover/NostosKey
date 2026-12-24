"""Owner-managed local launch policies. No personal vault authority."""
import json
import os
from pathlib import Path
import re
import secrets
import stat
import time

CLIENTS = ("codex", "claude", "gemini")
SCOPES = {"inject-dev": ("run_dev_probe",), "migration": ("migration_preflight", "verify_rehearsal", "last_rehearsal"),
          "dev": ("project_plan",), "staging": ("project_plan",)}
STATE = Path(__file__).resolve().parents[1] / "private" / "bridge"


def directory(root):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    meta = root.lstat()
    if not stat.S_ISDIR(meta.st_mode) or meta.st_uid != os.getuid() or meta.st_mode & 0o077:
        raise PermissionError("Expected a private owner-only directory")


def read(root, name):
    directory(root)
    fd = os.open(root / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        meta = os.fstat(fd)
        if (not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.getuid()
                or meta.st_mode & 0o077 or meta.st_size > 4096):
            raise PermissionError
        return json.loads(f.read(4097))


def save(root, name, data):
    directory(root)
    tmp = root / secrets.token_hex(16)
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        json.dump(data, f)
    os.replace(tmp, root / name)


def issue(root, client, scopes, minutes):
    if (client not in CLIENTS or not scopes or not set(scopes) <= SCOPES.keys()
            or type(minutes) is not int or not 1 <= minutes <= 60):
        raise ValueError
    grant = secrets.token_hex(16)
    save(root, grant + ".json", {"client": client, "scopes": sorted(set(scopes)),
                                "expires": int(time.time()) + minutes * 60})
    return grant


def filename(grant):
    if not re.fullmatch("[0-9a-f]{32}", grant):
        raise ValueError
    return grant + ".json"


def revoke(root, grant):
    (root / filename(grant)).unlink(missing_ok=True)


class Policy:
    def __init__(self, root, grant):
        self.root, self.grant = root, grant
        self.record = read(root, filename(grant))
        self.client = self.record["client"]
        if self.client not in CLIENTS or not self.active():
            raise PermissionError
        self.scopes = self.record["scopes"]
        self.tools = {name for scope in self.scopes for name in SCOPES[scope]}

    def active(self):
        try:
            expiry = self.record["expires"]
            return (type(expiry) is int and 0 < expiry - time.time() <= 3600 and
                    read(self.root, filename(self.grant)) == self.record)
        except (OSError, ValueError, KeyError, TypeError):
            return False

    def audit(self, tool, allowed, phase="result"):
        directory(self.root)
        log = self.root / "audit.jsonl"
        fd = os.open(log, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        with os.fdopen(fd, "a") as f:
            meta = os.fstat(fd)
            if (not stat.S_ISREG(meta.st_mode) or meta.st_uid != os.getuid()
                    or meta.st_mode & 0o077 or meta.st_nlink != 1):
                raise PermissionError
            f.write(json.dumps({"at": int(time.time()), "client": self.client,
                                "launch": self.grant[:8], "tool": tool if tool in self.tools else "unknown",
                                "phase": phase, "allowed": allowed}) + "\n")
