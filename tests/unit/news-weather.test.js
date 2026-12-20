import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRss, htmlToParagraphs, decodeEntities, isReadable, mergeNews, formatWhen } from '../../src/lib/feeds.js';
import { describeCode, formatTemp, summarize, shortLine, parseGeocode, forecastUrl, geocodeUrl, translitUk, parsePlaceQuery, geocodeNames, mergePlaces, inRegion } from '../../src/lib/weather.js';

const fx = (n) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');

test('fixture: Українська правда — full text from content:encoded, image, no «Читайте також»', () => {
  const items = parseRss(fx('rss-up.xml'), 'pravda');
  assert.equal(items.length, 2);
  const a = items[1];
  assert.match(a.title, /Лубінець/);
  assert.match(a.link, /^https:\/\/www\.pravda\.com\.ua\/news\//);
  assert.equal(a.source, 'pravda');
  assert.ok(a.date > 0);
  assert.match(a.image, /^https:\/\/uimg\.pravda\.com\.ua\//);
  assert.ok(a.paras.length >= 5);
  assert.ok(a.paras.every((p) => !/[<>]/.test(p) && !/^Читайте також/.test(p)));
  assert.ok(isReadable(a));
});

test('fixture: Еспресо — glued plain text is split into sentences-paragraphs', () => {
  const items = parseRss(fx('rss-espreso.xml'), 'espreso');
  assert.equal(items.length, 2);
  for (const a of items) {
    assert.match(a.link, /^https:\/\/espreso\.tv\//);
    assert.ok(a.paras.length >= 3, `${a.paras.length} paragraphs`);
    assert.ok(isReadable(a));
  }
  assert.ok(items[1].paras.some((p) => p.startsWith('Не думаю')));
});

test('fixture: Суспільне — only a lead (opens on the site), placeholder image dropped', () => {
  const items = parseRss(fx('rss-suspilne.xml'), 'suspilne');
  assert.equal(items.length, 2);
  for (const a of items) {
    assert.equal(a.image, '');
    assert.equal(isReadable(a), false);
    assert.match(a.link, /^https:\/\/suspilne\.media\//);
  }
});

test('htmlToParagraphs / decodeEntities edge cases', () => {
  assert.deepEqual(htmlToParagraphs('<p>Один &amp; два</p><script>alert(1)</script><p> </p><p>Три<br>Чотири</p>'), ['Один & два', 'Три', 'Чотири']);
  // Espreso glues a subheading to the next paragraph; abbreviations (ЗСУ) and blocks stay as they are
  assert.deepEqual(htmlToParagraphs('Про це пише "Медіазона".Що відомо про смерть військовополоненогоІнформацію знайшли в суді. Воїни ЗСУ тримають оборону.'),
    ['Про це пише "Медіазона".', 'Що відомо про смерть військовополоненого', 'Інформацію знайшли в суді. Воїни ЗСУ тримають оборону.']);
  assert.deepEqual(htmlToParagraphs('<p>оборонуЗСУ і МакДональдс</p>'), ['оборонуЗСУ і МакДональдс']);
  assert.deepEqual(htmlToParagraphs('<figure><img src="x"><figcaption>Фото</figcaption></figure><p>Текст</p>'), ['Текст']);
  assert.deepEqual(htmlToParagraphs('Перше речення.Друге речення!«Третє» тут. 3.5 млн'), ['Перше речення.', 'Друге речення!', '«Третє» тут. 3.5 млн']);
  assert.equal(decodeEntities('&#8220;x&#x201D; &laquo;y&raquo; &bogus;'), '“x” «y» &bogus;');
  assert.deepEqual(parseRss('<rss><item><title>Без посилання</title></item><item><title>X</title><link>javascript:alert(1)</link></item></rss>'), []);
  assert.deepEqual(parseRss(null), []);
});

test('mergeNews: newest first, duplicates removed, limit', () => {
  const a = [{ link: 'https://a/1', date: 10 }, { link: 'https://a/2', date: 30 }];
  const b = [{ link: 'https://a/1', date: 10 }, { link: 'https://b/1', date: 20 }];
  assert.deepEqual(mergeNews([a, b]).map((x) => x.link), ['https://a/2', 'https://b/1', 'https://a/1']);
  assert.equal(mergeNews([a, b], 1).length, 1);
});

test('formatWhen: today / yesterday / date', () => {
  const now = new Date(2026, 10, 2, 10, 0).getTime();
  assert.equal(formatWhen(new Date(2026, 10, 2, 9, 5).getTime(), now), 'сьогодні о 09:05');
  assert.equal(formatWhen(new Date(2026, 10, 1, 23, 59).getTime(), now), 'вчора о 23:59');
  assert.equal(formatWhen(new Date(2026, 9, 30, 18, 0).getTime(), now), '30 жовтня о 18:00');
  assert.equal(formatWhen(0, now), '');
});

test('weather: codes, temperatures, summary line', () => {
  assert.deepEqual(describeCode(0), { icon: '☀️', text: 'ясно' });
  assert.equal(describeCode(3).text, 'хмарно');
  assert.equal(describeCode(61).text, 'дощ');
  assert.equal(describeCode(73).text, 'сніг');
  assert.equal(describeCode(95).text, 'гроза');
  assert.equal(formatTemp(5.4), '+5°');
  assert.equal(formatTemp(-0.4), '0°');
  assert.equal(formatTemp(-3), '−3°');
  assert.equal(formatTemp(undefined), '');
  const json = {
    current: { temperature_2m: 5.1, apparent_temperature: 2, weather_code: 3, wind_speed_10m: 3.2 },
    daily: { time: ['2026-11-02', '2026-11-03'], weather_code: [3, 51], temperature_2m_max: [7.8, 6.7], temperature_2m_min: [4.9, 4.6], precipitation_probability_max: [10, 60] },
  };
  const s = summarize(json);
  assert.equal(s.days.length, 2);
  assert.equal(s.days[0].dayName, 'понеділок');
  assert.equal(s.days[1].rain, 60);
  assert.equal(shortLine(s), '☁️ +5°, хмарно · вдень до +8°');
  assert.equal(summarize({}), null);
  assert.equal(shortLine(null), '');
});

test('weather: urls and geocoding', () => {
  assert.match(forecastUrl(49.8, 24), /latitude=49\.8&longitude=24&/);
  assert.match(geocodeUrl(' Львів '), /name=%D0%9B%D1%8C%D0%B2%D1%96%D0%B2&.*language=uk/);
  const r = parseGeocode({ results: [{ name: 'Львів', admin1: 'Львівська Область', country: 'Україна', latitude: 49.83826, longitude: 24.02324 }, { name: 'X' }] });
  assert.deepEqual(r, [{ name: 'Львів', label: 'Львів, Львівська Область, Україна', admin: 'Львівська Область', lat: 49.838, lon: 24.023 }]);
  assert.deepEqual(parseGeocode(null), []);
});

test('weather: villages known only by their Latin name (Рудки -> Rudky)', () => {
  assert.equal(translitUk('Рудки'), 'Rudky');
  assert.equal(translitUk('Яворів'), 'Yavoriv');
  assert.equal(translitUk('Згурівка'), 'Zghurivka');
  assert.equal(translitUk('Кам\'янка-Бузька'), 'Kamianka-Buzka');
  assert.equal(translitUk('Lviv'), 'Lviv');
  assert.deepEqual(parsePlaceQuery(' Рудки,  Львівська область '), { name: 'Рудки', region: 'Львівська область' });
  assert.deepEqual(parsePlaceQuery('Рудки Львівська обл'), { name: 'Рудки', region: 'Львівська обл' });
  assert.deepEqual(parsePlaceQuery('Біла Церква'), { name: 'Біла Церква', region: '' });
  assert.deepEqual(parsePlaceQuery('Кам\'янка-Бузька'), { name: 'Кам\'янка-Бузька', region: '' });
  assert.deepEqual(geocodeNames('Рудки'), ['Рудки', 'Rudky']);
  assert.deepEqual(geocodeNames('Rudky'), ['Rudky']);

  // real Open-Meteo answer for "Rudky" (the Ukrainian query returns nothing)
  const rudky = parseGeocode({ results: [
    { name: 'Rudky', admin1: 'Львівська Область', admin2: 'Sambirs’ka Mis’krada', country: 'Україна', latitude: 49.65349, longitude: 23.48669 },
    { name: 'Rudky', admin1: 'Волинська область', country: 'Україна', latitude: 51.1, longitude: 25.1 },
  ] });
  assert.equal(rudky[0].label, 'Rudky, Львівська Область, Україна'); // Latin district names are left out
  const all = mergePlaces({ name: 'рудки', region: '' }, [{ query: 'рудки', places: [] }, { query: 'Rudky', places: rudky }]);
  assert.deepEqual(all.map((p) => p.label), ['Рудки, Львівська Область, Україна', 'Рудки, Волинська область, Україна']);
  assert.deepEqual([all[0].name, all[0].lat, all[0].lon], ['Рудки', 49.653, 23.487]);
  const lviv = mergePlaces({ name: 'Рудки', region: 'Львівська обл' }, [{ query: 'Rudky', places: rudky }, { query: 'x', places: rudky }]);
  assert.equal(lviv.length, 1);
  assert.ok(inRegion({ admin: 'Lviv Oblast' }, 'Львівська'));
  assert.ok(!inRegion({ admin: 'Волинська область' }, 'Львівська'));
  // a region that matches nothing does not hide the results
  assert.equal(mergePlaces({ name: 'Рудки', region: 'Київська' }, [{ query: 'Rudky', places: rudky }]).length, 2);
});

test('pruneFeed drops items published more than KEEP_DAYS before the fetch, keeps undated ones', async () => {
  const { pruneFeed, KEEP_DAYS } = await import('../../src/lib/feeds.js');
  const at = Date.parse('2026-12-27T12:00:00');
  const day = 86400000;
  const items = [{ link: 'a', date: at - day }, { link: 'b', date: at - (KEEP_DAYS + 1) * day }, { link: 'c', date: 0 }];
  assert.deepEqual(pruneFeed(items, at).map((i) => i.link), ['a', 'c']);
  assert.deepEqual(pruneFeed(undefined, at), []);
});

test('freshNews: only today and yesterday; after a long outage all of them with the newest day', async () => {
  const { freshNews, formatDay } = await import('../../src/lib/feeds.js');
  const now = new Date(2026, 11, 27, 9, 0).getTime();
  const at = (d, h) => new Date(2026, 11, d, h, 0).getTime();
  const r = freshNews([{ link: 'a', date: at(27, 8) }, { link: 'b', date: at(26, 0) }, { link: 'c', date: at(25, 23) }, { link: 'd', date: 0 }], now);
  assert.deepEqual(r.items.map((i) => i.link), ['a', 'b']);
  assert.equal(r.staleDay, 0);
  const old = freshNews([{ link: 'x', date: at(24, 18) }, { link: 'y', date: at(24, 10) }], now);
  assert.deepEqual(old.items.map((i) => i.link), ['x', 'y']);
  assert.equal(formatDay(old.staleDay), '24 грудня');
  assert.deepEqual(freshNews([], now), { items: [], staleDay: 0 });
});
