import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { screen, waitFor, within } from "./util.jsx";
import { useLabHarness } from "./util.jsx";
import { MODE_LINES } from "../App.jsx";

const h = useLabHarness();

describe("Console-first landing and the shared agent + evidence run", () => {
  it("its canonical phone navigation closes and stays closed on the selected destination", async () => {
    const user = await h.mount({ page: null });
    await user.click(screen.getByTestId("menu-button"));
    await user.click(screen.getByTestId("sheet-nav-inspector"));
    await screen.findByTestId("head-what");
    expect(document.querySelector("[data-testid='menu-sheet']")).toBeNull();
    expect(window.location.hash).toBe("#inspector");
  });

  it("opens on the shared Console with topology, four steps and a collapsed API guide", async () => {
    await h.mount({ page: null });
    expect(document.querySelector(".console-title")).toHaveTextContent("Agent control · Google Model Armor integration");
    expect(screen.getByTestId("privilege-product-note")).toHaveTextContent("Model Armor is one inspector Privilege can call");
    expect(document.querySelectorAll(".console-journey > li")).toHaveLength(4);
    expect(document.querySelector(".console-api-guide")).not.toHaveAttribute("open");
    await waitFor(() => expect(document.querySelector(".console-diagram__canvas").textContent).toContain("AI Guard"));
    expect(screen.queryByTestId("start-over")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Category" })).toBeInTheDocument();
    expect(document.querySelectorAll(".console-intro").length).toBe(1);
    expect(document.querySelectorAll(".ca-agent-host").length).toBe(1);
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    expect(document.querySelectorAll("main")).toHaveLength(1);
    expect(document.querySelector("main")).toHaveAttribute("data-testid", "console-view");
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    await screen.findByTestId("agent-run");
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Agent control · Google Model Armor integration");
    expect(screen.getByRole("main")).toContainElement(screen.getByTestId("agent-run"));
  });

  it("shows the old evidence with the run and conversation preserved by Show details", async () => {
    const user = await h.mount({ page: null });
    const preset = screen.getAllByRole("button", { name: "Run the injection scenario", exact: false })[0];
    expect(document.querySelector("[data-testid='console-diagram-canvas']")).toHaveAttribute("data-empty", "true");
    await user.click(preset);
    await screen.findAllByTestId("turn-answer-text");
    expect(within(screen.getByTestId("agent-run")).getByText(/Run the injection scenario/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show details" }));
    const workingArea = within(await screen.findByTestId("agent-run"));
    await screen.findByTestId("composer-input");
    workingArea.getByText("Sequence", { exact: true });
    workingArea.getByText("Flow", { exact: true });
    await waitFor(() => expect(within(screen.getByTestId("agent-run")).getAllByText(/Run the injection scenario/).length).toBeGreaterThan(0));
    expect(document.querySelectorAll("[data-testid='agent-column']").length).toEqual(1);
  });

  it("a fail-closed then fail-open run permits its final call without claiming the earlier error was the final result", async () => {
    const user = await h.mount({ page: null });
    await screen.findByRole("option", { name: "Run a scenario" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), "Run a scenario");
    await user.click(screen.getByTestId("console-prompt-scenario-inspector-unreachable-closed-vs-open"));
    await screen.findAllByTestId("turn-answer-text");
    await user.click(screen.getByRole("button", { name: "Show details" }));
    await waitFor(() => expect(screen.getByTestId("verdict-banner")).toHaveTextContent(/ALLOWED/));
    await user.click(screen.getByRole("button", { name: "Console view" }));
    await waitFor(() => expect(document.querySelector("[data-ca-view]")).toHaveAttribute("data-ca-view", "console"));
    expect(screen.queryByTestId("console-refusal")).toBeNull();
    expect(screen.getByTestId("console-progress-status")).toHaveAttribute("data-state", "complete");
    const errors = document.querySelectorAll(".console-trace__list [data-verdict='error']");
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors[0].textContent).toContain("The AI Gateway refuses the call");
  });
});
