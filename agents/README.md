# NostosKey Agent Bridge

Use scoped local MCP tools with Codex, Claude Code or Gemini CLI. The bridge needs no API key or vault login. After installing the dependencies it communicates over standard input and output and works offline.

## Quick start

Run from the repository root with uv and Python 3.11 or later.

```sh
uv sync --project agents --frozen --no-dev
agents/.venv/bin/python -IB agents/check.py
```

Choose one client. Each command creates a separate local launch policy and prints configuration. Nothing is installed into the client automatically.

```sh
agents/.venv/bin/python -IB agents/configure.py grant codex --scope migration --minutes 15
agents/.venv/bin/python -IB agents/configure.py grant claude --scope dev --minutes 10
agents/.venv/bin/python -IB agents/configure.py grant gemini --scope migration --scope staging
```

Run the printed command for your chosen client or merge the Gemini entry into the existing user settings under `mcpServers`. Keep tool approvals on. Restart the client. A launch lasts 15 minutes by default, up to 60 minutes. Reissue and replace the registration after expiry. Remove the old client entry if the client requires a unique name. To stop a launch early, use its printed ID.

```sh
agents/.venv/bin/python -IB agents/configure.py revoke LAUNCH_ID
```

[Codex](https://developers.openai.com/codex/mcp/), [Claude Code](https://code.claude.com/docs/en/mcp) and [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) document local server settings.

## Tools and examples

| Scope | Tool | Example |
|---|---|---|
| dev or staging | project_plan | Which fields would the bundled synthetic plan update in dev? |
| migration | migration_preflight | Assess 600 active items in 8 folders, all foldered, 3 with history and no attachments. Servers differ, the gateway is unconfigured and the destination is empty. |
| migration | verify_rehearsal | Compare 10 source and 10 destination items with 9 individually verified, 2 folders on each side, zero skips and successful MFA, client and restore tests. |
| migration | last_rehearsal | What did the latest local synthetic test verify? |

Preflight checks count-based alpha.9 limits, including whether the operator pinned a gateway. Rehearsal review uses caller-provided numbers. Neither grants permission to migrate. The project planner returns operations on a fixed example. No field values are returned.

## Optional local evidence

Only an operator can launch the fixed disposable rehearsal. Prepare the images and SDK as described in the [Studio rehearsal guide](../studio/README.md#cross-server-rehearsal). Run from the repository root.

```sh
agents/.venv/bin/python -IB agents/rehearse.py
```

This runs the two-server synthetic test. A new run invalidates its predecessor immediately. Only a successful exit and the expected six test results produce a local success record. For 24 hours, last_rehearsal can report the fixture totals and completion time. The record is a local test result, not a signed attestation or live inventory. It never approves cutover.

## Limits

Operator policy, receipt and audit files live under the Git-ignored private/bridge directory. Policies are checked during discovery and on each call. The audit records timestamp, client label, short launch ID, allowed tool name or unknown, and outcome. Arguments and results are excluded. Protect that directory and delete expired local records according to your retention needs.

Client labels identify launch configurations. They do not authenticate an AI provider. A process with the same OS permissions could change local files or launch its own tools. Use a trusted checkout and isolate the client from real vault files, credentials, Docker access and administrative shells. This prototype provides no vault-reading, production secret access, deployment, approval or arbitrary command tool. Operator scripts remain separate from MCP. Even aggregate results may be transmitted to an AI provider by its client. Use synthetic data only.

## One-use synthetic injection

Run `agents/.venv/bin/python -IB agents/configure.py grant codex --scope inject-dev --minutes 5` from the repository root. Replace the client label as needed. This is separate from project planning. Approve only the fixed `run_dev_probe` tool. It accepts no arguments. An exclusive file consumes the grant before execution, even if the worker fails. Issue a new grant for another run.

The broker generates a fresh 32-byte synthetic credential, hands it and a challenge to one fixed Python worker via stdin and checks the response locally. The child uses isolated mode, a private temporary directory and an empty environment. The MCP client receives fixed status fields. No external service, live account, arbitrary executable, vault or Doppler integration is available. The worker shares the OS security boundary with the operator. A malicious process under the same user could change the code or launch policy. Never use real credentials.
