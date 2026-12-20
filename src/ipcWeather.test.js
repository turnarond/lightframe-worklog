'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerWeatherIpc } = require('../main/ipc-weather.mjs');

test('注册全部 weather 通道并转发', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const weather = {
    getState: () => ({ enabled: true, city: '上海', data: { tempC: 12 }, stale: false }),
    refresh: async () => ({ enabled: true, city: '上海', data: { tempC: 13 }, stale: false }),
    geocode: async (city) => ({ ok: true, name: city, lat: 1, lon: 2, country: '' })
  };
  registerWeatherIpc({ ipcMain, weather });
  assert.deepEqual(handlers['weather:get']({}), { enabled: true, city: '上海', data: { tempC: 12 }, stale: false });
  assert.deepEqual(await handlers['weather:refresh']({}), { enabled: true, city: '上海', data: { tempC: 13 }, stale: false });
  assert.deepEqual(await handlers['weather:geocode']({}, { city: '上海' }), { ok: true, name: '上海', lat: 1, lon: 2, country: '' });
});
