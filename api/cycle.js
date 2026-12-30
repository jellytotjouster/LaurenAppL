// Cycle weather: the tracker's private storage.
// One JSON file in the site's private Blob store holds every check-in. Two keys open it:
// the owner's key reads and writes; the viewer's key only reads (and saves the viewer's own notification choices).
// Nothing here is public: without a key every request is refused.
//
// The keys themselves are not written anywhere in this project. Only their SHA-256 fingerprints are, below.
// Each key is 30 random bytes, so a fingerprint cannot be turned back into its key.
// To replace a key: make a new long random one, put its fingerprint here (or in the matching environment variable), and deploy.
import crypto from 'node:crypto';
import { passkeyRoute, sessionRole } from './_cyclepass.js';
import { loadHook, saveHook, ping, morningPings, eveningPings, checkinPings, sendOnce, londonDay, loadLog, noteDown, supportPing, claimNotes, sendComments } from './_cycleping.js';

const FILE = 'cycle-weather/data.json';
const MAX_BODY = 64 * 1024;          // one day of check-ins is a few hundred bytes
const MAX_FILE = 4 * 1024 * 1024;

const blob = async () => globalThis.__cycleBlobLib || await import('./_store.js');   // the first is only ever set by local tests
const send = (res, status, body, headers = {}) => {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  for (const k of Object.keys(headers)) res.setHeader(k, headers[k]);
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};
const PRINT = {
  owner: process.env.CYCLE_OWNER_SHA256 || '1b9559b81458d6f49e008268d0f798880558b5533892500105ccfa866f1269fc',
  viewer: process.env.CYCLE_VIEWER_SHA256 || 'de577c3596f9a3eb181b8895512bcd4a32dfe22a6ce87dbeb25fdcc7b47c5fd0',
};
const sameKey = (given, print) => {
  if (typeof given !== 'string' || given.length < 24 || !/^[0-9a-f]{64}$/.test(String(print))) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(given).digest(), Buffer.from(print, 'hex'));
};
// Who is asking: a key, or a session earned with a passkey ("s." in front).
async function roleOf(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
  if (!m) return { role: null, byKey: false };
  if (m[1].startsWith('s.')) return { role: await sessionRole(m[1].slice(2)), byKey: false };
  if (sameKey(m[1], PRINT.owner)) return { role: 'owner', byKey: true };
  if (sameKey(m[1], PRINT.viewer)) return { role: 'viewer', byKey: true };
  return { role: null, byKey: false };
}
async function readJson(req) {
  let text = '';
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') text = req.body;
  else if (Buffer.isBuffer(req.body)) text = req.body.toString('utf8');
  else {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Object.assign(new Error('too big'), { status: 413 }); chunks.push(c); }
    text = Buffer.concat(chunks).toString('utf8');
  }
  if (text.length > MAX_BODY) throw Object.assign(new Error('too big'), { status: 413 });
  let v;
  try { v = JSON.parse(text || 'null'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Object.assign(new Error('bad body'), { status: 400 });
  return v;
}
// The whole file, straight from the store. A file that isn't there yet is an empty tracker;
// any other failure is thrown, so a bad read can never be mistaken for "empty" and saved over.
async function load() {
  const { get } = await blob();
  let r;
  try { r = await get(FILE, { access: 'private', useCache: false }); }
  catch (e) { if (/NotFound/i.test(String(e && e.name))) r = null; else throw e; }
  if (!r || r.statusCode === 404) return { raw: null, data: { logs: {}, settings: {}, prefs: {} } };
  if (r.statusCode !== 200 || !r.stream) throw Object.assign(new Error('read failed'), { status: 503 });
  const raw = await new Response(r.stream).text();
  const d = JSON.parse(raw);
  return { raw, data: { logs: d.logs || {}, settings: d.settings || {}, prefs: d.prefs || {}, sent: d.sent || {}, noted: d.noted || {}, savedDay: d.savedDay } };
}
async function save(was, data) {
  const { put } = await blob();
  const body = JSON.stringify(data);
  if (body.length > MAX_FILE) throw Object.assign(new Error('full'), { status: 413 });
  const opts = { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' };
  // one copy a day of how things stood before that day's first change, in case something ever needs undoing
  const day = new Date().toISOString().slice(0, 10);
  if (was && data.savedDay !== day) await put(`cycle-weather/backup/${day}.json`, was, opts);
  data.savedDay = day;
  await put(FILE, JSON.stringify(data), opts);
}

// Opening the tracker only needs to know whether the Vibe Lab is connected, which hardly ever changes,
// so a warm server remembers "connected" for an hour instead of reading the file every time.
// "Not connected" is never remembered: it is looked up afresh, so the page can't go on saying it after the address is back.
let seen = null, seenAt = 0;
async function hookSeen() {
  if (seen && Date.now() - seenAt <= 3600e3) return seen;
  const now = { url: (await loadHook()).url };
  seen = now.url ? now : null; seenAt = Date.now();
  return now;
}
// The newest line in the record of what the Vibe Lab answered, for the owner's Pings card. A record that can't be read is just left out.
async function lastAnswer() {
  try { const { list } = await loadLog(); return list.length ? list[list.length - 1] : null; } catch { return null; }
}

export default async function handler(req, res) {
  try {
    const { role, byKey } = await roleOf(req);
    const url = new URL(req.url, 'http://x');
    const path = String(url.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '');

    if (req.method === 'POST' && path.startsWith('auth/')) {
      // adding a passkey needs the key itself, not a session: a passkey can't mint more passkeys
      const [status, out] = await passkeyRoute(req, path.slice(5), byKey ? role : null, await readJson(req));
      return send(res, status, out);
    }
    // The daily jobs Vercel runs. They need no key: all they can do is send today's pings, once each.
    if (req.method === 'GET' && (path === 'cron/morning' || path === 'cron/evening')) {
      const job = path.slice(5), answers = [];
      const hook = await loadHook();
      let went = [];
      if (hook.url) {
        const { raw, data } = await load();
        const today = londonDay();
        went = await sendOnce(hook, data, today, job === 'morning' ? morningPings(data, today) : eveningPings(data, today), answers);
        if (went.length) await save(raw, data);
      }
      // Every answer is noted down, and so is each run Vercel makes: a morning with nothing to send can then be told apart
      // from a job that never ran, and "no address saved" is written down instead of passing in silence.
      const scheduled = /^vercel-cron\//i.test(String(req.headers['user-agent'] || ''));
      await noteDown(answers, scheduled ? { job, at: new Date().toISOString(), connected: !!hook.url, sent: went.length, failed: answers.filter((a) => !(a.status >= 200 && a.status < 300)).length } : null);
      return send(res, 200, { ok: true, sent: went.length });
    }
    // A support check (see supportPing): a short-lived code, placed in the private store by whoever looks after the site,
    // can send a fixed made-up ping and hear the Vibe Lab's answer. It opens nothing in the tracker.
    if (req.method === 'POST' && path === 'support/ping') {
      const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
      const b = await readJson(req), answers = [];
      const out = m ? await supportPing(m[1], typeof b.kind === 'string' ? b.kind : 'test', answers, b.to === 'owner' ? 'owner' : 'viewer') : null;
      await noteDown(answers);
      return out ? send(res, 200, out) : send(res, 401, { error: 'locked' });
    }
    if (!role) return send(res, 401, { error: 'locked' });

    if (req.method === 'GET' && path === '') {
      const [{ data }, hook, last] = await Promise.all([load(), hookSeen(), role === 'owner' ? lastAnswer() : null]);
      return send(res, 200, { canWrite: role === 'owner', role, logs: data.logs, settings: data.settings, prefs: data.prefs, pings: { connected: !!hook.url, ...(last ? { last } : {}) } });
    }
    // Connecting the Vibe Lab: the address it receives pings at, and the secret it checks them with. Owner only.
    if (path === 'hook') {
      if (role !== 'owner') return send(res, 403, { error: 'owner only' });
      if (req.method === 'GET') { const h = await loadHook(); return send(res, 200, h.secret ? h : await saveHook(h.url)); }
      if (req.method === 'PUT') { const b = await readJson(req); seen = null; return send(res, 200, await saveHook(typeof b.url === 'string' ? b.url.trim() : '')); }
    }
    if (req.method === 'POST' && path === 'hook/test') {
      if (role !== 'owner') return send(res, 403, { error: 'owner only' });
      const answers = [];
      const out = await ping(await loadHook(), { kind: 'test', to: 'viewer', title: 'Cycle weather is connected', body: 'This is a test ping. The real ones will arrive here.' }, answers);
      await noteDown(answers);
      return send(res, 200, out);   // { ok, status, error }: what the Vibe Lab answered
    }
    // What the Vibe Lab answered lately, newest first, and when the daily jobs last ran. Statuses and error text only. Owner only.
    if (req.method === 'GET' && path === 'hook/log') {
      if (role !== 'owner') return send(res, 403, { error: 'owner only' });
      const { list, runs } = await loadLog();
      return send(res, 200, { list: list.slice(-30).reverse(), runs });
    }
    if (req.method === 'GET' && path === 'export') {
      if (role !== 'owner') return send(res, 403, { error: 'owner only' });
      const { data } = await load();
      return send(res, 200, JSON.stringify({ exported: new Date().toISOString(), logs: data.logs, settings: data.settings, prefs: data.prefs }, null, 1), { 'Content-Disposition': 'attachment; filename="cycle-weather-data.json"' });
    }
    if (req.method === 'PUT') {
      const log = /^logs\/(\d{4}-\d{2}-\d{2})$/.exec(path);
      const who = /^prefs\/(viewer|owner)$/.exec(path);
      if (!log && path !== 'settings/main' && !who) return send(res, 404, { error: 'no such thing' });
      if (who ? who[1] !== role && role !== 'owner' : role !== 'owner') return send(res, 403, { error: 'owner only' });
      const body = await readJson(req);
      const { raw, data } = await load();
      const next = { ...data, logs: { ...data.logs }, prefs: { ...data.prefs } };
      const answers = [];
      let hook = null, comments = [];
      if (log) {
        if (Number.isNaN(Date.parse(log[1] + 'T00:00:00Z'))) return send(res, 400, { error: 'bad day' });
        next.logs[log[1]] = body;
        try {
          hook = await loadHook();
          if (hook.url) {
            // a check-in for today can set off a ping straight away (a low mood, a period starting), if that was chosen
            if (log[1] === londonDay()) await sendOnce(hook, next, log[1], checkinPings(next, log[1], data.logs[log[1]]), answers);
            // a new note on any day is marked now and pinged once the check-in is safely saved (below)
            comments = claimNotes(next, log[1], data.logs[log[1]]);
          }
        } catch { comments = []; /* a ping that can't be sent never stops a check-in being saved */ }
      } else if (who) next.prefs[who[1]] = body;
      else next.settings = body;
      await save(raw, next);
      // The check-in is saved. Whatever happens to the pings from here on, it stays saved.
      try { await sendComments(hook, next, comments, answers); } catch { /* as above */ }
      await noteDown(answers);
      return send(res, 204);
    }
    return send(res, 405, { error: 'method' });
  } catch (e) {
    const status = (e && e.status) || 500;
    if (status === 500) console.error('[cycle] ' + req.method + ' failed: ' + String(e && e.name) + ': ' + String(e && e.message).slice(0, 200));   // never the body: it is health data
    return send(res, status, { error: status === 500 ? 'server' : 'bad' });
  }
}
