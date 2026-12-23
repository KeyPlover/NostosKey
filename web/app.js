"use strict";
let data,
  view = ["folder", "device", "history", "users"].includes(
    location.hash.slice(1),
  )
    ? location.hash.slice(1)
    : "vault",
  timer,
  epoch = 0;
function toast(message) {
  clearTimeout(timer);
  $("#toast").textContent = message;
  timer = setTimeout(() => ($("#toast").textContent = ""), 2900);
}
async function api(action, body = {}, signal) {
  const run = epoch;
  const response = await fetch("/api/" + action, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, session: data?.sid }),
  });
  const value = await response.json();
  if (run !== epoch) throw Error("Session changed");
  if (response.status === 401 && action !== "welcome") {
    signedOut();
    throw Error("Sign in to continue");
  }
  if (!response.ok) throw Error(value.error || "Request unavailable");
  return value;
}
async function closeVault(next = "vault") {
  const frame = $("#personal");
  if (!frame) return;
  frame.remove();
  if (window.studio && data) {
    try {
      await api("close-vault");
    } catch {
      // Expired sessions already invalidate their grants.
    }
  }
  history.replaceState(null, "", next === "vault" ? "/" : "/#" + next);
  location.reload();
}
function signedOut(showForm = true) {
  if ($("#personal")) return closeVault();
  epoch++;
  data = null;
  view = "vault";
  document.title = "Sign in · NostosKey";
  modal.close();
  modal.innerHTML = "";
  $("#toast").textContent = "";
  if (!showForm) return;
  if (window.studio) return window.studio.start();
  renderLogin();
}
// Some authenticators copy two groups of three digits. Let the pattern
// reject longer values instead of silently truncating a pasted code.
function prepareAuthenticatorCode(field) {
  field.addEventListener("input", () => {
    const groups = /^([0-9]{3})[ \u00a0\u202f]([0-9]{3})$/.exec(field.value);
    if (groups) field.value = groups[1] + groups[2];
  });
}
function renderLogin() {
  root.innerHTML = `<div class="login signin"><div class="signin-panel">
  <div class="homeward">${brand}<p>Find your<br>way <em>back.</em></p>
  <div>Sign in to your workspace first. Your personal vault stays locked until you unlock it separately.</div>
  <svg aria-hidden="true" viewBox="0 0 540 475"><g fill="#83e4d4"><circle cx="92" cy="114" r="3"/><circle cx="318" cy="90" r="2"/><circle cx="234" cy="177" r="3"/><circle cx="486" cy="203" r="3"/><circle cx="147" cy="212" r="2"/><circle cx="179" cy="55" r="2"/></g>
<circle cx="389" cy="276" r="96" fill="#ffab73"/><path fill="#102841" d="M0 316h540v180H0z"/>
<g fill="#fff1d8"><path d="M405 35l8 40 33 9-33 8-8 40-9-40-33-8 33-9Z"/></g>
<path d="M134 291L217 147V282Z" fill="#83e4d4"/><path d="M227 125V282L296 291Z" fill="#ecfbf7"/><path d="M116 300L315 299 288 321H140Z" fill="#ffab73"/>
<g stroke="#83e4d4" fill="none" stroke-width="2"><path d="M-20 354 Q55 312 145 351 T320 346 T560 342" opacity="0.92"/><path d="M-20 367 Q55 325 145 364 T320 359 T560 355" opacity="0.87"/><path d="M-20 380 Q55 338 145 377 T320 372 T560 368" opacity="0.83"/><path d="M-20 393 Q55 351 145 390 T320 385 T560 381" opacity="0.78"/><path d="M-20 406 Q55 364 145 403 T320 398 T560 394" opacity="0.73"/><path d="M-20 419 Q55 377 145 416 T320 411 T560 407" opacity="0.69"/><path d="M-20 432 Q55 390 145 429 T320 424 T560 420" opacity="0.64"/><path d="M-20 445 Q55 403 145 442 T320 437 T560 433" opacity="0.59"/><path d="M-20 458 Q55 416 145 455 T320 450 T560 446" opacity="0.54"/><path d="M-20 471 Q55 429 145 468 T320 463 T560 459" opacity="0.50"/><path d="M-20 484 Q55 442 145 481 T320 476 T560 472" opacity="0.45"/><path d="M-20 497 Q55 455 145 494 T320 489 T560 485" opacity="0.40"/><path d="M-20 510 Q55 468 145 507 T320 502 T560 498" opacity="0.36"/><path d="M-20 523 Q55 481 145 520 T320 515 T560 511" opacity="0.31"/><path d="M-20 536 Q55 494 145 533 T320 528 T560 524" opacity="0.26"/><path d="M-20 549 Q55 507 145 546 T320 541 T560 537" opacity="0.22"/><path d="M-20 562 Q55 520 145 559 T320 554 T560 550" opacity="0.17"/></g></svg></div>
  <form id="login" class="loginbox" autocomplete="off">${brand}<h1>Sign in to your workspace</h1>
  <p class="muted">Use your synthetic workspace credentials.</p>
  ${input("name", "Account", "", 24)}${input("password", "Password", "", 128, "password")}
  <label class="fieldlabel" for="method">Verification method</label>
  <select name="method" id="method"><option value="totp">Authenticator code</option><option value="signin">Security key</option><option value="recover">Replace a lost security key</option><option value="reset">Reset a forgotten password</option></select>
  <div id="factor"></div><p class="error" role="alert"></p><button class="primary">Sign in</button>
  <div class="foot row">${icon("shield", 15)} Isolated lab · Synthetic data only</div></form></div></div>`;
  $("#method").onchange = () => {
    const method = $("#method").value;
    const reset = method === "reset";
    $("#password").disabled = reset;
    $("#password").hidden = reset;
    $('label[for="password"]').hidden = reset;
    $("#factor").innerHTML = reset
      ? '<label class="fieldlabel" for="code">One-time recovery code</label><input id="code" name="code" type="password" maxlength="64" required><label class="fieldlabel" for="newPassword">New password · 16 characters minimum</label><input id="newPassword" name="newPassword" type="password" minlength="16" maxlength="128" required><small>Verify with your registered key. All sessions will end.</small>'
      : method === "totp"
        ? '<label class="fieldlabel" for="code">Authenticator code</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="off" spellcheck="false" title="Enter six digits" required>'
        : method === "recover"
          ? '<label class="fieldlabel" for="code">One-time recovery code</label><input id="code" name="code" type="password" maxlength="64" required><small>Connect a replacement key. This signs out every session and retires ALL previous keys. If you have a spare, sign in with it instead.</small>'
          : '<p class="muted">Connect your security key and follow the browser prompt.</p>';
    if (method === "totp") prepareAuthenticatorCode($("#code"));
    $("#login .primary").textContent = reset
      ? "Reset with security key"
      : method === "recover"
        ? "Register replacement key"
        : "Sign in";
  };
  $("#method").onchange();
}
function input(name, label, value, max, type = "text") {
  return `<label class="fieldlabel" for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" maxlength="${max}" value="${esc(value)}" ${["title", "name", "password"].includes(name) ? "required" : ""}>`;
}
const nav = (key, label, count = "") =>
  `<button data-a="nav:${key}" class="${view === key ? "active" : ""}" ${view === key ? 'aria-current="page"' : ""}>${icon(key)}${label}<span class="count">${count}</span></button>`;
async function openVault(route) {
  const isolated = "credentialless" in HTMLIFrameElement.prototype;
  const v2 = route === "v2" || route === "v2new";
  if (!isolated && (v2 || route === "native2" || !window.studio))
    throw Error("Use Chromium with isolated frame support.");
  const target = window.studio
    ? "https://127.0.0.1:8443/gate#" + (await api("pass")).ticket + "." + route
    : v2
      ? "https://127.0.0.1:8443/#/" + (route === "v2new" ? "register" : "login")
      : "https://127.0.0.1:8443/kp/index.html" +
      (route === "native2" ? "#v2" : route === "login" ? "" : "#new");
  if (new URL(target).origin === location.origin)
    throw Error("The vault needs a separate origin.");
  const creating = window.studio && route === "register";
  $(".shell").classList.add("focused");
  $(".workspace").classList.toggle("setup-flow", !!creating);
  $(".workspace").innerHTML =
    (v2
      ? `<header class="v2-bar"><div class="row">${brand}<span>Vaultwarden · V2</span></div>
        ${data.setup === "vault" ? '<button class="border" data-a="v2Done">Continue to kit</button>' : ""}
        <button class="border" data-a="closeVault">Close vault</button></header>`
      : creating
      ? ""
      : route === "login" || route === "native2"
        ? vaultReturn()
        : `<header><div class="row">${btn("menu", "menu", "Menu", "icon")}${brand}<span class="vaultLabel">Personal vault</span></div><button class="border" data-a="closeVault">${icon("lock")} Close setup</button></header>`) +
    `<iframe id="personal" ${isolated ? "credentialless" : ""} referrerpolicy="no-referrer" title="NostosKey personal vault" allow="clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms" src="${target}"></iframe>`;
  if (creating || (route === "native2" && data.setup === "vault")) {
    const frame = $("#personal");
    const origin = new URL(target).origin;
    if (!data.setup) {
      frame.insertAdjacentHTML("beforebegin", vaultReturn());
    }
    function receive(event) {
      if (
        !frame.isConnected ||
        event.source !== frame.contentWindow ||
        event.origin !== origin ||
        event.data !== "kp:vault-ready"
      )
        return;
      window.removeEventListener("message", receive);
      showKit(frame);
    }
    window.addEventListener("message", receive);
  }
}
// Keep the vault frame sandboxed. The parent only receives a fixed
// print request, never the vault address, Secret Key or QR payload.
window.addEventListener("message", event => {
  const frame = $("#personal");
  if (event.data !== "nk:print-card" || !frame ||
      event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin) return;
  document.body.classList.add("printing-card");
  try { window.print(); }
  finally { document.body.classList.remove("printing-card"); }
});
function vaultReturn() {
  return `<div class="vault-return">${btn("menu", "menu", "Workspace menu")}<button data-a="closeVault" title="Close vault and return to workspace" aria-label="Close vault">${brand}${icon("back", 16)}</button></div>`;
}
// This workspace exposes a single current revision. The badge is advisory.
// Opening Projects refreshes the snapshot before showing any decision controls.
function projectTask() {
  const p = data.project;
  if (!p) return "";
  const can = action => data.permissions.includes(action);
  if (p.status === "draft" && p.author === data.name && can("submit"))
    return "Submit draft";
  if (p.status === "changes requested" && can("edit")) return "Revise";
  if (p.status !== "pending" || p.author === data.name || !can("review") ||
      p.approvals.includes(data.name)) return "";
  if (!p.reviewed.includes(data.name)) return "Review";
  return can("approve") || can("request-changes") ? "Decide" : "";
}
// Subjects also identify roles, policy thresholds and key slots. Only
// enrollment and revocation encode an affected member in this snapshot.
function involvesMember(event, name) {
  return event.actor === name ||
    (event.action === "revoke" && event.subject === name) ||
    (event.action === "enroll" && event.subject?.startsWith(name + "/"));
}
// A shared UTC date keeps event filters consistent across reviewer time zones.
function auditTimestamp(event) {
  const when = new Date(event.utc_seconds * 1000);
  return when.toISOString().slice(0, 19).replace("T", " ") + " UTC";
}
function shell(previousFilters = null) {
  if (!data) return;
  if (
    (view === "history" && !data.audit) ||
    (view === "users" && !data.members)
  )
    view = "vault";
  const sections = {
    vault: "Personal vault",
    folder: "Projects",
    users: "Team",
    history: "Audit log",
    device: "Sessions",
  };
  const section = sections[view];
  document.title = section + " · NostosKey";
  root.innerHTML = `<div class="shell"><aside>
  <div class="between">${brand}${btn("menu", "close", "Close menu", "mobile icon")}</div>
  <div class="profile"><span class="avatar">${esc(cap(data.name[0]))}</span><div><strong>${esc(cap(data.name))}</strong><small>${esc(cap(data.team))}</small></div></div>
  <nav aria-label="Workspace navigation">${nav("vault", "Personal vault")}
  <p class="navlabel">Workspace</p>${nav("folder", "Projects", projectTask())}${data.members ? nav("users", "Team", data.members.length) : ""}${data.audit ? nav("history", "Audit log") : ""}
  <p class="navlabel">Security</p>${nav("device", "Sessions", data.sessions.length)}</nav>
  <button data-a="logout">${icon("lock")}Sign out</button></aside>
  <section class="workspace"><header>${btn("menu", "menu", "Menu", "mobile icon")}
  <div class="row location">${icon(view, 17)}${section}</div>
  <div class="row"><span class="inline muted">${icon("shield", 15)} Isolated workspace</span>${btn("refresh", "refresh", "Refresh")}</div></header>
  <div class="page"><div class="content">${page()}</div></div>
  </section></div>`;
  const filter = $("#filter");
  if (filter) {
    const day = $("#audit-day");
    const outcome = $("#audit-outcome");
    const revision = $("#audit-revision");
    const actor = $("#audit-actor");
    const subject = $("#audit-subject");
    const involving = $("#audit-member");
    if (involving) {
      for (const { member } of data.members)
        involving.append(new Option(cap(member), member));
    }
    const action = $("#audit-action");
    if (revision) {
      const days = new Set(data.audit.map(event => auditTimestamp(event).slice(0, 10)));
      for (const date of [...days].sort().reverse()) day.append(new Option(date, date));
      const actors = new Set(data.audit.map(event => event.actor));
      const subjects = new Set(data.audit.map(event => event.subject).filter(Boolean));
      for (const target of [...subjects].sort())
        subject.append(new Option(target, ":" + target));
      const actions = new Set(data.audit.map(event => event.action));
      for (const name of [...actors].sort()) actor.append(new Option(cap(name), name));
      for (const key of [...actions].sort()) action.append(new Option(key, key));
      const numbers = new Set(data.audit.map(event => event.revision).filter(Number.isInteger));
      if (data.project) numbers.add(data.project.revision);
      for (const number of [...numbers].sort((a, b) => b - a))
        revision.append(new Option("Revision " + number, String(number)));
    }
    const role = $("#member-role");
    const access = $("#member-access");
    if (role) {
      const teams = new Set(data.members.map(member => member.team));
      for (const team of [...teams].sort())
        role.append(new Option(cap(team), team));
    }
    const reset = $("#reset-filters");
    const controls = [filter, revision, day, outcome, actor, subject, involving, action, role, access].filter(Boolean);
    if (previousFilters) {
      for (const control of controls) {
        const old = previousFilters.querySelector("#" + control.id);
        if (!old?.value) continue;
        control.value = old.value;
        // An older revision can disappear from the refreshed snapshot.
        // Keep the exact filter rather than silently showing unrelated rows.
        if (control.selectedIndex === -1) {
          control.append(new Option(old.selectedOptions[0].text, old.value));
          control.value = old.value;
        }
      }
    }
    // Build the search text once per snapshot. Audit rows are newest first.
    const rows = Array.from(document.querySelectorAll(".page .data"), (row, index) => ({
      row,
      member: role && data.members[index],
      date: day && auditTimestamp(data.audit[data.audit.length - 1 - index]).slice(0, 10),
      event: actor && data.audit[data.audit.length - 1 - index],
      text: [...row.querySelectorAll("strong, small, span, button")]
        .map(node => node.textContent).join(" ").toLowerCase(),
    }));
    // Change reading order without re-pairing the rows and their events.
    // Order is a view preference, independent of Clear filters.
    const order = $("#audit-order");
    if (order) {
      const events = $("#audit-events");
      const newest = rows.map(({ row }) => row);
      order.onchange = () => {
        events.replaceChildren(...(order.value === "oldest" ? [...newest].reverse() : newest));
      };
      if (previousFilters?.querySelector("#audit-order")?.value === "oldest") {
        order.value = "oldest";
        order.onchange();
      }
    }
    const update = () => {
      const terms = filter.value.trim().toLowerCase().split(/\s+/);
      let matches = 0;
      for (const { row, member, event, text, date } of rows) {
        row.hidden = !terms.every(term => text.includes(term)) ||
          Boolean(role?.value && member.team !== role.value) ||
          Boolean(access?.value && memberAccess(member) !== access.value) ||
          Boolean(involving?.value && !involvesMember(event, involving.value)) ||
          Boolean(day?.value && day.value !== date) ||
          Boolean(actor?.value && event.actor !== actor.value) ||
          Boolean(subject?.value && (event.subject ? ":" + event.subject : "none") !== subject.value) ||
          Boolean(action?.value && event.action !== action.value) ||
          Boolean(revision?.value && row.dataset.revision !== revision.value) ||
          Boolean(outcome?.value && row.dataset.outcome !== outcome.value);
        if (!row.hidden) matches++;
      }
      reset.disabled = !controls.some(control => control.value);
      $("#filter-count").textContent = matches
        ? matches + " of " + rows.length + (outcome ? " events" : " members")
        : "No matches found";
    };
    filter.oninput = update;
    for (const control of controls.slice(1)) control.onchange = update;
    reset.onclick = () => {
      for (const control of controls) control.value = "";
      update();
      filter.focus();
    };
    update();
  }
}
const actionButton = (action, label, cls = "border") =>
  `<button class="${cls}" data-a="${action}">${label}</button>`;
function revisionChanges(p) {
  if (!p.previousFields || !p.fields) return "";
  const keys = new Set([...Object.keys(p.previousFields), ...Object.keys(p.fields)]);
  const changed = [...keys].filter(k => p.previousFields[k] !== p.fields[k]);
  const change = key => !Object.hasOwn(p.previousFields, key) ? "Added"
    : !Object.hasOwn(p.fields, key) ? "Removed" : "Changed";
  const show = value => value === undefined ? "Not set" : esc(JSON.stringify(value));
  return `<details class="card revision-changes" open>
    <summary>Changes since revision ${p.revision - 1} (${changed.length})</summary>
    ${changed.map(k => `<div class="data"><div><strong>${esc(k)}</strong><small>${change(k)}</small></div>
      <div><small>Before</small><code>${show(p.previousFields[k])}</code>
      <small>Now</small><code>${show(p.fields[k])}</code></div></div>`).join("")}
  </details>`;
}
const voteChoices = new Map([
  ["approve", "Approve"],
  ["request-changes", "Request changes"],
  ["withdraw", "Withdraw vote"],
]);
function voteImpact(project, action) {
  if (action === "request-changes")
    return "Review stops until an editor saves a new revision.";
  const withdrawing = action === "withdraw";
  const votes = project.approvals.length + (withdrawing ? -1 : 1);
  const total = `After confirmation, ${votes} of ${project.required} approvals will count.`;
  if (withdrawing)
    return total + " Your review is also removed. To vote again, mark the revision reviewed when it’s open.";
  return total + (votes >= project.required
    ? " This meets the approval requirement without deploying changes."
    : " One more independent approval will be needed.");
}
function memberAccess(member) {
  return member.revoked ? "revoked" : member.expired ? "expired" : "current";
}
function reviewerCapacity(project, required) {
  const count = project.eligibleReviewers;
  if (!Number.isInteger(count)) return "";
  const missing = required - count;
  return `<p class="${missing > 0 ? "danger" : "muted"}">${count} active independent reviewer${count === 1 ? "" : "s"} at last refresh.${
    missing > 0 ? " Approval needs " + missing + " more. Ask an owner to invite reviewers from Team." : ""
  }</p>`;
}
function votePreview(project) {
  if (!project.fields || !data.permissions.includes("checkout")) return "";
  const diff = revisionChanges(project);
  const context = Object.entries(project.fields).filter(([key, value]) =>
    !diff || project.previousFields[key] === value);
  const fields = context.length ? `<details class="card revision-changes preview-context" ${diff ? "" : "open"}>
    <summary>${diff ? "Unchanged" : "Current"} preview fields (${context.length})</summary>
    ${context.map(([name, value]) =>
      `<div class="data"><strong>${esc(name)}</strong><code>${esc(JSON.stringify(value))}</code></div>`
    ).join("")}
  </details>` : "";
  return `${diff}${fields}<h3 class="eyebrow">Resolved message</h3>
    <pre class="card output">${esc(project.message)}</pre>`;
}
function confirmReviewAction(action) {
  const project = data.project;
  const policy = action === "policy";
  const required = 3 - project.required;
  const label = policy ? "Require " + required + (required === 1 ? " approval" : " approvals")
    : voteChoices.get(action);
  const consequence = policy
    ? "Changing the policy clears all reviews and votes on this revision. The new requirement also applies to future revisions."
    : voteImpact(project, action);
  const environment = project.environment === "dev" ? "Development" : cap(project.environment);
  modal.innerHTML = `<section class="vote-review">
    <h2 id="vote-title">${label} for revision ${esc(String(project.revision))}?</h2>
    <p>${esc(project.title || "Demo")} · ${esc(environment)} · By ${esc(cap(project.author))}</p>
    <p>${project.approvals.length} of ${project.required} approvals recorded. ${consequence}</p>
    ${policy && project.reviewed.length ? `<p>Reviews will be cleared for ${esc(project.reviewed.map(cap).join(", "))}</p>` : ""}
    ${project.approvals.length ? `<p>Approved by ${esc(project.approvals.map(cap).join(", "))}</p>` : ""}
    ${policy ? reviewerCapacity(project, required) : votePreview(project)}
    <div class="row wrap"><button class="border" data-a="close">Cancel</button>
    <button class="primary" id="cast-vote">${label}</button></div></section>`;
  modal.setAttribute("aria-labelledby", "vote-title");
  modal.addEventListener("close", () => modal.removeAttribute("aria-labelledby"), { once: true });
  modal.showModal();
  modal.querySelector('[data-a="close"]').focus();
  $("#cast-vote").onclick = async event => {
    event.currentTarget.disabled = true;
    modal.close();
    if (data?.project !== project) return toast("Project changed. Review it again.");
    try {
      const payload = { revision: project.revision };
      if (policy) Object.assign(payload, { required, reviewVersion: project.reviewVersion });
      else payload.expectedVote = { required: project.required, approvals: project.approvals };
      await change(action, payload);
    } catch (error) {
      const hint = $(".review-hint");
      if (hint && data?.project === project && error.message.startsWith("Approval status changed.")) {
        const refresh = document.createElement("button");
        refresh.dataset.a = "refresh";
        refresh.className = "border";
        refresh.textContent = "Refresh revision";
        hint.replaceChildren(error.message + " ", refresh);
        for (const control of document.querySelectorAll(".project-heading button"))
          if (voteChoices.has(control.dataset.a)) control.disabled = true;
        refresh.focus();
        return;
      }
      toast(error.message);
    }
  };
}
function reviewHint(p) {
  const author = p.author === data.name;
  if (p.status === "draft") return author
    ? "Check the preview, then submit it for independent review."
    : "Waiting for the author to submit this revision.";
  if (p.status === "changes requested") return "An editor must save a new revision before review can resume.";
  if (p.status === "approved") return "The required reviewers have approved this revision. Approval does not deploy changes.";
  if (p.status !== "pending") return "Review is paused while the author is inactive.";
  if (author) return "Another team member with the reviewer role must review your changes. You cannot approve your own revision.";
  if (p.approvals.includes(data.name)) return "Your vote is recorded. Waiting for another independent approval.";
  if (!data.permissions.includes("review")) return "Waiting for an independent reviewer.";
  return p.reviewed.includes(data.name)
    ? "You marked this revision as reviewed. Approve it or request changes."
    : "Check the changes and resolved message, then mark the revision as reviewed. This does not cast a vote.";
}
function sessionMethod(session) {
  const slot = session.key_slot;
  if (!slot) return "Password and authenticator";
  if (slot.startsWith("pk-")) {
    const key = data.passkeys?.find(k => k.id === slot);
    return key ? "Passkey · " + key.label : "Passkey";
  }
  return "Password and security key · " + slot.slice(-6);
}
function v2Options() {
  return `<section class="v2-choice"><h2>${icon("shield")} V2 encryption</h2>
    <p class="muted">Edit V2 logins and secure notes in NostosKey with Vault Health. Use Vaultwarden for registration and other item types.</p>
    ${"credentialless" in HTMLIFrameElement.prototype
      ? '<div class="row wrap"><button class="border" data-a="native2">Open V2 vault</button><button class="border" data-a="v2">Vaultwarden web</button><button class="border" data-a="v2new">Create V2 vault</button></div>'
      : '<p>For V2, use Chromium with isolated frame support.</p>'}
    </section>`;
}
function page() {
  if (view === "vault")
    return `<div class="card unlock"><span class="mark big key">${icon("key")}</span><p class="eyebrow">Personal · Encrypted</p><h1>Your personal vault</h1><p class="muted">Use the NostosKey editor for your existing V1 vault, including accounts with a Secret Key.</p><div class="row wrap"><button class="primary" data-a="openVault">Open vault ${icon("key", 16)}</button><button class="border" data-a="registerVault">Create personal vault</button></div>${v2Options()}<p class="foot">Closing the vault ends this view. Vault activity won’t extend the five-minute workspace timer.</p></div>`;
  const p = data.project,
    can = (a) => data.permissions.includes(a);
  const heading = (h, t) => `<h1>${h}</h1><p class="muted">${t}</p>`;
  const filter = (label) =>
    `<label class="search">${icon("search", 16)}<input id="filter" type="search" autocomplete="off" placeholder="${label}" aria-label="${label}"></label><p id="filter-count" role="status"></p>`;
  const row = (head, desc, tail, outcome = "", revision = null) =>
    `<div class="data between"${outcome ? ` data-outcome="${esc(outcome)}" data-revision="${Number.isInteger(revision) ? revision : "none"}"` : ""}><div><strong>${esc(head)}</strong><small>${esc(desc)}</small></div>${tail}</div>`;
  if (view === "device")
    return (
      heading(
        "Sessions",
        "Your signed-in browsers. Sessions expire after 5 minutes idle or 30 minutes total.",
      ) +
      '<div class="card">' +
      data.sessions
        .map((s) =>
          row(
            s.id === data.sid ? "This browser" : "Browser · " + s.id.slice(-5),
            sessionMethod(s) + " · Started " + time(s.started) + " · Last active " + time(s.seen),
            actionButton("end:" + s.id, "Sign out", "border danger"),
          ),
        )
        .join("") +
      "</div>" +
      (window.studio?.passkeyRows(row) || "") +
      (window.studio && !data.keys.length ? '<div class="card">' +
        row("Authenticator backup", "Create a replacement and print its setup key while you still have access.",
          actionButton("replaceAuthenticator", "Replace authenticator")) + "</div>" : "") +
      '<p class="eyebrow">Account security</p><div class="card">' +
      row(
        data.keys.length ? "Security key" : "Authenticator code",
        data.keys.length
          ? "Required with your password. Keep the recovery code offline."
          : "Switch to a device-bound security key with user verification.",
        data.keys.length
          ? '<span class="pill">Required</span>'
          : actionButton("enroll", "Add security key", "primary"),
      ) +
      data.keys
        .map((k) =>
          row(
            "Key · " + k.id.slice(-6),
            (data.sessions.find((s) => s.id === data.sid).key_slot === k.id
              ? "Used for this session · "
              : "") +
              "Added " +
              time(k.created),
            data.keys.length > 1
              ? actionButton("remove:" + k.id, "Remove", "border danger")
              : "<small>Only key</small>",
          ),
        )
        .join("") +
      "</div>" +
      (window.studio
        ? '<div class="card">' +
          row(
            "Emergency kit",
            "Print a private backup sheet with blank spaces for sensitive details.",
            actionButton("kit", "Print / Save PDF"),
          ) +
          "</div>"
        : "") +
      "<br>" +
      (data.keys.length
        ? `<div class="row wrap">${data.keys.length < data.keyLimit ? actionButton("add", "Add spare key", "primary") : ""}${actionButton("rotate", "Replace recovery code")}</div><p class="muted key-note">Key changes sign out every browser and issue a new recovery code.</p>`
        : "") +
      (data.sessions.length > 1
        ? actionButton("others", "Sign out other sessions")
        : "")
    );
  if (view === "users")
    return (
      heading("Team", "Membership and access to this workspace.") +
      (data.team === "owners"
        ? actionButton("invite", "Invite member", "primary")
        : "") +
      filter("Search members or roles") +
      '<div class="row wrap directory-filters"><label class="inline">Role <select id="member-role"><option value="">All roles</option></select></label>' +
      '<label class="inline">Access <select id="member-access"><option value="">All members</option><option value="current">Active only</option><option value="expired">Expired only</option><option value="revoked">Revoked only</option></select></label>' +
      '<button class="border" id="reset-filters">Clear filters</button></div>' +
      '<div class="card">' +
      data.members
        .map((m) =>
          row(
            cap(m.member),
            cap(m.team) + (m.expires == null || m.revoked ? "" :
              (m.expired ? " · Expired " : " · Expires ") + new Date(m.expires * 1000).toLocaleString()),
            '<div class="row wrap member-actions">' +
            (data.audit
              ? `<button class="border" data-a="memberAudit:${esc(m.member)}" aria-label="Activity for ${esc(cap(m.member))}">Activity</button>`
              : "") +
            (m.revoked
              ? '<span class="muted">Revoked</span>'
              : can("revoke") && !["admins", "owners"].includes(m.team)
                ? actionButton("revoke:" + m.member, "Revoke", "border danger")
                : m.expired ? '<span class="muted">Expired</span>' : '<span class="pill">Active</span>') + "</div>",
          ),
        )
        .join("") +
      "</div>"
    );
  if (view === "history")
    return (
      heading(
        "Audit log",
        "Actor shows who acted. Subject can identify an account, role, policy or key.",
      ) +
      filter("Search events, people or revisions") +
      '<div class="row wrap directory-filters"><label class="inline">Revision <select id="audit-revision"><option value="">All events</option><option value="none">No revision</option></select></label>' +
      '<label class="inline">Date (UTC) <select id="audit-day"><option value="">All dates</option></select></label>' +
      (data.members ? '<label class="inline">Involving <select id="audit-member" title="Actions by this member, plus their enrollment and revocation"><option value="">All members</option></select></label>' : "") +
      '<label class="inline">Actor <select id="audit-actor"><option value="">All actors</option></select></label>' +
      '<label class="inline">Subject <select id="audit-subject"><option value="">All subjects</option><option value="none">No subject</option></select></label>' +
      '<label class="inline">Action <select id="audit-action"><option value="">All actions</option></select></label>' +
      '<label class="inline">Outcome <select id="audit-outcome"><option value="">All outcomes</option><option value="allowed">Allowed</option><option value="denied">Denied</option></select></label>' +
      '<label class="inline">Event order <select id="audit-order"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>' +
      '<button class="border" id="reset-filters">Clear filters</button></div>' +
      '<div class="card" id="audit-events">' +
      [...data.audit]
        .reverse()
        .map((e) =>
          row(
            "#" + e.sequence + " · " + cap(e.actor) + " · " + e.action,
            auditTimestamp(e) +
              (e.revision ? " · Revision " + e.revision : "") +
              (e.subject ? " · " + e.subject : ""),
            `<span class="${e.result === "allowed" ? "pill" : "danger"}">${cap(e.result)}</span>`,
            e.result,
            e.revision,
          ),
        )
        .join("") +
      "</div>"
    );
  if (!p)
    return (
      heading("Projects", "No projects yet.") +
      (can("edit") ? actionButton("create", "Create project", "primary") : "")
    );
  let controls = "";
  if (can("edit")) controls += actionButton("editProject", "Edit preview");
  if (p.author === data.name && p.status === "draft")
    controls += actionButton("submit", "Submit for review", "primary");
  if (can("review") && p.author !== data.name) {
    if (p.approvals.includes(data.name))
      controls += actionButton("withdraw", "Withdraw vote");
    else if (p.status === "pending")
      controls += p.reviewed.includes(data.name)
        ? actionButton("request-changes", "Request changes") +
          actionButton("approve", "Approve", "primary")
        : actionButton("review", "Mark reviewed", "primary");
  }
  if (can("policy") && p.environment === "dev")
    controls += actionButton(
      "policy",
      "Require " +
        (3 - p.required) +
        " approval" +
        (p.required === 1 ? "s" : ""),
    );
  if (data.audit) controls += actionButton("revisionAudit", "Revision activity");
  // Mirror the capacity snapshot only for members who can see both lists.
  // Never infer eligibility from a vote or count an inactive reviewer.
  const roster = can("policy") && can("members") && Array.isArray(data.members)
    ? data.members.filter(m => m.team === "reviewers" && m.member !== p.author && memberAccess(m) === "current")
    : [];
  const reviewerList = roster.length && roster.length === p.eligibleReviewers
    ? `<details class="card review-roster"><summary>Independent reviewers at last refresh</summary>
      ${roster.map(({ member }) => row(cap(member),
        p.approvals.includes(member) ? "Vote recorded" : p.reviewed.includes(member) ? "Reviewed" : "Not reviewed", "")).join("")}
      </details>`
    : "";
  const environment =
    p.environment === "dev" ? "Development" : cap(p.environment);
  const approvals = p.approvals.length;
  return `<div class="between project-heading">
   <div class="row"><span class="mark orbit">${icon("folder")}</span><div><h1>Projects</h1><p class="muted">${esc(p.title || "Demo")} · ${esc(environment)}</p></div></div>
   <div class="row wrap">${controls}</div></div>
   <p class="review-hint" role="status">${reviewHint(p)}</p>
   ${reviewerCapacity(p, p.required)}
   ${reviewerList}
   <h2 class="eyebrow">Revision overview</h2>
   <div class="card">
   ${row("Revision " + p.revision, "Created by " + cap(p.author), `<span class="pill" data-status="${esc(p.status)}">${esc(cap(p.status))}</span>`)}
   ${row("Reviewed by", p.reviewed.map(cap).join(", ") || "No reviews yet", "")}
   ${row("Approvals", p.approvals.map(cap).join(", ") || "No votes yet", `<span class="row progress"><progress aria-label="Required approvals" max="${p.required}" value="${approvals}"></progress>${approvals} of ${p.required}</span>`)}
   </div>
   ${
     p.fields
       ? `${revisionChanges(p)}<h2 class="eyebrow">Preview configuration</h2>
   <div class="card variables">${Object.entries(p.fields)
     .map(
       ([k, v]) =>
         `<div class="data"><code>${esc(k)}</code><span>${esc(v)}</span></div>`,
     )
     .join("")}</div>
   <h2 class="eyebrow">Resolved message</h2><pre class="card output">${esc(p.message)}</pre>`
       : ""
   }`;
}
function openForm(enroll, purpose = "enroll", target = "") {
  const title = {
    enroll: "Add security key",
    add: "Add spare key",
    remove: "Remove key · " + target.slice(-6),
    rotate: "Replace recovery code",
  }[purpose];
  const instructions = {
    enroll:
      "Connect a test key with user verification. This replaces code sign-in. Verify the key again after registration.",
    add: "Verify with a registered key first. Then connect a different key and verify it twice.",
    remove:
      "Verify with another registered key. The selected key will stop working.",
    rotate:
      "Verify with a registered key. The previous recovery code will stop working.",
  }[purpose];
  modal.innerHTML = `<form autocomplete="off" id="${enroll ? "enroll" : "projectForm"}"><div class="between"><h2>${enroll ? title : "Edit preview"}</h2><button type="button" class="icon" data-a="close" aria-label="Close">${icon("close")}</button></div>
  ${enroll ? `<p>${instructions} All sessions will end. Save your new recovery code.</p>` + input("password", "Confirm password", "", 128, "password") : `<p class="muted">${esc(data.project.title || "Demo")} · Revision ${data.project.revision}</p>` + ["LABEL", "SUFFIX"].map((k) => input(k, k, data.project.fields[k], 100)).join("")}
  <p class="error" role="alert"></p><button class="primary">${enroll ? "Continue" : "Save changes"}</button></form>`;
  modal.dataset.purpose = purpose;
  modal.dataset.target = target;
  modal.showModal();
}
// Keep the draft in this dialog only. A stale save never retries automatically.
async function reconcilePreview(form, draft) {
  const base = data.project, session = data.sid;
  const fresh = await api("state");
  if (!form.isConnected || !modal.open || session !== fresh.sid ||
      session !== data?.sid || !fresh.permissions.includes("edit") ||
      !fresh.project?.fields || fresh.project.environment !== base.environment ||
      fresh.project.revision <= base.revision)
    throw Error("Cannot compare revisions. Close the editor and refresh.");
  const latest = fresh.project;
  data = fresh;
  shell();
  form.querySelector(".muted").textContent =
    (latest.title || "Demo") + " · Revision " + latest.revision;
  form.querySelectorAll(".field-choice").forEach(el => el.remove());
  let conflicts = 0;
  for (const key of ["LABEL", "SUFFIX"]) {
    const field = form.elements.namedItem(key);
    const before = base.fields[key] ?? "", now = latest.fields[key] ?? "";
    if (draft[key] === before) field.value = now;
    else if (now !== before && now !== draft[key]) {
      conflicts++;
      field.readOnly = true;
      field.insertAdjacentHTML("afterend", `<div class="field-choice">
        <p>Previously <code>${esc(JSON.stringify(before))}</code></p>
        <p>Latest <code>${esc(JSON.stringify(now))}</code></p>
        <label for="resolve-${key}">Resolve ${key}</label>
        <select id="resolve-${key}" required>
          <option value="">Choose a value</option>
          <option value="mine">Keep my draft</option>
          <option value="latest">Use latest</option>
        </select></div>`);
      const choice = field.nextElementSibling.querySelector("select");
      choice.onchange = () => {
        field.value = choice.value === "latest" ? now : draft[key];
        field.readOnly = !choice.value;
      };
    }
  }
  form.querySelector(".error").textContent = conflicts
    ? "Another editor saved changes. Resolve each conflict, then save again."
    : "A newer revision was merged into your draft. Review it before saving.";
  (form.querySelector(".field-choice select") || form.elements.LABEL).focus();
}
async function change(action, body = {}, keepFilters = false) {
  const previous = keepFilters && $("#filter")?.closest(".content");
  const section = view;
  const result = await api(action, body);
  if (!result.name) return signedOut();
  const sameView = previous?.isConnected && section === view &&
    data?.sid === result.sid && data?.name === result.name && data?.team === result.team;
  data = result;
  shell(sameView ? previous : null);
  if (window.studio && data.setup === "vault") {
    $(".workspace").innerHTML = `<div class="login"><div class="loginbox onboarding">${setupHeader(3)}
      <h1>Choose your personal vault</h1>
      <p class="muted">Use invented credentials. Keep your workspace password separate. If you already have a vault, choose its original format.</p>
      <button class="primary" data-a="registerVault">Use NostosKey · V1</button>
      ${v2Options()}
      <p class="foot">For V2, finish registration or sign in before continuing to the workspace kit. Keep your vault password separately.</p>
      </div></div>`;
  }
  if (window.studio && data.setup === "kit") showKit(null);
  if (window.studio && !data.setup && action === "state") window.studio.guide();
}
async function keyFlow(purpose, fields) {
  const run = epoch;
  const { newPassword, ...proof } = fields;
  let result = await api("key-begin", { ...proof, purpose });
  while (result.ticket) {
    const { ticket, publicKey, stage } = result;
    if (purpose === "add" && stage === "register") {
      const button = $("#enroll .primary");
      button.textContent = "Register spare key";
      button.type = "button";
      button.disabled = false;
      $("#enroll p").textContent =
        "Disconnect the first key and connect the spare. Continue within 60 seconds.";
      await new Promise((resolve, reject) => {
        const cancel = () => reject(Error("Canceled"));
        modal.addEventListener("close", cancel, { once: true });
        button.onclick = (event) => {
          event.preventDefault();
          modal.removeEventListener("close", cancel);
          button.onclick = null;
          button.disabled = true;
          resolve();
        };
      });
      button.type = "submit";
    }
    if (stage === "confirm") {
      const notice = $("#enroll p") || $("#factor");
      notice.textContent =
        "Verify the new key once more to finish registration.";
    }
    const credential =
      stage === "register"
        ? await navigator.credentials.create({
            publicKey:
              PublicKeyCredential.parseCreationOptionsFromJSON(publicKey),
          })
        : await navigator.credentials.get({
            publicKey:
              PublicKeyCredential.parseRequestOptionsFromJSON(publicKey),
          });
    if (
      run !== epoch ||
      (["enroll", "add", "remove", "rotate"].includes(purpose) && !modal.open)
    )
      return;
    result = await api("key-finish", {
      ticket,
      newPassword,
      credential: credential.toJSON(),
    });
  }
  if (!result.recovery) return change("state");
  const accountName = data?.name || fields.name;
  signedOut(false);
  root.innerHTML = `<div class="login"><div class="loginbox">${brand}<h1>Save your recovery code</h1><p class="muted">This view closes in two minutes. Keep this single-use code offline, separate from your password. Use it with your password to replace a lost key, or with your key to reset a password. Your personal vault still requires its own master password.</p><code id="recovery"></code><button class="primary" data-a="done">I saved my code</button></div></div>`;
  const display = $("#recovery");
  display.textContent = result.recovery;
  if (window.studio) {
    const kit = document.createElement("button");
    kit.className = "border kit-button";
    kit.textContent = "Print emergency kit / Save PDF";
    kit.onclick = () => emergencyKit(accountName, true);
    display.after(kit);
  }
  setTimeout(() => {
    if (display.isConnected) signedOut();
  }, 120000);
}
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target,
    fields = Object.fromEntries(new FormData(form)),
    submit = form.querySelector(".primary");
  if (submit.disabled) return;
  submit.disabled = true;
  if (form.id === "projectForm") {
    for (const control of form.querySelectorAll("input,select")) control.disabled = true;
  }
  try {
    if (form.id === "login") {
      if (fields.method === "totp") {
        await api("login", fields);
        await change("state");
      } else await keyFlow(fields.method, fields);
    } else if (form.id === "enroll")
      await keyFlow(modal.dataset.purpose, {
        ...fields,
        name: data.name,
        target: modal.dataset.target,
      });
    else {
      const proposal = { ...data.project.fields };
      for (const key of ["LABEL", "SUFFIX"]) {
        if (fields[key] !== (proposal[key] ?? "")) proposal[key] = fields[key];
      }
      if (JSON.stringify(proposal) === JSON.stringify(data.project.fields)) {
        modal.close();
        toast("No changes to save");
        return;
      }
      try {
        await change("edit", { revision: data.project.revision, fields: proposal });
      } catch (error) {
        if (error.message !== "Revision changed. Refresh and retry.") throw error;
        await reconcilePreview(form, fields);
        return;
      }
      modal.close();
      toast("Changes saved");
    }
  } catch (err) {
    if (!form.isConnected) return;
    if (form.id === "login") $("#method").onchange();
    form.querySelector(".error").textContent =
      err.name === "NotAllowedError"
        ? "Key request canceled or timed out."
        : err.message;
    for (const field of form.querySelectorAll("input[type=password],#code"))
      field.value = "";
  } finally {
    submit.disabled = false;
    if (form.id === "projectForm") {
      for (const control of form.querySelectorAll("input,select")) control.disabled = false;
      form.querySelector(".field-choice select:invalid")?.focus();
    }
  }
});
function leavePreview() {
  const form = $("#projectForm");
  if (!form) return modal.close();
  if (form.querySelector(".primary").disabled) return;
  const prompt = $("#discard-preview");
  if (prompt) {
    prompt.remove();
    form.hidden = false;
    (form.querySelector("select:invalid") || form.elements.LABEL).focus();
    return;
  }
  if (!["LABEL", "SUFFIX"].some(key =>
    form.elements.namedItem(key).value !== (data.project.fields[key] ?? "")
  )) return modal.close();
  form.hidden = true;
  modal.insertAdjacentHTML("beforeend", `<section id="discard-preview">
    <h2>Discard preview changes?</h2>
    <p>Your unsaved changes will be lost. The saved revision will stay as it is.</p>
    <div class="row wrap"><button class="primary" data-a="keepPreview">Keep editing</button>
    <button class="border" data-a="discardPreview">Discard changes</button></div></section>`);
  $('[data-a="keepPreview"]').focus();
}
modal.addEventListener("cancel", event => {
  if ($("#projectForm")) {
    event.preventDefault();
    leavePreview();
  }
});
modal.addEventListener("close", () => {
  if (!modal.open) modal.innerHTML = "";
});
window.addEventListener("pagehide", () => {
  $("#personal")?.remove();
  if ($("#recovery")) signedOut();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
document.addEventListener("visibilitychange", () => {
  if (data && !document.hidden)
    api("check").catch(() => {
      if (data) signedOut();
    });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.open) $("aside")?.classList.remove("open");
});
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-a]");
  if (!button) {
    $("aside")?.classList.remove("open");
    return;
  }
  const [a, v] = button.dataset.a.split(":");
  try {
    if (window.studio && data && a === "pkGuide") return window.studio.guide(true);
    if (window.studio && data && ["pkAdd", "pkRemove"].includes(a))
      return window.studio.managePasskey(a, v);
    if (a === "replaceAuthenticator" && window.studio && data && !data.keys.length)
      return replaceAuthenticator();
    if (a === "kit" && window.studio && data)
      return emergencyKit(data.name, data.keys.length > 0);
    if (a === "done") {
      await signedOut();
      if (!$("#method")) return;
      $("#method").value = "signin";
      $("#method").onchange();
      return;
    }
    if (a === "v2Done" && data?.setup === "vault" && $("#personal") && button.closest(".v2-bar")) {
      button.remove();
      return showKit($("#personal"));
    }
    if (["openVault", "registerVault", "v2", "v2new", "native2"].includes(a)) {
      const current = await api("state");
      if (
        !data ||
        current.sid !== data.sid ||
        view !== "vault" ||
        $("#personal")
      )
        return;
      return await openVault(a === "openVault" ? "login" : a === "registerVault" ? "register" : a);
    }
    if (a === "closeVault") return closeVault();
    if (a === "nav" && $("#personal")) return closeVault(v);
    if (a === "menu") return $("aside").classList.toggle("open");
    if (a === "close" || a === "keepPreview") return leavePreview();
    if (a === "discardPreview") return modal.close();
    if (["enroll", "add", "remove", "rotate"].includes(a))
      return openForm(true, a, v);
    if (window.studio && ["invite", "create"].includes(a))
      return window.studio.form(a);
    if (a === "editProject") return openForm(false);
    if (a === "memberAudit" && data.audit && data.members?.some(m => m.member === v)) {
      view = "history";
      shell();
      const member = $("#audit-member");
      member.value = v;
      member.onchange();
      member.focus();
      return;
    }
    if (a === "revisionAudit" && data.audit && data.project) {
      view = "history";
      shell();
      const revision = $("#audit-revision");
      revision.value = String(data.project.revision);
      revision.onchange();
      revision.focus();
      return;
    }
    if (a === "nav") {
      const samePage = view === v;
      view = v;
      return await change("state", {}, samePage);
    }
    if (a === "refresh") {
      await change("state", {}, true);
      toast("Up to date");
      return;
    }

    if (a === "logout") {
      await change(a);
      return;
    }
    if (a === "end") return await change(a, { id: v });
    if (
      a === "others" &&
      !confirm("Sign out all other browsers for this account?")
    )
      return;
    if (a === "revoke") {
      if (confirm("Revoke access for " + v + " and close all their sessions?"))
        await change(a, { member: v });
      return;
    }
    if (voteChoices.has(a) || a === "policy") return confirmReviewAction(a);
    await change(a, { revision: data.project.revision });
  } catch (err) {
    toast(err.message);
  }
});
setInterval(async () => {
  if (data)
    try {
      await api("check");
    } catch {
      if (data) signedOut();
    }
}, 10000);
change("state").catch(() => {
  if (!epoch) signedOut();
  $("#toast").textContent = "";
});
