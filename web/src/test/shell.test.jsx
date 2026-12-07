import { describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import App, { MODE_LINES } from "../App.jsx";
import useLab from "../hooks/useLab.js";
import { validateConfig } from "../../../server/src/customer.js";
import { AIRLINE, RETIRED_AIRLINE_NAMES } from "../../../server/src/brand/airlineBrand.js";
import { jsonResponse } from "./harness.js";
import { chooseVertical, nav, screen, selectedMode, text, useLabHarness, waitFor, within } from "./util.jsx";

const h = useLabHarness();
const PAGES = ["Demo agent", "AI Guard", "Gemini Live", "Vertex AI", "Diagram", "Stories and talk track", "Limits (UNVERIFIED)"];

describe("shell: mode modal, mode toggle, presenter, talk track, reset", () => {
  it("the default Inspector page names the customer in its intro; another pack shows its own brand", async () => {
    const user = await h.mount();
    expect(text("head-intro")).toMatch(new RegExp(`^${AIRLINE.name} runs the passenger chat assistant through one LLM key\\. The key holds one AI Guard provider`));
    await chooseVertical(user, "finance");
    await waitFor(() => expect(text("head-intro")).toMatch(/^Fabrikam Bank runs the advisor briefing assistant through one LLM key\./));
    expect(text("head-intro")).not.toContain(RETIRED_AIRLINE_NAMES[0]);
  });

  it("opens on the MOCK modal with the lab's line: what is simulated, the three vendors named as NOT called, what is sourced and that the rest is UNVERIFIED", async () => {
    await h.mount({ keepModal: true });
    const modal = screen.getByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "mock");
    expect(modal).toHaveTextContent("MOCK");
    expect(modal.textContent).toContain(MODE_LINES.mock);
    expect(modal.textContent).toMatch(/simulated/);
    expect(modal.textContent).toMatch(/no Google Cloud Model Armor, Azure AI Content Safety, Amazon Bedrock Guardrails/);
    expect(modal.textContent).toMatch(/2026-11-21 release notes are sourced/);
    expect(modal.textContent).toMatch(/UNVERIFIED/);
  });

  it("Got it closes the modal for the session, a remount does not reopen it, and the simulation banner is gone from every page", async () => {
    const user = await h.mount({ keepModal: true });
    fireEvent.click(screen.getByTestId("mode-modal-ok"));
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    for (const p of PAGES) {
      await nav(user, p);
      expect(screen.queryByTestId("banner"), p).toBeNull();
      expect(screen.queryByTestId("mode-modal"), p).toBeNull();
      expect(document.querySelector("main > .banner"), p).toBeNull();
    }
    cleanup();
    render(<App />);
    await waitFor(() => { if (!document.querySelector("[data-testid='mode-seg']")) throw new Error("not loaded"); });
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });

  it("the modal reports REAL when the server says Real is selected and explains that scenarios stay Mock", async () => {
    await h.mount({ keepModal: true, overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), source: "real", realAvailable: true }); } } });
    const modal = screen.getByTestId("mode-modal");
    expect(modal).toHaveAttribute("data-mode", "real");
    expect(modal).toHaveTextContent(MODE_LINES.real);
    expect(modal).toHaveTextContent(/Mock scenarios remain simulated/);
  });

  it("shows the mode in the header and a Mock / Real toggle: Mock pressed, Real DISABLED with the plain reason from the server", async () => {
    await h.mount();
    await selectedMode("Mock");
    expect(screen.getByTestId("mode-mock")).toHaveAttribute("aria-pressed", "true");
    const real = screen.getByTestId("mode-real");
    // The shared Mode control keeps a locked Real focusable (aria-disabled, with the reason as its title); pressing it asks nothing.
    expect(real).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(real);
    expect(h.lab.calls.filter((c) => c.path === "/api/mode" && c.method === "POST")).toHaveLength(0);
    const info = await h.lab.json("/api/info");
    expect(real).toHaveAttribute("title", info.realReason);
    expect(text("real-reason")).toBe(info.realReason);
    expect(info.realReason).toMatch(/PMA_LLM_GATEWAY_URL/);
    expect(info.realReason).toMatch(/PMA_GEMINI_WS_URL/);
  });

  it("the server's 409 for Real is shown as the server worded it (a stale page that still asks)", async () => {
    // a page that was told Real is available (the server still refuses it)
    const user = await h.mount({ overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), realAvailable: true }); } } });
    const real = screen.getByTestId("mode-real");
    expect(real).not.toBeDisabled();
    expect(real).not.toHaveAttribute("aria-disabled", "true");
    await user.click(real);
    await waitFor(() => expect(screen.getByTestId("mode-error-banner")).toHaveTextContent(/PMA_LLM_GATEWAY_URL/));
    await selectedMode("Mock");
    const posts = h.lab.calls.filter((c) => c.path === "/api/mode" && c.method === "POST");
    expect(posts.map((c) => c.body)).toEqual([{ source: "real" }]);
  });

  it("Mock switches back from another mode and all data is loaded again; pressing the active mode sends nothing", async () => {
    // a page that was told the lab is in Real (a stale page): Mock is then a real switch
    const user = await h.mount({ overrides: { "/api/info": async (_init, _u, go) => { const r = await go(); return jsonResponse(200, { ...(await r.json()), source: "real", realAvailable: true }); } } });
    const before = h.lab.calls.filter((c) => c.path === "/api/info").length;
    await user.click(screen.getByTestId("mode-mock"));
    await waitFor(() => expect(h.lab.calls.filter((c) => c.path === "/api/info").length).toBeGreaterThan(before));
    expect(h.lab.calls.some((c) => c.path === "/api/mode" && c.body?.source === "mock")).toBe(true);
    const posts = h.lab.calls.filter((c) => c.path === "/api/mode").length;
    await user.click(screen.getByTestId("mode-real"));
    expect(h.lab.calls.filter((c) => c.path === "/api/mode").length).toBe(posts);
  });

  it("names a server that is down instead of a blank page, and offers a retry without guessing an unknown mode", async () => {
    await h.mount({ keepModal: true, overrides: { "/api/info": () => jsonResponse(502, { error: "bad_gateway", message: "The lab server did not answer." }) } }).catch(() => {});
    expect(await screen.findByTestId("load-error")).toHaveTextContent(/Could not load the lab/);
    expect(screen.getByTestId("retry")).toBeInTheDocument();
    // Mode is unknown while /api/info has failed: never claim either Mock or Real.
    expect(screen.queryByTestId("mode-modal")).toBeNull();
  });

  it("presenter mode shows the talk-track line for the page, with the header mode badge; P toggles and Escape leaves", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("presenter"));
    await selectedMode("Mock");
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/2026-11-21 release notes/);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "false"));
    fireEvent.keyDown(window, { key: "p" });
    expect(screen.getByTestId("presenter")).toHaveAttribute("aria-pressed", "true");
    await nav(user, "Diagram");
    expect(screen.getByTestId("presenter-say")).toHaveTextContent(/In the default Mock, everything is simulated/i);
    await selectedMode("Mock");
  });

  it("the talk track dialog opens with every section, filled for the vertical", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("talk-track-toggle"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText(new RegExp(AIRLINE.name)).length).toBeGreaterThan(0);
    expect(dialog.textContent).toMatch(/A prompt injection is stopped by the gateway/);
    expect(dialog.textContent).not.toMatch(/\{\{/);
  });

  it("three already-issued agent actions finish in request order before one queued Reset", async () => {
    await h.mount();
    const { result } = renderHook(() => useLab());
    const nativeFetch = globalThis.fetch;
    const restoreFetch = () => { globalThis.fetch = nativeFetch; };
    globalThis.fetch = async (url, init) => { if (String(url).includes('/api/reset')) order.push('reset'); return nativeFetch(url, init); };
    const gates = Array.from({ length: 3 }, () => { let release; const waiting = new Promise((r) => { release = r; }); return { waiting, release }; });
    const order = [];
    const operations = gates.map((gate, i) => result.current.runAgent(async () => {
      order.push(`agent-${i}-start`);
      await gate.waiting;
      order.push(`agent-${i}-end`);
    }));
    const reset = result.current.reset();
    await act(async () => { await Promise.resolve(); });
    expect(order).toEqual(["agent-0-start"]);
    for (const gate of gates) await act(async () => { gate.release(); await Promise.resolve(); });
    try {
      await act(async () => { await Promise.all([...operations, reset]); });
    } finally { restoreFetch(); }
    expect(order).toEqual(["agent-0-start", "agent-0-end", "agent-1-start", "agent-1-end", "agent-2-start", "agent-2-end", "reset"]);
  });

  it("Reset clears the last run and says what it did", async () => {
    const user = await h.mount();
    await user.click(await screen.findByTestId("scenario-injection-blocked-when-enforcing"));
    await screen.findByTestId("verdict");
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset: the key is back to its default AI Guard provider/));
    await screen.findByTestId("result-empty");
    expect(h.lab.calls.some((c) => c.path === "/api/reset" && c.method === "POST")).toBe(true);
  });

  it("shell Reset waits behind an Inspector scenario and repeated activation sends one POST", async () => {
    let release; const waiting = new Promise((resolve) => { release = resolve; });
    const user = await h.mount({ overrides: { "/api/scenario/injection-blocked-when-enforcing": async (_init, _url, pass) => { await waiting; return pass(); } } });
    await user.click(await screen.findByTestId("scenario-injection-blocked-when-enforcing"));
    await waitFor(() => expect(screen.getByTestId("scenario-injection-blocked-when-enforcing")).toBeDisabled());
    await user.click(screen.getByTestId("reset"));
    fireEvent.click(screen.getByTestId("reset"));
    expect(h.lab.calls.filter((c) => c.path === "/api/reset")).toHaveLength(0);
    release();
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset: the key is back/));
    await screen.findByTestId("result-empty");
    expect(h.lab.calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
  });

  it("a failed shell Reset is named and keeps the result in view", async () => {
    const user = await h.mount({ overrides: { "/api/reset": () => jsonResponse(503, { error: "reset_refused", message: "The reset was refused; nothing was cleared." }) } });
    await user.click(await screen.findByTestId("scenario-injection-blocked-when-enforcing"));
    await screen.findByTestId("verdict");
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("reset-note")).toHaveTextContent(/Reset failed: reset_refused \(HTTP 503\).*nothing was cleared.*were kept/is));
    expect(screen.getByTestId("reset-note")).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("verdict")).toBeInTheDocument();
    expect(screen.queryByTestId("result-empty")).toBeNull();
  });

  it("the release-notes item in Help opens THIS lab's notes (never another lab's): Mock and the two independent Real lanes, the sourced claims, UNVERIFIED, no claim about detection, a Limits link", async () => {
    const user = await h.mount();
    await user.click(screen.getByTestId("help-menu"));
    await user.click(screen.getByTestId("version"));
    const dialog = await screen.findByTestId("about-dialog");
    expect(screen.queryByTestId("release-notes")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Token Workbench/);
    expect(dialog).toHaveTextContent(/Privilege Model Armor LAB v/);
    expect(dialog).toHaveTextContent(/Mock: stub AI Guard providers/);
    expect(dialog).toHaveTextContent(/Real: only the independently configured AI Guard provider and Gemini Live routes are called/);
    expect(dialog).toHaveTextContent(/UNVERIFIED/);
    expect(dialog).toHaveTextContent(/no claim about any vendor's detection quality/);
    expect(dialog).not.toHaveTextContent("null"); // a lane with no refusal reason renders no extra paragraph
    const info = await h.lab.json("/api/info");
    for (const claim of info.sourced) expect(dialog).toHaveTextContent(claim.slice(0, 40));
    expect(dialog.textContent).not.toMatch(/JWKS|introspection|FAPI/);
    await user.click(screen.getByTestId("about-limits-link"));
    await waitFor(() => expect(window.location.hash).toBe("#limits"));
    await screen.findByTestId("limits-sourced");
  });

  it("every page has a first-level heading and the page's own intro line", async () => {
    const user = await h.mount();
    for (const p of PAGES) { await nav(user, p); expect(screen.getByTestId("head-intro").textContent.length, p).toBeGreaterThan(30); }
    expect(document.querySelectorAll("h1")).toHaveLength(1);
  });
});
