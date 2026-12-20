import { loadConfig } from '../lib/storage.js';
import { OBLASTS, STALE_MS, alertsFor, oblastStates, alertLabel, threatLabels, shortPlace, sinceText } from '../lib/alerts.js';
import { enableNav, el, focusFirst } from './nav.js';

const $ = (id) => document.getElementById(id);
let cfg = null;
let asked = 0;

function renderTiles(alerts) {
  const states = oblastStates(alerts);
  $('tiles').replaceChildren(...OBLASTS.map((o) => el('div', {
    class: `otile is-${states[o.uid]}${o.uid === cfg.alerts.oblast ? ' is-mine' : ''}`,
    style: `grid-column:${o.col + 1};grid-row:${o.row + 1}`,
    title: o.name,
    text: o.name,
  })));
}

function alertRow(a, now) {
  const threats = threatLabels(a.threats);
  const what = a.type === 'air_raid' ? '' : ` (${alertLabel(a.type).toLowerCase()})`;
  return el('li', {}, el('b', { text: shortPlace(a.title) }), `${what} — з ${sinceText(a.since, now)}${threats.length ? ` · ${threats.join(', ')}` : ''}`);
}

function renderMine(cache, now) {
  const box = $('mine');
  const oblast = OBLASTS.find((o) => o.uid === cfg.alerts.oblast);
  box.replaceChildren(el('h2', { text: `${oblast ? oblast.name : ''} область`.replace('м. Київ область', 'м. Київ').replace('АР Крим область', 'АР Крим') }));
  const { mine, nearby } = alertsFor(cache.alerts, cfg.alerts);
  const here = [cfg.alerts.hromada, cfg.alerts.raion].filter(Boolean).map(shortPlace).join(', ');
  if (mine.length) box.append(el('p', { class: 'status is-alert', text: `🚨 У вас тривога${here ? ` (${here})` : ''}` }));
  else if (nearby.length) box.append(el('p', { class: 'status is-nearby', text: `⚠️ У вас тихо${here ? ` (${here})` : ''}, але є тривога в області` }));
  else box.append(el('p', { class: 'status is-calm', text: '✅ В області тривоги немає' }));
  const all = [...mine, ...nearby];
  if (all.length) box.append(el('ul', { class: 'where' }, ...all.map((a) => alertRow(a, now))));
}

async function init() {
  cfg = await loadConfig();
  const { alertsToken, alertsCache: cache } = await chrome.storage.local.get(['alertsToken', 'alertsCache']);
  const now = Date.now();
  if (!alertsToken) {
    renderTiles([]);
    $('mine').replaceChildren(el('p', { class: 'status is-unknown', text: 'Тривоги ще не налаштовані: онук має додати токен у налаштуваннях.' }));
    $('src').textContent = '';
    return;
  }
  if ((!cache || now - (cache.at || 0) > 70000) && now - asked > 20000) {
    asked = now;
    chrome.runtime.sendMessage({ type: 'alerts-refresh' }).catch(() => {});
  }
  const fresh = cache && Array.isArray(cache.alerts) && cache.at && now - cache.at <= STALE_MS;
  if (!fresh) {
    renderTiles([]);
    $('mine').replaceChildren(el('p', { class: 'status is-unknown', text: '❔ Зараз невідомо, чи є тривога. Перевірте інтернет.' }));
  } else {
    renderTiles(cache.alerts);
    renderMine(cache, new Date(now));
  }
  const at = cache && cache.at ? new Date(cache.at) : null;
  $('src').textContent = at ? `Дані alerts.in.ua · оновлено о ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
}

enableNav();
init().finally(focusFirst);
setInterval(init, 30000);
chrome.storage.onChanged.addListener((changes) => { if (changes.alertsCache || changes.cfg_alerts) init(); });
