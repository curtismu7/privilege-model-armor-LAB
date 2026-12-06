// Rule 27: this lab's side of the shared run-observability panel. Pure functions around the vendored collector (runObservability.js, never
// edited here): the events one run (or one scenario, several runs) leaves behind, the one stdout line each decision writes, and the record builder.
//
// Mock: every row is `simulated` and is an event this lab's own mock computed on this run (nothing is invented; a layer the mock never
// touched says so). The lab reads no logs, so only the collector core is vendored (no readers file). Time = when the lab computed it: the
// run's wall-clock start (passed in, never read here) plus the lab clock's offsets (each hop's start and length), so the rows and the stdout
// lines carry the same instants.
import { createRunObservability, LAYERS } from './runObservability.js';

export const SERVICE = 'privilege-model-armor-lab';
export const MAX_RUNS = 20;
const ID = /[^A-Za-z0-9._:/@-]/g;
const idText = (v) => String(v == null || v === '' ? '-' : v).replace(ID, '_').slice(0, 64);

// One timestamped line per decision: actor and outcome, never a prompt or a finding's text. Words a shared matcher reads as a decision are avoided
// on purpose (the result is passed / stopped / unclear, the step is a short id).
const RESULT = { allowed: 'passed', refused: 'stopped', blocked: 'stopped', info: 'unclear' };
export const decisionLine = (e, runId) => `${e.at} ${SERVICE} decision step=${idText(e.step)} actor=${idText(e.actor)} result=${RESULT[e.outcome] || 'unclear'} run=${idText(runId)}`;

const iso = (ms) => new Date(ms).toISOString();

// What an inspection hop decided, as a row outcome. Only a clear answer is an allow; the lab's own stops are `blocked`; the rest is information.
const HOP_OUTCOME = { clear: 'allowed', blocked: 'blocked', error: 'blocked', logged: 'info', 'failed-open': 'info', skipped: 'info', ok: 'info' };
const HOP_WORDS = {
  clear: (h) => `${h.actor} found nothing (${h.detail}).`,
  blocked: (h) => `${h.actor} stopped the call: ${h.detail}.`,
  logged: (h) => `${h.actor} reported ${h.detail}.`,
  'failed-open': (h) => `${h.actor} did not answer in time: ${h.detail}; the call went on.`,
  error: (h) => `${h.actor} answered with findings the gateway cannot read (${h.detail}); the call is stopped.`,
  skipped: () => 'The key has no AI Guard provider, so nothing was inspected.',
};

// runs: [{ run, label? }] in order (a live run is one; a scenario is one per prompt step). baseMs: wall-clock ms at the start. Returns events in time order.
export function eventsFor(runs, { baseMs }) {
  const ev = [];
  let offset = 0;
  const many = runs.length > 1;
  for (const { run, label } of runs) {
    const tag = many && label ? `[${label}] ` : '';
    const push = (at, e) => ev.push({ ...e, message: `${tag}${e.message}`, at: iso(baseMs + at) });
    push(offset, { layer: 'agent', step: 'request', actor: 'app', outcome: 'info', message: 'The app called the gateway with its LLM key (key-1). The lab holds no credential for it.', detail: { key: 'key-1', inspector: run.key.inspector, authority: run.key.authority, failMode: run.key.failMode, timeoutMs: run.key.timeoutMs } });
    for (const h of run.hops) {
      const end = offset + h.atMs + h.ms;
      if (h.hop === 'model') {
        push(end, { layer: 'resource', step: 'model', actor: h.actor, outcome: 'info', message: h.result === 'ok' ? `${h.actor} answered after ${h.ms} ms (${h.detail}).` : `${h.actor} answered with an error after ${h.ms} ms (${h.detail}).`, detail: { ms: h.ms, result: h.result } });
        continue;
      }
      const words = (HOP_WORDS[h.result] || ((x) => `${x.actor}: ${x.result} (${x.detail}).`))(h);
      push(end, { layer: 'privilege', step: h.hop, actor: h.actor, outcome: HOP_OUTCOME[h.result] || 'info', message: words, detail: { direction: h.hop === 'inspect-prompt' ? 'request' : 'response', result: h.result, ms: h.ms } });
    }
    const end = offset + run.elapsedMs;
    for (const l of run.logged) push(end, { layer: 'privilege', step: 'gateway-log', actor: 'gateway', outcome: 'info', message: `Gateway log entry ${l.code} (${l.direction}): ${l.message}`, detail: { code: l.code, direction: l.direction } });
    const refusal = run.refusal || run.error;
    if (run.outcome === 'passed') push(end, { layer: 'privilege', step: 'verdict', actor: 'gateway', outcome: 'allowed', message: `The call went through: HTTP ${run.client.status}; ${run.leftBehind.tokensSpent} tokens spent.`, detail: { status: run.client.status, tokensSpent: run.leftBehind.tokensSpent } });
    else push(end, { layer: 'privilege', step: 'verdict', actor: 'gateway', outcome: 'blocked', message: `The gateway answered ${refusal.status} ${refusal.code}${run.modelCalled ? `; the model had already been called (${run.leftBehind.tokensSpent} tokens spent)` : '; the model was not called'}.`, detail: { code: refusal.code, status: refusal.status, tokensSpent: run.leftBehind.tokensSpent } });
    offset = end;
  }
  return ev;
}

// The events one Gemini Live session leaves behind (same event shape as eventsFor). Every turn is metered and none is inspected, and the rows say so.
function liveEvents(live, baseMs, tag = '') {
  const ev = [];
  const push = (at, e) => ev.push({ ...e, message: `${tag}${e.message}`, at: iso(baseMs + at) });
  push(0, { layer: 'agent', step: 'request', actor: 'app', outcome: 'info', message: `The app opened a WebSocket to the gateway with a virtual key (${live.keyState}) and asked for a model. The lab holds no credential for it.`, detail: { key: live.key.id, keyState: live.keyState } });
  const refused = live.refusal;
  push(30, { layer: 'privilege', step: 'upgrade', actor: 'gateway', outcome: refused ? 'blocked' : 'allowed', message: refused ? `The gateway refused the upgrade: ${refused.code} (HTTP ${refused.status}); no session was opened.` : 'The gateway accepted the upgrade: the virtual key is valid and the model is on the key\'s list.', detail: { code: refused ? refused.code : null } });
  for (const t of live.turns) push(t.atMs + t.ms, { layer: 'resource', step: 'turn', actor: 'gemini-live-stub', outcome: 'info', message: `Turn ${t.n} metered: ${t.tokensIn} tokens in, ${t.tokensOut} out. The gateway did not inspect its content.`, detail: { turn: t.n, tokensIn: t.tokensIn, tokensOut: t.tokensOut, contentInspected: false } });
  push(live.elapsedMs, { layer: 'privilege', step: 'verdict', actor: 'gateway', outcome: refused ? 'blocked' : 'allowed', message: refused ? `The gateway answered ${refused.status} ${refused.code}; ${live.audit.length} audit row${live.audit.length === 1 ? '' : 's'} written.` : `The session closed (1000): ${live.metering.turns} turn${live.metering.turns === 1 ? '' : 's'}, ${live.metering.tokensTotal} tokens metered, ${live.audit.length} audit rows, 0 inspections.`, detail: { turns: live.metering.turns, inspections: 0 } });
  return ev;
}

// A scenario of the Gemini Live and Vertex AI paths: its steps are http, live or vertex (the vertex step holds an ordinary guard run). Steps follow each other on the lab clock.
export function eventsForPath(steps, { baseMs }) {
  const ev = [];
  let offset = 0;
  const many = steps.length > 1;
  for (const s of steps) {
    const tag = many && s.label ? `[${s.label}] ` : '';
    if (s.live) { ev.push(...liveEvents(s.live, baseMs + offset, tag)); offset += s.live.elapsedMs; continue; }
    const run = s.http || s.vertex?.run;
    if (!run) continue;
    ev.push(...eventsFor([{ run, label: s.label }], { baseMs: baseMs + offset }).map((e) => ({ ...e, message: `${tag}${e.message}` })));
    offset += run.elapsedMs;
  }
  return ev;
}

const WHY = {
  person: 'This lab has no signed-in person: the key belongs to an app.',
  authorize: 'This lab has no separate authorization decision: the AI Guard provider and its authority are the only gate, shown under Privilege.',
  gateway: 'This lab has no agent gateway hop. The lab model of the LLM gateway and its AI Guard is shown under Privilege.',
  agent: 'No call was made.', privilege: 'No call was made.', resource: 'The model was not called in this run (the prompt was stopped before it).',
};
const PRODUCT = { agent: 'lab mock app', privilege: 'lab mock gateway and AI Guard provider stub', resource: 'lab mock model' };

export function mockLayers(events) {
  return LAYERS.map((layer) => ({
    layer, products: [], reason: WHY[layer],
    simulated: events.filter((e) => e.layer === layer).map((e) => ({ at: e.at, product: PRODUCT[layer], outcome: e.outcome, message: e.message, detail: e.detail })),
  }));
}

// run: { id, startedAt (ISO), endedAt (ISO), events }. Real results hold responses, never recomputed mock events.
export async function buildRunRecord(run, { clock = () => 0 } = {}) {
  if (!run) return null;
  if (run.source !== 'real') return createRunObservability({ clock }).collectRun({ runId: run.id, startedAt: run.startedAt, endedAt: run.endedAt, source: 'mock', layers: mockLayers(run.events) });
  const responses = LAYERS.map((layer) => ({ layer, products: [], reason: 'The lab reads no product log. Only a received response can appear here.', responses: run.events.filter((e) => e.layer === layer) }));
  return createRunObservability({ clock }).collectRun({ runId: run.id, startedAt: run.startedAt, endedAt: run.endedAt, source: 'real', layers: responses });
}

// Real rows quote what the configured route returned. They do not report a product log or infer an internal check.
export function eventsForReal(result, { baseMs }) {
  const at = new Date(baseMs).toISOString();
  const inspector = result.lane === 'inspector';
  return [
    { at, layer: 'agent', outcome: 'info', message: `The lab sent its ${inspector ? 'AI Guard provider HTTP request' : 'Gemini Live WebSocket request'} through the owner-configured gateway route.` },
    { at, layer: 'privilege', outcome: result.error ? 'info' : (result.inspection?.outcome || 'info'), message: result.error ? `The configured route returned an error: ${result.error.code}.` : inspector ? `The configured route answered HTTP ${result.status}; ${result.inspection?.observed ? `it supplied ${result.inspection.value}` : 'no supported verdict was supplied'}.` : `The WebSocket session observed ${result.completedTurns || 0} completed turns and ${result.events?.length || 0} events.`, detail: inspector ? { status: result.status, findings: result.findings?.length || 0 } : { protocol: result.protocol, turns: result.completedTurns || 0 } },
    { at, layer: 'resource', outcome: 'info', message: inspector ? 'The lab did not call a model provider on this AI Guard provider probe route.' : `${result.responseText ? 'Response text was returned on the wire.' : 'No model response text was observed on this connection.'} No product audit log was read.` },
  ];
}

// Where a run leaves logs and where they could stream (rule 27: the README says the same). The lab reads no log and claims no product logged anything.
export const STREAMS = Object.freeze([
  { product: 'This lab (stdout)', lives: 'one line per decision on the lab\'s standard output (docker logs)', streams: 'a collector could ship it to a log index; this lab does not' },
  { product: 'The AI Gateway (PingOne Privilege)', lives: 'product logs are not read in either Mock or Real; this lab displays only received wire responses', streams: 'the Privilege SIEM export; whether the product logs an AI Guard provider\'s finding, and how, is UNVERIFIED' },
]);
