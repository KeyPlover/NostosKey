// The pinned SDK owns V2 key verification, decryption and sealing. No API
// token or network provider is passed to the SDK. State lives in this frame.
async function loadSDK() {
  const sdk = await import("./sdk/bitwarden_wasm_internal_bg.js");
  const response = await fetch(new URL("./sdk/bitwarden_wasm_internal_bg.wasm", import.meta.url),
    { credentials: "same-origin", redirect: "error", cache: "no-store" });
  if (!response.ok) throw Error("SDK unavailable");
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(),
    { "./bitwarden_wasm_internal_bg.js": sdk });
  sdk.__wbg_set_wasm(instance.exports);
  return sdk;
}
let loading;
function check(condition) {
  if (!condition) throw Error("Unsupported account or record");
}
export async function connect(result, profile, email, password, modern) {
  const keys = result.AccountKeys, m = result.UserDecryptionOptions?.masterPasswordUnlock;
  check(profile.email.toLowerCase() === email && profile.id &&
    m?.salt === email && m.kdf.kdfType === 0 && m.kdf.iterations === result.KdfIterations &&
    m.masterKeyWrappedUserKey && keys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey);
  const private_key = keys.publicKeyEncryptionKeyPair.wrappedPrivateKey;
  if (modern) check(keys.securityState?.securityVersion === 2 &&
    keys.securityState.securityState && keys.publicKeyEncryptionKeyPair.signedPublicKey &&
    keys.signatureKeyPair?.wrappedSigningKey);
  else check(!keys.securityState && !keys.signatureKeyPair);
  const sdk = await (loading ??= loadSDK());
  const client = new sdk.PasswordManagerClient({}, {
    identityUrl: location.origin + "/identity", apiUrl: location.origin + "/api",
    deviceType: "ChromeBrowser", bitwardenClientVersion: "2026.11.5",
  }, new sdk.ManagedSettingsClient());
  const kdf = { pBKDF2: { iterations: result.KdfIterations } };
  const state = new Map();
  const bridge = {};
  for (const name of ["user_key","user_key_id","kdf_config","v2_upgrade_token","account_cryptographic_state","masterpassword_unlock_data","persistent_pin_envelope","ephemeral_pin_envelope","encrypted_pin","pin_length","webauthn_prf_unlock_data","v2_encrypted_migrations_grace_period_start"]) {
    bridge["set_" + name] = async value => { state.set(name, value); };
    bridge["get_" + name] = async () => state.get(name) ?? null;
    bridge["clear_" + name] = async () => { state.delete(name); };
  }
  let cc, folders, closed = false;
  function dispose() {
    if (closed) return;
    closed = true;
    state.clear();
    folders?.free();
    cc?.free();
    client.free();
  }
  try {
    client.km_state_bridge().register_bridge_impl(bridge);
    await client.crypto().initialize_user_crypto({
      userId: profile.id, email, kdfParams: kdf,
      accountCryptographicState: modern ? { V2: {
        private_key, signed_public_key: keys.publicKeyEncryptionKeyPair.signedPublicKey,
        signing_key: keys.signatureKeyPair.wrappedSigningKey,
        security_state: keys.securityState.securityState,
      } } : { V1: { private_key } },
      method: { masterPasswordUnlock: { password, master_password_unlock: { ...m, kdf } } },
    });
    cc = client.vault().ciphers();
    folders = client.vault().folders();
  } catch (e) { dispose(); throw e; }
  return {
    dispose,
    openFolder(folder) {
      check(!closed && folder.id);
      const view = folders.decrypt(folder);
      check(view.id === folder.id && view.name?.trim());
      return view.name;
    },
    sealFolder(name) {
      check(!closed && modern && name.trim());
      const folder = folders.encrypt({name, revisionDate:new Date().toISOString()});
      check(folder.name && folder.name !== name && folders.decrypt(folder).name === name);
      return {name:folder.name};
    },
    async decrypt(record) {
      check(!closed && !record.organizationId && !record.reprompt && record.viewPassword !== false);
      const view = await cc.decrypt(record);
      check(!closed && !view.partial && !view.attachmentDecryptionFailures?.length && view.id === record.id);
      return view;
    },
    async seal(view) {
      check(!closed && modern && !view.organizationId && !view.partial);
      const { cipher, encryptedFor, encryptedByKeyId } = await cc.encrypt(view);
      check(!closed && encryptedFor === profile.id && encryptedByKeyId &&
        cipher.key?.startsWith("7.") && typeof cipher.data === "string" && cipher.data);
      // Explicit allowlist. A decrypted SDK view must never be serialized to the API.
      return { encryptedFor, encryptedByKeyId, type: cipher.type, key: cipher.key,
        data: cipher.data, favorite: cipher.favorite, reprompt: 0,
        folderId: cipher.folderId ?? null, organizationId: null,
        lastKnownRevisionDate: view.id ? view.revisionDate : null };
    },
  };
}
