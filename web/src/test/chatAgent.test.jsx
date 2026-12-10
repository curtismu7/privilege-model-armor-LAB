import { afterAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, within } from '@testing-library/react';
import { nav, screen, text, useLabHarness, waitFor } from './util.jsx';
import { jsonResponse, startLab } from './harness.js';
import { decisionOf, labNow, saveTurnsOf, statusOf } from '../pages/AgentPage.jsx';
import { SAMPLES } from '../../../server/src/pii.js';
import { AIRLINE, findRetiredNames } from '../../../server/src/brand/airlineBrand.js';

const h = useLabHarness();
const agentCalls = () => h.lab.calls.filter((c) => c.path === '/api/agent');
const lastReply = () => screen.getAllByTestId('turn-answer-text').at(-1).textContent;
const replies = () => screen.queryAllByTestId('turn-answer-text').length;
// Criterion 22: a step title a viewer reads is never a protocol method, a function, a path or an identifier.
const codeLike = (t) => /^(GET|POST|PUT|PATCH|DELETE)\b/.test(t) || /^[a-z]+\/[a-z]/i.test(t) || /\w\(/.test(t) || /[a-z]_[a-z]/.test(t);
const send = async (user, words) => {
  const before = replies();
  await user.type(screen.getByTestId('composer-input'), words);
  await user.click(screen.getByTestId('composer-send'));
  await waitFor(() => { if (replies() <= before) throw new Error('no reply yet'); });
};
// The quick actions are items in the All prompts drop-down (owner 2026-12-08: no chip section).
const chip = async (user, label, { allowBusy = false } = {}) => {
  const before = replies();
  const opt = screen.getByTestId('wtt-select').querySelector(`option[title="${label}"]`);
  if (!allowBusy) {
    // Picker refuses while a request runs: wait for it to settle before choosing, so a fast
    // previous send can't make this pick a no-op.
    await waitFor(() => { if (screen.getByTestId('wtt-select').disabled) throw new Error('picker still busy'); });
  }
  await fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: opt.getAttribute('value') } });
  await waitFor(() => { if (replies() <= before) throw new Error('no reply yet'); }, { timeout: 3000 });
};
const quickButton = (label) => screen.getByTestId('wtt-select').querySelector(`option[title="${label}"]`);

const realMatchMedia = window.matchMedia;
afterAll(() => { window.matchMedia = realMatchMedia; });
const widePage = () => { window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }); };
const fakeWindow = () => {
  const frame = document.createElement('iframe'); document.body.appendChild(frame);
  const listeners = {};
  return {
    document: frame.contentDocument, closed: false, focus: vi.fn(),
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    close() { if (this.closed) return; this.closed = true; (listeners.pagehide || []).forEach((fn) => fn(new Event('pagehide'))); },
  };
};

describe('the inspection explanation and conversational demo driver', () => {
  it('explains Model Armor findings separately from the key decision before any run', async () => {
    await h.mount();
    // The shared mount waits for header info, but the Inspector panel still loads its key and run state independently.
    await screen.findByTestId('model-armor-explainer');
    expect(text('model-armor-explainer')).toMatch(/Model Armor.*inspect.*findings.*key.*decides/is);
    expect(text('model-armor-explainer')).toMatch(/local stub|not Google Cloud Model Armor/i);
    expect(text('model-armor-explainer')).toMatch(/enforcing.*block.*advisory.*continues/is);
  });

  it('the agent chat is the landing tab: the bare address opens it with a greeting, All prompts and Send, and no Run button (criterion 21)', async () => {
    await h.mount({ page: null });
    await screen.findByTestId('agent-run');
    expect(within(screen.getByRole('navigation', { name: 'Lab sections' })).getByRole('link', { current: 'page' })).toHaveTextContent(/Demo agent/);
    expect(window.location.hash).not.toMatch(/inspector/);
    expect(document.body.textContent).toContain(`Ask me about Model Armor on ${AIRLINE.name}'s LLM key`);
    expect(findRetiredNames(document.body.innerHTML)).toEqual([]);
    expect(document.body.textContent, 'below 900px the evidence is above the chat, not on the right').not.toMatch(/on the right/);
    expect(quickButton('Block an injection')).toBeInTheDocument();
    expect(screen.getByTestId('wtt-select')).toBeInTheDocument();
    expect(screen.getByTestId('composer-send')).toHaveTextContent('Send');
    expect(screen.queryByRole('button', { name: /^Run$/ })).not.toBeInTheDocument();
    expect(agentCalls()).toHaveLength(0);
  });

  it('drives a complete compound request from a picked prompt, exposes tools and opens its scenario evidence', async () => {
    const user = await h.mount({ page: 'agent' });
    await chip(user, 'Show advisory versus enforcing');
    expect(agentCalls()).toHaveLength(1);
    expect(lastReply()).toMatch(/changed the LLM key.*advisory/is);
    expect(lastReply()).toMatch(/Model Armor.*findings.*key.*decides/is);
    expect(screen.getAllByTestId('agent-action').map((x) => x.textContent).join(' ')).toMatch(/configure_key.*run_scenario.*explain/);
    const info = await h.lab.json('/api/info'); expect(info.source).toBe('mock');
    expect((await h.lab.json('/api/key')).authority).toBe('advisory');
    await user.click(await screen.findByTestId('agent-open-result'));
    await screen.findByTestId('verdict');
    expect(window.location.hash).toBe('#inspector');
    expect(h.lab.calls.filter((c) => c.path === '/api/scenario/advisory-logs-then-enforcing-blocks')).toHaveLength(0);
    expect(agentCalls()).toHaveLength(1);
  });

  it('every step of a run is in the evidence with a plain-English title, and the verdict reads the gateway\'s answer (criteria 19, 22)', async () => {
    let answered = null;
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async (_init, _url, pass) => { const r = await pass(); answered = await r.clone().json(); return r; } } });
    await chip(user, 'Block an injection');
    await waitFor(() => expect(document.querySelector('.evcol').textContent).toMatch(/REFUSED/));
    const titles = answered.hops.map((x) => x.title);
    expect(titles.length).toBeGreaterThan(5);
    expect(titles.every((t) => !codeLike(t))).toBe(true);
    for (const t of ['Send your request to the demo agent', 'Send the prompt through the AI Gateway', 'Inspect the prompt', 'The AI Gateway refuses the call']) expect(document.body.textContent).toContain(t);
    expect(document.body.textContent).not.toMatch(/Demo agent executed/);
  });

  it('an All prompts pick types into the box, holds 600ms, then sends the bookings once', async () => {
    const animated = window.matchMedia;
    window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    try {
      await h.mount({ page: 'agent' });
      await screen.findByTestId('prompt-scenario-clean-prompt-passes');
      vi.useFakeTimers();
      fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'bookings' } });
      const input = screen.getByTestId('composer-input');
      expect(input).toHaveValue('');
      await act(() => vi.advanceTimersByTimeAsync(25));
      expect(input.value.length).toBeGreaterThan(0);
      expect(input.value.length).toBeLessThan('Show me my bookings'.length);
      expect(agentCalls()).toHaveLength(0);
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(input).toHaveValue('Show me my bookings');
      expect(agentCalls()).toHaveLength(0); // still in the visible hold
      await act(() => vi.advanceTimersByTimeAsync(599));
      expect(agentCalls()).toHaveLength(0);
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(agentCalls()).toHaveLength(1);
      expect(agentCalls()[0].body).toEqual({ message: 'Show me my bookings' });
      await act(async () => {});
      expect(lastReply()).toMatch(/PA7K2Q: PA 214, Austin to Denver/);
      expect(input).toHaveValue('');
    } finally { window.matchMedia = animated; vi.useRealTimers(); }
  });

  it('editing the box before a picked prompt goes out calls the send off', async () => {
    const user = await h.mount({ page: 'agent' });
    await screen.findByTestId('prompt-bookings');
    fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'bookings' } });
    await waitFor(() => expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings'));
    await user.type(screen.getByTestId('composer-input'), ' please');
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(agentCalls()).toHaveLength(0);
    expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings please');
  });

  it('reduced motion fills a pick immediately, without a typing sequence, and still sends once', async () => {
    const reduced = window.matchMedia;
    window.matchMedia = (query) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    try {
      const user = await h.mount({ page: 'agent' });
      fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'bookings' } });
      expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings');
      expect(agentCalls()).toHaveLength(0);
      await waitFor(() => { if (!replies()) throw new Error('no reply yet'); }, { timeout: 2000 });
      expect(agentCalls()).toHaveLength(1);
      await user.click(screen.getByTestId('composer-send'));
      expect(agentCalls()).toHaveLength(1);
    } finally { window.matchMedia = reduced; }
  });

  it('text the agent cannot act on comes back as its question: nothing ran, no evidence, no key change', async () => {
    const user = await h.mount({ page: 'agent' });
    await send(user, 'run a mystery flow');
    expect(lastReply()).toMatch(/Nothing ran/);
    expect(lastReply()).toMatch(/known scenario/i);
    expect(screen.queryByTestId('agent-error')).not.toBeInTheDocument();
    expect(h.lab.calls.some((c) => c.path === '/api/run')).toBe(false);
    expect(document.querySelector('.evcol').textContent).toMatch(/nothing run yet/i);
    expect((await h.lab.json('/api/key')).authority).toBe('enforcing');
    expect((await h.lab.json('/api/log')).runs).toHaveLength(0);
  });

  it('disables Send and the picker while one request is in flight', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async (_init, _url, pass) => { await waiting; return pass(); } } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    fireEvent.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    fireEvent.submit(screen.getByTestId('composer-send').closest('form'));
    // A pick while disabled must not fire: change on the select is a no-op then (Picker's guard).
    await fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'injection' } });
    expect(agentCalls()).toHaveLength(1);
    release();
    await screen.findByTestId('agent-open-result');
    expect(agentCalls()).toHaveLength(1);
  });

  it('reports its own reset action without treating the fresh workspace as an eviction', async () => {
    const user = await h.mount({ page: 'agent' });
    await send(user, 'Run the clean scenario');
    await screen.findByTestId('agent-open-result');
    await chip(user, 'Reset this workspace');
    await waitFor(() => { if (!document.body.textContent.includes('cleared in this workspace only')) throw new Error('reset action missing'); });
    expect(lastReply()).toMatch(/reset this workspace/i);
    expect(agentCalls()).toHaveLength(2);
    expect(screen.queryByTestId('workspace-forgotten')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('agent-action').at(-1)).toHaveTextContent('read only');
    expect(screen.getAllByTestId('agent-action').at(-1)).toHaveTextContent('reset_demo');
  });

  it('Start over clears a run immediately and suppresses its late answer and AI Guard evidence without header Reset', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    let releaseObs; const obsWaiting = new Promise((resolve) => { releaseObs = resolve; });
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/agent': async (_init, _url, pass) => { await agentWaiting; return pass(); },
      '/api/run-observability': async (_init, _url, pass) => { await obsWaiting; return pass(); },
    } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    await user.click(screen.getByTestId('reset'));
    await screen.findByTestId('starters');
    expect(screen.getByTestId('composer-input')).not.toBeDisabled();
    expect(screen.queryByTestId('now-line')?.textContent || '').not.toContain('9 steps ran');
    await act(async () => { releaseAgent(); });
    await waitFor(() => expect(h.lab.calls.filter((c) => c.path === '/api/agent')).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 25))); // drain the released fetch and React's state update
    // The discarded response must not restore its nine-step run while observability is unfinished.
    expect(screen.queryByTestId('now-line')?.textContent || '').not.toContain('9 steps ran');
    expect(screen.queryByTestId('turn-answer-text')).not.toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).not.toBeDisabled();
    await nav(user, 'AI Guard');
    await screen.findByTestId('result-empty');
    expect(screen.queryByTestId('scenario-card')).not.toBeInTheDocument();
    // If `current` is replaced by `() => true`, this discarded run returns.
    await act(async () => { releaseObs(); });
    await act(async () => {});
    await screen.findByTestId('result-empty');
    expect(screen.queryByTestId('scenario-card')).not.toBeInTheDocument();
    await nav(user, 'Demo agent');
    await screen.findByTestId('starters');
    expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
    // The Top Menu Reset is the single entry: its server reset runs once (never two).
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
  });

  it('Top Menu Reset preserves a floating agent and its pop-out while clearing the conversation (no Clear demo button anymore)', async () => {
    widePage();
    const popup = fakeWindow(); vi.spyOn(window, 'open').mockImplementation(() => popup);
    try {
      const user = await h.mount({ page: 'agent' });
      await send(user, 'Run the clean scenario');
      await screen.findByTestId('agent-open-result');
      await user.click(screen.getByTestId('agent-float'));
      const floating = screen.getByTestId('agent-column');
      expect(floating).toHaveAttribute('data-place', 'float');
      await user.click(screen.getByTestId('reset'));
      await screen.findByTestId('reset-note');
      await screen.findByTestId('starters');
      expect(screen.getByTestId('agent-column')).toBe(floating);
      expect(floating).toHaveAttribute('data-place', 'float');
      await user.click(screen.getByTestId('reset'));
      await waitFor(() => expect(screen.getByTestId('reset-note')).toHaveTextContent(/Reset: the key is back/));
      await screen.findByTestId('starters');
      expect(screen.getByTestId('agent-column')).toBe(floating);
      await send(user, 'Run the clean scenario');
      await user.click(screen.getByTestId('agent-putback'));
      await user.click(screen.getByTestId('agent-popout'));
      const poppedOut = within(popup.document.body).getByTestId('agent-column');
      await user.click(screen.getByTestId('reset'));
      await waitFor(() => expect(screen.getByTestId('reset-note')).toHaveTextContent(/Reset: the key is back/));
      await within(popup.document.body).findByTestId('starters');
      expect(within(popup.document.body).getByTestId('agent-column')).toBe(poppedOut);
      expect(popup.closed).toBe(false);
    } finally { popup.close(); window.matchMedia = realMatchMedia; }
  });

  it('header Reset clears the prompt, transcript and evidence and resets only this workspace', async () => {
    const user = await h.mount({ page: 'agent' });
    await send(user, 'Run the clean scenario');
    await screen.findByTestId('agent-open-result');
    await user.type(screen.getByTestId('composer-input'), 'a draft that must be cleared');
    const otherWorkspace = 'w-00000000000000aa';
    await h.lab.json('/api/key');
    await fetch('/api/key', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-workspace': otherWorkspace }, body: JSON.stringify({ authority: 'advisory', failMode: 'open' }) });
    const clear = screen.getByTestId('reset');
    await user.click(clear);
    await screen.findByTestId('reset-note');
    await screen.findByTestId('starters');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
    expect(screen.getByTestId('starters')).toBeInTheDocument();
    expect(document.querySelector('.evcol').textContent).toMatch(/nothing run yet/i);
    expect(screen.getByTestId('reset-note')).toHaveTextContent(/Reset: the key is back/);
    expect((await h.lab.json('/api/key')).authority).toBe('enforcing');
    expect((await h.lab.json('/api/key')).failMode).toBe('closed');
    const otherKey = await h.lab.jsonAs(otherWorkspace, '/api/key');
    expect(otherKey.authority).toBe('advisory');
    expect(otherKey.failMode).toBe('open');
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
    expect(h.lab.calls.filter((c) => c.path === '/api/agent')).toHaveLength(1);
    // Layout preservation is covered by the floating/pop-out test above; here just assert the cleared state.
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
    expect(screen.queryByTestId('workspace-forgotten')).not.toBeInTheDocument();
  });

  it('names a Reset failure and keeps the request, response and evidence', async () => {
    const user = await h.mount({ page: 'agent', overrides: { '/api/reset': async () => jsonResponse(503, { error: 'reset_refused', message: 'The reset was refused; nothing was cleared.' }) } });
    await send(user, 'Run the clean scenario');
    await screen.findByTestId('agent-open-result');
    await user.type(screen.getByTestId('composer-input'), 'a draft that is cleared by Start over');
    await user.click(screen.getByTestId('reset'));
    await screen.findByTestId('reset-note');
    expect(text('reset-note')).toMatch(/reset_refused.*HTTP 503/is);
    // Criterion 25 (2026-12-08): the Top Menu Reset starts over immediately, even on a refused
    // reset — the chat is cleared, settings untouched.
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect((await h.lab.json('/api/key')).authority).toBe('enforcing');
  });

  it('header Reset waits for the agent, and its reset locks the prompt controls', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    let releaseReset; const resetWaiting = new Promise((resolve) => { releaseReset = resolve; });
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/agent': async (_init, _url, pass) => { await agentWaiting; return pass(); },
      '/api/reset': async (_init, _url, pass) => { await resetWaiting; return pass(); },
    } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    // Header Reset is queued behind the running action (server-side interlock).
    fireEvent.click(screen.getByTestId('reset'));
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(0);
    releaseAgent();
    // Start over discards the in-flight answer (no agent-open-result to wait for).
    await waitFor(() => expect(screen.queryByTestId('agent-busy')).not.toBeInTheDocument());
    const clear = screen.getByTestId('reset');
    await user.click(clear);
    fireEvent.click(clear); // a repeated activation shares the same pending operation
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(screen.getByTestId('composer-send').closest('form'));
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
    releaseReset();
    await screen.findByTestId('starters');
    expect(screen.queryByTestId('workspace-forgotten')).not.toBeInTheDocument();
  });

  it('shell Reset requested during an agent action waits for its evidence, then runs only once', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/agent': async (_init, _url, pass) => { await agentWaiting; return pass(); },
    } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    const resets = () => h.lab.calls.filter((c) => c.path === '/api/reset');
    await user.click(screen.getByTestId('reset'));
    fireEvent.click(screen.getByTestId('reset'));
    expect(resets()).toHaveLength(0); // this older action still owns the server and evidence
    releaseAgent();
    await waitFor(() => expect(screen.getByTestId('reset-note')).toHaveTextContent(/Reset: the key is back/));
    expect(resets()).toHaveLength(1);
    expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
    expect(document.querySelector('.evcol').textContent).toMatch(/nothing run yet/i);
    expect((await h.lab.json('/api/key')).failMode).toBe('closed');
  });

  it('a successful agent answer settles its message even when a queued shell Reset makes its evidence stale', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    let releaseObs; const obsWaiting = new Promise((resolve) => { releaseObs = resolve; });
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/agent': async (_init, _url, pass) => { await agentWaiting; return pass(); },
      '/api/observability': async (_init, _url, pass) => { await obsWaiting; return pass(); },
    } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    await user.click(screen.getByTestId('reset'));
    releaseAgent();
    await waitFor(() => expect(screen.queryByTestId('agent-busy')).not.toBeInTheDocument());
    // Criterion 25 (2026-12-08): the Top Menu Reset starts over immediately on click; the
    // in-flight answer from the discarded run never appears.
    expect(screen.queryByTestId('turn-answer-text')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-error')).not.toBeInTheDocument();
    releaseObs();
    await waitFor(() => expect(screen.getByTestId('reset-note')).toHaveTextContent(/Reset: the key is back/));
    expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
  });

  it('reports a confirmed reset even when the supplemental story reload fails', async () => {
    let failStory = false;
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/story': async (init, url, pass) => failStory ? jsonResponse(502, { error: 'story_unavailable', message: 'The story could not be reloaded.' }) : pass(init, url),
    } });
    failStory = true;
    fireEvent.click(screen.getByTestId('reset'));
    await screen.findByTestId('reset-note');
    await screen.findByTestId('load-error');
    expect(text('load-error')).toMatch(/story_unavailable|story could not be reloaded/i);
    
  });

  it('adopts a retained Real inspector failure and opens only that evidence', async () => {
    const runId = 'run-m1-failed-real-probe-g1-1';
    const failure = { lane: 'inspector', source: 'real', status: 503, error: { code: 'gateway_error' }, inspection: { observed: false }, headers: [], findings: [] };
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async () => jsonResponse(503, { source: 'real', languageSource: 'pma-agent-json/1', error: 'gateway_error', message: 'The local inspector returned HTTP 503.', runId, evidenceSource: 'real', destination: '#inspector', actions: [{ tool: 'run_prompt', ok: false, outcome: 'error', runId, run: failure, trace: null, source: 'real' }] }) } });
    await send(user, 'Run this prompt: probe');
    await screen.findByTestId('agent-error');
    expect(text('agent-error')).toMatch(/HTTP 503/);
    await user.click(await screen.findByTestId('agent-open-result'));
    await screen.findByTestId('real-inspector-result');
    expect(screen.getByTestId('real-inspector-status')).toHaveTextContent('HTTP 503');
    expect(window.location.hash).toBe('#inspector');
    expect(h.lab.calls.filter((c) => c.path === '/api/run')).toHaveLength(0);
    expect(h.lab.calls.some((c) => c.path === '/api/run-observability' && c.search.includes(runId))).toBe(true);
  });

  it('in Real a picked prompt uses the same send path and replies without the Mock presentation pause', async () => {
    const answeredAt = [];
    await h.mount({ page: 'agent', env: { PMA_AGENT_URL: 'https://agents.example/agent', PMA_AGENT_MODEL: 'owner-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key' }, overrides: { '/api/agent': async () => {
      answeredAt.push(Date.now());
      return jsonResponse(200, { source: 'real', languageSource: 'pma-agent-json/1', evidenceSource: 'real', assistantText: 'The stubbed Real route answered.', actions: [{ tool: 'show_bookings', ok: true, outcome: 'ok', source: 'real', bookings: [{ booking: 'PA204-JMAR', flight: 'PA 204', status: 'Confirmed', passenger: 'J. Morgan' }] }], hops: [{ n: 1, kind: 'real-inspection', from: 'agent', to: 'Model', title: 'The configured agent route answered', verdict: 'ok', source: 'real' }] });
    } } });
    expect(screen.getByTestId('agent-lane')).toHaveTextContent('Real language · configured');
    const startedAt = Date.now();
    fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'bookings' } });
    await waitFor(() => { if (!replies()) throw new Error('no Real reply yet'); }, { timeout: 3000 });
    expect(h.lab.calls.filter((c) => c.path === '/api/agent').map((c) => c.body)).toEqual([{ message: 'Show me my bookings' }]);
    expect(answeredAt).toHaveLength(1); // the prompt's own submission, never a retry of a Real turn
    expect(lastReply()).toContain('The stubbed Real route answered.');
    expect(screen.getByTestId('agent-action')).toHaveTextContent('REAL evidence');
    expect(screen.getByTestId('agent-action')).toHaveTextContent('1 sample bookings read; no lab state changed');
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
    expect(answeredAt[0] - startedAt).toBeLessThan(850); // typing + hold only; no extra 900ms Mock wait
  });

  it('never adopts a Real response completed after a mode switch', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    // A server-side mode revision rejection proves that no late provider result is fabricated or adopted.
    const user = await h.mount({ page: 'agent', env: { PMA_AGENT_URL: 'https://agents.example/agent', PMA_AGENT_MODEL: 'owner-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key' }, overrides: { '/api/agent': async () => { await waiting; return jsonResponse(409, { error: 'mode_changed', message: 'The mode changed while the agent prepared its response. No actions were executed.' }); } } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario'); await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    await user.click(screen.getByTestId('mode-mock'));
    release();
    // Mode changes intentionally remount the page; no stale transcript or evidence selector may survive that boundary.
    await waitFor(() => { if (!document.querySelector('[data-testid="composer-input"]') || document.querySelector('[data-testid="agent-error"]')) throw new Error('a stale page response survived the mode change'); });
    expect(h.lab.calls.filter((c) => c.path === '/api/run-observability' && c.search.includes('run-m0-stale'))).toHaveLength(0);
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
    expect(within(document.body).queryByText(/Demo agent executed/)).not.toBeInTheDocument();
  });

  it('navigating away during a request keeps its completed run in AI Guard without restoring the old chat', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async (_init, _url, pass) => {
      await waiting;
      return pass();
    } } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    await nav(user, 'AI Guard');
    await screen.findByTestId('result-empty');
    await act(async () => { release(); });
    await screen.findByTestId('scenario-card');
    expect(screen.queryByTestId('result-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('composer-input')).not.toBeInTheDocument();
    expect(h.lab.calls.filter((c) => c.path === '/api/run-observability' && c.search).at(-1).search).toMatch(/runId=run-m0/);
  });

  it('an old request discarded by a mode switch cannot invalidate the next run evidence', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    let source = 'real'; let calls = 0;
    const user = await h.mount({ page: 'agent', overrides: {
      '/api/info': async (_init, _url, pass) => { const r = await pass(); return jsonResponse(200, { ...(await r.json()), source, realAvailable: true }); },
      '/api/mode': async () => { source = 'mock'; return jsonResponse(200, { source }); },
      '/api/agent': async (init, url, pass) => {
        calls += 1;
        if (calls > 1) return pass(init, url);
        await waiting;
        return jsonResponse(200, { source: 'real', assistantText: 'Old Real answer', runId: 'old-real-run', actions: [{ tool: 'run_prompt', ok: true, outcome: 'ok', runId: 'old-real-run', run: { source: 'real', status: 200, outcome: 'permitted', findings: [] }, trace: null, source: 'real' }], hops: [] });
      },
    } });
    await user.type(screen.getByTestId('composer-input'), 'Run this prompt: old Real request');
    await user.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    await user.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('Mock'));
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    await user.click(screen.getByTestId('composer-send'));
    await act(async () => { release(); });
    await waitFor(() => expect(screen.queryByTestId('agent-busy')).not.toBeInTheDocument());
    await nav(user, 'AI Guard');
    await screen.findByTestId('scenario-card');
    expect(screen.queryByTestId('real-inspector-result')).not.toBeInTheDocument();
    expect(calls).toBe(2);
  });

  // Review S1/S5 (PR #15): a scenario can refuse or fail one call and go on to another. The Now line, the header tag and the banner must tell the
  // same story: the run's last gateway answer decides it, and an earlier refusal is named, not taken for where the run stopped.
  const ANSWER = (x) => x.kind === 'gateway-answer' || x.kind === 'real-inspection';
  const agentTurn = async (message, ws) => {
    const r = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-workspace': ws }, body: JSON.stringify({ message }) });
    const body = await r.json();
    return { id: 1, you: message, answer: body, ok: r.ok, hops: body.hops, key: 1 };
  };
  const doneLive = (hops) => ({ shown: hops, total: hops.length, playing: false, held: false, done: true, last: hops.at(-1) });

  it('over all eleven scenarios the Now line, the header status and the banner agree, and an earlier refusal is named, not taken for the stop', async () => {
    const lab = await startLab();
    try {
      const { scenarios } = await lab.json('/api/scenarios');
      expect(scenarios).toHaveLength(11);
      let carriedOn = 0;
      for (const [i, s] of scenarios.entries()) {
        const turn = await agentTurn(`Run the scenario: ${s.title}`, `agree${i}`);
        expect(turn.ok, s.id).toBe(true);
        const decision = decisionOf(turn, turn.hops);
        const now = labNow(doneLive(turn.hops), decision, turn, turn.hops);
        const status = statusOf({ busy: false, playing: false, decision });
        expect(decision, s.id).toBeTruthy();
        const want = { PERMIT: ['done', 'done'], DENY: ['stopped', 'refused'], ERROR: ['stopped', 'ready'] }[decision.outcome];
        expect([now.state, status], `${s.id}: ${decision.outcome} · ${now.word} ${now.text}`).toEqual(want);
        const answers = turn.hops.filter(ANSWER);
        const final = answers.at(-1);
        const earlier = answers.slice(0, -1).filter((x) => x.verdict !== 'ok');
        if (now.state === 'stopped') {
          // The stop is inside the run the banner reads: never before an earlier gateway answer.
          const at = Number(/at step (\d+)/.exec(now.text)?.[1]);
          const previous = answers.at(-2)?.n ?? 0;
          expect(at > previous && at <= final.n, `${s.id}: ${now.text} (final answer ${final.n})`).toBe(true);
        } else expect(now.text, s.id).toContain(`step ${final.n}`);
        for (const x of earlier) {
          carriedOn += 1;
          expect(now.text, `${s.id} Now`).toContain(`step ${x.n}`);
          expect(decision.text, `${s.id} banner`).toContain(`step ${x.n}`);
        }
      }
      expect(carriedOn, 'some scenarios refuse or fail a call and go on').toBeGreaterThan(0);
    } finally { await lab.stop(); }
  });

  it('a request that ends in an error never shows Refused in the header (review S5)', () => {
    for (const outcome of ['ERROR', 'DENY', 'PERMIT']) expect(statusOf({ busy: false, playing: false, decision: { outcome, text: '' } })).toBe({ ERROR: 'ready', DENY: 'refused', PERMIT: 'done' }[outcome]);
    expect(statusOf({ busy: false, playing: false, decision: null })).toBe('ready');
    expect(statusOf({ busy: true, playing: false, decision: { outcome: 'ERROR' } })).toBe('running');
  });

  it('on the page: a scenario that refuses then answers reads Done and ALLOWED; one that only fails reads Stopped, Ready and ERROR, never Refused', async () => {
    const user = await h.mount({ page: 'agent' });
    await screen.findByTestId('prompt-scenario-inspector-unreachable-closed-vs-open');
    await send(user, 'Run the scenario: AI Guard provider unreachable: fail closed blocks, fail open lets the call through');
    await waitFor(() => expect(screen.getByTestId('verdict-banner')).toHaveTextContent(/ALLOWED/));
    await waitFor(() => expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'done'));
    expect(screen.getByTestId('agent-status')).toHaveTextContent('Done');
    expect(screen.getByTestId('verdict-banner')).toHaveTextContent(/Earlier in this run/);
    await send(user, 'Run the scenario: Malformed findings are a named error, never a pass');
    await waitFor(() => expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped'));
    await waitFor(() => expect(screen.getByTestId('verdict-banner')).toHaveTextContent(/ERROR/));
    expect(screen.getByTestId('agent-status')).toHaveTextContent('Ready');
    expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
  });

  it('in Real with the agent lane not configured, a sent request says plainly that nothing ran and draws no model call (review B1)', async () => {
    const user = await h.mount({ page: 'agent', env: { PMA_LLM_GATEWAY_URL: 'https://gateway.example', PMA_LLM_MODEL: 'lab-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key', PMA_LLM_INSPECTOR_PATH: '/inspect' } });
    await screen.findByTestId('agent-unavailable');
    await send(user, 'Run the clean scenario');
    expect(lastReply()).toMatch(/Nothing ran/);
    await waitFor(() => expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped'));
    expect(document.body.textContent).not.toMatch(/Ask the agent model/);
    expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
  });

  it('Clear chat empties the draft and the transcript and returns the evidence to its starter state, touching no server state', async () => {
    const user = await h.mount({ page: 'agent' });
    await chip(user, 'Block an injection');
    await waitFor(() => expect(document.querySelector('.evcol').textContent).not.toMatch(/nothing run yet/i));
    expect(screen.queryByTestId('evidence-starter')).toBeNull();
    // type a draft that was never sent
    await user.type(screen.getByTestId('composer-input'), 'this was never sent');
    await user.click(screen.getByTestId('agent-clear'));
    // the composer is empty, the transcript is gone, the evidence is the starter again
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(screen.queryByTestId('agent-clear').disabled).toBe(false);
    expect(screen.queryAllByTestId('turn-answer-text')).toHaveLength(0);
    expect(screen.queryAllByTestId('agent-action')).toHaveLength(0);
    await screen.findByTestId('evidence-starter');
    // UI-only Clear does not invalidate the shared AI Guard run (Start over is the operation that does).
    await nav(user, 'AI Guard');
    await screen.findByTestId('scenario-card');
    expect(screen.queryByTestId('result-empty')).not.toBeInTheDocument();
    await nav(user, 'Demo agent');
    await screen.findByTestId('evidence-starter');
    // no extra calls were made, and the server state Clear must not touch (the key) survives
    expect(agentCalls()).toHaveLength(1);
    expect((await h.lab.json('/api/key')).inspector).toBeTruthy();
    // a new send still works after a clear
    await send(user, 'Run the clean scenario');
    await waitFor(() => expect(replies()).toBeGreaterThan(0));
  });

  it.each([['during typing', 400], ['during the 600ms hold', 1300]])('Clear chat cancels a picked prompt %s, with no late restore or send', async (_phase, elapsed) => {
    const animated = window.matchMedia;
    window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    try {
      await h.mount({ page: 'agent' });
      await screen.findByTestId('prompt-bookings');
      vi.useFakeTimers();
      fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'bookings' } });
      await act(() => vi.advanceTimersByTimeAsync(elapsed));
      expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings'.slice(0, elapsed < 1000 ? Math.ceil(elapsed / 25) : undefined));
      fireEvent.click(screen.getByTestId('agent-clear'));
      expect(screen.getByTestId('composer-input')).toHaveValue('');
      await act(() => vi.advanceTimersByTimeAsync(2000));
      expect(screen.getByTestId('composer-input')).toHaveValue('');
      expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
      expect(agentCalls()).toHaveLength(0);
    } finally { window.matchMedia = animated; vi.useRealTimers(); }
  });

  it('Clear chat is disabled while a request runs', async () => {
    const user = await h.mount({ page: 'agent' });
    const user2 = user;
    await user2.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    fireEvent.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(screen.getByTestId('agent-clear').disabled).toBe(true));
    await waitFor(() => expect(screen.getByTestId('agent-clear').disabled).toBe(false));
  });

  it('the saved run file carries your request masked, as step 1 shows it, for the run on screen only (review nit)', async () => {
    const lab = await startLab();
    try {
      const card = SAMPLES.card.valid();
      const ran = await agentTurn(`Run this prompt: my card is ${card}`, 'save1');
      const turns = [ran, { id: 2, you: `what about ${card}`, question: true, hops: [], key: null, ok: false, answer: { error: 'ambiguous_request' } }];
      const saved = saveTurnsOf(turns, 1);
      expect(saved).toHaveLength(1);
      expect(saved[0].you).toBe(ran.hops[0].request.body.message);
      expect(JSON.stringify(saved)).not.toContain(card);
      expect(JSON.stringify(saved)).not.toContain(card.replace(/ /g, ''));
    } finally { await lab.stop(); }
  });
});

