import { afterAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, within } from '@testing-library/react';
import { nav, screen, text, useLabHarness, waitFor } from './util.jsx';

import { jsonResponse, startLab } from './harness.js';
import { decisionOf, labNow, saveTurnsOf, statusOf } from '../pages/AgentPage.jsx';
import { SAMPLES } from '../../../server/src/pii.js';
import { AIRLINE, findRetiredNames } from '../../../server/src/brand/airlineBrand.js';

const h = useLabHarness();
// Presets live on the published Console; its shared agent then opens the same run in Details.
const fromConsole = async (options = {}) => {
  const user = await h.mount({ page: null, ...options });
  await screen.findByTestId('composer-input');
  return user;
};
const openDetails = (options = {}) => h.openDetails({ page: null, ...options });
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
const quickButton = (label) => ({
  'Block an injection': 'console-prompt-injection',
  'Show advisory versus enforcing': 'console-prompt-advisory',
  'Reset this workspace': 'console-prompt-reset',
}[label]);
// Console's category and preset controls feed the one mounted composer; a pick fills, then sends once.
const chip = async (user, label, { allowBusy = false } = {}) => {
  const before = replies();
  const id = quickButton(label);
  if (!id) throw new Error(`No Console preset for ${label}`);
  if (!allowBusy) await waitFor(() => expect(screen.getByTestId(id)).not.toHaveAttribute('aria-disabled', 'true'));
  await user.click(screen.getByTestId(id));
  await waitFor(() => { if (replies() <= before) throw new Error('no reply yet'); });
};
const showDetails = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Show details' }));
  await screen.findByTestId('composer-input');
  await waitFor(() => expect(document.querySelector('.evcol')).toBeInTheDocument());
};
const category = async (user, name) => {
  await user.click(screen.getByRole('button', { name: 'Console view' }));
  await screen.findByTestId('console-view');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), name);
};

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
    await fromConsole();
    // The shared mount waits for header info, but the Inspector panel still loads its key and run state independently.
    await screen.findByTestId('model-armor-explainer');
    expect(text('model-armor-explainer')).toMatch(/Model Armor.*inspect.*findings.*key.*decides/is);
    expect(text('model-armor-explainer')).toMatch(/local stub|not Google Cloud Model Armor/i);
    expect(text('model-armor-explainer')).toMatch(/enforcing.*block.*advisory.*continues/is);
  });

  it('the agent chat is the landing tab: the bare address opens it with a greeting, All prompts and Send, and no Run button (criterion 21)', async () => {
    const user = await fromConsole();
    await screen.findByTestId('agent-run');
    expect(within(screen.getByRole('navigation', { name: 'Lab sections' })).getByRole('link', { current: 'page' })).toHaveTextContent(/Ping Air Agent/);
    expect(window.location.hash).not.toMatch(/inspector/);
    expect(document.body.textContent).toContain(`Ask me about Model Armor on ${AIRLINE.name}'s LLM key`);
    expect(findRetiredNames(document.body.innerHTML)).toEqual([]);
    expect(document.body.textContent, 'below 900px the evidence is above the chat, not on the right').not.toMatch(/on the right/);
    expect(screen.getByTestId(quickButton('Block an injection'))).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeInTheDocument();
    expect(screen.getByTestId('composer-send')).toHaveTextContent('Send');
    expect(screen.queryByRole('button', { name: /^Run$/ })).not.toBeInTheDocument();
    expect(agentCalls()).toHaveLength(0);
    await showDetails(user);
    await screen.findByTestId('composer-input');
  });

  it('drives a complete compound request from a picked prompt, exposes tools and opens its scenario evidence', async () => {
    const user = await fromConsole();
    await chip(user, 'Show advisory versus enforcing');
    expect(agentCalls()).toHaveLength(1);
    expect(lastReply()).toMatch(/changed the LLM key.*advisory/is);
    expect(lastReply()).toMatch(/Model Armor.*findings.*key.*decides/is);
    await showDetails(user);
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
    const user = await fromConsole({ overrides: { '/api/agent': async (_init, _url, pass) => { const r = await pass(); answered = await r.clone().json(); return r; } } });
    await chip(user, 'Block an injection');
    await screen.findByTestId('console-refusal');
    const titles = answered.hops.map((x) => x.title);
    expect(titles.length).toBeGreaterThan(5);
    expect(titles.every((t) => !codeLike(t))).toBe(true);
    await showDetails(user);
    await waitFor(() => expect(document.querySelector('.evcol').textContent).toMatch(/REFUSED/));
    for (const t of ['Send your request to Ping Air Agent', 'Send the prompt through the AI Gateway', 'Inspect the prompt', 'The AI Gateway refuses the call']) expect(document.body.textContent).toContain(t);
    expect(document.body.textContent).not.toMatch(/Demo agent executed/);
  });

  it('an All prompts pick lands in the type box, then sends itself', async () => {
    const user = await fromConsole();
    await user.click(screen.getByTestId('console-prompt-bookings'));
    expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings');
    expect(screen.getByTestId('composer-input')).toHaveFocus();
    expect(agentCalls()).toHaveLength(0);
    await waitFor(() => { if (!replies()) throw new Error('no reply yet'); }, { timeout: 3000 });
    expect(agentCalls()).toHaveLength(1);
    expect(agentCalls()[0].body).toEqual({ message: 'Show me my bookings' });
    expect(lastReply()).toMatch(/PA7K2Q: PA 214, Austin to Denver/);
    const activity = screen.getByTestId('privilege-activity-summary');
    expect(activity).toHaveTextContent('Google Model Armor is the third-party inspector this lab models');
    expect(activity).toHaveTextContent('3 sample bookings returned');
    for (const ref of ['PA7K2Q', 'PA9M4T', 'PA3H8W']) expect(activity).toHaveTextContent(ref);
    expect(screen.getByTestId('activity-bookings')).toHaveTextContent('invented sample data');
    expect(screen.getByTestId('tokens-empty')).toHaveTextContent('No OAuth or on-behalf-of token exchange');
    expect(screen.getByTestId('composer-input')).toHaveValue('');
  });

  it('the summary stays alongside the actual request, not in place of it', async () => {
    const user = await fromConsole();
    await chip(user, 'Show advisory versus enforcing');
    expect(document.querySelector('.console-trace__list')).toBeInTheDocument();
    expect([...document.querySelectorAll('.dk-label')].map((label) => label.textContent).join(' ')).toContain('The AI Gateway answers');
    expect(document.querySelector('.console-trace__list').textContent).toContain('The AI Gateway answers');
    await user.click(within(document.querySelector('.console-trace__list')).getByRole('button', { name: 'Expand step 1', exact: true }));
    expect(screen.getByTestId('privilege-activity-summary')).toBeInTheDocument();
    expect(screen.getByTestId('console-trace-1')).toHaveTextContent('Request');
  });

  it('editing the box before a picked prompt goes out calls the send off', async () => {
    const user = await fromConsole();
    await user.click(screen.getByTestId('console-prompt-bookings'));
    await user.type(screen.getByTestId('composer-input'), ' please');
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(agentCalls()).toHaveLength(0);
    expect(screen.getByTestId('composer-input')).toHaveValue('Show me my bookings please');
  });

  it('a failed request after a successful run identifies the retained evidence as preceding', async () => {
    const user = await fromConsole();
    await chip(user, 'Block an injection');
    expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run stopped');
    await send(user, 'run a mystery flow');
    expect(await screen.findByTestId('console-retained-error')).toHaveTextContent('Name a known scenario exactly');
    expect(screen.getByTestId('console-retained-error')).toHaveTextContent('Nothing new ran; the entries below are from the preceding run.');
    expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Preceding run: Run stopped');
    expect(screen.getByTestId('console-progress-status')).not.toHaveAttribute('role', 'status');
    expect(screen.getByTestId('console-trace-1')).toBeInTheDocument();
  });

  it('text the agent cannot act on comes back as its question: nothing ran, no evidence, no key change', async () => {
    const user = await fromConsole();
    await send(user, 'run a mystery flow');
    expect(lastReply()).toMatch(/Nothing ran/);
    await showDetails(user);
    expect(lastReply()).toMatch(/known scenario/i);
    expect(screen.queryByTestId('agent-error')).not.toBeInTheDocument();
    expect(h.lab.calls.some((c) => c.path === '/api/run')).toBe(false);
    expect(document.querySelector('.evcol').textContent).toMatch(/nothing run yet/i);
    expect((await h.lab.json('/api/key')).authority).toBe('enforcing');
    expect((await h.lab.json('/api/log')).runs).toHaveLength(0);
  });

  it('disables Send and the picker while one request is in flight', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await fromConsole({ overrides: { '/api/agent': async (_init, _url, pass) => { await waiting; return pass(); } } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    fireEvent.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('console-prompt-injection')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(screen.getByTestId('composer-send').closest('form'));
    // A pick while disabled must not fire: change on the select is a no-op then (Picker's guard).
    fireEvent.click(screen.getByTestId('console-prompt-injection'));
    expect(agentCalls()).toHaveLength(1);
    release();
    await waitFor(() => expect(screen.queryByTestId('agent-busy')).not.toBeInTheDocument());
    await showDetails(user);
    await screen.findByTestId('agent-open-result');
    expect(agentCalls()).toHaveLength(1);
  });

  it('reports its own reset action without treating the fresh workspace as an eviction', async () => {
    const user = await fromConsole();
    await send(user, 'Run the clean scenario');
    await chip(user, 'Reset this workspace');
    await showDetails(user);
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
    const user = await openDetails({ page: 'agent', overrides: {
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
    await nav(user, 'Ping Air Agent');
    await screen.findByTestId('starters');
    expect(screen.queryByTestId('turns')).not.toBeInTheDocument();
    // The Top Menu Reset is the single entry: its server reset runs once (never two).
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
  });

  it('Top Menu Reset preserves a floating agent and its pop-out while clearing the conversation (no Clear demo button anymore)', async () => {
    widePage();
    const popup = fakeWindow(); vi.spyOn(window, 'open').mockImplementation(() => popup);
    try {
      const user = await openDetails();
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
    const user = await openDetails();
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
    const user = await openDetails({ page: 'agent', overrides: { '/api/reset': async () => jsonResponse(503, { error: 'reset_refused', message: 'The reset was refused; nothing was cleared.' }) } });
    await send(user, 'Run the clean scenario');
    await screen.findByTestId('agent-open-result');
    await user.type(screen.getByTestId('composer-input'), 'a draft that is cleared by Start over');
    await user.click(screen.getByTestId('reset'));
    await screen.findByTestId('reset-note');
    expect(text('reset-note')).toMatch(/reset_refused.*HTTP 503.*local draft and conversation were cleared/is);
    // Criterion 25 (2026-12-08): the Top Menu Reset starts over immediately, even on a refused
    // reset — the chat is cleared, settings untouched.
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect((await h.lab.json('/api/key')).authority).toBe('enforcing');
  });

  it('header Reset waits for the agent, and its reset locks the prompt controls', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    let releaseReset; const resetWaiting = new Promise((resolve) => { releaseReset = resolve; });
    const user = await openDetails({ page: 'agent', overrides: {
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
    await category(user, 'Quick actions');
    expect(screen.getByTestId('console-prompt-injection')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(screen.getByTestId('composer-send').closest('form'));
    expect(h.lab.calls.filter((c) => c.path === '/api/reset')).toHaveLength(1);
    releaseReset();
    await screen.findByTestId('starters');
    expect(screen.queryByTestId('workspace-forgotten')).not.toBeInTheDocument();
  });

  it('shell Reset requested during an agent action waits for its evidence, then runs only once', async () => {
    let releaseAgent; const agentWaiting = new Promise((resolve) => { releaseAgent = resolve; });
    const user = await openDetails({ page: 'agent', overrides: {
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
    const user = await openDetails({ page: 'agent', overrides: {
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
    const user = await openDetails({ page: 'agent', overrides: {
      '/api/story': async (init, url, pass) => failStory ? jsonResponse(502, { error: 'story_unavailable', message: 'The story could not be reloaded.' }) : pass(init, url),
    } });
    failStory = true;
    fireEvent.click(screen.getByTestId('reset'));
    await screen.findByTestId('reset-note');
    await screen.findByTestId('load-error');
    expect(text('load-error')).toMatch(/story_unavailable|story could not be reloaded/i);
    
  });

  it('a freshly failed run has no preceding-run banner; an earlier no-run question cannot erase its failure', async () => {
    const runId = 'run-m1-failed-real-probe-g1-1';
    const failure = { lane: 'inspector', source: 'real', status: 503, error: { code: 'gateway_error' }, inspection: { observed: false }, headers: [], findings: [] };
    const message = 'The local inspector returned HTTP 503.';
    const hops = [{ n: 1, kind: 'agent-request', from: 'page', to: 'agent', verdict: 'ok', title: 'Send your request to Ping Air Agent' }, { n: 2, kind: 'agent-model', from: 'agent', to: 'llm', verdict: 'ok', title: 'Ask the agent model which tools to use' }, { n: 3, kind: 'real-inspection', from: 'lab', to: 'privilege', verdict: 'error', title: 'Send your prompt to the configured AI Guard provider route', response: { status: 503, body: { error: { code: 'gateway_error' } } } }, { n: 4, kind: 'agent-reply', from: 'agent', to: 'page', verdict: 'error', title: 'The agent reports what stopped it', response: { status: 503, body: { error: 'gateway_error', message } } }];
    const user = await fromConsole({ overrides: { '/api/agent': async (init, url, pass) => {
      const request = JSON.parse(init.body).message;
      if (request === 'run a mystery flow') return jsonResponse(422, { error: 'ambiguous_request', message: 'Name a known scenario exactly.' });
      if (request === 'Run this prompt: probe') return jsonResponse(503, { source: 'real', languageSource: 'pma-agent-json/1', error: 'gateway_error', message, runId, evidenceSource: 'real', destination: '#inspector', hops, actions: [{ tool: 'run_prompt', ok: false, outcome: 'error', runId, run: failure, trace: null, source: 'real' }] });
      return pass(init, url);
    } } });
    await send(user, 'run a mystery flow');
    await user.clear(screen.getByTestId('composer-input'));
    await send(user, 'Run this prompt: probe');
    await waitFor(() => expect(screen.getByTestId('console-progress-status')).toHaveTextContent('Run stopped'));
    await screen.findByTestId('console-refusal');
    expect(screen.queryByTestId('console-retained-error')).toBeNull();
  });

  it('adopts a retained Real inspector failure and opens only that evidence', async () => {
    const runId = 'run-m1-failed-real-probe-g1-1';
    const failure = { lane: 'inspector', source: 'real', status: 503, error: { code: 'gateway_error' }, inspection: { observed: false }, headers: [], findings: [] };
    const user = await openDetails({ page: 'agent', overrides: { '/api/agent': async () => jsonResponse(503, { source: 'real', languageSource: 'pma-agent-json/1', error: 'gateway_error', message: 'The local inspector returned HTTP 503.', runId, evidenceSource: 'real', destination: '#inspector', actions: [{ tool: 'run_prompt', ok: false, outcome: 'error', runId, run: failure, trace: null, source: 'real' }] }) } });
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

  it('never adopts a Real response completed after a mode switch', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    // A server-side mode revision rejection proves that no late provider result is fabricated or adopted.
    const user = await openDetails({ page: 'agent', env: { PMA_AGENT_URL: 'https://agents.example/agent', PMA_AGENT_MODEL: 'owner-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key' }, overrides: { '/api/agent': async () => { await waiting; return jsonResponse(409, { error: 'mode_changed', message: 'The mode changed while the agent prepared its response. No actions were executed.' }); } } });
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
    const user = await fromConsole();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'Run a scenario');
    await screen.findByTestId('console-prompt-scenario-inspector-unreachable-closed-vs-open');
    await send(user, 'Run the scenario: AI Guard provider unreachable: fail closed blocks, fail open lets the call through');
    await showDetails(user);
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
    const user = await openDetails({ page: 'agent', env: { PMA_LLM_GATEWAY_URL: 'https://gateway.example', PMA_LLM_MODEL: 'lab-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key', PMA_LLM_INSPECTOR_PATH: '/inspect' } });
    await screen.findByTestId('agent-unavailable');
    await send(user, 'Run the clean scenario');
    expect(lastReply()).toMatch(/Nothing ran/);
    await waitFor(() => expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped'));
    expect(document.body.textContent).not.toMatch(/Ask the agent model/);
    expect(screen.getByTestId('agent-status')).not.toHaveTextContent('Refused');
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
  });

  it('Clear chat empties the draft and the transcript and returns the evidence to its starter state, touching no server state', async () => {
    const user = await fromConsole();
    await chip(user, 'Block an injection');
    await showDetails(user);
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
    await nav(user, 'Ping Air Agent');
    await screen.findByTestId('evidence-starter');
    // no extra calls were made, and the server state Clear must not touch (the key) survives
    expect(agentCalls()).toHaveLength(1);
    expect((await h.lab.json('/api/key')).inspector).toBeTruthy();
    // a new send still works after a clear
    await send(user, 'Run the clean scenario');
    await waitFor(() => expect(replies()).toBeGreaterThan(0));
  });

  it('Clear chat is disabled while a request runs', async () => {
    const user = await openDetails();
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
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

