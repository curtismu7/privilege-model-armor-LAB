// A real lab server (the repo's own Express app, in process, on a loopback port) for the UI tests: the page talks to the genuine engine, so a test that
// clicks a scenario sees the genuine result. Nothing leaves the machine: the lab makes no outbound call.
import { createApp, startHttpServer } from "../../../server/src/app.js";
import { validateConfig } from "../../../server/src/customer.js";
import { forgetWorkspace, workspaceId } from "../workspace.js";

// Starts the lab and points the page's fetch at it (`env`, optional, is the server's environment, e.g. SHELF_URL or Real-lane values). `overrides` maps a path (no query) to a function (init, url, pass) => Response, to force a 4xx/5xx.
export async function startLab({ overrides = {}, customer = validateConfig({}), env = {}, gatewayTestOverride = null } = {}) {
  const { server, url } = await startHttpServer({ port: 0, host: "127.0.0.1", app: createApp({ runChecks: () => [], customer, log: () => {}, env, gatewayTestOverride }) });
  const base = url.replace(/\/$/, "");
  const nativeFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url, base);
    const body = init.body ? (() => { try { return JSON.parse(init.body); } catch { return init.body; } })() : undefined;
    calls.push({ method: init.method || "GET", path: u.pathname, search: u.search, body });
    // Pick a fixture by the browser's actual path. The real lab-proxy then strips PMA's canonical prefix
    // before forwarding; keep that order so a wrong bare request cannot use the prefixed fixture.
    const override = overrides[u.pathname];
    const prefix = "/privilege-model-armor-lab";
    if (u.pathname.startsWith(`${prefix}/`)) u.pathname = u.pathname.slice(prefix.length);
    const go = () => nativeFetch(u, { ...init, headers: { origin: base, ...(init.headers || {}) } });
    if (override) { const r = override(init, u, go); if (r) return Promise.resolve(r); }
    return go();
  };
  forgetWorkspace();
  return {
    base, calls,
    ws: () => workspaceId(),
    jsonAs: (workspace, path) => nativeFetch(`${base}${path}`, { headers: { "x-workspace": workspace } }).then((r) => r.json()),
    // What the server does at its workspace cap (or a command-line Reset): forgets this tab's workspace behind the page's back.
    forgetServerSide: () => nativeFetch(`${base}/api/reset`, { method: "POST", headers: { origin: base, "content-type": "application/json", "x-workspace": workspaceId() }, body: "{}" }),
    json: (path) => nativeFetch(`${base}${path}`, { headers: { "x-workspace": workspaceId() } }).then((r) => r.json()),
    stop: async () => { globalThis.fetch = nativeFetch; await new Promise((res) => server.close(res)); },
  };
}

export const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
