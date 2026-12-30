#!/usr/bin/env node
/* Makes the copy of the site that goes online.

   index.html is written, and kept, as ONE file with every picture inside it. That is what makes it easy to work on and to preview. It is also 5 MB, and a phone
   on mobile data had to pull all of it down before it could show anything.

   This script runs by itself each time the site is published (vercel.json: buildCommand). It leaves the repository alone and writes a second copy into dist/:

     - every picture of 4 KB or more that is written into index.html becomes a file of its own in /a/ (named after its contents, so browsers may keep it for good);
       the page that is left is about a quarter of the size, and a phone fetches each picture only when it is about to show it
     - a few lines are added to the top of the page that fetch the pictures in a sensible order: first the handful the start screen needs (the loading cover waits
       for those), then what Home shows after the opening, then, quietly, everything else, so the other pages still open at once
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
const TYPES = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/avif': 'avif', 'font/woff2': 'woff2', 'font/woff': 'woff' };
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

/* the few lines that fetch the pictures, in three goes */
function loader(lists) {
  return `<script id="appl-assets">
/* On the live site the pictures are files of their own (tools/build.mjs takes them out of this page when the site is published), so the page arrives quickly and a phone fetches a
   picture only when it is about to show it. This fetches them ahead of time in three goes, so nothing is ever seen arriving late:
     first   the few the start screen needs. The loading cover waits for these (see the last script of the page), never more than six seconds.
     second  what Home shows once the opening is over: the clouds, the washing line, the characters. They arrive while the start screen is up and the opening plays.
     rest    everything else (the Shop, Work, the game ...), a couple at a time once Home has settled, so those pages open at once. These are only put in the
             browser's store of files; nothing is held in memory for them. Not on a "save data" connection, and not in the lighter versions the safety net falls back to.
   A picture that fails is asked for again, twice. */
(function () {
  var A = window.AppLAssets = ${JSON.stringify({ gate: lists.gate, home: lists.home, rest: lists.rest })};
  var keep = A.keep = []; A.got = 0; A.failed = 0;
  function one(u, tries, first) {
    return new Promise(function (ok) {
      var im = new Image(); keep.push(im);
      if (first) { try { im.fetchPriority = 'high'; } catch (e) {} }
      im.onload = function () { A.got++; ok(true); };
      im.onerror = function () { if (tries > 0) setTimeout(function () { one(u, tries - 1, first).then(ok); }, 700); else { A.failed++; ok(false); } };
      im.decoding = 'async'; im.src = u;
    });
  }
  function all(list, atOnce, first) {
    return new Promise(function (done) {
      var i = 0, busy = 0;
      (function next() {
        if (i >= list.length) { if (!busy) done(); return; }
        while (busy < atOnce && i < list.length) { busy++; one(list[i++], 2, first).then(function () { busy--; next(); }); }
      })();
    });
  }
  /* the rest are only put in the browser's own store of files (no picture is made from them until a page shows it), two at a time */
  function quietly(list) {
    if (!window.fetch) return all(list, 2);
    return new Promise(function (done) {
      var i = 0, busy = 0;
      (function next() {
        if (i >= list.length) { if (!busy) done(); return; }
        while (busy < 2 && i < list.length) { busy++; var fin = function () { A.got++; busy--; next(); }; fetch(list[i++]).then(function (r) { return r.arrayBuffer(); }).then(fin, fin); }
      })();
    });
  }
  A.first = all(A.gate, 16, true);
  A.second = A.first.then(function () { return all(A.home, 8); });
  var root = document.documentElement, conn = navigator.connection;
  function homeBusy() { var s = document.querySelector('.hero .stage'), c = s && s.classList; return !!(c && s.offsetParent && (c.contains('gated') || c.contains('intro') || !c.contains('sky-on'))); }
  A.second.then(function () {
    if ((conn && conn.saveData) || root.classList.contains('appl-calm')) return;
    var calm = 0, iv = setInterval(function () {
      if (document.hidden) return;
      calm = homeBusy() ? 0 : calm + 1;
      if (calm >= 5) { clearInterval(iv); A.third = quietly(A.rest); }
    }, 1000);
  });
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

  /* which pictures come first: tools/first-pictures.json lists them by their contents-hash (it was recorded by watching what a phone and a laptop ask for on the start
     screen and on Home). A picture it does not know, because it was added since, simply arrives with "the rest": nothing breaks, it is only fetched a little later. */
  let known = { gate: [], home: [] };
  try { known = JSON.parse(fs.readFileSync(path.join(SRC, 'tools', 'first-pictures.json'), 'utf8')); } catch (e) { console.log('  (no tools/first-pictures.json: every picture is fetched in page order)'); }
  const isPic = a => a.mime.startsWith('image/');
  const pick = list => (list || []).map(h => assets.find(a => a.hash === h && isPic(a))).filter(Boolean);
  const gate = pick(known.gate), home = pick(known.home).filter(a => !gate.includes(a));
  const rest = assets.filter(a => isPic(a) && !gate.includes(a) && !home.includes(a));
  const lists = { gate: gate.map(a => a.url), home: home.map(a => a.url), rest: rest.map(a => a.url) };

  const head = /<head[^>]*>/i.exec(html);
  if (!head) throw new Error('index.html has no <head>');
  const firstScript = html.indexOf('<script', head.index);
  const charset = /<meta charset[^>]*>/i.exec(html);
  const at = charset ? charset.index + charset[0].length : head.index + head[0].length;
  const stamp = crypto.createHash('sha256').update(page).digest('hex').slice(0, 10);
  const preload = gate.map(a => `<link rel="preload" as="image" href="${a.url}"${a.mime === 'image/webp' ? ' type="image/webp"' : ''} fetchpriority="high">`).join('\n');   // ahead of everything else the page asks for
  const inject = `\n<meta name="appl-build" content="pictures as files · ${assets.length} · ${stamp}">\n${preload}\n${loader(lists)}`;
  const built = html.slice(0, at) + inject + html.slice(at);
  if (firstScript > 0 && firstScript < at) throw new Error('a script comes before the place the picture list goes');
  fs.writeFileSync(path.join(OUT, 'index.html'), built);

  const taken = assets.reduce((s, a) => s + a.bytes, 0);
  console.log(`build: index.html ${kb(page.length)} -> ${kb(built.length)}; ${assets.length} pictures (${kb(taken)}) moved to /${DIR}/; first ${gate.length} (${kb(gate.reduce((s, a) => s + a.bytes, 0))}), then ${home.length} (${kb(home.reduce((s, a) => s + a.bytes, 0))}), rest ${rest.length} (${kb(rest.reduce((s, a) => s + a.bytes, 0))}); ${Date.now() - t0} ms`);

  if (arg('check')) {
    /* put every picture back and compare with the original, byte for byte */
    const lines = inject.length;
    let back = built.slice(0, at) + built.slice(at + lines);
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
