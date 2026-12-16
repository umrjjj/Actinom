const DEFAULTS = { mode: 'page', source: 'original', types: { img: true, css: true, js: true, font: true, media: false }, maxPages: 25, depth: 2, useSitemap: true, maxMB: 25 };
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const HELP = {
  original: 'The page exactly as the server sends it. Best for most sites; scripts keep working offline.',
  rendered: 'The page after JavaScript has run, saved as static HTML with scripts removed. Best for React/Vue/SPA sites.',
};
let state = structuredClone(DEFAULTS), tab = null, ok = false;

function render() {
  document.body.classList.toggle('site-mode', state.mode === 'site');
  $$('[data-group]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(state[g.dataset.group]) === b.dataset.value)));
  $$('[data-type]').forEach((c) => (c.checked = !!state.types[c.dataset.type]));
  $('#useSitemap').checked = state.useSitemap;
  $('#maxPages').value = state.maxPages;
  $('#maxMB').value = state.maxMB;
  $('#srcHelp').textContent = HELP[state.source];
  $('#goText').textContent = state.mode === 'site' ? 'Download whole site' : 'Download page';
  $('#go').disabled = !ok;
}
const save = () => chrome.storage.local.set({ actinom_settings: state });

async function init() {
  const s = (await chrome.storage.local.get('actinom_settings')).actinom_settings;
  if (s) state = { ...DEFAULTS, ...s, types: { ...DEFAULTS.types, ...(s.types || {}) } };
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || '';
  ok = /^https?:\/\//i.test(url) && !/^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url);
  $('#pTitle').textContent = tab?.title || 'No active tab';
  try { const u = new URL(url); $('#pUrl').textContent = u.host + u.pathname; } catch { $('#pUrl').textContent = url; }
  if (tab?.favIconUrl) $('#fav').src = tab.favIconUrl; else $('#fav').style.visibility = 'hidden';
  if (!ok) { const n = $('#notice'); n.hidden = false; n.textContent = 'Chrome blocks extensions on this kind of page. Open a normal website and try again.'; }
  render();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-group] button');
  if (!b) return;
  const g = b.closest('[data-group]').dataset.group;
  state[g] = g === 'depth' ? +b.dataset.value : b.dataset.value;
  save(); render();
});
$$('[data-type]').forEach((c) => c.addEventListener('change', () => { state.types[c.dataset.type] = c.checked; save(); }));
$('#useSitemap').addEventListener('change', (e) => { state.useSitemap = e.target.checked; save(); });
$('#maxPages').addEventListener('input', (e) => { state.maxPages = Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 1)); save(); });
$('#maxMB').addEventListener('input', (e) => { state.maxMB = Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 25)); save(); });

$('#go').addEventListener('click', async () => {
  if (!ok) return;
  const job = { ...structuredClone(state), id: Date.now(), tabId: tab.id, url: tab.url, title: tab.title || '' };
  await chrome.storage.local.set({ actinom_job: job });
  await chrome.windows.create({ url: chrome.runtime.getURL('studio.html'), type: 'popup', width: 820, height: 720, focused: true });
  window.close();
});
init();
