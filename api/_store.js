/* Where the site keeps things: a private database on Cloudflare, reached through a small Worker ("laurenappl-store").
   It offers the same get / put / head that Vercel Blob did, so the rest of the code did not have to change.
   Each request carries the short-lived pass Vercel gives this site's live functions; the Worker checks it. There is no key to store anywhere. */
import { getVercelOidcToken } from '@vercel/oidc';

const BASE = process.env.APPL_STORE_URL || 'https://laurenappl-store.yb9gdshk67.workers.dev';
const oops = (name, msg) => Object.assign(new Error(msg), { name });
async function call(path, init = {}) {
  const token = globalThis.__applStoreToken || await getVercelOidcToken();
  const once = () => fetch(BASE + '/' + path, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4000) });
  let r;
  try { r = await once(); } catch (e) { if (init.method === 'PUT') throw oops('BlobServiceNotAvailable', 'store unavailable'); try { r = await once(); } catch (x) { throw oops('BlobServiceNotAvailable', 'store unavailable'); } }
  if (r.ok || r.status === 404) return r;
  if (r.status === 412) throw oops('BlobPreconditionFailedError', 'Precondition failed');
  if (r.status === 401) throw oops('BlobAccessError', 'store access denied');
  if (r.status === 507) throw oops('BlobError', 'store limit reached');
  throw oops('BlobError', 'store answered ' + r.status);
}
const facts = r => ({ etag: r.headers.get('x-store-etag'), size: Number(r.headers.get('x-store-size')), uploadedAt: new Date(Number(r.headers.get('x-store-at'))) });

export async function get(path) {
  const r = await call(path);
  if (r.status === 404) return null;
  const blob = facts(r);
  return { statusCode: 200, stream: r.body, headers: new Headers({ 'last-modified': blob.uploadedAt.toUTCString() }), blob };
}
export async function head(path) {
  const r = await call(path, { method: 'HEAD' });
  if (r.status === 404) throw oops('BlobNotFoundError', 'not found');
  return facts(r);
}
export async function put(path, body, o = {}) {
  const r = await call(path, { method: 'PUT', body, headers: { 'Content-Type': o.contentType || 'application/json', ...(o.ifMatch ? { 'X-If-Match': o.ifMatch } : o.allowOverwrite ? {} : { 'X-If-New': '1' }) } });
  if (!r.ok) throw oops('BlobError', 'store did not save');
  return r.json();
}
