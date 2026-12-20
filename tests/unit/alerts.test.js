import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { oblastUidByName, compactAlerts, alertsFor, homeAlertLine, oblastStates, shortPlace, sinceText, threatLabels, OBLASTS, STALE_MS } from '../../src/lib/alerts.js';
import { normalizeConfig, defaultConfig } from '../../src/lib/config.js';

// real /v1/alerts/active.json answer (23.11.2026, trimmed): numbers for oblast uids, raion/hromada/city levels
const fixture = JSON.parse(readFileSync(new URL('../fixtures/alerts-active.json', import.meta.url), 'utf8'));
const place = { oblast: '27', raion: 'Самбірський район', hromada: 'Рудківська територіальна громада' };
const NOW = new Date(2026, 10, 23, 11, 0).getTime();
const iso = (h, m) => new Date(2026, 10, 23, h, m).toISOString();
const a = (kind, title, extra = {}) => ({ uid: '1', kind, title, oblastUid: '27', raion: '', type: 'air_raid', since: iso(10, 42), threats: [], ...extra });
const cache = (alerts, at = NOW - 30000) => ({ at, alerts });

test('compactAlerts: real answer -> strings, threats, finished ones dropped', () => {
  const list = compactAlerts(fixture);
  assert.equal(list.length, fixture.alerts.length);
  const kyivRaion = list.find((x) => x.title === 'Бориспільський район');
  assert.deepEqual({ ...kyivRaion, since: '' }, { uid: '78', kind: 'raion', title: 'Бориспільський район', oblastUid: '14', raion: '', type: 'air_raid', since: '', threats: [] }); // the API says 78 here
  const hromada = list.find((x) => x.uid === '1293');
  assert.equal(hromada.kind, 'hromada');
  assert.equal(hromada.raion, 'Харківський район');
  assert.deepEqual(hromada.threats, ['unspecified_missiles']);
  assert.equal(list.find((x) => x.uid === '16').oblastUid, '16'); // number in the API
  assert.equal(list.find((x) => x.uid === '5349').oblastUid, '9'); // м. Марганець -> Дніпропетровська
  assert.equal(list.find((x) => x.uid === '29').oblastUid, '29');
  assert.deepEqual(compactAlerts({ alerts: [{ location_uid: 1, finished_at: '2026-01-01' }] }), []);
  assert.deepEqual(compactAlerts(null), []);
});

test('alertsFor: whole oblast, my raion and my hromada are mine; other parts of the oblast are nearby', () => {
  const list = [
    a('raion', 'Стрийський район', { since: iso(10, 50) }),
    a('raion', 'Самбірський район'),
    a('hromada', 'Рудківська територіальна громада', { raion: 'Самбірський район' }),
    a('hromada', 'Рудківська територіальна громада', { raion: 'Інший район' }), // same name elsewhere: not mine
    a('raion', 'Самбірський район', { oblastUid: '13' }), // another oblast: ignored
    a('city', 'м. Львів'),
  ];
  const { mine, nearby } = alertsFor(list, place);
  assert.deepEqual(mine.map((x) => x.title), ['Самбірський район', 'Рудківська територіальна громада']);
  assert.deepEqual(nearby.map((x) => x.title), ['Рудківська територіальна громада', 'м. Львів', 'Стрийський район']);
  assert.equal(alertsFor([a('oblast', 'Львівська область')], place).mine.length, 1);
  // short names typed in the settings match too
  assert.equal(alertsFor([a('raion', 'Самбірський район')], { oblast: '27', raion: 'самбірський', hromada: '' }).mine.length, 1);
  // no raion set: raion alerts are «nearby», never «mine»
  assert.equal(alertsFor([a('raion', 'Самбірський район')], { oblast: '27', raion: '', hromada: '' }).mine.length, 0);
});

test('homeAlertLine says where: my place first, then the rest of the oblast, with threats', () => {
  assert.deepEqual(homeAlertLine(cache([a('raion', 'Самбірський район', { threats: ['drones', 'drones'] }), a('raion', 'Стрийський район')]), place, NOW),
    { state: 'alert', text: '🚨 Тривога з 10:42: Самбірський р-н, Стрийський р-н · дрони' });
  assert.equal(homeAlertLine(cache([a('oblast', 'Львівська область', { threats: ['ballistic_missiles'] })]), place, NOW).text, '🚨 Тривога з 10:42: вся область · балістика');
  assert.deepEqual(homeAlertLine(cache([a('raion', 'Стрийський район'), a('raion', 'Львівський район'), a('city', 'м. Львів'), a('raion', 'Золочівський район')]), place, NOW),
    { state: 'nearby', text: '⚠️ Тривога в області: Стрийський р-н, Львівський р-н, м. Львів і ще 1' });
  assert.deepEqual(homeAlertLine(cache([a('raion', 'Бориспільський район', { oblastUid: '14' })]), place, NOW), { state: 'calm', text: '✅ Тривоги немає' });
  assert.equal(homeAlertLine(cache([a('raion', 'Самбірський район', { type: 'artillery_shelling' })]), place, NOW).text, '🚨 Загроза обстрілу з 10:42: Самбірський р-н');
});

test('homeAlertLine: old, missing or broken data is «unknown», never «calm»', () => {
  const unknown = { state: 'unknown', text: '❔ Про тривоги зараз невідомо' };
  assert.deepEqual(homeAlertLine(null, place, NOW), unknown);
  assert.deepEqual(homeAlertLine({ at: NOW, error: 'token' }, place, NOW), unknown);
  assert.deepEqual(homeAlertLine(cache([], NOW - STALE_MS - 1), place, NOW), unknown);
  assert.equal(homeAlertLine(cache([], NOW - STALE_MS), place, NOW).state, 'calm');
});

test('oblastStates on the real answer: Луганська whole, Київська in part, Львівська quiet', () => {
  const s = oblastStates(compactAlerts(fixture));
  assert.equal(s['16'], 'full');
  assert.equal(s['29'], 'full');
  assert.equal(s['14'], 'part');
  assert.equal(s['22'], 'part');
  assert.equal(s['27'], 'none');
  assert.equal(Object.keys(s).length, 27);
});

test('oblastUidByName: API names of every kind', () => {
  assert.equal(oblastUidByName('Львівська область'), '27');
  assert.equal(oblastUidByName('м. Київ'), '31');
  assert.equal(oblastUidByName('м. Севастополь'), '30');
  assert.equal(oblastUidByName('Автономна Республіка Крим'), '29');
  assert.equal(oblastUidByName('Нема такої'), '');
});

test('helpers: oblast list, short names, times, threats', () => {
  assert.equal(OBLASTS.length, 27);
  assert.equal(new Set(OBLASTS.map((o) => o.uid)).size, 27);
  assert.equal(new Set(OBLASTS.map((o) => `${o.col},${o.row}`)).size, 27); // no two tiles on one spot
  assert.equal(OBLASTS.find((o) => o.uid === '27').name, 'Львівська');
  assert.equal(shortPlace('Самбірський район'), 'Самбірський р-н');
  assert.equal(shortPlace('Рудківська територіальна громада'), 'Рудківська громада');
  assert.equal(shortPlace('м. Львів'), 'м. Львів');
  assert.equal(sinceText(iso(9, 5), new Date(NOW)), '09:05');
  assert.equal(sinceText(new Date(2026, 10, 22, 23, 18).toISOString(), new Date(NOW)), '22 листопада о 23:18');
  assert.equal(sinceText('bad', new Date(NOW)), '');
  assert.deepEqual(threatLabels(['drones', 'unknown', 'drones', 'cruise_missiles']), ['дрони', 'крилаті ракети']);
});

test('config: Рудки by default, bad oblast falls back, no token in config', () => {
  assert.deepEqual(defaultConfig().alerts, { enabled: true, oblast: '27', raion: 'Самбірський район', hromada: 'Рудківська територіальна громада' });
  assert.deepEqual(normalizeConfig({ alerts: { enabled: false, oblast: '13', raion: ' Коломийський район ', hromada: '' } }).alerts,
    { enabled: false, oblast: '13', raion: 'Коломийський район', hromada: '' });
  assert.equal(normalizeConfig({ alerts: { oblast: '99' } }).alerts.oblast, '27');
  assert.equal(normalizeConfig({ alerts: { token: 'x' } }).alerts.token, undefined);
});

test('cleanToken: pulls the token out of whatever was pasted', async () => {
  const { cleanToken } = await import('../../src/lib/alerts.js');
  const t = '0123456789abcdef0123456789abcdef01234567abcdef';
  assert.equal(cleanToken(t), t);
  assert.equal(cleanToken(`  ${t}\n`), t);
  assert.equal(cleanToken(`​${t.slice(0, 20)}​${t.slice(20)}﻿`), t); // invisible characters from a mail page
  assert.equal(cleanToken(`Ваш токен: ${t}. Дякуємо!`), t);
  assert.equal(cleanToken(`Bearer ${t}`), t);
  assert.equal(cleanToken('токен'), '');
  assert.equal(cleanToken(''), '');
  assert.equal(cleanToken(undefined), '');
});
