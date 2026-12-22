"use strict";
const $ = (s) => document.querySelector(s),
  root = $("#app"),
  modal = $("#dialog");
const paths = {
  vault: "M4 3h16v18H4z M8 3v18 M12 11h4m-2-2v4",
  star: "m12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1z",
  folder: "M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v10H2z",
  users:
    "M15 20v-2a6 6 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4q6 3 0 7m1 3q4 1 4 6",
  history: "M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v6l4 2",
  device: "M3 4h18v13H3z M8 21h8m-4-4v4",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3m-4 4v3",
  search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0m-2 6 5 5",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M6 18 18 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  copy: "M9 9h12v12H9z M15 5V3H3v12h2",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  hide: "M3 3l18 18M3 11q0 2 3 4t9 3M9 6q8-2 13 6l-2 3",
  edit: "M5 15 17 3l4 4L9 19l-5 1z M14 6l4 4",
  sort: "M8 4v16l-4-4M16 20V4l4 4",
  back: "M20 12H4m7-7-7 7 7 7",
  refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
  field: "M4 18V8l7-4v10zM13 20V10l7-4v10z",
  orbit: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M3 19C-2 12 19 0 21 5S6 24 3 19Z",
  leaf: "M4 17C1 7 13 6 20 3c1 13-4 19-14 16m-3 2L15 10",
  layers: "m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  relay: "m3 13 6-7 5 5 7-7m0 7-7 7-5-5-6 7",
  wave: "M2 9q5-6 10 0t10 0M2 15q5-6 10 0t10 0",
  key: "M13 12a5.5 5.5 0 1 1-3-3L17 2h5v5h-3v3h-4z M6.5 16.5h.01",
  shield: "M12 2 3 6v6q1 7 9 10 8-3 9-10V6z M8 12l3 3 5-6",
  tag: "M3 3h9l9 9-9 9-9-9zM8 8h.1",
};
const icon = (k, n = 18) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="${k === "field" ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const brand = `<div class="brand"><svg width="35" height="35" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="30" fill="#102841"/><g transform="translate(14 14)"><path fill="#83E4D4" fill-rule="evenodd" d="M8 87V13H24L69 61V36H85V87H70L24 39V87Z"/><path fill="#FFAB73" fill-rule="evenodd" d="M74 0 L80 14 L95 20 L80 26 L74 40 L68 26 L53 20 L68 14Z M8 97L27 78H46L27 97Z"/></g></svg>NostosKey</div>`;
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const time = (s) =>
  new Date(s * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const btn = (a, k, title, cls = "icon") =>
  `<button class="${cls}" data-a="${a}" title="${title}" aria-label="${title}">${icon(k)}</button>`;

// Generate a vector QR locally. Only numeric module coordinates enter the SVG.
function kitQR(value, description) {
  const qr = qrcode(0, "M");
  qr.addData(value, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < count; y++)
    for (let x = 0; x < count; x++)
      if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  return `<svg class="kit-qr" role="img" aria-label="${esc(description)}" viewBox="-4 -4 ${count + 8} ${count + 8}" shape-rendering="crispEdges">
    <rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path fill="#101d32" d="${path}"/></svg>`;
}
