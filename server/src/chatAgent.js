// A presenter-facing driver, not an authorization engine. Mock understands only these documented requests;
// Real may return the same bounded tool registry. The app executes validated tools, never provider-supplied prose.
import { LabError, invalidRequest } from './errors.js';
import { bookingLine } from './bookings.js';
import { INSPECTOR_IDS } from './inspectors.js';
import { AUTHORITIES, FAIL_MODES } from './keyInspector.js';
import { findScenario, scenarioIds, SCENARIOS } from './scenarios.js';
import { validateKeyPatch } from './keyInspector.js';
import { validatePrompt } from './guardPath.js';
import { safeShow } from './guardPath.js';

export const AGENT_PROTOCOL = 'pma-agent-json/1';
export const MAX_AGENT_MESSAGE = 2000;
export const MAX_AGENT_CALLS = 4;

// One failure of the Real agent lane in visitor words, for the chat's error notice and the
// evidence step's note (agentHops). The named code and the observed HTTP status stay on the
// page (the notice's code line, the hop's body): this sentence only replaces the raw
// "The Real agent route did not provide a usable response (HTTP 429)…" prose. It never
// promises a pass: every branch keeps "nothing ran / no mock answer was substituted" where
// the original said it.
export function friendlyAgentError(code, message = '') {
  const m = safeShow(String(message ?? ''), 2000);
  // The lane (realLanes.js) already words the failures it can see up close — a gateway 429
  // wrapped in the lane's 502, for one. Pass those through untouched.
  if (code === 'agent_provider_error' && /rate-limited right now/.test(m)) return m;
  if (code === 'agent_provider_error') {
    if (/HTTP 429|429/.test(m)) return 'The agent is rate-limited right now: the demo key allows about one chat per minute. Nothing ran, and no mock answer was substituted. Wait a few seconds and send again.';
    if (/HTTP 401|403/.test(m)) return 'The agent route refused the lab key. Nothing ran, and no mock answer was substituted. Check the key and the lane bearer, then send again.';
    if (/HTTP 5\d\d/.test(m) || /upstream/.test(m)) return 'The agent route had a problem upstream. Nothing ran, and no mock answer was substituted. Send again in a moment.';
    return 'The agent route did not provide a usable response. Nothing ran, and no mock answer was substituted.';
  }
  if (code === 'malformed_agent_response') return 'The agent route answered with something the lab could not use. Nothing ran, and no mock answer was substituted.';
  if (code === 'invalid_key_config' || code === 'invalid_tool_arguments') return 'The agent selected an operation with invalid arguments. Nothing ran.';
  if (code === 'busy') return 'Another request is still running in this workspace. Wait for it to finish, then send again.';
  if (code === 'mode_changed' || code === 'workspace_reset') return 'The lab changed while the agent worked, so nothing was applied. Send the request again.';
  return message; // agent_not_available and the 422 refusals already read as visitor text
}
export const MODEL_ARMOR_EXPLANATION = 'Model Armor is a content inspector: in this lab it examines prompts and model responses and supplies findings such as prompt injection, sensitive data, harmful content or a malicious URL. The LLM key’s policy decides what those findings do: enforcing blocks the call; advisory records the finding and the call continues. The model does not make that policy decision. This demo uses a local stub with fixed rules, not Google Cloud Model Armor; detection categories and fail-open/fail-closed behavior are UNVERIFIED lab models.';

const refuse = (message) => new LabError('ambiguous_request', `${message} Try a suggested request or name a known scenario.`, 422);
const call = (tool, args = {}) => ({ tool, arguments: args });
const scenarioId = {
  clean: 'clean-prompt-passes', injection: 'injection-blocked-when-enforcing', advisory: 'advisory-logs-then-enforcing-blocks',
  'fail-open': 'inspector-unreachable-closed-vs-open', 'fail-closed': 'inspector-unreachable-closed-vs-open', timeout: 'slow-inspector-times-out',
};
const EXACT_SCENARIO = scenarioIds().join('|');
// A scenario named by its whole title, as the All prompts list sends it ("Run the scenario: <title>"). Longest title first; it must end the action.
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TITLED = [...SCENARIOS].sort((a, b) => b.title.length - a.title.length);
const TITLE_SCENARIO = new RegExp(`(?:run|show)\\s+the\\s+scenario:?\\s+(${TITLED.map((s) => escape(s.title.toLowerCase())).join('|')})(?=$|[.!?]?(?:\\s*[,;]|\\s+(?:then|and)\\s)|[.!?]$)`, 'i');
const scenarioByTitle = new Map(SCENARIOS.map((s) => [s.title.toLowerCase(), s.id]));

// The agent's reply in plain words when the language step gave none (always in Mock; in Real when the route sent no assistantText), built only
// from the actions the server performed. In Real it says which parts were the lab's simulated teaching key and scenarios and which was the
// real call. An explanation is given whole, after what was done. Width-neutral: the evidence is beside the chat on a desk, above it on a phone.
export function describeActions(actions = [], source = 'mock') {
  const real = source === 'real';
  const sim = real ? ' (simulated: the lab\'s teaching key, Mock in both modes)' : '';
  const said = real ? ['The configured agent route returned no text, so the lab wrote this from what it did.'] : [];
  for (const a of actions) {
    if (!a.ok) continue;
    if (a.tool === 'configure_key') {
      const k = a.key || {};
      said.push(`${real ? 'I changed the lab\'s teaching key' : 'I changed the LLM key'}: AI Guard provider ${k.inspector || 'none'}, authority ${k.authority}, fail ${k.failMode}, timeout ${k.timeoutMs} ms${k.inspectorState ? `, provider ${k.inspectorState}` : ''}${sim}.`);
    } else if (a.tool === 'run_scenario') {
      const title = findScenario(a.scenarioId)?.title || a.scenarioId;
      said.push(`I ran the scenario “${title}”${real ? ' (simulated, as every scenario is)' : ''}: ${a.outcome === 'expected result' ? 'the result is what the scenario expects' : 'the result is NOT what the scenario expects'}. Its steps are in the evidence.`);
    } else if (a.tool === 'show_bookings') {
      said.push(`Here are your bookings (invented sample data): ${a.bookings.map(bookingLine).join('; ')}.`);
    } else if (a.tool === 'run_prompt') {
      if (a.source === 'real') {
        const status = Number.isInteger(a.run?.status) ? a.run.status : Number.isInteger(a.run?.httpStatus) ? a.run.httpStatus : null;
        said.push(`Real call: I sent your prompt to the configured AI Guard provider route${status ? `: HTTP ${status}` : ''}, result ${a.outcome}. What came back is in the evidence.`);
      } else said.push(`I ran your prompt on the key (result: ${a.outcome}).${a.run?.outcome === 'passed' && a.run.response ? ` The model answered: ${a.run.response}` : ''} The steps are in the evidence.`);
    } else if (a.tool === 'lookup_flight') {
      const f = a.result || {};
      said.push(`Flight ${f.number} ${f.from} → ${f.to}: ${f.status} (departs ${f.departs}, terminal ${f.terminal}, gate ${f.gate}).${sim}`);
    } else if (a.tool === 'lookup_booking') {
      const b = a.result || {};
      said.push(`Booking ${b.booking}: ${b.status}, on ${b.flight}, passenger ${b.passenger}, seat ${b.seat}.${sim}`);
    } else if (a.tool === 'book_flight') {
      const b = a.result || {};
      said.push(`Booked you ${b.flight}: booking reference ${b.booking}, passenger ${b.passenger}, seat ${b.seat}, ${b.status}, departing ${b.departs || '—'} at gate ${b.gate || '—'}.${sim}`);
    } else if (a.tool === 'reset_demo') {
      said.push(`I reset this workspace: ${a.cleared} earlier run and log entr${a.cleared === 1 ? 'y' : 'ies'} cleared.`);
    }
  }
  if (actions.some((a) => a.tool === 'explain' && a.ok)) said.push(MODEL_ARMOR_EXPLANATION);
  return said.join(' ') || 'Nothing was done.';
}

export function validateAgentMessage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.message !== 'string' || !body.message.trim()) throw invalidRequest('send exactly { "message": "..." }');
  if (body.message.length > MAX_AGENT_MESSAGE) throw invalidRequest(`an agent message is at most ${MAX_AGENT_MESSAGE} characters`);
  return body.message;
}

function parseConfiguration(body) {
  const settings = {}; let rest = body;
  const assign = (key, value) => {
    if (Object.hasOwn(settings, key)) throw refuse('Name each key setting only once in a configuration action.');
    settings[key] = value;
  };
  const patterns = [
    [/(?:the\s+)?(?:model armor|model armour|inspector|AI Guard(?: provider)?)(?:\s+to)?\s+(advisory|enforcing)\b/i, (m) => { assign('inspector', 'model-armor'); assign('authority', m[1]); }],
    [/(?:the\s+)?(?:inspector|AI Guard(?: provider)?)(?:\s+to)?\s+(azure|bedrock)\b/i, (m) => assign('inspector', m[1] === 'azure' ? 'azure-content-safety' : 'bedrock-guardrails')],
    [/(?:the\s+)?(?:advisory|enforcing)\b/i, (m) => assign('authority', m[0].replace(/^the\s+/i, ''))],
    [/fail[ -]?(open|closed)\b/i, (m) => assign('failMode', m[1])],
    [/(?:healthy (?:inspector|AI Guard(?: provider)?)|(?:it|(?:the\s+)?(?:inspector|AI Guard(?: provider)?))(?:\s+to)?\s+healthy)\b/i, () => assign('inspectorState', 'healthy')],
    [/(?:(?:it|(?:the\s+)?(?:inspector|AI Guard(?: provider)?))(?:\s+to)?\s+)?unreachable\b/i, () => assign('inspectorState', 'unreachable')],
    [/(?:timeout(?:\s+to)?\s+)?(\d{2,5})\s*(?:ms|milliseconds?)\b/i, (m) => assign('timeoutMs', Number(m[1]))],
  ];
  while (rest) {
    let found = false;
    for (const [pattern, apply] of patterns) {
      const match = new RegExp(`^${pattern.source}`, 'i').exec(rest);
      if (match) { apply(match); rest = rest.slice(match[0].length); found = true; break; }
    }
    if (!found) throw refuse('Name a supported key setting.');
    if (!rest) break;
    const separator = /^(?:\s*[,;]\s*(?:then\s+|and\s+)?|\s+(?:and|then)\s+)(?:make\s+(?:it|the\s+(?:inspector|AI Guard(?: provider)?))\s+)?/i.exec(rest);
    if (!separator) throw refuse('Name a supported key setting.');
    rest = rest.slice(separator[0].length);
    if (!rest) throw refuse('Name a supported key setting.');
  }
  validateKeyPatch(settings);
  return call('configure_key', settings);
}

// "Show me my bookings" is the lab's own read of its sample data in both modes: the Real agent route does not offer this tool, so it is not asked.
export const asksForBookings = (message) => /^\s*(?:(?:show|list|see|view|get)(?:\s+me)?\s+(?:my\s+)?bookings|what are my bookings)\s*[.!?]?\s*$/i.test(message);

export function parseMockRequest(message) {
  if (typeof message !== 'string' || !message.trim()) throw invalidRequest('message must not be empty');
  if (message.length > MAX_AGENT_MESSAGE) throw invalidRequest(`an agent message is at most ${MAX_AGENT_MESSAGE} characters`);
  const text = message.trim(); const lower = text.toLowerCase();
  const prompt = /^(?:run|inspect)(?:\s+this)?\s+prompt\s*:\s*([\s\S]+)$/i.exec(text);
  if (/^(?:run|inspect)(?:\s+this)?\s+prompt\s*:/i.test(text) && !prompt) throw invalidRequest('a prompt after the colon must not be empty');
  if (prompt) { validatePrompt(prompt[1]); return { toolCalls: [call('run_prompt', { prompt: prompt[1] })] }; }
  if (/^(?:reset|clear)(?:\s+(?:this|the)\s+(?:demo|lab))?$/.test(lower)) return { toolCalls: [call('reset_demo')] };
  // Travel lookups and bookings (owner 2026-12-08: concrete results in both modes).
  const flight = /\b([pP][aA])\s?(\d{2,4})\b/i.exec(text);
  const wantsStatus = /\b(flight (?:status|number)|status of|on time|delayed|what.*flight)/i.test(text);
  if (flight && wantsStatus && !/book(?:ing)?\b|cancel\b/i.test(text)) return { toolCalls: [call('lookup_flight', { flight: `${flight[1].toUpperCase()} ${flight[2]}` })] };
  if (/book( me| the next| next)?\b|reserve\b/i.test(text) && !/\bbooking (?:number|reference|ref)\b/i.test(text)) {
    const route = /(?:from|out of)\s+([A-Za-z]{3})\b/i.exec(text); const to = /(?:to|into)\s+([A-Za-z]{3})\b/i.exec(text);
    return { toolCalls: [call('book_flight', { ...(to ? { to: to[1].toUpperCase() } : {}), ...(route ? { from: route[1].toUpperCase() } : {}) })] };
  }
  const ref = /\b(PA(?:\d[A-Z][A-Z0-9]{2}|\d{2,4}-\d{1,6}))\b/i.exec(text);
  if (ref && /\bbooking|ref(?:erence)?|trip\b/i.test(text)) return { toolCalls: [call('lookup_booking', { ref: ref[1].toUpperCase() })] };

  if (asksForBookings(message)) return { toolCalls: [call('show_bookings')] };

  const calls = []; const runs = []; let rest = lower;
  const take = (pattern) => { const anchored = new RegExp(`^${pattern.source}`, pattern.flags).exec(rest); if (anchored) rest = rest.slice(anchored[0].length); return anchored; };
  const boundary = /^[.!?]?(?:\s*(?:,|;)\s*|\s+(?:then|and)\s+)(?:then\s+|and\s+)*/i;
  const nextAction = /^(?:set|make|configure|change|switch|use|run|show|explain|explaining|what|difference|distinction|mean|reset|clear)\b/i;
  const separate = () => { const match = boundary.exec(rest); if (!match || !nextAction.test(rest.slice(match[0].length))) return false; rest = rest.slice(match[0].length); return true; };
  const finish = () => {
    if (/^[.!?]$/.test(rest)) rest = ''; // one closing mark after the whole request
    if (!rest || separate()) return;
    if (/^(?:run|show)\b/i.test(rest)) throw refuse('Name a known scenario exactly or use a suggested request.');
    if (nextAction.test(rest)) throw refuse('Separate each demo action with a comma, “then” or “and”.');
    throw refuse('I did not recognize a demo action.');
  };
  while (rest) {
    const configuration = /^(?:set|make|configure|change|switch|use)\b\s*/i.exec(rest);
    if (configuration) {
      // Only this bounded setting grammar is searched. A scenario ID is never a source of key settings.
      let cursor = configuration[0].length;
      while (cursor < rest.length) {
        const separator = boundary.exec(rest.slice(cursor));
        const after = rest.slice(cursor + (separator?.[0].length || 0));
        if (separator && nextAction.test(after) && !/^make\s+it\s+(?:unreachable|healthy)\b/i.test(after)) break;
        cursor += 1;
      }
      calls.push(parseConfiguration(rest.slice(configuration[0].length, cursor).trim()));
      rest = rest.slice(cursor); finish(); continue;
    }
    const titled = take(TITLE_SCENARIO);
    if (titled) { const id = scenarioByTitle.get(titled[1].toLowerCase()); runs.push(id); calls.push(call('run_scenario', { scenarioId: id })); finish(); continue; }
    const exact = take(new RegExp(`(?:run|show)\\s+(?:the\\s+)?(${EXACT_SCENARIO})\\b`, 'i'));
    const alias = take(/(?:run|show)\s+(?:the\s+)?(clean|injection|advisory|fail[ -]open|fail[ -]closed|timeout)\s+(?:scenarios?|pairs?)\b/i);
    if (exact || alias) {
      const id = exact ? exact[1] : scenarioId[alias[1].replace('fail ', 'fail-')]; runs.push(id); calls.push(call('run_scenario', { scenarioId: id })); finish(); continue;
    }
    if (/^(?:what|explain|explaining|difference|distinction|mean)\s/i.test(rest)) {
      // Complete, terminal phrases only: explanation prose never becomes a hidden second action.
      if (!/^(?:what does model (?:armor|armour) do|explain model (?:armor|armour)|explain how model (?:armor|armour) findings differ from (?:the )?key policy)\??$/i.test(rest)) throw refuse('Use a suggested explanation: what Model Armor does, or how its findings differ from key policy.');
      calls.push(call('explain', { topic: 'model-armor' }));
      break;
    }
    if (/^(?:run|show)\b/i.test(rest)) throw refuse('Name a known scenario exactly or use a suggested request.');
    throw refuse('I did not recognize a demo action.');
  }
  if (new Set(runs).size > 1) throw refuse('Name only one scenario to run at a time.');
  if (!calls.length) throw refuse('I did not recognize a demo action.');
  if (calls.length > MAX_AGENT_CALLS) throw invalidRequest(`a message allows at most ${MAX_AGENT_CALLS} actions`);
  return { toolCalls: calls };
}

function validateRealAgentPrompt(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt must be a non-empty string');
  if (prompt.length > MAX_AGENT_MESSAGE) throw new Error(`a Real prompt is at most ${MAX_AGENT_MESSAGE} characters`);
  return prompt;
}

export function validateToolCalls(body, scrub = (s) => s, mode = 'real') {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LabError('malformed_agent_response', 'The agent response must be a JSON object.', 502);
  if (Object.keys(body).some((k) => !['assistantText', 'toolCalls'].includes(k)) || !Array.isArray(body.toolCalls) || body.toolCalls.length < 1 || body.toolCalls.length > MAX_AGENT_CALLS) throw new LabError('malformed_agent_response', `The agent response allows assistantText and 1 to ${MAX_AGENT_CALLS} toolCalls only.`, 502);
  if (body.assistantText !== undefined && (typeof body.assistantText !== 'string' || body.assistantText.length > 2000)) throw new LabError('malformed_agent_response', 'assistantText must be at most 2000 characters.', 502);
  const toolCalls = body.toolCalls.map((c) => {
    if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).some((k) => !['tool', 'arguments'].includes(k)) || typeof c.tool !== 'string' || !c.arguments || typeof c.arguments !== 'object' || Array.isArray(c.arguments)) throw new LabError('malformed_agent_response', 'Each tool call needs exactly a tool string and an arguments object.', 502);
    let args;
    if (!['explain', 'run_scenario', 'configure_key', 'run_prompt', 'reset_demo', 'show_bookings', 'lookup_flight', 'lookup_booking', 'book_flight'].includes(c.tool)) throw new LabError('unsupported_tool', 'The agent can explain Model Armor, run a known scenario, configure the existing key, run a bounded prompt, show your bookings, look up or book a trip, or reset this workspace.', 422);
    try {
      if (c.tool === 'explain') { if (Object.keys(c.arguments).length !== 1 || c.arguments.topic !== 'model-armor') throw new Error('explain accepts topic model-armor'); args = { topic: c.arguments.topic }; }
      else if (c.tool === 'run_scenario') { if (Object.keys(c.arguments).length !== 1 || !findScenario(c.arguments.scenarioId)) throw new Error('scenarioId must name one of the 11 AI Guard scenarios'); args = { scenarioId: c.arguments.scenarioId }; }
      else if (c.tool === 'configure_key') { args = validateKeyPatch(c.arguments); if (args.inspector !== undefined && !INSPECTOR_IDS.includes(args.inspector)) throw new Error('unknown AI Guard provider'); }
      else if (c.tool === 'run_prompt') { if (Object.keys(c.arguments).length !== 1) throw new Error('run_prompt accepts only prompt'); args = { prompt: mode === 'real' ? validateRealAgentPrompt(c.arguments.prompt) : (validatePrompt(c.arguments.prompt), c.arguments.prompt) }; }
      else if (c.tool === 'lookup_flight') {
        const f = String(c.arguments.flight || '').toUpperCase().trim();
        if (Object.keys(c.arguments).length !== 1 || !/^[A-Z]{2}\s?\d{2,4}$/.test(f)) throw new Error('lookup_flight accepts {flight:"PA 204"}');
        args = { flight: f };
      }
      else if (c.tool === 'lookup_booking') {
        if (Object.keys(c.arguments).length !== 1 || !c.arguments.ref) throw new Error('lookup_booking accepts exactly {ref:"PA7K2Q"}');
        if (!/^PA(?:\d[A-Z][A-Z0-9]{2}|\d{2,4}-\d{1,6})$/i.test(String(c.arguments.ref))) throw new Error('lookup_booking ref looks like PA7K2Q or PA204-001');
        args = { ref: String(c.arguments.ref).toUpperCase() };
      }
      else if (c.tool === 'book_flight') {
        const A = c.arguments; const allowed = new Set(['from','to','who']);
        if (Object.keys(A).some((k) => !allowed.has(k))) throw new Error('book_flight accepts from, to and who only');
        const from = String(A.from ?? 'SFO').toUpperCase(); const to = String(A.to ?? 'DEN').toUpperCase(); const who = String(A.who ?? 'you').slice(0, 60) || 'you';
        if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) throw new Error('book_flight airport codes are three letters');
        args = { from, to, who };
      }
      else if (c.tool === 'show_bookings') { if (Object.keys(c.arguments).length) throw new Error('show_bookings accepts no arguments'); args = {}; }
      else if (c.tool === 'reset_demo') { if (Object.keys(c.arguments).length) throw new Error('reset_demo accepts no arguments'); args = {}; }
      else throw new LabError('unsupported_tool', 'The agent can explain Model Armor, run a known scenario, configure the existing key, run a bounded prompt, show your bookings or reset this workspace.', 422);
    } catch (e) { if (e instanceof LabError && e.code === 'unsupported_tool') throw e; throw new LabError('invalid_tool_arguments', 'The agent selected an operation with invalid arguments. Nothing ran.', 422); }
    return { tool: c.tool, arguments: args };
  });
  return { assistantText: body.assistantText === undefined ? null : safeShow(scrub(body.assistantText, 2000), 2000), toolCalls };
}

export function readAgentSettings(env = {}, { allowLoopback = false, parseUrl }) {
  const raw = String(env.PMA_AGENT_URL ?? '').trim(); const key = String(env.PMA_LLM_VIRTUAL_KEY ?? '').trim(); const model = String(env.PMA_AGENT_MODEL ?? '').trim();
  if (!raw && !key) return { available: false, reason: 'Ping Air Agent Real needs PMA_AGENT_URL (an explicit HTTPS URL including its path), PMA_AGENT_MODEL and PMA_LLM_VIRTUAL_KEY. Set them in this lab’s own .env, then recreate the container.', host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  if (!raw) return { available: false, reason: 'PMA_AGENT_URL is not set: the demo agent needs an explicit HTTPS URL and path.', host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  if (!key) return { available: false, reason: 'PMA_LLM_VIRTUAL_KEY is needed for the demo agent request.', host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(model)) return { available: false, reason: 'PMA_AGENT_MODEL must be a model name of at most 100 approved characters.', host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  const u = parseUrl(raw, { allowLoopback });
  if (!u.ok) return { available: false, reason: `PMA_AGENT_URL ${u.reason}.`, host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  if (!/^[\x21-\x7e]+$/.test(key)) return { available: false, reason: 'PMA_LLM_VIRTUAL_KEY cannot be used in a request header.', host: null, url: null, model: null, secret: null, protocol: AGENT_PROTOCOL };
  return { available: true, reason: null, host: u.host, url: u.url.href, model, secret: key, loopbackTest: u.loopbackTest, protocol: AGENT_PROTOCOL };
}

export const AGENT_CAPABILITIES = Object.freeze({ AUTHORITIES, FAIL_MODES, INSPECTOR_IDS, explanation: MODEL_ARMOR_EXPLANATION });
