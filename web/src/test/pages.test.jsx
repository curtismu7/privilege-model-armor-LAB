import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { STORIES } from "../../../server/src/stories.js";
import { VERTICALS } from "../../../server/src/cast.js";
import { SCENARIOS } from "../../../server/src/scenarios.js";
import { rawDiagram } from "../../../server/src/diagramData.js";
import { UNVERIFIED, SOURCED, LAB_MODEL, NOT_CLAIMED } from "../../../server/src/data.js";
import { jsonResponse } from "./harness.js";
import { nav, screen, text, useLabHarness, waitFor, within } from "./util.jsx";

const h = useLabHarness();

describe("Stories and talk track", () => {
  it("shows the eleven stories filled for the vertical, each with its own talk-track words and a Show it link to its scenario", async () => {
    const user = await h.mount({ page: "stories" });
    await screen.findByTestId("story-grid");
    expect(screen.getAllByTestId(/^story-S\d\d$/)).toHaveLength(11);
    for (const s of STORIES) {
      expect(screen.getByTestId(`story-show-${s.id}`)).toHaveAttribute("href", `#inspector/${s.scenario}`);
      expect(text(`story-say-${s.id}`).length).toBeGreaterThan(60);
    }
    expect(document.body.textContent).not.toMatch(/\{\{/);
    expect(text("stories-for")).toContain(VERTICALS.airlines.cast.castBrand);
    expect(within(screen.getByTestId("talk-general")).getByText("Before you start")).toBeInTheDocument();
    // another vertical changes the words, not the stories
    await user.click(screen.getByTestId("view-menu"));
    await user.click(screen.getByTestId("view-vertical-finance"));
    await waitFor(() => expect(text("stories-for")).toContain(VERTICALS.finance.cast.castBrand));
    expect(screen.getAllByTestId(/^story-S\d\d$/)).toHaveLength(11);
    expect(document.body.textContent).not.toContain(VERTICALS.airlines.cast.castBrand);
  });

  it("Show it opens the Inspector page on that scenario", async () => {
    const user = await h.mount({ page: "stories" });
    await screen.findByTestId("story-grid");
    await user.click(screen.getByTestId("story-show-S02"));
    await screen.findByTestId("verdict");
    expect(text("verdict-code")).toBe("blocked_by_inspector");
  });
});

describe("Limits page: what the release notes say versus the lab's model", () => {
  it("lists exactly the server's sourced claims, the lab's model, the UNVERIFIED list and the open question, and says why Real is off", async () => {
    await h.mount({ page: "limits" });
    await screen.findByTestId("limits-sourced");
    const items = (id) => within(screen.getByTestId(id)).getAllByRole("listitem").map((li) => li.textContent);
    expect(items("limits-sourced-list")).toEqual([...SOURCED]);
    expect(items("limits-model-list")).toEqual([...LAB_MODEL]);
    expect(items("limits-unverified-list")).toEqual([...UNVERIFIED]);
    expect(items("limits-open-list")).toEqual([...NOT_CLAIMED]);
    expect(text("limits-real-reason")).toMatch(/PMA_LLM_GATEWAY_URL/);
    expect(text("limits-real-reason")).toMatch(/PMA_GEMINI_WS_URL/);
    expect(SOURCED).toHaveLength(4);
  });
});

describe("Diagram page: drawn from diagram-studio data by name", () => {
  it("draws exactly the boxes the data lists, asks the server for it by name, and Simulate walks the arrows", async () => {
    const user = await h.mount({ page: "diagram" });
    const data = rawDiagram("model-armor-inspector");
    await screen.findByTestId("pattern-canvas");
    for (const n of data.nodes) expect(await screen.findByTestId(`pat-node-${n.id}`)).toHaveTextContent(n.label);
    expect(document.querySelectorAll("[data-testid^='pat-node-']")).toHaveLength(data.nodes.length);
    const call = h.lab.calls.find((c) => c.path === "/api/diagram");
    expect(call.search).toContain("name=model-armor-inspector");
    expect(screen.getByTestId("step-caption")).toHaveTextContent(/walks the 4 arrows/);
    await user.click(screen.getByTestId("simulate"));
    expect(screen.getByTestId("step-caption")).toHaveTextContent(/Arrow 1 of 4/);
    await user.click(screen.getByTestId("next"));
    expect(screen.getByTestId("step-caption")).toHaveTextContent(/Arrow 2 of 4/);
    expect(screen.getByTestId("speed")).toBeInTheDocument();
    await user.click(screen.getByTestId("pattern-reset"));
    expect(screen.getByTestId("step-caption")).toHaveTextContent(/walks the 4 arrows/);
  });

  it("no node or edge is written in the page's source: the data file is the only list", async () => {
    const fs = await import("node:fs");
    const src = ["../pages/DiagramPage.jsx", "../components/PatternDiagram.jsx"].map((f) => fs.readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    for (const n of rawDiagram("model-armor-inspector").nodes) expect(src).not.toMatch(new RegExp(`id:\\s*["']${n.id}["']`));
    expect(src).not.toMatch(/\b(source|target|from|to):\s*["']/);
    expect(src).not.toMatch(/mermaid/i);
  });

  it("a server that cannot give the diagram is named, with the data's name, never a blank canvas", async () => {
    await h.mount({ page: "diagram", overrides: { "/api/diagram": () => jsonResponse(404, { error: "unknown_diagram", message: "no diagram with that name" }) } });
    expect(await screen.findByTestId("diagram-error-text")).toHaveTextContent(/no diagram with that name/);
    expect(screen.queryByTestId("pattern-canvas")).toBeNull();
  });

  it("the header Reset puts the diagram back (a new walkthrough)", async () => {
    const user = await h.mount({ page: "diagram" });
    await screen.findByTestId("pattern-canvas");
    await user.click(screen.getByTestId("next"));
    expect(screen.getByTestId("step-caption")).toHaveTextContent(/Arrow 1 of 4/);
    await user.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("step-caption")).toHaveTextContent(/walks the 4 arrows/));
    expect(fireEvent).toBeTruthy();
    expect(SCENARIOS.length).toBe(11);
  });
});
