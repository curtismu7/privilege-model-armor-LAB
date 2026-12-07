import { useCallback, useEffect, useRef, useState } from "react";
import { clearScenarioHash } from "../nav.js";
import { queueConversationReset } from "../conversationLifecycle.jsx";
import { markWorkspaceUnused, onWorkspaceForgotten } from "../workspace.js";
import { getInfo, getObservability, getStory, postGeminiLive, postReset, postRun, postScenario, setMode } from "../api";

const say = (r, what) => r.body?.message || `${what} failed (HTTP ${r.status})`;

/**
 * The lab's one data hook. It holds the info (source, realAvailable, the banner), the story and talk track for the picked vertical, and the last run
 * (so a visitor can leave the AI Guard page and come back to it) with the record the run left behind. The vertical starts as null: the first load sends
 * NO vertical, so the server answers with the configured customer vertical and cast (a default here would turn "none" into "retail" and hide them). `switchMode` is the rule 19 toggle: POST
 * /api/mode with exactly { source }, then every piece of data is loaded again. `epoch` goes up on a switch or a new vertical so a page starts over;
 * a confirmed Reset keeps the epoch so only the agent can preserve its floating or pop-out placement, and advances `conversationEpoch` to clear it.
 * Forget/mode/vertical invalidation still uses `epoch`, so those paths retain their existing remount semantics.
 */
export default function useLab() {
  const [vertical, setVerticalState] = useState(null);
  const [info, setInfo] = useState(null);
  const [story, setStory] = useState(null);
  const [error, setError] = useState(null);
  const [modeError, setModeError] = useState(null);
  const [last, setLast] = useState(null); // { kind: "live" | "scenario", result, scenario?, runId, trace } or null before any run
  const [obs, setObs] = useState(null); // the run-observability answer for the last run
  const [obsRunId, setObsRunId] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyCount = useRef(0);
  const startWork = () => { busyCount.current += 1; setBusy(true); };
  const finishWork = () => { busyCount.current = Math.max(0, busyCount.current - 1); setBusy(busyCount.current > 0); };
  const evidenceSeq = useRef(0);
  const clearEvidence = useCallback(() => { evidenceSeq.current += 1; lastRef.current = null; setLast(null); setObs(null); setObsRunId(null); }, []);
  const blankObs = useCallback(() => { setObs(null); setObsRunId(null); }, []);
  const [forgotten, setForgotten] = useState(false); // the server forgot this tab's workspace (see workspace.js)
  const [epoch, setEpoch] = useState(0);
  const [invalidationEpoch, setInvalidationEpoch] = useState(0);
  const [conversationEpoch, setConversationEpoch] = useState(0);
  const lastRef = useRef(null); // lets the eviction callback distinguish the discarded previous run from a still-running request
  const workRef = useRef(Promise.resolve()); // server actions and resets finish in order; a late action must not overtake Reset
  const enqueue = (request) => { const operation = workRef.current.catch(() => {}).then(request); workRef.current = operation.catch(() => {}); return operation; };
  useEffect(() => { lastRef.current = last; }, [last]);
  const seq = useRef(0);
  const verticalRef = useRef(vertical); // the forgotten-workspace handler reads the CURRENT vertical without re-subscribing on every change
  useEffect(() => { verticalRef.current = vertical; }, [vertical]);

  const load = useCallback(async (v) => {
    const mine = ++seq.current; // a late answer for a vertical or a mode the visitor has left is dropped
    const [i, s] = await Promise.all([getInfo(), getStory(v)]);
    if (mine !== seq.current) return;
    const bad = [i, s].find((r) => !r.ok);
    if (bad) { setError(say(bad, "Loading the lab")); return; }
    setError(null); setInfo(i.body); setStory(s.body);
    if (s.body.vertical && s.body.vertical !== v) setVerticalState(s.body.vertical); // the configured vertical wins on the first load
  }, []);

  useEffect(() => { load(undefined); }, [load]);
  // The server made a new lab for an id this tab had already used: discard older evidence and reload the defaults. A run whose own answer discovers
  // the eviction keeps its fresh result, even when that answer arrives after the reload; any other old result is dropped by the response guard below.
  // Subscribed once: the handler reads the vertical through a ref, so switching verticals does not tear the subscription down and put it back.
  useEffect(() => onWorkspaceForgotten(() => { clearScenarioHash(); queueConversationReset(); setForgotten(true); setLast(null); lastRef.current = null; blankObs(); setEpoch((n) => n + 1); setInvalidationEpoch((n) => n + 1); setConversationEpoch((n) => n + 1); load(verticalRef.current ?? undefined); }), [load, blankObs]);
  const setVertical = useCallback((v) => { clearScenarioHash(); queueConversationReset(); blankObs(); setVerticalState(v); setEpoch((n) => n + 1); setInvalidationEpoch((n) => n + 1); load(v); }, [load, blankObs]);

  // Rule 19: the server decides. A 409 (Real not available) is shown as the server worded it; nothing else changes.
  const switchMode = useCallback(async (source) => {
    if (source === info?.source) return { ok: true, unchanged: true }; // pressing the mode that is already active changes nothing: no request, no reload, no lost run
    const r = await setMode(source);
    if (!r.ok) { setModeError(r.body?.message || `The mode did not change (HTTP ${r.status})`); return { ok: false, message: r.body?.message }; }
    clearScenarioHash(); queueConversationReset(); setModeError(null); clearEvidence(); setBusy(false); setEpoch((n) => n + 1); setInvalidationEpoch((n) => n + 1);
    await load(vertical ?? undefined);
    return { ok: true };
  }, [load, vertical, info, clearEvidence]);

  const refreshObs = useCallback(async (runId, ticket) => {
    const r = await getObservability(runId ? { runId } : undefined);
    if (ticket !== evidenceSeq.current) return false;
    setObs(r.ok ? r.body : { record: { error: r.body?.error || "run_observability_failed", message: r.body?.message || `HTTP ${r.status}` }, streams: [] });
    setObsRunId(runId || null);
    return true;
  }, []);

  // A run is data, a refusal included. A retained Real failure is both: its response and evidence are shown, and { ok: false } keeps the error alert.
  const runLive = useCallback((prompt) => enqueue(async () => {
    const ticket = ++evidenceSeq.current;
    setAttempt(ticket); setLast(null); setObs(null); setObsRunId(null); startWork();
    try {
      const r = await postRun(prompt);
      if (ticket !== evidenceSeq.current) return { ok: false, stale: true };
      const retainedFailure = !r.ok && r.body?.source === "real" && typeof r.body.runId === "string";
      if (!r.ok && !retainedFailure) return { ok: false, status: r.status, message: say(r, "The run"), code: r.body?.error };
      if (lastRef.current) return { ok: false, stale: true }; // a different run completed while this one was in flight
      const { runId, trace, ...result } = r.body;
      const next = { kind: result.source === "real" ? "real-inspector" : "live", result: retainedFailure ? { ...result, error: { code: result.error, message: result.message } } : result, runId, trace };
      lastRef.current = next; setLast(next);
      if (!await refreshObs(runId, ticket)) return { ok: false, stale: true };
      return retainedFailure ? { ok: false, status: r.status, message: say(r, "The run"), code: r.body?.error } : { ok: true };
    } finally { finishWork(); }
  }), [refreshObs]);

  const runScenario = useCallback((id) => enqueue(async () => {
    const ticket = ++evidenceSeq.current;
    setAttempt(ticket); setLast(null); setObs(null); setObsRunId(null); startWork();
    try {
      const r = await postScenario(id);
      if (ticket !== evidenceSeq.current) return { ok: false, stale: true };
      if (!r.ok) return { ok: false, status: r.status, message: say(r, "The scenario"), code: r.body?.error };
      if (lastRef.current) return { ok: false, stale: true };
      const { runId, ...scenario } = r.body;
      const next = { kind: "scenario", id, scenario, runId };
      lastRef.current = next; setLast(next);
      await refreshObs(runId, ticket);
      return { ok: true };
    } finally { finishWork(); }
  }), [refreshObs]);

  const runRealGemini = useCallback((turns) => enqueue(async () => {
    const ticket = ++evidenceSeq.current;
    setAttempt(ticket); setLast(null); setObs(null); setObsRunId(null); startWork();
    try {
      const r = await postGeminiLive({ turns });
      if (ticket !== evidenceSeq.current) return { ok: false, stale: true };
      const retainedFailure = !r.ok && r.body?.source === "real" && typeof r.body.runId === "string";
      if (!r.ok && !retainedFailure) return { ok: false, status: r.status, message: say(r, "The Real session"), code: r.body?.error };
      if (lastRef.current) return { ok: false, stale: true };
      const { runId, trace, ...result } = r.body;
      const next = { kind: "real-gemini", result: retainedFailure ? { ...result, error: { code: result.error, message: result.message } } : result, runId, trace };
      lastRef.current = next; setLast(next);
      if (!await refreshObs(runId, ticket)) return { ok: false, stale: true };
      return retainedFailure ? { ok: false, status: r.status, message: say(r, "The Real session"), code: r.body?.error } : { ok: true, runId };
    } finally { finishWork(); }
  }), [refreshObs]);

  // Joins an agent request to the run API's evidence sequence. runAgent owns one ticket through adoption or abandonment.
  const runAgent = useCallback((request) => {
    const ticket = ++evidenceSeq.current;
    setAttempt(ticket); setLast(null); lastRef.current = null; setObs(null); setObsRunId(null); startWork();
    return enqueue(() => request(ticket)).finally(finishWork);
  }, []);
  const abandonAgent = useCallback(() => clearEvidence(), [clearEvidence]); // invalidate adoption too; the discarded request still owns the queue until it settles

  // The agent executes on the server but adopts that same run and observability record here. No second request, no duplicate run.
  // runAgent owns the whole operation, including adoption; its counted lock settles after RefreshObs too.
  const adoptAgentResult = useCallback(async (body, ticket) => {
    if (ticket !== evidenceSeq.current) return { ok: false, stale: true };
    const action = [...(body.actions || [])].reverse().find((a) => a.runId === body.runId);
    if (!action) return { ok: false, stale: true };
    if (action.tool === "run_scenario") {
      const { runId, ...scenario } = action.scenario;
      const next = { kind: "scenario", id: scenario.id, scenario, runId: body.runId };
      lastRef.current = next; setLast(next);
    } else {
      const next = { kind: action.source === "real" ? "real-inspector" : "live", result: action.run, runId: body.runId, trace: action.trace };
      lastRef.current = next; setLast(next);
    }
    return { ok: await refreshObs(body.runId, ticket) };
    // runAgent's surrounding operation holds the busy lock through this evidence refresh.
  }, [refreshObs]);

  const resetRef = useRef(null);
  const reset = useCallback(async (reason = "reset") => {
    // Shell Reset remains available during a run, but waits behind the server-side action. A late action cannot overtake it.
    // Clear locks through composer.running. Repeated activation of the same entry point shares one request: only one POST /reset.
    const pending = resetRef.current;
    if (pending) { const result = await pending; return !result.ok || result.reason === reason ? result : { ...result, reason, duplicate: true }; }
    setForgotten(false); startWork();
    const operation = enqueue(async () => {
      const r = await postReset();
      if (!r.ok) return { ok: false, reason, status: r.status, error: r.body?.error || "reset_failed", message: r.body?.message || `Reset failed (HTTP ${r.status}).` };
      markWorkspaceUnused(); // only a confirmed reset makes this tab's next workspace deliberately fresh
      clearScenarioHash(); // the address may still name a scenario: Reset takes it out, so the page that opens again does not run it again
      // Clear saved shown text even when AgentPage is not mounted; its resume hook must not bring it back on return.
      queueConversationReset();
      setForgotten(false); clearEvidence(); setEpoch((n) => n + 1); setConversationEpoch((n) => n + 1);
      void load(vertical ?? undefined); // a supplemental load gets its own named error; it cannot delay or reverse a confirmed reset result
      return { ok: true, reason };
    }).finally(() => { resetRef.current = null; finishWork(); });
    resetRef.current = operation;
    return operation; // repeat callers report their own reason without issuing another POST
  }, [load, vertical, clearEvidence]);

  const reload = useCallback(() => load(vertical ?? undefined), [load, vertical]);
  return { vertical, setVertical, info, story, source: info?.source || null, error, modeError, forgotten, dismissForgotten: () => setForgotten(false), last, obs: obsRunId && obsRunId === last?.runId ? obs : null, busy, attempt, epoch, invalidationEpoch, conversationEpoch, reload, switchMode, runLive, runRealGemini, runScenario, runAgent, abandonAgent, adoptAgentResult, reset };
}
