import test from 'node:test';
import assert from 'node:assert/strict';
import { VERTICALS, DEFAULT_VERTICAL, castFor, verticalFrom } from '../src/cast.js';
import { validateConfig, DEFAULTS } from '../src/customer.js';
import { SCENARIOS, runScenario } from '../src/scenarios.js';
import { buildStories } from '../src/stories.js';
import { buildTalkTrack } from '../src/talkTrack.js';
import { buildDiagram } from '../src/diagramData.js';
import { startLab } from './helpers.js';
import { AIRLINE, RETIRED_AIRLINE_NAMES, findRetiredNames } from '../src/brand/airlineBrand.js';

// Names the airline run must never show: the other packs' brands and every retired airline name (spec 2026-11-28).
const OTHER_BRANDS = /Northwind|Fabrikam|Contoso|Harbor|Vellum|Meridian|Skyline|Tessera|orders-assistant|order-support/i;

test('the default vertical is airlines, and a fresh run with no config shows the shared airline', async () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  assert.equal(DEFAULTS.vertical, 'airlines');
  assert.equal(validateConfig({}).config.vertical, 'airlines');
  assert.equal(VERTICALS.airlines.cast.castBrand, AIRLINE.name);
  const lab = await startLab();
  try {
    const story = (await lab.get('/api/story')).json;
    assert.equal(story.vertical, 'airlines');
    assert.equal(story.cast.castBrand, AIRLINE.name);
    assert.deepEqual(story.verticals.map((v) => v.id).sort(), ['airlines', 'finance', 'health', 'retail']);
  } finally { await lab.close(); }
});

test('the airline run (stories, talk track, diagram, scenario catalog, every scenario result) carries no other brand and no unfilled token', async () => {
  const cast = castFor('airlines');
  const lab = await startLab();
  try {
    const rendered = JSON.stringify([
      buildStories(cast), buildTalkTrack(cast), buildDiagram(cast, 'model-armor-inspector'),
      (await lab.get('/api/scenarios')).json, (await lab.get('/api/info')).json, (await lab.get('/api/story')).json,
      SCENARIOS.map((s) => runScenario(s.id)),
    ]);
    assert.ok(rendered.includes(AIRLINE.name));
    assert.doesNotMatch(rendered, OTHER_BRANDS);
    assert.deepEqual(findRetiredNames(rendered), []);
    assert.doesNotMatch(rendered, /\{\{/);
  } finally { await lab.close(); }
});

test('an unknown or retired vertical id (including the singular "airline") falls back to the airline default and does not crash', () => {
  for (const id of ['airline', 'mining', '', undefined, null, 7, '__proto__']) assert.equal(verticalFrom(id), 'airlines', String(id));
  assert.equal(castFor('airline').castBrand, AIRLINE.name);
});

test("a colleague's saved cast.brand (including an old airline name) still wins", () => {
  const saved = validateConfig({ vertical: 'airlines', cast: { brand: RETIRED_AIRLINE_NAMES[0] } });
  assert.equal(saved.config.cast.castBrand, RETIRED_AIRLINE_NAMES[0]);
  assert.equal(castFor('airlines').castBrand, AIRLINE.name);
});

test('the three older packs still work: each renders its own brand and never the airline one, and a saved retail or finance config keeps working', () => {
  for (const id of ['finance', 'health', 'retail']) {
    const cast = VERTICALS[id].cast;
    const filled = JSON.stringify([buildStories(cast), buildTalkTrack(cast)]);
    assert.ok(filled.includes(cast.castBrand), id);
    assert.deepEqual(findRetiredNames(filled), [], id);
    assert.doesNotMatch(filled, /\{\{/, id);
    assert.equal(validateConfig({ vertical: id }).config.vertical, id);
    assert.deepEqual(validateConfig({ vertical: id }).warnings, []);
  }
});
