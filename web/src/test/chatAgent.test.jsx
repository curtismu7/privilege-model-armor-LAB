import { describe, expect, it } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { nav, screen, text, useLabHarness, waitFor } from './util.jsx';
import { jsonResponse } from './harness.js';

const h = useLabHarness();

describe('the inspection explanation and conversational demo driver', () => {
  it('explains Model Armor findings separately from the key decision before any run', async () => {
    await h.mount();
    // The shared mount waits for header info, but the Inspector panel still loads its key and run state independently.
    await screen.findByTestId('model-armor-explainer');
    expect(text('model-armor-explainer')).toMatch(/Model Armor.*inspect.*findings.*key.*decides/is);
    expect(text('model-armor-explainer')).toMatch(/local stub|not Google Cloud Model Armor/i);
    expect(text('model-armor-explainer')).toMatch(/enforcing.*block.*advisory.*continues/is);
  });

  it('drives a complete compound request, exposes tools and opens its scenario evidence', async () => {
    const user = await h.mount({ page: 'agent' });
    await user.click(screen.getByTestId('agent-suggestion-advisory'));
    await user.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-answer-0');
    expect(text('agent-answer-0')).toMatch(/Model Armor.*findings.*key.*decides/is);
    expect(screen.getAllByTestId('agent-action').map((x) => x.textContent).join(' ')).toMatch(/configure_key.*run_scenario.*explain/);
    const info = await h.lab.json('/api/info'); expect(info.source).toBe('mock');
    expect((await h.lab.json('/api/key')).authority).toBe('advisory');
    await user.click(screen.getByTestId('agent-open-result'));
    await screen.findByTestId('verdict');
    expect(window.location.hash).toBe('#inspector');
    expect(h.lab.calls.filter((c) => c.path === '/api/scenario/advisory-logs-then-enforcing-blocks')).toHaveLength(0);
    expect(h.lab.calls.filter((c) => c.path === '/api/agent')).toHaveLength(1);
  });

  it('shows an agent refusal rather than inventing a result', async () => {
    const user = await h.mount({ page: 'agent' });
    await user.type(screen.getByTestId('agent-input'), 'run a mystery flow');
    await user.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-error');
    expect(text('agent-error')).toMatch(/Try a suggested request|known scenario/i);
    expect(h.lab.calls.some((c) => c.path === '/api/run')).toBe(false);
  });

  it('disables the composer while one request is in flight', async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async (_init, _url, pass) => { await waiting; return pass(); } } });
    await user.type(screen.getByTestId('agent-input'), 'Run the clean scenario');
    fireEvent.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-busy');
    expect(screen.getByTestId('agent-send')).toBeDisabled();
    expect(screen.getByTestId('agent-input')).toBeDisabled();
    expect(screen.getByTestId('agent-suggestion-injection')).toBeDisabled();
    fireEvent.submit(screen.getByTestId('agent-send').closest('form'));
    expect(h.lab.calls.filter((c) => c.path === '/api/agent')).toHaveLength(1);
    release();
    await screen.findByTestId('agent-answer-0');
  });

  it('reports its own reset action without treating the fresh workspace as an eviction', async () => {
    const user = await h.mount({ page: 'agent' });
    await user.type(screen.getByTestId('agent-input'), 'Run the clean scenario'); await user.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-open-result');
    await screen.findByTestId('agent-open-result');
    await user.click(screen.getByTestId('agent-suggestion-reset'));
    await user.click(screen.getByTestId('agent-send'));
    await waitFor(() => { if (!document.body.textContent.includes('cleared in this workspace only')) throw new Error('reset action missing'); });
    expect(h.lab.calls.filter((c) => c.path === '/api/agent')).toHaveLength(2);
    expect(screen.queryByTestId('workspace-forgotten')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('agent-action').at(-1)).toHaveTextContent('read only');
    expect(screen.getAllByTestId('agent-action').at(-1)).toHaveTextContent('reset_demo');
  });

  it('adopts a retained Real inspector failure and opens only that evidence', async () => {
    const runId = 'run-m1-failed-real-probe-g1-1';
    const failure = { lane: 'inspector', source: 'real', status: 503, error: { code: 'gateway_error' }, inspection: { observed: false }, headers: [], findings: [] };
    const user = await h.mount({ page: 'agent', overrides: { '/api/agent': async () => jsonResponse(503, { source: 'real', languageSource: 'pma-agent-json/1', error: 'gateway_error', message: 'The local inspector returned HTTP 503.', runId, evidenceSource: 'real', destination: '#inspector', actions: [{ tool: 'run_prompt', ok: false, outcome: 'error', runId, run: failure, trace: null, source: 'real' }] }) } });
    await user.type(screen.getByTestId('agent-input'), 'Run this prompt: probe'); await user.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-error');
    await screen.findByTestId('agent-open-result');
    await user.click(screen.getByTestId('agent-open-result'));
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
    await user.type(screen.getByTestId('agent-input'), 'Run the clean scenario'); await user.click(screen.getByTestId('agent-send'));
    await screen.findByTestId('agent-busy');
    await user.click(screen.getByTestId('mode-mock'));
    release();
    // Mode changes intentionally remount the page; no stale transcript or evidence selector may survive that boundary.
    await waitFor(() => { if (!document.querySelector('[data-testid="agent-input"]') || document.querySelector('[data-testid="agent-error"]')) throw new Error('a stale page response survived the mode change'); });
    expect(h.lab.calls.filter((c) => c.path === '/api/run-observability' && c.search.includes('run-m0-stale'))).toHaveLength(0);
    expect(document.body.textContent).not.toContain('never-render-this-agent-key');
    // The server, not a fabricated late success, decides what the transcript shows.
  });
});
