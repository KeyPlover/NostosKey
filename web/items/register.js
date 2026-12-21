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
    <p class="error" role="alert"></p>
    <button class="primary">Create encrypted vault</button>
    <button class="border" type="button" id="existing">I already have a vault</button>
  </form></div>`;
  $("#existing").onclick = () => {
    if (!busy) lock();
  };
}
