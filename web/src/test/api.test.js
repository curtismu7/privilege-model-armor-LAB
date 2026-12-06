// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api.js";

function proxyLocation() {
  window.history.replaceState({}, "", "/privilege-model-armor-lab/");
}
function jsonResponse(body = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("PMA API routing through the shared lab proxy", () => {
  beforeEach(() => {
    proxyLocation();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ schema: "demo-health/1", toolCalls: [], actions: [], hops: [] })));
  });

  it("prefixes only when proxy-hosted, never double-prefixes, and leaves other URLs alone", () => {
    expect(api.apiUrl("/api/agent")).toBe("/privilege-model-armor-lab/api/agent");
    expect(api.apiUrl("/privilege-model-armor-lab/api/agent")).toBe("/privilege-model-armor-lab/api/agent");
    expect(api.apiUrl("/assets/app.js")).toBe("/assets/app.js");
    for (const direct of ["/", "/index.html", "/other-lab/", "/privilege-model-armor-laboratory/"]) {
      window.history.replaceState({}, "", direct);
      expect(api.apiUrl("/api/agent")).toBe("/api/agent");
    }
  });

  it("covers every exported helper's method, route, arguments, query and workspace header", async () => {
    const cases = [
      ["getInfo", [], "GET", "/api/info", undefined],
      ["getStory", ["a b"], "GET", "/api/story?vertical=a%20b", undefined],
      ["getStory", [], "GET", "/api/story", undefined],
      ["getDiagram", ["flow A", "air lines"], "GET", "/api/diagram?name=flow%20A&vertical=air%20lines", undefined],
      ["getKey", [], "GET", "/api/key", undefined],
      ["putKey", [{ authority: "advisory" }], "PUT", "/api/key", { authority: "advisory" }],
      ["getScenarios", [], "GET", "/api/scenarios", undefined],
      ["postAgent", ["Explain Model Armor"], "POST", "/api/agent", { message: "Explain Model Armor" }],
      ["postRun", ["Hello"], "POST", "/api/run", { prompt: "Hello" }],
      ["postScenario", ["clean/id"], "POST", "/api/scenario/clean%2Fid", {}],
      ["getObservability", [{ runId: "run 1" }], "GET", "/api/run-observability?runId=run%201", undefined],
      ["getRunLog", [], "GET", "/api/log", undefined],
      ["postReset", [], "POST", "/api/reset", {}],
      ["setMode", ["real"], "POST", "/api/mode", { source: "real" }],
      ["getPaths", [], "GET", "/api/paths", undefined],
      ["postPathScenario", ["live/id"], "POST", "/api/path-scenario/live%2Fid", {}],
      ["postGeminiLive", [{ text: "Hi" }], "POST", "/api/gemini-live", { text: "Hi" }],
      ["getGeminiSnippets", [], "GET", "/api/gemini-live/snippets", undefined],
      ["postVertexCall", [{ prompt: "Hi" }], "POST", "/api/vertex-call", { prompt: "Hi" }],
    ];
    expect(Object.keys(api).sort()).toEqual([...new Set(cases.map(([name]) => name)), "apiUrl"].sort());
    for (const [name, args, method, path, body] of cases) {
      expect(typeof api[name], `missing helper ${name}`).toBe("function");
      const response = await api[name](...args);
      expect(response.ok, `${name} returned ${JSON.stringify(response)}`).toBe(true);
      expect(fetch, name).toHaveBeenLastCalledWith(`/privilege-model-armor-lab${path}`, expect.objectContaining({ method }));
      const options = fetch.mock.calls.at(-1)[1];
      expect(options.headers["x-workspace"], name).toMatch(/^w-/);
      expect(options.body ? JSON.parse(options.body) : undefined, name).toEqual(body);
    }
  });

  it("keeps direct Docker serving on native API routes", async () => {
    window.history.replaceState({}, "", "/");
    await api.postAgent("Hello");
    expect(fetch).toHaveBeenLastCalledWith("/api/agent", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({ message: "Hello" });
  });
});
