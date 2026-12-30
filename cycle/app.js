import * as E from "./engine.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (iso, o) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(new Date(iso + "T00:00:00Z"));
const longDate = (iso) => fmt(iso, { weekday: "long", day: "numeric", month: "long" });
const shortDate = (iso) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });

const LABEL = { mood: "Mood", energy: "Energy", focus: "Focus" };
const ENDS = { mood: ["Flat", "Bright"], energy: ["Empty", "Buzzing"], focus: ["Scattered", "Locked in"] };
const FEELS = ["Anxiety", "Self-criticism", "Feeling ashamed", "Hopeless", "Demotivated", "Tired", "Hungry", "Motivated", "Inspired", "Hopeful", "Happy", "Energetic", "Elated", "Introverted", "Extroverted", "Social"];
const TAGS = ["Slept badly", "Work shift", "Day off", "Stressed", "Saw people", "Made art", E.PAIN];
// Words in the free-text note that count as feelings, and the label each one adds to "How it felt".
// Anything else can be taught with a # in front of it.
const LEX = {};
const lex = (label, ...words) => { for (const w of [label.toLowerCase(), ...words]) LEX[w] = label; };
lex("Anxiety", "anxious"); lex("Self-criticism", "self-critical"); lex("Feeling ashamed", "ashamed", "shame"); lex("Hopeless"); lex("Demotivated", "unmotivated");
lex("Motivated"); lex("Inspired"); lex("Introverted"); lex("Extroverted"); lex("Stressed");
lex("Restless", "fidgety", "antsy"); lex("Impatient"); lex("Irritable", "irritated", "snappy", "grumpy", "cranky"); lex("Overwhelmed"); lex("Tearful", "teary", "weepy", "crying");
lex("Numb"); lex("Calm"); lex("Content"); lex("Lonely"); lex("Angry", "furious", "rage", "raging"); lex("Sad"); lex("Happy"); lex("Excited"); lex("Proud"); lex("Grateful", "thankful");
lex("Guilty", "guilt"); lex("Jealous"); lex("Bored"); lex("Tired", "sleepy", "drained"); lex("Exhausted", "knackered", "shattered"); lex("Foggy", "fog"); lex("Scattered"); lex("Focused");
lex("Confident"); lex("Insecure"); lex("Sensitive"); lex("Tense"); lex("Panicky", "panic", "panicking"); lex("Worried", "worrying"); lex("Frustrated"); lex("Wired"); lex("Flat"); lex("Empty");
lex("Peaceful"); lex("Playful"); lex("Affectionate"); lex("Clingy", "needy"); lex("Withdrawn"); lex("Paranoid"); lex("Moody"); lex("Struggling"); lex("Hyper", "hyperactive"); lex("Impulsive"); lex("Avoidant", "avoiding", "procrastinating");
lex("Hungry", "starving", "peckish", "ravenous"); lex("Energetic", "energised", "energized"); lex("Elated", "euphoric", "ecstatic");
lex("Embarrassed"); lex("Hopeful"); lex("Relieved"); lex("Rejected"); lex("Hurt"); lex("Giddy"); lex("Creative"); lex("Productive"); lex("Lazy"); lex("Disconnected"); lex("Dysregulated");
const NOT = /^(not|no|never|isn't|wasn't|aren't|don't|didn't|less|without|barely|hardly)$/;
function wordsIn(note) {
  const toks = String(note || "").toLowerCase().match(/#?[a-z][a-z'’-]*/g) || [];
  const out = [];
  toks.forEach((w, i) => {
    let label = null;
    if (w[0] === "#") {
      const raw = w.slice(1).replace(/[^a-z-]/g, "");
      if (raw.length >= 2 && raw.length <= 24) label = LEX[raw] || raw[0].toUpperCase() + raw.slice(1);
    } else if (LEX[w] && !NOT.test(toks[i - 1] || "") && !NOT.test(toks[i - 2] || "")) label = LEX[w];
    if (label && !out.includes(label)) out.push(label);
  });
  return out;
}
const ownWords = () => active().settings.words || [];
const WX = { sunny: "Clear and sunny", spells: "Sunny spells", cloudy: "Overcast", showers: "Showers", stormy: "Stormy" };
const WXWHY = {
  sunny: "mood, energy and focus all expected high.",
  spells: "a good day likely, with a dip or two.",
  cloudy: "a middling day. Fine for routine, heavier going for hard things.",
  showers: "lower than usual. Go gently and keep plans light.",
  stormy: "a rough day likely, with low mood, energy and focus.",
};
const PHASE = {
  menstrual: { name: "Period", color: "var(--p-men)", hex: "#AC001C", now: "Oestrogen is at its lowest. In daily-diary studies this is when ADHD symptoms most often peak, and the first couple of days are usually the heaviest going.", helps: "Warmth, easy food and plans that can flex." },
  follicular: { name: "Follicular", color: "var(--p-fol)", hex: "#6FAE2E", now: "Oestrogen is rising. In the research this is the mildest stretch for ADHD symptoms, and for most people the clearest head of the cycle.", helps: "A good window for hard, boring or long-avoided jobs." },
  ovulatory: { name: "Ovulation window", color: "var(--p-ovu)", hex: "#E8891C", now: "Energy usually peaks around now, with a restless edge. Studies link the days just after ovulation to more hyperactivity and impulsivity.", helps: "Pour it into making things, and sleep on big decisions and purchases." },
  luteal: { name: "Luteal", color: "var(--p-lut)", hex: "#7B55B8", now: "Progesterone takes over. Energy starts coming down from its peak, though it is often still good in the first few days, and for many people this middle stretch is steadier than the days either side of it.", helps: "Lists, routines and earlier nights do more than willpower here." },
  premenstrual: { name: "Premenstrual", color: "var(--p-pre)", hex: "#16181A", now: "Oestrogen is dropping. Focus, patience and mood can all run thin, and strong premenstrual mood dips are much more common with ADHD.", helps: "Fewer demands, regular food, extra patience. This week's feelings are weather, and weather passes." },
};

/* ---------- weather, built from the hand-drawn clouds, raindrops, hearts and numbers ---------- */
const A = (n) => `assets/${n}${n === "logo" ? ".jpg" : ".webp"}`;
// [drawing, left %, top %, width %] inside a square
const ICONS = {
  sunny: [["sun", 6, 6, 88]],
  spells: [["sun", 40, 0, 60], ["c14", 0, 30, 72]],
  cloudy: [["c10", 36, 10, 64], ["c11", 0, 36, 82]],
  showers: [["c2", 4, 2, 92], ["r1", 20, 60, 13], ["r8", 45, 66, 12], ["r0", 68, 60, 15]],
  stormy: [["c3", 0, 0, 100], ["bolt", 38, 48, 30], ["r3", 12, 62, 12], ["r7", 76, 62, 11]],
};
const GUST = ["gust", 0, 82, 52];
const parts = (type, windy) => (windy ? [...ICONS[type], GUST] : ICONS[type]);
function icon(type, windy) {
  return `<span class="wx" aria-hidden="true">${parts(type, windy).map(([n, x, y, w]) => `<img src="${A(n)}" alt="" style="left:${x}%;top:${y}%;width:${w}%">`).join("")}</span>`;
}
// numbers in the hand-drawn digits, with the real number kept for screen readers
const hnum = (n) => `<span class="hn"><span class="vh">${n}</span>${String(n).split("").map((d) => `<i class="hd hd-${d}" aria-hidden="true"></i>`).join("")}</span>`;

// The big sky at the top: [drawing, left %, top %, width %, drift seconds]
const SCENES = {
  sunny: { sun: [60, 4, 27], clouds: [["c14", 5, 34, 24, 12], ["c16", 26, 72, 30, 15]] },
  spells: { sun: [66, 2, 22], clouds: [["c10", 3, 12, 30, 13], ["c14", 44, 26, 28, 11], ["c1", 14, 60, 28, 15]] },
  cloudy: { clouds: [["c11", 3, 6, 25, 12], ["c10", 33, 2, 30, 14], ["c1", 67, 12, 30, 11], ["c5", 13, 54, 34, 15], ["c16", 52, 66, 42, 13]] },
  showers: { rain: 11, clouds: [["c2", 5, 2, 27, 12], ["c9", 35, 0, 36, 14], ["c1", 70, 8, 28, 11]] },
  stormy: { rain: 13, bolt: true, clouds: [["c3", 3, 0, 31, 12], ["c12", 37, -6, 19, 15], ["c7", 55, 4, 40, 13], ["c15", 82, 30, 17, 11]] },
};
const RAIN = ["r0", "r1", "r2", "r8", "r4", "r11", "r3", "r7"];
function boltPath(seed) {
  // a jagged channel with one fork, drawn fresh for each day
  let x = seed;
  const R = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const jag = (x0, y0, x1, y1, n) => {
    const p = [[x0, y0]];
    for (let i = 1; i < n; i++) p.push([x0 + ((x1 - x0) * i) / n + (R() - 0.5) * 9, y0 + ((y1 - y0) * i) / n + (R() - 0.5) * 4]);
    p.push([x1, y1]);
    return p;
  };
  const main = jag(58 + R() * 8, 26, 40 + R() * 22, 100, 9);
  const k = main[4];
  const fork = jag(k[0], k[1], k[0] + (R() < 0.5 ? -1 : 1) * (14 + R() * 10), Math.min(96, k[1] + 30), 5);
  const d = (p) => "M" + p.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join("L");
  return d(main) + d(fork);
}
function scene(type, windy, seed) {
  const sc = SCENES[type];
  let h = "";
  if (sc.sun) h += `<img class="sun" src="${A("sun")}" alt="" style="left:${sc.sun[0]}%;top:${sc.sun[1]}%;width:${sc.sun[2]}%">`;
  if (sc.bolt) {
    const d = boltPath(seed);
    h += `<div class="flash"></div><svg class="bolt" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${d}" stroke="#BFE3FF" stroke-width="9" opacity=".55" vector-effect="non-scaling-stroke"/><path d="${d}" stroke="#101214" stroke-width="5" vector-effect="non-scaling-stroke"/><path d="${d}" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  }
  for (let i = 0; i < (sc.rain || 0); i++) {
    const left = 6 + ((i * 37) % 86);
    h += `<img class="rd" src="${A(RAIN[i % RAIN.length])}" alt="" style="left:${left}%;width:${3.2 + (i % 3) * 0.5}%;--t:${1.3 + (i % 4) * 0.22}s;--d:${-(i * 0.37).toFixed(2)}s;--y:${38 + ((i * 53) % 50)}%">`;
  }
  for (const [n, x, y, w, t] of sc.clouds) h += `<img class="cl" src="${A(n)}" alt="" style="left:${x}%;top:${y}%;width:${w}%;--t:${t}s;--d:${-(x % 7)}s">`;
  if (windy) h += `<img src="${A("gust")}" alt="" style="left:6%;bottom:6%;width:22%">`;
  return `<div class="scene" aria-hidden="true">${h}</div>`;
}

/* ---------- state ---------- */
const LS = "cycle-weather:v1";
const S = {
  sync: "connecting", // connecting | shared | device
  db: null,
  readOnly: false,
  remote: { logs: {}, settings: {} },
  local: { logs: {}, settings: {} },
  draft: null,
  month: null,
  pick: null,
  view: null, // a day picked for the big sky; null means today
  prefs: {}, // who is pinged about what (hosted version only)
  pings: null,
  range: { kind: "month", anchor: "", tag: "" },
};
const today = () => E.todayISO();
const active = () => (S.sync === "shared" ? S.remote : S.local);

const num = (v) => (typeof v === "number" && v >= 1 && v <= 5 ? Math.round(v) : undefined);
const isTime = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
function cleanEntry(d) {
  const o = { t: d && isTime(d.t) ? d.t : "" };
  if (!d || typeof d !== "object") return o;
  for (const m of E.METRICS) if (num(d[m]) !== undefined) o[m] = num(d[m]);
  if (Array.isArray(d.tags)) {
    const tags = d.tags.filter((t) => typeof t === "string").map((t) => t.slice(0, 30)).slice(0, 17);
    if (tags.length) o.tags = tags;
  }
  if (typeof d.note === "string" && d.note.trim()) o.note = d.note.trim().slice(0, 500);
  return o;
}
const hasBody = (e) => E.METRICS.some((m) => e[m] !== undefined) || (e.tags || []).length > 0 || !!e.note;
// A day holds any number of timed check-ins. The day's own mood, energy and focus are their averages,
// which is what the forecast learns from.
function clean(d) {
  const o = { entries: [] };
  if (!d || typeof d !== "object") return o;
  if (d.flow === true) o.flow = true;
  const raw = Array.isArray(d.entries) ? d.entries.slice(0, 24) : [d];
  for (const r of raw) {
    const e = cleanEntry(r);
    if (hasBody(e)) o.entries.push(e);
  }
  o.entries.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  for (const m of E.METRICS) {
    const v = o.entries.map((e) => e[m]).filter((x) => x !== undefined);
    if (v.length) o[m] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
  }
  const tags = [...new Set(o.entries.flatMap((e) => e.tags || []))];
  if (tags.length) o.tags = tags;
  const notes = o.entries.filter((e) => e.note).map((e) => (e.t && o.entries.length > 1 ? `${e.t} ${e.note}` : e.note));
  if (notes.length) o.note = notes.join(" / ");
  return o;
}
const toDoc = (date, log) => ({ date, at: new Date().toISOString(), ...(log.flow ? { flow: true } : {}), entries: log.entries });
function cleanSettings(d) {
  const o = {};
  if (!d || typeof d !== "object") return o;
  if (E.isISO(d.lastStart)) o.lastStart = d.lastStart;
  if (Number(d.cycleLength) >= 18 && Number(d.cycleLength) <= 45) o.cycleLength = Math.round(Number(d.cycleLength));
  if (Number(d.periodLength) >= 2 && Number(d.periodLength) <= 9) o.periodLength = Math.round(Number(d.periodLength));
  if (Array.isArray(d.words)) {
    const words = [...new Set(d.words.filter((w) => typeof w === "string" && w.trim()).map((w) => w.trim().slice(0, 30)))].slice(0, 60);
    if (words.length) o.words = words;
  }
  return o;
}
function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || "null");
    if (raw && typeof raw === "object") {
      for (const d of Object.keys(raw.logs || {})) if (E.isISO(d)) S.local.logs[d] = clean(raw.logs[d]);
      S.local.settings = cleanSettings(raw.settings);
    }
  } catch { /* storage can be missing: the page still works */ }
}
function saveLocal() {
  try {
    localStorage.setItem(LS, JSON.stringify(S.local));
    return true;
  } catch {
    return false;
  }
}
const emptyDraft = (date) => ({ date, time: date === E.todayISO() ? nowTime() : "12:00", editT: null, mood: null, energy: null, focus: null, flow: false, tags: [], auto: [], hand: [], note: "", dirty: false });
function draftFor(date, entry) {
  const log = active().logs[date];
  const d = emptyDraft(date);
  d.flow = !!(log && log.flow);
  if (entry) Object.assign(d, { time: entry.t || d.time, editT: entry.t, mood: entry.mood ?? null, energy: entry.energy ?? null, focus: entry.focus ?? null, tags: [...(entry.tags || [])], note: entry.note || "" });
  return d;
}

/* ---------- shared log ---------- */
const chains = {};
const queue = (key, fn) => (chains[key] = (chains[key] || Promise.resolve()).catch(() => {}).then(fn));

// Outside Claude the tracker talks to a small web API instead (see README.md): set window.CYCLE_CONFIG = { api: "/api/cycle-weather" }.
const HOST = window.CYCLE_CONFIG && typeof window.CYCLE_CONFIG.api === "string" ? window.CYCLE_CONFIG : null;
// Face ID, Touch ID, a fingerprint or the screen lock: whatever passkeys use on this device.
// Only when the page is opened directly. Inside another site's window browsers don't offer it.
const canFace = () => !!(HOST && !HOST.framed && window.PublicKeyCredential && navigator.credentials);
const viaKey = () => !!(HOST && HOST.key && !HOST.key.startsWith("s."));
const toBuf = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toB64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const credJSON = (c) => {
  const r = c.response;
  const out = { id: c.id, rawId: toB64(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {}, authenticatorAttachment: c.authenticatorAttachment || undefined, response: { clientDataJSON: toB64(r.clientDataJSON) } };
  if (r.attestationObject) {
    out.response.attestationObject = toB64(r.attestationObject);
    if (r.getTransports) out.response.transports = r.getTransports();
  } else {
    out.response.authenticatorData = toB64(r.authenticatorData);
    out.response.signature = toB64(r.signature);
    if (r.userHandle) out.response.userHandle = toB64(r.userHandle);
  }
  return out;
};
const postJSON = async (path, body) => {
  const r = await HOST.call("/" + path, { method: "POST", body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
function startSession(token) {
  HOST.key = "s." + token;
  HOST.hasPass = true;
  try {
    sessionStorage.setItem(HOST.sessionStore, HOST.key);
    localStorage.setItem(HOST.passStore, "1");
    localStorage.removeItem(HOST.keyStore); // the key is no longer kept on this device
  } catch { /* storage can be blocked: it still works until the tab closes */ }
}
async function faceSetup() {
  const o = await postJSON("auth/register-options");
  const cred = await navigator.credentials.create({
    publicKey: { ...o, challenge: toBuf(o.challenge), user: { ...o.user, id: toBuf(o.user.id) }, excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })) },
  });
  const done = await postJSON("auth/register-verify", credJSON(cred));
  startSession(done.token);
}
async function faceUnlock() {
  const o = await postJSON("auth/login-options");
  const cred = await navigator.credentials.get({ publicKey: { ...o, challenge: toBuf(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })) } });
  const done = await postJSON("auth/login-verify", credJSON(cred));
  startSession(done.token);
  S.sync = "connecting";
  S.readOnly = false;
  render();
  await connectHosted.pull();
}
async function connectHosted() {
  const url = HOST.api.replace(/\/$/, "");
  const q = HOST.project ? `?project=${encodeURIComponent(HOST.project)}` : "";
  const call = (path, init) => fetch(url + path + q, { credentials: "include", headers: { "Content-Type": "application/json", ...(HOST.key ? { Authorization: `Bearer ${HOST.key}` } : {}) }, ...init });
  HOST.call = call;
  S.db = {
    doc: (path) => ({
      set: async (body) => {
        const r = await call("/" + path, { method: "PUT", body: JSON.stringify(body) });
        if (r.status === 401 || r.status === 403) throw { code: "invalid_argument" };
        if (!r.ok) throw { code: "unavailable" };
      },
    }),
  };
  let busy = false;
  const pull = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await call("", { method: "GET" });
      if (r.status === 401 || r.status === 403) {
        try {
          if (localStorage.getItem(HOST.keyStore) === HOST.key) localStorage.removeItem(HOST.keyStore);
          if (sessionStorage.getItem(HOST.sessionStore) === HOST.key) sessionStorage.removeItem(HOST.sessionStore);
        } catch { /* nothing saved to clear */ }
        S.sync = "locked"; // no key, or the wrong one: nothing is shown and nothing is saved
        busy = false;
        return render();
      }
      if (!r.ok) throw new Error(String(r.status));
      const data = await r.json();
      // first visit with the owner's link: bring across what was logged in the Claude version
      if (HOST.importData && data.canWrite !== false && !Object.keys(data.logs || {}).length && !Object.keys(data.settings || {}).length) {
        const text = HOST.importData;
        HOST.importData = null;
        try {
          const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
          const from = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
          const put = (path, body) => call("/" + path, { method: "PUT", body: JSON.stringify(body) });
          const st = cleanSettings(from.settings);
          if (Object.keys(st).length) await put("settings/main", st);
          for (const d of Object.keys(from.logs || {})) if (E.isISO(d)) await put(`logs/${d}`, toDoc(d, clean(from.logs[d])));
          busy = false;
          return pull();
        } catch { /* a bad import is skipped; the tracker still opens */ }
      }
      const logs = {};
      for (const d of Object.keys(data.logs || {})) if (E.isISO(d)) logs[d] = clean(data.logs[d]);
      S.remote = { logs, settings: cleanSettings(data.settings) };
      S.prefs = data.prefs && typeof data.prefs === "object" ? data.prefs : {};
      S.pings = data.pings || null;
      S.readOnly = data.canWrite === false;
      const first = S.sync !== "shared";
      S.sync = "shared";
      if (first) refreshDraft();
    } catch {
      if (S.sync === "connecting") {
        S.sync = "device";
        refreshDraft();
      }
    }
    busy = false;
    render();
  };
  connectHosted.pull = pull;
  await pull();
  // Every look at the store uses up some of its free monthly allowance (10,000 reads), so an open page checks every 10 minutes,
  // and coming back to it checks only if the last look was over 2 minutes ago. Saving and reopening are not affected.
  let looked = Date.now();
  const look = (gap) => { if (!document.hidden && Date.now() - looked >= gap) { looked = Date.now(); pull(); } };
  setInterval(() => look(10 * 60000), 60000);
  document.addEventListener("visibilitychange", () => look(2 * 60000));
}
async function connect() {
  if (HOST) return connectHosted();
  const timer = setTimeout(() => {
    if (S.sync === "connecting") {
      S.sync = "device";
      refreshDraft();
      render();
    }
  }, 10000);
  let db = null;
  try {
    db = (await window.claude?.use?.("db")) ?? null;
  } catch { db = null; }
  if (!db) {
    clearTimeout(timer);
    S.sync = "device";
    refreshDraft();
    render();
    return;
  }
  S.db = db;
  let gotLogs = false;
  let gotSettings = false;
  const settle = () => {
    if (gotLogs && gotSettings && S.sync !== "shared") {
      clearTimeout(timer);
      S.sync = "shared";
      refreshDraft();
    }
    render();
  };
  const fail = () => {
    clearTimeout(timer);
    S.db = null;
    S.sync = "device";
    refreshDraft();
    render();
  };
  try {
    db.collection("logs").onSnapshot((snap) => {
      const logs = {};
      for (const d of snap.docs) if (d.exists && E.isISO(d.id)) logs[d.id] = clean(d.data());
      S.remote.logs = logs;
      if (!snap.metadata.fromCache) gotLogs = true;
      settle();
    }, fail);
    db.doc("settings/main").onSnapshot((snap) => {
      S.remote.settings = snap.exists ? cleanSettings(snap.data()) : {};
      if (!snap.metadata.fromCache) gotSettings = true;
      settle();
    }, fail);
  } catch { fail(); }
}

// Returns where it was saved: "shared", "device", "readonly" or "failed".
async function write(path, key, body, localApply) {
  if (S.sync === "locked") return "failed";
  if (S.sync === "shared" && S.db && !S.readOnly) {
    try {
      await queue(path, () => S.db.doc(path).set(body));
      return "shared";
    } catch (e) {
      if (e && e.code === "invalid_argument") {
        S.readOnly = true;
        return "readonly";
      }
      return "failed";
    }
  }
  if (S.sync === "shared") return "readonly";
  localApply();
  return saveLocal() ? "device" : "failed";
}

function refreshDraft() {
  if (!S.draft || !S.draft.dirty) S.draft = draftFor(S.draft ? S.draft.date : today());
}

/* ---------- rendering ---------- */
const model = () => E.buildModel(active().logs, active().settings, today());
const scoreFor = (M, date) => {
  const p = M.predict(date);
  if (!p) return null;
  // Today's check-ins are banked during the day and only replace the forecast once the day is over.
  const log = date < M.today ? active().logs[date] : null;
  let logged = 0;
  const score = {};
  for (const m of E.METRICS) {
    if (log && typeof log[m] === "number") {
      score[m] = log[m];
      logged++;
    } else score[m] = p.score[m];
  }
  return { p, score, logged, wx: E.weather(score, p.phase), fwx: E.weather(p.score, p.phase) };
};
const scoresText = (s) => E.METRICS.filter((m) => typeof s[m] === "number").map((m) => `${LABEL[m].toLowerCase()} ${Number(s[m]).toFixed(1)}`).join(", ");
// "Predicted vs logged" for a day that has passed or is under way
// the weather a day's check-ins add up to (anything not scored falls back to the forecast), or null if nothing was scored
function loggedWx(t, log) {
  if (!log || !E.METRICS.some((m) => typeof log[m] === "number")) return null;
  const score = {};
  for (const m of E.METRICS) score[m] = typeof log[m] === "number" ? log[m] : t.p.score[m];
  return E.weather(score, t.p.phase);
}
// the two drawings side by side: what was predicted, and what the check-ins came to
function versusArt(t, log, isToday) {
  const lw = loggedWx(t, log);
  const side = (label, wx) => `<div class="vs-side"><span class="vs-label">${label}</span>${wx ? icon(wx.type, false) + `<span>${esc(wxName(wx))}</span>` : `<span class="vs-none">Nothing logged</span>`}</div>`;
  return `<div class="vs">${side("Predicted", t.fwx)}${side(isToday ? "Logged so far" : "Logged", lw)}</div>`;
}
function versusLines(t, log, isToday) {
  const out = [`Predicted: ${wxName(t.fwx)} (${scoresText(t.p.score)}).`];
  const lw = loggedWx(t, log);
  if (lw) out.push(`Logged${isToday ? " so far" : ""}: ${wxName(lw)} (${scoresText(log)}).`);
  else if (log && log.entries.length) out.push(`Logged${isToday ? " so far" : ""}: ${logSummary(log)}.`);
  else out.push(isToday ? "Nothing logged yet today." : "Nothing logged, so the forecast stands.");
  return out;
}
const wxName = (wx) => WX[wx.type] + (wx.windy ? ", gusty" : "");
const meters = (score) =>
  `<div class="meters">${E.METRICS.map((m) => `<div class="meter"><span class="meter-name">${LABEL[m]}</span><span class="pips" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<img src="${A("h" + (i % 3))}" alt="" class="${score[m] >= i - 0.25 ? "on" : score[m] >= i - 0.75 ? "half" : "off"}">`).join("")}</span><span class="meter-num">${score[m].toFixed(1)}<span class="vh"> out of 5</span></span></div>`).join("")}</div>`;
const logLine = (log) => {
  const bits = E.METRICS.filter((m) => typeof log[m] === "number").map((m) => `${LABEL[m].toLowerCase()} ${log[m]}`);
  if (log.flow) bits.push("period");
  return bits.join(", ");
};
const entryLine = (e) => [e.t, [logLine(e), (e.tags || []).join(", "), e.note ? `“${e.note}”` : ""].filter(Boolean).join(". ")].filter(Boolean).join(" ");
const logSummary = (log) =>
  (log.entries || []).length > 1
    ? [log.flow ? "period" : "", ...log.entries.map(entryLine)].filter(Boolean).join("; ")
    : [logLine(log), (log.tags || []).join(", "), log.note ? `“${log.note}”` : ""].filter(Boolean).join(". ");
const echoText = (p) => (p.lastCycle ? `This time last cycle (${shortDate(p.lastCycle.date)}): ${logSummary(p.lastCycle.log)}` : "");
const painText = (p) => (p.pain.cycles ? `Cramps or pain logged around this point in ${p.pain.cycles} earlier ${p.pain.cycles === 1 ? "cycle" : "cycles"}${p.pain.last ? ", including the last one" : ""}.` : "");
const dayLabel = (l) => (l.late ? `Day ${l.day}` : `Day ${l.day} of ${l.len}`);
const dayLabelArt = (l) => (l.late ? `Day ${hnum(l.day)}` : `Day ${hnum(l.day)} of ${hnum(l.len)}`);

function renderStatus() {
  const el = $("status");
  if (S.sync === "connecting") el.textContent = "Loading the log…";
  else if (S.sync === "locked") el.textContent = "Locked";
  else if (S.sync === "shared") el.textContent = S.readOnly ? "Shared log. You're viewing; only the owner can save." : "Saved to the shared log";
  else el.textContent = "Can't reach the shared log. Check-ins are saved on this device only.";
}

let heroShown = "";
function setHero(sky, html) {
  const el = $("sky");
  if (html === heroShown && el.dataset.sky === sky) return; // leave the animation running
  heroShown = html;
  el.dataset.sky = sky;
  el.innerHTML = html;
}
const unlockForm = (label) => `<form class="unlock" data-unlock><label class="label" for="key-in">${label}</label><div class="row"><input type="password" id="key-in" autocomplete="off" spellcheck="false"><button class="btn" type="submit">Unlock</button></div></form>`;
function renderHero(M) {
  document.documentElement.toggleAttribute("data-locked", S.sync === "locked");
  if (S.sync === "locked") {
    const set = canFace() && HOST.hasPass;
    const face = set
      ? `<div class="row"><button class="btn" type="button" data-face="unlock">Unlock with Face ID</button><span class="msg" id="face-msg" role="status"></span></div><p class="sky-note">Or Touch ID, a fingerprint or your screen lock, whichever this device uses.</p>`
      : canFace() ? `<p class="sky-note">Face ID isn't set up on this device yet. Open your own link once, and the tracker will offer it. <button class="link" type="button" data-face="unlock">I set it up on another device</button> <span class="msg" id="face-msg" role="status"></span></p>` : "";
    const key = set ? `<details class="keyalt"><summary>Use a key instead</summary>${unlockForm("Your key or your link")}</details>` : unlockForm("Your key or your link");
    const why = viaKey() ? "That key didn't open it. Open your own link, or paste it here." : "This tracker is private. Open the link you were given, or paste it here.";
    return setHero("cloudy", scene("cloudy", false, 1) + `<div class="sky-text"><div><p class="sky-when">Cycle weather</p><h1>Locked</h1></div><p>${why}</p>${set ? face + key : key + face}</div>`);
  }
  if (!M.starts.length) {
    return setHero(
      "cloudy",
      scene("cloudy", false, 1) +
        (S.sync === "connecting"
          ? `<div class="sky-text"><div><p class="sky-when">Today</p><h1>Loading</h1></div></div>`
          : `<div class="sky-text"><div><p class="sky-when">${esc(longDate(M.today))}</p><h1>No forecast yet</h1></div><p>Add the date your last period started and the forecast begins.</p><div><button class="btn" type="button" data-go="setup-card">Add the date</button></div></div>`),
    );
  }
  const day = S.view && S.view !== M.today ? S.view : M.today; // the day on show: today unless another was picked
  const isToday = day === M.today;
  const off = E.diff(day, M.today);
  const rel = isToday ? "" : off === 1 ? "Tomorrow" : off === -1 ? "Yesterday" : off > 0 ? `In ${off} days` : `${-off} days ago`;
  const t = scoreFor(M, day);
  const { p, score, wx } = t;
  const ph = PHASE[p.phase];
  const learned = p.n
    ? `Shaped by ${p.n} of your own logged ${p.n === 1 ? "day" : "days"} around this point in earlier cycles.`
    : "A first guess from the research for now. It starts learning once a full cycle is logged.";
  const conf = off < 0 ? (t.logged ? "The hearts show what you logged that day." : "Nothing was logged that day, so the forecast stands.") : learned;
  const echo = echoText(p);
  const mine = day <= M.today ? active().logs[day] : null;
  const sofar = mine && mine.entries.length ? `<p class="sky-last">${isToday ? "Logged today" : "Logged that day"}: ${esc(mine.entries.map(entryLine).join("; "))}</p>` : "";
  const last = (echo ? `<p class="sky-last">${esc(echo)}</p>` : "") + sofar;
  const pain = painText(p) ? `<p class="sky-last">${esc(painText(p))}</p>` : "";
  // predicted against logged, for today so far and for days gone by
  const versus = off <= 0 && (mine || off < 0) ? `<p><strong>Predicted vs logged:</strong> ${esc(versusLines(t, mine, isToday).join(" "))}${isToday && mine ? " The hearts stay on the forecast until the day is over." : ""}</p>` : "";
  // a low day in a phase that is usually a good one gets low-day advice, not the phase's usual line
  const helps = /showers|stormy/.test(wx.type) && !/menstrual/.test(p.phase) ? "A low day, whatever the calendar says. Smaller tasks, regular food, and no verdicts on yourself today." : ph.helps;
  const nx = M.next;
  const next = !nx || !isToday ? "" : nx.lateBy ? `Period was expected ${nx.lateBy === 1 ? "today" : nx.lateBy - 1 + (nx.lateBy === 2 ? " day ago" : " days ago")}. Log it when it starts and the forecast resets.` : `Next period expected ${esc(shortDate(nx.date))}, in ${nx.inDays} ${nx.inDays === 1 ? "day" : "days"}.`;
  const buttons = [
    isToday ? "" : `<button class="btn" type="button" data-view="">Back to today</button>`,
    S.readOnly || off > 0 ? "" : isToday ? `<button class="btn" type="button" data-go="checkin-card">${mine && mine.entries.length ? "Add another check-in" : "Check in for today"}</button>` : `<button class="btn quiet" type="button" data-edit="${day}">${mine && mine.entries.length ? "Add a check-in to this day" : "Log this day now"}</button>`,
  ].join("");
  setHero(
    wx.type,
    scene(wx.type, wx.windy, Number(day.replace(/-/g, "")) % 9973) +
      `<div class="sky-text"><div><p class="sky-when">${rel ? `<span class="rel">${rel}</span> ` : ""}${esc(longDate(day))}</p><h1>${esc(wxName(wx))}</h1><p class="sky-day">${dayLabelArt(p.loc)}, ${esc(ph.name.toLowerCase())}</p></div>${meters(score)}<p><strong>Usual pattern:</strong> ${esc(ph.now)}</p>${versus}<p><strong>What helps:</strong> ${esc(helps)}</p>${last}${pain}<p class="sky-note">${esc(conf)} ${next}</p>${buttons ? `<div class="row">${buttons}</div>` : ""}</div>`,
  );
}

function renderWeek(M) {
  const el = $("week");
  $("legend").innerHTML = E.PHASES.map((k) => `<li style="--phase:${PHASE[k].color}"><i></i>${esc(PHASE[k].name)}</li>`).join("");
  if (!M.starts.length) {
    el.innerHTML = `<li class="none">The week appears once a period start date is saved.</li>`;
    return;
  }
  let html = "";
  for (let i = 0; i < 7; i++) {
    const d = E.addDays(M.today, i);
    const t = scoreFor(M, d);
    const shown = (S.view || M.today) === d;
    html += `<li><button type="button" data-view="${d}" aria-pressed="${shown}" class="${i ? "" : "today"}" style="--phase:${PHASE[t.p.phase].color}"><div class="wd">${i ? esc(fmt(d, { weekday: "short" })) : "Today"}</div><div class="dn">${hnum(Number(d.slice(8)))}<span>${esc(fmt(d, { month: "short" }))}</span></div>${icon(t.wx.type, t.wx.windy)}<div class="wn">${esc(wxName(t.wx))}<span class="vh">, ${esc(PHASE[t.p.phase].name)}</span></div>${t.p.pain.cycles && !(i === 0 && t.logged) ? `<div class="ache"><img src="${A("r1")}" alt="">Cramps likely</div>` : ""}</button></li>`;
  }
  el.innerHTML = html;
}

function renderCalendar(M) {
  const [y, m] = S.month.split("-").map(Number);
  const first = `${S.month}-01`;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
  $("cal-title").textContent = fmt(first, { month: "long", year: "numeric" });
  let html = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<div class="dow" aria-hidden="true">${d}</div>`).join("") + "<div></div>".repeat(lead);
  for (let i = 1; i <= days; i++) {
    const d = `${S.month}-${String(i).padStart(2, "0")}`;
    const log = active().logs[d];
    const t = M.starts.length ? scoreFor(M, d) : null;
    const past = d <= M.today;
    let mark = "";
    let say = longDate(d);
    const tip = [];
    if (t) say += `, ${PHASE[t.p.phase].name}`;
    const isToday = d === M.today;
    if (past && !isToday && log && E.METRICS.some((k) => typeof log[k] === "number")) {
      const o = E.overall({ mood: log.mood ?? 3, energy: log.energy ?? 3, focus: log.focus ?? 3 });
      // a logged day: the weather it came to, with a small heart to show it is from check-ins
      const lw = loggedWx(t, log) || t.wx;
      mark = `<span class="logged" style="--o:${(0.45 + (0.55 * (o - 1)) / 4).toFixed(2)}">${icon(lw.type, false)}<img class="lh" src="${A("h" + (i % 3))}" alt=""></span>`;
      say += `, logged: ${wxName(lw)}, ${logLine(log)}, forecast was ${wxName(t.fwx)}`;
    } else if (t && (!past || d >= M.starts[0])) {
      // no check-in: the forecast stands, drawn fainter for days gone by
      mark = past && !isToday ? `<span class="assumed">${icon(t.fwx.type, false)}</span>` : icon(t.fwx.type, false);
      say += past && !isToday ? `, nothing logged, forecast was ${wxName(t.fwx)}` : `, forecast ${wxName(t.fwx)}`;
    }
    if (t && past && d < M.starts[0] && !(log && log.entries.length)) tip.push("Before the first period on record.");
    else if (t && past) {
      tip.push("Predicted vs logged", ...versusLines(t, log, isToday));
      if (!isToday && !(log && log.entries.length)) tip.push("Tap the day to log it now.");
    } else if (t) tip.push(`${wxName(t.fwx)}: ${WXWHY[t.fwx.type]}${t.fwx.windy ? " Gusty means restless, impulsive energy." : ""}`);
    const bled = log && log.flow;
    const guess = !bled && t && t.p.phase === "menstrual";
    const flow = bled ? `<img class="flow" src="${A("r1")}" alt="">` : guess ? `<img class="flow guess" src="${A("r1")}" alt="">` : "";
    if (bled) tip.push("Raindrop: period day, as logged.");
    else if (guess) {
      say += past ? ", period expected, not logged" : ", period expected";
      tip.push(past ? "Faint raindrop: a period day by the dates, not logged." : "Faint raindrop: period expected.");
    }
    if (t) tip.push(`${dayLabel(t.p.loc)}, ${PHASE[t.p.phase].name.toLowerCase()}.`);
    if (t && t.p.pain.cycles && !past) tip.push("Cramps likely, going by earlier cycles.");
    html += `<button type="button" data-day="${d}" class="${d === M.today ? "today" : ""}" aria-pressed="${S.pick === d}" aria-label="${esc(say)}" data-tip="${esc([shortDate(d), ...tip].join("\n"))}" style="${t ? `--phase:${PHASE[t.p.phase].color}` : ""}">${hnum(i)}${mark}${flow}</button>`;
  }
  $("cal").innerHTML = html + `<div class="tip caltip" id="caltip" role="tooltip" hidden></div>`;
  renderDetail(M);
}

function renderDetail(M) {
  const el = $("detail");
  const d = S.pick;
  if (!d) {
    el.innerHTML = `<p class="note">Tap a day to see its forecast or what was logged. A weather drawing with a small heart is a logged day, showing the weather your check-ins came to. Tap it to see it next to what was predicted. A faint weather drawing is a day with nothing logged, where the forecast stands. A raindrop is a period day, faint when it is expected and not logged.</p>`;
    return;
  }
  const log = active().logs[d];
  const t = M.starts.length ? scoreFor(M, d) : null;
  const past = d <= M.today;
  let html = `<h3>${esc(longDate(d))}</h3>`;
  const isToday = d === M.today;
  if (t) html += `<p><strong>${esc(wxName(t.wx))}</strong> ${t.logged ? "as logged" : past && !isToday ? "by the forecast, nothing logged" : "forecast"}. ${esc(dayLabel(t.p.loc))}, ${esc(PHASE[t.p.phase].name.toLowerCase())}.</p>${meters(t.score)}`;
  if (t && past) html += `<p><strong>Predicted vs logged</strong></p>${versusArt(t, log, isToday)}<p>${esc(versusLines(t, log, isToday).join(" "))}</p>`;
  if (past && log && log.entries.length) html += `<p><strong>Check-ins:</strong> ${esc(logSummary(log))}</p>`;
  if (t && !past) html += `<p><strong>Usual pattern:</strong> ${esc(PHASE[t.p.phase].now)}</p>`;
  if (t && echoText(t.p)) html += `<p>${esc(echoText(t.p))}</p>`;
  if (t && painText(t.p)) html += `<p>${esc(painText(t.p))}</p>`;
  if (past && !S.readOnly) html += `<div><button class="btn quiet" type="button" data-edit="${d}">${log && log.entries.length ? "Add a check-in to this day" : isToday ? "Check in for today" : "Log this day now"}</button></div>`;
  el.innerHTML = html;
}

function renderCheckin(force) {
  const d = S.draft;
  const date = $("ci-date");
  date.max = today();
  if (date.value !== d.date) date.value = d.date;
  const time = $("ci-time");
  if (force || (document.activeElement !== time && time.value !== d.time)) time.value = d.time;
  for (const m of E.METRICS) for (const b of document.querySelectorAll(`[data-scale="${m}"]`)) b.setAttribute("aria-pressed", String(Number(b.dataset.v) === d[m]));
  const known = [...FEELS, ...TAGS];
  const feels = [...new Set([...FEELS, ...ownWords(), ...d.tags.filter((t) => !known.includes(t))])];
  const fsig = feels.join("|") + "#" + ownWords().join("|");
  if ($("feels").dataset.sig !== fsig) {
    $("feels").dataset.sig = fsig;
    $("feels").innerHTML = feels.map((t) => `<button type="button" data-tag="${esc(t)}" aria-pressed="false"${FEELS.includes(t) || ownWords().includes(t) ? "" : ' class="new" title="New word, kept when you save"'}>${esc(t)}</button>`).join("");
  }
  for (const b of document.querySelectorAll("[data-tag]")) b.setAttribute("aria-pressed", String(b.dataset.tag === "__flow" ? d.flow : d.tags.includes(b.dataset.tag)));
  const note = $("ci-note");
  if (force || (document.activeElement !== note && note.value !== d.note)) note.value = d.note;
  const off = S.readOnly;
  const log = active().logs[d.date];
  const list = log ? log.entries : [];
  $("ci-day").innerHTML = list.length
    ? `<span class="label">Already logged ${d.date === today() ? "today" : esc(shortDate(d.date))}</span><ul class="entries">${list.map((e) => `<li${d.editT === e.t ? ' class="editing"' : ""}><span>${esc(entryLine(e))}</span>${off ? "" : `<span class="row"><button type="button" class="link" data-entry="${esc(e.t)}" data-act="edit">Edit</button><button type="button" class="link" data-entry="${esc(e.t)}" data-act="remove">Remove</button></span>`}</li>`).join("")}</ul>`
    : "";
  for (const n of $("checkin").querySelectorAll("button,input,textarea")) n.disabled = off;
  $("ci-save").textContent = d.editT !== null ? "Update check-in" : "Save check-in";
  if (off) $("ci-msg").textContent = "Only the owner of this page can save check-ins.";
}

function shareText(M) {
  if (!M.starts.length) return "";
  const t = scoreFor(M, M.today);
  const ph = PHASE[t.p.phase];
  const r = (n) => (Math.round(n * 10) / 10).toString();
  const lines = [
    `Cycle weather for ${longDate(M.today)}: ${wxName(t.wx)}.`,
    `${dayLabel(t.p.loc)}, ${ph.name.toLowerCase()}. Mood ${r(t.score.mood)}, energy ${r(t.score.energy)}, focus ${r(t.score.focus)} out of 5 (forecast).`,
    ...(active().logs[M.today] && active().logs[M.today].entries.length ? [`Logged so far today: ${active().logs[M.today].entries.map(entryLine).join("; ")}`] : []),
    `What helps: ${ph.helps}`,
    ...[echoText(t.p), painText(t.p)].filter(Boolean),
    "",
    "Week ahead: " + [1, 2, 3, 4, 5, 6].map((i) => {
      const d = E.addDays(M.today, i);
      return `${fmt(d, { weekday: "short" })} ${WX[scoreFor(M, d).wx.type].toLowerCase()}`;
    }).join(", ") + ".",
  ];
  const aches = [1, 2, 3, 4, 5, 6].map((i) => E.addDays(M.today, i)).filter((d) => M.predict(d).pain.cycles).map((d) => fmt(d, { weekday: "short" }));
  if (aches.length) lines.push(`Cramps likely, going by earlier cycles: ${aches.join(", ")}.`);
  if (M.next && M.next.date) lines.push(`Next period expected ${shortDate(M.next.date)}.`);
  return lines.join("\n");
}

function logRows() {
  const logs = active().logs;
  return Object.keys(logs).filter((d) => logs[d].entries.length || logs[d].flow).sort().reverse();
}
function renderPatterns(M) {
  const pt = E.patterns(M);
  const el = $("patterns");
  let html = "";
  if (pt.total < 5) {
    html = `<p class="lede">${pt.total ? `${pt.total} ${pt.total === 1 ? "day" : "days"} logged so far. ` : ""}Patterns need a few weeks of check-ins. After one full cycle, each forecast starts pulling from what happened on the same days last time.</p>`;
  } else {
    html = `<p class="lede">${pt.total} days logged across ${Math.max(1, M.starts.length)} ${M.starts.length === 1 ? "cycle" : "cycles"}. Working cycle length: ${M.L} days.</p>`;
    if (pt.phases.length) {
      html += `<table><thead><tr><th>Phase</th><th class="n">Days</th><th class="n">Mood</th><th class="n">Energy</th><th class="n">Focus</th></tr></thead><tbody>${pt.phases.map((r) => `<tr><td>${esc(PHASE[r.phase].name)}</td><td class="n">${r.n}</td>${E.METRICS.map((k) => `<td class="n">${r[k] === null ? "" : r[k].toFixed(1)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      if (pt.phases.length > 1) {
        const by = [...pt.phases].filter((r) => r.mood !== null).sort((a, b) => a.mood - b.mood);
        if (by.length > 1) html += `<ul class="plain"><li>Lowest mood so far: ${esc(PHASE[by[0].phase].name.toLowerCase())} days, averaging ${by[0].mood.toFixed(1)}.</li><li>Highest: ${esc(PHASE[by[by.length - 1].phase].name.toLowerCase())} days, averaging ${by[by.length - 1].mood.toFixed(1)}.</li></ul>`;
      }
    }
    if (pt.tags.length) html += `<ul class="plain">${pt.tags.map((t) => `<li>On “${esc(t.tag)}” days, mood runs ${Math.abs(t.delta).toFixed(1)} ${t.delta < 0 ? "lower" : "higher"} than other days (${t.n} days).</li>`).join("")}</ul>`;
  }
  el.innerHTML = html;
  const logs = active().logs;
  const rows = logRows().slice(0, 14);
  $("log-list").innerHTML = rows.length
    ? rows.map((d) => `<li><span class="when">${esc(shortDate(d))}</span>${logs[d].flow ? " period" : ""}${logs[d].entries.map((e) => `<br>${esc(entryLine(e))}`).join("")}</li>`).join("")
    : `<li class="note">No check-ins yet.</li>`;
}

let setupShown = "";
function renderSetup(M) {
  const s = active().settings;
  const sig = JSON.stringify(s) + S.sync;
  const form = $("setup");
  if (sig !== setupShown && !form.contains(document.activeElement)) {
    setupShown = sig;
    $("set-start").value = s.lastStart || "";
    $("set-len").value = s.cycleLength || 27;
    $("set-flow").value = s.periodLength || 5;
  }
  $("set-start").max = today();
  $("words-card").hidden = !ownWords().length;
  $("own-words").innerHTML = ownWords().length
    ? `<span class="label">Words it has learned</span><div class="chips">${ownWords().map((w) => `<span class="own">${esc(w)}${S.readOnly ? "" : `<button type="button" class="link" data-forget="${esc(w)}" aria-label="Forget ${esc(w)}">Forget</button>`}</span>`).join("")}</div><p class="note">Forgetting a word takes it off the check-in. Days already logged with it keep it.</p>`
    : "";
  for (const n of form.querySelectorAll("button,input")) n.disabled = S.readOnly;
  $("setup-lede").textContent = M.starts.length > 1 ? `The forecast counts from the first day of a period. ${M.starts.length} period starts on record; working cycle length ${M.L} days.` : "The forecast counts from the first day of a period. After this, marking “Period” in a check-in keeps it up to date.";
}

/* ---------- pings: what the Vibe Lab is asked to notify about (hosted version only) ---------- */
const PINGS = [
  ["phase", "When the phase changes, including a period starting"],
  ["daily", "A forecast every morning"],
  ["rough", "Two days before a rough patch"],
  ["cramps", "The day before cramps are likely"],
  ["low", "When a low mood is logged"],
  ["comment", "When a comment or note is added"],
];
const PING_DEFAULTS = { phase: true, daily: false, rough: false, cramps: false, low: false, comment: false };
const pingPrefs = () => ({ ...PING_DEFAULTS, ...(S.prefs.viewer || {}) });
// What the Vibe Lab answered to a ping, in plain words. Only the status code and its "error" text are ever kept.
const PING_KINDS = { phase: "Phase change", daily: "Morning forecast", rough: "Rough patch ahead", cramps: "Cramps likely", low: "Low mood", comment: "New comment", reminder: "Check-in reminder", test: "Test ping" };
function pingAnswer(p) {
  const s = Number(p && p.status) || 0, said = p && p.error ? String(p.error) : "";
  if (s >= 200 && s < 300) return "Delivered";
  if (!s) return `Not sent: ${said || "the Vibe Lab couldn't be reached"}`;
  const why = s === 401 ? "the shared secret doesn't match the one the Vibe Lab has" : s === 429 ? "too many pings this hour" : s === 413 ? "the message was too long" : s >= 300 && s < 400 ? "the address has to be the www one" : s >= 500 ? "a problem on the Vibe Lab's side" : said || "the Vibe Lab didn't accept it";
  return `Not delivered (${s}): ${why}`;
}
const pingWhen = (at) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
function renderPingLog(log) {
  const runs = (log && log.runs) || {}, list = (log && log.list) || [];
  const ran = (job, name) => (runs[job] && runs[job].at ? `${name} job last ran ${pingWhen(runs[job].at)}${runs[job].connected === false ? " (nothing sent: no address was saved)" : `: ${runs[job].sent || 0} sent${runs[job].failed ? `, ${runs[job].failed} not delivered` : ""}`}.` : `${name} job: no run noted yet.`);
  $("pinglog-runs").textContent = `${ran("morning", "Morning")} ${ran("evening", "Evening")}`;
  $("pinglog-list").innerHTML = list.length
    ? list.map((p) => `<li${Number(p.status) >= 200 && Number(p.status) < 300 ? "" : ' class="bad"'}><span>${esc(pingWhen(p.at))}</span> · ${esc(PING_KINDS[p.kind] || "Ping")}${p.to === "owner" ? " (to me)" : ""} · ${esc(pingAnswer(p))}</li>`).join("")
    : `<li class="note">Nothing has been sent since this record began.</li>`;
}
function renderPings() {
  const card = $("pings-card");
  const on = !!(HOST && S.sync === "shared" && S.pings);
  card.hidden = !on;
  if (!on) return;
  const p = pingPrefs();
  const list = $("pings-list");
  if (!list.children.length) list.innerHTML = PINGS.map(([k, label]) => `<label class="check"><input type="checkbox" data-ping="${k}"> ${esc(label)}</label>`).join("");
  if (!card.contains(document.activeElement)) {
    for (const box of list.querySelectorAll("[data-ping]")) box.checked = !!p[box.dataset.ping];
    $("ping-reminder").checked = (S.prefs.owner || {}).reminder !== false;
    $("ping-phase-me").checked = (S.prefs.owner || {}).phase === true;
    $("ping-words").checked = (S.prefs.owner || {}).commentWords === true;
  }
  const chosen = PINGS.filter(([k]) => p[k]).length;
  $("pings-sum").textContent = chosen ? `Pings to send: ${chosen} chosen` : "Pings to send: none chosen";
  const last = S.pings.last, missed = !!(last && !(Number(last.status) >= 200 && Number(last.status) < 300));
  // the plain line, and (for Lauren only) a warning when pings aren't getting through, so a failure is never silent
  const plain = S.pings.connected ? "Connected to the Vibe Lab. Morning pings go out between half past seven and half past eight, and the others as they happen." : S.readOnly ? "Not connected to the Vibe Lab yet. Choices are saved now, and pings start once it's connected." : "Choices are saved now, and pings start once the Vibe Lab is connected.";
  const warn = S.readOnly ? "" : !S.pings.connected ? "Not connected to the Vibe Lab: no address is saved, so no pings are going out. Add it under “Connect the Vibe Lab” below." : missed ? `The last ping didn't get through (${pingWhen(last.at)}). ${pingAnswer(last)}. See “Recent pings” below.` : "";
  $("pings-lede").innerHTML = (warn ? `<span class="warn">${esc(warn)}</span> ` : "") + esc(plain);
  $("ping-reminder").disabled = $("ping-phase-me").disabled = $("ping-words").disabled = S.readOnly;
  $("ping-words").closest("label").hidden = S.readOnly;
  $("hook-box").hidden = $("pinglog-box").hidden = S.readOnly;
}
function renderPending() {
  const el = $("pending");
  $("owner-unlock").hidden = !(HOST && S.sync === "shared" && S.readOnly);
  $("set-export").hidden = !(HOST && S.sync === "shared" && !S.readOnly);
  const n = Object.keys(S.local.logs).length;
  const face = S.sync === "shared" && canFace() && viaKey() && !HOST.hasPass
    ? `<div class="banner"><span>This device opens the tracker with a saved key. Switch it to Face ID, and the key is no longer kept here.</span><span class="row"><button class="btn" type="button" data-face="setup">Set up Face ID</button><span class="msg" id="face-msg" role="status"></span></span></div>`
    : "";
  if (S.sync !== "shared" || S.readOnly || (!n && !S.local.settings.lastStart)) {
    if (el.dataset.shown !== face) el.innerHTML = el.dataset.shown = face;
    return;
  }
  el.dataset.shown = "";
  el.innerHTML = face + `<div class="banner"><span>${n ? `${n} ${n === 1 ? "check-in" : "check-ins"} saved on this device ${n === 1 ? "isn't" : "aren't"} in the shared log yet.` : "Settings saved on this device aren't in the shared log yet."}</span><button class="btn quiet" type="button" id="pending-add">Add to the shared log</button></div>`;
}

function render() {
  const M = model();
  renderStatus();
  renderHero(M);
  renderPending();
  renderWeek(M);
  renderCheckin(false);
  renderCalendar(M);
  renderPings();
  renderBack(M);
  $("share-text").textContent = shareText(M) || "The forecast appears here once a period start date is saved.";
  $("share-copy").disabled = !M.starts.length;
  renderPatterns(M);
  renderSetup(M);
}

/* ---------- looking back: a line graph and summaries by month, three months or year ---------- */
const SERIES = [["mood", "#AC001C"], ["energy", "#2A6FB0"], ["focus", "#6B8F1A"]];
const ym = (y, m) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
function rangeOf(r) {
  const [y, m] = r.anchor.split("-").map(Number);
  const end = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  if (r.kind === "year") return { from: `${y}-01-01`, to: `${y}-12-31`, title: String(y) };
  if (r.kind === "quarter") {
    const a = ym(y, m - 3);
    return { from: `${a}-01`, to: end(y, m), title: `${fmt(a + "-01", { month: "short" })} to ${fmt(r.anchor + "-01", { month: "short", year: "numeric" })}` };
  }
  return { from: `${r.anchor}-01`, to: end(y, m), title: fmt(r.anchor + "-01", { month: "long", year: "numeric" }) };
}
const meanOf = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const one = (n) => (n === null ? "" : n.toFixed(1));
function backPoints(R, kind) {
  const logs = active().logs;
  const n = E.diff(R.to, R.from) + 1;
  const daily = [];
  for (let i = 0; i < n; i++) {
    const d = E.addDays(R.from, i);
    const l = logs[d];
    if (l && E.METRICS.some((m) => typeof l[m] === "number")) daily.push({ i, date: d, label: shortDate(d), mood: l.mood ?? null, energy: l.energy ?? null, focus: l.focus ?? null });
  }
  if (kind !== "year") return { n, pts: daily, gap: 4, weekly: false };
  const weeks = {};
  for (const p of daily) (weeks[Math.floor(p.i / 7)] = weeks[Math.floor(p.i / 7)] || []).push(p);
  const pts = Object.keys(weeks).map(Number).sort((a, b) => a - b).map((w) => {
    const g = weeks[w];
    const o = { i: w * 7 + 3, date: E.addDays(R.from, w * 7), label: `Week of ${fmt(E.addDays(R.from, w * 7), { day: "numeric", month: "short" })}` };
    for (const m of E.METRICS) o[m] = meanOf(g.map((p) => p[m]).filter((v) => v !== null));
    return o;
  });
  return { n, pts, gap: 15, weekly: true };
}
let backData = null;
function renderChart() {
  const el = $("chart");
  const R = rangeOf(S.range);
  const { n, pts, gap, weekly } = backPoints(R, S.range.kind);
  const logs = active().logs;
  const W = Math.max(280, el.clientWidth || 600), H = 250, L = 26, Rr = 62, T = 12, B = 34;
  const X = (i) => L + ((W - L - Rr) * i) / Math.max(1, n - 1);
  const Y = (v) => T + ((H - T - B) * (5 - v)) / 4;
  let g = "";
  for (let v = 1; v <= 5; v++) g += `<line x1="${L}" x2="${W - Rr}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(22,24,26,.12)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  for (let i = 0; i < n; i++) {
    const d = E.addDays(R.from, i);
    const day = Number(d.slice(8));
    const tick = S.range.kind === "month" ? day === 1 || day % 7 === 0 : day === 1;
    if (tick) g += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${S.range.kind === "month" ? day : esc(fmt(d, { month: "short" }))}</text>`;
    if (logs[d] && logs[d].flow) g += `<image href="${A("r1")}" x="${X(i) - 3}" y="${H - B + 3}" width="6" height="13"/>`;
  }
  const tag = S.range.tag;
  let marked = 0;
  if (tag) {
    for (let i = 0; i < n; i++) {
      const l = logs[E.addDays(R.from, i)];
      if (!l || !(l.tags || []).includes(tag)) continue;
      marked++;
      g += `<line x1="${X(i)}" x2="${X(i)}" y1="${T}" y2="${H - B}" stroke="rgba(22,24,26,.22)" stroke-dasharray="3 3"/><rect x="${X(i) - 4}" y="${T - 4}" width="8" height="8" fill="#16181A" stroke="#FBFAF6" stroke-width="1.5" transform="rotate(45 ${X(i)} ${T})"/>`;
    }
  }
  const ends = [];
  for (const [m, col] of SERIES) {
    let d = "";
    let prev = null;
    const use = pts.filter((p) => p[m] !== null);
    for (const p of use) {
      d += `${prev && p.i - prev.i <= gap ? "L" : "M"}${X(p.i).toFixed(1)} ${Y(p[m]).toFixed(1)}`;
      prev = p;
    }
    if (d) g += `<path d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (use.length <= 45) for (const p of use) g += `<circle cx="${X(p.i).toFixed(1)}" cy="${Y(p[m]).toFixed(1)}" r="4" fill="${col}" stroke="#FBFAF6" stroke-width="2"/>`;
    if (prev) ends.push({ m, col, x: X(prev.i), y: Y(prev[m]) });
  }
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  for (const e of ends) g += `<text class="endlab" x="${Math.min(W - Rr + 8, e.x + 9)}" y="${e.y + 4}">${LABEL[e.m]}</text>`;
  g += `<line id="hair" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#16181A" stroke-width="1" visibility="hidden"/>`;
  el.innerHTML = pts.length || marked
    ? `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${g}</svg><div class="tip" id="tip" hidden></div>`
    : `<p class="note" style="padding:2rem 0">Nothing logged in ${esc(R.title)}${R.from > today() ? "" : " yet"}. The lines appear as check-ins come in.</p>`;
  el.setAttribute("aria-label", pts.length ? `Line graph of mood, energy and focus, each out of 5, ${weekly ? "week by week" : "day by day"} for ${R.title}. The same numbers are in the table below.` : `No check-ins in ${R.title}.`);
  backData = { pts, X, W, Rr, at: -1 };
  $("back-keys").innerHTML = SERIES.map(([m, col]) => `<li><i style="--k:${col}"></i>${LABEL[m]}</li>`).join("") + `<li><img src="${A("r1")}" alt="">Period day</li>` + (tag ? `<li><b class="dia"></b>${esc(tag)}</li>` : "") + (weekly ? "<li>Weekly averages</li>" : "");
  $("back-table").innerHTML = pts.length ? `<table><thead><tr><th>${weekly ? "Week" : "Day"}</th><th class="n">Mood</th><th class="n">Energy</th><th class="n">Focus</th></tr></thead><tbody>${pts.map((p) => `<tr><td>${esc(p.label)}</td>${E.METRICS.map((m) => `<td class="n">${one(p[m])}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "";
}
function chartAt(k) {
  const tip = $("tip"), hair = document.getElementById("hair");
  if (!backData || !tip || !backData.pts.length) return;
  backData.at = k;
  if (k < 0) {
    tip.hidden = true;
    hair.setAttribute("visibility", "hidden");
    return;
  }
  const p = backData.pts[k], x = backData.X(p.i);
  hair.setAttribute("x1", x);
  hair.setAttribute("x2", x);
  hair.setAttribute("visibility", "visible");
  tip.textContent = "";
  const head = document.createElement("div");
  head.textContent = p.label;
  tip.append(head);
  for (const [m, col] of SERIES) {
    if (p[m] === null) continue;
    const row = document.createElement("div"), key = document.createElement("i"), val = document.createElement("b");
    key.style.setProperty("--k", col);
    val.textContent = one(p[m]);
    row.append(key, val, ` ${LABEL[m].toLowerCase()}`);
    tip.append(row);
  }
  tip.hidden = false;
  const scale = $("chart").clientWidth / backData.W;
  const left = x * scale;
  tip.style.left = left > $("chart").clientWidth / 2 ? "" : `${left + 10}px`;
  tip.style.right = left > $("chart").clientWidth / 2 ? `${$("chart").clientWidth - left + 10}px` : "";
}
function renderBack(M) {
  const R = rangeOf(S.range);
  $("back-title").textContent = R.title;
  for (const b of document.querySelectorAll("[data-range]")) b.setAttribute("aria-pressed", String(b.dataset.range === S.range.kind));
  $("back-next").disabled = E.addDays(R.to, 1) > today();
  renderChart();
  const logs = active().logs;
  const days = Object.keys(logs).filter((d) => d >= R.from && d <= R.to && E.isISO(d)).sort();
  const scored = days.filter((d) => E.METRICS.some((m) => typeof logs[d][m] === "number"));
  const el = $("back-summary");
  const sel = $("back-tag");
  const words = [...new Set([...FEELS, ...ownWords(), ...TAGS, ...Object.keys(logs).flatMap((d) => logs[d].tags || [])])];
  const sig = words.join("|");
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.textContent = "";
    for (const w of ["", ...words]) {
      const o = document.createElement("option");
      o.value = w;
      o.textContent = w || "Nothing";
      sel.append(o);
    }
  }
  if (document.activeElement !== sel) sel.value = words.includes(S.range.tag) ? S.range.tag : "";
  if (!days.length) {
    el.innerHTML = "";
    return;
  }
  let tagHtml = "";
  const tag = S.range.tag;
  if (tag) {
    const logged = days.filter((d) => logs[d].entries.length);
    const hit = logged.filter((d) => (logs[d].tags || []).includes(tag));
    const phaseOfDay = (d) => { const l = M.loc(d); return l ? E.phaseOf(l.day, l.len, M.P) : null; };
    const rows = E.PHASES.map((p) => { const all = logged.filter((d) => phaseOfDay(d) === p); const n = all.filter((d) => hit.includes(d)).length; return { p, n, of: all.length, share: all.length ? n / all.length : 0 }; }).filter((r) => r.of);
    tagHtml = `<h3 class="sub">“${esc(tag)}” in ${esc(R.title)}</h3>`;
    if (!hit.length) tagHtml += `<p class="lede">Not logged in this stretch.</p>`;
    else {
      const top = [...rows].sort((a, b) => b.share - a.share)[0];
      const months = {};
      for (const d of hit) months[d.slice(0, 7)] = (months[d.slice(0, 7)] || 0) + 1;
      const busiest = Object.keys(months).sort((a, b) => months[b] - months[a])[0];
      const times = hit.flatMap((d) => logs[d].entries.filter((e) => (e.tags || []).includes(tag) && e.t).map((e) => Number(e.t.slice(0, 2))));
      const part = times.length ? [["mornings", times.filter((h) => h < 12).length], ["afternoons", times.filter((h) => h >= 12 && h < 18).length], ["evenings", times.filter((h) => h >= 18).length]].sort((a, b) => b[1] - a[1])[0] : null;
      const li = [`Logged on ${hit.length} of ${logged.length} logged days.`];
      if (rows.length) li.push(top.n ? `Most often on ${PHASE[top.p].name.toLowerCase()} days: ${top.n} of ${top.of} (${Math.round(top.share * 100)}%).${rows.length < 3 || logged.length < 20 ? " Early days, so treat this as a hint." : ""}` : "No cycle dates saved for these days, so there is no phase split yet.");
      if (S.range.kind !== "month" && Object.keys(months).length > 1) li.push(`Busiest month: ${fmt(busiest + "-01", { month: "long" })} (${months[busiest]} ${months[busiest] === 1 ? "day" : "days"}).`);
      if (part && times.length >= 3) li.push(`Mostly in the ${part[0]} (${part[1]} of ${times.length} timed check-ins).`);
      tagHtml += `<ul class="sumlist">${li.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
      if (rows.length) tagHtml += `<table><thead><tr><th>Phase</th><th class="n">Days with it</th><th class="n">Logged days</th><th class="sh">Share</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(PHASE[r.p].name)}</td><td class="n">${r.n}</td><td class="n">${r.of}</td><td class="sh"><span class="bar"><i style="width:${Math.round(r.share * 100)}%"></i></span> ${Math.round(r.share * 100)}%</td></tr>`).join("")}</tbody></table>`;
    }
    tagHtml += `<h3 class="sub">Everything in ${esc(R.title)}</h3>`;
  }
  const avg = (list, m) => meanOf(list.map((d) => logs[d][m]).filter((v) => typeof v === "number"));
  const all = (d) => meanOf(E.METRICS.map((m) => logs[d][m]).filter((v) => typeof v === "number"));
  const span = Math.min(E.diff(R.to, R.from), E.diff(today(), R.from)) + 1;
  const checkins = days.reduce((a, d) => a + logs[d].entries.length, 0);
  const li = [`${scored.length} of ${span} days logged, ${checkins} ${checkins === 1 ? "check-in" : "check-ins"} in all.`];
  if (scored.length) {
    li.push(`Averages out of 5: mood ${one(avg(scored, "mood"))}, energy ${one(avg(scored, "energy"))}, focus ${one(avg(scored, "focus"))}.`);
    const by = [...scored].sort((a, b) => all(a) - all(b));
    if (by.length > 1) li.push(`Brightest day: ${shortDate(by[by.length - 1])} (${one(all(by[by.length - 1]))}). Hardest: ${shortDate(by[0])} (${one(all(by[0]))}).`);
  }
  const flow = days.filter((d) => logs[d].flow).length;
  const pain = days.filter((d) => (logs[d].tags || []).includes(E.PAIN)).length;
  const starts = M.starts.filter((d) => d >= R.from && d <= R.to).length;
  if (flow || pain) li.push(`${flow} period ${flow === 1 ? "day" : "days"}${starts ? `, ${starts} ${starts === 1 ? "period" : "periods"} started` : ""}. Cramps or pain on ${pain} ${pain === 1 ? "day" : "days"}.`);
  const tags = {};
  for (const d of days) for (const t of logs[d].tags || []) tags[t] = (tags[t] || 0) + 1;
  const top = Object.keys(tags).sort((a, b) => tags[b] - tags[a]).slice(0, 3);
  if (top.length) li.push(`Most often tagged: ${top.map((t) => `${t} (${tags[t]})`).join(", ")}.`);
  let html = tagHtml + `<ul class="sumlist">${li.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
  const row = (name, list) => `<tr><td>${esc(name)}</td><td class="n">${list.length}</td>${E.METRICS.map((m) => `<td class="n">${one(avg(list, m))}</td>`).join("")}</tr>`;
  const head = (first) => `<thead><tr><th>${first}</th><th class="n">Days</th><th class="n">Mood</th><th class="n">Energy</th><th class="n">Focus</th></tr></thead>`;
  if (S.range.kind !== "month" && scored.length) {
    const months = [...new Set(scored.map((d) => d.slice(0, 7)))];
    html += `<h3 class="sub">Month by month</h3><table>${head("Month")}<tbody>${months.map((mo) => row(fmt(mo + "-01", { month: "long", year: "numeric" }), scored.filter((d) => d.startsWith(mo)))).join("")}</tbody></table>`;
  }
  const phased = E.PHASES.map((p) => [p, M.entries.filter((e) => e.phase === p && e.date >= R.from && e.date <= R.to).map((e) => e.date)]).filter(([, l]) => l.length);
  if (phased.length > 1) html += `<h3 class="sub">By phase</h3><table>${head("Phase")}<tbody>${phased.map(([p, l]) => row(PHASE[p].name, l)).join("")}</tbody></table>`;
  el.innerHTML = html;
}

/* ---------- the forecast as one picture ---------- */
const IMG = {};
const loadImg = (n) =>
  IMG[n] ||
  (IMG[n] = new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("image"));
    i.src = A(n);
  }));
const poster = { blob: null, url: "", day: "" };
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function wrapText(ctx, text, x, y, maxW, lh, maxLines) {
  const words = text.split(/\s+/);
  let line = "";
  let n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + " " + words[i] : words[i];
    if (ctx.measureText(test).width > maxW && line) {
      n++;
      if (n === maxLines) {
        ctx.fillText(line.replace(/.{0,2}$/, "…"), x, y);
        return y + lh;
      }
      ctx.fillText(line, x, y);
      y += lh;
      line = words[i];
    } else line = test;
  }
  if (line) {
    ctx.fillText(line, x, y);
    y += lh;
  }
  return y;
}
async function makePoster(M) {
  const names = new Set(["logo", "r1", "gust", ..."0123456789".split("").map((d) => "d" + d)]);
  for (const k of Object.keys(ICONS)) for (const p of ICONS[k]) names.add(p[0]);
  const im = {};
  await Promise.all([...names].map(async (n) => { im[n] = await loadImg(n); }));
  try {
    await Promise.all([document.fonts.load('600 60px "Fraunces"'), document.fonts.load('600 24px "DM Sans"'), document.fonts.load('400 24px "DM Sans"')]);
  } catch { /* the fallback fonts will do */ }
  const W = 1080, pad = 30, gap = 10, cols = 7, rows = 4, tw = (W - 2 * pad - (cols - 1) * gap) / cols, th = 200, top = 318;
  const gridEnd = top + rows * (th + gap);
  const t0 = scoreFor(M, M.today);
  const echo = echoText(t0.p);
  const H = gridEnd + (echo ? 250 : 150);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const c = cv.getContext("2d");
  const INK = "#16181A", MUTED = "#4E5358", F = '"Fraunces", Georgia, serif', B = '"DM Sans", system-ui, sans-serif';
  c.fillStyle = "#F1EFE8";
  c.fillRect(0, 0, W, H);
  const sky = c.createLinearGradient(0, 0, 0, top - 24);
  sky.addColorStop(0, "#8C9295");
  sky.addColorStop(0.5, "#A6AAA9");
  sky.addColorStop(1, "#BCBAAF");
  c.fillStyle = sky;
  c.fillRect(0, 0, W, top - 24);
  // logo on a paper chip
  c.fillStyle = "#FAF9F5";
  rr(c, pad, 28, 204, 142, 14);
  c.fill();
  c.drawImage(im.logo, pad + 8, 34, 188, 130);
  c.fillStyle = INK;
  c.textBaseline = "alphabetic";
  c.font = `600 64px ${F}`;
  c.fillText("Cycle weather", 262, 96);
  c.font = `500 28px ${B}`;
  c.fillText(`Four weeks from ${longDate(M.today)}`, 264, 142);
  c.font = `600 34px ${B}`;
  c.fillText(`Today: ${wxName(t0.wx)}. ${dayLabel(t0.p.loc)}, ${PHASE[t0.p.phase].name.toLowerCase()}.`, pad, 226);
  c.font = `400 27px ${B}`;
  const nx = M.next;
  c.fillText(!nx ? "" : nx.lateBy ? "Period expected any day now." : `Next period expected ${longDate(nx.date)}.`, pad, 268);
  const digits = (n, xr, y, h) => {
    const ds = String(n).split("").map((d) => im["d" + d]);
    const ws = ds.map((g) => (h * g.naturalWidth) / g.naturalHeight);
    let x = xr - ws.reduce((a, b) => a + b, 0) - (ds.length - 1) * 3;
    ds.forEach((g, i) => {
      c.drawImage(g, x, y, ws[i], h);
      x += ws[i] + 3;
    });
  };
  for (let i = 0; i < cols * rows; i++) {
    const d = E.addDays(M.today, i);
    const t = scoreFor(M, d);
    const x = pad + (i % cols) * (tw + gap), y = top + Math.floor(i / cols) * (th + gap);
    const g = c.createLinearGradient(0, y, 0, y + th);
    g.addColorStop(0, "#C9CDCB");
    g.addColorStop(1, "#DAD8CE");
    c.save();
    rr(c, x, y, tw, th, 14);
    c.clip();
    c.fillStyle = g;
    c.fillRect(x, y, tw, th);
    c.fillStyle = PHASE[t.p.phase].hex;
    c.fillRect(x, y + th - 14, tw, 14);
    c.restore();
    if (i === 0) {
      c.lineWidth = 4;
      c.strokeStyle = INK;
      rr(c, x + 2, y + 2, tw - 4, th - 4, 12);
      c.stroke();
    }
    c.fillStyle = INK;
    c.font = `600 22px ${B}`;
    c.fillText(i ? fmt(d, { weekday: "short" }) : "Today", x + 10, y + 32);
    if (i === 0 || d.slice(8) === "01") {
      c.fillStyle = MUTED;
      c.font = `500 17px ${B}`;
      c.fillText(fmt(d, { month: "short" }), x + 10, y + 53);
    }
    digits(Number(d.slice(8)), x + tw - 10, y + 10, 30);
    const box = 94, bx = x + (tw - box) / 2, by = y + 54;
    for (const [n, l, tp, w] of parts(t.wx.type, false)) {
      const iw = (box * w) / 100;
      c.drawImage(im[n], bx + (box * l) / 100, by + (box * tp) / 100, iw, (iw * im[n].naturalHeight) / im[n].naturalWidth);
    }
    if (t.p.pain.cycles) {
      c.drawImage(im.r1, x + 12, y + th - 46, 11, 24);
      c.fillStyle = "#8C0017";
      c.font = `600 18px ${B}`;
      c.fillText("cramps", x + 28, y + th - 27);
    }
  }
  let y = gridEnd + 34, x = pad;
  c.font = `500 22px ${B}`;
  for (const k of E.PHASES) {
    c.fillStyle = PHASE[k].hex;
    rr(c, x, y - 18, 20, 20, 4);
    c.fill();
    c.fillStyle = INK;
    c.fillText(PHASE[k].name, x + 28, y);
    x += 28 + c.measureText(PHASE[k].name).width + 26;
  }
  y += 48;
  if (echo) {
    c.fillStyle = "#AC001C";
    c.fillRect(pad, y - 26, 6, 92);
    c.fillStyle = INK;
    c.font = `400 25px ${B}`;
    y = wrapText(c, echo, pad + 22, y, W - 2 * pad - 30, 34, 3) + 14;
    y = Math.max(y, gridEnd + 34 + 48 + 104);
  }
  c.fillStyle = MUTED;
  c.font = `400 21px ${B}`;
  c.fillText(`Made ${longDate(M.today)}. A forecast, so expect it to be wrong sometimes.`, pad, y + 6);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("picture"))), "image/png"));
}

/* ---------- actions ---------- */
function buildForm() {
  $("scales").innerHTML = E.METRICS.map((m) => `<fieldset class="field"><legend>${LABEL[m]}</legend><div class="scale">${[1, 2, 3, 4, 5].map((v) => `<button type="button" data-scale="${m}" data-v="${v}" aria-pressed="false" aria-label="${LABEL[m]} ${v} of 5">${hnum(v)}</button>`).join("")}</div><div class="ends"><span>${ENDS[m][0]}</span><span>${ENDS[m][1]}</span></div></fieldset>`).join("");
  $("feels").innerHTML = FEELS.map((t) => `<button type="button" data-tag="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join("");
  $("tags").innerHTML = `<button type="button" class="flow" data-tag="__flow" aria-pressed="false"><img src="${A("r1")}" alt="">Period</button>` + TAGS.map((t) => `<button type="button" data-tag="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join("");
}
const go = (id) => $(id).scrollIntoView({ block: "start" });
const flash = (id, text) => {
  $(id).textContent = text;
  if (text) setTimeout(() => { if ($(id).textContent === text) $(id).textContent = ""; }, 4000);
};
const SAVED = { shared: "Check-in saved", device: "Check-in saved on this device", readonly: "Only the owner of this page can save check-ins.", failed: "That didn't save. Try again in a moment." };

function wire() {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.go) return go(b.dataset.go);
    if (b.dataset.scale) {
      const m = b.dataset.scale;
      const v = Number(b.dataset.v);
      S.draft[m] = S.draft[m] === v ? null : v;
      S.draft.dirty = true;
      return renderCheckin(false);
    }
    if (b.dataset.tag) {
      const t = b.dataset.tag;
      if (t === "__flow") S.draft.flow = !S.draft.flow;
      else S.draft.tags = S.draft.tags.includes(t) ? S.draft.tags.filter((x) => x !== t) : [...S.draft.tags, t];
      if (t !== "__flow" && !S.draft.hand.includes(t)) S.draft.hand = [...S.draft.hand, t];
      S.draft.dirty = true;
      return renderCheckin(false);
    }
    if (b.dataset.view !== undefined) {
      S.view = E.isISO(b.dataset.view) && b.dataset.view !== today() ? b.dataset.view : null;
      const M = model();
      renderHero(M);
      renderWeek(M);
      return go("sky");
    }
    if (b.dataset.day) {
      S.pick = S.pick === b.dataset.day ? null : b.dataset.day;
      if (S.pick) S.view = S.pick === today() ? null : S.pick; // the big sky follows the day picked on the calendar
      const M = model();
      renderHero(M);
      renderWeek(M);
      return renderCalendar(M);
    }
    if (b.dataset.forget) {
      const body = cleanSettings({ ...active().settings, words: ownWords().filter((w) => w !== b.dataset.forget) });
      if (!body.words) delete body.words;
      const where = await write("settings/main", "s", body, () => { S.local.settings = body; });
      if (where === "shared") S.remote.settings = body;
      return render();
    }
    if (b.dataset.act) {
      const date = S.draft.date;
      const log = active().logs[date];
      const entry = log && log.entries.find((x) => x.t === b.dataset.entry);
      if (!entry) return;
      if (b.dataset.act === "edit") {
        S.draft = draftFor(date, entry);
        return renderCheckin(true);
      }
      const next = clean({ flow: log.flow, entries: log.entries.filter((x) => x !== entry) });
      const where = await write(`logs/${date}`, date, toDoc(date, next), () => { S.local.logs[date] = next; });
      if (where === "shared") S.remote.logs = { ...S.remote.logs, [date]: next };
      if (S.draft.editT === entry.t) S.draft = draftFor(date);
      render();
      return flash("ci-msg", where === "shared" || where === "device" ? "Check-in removed" : SAVED[where]);
    }
    if (b.dataset.edit) {
      S.draft = draftFor(b.dataset.edit);
      renderCheckin(true);
      return go("checkin-card");
    }
    if (b.id === "cal-prev" || b.id === "cal-next") {
      const [y, m] = S.month.split("-").map(Number);
      const n = new Date(Date.UTC(y, m - 1 + (b.id === "cal-next" ? 1 : -1), 1));
      S.month = n.toISOString().slice(0, 7);
      return renderCalendar(model());
    }
    if (b.dataset.range) {
      S.range.kind = b.dataset.range;
      if (rangeOf(S.range).from > today()) S.range.anchor = today().slice(0, 7);
      return renderBack(model());
    }
    if (b.id === "back-prev" || b.id === "back-next") {
      const [y, m] = S.range.anchor.split("-").map(Number);
      const step = (S.range.kind === "year" ? 12 : S.range.kind === "quarter" ? 3 : 1) * (b.id === "back-next" ? 1 : -1);
      S.range.anchor = ym(y, m - 1 + step);
      return renderBack(model());
    }
    if (b.dataset.face) {
      b.disabled = true;
      try {
        if (b.dataset.face === "setup") {
          await faceSetup();
          render();
          $("pending").innerHTML = `<div class="banner"><span>Face ID is set up on this device. Next time, open the tracker and unlock with it.</span></div>`;
        } else await faceUnlock();
      } catch (err) {
        b.disabled = false;
        const m = $("face-msg");
        if (m) m.textContent = err && err.name === "NotAllowedError" ? "Cancelled. Try again when you're ready." : b.dataset.face === "setup" ? "Face ID couldn't be set up here. The saved key still works." : "That didn't unlock it. If Face ID isn't set up for this tracker yet, open your own link first.";
      }
      return;
    }
    if (b.id === "hook-copy") {
      try {
        await navigator.clipboard.writeText($("hook-secret").textContent);
        flash("hook-msg", "Secret copied");
      } catch {
        flash("hook-msg", "Copying is blocked here. Select the secret and copy it.");
      }
      return;
    }
    if (b.id === "hook-test") {
      b.disabled = true;
      try {
        const r = await (await HOST.call("/hook/test", { method: "POST", body: "{}" })).json();
        flash("hook-msg", r.ok ? "Test ping delivered. It should appear in the Vibe Lab." : `${pingAnswer(r)}.`);
        S.pings = { ...(S.pings || {}), last: { at: new Date().toISOString(), kind: "test", to: "viewer", status: r.status, error: r.error } };
        renderPings();
        if ($("pinglog-box").open) HOST.call("/hook/log", { method: "GET" }).then((x) => x.json()).then(renderPingLog).catch(() => {});
      } catch {
        flash("hook-msg", "The test couldn't be sent.");
      }
      b.disabled = false;
      return;
    }
    if (b.id === "set-export") {
      try {
        const r = await HOST.call("/export", { method: "GET" });
        if (!r.ok) throw new Error("export");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await r.blob());
        a.download = `cycle-weather-data-${today()}.json`;
        a.click();
        flash("set-msg", "Data downloaded");
      } catch {
        flash("set-msg", "The download didn't work. Try again in a moment.");
      }
      return;
    }
    if (b.id === "pic-make") {
      const M = model();
      if (!M.starts.length) return flash("pic-msg", "Save a period start date first.");
      b.disabled = true;
      try {
        poster.blob = await makePoster(M);
        if (poster.url) URL.revokeObjectURL(poster.url);
        poster.url = URL.createObjectURL(poster.blob);
        poster.day = M.today;
        const img = $("poster");
        img.src = poster.url;
        img.alt = `Four-week forecast from ${longDate(M.today)}, one tile a day with its weather and cycle phase.`;
        img.hidden = false;
        b.textContent = "Make it again";
        const dl = HOST || (await Promise.race([window.claude?.use?.("downloads") ?? null, new Promise((r) => setTimeout(() => r(null), 4000))]).catch(() => null));
        $("pic-save").hidden = !dl;
        $("pic-msg").textContent = dl ? "On a phone you can also press and hold the picture to save it." : "Press and hold the picture (or right-click it) to save it.";
      } catch {
        flash("pic-msg", "The picture couldn't be made. Try again in a moment.");
      }
      b.disabled = false;
      return;
    }
    if (b.id === "pic-save") {
      try {
        if (HOST) {
          const a = document.createElement("a");
          a.href = poster.url;
          a.download = `cycle-weather-${poster.day}.png`;
          a.click();
        } else {
          const dl = await window.claude.use("downloads");
          await dl.save({ filename: `cycle-weather-${poster.day}.png`, data: poster.blob });
        }
        flash("pic-msg", "Picture saved");
      } catch {
        flash("pic-msg", "Saving was declined or blocked. Press and hold the picture to save it.");
      }
      return;
    }
    if (b.id === "share-copy") {
      try {
        await navigator.clipboard.writeText($("share-text").textContent);
        flash("share-msg", "Forecast copied");
      } catch {
        flash("share-msg", "Copying is blocked here. Select the text above and copy it.");
      }
      return;
    }
    if (b.id === "pending-add") {
      b.disabled = true;
      for (const d of Object.keys(S.local.logs)) {
        if (S.remote.logs[d]) { delete S.local.logs[d]; continue; } // the shared log already has this day: keep that one
        const r = await write(`logs/${d}`, d, toDoc(d, S.local.logs[d]), () => {});
        if (r === "shared") delete S.local.logs[d];
        else break;
      }
      if (S.local.settings.lastStart) {
        if (S.remote.settings.lastStart) S.local.settings = {};
        else if ((await write("settings/main", "s", { ...S.local.settings }, () => {})) === "shared") S.local.settings = {};
      }
      saveLocal();
      return render();
    }
  });

  $("ci-date").addEventListener("change", (e) => {
    const v = e.target.value;
    if (E.isISO(v) && v <= today()) {
      S.draft = draftFor(v);
      renderCheckin(true);
    } else e.target.value = S.draft.date;
  });
  document.addEventListener("submit", (e) => {
    const f = e.target.closest("[data-unlock]");
    if (!f) return;
    e.preventDefault();
    const typed = f.querySelector("input").value.trim();
    const key = (/[#&]k=([A-Za-z0-9_-]+)/.exec(typed) || [])[1] || typed; // the whole link, or only the key
    if (!key || !HOST) return;
    try { if (!HOST.only && (!HOST.hasPass || HOST.framed)) localStorage.setItem(HOST.keyStore || "cycle-weather:key", key); } catch { /* it still works for this visit */ }
    HOST.key = key;
    S.sync = "connecting";
    S.readOnly = false;
    render();
    connectHosted.pull();
  });
  $("pings-card").addEventListener("change", async (e) => {
    const t = e.target;
    const mine = { "ping-phase-me": "phase", "ping-reminder": "reminder", "ping-words": "commentWords" }[t.id];
    if (!HOST || !(t.dataset.ping || mine)) return;
    const who = t.dataset.ping ? "viewer" : "owner";
    const body = t.dataset.ping ? { ...pingPrefs(), [t.dataset.ping]: t.checked } : { ...(S.prefs.owner || {}), [mine]: t.checked };
    try {
      const r = await HOST.call(`/prefs/${who}`, { method: "PUT", body: JSON.stringify(body) });
      if (!r.ok) throw new Error(String(r.status));
      S.prefs = { ...S.prefs, [who]: body };
      renderPings();
      flash("pings-msg", "Saved");
    } catch {
      t.checked = !t.checked;
      flash("pings-msg", "That didn't save. Try again in a moment.");
    }
  });
  $("hook-box").addEventListener("toggle", async (e) => {
    if (!e.target.open || !HOST) return;
    try {
      const h = await (await HOST.call("/hook", { method: "GET" })).json();
      if (document.activeElement !== $("hook-url")) $("hook-url").value = h.url || "";
      $("hook-secret").textContent = h.secret || "";
    } catch {
      flash("hook-msg", "Couldn't load the connection details.");
    }
  });
  $("pinglog-box").addEventListener("toggle", async (e) => {
    if (!e.target.open || !HOST) return;
    try {
      const r = await HOST.call("/hook/log", { method: "GET" });
      if (!r.ok) throw new Error(String(r.status));
      renderPingLog(await r.json());
    } catch {
      $("pinglog-runs").textContent = "The record couldn't be loaded. Try again in a moment.";
    }
  });
  $("hook-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const r = await HOST.call("/hook", { method: "PUT", body: JSON.stringify({ url: $("hook-url").value.trim() }) });
      if (!r.ok) throw new Error(String(r.status));
      const h = await r.json();
      $("hook-secret").textContent = h.secret || "";
      S.pings = { connected: !!h.url };
      renderPings();
      flash("hook-msg", h.url ? "Address saved" : "Disconnected");
    } catch {
      flash("hook-msg", "That address wasn't accepted. It has to start with https://www.thevibelab.co.uk/");
    }
  });
  $("back-tag").addEventListener("change", (e) => {
    S.range.tag = e.target.value;
    renderBack(model());
  });
  $("ci-time").addEventListener("change", (e) => {
    if (isTime(e.target.value)) {
      S.draft.time = e.target.value;
      S.draft.dirty = true;
    } else e.target.value = S.draft.time;
  });
  $("ci-note").addEventListener("input", (e) => {
    const d = S.draft;
    d.note = e.target.value;
    d.dirty = true;
    const found = wordsIn(d.note);
    // words the note adds stay the note's to remove; anything tapped by hand is left alone
    for (const w of found) if (!d.auto.includes(w) && !d.hand.includes(w) && !d.tags.includes(w)) { d.tags = [...d.tags, w]; d.auto = [...d.auto, w]; }
    for (const w of d.auto.filter((x) => !found.includes(x))) { if (!d.hand.includes(w)) d.tags = d.tags.filter((x) => x !== w); d.auto = d.auto.filter((x) => x !== w); }
    renderCheckin(false);
  });

  $("checkin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = S.draft;
    const date = d.date;
    const was = active().logs[date] || { entries: [] };
    const entry = cleanEntry({ t: d.time, mood: d.mood ?? undefined, energy: d.energy ?? undefined, focus: d.focus ?? undefined, tags: d.tags, note: d.note });
    if (!hasBody(entry) && d.flow === !!was.flow) return flash("ci-msg", "Tap at least one thing first.");
    const kept = was.entries.filter((x) => x.t !== d.editT && (!hasBody(entry) || x.t !== entry.t));
    const next = clean({ flow: d.flow, entries: hasBody(entry) ? [...kept, entry] : was.entries });
    $("ci-save").disabled = true;
    const where = await write(`logs/${date}`, date, toDoc(date, next), () => { S.local.logs[date] = next; });
    $("ci-save").disabled = false;
    let learned = [];
    if (where === "shared" || where === "device") {
      if (where === "shared") S.remote.logs = { ...S.remote.logs, [date]: next };
      S.draft = draftFor(date);
      learned = (entry.tags || []).filter((w) => ![...FEELS, ...TAGS, ...ownWords()].includes(w));
      if (learned.length) {
        const body = cleanSettings({ ...active().settings, words: [...ownWords(), ...learned] });
        const w2 = await write("settings/main", "s", body, () => { S.local.settings = body; });
        if (w2 === "shared") S.remote.settings = body;
        else if (w2 !== "device") learned = [];
      }
    }
    render();
    renderCheckin(true);
    const and = learned.length ? `. Learned ${learned.map((w) => `“${w}”`).join(", ")}` : "";
    flash("ci-msg", where === "shared" ? `Check-in saved for ${entry.t}${and}` : where === "device" ? `Check-in saved on this device for ${entry.t}${and}` : SAVED[where]);
  });

  $("setup").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = cleanSettings({ lastStart: $("set-start").value, cycleLength: $("set-len").value, periodLength: $("set-flow").value, words: ownWords() });
    if (body.lastStart && body.lastStart > today()) delete body.lastStart;
    if (!body.cycleLength || !body.periodLength) return flash("set-msg", "Cycle length is 18 to 45 days; period length is 2 to 9.");
    const where = await write("settings/main", "s", body, () => { S.local.settings = body; });
    if (where === "shared") S.remote.settings = body;
    setupShown = "";
    render();
    flash("set-msg", where === "shared" ? "Settings saved" : where === "device" ? "Settings saved on this device" : SAVED[where]);
  });

  // a small explanation when the pointer or keyboard lands on a calendar day
  const cal = $("cal");
  const calTip = (b) => {
    const tip = $("caltip");
    if (!tip) return;
    if (!b || !b.dataset.tip) {
      tip.hidden = true;
      return;
    }
    const [head, ...rest] = b.dataset.tip.split("\n");
    tip.textContent = "";
    const h = document.createElement("b");
    h.textContent = head;
    tip.append(h);
    for (const line of rest) {
      const p = document.createElement("div");
      p.textContent = line;
      tip.append(p);
    }
    tip.hidden = false;
    const w = tip.offsetWidth, max = cal.clientWidth - w;
    tip.style.left = `${Math.max(0, Math.min(max, b.offsetLeft + b.offsetWidth / 2 - w / 2))}px`;
    const above = b.offsetTop - tip.offsetHeight - 6;
    tip.style.top = `${above >= 0 ? above : b.offsetTop + b.offsetHeight + 6}px`;
  };
  cal.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") calTip(e.target.closest("button[data-day]")); });
  cal.addEventListener("pointerleave", () => calTip(null));
  cal.addEventListener("focusin", (e) => { const b = e.target.closest("button[data-day]"); if (b && b.matches(":focus-visible")) calTip(b); });
  cal.addEventListener("focusout", () => calTip(null));
  addEventListener("keydown", (e) => { if (e.key === "Escape") calTip(null); });

  const chart = $("chart");
  const nearest = (clientX) => {
    if (!backData || !backData.pts.length) return -1;
    const x = ((clientX - chart.getBoundingClientRect().left) * backData.W) / chart.clientWidth;
    let best = 0;
    backData.pts.forEach((p, k) => { if (Math.abs(backData.X(p.i) - x) < Math.abs(backData.X(backData.pts[best].i) - x)) best = k; });
    return best;
  };
  chart.addEventListener("pointermove", (e) => chartAt(nearest(e.clientX)));
  chart.addEventListener("pointerdown", (e) => chartAt(nearest(e.clientX)));
  chart.addEventListener("pointerleave", () => chartAt(-1));
  chart.addEventListener("blur", () => chartAt(-1));
  chart.addEventListener("keydown", (e) => {
    if (!backData || !backData.pts.length || !/^Arrow(Left|Right)$/.test(e.key)) return;
    e.preventDefault();
    const k = backData.at < 0 ? (e.key === "ArrowLeft" ? backData.pts.length - 1 : 0) : backData.at + (e.key === "ArrowLeft" ? -1 : 1);
    chartAt(Math.max(0, Math.min(backData.pts.length - 1, k)));
  });
  let wide = 0;
  new ResizeObserver(() => {
    if (Math.abs(chart.clientWidth - wide) > 8) {
      wide = chart.clientWidth;
      renderChart();
    }
  }).observe(chart);

  // Markdown export gets the whole log, not just the rows on screen.
  addEventListener("claude:export", (e) => {
    const logs = active().logs;
    e.detail.setRows("#log-list", logRows().flatMap((d) => (logs[d].entries.length ? logs[d].entries : [{}]).map((en) => ({ Day: d, Time: en.t || "", Mood: en.mood ?? "", Energy: en.energy ?? "", Focus: en.focus ?? "", Period: logs[d].flow ? "yes" : "", Tags: (en.tags || []).join(", "), Note: en.note || "" }))));
  });
}

function start(kept) {
  loadLocal();
  buildForm();
  S.month = /^\d{4}-\d{2}$/.test(kept?.month || "") ? kept.month : today().slice(0, 7);
  S.pick = E.isISO(kept?.pick) ? kept.pick : null;
  S.range = { kind: ["month", "quarter", "year"].includes(kept?.range?.kind) ? kept.range.kind : "month", anchor: /^\d{4}-\d{2}$/.test(kept?.range?.anchor || "") ? kept.range.anchor : today().slice(0, 7), tag: typeof kept?.range?.tag === "string" ? kept.range.tag.slice(0, 30) : "" };
  const k = kept?.draft;
  S.draft = draftFor(today());
  if (k && E.isISO(k.date) && k.date <= today()) {
    S.draft = { ...draftFor(k.date), time: isTime(k.time) ? k.time : nowTime(), editT: isTime(k.editT) || k.editT === "" ? k.editT : null, mood: num(k.mood) ?? null, energy: num(k.energy) ?? null, focus: num(k.focus) ?? null, flow: !!k.flow, tags: cleanEntry(k).tags || [], note: typeof k.note === "string" ? k.note.slice(0, 500) : "", dirty: !!k.dirty };
  }
  wire();
  renderCheckin(true);
  render();
  connect();
  // Keep an unsaved check-in across page updates.
  window.claude?.hot?.snapshot?.(() => ({ draft: S.draft, month: S.month, pick: S.pick, range: S.range }));
  // Roll the forecast over at midnight if the page is left open.
  let shown = today();
  setInterval(() => {
    if (today() !== shown) {
      shown = today();
      S.view = null;
      refreshDraft();
      render();
    }
  }, 60000);
}

if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
