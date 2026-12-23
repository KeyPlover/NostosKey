"use strict";
// Exact hosts only. No requests to the providers, including for icons.
// See studio/RELEASE.md for coverage and the source of each capability.
const healthHosts = new Set(["github.com","www.github.com","accounts.google.com","google.com",
  "www.google.com","gmail.com","mail.google.com","login.live.com","account.microsoft.com",
  "dropbox.com","www.dropbox.com","icloud.com","www.icloud.com","account.apple.com"]);
const healthChecks = {
  reused: ["Reused passwords","key","Change each shared password at the service, then update the saved login."],
  weak: ["Weak passwords","lock","Replace short or predictable passwords with unique generated ones."],
  expiry: ["Expiring items","history","Includes expired items and dates within the next 30 days."],
  passkeys: ["Passkey opportunities","device","These services support passkeys. Check whether you already use one."],
  mfa: ["Two-factor review","shield","These logins have no saved code here. Check your other authenticators first."],
  insecure: ["HTTP websites","globe","Confirm the secure HTTPS address before entering credentials."],
};
const mutedChecks = new Set();
function healthBand(password) {
  const size = Array.from(password).length;
  if (size < 12) return 0;
  const normalized = password.toLowerCase();
  if (new Set(normalized).size < 5 ||
      /^(?:password|letmein|welcome|qwerty|admin|iloveyou|changeme|abc123|1234567890)[\d\W_]*$/i.test(password) ||
      /^(.{1,12})\1+$/u.test(normalized) ||
      "012345678901234567890123456789abcdefghijklmnopqrstuvwxyz".includes(normalized)) return 0;
  return size < 16 ? 1 : size < 20 ? 2 : 3;
}
function healthReport(entries, groups, today = new Date()) {
  const findings = Object.fromEntries(Object.keys(healthChecks).map(k => [k,new Set()]));
  const bands = [0,0,0,0];
  const limit = new Date(today.getFullYear(),today.getMonth(),today.getDate()+30);
  const cutoff = [limit.getFullYear(), String(limit.getMonth()+1).padStart(2,"0"),
    String(limit.getDate()).padStart(2,"0")].join("-");
  let total = 0, passed = 0;
  for (const i of entries) {
    if (i.deleted) continue;
    if (usesPassword(i) && i.password) {
      const band = healthBand(i.password);
      bands[band]++;
      total++;
      if (groups.has(i.id)) findings.reused.add(i.id);
      if (!band) findings.weak.add(i.id);
      if (band >= 2 && !groups.has(i.id) && !breach.has(i.id)) passed++;
    }
    if (hasHttp(i)) findings.insecure.add(i.id);
    let code = i.hasTotp;
    for (const f of i.custom || []) {
      if (f.type === 1 && f.name.startsWith("[NK1/otp] ") && extraInfo(f).kind === "otp") code = true;
      if (f.type === 0 && /^\[NK1\/date\] (?:expires|expiry|expiration|expiry date|expiration date|valid until)$/i.test(f.name.trim()) &&
          /^\d{4}-\d{2}-\d{2}$/.test(f.value) && f.value <= cutoff && extraInfo(f).kind === "date")
        findings.expiry.add(i.id);
    }
    if (["login","email"].includes(i.kind || "login") &&
        websites(i).some(site => site.match !== 5 && healthHosts.has(literalHostname(site)))) {
      if (!i.hasPasskey) findings.passkeys.add(i.id);
      if (!code && !i.hasPasskey) findings.mfa.add(i.id);
    }
  }
  return {findings,bands,total,passed,score: total ? Math.floor(1000*passed/total) : null};
}
function healthPanel() {
  const {findings,bands,total,passed,score} = healthReport(items,reused);
  const grade = !total ? "Unrated" : breach.flagged() ? "Breach match" : passed === total ? "No flags in score" : score >= 800 ? "Good" : "Needs review";
  const labels = ["Weak","Fair","Good","Strong"];
  const colors = ["#fc9084","#f6c26b","#85b9fa","#69dfc3"];
  const tone = !total ? "#8399ab" : breach.flagged() ? colors[0] : colors[score >= 800 ? 3 : score >= 500 ? 1 : 0];
  let offset = 0;
  const segments = bands.map((count,n) => {
    const start = offset;
    offset += count;
    return count ? `<rect x="${start}" y="0" height="1" width="${count}" fill="${colors[n]}"/>` : "";
  }).join("");
  const card = ([k,[name,symbol,hint]]) => {
    const count = findings[k].size;
    return `<article class="vh-card vh-${k} ${count ? "" : "vh-clear"}">
      <div><strong>${count}</strong>${icon(symbol,32)}</div>
      <h3>${name}</h3><p>${hint}</p>
      <footer>${count ? `<button data-a="nav" data-view="review:${k}" aria-label="Show items for ${name}">Show items ${icon("back",15)}</button>
        <button data-a="muteCheck:${k}" title="Hide until lock" aria-label="Hide ${name} until lock">${icon("hide",16)}</button>` : "No matches"}</footer></article>`;
  };
  const rows = Object.entries(healthChecks);
  return `<section class="vh-scroll"><div class="vh">
    <div class="vh-intro"><div><h1 tabindex="-1">${icon("shield",28)}Vault Health</h1>
    ${typeof nativeV2 !== "undefined" && nativeV2 ? "<p>V2 review covers supported personal items visible here. Check other items in Vaultwarden web.</p>" : ""}
    <p>${total ? `${passed} of ${total} saved passwords passed the ${breach.complete() ? "local checks including the selected breach list" : "length, pattern and reuse checks"}. Review the items below to decide what to change.` : "Save a login with a password to see your score. Other checks still run on saved items."}</p>
    ${total ? `<button class="border" data-a="copyScore">${icon("copy",15)} Copy score</button>` : ""}</div>
    <div class="vh-meter" aria-label="Password score ${score ?? 'unrated'}${total ? ' out of 1000' : ''}">
    <svg viewBox="0 0 220 174" aria-hidden="true"><path d="M37 153 A91 91 0 1 1 183 153" stroke="#304254" />
    <path d="M37 153 A91 91 0 1 1 183 153" stroke="${tone}" pathLength="1000" stroke-dasharray="${score || 0} 1000" opacity="${score ? 1 : 0}"/></svg>
    <small>Out of 1,000</small><strong>${score ?? "—"}</strong><span>${grade}</span></div></div>
    <div class="vh-strength"><h2>Password strength estimate</h2>
    <svg aria-hidden="true" viewBox="0 0 ${total || 1} 1" preserveAspectRatio="none">${segments}</svg>
    <div>${labels.map((label,n)=>`<span><svg width="9" height="9" aria-hidden="true"><circle cx="4.5" cy="4.5" r="4.5" fill="${colors[n]}"/></svg>${label} <b>${bands[n]}</b></span>`).join("")}</div></div>
    ${breach.render()}
    <div class="vh-grid">${rows.filter(([k])=>!mutedChecks.has(k)).map(card).join("")}</div>
    ${mutedChecks.size ? `<button class="border" data-a="restoreChecks">Show hidden checks (${mutedChecks.size})</button>` : ""}
    <details><summary>How the score and alerts work</summary>
      <p>The score out of 1,000 is the share of unique primary passwords with at least 16 characters that pass basic pattern checks. Login, email and Wi-Fi passwords count. Trash, missing passwords and custom fields don’t.</p>
      <p>Weak means fewer than 12 characters or a detected common, repeated or simple pattern. Other passwords are fair at 12–15, good at 16–19 and strong at 20 or more. Length is only an estimate. When a list is loaded, matching passwords are excluded from the passing count regardless of estimated strength.</p>
      <p>Use a trusted local Pwned Passwords text file with complete SHA-1 hashes and optional counts. No uploads or online queries. This checks primary passwords only. A match means the password appears in the list and cannot identify whose account was exposed. Replace the list for newer data. Locking clears it.</p>
      <p>Alerts count items. Add a Date field named Expiry to track a deadline. Passkey and two-factor suggestions use a small offline list for Google, GitHub, Microsoft, Apple and Dropbox. Your account settings may differ. No websites are contacted.</p>
      <p>Hide a category until the vault locks. This leaves your score unchanged. Copy score places only the number and scale on your clipboard.</p>
    </details></div></section>`;
}
