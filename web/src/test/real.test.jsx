import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { jsonResponse } from "./harness.js";
import { screen, text, useLabHarness, waitFor } from "./util.jsx";

const h = useLabHarness();
const KEY = "pma-test-sentinel-never-render";
const geminiEnv = { PMA_LLM_VIRTUAL_KEY: KEY, PMA_GEMINI_MODEL: "owner-model", PMA_GEMINI_WS_URL: "wss://gateway.invalid/owner-route" };
const liveResult = { source: "real", protocol: "gemini-live-json-v1", model: "owner-model", upgraded: true, outcome: "completed", completedTurns: 0, events: [], turns: [], responseText: "", elapsedMs: 2, error: null };


describe("Real lanes UI", () => {
  it("actual server lane status, result view and snippets contain no virtual key", async () => {
    const user = await h.mount({ page: "gemini", env: geminiEnv, overrides: { "/api/gemini-live": () => jsonResponse(200, liveResult) } });
    await screen.findByTestId("real-gemini"); expect(text("real-gemini-reason")).toContain("gateway.invalid/owner-route"); expect(screen.getByTestId("live-run")).toBeDisabled();
    // One red button per view: in Real the Real session's button is the primary action; the Mock-only one is not.
    expect(document.querySelectorAll("button.primary")).toHaveLength(1);
    expect(screen.getByTestId("real-live-run")).toHaveClass("primary");
    await user.click(screen.getByTestId("real-live-none")); await user.click(screen.getByTestId("real-live-run")); await screen.findByTestId("real-live-result"); expect(text("real-live-message")).toContain("0 turns completed");
    await user.click(screen.getByTestId("real-snippets-tab")); await waitFor(() => expect(text("snippets")).toContain("createRealLanes")); expect(text("snippets")).toContain("No setupComplete"); expect(document.body.textContent).not.toContain(KEY);
  });

  it("only the configured inspector is usable; the other lane is explicitly unavailable", async () => {
    const user = await h.mount({ page: "gemini", env: { PMA_LLM_GATEWAY_URL: "https://gateway.invalid", PMA_LLM_INSPECTOR_PATH: "/check", PMA_LLM_MODEL: "m", PMA_LLM_VIRTUAL_KEY: KEY } });
    await screen.findByTestId("real-gemini"); expect(text("real-gemini-reason")).toContain("PMA_GEMINI_WS_URL is not set"); expect(screen.getByTestId("real-live-run")).toBeDisabled(); void user;
  });

  it("an inspector response is not forced through the mock token/hop view", async () => {
    const user = await h.mount({ env: { PMA_LLM_GATEWAY_URL: "https://gateway.invalid", PMA_LLM_INSPECTOR_PATH: "/check", PMA_LLM_MODEL: "m", PMA_LLM_VIRTUAL_KEY: KEY }, overrides: {
      "/api/run": () => jsonResponse(200, { source: "real", protocol: "pma-inspector-json/1", status: 200, headers: [], findings: [], findingsSupplied: false, inspection: { observed: false, statement: "Unknown, not a pass." }, contentInspection: {}, error: null, model: "m", latencyMs: 1, runId: "r" }),
      "/api/run-observability": () => jsonResponse(200, { record: { source: "real", rows: ["agent", "privilege", "resource"].map((layer) => ({ layer, origin: "response", outcome: "info", product: "fixture", message: "Route response" })), window: { from: "fixture", to: "fixture" } }, streams: [] }),
    } });
    await user.click(await screen.findByTestId("run")); await screen.findByTestId("ro-summary"); expect(text("real-inspector-error")); expect(text("real-inspector-error")).toContain("Unknown, not a pass"); expect(text("real-findings-empty")).toContain("absence is not a pass"); expect(text("ro-summary")).toContain("3 for information"); expect(h.lab.calls.find((c) => c.path === "/api/run-observability").search).toBe("?runId=r"); expect(document.body.textContent).not.toContain(KEY);
  });

  it("renders an observed allow as allow, including a returned finding", async () => {
    const user = await h.mount({ env: { PMA_LLM_GATEWAY_URL: "https://gateway.invalid", PMA_LLM_INSPECTOR_PATH: "/check", PMA_LLM_MODEL: "m", PMA_LLM_VIRTUAL_KEY: KEY }, overrides: {
      "/api/run": () => jsonResponse(200, { source: "real", protocol: "pma-inspector-json/1", status: 200, headers: [{ name: "x-verdict", value: "allow" }], findings: [{ category: "info", message: "Returned by the fake route" }], findingsSupplied: true, inspection: { observed: true, value: "allow", outcome: "allowed" }, contentInspection: {}, error: null, model: "m", latencyMs: 1, runId: "allow-1" }),
    } });
    await user.click(await screen.findByTestId("run")); await screen.findByTestId("real-inspector-result");
    expect(text("real-inspector-chip")).toBe("ALLOW OBSERVED"); expect(screen.getByTestId("real-findings")).toHaveTextContent("Returned by the fake route");
  });

  it("clears old evidence immediately and ignores a late response and its observability after a newer attempt", async () => {
    let releaseFirst; const first = new Promise((r) => { releaseFirst = r; });
    const env = { PMA_LLM_GATEWAY_URL: "https://gateway.invalid", PMA_LLM_INSPECTOR_PATH: "/check", PMA_LLM_MODEL: "m", PMA_LLM_VIRTUAL_KEY: KEY };
    const user = await h.mount({ env, overrides: { "/api/run": (init) => JSON.parse(init.body).prompt.includes("first") ? first : jsonResponse(200, { source: "real", protocol: "pma-inspector-json/1", status: 200, headers: [], findings: [], findingsSupplied: true, inspection: { observed: true, value: "allow", outcome: "allowed" }, contentInspection: {}, error: null, model: "m", latencyMs: 1, runId: "second" }) } });
    await user.click(await screen.findByTestId("scenario-injection-blocked-when-enforcing")); await screen.findByTestId("verdict");
    fireEvent.change(screen.getByTestId("prompt"), { target: { value: "first" } }); await user.click(screen.getByTestId("run"));
    await waitFor(() => expect(screen.queryByTestId("verdict")).toBeNull());
    await user.click(screen.getByTestId("mode-mock")); await waitFor(() => expect(text("mode")).toBe("Mock")); expect(screen.queryByTestId("real-inspector-result")).toBeNull();
    releaseFirst(jsonResponse(200, { source: "real", protocol: "pma-inspector-json/1", status: 200, headers: [], findings: [], inspection: { observed: true, value: "block", outcome: "refused" }, contentInspection: {}, error: null, model: "m", latencyMs: 1, runId: "first" }));
    await waitFor(() => expect(h.lab.calls.some((c) => c.path === "/api/run" && c.body?.prompt === "first")).toBe(true));
    expect(screen.queryByTestId("real-inspector-result")).toBeNull();
    expect(h.lab.calls.filter((c) => c.path === "/api/run-observability").some((c) => c.search === "?runId=first")).toBe(false);
  });

  it("a Real session supersedes old evidence, and a failed new attempt cannot leave the previous result visible", async () => {
    let release; const pending = new Promise((r) => { release = r; });
    const user = await h.mount({ page: "gemini", env: geminiEnv, overrides: { "/api/gemini-live": (init) => JSON.parse(init.body).turns[0]?.includes("old") ? pending : jsonResponse(502, { error: "unreachable", message: "No session opened." }) } });
    await screen.findByTestId("real-gemini"); fireEvent.change(screen.getByTestId("real-live-turns"), { target: { value: "old" } }); await user.click(screen.getByTestId("real-live-run"));
    await user.click(screen.getByTestId("mode-mock")); await waitFor(() => expect(text("mode")).toBe("Mock"));
    release(jsonResponse(200, { ...liveResult, runId: "old" }));
    await waitFor(() => expect(screen.queryByTestId("real-live-result")).toBeNull());
  });

  it("a retained HTTP failure keeps its Real result, matching evidence and failure alert", async () => {
    const env = { PMA_LLM_GATEWAY_URL: "https://gateway.invalid", PMA_LLM_INSPECTOR_PATH: "/check", PMA_LLM_MODEL: "m", PMA_LLM_VIRTUAL_KEY: KEY };
    const user = await h.mount({ env, overrides: {
      "/api/run": () => jsonResponse(429, { source: "real", lane: "inspector", protocol: "pma-inspector-json/1", status: null, headers: [], findings: [], inspection: { observed: false, statement: "Unknown, not a pass." }, error: "busy", message: "The lane is handling another request.", runId: "retained-inspector" }),
      "/api/run-observability": () => jsonResponse(200, { record: { runId: "retained-inspector", source: "real", rows: [{ layer: "privilege", origin: "response", outcome: "info", message: "The route returned busy." }], window: { from: "fixture", to: "fixture" } }, streams: [] }),
    } });
    await user.click(await screen.findByTestId("run")); await screen.findByTestId("run-error");
    expect(text("real-inspector-chip")).toBe("REQUEST FAILED"); expect(text("ro-summary")).toContain("1 for information");
    expect(h.lab.calls.find((c) => c.path === "/api/run-observability").search).toBe("?runId=retained-inspector");
  });

  it("a retained Gemini HTTP failure is not discarded before its evidence is fetched", async () => {
    const user = await h.mount({ page: "gemini", env: geminiEnv, overrides: {
      "/api/gemini-live": () => jsonResponse(429, { ...liveResult, outcome: "interrupted", upgraded: false, error: "busy", message: "Another Real session is still open.", runId: "retained-gemini" }),
      "/api/run-observability": () => jsonResponse(200, { record: { runId: "retained-gemini", source: "real", rows: [{ layer: "privilege", origin: "response", outcome: "info", message: "The lane returned busy." }], window: { from: "fixture", to: "fixture" } }, streams: [] }),
    } });
    await screen.findByTestId("real-gemini"); await user.click(screen.getByTestId("real-live-run"));
    await screen.findByTestId("real-live-error"); expect(text("real-live-message")).toContain("Another Real session");
    await screen.findByTestId("ro-summary");
    expect(h.lab.calls.find((c) => c.path === "/api/run-observability").search).toBe("?runId=retained-gemini");
  });

  it("a structured Real transport error remains visible; hostile input is inert", async () => {
    const user = await h.mount({ page: "gemini", env: geminiEnv, overrides: { "/api/gemini-live": () => jsonResponse(200, { ...liveResult, upgraded: false, outcome: "refused", error: { code: "upgrade_refused", message: "HTTP 403; no session." } }) } });
    await screen.findByTestId("real-gemini"); await user.click(screen.getByTestId("real-live-run")); await screen.findByTestId("real-live-result"); expect(text("real-live-message")).toContain("HTTP 403");
    fireEvent.change(screen.getByTestId("real-live-turns"), { target: { value: "<b>not markup</b>" } }); expect(document.querySelector("main img")).toBeNull(); expect(document.querySelector("main b")).toBeNull();
  });
});
