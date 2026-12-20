'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeatherView } = require('./weatherView.mjs');

function node() { return { hidden: false, textContent: '' }; }

test('render: 关闭或无数据时隐藏', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  view.render({ enabled: false, city: '上海', data: { tempC: 12 } });
  assert.equal(D['head-weather'].hidden, true);
  view.render({ enabled: true, city: '上海', data: null });
  assert.equal(D['head-weather'].hidden, true);
});

test('render: 有数据时显示温度与详情', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  view.render({
    enabled: true, city: '上海', stale: false,
    data: { tempC: 12, feelsC: 11, text: '阴', icon: '☁', highC: 15, lowC: 8, windKmh: 6, fetchedAt: new Date('2026-12-20T23:40:00').getTime() }
  });
  assert.equal(D['head-weather'].hidden, false);
  assert.equal(D['head-weather'].textContent, '☁ 12°');
  assert.match(D['weather-detail'].textContent, /阴 · 体感 11° · 今日 8°~15° · 风 6 km\/h · 更新于 23:40/);
  view.toggle();
  assert.equal(D['weather-detail'].hidden, false);
});
