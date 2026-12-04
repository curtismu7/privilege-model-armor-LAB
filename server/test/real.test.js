// Real tests use only local protocol fakes and a sentinel key. Nothing live is called, no credential is a real credential.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createRealLanes, validateRealPrompt, validateRealTurns } from '../src/realLanes.js';
import { LiveWireError, decodeFrames, openWebSocket } from '../src/realWebSocket.js';
import { REAL_LIMITS, findingsFrom, isPrivateAddress, makeLookup, parseGatewayUrl, readLaneSettings, scrubFactory } from '../src/realTransport.js';
import { startLab } from './helpers.js';

const KEY = 'pma-sentinel-never-print-94cf01a64d89';
const OVERRIDE = Object.freeze({ allowLoopback: true });
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((resolve) => server.close(resolve));
const rawFrame = (data, { fin = true, opcode = 1 } = {}) => {
  const payload = Buffer.from(data); let header;
  if (payload.length < 126) header = Buffer.from([(fin ? 0x80 : 0) | opcode, payload.length]);
  else if (payload.length <= 65535) { header = Buffer.alloc(4); header[0] = (fin ? 0x80 : 0) | opcode; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
  else { header = Buffer.alloc(10); header[0] = (fin ? 0x80 : 0) | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
  return Buffer.concat([header, payload]);
};
const textFrames = (value, fragments = [JSON.stringify(value)]) => fragments.map((data, i) => rawFrame(data, { fin: i === fragments.length - 1, opcode: i === 0 ? 1 : 0 }));

async function inspectorFake(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization });
    let body = ''; req.setEncoding('utf8'); req.on('data', (c) => { body += c; });
    req.on('end', () => handler({ req, res, body: JSON.parse(body) }));
  });
  const url = await listen(server);
  return { url, seen, close: () => close(server) };
}

async function liveFake({ status = null, subprotocol = 'gemini-live-json-v1', scripts = {}, onSetup = () => {}, accept = true, extensions = false, head = [] } = {}) {
  const messages = []; const upgrades = []; const pongs = []; const server = http.createServer();
  server.on('upgrade', (req, socket) => {
    upgrades.push({ url: req.url, auth: req.headers.authorization });
    if (status) { socket.write(`HTTP/1.1 ${status} ${status === 302 ? 'Found' : 'Forbidden'}\r\nLocation: https://other.example/never\r\nConnection: close\r\nContent-Length: 5\r\n\r\nno no`); socket.destroy(); return; }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept ? crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64') : 'invalid-accept-proof'}\r\n${subprotocol ? `Sec-WebSocket-Protocol: ${subprotocol}\r\n` : ''}${extensions ? 'Sec-WebSocket-Extensions: permessage-deflate\r\n' : ''}\r\n`);
    if (accept) for (const frame of head) socket.write(frame);
    let buffer = Buffer.alloc(0); let index = 0;
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let parsed;
      try { parsed = decodeFrames(buffer, { requireMasked: true }); } catch { socket.destroy(); return; }
      buffer = parsed.rest;
      for (const f of parsed.frames) {
        if (f.opcode === 8) { socket.end(); continue; }
        if (f.opcode === 10) { pongs.push(f); continue; }
        const message = JSON.parse(f.payload.toString()); messages.push(message);
        if (index === 0) { assert.deepEqual(Object.keys(message), ['setup']); onSetup(message); } index += 1;
        const selected = scripts[message.setup ? 'setup' : 'turn'];
        const wire = typeof selected === 'function' ? selected(socket) : selected;
        if (wire) for (const frame of [wire].flat()) socket.write(frame);
      }
    });
    socket.on('error', () => {});
  });
  const httpUrl = await listen(server); const sockets = new Set(); server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  return { url: httpUrl.replace('http:', 'ws:'), messages, upgrades, pongs, sockets, settings: { url: httpUrl.replace('http:', 'ws:'), origin: httpUrl.replace('http:', 'ws:'), protocol: 'gemini-live-json-v1', secret: KEY }, close: async () => { for (const socket of sockets) socket.destroy(); await close(server); } };
}
const envFor = (f, extra = {}) => ({ PMA_LLM_GATEWAY_URL: f.url, PMA_LLM_INSPECTOR_PATH: '/base/check', PMA_LLM_MODEL: 'gemini-lab', PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'gemini-live-lab', ...extra });
// API results retain the test helper's `{ status, json }` shape throughout.
const events = {
  // Route selection uses the explicit path; query parameters cannot expose credentials.
  path: '/gemini/owner/route',
  setup: textFrames(null, ['{"setupComp', 'lete":true}']),
  turn: [...textFrames(null, ['{"serverContent":{"modelTurn":{"parts":[{"text":"Hel', 'lo from the wire"}]}}}']), ...textFrames({ turnComplete: true, usageMetadata: { totalTokenCount: 987654321 } })],
};

// Deliberately compact fixtures: this suite asserts the exact wire contract rather than a browser Gemini SDK.
for (const [name, body, expected] of [['prompt schema', () => validateRealPrompt({ prompt: 'ok', other: 1 }), 'invalid_request'], ['turn schema', () => validateRealTurns({ turns: ['ok'], model: 'visitor.choice' }), 'invalid_request'], ['turn byte cap', () => validateRealTurns({ turns: ['x'.repeat(2001)] }), 'invalid_request']]) test(name, () => assert.throws(body, (e) => e.code === expected));

test('one configured lane never implies the other; mode switching survives a refusal', async () => {
  const f = await inspectorFake(({ res, body }) => { assert.equal(body.protocol, 'pma-inspector-json/1'); assert.equal(body.model, 'gemini-lab'); assert.equal(body.prompt, 'hello'); res.writeHead(200, { 'content-type': 'application/json', 'x-model-armor-verdict': 'block', 'x-request-id': 'req-123', 'set-cookie': 'do-not-return' }); res.end(JSON.stringify({ findings: [], verdict: 'allow' })); });
  const lab = await startLab({ env: envFor(f), gatewayTestOverride: OVERRIDE });
  try {
    const info = (await lab.get('/api/info')).json;
    assert.equal(info.source, 'real'); assert.equal(info.realLanes.inspector.available, true); assert.equal(info.realLanes.gemini.available, false); assert.match(info.realLanes.gemini.reason, /PMA_GEMINI_WS_URL/);
    assert.equal((await lab.send('POST', '/api/gemini-live', { turns: ['hello'] })).status, 409);
    const refused = await lab.send('POST', '/api/gemini-live', { keyState: 'valid', model: 'gemini', turns: ['hello'] }); assert.equal(refused.status, 400);
    const r = await lab.send('POST', '/api/run', { prompt: 'hello' });
    assert.equal(r.status, 200); assert.equal(r.json.source, 'real'); assert.equal(r.json.inspection.outcome, 'refused'); assert.equal(r.json.inspection.value, 'block'); assert.equal(r.json.findingsSupplied, true);
    assert.deepEqual(r.json.headers.map((h) => h.name).sort(), ['x-model-armor-verdict', 'x-request-id']); assert.equal(r.json.response.setCookie, undefined);
    const record = (await lab.get('/api/run-observability')).json; assert.equal(record.record.source, 'real'); assert.ok(record.record.rows.every((row) => ['response', 'not-logged'].includes(row.origin)));
    const selected = await lab.get(`/api/run-observability?runId=${r.json.runId}`); assert.equal(selected.status, 200, selected.text); assert.equal(selected.json.record.source, 'real'); assert.equal(selected.json.record.rows.filter((row) => row.origin === 'response').length, 3);
    assert.equal((await lab.get('/api/run-observability?runId=run-not-current')).status, 404);
    for (const query of ['?runId=', '?runId=a&runId=b', `?runId=${'x'.repeat(101)}`]) assert.equal((await lab.get(`/api/run-observability${query}`)).status, 404, query);
    const scenario = (await lab.send('POST', '/api/scenario/injection-blocked-when-enforcing', {})); assert.equal(scenario.status, 200);
    const selectedMock = await lab.get(`/api/run-observability?runId=${scenario.json.runId}`); assert.equal(selectedMock.status, 200, selectedMock.text);
    const mock = selectedMock.json.record; assert.equal(mock.source, 'mock'); assert.ok(mock.rows.every((row) => ['simulated', 'not-logged'].includes(row.origin)));
    const other = { 'x-workspace': 'other-tab' };
    const otherScenario = await lab.send('POST', '/api/scenario/clean-prompt-passes', {}, other);
    assert.equal(otherScenario.json.runId, 'run-m0-other-tab-g2-1'); assert.notEqual(scenario.json.runId, otherScenario.json.runId);
    assert.equal((await lab.get(`/api/run-observability?runId=${scenario.json.runId}`, other)).status, 404, 'a run from another workspace cannot be selected');
    assert.equal((await lab.get(`/api/run-observability?runId=${otherScenario.json.runId}`, other)).json.record.source, 'mock');
    assert.equal((await lab.send('POST', '/api/mode', { source: 'mock' })).json.source, 'mock');
    await lab.send('POST', '/api/run', { prompt: 'hello' }); assert.equal((await lab.get('/api/info')).json.source, 'mock');
    assert.equal((await lab.send('POST', '/api/mode', { source: 'real' })).status, 200); assert.equal(f.seen.length, 1, 'no scenario or Mock run used the gateway');
    assert.deepEqual(f.seen.map((s) => ({ url: s.url, auth: s.auth })), [{ url: '/base/check', auth: `Bearer ${KEY}` }]);
    assert.ok(!JSON.stringify(info).includes(KEY));
  } finally { await lab.close(); await f.close(); }
});

test('actual WSS upgrade: setup precedes turns, fragmented frames retain observed usage; no usage is invented', async () => {
  const f = await liveFake({ scripts: events });
  const logs = []; const lab = await startLab({ env: envFor({ url: 'http://ignored.invalid' }, { PMA_LLM_GATEWAY_URL: '', PMA_LLM_INSPECTOR_PATH: '', PMA_LLM_MODEL: '', PMA_GEMINI_WS_URL: `${f.url}${events.path}` }), gatewayTestOverride: OVERRIDE, log: (x) => logs.push(x) });
  try {
    const r = await lab.send('POST', '/api/gemini-live', { turns: ['hello'] });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.upgraded, true); assert.equal(r.json.outcome, 'completed'); assert.equal(r.json.responseText, 'Hello from the wire'); assert.equal(r.json.turns[0].usage.totalTokenCount, 987654321); assert.equal(r.json.turns[0].usageObserved, true); assert.equal(r.json.turns[0].auditObserved, false);
    assert.equal(f.upgrades[0].url, '/gemini/owner/route'); assert.equal(f.upgrades[0].auth, `Bearer ${KEY}`); assert.equal(f.messages[0].setup.model, 'gemini-live-lab'); assert.equal(f.messages[1].clientContent.turns[0].parts[0].text, 'hello');
    const empty = await liveFake({ scripts: { setup: events.setup } });
    const noTurns = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: empty.url }, gatewayTestOverride: OVERRIDE });
    try { const z = (await noTurns.send('POST', '/api/gemini-live', { turns: [] })); assert.equal(z.json.turns.length, 0); assert.equal(z.json.completedTurns, 0); assert.equal(z.json.turns.some((t) => t.usageObserved), false); } finally { await noTurns.close(); await empty.close(); }
    const snippets = (await lab.get('/api/gemini-live/snippets')).json;
    assert.match(snippets.node, /createRealLanes/); assert.match(snippets.python, /setupComplete/); assert.ok(!JSON.stringify({ r: r.json, snippets, logs }).includes(KEY));
  } finally { await lab.close(); await f.close(); }
});

test('upgrade refusal does not follow a redirect or fall back to Mock', async () => {
  const f = await liveFake({ status: 302 });
  const lab = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, gatewayTestOverride: OVERRIDE });
  try { const r = await lab.send('POST', '/api/gemini-live', { turns: ['hello'] }); assert.equal(r.json.error.code, 'redirect_not_followed'); assert.equal(r.json.error.status, 302); assert.equal(r.json.upgraded, false); assert.equal(r.json.turns.length, 0); assert.equal(r.json.mock, undefined); assert.equal((await lab.get('/api/info')).json.source, 'real'); } finally { await lab.close(); await f.close(); }
});

test('Real events cannot echo the configured key under an ordinary field name', async () => {
  const secretEvents = { setup: textFrames({ setupComplete: true, echo: KEY }), turn: [...events.turn.slice(0, 1), ...textFrames({ turnComplete: true, echo: KEY })] };
  const f = await liveFake({ scripts: secretEvents });
  const lab = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, gatewayTestOverride: OVERRIDE });
  try {
    const r = await lab.send('POST', '/api/gemini-live', { turns: ['hello'] });
    assert.equal(r.status, 200, r.text);
      const keyTurn = await liveFake({ scripts: events });
    const secretLab = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: keyTurn.url }, gatewayTestOverride: OVERRIDE });
    try {
      const turned = await secretLab.send('POST', '/api/gemini-live', { turns: [`${'x'.repeat(195)}${KEY}`] });
      assert.ok(!turned.text.includes(KEY), 'turn echo is scrubbed before display truncation');
    } finally { await secretLab.close(); await keyTurn.close(); }
    assert.ok(!r.text.includes(KEY), 'the full API result never retains the configured key');
    assert.equal(r.json.events[0].observed.echo, '[key removed]');
    assert.equal(r.json.events.at(-1).observed.echo, '[key removed]');
    assert.equal(r.json.events[0].observed.authorization, undefined);
  } finally { await lab.close(); await f.close(); }
  const scrub = scrubFactory(KEY);
  assert.ok(!scrub(`prefix-${KEY}`, KEY.length + 7).includes(KEY), 'masking happens before truncation');
});

test('a 101 upgrade without the requested Gemini subprotocol is refused before any turn', async () => {
  const f = await liveFake({ subprotocol: null, scripts: events });
  const lab = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, gatewayTestOverride: OVERRIDE });
  try {
    const r = await lab.send('POST', '/api/gemini-live', { turns: ['never send this'] });
    assert.equal(r.json.error?.code, 'bad_upgrade'); assert.equal(r.json.upgraded, false); assert.equal(r.json.opened, false);
    assert.equal(r.json.turns.length, 0); assert.equal(f.messages.length, 0, 'neither setup nor a turn was sent'); assert.equal((await lab.get('/api/info')).json.source, 'real');
  } finally { await lab.close(); await f.close(); }
});

test('upgrade proof/extensions are refused and a head frame is consumed before any send', async () => {
  for (const options of [{ accept: false }, { extensions: true }]) {
    const f = await liveFake(options); const lane = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, testOverride: OVERRIDE });
    try { const r = await lane.live(['never']); assert.equal(r.error.code, 'bad_upgrade'); assert.equal(f.messages.length, 0); } finally { await f.close(); }
  }
  const f = await liveFake({ head: textFrames({ setupComplete: true }), scripts: { setup: textFrames({ setupComplete: true }), turn: events.turn } });
  const lane = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, testOverride: OVERRIDE });
  try { const r = await lane.live(['hello']); assert.equal(r.outcome, 'completed'); assert.equal(r.events[0].kind, 'setupComplete'); } finally { await f.close(); }
});

test('malformed event and oversized declared frame become structured interruption', async () => {
  const malformed = await liveFake({ scripts: { setup: [rawFrame('not-json')], turn: [] } }); const lane = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: malformed.url }, testOverride: OVERRIDE });
  try { const r = await lane.live(['hello']); assert.equal(r.error.code, 'malformed_event'); assert.equal(r.opened, true); assert.equal(r.outcome, 'interrupted'); } finally { await malformed.close(); }
  const large = Buffer.alloc(10); large[0] = 0x81; large[1] = 127; large.writeBigUInt64BE(BigInt(64 * 1024 + 1), 2);
  const huge = await liveFake({ scripts: { setup: [large], turn: [] } }); const lane2 = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: huge.url }, testOverride: OVERRIDE });
  try { const r = await lane2.live(['hello']); assert.equal(r.error.code, 'oversized_frame'); } finally { await huge.close(); }
});

test('HTTP timeout and DNS/private refusals are honest errors, not a stub pass', async () => {
  const f = await inspectorFake(() => {});
  const lab = await startLab({ env: envFor(f), gatewayTestOverride: { ...OVERRIDE, inspectorTimeoutMs: 30 } });
  try {
    const r = await lab.send('POST', '/api/run', { prompt: 'hello' }); assert.equal(r.json.error.code, 'timeout'); assert.equal(r.json.inspection.observed, false); assert.equal((await lab.get('/api/info')).json.source, 'real');
    const obs = await lab.get(`/api/run-observability?runId=${encodeURIComponent(r.json.runId)}`);
    assert.equal(obs.status, 200); assert.equal(obs.json.record.source, 'real'); assert.equal(obs.json.record.runId, r.json.runId);
    assert.equal(obs.json.record.rows.filter((row) => row.origin === 'response').length, 3);
    assert.equal(obs.json.record.rows.filter((row) => row.origin === 'not-logged').length, 3);
    assert.ok(JSON.stringify(obs.json).includes('error: timeout'));
  } finally { await lab.close(); await f.close(); }
  for (const host of ['127.0.0.1', '10.0.0.1', '::1', 'not-an-ip']) assert.equal(isPrivateAddress(host), true);
});

test('DNS results are all checked, literal public addresses allowed only at that boundary', async () => {
  const result = await new Promise((resolve) => makeLookup((_host, _opts, cb) => cb(null, [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]))('gateway.example', {}, (e) => resolve(e)));
  assert.equal(result.code, 'PMA_PRIVATE_ADDRESS');
  assert.equal(isPrivateAddress('::ffff:127.0.0.1'), true); assert.equal(isPrivateAddress('::ffff:7f00:1'), true); assert.equal(isPrivateAddress('64:ff9b:1::1'), true); assert.equal(isPrivateAddress('8.8.8.8'), false);
  const single = await new Promise((resolve) => makeLookup((_h, _o, cb) => cb(null, [{ address: '8.8.8.8', family: 4 }]))('gateway.example', {}, (_e, address, family) => resolve([address, family])));
  assert.deepEqual(single, ['8.8.8.8', 4]);
  const all = await new Promise((resolve) => makeLookup((_h, opts, cb) => { assert.equal(opts.all, true); cb(null, [{ address: '8.8.8.8', family: 4 }, { address: '2001:4860:4860::8888', family: 6 }]); })('gateway.example', { all: true }, (_e, addresses) => resolve(addresses)));
  assert.deepEqual(all, [{ address: '8.8.8.8', family: 4 }, { address: '2001:4860:4860::8888', family: 6 }]);
  for (const url of ['http://public.example/x', 'https://127.0.0.1/x', 'https://gateway.example@attacker.example', 'https://gateway.example/path?x=1']) assert.equal(parseGatewayUrl(url).ok, false, url);
  assert.equal(parseGatewayUrl('https://gateway.example/owner').ok, true);
  const noPath = readLaneSettings({ PMA_LLM_GATEWAY_URL: 'https://gateway.example', PMA_LLM_VIRTUAL_KEY: KEY, PMA_LLM_MODEL: 'm' }); assert.equal(noPath.inspector.available, false); assert.match(noPath.inspector.reason, /No private path is defaulted/);
  const query = readLaneSettings({ PMA_GEMINI_WS_URL: `wss://gateway.example/live?key=not-${KEY}`, PMA_GEMINI_MODEL: 'm', PMA_LLM_VIRTUAL_KEY: KEY });
  assert.equal(query.gemini.available, false); assert.match(query.gemini.reason, /query/); assert.ok(!JSON.stringify(query).includes(KEY));
  const netguard = { hosts: null, allowWhile(fn) { this.hosts = fn; } };
  const { createApp } = await import('../src/app.js');
  createApp({ env: { PMA_GEMINI_WS_URL: 'wss://gateway.example/live', PMA_GEMINI_MODEL: 'm', PMA_LLM_VIRTUAL_KEY: KEY }, netguard, runChecks: () => [] });
  assert.deepEqual(netguard.hosts(), ['gateway.example']);
  const base = createRealLanes({ env: { PMA_LLM_GATEWAY_URL: 'https://gateway.example/base/', PMA_LLM_INSPECTOR_PATH: '/inspect', PMA_LLM_MODEL: 'm', PMA_LLM_VIRTUAL_KEY: KEY } });
  assert.equal(base.status().inspector.via, 'https://gateway.example/base/inspect');
  const { installNetguard } = await import('../src/netguard.js');
  const guard = installNetguard();
  let lab;
  try {
    lab = await startLab({ env: { PMA_LLM_GATEWAY_URL: 'https://gateway.example/base/', PMA_LLM_INSPECTOR_PATH: '/inspect', PMA_LLM_MODEL: 'm', PMA_LLM_VIRTUAL_KEY: KEY }, netguard: guard });
    assert.equal(guard.wouldAllow('gateway.example'), true); assert.equal(guard.wouldAllow('unrelated.example'), false);
    const switched = await lab.send('POST', '/api/mode', { source: 'mock' });
    assert.equal(switched.status, 200); assert.equal(guard.wouldAllow('gateway.example'), false);
  } finally { await lab?.close(); guard.restore(); }
});

test('malformed findings and oversized or incomplete HTTP bodies are never treated as a clean pass', async () => {
  for (const [name, respond, code] of [
    ['bad JSON', ({ res }) => { res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end('not-json'); }, 'malformed_response'],
    ['bad findings', ({ res }) => { res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end(JSON.stringify({ verdict: 'allow', findings: [{ category: 'ok', message: 42 }] })); }, 'malformed_findings'],
    ['large body', ({ res }) => { res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end(JSON.stringify({ findings: [], padding: 'x'.repeat(REAL_LIMITS.maxResponseBytes) })); }, 'response_too_large'],
    ['incomplete body', ({ res }) => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': 1000 }); res.write('{"findings":'); setTimeout(() => res.socket.destroy(), 10); }, 'incomplete_response'],
  ]) {
    const f = await inspectorFake(respond); const lane = createRealLanes({ env: envFor(f), testOverride: OVERRIDE });
    try { const r = await lane.inspect('hello'); assert.equal(r.error.code, code, name); assert.equal(r.findings.length, 0); assert.equal(r.inspection.observed, false, name); assert.ok(!JSON.stringify(r).includes(KEY)); } finally { await f.close(); }
  }
  const scrub = scrubFactory(KEY);
  assert.deepEqual(findingsFrom({ findings: [{ category: `prefix-${KEY}`, message: `suffix-${KEY}` }] }, scrub), { supplied: true, malformed: null, findings: [{ category: 'prefix-[key removed]', message: 'suffix-[key removed]' }] });
});

test('inspector requests and Gemini sessions are bounded to one at a time', async () => {
  let release; let received; const waiting = new Promise((r) => { received = r; });
  const server = http.createServer(async (req, res) => { req.resume(); req.on('end', async () => { received(); await new Promise((r) => { release = r; }); res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end('{"findings":[]}'); }); });
  const url = await listen(server); const lane = createRealLanes({ env: envFor({ url }), testOverride: OVERRIDE });
  try { const first = lane.inspect('first'); await waiting; const second = await lane.inspect('second'); assert.equal(second.httpStatus, 429); assert.equal(second.source, 'real'); assert.equal(second.lane, 'inspector'); assert.deepEqual(second.headers, []); assert.deepEqual(second.findings, []); assert.equal(second.inspection.observed, false); release(); assert.equal((await first).status, 200); } finally { release?.(); await close(server); }
  const live = await liveFake({ scripts: { setup: events.setup } }); const lane2 = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: live.url }, testOverride: { ...OVERRIDE, liveTimeoutMs: 100 } });
  try { const first = lane2.live(['wait']); await new Promise((r) => setTimeout(r, 10)); const second = await lane2.live(['other']); assert.equal(second.httpStatus, 429); assert.equal(second.source, 'real'); assert.equal(second.lane, 'gemini'); assert.deepEqual(second.events, []); assert.deepEqual(second.turns, []); assert.equal(second.upgraded, false); assert.equal((await first).error.code, 'timeout'); } finally { await live.close(); }
});

test('WebSocket framing enforces masking, minimal lengths, bounded fragments and payload-boundary acceptance', async () => {
  const masked = rawFrame('{}'); masked[1] |= 0x80; const mask = Buffer.alloc(4);
  assert.throws(() => decodeFrames(Buffer.concat([masked.subarray(0, 2), mask, masked.subarray(2)])), (e) => e.code === 'bad_frame');
  const notMinimal = rawFrame('{}'); notMinimal[1] = 126;
  assert.throws(() => decodeFrames(Buffer.concat([notMinimal.subarray(0, 2), Buffer.from([0, 2]), notMinimal.subarray(2)])), (e) => e.code === 'bad_frame');
  const limit = Buffer.alloc(REAL_LIMITS.maxLiveEventBytes - 8); limit.fill(0x20); limit.write('{"x":"'); limit.write('"}', limit.length - 2);
  const splitAt = 4 + limit.length - 1; const split = rawFrame(limit); // RFC 6455 extended payload length: four header bytes before this body.
  const partial = decodeFrames(split.subarray(0, splitAt)); assert.equal(partial.frames.length, 0); assert.ok(partial.rest.length <= REAL_LIMITS.maxLiveEventBytes + 14);
  assert.equal(JSON.parse(decodeFrames(split).frames[0].payload.toString()).x.length, limit.length - 8);
  const empty = Buffer.alloc(2 * (REAL_LIMITS.maxLiveFrames + 1)); for (let i = 0; i < empty.length; i += 2) empty[i] = i < empty.length - 2 ? 0 : 0x80;
  assert.equal(decodeFrames(empty).frames.length, REAL_LIMITS.maxLiveFrames + 1);
});

test('integrated receive rejects a fragmented message beyond the fragment cap', async () => {
  const frames = Array.from({ length: REAL_LIMITS.maxLiveFrames }, () => rawFrame('', { fin: false, opcode: 0 }));
  const f = await liveFake({ scripts: { setup: [rawFrame('', { fin: false }), ...frames, rawFrame('{}', { opcode: 0 })] } });
  const ws = await openWebSocket({ settings: f.settings, loopback: true, signal: AbortSignal.timeout(1000) });
  try { ws.send({ setup: { model: 'm' } }); await assert.rejects(ws.next(), (e) => e.code === 'frame_cap'); } finally { ws.close(); await f.close(); }
});

test('a ping receives a masked pong before an otherwise empty session closes', async () => {
  const f = await liveFake({ scripts: { setup: rawFrame('ping', { opcode: 9 }) } });
  const ws = await openWebSocket({ settings: f.settings, loopback: true, signal: AbortSignal.timeout(1000) });
  try {
    ws.send({ setup: { model: 'm' } }); await new Promise((resolve) => setTimeout(resolve, 30)); ws.close(); await assert.rejects(ws.next(), (e) => e.code === 'closed');
    assert.equal(f.messages.length, 1); assert.equal(f.pongs.length, 1); assert.equal(f.pongs[0].masked, true); assert.equal(f.pongs[0].payload.toString(), 'ping');
  } finally { await f.close(); }
});

test('control count and malformed frames violate the wire contract', async () => {
  for (const [name, frame, code] of [
    ['rsv', Buffer.from([0xc1, 0x02, ...Buffer.from('{}')]), 'bad_frame'],
    ['binary', rawFrame('{}', { opcode: 2 }), 'bad_frame'],
    ['fragmented ping', rawFrame('', { fin: false, opcode: 9 }), 'bad_frame'],
    ['oversized pong', rawFrame('x'.repeat(126), { opcode: 10 }), 'bad_frame'],
    ['orphan continuation', rawFrame('{}', { opcode: 0 }), 'bad_frame'],
    ['invalid close code', rawFrame(Buffer.from([4, 5]), { opcode: 8 }), 'bad_close'],
    ['invalid close utf8', rawFrame(Buffer.from([3, 232, 255]), { opcode: 8 }), 'bad_close'],
  ]) {
    const f = await liveFake({ scripts: { setup: frame } });
    const ws = await openWebSocket({ settings: f.settings, loopback: true, signal: AbortSignal.timeout(1000) });
    try { ws.send({ setup: { model: 'm' } }); await assert.rejects(ws.next(), (e) => e.code === code, name); } finally { ws.close(); await f.close(); }
  }
  const f = await liveFake({ scripts: { setup: Array.from({ length: REAL_LIMITS.maxLiveControls + 1 }, () => rawFrame('', { opcode: 10 })) } });
  const ws = await openWebSocket({ settings: f.settings, loopback: true, signal: AbortSignal.timeout(1000) });
  try { ws.send({ setup: { model: 'm' } }); await assert.rejects(ws.next(), (e) => e.code === 'control_cap'); } finally { ws.close(); await f.close(); }
});

test('a recorded non-2xx Inspector failure returns its genuine lane result and retained evidence', async () => {
  let release; let started; const occupied = new Promise((resolve) => { release = resolve; }); const received = new Promise((resolve) => { started = resolve; });
  const f = await inspectorFake(async ({ res }) => { started(); await occupied; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"findings":[]}'); });
  const gateway = createRealLanes({ env: envFor(f), testOverride: OVERRIDE });
  const pending = gateway.inspect('holds the real lane busy'); await received;
  const status = gateway.status; gateway.status = () => ({ ...status(), inspector: { ...status().inspector, busy: false } }); // target the lane's internal fallback, not the app's usual pre-check
  const lab = await startLab({ gateway });
  try {
    const r = await lab.send('POST', '/api/run', { prompt: 'bounded' });
    assert.equal(r.status, 429); assert.equal(r.json.error, 'busy'); assert.equal(r.json.source, 'real'); assert.equal(r.json.lane, 'inspector'); assert.equal(r.json.status, null); assert.equal(r.json.inspection.observed, false); assert.deepEqual(r.json.headers, []); assert.deepEqual(r.json.findings, []);
    const obs = await lab.get(`/api/run-observability?runId=${encodeURIComponent(r.json.runId)}`);
    assert.equal(obs.status, 200, obs.text); assert.equal(obs.json.record.runId, r.json.runId); assert.equal(obs.json.record.source, 'real'); assert.ok(!r.text.includes(KEY));
    release(); await pending;
  } finally { release(); await pending; await lab.close(); await f.close(); }
});

test('a pre-workspace busy refusal retains no evidence slot', async () => {
  let release; const completed = new Promise((resolve) => { release = resolve; });
  const server = http.createServer(async (req, res) => { req.resume(); await completed; res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end('{"findings":[]}'); });
  const url = await listen(server); const lab = await startLab({ env: { PMA_LLM_GATEWAY_URL: url, PMA_LLM_INSPECTOR_PATH: '/inspect', PMA_LLM_MODEL: 'm', PMA_LLM_VIRTUAL_KEY: KEY }, gatewayTestOverride: OVERRIDE });
  try {
    const first = lab.send('POST', '/api/run', { prompt: 'first' });
    const second = await lab.send('POST', '/api/run', { prompt: 'second' });
    assert.equal(second.status, 429); assert.equal(second.json.error, 'busy'); assert.equal(second.json.runId, undefined);
    assert.equal((await lab.get('/api/run-observability')).json.record, null);
    release(); assert.equal((await first).status, 200);
  } finally { release(); await lab.close(); await close(server); }
});

test('a closed upgraded WebSocket rejects sends and wakes a pending receive', async () => {
  for (const how of ['local', 'remote']) {
    const f = await liveFake({ scripts: how === 'remote' ? { setup: [...events.setup, rawFrame(Buffer.from([3, 232]), { opcode: 8 })] } : {} });
    const signal = AbortSignal.timeout(1000); const ws = await openWebSocket({ settings: f.settings, loopback: true, signal });
    try {
      if (how === 'local') { const pending = ws.next(); ws.close(); await assert.rejects(pending, (e) => e.code === 'closed'); } else { ws.send({ setup: { model: 'm' } }); assert.deepEqual(await ws.next(), { setupComplete: true }); await assert.rejects(ws.next(), (e) => e.code === 'closed'); }
      assert.throws(() => ws.send({ prohibited: true }), (e) => e instanceof LiveWireError && e.code === 'socket_closed');
      await assert.rejects(ws.next(), (e) => e.code === 'closed');
    } finally { ws.close(); await f.close(); }
  }
});

test('event, aggregate response and whole-session time caps stop the Real session without Mock evidence', async () => {
  const many = Array.from({ length: REAL_LIMITS.maxLiveEvents }, () => rawFrame('{"serverContent":{"modelTurn":{"parts":[]}}}'));
  const eventCap = await liveFake({ scripts: { setup: [...events.setup, ...many] } });
  const lane = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: eventCap.url }, testOverride: OVERRIDE });
  try { const r = await lane.live(['hello']); assert.equal(r.error.code, 'event_cap'); assert.equal(r.events.length, REAL_LIMITS.maxLiveEvents); assert.equal(r.outcome, 'interrupted'); } finally { await eventCap.close(); }
  const part = 'x'.repeat(REAL_LIMITS.maxLiveTextChars / 2 + 1); const partEvent = { serverContent: { modelTurn: { parts: [{ text: part }] } } }; const responseCap = await liveFake({ scripts: { setup: events.setup, turn: [...textFrames(partEvent), ...textFrames(partEvent)] } });
  const lane2 = createRealLanes({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: responseCap.url }, testOverride: OVERRIDE });
  try { const r = await lane2.live(['hello']); assert.equal(r.error.code, 'response_cap'); assert.equal(r.turns.length, 0); } finally { await responseCap.close(); }
});

test('changing mode during a Real request rejects its late result and keeps old observability out of the new mode', async () => {
  let respond; let received; const waiting = new Promise((r) => { received = r; });
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { respond = () => { res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end('{"findings":[]}'); }; received(); }); });
  const url = await listen(server); const lab = await startLab({ env: envFor({ url }), gatewayTestOverride: OVERRIDE });
  try {
    const pending = lab.send('POST', '/api/run', { prompt: 'first' }); await waiting;
    assert.equal((await lab.send('POST', '/api/mode', { source: 'mock' })).status, 200); const finish = respond; respond = null; finish();
    const late = await pending; assert.equal(late.status, 409); assert.equal(late.json.error, 'mode_changed');
    assert.equal((await lab.get('/api/run-observability')).json.record, null); assert.equal((await lab.get('/api/log')).json.runs.length, 0);
    assert.equal((await lab.get('/api/run-observability?runId=run-m0-default-g1-1')).status, 404);
    const next = await lab.send('POST', '/api/run', { prompt: 'new' });
    // Sequence allocation is an implementation detail: the cleared pre-switch id must never be revived.
    assert.notEqual(next.json.runId, 'run-m0-default-g1-1');
    assert.equal(next.json.source, undefined);
    assert.equal((await lab.get('/api/run-observability')).json.record.source, 'mock');
  } finally { respond?.(); await lab.close(); await close(server); }
});

test('Reset rejects a late Real response without recreating evidence or cancelling another workspace', async () => {
  let respond; let received; const waiting = new Promise((r) => { received = r; });
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { respond = () => { res.writeHead(200, { 'content-type': 'application/json', 'x-verdict': 'allow' }); res.end('{"findings":[]}'); }; received(); }); });
  const url = await listen(server); const lab = await startLab({ env: envFor({ url }), gatewayTestOverride: OVERRIDE });
  const workspace = { 'x-workspace': 'workspace-a' }; const other = { 'x-workspace': 'workspace-b' };
  try {
    assert.equal((await lab.send('POST', '/api/scenario/clean-prompt-passes', {}, other)).status, 200);
    assert.equal((await lab.get('/api/run-observability', other)).json.record.source, 'mock');
    const pending = lab.send('POST', '/api/run', { prompt: 'old' }, workspace); await waiting;
    assert.equal((await lab.send('POST', '/api/reset', {}, workspace)).status, 200);
    assert.equal((await lab.get('/api/run-observability', workspace)).json.record, null);
    const finish = respond; respond = null; finish();
    const late = await pending; assert.equal(late.status, 409); assert.equal(late.json.error, 'workspace_reset');
    assert.equal((await lab.get('/api/run-observability', workspace)).json.record, null);
    assert.equal((await lab.get('/api/log', workspace)).json.runs.length, 0);
    assert.equal((await lab.get('/api/run-observability', other)).json.record.source, 'mock');
  } finally { respond?.(); await lab.close(); await close(server); }
});

test('Reset cannot revive an old run identity', async () => {
  const lab = await startLab();
  try {
    const first = await lab.send('POST', '/api/scenario/clean-prompt-passes', {});
    await lab.send('POST', '/api/reset', {});
    const next = await lab.send('POST', '/api/scenario/clean-prompt-passes', {});
    assert.notEqual(next.json.runId, first.json.runId);
    assert.equal((await lab.get(`/api/run-observability?runId=${first.json.runId}`)).status, 404);
    assert.equal((await lab.get(`/api/run-observability?runId=${next.json.runId}`)).status, 200);
  } finally { await lab.close(); }
});

test('Reset rejects a late Gemini session and records no pre-Reset evidence', async () => {
  let setupSeen; const waiting = new Promise((resolve) => { setupSeen = resolve; });
  const f = await liveFake({ onSetup: setupSeen, scripts: { setup: [] } });
  const lab = await startLab({ env: { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: 'm', PMA_GEMINI_WS_URL: f.url }, gatewayTestOverride: { ...OVERRIDE, liveTimeoutMs: 1000 } });
  const workspace = { 'x-workspace': 'live-reset' };
  try {
    const pending = lab.send('POST', '/api/gemini-live', { turns: [] }, workspace); await waiting;
    await lab.send('POST', '/api/reset', {}, workspace);
    for (const socket of f.sockets) for (const frame of events.setup) socket.write(frame);
    const late = await pending; assert.equal(late.status, 409); assert.equal(late.json.error, 'workspace_reset');
    assert.equal(late.json.stale, true); assert.equal(late.json.runId, null);
    assert.equal((await lab.get('/api/run-observability', workspace)).json.record, null);
  } finally { for (const socket of f.sockets) socket.destroy(); await lab.close(); await f.close(); }
});

test('a decoded Gemini event is delivered before a close received in the same TCP write', async () => {
  const f = await liveFake({ scripts: { setup: (socket) => { socket.write(Buffer.concat([...textFrames({ setupComplete: true }), rawFrame(Buffer.from([3, 232]), { opcode: 8 })])); return []; } } });
  try {
    const ws = await openWebSocket({ settings: f.settings, loopback: true, signal: AbortSignal.timeout(1000) });
    ws.send({ setup: { model: 'm' } });
    // Let the server-sent event and close reach the client before the first read: this is a queued-event contract, not a waiter race.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(await ws.next(), { setupComplete: true });
    await assert.rejects(ws.next(), (e) => e.code === 'closed');
  } finally { await f.close(); }
});
