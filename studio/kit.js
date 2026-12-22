"use strict";
// Render a separate print-only document. Never clone the enrollment form.
function emergencyKit(name, hardware) {
  const page = document.createElement("article");
  page.className = "paper-kit";
  const line = (label) => `<div class="write-in">${label}</div>`;
  page.innerHTML = `<header>${brand}<span>PRIVATE &nbsp; / &nbsp; STORE OFFLINE</span></header>
   <h1>Emergency kit</h1><p>Keep this page in a safe place. Use a pen to complete the blank fields.</p>
   <h2>01 &nbsp; Workspace</h2>
   <dl><dt>Sign-in address</dt><dd>${esc(location.origin)}</dd><dt>Account</dt><dd>${esc(name)}</dd><dt>Verification</dt><dd>${hardware ? "Security key" : "Authenticator app"}</dd></dl>
   ${line("Where to find your workspace password")}
   <h2>02 &nbsp; Second factor</h2>
   ${
     hardware
       ? `<p>Use your current recovery code with your password to replace a lost key, or with a registered key to reset your password. A new code invalidates the old one.</p>${line("Current single-use recovery code or storage location")}${line("Spare security key location")}`
       : `<p>To restore your authenticator, manually enter the original setup key into a trusted authenticator app. You still need your workspace password. A six-digit code expires and cannot restore access.</p>${line("Authenticator setup key or secure backup location")}${line("Backup device or authenticator name")}`
   }
   <h2>03 &nbsp; Personal vault</h2>
   <p>Your vault uses a separate master password. Workspace recovery cannot decrypt it.</p>
   ${line("Vault email")}${line("Where to find your vault master password")}
   <footer>Prepared ${new Date().toISOString().slice(0, 10)} &nbsp; / &nbsp; Replace after account or MFA changes. Store passwords separately.</footer>`;
  document.body.append(page);
  document.body.classList.add("printing-kit");
  try {
    window.print();
  } finally {
    document.body.classList.remove("printing-kit");
    page.remove();
  }
}

// Keep the unlocked document in place. Only a fixed status crosses origins.
async function showKit(frame) {
  const panel = document.createElement("section");
  panel.className = "login kit-stage";
  panel.innerHTML = `<div class="loginbox onboarding">${setupHeader(4)}
    <h1>Save your Emergency Kit</h1>
    <p class="setup-intro">Your vault is ready. Save a copy of your sign-in details somewhere safe, away from this device.</p>
    <div class="kit-summary"><strong>NostosKey Emergency Kit</strong><br>
    Workspace address, account name and verification method<br>
    <span class="muted">Write in your vault email and backup locations by hand. Passwords and keys are left blank.</span></div>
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
