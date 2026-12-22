"use strict";
// Only the unconfirmed enrollment flow can supply a seed. A later print
// from Sessions cannot retrieve it. Never clone the live account form.
function emergencyKit(name, hardware, seed = "") {
  const page = document.createElement("article");
  page.className = "paper-kit";
  const line = label => `<div class="write-in">${label}</div>`;
  const backup = seed && !hardware;
  const otp = `otpauth://totp/NostosKey:${encodeURIComponent(name)}?secret=${seed}&issuer=NostosKey`;
  page.innerHTML = `<header>${brand}<span>PRIVATE &nbsp; / &nbsp; WORKSPACE</span></header>
    <h1>Emergency Kit</h1>
    <p class="kit-lead">${backup ? "Anyone with this sheet can generate your sign-in codes. Store it separately from your passwords." : "Keep this sheet offline. Your passwords and any vault Secret Key are stored separately."}</p>
    <section class="kit-block">
      <div><h2>01 &nbsp; Sign in on a new device</h2>
      <dl><dt>Address</dt><dd>${esc(location.origin)}</dd><dt>Account</dt><dd>${esc(name)}</dd><dt>Verification</dt><dd>${hardware ? "Security key" : "Authenticator app"}</dd></dl></div>
      <div class="kit-scan">${kitQR(location.origin + "/", "Workspace address")}<b>Open sign-in page</b></div>
    </section>
    ${line("Workspace password location")}
    <section class="kit-block">
      <div><h2>02 &nbsp; ${hardware ? "Replace a security key" : "Restore your authenticator"}</h2>
      ${hardware ? "<p>Use your recovery code and password to replace a lost key. A registered key and the code can reset your workspace password. Replace this sheet after rotating codes.</p>" :
        backup ? `<p>After confirming setup, scan this code in your new authenticator or enter the setup key below. Choose time-based codes. Use the current six digits with your workspace password.</p>
        <div class="kit-seed">${esc(seed.match(/.{1,4}/g).join(" "))}</div>`
        : "<p>This copy has no setup key. Use your saved authenticator backup. If you still have access, go to Sessions → Replace authenticator and print the new backup before confirming.</p>"}</div>
      ${backup ? `<div class="kit-scan">${kitQR(otp, "Private authenticator setup")}<b>Authenticator only</b></div>` : ""}
    </section>
    ${hardware ? line("Current single-use recovery code or storage location") + line("Spare security key location") :
      backup ? line("Date you verified this authenticator") : line("Authenticator setup key or secure backup location") + line("Date of last verified backup")}
    <h2>03 &nbsp; Unlock your personal vault</h2>
    <p>Use your separate master password. If you enabled a Secret Key, you also need your vault card. This sheet alone cannot unlock your vault.</p>
    ${line("Vault email")}${line("Vault card and master password locations")}
    <footer>Prepared ${new Date().toISOString().slice(0, 10)} &nbsp; · &nbsp; Replace after account or verification changes.</footer>`;
  document.body.append(page);
  document.body.classList.add("printing-kit");
  try {
    window.print();
  } finally {
    document.body.classList.remove("printing-kit");
    page.remove();
  }
}

function backupChoice() {
  return `<label class="backup-choice"><input type="checkbox" id="includeSeed"> Include my private authenticator key and QR</label>
    <p class="setup-help">This is your only chance to print this key. Anyone with it can generate your codes. Keep the sheet offline and separate from passwords.</p>
    <button class="border kit-button" type="button" id="printBackup">Print Emergency Kit / Save PDF</button>`;
}

function replaceAuthenticator() {
  const name = data.name;
  modal.innerHTML = `<form autocomplete="off" class="factor-change">
    <h2>Replace authenticator</h2>
    <p>Keep the original entry until you verify its replacement. Use a fresh code that you haven’t used to sign in.</p>
    ${input("password", "Workspace password", "", 128, "password")}
    <label class="fieldlabel" for="code">Current six-digit code</label>
    <input required id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" spellcheck="false">
    <p role="alert" class="error"></p>
    <button class="primary">Prepare replacement</button>
    <button type="button" class="border" data-a="close">Cancel</button></form>`;
  const form = modal.querySelector("form");
  prepareAuthenticatorCode(form.elements.code);
  window.studio.submit(form, async fields => {
    form.reset();
    const { ticket, secret, qr } = await api("replace-begin", fields);
    if (!form.isConnected || !modal.open) return;
    form.innerHTML = `<h2>Save your new backup</h2>
      <p>Add a separate entry in your authenticator. Confirm within ten minutes. Confirmation replaces the old key and signs out all sessions.</p>
      <img width="176" height="176" src="${qr}" alt="New authenticator QR">
      <details><summary>Manual setup key</summary><code id="recovery">${esc(secret)}</code></details>
      ${backupChoice()}
      <label class="fieldlabel" for="code">New six-digit code</label>
      <input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" required spellcheck="false">
      <p role="alert" class="error"></p>
      <button class="primary">Replace and sign out</button>
      <button type="button" class="border" data-a="close">Cancel</button>`;
    prepareAuthenticatorCode(form.elements.code);
    form.querySelector("#printBackup").onclick = () => emergencyKit(name, false, $("#includeSeed").checked ? secret : "");
    form.querySelector("#includeSeed").focus();
    window.studio.submit(form, async ({ code }) => {
      form.elements.code.value = "";
      await api("replace-finish", { ticket, code });
      signedOut();
      toast("Authenticator replaced. Wait for the next code to sign in.");
    });
  });
  modal.showModal();
}

// Keep the unlocked document in place. Only a fixed status crosses origins.
async function showKit(frame) {
  const panel = document.createElement("section");
  panel.className = "login kit-stage";
  panel.innerHTML = `<div class="loginbox onboarding">${setupHeader(4)}
    <h1>Save your Emergency Kit</h1>
    <p class="setup-intro">Your vault is ready. Save this workspace reference separately from your passwords.</p>
    <div class="kit-summary"><strong>NostosKey Emergency Kit</strong><br>
    Workspace address, account name and verification method<br>
    <span class="muted">This copy has no private keys. Keep the authenticator backup and vault card you saved earlier. Do not overwrite them.</span></div>
    <button class="primary" id="printKit">Print or save as PDF</button>
    <button class="border" id="continueSetup">${frame ? "Enter my vault" : "Go to workspace"}</button>
    <p class="error" role="alert"></p>
    <p class="verify-note">Print another copy anytime from Sessions. This sheet alone cannot unlock your vault.</p></div>`;
  $(".shell").inert = true;
  root.append(panel);
  const next = $("#continueSetup");
  $("#printKit").onclick = () => emergencyKit(data.name, data.keys.length > 0);
  $("#printKit").focus();
  next.disabled = true;
  const error = panel.querySelector(".error");
  try {
    if (frame) await api("vault-ready");
  } catch {
    error.textContent = "Couldn’t save setup progress. Continue to retry.";
  }
  next.disabled = false;
  const destination = next.textContent;
  next.onclick = async () => {
    error.textContent = "";
    next.disabled = true;
    next.textContent = "Finishing setup…";
    try {
      await api("setup-done");
      if (!panel.isConnected) return;
      data.setup = null;
      panel.remove();
      $(".shell").inert = false;
      if (frame) {
        $(".workspace").classList.remove("setup-flow");
        if (!$(".vault-return"))
          frame.insertAdjacentHTML("beforebegin", vaultReturn());
        frame.focus();
      }
      window.studio.guide();
    } catch {
      if (!panel.isConnected) return;
      next.textContent = destination;
      error.textContent =
        "Couldn’t finish setup. Check your connection and try again.";
      next.disabled = false;
      if (!panel.contains(document.activeElement)) next.focus();
    }
  };
}
