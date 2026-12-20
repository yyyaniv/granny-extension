import { loadConfig } from '../lib/storage.js';
import { nextStartToday } from '../lib/schedule.js';
import { formatTime, formatDateUk } from '../lib/datetime.js';
import { enableNav, el } from './nav.js';
import { getWeather } from './weather-data.js';
import { shortLine } from '../lib/weather.js';
import { homeLine } from '../lib/power.js';
import { getPower, slotsFor } from './power-data.js';
import { homeAlertLine } from '../lib/alerts.js';
import { feastNotice, feastLine, fastOn } from '../lib/church.js';

const tiles = document.getElementById('tiles');
const topics = document.getElementById('topics');
let cfg = null;

function tick() {
  const now = new Date();
  document.getElementById('clock').textContent = formatTime(now);
  document.getElementById('date').textContent = formatDateUk(now);
  const feast = document.getElementById('feast');
  // a feast (today / within 3 days) first, else today's fast
  const fast = cfg && fastOn(now, cfg.church);
  const line = cfg ? feastLine(feastNotice(now, cfg.church)) : '';
  feast.textContent = line || (fast ? `Сьогодні: ${fast}` : '');
  feast.classList.toggle('is-fast', !line && Boolean(fast));
  feast.hidden = !feast.textContent;
  const next = cfg ? nextStartToday(cfg.schedule, now) : null;
  document.getElementById('next').textContent = next
    ? `Наступна: ${next.entry.name} о ${formatTime(next.time)}`
    : cfg ? 'Сьогодні за розкладом більше нічого немає' : '';
}

function tile(icon, text, href, extra = '') {
  return el('a', { class: `big ${extra}`.trim(), href, 'data-nav': true },
    el('span', { class: 'icon', text: icon }), el('span', { text }));
}

async function render() {
  cfg = await loadConfig();
  tiles.replaceChildren();
  for (const t of cfg.tiles) tiles.append(tile(t.icon, t.name, t.url, `tile-${t.id}`));
  // the first big tile gets the focus, not the weather line above it
  tiles.firstElementChild?.setAttribute('data-autofocus', '');
  // Fewer, bigger tiles. The week's weather opens from the weather line at the top;
  // voice search sits with the topics on the right ("Знайти на YouTube").
  tiles.append(tile('🙏', 'Програми', 'programs.html', 'tile-programs'));
  tiles.append(tile('📰', 'Читати новини', 'news.html', 'tile-news'));
  tiles.append(tile('⭐', 'Мої відео і сайти', 'saved.html', 'tile-saved'));
  tiles.append(tile('📅', 'Календар', 'calendar.html', 'tile-calendar'));
  topics.replaceChildren(
    tile('🎤', 'Сказати голосом', 'voice.html', 'tile-voice'),
    ...cfg.topics.map((t) => tile(t.icon, t.title, `topic.html?id=${encodeURIComponent(t.id)}`, `muted topic-${t.id}`)));
  tick();
  showWeather();
  showPower();
  showAlert();
  const first = tiles.querySelector('[data-nav]');
  if (first && !document.activeElement.closest?.('[data-nav]')) first.focus();
}

async function showWeather() {
  const box = document.getElementById('weather');
  if (!cfg.weather.enabled) { box.hidden = true; return; }
  const w = await getWeather(cfg.weather).catch(() => null);
  // a button: opens the week's forecast
  box.textContent = w ? `${shortLine(w)} · ${cfg.weather.city} ›` : '';
  box.hidden = !w;
}

async function showPower() {
  const box = document.getElementById('power');
  if (!cfg.power.enabled) { box.hidden = true; return; }
  const { days } = await getPower(cfg.power.provider).catch(() => ({ days: {} }));
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const line = homeLine(slotsFor(days, cfg.power.group, now), slotsFor(days, cfg.power.group, tomorrow), now);
  box.textContent = line ? `${line.text} ›` : '';
  box.classList.toggle('is-off', line?.state === 'off');
  box.hidden = !line;
}

// Air raid alerts: the background fetches them once a minute; here only the line (where in my oblast).
// Hidden until a token is entered in the settings.
let alertAsked = 0;
async function showAlert() {
  const box = document.getElementById('alert');
  const { alertsToken, alertsCache } = await chrome.storage.local.get(['alertsToken', 'alertsCache']).catch(() => ({}));
  if (!cfg || !cfg.alerts.enabled || !alertsToken) { box.hidden = true; return; }
  const now = Date.now();
  // the page was opened after a pause (Chrome asleep): ask for fresh data at once
  if ((!alertsCache || now - (alertsCache.at || 0) > 70000) && now - alertAsked > 20000) {
    alertAsked = now;
    chrome.runtime.sendMessage({ type: 'alerts-refresh' }).catch(() => {});
  }
  const line = homeAlertLine(alertsCache, cfg.alerts, now);
  box.textContent = `${line.text} ›`;
  box.className = `alert is-${line.state}`;
  box.hidden = false;
}

// Paused by the grandson: show Chrome's own new tab page (or a short note if that fails).
async function handlePaused() {
  const { paused } = await chrome.storage.session.get('paused').catch(() => ({}));
  if (!paused) return false;
  const r = await chrome.runtime.sendMessage({ type: 'open-default-newtab' }).catch(() => null);
  if (!r || !r.ok) {
    document.body.replaceChildren(
      el('h1', { text: 'Помічник вимкнено до перезапуску Chrome' }),
      el('div', { class: 'row' }, el('button', {
        class: 'big accent',
        onclick: async () => { await chrome.runtime.sendMessage({ type: 'set-paused', paused: false }); location.reload(); },
      }, '▶ Увімкнути помічника')));
  }
  return true;
}

function start() {
  enableNav({ escapeGoesHome: false });
  chrome.runtime.sendMessage({ type: 'exit-fullscreen' }).catch(() => {});
  render();
  // Chrome sometimes leaves the address bar focused on start/new tab: re-navigate once
  // (extension-initiated navigation gives the page focus). f=1 prevents loops.
  setTimeout(() => {
    if (document.visibilityState === 'visible' && !document.hasFocus() && !new URLSearchParams(location.search).has('f')) {
      chrome.runtime.sendMessage({ type: 'refocus' }).catch(() => {});
    }
  }, 400);
  setInterval(tick, 1000);
  setInterval(showWeather, 15 * 60000);
  setInterval(showPower, 60000); // the text depends on the time; the data itself is cached for 15 min
  setInterval(showAlert, 30000); // old data turns into «невідомо» even when nothing new arrives
  // fresh outage/alert data only redraws its own line: a full render would steal the focus every minute
  chrome.storage.onChanged.addListener((changes) => {
    const keys = Object.keys(changes);
    if (keys.every((k) => k === 'alertsCache' || k === 'powerCache')) { if (changes.alertsCache) showAlert(); return; }
    render();
  });
}

handlePaused().then((paused) => { if (!paused) start(); });
