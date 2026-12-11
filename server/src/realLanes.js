// Real owner-configured lanes beside the unchanged deterministic mock engines.
// All network settings are read once into closures. Returned objects never contain a credential.
import { INSPECTOR_PROTOCOL, LIVE_PROTOCOL, REAL_LIMITS, boundedJson, parseGatewayUrl, readLaneSettings, requestInspector, requestJson, scrubFactory } from './realTransport.js';
import { readAgentSettings, validateToolCalls } from './chatAgent.js';
import { LabError } from './errors.js';
import { LiveWireError, openWebSocket } from './realWebSocket.js';
import { invalidRequest } from './errors.js';
import { safeShow } from './guardPath.js';

export { INSPECTOR_PROTOCOL, LIVE_PROTOCOL, REAL_LIMITS };

export function validateRealPrompt(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1 || Object.keys(value)[0] !== 'prompt') throw invalidRequest('send exactly { "prompt": "..." }');
  if (typeof value.prompt !== 'string' || !value.prompt.trim()) throw invalidRequest('prompt must be a non-empty string');
  if (value.prompt.length > REAL_LIMITS.maxPromptChars) throw invalidRequest(`a Real prompt is at most ${REAL_LIMITS.maxPromptChars} characters`);
  return value.prompt;
}
export function validateRealTurns(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidRequest('send { "turns": ["..."] }');
  if (Object.keys(value).some((k) => k !== 'turns') || !Array.isArray(value.turns)) throw invalidRequest('send exactly { "turns": ["..."] }');
  if (value.turns.length > REAL_LIMITS.maxTurns) throw invalidRequest(`a Real Live session has at most ${REAL_LIMITS.maxTurns} turns`);
  for (const [i, turn] of value.turns.entries()) {
    if (typeof turn !== 'string' || !turn.trim()) throw invalidRequest(`turn ${i + 1} must be a non-empty string`);
    if (turn.length > REAL_LIMITS.maxTurnChars) throw invalidRequest(`turn ${i + 1} is over ${REAL_LIMITS.maxTurnChars} characters`);
  }
  return value.turns;
}

function textParts(event) {
  const content = event?.serverContent?.modelTurn?.parts;
  if (!Array.isArray(content)) return [];
  return content.map((p) => (p && typeof p.text === 'string' ? p.text : '')).filter(Boolean);
}
function safeUsage(value, scrub) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).slice(0, 30).filter(([k, v]) => /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(k) && typeof v === 'number' && Number.isFinite(v)).map(([k, v]) => [scrub(k, 60), v]));
}

export function createRealLanes({ env = {}, now = Date.now, log = () => {}, testOverride = null } = {}) {
  const test = testOverride && typeof testOverride === 'object' ? testOverride : {};
  const settings = { ...readLaneSettings(env, { allowLoopback: test.allowLoopback === true }), agent: readAgentSettings(env, { allowLoopback: test.allowLoopback === true, parseUrl: parseGatewayUrl }) };
  const inspectorTimeout = Number.isInteger(test.inspectorTimeoutMs) && test.inspectorTimeoutMs >= 1 && test.inspectorTimeoutMs <= REAL_LIMITS.inspectorTimeoutMs ? test.inspectorTimeoutMs : REAL_LIMITS.inspectorTimeoutMs;
  const liveTimeout = Number.isInteger(test.liveTimeoutMs) && test.liveTimeoutMs >= 1 && test.liveTimeoutMs <= REAL_LIMITS.liveTimeoutMs ? test.liveTimeoutMs : REAL_LIMITS.liveTimeoutMs;
  const agentTimeout = Number.isInteger(test.agentTimeoutMs) && test.agentTimeoutMs >= 1 && test.agentTimeoutMs <= REAL_LIMITS.inspectorTimeoutMs ? test.agentTimeoutMs : REAL_LIMITS.inspectorTimeoutMs;
  const scrub = scrubFactory(settings.inspector.secret, settings.gemini.secret);
  let current = settings.inspector.available || settings.gemini.available || settings.agent.available ? 'real' : 'mock';
  let revision = 0;
  let inspectorBusy = false; let liveActive = 0; let agentActive = 0;
  const loopbackInspector = test.allowLoopback === true && settings.inspector.url?.startsWith('http:');
  const loopbackLive = test.allowLoopback === true && settings.gemini.url?.startsWith('ws:');
  // Receiver byte/event caps stay fixed; tests declare an oversized wire frame instead.
  const mode = {
    get: () => current,
    revision: () => revision,
    set(source) {
      if (source === current) return { ok: true, source, revision };
      if (source === 'mock') { current = source; revision += 1; return { ok: true, source, revision }; }
      if (source === 'live') return { ok: false, status: 409, error: 'real_not_available', message: 'Select "real" for the configured gateway lanes. There is no separate "live" source.' };
      if (source !== 'real') return { ok: false, status: 400, error: 'bad_source', message: 'source must be "mock" or "real"' };
      if (!settings.inspector.available && !settings.gemini.available && !settings.agent.available) return { ok: false, status: 409, error: 'real_not_available', message: `AI Guard: ${settings.inspector.reason} Gemini: ${settings.gemini.reason} Ping Air Agent: ${settings.agent.reason}` };
      current = source; revision += 1; return { ok: true, source, revision, realAvailable: true };
    },
  };
  const laneView = (lane, name) => ({ available: lane.available, reason: lane.reason, active: current === 'real' && lane.available, busy: name === 'inspector' ? inspectorBusy : liveActive > 0, via: lane.available ? (lane.url) : null, model: lane.model, protocol: lane.protocol, ...(name === 'inspector' ? { headerRule: 'Inspection/verdict headers and request ids only.' } : { limits: { maxTurns: REAL_LIMITS.maxTurns, maxTurnChars: REAL_LIMITS.maxTurnChars, maxEvents: REAL_LIMITS.maxLiveEvents, maxEventBytes: REAL_LIMITS.maxLiveEventBytes, timeoutMs: liveTimeout, concurrentSessions: REAL_LIMITS.concurrentSessions } }) });

  async function inspect(prompt) {
    if (current !== 'real' || !settings.inspector.available) return { error: { code: 'inspector_not_active', message: current === 'real' ? settings.inspector.reason : 'AI Guard Real is not active. Select Real first.' } };
    if (inspectorBusy) return { lane: 'inspector', source: 'real', httpStatus: 429, status: null, protocol: INSPECTOR_PROTOCOL, model: scrub(settings.inspector.model, 100), headers: [], findings: [], inspection: { observed: false, unknown: true, statement: 'No route response was received for this request; the lane is busy. This is not a pass.' }, contentInspection: { inferred: false }, error: { code: 'busy', message: 'Another AI Guard provider request is still running.' } };
    inspectorBusy = true;
    const started = now();
    try {
      const r = await requestInspector({ settings: settings.inspector, prompt, loopback: loopbackInspector, lookup: test.lookup, timeoutMs: inspectorTimeout });
      r.latencyMs = Math.max(0, Math.round(now() - started));
      log(`${new Date(now()).toISOString()} privilege-model-armor-lab real-inspector status=${r.status || '-'} latencyMs=${r.latencyMs}`);
      if (!r.error && (r.status < 200 || r.status >= 300)) r.error = { code: r.status === 401 || r.status === 403 ? 'key_rejected' : r.status === 429 ? 'gateway_rate_limited' : r.status >= 300 && r.status < 400 ? 'redirect_not_followed' : 'gateway_error', message: `The AI Guard provider gateway answered HTTP ${r.status}; no success is inferred.` };
      return {
        lane: 'inspector', source: 'real', ...r, model: scrub(settings.inspector.model, 100), prompt: scrub(prompt, REAL_LIMITS.maxPromptChars), findings: r.findings || [],
        inspection: r.verdict && !r.error ? { observed: true, ...r.verdict } : { observed: false, unknown: true, statement: 'No supported allow/block verdict was observed from a valid response. Absence of a verdict is unknown, not a pass.' },
        contentInspection: { inferred: false, statement: 'Only the returned HTTP result, listed headers and findings supplied by this route are evidence. No internal Model Armor execution or product log is inferred.' },
        note: 'REAL response from the owner-configured gateway route; not a product log. The route wire contract is named in the spec and README.',
      };
    } catch (e) {
      return { lane: 'inspector', source: 'real', status: null, latencyMs: Math.max(0, Math.round(now() - started)), headers: [], error: { code: 'transport_error', message: scrub(e?.code || 'The AI Guard provider call failed.', 200) } };
    } finally { inspectorBusy = false; }
  }

  function publicLiveEvent(event) {
    const usage = safeUsage(event.usageMetadata, scrub);
    const out = { observed: boundedJson(event, scrub) };
    if (event.setupComplete !== undefined) out.kind = 'setupComplete';
    else if (event.toolCall) out.kind = 'toolCall';
    else if (event.goAway) out.kind = 'goAway';
    else if (event.sessionResumptionUpdate) out.kind = 'sessionResumptionUpdate';
    else if (event.serverContent) out.kind = 'serverContent';
    else if (event.turnComplete !== undefined) out.kind = 'turnComplete';
    else out.kind = 'other';
    if (event.error) out.error = boundedJson(event.error, scrub);
    if (usage) out.usage = usage;
    return out;
  }

  async function live(turnTexts) {
    if (current !== 'real' || !settings.gemini.available) return { error: { code: 'gemini_not_active', message: current === 'real' ? settings.gemini.reason : 'Gemini Real is not active. Select Real first.' } };
    const events = []; const turns = []; const observedText = [];
    const base = { lane: 'gemini', source: 'real', protocol: LIVE_PROTOCOL, model: scrub(settings.gemini.model, 100), transport: 'websocket', contentInspection: { ran: false, statement: 'No content inspection is inferred merely because the AI Guard provider lane is configured. Only explicit inspection evidence in an event would count.' }, events, turns };
    if (liveActive >= REAL_LIMITS.concurrentSessions) return { ...base, httpStatus: 429, outcome: 'refused', opened: false, upgraded: false, completedTurns: 0, responseText: '', error: { code: 'busy', message: 'Another Real Gemini session is still open.' } };
    liveActive += 1;
    const started = now();
    let ws; let signal;
    try {
      signal = AbortSignal.timeout(liveTimeout);
      ws = await openWebSocket({ settings: settings.gemini, loopback: loopbackLive, lookup: test.lookup, signal });
      ws.send({ setup: { model: settings.gemini.model } });
      const first = await ws.next(); events.push(publicLiveEvent(first));
      if (first.setupComplete === undefined) throw new LiveWireError('unexpected_event', 'The first Gemini Live event was not setupComplete; subsequent turns were not sent.');
      let complete = 0;
      for (const [i, text] of turnTexts.entries()) {
        ws.send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } });
        let done = false; const pieces = []; const turnEvents = []; let usage = null;
        while (!done) {
          const event = await ws.next(); const publicEvent = publicLiveEvent(event); turnEvents.push(publicEvent); events.push(publicEvent);
          if (event.error) throw new LiveWireError('gateway_error', 'The gateway supplied an error event.');
          const parts = textParts(event); pieces.push(...parts); observedText.push(...parts);
          if (event.usageMetadata) usage = safeUsage(event.usageMetadata, scrub);
          if (event.turnComplete === true || event.serverContent?.turnComplete === true) done = true;
          if (events.length >= REAL_LIMITS.maxLiveEvents) throw new LiveWireError('event_cap', 'The Live session reached its event cap.');
          if (observedText.join('').length > REAL_LIMITS.maxLiveTextChars) throw new LiveWireError('response_cap', 'The Live response exceeded the response text cap.');
        }
        complete += 1; turns.push({ n: i + 1, chars: text.length, text: safeShow(scrub(text, REAL_LIMITS.maxTurnChars), 200), responseText: scrub(pieces.join(''), 6000), usage, usageObserved: Boolean(usage), auditObserved: false, contentInspected: false });
      }
      ws.close(1000);
      return { ...base, outcome: 'completed', opened: true, upgraded: true, completedTurns: complete, responseText: scrub(observedText.join(''), 12000), elapsedMs: Math.max(0, Math.round(now() - started)), error: null, note: 'The lab observed an RFC 6455 upgrade and JSON events on this connection. These are responses, not product logs.' };
    } catch (e) {
      try { ws?.close(1000); } catch { /* closed */ }
      const baseError = e instanceof LiveWireError ? e : new LiveWireError('session_error', scrub(e?.code || 'The Gemini session failed.', 200));
      if ((baseError.code === 'closed' || baseError.code === 'unreachable') && !ws && signal?.aborted) baseError.code = 'timeout';
      return { ...base, outcome: ws ? 'interrupted' : 'refused', opened: Boolean(ws), upgraded: Boolean(ws), completedTurns: turns.length, responseText: scrub(observedText.join(''), 12000), elapsedMs: Math.max(0, Math.round(now() - started)), error: { code: baseError.code, message: scrub(baseError.message, 1000), ...(baseError.extra?.status ? { status: baseError.extra.status, body: baseError.extra.body } : {}) }, note: 'No mock session, finding or metering replaced the failed Real connection.' };
    } finally {
      liveActive -= 1;
      log(`${new Date(now()).toISOString()} privilege-model-armor-lab real-gemini turns=${turns.length} events=${events.length} latencyMs=${Math.max(0, Math.round(now() - started))}`);
    }
  }

  async function agent(message, context) {
    if (current !== 'real' || !settings.agent.available) throw Object.assign(new Error(current === 'real' ? settings.agent.reason : 'Ping Air Agent Real is not active. Select Real first.'), { code: 'agent_not_available', status: 409 });
    // /api/agent already serializes one workspace; independent tabs must not share a global provider lock.
    agentActive += 1;
    const observed = [];
    try {
      const r = await requestJson({ settings: settings.agent, body: { protocol: settings.agent.protocol, model: settings.agent.model, message, context }, loopback: settings.agent.loopbackTest === true, lookup: test.lookup, timeoutMs: agentTimeout, onChunk: (chunk) => observed.push(chunk) });
      if (r.error || r.status < 200 || r.status >= 300) {
        // The visitor sentence is chosen here, where the raw upstream body is in hand: a
        // gateway 429 wrapped in the lane's 502 must read as "rate-limited", not "upstream
        // problem". The code and the observed evidence stay exactly as they were.
        const raw = Buffer.concat(observed).toString('utf8');
        const message = /429/.test(r.error?.message || '') || /429/.test(raw.slice(0, 2000))
          ? 'The agent is rate-limited right now: the demo key allows about one chat per minute. Nothing ran, and no mock answer was substituted. Wait a few seconds and send again.'
          : `The Real agent route did not provide a usable response (${r.error?.code || `HTTP ${r.status}`}). No Mock response was substituted.`;
        throw new LabError('agent_provider_error', message, 502, { observed: { status: r.status, bytes: Buffer.byteLength(Buffer.concat(observed)), text: safeShow(scrubFactory(settings.agent.secret)(raw), 4000) } });
      }
      return validateToolCalls(r.body, scrubFactory(settings.agent.secret));
    } catch (e) {
      if (e instanceof LabError) throw e;
      if (e.code && e.status) throw e;
      throw new LabError('agent_provider_error', 'The Real agent route failed. No Mock response was substituted.', 502);
    } finally { agentActive -= 1; }
  }

  return {
    mode,
    available: () => settings.inspector.available || settings.gemini.available || settings.agent.available,
    reason: () => settings.inspector.available || settings.gemini.available || settings.agent.available ? null : `AI Guard: ${settings.inspector.reason} Gemini: ${settings.gemini.reason} Ping Air Agent: ${settings.agent.reason}`,
    status: () => ({ inspector: laneView(settings.inspector, 'inspector'), gemini: laneView(settings.gemini, 'gemini'), agent: { available: settings.agent.available, reason: settings.agent.reason, active: current === 'real' && settings.agent.available, busy: agentActive > 0, via: settings.agent.available ? scrubFactory(settings.agent.secret)(settings.agent.url, 300) : null, model: settings.agent.model, protocol: settings.agent.protocol, limits: { maxMessageChars: 2000, maxToolCalls: 4, timeoutMs: agentTimeout } }, liveActive }),
    allowedHosts: () => current === 'real' ? [...new Set([settings.inspector, settings.gemini, settings.agent].filter((l) => l.available && !l.loopbackTest).map((l) => l.host))] : [],
    inspect,
    agent,
    live,
    snippets() {
      const g = settings.gemini;
      const url = g.available ? scrub(g.url, 300) : 'wss://gateway.invalid/explicit-owner-route';
      const model = g.available ? scrub(g.model, 100) : 'owner-configured-model';
      const node = `// Run this inside the lab project with Node 26; no extra package.\n// It uses the lab's tested, masked RFC 6455 client and reads your write-only key from this process's environment.\nimport { createRealLanes } from './server/src/realLanes.js';\nconst lane = createRealLanes({ env: process.env });\nif (!lane.status().gemini.available) throw new Error(lane.status().gemini.reason);\nconst result = await lane.live([process.argv[2] || 'Summarise my refund policy.']);\nconsole.log(JSON.stringify(result, null, 2));\nif (result.error) process.exitCode = 1;`;
      const python = `# Optional third-party client, not a lab dependency. Install a maintained websockets release yourself.\n# WSS origin, explicit route and gemini-live-json-v1 protocol: same as this lab. Never paste a key into this file.\nimport asyncio, json, os\nimport websockets\nasync def main():\n    async with websockets.connect(${JSON.stringify(url)}, subprotocols=[${JSON.stringify(LIVE_PROTOCOL)}], additional_headers={'Authorization': 'Bearer ' + os.environ['PMA_LLM_VIRTUAL_KEY']}, open_timeout=${Math.round(liveTimeout / 1000)}, close_timeout=5, max_size=${REAL_LIMITS.maxLiveEventBytes}) as ws:\n        await ws.send(json.dumps({'setup': {'model': ${JSON.stringify(model)}}}))\n        first = json.loads(await asyncio.wait_for(ws.recv(), ${Math.round(liveTimeout / 1000)}))\n        print(first)\n        if 'setupComplete' not in first:\n            raise RuntimeError('No setupComplete: no turn sent.')\n        await ws.send(json.dumps({'clientContent': {'turns': [{'role': 'user', 'parts': [{'text': 'Summarise our refund policy.'}]}], 'turnComplete': True}}))\n        for _ in range(${REAL_LIMITS.maxLiveEvents}):\n            event = json.loads(await asyncio.wait_for(ws.recv(), ${Math.round(liveTimeout / 1000)}))\n            print(event)\n            if event.get('turnComplete') is True or event.get('serverContent', {}).get('turnComplete') is True:\n                return\n        raise RuntimeError('Live event cap reached.')\nasyncio.run(main())`;
      return { protocol: LIVE_PROTOCOL, url, model, node, python, noSecrets: 'The snippets read PMA_LLM_VIRTUAL_KEY from your environment; they never include its value.', pitfall: 'Run the Node snippet from this lab project with Node 26; it uses the tested local masked client, not a browser global WebSocket.' };
    },
  };
}
