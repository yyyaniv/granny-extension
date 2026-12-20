// Air raid alerts (alerts.in.ua API). Pure helpers: compact the API answer, decide what concerns «my» place,
// the home-page line and the oblast tiles of the map page.
//
// The API token is a secret: it lives only in chrome.storage.local on the laptop it was typed on (never in the
// repo or the zip). A store build must call our own proxy instead (the API terms forbid tokens in user-delivered code):
// change ALERTS_URL and drop the Authorization header in background.js, the rest stays.

export const ALERTS_URL = 'https://api.alerts.in.ua/v1/alerts/active.json';
export const ALERTS_SITE = 'https://alerts.in.ua/';
/** Older than this, the data says nothing about «now»: never show «no alert» from it. */
export const STALE_MS = 5 * 60000;

// Oblast uid -> name and its tile on the map page (col, row): a rough picture of Ukraine, west on the left.
export const OBLASTS = [
  { uid: '8', name: 'Волинська', col: 0, row: 0 },
  { uid: '5', name: 'Рівненська', col: 1, row: 0 },
  { uid: '10', name: 'Житомирська', col: 2, row: 0 },
  { uid: '14', name: 'Київська', col: 3, row: 0 },
  { uid: '25', name: 'Чернігівська', col: 4, row: 0 },
  { uid: '20', name: 'Сумська', col: 5, row: 0 },
  { uid: '27', name: 'Львівська', col: 0, row: 1 },
  { uid: '21', name: 'Тернопільська', col: 1, row: 1 },
  { uid: '3', name: 'Хмельницька', col: 2, row: 1 },
  { uid: '31', name: 'м. Київ', col: 3, row: 1 },
  { uid: '19', name: 'Полтавська', col: 4, row: 1 },
  { uid: '22', name: 'Харківська', col: 5, row: 1 },
  { uid: '16', name: 'Луганська', col: 6, row: 1 },
  { uid: '11', name: 'Закарпатська', col: 0, row: 2 },
  { uid: '13', name: 'Івано-Франківська', col: 1, row: 2 },
  { uid: '4', name: 'Вінницька', col: 2, row: 2 },
  { uid: '24', name: 'Черкаська', col: 3, row: 2 },
  { uid: '15', name: 'Кіровоградська', col: 4, row: 2 },
  { uid: '9', name: 'Дніпропетровська', col: 5, row: 2 },
  { uid: '28', name: 'Донецька', col: 6, row: 2 },
  { uid: '26', name: 'Чернівецька', col: 1, row: 3 },
  { uid: '18', name: 'Одеська', col: 2, row: 3 },
  { uid: '17', name: 'Миколаївська', col: 3, row: 3 },
  { uid: '23', name: 'Херсонська', col: 4, row: 3 },
  { uid: '12', name: 'Запорізька', col: 5, row: 3 },
  { uid: '30', name: 'м. Севастополь', col: 3, row: 4 },
  { uid: '29', name: 'АР Крим', col: 4, row: 4 },
];

const ALERT_TYPES = {
  air_raid: 'Повітряна тривога',
  artillery_shelling: 'Загроза обстрілу',
  urban_fights: 'Вуличні бої',
  chemical: 'Хімічна загроза',
  nuclear: 'Радіаційна загроза',
};
const THREATS = {
  tactic_aircraft_activity: 'тактична авіація',
  strategic_aircraft_activity: 'стратегічна авіація',
  mig31k_departure: 'зліт МіГ-31К',
  ballistic_missiles: 'балістика',
  cruise_missiles: 'крилаті ракети',
  unspecified_missiles: 'ракети',
  drones: 'дрони',
  guided_aerial_bombs: 'КАБи',
  air_defense: 'працює ППО',
};

/**
 * Whatever was pasted (a whole line of the e-mail, «Bearer …», invisible characters from the mail page) -> the token
 * itself, or ''. A non-Latin character in the header makes fetch throw before sending anything («немає зв'язку»).
 */
export function cleanToken(text) {
  const s = String(text || '').replace(/[\u00AD\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, '');
  const runs = s.match(/[A-Za-z0-9_-]{16,}/g) || [];
  return runs.reduce((a, b) => (b.length > a.length ? b : a), '');
}

export const alertLabel = (type) => ALERT_TYPES[type] || 'Тривога';
export const threatLabels = (threats) => [...new Set((threats || []).map((t) => THREATS[t]).filter(Boolean))];

const API_NAMES = { 'Автономна Республіка Крим': '29' };
/** "Львівська область" / "м. Київ" / "Автономна Республіка Крим" -> oblast uid, or "". */
export function oblastUidByName(name) {
  const n = String(name || '').trim();
  if (API_NAMES[n]) return API_NAMES[n];
  const o = OBLASTS.find((x) => x.name === n || `${x.name} область` === n);
  return o ? o.uid : '';
}

/**
 * API json -> [{ uid, kind, title, oblastUid, raion, type, since, threats: [threat_type] }] (only what the pages need).
 * NB: the API's location_oblast_uid is NOT the oblast for raions/hromadas (Бориспільський район has 78 there),
 * so the oblast comes from location_uid for whole-oblast alerts and from the location_oblast name otherwise.
 */
export function compactAlerts(json) {
  const list = json && Array.isArray(json.alerts) ? json.alerts : [];
  const out = [];
  for (const a of list) {
    if (!a || a.finished_at) continue;
    out.push({
      uid: String(a.location_uid ?? ''),
      kind: String(a.location_type || 'unknown'),
      title: String(a.location_title || ''),
      oblastUid: a.location_type === 'oblast' ? String(a.location_uid ?? '') : oblastUidByName(a.location_oblast),
      raion: String(a.location_raion || ''),
      type: String(a.alert_type || ''),
      since: String(a.started_at || ''),
      threats: Array.isArray(a.threats) ? a.threats.map((t) => String(t && t.threat_type)).filter(Boolean) : [],
    });
  }
  return out;
}

// «Самбірський район», «самбірський», «Самбірський р-н» are the same place; so are «Рудківська територіальна громада» and «Рудківська».
const stem = (s) => String(s || '').toLowerCase().replace(/[’'ʼ`]/g, '').trim().split(/\s+/)[0] || '';
const samePlace = (a, b) => !!stem(b) && stem(a) === stem(b);

/**
 * Splits the alerts of `place` ({ oblast, raion, hromada }) into
 *   mine:   the whole oblast, my raion, or my hromada — these are «тривога у вас»
 *   nearby: other parts of my oblast (another raion, hromada, city)
 */
export function alertsFor(alerts, place) {
  const mine = [];
  const nearby = [];
  for (const a of alerts || []) {
    if (a.oblastUid !== place.oblast) continue;
    const isMine = a.kind === 'oblast'
      || (a.kind === 'raion' && samePlace(a.title, place.raion))
      || (a.kind === 'hromada' && samePlace(a.title, place.hromada) && (!place.raion || !a.raion || samePlace(a.raion, place.raion)));
    (isMine ? mine : nearby).push(a);
  }
  const bySince = (x, y) => (x.since < y.since ? -1 : 1);
  return { mine: mine.sort(bySince), nearby: nearby.sort(bySince) };
}

/** "2026-11-23T08:26:31Z" -> "10:26" today, "22 листопада о 23:18" for an older start. */
export function sinceText(iso, now) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return hm;
  const months = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  return `${d.getDate()} ${months[d.getMonth()]} о ${hm}`;
}

/** "Самбірський район" -> "Самбірський р-н", "Рудківська територіальна громада" -> "Рудківська громада". */
export function shortPlace(title) {
  return String(title || '').replace(/\s+район$/i, ' р-н').replace(/\s+територіальна\s+громада$/i, ' громада');
}

/** Distinct short names, the first `max` of them, "і ще N" for the rest. */
function placesText(alerts, max = 3) {
  const names = [...new Set(alerts.map((a) => shortPlace(a.title)))];
  return names.slice(0, max).join(', ') + (names.length > max ? ` і ще ${names.length - max}` : '');
}

/**
 * The home-page line: where in my oblast the alert is. cache: { at, alerts } or null;
 * -> { state: 'alert' | 'nearby' | 'calm' | 'unknown', text }. Old or failed data is «unknown», never «calm».
 */
export function homeAlertLine(cache, place, now) {
  if (!cache || !Array.isArray(cache.alerts) || !cache.at || now - cache.at > STALE_MS) {
    return { state: 'unknown', text: '❔ Про тривоги зараз невідомо' };
  }
  const { mine, nearby } = alertsFor(cache.alerts, place);
  if (mine.length) {
    const since = sinceText(mine[0].since, new Date(now));
    const threats = threatLabels(mine.flatMap((a) => a.threats));
    const type = mine.some((a) => a.type === 'air_raid') ? 'Тривога' : alertLabel(mine[0].type);
    const where = mine.some((a) => a.kind === 'oblast') ? 'вся область' : placesText([...mine, ...nearby]);
    return { state: 'alert', text: `🚨 ${type} з ${since}: ${where}${threats.length ? ` · ${threats.join(', ')}` : ''}` };
  }
  if (nearby.length) return { state: 'nearby', text: `⚠️ Тривога в області: ${placesText(nearby)}` };
  return { state: 'calm', text: '✅ Тривоги немає' };
}

/** Map tiles: uid -> 'full' (the whole oblast) | 'part' (some raions/hromadas) | 'none'. */
export function oblastStates(alerts) {
  const out = Object.fromEntries(OBLASTS.map((o) => [o.uid, 'none']));
  for (const a of alerts || []) {
    if (!(a.oblastUid in out)) continue;
    if (a.kind === 'oblast') out[a.oblastUid] = 'full';
    else if (out[a.oblastUid] === 'none') out[a.oblastUid] = 'part';
  }
  return out;
}
