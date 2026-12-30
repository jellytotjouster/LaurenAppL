// Cycle weather: notifications ("pings").
// This site works out what is worth saying (a phase change, a rough patch coming, a low check-in) and posts a short line
// to the Vibe Lab, which delivers it as one of its own notifications. Only the short line leaves this site: never the log.
// (The one exception is Lauren's own choice: a "new comment" ping can carry the first few words of her note, if she has switched that on.)
// What gets sent is chosen in the tracker (prefs.viewer); the Vibe Lab address and the shared secret are kept in the private store.
// Pings are only ever sent from here, the server, never from the page. The secret is shown in one place only, the owner's own
// "Connect the Vibe Lab" box (so it can be passed on), and it is never written to the record of answers or to the server's log.
import crypto from 'node:crypto';
import * as E from '../cycle/engine.js';

const FILE = 'cycle-weather/hook.json';
const LOG = 'cycle-weather/pings.json';         // what the Vibe Lab answered, ping by ping: the status code and its "error" text, nothing else
const SUPPORT = 'cycle-weather/support.json';   // see supportPing
const ALLOWED = /^https:\/\/www\.thevibelab\.co\.uk\//;   // pings can only ever be sent to the Vibe Lab
// The Vibe Lab lives at www. Without it the request is redirected, and a redirect can drop the secret on the way, so the www is always put back.
const withWww = (url) => String(url || '').trim().replace(/^https:\/\/thevibelab\.co\.uk\//i, 'https://www.thevibelab.co.uk/');
const blob = async () => globalThis.__cycleBlobLib || await import('./_store.js');
const opts = { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' };
// One private file, or null if it isn't there yet. Any other failure is thrown, so a bad read is never mistaken for "empty".
async function readFile(path) {
  const { get } = await blob();
  let r;
  try { r = await get(path, { access: 'private', useCache: false }); }
  catch (e) { if (/NotFound/i.test(String(e && e.name))) r = null; else throw e; }
  if (!r || r.statusCode === 404) return null;
  if (r.statusCode !== 200 || !r.stream) throw Object.assign(new Error('read failed'), { status: 503 });
  return { data: JSON.parse(await new Response(r.stream).text()), etag: (r.blob && r.blob.etag) || null };
}

export async function loadHook() {
  const f = await readFile(FILE);
  const d = (f && f.data) || {};
  return { url: typeof d.url === 'string' ? withWww(d.url) : '', secret: typeof d.secret === 'string' ? d.secret : '' };
}
export async function saveHook(url) {
  url = withWww(url);
  if (url && !ALLOWED.test(url)) throw Object.assign(new Error('bad address'), { status: 400 });
  const { put } = await blob();
  const was = await loadHook();
  const next = { url: url || '', secret: was.secret || crypto.randomBytes(24).toString('base64url') };
  await put(FILE, JSON.stringify(next), opts);
  return next;
}

const clip = (s, n) => { const t = String(s == null ? '' : s); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// The Vibe Lab's "error" text, cut down to what is safe to keep: one short line, with the secret and the message taken out if they were echoed back.
const tidy = (s, hide) => {
  let t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  for (const h of hide) if (h && String(h).length >= 6) t = t.split(String(h)).join('…');
  return t.slice(0, 160);
};
// One ping. Resolves { ok, status, error }: the Vibe Lab's status code (0 if it was never reached) and what it said was wrong.
// Pass a list and the answer is added to it, to be noted down afterwards (noteDown). Only ever the time, the kind, who it was for,
// the status and the error: never the secret, never the message.
export async function ping(hook, { kind, to = 'viewer', title, body }, list) {
  let out;
  if (!hook || !hook.url) out = { ok: false, status: 0, error: 'no address saved' };
  else if (!ALLOWED.test(hook.url)) out = { ok: false, status: 0, error: 'the saved address is not the Vibe Lab' };
  else if (!hook.secret) out = { ok: false, status: 0, error: 'no shared secret' };
  else {
    const send = globalThis.__cycleFetch || fetch;   // the first is only ever set by local tests
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 5000);
    try {
      // redirect: 'manual', so the secret is never passed on to wherever a redirect points
      const r = await send(hook.url, { method: 'POST', redirect: 'manual', signal: stop.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + hook.secret }, body: JSON.stringify({ source: 'cycle-weather', kind, to, title: clip(title, 80), body: clip(body, 300) }) });
      const ok = r.status >= 200 && r.status < 300;
      let error = '';
      if (r.status >= 300 && r.status < 400) error = 'redirected instead of answered: the address has to be the www one';
      else {
        let text = '';
        try { text = (await r.text()).slice(0, 2000); } catch { /* an answer with nothing readable in it */ }
        if (!ok) { try { const j = JSON.parse(text); if (j && typeof j.error === 'string') error = tidy(j.error, [hook.secret, title, body]); } catch { /* not JSON: only the status is kept */ } }
      }
      out = { ok, status: r.status, error };
    } catch (e) {
      out = { ok: false, status: 0, error: e && e.name === 'AbortError' ? 'no answer within 5 seconds' : 'the Vibe Lab could not be reached' };
    } finally { clearTimeout(timer); }
  }
  if (!out.ok) console.warn('[cycle] a ping was not delivered: status ' + out.status + (out.error ? ', ' + out.error : ''));
  if (list) list.push({ at: new Date().toISOString(), kind, to, status: out.status, error: out.error });
  return out;
}

/* ---------- the record of what the Vibe Lab answered ---------- */
const KEEP = 80;
export async function loadLog() {
  const f = await readFile(LOG);
  const d = (f && f.data) || {};
  return { list: Array.isArray(d.list) ? d.list : [], runs: d.runs && typeof d.runs === 'object' ? d.runs : {}, etag: f ? f.etag : null };
}
// Add answers (and, for the daily jobs, the run itself) to the record. It never throws: a note that can't be written must not get in the way of anything else.
export async function noteDown(entries, run) {
  if (!(entries && entries.length) && !run) return;
  try {
    const { put } = await blob();
    for (let go = 0; go < 2; go++) {
      const was = await loadLog();
      const next = { list: [...was.list, ...(entries || [])].slice(-KEEP), runs: run ? { ...was.runs, [run.job]: run } : was.runs };
      try { await put(LOG, JSON.stringify(next), was.etag ? { ...opts, ifMatch: was.etag } : opts); return; }
      catch (e) { if (go || !/Precondition/i.test(String(e && e.name))) throw e; }   // someone else wrote in between: read again, once
    }
  } catch (e) { console.error('[cycle] a ping answer could not be noted down: ' + String(e && e.name)); }
}

// Checking the connection without the owner's key, and without seeing anything in the tracker.
// Whoever looks after the site can put a short-lived support code in the private store (only its fingerprint, with a time limit and a
// number of uses). While it lasts, that code can send one of a few fixed, made-up pings, to Luke or to Lauren herself, and hear what the
// Vibe Lab answered. Nothing else: it reads no check-ins, and the wording can't be changed by the caller. With no code in the store, this does nothing.
const CANNED = {
  test: ['Cycle weather is connected', 'This is a test ping. The real ones will arrive here.'],
  daily: ['Test: morning forecast', 'A made-up line to check that morning pings arrive. No real forecast in this one.'],
  comment: ['Test: new comment in Cycle weather', 'A made-up line to check that comment pings arrive. There is nothing new to read.'],
  reminder: ['Test: check-in reminder', 'A made-up line to check that evening reminders arrive. Nothing needs doing.'],
};
export async function supportPing(code, kind, list, to = 'viewer') {
  if (typeof code !== 'string' || code.length < 32 || !Object.hasOwn(CANNED, kind) || (to !== 'viewer' && to !== 'owner')) return null;
  const f = await readFile(SUPPORT);
  const d = f && f.data;
  if (!d || !/^[0-9a-f]{64}$/.test(String(d.print)) || !(Number(d.until) > Date.now()) || !(Number(d.left) > 0)) return null;
  if (!crypto.timingSafeEqual(crypto.createHash('sha256').update(code).digest(), Buffer.from(d.print, 'hex'))) return null;
  const { put } = await blob();
  await put(SUPPORT, JSON.stringify({ print: d.print, until: Number(d.until), left: Number(d.left) - 1 }), opts);
  const [title, body] = CANNED[kind];
  return ping(await loadHook(), { kind, to, title, body }, list);
}

/* ---------- what to say ---------- */
export const DEFAULTS = { phase: true, daily: false, rough: false, cramps: false, low: false, comment: false };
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

/* ---------- comments: the note written on a check-in ("Anything else") ---------- */
const notesOf = (doc) => (doc && Array.isArray(doc.entries) ? doc.entries : [])
  .filter((e) => e && typeof e.note === 'string' && e.note.trim())
  .map((e) => ({ t: typeof e.t === 'string' ? e.t : '', text: e.note.trim() }));
const mark = (day, n) => crypto.createHash('sha256').update(day + '\n' + n.t + '\n' + n.text).digest('hex').slice(0, 16);
// The notes on a day's check-ins that weren't there before this save.
// A reworded note is an edit, not a new one: the day has to have more notes than it had, a note whose words were already there
// doesn't count, and neither does a note on a check-in that already had one. Anything in `seen` has been pinged before.
export function newNotes(day, was, now, seen = []) {
  const before = notesOf(was), after = notesOf(now);
  let room = after.length - before.length;
  if (room <= 0) return [];
  const had = new Map();
  for (const n of before) had.set(n.text, (had.get(n.text) || 0) + 1);
  const hadAt = new Set(before.map((n) => n.t));
  const out = [];
  for (const n of after) {
    if (had.get(n.text)) { had.set(n.text, had.get(n.text) - 1); continue; }
    if (hadAt.has(n.t)) continue;
    const id = mark(day, n);
    if (seen.includes(id) || out.some((o) => o.id === id)) continue;
    if (room-- > 0) out.push({ id, text: n.text });
  }
  return out;
}
// The start of a note, for a ping: whole words, about a hundred characters.
export function excerpt(text, max = 100) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1), at = cut.lastIndexOf(' ');
  return (at > max * 0.6 ? cut.slice(0, at) : t.slice(0, max)).replace(/[\s,;:.!?-]+$/, '') + '…';
}
// Step one, before the check-in is saved: work out which notes are new and mark them as pinged (data.noted),
// so the same comment can never go twice, whatever happens to the ping itself. Nothing is sent here.
export function claimNotes(data, day, was) {
  const prefs = { ...DEFAULTS, ...(data.prefs && data.prefs.viewer) };
  if (!prefs.comment) return [];
  const seen = (data.noted && data.noted[day]) || [];
  const fresh = newNotes(day, was, data.logs[day], seen);
  if (!fresh.length) return [];
  const noted = { ...(data.noted || {}), [day]: [...seen, ...fresh.map((n) => n.id)] };
  const days = Object.keys(noted).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 120))) delete noted[d];
  data.noted = noted;
  return fresh;
}
// Step two, after the check-in is safely saved: one ping for each new note. How much of the note it shows is Lauren's choice alone
// (prefs.owner.commentWords): only that there is one, unless she has chosen to show its first few words.
const HOURLY = 10;   // the Vibe Lab takes 30 pings an hour in all, so comments never use more than a third of that
export async function sendComments(hook, data, fresh, list) {
  if (!fresh || !fresh.length || !hook || !hook.url) return;
  const words = !!(data.prefs && data.prefs.owner && data.prefs.owner.commentWords === true);
  let recent = 0;
  try { const hourAgo = Date.now() - 3600e3; recent = (await loadLog()).list.filter((x) => x.kind === 'comment' && x.status && Date.parse(x.at) > hourAgo).length; } catch { /* the count is only a brake */ }
  for (const n of fresh) {
    if (recent >= HOURLY) { if (list) list.push({ at: new Date().toISOString(), kind: 'comment', to: 'viewer', status: 0, error: 'held back: ten comment pings in the last hour' }); continue; }
    recent++;
    const start = excerpt(n.text);
    await ping(hook, { kind: 'comment', title: 'New comment in Cycle weather', body: words ? '“' + start + '”' + (start.endsWith('…') ? ' Open the app to read the rest.' : '') : 'Open the app to read it.' }, list);
  }
}

// Send what hasn't been sent for this day yet, and note it. Returns the keys that went.
// Pass a list (log) and each answer from the Vibe Lab is added to it.
export async function sendOnce(hook, data, day, list, log) {
  const sent = { ...(data.sent || {}) };
  const done = new Set(sent[day] || []);
  const went = [];
  for (const p of list) {
    if (done.has(p.key)) continue;
    if ((await ping(hook, p, log)).ok) { done.add(p.key); went.push(p.key); }
  }
  if (went.length) {
    sent[day] = [...done];
    for (const d of Object.keys(sent)) if (E.diff(day, d) > 14) delete sent[d];
    data.sent = sent;
  }
  return went;
}
