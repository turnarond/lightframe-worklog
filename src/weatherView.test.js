'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeatherView } = require('./weatherView.mjs');

function node() { return { hidden: true, textContent: '' }; }

function sampleData() {
  return { tempC: 12, feelsC: 11, text: '阴', icon: '☁', highC: 15, lowC: 8, windKmh: 6, fetchedAt: new Date('2026-12-20T23:40:00').getTime() };
}

test('render: 关闭或无数据时隐藏', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  // 先渲染有数据并展开详情，使后续断言能鉴别「是否被收起」而不是初始值。
  view.render({ enabled: true, city: '上海', data: sampleData() });
  view.toggle();
  assert.equal(D['head-weather'].hidden, false);
  assert.equal(D['weather-detail'].hidden, false);

  view.render({ enabled: false, city: '上海', data: sampleData() });
  assert.equal(D['head-weather'].hidden, true);
  assert.equal(D['weather-detail'].hidden, true);

  view.toggle(); // 再次展开，验证「无数据」分支同样收起详情
  assert.equal(D['weather-detail'].hidden, false);
  view.render({ enabled: true, city: '上海', data: null });
  assert.equal(D['head-weather'].hidden, true);
  assert.equal(D['weather-detail'].hidden, true);
});

test('render: 有数据时显示温度与详情', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  view.render({
    enabled: true, city: '上海', stale: false,
    data: sampleData()
  });
  assert.equal(D['head-weather'].hidden, false);
  assert.equal(D['head-weather'].textContent, '☁ 12°');
  assert.match(D['weather-detail'].textContent, /阴 · 体感 11° · 今日 8°~15° · 风 6 km\/h · 更新于 23:40/);
  view.toggle();
  assert.equal(D['weather-detail'].hidden, false);
});

test('toggle: 展开后再点击收起', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  view.render({ enabled: true, city: '上海', data: sampleData() });
  view.toggle();
  assert.equal(D['weather-detail'].hidden, false);
  view.toggle();
  assert.equal(D['weather-detail'].hidden, true);
});

test('render: 新数据不收起已展开的详情', () => {
  const D = { 'head-weather': node(), 'weather-detail': node() };
  const view = createWeatherView({ getD: () => D });
  const state = (tempC, text, icon) => ({
    enabled: true, city: '上海', stale: false,
    data: { tempC, feelsC: tempC - 1, text, icon, highC: tempC + 3, lowC: tempC - 4, windKmh: 6, fetchedAt: Date.now() }
  });
  view.render(state(12, '阴', '☁'));
  view.toggle();
  assert.equal(D['weather-detail'].hidden, false);
  view.render(state(13, '晴', '☀'));
  assert.equal(D['weather-detail'].hidden, false);
});
