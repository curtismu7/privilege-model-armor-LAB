// The demo agent's run as demo-hop/1 hops (shared/hop-detail/README.md), for the shared evidence column (final UI standard criteria 14, 15, 19, 22).
// Built only from what the server did for this one request: the agent reply's actions, their recorded runs and the gateway trace exchanges
// (runTrace.js). Nothing is invented: an in-process tool step says it made no HTTP call, and a Real step whose request the lab does not keep says so.
// Titles are plain English; the method, URL and tool name stay on the call line (request). Texts are the ones the runs already masked.
import { exchangesFor } from './runTrace.js';
import { MAX_AGENT_MESSAGE, friendlyAgentError } from './chatAgent.js';
import { safeShow } from './guardPath.js';

const CALL_TITLE = { 'inspect-prompt': 'Inspect the prompt', 'inspect-response': 'Inspect the response', model: 'Call the model' };
const CALL_KIND = { 'inspect-prompt': 'inspect-prompt', 'inspect-response': 'inspect-response', model: 'model-call' };
const TOOL_TITLE = {
  explain: () => 'Explain Model Armor',
  configure_key: () => 'Change the key\'s AI Guard provider settings',
  reset_demo: () => 'Reset this workspace',
  show_bookings: () => 'Look up your bookings',
  run_prompt: (a) => (a.source === 'real' ? 'Send your prompt to the configured AI Guard provider route' : 'Run your prompt on the key'),
  run_scenario: () => 'Run the scenario', // its title is the step's fact: a full title does not fit a diagram label
};
// One guard-path step (guardPath.js result words) as a hop. A blocked inspection is a deny, an AI Guard provider that failed is an error, and a clear
// or logged (advisory) inspection and a model answer are ok. An AI Guard provider that did not answer (unreachable or timed out) is never green:
// under fail open the gateway let the call through uninspected (an error of the AI Guard provider, not a deny), and under fail closed the refusal is the
// key's setting, not a finding, and the step says so.
const NO_ANSWER_CLOSED = /^inspector_(?:unavailable|timeout); failMode closed/;
function callShape(h) {
  const base = CALL_TITLE[h.hop] || 'A gateway step';
  if (h.result === 'failed-open') return { title: `${base}: no answer, failed open`, verdict: 'error', fact: `no answer (unreachable or timed out): the gateway let the call through uninspected (fail open) · ${h.ms} ms of lab time` };
  if (h.result === 'blocked' && NO_ANSWER_CLOSED.test(h.detail || '')) return { title: `${base}: no answer, failed closed`, verdict: 'deny', fact: `no answer: refused by fail closed · ${h.ms} ms of lab time`, note: 'The AI Guard provider did not answer: this refusal is the key\'s fail-closed setting, not an AI Guard provider finding.' };
  return { title: base, verdict: h.result === 'blocked' ? 'deny' : h.result === 'error' ? 'error' : 'ok', fact: `${h.result} · ${h.ms} ms of lab time` };
}
const toolText = (tool, args) => `Tool call inside the lab server (no HTTP): ${tool} ${JSON.stringify(args ?? {})}`;

// Actor ids: page, agent, lab, privilege (the AI Gateway) and llm (the agent's own model, Real only) are the shared lanes; 'AI Guard' and
// 'Model' (the model behind the gateway) are this lab's own, drawn as neutral lanes under that label.
// The hops of one guard-path run: the app (the lab server, which holds the key) sends the prompt through the AI Gateway, the gateway calls the AI Guard provider
// and the model, then answers the app. The answer names the call it answers (answers: n).
// A step that did not run (verdict skip) is collected in `later`: demo-hop/1 puts skipped steps after every step that ran.
function runHops(push, run, later) {
  const ex = exchangesFor(run);
  const send = push({ kind: 'gateway-call', title: 'Send the prompt through the AI Gateway', from: 'lab', to: 'privilege', verdict: 'ok', source: 'mock', request: ex[0].trace.request, fact: `${run.key.inspector || 'no AI Guard provider'} · ${run.key.authority} · fail ${run.key.failMode}` });
  const calls = run.hops.filter((h) => h.result !== 'skipped');
  calls.forEach((h, i) => {
    const t = ex[i + 1].trace;
    push({ kind: CALL_KIND[h.hop] || 'gateway-step', from: 'privilege', to: h.hop === 'model' ? 'Model' : 'AI Guard', source: 'mock', request: t.request, response: { status: t.response.status, headers: t.response.headers, body: t.response.body }, narrative: h.detail, ...callShape(h) });
  });
  for (const h of run.hops.filter((x) => x.result === 'skipped')) later.push({ kind: CALL_KIND[h.hop] || 'gateway-step', title: CALL_TITLE[h.hop] || 'A gateway step', from: 'privilege', to: h.hop === 'model' ? 'Model' : 'AI Guard', verdict: 'skip', source: 'mock', request: null, response: null, fact: 'not in this path', note: h.detail });
  const status = ex[0].trace.response.status;
  push({ kind: 'gateway-answer', title: status === 200 ? 'The AI Gateway answers' : 'The AI Gateway refuses the call', from: 'privilege', to: 'lab', verdict: status === 200 ? 'ok' : status >= 500 ? 'error' : 'deny', source: 'mock', answers: send.n, response: { status, headers: ex[0].trace.response.headers, body: ex[0].trace.response.body }, fact: `HTTP ${status}` });
}

function realInspectionHop(push, run) {
  const status = Number.isInteger(run.status) ? run.status : Number.isInteger(run.httpStatus) ? run.httpStatus : undefined;
  // The observed verdict (realTransport.js observedVerdict): outcome 'refused' or 'allowed'. Anything else is unknown, not a pass.
  const outcome = run.inspection?.observed ? run.inspection.outcome : null;
  const verdict = run.error ? 'error' : outcome === 'refused' ? 'deny' : outcome === 'allowed' ? 'ok' : 'error';
  push({
    kind: 'real-inspection', title: 'Send your prompt to the configured AI Guard provider route', from: 'lab', to: 'privilege', verdict, source: 'real',
    request: { text: `No recorded request line: the lab does not keep a copy of the Real request it sent (${run.protocol || 'AI Guard provider route'}).` },
    response: { status, body: { findings: run.findings || [], inspection: run.inspection || null, ...(run.error ? { error: run.error } : {}) } },
    fact: run.error ? `${run.error.code}` : run.inspection?.observed ? 'observed response' : 'no verdict observed: unknown, not a pass',
  });
}

// One agent turn. status: the HTTP status the visitor's request got; body: the server's reply object for /api/agent.
// language: whether the reading step really ran ({ ran, ok, assistantText }), or null when the request was refused before it (busy, Real
// lane not configured): then no reading or model call is drawn, because none happened.
// A request the agent could not read (422 ambiguous_request) is a question back to the visitor: nothing ran, so there are no hops.
export function agentHops({ message, status, body = {}, language = null }) {
  if (body.error === 'ambiguous_request' || body.error === 'invalid_request') return [];
  const hops = []; const later = [];
  const push = (h) => { const hop = { n: hops.length + 1, ...h, mock: h.source === 'mock' }; hops.push(hop); return hop; };
  const real = body.source === 'real';
  const lang = real ? 'real' : 'mock';
  push({ kind: 'agent-request', title: 'Send your request to the demo agent', from: 'page', to: 'agent', verdict: 'ok', source: lang, request: { method: 'POST', url: '/api/agent', headers: { 'content-type': 'application/json' }, body: { message: typeof message === 'string' ? safeShow(message, MAX_AGENT_MESSAGE) : '' } }, note: 'Reconstructed by the server from the request it received (method, path and JSON body, masked); the page\'s own HTTP request is not recorded.' });
  if (language?.ran && real) {
    push({ kind: 'agent-model', title: 'Ask the agent model which tools to use', from: 'agent', to: 'llm', verdict: language.ok ? 'ok' : 'error', source: 'real',
      request: { text: `No recorded request line: the lab does not keep a copy of the request it sent to the configured agent route (${body.languageSource || 'agent protocol'}).` },
      response: body.observed && !language.ok ? { status: body.observed.status, body: { text: body.observed.text } } : { body: { assistantText: language.assistantText ?? null } },
      ...(body.observed && !language.ok ? { note: friendlyAgentError(body.error, body.message) } : {}) });
  } else if (language?.ran) {
    push({ kind: 'agent-read', title: 'Read your request with the lab\'s fixed rules', from: 'agent', to: 'agent', verdict: language.ok ? 'ok' : 'error', source: 'mock', request: null, response: null, fact: language.ok ? 'deterministic parser, not a model' : 'the request was refused', note: 'No API call: the Mock agent reads your words with fixed rules inside the lab.' });
  }
  for (const a of body.actions || []) {
    const source = a.source === 'real' ? 'real' : 'mock';
    if (a.tool === 'run_prompt' && source === 'real') { realInspectionHop(push, a.run || {}); continue; }
    const result = a.tool === 'configure_key' ? { key: a.key, replaced: a.replaced } : a.tool === 'reset_demo' ? { cleared: a.cleared } : a.tool === 'explain' ? { explanation: a.explanation } : a.tool === 'show_bookings' ? { bookings: a.bookings } : a.result ? a.result : { runId: a.runId, outcome: a.outcome };
    const args = a.tool === 'run_scenario' ? { scenarioId: a.scenarioId } : a.tool === 'configure_key' ? a.key : a.tool === 'run_prompt' ? { prompt: a.run?.prompt } : a.tool === 'explain' ? { topic: 'model-armor' } : a.tool === 'lookup_flight' ? { flight: a.result?.number } : a.tool === 'lookup_booking' ? { ref: a.result?.booking } : a.tool === 'book_flight' ? { flight: a.result?.flight, seat: a.result?.seat } : {};
    push({ kind: 'tool-call', title: (TOOL_TITLE[a.tool] || (() => 'Use a lab tool'))(a), from: 'agent', to: 'lab', verdict: a.ok ? 'ok' : 'error', source, request: { text: toolText(a.tool, args) }, response: { body: result }, fact: a.tool === 'run_scenario' && a.scenario?.title ? `${a.scenario.title} · ${a.outcome}` : a.outcome || (a.ok ? 'done' : 'failed') });
    if (a.tool === 'run_scenario') {
      for (const s of a.scenario?.steps || []) {
        if (s.key) push({ kind: 'scenario-key', title: s.key.ok ? 'Set up the scenario\'s own key' : 'The scenario\'s key change is refused', from: 'lab', to: 'lab', verdict: s.key.ok ? 'ok' : 'deny', source: 'mock', request: null, response: { body: s.key }, note: 'No API call: a scenario sets its own fresh key inside the lab.' });
        if (s.run) runHops(push, s.run, later);
      }
    } else if (a.tool === 'run_prompt' && a.run) runHops(push, a.run, later);
  }
  const ok = status >= 200 && status < 300;
  push({ kind: 'agent-reply', title: ok ? 'The agent answers you' : 'The agent reports what stopped it', from: 'agent', to: 'page', verdict: ok ? 'ok' : 'error', source: lang, answers: 1,
    response: { status, headers: { 'content-type': 'application/json' }, body: ok ? { assistantText: body.assistantText ?? null, runId: body.runId ?? null } : { error: body.error ?? null, message: body.message ?? null } } });
  for (const h of later) push(h);
  return hops;
}
