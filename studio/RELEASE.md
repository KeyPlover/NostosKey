# NostosKey 0.5.0-alpha.9

## Cross-server V1 copy for isolated rehearsals

**Copy from V1** can now read from one operator-configured Vaultwarden server and create supported personal logins, secure notes and folders in a separate empty V2 account. The browser decrypts and re-encrypts the records, preserves supported text and hidden fields and password history, then verifies each saved item and folder membership after sync. Folder names and paths are preserved, with new server IDs.

The cross-server route is **disabled by default**. Read the [setup and safety limits](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.9/studio/README.md#cross-server-rehearsal) before testing. Include the new source.caddy mount even when disabled. Prepare and verify the pinned SDK before building.

## Synthetic test

Two networkless Vaultwarden 1.38.0 instances, 569 logins, 319 notes and 11 folders. The rehearsal checks 1,776 text and hidden fields and 1,138 previous passwords with timestamps. It compares source item and folder snapshots and checks the destination again after a fresh unlock.

## Limits

Synthetic data only. This is a create-only copy for PBKDF2 accounts. Unsupported records block confirmation. The source account, MFA, devices, item IDs and original creation dates are not transferred. The operation is not atomic. Keep an independently verified backup and the original. Inspect partial destinations manually after interruptions. Independent security review is pending.
