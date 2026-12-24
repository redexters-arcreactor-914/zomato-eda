import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, parse, label } from '../js/engine.js';

const read = (f) => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url)));
const check = read('check.json');
const engine = createEngine(read('restaurants.json'), read('model.json'));
const close = (a, b, eps) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `#${i}: ${v} vs python ${b[i]}`));

test('"more like this" scores match the python notebook', () => {
  for (const [id, scores] of Object.entries(check.similar)) close(engine.similar(+id).slice(0, 8).map((r) => r.score), scores, 1e-5);
});
test('search scores match the python notebook', () => {
  for (const q of check.queries) {
    const got = engine.search({ cuisines: q.cuisines, areas: q.location ? [q.location] : [], maxCost: q.maxCost });
    close(got.slice(0, 8).map((r) => r.score), q.scores, 1e-5);
  }
});
test('predicted ratings match scikit-learn', () => {
  for (const [id, rate] of check.predict) close([engine.predictPlace(engine.places[id])], [rate], 1e-3);
});
test('search respects every filter and shows a chain once', () => {
  const got = engine.search({ cuisines: ['Biryani'], areas: ['Hsr'], maxCost: 500, online: true });
  assert.ok(got.length > 5);
  for (const { place: p } of got) assert.ok(p.cost <= 500 && p.online && engine.locations[p.loc] === 'Hsr');
  assert.equal(new Set(got.map((r) => r.place.name)).size, got.length);
});
test('every result serves what was asked for', () => {
  const got = engine.search({ types: ['Microbrewery'], areas: ['Whitefield'] });
  assert.ok(got.length > 0 && got.length < 30);
  for (const { place: p } of got) assert.ok(p.types.some((t) => engine.types[t] === 'Microbrewery'));
});
test('understands plain sentences', () => {
  const p = (t) => parse(t, engine);
  let r = p('biryani in Koramangala under ₹600');
  assert.deepEqual([r.cuisines, r.area, r.maxCost, r.rest], [['Biryani'], 'all:Koramangala', 600, '']);
  r = p('cheap dosa near Jayanagar');
  assert.deepEqual([r.cuisines, r.area, r.maxCost], [['South Indian'], 'Jayanagar', 300]);
  r = p('Pizza and pasta, Koramangala 5th Block, 1,000 rs');
  assert.deepEqual([r.cuisines.sort(), r.area, r.maxCost], [['Italian', 'Pizza'], 'Koramangala 5Th Block', 1000]);
  r = p('craft beer in indiranagar');
  assert.deepEqual([r.types, r.area], [['Microbrewery'], 'Indiranagar']);
  assert.equal(p('ice cream').cuisines[0], 'Ice Cream');
  assert.equal(p('Truffles').rest, 'truffles');
});
test('labels read naturally', () => {
  assert.equal(label('Koramangala 5Th Block'), 'Koramangala 5th Block');
  assert.equal(label('Btm'), 'BTM');
});
