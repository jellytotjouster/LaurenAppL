// Where the tracker keeps its data: this site's own private storage, behind /api/cycle.
// A key in the link (#k=...) unlocks it. The key is remembered on this device and taken out of the address bar.
(() => {
  const STORE = "cycle-weather:key";
  const params = new URLSearchParams(location.hash.slice(1));
  const linked = params.get("k");
  const importData = params.get("import");
  if (linked || importData) history.replaceState(null, "", location.pathname + location.search);
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch { /* storage can be blocked: the key in the link still works for this visit */ }
  // Inside another site's window (the Vibe Lab tab) a key already unlocked on this device wins over the one in the link,
  // so the owner can edit in a window whose link only lets people look.
  const framed = window.top !== window;
  const key = framed ? saved || linked : linked || saved;
  try { if (key && key !== saved) localStorage.setItem(STORE, key); } catch { /* as above */ }
  window.CYCLE_CONFIG = { api: "/api/cycle", key, importData, keyStore: STORE };
})();
