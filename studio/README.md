# Private first-run trial

This profile is for synthetic testing on an isolated ARM64 host. It starts with no memberships, personal accounts, projects or preconfigured authenticators. The disposable CLI and preview remain separate. Do not copy their state into this deployment.

## Topology

The site needs two exact private HTTPS hosts and a trusted reverse proxy. Forward both hosts with their Host headers intact to the edge service on port 8080. Publish no container ports. Use dedicated sibling hosts on the same HTTPS site, with a different origin for each service. The workspace issues a short-lived, single-use pass for a sandboxed iframe. Chromium uses a credentialless frame. Firefox uses the dedicated vault origin and its normal browser storage. Use a separate private browser profile per tester. On successful redemption the server requests a storage and cache clear for the vault origin. Closing the vault revokes grants for the workspace session. The dedicated vault origin exchanges it for a host-only session cookie. The edge checks the session for vault requests and strips that cookie before forwarding to Vaultwarden. Registration is enabled inside the private network, so never expose the upstream service directly. Do not log request bodies, authorization headers or cookies.

The isolated authenticator stores seeds and consumed time steps separately. Only enrollment returns a new seed. Verification runs over a Unix socket. The service has no network interface beyond loopback. Browser-side item encryption and native registration use the personal account's separate master password.

## Installation contract

For alpha.10, run `python3 lab/prepare_sdk.py` from the repository root before building. For offline staging, supply the path to the pinned npm tarball as the argument. Run `python3 lab/prepare_sdk.py --verify` again on the staged tree. Include the generated `web/items/sdk/` directory in the read-only mount. Git archives omit it. Use a disposable project and separate state for development.

Build from the repository root with the Studio Dockerfile and VAULT_HOST build argument. Tag the image as specified in compose.yaml. Supply WORKSPACE_HOST and VAULT_HOST as bare DNS names at runtime. Use the Compose project name `nostoskey` and select the repository root as its project directory. The enrollment verifier targets `nostoskey-workspace-1`. Set `PROXY_NETWORK` to the external Docker network shared with your reverse proxy. Set `PRIVATE_SUBNET` to a non-overlapping private subnet in CIDR notation. Verify the ARM64 image digests before deployment. Create private state directories named workspace, factor, channel and vault under state. Set mode 0700 and give the first three to UID and GID 10001. Keep the parent private. Keep runtime data out of Git and the build context.

## Browser enrollment

Provision the installation computer with the loopback verifier during deployment. Run `studio/installer.py` as a user service with the exact workspace DNS name and existing pinned SSH destination as its two arguments. This profile expects the Studio OrbStack service name and CLI path in the verifier. Restrict its use to a trusted single-user workstation. The verifier listens on 127.0.0.1 port 18778, accepts a request from the paired browser window and obtains a short-lived setup grant over SSH. No clipboard or user-facing code is needed. It exits after observing the first membership. The server independently refuses new owner grants after enrollment. No other computer should be provisioned during setup.

On that computer open the HTTPS workspace in Firefox or Chromium, choose the owner username and a unique test password, and allow the brief verification window. Scan and verify the authenticator within ten minutes. Before confirming, expand the manual setup key and record it offline if you need to restore the authenticator. The print button uses the browser print dialog. Select Save as PDF for a one-page sheet with the workspace URL, account name and blank lines for private details. The default sheet contains no passwords, seeds or recovery codes. During enrollment only, select **Include my private authenticator key and QR** to print a restorable backup before verification. Store it separately from passwords. Sessions offers a blank recovery worksheet after sign-in. It cannot retrieve the active seed. There is no email reset for an account with only TOTP. Hardware key enrollment changes the sign-in method and supplies an offline recovery code. A new code invalidates any earlier one.

After verification choose your vault format. Existing members can find both options in **Personal vault**.

### V2 vaults

Use Chromium with credentialless frames and invented credentials. In alpha.7 both V2 actions open Vaultwarden. The following instructions cover alpha.10.

1. Choose **Create V2 vault** to register in the bundled client. Save the vault email and separate master password. During onboarding **Continue to kit** advances the workspace only. The kit cannot recover vault credentials.
2. Choose **Open V2 vault** to edit personal logins and secure notes with PBKDF2 and review them in **Vault Health**. Check other formats, shared, protected or archived records, attached files, passkeys, HTTP authentication and linked fields in **Vaultwarden web**. The report only counts supported visible items. Close the frame when finished.
3. For an optional copy rehearsal, verify an encrypted backup first. Open a separate empty V2 account, choose **Copy from V1**, then enter the source email, password and optional V1 Secret Key. Review counts and cancel if unexpected. Folders are copied. Any unsupported record blocks confirmation. Only proceed with both accounts idle on other devices.
4. Choose **Copy and verify** once. New items have new identifiers, keys and timestamps. The V1 Secret Key stays with V1. Verify the destination independently in **Vaultwarden web** and retain the original. This is a copy between accounts, with no change to workspace MFA, source keys or sign-in. If interrupted, inspect both vaults. Some items may have been saved. There is no automatic retry, deletion or in-place conversion.

### Cross-server rehearsal

Use only disposable synthetic servers. Never point the rehearsal at a live vault. The standard deployment ships a disabled `studio/source.caddy`. The workspace grant also protects the optional gateway. No source URL can be supplied by the browser.

For the reproducible test run `./kplo pull --web`, pull the exact Caddy image listed in `studio/compose.yaml`, then run `./tests/cross_server.sh`. Two independent Vaultwarden databases and a gateway share a single networkless loopback namespace. The test substitutes local HTTP for the upstream hop only in that namespace. The browser uses disposable TLS and the test checks a fresh unlock on each side.

For manual testing in an isolated staging copy with a dedicated trusted HTTPS source, use an operator-controlled DNS name reachable from the gateway. From the repository root, generate the include outside the public checkout in the disposable deployment tree. For example, run these commands in that tree, substituting your synthetic source hostname.

```sh
python3 studio/migration.py source.example.test > studio/source.caddy.new &&
  mv studio/source.caddy.new studio/source.caddy
```

Recreate the edge container with the updated Compose file and validate Caddy before entering any test credentials. Confirm guest requests to `/nk-source/info` fail. In Chromium, open a separate V2 vault with no folders or items. Choose **Copy from V1**, explicitly select the expected source hostname and verify the destination. Enter source credentials and the current source authenticator code if required. If the expected host is absent, stop. The default option is the destination server itself.

Review item and folder counts before confirming. The wizard refuses partial selections, including shared, archived, deleted, protected or unsupported records. Supported custom fields are text and hidden. Passkeys, file attachments, linked fields and HTTP authentication are excluded. Both accounts must remain idle. Copying is sequential and subject to session expiry. A concurrent change or interrupted request may leave partial writes. There is no automatic deletion or retry. Verify folder paths in Vaultwarden web. Retain the source and verify the destination after closing and reopening it.

After testing, restore the shipped disabled include, recreate the edge container and verify the route is disabled. Never commit site-specific configuration. The gateway handles sensitive authentication traffic. Disable request and response capture. The three allowed upstream endpoints are prelogin, password sign-in and sync. The source token is a normal user token, so the browser and gateway must both be trusted. Sign-in may create device or session records. No source vault write endpoint is provided.

### V1 vaults

Choose **Use NostosKey · V1** during enrollment or **Open vault** for an existing V1 account. Choose a synthetic email and a distinct vault master password of at least 16 characters, or unlock an existing personal vault. The browser generates the account keys and verifies the new login before opening the Emergency Kit. Choose Print or save as PDF, then Enter my vault. The sheet leaves the vault email blank so it never needs to cross into the workspace. A reload resumes the unfinished step after sign-in. If the account was already created, choose I already have a vault. Existing workspace members can start from Personal vault → Create personal vault. The custom client supports PBKDF2 logins without an additional Vaultwarden second factor. Configure workspace MFA in NostosKey. Use Team to invite a separate reviewer and Projects to create the single development project. No production secret service is connected.

## Lost phone rehearsal

1. On the authenticator setup screen, select **Include my private authenticator key and QR** before printing. If you already finished setup, go to **Sessions → Replace authenticator** with your workspace password and a fresh code from your original device. Add a separate entry without overwriting the old one. Print the new sheet before confirming. The new key becomes active only after successful verification.
2. In the print dialog choose A4, turn off browser headers and footers and enable background graphics. Protect any PDF like a credential. Use an offline destination without cloud sync. Anyone who obtains the private QR or setup key can duplicate the second factor.
3. On a disposable second device, restore the entry in a trusted authenticator using the second QR or manual setup key. Do not send it to an online decoder. Check that the codes agree. Replacement ends all sessions. Wait for a fresh code before signing in again.
4. Scan the address QR on a device with access to the private workspace. Check the hostname, then sign in with your account, workspace password and a current six-digit code. If you lost every factor without a backup there is no bypass. This procedure cannot retrieve a previously enrolled seed.

## Optional Secret Key for new V1 personal vaults

Enable the Secret Key **before** creating a vault. Save the separate vault card, check the print preview and re-enter the key to confirm. Store it separately from both the authenticator sheet and the master password. On the next device, open the vault and expand **Secret Key / device setup**. Use an offline reader that can copy plain text. Paste the complete result into Secret Key to populate the email and key. Never open a web search or upload the code. Entering both fields manually works too.

The browser generates a random 128-bit key with Web Crypto. The existing Vaultwarden password derivation uses the exact formatted key, a colon and the unmodified master password as its input. A compatible stock client would need that entire combined password. Do not enter the combined value into the NostosKey master password field. Keyed master passwords are limited to 16–212 characters. This is a NostosKey-specific convention. There is no automatic conversion, escrow or key reset. The workspace never receives the key. Account metadata and encrypted items remain on the self-hosted server. Neither printout replaces that server or its backups.

## Workspace passkeys

The setup guide appears after the Emergency Kit or when a member without a passkey signs in. Choose Set up passkey to start directly. Not now skips the current session. Don’t show this again starts unchecked and saves a preference for this account across browsers. A registered passkey also suppresses the guide. If you are in the personal vault, close it to return to the workspace.

Before enrolling your first passkey, open **Sessions → View guide** to replay the tutorial even if you dismissed it permanently. Replaying leaves your reminder preference unchanged.

Sign in with a workspace password and authenticator code or registered security key. Within five minutes open Sessions → Add passkey, name the credential, confirm the workspace password and follow both browser prompts. Sign out and choose Sign in with a passkey. The device must support discoverable credentials and user verification. The browser must support the WebAuthn JSON methods. Keep your password and second factor available for fallback and management. Each workspace account can register up to five passkeys.

Sessions shows how each browser signed in. For passkey sessions, the label is the name you chose at enrollment. A synced passkey may be available on several devices. When you sign in with a passkey, the matching entry is marked **Used in this browser**. Sign out and use your password and second factor to see the add and remove controls again.

A passkey signs you into the workspace only. The personal vault still requires its own master password. Remove a passkey in Sessions to invalidate its workspace sessions, then remove the saved copy from the device. Password reset, lost-key recovery and account revocation retire passkeys. Restoring an older database may bring back retired credentials. Reconcile revocations offline before reconnecting a restored instance. WebAuthn credentials are tied to the workspace hostname.

## Operations

Application restart invalidates sessions. Preserve all state directories together, including the independent authenticator and vault data. Stop writers before a cold backup. A restart check does not verify disaster recovery. Before retiring a proxy route, preserve the current configuration and remove only the two trial hosts. Never reuse rehearsal data for the first owner.

### Interrupted copies

Keep the source and destination idle. After a lost connection, open the same destination, select **Copy from V1**, choose the same source and check **Resume interrupted copy**. Enter a fresh source code if enrolled. The code signs in to the source only. The destination needs its own independent MFA enrollment. The transfer does not move MFA or recovery factors.

Review matched and remaining counts before confirming. The browser verifies that the current destination is an exact subset of the current source, including duplicate item counts. It cannot prove which earlier run created that subset. No journal or cleartext export is saved. Reject unexpected totals. Resume stops on duplicate source folder names, changed content, unrelated items and unsupported records. Never clear a destination to force a retry. The two-server test simulates a lost acknowledgement and verifies the final sync.

### Extension compatibility

Prepare the SDK and browser test image as above. Download the OSS Chrome ZIP from the [upstream release](https://github.com/bitwarden/clients/releases/tag/browser-v2026.11.2) outside the checkout. Run `./tests/extension.sh /absolute/path/to/oss-dist-chrome-2026.11.2.zip`. The script verifies the digest before unpacking it. Only a disposable, networkless Chromium profile accepts the ephemeral test certificate. The test covers direct V1 and V2 Vaultwarden login and sync of a NostosKey-created item. Studio requires a workspace cookie unavailable to this extension. Do not expose the vault port or disable the workspace gate.
