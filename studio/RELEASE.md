# NostosKey 0.5.0-alpha.10

## Verified resume and MFA

For synthetic PBKDF2 vaults, **Copy from V1** accepts a current source authenticator code. Enroll the destination separately. After an interruption choose **Resume interrupted copy** and authenticate again. Only matching items are reused. The browser compares decrypted content, folder membership, custom fields and history before creating missing records. Any unexpected content blocks resume.

The isolated test enrolled TOTP, rejected missing MFA and lost the response to item 113 after the server committed it. A new browser session resumed and verified 888 items and 11 folders. The source items and folders remained unchanged. This is a create-only copy, not an atomic transaction. Keep backups. Duplicate folder names, concurrent edits and unsupported records can prevent recovery.

## Browser extension

The extension test uses the digest-pinned Bitwarden OSS Chrome 2026.11.2 client, separate disposable profiles and direct Vaultwarden endpoints. It checks V1 and V2 sign-in and sync. The Studio workspace gate remains closed to direct extension access. Autofill, mobile clients and production accounts are outside this test.

## Agent Bridge

Separate, expiring MCP launch grants scope synthetic planning and migration evidence. The new inject-dev grant permits one fixed local development probe. The generated synthetic credential travels by pipe to an isolated Python process. No secret or subprocess output is returned to the model. The bridge cannot access personal vaults.

Synthetic testing only. No live conversion, automatic retries or production credential injection. See the Studio and Agent Bridge guides in this release.
