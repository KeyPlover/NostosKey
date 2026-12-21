# Private first-run trial

This profile is for synthetic testing on an isolated ARM64 host. It starts with no memberships, personal accounts, projects or preconfigured authenticators. The disposable CLI and preview remain separate. Do not copy their state into this deployment.

## Topology

The site needs two exact private HTTPS hosts and a trusted reverse proxy. Forward both hosts with their Host headers intact to the edge service on port 8080. Publish no container ports. Use dedicated sibling hosts on the same HTTPS site, with a different origin for each service. The workspace issues a short-lived, single-use pass for a sandboxed iframe. Chromium uses a credentialless frame. Firefox uses the dedicated vault origin and its normal browser storage. Use a separate private browser profile per tester. On successful redemption the server requests a storage and cache clear for the vault origin. Closing the vault revokes grants for the workspace session. The dedicated vault origin exchanges it for a host-only session cookie. The edge checks the session for vault requests and strips that cookie before forwarding to Vaultwarden. Registration is enabled inside the private network, so never expose the upstream service directly. Do not log request bodies, authorization headers or cookies.

The isolated authenticator stores seeds and consumed time steps separately. Only enrollment returns a new seed. Verification runs over a Unix socket. The service has no network interface beyond loopback. Browser-side item encryption and native registration use the personal account's separate master password.

## Installation contract

Build from the repository root with the Studio Dockerfile and VAULT_HOST build argument. Tag the image as specified in compose.yaml. Supply WORKSPACE_HOST and VAULT_HOST as bare DNS names at runtime. Use the Compose project name `nostoskey` and select the repository root as its project directory. The enrollment verifier targets `nostoskey-workspace-1`. Set `PROXY_NETWORK` to the external Docker network shared with your reverse proxy. Set `PRIVATE_SUBNET` to a non-overlapping private subnet in CIDR notation. Verify the ARM64 image digests before deployment. Create private state directories named workspace, factor, channel and vault under state. Set mode 0700 and give the first three to UID and GID 10001. Keep the parent private. Keep runtime data out of Git and the build context.

## Browser enrollment

Provision the installation computer with the loopback verifier during deployment. Run `studio/installer.py` as a user service with the exact workspace DNS name and existing pinned SSH destination as its two arguments. This profile expects the Studio OrbStack service name and CLI path in the verifier. Restrict its use to a trusted single-user workstation. The verifier listens on 127.0.0.1 port 18778, accepts a request from the paired browser window and obtains a short-lived setup grant over SSH. No clipboard or user-facing code is needed. It exits after observing the first membership. The server independently refuses new owner grants after enrollment. No other computer should be provisioned during setup.

On that computer open the HTTPS workspace in Firefox or Chromium, choose the owner username and a unique test password, and allow the brief verification window. Scan and verify the authenticator within ten minutes. Before confirming, expand the manual setup key and record it offline if you need to restore the authenticator. The print button uses the browser print dialog. Select Save as PDF for a one-page sheet with the workspace URL, account name and blank lines for private details. The sheet contains no passwords, seeds or recovery codes. Store it separately from passwords. Sessions offers another copy after sign-in. There is no email reset for an account with only TOTP. Hardware key enrollment changes the sign-in method and supplies an offline recovery code. A new code invalidates any earlier one.

After verification the native NostosKey form opens automatically. Choose a synthetic email and a distinct vault master password of at least 16 characters, or unlock an existing personal vault. The browser generates the account keys and verifies the new login before opening the Emergency Kit. Choose Print or save as PDF, then Enter my vault. The sheet leaves the vault email blank so it never needs to cross into the workspace. A reload resumes the unfinished step after sign-in. If the account was already created, choose I already have a vault. Existing workspace members can start from Personal vault → Create personal vault. The custom client supports PBKDF2 logins without an additional Vaultwarden second factor. Configure workspace MFA in NostosKey. Use Team to invite a separate reviewer and Projects to create the single development project. No production secret service is connected.

## Workspace passkeys

The setup guide appears after the Emergency Kit or when a member without a passkey signs in. Choose Set up passkey to start directly. Not now skips the current session. Don’t show this again starts unchecked and saves a preference for this account across browsers. A registered passkey also suppresses the guide. If you are in the personal vault, close it to return to the workspace.

Before enrolling your first passkey, open **Sessions → View guide** to replay the tutorial even if you dismissed it permanently. Replaying leaves your reminder preference unchanged.

Sign in with a workspace password and authenticator code or registered security key. Within five minutes open Sessions → Add passkey, name the credential, confirm the workspace password and follow both browser prompts. Sign out and choose Sign in with a passkey. The device must support discoverable credentials and user verification. The browser must support the WebAuthn JSON methods. Keep your password and second factor available for fallback and management. Each workspace account can register up to five passkeys.

Sessions shows how each browser signed in. For passkey sessions, the label is the name you chose at enrollment. A synced passkey may be available on several devices. When you sign in with a passkey, the matching entry is marked **Used in this browser**. Sign out and use your password and second factor to see the add and remove controls again.

A passkey signs you into the workspace only. The personal vault still requires its own master password. Remove a passkey in Sessions to invalidate its workspace sessions, then remove the saved copy from the device. Password reset, lost-key recovery and account revocation retire passkeys. Restoring an older database may bring back retired credentials. Reconcile revocations offline before reconnecting a restored instance. WebAuthn credentials are tied to the workspace hostname.

## Operations

Application restart invalidates sessions. Preserve all state directories together, including the independent authenticator and vault data. Stop writers before a cold backup. A restart check does not verify disaster recovery. Before retiring a proxy route, preserve the current configuration and remove only the two trial hosts. Never reuse rehearsal data for the first owner.
