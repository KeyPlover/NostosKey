"""Exercise the actual MCP transport with synthetic, deliberately incomplete counts."""
import asyncio
from pathlib import Path
import sys
import time
import json
import tempfile
import shutil
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def run(root):
    sys.path.insert(0, str(root))
    from agents.policy import STATE, issue, revoke, save, read
    grant = issue(STATE, "codex", ["migration", "dev"], 10)
    params = StdioServerParameters(command=sys.executable,
                                   args=["-IB", str(root / "agents/server.py"), grant])
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        tools = (await client.list_tools()).tools
        assert {t.name for t in tools} == {"project_plan", "migration_preflight", "verify_rehearsal", "last_rehearsal"}
        assert all(t.annotations.readOnlyHint and not t.annotations.openWorldHint for t in tools)
        for env in ["dev"]:
            plan = await client.call_tool("project_plan", {"environment": env})
            assert plan.structuredContent["dry_run"] and plan.structuredContent["environment"] == env
            assert "KeyPlover" not in str(plan)
        assert (await client.call_tool("project_plan", {"environment":"staging"})).isError
        assert (await client.call_tool("last_rehearsal", {})).isError
        now = int(time.time())
        for at in (now-86500, now):
            save(STATE, "rehearsal.json", {"passed":True, "at":at, "fixture":10})
            evidence = await client.call_tool("last_rehearsal", {})
            assert evidence.isError == (at != now)
        assert evidence.structuredContent["items"] == 888 and not evidence.structuredContent["liveCutoverApproved"]
        args = dict(items=501, foldered=501, folders=4, historyItems=1, attachments=0,
                    sameServer=False, gatewayPinned=False, destinationEmpty=True)
        result = (await client.call_tool("migration_preflight", args)).structuredContent
        assert result["copyUpperBound"] == 0 and len(result["jsonLimitations"]) == 3
        args.update(gatewayPinned=True)
        assert (await client.call_tool("migration_preflight", args)).structuredContent["copyUpperBound"] == 501
        args.update(items=500, foldered=3, sameServer=True)
        result = (await client.call_tool("migration_preflight", args)).structuredContent
        assert result["copyUpperBound"] == 500 and len(result["jsonLimitations"]) == 2
        for invalid in [{"items": -1}, {"items": True}, {"foldered": 600},
                        {"path": "UNEXPECTED_INPUT"}, {"sameServer": "UNEXPECTED_INPUT"}]:
            error = await client.call_tool("migration_preflight", args | invalid)
            assert error.isError and "UNEXPECTED_INPUT" not in str(error)
        checks = dict(sourceItems=2, destinationItems=2, verifiedItems=2, skipped=0,
                      sourceFolders=1, destinationFolders=1, restoreTested=True,
                      mfaTested=True, clientsTested=True)
        for override in [{}, {"mfaTested": False}, {"verifiedItems": 1}, {"skipped": 1}]:
            result = (await client.call_tool("verify_rehearsal", checks | override)).structuredContent
            assert result["decision"] == ("hold" if override else "human review required")
        assert (await client.call_tool("unlock_vault", {})).isError
        assert (await client.call_tool("run_dev_probe", {})).isError
        revoke(STATE, grant)
        assert not (await client.list_tools()).tools
        assert (await client.call_tool("project_plan", {"environment":"dev"})).isError
        audit = (STATE / "audit.jsonl").read_text()
        assert "UNEXPECTED_INPUT" not in audit and "unlock_vault" not in audit
        assert not json.loads(audit.splitlines()[-1])["allowed"]
    grant = issue(STATE, "claude", ["migration"], 10)
    params.args[-1] = grant
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        assert len((await client.list_tools()).tools) == 3
        assert (await client.call_tool("project_plan", {"environment":"dev"})).isError
        data = read(STATE, grant + ".json")
        data["expires"] = now - 1
        save(STATE, grant + ".json", data)
        assert not (await client.list_tools()).tools
    grant = issue(STATE, "gemini", ["inject-dev"], 1)
    params.args[-1] = grant
    for attempt in range(2):
        async with stdio_client(params) as streams, ClientSession(*streams) as client:
            await client.initialize()
            tools = (await client.list_tools()).tools
            assert len(tools) == 1 and not tools[0].annotations.readOnlyHint
            assert (await client.call_tool("run_dev_probe", {"command":"UNEXPECTED_INPUT"})).isError
            result = await client.call_tool("run_dev_probe", {})
            if attempt:
                assert result.isError
            else:
                assert result.structuredContent == {"job":"dev_probe","synthetic":True,"verified":True}
            assert (await client.call_tool("run_dev_probe", {})).isError
    audit = (STATE / "audit.jsonl").read_text()
    assert "UNEXPECTED_INPUT" not in audit and audit.count('"phase": "dispatch"') == 1
    revoke(STATE, grant)
    print("PASS one-shot injection, fixed output, replay and argument rejection")
    print("PASS stdio policies, expiry, revocation, redaction, evidence freshness and migration checks")


with tempfile.TemporaryDirectory() as scratch:
    root = Path(scratch)
    repo = Path(__file__).resolve().parents[1]
    for folder in ("lab", "examples", "agents"):
        (root / folder).mkdir()
    for name in ("agents/server.py", "agents/injection.py", "agents/policy.py", "agents/__init__.py",
                 "lab/__init__.py", "lab/common.py", "lab/profiles.py",
                 "lab/configuration.py", "examples/project.json"):
        shutil.copyfile(repo / name, root / name)
    asyncio.run(asyncio.wait_for(run(root), timeout=30))
