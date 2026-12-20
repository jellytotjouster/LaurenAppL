// Where the tracker keeps its data: this site's own private storage, behind /api/cycle.
//
// Two ways in:
//  - a key in the link (#k=...). It is taken out of the address bar straight away.
//  - Face ID (a passkey), once it has been set up on a device. Only when the page is opened directly:
//    inside another site's window (the Vibe Lab tab) browsers don't offer passkeys, so that window runs on the key in its link.
(() => {
  const KEY = "cycle-weather:key", PASS = "cycle-weather:passkey", SESSION = "cycle-weather:session";
  const params = new URLSearchParams(location.hash.slice(1));
  const linked = params.get("k");
  const importData = params.get("import");
  if (linked || importData) history.replaceState(null, "", location.pathname + location.search);
  const read = (store, name) => { try { return store.getItem(name); } catch { return null; } };   // storage can be blocked
  const framed = window.top !== window;
  // ?view=calendar shows the calendar on its own, as a small look-only window
  const only = new URLSearchParams(location.search).get("view") === "calendar" ? "calendar" : null;
  if (only) document.documentElement.dataset.only = only;
  const saved = read(localStorage, KEY);
  const hasPass = !framed && read(localStorage, PASS) === "1";
  let key;
  if (only) {
    // the small window uses the key in its own link and never touches the key the full tracker saved
    key = linked || saved;
  } else if (framed) {
    // a key already unlocked in this window wins over the one in the link
    key = saved || linked;
    try { if (key && key !== saved) localStorage.setItem(KEY, key); } catch { /* the link's key still works for this visit */ }
  } else if (hasPass) {
    // this device uses Face ID: no key is kept on it. A key in the link works for this visit only.
    key = linked || read(sessionStorage, SESSION);
  } else {
    key = linked || saved;
    try { if (key && key !== saved) localStorage.setItem(KEY, key); } catch { /* as above */ }
  }
  window.CYCLE_CONFIG = { api: "/api/cycle", key, importData, framed, only, hasPass, keyStore: KEY, passStore: PASS, sessionStore: SESSION };
})();
