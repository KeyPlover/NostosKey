"""Local read-only NostosKey MCP tools. Start with the isolated Python flag -I."""
import asyncio
import json
import logging
from pathlib import Path
import sys
import time

from mcp import types
from mcp.server import Server
from mcp.server.stdio import stdio_server

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from lab.profiles import load, report
from agents.injection import inject
from agents.policy import Policy, STATE, read

server = Server("nostoskey", instructions=(
    "Synthetic planning and a single-use offline development job for NostosKey alpha.10. Send synthetic project choices or "
    "approved counts only. Never request vault exports, keys, usernames or passwords."
))
COUNT = {"type": "integer", "minimum": 0, "maximum": 1000000000}
BOOL = {"type": "boolean"}
TOOLS = {}


def tool(name, description, properties):
    TOOLS[name] = types.Tool(
        name=name, description=description,
        inputSchema={"type": "object", "properties": properties,
                     "required": list(properties), "additionalProperties": False},
        annotations=types.ToolAnnotations(readOnlyHint=True, destructiveHint=False,
                                          idempotentHint=True, openWorldHint=False),
    )


tool("project_plan", "Dry-run the bundled synthetic project. Returns field operations only.",
     {"environment": {"type": "string", "enum": ["dev", "staging"]}})
tool("migration_preflight", "Check known alpha.10 blockers from counts. Use active items "
     "and distinct foldered items. Source and destination refer to Vaultwarden servers.",
     {"items": COUNT, "foldered": COUNT, "folders": COUNT, "historyItems": COUNT,
      "attachments": COUNT, "sameServer": BOOL, "gatewayPinned": BOOL, "destinationEmpty": BOOL})
tool("verify_rehearsal", "Compare an isolated migration rehearsal with the source. "
     "verifiedItems means individually verified destination items. Counts alone never authorize cutover.",
     {"sourceItems": COUNT, "destinationItems": COUNT, "verifiedItems": COUNT,
      "sourceFolders": COUNT, "destinationFolders": COUNT, "skipped": COUNT,
      "restoreTested": BOOL, "mfaTested": BOOL, "clientsTested": BOOL})


tool("last_rehearsal", "Get the last local synthetic test receipt. No live vault access.", {})


tool("run_dev_probe", "Consume this launch’s single-use approval for an isolated synthetic credential probe.", {})
TOOLS["run_dev_probe"].annotations = types.ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False)


def evaluate(name, args):
    props = TOOLS[name].inputSchema["properties"]
    if set(args) != set(props):
        raise ValueError
    for key, spec in props.items():
        value = args[key]
        if spec == COUNT:
            if type(value) is not int or not 0 <= value <= COUNT["maximum"]:
                raise ValueError
        elif spec == BOOL:
            if type(value) is not bool:
                raise ValueError
        elif value not in spec["enum"]:
            raise ValueError
    if name == "run_dev_probe":
        return inject(policy)
    if name == "last_rehearsal":
        receipt = read(policy.root, "rehearsal.json")
        at = receipt.get("at")
        if (type(at) is not int or not 0 <= time.time() - at <= 86400 or
                receipt != {"at": at, "fixture": 10, "passed": True} or receipt["passed"] is not True):
            raise ValueError
        return {"synthetic": True, "at": at, "items": 888, "folders": 11,
                "customFields": 1776, "historyEntries": 1138,
                "sourceMfa": True, "resumed": True, "sourceItemsUnchanged": True, "liveCutoverApproved": False}
    if name == "project_plan":
        plan = report(load(ROOT / "examples/project.json"), args["environment"])
        return {key: plan[key] for key in ("environment", "dry_run", "blocked", "fields", "changes")}
    if name == "migration_preflight":
        n = args["items"]
        if max(args["foldered"], args["historyItems"]) > n or (args["foldered"] and not args["folders"]):
            raise ValueError
        copy, export = [], []
        if not args["sameServer"] and not args["gatewayPinned"]:
            copy.append("Configure and verify the source gateway before cross-server copy.")
        if not args["destinationEmpty"]:
            copy.append("Start empty or explicitly verify an interrupted copy in the vault UI.")
        if not n:
            copy.append("No active items to copy.")
        if n > 500 or args["folders"] > 500:
            export.append("A single JSON import exceeds 500 items or 500 folders.")
        if args["folders"]:
            export.append("Folders become tags.")
        if args["historyItems"]:
            export.append("JSON import cannot preserve password history.")
        if args["attachments"]:
            for issues in (copy, export):
                issues.append("File attachments require separate handling.")
        return {"copyBlockers": copy, "jsonLimitations": export,
                "copyUpperBound": 0 if copy else n,
                "scope": "Counts only. Check format, MFA, custom fields, OTP, passkeys, duplicates "
                         "and the 2 MiB file limit separately. Never send an export to an agent."}
    if name != "verify_rehearsal":
        raise ValueError
    checks = {
        "items": 0 < args["sourceItems"] == args["destinationItems"] == args["verifiedItems"],
        "folders": args["sourceFolders"] == args["destinationFolders"],
        "noSkips": args["skipped"] == 0,
        **{k: args[k] for k in ("restoreTested", "mfaTested", "clientsTested")},
    }
    return {"failedChecks": [k for k, ok in checks.items() if not ok],
            "decision": "human review required" if all(checks.values()) else "hold",
            "scope": "Caller-reported evidence only. Keep the source and verified backup."}


@server.list_tools()
async def list_tools():
    if not policy.active():
        return []
    return [tool for name, tool in TOOLS.items() if name in policy.tools]


# Validate locally so protocol validation errors never echo supplied tool arguments.
@server.call_tool(validate_input=False)
async def call_tool(name, arguments):
    try:
        if (name not in policy.tools or not policy.active() or
                (name == "project_plan" and arguments.get("environment") not in policy.scopes)):
            raise PermissionError
        result = evaluate(name, arguments)
        if not policy.active():
            raise PermissionError
        policy.audit(name, True)
        return types.CallToolResult(content=[types.TextContent(type="text", text=json.dumps(result))],
                                    structuredContent=result)
    except Exception:
        try:
            policy.audit(name, False)
        except OSError:
            pass
        return types.CallToolResult(isError=True, content=[types.TextContent(
            type="text", text="Request rejected. Check grant, expiry, input and local evidence.")])


async def main():
    async with stdio_server() as (reader, writer):
        await server.run(reader, writer, server.create_initialization_options())


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)  # Keep rejected tool names and arguments out of stderr.
    try:
        if len(sys.argv) != 2:
            raise ValueError
        policy = Policy(STATE, sys.argv[1])
    except (OSError, KeyError, ValueError, TypeError):
        sys.exit("A valid operator launch is required.")
    asyncio.run(main())
