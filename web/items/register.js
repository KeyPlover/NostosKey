"use strict";
// Only the vault-origin document handles the email and master password.
function createVaultForm() {
  document.body.classList.add("desk");
  root.innerHTML = `<div class="login"><form id="createVault" class="loginbox onboarding" autocomplete="off">
    <div class="setup-heading">${brand}<span>${setupOrigin ? "Step 3 of 4" : "Personal vault"}</span></div>
    ${setupOrigin ? `<div class="setup-progress" role="progressbar" aria-label="Workspace setup" aria-valuemin="0" aria-valuemax="4" aria-valuenow="3"></div>` : ""}
    <h1>Create your personal vault</h1>
    <p class="setup-intro">Your browser encrypts your logins. Choose a separate master password. Your workspace password can’t unlock this vault.</p>
    <div class="setup-field"><label for="email">Vault email</label>
    <input id="email" name="email" type="email" required maxlength="160" autocapitalize="none" spellcheck="false" aria-describedby="emailHint">
    <div class="setup-hint" id="emailHint">Use an invented address such as alex@example.com.</div></div>
    <div class="setup-field"><label for="master">Vault master password</label>
    <input id="master" name="master" type="password" required minlength="16" maxlength="256" autocomplete="new-password" aria-describedby="masterHint">
    <div class="setup-hint" id="masterHint">At least 16 characters. Keep a copy offline.</div></div>
    <div class="setup-field"><label for="repeat">Confirm master password</label>
    <input id="repeat" name="repeat" type="password" required maxlength="256" autocomplete="new-password"></div>
    <label class="secret-choice"><input type="checkbox" id="useSecret" autocomplete="off"> Protect this vault with a Secret Key</label>
    <section class="key-entry" id="secretPanel" hidden></section>
    <p class="error" role="alert"></p>
    <button class="primary">Create encrypted vault</button>
    <button class="border" type="button" id="existing">I already have a vault</button>
  </form></div>`;
  setupKeyChoice($("#createVault"));
  $("#existing").onclick = () => {
    if (!busy) lock();
  };
}

// A keyed account uses a high-entropy password prefix with the existing
// Vaultwarden KDF. The workspace never handles the key or the combined input.
function newSecretKey() {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return "NK1-" + hex.match(/.{4}/g).join("-");
}
function parseKey(text) {
  const value = text.trim().toUpperCase();
  return /^NK1(?:-[A-F0-9]{4}){8}$/.test(value) ? value : null;
}
function setupKeyChoice(form) {
  const toggle = form.querySelector("#useSecret");
  const section = form.querySelector("#secretPanel");
  const email = form.elements.email;
  const refresh = () => {
    const key = newSecretKey();
    section.innerHTML = `<h2>Save your vault card</h2>
      <p>You’ll need this key every time you unlock. It cannot be reset. Store it separately from your passwords.</p>
      <code id="generatedKey">${key}</code>
      <div id="keyTransfer"></div>
      <button class="border" type="button" id="printCard">Print vault card / Save PDF</button>
      <label for="keyProof">Re-enter the Secret Key from your backup</label>
      <input id="keyProof" type="password" required autocomplete="off" spellcheck="false">`;
    const render = () => {
      const address = email.value.trim().toLowerCase();
      const valid = email.validity.valid && !!address;
      $("#keyTransfer").innerHTML = valid
        ? kitQR(key + "|" + encodeURIComponent(address), "Private vault setup code") +
          "<p>Use an offline QR reader. Paste the scanned text into Secret Key on your new device. Never search for it online.</p>"
        : "<p>Enter your vault email above to prepare the transfer code.</p>";
      $("#printCard").disabled = !valid;
      $("#keyProof").value = "";
    };
    email.oninput = render;
    render();
    $("#printCard").onclick = () => {
      if (!email.reportValidity()) return;
      const address = email.value.trim().toLowerCase();
      const page = document.createElement("article");
      page.className = "paper-kit";
      page.innerHTML = `<header>${brand}<span>PRIVATE &nbsp; / &nbsp; PERSONAL VAULT</span></header>
        <h1>Vault card</h1>
        <p>Keep this original offline. Store your master password elsewhere. Losing this key can permanently lock you out.</p>
        <section class="kit-block"><div><h2>01 &nbsp; Your vault</h2>
        <dl><dt>Vault email</dt><dd>${esc(address)}</dd></dl>
        <p>Secret Key</p><div class="kit-seed">${key}</div></div></section>
        <section class="kit-block"><div><h2>02 &nbsp; Set up a new device</h2>
        <p>Sign in to your workspace. Open Personal vault and choose Secret Key. Scan with a trusted offline reader and paste the full text, or enter your email and key manually. Enter your master password separately.</p></div>
        <div class="kit-scan">${kitQR(key + "|" + encodeURIComponent(address), "Vault setup")}<b>Email + Secret Key</b></div></section>
        <section class="kit-block"><div><h2>03 &nbsp; Check your backup</h2>
        <p>Lock the vault and test a fresh sign-in before putting this card away. Store the authenticator backup and master password separately. This card cannot restore deleted items or a lost server.</p></div></section>
        <div class="write-in">Workspace sign-in address</div>
        <div class="write-in">Date you verified a fresh sign-in</div>
        <footer>Prepared ${new Date().toISOString().slice(0, 10)} &nbsp; · &nbsp; Only valid after successful vault creation.</footer>`;
      document.body.append(page);
      document.body.classList.add("printing-kit");
      // The sandbox cannot print directly. Ask the parent to print the
      // isolated frame. Neither the key nor the address crosses origins.
      const clear = () => {
        page.remove();
        document.body.classList.remove("printing-kit");
        window.removeEventListener("afterprint", clear);
        clearTimeout(timeout);
      };
      const timeout = setTimeout(clear, 30000);
      window.addEventListener("afterprint", clear);
      window.parent.postMessage("nk:print-card", setupOrigin || "*");
    };
  };
  toggle.onchange = () => {
    email.oninput = null;
    section.replaceChildren();
    section.hidden = !toggle.checked;
    if (toggle.checked) refresh();
  };
}

function addKeyInput(form) {
  const box = document.createElement("details");
  box.className = "key-entry";
  box.innerHTML = `<summary>Secret Key / device setup</summary>
    <p>Only for vaults created with a Secret Key. Type the key or paste the full text from your vault card’s QR code.</p>
    <label class="fieldlabel" for="vaultKey">Secret Key</label>
    <input id="vaultKey" type="password" autocomplete="off" spellcheck="false" placeholder="NK1-…">`;
  form.querySelector(".error").before(box);
  const field = box.querySelector("input");
  field.oninput = () => {
    const parts = field.value.trim().split("|");
    if (parts.length !== 2 || !parseKey(parts[0])) return;
    try {
      const email = decodeURIComponent(parts[1]);
      if (!email || email.length > 160 || /[\s|]/.test(email)) return;
      form.elements.email.value = email;
      field.value = parseKey(parts[0]);
    } catch { /* Leave invalid text in place for validation. */ }
  };
  box.ontoggle = () => { if (!box.open) field.value = ""; };
}
