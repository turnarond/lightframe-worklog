// weather.mjs —— 天气服务：Open-Meteo 请求、30 分钟缓存与失败降级。
const TTL_MS = 30 * 60 * 1000;
const FAIL_TTL_MS = 60 * 1000;
const TIMEOUT_MS = 10000;

export const WMO = {
  0: { text: '晴', icon: '☀' }, 1: { text: '大部晴朗', icon: '🌤' }, 2: { text: '多云', icon: '⛅' },
  3: { text: '阴', icon: '☁' }, 45: { text: '有雾', icon: '🌫' }, 48: { text: '雾凇', icon: '🌫' },
  51: { text: '小毛雨', icon: '🌦' }, 53: { text: '毛雨', icon: '🌦' }, 55: { text: '强毛雨', icon: '🌦' },
  61: { text: '小雨', icon: '🌧' }, 63: { text: '中雨', icon: '🌧' }, 65: { text: '大雨', icon: '🌧' },
  71: { text: '小雪', icon: '🌨' }, 73: { text: '中雪', icon: '🌨' }, 75: { text: '大雪', icon: '🌨' },
  80: { text: '阵雨', icon: '🌦' }, 81: { text: '强阵雨', icon: '🌧' }, 82: { text: '暴雨', icon: '⛈' },
  95: { text: '雷阵雨', icon: '⛈' }, 96: { text: '雷阵雨伴冰雹', icon: '⛈' }, 99: { text: '强雷暴伴冰雹', icon: '⛈' }
};

export function describeCode(code) {
  return WMO[code] || { text: '未知', icon: '🌡' };
}

function roundOrNull(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v) : null;
}

export function parseForecast(json) {
  const cur = (json && json.current) || {};
  const day = (json && json.daily) || {};
  if (!Number.isFinite(Number(cur.temperature_2m))) return null;
  const desc = describeCode(cur.weather_code);
  return {
    tempC: Math.round(Number(cur.temperature_2m)),
    feelsC: roundOrNull(cur.apparent_temperature),
    code: cur.weather_code,
    text: desc.text,
    icon: desc.icon,
    highC: roundOrNull((day.temperature_2m_max || [])[0]),
    lowC: roundOrNull((day.temperature_2m_min || [])[0]),
    windKmh: roundOrNull(cur.wind_speed_10m) || 0
  };
}

export function createWeather(deps) {
  const { getSettings, fetchImpl, now } = deps;
  const clock = now || function () { return Date.now(); };
  const doFetch = fetchImpl || function (url, opts) { return fetch(url, opts); };
  let cache = null;
  let failedAt = 0;
  let lastConfigKey = null;

  function settings() { return (getSettings() || {}).weather || {}; }

  async function fetchJson(url) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    try {
      const res = await doFetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res || !res.ok) throw new Error('http');
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function getState() {
    const s = settings();
    const data = cache ? cache.data : null;
    return {
      enabled: !!s.enabled,
      city: s.city || '',
      data: data,
      stale: !!(data && clock() - cache.fetchedAt > TTL_MS)
    };
  }

  async function refresh() {
    const s = settings();
    const valid = Number.isFinite(s.lat) && Number.isFinite(s.lon) &&
      s.lat >= -90 && s.lat <= 90 && s.lon >= -180 && s.lon <= 180;
    if (!s.enabled || !valid) return getState();
    if (cache && clock() - cache.fetchedAt < TTL_MS) return getState();
    if (failedAt && clock() - failedAt < FAIL_TTL_MS) return getState();
    try {
      const json = await fetchJson('https://api.open-meteo.com/v1/forecast?latitude=' + s.lat +
        '&longitude=' + s.lon +
        '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m' +
        '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1');
      const parsed = parseForecast(json);
      if (!parsed) throw new Error('bad payload');
      const fetchedAt = clock();
      cache = { fetchedAt, data: Object.assign({}, parsed, { fetchedAt }) };
      failedAt = 0;
    } catch (err) {
      failedAt = clock();
    }
    return getState();
  }

  async function geocode(city) {
    const name = String(city || '').trim();
    if (!name) return { ok: false, error: 'not-found' };
    try {
      const json = await fetchJson('https://geocoding-api.open-meteo.com/v1/search?name=' +
        encodeURIComponent(name) + '&count=1&language=zh&format=json');
      const hit = json && (json.results || [])[0];
      if (!hit) return { ok: false, error: 'not-found' };
      return { ok: true, name: hit.name, lat: hit.latitude, lon: hit.longitude, country: hit.country || '' };
    } catch (err) {
      return { ok: false, error: 'network' };
    }
  }

  function invalidate() { cache = null; failedAt = 0; }

  // 仅在天气配置（开关/城市/坐标）变化时失效并刷新；普通设置保存不触网。
  function configKey() {
    const s = settings();
    return [s.enabled ? 1 : 0, s.city || '', s.lat == null ? '' : s.lat, s.lon == null ? '' : s.lon].join('|');
  }

  async function refreshIfChanged() {
    const key = configKey();
    if (key === lastConfigKey) return getState();
    lastConfigKey = key;
    invalidate();
    return refresh();
  }

  return { getState, refresh, refreshIfChanged, geocode, invalidate };
}
