import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach } from "vitest";
import App from "../App.jsx";
import { setJsonView } from "../components/JsonPane.jsx";
import { startLab } from "./harness.js";

// A real server and a real engine sit behind every click: give slow machines time before an assertion gives up.
configure({ asyncUtilTimeout: 6000 });

export { screen, waitFor, within, userEvent };

// Sets up one real lab per test and removes it after. `lab` is filled by mount(). mount() closes the Real-or-mock modal (it takes focus and is a
// dialog, so it would make `getByRole("dialog")` ambiguous); `keepModal: true` leaves it open for the tests that are about it.
export function useLabHarness() {
  const ctx = { lab: null };
  beforeEach(() => { try { window.localStorage.clear(); window.sessionStorage.clear(); } catch { /* ignore */ } window.location.hash = ""; setJsonView("raw"); });
  afterEach(async () => { cleanup(); if (ctx.lab) { await ctx.lab.stop(); ctx.lab = null; } });
  ctx.mount = async ({ page, keepModal = false, ...opts } = {}) => {
    ctx.lab = await startLab(opts);
    if (page) window.location.hash = `#${page}`;
    const user = userEvent.setup();
    render(<App />);
    const gotIt = await screen.findByTestId("mode-modal-ok");
    if (!keepModal) fireEvent.click(gotIt);
    await waitFor(() => { if (!document.querySelector("[data-testid='mode']")) throw new Error("not loaded"); });
    return user;
  };
  return ctx;
}

export const nav = async (user, label) => { await user.click(within(screen.getByRole("navigation", { name: "Lab sections" })).getByRole("link", { name: label })); };
export const text = (id) => screen.getByTestId(id).textContent;
