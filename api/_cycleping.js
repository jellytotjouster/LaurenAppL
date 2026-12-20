// Cycle weather: notifications ("pings").
// This site works out what is worth saying (a phase change, a rough patch coming, a low check-in) and posts a short line
// to the Vibe Lab, which delivers it as one of its own notifications. Only the short line leaves this site: never the log.
// What gets sent is chosen in the tracker (prefs.viewer); the Vibe Lab address and the shared secret are kept in the private store.
import crypto from 'node:crypto';
import * as E from '../cycle/engine.js';

const FILE = 'cycle-weather/hook.json';
const ALLOWED = /^https:\/\/(www\.)?thevibelab\.co\.uk\//;   // pings can only ever be sent to the Vibe Lab
const blob = async () => globalThis.__cycleBlobLib || await import('@vercel/blob');
const opts = { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' };

export async function loadHook() {
  const { get } = await blob();
  let r;
  try { r = await get(FILE, { access: 'private', useCache: false }); }
  catch (e) { if (/NotFound/i.test(String(e && e.name))) r = null; else throw e; }
  if (!r || r.statusCode === 404) return { url: '', secret: '' };
  if (r.statusCode !== 200 || !r.stream) throw Object.assign(new Error('read failed'), { status: 503 });
  const d = JSON.parse(await new Response(r.stream).text());
  return { url: typeof d.url === 'string' ? d.url : '', secret: typeof d.secret === 'string' ? d.secret : '' };
}
export async function saveHook(url) {
  if (url && !ALLOWED.test(url)) throw Object.assign(new Error('bad address'), { status: 400 });
  const { put } = await blob();
  const was = await loadHook();
  const next = { url: url || '', secret: was.secret || crypto.randomBytes(24).toString('base64url') };
  await put(FILE, JSON.stringify(next), opts);
  return next;
}

// One ping. Resolves true if the Vibe Lab took it.
export async function ping(hook, { kind, to = 'viewer', title, body }) {
  if (!hook || !hook.url || !hook.secret || !ALLOWED.test(hook.url)) return false;
  const send = globalThis.__cycleFetch || fetch;   // the first is only ever set by local tests
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 5000);
  try {
    const r = await send(hook.url, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + hook.secret }, body: JSON.stringify({ source: 'cycle-weather', kind, to, title, body }) });
    return r.ok;
  } catch { return false; } finally { clearTimeout(timer); }
}

/* ---------- what to say ---------- */
export const DEFAULTS = { phase: true, daily: false, rough: false, cramps: false, low: false };
const WX = { sunny: 'Clear and sunny', spells: 'Sunny spells', cloudy: 'Overcast', showers: 'Showers', stormy: 'Stormy' };
const PHASE = {
  menstrual: ['The rain has arrived', "Lauren's period has started or is due today. The first couple of days are usually the heaviest going. What helps: warmth, easy food and plans that can flex."],
  follicular: ['Clear skies ahead', 'Lauren is into the week after her period, usually the clearest and steadiest stretch of the cycle.'],
  ovulatory: ['Bright and gusty', 'The ovulation window: energy usually peaks, with a restless, impulsive edge.'],
  luteal: ['Settling weather', 'The luteal stretch has started. Energy comes down from its peak, and this part is often fairly steady.'],
  premenstrual: ['Clouds gathering', 'The premenstrual days have started. Focus, patience and mood can run thin. What helps: fewer demands, regular food, extra patience.'],
};
// the same moments, said to Lauren herself
const MINE = {
  menstrual: 'Your period is due today by the dates. The first couple of days are usually the heaviest going. Warmth, easy food and plans that can flex.',
  follicular: "You're into the week after your period, usually the clearest and steadiest stretch of the cycle.",
  ovulatory: 'The ovulation window: energy usually peaks, with a restless, impulsive edge.',
  luteal: 'The luteal stretch has started. Energy comes down from its peak, and this part is often fairly steady.',
  premenstrual: 'The premenstrual days have started. Focus, patience and mood can run thin. Fewer demands, regular food, and no verdicts on yourself.',
};
const NAME = { menstrual: 'period', follicular: 'follicular', ovulatory: 'ovulation window', luteal: 'luteal', premenstrual: 'premenstrual' };
export const londonDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const weekday = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(new Date(d + 'T00:00:00Z'));

// The stored days, in the shape the forecast engine reads: each day's scores are the average of its check-ins.
export function dayLogs(logs) {
  const out = {};
  for (const d of Object.keys(logs || {})) {
    const doc = logs[d] || {};
    const entries = Array.isArray(doc.entries) ? doc.entries : [];
    const o = { flow: doc.flow === true, tags: [...new Set(entries.flatMap((e) => (Array.isArray(e.tags) ? e.tags : [])))], entries };
    for (const m of E.METRICS) {
      const v = entries.map((e) => e[m]).filter((x) => typeof x === 'number');
      if (v.length) o[m] = v.reduce((a, b) => a + b, 0) / v.length;
    }
    out[d] = o;
  }
  return out;
}
const wxOf = (p) => { const w = E.weather(p.score, p.phase); return { ...w, name: WX[w.type] + (w.windy ? ', gusty' : '') }; };
const rough = (p) => /showers|stormy/.test(wxOf(p).type);

// The morning's pings: the viewer's choices, and a phase change for Lauren herself if she asked for it. Each has a key so it is only ever sent once.
export function morningPings(data, today) {
  const prefs = { ...DEFAULTS, ...(data.prefs && data.prefs.viewer) };
  const M = E.buildModel(dayLogs(data.logs), data.settings || {}, today);
  if (!M.starts.length) return [];
  const at = (n) => M.predict(E.addDays(today, n));
  const now = at(0), out = [];
  if (prefs.phase && at(-1).phase !== now.phase) {
    const [title, body] = PHASE[now.phase];
    out.push({ key: 'phase', kind: 'phase', title, body });
  }
  if (data.prefs && data.prefs.owner && data.prefs.owner.phase && at(-1).phase !== now.phase) out.push({ key: 'phase-me', kind: 'phase', to: 'owner', title: PHASE[now.phase][0], body: MINE[now.phase] });
  if (prefs.daily) out.push({ key: 'daily', kind: 'daily', title: `Today: ${wxOf(now).name}`, body: `Day ${now.loc.day} of ${now.loc.len}, ${NAME[now.phase]}. Forecast mood ${now.score.mood.toFixed(1)}, energy ${now.score.energy.toFixed(1)}, focus ${now.score.focus.toFixed(1)} out of 5.` });
  if (prefs.rough && rough(at(2)) && !rough(at(1)) && !rough(now)) out.push({ key: 'rough', kind: 'rough', title: `Rough patch likely from ${weekday(E.addDays(today, 2))}`, body: `The forecast turns to ${wxOf(at(2)).name.toLowerCase()} in two days. A good moment to keep plans light.` });
  if (prefs.cramps && at(1).pain.cycles && !now.pain.cycles) out.push({ key: 'cramps', kind: 'cramps', title: 'Cramps likely tomorrow', body: 'Going by earlier cycles, tomorrow is a likely day for cramps or pain.' });
  return out;
}
// Pings that follow straight from a check-in being saved.
export function checkinPings(data, day, was) {
  const prefs = { ...DEFAULTS, ...(data.prefs && data.prefs.viewer) };
  const doc = data.logs[day] || {}, out = [];
  const entries = Array.isArray(doc.entries) ? doc.entries : [];
  if (prefs.low && entries.some((e) => typeof e.mood === 'number' && e.mood <= 2) && !((was && was.entries) || []).some((e) => typeof e.mood === 'number' && e.mood <= 2)) {
    out.push({ key: 'low', kind: 'low', title: 'A low check-in today', body: 'Lauren has logged a low mood today. A gentle check-in might land well.' });
  }
  if (prefs.phase && doc.flow === true && !(was && was.flow)) {
    const recent = Object.keys(data.logs).some((d) => d !== day && data.logs[d] && data.logs[d].flow === true && Math.abs(E.diff(day, d)) < 15 && d < day);
    if (!recent) out.push({ key: 'phase', kind: 'phase', title: PHASE.menstrual[0], body: "Lauren has logged that her period has started. The first couple of days are usually the heaviest going. What helps: warmth, easy food and plans that can flex." });
  }
  return out;
}
export function eveningPings(data, today) {
  const prefs = { reminder: true, ...(data.prefs && data.prefs.owner) };
  const doc = data.logs[today];
  if (!prefs.reminder || (doc && Array.isArray(doc.entries) && doc.entries.length)) return [];
  return [{ key: 'reminder', kind: 'reminder', to: 'owner', title: 'No check-in yet today', body: 'Ten seconds in Cycle weather keeps the forecast learning.' }];
}
// Send what hasn't been sent for this day yet, and note it. Returns the keys that went.
export async function sendOnce(hook, data, day, list) {
  const sent = { ...(data.sent || {}) };
  const done = new Set(sent[day] || []);
  const went = [];
  for (const p of list) {
    if (done.has(p.key)) continue;
    if (await ping(hook, p)) { done.add(p.key); went.push(p.key); }
  }
  if (went.length) {
    sent[day] = [...done];
    for (const d of Object.keys(sent)) if (E.diff(day, d) > 14) delete sent[d];
    data.sent = sent;
  }
  return went;
}
