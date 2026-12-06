// Local Real transport: one explicit HTTPS/WSS origin per independently configured lane. No cross-repo imports.
// The only loopback escape is an injected test argument; no environment setting enables it.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { isLoopbackHost } from './safety.js';

export const INSPECTOR_PROTOCOL = 'pma-inspector-json/1';
export const INSPECTOR_PATH_NAME = 'PMA_LLM_INSPECTOR_PATH';
export const LIVE_PROTOCOL = 'gemini-live-json-v1';
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,99}$/;
export const REAL_LIMITS = Object.freeze({
  maxPromptChars: 2000, inspectorTimeoutMs: 20_000, liveTimeoutMs: 20_000,
  maxResponseBytes: 256 * 1024, maxLiveEvents: 200, maxLiveEventBytes: 64 * 1024,
  maxLiveTextChars: 64 * 1024, maxLiveFrames: 400, maxLiveControls: 200,
  maxTurns: 10, maxTurnChars: 2000, concurrentSessions: 1,
});
const PRIVATE = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 96], ['::1', 128], ['2002::', 16], ['2001::', 32], ['fec0::', 10], ['100::', 64], ['64:ff9b:1::', 48], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]]) PRIVATE.addSubnet(a, p, 'ipv6');

export function isPrivateAddress(address) {
  const a = String(address).replace(/^\[|\]$/g, ''); const kind = net.isIP(a); if (!kind) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  return mapped ? PRIVATE.check(mapped[1], 'ipv4') : PRIVATE.check(a, kind === 4 ? 'ipv4' : 'ipv6');
}

// URL values are owner configuration, not visitor input. Reasons never echo them (a bad URL could contain a password).
export function parseGatewayUrl(raw, { webSocket = false, allowLoopback = false } = {}) {
  const s = String(raw ?? '').trim();
  const no = (reason) => ({ ok: false, reason });
  if (!s) return no('is empty');
  if (s.length > 300 || /[\s\u0000-\u001f\u007f]/.test(s)) return no('has a space, control character, or over 300 characters');
  let u; try { u = new URL(s); } catch { return no('is not a URL'); }
  const intended = webSocket ? 'wss:' : 'https:';
  const testScheme = allowLoopback && isLoopbackHost(u.hostname) && u.protocol === (webSocket ? 'ws:' : 'http:');
  if (u.protocol !== intended && !testScheme) return no(`must be ${intended}`);
  if (u.username || u.password) return no('must not include user information');
  if (u.hash || u.search) return no('must not include a query or fragment');
  if (u.port === '0') return no('must not use port 0');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.endsWith('.')) return no('host must not end with a dot');
  if (!testScheme && (net.isIP(host) ? isPrivateAddress(host) : (host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.')))) return no('must name a public host, not a private, loopback or local address');
  return { ok: true, url: u, origin: u.origin, host, pathname: u.pathname.replace(/\/+$/, ''), loopbackTest: testScheme };
}

export function safeWirePath(raw) {
  const p = String(raw ?? '').trim();
  if (!p.startsWith('/') || p.startsWith('//') || p.length > 300 || /[?#\s\\\u0000-\u001f\u007f]/.test(p)) return null;
  try { const u = new URL(p, 'https://gateway.example'); return u.origin === 'https://gateway.example' && u.pathname === p ? p : null; } catch { return null; }
}

export function makeLookup(lookup = (...args) => dns.lookup(...args)) {
  return (hostname, opts, cb) => {
    try {
      const wanted = { ...opts, all: true };
      const respondAll = opts.all === true || opts.all === 1;
      lookup(hostname, wanted, (err, addresses) => {
        if (err) return cb(err);
        const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: net.isIP(addresses) }];
        if (!list.length || list.some((a) => isPrivateAddress(a?.address))) { const e = new Error('private address'); e.code = 'PMA_PRIVATE_ADDRESS'; return cb(e); }
        if (respondAll) return cb(null, list.map(({ address, family }) => ({ address, family })));
        return cb(null, list[0].address, list[0].family);
      });
    } catch (e) { cb(e); }
  };
}

export function readLaneSettings(env = {}, { allowLoopback = false } = {}) {
  const key = String(env.PMA_LLM_VIRTUAL_KEY ?? '').trim();
  const gatewayRaw = String(env.PMA_LLM_GATEWAY_URL ?? '').trim();
  const liveRaw = String(env.PMA_GEMINI_WS_URL ?? '').trim();
  const model = String(env.PMA_LLM_MODEL ?? '').trim();
  const liveModel = String(env.PMA_GEMINI_MODEL ?? '').trim();
  const how = 'Set it in this lab\'s own .env beside docker-compose.yml, then recreate the container.';
  const inspector = { available: false, reason: null, origin: null, host: null, url: null, model: null, path: null, protocol: INSPECTOR_PROTOCOL, secret: null };
  const gemini = { available: false, reason: null, origin: null, host: null, url: null, model: null, protocol: LIVE_PROTOCOL, secret: null };
  if (!gatewayRaw && !key) inspector.reason = `Inspector Real needs PMA_LLM_GATEWAY_URL, PMA_LLM_VIRTUAL_KEY, PMA_LLM_MODEL and PMA_LLM_INSPECTOR_PATH. ${how}`;
  else if (!gatewayRaw) inspector.reason = 'PMA_LLM_VIRTUAL_KEY is set but PMA_LLM_GATEWAY_URL is not.';
  else if (!key) inspector.reason = 'PMA_LLM_GATEWAY_URL is set but PMA_LLM_VIRTUAL_KEY is not.';
  else if (!MODEL_NAME.test(model)) inspector.reason = 'PMA_LLM_MODEL must be a model name of letters, digits, dots, colon, slash, underscore or hyphen (at most 100 characters).';
  else {
    const u = parseGatewayUrl(gatewayRaw, { allowLoopback });
    const path = safeWirePath(env.PMA_LLM_INSPECTOR_PATH);
    if (!u.ok) inspector.reason = `PMA_LLM_GATEWAY_URL ${u.reason}.`;
    else if (!path) inspector.reason = `${INSPECTOR_PATH_NAME} is required: an absolute gateway wire path, with no query, fragment or credentials. No private path is defaulted.`;
    else if (u.loopbackTest && !path) inspector.reason = 'A loopback AI Guard provider fake requires an explicit path.';
    else Object.assign(inspector, { available: true, origin: u.origin, host: u.host, loopbackTest: u.loopbackTest, model, path, url: `${u.origin}${u.pathname}${path}`, secret: key });
  }
  if (!liveRaw && !key) gemini.reason = `Gemini Real needs PMA_GEMINI_WS_URL (a full wss URL with its path), PMA_GEMINI_MODEL and PMA_LLM_VIRTUAL_KEY. ${how}`;
  else if (!liveRaw) gemini.reason = 'PMA_GEMINI_WS_URL is not set: Gemini Real needs an explicit full wss URL and path.';
  else if (!key) gemini.reason = 'PMA_LLM_VIRTUAL_KEY is needed for the Gemini WebSocket upgrade.';
  else if (!MODEL_NAME.test(liveModel)) gemini.reason = 'PMA_GEMINI_MODEL must be a model name of letters, digits, dots, colon, slash, underscore or hyphen (at most 100 characters).';
  else {
    const u = parseGatewayUrl(liveRaw, { webSocket: true, allowLoopback });
    if (!u.ok) gemini.reason = `PMA_GEMINI_WS_URL ${u.reason}.`;
    else Object.assign(gemini, { available: true, origin: u.origin, host: u.host, loopbackTest: u.loopbackTest, url: u.url.href, model: liveModel, secret: key });
  }
  if (key && !/^[\x21-\x7e]+$/.test(key)) {
    inspector.available = false; inspector.reason = 'PMA_LLM_VIRTUAL_KEY has a space, line break or character that cannot go in a header.';
    gemini.available = false; gemini.reason = inspector.reason;
  }
  return { inspector, gemini };
}

export function sameOrigin(url, origin, { webSocket = false, loopback = false } = {}) {
  const schemes = webSocket ? new Set(['wss:', ...(loopback ? ['ws:'] : [])]) : new Set(['https:', ...(loopback ? ['http:'] : [])]);
  return schemes.has(url.protocol) && url.origin === origin && !url.username && !url.password;
}

export const scrubFactory = (...secrets) => (value, max = 2000) => {
  // Mask the complete value before any bound is applied: truncation must never expose a credential prefix.
  let s = String(value ?? '');
  for (const secret of secrets.filter(Boolean)) s = s.split(secret).join('[key removed]');
  s = s.slice(0, max).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '?');
  return s;
};

export const allowedInspectorHeader = (name) => {
  const n = String(name).toLowerCase();
  return /model-armor|inspector|inspection|verdict/.test(n) || ['x-request-id', 'request-id', 'x-correlation-id'].includes(n);
};
export const RELEVANT_HEADERS = 'Headers whose names include model-armor, inspector, inspection or verdict, and request/correlation ids. Everything else is omitted.';

export const boundedJson = (value, scrub, depth = 0, width = { n: 0 }) => {
  if (depth > 6 || width.n++ > 200) return '[bounded]';
  if (typeof value === 'string') return scrub(value, 4000);
  if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((x) => boundedJson(x, scrub, depth + 1, width));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 50).filter(([k]) => !/secret|password|credential|authorization|cookie|api[-_]?key/i.test(k)).map(([k, v]) => [scrub(k, 100), boundedJson(v, scrub, depth + 1, width)]));
  return null;
};

// One bounded HTTPS JSON call for an owner-configured Real protocol. Returns observed wire data only; the caller validates its schema.
export function requestJson({ settings, body, loopback = false, lookup, timeoutMs = REAL_LIMITS.inspectorTimeoutMs, onChunk = () => {} }) {
  const scrub = scrubFactory(settings.secret); const text = JSON.stringify(body);
  return new Promise((resolve) => {
    let target; try { target = new URL(settings.url); } catch { return resolve({ error: { code: 'blocked_origin', message: 'The configured agent URL is not valid.' } }); }
    if (!sameOrigin(target, settings.url ? new URL(settings.url).origin : '', { loopback })) return resolve({ error: { code: 'blocked_origin', message: 'Only the configured agent origin can be reached.' } });
    const req = (target.protocol === 'http:' ? http : https).request(target, {
      method: 'POST', agent: false, signal: AbortSignal.timeout(timeoutMs), ...(loopback ? {} : { lookup: makeLookup(lookup) }),
      headers: { authorization: `Bearer ${settings.secret}`, 'content-type': 'application/json', accept: 'application/json', 'content-length': Buffer.byteLength(text), connection: 'close', 'user-agent': 'privilege-model-armor-lab' },
    });
    let settled = false; let answered = false; const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    req.on('response', (res) => {
      answered = true;
      const chunks = []; let size = 0; let finished = false;
      res.on('data', (chunk) => { size += chunk.length; if (size <= REAL_LIMITS.maxResponseBytes) { chunks.push(chunk); onChunk(chunk); } else res.destroy(); });
      const finish = () => {
        if (finished) return; finished = true;
        if (!res.readableEnded) return done({ status: res.statusCode, error: { code: 'incomplete_response', message: 'The agent HTTP response closed before its body was complete.' } });
        if (size > REAL_LIMITS.maxResponseBytes) return done({ status: res.statusCode, error: { code: 'response_too_large', message: 'The agent response exceeded its size cap.' } });
        if (res.statusCode >= 300 && res.statusCode < 400) return done({ status: res.statusCode, error: { code: 'redirect_not_followed', message: 'The agent route returned a redirect; no destination was followed.' } });
        let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return done({ status: res.statusCode, error: { code: 'malformed_response', message: 'The agent route did not return valid JSON.' } }); }
        done({ status: res.statusCode, body: boundedJson(body, scrub) });
      };
      res.once('end', finish); res.once('close', finish);
      res.once('error', (e) => done({ status: res.statusCode, error: { code: 'incomplete_response', message: `The agent HTTP response failed (${scrub(e?.code || 'NETWORK', 50)}).` } }));
    });
    req.on('error', (e) => done({ status: null, error: { code: e.name === 'AbortError' || e.name === 'TimeoutError' || e.code === 'ABORT_ERR' ? 'timeout' : e.code === 'PMA_PRIVATE_ADDRESS' ? 'private_address' : answered ? 'incomplete_response' : 'unreachable', message: e.name === 'AbortError' || e.name === 'TimeoutError' || e.code === 'ABORT_ERR' ? `The agent route did not answer within ${timeoutMs} ms.` : e.code === 'PMA_PRIVATE_ADDRESS' ? 'The agent host resolved to a private address.' : `The agent route did not answer (${scrub(e.code || e.name || 'NETWORK', 50)}).` } }));
    req.end(text);
  });
}

export function findingsFrom(body, scrub) {
  if (!body || typeof body !== 'object' || !Object.hasOwn(body, 'findings')) return { supplied: false, findings: [], malformed: null };
  if (!Array.isArray(body.findings) || body.findings.length > 50) return { supplied: true, findings: [], malformed: 'The response findings must be an array of at most 50 findings.' };
  const out = [];
  for (const f of body.findings) {
    if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.category !== 'string' || !f.category.trim() || typeof f.message !== 'string') return { supplied: true, findings: [], malformed: 'A finding must be an object with non-empty category and message strings.' };
    out.push({ category: scrub(f.category, 100), message: scrub(f.message, 300), ...(typeof f.action === 'string' ? { action: scrub(f.action, 60) } : {}) });
  }
  return { supplied: true, findings: out, malformed: null };
}

export function observedVerdict(headers, body) {
  const header = headers.find((h) => /verdict|decision/i.test(h.name) && /^(allow|allowed|pass|clear|block|blocked|deny|denied)$/i.test(h.value.trim()));
  const raw = header?.value ?? (body && typeof body.verdict === 'string' ? body.verdict : null);
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (['allow', 'allowed', 'pass', 'clear'].includes(s)) return { value: raw, outcome: 'allowed' };
  if (['block', 'blocked', 'deny', 'denied'].includes(s)) return { value: raw, outcome: 'refused' };
  return null;
}

export function requestInspector({ settings, prompt, loopback = false, lookup, timeoutMs = REAL_LIMITS.inspectorTimeoutMs }) {
  const scrub = scrubFactory(settings.secret);
  const body = JSON.stringify({ protocol: INSPECTOR_PROTOCOL, model: settings.model, prompt });
  return new Promise((resolve) => {
    const target = new URL(settings.url);
    if (!sameOrigin(target, settings.origin, { loopback })) return resolve({ error: { code: 'blocked_origin', message: 'Only the configured AI Guard provider origin can be reached.' } });
    const mod = target.protocol === 'http:' ? http : https;
    const signal = AbortSignal.timeout(timeoutMs);
    let settled = false; let answered = false;
    const done = (result) => { if (settled) return; settled = true; resolve({ protocol: INSPECTOR_PROTOCOL, model: settings.model, status: null, headers: [], latencyMs: null, ...result }); };
    const req = mod.request(target, {
      method: 'POST', agent: false, signal, ...(loopback ? {} : { lookup: makeLookup(lookup) }),
      headers: { authorization: `Bearer ${settings.secret}`, 'content-type': 'application/json', accept: 'application/json', 'content-length': Buffer.byteLength(body), connection: 'close', 'user-agent': 'privilege-model-armor-lab' },
    }, (res) => {
      answered = true;
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size <= REAL_LIMITS.maxResponseBytes) chunks.push(c); else res.destroy(); });
      const finish = () => {
        const headers = Object.entries(res.headers).filter(([k]) => allowedInspectorHeader(k)).slice(0, 16).map(([name, v]) => ({ name: scrub(name, 100), value: scrub(Array.isArray(v) ? v.join(', ') : v, 300) }));
        const base = { status: res.statusCode, headers };
        if (size > REAL_LIMITS.maxResponseBytes) { res.destroy(); return done({ ...base, error: { code: 'response_too_large', message: `The AI Guard provider response exceeded ${REAL_LIMITS.maxResponseBytes} bytes and was not parsed.` } }); }
        if (!res.readableEnded) return done({ ...base, error: { code: 'incomplete_response', message: 'The AI Guard provider HTTP response closed before its body was complete.' } });
        let parsed = null; let malformedJson = false;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { malformedJson = true; }
        const findings = findingsFrom(parsed, scrub);
        done({ ...base, response: parsed ? boundedJson(parsed, scrub) : null, findings: findings.findings, findingsSupplied: findings.supplied, findingsError: findings.malformed, verdict: malformedJson ? null : observedVerdict(headers, parsed), ...(malformedJson ? { error: { code: 'malformed_response', message: 'The AI Guard provider HTTP response was not valid JSON; no verdict or finding was accepted.' } } : findings.malformed ? { error: { code: 'malformed_findings', message: findings.malformed } } : {}) });
      };
      res.once('end', finish); res.once('close', finish); res.once('error', (e) => done({ status: res.statusCode, headers: [], error: { code: 'incomplete_response', message: `The AI Guard provider HTTP response failed (${scrub(e?.code || 'NETWORK', 40)}).` } }));
    });
    req.on('error', (e) => done({ error: { code: signal.aborted || e.code === 'ABORT_ERR' ? 'timeout' : e.code === 'PMA_PRIVATE_ADDRESS' ? 'private_address' : answered ? 'incomplete_response' : 'unreachable', message: signal.aborted || e.code === 'ABORT_ERR' ? `The gateway did not answer within ${timeoutMs} ms.` : e.code === 'PMA_PRIVATE_ADDRESS' ? 'The gateway name resolved to a private or loopback address.' : answered ? 'The AI Guard provider HTTP response closed before its body was complete.' : `The gateway could not be reached (${scrub(e.code || 'NETWORK', 40)}).` } }));
    req.end(body);

  });
}
