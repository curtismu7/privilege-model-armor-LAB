import { describe, expect, it } from 'vitest';
import { fireEvent, within } from '@testing-library/react';
import { screen, text, useLabHarness, waitFor } from './util.jsx';
import { jsonResponse } from './harness.js';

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
const chip = async (user, name) => {
  const before = replies();
  await user.click(screen.getByRole('button', { name }));
  await waitFor(() => { if (replies() <= before) throw new Error('no reply yet'); });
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

  it('the agent chat is the landing tab: the bare address opens it with a greeting, Try one chips, All prompts and Send, and no Run button (criterion 21)', async () => {
    await h.mount({ page: null });
    await screen.findByTestId('agent-run');
    expect(within(screen.getByRole('navigation', { name: 'Lab sections' })).getByRole('link', { current: 'page' })).toHaveTextContent(/Demo agent/);
    expect(window.location.hash).not.toMatch(/inspector/);
    expect(document.body.textContent).toMatch(/Ask me about Model Armor on AirGuard Airlines's LLM key/);
    expect(screen.getByRole('button', { name: 'Block an injection' })).toBeInTheDocument();
    expect(screen.getByTestId('wtt-select')).toBeInTheDocument();
    expect(screen.getByTestId('composer-send')).toHaveTextContent('Send');
    expect(screen.queryByRole('button', { name: /^Run$/ })).not.toBeInTheDocument();
    expect(agentCalls()).toHaveLength(0);
  });

  it('drives a complete compound request from a chip that sends at once, exposes tools and opens its scenario evidence', async () => {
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

  it('an All prompts pick sends at once through the same handler, like a chip', async () => {
    const user = await h.mount({ page: 'agent' });
    await screen.findByTestId('prompt-scenario-clean-prompt-passes');
    const before = replies();
    fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'scenario-clean-prompt-passes' } });
    await waitFor(() => { if (replies() <= before) throw new Error('no reply yet'); });
    expect(agentCalls()).toHaveLength(1);
    expect(agentCalls()[0].body).toEqual({ message: 'Run the scenario: A clean prompt passes through the inspector' });
    expect(lastReply()).toMatch(/A clean prompt passes through the inspector/);
    await waitFor(() => expect(document.querySelector('.evcol').textContent).toMatch(/ALLOWED/));
    expect(user).toBeTruthy();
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

  it('disables Send, the chips and the picker while one request is in flight', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async (_init, _url, pass) => { await waiting; return pass(); } } });
    await user.type(screen.getByTestId('composer-input'), 'Run the clean scenario');
    fireEvent.click(screen.getByTestId('composer-send'));
    await screen.findByTestId('agent-busy');
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Block an injection' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('wtt-select')).toBeDisabled();
    fireEvent.submit(screen.getByTestId('composer-send').closest('form'));
    fireEvent.click(screen.getByRole('button', { name: 'Block an injection' }));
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

  it('in Real with the agent lane not configured, a sent request says plainly that nothing ran and draws no model call (review B1)', async () => {
    const user = await h.mount({ page: 'agent', env: { PMA_LLM_GATEWAY_URL: 'https://gateway.example', PMA_LLM_MODEL: 'lab-model', PMA_LLM_VIRTUAL_KEY: 'never-render-this-agent-key', PMA_LLM_INSPECTOR_PATH: '/inspect' } });
    await screen.findByTestId('agent-unavailable');
    await send(user, 'Run the clean scenario');
    expect(lastReply()).toMatch(/Nothing ran/);
    await waitFor(() => expect(screen.getByTestId('now-line')).toHaveAttribute('data-state', 'stopped'));
    expect(document.body.textContent).not.toMatch(/Ask the agent model/);
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
  });
});
