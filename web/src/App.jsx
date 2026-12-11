import { useCallback, useEffect, useRef, useState } from "react";
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import AboutDialog from "./about/AboutDialog.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";
import PresenterSay from "./components/PresenterSay.jsx";
import useLab from "./hooks/useLab";
import InspectorPage from "./pages/InspectorPage.jsx";
import AgentPage from "./pages/AgentPage.jsx";
import GeminiPage from "./pages/GeminiPage.jsx";
import VertexPage from "./pages/VertexPage.jsx";
import DiagramPage from "./pages/DiagramPage.jsx";
import StoriesPage from "./pages/StoriesPage.jsx";
import LimitsPage from "./pages/LimitsPage.jsx";
import { apiUrl } from "./api";
import { visible } from "./safeText";
import { pageFromHash, shortcutTarget } from "./nav.js";

// The agent chat is the first tab and the page the lab opens on (final UI standard criterion 21; owner 2026-12-05: the chat is the primary driver).
// `short` is the label a narrow bar shows; the full name stays the accessible name.
export const PAGES = [
  { id: "agent", label: "Ping Air Agent", short: "Agent", View: AgentPage },
  { id: "inspector", label: "AI Guard", View: InspectorPage },
  { id: "gemini", label: "Gemini Live", short: "Gemini", View: GeminiPage },
  { id: "vertex", label: "Vertex AI", short: "Vertex", View: VertexPage },
  { id: "diagram", label: "Diagram", View: DiagramPage },
  { id: "stories", label: "Stories and talk track", short: "Stories", View: StoriesPage },
  { id: "limits", label: "Limits (UNVERIFIED)", short: "Limits", View: LimitsPage },
];
// The Real-or-mock modal reports actual mode. Availability is independent per Real lane and scenarios always stay Mock.
export const MODE_LINES = {
  mock: "Everything here is simulated: the AI Guard providers are lab stubs, with no Google Cloud Model Armor, Azure AI Content Safety, Amazon Bedrock Guardrails, Gemini Live, Vertex AI, Google Cloud service account, gateway, LLM provider or network call. Only the 2026-11-21 release notes are sourced, and the Gemini Live and Vertex AI pages repeat what Ping's 2026-11-23 deck says, unchecked; everything else is UNVERIFIED, this lab's own model.",
  real: "REAL: only the independently configured AI Guard provider, Gemini and agent routes make outbound calls. Returned HTTP/WebSocket data is observed response evidence, not a product log. Real agent tool calls are validated first. Mock scenarios remain simulated; teaching-key controls remain simulated too. An unconfigured lane stays unavailable, and no content inspection, usage or audit is inferred where the wire supplies none.",
};
// One line per page above the content.
const PAGE_INTRO = {
  inspector: "The key holds one AI Guard provider and an authority cap. Model Armor supplies inspection findings; the key’s authority and failure policy determine what the modeled gateway does with them. Run a scenario or your own prompt, then examine the decision, findings, call path and evidence left behind.",
  agent: (cast) => `${cast?.castBrand && cast?.castApp ? `${visible(cast.castBrand)} runs ${visible(cast.castApp)} through one LLM key with Model Armor on it. ` : ""}Ask Ping Air Agent in your own words or pick a prompt: it can explain Model Armor, change the key, run a scenario or your own prompt. The lab validates and runs every action, and the evidence shows each call. A Real failure never becomes a Mock success.`,
  gemini: "A Gemini Live session over a WebSocket: the gateway authenticates the virtual key, controls the model, meters and audits each turn, and does not inspect the content. Run a scenario or open your own session.",
  vertex: "A key with no stored credential: the gateway's attached service account reaches Vertex AI, and policy and accounting still apply. Run a scenario or make your own call.",
  diagram: "The flow from the app through the AI Gateway's AI Guard to the key's provider, drawn from diagram-studio data. Drag the boxes, Simulate the arrows, Reset puts everything back.",
  stories: "Eleven stories as data, told for an invented company. Each one opens the scenario it teaches. The talk track is the script behind them.",
  limits: "Exactly what the release notes say, and what is this lab's own model.",
};
// The subject line every page opens with: Model Armor is a content inspector that examines
// prompts and model responses and supplies findings (prompt injection, sensitive data, harmful
// content, a malicious URL). This lab models it with deterministic rules, not Google Cloud
// Model Armor; UNVERIFIED for detection behavior.
const SUBJECT = 'Model Armor: a content inspector for prompts and responses. It reports findings (prompt injection, sensitive data, harmful content, a malicious URL); the LLM key’s policy decides what happens next. This lab models its behavior with fixed rules, not Google Cloud Model Armor — detection categories and enforcement behavior are UNVERIFIED lab models.';
// Which talk-track items the presenter sees on each page (ids from the server's talkTrack). The AI Guard page shows the story of the scenario in view.
const PRESENTER_TALK = { agent: ["demo-agent"], gemini: ["gemini-live-path"], vertex: ["vertex-ai-attached-service-account"], diagram: ["what-is-simulated-and-what-is-not"], limits: ["what-is-simulated-and-what-is-not"], stories: ["before-you-start"] };
const THEME_KEY = "pma.theme";
const FONT_KEY = "pma.font";
const THEMES = ["auto", "light", "dark"];
function initialTheme() { try { const v = localStorage.getItem(THEME_KEY); if (THEMES.includes(v)) return v; } catch { /* storage blocked */ } return "auto"; }
function initialFont() { try { const f = localStorage.getItem(FONT_KEY); return ["S", "M", "L"].includes(f) ? f : "M"; } catch { return "M"; } }

export default function App() {
  const [agentConsole, setAgentConsole] = useState(null);
  const agentDispatchRef = useRef(null);
  const lab = useLab();
  const [page, setPage] = useState(pageFromHash);
  const [presenter, setPresenter] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [theme, setTheme] = useState(initialTheme);
  const [fontStep, setFontStep] = useState(initialFont);
  const [resetMsg, setResetMsg] = useState("");

  useEffect(() => { if (theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { applyFontSize(fontStep); try { localStorage.setItem(FONT_KEY, fontStep); } catch { /* not remembered */ } }, [fontStep]);
  useEffect(() => { const on = () => { const next = pageFromHash(); if (next !== "agent") setAgentConsole(null); setPage(next); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  useEffect(() => {
    // P toggles presenter mode, Escape leaves it. Never while typing or on a control, never with a modifier (Ctrl+P prints), never on key repeat.
    const on = (e) => {
      const act = shortcutTarget(e);
      if (act === "toggle") setPresenter((v) => !v);
      else if (act === "leave") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const pickTheme = (next) => { try { if (next === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next); } catch { /* not remembered */ } setTheme(next); };
  const select = (id) => { if (id !== "agent") setAgentConsole(null); setPage(id); try { window.history.replaceState(null, "", `#${id}`); } catch { /* ignore */ } };
  const onConsoleView = useCallback((view, kitExtra) => {
    setAgentConsole({ view, ...kitExtra }); // kit-extra contains Console/Details switches only, never back into Console props.
  }, []);
  const reset = useCallback(async (reason = "reset") => {
    // Cancels an unsent preset or post-click draft before state invalidates ordinary generation work.
    agentDispatchRef.current?.();
    if (!lab.busy) setResetMsg("");
    const result = await lab.reset(reason);
    const success = result.reason === "agent-clear" ? "Demo cleared: this workspace is back to its default key and no run is shown." : "Reset: the key is back to its default AI Guard provider, enforcing and failing closed, the lab clock is at zero, the last run is cleared and the diagram is back in place.";
    const failure = result.reason === "agent-clear" || (result.reason === "reset" && page !== "agent")
      ? `${result.reason === "agent-clear" ? "Clear demo" : "Reset"} failed: ${result.error} (HTTP ${result.status}). ${result.message} The prompt, response and evidence were kept.`
      : `Reset failed: ${result.error} (HTTP ${result.status}). ${result.message} The server key and run were not reset; the local draft and conversation were cleared.`;
    setResetMsg(result.ok ? success : failure);
  }, [lab.reset, lab.busy, page]);
  const resetLatest = useRef(reset);
  resetLatest.current = reset;

  // TopMenu.nav owns phone navigation and closes its sheet. Do not toggle it a second time here.
  const { source, story, info } = lab;
  // The desktop bar keeps its full names on short labels; TopMenu.nav supplies the same destinations in the phone sheet.
  const tabLinks = PAGES.map((p) => (
    <a key={p.id} href={`#${p.id}`} aria-label={p.short ? p.label : undefined} title={p.short ? p.label : undefined} aria-current={page === p.id ? "page" : undefined} onClick={(e) => { e.preventDefault(); select(p.id); }}>
      <span className={p.short ? "nav-label__full" : undefined}>{p.label}</span>
      {p.short && <span className="nav-label__short" aria-hidden="true">{p.short}</span>}
    </a>
  ));
  // Until the server has answered, no mode is claimed and Real is not offered.
  const realOff = info ? info.realAvailable === false : false;
  const realWhy = info?.realReason || "Real is not available. Mock keeps working.";
  const verticals = story ? story.verticals.map((v) => v.id) : ["airlines"];
  const vertical = lab.vertical || story?.vertical || "airlines";
  const View = PAGES.find((p) => p.id === page).View;
  const sc = lab.last?.scenario ? story?.stories.find((s) => s.scenario === lab.last.scenario.id) : null;
  const say = !story ? [] : page === "inspector" ? story.talkTrack.filter((x) => x.id === (sc ? sc.id : "before-you-start")) : story.talkTrack.filter((x) => (PRESENTER_TALK[page] || []).includes(x.id));

  const pageContent = <>
    {lab.modeError && <p className="field-error" role="alert" data-testid="mode-error-banner">{lab.modeError}</p>}
    {lab.error && <div className="field-error" role="alert" data-testid="load-error">
      <p>Could not load the lab ({lab.error}). Is the server running?</p>
      <button type="button" onClick={lab.reload} data-testid="retry">Try again</button>
    </div>}
    <p className={resetMsg ? "reset-note" : "sr-only"} role={/^(Clear demo|Reset) failed/.test(resetMsg) ? "alert" : "status"} aria-live="polite" data-testid={resetMsg.startsWith("Demo cleared") ? "agent-key-restored" : resetMsg.startsWith("Clear demo failed") ? "agent-clear-error" : "reset-note"}>{resetMsg}</p>
    {!presenter && page !== "agent" && <div className="page-head">{page === "inspector" && <p className="head__what" data-testid="head-what">{visible(SUBJECT)}</p>}<p className="head__intro" data-testid="head-intro">{page === "inspector" && story?.cast?.castBrand ? `${visible(story.cast.castBrand)} runs ${visible(story.cast.castApp)} through one LLM key. ${PAGE_INTRO.inspector}` : typeof PAGE_INTRO[page] === "function" ? PAGE_INTRO[page](story?.cast) : PAGE_INTRO[page]}</p></div>}
    {presenter && <PresenterSay say={say} heading={null} />}
    <div id={`panel-${page}`}>
      {lab.error && !story ? null : !story || !info ? <p className="muted" role="status">Loading...</p> : <View key={page === "agent" ? `${page}-${lab.invalidationEpoch}` : `${page}-${lab.epoch}`} lab={lab} onConsoleView={page === "agent" ? onConsoleView : undefined} resetDispatchRef={page === "agent" ? agentDispatchRef : undefined} conversationEpoch={page === "agent" ? lab.conversationEpoch : undefined} />}
    </div>
  </>;

  return (
    <div className={`app${presenter ? " app--presenter" : ""}`}>
      <header className="shell-bar">
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">PMA</span>
          {page === "agent" ? <span className="shell-brand__name" title={visible(story?.name || "Privilege Model Armor LAB")}>{visible(story?.name || "Privilege Model Armor LAB")}</span> : <h1 title={visible(story?.name || "Privilege Model Armor LAB")}>{visible(story?.name || "Privilege Model Armor LAB")}</h1>}
          {source && <span className="mode-chip" data-mode={source} data-testid="mode" title={source === "real" ? "Real: only configured gateway lanes make calls; scenarios stay Mock" : "Mock: nothing leaves this machine"}>{source === "real" ? "Real" : "Mock"}</span>}
        </span>
        <nav className="shell-nav shell-bar__nav" aria-label="Lab sections">{tabLinks}</nav>
        <TopMenu
          // Rule 19: the server decides what a mode switch does (POST /api/mode with exactly { source }); Real is offered only when a Real lane is configured.
          nav={{ items: PAGES.map(({ id, label }) => ({ id, label, href: `#${id}` })), current: page, onSelect: select }}
          mode={{ value: source || "", onChange: lab.switchMode, realAvailable: Boolean(info) && !realOff, realHint: realOff ? realWhy : "Real: only the configured AI Guard provider, Gemini and demo-agent lanes call out (owner-run); scenarios stay Mock", realHintAlways: true }}
          vertical={{ value: vertical, onChange: lab.setVertical, options: verticals }}
          theme={{ value: theme, onChange: pickTheme }}
          fontSize={{ value: fontStep, onChange: setFontStep }}
          present={{ active: presenter, onToggle: () => setPresenter((v) => !v) }}
          talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((v) => !v) }}
          shelf={{ apiUrl: apiUrl("/api/shelf") }}
          help={{ href: "https://github.com/curtismu7/privilege-model-armor-LAB#readme" }}
          version={info?.version ? `v${info.version}` : null}
          onVersion={() => setAboutOpen((v) => !v)}
          onReset={() => resetLatest.current()}
          extra={agentConsole ? { node: agentConsole.node, sheet: agentConsole.sheet } : undefined} />

        {realOff && <span className="sr-only" id="real-reason" data-testid="real-reason">{realWhy}</span>}
      </header>
      {page === "agent" && <div className="page agent-console-page">{pageContent}</div>}
      {page !== "agent" && <main className="page">{pageContent}</main>}
      <ModeModal mode={info ? source : null} lines={MODE_LINES} storageKey="pma-mode" />
      <AboutDialog isOpen={aboutOpen} onClose={() => setAboutOpen(false)} info={info} version={info?.version ? `v${info.version}` : ""} />
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={story?.talkTrack ?? []} />
    </div>
  );
}
