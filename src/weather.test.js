'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeather, parseForecast, describeCode } = require('../main/weather.mjs');

const FORECAST = {
  current: { temperature_2m: 12.4, apparent_temperature: 10.6, weather_code: 3, wind_speed_10m: 6.2 },
  daily: { temperature_2m_max: [15.2], temperature_2m_min: [7.8] }
};

function harness(over) {
  let now = 1000000;
  const calls = [];
  const settings = Object.assign({ weather: { enabled: true, city: '上海', lat: 31.2, lon: 121.5 } }, over || {});
  const weather = createWeather({
    getSettings: () => settings,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('geocoding')) return { ok: true, json: async () => ({ results: [{ name: '上海', latitude: 31.2, longitude: 121.5, country: '中国' }] }) };
      return { ok: true, json: async () => FORECAST };
    },
    now: () => now
  });
  return { weather, settings, calls, advance(ms) { now += ms; } };
}

test('describeCode: 已知码与未知码', () => {
  assert.equal(describeCode(0).text, '晴');
  assert.equal(describeCode(999).text, '未知');
});

test('parseForecast: 解析与缺字段', () => {
  const d = parseForecast(FORECAST);
  assert.equal(d.tempC, 12);
  assert.equal(d.highC, 15);
  assert.equal(d.lowC, 8);
  assert.equal(d.text, '阴');
  assert.equal(parseForecast({}), null);
});

test('关闭时不发任何请求', async () => {
  const h = harness({ weather: { enabled: false, city: '上海', lat: 31.2, lon: 121.5 } });
  await h.weather.refresh();
  assert.equal(h.calls.length, 0);
});

test('缓存 30 分钟：期间不重复请求', async () => {
  const h = harness();
  await h.weather.refresh();
  assert.equal(h.calls.length, 1);
  h.advance(29 * 60000);
  await h.weather.refresh();
  assert.equal(h.calls.length, 1);
  h.advance(2 * 60000);
  await h.weather.refresh();
  assert.equal(h.calls.length, 2);
});

test('失败保留旧值并标记 stale，60 秒内不重试', async () => {
  let fail = false;
  let now = 0;
  const calls = [];
  const weather = createWeather({
    getSettings: () => ({ weather: { enabled: true, city: '上海', lat: 31.2, lon: 121.5 } }),
    fetchImpl: async () => {
      calls.push(1);
      if (fail) throw new Error('network');
      return { ok: true, json: async () => FORECAST };
    },
    now: () => now
  });
  await weather.refresh();
  fail = true;
  now += 31 * 60000;
  const s = await weather.refresh();
  assert.equal(s.data.tempC, 12, '保留旧值');
  assert.equal(s.stale, true);
  await weather.refresh();
  assert.equal(calls.length, 2, '60 秒内不重试');
});

test('成功刷新后 data 携带 fetchedAt，过期后 stale 且时间戳保留', async () => {
  const h = harness();
  await h.weather.refresh();
  const s = h.weather.getState();
  assert.equal(s.data.fetchedAt, 1000000);
  assert.equal(s.stale, false);
  h.advance(31 * 60000);
  const later = h.weather.getState();
  assert.equal(later.stale, true);
  assert.equal(later.data.fetchedAt, 1000000, '旧值时间戳保留');
});

test('失败且无旧值：data=null 且 stale=false', async () => {
  const weather = createWeather({
    getSettings: () => ({ weather: { enabled: true, city: '上海', lat: 31.2, lon: 121.5 } }),
    fetchImpl: async () => { throw new Error('network'); },
    now: () => 0
  });
  const s = await weather.refresh();
  assert.equal(s.data, null);
  assert.equal(s.stale, false);
});

test('坐标缺失（null）时不发请求', async () => {
  const h = harness({ weather: { enabled: true, city: '', lat: null, lon: null } });
  await h.weather.refresh();
  assert.equal(h.calls.length, 0);
});

test('refreshIfChanged: 配置未变时不失效也不请求', async () => {
  const h = harness();
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 1);
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 1, '签名未变不重复请求');
  await h.weather.refresh();
  assert.equal(h.calls.length, 1, '缓存未被失效（TTL 内仍不请求）');
});

test('refreshIfChanged: 开关或城市变化时失效并请求', async () => {
  const h = harness();
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 1);
  h.settings.weather.city = '北京';
  h.settings.weather.lat = 39.9;
  h.settings.weather.lon = 116.4;
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 2, '城市变化后重新请求');
  h.settings.weather.enabled = false;
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 2, '关闭后不请求');
  h.settings.weather.enabled = true;
  await h.weather.refreshIfChanged();
  assert.equal(h.calls.length, 3, '重新开启后请求');
});

test('geocode: 成功 / 找不到 / 网络失败', async () => {
  const h = harness();
  assert.deepEqual(await h.weather.geocode('上海'), { ok: true, name: '上海', lat: 31.2, lon: 121.5, country: '中国' });
  const none = createWeather({ getSettings: () => ({}), fetchImpl: async () => ({ ok: true, json: async () => ({}) }), now: () => 0 });
  assert.deepEqual(await none.geocode('不存在'), { ok: false, error: 'not-found' });
  const down = createWeather({ getSettings: () => ({}), fetchImpl: async () => { throw new Error('x'); }, now: () => 0 });
  assert.deepEqual(await down.geocode('上海'), { ok: false, error: 'network' });
});
