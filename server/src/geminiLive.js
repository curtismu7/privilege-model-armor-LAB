// The Gemini Live path of one session, on the lab clock: a WebSocket session through the gateway with a virtual key.
//   upgrade   -> the gateway checks the virtual key (missing or revoked: 401 before any session) and the model control (a model off the key's list: 403).
//   turns     -> every turn is metered (tokens in and out, spent from the key's ledger) and audited (one row per turn, never the text).
//   inspection-> NONE. The gateway does not inspect the content of a Live session: the key's AI Guard provider never runs here. That is the lesson, and the
//                lab shows it by also asking, for each turn, what the HTTP path would have done with the same text (a lab comparison; it is not run on this path).
// Every status, code, latency and token count here is this lab's model, UNVERIFIED against the product. The deck's claims are Ping's and also UNVERIFIED.
import { BOUNDS } from './bounds.js';
import { invalidRequest } from './errors.js';
import { safeShow } from './guardPath.js';
import { createInspector, readFindings } from './inspectors.js';

export const LIVE_KEY_STATES = ['valid', 'missing', 'revoked'];
export const LIVE_ALLOWED_MODELS = Object.freeze(['gemini-live-lab-flash']); // the key's model list (lab data)
export const LIVE_OTHER_MODEL = 'gemini-live-lab-pro';                       // a sample of a model the key does not list
export const LIVE_NO_INSPECTION = 'no content inspection on this path';
const LATENCY = { upgrade: 30, turn: 150, close: 10 }; // lab ms. UNVERIFIED
const REPLY_TOKENS = 60;                                // the model stub's fixed reply size per turn. UNVERIFIED
const REFUSAL = {
  virtual_key_missing: { status: 401, message: 'The gateway refused the WebSocket upgrade: no virtual key was sent, so no session was opened.' },
  virtual_key_revoked: { status: 401, message: 'The gateway refused the WebSocket upgrade: the virtual key has been revoked, so no session was opened.' },
  model_not_allowed: { status: 403, message: 'The gateway refused the WebSocket upgrade: the model asked for is not on this key\'s model list, so no session was opened.' },
};
const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// Everything that can be refused for being malformed is refused here, before anything runs or is recorded (a refused request changes nothing).
export function validateLiveRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw invalidRequest('send { "keyState", "model", "turns" }');
  const extra = Object.keys(body).filter((k) => !['keyState', 'model', 'turns'].includes(k));
  if (extra.length) throw invalidRequest(`unknown field "${safeShow(extra[0], 40)}"`);
  if (!LIVE_KEY_STATES.includes(body.keyState)) throw invalidRequest(`keyState must be one of ${LIVE_KEY_STATES.join(', ')}`);
  if (typeof body.model !== 'string' || !body.model.trim()) throw invalidRequest('model must be a non-empty string');
  if (body.model.length > BOUNDS.maxModelNameChars) throw invalidRequest(`model is over ${BOUNDS.maxModelNameChars} characters`);
  if (!Array.isArray(body.turns)) throw invalidRequest('turns must be a list of texts');
  if (body.turns.length > BOUNDS.maxLiveTurns) throw invalidRequest(`a session has at most ${BOUNDS.maxLiveTurns} turns`);
  body.turns.forEach((t, i) => {
    if (typeof t !== 'string' || !t.trim()) throw invalidRequest(`turn ${i + 1} must be a non-empty string`);
    if (t.length > BOUNDS.maxLiveTurnChars) throw invalidRequest(`turn ${i + 1} is over ${BOUNDS.maxLiveTurnChars} characters`);
  });
  return { keyState: body.keyState, model: body.model, turns: body.turns };
}

// What the HTTP path would have said about this text with the key's AI Guard provider (a fresh default key: Model Armor stub, enforcing). A lab comparison asked of a SEPARATE,
// detached copy of that inspector: the key's own AI Guard provider is never called on the Live path (a test spies on it), and this question costs the session nothing (no clock, no tokens).
function httpWould(lab, text) {
  const on = lab.keyInspector.inspector;
  if (!on) return { verdict: 'not-inspected', categories: [] };
  const asked = createInspector(on.id);
  try {
    const found = readFindings(asked.call({ text, direction: 'request' }).raw, asked.id);
    return found.length ? { verdict: lab.keyInspector.authority === 'enforcing' ? 'blocked' : 'logged', categories: [...new Set(found.map((f) => f.category))] } : { verdict: 'passed', categories: [] };
  } catch { return { verdict: 'unreadable', categories: [] }; }
}

export function runGeminiLive(lab, body) {
  const { keyState, model, turns: texts } = validateLiveRequest(body);
  const { clock, llmKey } = lab;
  const t0 = clock.now();
  const audit = []; const turns = [];
  const log = (event, result, detail, extra = {}) => audit.push({ n: audit.length + 1, atMs: clock.now() - t0, event, actor: 'gateway', result, detail, ...extra });
  const keyInfo = { id: llmKey.id, virtual: true, allowedModels: [...LIVE_ALLOWED_MODELS] };
  const shown = safeShow(model, BOUNDS.maxModelNameChars);
  const base = { path: 'gemini-live', transport: 'websocket', keyState, key: keyInfo, model: shown, contentInspection: { ran: false, statement: LIVE_NO_INSPECTION } };

  const finish = (outcome, refusal, session) => {
    const tokensIn = turns.reduce((n, t) => n + t.tokensIn, 0); const tokensOut = turns.reduce((n, t) => n + t.tokensOut, 0);
    return {
      ...base, outcome, served: outcome === 'served', refusal, session, turns, audit,
      metering: { turns: turns.length, tokensIn, tokensOut, tokensTotal: tokensIn + tokensOut, ledgerSpent: llmKey.ledger.spent(), requestsCounted: llmKey.usage.snapshot().requests },
      inspections: 0,
      client: refusal ? { status: refusal.status, body: { error: refusal.code, message: refusal.message }, unverified: true } : { status: 101, body: { note: 'switching protocols: the WebSocket session opened' }, unverified: true },
      elapsedMs: clock.now() - t0,
      note: 'Texts are masked and made inert before they are shown. Every field is the lab\'s model, UNVERIFIED against the product.',
    };
  };

  clock.advance(LATENCY.upgrade);
  const refuse = (code) => {
    log('upgrade_refused', 'refused', code);
    return finish('refused', { origin: 'gateway', code, stage: 'upgrade', ...REFUSAL[code] }, null);
  };
  if (keyState === 'missing') return refuse('virtual_key_missing');
  if (keyState === 'revoked') return refuse('virtual_key_revoked');
  log('key_accepted', 'ok', 'virtual key accepted');
  if (!LIVE_ALLOWED_MODELS.includes(model)) return refuse('model_not_allowed');
  log('model_allowed', 'ok', 'the model is on the key\'s list');
  const openedAtMs = clock.now() - t0;
  log('session_open', 'ok', 'WebSocket session opened', { session: 'live-1' });

  texts.forEach((text, i) => {
    const startedAt = clock.now() - t0;
    clock.advance(LATENCY.turn);
    const tokensIn = words(text);
    const tokensOut = REPLY_TOKENS;
    llmKey.ledger.spend(tokensIn + tokensOut); // the lab has no budget feature: the ledger is only the key's running total
    llmKey.usage.record();
    turns.push({ n: i + 1, atMs: startedAt, ms: LATENCY.turn, chars: text.length, text: safeShow(text, 200), tokensIn, tokensOut, contentInspected: false, httpPathWould: httpWould(lab, text) });
    log('turn', 'metered', `${tokensIn} tokens in, ${tokensOut} out; content not inspected`, { turn: i + 1, tokensIn, tokensOut, chars: text.length, contentInspected: false });
  });

  clock.advance(LATENCY.close);
  log('session_close', 'ok', 'closed by the client (1000)', { session: 'live-1', closeCode: 1000 });
  return finish('served', null, { id: 'live-1', openedAtMs, closedAtMs: clock.now() - t0, closeCode: 1000, turns: turns.length });
}
