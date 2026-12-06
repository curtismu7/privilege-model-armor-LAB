import { workspaceFetch } from "./workspace";

// Every call returns { ok, status, body } and never throws: a refusal (400, 403, 409) is data with a code and a message, and a body that is not JSON
// (a proxy's 502 page) becomes { error, message } so the page always has a sentence to show (rule 23).
const asBody = (r, body) => (body && typeof body === "object" ? body : { error: "bad_response", message: `The lab answered HTTP ${r.status} without a JSON body` });
const PREFIX = "/privilege-model-armor-lab";
export function apiUrl(url) {
  const proxyHosted = window.location.pathname === PREFIX || window.location.pathname.startsWith(`${PREFIX}/`);
  return proxyHosted && url.startsWith("/api/") ? `${PREFIX}${url}` : url;
}
async function call(method, url, payload) {
  // In the proxy an explicit path ignores another tab's Referer or missing lab cookie.
  // Direct Docker hosting keeps its native /api routes; no lab prefix is added there.
  let r;
  try {
    r = await workspaceFetch(apiUrl(url), { method, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  } catch {
    return { ok: false, status: 0, body: { error: "unreachable", message: "The lab server did not answer. Is it running?" } };
  }
  let body = null;
  try { body = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body: asBody(r, body) };
}

export const getInfo = () => call("GET", "/api/info");
export const getStory = (vertical) => call("GET", `/api/story${vertical ? `?vertical=${encodeURIComponent(vertical)}` : ""}`);
export const getDiagram = (name, vertical) => call("GET", `/api/diagram?name=${encodeURIComponent(name)}${vertical ? `&vertical=${encodeURIComponent(vertical)}` : ""}`);
export const getKey = () => call("GET", "/api/key");
export const putKey = (patch) => call("PUT", "/api/key", patch);
export const getScenarios = () => call("GET", "/api/scenarios");
export const postAgent = (message) => call("POST", "/api/agent", { message });
export const postRun = (prompt) => call("POST", "/api/run", { prompt });
export const postScenario = (id) => call("POST", `/api/scenario/${encodeURIComponent(id)}`, {});
export const getObservability = ({ runId } = {}) => call("GET", `/api/run-observability${runId ? `?runId=${encodeURIComponent(runId)}` : ""}`);
export const getRunLog = () => call("GET", "/api/log");
export const postReset = () => call("POST", "/api/reset", {});
// Rule 19: the server-side Mock/Real toggle: exactly { source }. A 409 (Real not available) comes back as data with the reason.
export const setMode = (source) => call("POST", "/api/mode", { source });
// The Gemini Live and Vertex AI pages: what they draw (no run), a scripted scenario, and one run of each on a fresh lab.
export const getPaths = () => call("GET", "/api/paths");
export const postPathScenario = (id) => call("POST", `/api/path-scenario/${encodeURIComponent(id)}`, {});
export const postGeminiLive = (body) => call("POST", "/api/gemini-live", body);
export const getGeminiSnippets = () => call("GET", "/api/gemini-live/snippets");
export const postVertexCall = (body) => call("POST", "/api/vertex-call", body);
