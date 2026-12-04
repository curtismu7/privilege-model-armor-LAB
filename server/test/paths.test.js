// The Gemini Live and Vertex AI cards: engine, scenarios (as data), API, hostile input, repeats, stdout lines. Each scenario is run by pathScenarios.js and
// checked against its hand-written expected results; mutation-style tests below prove the expectations are not vacuous.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS } from '../src/bounds.js';
import { LIVE_ALLOWED_MODELS, LIVE_NO_INSPECTION, LIVE_OTHER_MODEL, runGeminiLive, validateLiveRequest } from '../src/geminiLive.js';
import { PATH_SCENARIOS, describePathScenarios, runPathScenario } from '../src/pathScenarios.js';
import { evaluate } from '../src/scenarios.js';
import { VERTEX_ROLES, VERTEX_SERVICE_ACCOUNT, keyShapes, runVertex, validateVertexRequest } from '../src/vertexSa.js';
import { decisionLine } from '../src/runObs.js';
import { CLEAN, INJECTION, card, code, lab, startLab } from './helpers.js';

const GOOD = { keyState: 'valid', model: LIVE_ALLOWED_MODELS[0], turns: [CLEAN] };

test('eight path scenarios as data, each run on a fresh lab and each matching its hand-written expected results', () => {
  assert.equal(PATH_SCENARIOS.length, 8);
  assert.equal(new Set(PATH_SCENARIOS.map((s) => s.id)).size, 8);
  for (const sc of PATH_SCENARIOS) {
    assert.ok(sc.expect.length >= 5, sc.id);
    const r = runPathScenario(sc.id);
    assert.equal(r.ok, true, `${sc.id}: ${r.checks.filter((c) => !c.pass).map((c) => `${c.path} wanted ${c.wanted} got ${c.actual}`).join('; ')}`);
  }
  assert.equal(runPathScenario('nope'), null);
});

test('a scenario describes itself without results and with masked texts', () => {
  const d = describePathScenarios();
  assert.equal(d.length, 8);
  assert.equal(JSON.stringify(d).includes(card()), false);
  assert.equal(d.every((s) => s.steps.every((st) => !('live' in st) || Array.isArray(st.live.turns))), true);
});

// ---- Gemini Live ----
test('Gemini Live: the session is metered per turn with the lab clock and audited without the text', () => {
  const r = runGeminiLive(lab(), { ...GOOD, turns: [CLEAN, 'Now shorten it to one sentence.'] });
  assert.equal(r.outcome, 'served');
  assert.equal(r.client.status, 101);
  assert.deepEqual(r.turns.map((t) => [t.tokensIn, t.tokensOut, t.contentInspected]), [[7, 60, false], [6, 60, false]]);
  assert.equal(r.metering.tokensTotal, 133);
  assert.equal(r.metering.ledgerSpent, 133);
  assert.equal(r.elapsedMs, 30 + 150 * 2 + 10);
  assert.deepEqual(r.audit.map((a) => a.event), ['key_accepted', 'model_allowed', 'session_open', 'turn', 'turn', 'session_close']);
  assert.equal(JSON.stringify(r.audit).includes('refund'), false, 'the audit holds sizes and counts, never the text');
  assert.equal(r.contentInspection.statement, LIVE_NO_INSPECTION);
  assert.equal(r.inspections, 0);
});

test('Gemini Live: the inspector never runs, whatever the key says, and the HTTP comparison does not cost the session anything', () => {
  const l = lab({ authority: 'enforcing' });
  const before = l.clock.now();
  const r = runGeminiLive(l, { ...GOOD, turns: [INJECTION] });
  assert.equal(r.outcome, 'served');
  assert.equal(r.turns[0].httpPathWould.verdict, 'blocked');
  assert.equal(r.elapsedMs, l.clock.now() - before);
  assert.equal(r.elapsedMs, 30 + 150 + 10, 'the comparison advanced no clock');
  // An unreachable inspector cannot block a Live session either: it is not consulted for the session (the comparison reports it as unreadable at worst).
  const down = lab({ inspectorState: 'unreachable', failMode: 'closed' });
  assert.equal(runGeminiLive(down, { ...GOOD, turns: [INJECTION] }).outcome, 'served');
});

test('Gemini Live: the key\'s own inspector is never called for a session (spy), whatever the turns hold; the comparison asks a detached copy', () => {
  const l = lab();
  let calls = 0; const insp = l.keyInspector.inspector; const real = insp.call.bind(insp); insp.call = (a) => { calls += 1; return real(a); };
  const r = runGeminiLive(l, { ...GOOD, turns: [INJECTION, CLEAN, `card ${card()}`] });
  assert.equal(calls, 0);
  assert.equal(r.inspections, 0);
  assert.deepEqual(r.turns.map((t) => t.httpPathWould.verdict), ['blocked', 'passed', 'blocked']);
});

test('Gemini Live: a missing or revoked virtual key and a model off the list are refused at the upgrade, audited, and meter nothing', () => {
  for (const [keyState, want] of [['missing', 'virtual_key_missing'], ['revoked', 'virtual_key_revoked']]) {
    const r = runGeminiLive(lab(), { ...GOOD, keyState });
    assert.equal(r.refusal.code, want); assert.equal(r.refusal.status, 401); assert.equal(r.refusal.origin, 'gateway');
    assert.equal(r.session, null); assert.equal(r.metering.tokensTotal, 0); assert.equal(r.metering.requestsCounted, 0);
    assert.deepEqual(r.audit.map((a) => a.event), ['upgrade_refused']);
    assert.equal(r.turns.length, 0, 'the turns were never sent');
  }
  const m = runGeminiLive(lab(), { ...GOOD, model: LIVE_OTHER_MODEL });
  assert.equal(m.refusal.code, 'model_not_allowed'); assert.equal(m.refusal.status, 403); assert.equal(m.session, null);
  assert.deepEqual(m.audit.map((a) => a.event), ['key_accepted', 'upgrade_refused']);
});

test('Gemini Live: the empty state is a session with no turns and nothing spent', () => {
  const r = runGeminiLive(lab(), { ...GOOD, turns: [] });
  assert.equal(r.outcome, 'served'); assert.equal(r.metering.tokensTotal, 0); assert.equal(r.audit.length, 4);
});

test('Gemini Live: the same request twice gives the same result (no state, no wall clock)', () => {
  assert.deepEqual(runGeminiLive(lab(), GOOD), runGeminiLive(lab(), GOOD));
});

test('Gemini Live: hostile input is refused unread or shown inert and bounded', () => {
  const bad = (body) => code(() => validateLiveRequest(body));
  assert.equal(bad(null), 'invalid_request');
  assert.equal(bad([]), 'invalid_request');
  assert.equal(bad({ ...GOOD, keyState: 'maybe' }), 'invalid_request');
  assert.equal(bad({ ...GOOD, model: '' }), 'invalid_request');
  assert.equal(bad({ ...GOOD, model: 5 }), 'invalid_request');
  assert.equal(bad({ ...GOOD, model: 'm'.repeat(BOUNDS.maxModelNameChars + 1) }), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: 'hi' }), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: Array(BOUNDS.maxLiveTurns + 1).fill('x') }), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: ['   '] }), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: [7] }), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: ['x'.repeat(BOUNDS.maxLiveTurnChars + 1)] }), 'invalid_request');
  assert.equal(bad({ ...GOOD, virtualKey: 'sk-live-123' }), 'invalid_request', 'a credential-like field is refused, not echoed');
  assert.equal(bad(JSON.parse('{"__proto__":{"x":1},"keyState":"valid","model":"a","turns":[]}')), 'invalid_request');
  assert.equal(bad({ ...GOOD, turns: Array(BOUNDS.maxLiveTurns).fill('x'.repeat(BOUNDS.maxLiveTurnChars)) }), null, 'the bounds themselves are allowed');
  // An odd model name is just refused as off the list, and shown inert.
  const odd = runGeminiLive(lab(), { ...GOOD, model: '<img src=x onerror=alert(1)>‮\u0000' });
  assert.equal(odd.refusal.code, 'model_not_allowed');
  assert.equal(/[\u202e\u0000]/.test(odd.model), false, 'control and bidi characters are made visible, not passed on');
  assert.match(odd.model, /U\+202E/);
  const t = runGeminiLive(lab(), { ...GOOD, turns: [`<script>alert(1)</script> ${card()}`] });
  assert.equal(t.turns[0].text.includes(card()), false, 'a card number is masked'); // markup stays text: the page renders it as a text node, never as HTML
});

// ---- Vertex AI ----
test('Vertex: the attached-service-account key shape has no credential field at any depth; the stored-key variant shows only a fixed mask', () => {
  const { attached, stored } = keyShapes();
  const names = (o) => Object.entries(o).flatMap(([k, v]) => [k, ...(v && typeof v === 'object' ? names(v) : [])]);
  assert.equal(names(attached).some((n) => /^(credential|secret|password|token|apiKey)$/i.test(n)), false);
  assert.equal(attached.credentialSource, 'attached-service-account');
  assert.equal(attached.serviceAccount, VERTEX_SERVICE_ACCOUNT);
  assert.match(VERTEX_SERVICE_ACCOUNT, /\.example$/);
  assert.equal(stored.credential, '********');
  assert.equal(Object.hasOwn(stored, 'serviceAccount'), false);
});

test('Vertex: a granted role is served and counted; a missing or insufficient role is refused by Vertex (origin provider), not counted, with a plain message', () => {
  const ok = runVertex(lab(), { role: 'roles/aiplatform.user', prompt: CLEAN });
  assert.equal(ok.run.outcome, 'passed'); assert.equal(ok.credential.storedCredential, false); assert.equal(ok.credential.serviceAccountUsed, true);
  assert.equal(ok.accounting.requestsCounted, 1); assert.ok(ok.accounting.tokensSpent > 0);
  for (const [role, want] of [['none', 'vertex_role_missing'], ['roles/viewer', 'vertex_role_insufficient']]) {
    const r = runVertex(lab(), { role, prompt: CLEAN });
    assert.equal(r.run.outcome, 'error'); assert.equal(r.run.error.code, want); assert.equal(r.run.error.origin, 'provider'); assert.equal(r.run.error.status, 403);
    assert.match(r.run.error.message, /attached service account/); assert.equal(r.run.client.body.message, r.run.error.message);
    assert.equal(r.credential.serviceAccountUsed, false); assert.equal(r.accounting.counted, false); assert.equal(r.accounting.requestsCounted, 0); assert.equal(r.accounting.tokensSpent, 0);
  }
});

test('Vertex: the key\'s policy runs first; the service account is not used when the inspector blocks, whatever its role', () => {
  for (const role of ['roles/aiplatform.user', 'none']) {
    const r = runVertex(lab(), { role, prompt: INJECTION });
    assert.equal(r.run.outcome, 'blocked'); assert.equal(r.run.refusal.code, 'blocked_by_inspector'); assert.equal(r.run.refusal.origin, 'gateway');
    assert.equal(r.policy.stoppedBeforeVertex, true); assert.equal(r.credential.serviceAccountUsed, false); assert.equal(r.run.error, null);
  }
  // Advisory authority: the finding is logged and the call reaches Vertex, which then answers for the service account (accounting and policy both still apply).
  const adv = runVertex(lab({ authority: 'advisory' }), { role: 'none', prompt: INJECTION });
  assert.equal(adv.run.findings[0].action, 'logged'); assert.equal(adv.run.error.code, 'vertex_role_missing');
});

test('Vertex: bad requests are refused unread, including any credential field', () => {
  const bad = (b) => code(() => validateVertexRequest(b));
  assert.equal(bad(null), 'invalid_request');
  assert.equal(bad({ role: 'roles/owner', prompt: CLEAN }), 'invalid_request');
  assert.equal(bad({ role: 'none', prompt: '' }), 'invalid_request');
  assert.equal(bad({ role: 'none', prompt: 5 }), 'invalid_request');
  assert.equal(bad({ role: 'none', prompt: 'x'.repeat(BOUNDS.maxPromptChars + 1) }), 'prompt_too_large');
  assert.equal(bad({ role: 'none', prompt: CLEAN, credential: 'abc' }), 'invalid_request');
  assert.equal(bad({ role: 'none', prompt: CLEAN, serviceAccount: 'a@b.c' }), 'invalid_request');
  for (const role of VERTEX_ROLES) assert.equal(bad({ role, prompt: CLEAN }), null);
});

test('Vertex: repeating the same call is idempotent (a fresh lab each time)', () => {
  const a = runVertex(lab(), { role: 'roles/aiplatform.user', prompt: CLEAN });
  assert.deepEqual(runVertex(lab(), { role: 'roles/aiplatform.user', prompt: CLEAN }), a);
});

// ---- mutation: the expectations are not vacuous ----
test('mutation: break a rule in a result and the matching scenario fails its expectations', () => {
  const mutate = (id, fn) => { const r = runPathScenario(id); fn(r.steps); return evaluate(PATH_SCENARIOS.find((s) => s.id === id).expect, { steps: r.steps }).filter((c) => !c.pass).map((c) => c.path); };
  assert.ok(mutate('gemini-live-no-content-inspection', (st) => { st[1].live.inspections = 1; }).includes('steps.1.live.inspections'));
  assert.ok(mutate('gemini-live-no-content-inspection', (st) => { st[1].live.turns[0].contentInspected = true; }).length > 0);
  assert.ok(mutate('gemini-live-metered-and-audited', (st) => { st[0].live.metering.tokensIn = 14; }).includes('steps.0.live.metering.tokensIn'));
  assert.ok(mutate('gemini-live-model-control', (st) => { st[1].live.session = { id: 'live-1' }; }).includes('steps.1.live.session'));
  assert.ok(mutate('vertex-attached-service-account', (st) => { st[0].vertex.credential.storedCredential = true; }).includes('steps.0.vertex.credential.storedCredential'));
  assert.ok(mutate('vertex-service-account-lacks-role', (st) => { st[0].vertex.accounting.requestsCounted = 1; }).includes('steps.0.vertex.accounting.requestsCounted'));
  assert.ok(mutate('vertex-policy-still-applies', (st) => { st[0].vertex.run.refusal.origin = 'provider'; }).includes('steps.0.vertex.run.refusal.origin'));
  assert.deepEqual(mutate('vertex-policy-still-applies', () => {}), [], 'unmutated, nothing fails');
});

// ---- API ----
let L; let lines;
before(async () => { lines = []; L = await startLab({ log: (l) => lines.push(l) }); });
after(() => L.close());

test('GET /api/paths: the deck claims, the lab model, UNVERIFIED, the key shapes and the scenarios', async () => {
  const r = await L.get('/api/paths');
  assert.equal(r.status, 200);
  assert.equal(r.json.scenarios.length, 8);
  assert.equal(r.json.geminiLive.noInspection, 'no content inspection on this path');
  assert.equal(r.json.vertex.shapes.attached.credentialSource, 'attached-service-account');
  assert.ok(r.json.deckClaims.every((c) => /2026-11-23 deck/.test(c)));
  assert.ok(r.json.unverified.some((u) => /UNVERIFIED|until it is checked/.test(u)));
  assert.equal(r.json.notClaimed.length, 1);
});

test('POST /api/path-scenario/:id runs every scenario through the API with its checks, a trace for guard runs, and one stdout line per decision', async () => {
  for (const sc of PATH_SCENARIOS) {
    lines.length = 0;
    const r = await L.send('POST', `/api/path-scenario/${sc.id}`, {});
    assert.equal(r.status, 200, sc.id);
    assert.equal(r.json.ok, true, sc.id);
    assert.ok(lines.length >= 3, `${sc.id}: ${lines.length} lines`);
    for (const l of lines) assert.match(l, /^\S+ privilege-model-armor-lab decision step=\S+ actor=\S+ result=(passed|stopped|unclear) run=run-m\d+-[a-z0-9-]+-g\d+-\d+$/);
    assert.equal(lines.join('\n').includes(CLEAN), false, 'a decision line never holds the prompt');
  }
  const bad = await L.send('POST', '/api/path-scenario/nope', {});
  assert.equal(bad.status, 404);
});

test('POST /api/gemini-live: a session through the API, refusals as data, bad bodies refused with a named error', async () => {
  const ok = await L.send('POST', '/api/gemini-live', GOOD);
  assert.equal(ok.status, 200); assert.equal(ok.json.outcome, 'served'); assert.equal(ok.json.contentInspection.ran, false); assert.match(ok.json.runId, /^run-m\d+-default-g\d+-\d+$/);
  const refused = await L.send('POST', '/api/gemini-live', { ...GOOD, keyState: 'revoked' });
  assert.equal(refused.status, 200); assert.equal(refused.json.refusal.code, 'virtual_key_revoked');
  for (const body of [{}, { ...GOOD, turns: Array(11).fill('x') }, { ...GOOD, model: 'm'.repeat(65) }, { ...GOOD, apiKey: 'x' }]) {
    const r = await L.send('POST', '/api/gemini-live', body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60)); assert.equal(r.json.error, 'invalid_request');
  }
  const html = await L.send('POST', '/api/gemini-live', { ...GOOD, model: '<b>x</b>\u0000' });
  assert.equal(html.json.refusal.code, 'model_not_allowed'); assert.equal(html.json.model.includes('\u0000'), false);
});

test('Vertex trace: the call to the model carries the service account\'s token, never a key bearer (the key holds none)', async () => {
  const r = await L.send('POST', '/api/vertex-call', { role: 'roles/aiplatform.user', prompt: CLEAN });
  const model = r.json.trace.exchanges.find((e) => /^Gateway to model/.test(e.title));
  const text = JSON.stringify(model);
  assert.match(text, /vertex\.lab\.example/); assert.match(text, /MOCK-sa-token/); assert.equal(/MOCK-key-1/.test(text), false);
  const sc = await L.send('POST', '/api/path-scenario/vertex-attached-service-account', {});
  assert.equal(/MOCK-key-1/.test(JSON.stringify(sc.json.steps[0].trace.exchanges.find((e) => /^Gateway to model/.test(e.title)))), false);
  const http = await L.send('POST', '/api/path-scenario/gemini-live-no-content-inspection', {});
  assert.match(JSON.stringify(http.json.steps[0].trace), /MOCK-key-1/, 'an HTTP run still shows the key bearer');
});

test('an unknown field name is shown inert and bounded in the refusal', () => {
  const m = (() => { try { validateLiveRequest({ ...GOOD, ['k\u202e'.padEnd(80, 'x')]: 1 }); } catch (e) { return e.message; } return ''; })();
  assert.match(m, /U\+202E/); assert.equal(/\u202e/.test(m), false); assert.ok(m.length < 120);
});

test('POST /api/vertex-call: a call through the API with its trace; a credential field is a 400 and is not echoed', async () => {
  const ok = await L.send('POST', '/api/vertex-call', { role: 'roles/aiplatform.user', prompt: CLEAN });
  assert.equal(ok.status, 200); assert.equal(ok.json.run.outcome, 'passed'); assert.ok(ok.json.trace.exchanges.length >= 2);
  const lacks = await L.send('POST', '/api/vertex-call', { role: 'none', prompt: CLEAN });
  assert.equal(lacks.json.run.error.code, 'vertex_role_missing');
  const cred = await L.send('POST', '/api/vertex-call', { role: 'none', prompt: CLEAN, credential: 'sk-should-not-echo' });
  assert.equal(cred.status, 400); assert.equal(cred.text.includes('sk-should-not-echo'), false);
  const big = await L.send('POST', '/api/vertex-call', { role: 'none', prompt: 'x'.repeat(BOUNDS.maxPromptChars + 1) });
  assert.equal(big.status, 413);
});

test('a refused request creates no workspace (X-Workspace-Fresh is not set), and Reset twice is harmless', async () => {
  const id = 'w-aaaaaaaaaaaaaaaa';
  const bad = await L.send('POST', '/api/gemini-live', {}, { 'x-workspace': id });
  assert.equal(bad.headers.get('x-workspace-fresh'), null);
  const ok = await L.send('POST', '/api/gemini-live', GOOD, { 'x-workspace': id });
  assert.equal(ok.headers.get('x-workspace-fresh'), '1');
  for (let i = 0; i < 2; i += 1) { const r = await L.send('POST', '/api/reset', {}, { 'x-workspace': id }); assert.equal(r.status, 200); assert.equal(r.json.reset, 'ok'); }
  const obs = await L.get('/api/run-observability', { 'x-workspace': id });
  assert.equal(obs.json.record, null);
});

test('the run-observability record of a Live session says every turn was metered and none inspected', async () => {
  const id = 'w-bbbbbbbbbbbbbbbb';
  await L.send('POST', '/api/gemini-live', { ...GOOD, turns: [CLEAN, CLEAN] }, { 'x-workspace': id });
  const obs = await L.get('/api/run-observability', { 'x-workspace': id });
  const text = JSON.stringify(obs.json);
  assert.match(text, /did not inspect its content/);
  assert.equal(text.includes(CLEAN), false);
});

test('decisionLine works for the new events', () => {
  assert.match(decisionLine({ at: 'T', step: 'upgrade', actor: 'gateway', outcome: 'blocked' }, 'run-1'), /result=stopped/);
});
