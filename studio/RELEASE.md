# NostosKey Studio 0.5.0-alpha.5

For isolated testing with invented credentials only. Independent review is outstanding.

## Offline breach monitoring

In your unlocked personal vault, open **Vault Health → Offline breach check → Choose list**. Select a trusted text file on a local disk. The browser checks active login, email and Wi-Fi passwords against that file and rechecks when the vault refreshes, including after a save or import. **Show items** opens the matching records. A match excludes the password from the passing score even if it is long and unique.

- The comparison runs in the vault browser frame. No external lookup, hash prefix, password, file upload or telemetry is part of this check. Results and the selected file reference are held in memory until you clear them or lock the vault.
- The check uses full SHA-1 identifiers for compatibility with the [Pwned Passwords offline dataset](https://haveibeenpwned.com/Passwords). Each line must contain 40 hexadecimal characters optionally followed by a colon and positive occurrence count. Use plain text with LF or CRLF line endings. Plaintext passwords, archives, partial hashes and NTLM lists are unsupported.
- Lists up to 32 MiB are scanned in full. Larger files require explicit confirmation that the list is sorted by full hash in ascending order. The browser reads selected byte ranges. It cannot verify the order of every row. Do not select files sorted by prevalence or files on network shares. An incorrectly sorted file can miss matches.
- No breach data is bundled or automatically downloaded. Replace the file for newer data and choose it again after unlock. The modification date describes the file and cannot verify its coverage. A match means the value appears in the supplied list. It does not identify a compromised account. No matches cannot establish that a password is safe.
- Trash, custom fields, workspace credentials and vault unlock credentials are outside the check. The score without a list reflects only length, patterns and reuse.

## Copy a code while editing

In a new or existing item, choose **Copy current code** below the One-Time Password field. NostosKey uses the current draft key to copy six digits without saving. The button never copies the setup key. If the code rolls over before copying, try again. Review clipboard sync settings before testing.

## Upgrade from alpha.4

Verify a complete backup before upgrading. Keep both hostnames, the state directory and existing vaults. Update and verify all web assets together, including web/items/breach.js. No new network permissions or database migration are required.

See the [Studio guide](https://github.com/KeyPlover/NostosKey/blob/v0.5.0-alpha.5/studio/README.md) for setup and recovery.
