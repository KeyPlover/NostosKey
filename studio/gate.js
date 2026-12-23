"use strict";
(async () => {
  const [ticket, route] = location.hash.slice(1).split(".");
  history.replaceState(null, "", "/gate");
  const res = await fetch("/redeem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket }),
  });
  if (!res.ok) throw Error();
  const { workspace } = await res.json();
  if (route === "native2") {
    location.replace("/kp/index.html#v2=" + encodeURIComponent(workspace));
    return;
  }
  if (route === "v2" || route === "v2new") {
    location.replace("/?client=v2#/" + (route === "v2new" ? "register" : "login"));
    return;
  }
  if (route !== "login" && route !== "register") throw Error();
  location.replace(
    "/kp/index.html" +
      (route === "login" ? "" : "#create=" + encodeURIComponent(workspace)),
  );
})().catch(() => {
  document.querySelector("h1").textContent = "Couldn’t open your vault";
  document.querySelector("p").hidden = false;
});
