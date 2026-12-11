import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach } from "vitest";
import App from "../App.jsx";
import { setJsonView } from "../components/JsonPane.jsx";
import { startLab } from "./harness.js";

// A real server and a real engine sit behind every click: give slow machines time before an assertion gives up.
configure({ asyncUtilTimeout: 6000 });

export { screen, waitFor, within, userEvent };
// View menu: the current canonical kit's business button group. The desktop id remains vertical-select.
export const chooseVertical = async (user, id) => {
  if (document.querySelector("[data-testid='view-menu']")) await user.click(screen.getByTestId("view-menu"));
  else await user.click(screen.getByTestId("menu-button"));
  if (document.querySelector(".sheet-open")) await user.click(screen.getByTestId("menu-button"));
  const group = document.querySelector("[data-testid='vertical-select'], [data-testid='sheet-vertical-select']") || document.querySelector(".sheet [aria-labelledby='sheet-vertical'], .pop [aria-labelledby='view-vertical']");
  if (!group) throw new Error("Open View or Business group missing before vertical selection");
  const button = group.querySelector(`[data-testid$="vertical-${id}"]`);
  await user.click(button);
};
const expectModalClosed = () => { if (document.querySelector("[data-testid='mode-modal']")) throw new Error("modal still present"); };

// Sets up one real lab per test and removes it after. `lab` is filled by mount(). mount() closes the Real-or-mock modal (it takes focus and is a
// dialog, so it would make `getByRole("dialog")` ambiguous); `keepModal: true` leaves it open for the tests that are about it.
export function useLabHarness() {
  const ctx = { lab: null };
  beforeEach(() => { try { window.localStorage.clear(); window.sessionStorage.clear(); } catch { /* ignore */ } window.location.hash = ""; setJsonView("raw"); });
  afterEach(async () => { cleanup(); if (ctx.lab) { await ctx.lab.stop(); ctx.lab = null; } });
  // The agent chat is the lab's landing tab (CHAT-DRIVER-SWEEP). Most suites test the Inspector, so they open it by default;
  // `page: null` opens the bare address, which lands on the agent.
  ctx.openDetails = async ({ page = "agent", ...opts } = {}) => {
    const user = await ctx.mount({ page, ...opts });
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    // Wait for the kit's one mounted agent and evidence after the destination changes.
    await screen.findByTestId("composer-input");
    await waitFor(() => { if (!document.querySelector(".evcol")) throw new Error("shared evidence has not arrived"); });
    return user;
  };
  ctx.mount = async ({ page = "inspector", keepModal = false, ...opts } = {}) => {
    ctx.lab = await startLab(opts);
    if (page) window.location.hash = `#${page}`;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => { if (!document.querySelector("[data-testid='mode'], [data-testid='load-error']")) throw new Error("not loaded"); });
    // Dismissing the intro is fixture setup, not the interaction under test: use the established direct click.
    if (!keepModal) { fireEvent.click(await screen.findByTestId("mode-modal-ok")); await waitFor(() => expectModalClosed()); }
    return user;
  };
  return ctx;
}

export const nav = async (user, label) => { await user.click(within(screen.getByRole("navigation", { name: "Lab sections" })).getByRole("link", { name: label })); };
export const text = (id) => screen.getByTestId(id).textContent;
