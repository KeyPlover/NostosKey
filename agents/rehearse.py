"""Operator-only runner for the fixed, synthetic alpha.10 rehearsal."""
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from agents.policy import STATE, save

# Aggregate fixture details verified by tests/cross_fixture.js and tests/cross_server.py.
EXPECTED = [
    "PASS  seeded 569 logins, 319 notes and 11 folders",
    "PASS  enrolled disposable source authenticator",
    "PASS  zero-write preview",
    "PASS  required MFA and recovered after lost acknowledgement at item 113",
    "PASS  verified cross-server copy and source route restrictions",
    "PASS  fresh unlock, all custom fields and password history, folder membership, source unchanged",
]


def run():
    save(STATE, "rehearsal.json", {"passed": False})
    completed = subprocess.run([str(ROOT / "tests/cross_server.sh")], cwd=ROOT,
                               stdout=subprocess.PIPE, text=True)
    if completed.returncode or completed.stdout.splitlines() != EXPECTED:
        raise SystemExit("Synthetic rehearsal failed or changed. No success recorded.")
    save(STATE, "rehearsal.json", {"passed": True, "at": int(time.time()), "fixture": 10})
    print("Recorded the successful synthetic alpha.10 rehearsal.")


if __name__ == "__main__":
    run()
