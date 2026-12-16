import { ZipBuilder } from './lib/zip.js';

/* ───────────── helpers ───────────── */
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtBytes = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB');
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pad = (n) => String(n).padStart(2, '0');
function hashStr(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36).slice(0, 6); }

function log(msg) {
  const el = $('#log');
  el.textContent += `[${new Date().toLocaleTimeString([], { hour12: false })}] ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}
const setSub = (t) => ($('#sub').textContent = t);
const setProgress = (f) => ($('#fill').style.width = Math.max(0, Math.min(1, f)) * 100 + '%');
function setState(kind, text) { $('#state').className = 'state ' + kind; $('#stateText').textContent = text; }
function banner(text, ok) { const b = $('#banner'); b.hidden = false; b.textContent = text; b.className = 'banner' + (ok ? ' ok' : ''); }

/* ───────────── state ───────────── */
let cfg, stopped = false, finished = false, workerWinId = null;
const t0 = Date.now();
const zip = new ZipBuilder();
let ROOT = 'site/';
const stats = { pages: 0, files: 0, bytes: 0 };
const failed = [];
const skipped = [];
const usedPaths = new Set();
const assets = new Map(); // absolute url -> Promise<{path,type}|null>
const pages = [];         // { url, base, doc, key, title, out }
const pagesByKey = new Map();
setInterval(() => { if (!finished) $('#sTime').textContent = fmtTime((Date.now() - t0) / 1000); }, 1000);

function refreshStats() {
  $('#sPages').textContent = stats.pages;
  $('#sFiles').textContent = stats.files;
  $('#sSize').textContent = fmtBytes(stats.bytes);
  if (stats.files) { $('#dl').disabled = false; $('#dlText').textContent = `Download ZIP · ${stats.files} files`; }
}

/* ───────────── url + path utils ───────────── */
const extOf = (p) => ((p.match(/\.([a-z0-9]{1,6})$/i) || [])[1] || '').toLowerCase();
const IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'apng', 'jfif']);
const FONT = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot']);
const MEDIA = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mp3', 'wav', 'm4a', 'mov', 'm4v', 'aac', 'flac', 'oga']);
function typeFromExt(e) { if (e === 'css') return 'css'; if (e === 'js' || e === 'mjs') return 'js'; if (IMG.has(e)) return 'img'; if (FONT.has(e)) return 'font'; if (MEDIA.has(e)) return 'media'; return null; }
function typeFromMime(m) {
  m = (m || '').split(';')[0].trim().toLowerCase();
  if (m === 'text/css') return 'css';
  if (/javascript|ecmascript/.test(m)) return 'js';
  if (m.startsWith('image/')) return 'img';
  if (m.startsWith('font/') || /font/.test(m)) return 'font';
  if (m.startsWith('video/') || m.startsWith('audio/')) return 'media';
  return null;
}
const MIME_EXT = { 'text/css': 'css', 'application/javascript': 'js', 'text/javascript': 'js', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav' };
const DIRS = { css: 'css', js: 'js', img: 'images', font: 'fonts', media: 'media', other: 'other' };
const enabled = (t) => (t === 'other' ? true : !!cfg.types[t]);

function resolveUrl(raw, base) {
  if (raw == null) return null;
  raw = String(raw).trim();
  if (!raw || raw[0] === '#' || /^(data|blob|javascript|mailto|tel|about|chrome|file|sms|ftp):/i.test(raw)) return null;
  try { const u = new URL(raw, base); if (!/^https?:$/.test(u.protocol)) return null; u.hash = ''; return u.href; } catch { return null; }
}
const fragOf = (raw) => { const i = String(raw).indexOf('#'); return i > -1 ? String(raw).slice(i) : ''; };
const stripIndex = (p) => p.replace(/\/(index|default)\.(html?|php|aspx?)$/i, '/');
const siteKey = (u) => { const x = new URL(u); return x.hostname.replace(/^www\./, '').toLowerCase() + stripIndex(x.pathname).replace(/\/+$/, '') + x.search; };
function safeSeg(s) { let t = s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, ''); if (!t || /^\.+$/.test(t)) t = hashStr(s); return t.slice(0, 80); }
function uniq(path) {
  let p = path, n = 2;
  const dot = path.lastIndexOf('.'), slash = path.lastIndexOf('/');
  const stem = dot > slash ? path.slice(0, dot) : path, ext = dot > slash ? path.slice(dot) : '';
  while (usedPaths.has(p.toLowerCase())) p = `${stem}-${n++}${ext}`;
  usedPaths.add(p.toLowerCase());
  return p;
}
function relPath(from, to) {
  const f = from.split('/'); f.pop();
  const t = to.split('/');
  let i = 0;
  while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++;
  return '../'.repeat(f.length - i) + t.slice(i).join('/');
}
function pageOutPath(url, single) {
  if (single) return uniq('index.html');
  const u = new URL(url);
  const p = stripIndex(u.pathname);
  const segs = p.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).map(safeSeg);
  let out;
  if (p.endsWith('/') || !segs.length) out = [...segs, 'index.html'].join('/');
  else {
    const last = segs[segs.length - 1];
    if (/\.(html?|php|aspx?|jsp|cfm)$/i.test(last)) { segs[segs.length - 1] = last.replace(/\.[a-z]+$/i, '.html'); out = segs.join('/'); }
    else out = [...segs, 'index.html'].join('/');
  }
  if (u.search) out = out.replace(/\.html$/, `-${hashStr(u.search)}.html`);
  return uniq(out);
}
function assetPath(url, type, mime) {
  const u = new URL(url);
  let name = u.pathname.split('/').filter(Boolean).pop() || 'file';
  try { name = decodeURIComponent(name); } catch { /* keep */ }
  let ext = extOf(name);
  const m = (mime || '').split(';')[0].trim().toLowerCase();
  if (!ext || (type === 'css' && ext !== 'css') || (type === 'js' && !['js', 'mjs'].includes(ext))) ext = MIME_EXT[m] || ext || { css: 'css', js: 'js', img: 'png', font: 'woff2', media: 'mp4' }[type] || 'bin';
  const stem = safeSeg(name.replace(/\.[a-z0-9]{1,6}$/i, '')) || 'file';
  const dir = `assets/${DIRS[type] || 'other'}/`;
  let cand = `${dir}${stem}.${ext}`;
  if (usedPaths.has(cand.toLowerCase())) cand = `${dir}${stem}-${hashStr(url)}.${ext}`;
  return uniq(cand);
}

/* ───────────── network ───────────── */
const sem = { n: 0, q: [] };
async function limit(fn) {
  if (sem.n >= 8) await new Promise((r) => sem.q.push(r));
  sem.n++;
  try { return await fn(); } finally { sem.n--; sem.q.shift()?.(); }
}
async function fetchBin(url, { maxBytes, timeout = 30000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const len = +r.headers.get('content-length') || 0;
    if (maxBytes && len > maxBytes) { ctrl.abort(); const e = new Error(`too large (${fmtBytes(len)})`); e.skip = true; throw e; }
    const buf = await r.arrayBuffer();
    if (maxBytes && buf.byteLength > maxBytes) { const e = new Error(`too large (${fmtBytes(buf.byteLength)})`); e.skip = true; throw e; }
    return { buf, type: r.headers.get('content-type') || '', url: r.url || url };
  } catch (e) {
    if (e.name === 'AbortError' && !e.skip) throw new Error('timed out');
    throw e;
  } finally { clearTimeout(timer); }
}
async function fetchRetry(url, opts) {
  try { return await limit(() => fetchBin(url, opts)); }
  catch (e) { if (e.skip || /HTTP 4/.test(e.message)) throw e; await sleep(400); return await limit(() => fetchBin(url, opts)); }
}
function decodeText(buf, ct) {
  let label = (/charset=([\w-]+)/i.exec(ct || '') || [])[1];
  if (!label) { const head = new TextDecoder('latin1').decode(buf.slice(0, 3000)); label = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || /@charset\s+["']([\w-]+)/i.exec(head) || [])[1]; }
  try { return new TextDecoder(label || 'utf-8').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

/* ───────────── assets ───────────── */
function noteFail(url, e) {
  if (e.skip) { skipped.push({ url, reason: e.message }); } else { failed.push({ url, reason: e.message }); }
  log(`  ✗ ${url.slice(0, 110)} (${e.message})`);
  showIssues();
}
function showIssues() {
  const n = failed.length + skipped.length;
  if (!n) return;
  $('#issuesBox').hidden = false;
  $('#issuesSum').textContent = `${failed.length} failed · ${skipped.length} skipped (left pointing at the live URL)`;
  const ul = $('#issues'); ul.innerHTML = '';
  for (const it of [...failed, ...skipped].slice(0, 300)) {
    const li = document.createElement('li');
    const p = document.createElement('span'); p.className = 't'; p.textContent = it.url;
    const r = document.createElement('span'); r.className = 'p'; r.style.color = 'var(--err)'; r.textContent = it.reason;
    li.append(r, p); ul.appendChild(li);
  }
}

function getAsset(abs, hint, chain = []) {
  if (hint && !enabled(hint)) return Promise.resolve(null);
  if (chain.includes(abs)) return Promise.resolve(null);
  if (assets.has(abs)) return assets.get(abs);
  const p = loadAsset(abs, hint, chain).catch((e) => { noteFail(abs, e); return null; });
  assets.set(abs, p);
  return p;
}

async function loadAsset(abs, hint, chain) {
  if (stopped) return null;
  const res = await fetchRetry(abs, { maxBytes: cfg.maxMB * 1048576 });
  const finalUrl = res.url;
  if (/text\/html/i.test(res.type) && hint !== 'other') throw new Error('returned an HTML page instead of a file');
  const type = typeFromMime(res.type) || typeFromExt(extOf(new URL(finalUrl).pathname)) || hint || 'other';
  if (!enabled(type)) return null;
  const path = assetPath(finalUrl, type, res.type);
  let data = new Uint8Array(res.buf);
  if (type === 'css') {
    const css = await processCss(decodeText(res.buf, res.type), finalUrl, path, [...chain, abs]);
    data = new TextEncoder().encode(css);
  }
  await zip.add(ROOT + path, data);
  stats.files++; stats.bytes += data.length; refreshStats();
  return { path, type };
}

const CSS_RE = /@import\s+(?:url\(\s*(['"]?)([^'")\s]+)\1\s*\)|(['"])([^'"]+)\3)|url\(\s*(['"]?)([^'")]*?)\5\s*\)/gi;
function guessHint(abs) { try { return typeFromExt(extOf(new URL(abs).pathname)); } catch { return null; } }
async function processCss(text, baseUrl, fromPath, chain) {
  const matches = [...text.matchAll(CSS_RE)];
  if (!matches.length) return text;
  const reps = await Promise.all(matches.map(async (m) => {
    const isImport = m[0].startsWith('@');
    const raw = isImport ? (m[2] || m[4]) : m[6];
    const abs = resolveUrl(raw, baseUrl);
    if (!abs) return null;
    const a = await getAsset(abs, isImport ? 'css' : guessHint(abs), chain);
    const target = a ? relPath(fromPath, a.path) : abs;
    return isImport ? `@import url("${target}")` : `url("${target}${fragOf(raw)}")`;
  }));
  let out = '', last = 0;
  matches.forEach((m, i) => { out += text.slice(last, m.index) + (reps[i] ?? m[0]); last = m.index + m[0].length; });
  return out + text.slice(last);
}

function parseSrcset(s) {
  const out = [];
  for (const m of String(s).matchAll(/\s*([^\s,][^\s]*?)(?:\s+([0-9.]+[wx]))?\s*(?:,|$)/g)) {
    if (m[1]) out.push({ url: m[1].replace(/,+$/, ''), desc: m[2] || '' });
  }
  return out;
}

/* ───────────── page processing ───────────── */
function linkHint(el) {
  const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
  if (rel.includes('stylesheet')) return 'css';
  if (rel.some((r) => ['icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon', 'shortcut'].includes(r))) return 'img';
  if (rel.includes('modulepreload')) return 'js';
  if (rel.includes('preload') || rel.includes('prefetch')) {
    const as = (el.getAttribute('as') || '').toLowerCase();
    return { font: 'font', style: 'css', script: 'js', image: 'img' }[as] || null;
  }
  return null;
}
const ATTR_TABLE = [
  ['link[href]', 'href', linkHint],
  ['script[src]', 'src', () => 'js'],
  ['img[src]', 'src', () => 'img'], ['img[data-src]', 'data-src', () => 'img'], ['img[data-lazy-src]', 'data-lazy-src', () => 'img'], ['img[data-original]', 'data-original', () => 'img'],
  ['source[src]', 'src', (el) => (/^(video|audio)$/i.test(el.parentElement?.tagName || '') ? 'media' : 'img')],
  ['video[src]', 'src', () => 'media'], ['audio[src]', 'src', () => 'media'], ['video[poster]', 'poster', () => 'img'],
  ['input[type="image"][src]', 'src', () => 'img'],
  ['use[href]', 'href', () => 'img'],
  ['[data-bg]', 'data-bg', () => 'img'], ['[data-background]', 'data-background', () => 'img'], ['[data-background-image]', 'data-background-image', () => 'img'],
];

async function processPage(page) {
  const { doc, base, out } = page;
  const jobs = [];
  doc.querySelectorAll('base').forEach((b) => b.remove());
  doc.querySelectorAll('meta[charset], meta[http-equiv="Content-Type" i]').forEach((m) => m.remove());
  if (doc.head) { const m = doc.createElement('meta'); m.setAttribute('charset', 'utf-8'); doc.head.prepend(m); }
  if (cfg.source === 'rendered') doc.querySelectorAll('script, link[rel~="modulepreload"], link[rel~="preload"][as="script"]').forEach((e) => e.remove());

  for (const [sel, attr, hintFn] of ATTR_TABLE) {
    for (const el of doc.querySelectorAll(sel)) {
      const raw = el.getAttribute(attr);
      const abs = resolveUrl(raw, base);
      if (!abs) continue;
      const hint = hintFn(el);
      if (hint === null) { if (el.tagName === 'LINK') el.setAttribute(attr, abs); continue; }
      jobs.push((async () => {
        const a = await getAsset(abs, hint);
        if (a) { el.setAttribute(attr, relPath(out, a.path) + fragOf(raw)); el.removeAttribute('integrity'); el.removeAttribute('crossorigin'); }
        else el.setAttribute(attr, abs + fragOf(raw));
      })());
    }
  }
  // linked images (lightboxes)
  for (const el of doc.querySelectorAll('a[href]')) {
    const raw = el.getAttribute('href');
    const abs = resolveUrl(raw, base);
    if (!abs) continue;
    if (IMG.has(extOf(new URL(abs).pathname)) && cfg.types.img) jobs.push((async () => { const a = await getAsset(abs, 'img'); if (a) el.setAttribute('href', relPath(out, a.path)); else el.setAttribute('href', abs); })());
  }
  // srcset
  for (const attr of ['srcset', 'data-srcset']) {
    for (const el of doc.querySelectorAll(`img[${attr}], source[${attr}]`)) {
      const items = parseSrcset(el.getAttribute(attr));
      jobs.push((async () => {
        const parts = await Promise.all(items.map(async (it) => {
          const abs = resolveUrl(it.url, base);
          if (!abs) return `${it.url}${it.desc ? ' ' + it.desc : ''}`;
          const a = await getAsset(abs, 'img');
          return `${a ? relPath(out, a.path) : abs}${it.desc ? ' ' + it.desc : ''}`;
        }));
        el.setAttribute(attr, parts.join(', '));
      })());
    }
  }
  // inline CSS
  for (const el of doc.querySelectorAll('[style*="url("]')) jobs.push(processCss(el.getAttribute('style'), base, out, []).then((v) => el.setAttribute('style', v)));
  for (const el of doc.querySelectorAll('style')) { if (el.textContent.includes('url(') || el.textContent.includes('@import')) jobs.push(processCss(el.textContent, base, out, []).then((v) => { el.textContent = v; })); }
  // other relative references -> absolute so they keep working online
  for (const el of doc.querySelectorAll('iframe[src], embed[src], object[data], form[action]')) {
    const attr = el.hasAttribute('src') ? 'src' : el.hasAttribute('data') ? 'data' : 'action';
    const abs = resolveUrl(el.getAttribute(attr), base);
    if (abs) el.setAttribute(attr, abs + fragOf(el.getAttribute(attr)));
  }
  // page links
  for (const el of doc.querySelectorAll('a[href], area[href]')) {
    const raw = el.getAttribute('href');
    if (cfg.types.img && IMG.has(extOf((raw || '').split(/[?#]/)[0]))) continue; // image links handled above
    const abs = resolveUrl(raw, base);
    if (!abs) continue;
    let target = null;
    try { const nl = normalizeLink(raw, base); target = nl ? pagesByKey.get(siteKey(nl)) : null; } catch { /* ignore */ }
    if (target && !(cfg.mode === 'page')) el.setAttribute('href', relPath(out, target.out) + fragOf(raw));
    else el.setAttribute('href', abs + fragOf(raw));
  }
  await Promise.all(jobs);

  const doctype = page.doctype || (doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : '<!DOCTYPE html>');
  const html = `${doctype}\n<!-- Saved with Actinom from ${page.url} on ${new Date().toISOString().slice(0, 10)} -->\n${doc.documentElement.outerHTML}`;
  const data = new TextEncoder().encode(html);
  await zip.add(ROOT + out, data);
  stats.files++; stats.pages++; stats.bytes += data.length; refreshStats();
  addPageRow(page);
}

function addPageRow(page) {
  const li = document.createElement('li');
  const p = document.createElement('span'); p.className = 'p'; p.textContent = page.out;
  const t = document.createElement('span'); t.className = 't'; t.textContent = page.title || page.url;
  li.append(p, t);
  $('#pageList').appendChild(li);
}

/* ───────────── loading pages ───────────── */
function newDoc(html) { return new DOMParser().parseFromString(html, 'text/html'); }
function baseOf(doc, pageUrl) {
  const b = doc.querySelector('base[href]');
  if (!b) return pageUrl;
  try { return new URL(b.getAttribute('href'), pageUrl).href; } catch { return pageUrl; }
}

async function loadOriginal(url) {
  const res = await fetchRetry(url, { maxBytes: 20 * 1048576 });
  if (res.type && !/html|xml/i.test(res.type)) throw new Error('not an HTML page (' + res.type.split(';')[0] + ')');
  const doc = newDoc(decodeText(res.buf, res.type));
  return { url: res.url, base: baseOf(doc, res.url), doc, title: doc.title || '' };
}

async function renderedFromTab(tabId) {
  const [r] = await chrome.scripting.executeScript({
    target: { tabId },
    args: [!!cfg.autoscroll],
    func: async (doScroll) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const sx = scrollX, sy = scrollY;
      if (doScroll) {
        document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; });
        let y = 0; const t0 = Date.now();
        while (Date.now() - t0 < 15000) {
          window.scrollTo({ top: y, left: 0, behavior: 'instant' });
          await sleep(140);
          const h = document.documentElement.scrollHeight;
          if (y + innerHeight >= h) { await sleep(400); if (document.documentElement.scrollHeight <= h) break; }
          y += Math.max(300, innerHeight * 0.8);
        }
        window.scrollTo({ top: sy, left: sx, behavior: 'instant' });
        await sleep(200);
      }
      const styles = [];
      document.querySelectorAll('style').forEach((s, i) => {
        if (!s.textContent.trim() && s.sheet) { try { styles.push([i, [...s.sheet.cssRules].map((r) => r.cssText).join('\n')]); } catch { /* cross-origin */ } }
      });
      return { html: document.documentElement.outerHTML, doctype: document.doctype ? new XMLSerializer().serializeToString(document.doctype) : '<!DOCTYPE html>', url: location.href, base: document.baseURI, title: document.title, styles };
    },
  });
  const v = r?.result;
  if (!v) throw new Error('could not read the page');
  const doc = newDoc(v.html);
  const els = doc.querySelectorAll('style');
  for (const [i, css] of v.styles) if (els[i]) els[i].textContent = css;
  return { url: v.url, base: v.base, doc, title: v.title, doctype: v.doctype };
}

function navigate(tabId, url, timeout = 35000) {
  return new Promise((resolve) => {
    let done = false, seen = false;
    const finish = (ok) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(l); clearTimeout(t); resolve(ok); };
    const l = (id, info) => { if (id !== tabId) return; if (info.status === 'loading') seen = true; if (info.status === 'complete' && seen) finish(true); };
    chrome.tabs.onUpdated.addListener(l);
    const t = setTimeout(() => finish(false), timeout);
    chrome.tabs.update(tabId, { url }).catch(() => finish(false));
  });
}

/* ───────────── crawl ───────────── */
const SKIP_EXT = /\.(pdf|zip|rar|7z|gz|tar|exe|dmg|apk|mp4|mp3|mov|avi|webm|wav|png|jpe?g|gif|webp|svg|ico|css|js|json|xml|txt|docx?|xlsx?|pptx?|woff2?|ttf|eot)$/i;
const SKIP_PATH = /(\/wp-admin|\/wp-login|\/wp-json|\/logout|\/signout|\/cdn-cgi|\/feed\/?$|add-to-cart|\/cart\/?$|\/checkout)/i;
function normalizeLink(raw, base) {
  const abs = resolveUrl(raw, base);
  if (!abs) return null;
  const u = new URL(abs);
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$)/i.test(k)) u.searchParams.delete(k);
  if (SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) return null;
  return u.href;
}
async function fetchText(u) {
  try { const r = await limit(() => fetchBin(u, { maxBytes: 10 * 1048576, timeout: 12000 })); return decodeText(r.buf, r.type); } catch { return ''; }
}
async function sitemapUrls(origin) {
  const maps = [];
  const robots = await fetchText(origin + '/robots.txt');
  for (const m of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) maps.push(m[1]);
  maps.push(origin + '/sitemap.xml');
  const seen = new Set(), out = [];
  async function walk(u, depth) {
    if (seen.has(u) || seen.size > 8) return;
    seen.add(u);
    const xml = await fetchText(u);
    if (!xml) return;
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
    if (/<sitemapindex/i.test(xml)) { if (depth < 2) for (const l of locs.slice(0, 6)) await walk(l, depth + 1); } else out.push(...locs);
  }
  for (const m of [...new Set(maps)].slice(0, 3)) await walk(m, 0);
  return out.slice(0, 3000);
}

async function crawl() {
  const start = new URL(cfg.url);
  const siteHost = start.hostname.replace(/^www\./, '').toLowerCase();
  const sameSite = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase() === siteHost; } catch { return false; } };
  const startUrl = normalizeLink(cfg.url, cfg.url) || cfg.url;
  const primary = [{ url: startUrl, depth: 0 }], secondary = [];
  const queued = new Set([siteKey(startUrl)]);
  const captured = new Set();
  const rendered = cfg.source === 'rendered';

  if (cfg.useSitemap) {
    setSub('Reading sitemap…');
    for (const raw of await sitemapUrls(start.origin)) {
      const u = normalizeLink(raw, start.origin);
      if (!u || !sameSite(u)) continue;
      const k = siteKey(u);
      if (queued.has(k)) continue;
      queued.add(k); secondary.push({ url: u, depth: 1 });
    }
    log(`Sitemap: ${secondary.length} extra URL(s)`);
  }

  let tabId = null;
  if (rendered) {
    const win = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, width: 1280, height: 900 });
    workerWinId = win.id;
    tabId = win.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId: win.id }))[0].id;
    chrome.windows.getCurrent().then((w) => chrome.windows.update(w.id, { focused: true })).catch(() => {});
  }

  let taken = 0, active = 0;
  async function load(url) {
    if (!rendered) return loadOriginal(url);
    const ok = await navigate(tabId, url);
    let tab = await chrome.tabs.get(tabId);
    if (!ok && (!tab.url || tab.url === 'about:blank')) throw new Error('did not load');
    await sleep(900);
    return renderedFromTab(tabId);
  }
  async function worker() {
    while (!stopped) {
      if (taken >= cfg.maxPages) return;
      const item = primary.shift() || secondary.shift();
      if (!item) { if (!active) return; await sleep(60); continue; }
      taken++; active++;
      try {
        log(`Fetching ${item.url}`);
        setSub(`Reading pages… ${pages.length} found · ${item.url.replace(/^https?:\/\//, '').slice(0, 70)}`);
        const pg = await load(item.url);
        if (!sameSite(pg.url)) { taken--; log('  ✗ redirected off-site, skipped'); continue; }
        const key = siteKey(pg.url);
        if (captured.has(key)) { taken--; log('  ✗ duplicate after redirect'); continue; }
        captured.add(key); queued.add(key);
        pg.key = key;
        pg.out = pageOutPath(pg.url, false);
        pages.push(pg); pagesByKey.set(key, pg);
        if (item.depth < cfg.depth) {
          const links = [...pg.doc.querySelectorAll('a[href]')].map((a) => ({ h: a.getAttribute('href'), p: a.closest('footer') ? 2 : a.closest('nav,header,[role="navigation"]') ? 0 : 1 })).sort((a, b) => a.p - b.p);
          let added = 0;
          for (const l of links) {
            const u = normalizeLink(l.h, pg.base);
            if (!u || !sameSite(u)) continue;
            const k = siteKey(u);
            if (queued.has(k)) continue;
            queued.add(k); primary.push({ url: u, depth: item.depth + 1 }); added++;
          }
          if (added) log(`  + ${added} link(s) queued`);
        }
        setProgress(0.35 * Math.min(1, pages.length / cfg.maxPages));
      } catch (e) {
        taken--; noteFail(item.url, e);
      } finally { active--; }
    }
  }
  try { await Promise.all(Array.from({ length: rendered ? 1 : 4 }, worker)); }
  finally { if (workerWinId != null) { await chrome.windows.remove(workerWinId).catch(() => {}); workerWinId = null; } }
}

/* ───────────── downloads ───────────── */
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$('#dl').addEventListener('click', () => {
  const d = new Date();
  saveBlob(zip.build(), `actinom-${ROOT.replace(/\/$/, '')}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.zip`);
});
$('#stop').addEventListener('click', () => { stopped = true; $('#stop').disabled = true; setSub('Stopping…'); log('Stop requested'); });

/* ───────────── main ───────────── */
async function main() {
  const { actinom_job } = await chrome.storage.local.get('actinom_job');
  if (!actinom_job) {
    $('#title').textContent = 'Nothing to download';
    setSub('Click the Actinom icon in your toolbar to start.');
    setState('idle', 'Idle'); return;
  }
  cfg = actinom_job;
  await chrome.storage.local.remove('actinom_job');
  const u0 = new URL(cfg.url);
  const host = u0.hostname.replace(/^www\./, '');
  ROOT = safeSeg(host) + '/';
  $('#title').textContent = cfg.mode === 'site' ? host : (cfg.title || host);
  document.title = `Actinom · ${host}`;
  setState('', 'Working');
  $('#stop').hidden = false;
  log(`Job: ${cfg.mode}, source ${cfg.source}, types ${Object.entries(cfg.types).filter(([, v]) => v).map(([k]) => k).join('/')}, max ${cfg.maxMB} MB`);

  try {
    if (cfg.mode === 'page') {
      setSub('Reading the page…');
      const pg = cfg.source === 'rendered' ? await renderedFromTab(cfg.tabId) : await loadOriginal(cfg.url);
      pg.out = pageOutPath(pg.url, true);
      pg.key = siteKey(pg.url);
      pages.push(pg); pagesByKey.set(pg.key, pg);
    } else {
      await crawl();
    }
    if (!pages.length) throw new Error('No pages could be read. The site may block automated requests.');

    const base = cfg.mode === 'site' ? 0.35 : 0;
    for (let i = 0; i < pages.length; i++) {
      if (stopped) break;
      setSub(`Saving ${i + 1} of ${pages.length}: ${pages[i].out}`);
      setProgress(base + (1 - base) * (i / pages.length));
      log(`Processing ${pages[i].url}`);
      await processPage(pages[i]);
    }
    const report = {
      tool: 'Actinom', created: new Date().toISOString(), source: cfg.source, mode: cfg.mode, startUrl: cfg.url,
      pages: pages.map((p) => ({ url: p.url, file: p.out, title: p.title })),
      totals: { files: stats.files, bytes: stats.bytes }, failed, skipped,
    };
    await zip.add('_actinom-report.json', new TextEncoder().encode(JSON.stringify(report, null, 2)));
    setProgress(1);
    $('#title').textContent = `${stopped ? 'Stopped' : 'Done'} · ${stats.pages} page${stats.pages === 1 ? '' : 's'} saved`;
    setSub(`${stats.files} files, ${fmtBytes(stats.bytes)}${failed.length ? ` · ${failed.length} could not be downloaded` : ''}`);
    setState(stopped ? 'idle' : 'done', stopped ? 'Stopped' : 'Complete');
    $('#tip').hidden = false;
  } catch (e) {
    log('ERROR: ' + (e?.stack || e));
    banner(String(e?.message || e));
    $('#title').textContent = 'Download failed';
    setSub(stats.files ? 'Partial results are available.' : 'Nothing was saved.');
    setState('err', 'Error');
  } finally {
    finished = true;
    $('#stop').hidden = true;
    refreshStats();
  }
}
main();
