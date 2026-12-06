import { describe, expect, it } from "vitest";
import { apiUrl } from "../api";
import { jsonResponse } from "./harness.js";
import { screen, useLabHarness, waitFor, within } from "./util.jsx";

// The header's Shelf link back to the Demo Shelf (owner, 2026-12-03): <ShelfLink/> in the TopMenu asks this lab's GET /api/shelf, which answers from SHELF_URL.
const h = useLabHarness();
const header = () => document.querySelector("header");

describe("Shelf link", () => {
  it("shows once in the header and opens the Demo Shelf from SHELF_URL in a new tab", async () => {
    await h.mount({ env: { SHELF_URL: "https://shelf.example:8443/demo-shelf/" } });
    const link = await within(header()).findByRole("link", { name: "Shelf" });
    expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(within(header()).getAllByRole("link", { name: "Shelf" })).toHaveLength(1);
    expect(h.lab.calls.filter((c) => c.path === "/api/shelf")).toHaveLength(1);
  });

  it("asks this lab explicitly when hosted below its canonical path, never the shared bare API", async () => {
    window.history.replaceState(null, "", "/privilege-model-armor-lab/");
    try {
      await h.mount({
        keepModal: true,
        env: { SHELF_URL: "https://shelf.example:8443/demo-shelf/" },
        // The native API test proves /api/shelf has this exact existing response.
        // Different fixtures make an accidental bare request fail rather than look successful.
        overrides: {
          "/privilege-model-armor-lab/api/shelf": () => jsonResponse(200, { shelfUrl: "https://shelf.example:8443/demo-shelf" }),
          "/api/shelf": () => jsonResponse(200, { shelfUrl: "https://wrong-lab.example" }),
        },
      });
      expect(apiUrl('/api/shelf')).toBe('/privilege-model-armor-lab/api/shelf');
      const link = await within(header()).findByRole("link", { name: "Shelf" });
      expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
      expect(h.lab.calls.filter((c) => c.path === "/privilege-model-armor-lab/api/shelf")).toHaveLength(1);
      expect(h.lab.calls.some((c) => c.path === "/api/shelf")).toBe(false);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("without SHELF_URL there is no link, never a broken one", async () => {
    await h.mount({ env: {} });
    await waitFor(() => expect(h.lab.calls.some((c) => c.path === "/api/shelf")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("link", { name: "Shelf" })).toBeNull();
  });
});
