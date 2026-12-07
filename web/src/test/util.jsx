import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach } from "vitest";
import App from "../App.jsx";
import { setJsonView } from "../components/JsonPane.jsx";
import { startLab } from "./harness.js";

// A real server and a real engine sit behind every click: give slow machines time before an assertion gives up.
configure({ asyncUtilTimeout: 6000 });

export { screen, waitFor, within, userEvent };
// The shared TopMenu puts Business in View; the same kit owns the responsive phone sheet.
export async function chooseVertical(user, vertical) {
  await user.click(screen.getByTestId("view-menu"));
  await user.click(screen.getByTestId(`view-vertical-${vertical}`));
}
// The shared mode control exposes selection with aria-pressed, not the old lab-local mode chip.
export const selectedMode = (expected) => waitFor(() => {
  if (screen.getByTestId(`mode-${expected.toLowerCase()}`).getAttribute("aria-pressed") !== "true") throw new Error(`mode is not ${expected}`);
});
const expectModalClosed = () => { if (document.querySelector("[data-testid='mode-modal']")) throw new Error("modal still present"); };

// Sets up one real lab per test and removes it after. `lab` is filled by mount(). mount() closes the Real-or-mock modal (it takes focus and is a
// dialog, so it would make `getByRole("dialog")` ambiguous); `keepModal: true` leaves it open for the tests that are about it.
export function useLabHarness() {
  const ctx = { lab: null };
  beforeEach(() => { try { window.localStorage.clear(); window.sessionStorage.clear(); } catch { /* ignore */ } window.location.hash = ""; setJsonView("raw"); });
  afterEach(async () => { cleanup(); if (ctx.lab) { await ctx.lab.stop(); ctx.lab = null; } });
  // The agent chat is the lab's landing tab (CHAT-DRIVER-SWEEP). Most suites test the Inspector, so they open it by default;
  // `page: null` opens the bare address, which lands on the agent.
  ctx.mount = async ({ page = "inspector", keepModal = false, ...opts } = {}) => {
    ctx.lab = await startLab(opts);
    if (page) window.location.hash = `#${page}`;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => { if (!document.querySelector("[data-testid='mode-seg'], [data-testid='load-error']")) throw new Error("not loaded"); });
    // Mode is set before the app renders its Real-or-mock modal; wait for the modal itself when it should open.
    if (keepModal) await screen.findByTestId("mode-modal");
    // Dismissing the intro is fixture setup, not the interaction under test: use the established direct click.
    else { fireEvent.click(await screen.findByTestId("mode-modal-ok")); await waitFor(() => expectModalClosed()); }
    return user;
  };
  // Reload this page in the same tab and against the same lab. Session storage survives; the modal is shown once per tab.
  ctx.remount = async ({ page = "inspector" } = {}) => {
    cleanup();
    window.location.hash = `#${page}`;
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => { if (!document.querySelector("[data-testid='mode-seg'], [data-testid='load-error']")) throw new Error("not loaded"); });
    return user;
  };
  return ctx;
}

export const nav = async (user, label) => { await user.click(within(screen.getByRole("navigation", { name: "Lab sections" })).getByRole("link", { name: label })); };
export const text = (id) => screen.getByTestId(id).textContent;
