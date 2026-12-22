// Exercise the vault-origin adapter against an in-memory server double.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

for (const json of [true, false]) {
  test("native registration and unlock, JSON token: " + json, async () => {
    const password = crypto.randomUUID();
    const email = "test@example.com";
    const ticket = crypto.randomUUID();
    let registration, accountKeys = null;
    async function request(path, { body, credentials, redirect, headers }) {
      assert.equal(credentials, "same-origin");
      assert.equal(redirect, "error");
      assert.ok(!String(body).includes(password));
      switch (path) {
        case "/identity/accounts/register/send-verification-email":
          return new Response(json ? JSON.stringify(ticket) : ticket);
        case "/identity/accounts/register/finish":
          registration = JSON.parse(body);
          assert.equal(registration.emailVerificationToken, ticket);
          assert.equal(registration.email, email);
          assert.equal(
            registration.masterPasswordUnlock.kdf.iterations,
            600000,
          );
          assert.match(
            registration.userAsymmetricKeys.encryptedPrivateKey,
            /^2\./,
          );
          return new Response(null, { status: 204 });
        case "/identity/accounts/prelogin":
          return Response.json({ kdf: 0, kdfIterations: 600000 });
        case "/identity/connect/token":
          assert.equal(headers["Bitwarden-Client-Version"], "0.5.0");
          assert.equal(
            body.get("password"),
            registration.masterPasswordAuthentication
              .masterPasswordAuthenticationHash,
          );
          return Response.json({
            AccountKeys: accountKeys,
            Kdf: 0,
            KdfIterations: 600000,
            access_token: crypto.randomUUID(),
            Key: registration.masterPasswordUnlock.masterKeyWrappedUserKey,
          });
        default:
          throw Error("Unexpected route");
      }
    }
    const source = readFileSync(
      new URL("../web/items/store.js", import.meta.url),
      "utf8",
    );
    const client = new Function("fetch", source + "\nreturn vault;")(request);
    await assert.rejects(client.register(email, "short"));
    await client.register(email.toUpperCase(), password);
    await client.unlock(email, password);
    client.lock();
    // Reject even a partial V2 response carrying an otherwise valid V1 key.
    accountKeys = json ? { signatureKeyPair: {} } : { securityState: {} };
    await assert.rejects(client.unlock(email, password));
  });
}
