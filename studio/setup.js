"use strict";
function setupHeader(step) {
  return `<div class="setup-heading">${brand}<span>Step ${step} of 4</span></div>
    <div class="setup-progress" role="progressbar" aria-label="Workspace setup" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${step}"></div>`;
}

function setupField(name, label, type, hint = "", max = 128) {
  return `<div class="setup-field"><label for="${name}">${label}</label>
 <input id="${name}" name="${name}" type="${type}" required maxlength="${max}" autocapitalize="none" spellcheck="false" autocomplete="off" aria-describedby="${name}-hint ${name}-error">
 <div class="setup-hint" id="${name}-hint">${hint}</div><div role="alert" class="field-error" id="${name}-error"></div></div>`;
}

function validateAccount(form, field) {
  const control = form.elements.namedItem(field);
  const value = control.value;
  let error = "";
  if (field === "name") {
    const name = value.trim();
    if (!/^[A-Za-z]/.test(name))
      error = "Start your account name with a letter.";
    else if (!/^[A-Za-z0-9_]+$/.test(name))
      error = "Use letters A–Z, numbers and underscores only.";
    else if (name.length < 2 || name.length > 24)
      error = "Use 2 to 24 characters for your account name.";
    else if (["bootstrap", "unknown"].includes(name.toLowerCase()))
      error = "This account name is reserved. Choose another.";
  } else if (field === "password" && value.length < 16)
    error = "Use at least 16 characters for your password.";
  else if (field === "confirm" && value !== form.elements.password.value)
    error = "The passwords don’t match. Re-enter your password.";
  else if (field === "invite" && !value.trim())
    error = "Enter your invitation code.";
  control.setAttribute("aria-invalid", String(!!error));
  form.querySelector("#" + field + "-error").textContent = error;
  return !error;
}
window.studio = {
  authorize() {
    const origin = "http://127.0.0.1:18778";
    return new Promise((resolve, reject) => {
      const popup = window.open(
        origin + "/",
        "_blank",
        "popup,width=430,height=230",
      );
      if (!popup)
        return reject(
          Error("Allow the setup window for this site and try again."),
        );
      function finish(grant) {
        window.removeEventListener("message", receive);
        clearTimeout(timeout);
        popup.close();
        if (typeof grant === "string" && /^[A-Za-z0-9_-]{43}$/.test(grant))
          resolve(grant);
        else
          reject(
            Error(
              "Verification failed. Use the browser on the computer that installed NostosKey, then try again.",
            ),
          );
      }
      function receive(event) {
        if (event.origin !== origin || event.source !== popup) return;
        if (event.data === "ready") popup.postMessage("authorize", origin);
        else finish(event.data?.grant);
      }
      const timeout = setTimeout(() => finish(null), 15000);
      window.addEventListener("message", receive);
    });
  },
  async start() {
    document.title = "Opening workspace · NostosKey";
    root.innerHTML = `<div class="login"><div class="loginbox welcome-check">
      ${brand}<div role="status"><h1>Opening your workspace…</h1></div>
    </div></div>`;
    const panel = $(".welcome-check");
    let first;
    try {
      const result = await api("welcome", {}, AbortSignal.timeout(12000));
      if (typeof result.first !== "boolean") throw Error("Invalid setup status");
      first = result.first;
    } catch {
      if (!panel.isConnected) return;
      document.title = "Connection problem · NostosKey";
      panel.innerHTML = `${brand}<h1>Can’t open your workspace</h1>
        <p class="muted" role="alert">Check your connection to the workspace network and try again.</p>
        <button class="primary" type="button">Try again</button>`;
      panel.querySelector("button").onclick = () => this.start();
      return;
    }
    if (!panel.isConnected) return;
    if (first) return this.join(true);
    document.title = "Sign in · NostosKey";
    renderLogin();
    $("#login .muted").outerHTML =
      `<button id="passkey-login" class="border" type="button">${icon("key", 19)} Sign in with a passkey</button><details class="pk-help"><summary>How do I set up a passkey?</summary>Sign in with your password and second factor. Open <strong>Sessions → Add passkey</strong> and follow the prompts on your device.</details><div class="pk-divider">or use your password</div>`;
    const login = $("#login"),
      pk = $("#passkey-login");
    pk.onclick = async () => {
      if (login.querySelector(".primary").disabled) return;
      const fields = [...login.elements].filter((el) => !el.disabled);
      fields.forEach((el) => (el.disabled = true));
      const error = login.querySelector(".error");
      error.textContent = "";
      try {
        await this.passkey("login", {});
        if (login.isConnected) await change("state");
      } catch (err) {
        error.textContent = err.message;
      } finally {
        fields.forEach((el) => (el.disabled = false));
      }
    };
    const el = document.createElement("button");
    el.type = "button";
    el.className = "border";
    el.textContent = "Join with an invitation";
    el.onclick = () => this.join(false);
    $("#login .primary").after(el);
  },
  async passkey(action, fields) {
    if (
      action !== "remove" &&
      (!window.PublicKeyCredential?.parseRequestOptionsFromJSON ||
        !PublicKeyCredential.parseCreationOptionsFromJSON ||
        !PublicKeyCredential.prototype.toJSON)
    )
      throw Error(
        "This browser does not support passkey sign-in. Use your password and second factor.",
      );
    const run = epoch;
    let result = await api("passkey-" + action, fields);
    while (result.ticket) {
      const { ticket, stage, publicKey } = result;
      if (stage === "confirm")
        modal.querySelector(".muted").textContent =
          "Verify your new passkey once more to finish.";
      let credential;
      try {
        credential =
          stage === "register"
            ? await navigator.credentials.create({
                publicKey:
                  PublicKeyCredential.parseCreationOptionsFromJSON(publicKey),
              })
            : await navigator.credentials.get({
                publicKey:
                  PublicKeyCredential.parseRequestOptionsFromJSON(publicKey),
              });
      } catch {
        throw Error(
          action === "login"
            ? "Passkey unavailable or cancelled. Sign in with your password to add one in Sessions."
            : "Passkey setup was cancelled or unavailable. Try again.",
        );
      }
      if (run !== epoch || (action === "add" && !modal.open))
        throw Error("Session changed");
      result = await api("passkey-finish", {
        ticket,
        credential: credential.toJSON(),
      });
    }
  },
  guide(replay = false) {
    if (!data || (!replay && !data.showGuide) || data.setup || data.passkeys?.length || modal.open)
      return;
    modal.innerHTML = `<section class="pk-tour" aria-labelledby="tour-title">
      <div class="tour-art">${icon("key", 32)}</div>
      <h2 id="tour-title">Sign in faster with a passkey</h2>
      <p>Use your fingerprint, face or device PIN next time you sign in to NostosKey.</p>
      <ol>
        <li><b>Give your passkey a name</b><span>Choose a name like “My laptop” and confirm your workspace password.</span></li>
        <li><b>Follow the two device prompts</b><span>Save your passkey, then verify it once to finish.</span></li>
        <li><b>Choose “Sign in with a passkey”</b><span>Your personal vault still uses its own master password.</span></li>
      </ol>
      <p class="tour-path">In the workspace, go to <strong>Sessions → Add passkey</strong>.</p>
      ${replay ? "" : '<label><input id="hide-guide" type="checkbox" autocomplete="off">Don’t show this again</label>'}
      <p role="alert" class="error"></p>
      <div class="tour-actions"><button type="button" class="border" id="guide-later">${replay ? "Close" : "Not now"}</button><button type="button" class="primary" id="guide-start">Set up passkey ${icon("back", 16)}</button></div>
    </section>`;
    const tour = modal.querySelector(".pk-tour");
    const dismiss = async (start) => {
      if (tour.inert) return;
      tour.inert = true;
      try {
        if (!replay) await api("dismiss-guide", { hide: $("#hide-guide").checked });
        if (!tour.isConnected) return;
        if (!replay) data.showGuide = false;
        modal.close();
        if (start) this.managePasskey("pkAdd");
      } catch {
        tour.inert = false;
        tour.querySelector(".error").textContent =
          "Couldn’t save your choice. Try again.";
        // Making the tutorial inert drops focus during the request.
        if (modal.open && tour.isConnected)
          tour.querySelector(start ? "#guide-start" : "#guide-later").focus();
      }
    };
    $("#guide-start").onclick = () => dismiss(true);
    $("#guide-later").onclick = () => dismiss(false);
    const cancel = (e) => {
      if (!tour.isConnected) return;
      e.preventDefault();
      dismiss(false);
    };
    modal.addEventListener("cancel", cancel);
    modal.setAttribute("aria-labelledby", "tour-title");
    modal.addEventListener(
      "close",
      () => {
        modal.removeEventListener("cancel", cancel);
        modal.removeAttribute("aria-labelledby");
      },
      { once: true },
    );
    modal.showModal();
  },
  passkeyRows(row) {
    const active = data.sessions.find(s => s.id === data.sid)?.key_slot;
    const passwordRequired = active?.startsWith("pk-");
    return (
      '<p class="eyebrow">Passkeys</p><div class="card">' +
      row(
        "Passwordless sign-in",
        passwordRequired
          ? "To add or remove a passkey, sign out and sign back in with your password and second factor."
          : "Use your device to sign in to this workspace. Your personal vault stays locked.",
        passwordRequired ? "" : actionButton("pkAdd", "Add passkey", "primary"),
      ) +
      (!passwordRequired && !data.passkeys?.length
        ? row("Passkey setup guide", "Review the steps before enrolling a device.",
            actionButton("pkGuide", "View guide"))
        : "") +
      (data.passkeys || [])
        .map((k) =>
          row(
            k.label,
            (active === k.id ? "Used in this browser · " : "") + "Added " + time(k.created),
            passwordRequired ? "" : actionButton("pkRemove:" + k.id, "Remove", "border danger"),
          ),
        )
        .join("") +
      "</div>"
    );
  },
  managePasskey(action, target) {
    const add = action === "pkAdd",
      title = add ? "Add passkey" : "Remove passkey";
    const key = data.passkeys?.find((k) => k.id === target);
    modal.innerHTML = `<form autocomplete="off"><div class="between"><h2>${title}</h2><button class="icon" type="button" aria-label="Close" data-a="close">${icon("close")}</button></div>
    <p class="muted">${add ? "Choose a name you’ll recognize. Your device will ask you to verify twice." : "Removing " + esc(key.label) + " signs out its sessions. Delete the saved passkey on your device separately."} For security, start within five minutes of signing in with your password and second factor.</p>
    ${add ? input("label", "Passkey name", "", 48) : ""}${input("password", "Workspace password", "", 128, "password")}
    <p class="error" role="alert"></p><button class="primary">${title}</button></form>`;
    const form = modal.querySelector("form");
    if (add) {
      form.elements.label.required = true;
      form.elements.label.placeholder = "My laptop";
    }
    this.submit(form, async (fields) => {
      form.elements.password.value = "";
      await this.passkey(add ? "add" : "remove", { ...fields, target });
      modal.close();
      if (!$("#personal")) await change("state");
      toast(add ? "Passkey added" : "Passkey removed");
    });
    modal.showModal();
  },
  join(first) {
    document.title = first ? "Set up NostosKey" : "Join NostosKey";
    root.innerHTML = `<div class="login"><form class="loginbox onboarding" autocomplete="off" novalidate>
    ${setupHeader(1)}
    <h1>${first ? "Create your owner account" : "Join the workspace"}</h1>
    <p class="setup-intro">${first ? "Choose a name and password for this test workspace." : "Use your invitation to set up a test account."}</p>
    ${first ? "" : setupField("invite", "Invitation code", "password", "", 64)}
    ${setupField("name", "Account name", "text", "Start with a letter. Use 2–24 letters, numbers or underscores.", 24)}
    ${setupField("password", "Workspace password", "password", "At least 16 characters. Use a unique test password.")}
    ${setupField("confirm", "Confirm password", "password")}
    <p class="error" role="alert"></p>
    <button class="primary">Set up authenticator ${icon("back", 16)}</button>
    ${first ? '<p class="verify-note">A brief pop-up will verify this computer.</p>' : '<button type="button" class="border">Back to sign in</button>'}</form></div>`;
    const form = $("form");
    if (!first) form.querySelector(".border").onclick = () => location.reload();
    for (const field of form.querySelectorAll("input")) {
      field.onblur = () => {
        if (field.value) validateAccount(form, field.name);
      };
      field.oninput = () => {
        form.querySelector(".error").textContent = "";
        if (field.getAttribute("aria-invalid") === "true")
          validateAccount(form, field.name);
        if (field.name === "password" && form.elements.confirm.value)
          validateAccount(form, "confirm");
      };
    }
    this.submit(form, async (fields) => {
      const bad = Object.keys(fields).find(
        (field) => !validateAccount(form, field),
      );
      if (bad) {
        form.elements.namedItem(bad).focus();
        return;
      }
      delete fields.confirm;
      fields.name = fields.name.trim().toLowerCase();
      if (first) fields.invite = await this.authorize();
      const { secret, ticket, qr } = await api("prepare", fields);
      delete fields.password;
      delete fields.invite;
      root.innerHTML = `<div class="login"><form class="loginbox onboarding" autocomplete="off">${setupHeader(2)}<h1>Connect an authenticator</h1>
    <p class="muted">Scan this code in your test authenticator. Save the entry and verify within 10 minutes.</p>
    <img width="196" height="196" alt="Authenticator QR code" src="${qr}">
    <details><summary>Enter a setup key manually</summary><code id="recovery">${esc(secret)}</code></details>
    ${backupChoice()}
    <label class="fieldlabel" for="code">Six-digit code</label><input id="code" name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" spellcheck="false" title="Enter six digits">
    <p class="error" role="alert"></p><button class="primary">Verify and create vault</button></form></div>`;
      prepareAuthenticatorCode($("#code"));
      $("#printBackup").onclick = () => emergencyKit(fields.name, false, $("#includeSeed").checked ? secret : "");
      this.submit($("form"), async ({ code }) => {
        const field = $("#code");
        field.readOnly = true;
        try {
          await api("finish", { ticket, code });
        } catch (error) {
          field.readOnly = false;
          field.value = "";
          if (field.isConnected) field.focus();
          throw error;
        }
        history.replaceState(null, "", "/");
        location.reload();
      });
    });
  },
  submit(form, callback) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const button = form.querySelector(".primary");
      if (button.disabled) return;
      button.disabled = true;
      try {
        await callback(Object.fromEntries(new FormData(form)));
      } catch (err) {
        if (
          form.classList.contains("onboarding") &&
          form.elements.name &&
          err.message === "Account name already in use."
        ) {
          form.elements.name.setAttribute("aria-invalid", "true");
          form.querySelector("#name-error").textContent = err.message;
          form.elements.name.focus();
        } else form.querySelector(".error").textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
  },
  form(action) {
    const creating = action === "create";
    modal.innerHTML = `<form autocomplete="off"><div class="between"><h2>${creating ? "Create project" : "Invite a member"}</h2><button class="icon" data-a="close" type="button" aria-label="Close">${icon("close")}</button></div>
  ${creating ? input("title", "Project name", "", 60) + input("LABEL", "Preview label", "", 100) + input("SUFFIX", "Preview suffix", "", 100) : '<label class="fieldlabel" for="method">Role</label><select name="role" id="method"><option value="editors">Editor</option><option value="reviewers">Reviewer</option><option value="auditors">Auditor</option><option value="operators">Operator</option><option value="admins">Administrator</option></select>'}
  <p class="error" role="alert"></p><button class="primary">${creating ? "Create draft" : "Create invitation"}</button></form>`;
    modal.showModal();
    this.submit(modal.querySelector("form"), async (fields) => {
      const result = await api(action, fields);
      if (creating) {
        modal.close();
        await change("state");
        return;
      }
      modal.innerHTML = `<h2>One-time invitation</h2><p>Use this code within 30 minutes. Open a separate browser profile and choose Join with an invitation.</p><code id="recovery">${esc(result.invite)}</code><button class="border" data-a="close">Done</button>`;
    });
  },
};
