// Cycle weather: unlocking with a passkey (Face ID, Touch ID, a fingerprint or the device's screen lock).
// A device proves once that it holds a key (owner or viewer), then makes a passkey for that role.
// After that it opens the tracker with the passkey alone and gets a short-lived session; the key is no longer kept on it.
// Passkeys and the secret that signs sessions live in the private Blob store, apart from the check-ins.
import crypto from 'node:crypto';

const FILE = 'cycle-weather/passkeys.json';
const SESSION_HOURS = 12;
const HOSTS = ['laurenappl.com', 'www.laurenappl.com'];

const blob = async () => globalThis.__cycleBlobLib || await import('@vercel/blob');
const wa = async () => await import('@simplewebauthn/server');
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const opts = { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' };

let cache = null;   // the secret never changes, so a warm server reads it once
async function loadKeys() {
  const { get } = await blob();
  let r;
  try { r = await get(FILE, { access: 'private', useCache: false }); }
  catch (e) { if (/NotFound/i.test(String(e && e.name))) r = null; else throw e; }
  if (!r || r.statusCode === 404) return { secret: null, passkeys: [] };
  if (r.statusCode !== 200 || !r.stream) throw Object.assign(new Error('read failed'), { status: 503 });
  const d = JSON.parse(await new Response(r.stream).text());
  return { secret: d.secret || null, passkeys: Array.isArray(d.passkeys) ? d.passkeys : [] };
}
async function saveKeys(d) { const { put } = await blob(); await put(FILE, JSON.stringify(d), opts); }
async function secret() {
  if (cache) return cache;
  const d = await loadKeys();
  if (!d.secret) { d.secret = crypto.randomBytes(32).toString('hex'); await saveKeys(d); }
  return (cache = d.secret);
}
const mac = (key, text) => crypto.createHmac('sha256', key).update(text).digest('base64url');
const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// A signed, expiring note: used for the challenge a passkey must answer and for the session it earns.
async function seal(kind, body, minutes) {
  const text = b64u(JSON.stringify({ k: kind, e: Date.now() + minutes * 60000, n: crypto.randomBytes(12).toString('hex'), ...body }));
  return `${text}.${mac(await secret(), kind + ':' + text)}`;
}
async function unseal(kind, token) {
  const [text, sig] = String(token || '').split('.');
  if (!text || !sig || !sameText(sig, mac(await secret(), kind + ':' + text))) return null;
  let v;
  try { v = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')); } catch { return null; }
  return v && v.k === kind && v.e > Date.now() ? v : null;
}

export async function sessionRole(token) {
  const v = await unseal('session', token);
  return v && (v.r === 'owner' || v.r === 'viewer') ? v.r : null;
}

function site(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const local = globalThis.__cycleBlobLib && /^localhost(:\d+)?$/.test(host);   // local tests only
  if (!local && !HOSTS.includes(host)) throw Object.assign(new Error('host'), { status: 400 });
  return local ? { rpID: 'localhost', origin: 'http://' + host } : { rpID: 'laurenappl.com', origin: HOSTS.map((h) => 'https://' + h) };
}

// path is what follows "auth/". role is the key's role, or null when no key came with the request.
export async function passkeyRoute(req, path, role, body) {
  const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } = await wa();
  const { rpID, origin } = site(req);

  if (path === 'register-options' || path === 'register-verify') {
    if (!role) return [401, { error: 'locked' }];   // only a device that already holds a key may add a passkey
    const store = await loadKeys();
    if (path === 'register-options') {
      const options = await generateRegistrationOptions({
        rpName: 'Cycle weather', rpID,
        userName: role === 'owner' ? 'Cycle weather (mine)' : 'Cycle weather (viewing)',
        userDisplayName: role === 'owner' ? 'Cycle weather (mine)' : 'Cycle weather (viewing)',
        userID: new TextEncoder().encode('cycle-' + role),
        challenge: await seal('reg', { r: role }, 10),
        attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      return [200, options];
    }
    let claimed = null;
    const check = await verifyRegistrationResponse({
      response: body, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      expectedChallenge: async (c) => { claimed = await unseal('reg', Buffer.from(c, 'base64url').toString('utf8')); return !!claimed && claimed.r === role; },
    });
    if (!check.verified || !check.registrationInfo) return [400, { error: 'not verified' }];
    const c = check.registrationInfo.credential;
    store.passkeys = store.passkeys.filter((p) => p.id !== c.id).slice(-19);
    store.passkeys.push({ id: c.id, key: b64u(c.publicKey), counter: c.counter, role, added: new Date().toISOString() });
    if (!store.secret) store.secret = await secret();
    await saveKeys(store);
    return [200, { token: await seal('session', { r: role }, SESSION_HOURS * 60), role }];
  }

  if (path === 'login-options') {
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', challenge: await seal('login', {}, 10) });
    return [200, options];
  }
  if (path === 'login-verify') {
    const store = await loadKeys();
    const found = store.passkeys.find((p) => p.id === (body && body.id));
    if (!found) return [401, { error: 'unknown passkey' }];
    const check = await verifyAuthenticationResponse({
      response: body, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      expectedChallenge: async (c) => !!(await unseal('login', Buffer.from(c, 'base64url').toString('utf8'))),
      credential: { id: found.id, publicKey: new Uint8Array(Buffer.from(found.key, 'base64url')), counter: found.counter || 0 },
    });
    if (!check.verified) return [401, { error: 'not verified' }];
    if (check.authenticationInfo.newCounter !== (found.counter || 0)) { found.counter = check.authenticationInfo.newCounter; await saveKeys(store); }
    return [200, { token: await seal('session', { r: found.role }, SESSION_HOURS * 60), role: found.role }];
  }
  return [404, { error: 'no such thing' }];
}
