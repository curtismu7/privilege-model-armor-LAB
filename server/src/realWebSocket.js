// Minimal client-side RFC 6455 transport for Real Gemini. WSS only outside the injected loopback fake.
// This is a network boundary, not a simulator: no event, result, usage or close code is synthesized as a gateway observation.
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { TextDecoder } from 'node:util';
import { REAL_LIMITS, makeLookup, sameOrigin, scrubFactory } from './realTransport.js';

export class LiveWireError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; this.extra = extra; }
}

function controlFrame(opcode, data = Buffer.alloc(0)) {
  const payload = Buffer.from(data); const mask = crypto.randomBytes(4);
  if (payload.length > 125) throw new LiveWireError('bad_frame', 'A WebSocket control frame exceeded 125 bytes.');
  const head = Buffer.from([0x80 | opcode, 0x80 | payload.length, ...mask]);
  for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  return Buffer.concat([head, payload]);
}

function validCloseCode(code) {
  return [1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014].includes(code) || (code >= 3000 && code <= 4999);
}

function frame(text) {
  const payload = Buffer.from(text); const mask = crypto.randomBytes(4); const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.alloc(6); head[1] = 0x80 | len; mask.copy(head, 2); }
  else if (len <= 65535) { head = Buffer.alloc(8); head[1] = 0x80 | 126; head.writeUInt16BE(len, 2); mask.copy(head, 4); }
  else { head = Buffer.alloc(14); head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(len), 2); mask.copy(head, 10); }
  head[0] = 0x81; for (let i = 0; i < len; i += 1) payload[i] ^= mask[i % 4];
  return Buffer.concat([head, payload]);
}

export function decodeFrames(buffer, { requireMasked = false } = {}) {
  const out = []; let at = 0;
  while (buffer.length - at >= 2) {
    const a = buffer[at]; const b = buffer[at + 1]; const masked = Boolean(b & 0x80); const lengthCode = b & 0x7f; let n = lengthCode; let pos = at + 2;
    if (lengthCode === 126) { if (buffer.length < pos + 2) break; n = buffer.readUInt16BE(pos); if (n < 126) throw new LiveWireError('bad_frame', 'A WebSocket payload length was not minimally encoded.'); pos += 2; }
    if (lengthCode === 127) { if (buffer.length < pos + 8) break; const wide = buffer.readBigUInt64BE(pos); if (wide > BigInt(Number.MAX_SAFE_INTEGER)) throw new LiveWireError('oversized_frame', 'The WebSocket frame is too large.'); if (wide <= 65535n) throw new LiveWireError('bad_frame', 'A WebSocket payload length was not minimally encoded.'); n = Number(wide); pos += 8; }
    if (!requireMasked && n > REAL_LIMITS.maxLiveEventBytes) throw new LiveWireError('oversized_frame', 'The WebSocket frame exceeds the event cap.');
    if (requireMasked ? !masked : masked) throw new LiveWireError('bad_frame', requireMasked ? 'An unmasked client frame is invalid.' : 'A masked server frame is invalid.');
    if (masked) { if (buffer.length < pos + 4) break; }
    const total = pos + (masked ? 4 : 0) + n; if (buffer.length < total) break;
    let payload = Buffer.from(buffer.subarray(pos + (masked ? 4 : 0), total));
    if (masked) { const mask = buffer.subarray(pos, pos + 4); for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4]; }
    out.push({ fin: Boolean(a & 0x80), opcode: a & 0x0f, rsv: a & 0x70, masked, payload }); at = total;
  }
  return { frames: out, rest: buffer.subarray(at), consumed: at };
}

export async function openWebSocket({ settings, loopback = false, lookup, signal }) {
  const scrub = scrubFactory(settings.secret);
  const url = new URL(settings.url);
  if (!sameOrigin(url, settings.origin, { webSocket: true, loopback })) throw new LiveWireError('blocked_origin', 'Only the configured Gemini WSS origin may be reached.');
  const nonce = crypto.randomBytes(16).toString('base64');
  const expected = crypto.createHash('sha1').update(`${nonce}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'ws:' ? http : https;
    const nodeUrl = new URL(url); nodeUrl.protocol = mod === http ? 'http:' : 'https:';
    const req = mod.request(nodeUrl, {
      method: 'GET', agent: false, signal, ...(loopback ? {} : { lookup: makeLookup(lookup) }),
      headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': nonce, 'sec-websocket-version': 13, 'sec-websocket-protocol': settings.protocol, authorization: `Bearer ${settings.secret}`, 'user-agent': 'privilege-model-armor-lab', host: url.host },
    });
    let socket = null; let done = false;
    const failure = (e) => { if (done) return; done = true; reject(e instanceof LiveWireError ? e : new LiveWireError(signal?.aborted ? 'timeout' : e?.code === 'PMA_PRIVATE_ADDRESS' ? 'private_address' : 'unreachable', signal?.aborted ? 'The WebSocket upgrade timed out.' : e?.code === 'PMA_PRIVATE_ADDRESS' ? 'The gateway resolved to a private or loopback address.' : `The WebSocket connection failed (${scrub(e?.code || 'NETWORK', 40)}).`)); };
    req.on('upgrade', (res, sock, head) => {
      const tokens = (name) => String(res.headers[name] || '').split(',').map((v) => v.trim().toLowerCase());
      if (!tokens('upgrade').includes('websocket') || !tokens('connection').includes('upgrade')) { sock.destroy(); return failure(new LiveWireError('bad_upgrade', 'The WebSocket upgrade headers did not confirm the protocol switch.')); }
      if (res.headers['sec-websocket-accept'] !== expected) { sock.destroy(); return failure(new LiveWireError('bad_upgrade', 'The WebSocket accept proof did not match.')); }
      const offered = res.headers['sec-websocket-protocol'];
      if (offered !== settings.protocol) { sock.destroy(); return failure(new LiveWireError('bad_upgrade', 'The WebSocket subprotocol did not match the requested Gemini protocol.')); }
      if (res.headers['sec-websocket-extensions'] !== undefined) { sock.destroy(); return failure(new LiveWireError('bad_upgrade', 'The WebSocket negotiated an extension this client did not request.')); }
      done = true; socket = sock;
      let buffer = Buffer.alloc(0); let fragments = []; let fragmentOpcode = null; let fragmentBytes = 0; let fail = null; let closing = false; let controlCount = 0;
      const queue = []; const waiters = [];
      const take = () => {
        while (waiters.length && (queue.length || fail)) { const w = waiters.shift(); if (queue.length) w.resolve(queue.shift()); else w.reject(fail); }
      };
      // Events decoded before a protocol or transport failure are always drained before that failure.
      const stop = (error) => { if (fail) return; fail = error; take(); };
      const discardFrame = () => { fragments = []; fragmentOpcode = null; fragmentBytes = 0; };
      const serverClosed = (payload) => {
        if (closing) return;
        let code = 1000; let reason = '';
        if (payload.length >= 2) code = payload.readUInt16BE(0);
        if (!validCloseCode(code)) { socket.destroy(); return stop(new LiveWireError('bad_close', 'The WebSocket close code was invalid.')); }
        if (payload.length > 2) { try { reason = new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(2)); } catch { socket.destroy(); return stop(new LiveWireError('bad_close', 'The WebSocket close reason was not valid UTF-8.')); } }
        closing = true;
        const p = Buffer.alloc(2); p.writeUInt16BE(code);
        socket.end(controlFrame(8, p));
        stop(new LiveWireError('closed', `The server closed the WebSocket with code ${code}.`));
      };
      signal?.addEventListener('abort', () => stop(new LiveWireError('timeout', 'The Real Gemini session exceeded its total deadline.')), { once: true });
      const close = (code = 1000, reason = '') => {
        const r = Buffer.from(reason); if (r.length > 123) throw new LiveWireError('bad_close', 'A WebSocket close reason cannot exceed 123 bytes.');
        if (socket.destroyed || socket.writableEnded || closing) return;
        stop(new LiveWireError('closed', 'The WebSocket closed locally.'));
        closing = true;
        const p = Buffer.alloc(2 + r.length); p.writeUInt16BE(code); r.copy(p, 2);
        // no incoming server frame is required to complete a local close
        socket.end(controlFrame(8, p));
      };
      const receive = (chunk) => {
        if (fail) return;
        buffer = Buffer.concat([buffer, chunk]);
        let d; try { d = decodeFrames(buffer); } catch (e) { stop(e); socket.destroy(); return; }
        buffer = d.rest;
        if (buffer.length > REAL_LIMITS.maxLiveEventBytes + 14) { stop(new LiveWireError('oversized_frame', 'An incomplete WebSocket frame exceeded the event cap.')); socket.destroy(); return; }
        for (const f of d.frames) {
          if (f.rsv || ![1, 2, 0, 8, 9, 10].includes(f.opcode)) { stop(new LiveWireError('bad_frame', 'The server sent an unsupported WebSocket frame.')); socket.destroy(); return; }
          if (f.opcode >= 8 && (!f.fin || f.payload.length > 125 || (f.opcode === 8 && f.payload.length === 1))) { stop(new LiveWireError('bad_frame', 'The server sent an invalid WebSocket control frame.')); socket.destroy(); return; }
          if (f.opcode >= 8 && ++controlCount > REAL_LIMITS.maxLiveControls) { stop(new LiveWireError('control_cap', 'The WebSocket exceeded the control-frame cap.')); socket.destroy(); return; }
          if (f.opcode === 8) { discardFrame(); serverClosed(f.payload); return; }
          if (f.opcode === 9) { if (!socket.destroyed && !socket.writableEnded && !closing) socket.write(controlFrame(10, f.payload)); continue; }
          if (f.opcode === 10) continue;
          if (f.opcode !== 0) { if (fragmentOpcode || f.opcode !== 1) { stop(new LiveWireError('bad_frame', 'Only JSON text messages are accepted.')); socket.destroy(); return; } fragmentOpcode = f.opcode; fragments = [f.payload]; fragmentBytes = f.payload.length; }
          else { if (!fragmentOpcode) { stop(new LiveWireError('bad_frame', 'A continuation frame had no opening frame.')); socket.destroy(); return; } fragments.push(f.payload); fragmentBytes += f.payload.length; }
          if (fragments.length > REAL_LIMITS.maxLiveFrames) { stop(new LiveWireError('frame_cap', 'The WebSocket message exceeded the fragment cap.')); socket.destroy(); return; }
          if (fragmentBytes > REAL_LIMITS.maxLiveEventBytes) { stop(new LiveWireError('oversized_event', 'The WebSocket message exceeded the event cap.')); socket.destroy(); return; }
          if (!f.fin) continue;
          const full = Buffer.concat(fragments); discardFrame();
          let text; let json;
          try { text = new TextDecoder('utf-8', { fatal: true }).decode(full); json = JSON.parse(text); } catch { stop(new LiveWireError('malformed_event', 'A WebSocket message was not valid UTF-8 JSON.')); socket.destroy(); return; }
          if (!json || typeof json !== 'object' || Array.isArray(json)) { stop(new LiveWireError('malformed_event', 'A WebSocket JSON message must be an object.')); socket.destroy(); return; }
          if (queue.length + waiters.length >= REAL_LIMITS.maxLiveEvents) { stop(new LiveWireError('event_cap', 'The WebSocket exceeded the live event cap.')); socket.destroy(); return; }
          if (waiters.length) waiters.shift().resolve(json); else queue.push(json);
        }
      };
      socket.on('data', receive);
      socket.on('error', (e) => stop(new LiveWireError('connection_drop', `The WebSocket connection dropped (${scrub(e?.code || 'NETWORK', 40)}).`)));
      socket.on('close', () => stop(fail || new LiveWireError('closed', 'The WebSocket closed.')));
      resolve({
        send(text) { if (socket.destroyed || socket.writableEnded || closing || fail) throw new LiveWireError('socket_closed', 'The WebSocket is closed; no turn was sent.'); socket.write(frame(JSON.stringify(text))); },
        next() { if (queue.length) return Promise.resolve(queue.shift()); if (fail) return Promise.reject(fail); return new Promise((res, rej) => waiters.push({ resolve: res, reject: rej })); },
        close,
      });
      // An upgrade can carry the first WebSocket bytes in the same TCP packet as the 101.
      receive(head);
    });
    req.on('response', (res) => {
      const chunks = []; let n = 0; let finished = false;
      res.on('data', (c) => { n += c.length; if (n <= 8192) chunks.push(c.subarray(0, Math.max(0, 8192 - (n - c.length)))); });
      const finish = () => {
        if (finished) return; finished = true;
        const code = n > 8192 ? 'upgrade_refused' : res.statusCode === 101 ? 'bad_upgrade' : res.statusCode >= 300 && res.statusCode < 400 ? 'redirect_not_followed' : 'upgrade_refused';
        const body = n > 8192 ? '[upgrade response body exceeded 8192 bytes]' : !res.readableEnded ? '[upgrade response body incomplete]' : scrub(Buffer.concat(chunks).toString('utf8'), 1000);
        failure(new LiveWireError(code, res.statusCode >= 300 && res.statusCode < 400 ? `The WebSocket upgrade answered HTTP ${res.statusCode}; no redirect was followed.` : `The WebSocket upgrade was refused with HTTP ${res.statusCode}.`, { status: res.statusCode, body }));
      };
      res.once('end', finish); res.once('close', finish); res.once('error', finish);
    });
    req.once('close', () => { if (!done && !socket) failure(new LiveWireError('unreachable', 'The WebSocket upgrade closed before an upgraded session existed.')); });
    req.on('error', failure);
    signal?.addEventListener('abort', () => { if (socket) socket.destroy(); else req.destroy(); }, { once: true });
    req.end();
  });
}
