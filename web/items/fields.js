"use strict";
// Keep the field kind in the encrypted label. Stock clients see ordinary
// custom fields. Never infer a hidden value from an untrusted label alone.
const extras = {
  question: ["Security Questions", "shield", "Question", "Answer", "password"],
  0: ["Text", "edit", "", "Text value"],
  url: ["URL", "orbit", "Website", "https://example.test", "url"],
  email: ["Email", "users", "Email", "Email address", "email"],
  address: ["Address", "folder", "Address", "Street, city, postal code"],
  date: ["Date", "history", "Date", "Date", "date"],
  otp: ["One-Time Password", "refresh", "One-time password", "Base32 setup key", "password"],
  password: ["Password", "key", "Password", "Password", "password"],
  phone: ["Phone", "device", "Phone", "Phone number", "tel"],
  provider: ["Sign in with", "user", "Sign in with", "Provider or account"],
  1: ["Hidden field", "hide", "", "Hidden value", "password"],
  section: ["Section", "layers", "", "Section title"],
  file: ["Attach a File", "folder", "", "UTF-8 text · up to 8 KiB", "password"],
};
const extraOrder = ["question","0","url","email","address","date","otp","password","phone","provider","1","section","file"];
function extraMenu() {
  return `<button id="add-more" type="button" popovertarget="extra-menu">${icon("plus",16)} Add more
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.6"/></svg></button>
    <div id="extra-menu" popover role="group" aria-label="Add a field">${extraOrder.map(k => {
      const [title, symbol] = extras[k];
      const hint = k === "question" ? "Generate a unique answer" : k === "file" ? extras.file[3] : "";
      return `<button type="button" data-a="addField:${k}">${icon(symbol,16)}<span>${title}${hint ? "<small>"+hint+"</small>" : ""}</span></button>`;
    }).join("")}</div>`;
}
function setupExtraMenu() {
  const menu = $("#extra-menu"), trigger = $("#add-more");
  function place() {
    const rect = trigger.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    const above = rect.top;
    const up = above > below && below < 500;
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.maxHeight = Math.max(120, Math.max(up ? above : below, 0) - 14) + "px";
    menu.style.top = (up ? Math.max(6, above - menu.offsetHeight - 4) : rect.bottom + 4) + "px";
  }
  menu.ontoggle = e => {
    if (e.newState !== "open" || !menu.isConnected) return;
    place();
    menu.scrollTop = 0;
    menu.querySelector("button").focus({preventScroll:true});
  };
  menu.onkeydown = e => {
    const buttons = [...menu.querySelectorAll("button")], at = buttons.indexOf(e.target);
    const index = {ArrowDown: at+1, ArrowUp: at-1, Home: 0, End: buttons.length-1}[e.key];
    if (typeof index === "number") {
      e.preventDefault();
      buttons[(index + buttons.length) % buttons.length].focus();
    }
  };
  menu.onfocusout = e => {
    if (e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== trigger) menu.hidePopover();
  };
  $(".edit-body").onscroll = () => { if (menu.matches(":popover-open")) place(); };
}
window.addEventListener("resize", () => $("#extra-menu:popover-open")?.hidePopover());

function extraPrefix(kind) {
  return ["0","1"].includes(kind) ? "" : "[NK1/" + kind + "] ";
}
function extraInfo(f) {
  const plain = {kind:String(f.type), label:f.name};
  const match = /^\[NK1\/([a-z]+)\] (.+)$/.exec(f.name || "");
  if (!match || !extraOrder.includes(match[1])) return plain;
  const [,kind,label] = match;
  if (Number(extras[kind][4] === "password") !== f.type) return plain;
  if (kind === "section" && f.value) return plain;
  if (kind === "file" && !validTextFile(f.value)) return plain;
  if (kind === "otp" && !decodeSeed(f.value)) return plain;
  const probe = document.createElement("input");
  probe.type = extras[kind][4] || "text";
  probe.value = f.value;
  if (probe.value !== f.value || !probe.validity.valid) return plain;
  return {kind,label};
}
function validTextFile(str) {
  try {
    const text = JSON.parse(str);
    return typeof text === "string" && text.length > 0 && str.length <= 16384 && !text.includes("\0");
  } catch { return false; }
}
function extraValue(f) {
  return extraInfo(f).kind === "file" ? JSON.parse(f.value) : f.value;
}
async function attachText(input) {
  const file = input.files[0], row = input.closest(".custom-row");
  if (!file) return;
  const [name, value] = row.querySelectorAll("input");
  value.value = "";
  input.setCustomValidity("Reading file…");
  try {
    if (file.size > 8192) throw Error();
    const encoded = JSON.stringify(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
    if (file !== input.files[0]) return;
    if (!validTextFile(encoded)) throw Error();
    name.value = file.name.slice(0,name.maxLength);
    value.value = encoded;
    input.setCustomValidity("");
  } catch {
    if (file !== input.files[0]) return;
    input.setCustomValidity("Choose a nonempty UTF-8 text file up to 8 KiB with no binary data.");
    input.reportValidity();
  }
}
// Base32, SHA-1, six digits and a 30-second period only. Reject URI input
// instead of silently ignoring provider-specific parameters.
function decodeSeed(text) {
  if (!/^[a-zA-Z2-7 -]+=*$/.test(text)) return null;
  const seed = text.toUpperCase().replace(/[ -]/g,"").replace(/=+$/,"");
  if (!/^[A-Z2-7]{16,128}$/.test(seed) || [1,3,6].includes(seed.length%8)) return null;
  let bits = 0, buffer = 0;
  const bytes = [];
  for (const c of seed) {
    buffer = (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  return buffer & ((1 << bits)-1) ? null : new Uint8Array(bytes);
}
async function rollingCode(seed, time) {
  const key = await crypto.subtle.importKey("raw", decodeSeed(seed), {name:"HMAC",hash:"SHA-1"}, false, ["sign"]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(time / 30000)));
  const digest = new DataView(await crypto.subtle.sign("HMAC",key,counter));
  const n = digest.getUint32(digest.getUint8(19) & 15) & 0x7fffffff;
  return String(n % 1000000).padStart(6,"0");
}
// One clock for the visible detail pane. Never cache the seed in the DOM.
// Each refresh invalidates in-flight WebCrypto results, including after lock.
let codeTimer, codeEpoch = 0;
function maskCode(row) {
  row.querySelector(".digits").textContent = "••• · •••";
  row.querySelector(".countdown").hidden = true;
  delete row.dataset.period;
}
function stopCode() {
  clearTimeout(codeTimer);
  codeEpoch++;
  document.querySelectorAll(".code-row").forEach(maskCode);
}
function resumeCodes() {
  stopCode();
  const epoch = codeEpoch;
  const rows = [...document.querySelectorAll(".code-row")];
  if (!rows.length) return;
  const current = items.find(i => i.id === selected);
  if (!current) return;
  function tick() {
    if (epoch !== codeEpoch) return;
    if (document.hidden || !document.hasFocus() || modal.open || current.id !== selected ||
        !rows[0].isConnected || !rows[0].getClientRects().length) return stopCode();
    const now = Date.now(), period = Math.floor(now / 30000);
    const left = Math.ceil((30000 - now % 30000) / 1000);
    for (const row of rows) {
      if (row.dataset.masked) continue;
      const timer = row.querySelector(".countdown");
      timer.querySelector("span").textContent = left + "s";
      timer.querySelector("circle:last-child").setAttribute("stroke-dasharray", left + " 30");
      timer.classList.toggle("ending",left <= 5);
      if (Number(row.dataset.period) === period) continue;
      maskCode(row);
      row.dataset.period = period;
      const field = current.custom[Number(row.dataset.code)];
      rollingCode(field.value,now).then(code => {
        if (epoch !== codeEpoch || !row.isConnected || modal.open || !document.hasFocus() ||
            document.hidden || Math.floor(Date.now()/30000) !== period || row.dataset.masked) return;
        row.querySelector(".digits").textContent = code.slice(0,3) + " · " + code.slice(3);
        timer.hidden = false;
      }).catch(() => {
        if (epoch === codeEpoch && row.isConnected && Number(row.dataset.period) === period)
          row.querySelector(".digits").textContent = "Unavailable";
      });
    }
    codeTimer = setTimeout(tick, 1000 - Date.now() % 1000);
  }
  tick();
}
function toggleCode(button) {
  const row = button.closest(".code-row");
  if (row.dataset.masked) delete row.dataset.masked;
  else row.dataset.masked = "true";
  button.title = row.dataset.masked ? "Show current code" : "Hide current code";
  button.setAttribute("aria-label",button.title);
  button.innerHTML = icon(row.dataset.masked ? "eye" : "hide");
  resumeCodes();
}
window.addEventListener("focus",resumeCodes);
window.addEventListener("resize",resumeCodes);
document.addEventListener("visibilitychange",resumeCodes);
new MutationObserver(resumeCodes).observe(modal,{attributes:true,attributeFilter:["open"]});
function extraDetail(f,n) {
  const {kind,label} = extraInfo(f);
  if (kind === "section") return `<h3 class="extra-section">${esc(label)}</h3>`;
  if (kind === "otp") return `<div class="data between code-row" data-code="${n}">
    <div><small>${esc(label)}</small><div class="code-line"><span class="digits">••• · •••</span>
      <span class="countdown" hidden role="timer"><svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="8"/><circle cx="10" cy="10" r="8" pathLength="30"/></svg><span></span></span>
    </div></div><div class="actions">${btn("showCode:"+n,"hide","Hide current code")}${btn("copyCode:"+n,"copy","Copy current code")}</div></div>`;
  return `<div class="data between custom-data">
   <div><small>${esc(label)}</small><div class="value">${f.type === 1 ? "••••••••" : esc(f.value || "—")}</div></div>
   <div class="actions">${f.type === 1 && f.value ? btn("customReveal:" + n, "eye", "Reveal hidden field") : ""}
   ${f.value ? btn("copy:custom-" + n, "copy", "Copy custom field") : ""}</div></div>`;
}

function addCustomField(f) {
  const {kind,label} = f.kind ? {kind:f.kind,label:""} : extraInfo(f);
  const [title,,preset, hint, inputType="text"] = extras[kind];
  const row = document.createElement("div");
  row.className = "custom-row";
  row.dataset.type = inputType === "password" ? "1" : "0";
  row.dataset.kind = kind;
  row.dataset.source = f.index ?? "";
  const fixed = kind === "section" || kind === "file";
  const nameHint = kind === "question" ? "Security question" : kind === "section" ? "Section title" : "Field name";
  row.innerHTML = `<label>${nameHint}<input required maxlength="${80-extraPrefix(kind).length}" placeholder="${kind === 'question' ? 'Enter a question' : 'Enter a label'}" spellcheck="false" autocomplete="off"></label>
    <label ${fixed ? "hidden" : ""}>${kind === "0" || kind === "1" || kind === "question" ? hint : title}<input maxlength="500" spellcheck="false" type="${inputType}" placeholder="${hint}" autocomplete="off"></label>
    ${kind === "question" || kind === "password" ? '<button class="icon" type="button" aria-label="Reveal answer or password" data-a="extraReveal">'+icon("eye")+'</button><button class="icon" type="button" aria-label="Generate new value" title="Generate new value" data-a="extraGenerate">'+icon("refresh")+'</button>' : ""}
    ${kind === "0" ? '<button class="icon" type="button" aria-label="Convert to hidden field" title="Convert to hidden field" data-a="hideField">' + icon("hide") + '</button>' : ""}
    <button class="icon" type="button" aria-label="Remove custom field" data-a="removeField">${icon("close",16)}</button>`;
  const [name,value] = row.querySelectorAll("input");
  name.value = label || (kind === "question" ? "" : preset);
  value.value = f.value ?? (["question","password"].includes(kind) ? generate(20,true,false) : "");
  if (kind === "otp") {
    value.required = true;
    value.oninput = () => value.setCustomValidity(decodeSeed(value.value) ? "" : "Enter a Base32 setup key of 16–128 characters.");
    row.insertAdjacentHTML("beforeend", `<div class="draft-code">
      <button type="button" class="border" data-a="draftCode">${icon("copy",15)} Copy current code</button>
      <span role="status">Six digits · 30 seconds · SHA-1</span></div>
      <small>Use the site’s setup key. Keep workspace MFA separate.</small>`);
    value.addEventListener("input", () => {
      row.querySelector('[role="status"]').textContent = "Six digits · 30 seconds · SHA-1";
    });
  }
  if (kind === "file") {
    value.maxLength = 16384;
    if (f.value) row.insertAdjacentHTML("beforeend","<small>Attached text · masked</small>");
    else {
      row.insertAdjacentHTML("beforeend",'<label>UTF-8 text · up to 8 KiB<input type="file" required accept="text/*,.txt,.csv,.json"></label>');
      row.querySelector("[type=file]").onchange = e => attachText(e.target);
    }
  }
  $("#custom-rows").append(row);
  return kind === "file" && !f.value ? row.querySelector("[type=file]") : name.value && !fixed && !value.value ? value : name;
}

// Read the current draft, never the saved value or the workspace factor.
async function copyDraftCode(button, run) {
  const row = button.closest(".custom-row");
  const input = row.querySelectorAll("input")[1];
  const status = row.querySelector('[role="status"]');
  const seed = input.value, now = Date.now();
  if (!decodeSeed(seed)) {
    status.textContent = "Enter a valid Base32 setup key.";
    input.focus();
    return;
  }
  const active = () => generation === run && modal.open && button.isConnected &&
    !button.form.hidden && !button.closest("[inert]") && !document.hidden && input.value === seed;
  try {
    const code = await rollingCode(seed,now);
    if (!active()) return;
    if (Math.floor(now/30000) !== Math.floor(Date.now()/30000)) {
      status.textContent = "Code changed. Copy again.";
      return;
    }
    await navigator.clipboard.writeText(code);
    if (active()) status.textContent = "Six-digit code copied";
  } catch {
    if (active()) status.textContent = "Couldn’t copy. Check clipboard permissions.";
  }
}
