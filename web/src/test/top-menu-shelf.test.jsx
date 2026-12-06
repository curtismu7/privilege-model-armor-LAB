import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TopMenu from "../top-menu/TopMenu.jsx";

// Contract tests for the byte-for-byte canonical TopMenu copy, using this lab's
// existing React/jsdom toolchain. No server, tenant, or live network is involved.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function reply(status, body) {
  return { ok: status >= 200 && status < 300, json: async () => body };
}

async function foundShelf() {
  return screen.findByRole("link", { name: "Shelf" });
}

describe("canonical TopMenu Shelf lookup", () => {
  it("uses the native endpoint once and preserves its request defaults", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(200, { shelfUrl: "https://shelf.example/native" }));
    vi.stubGlobal("fetch", fetch);
    render(<TopMenu shelf />);
    expect((await foundShelf()).getAttribute("href")).toBe("https://shelf.example/native");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/shelf", {
      credentials: "same-origin", headers: { Accept: "application/json" },
    });
  });

  it("uses the explicit endpoint and supplied object headers and credentials once", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(200, { shelfUrl: "https://shelf.example/prefixed" }));
    vi.stubGlobal("fetch", fetch);
    render(<TopMenu shelf={{ apiUrl: "/example/api/shelf", headers: { "X-Test": "value" }, credentials: "include" }} />);
    expect((await foundShelf()).getAttribute("href")).toBe("https://shelf.example/prefixed");
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/example/api/shelf", {
      credentials: "include", headers: { Accept: "application/json", "X-Test": "value" },
    });
  });

  it("preserves function-supplied headers", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(200, { shelfUrl: "https://shelf.example/headers" }));
    vi.stubGlobal("fetch", fetch);
    const headers = vi.fn().mockReturnValue({ "X-Workspace-Id": "workspace-1" });
    render(<TopMenu shelf={{ headers }} />);
    await foundShelf();
    expect(headers).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/shelf", {
      credentials: "same-origin", headers: { Accept: "application/json", "X-Workspace-Id": "workspace-1" },
    });
  });

  it("uses a supplied shelfUrl directly and never performs discovery", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<TopMenu shelfUrl="https://shelf.example/direct" shelf={{ apiUrl: "/must-not-be-requested" }} />);
    expect(screen.getByRole("link", { name: "Shelf" }).getAttribute("href")).toBe("https://shelf.example/direct");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["a non-JSON API response", { ok: true, json: async () => { throw new SyntaxError("not JSON"); } }],
    ["a response with no shelfUrl", reply(200, { noShelf: true })],
    ["a network or non-success response", reply(502, {})],
    ["a rejected request", new Error("offline")],
  ])("shows no link and does not retry after %s", async (_case, result) => {
    let settle;
    const pending = new Promise((resolve, reject) => { settle = result instanceof Error ? () => reject(result) : () => resolve(result); });
    const fetch = vi.fn().mockReturnValue(pending);
    vi.stubGlobal("fetch", fetch);
    render(<TopMenu shelf={{ apiUrl: "/example/api/shelf" }} />);
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    // Settle the entire fetch/JSON/no-link chain before the final call-count assertion:
    // checking the initially absent link alone cannot detect a later retry.
    await act(async () => { settle(); await pending.catch(() => {}); });
    await act(async () => {});
    expect(screen.queryByRole("link", { name: "Shelf" })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledOnce();
  });
});
