"""Issue or revoke an operator-approved, short-lived launch. Never edit client settings."""
import argparse
import json
from pathlib import Path
import shlex
import sys

server = Path(__file__).resolve().with_name("server.py")
sys.path.insert(0, str(server.parents[1]))
from agents.policy import CLIENTS, SCOPES, STATE, issue, revoke

parser = argparse.ArgumentParser(description=__doc__)
commands = parser.add_subparsers(dest="action", required=True)
add = commands.add_parser("grant")
add.add_argument("client", choices=CLIENTS)
add.add_argument("--scope", choices=SCOPES, action="append", required=True)
add.add_argument("--minutes", type=int, default=15)
commands.add_parser("revoke").add_argument("id")
args = parser.parse_args()
if args.action == "revoke":
    revoke(STATE, args.id)
    sys.exit(0)
if not 1 <= args.minutes <= 60:
    parser.error("Choose 1 to 60 minutes")
grant = issue(STATE, args.client, args.scope, args.minutes)
print(f"Launch {grant} expires in {args.minutes} minutes. Revoke with configure.py revoke {grant}", file=sys.stderr)
command = [sys.executable, "-IB", str(server), grant]
if args.client == "gemini":
    print(json.dumps({"mcpServers": {"nostoskey": {
        "command": command[0], "args": command[1:], "trust": False}}}, indent=2))
else:
    prefix = (["codex", "mcp", "add"] if args.client == "codex" else
              ["claude", "mcp", "add", "--transport", "stdio", "--scope", "local"])
    print(shlex.join([*prefix, "nostoskey", "--", *command]))
