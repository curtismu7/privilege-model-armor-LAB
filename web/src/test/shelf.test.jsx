import { describe, expect, it } from "vitest";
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

  it("without SHELF_URL there is no link, never a broken one", async () => {
    await h.mount({ env: {} });
    await waitFor(() => expect(h.lab.calls.some((c) => c.path === "/api/shelf")).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("link", { name: "Shelf" })).toBeNull();
  });
});
