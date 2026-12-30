#!/usr/bin/env node
/* Makes the copy of the site that goes online.

   index.html is written, and kept, as ONE file with every picture inside it. That is what makes it easy to work on and to preview. It is also 5 MB, and a phone
   had to pull all of it down again every time anything in it changed.

   This script runs by itself each time the site is published (vercel.json: buildCommand). It leaves the repository alone and writes a second copy into dist/:

     - every picture of 4 KB or more that is written into index.html becomes a file of its own in /a/ (named after its contents, so a browser keeps it for good
       and never fetches it twice); the page that is left is about a quarter of the size
     - a few lines are added to the top of the page that fetch the pictures: what Home shows first, with the loading cover held until they are all in, then,
       quietly, what only the other pages show. The page was written to have every picture there the moment it appears, and this keeps that true
     - everything else in the repository (media/, cycle/, blog/, the icons, lite.html ...) is copied across unchanged

   Nothing a visitor sees is changed. If anything here goes wrong the page is published exactly as it is in the repository, and the build log says so.

   By hand:  node tools/build.mjs                  -> dist/
             node tools/build.mjs --out some/dir   -> somewhere else
             node tools/build.mjs --check          -> also rebuilds every picture from dist/ and proves it is byte-for-byte what index.html held */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const SRC = path.resolve(arg('src') && arg('src') !== true ? arg('src') : ROOT);
const OUT = path.resolve(arg('out') && arg('out') !== true ? arg('out') : path.join(SRC, 'dist'));
const MIN = 4096;                                   // smaller pictures stay inside the page: a request of their own would cost more than it saves
const DIR = 'a';                                    // where the pictures go: /a/<contents-hash>.<type>
const SKIP = new Set(['.git', '.github', '.vercel', '.gitignore', '.vercelignore', 'node_modules', 'dist', 'tools', 'api', 'package.json', 'package-lock.json', 'vercel.json', 'README.md', 'CLAUDE.md']);
/* Pictures only. The two lettering fonts written into the page (38 KB together) stay inside it on purpose: a font that arrives as a file of its own shows its words
   in a stand-in font for a moment first, and inside the page it is there from the first frame. */
const TYPES = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/avif': 'avif' };
const kb = n => (n / 1024).toFixed(0) + ' KB';

function copyTree() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const name of fs.readdirSync(SRC)) {
    if (SKIP.has(name) || path.resolve(SRC, name) === OUT) continue;
    fs.cpSync(path.join(SRC, name), path.join(OUT, name), { recursive: true, dereference: true });
  }
}

/* take the pictures out of the page; returns the new page and the list of what was taken, in the order the page mentions them */
function lift(html) {
  const assets = [], byHash = new Map();
  const put = (mime, b64) => {
    const ext = TYPES[mime]; if (!ext) return null;
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length < MIN) return null;
    if (bytes.toString('base64').replace(/=+$/, '') !== b64.replace(/=+$/, '')) return null;          // not clean base64: leave it exactly as it is
    const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    let a = byHash.get(hash);
    if (!a) { a = { hash, url: '/' + DIR + '/' + hash + '.' + ext, mime, bytes: bytes.length, uses: 0, data: bytes }; byHash.set(hash, a); assets.push(a); }
    a.uses++;
    return a.url;
  };
  /* 1. a picture written out whole:            data:image/webp;base64,AAAA...
     2. one a script joins from two pieces:     'data:image/webp;base64,' + 'AAAA...' */
  let out = html.replace(/(['"])data:([a-z]+\/[a-z0-9.+-]+);base64,\1\s*\+\s*(['"])([A-Za-z0-9+/]+={0,2})\3/g, (m, q1, mime, q2, b64) => { const u = put(mime, b64); return u ? q1 + u + q1 : m; });
  out = out.replace(/data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})/g, (m, mime, b64) => put(mime, b64) || m);
  return { html: out, assets };
}

/* the few lines that fetch the pictures */
function loader(lists) {
  return `<script id="appl-assets">
/* On the live site the pictures are files of their own (tools/build.mjs takes them out of this page when the site is published). The page was written with every
   picture inside it, so it expects each one to be there the moment it shows. This keeps that true:
     now    what Home shows (and any picture not yet sorted): fetched straight away. The loading cover stays until they are all in (see the last script of the
            page), so nothing is ever seen arriving late.
     later  what only the other pages show (the Shop, Work, the game ...): fetched quietly, two at a time, as soon as the first lot is in, so those pages open
            at once. These are only put in the browser's store of files; nothing is held in memory for them. Not on a "save data" connection, and not in the
            lighter versions the safety net falls back to.
   Opened straight onto another page (a link to the Shop, say), everything counts as "now", just as it did when the pictures were inside the page.
   A picture that fails is asked for again, twice. If the connection stalls (not one picture has finished arriving for half a minute) the page stops waiting. */
(function () {
  var A = window.AppLAssets = ${JSON.stringify({ now: lists.now, later: lists.later })};
  var keep = A.keep = [], root = document.documentElement, conn = navigator.connection;
  A.got = 0; A.failed = 0; A.last = Date.now();
  function one(u, tries) {
    return new Promise(function (ok) {
      var im = new Image(); keep.push(im);
      im.onload = function () { A.got++; A.last = Date.now(); ok(true); };
      im.onerror = function () { A.last = Date.now(); if (tries > 0) setTimeout(function () { one(u, tries - 1).then(ok); }, 700); else { A.failed++; ok(false); } };
      im.decoding = 'async'; im.src = u;
    });
  }
  function all(list, atOnce) {
    return new Promise(function (done) {
      var i = 0, busy = 0;
      (function next() {
        if (i >= list.length) { if (!busy) done(); return; }
        while (busy < atOnce && i < list.length) { busy++; one(list[i++], 2).then(function () { busy--; next(); }); }
      })();
    });
  }
  /* "later" pictures are only put in the browser's own store of files (no picture is made from them until a page shows it), two at a time */
  function quietly(list) {
    if (!window.fetch) return all(list, 2);
    return new Promise(function (done) {
      var i = 0, busy = 0;
      (function next() {
        if (i >= list.length) { if (!busy) done(); return; }
        while (busy < 2 && i < list.length) { busy++; var fin = function () { busy--; next(); }; fetch(list[i++]).then(function (r) { return r.arrayBuffer(); }).then(fin, fin); }
      })();
    });
  }
  var elsewhere = !/^#?(home)?$/.test(location.hash || '');          // the address opens another page than Home
  var list = elsewhere ? A.now.concat(A.later) : A.now;
  A.need = list.length;
  var fetched = all(list, 8);
  A.ready = new Promise(function (ok) {
    var done = false, iv = setInterval(function () { if (Date.now() - A.last > 30000) fin(); }, 1000);     // half a minute: on a very slow connection the big pictures take a while each
    function fin() { if (done) return; done = true; clearInterval(iv); ok(); }
    fetched.then(fin);
  });
  if (!elsewhere) fetched.then(function () { if ((conn && conn.saveData) || root.classList.contains('appl-calm')) return; A.rest = quietly(A.later); });
})();
</script>
`;
}

function build() {
  const t0 = Date.now();
  const page = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
  copyTree();
  const { html, assets } = lift(page);
  if (!assets.length) throw new Error('no pictures found in index.html: it may already have been built');
  fs.mkdirSync(path.join(OUT, DIR), { recursive: true });
  for (const a of assets) fs.writeFileSync(path.join(OUT, a.url.slice(1)), a.data);

  /* which pictures the cover waits for: tools/first-pictures.json sorts them by their contents-hash (it was recorded by watching what a phone and a laptop ask for
     on Home and on the other pages). "later" pictures are the ones only other pages show. A picture the file does not know, because it was added since, counts as
     "now": it can never be seen arriving late, it only makes a first visit a little slower until the file is brought up to date. */
  let known = { first: [], later: [] };
  try { known = JSON.parse(fs.readFileSync(path.join(SRC, 'tools', 'first-pictures.json'), 'utf8')); } catch (e) { console.log('  (no tools/first-pictures.json: every picture is fetched before the page shows)'); }
  const laterSet = new Set(known.later || []), order = new Map((known.first || []).map((h, i) => [h, i]));
  const later = assets.filter(a => laterSet.has(a.hash));
  const now = assets.filter(a => !laterSet.has(a.hash)).sort((a, b) => (order.has(a.hash) ? order.get(a.hash) : 1e9) - (order.has(b.hash) ? order.get(b.hash) : 1e9));
  const unsorted = now.filter(a => !order.has(a.hash));
  const lists = { now: now.map(a => a.url), later: later.map(a => a.url) };

  const head = /<head[^>]*>/i.exec(html);
  if (!head) throw new Error('index.html has no <head>');
  const firstScript = html.indexOf('<script', head.index);
  const charset = /<meta charset[^>]*>/i.exec(html);
  const at = charset ? charset.index + charset[0].length : head.index + head[0].length;
  const stamp = crypto.createHash('sha256').update(page).digest('hex').slice(0, 10);
  const inject = `\n<meta name="appl-build" content="pictures as files · ${assets.length} · ${stamp}">\n${loader(lists)}`;
  const built = html.slice(0, at) + inject + html.slice(at);
  if (firstScript > 0 && firstScript < at) throw new Error('a script comes before the place the picture list goes');
  fs.writeFileSync(path.join(OUT, 'index.html'), built);

  const sum = l => l.reduce((s, a) => s + a.bytes, 0);
  console.log(`build: index.html ${kb(page.length)} -> ${kb(built.length)}; ${assets.length} pictures (${kb(sum(assets))}) moved to /${DIR}/; ${now.length} (${kb(sum(now))}) before the page shows, ${later.length} (${kb(sum(later))}) after; ${Date.now() - t0} ms`);
  if (unsorted.length) console.log(`build: ${unsorted.length} picture${unsorted.length > 1 ? 's are' : ' is'} not sorted in tools/first-pictures.json (${kb(sum(unsorted))}): fetched before the page shows, which is always safe`);

  if (arg('check')) {
    /* put every picture back and compare with the original, byte for byte */
    let back = built.slice(0, at) + built.slice(at + inject.length);
    for (const a of assets) {
      const b64 = fs.readFileSync(path.join(OUT, a.url.slice(1))).toString('base64');
      back = back.split(a.url).join('data:' + a.mime + ';base64,' + b64);
    }
    const norm = s => s.replace(/(['"])data:([a-z]+\/[a-z0-9.+-]+);base64,\1\s*\+\s*(['"])([A-Za-z0-9+/]+={0,2})\3/g, (m, q1, mime, q2, b64) => q1 + 'data:' + mime + ';base64,' + b64 + q1);
    const same = norm(page) === back;
    console.log(same ? 'check: every picture restored from dist/ matches index.html byte for byte' : 'check: MISMATCH');
    if (!same) process.exitCode = 2;
  }
  return { assets, lists };
}

try {
  build();
} catch (e) {
  /* never leave the site unpublished: put the page up exactly as it is in the repository */
  console.error('build: could not make the lighter copy (' + (e && e.message) + '). Publishing index.html as it is.');
  try { copyTree(); } catch (e2) { console.error('build: copying failed too: ' + (e2 && e2.message)); process.exit(1); }
}
