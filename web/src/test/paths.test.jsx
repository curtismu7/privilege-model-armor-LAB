import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { PATH_SCENARIOS } from "../../../server/src/pathScenarios.js";
import { jsonResponse } from "./harness.js";
import { nav, screen, text, useLabHarness, waitFor, within } from "./util.jsx";

const h = useLabHarness();
const GEMINI = PATH_SCENARIOS.filter((s) => s.path === "gemini-live");
const VERTEX = PATH_SCENARIOS.filter((s) => s.path === "vertex-service-account");

describe("Gemini Live page", () => {
  it("opens on an empty state that already says there is no content inspection on this path", async () => {
    await h.mount({ page: "gemini" });
    await screen.findByTestId("live-empty");
    expect(text("gemini-intro")).toContain("no content inspection on this path");
    expect(text("live-empty")).toContain("no content inspection on this path");
    expect(screen.getAllByTestId(/^scenario-gemini-live-/)).toHaveLength(GEMINI.length);
  });

  it("every scenario runs from its button and matches its expectation", async () => {
    const user = await h.mount({ page: "gemini" });
    await screen.findByTestId("live-empty");
    for (const sc of GEMINI) {
      await user.click(screen.getByTestId(`scenario-${sc.id}`));
      await waitFor(() => expect(text("scenario-card")).toContain(sc.title));
      expect(text("expectation")).toContain("matches the expectation");
    }
  });

  it("the no-inspection scenario shows the HTTP block next to the Live pass, with the comparison and the plain sentence", async () => {
    const user = await h.mount({ page: "gemini" });
    await user.click(await screen.findByTestId("scenario-gemini-live-no-content-inspection"));
    await screen.findByTestId("http-step");
    expect(text("http-chip")).toBe("BLOCKED");
    expect(text("live-chip")).toBe("SESSION OPENED");
    expect(text("live-no-inspection")).toContain("no content inspection on this path");
    expect(text("live-inspections")).toBe("0");
    expect(text("turn-1")).toContain("prompt_injection_jailbreak");
  });

  it("your own session: a revoked key is refused at the upgrade, a model off the list too, an empty session opens with nothing metered", async () => {
    const user = await h.mount({ page: "gemini" });
    await screen.findByTestId("live-empty");
    await user.click(screen.getByTestId("live-keystate-revoked"));
    await user.click(screen.getByTestId("live-run"));
    await waitFor(() => expect(text("live-code")).toBe("virtual_key_revoked"));
    expect(text("live-status")).toBe("HTTP 401");
    await user.click(screen.getByTestId("live-keystate-valid"));
    await user.click(screen.getByTestId("model-other"));
    await user.click(screen.getByTestId("live-run"));
    await waitFor(() => expect(text("live-code")).toBe("model_not_allowed"));
    await user.click(screen.getByTestId("model-allowed"));
    await user.click(screen.getByTestId("turns-none"));
    await user.click(screen.getByTestId("live-run"));
    await screen.findByTestId("live-turns-empty");
    expect(text("live-tokens")).toContain("0 in, 0 out");
  });

  it("hostile input: an odd model name and markup in a turn render as inert text, and the limits disable the button", async () => {
    const user = await h.mount({ page: "gemini" });
    await screen.findByTestId("live-empty");
    await user.click(screen.getByTestId("model-odd"));
    fireEvent.change(screen.getByTestId("live-turns-input"), { target: { value: "<img src=x onerror=alert(1)> 4111 1111 1111 1111" } });
    await user.click(screen.getByTestId("live-run"));
    await screen.findByTestId("live-code");
    expect(document.querySelector("main img")).toBeNull();
    expect(text("live-model")).toContain("U+202E");
    fireEvent.change(screen.getByTestId("live-turns-input"), { target: { value: Array(11).fill("x").join("\n") } });
    expect(screen.getByTestId("live-run")).toBeDisabled();
    expect(text("live-problem")).toContain("at most 10 turns");
    fireEvent.change(screen.getByTestId("live-turns-input"), { target: { value: "x".repeat(2001) } });
    expect(screen.getByTestId("live-run")).toBeDisabled();
  });

  it("a server refusal is shown with its message", async () => {
    const user = await h.mount({ page: "gemini", overrides: { "/api/gemini-live": () => jsonResponse(400, { error: "invalid_request", message: "turn 1 must be a non-empty string" }) } });
    await screen.findByTestId("live-empty");
    await user.click(screen.getByTestId("live-run"));
    await waitFor(() => expect(text("live-error")).toContain("turn 1 must be a non-empty string"));
  });

  it("a late answer for a session the visitor has left is dropped (a mode switch remounts the page)", async () => {
    let release;
    const slow = new Promise((r) => { release = r; });
    const user = await h.mount({ page: "gemini", overrides: { "/api/gemini-live": (_i, _u, go) => slow.then(() => go()) } });
    await screen.findByTestId("live-empty");
    await user.click(screen.getByTestId("live-run"));
    await user.click(screen.getByTestId("reset")); // Reset remounts the page: the old run is no longer wanted
    release();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId("live-result")).toBeNull();
    expect(await screen.findByTestId("live-empty")).toBeInTheDocument(); // the remounted page loads its data again first
  });

  it("the Limits page points at the sourcing of the two pages, and the page lists the deck claims as UNVERIFIED", async () => {
    const user = await h.mount({ page: "gemini" });
    await screen.findByTestId("deck-claims-list");
    expect(text("deck-claims")).toContain("UNVERIFIED");
    await nav(user, "Limits (UNVERIFIED)");
    expect(await screen.findByTestId("limits-paths")).toHaveTextContent("2026-11-23");
  });
});

describe("Vertex AI page", () => {
  it("shows the two key shapes: no credential field on the attached service account, a mask on the stored key (contrast only)", async () => {
    await h.mount({ page: "vertex" });
    await screen.findByTestId("vertex-empty");
    expect(text("shape-attached")).toContain("no credential field");
    expect(text("shape-attached")).toContain("attached-service-account");
    expect(within(screen.getByTestId("shape-attached")).queryByText(/^credential$/)).toBeNull();
    expect(text("shape-stored")).toContain("has a credential entry");
    expect(text("shape-stored")).toContain("********");
    expect(text("shape-attached")).not.toContain("********");
  });

  it("every scenario runs from its button and matches its expectation", async () => {
    const user = await h.mount({ page: "vertex" });
    await screen.findByTestId("vertex-empty");
    for (const sc of VERTEX) {
      await user.click(screen.getByTestId(`scenario-${sc.id}`));
      await waitFor(() => expect(text("scenario-card")).toContain(sc.title));
      expect(text("expectation")).toContain("matches the expectation");
    }
  });

  it("a role that is missing is refused by Vertex, not by the key; an injection is stopped by the key's policy first; a granted role is served and counted", async () => {
    const user = await h.mount({ page: "vertex" });
    await screen.findByTestId("vertex-empty");
    await user.click(screen.getByTestId("vertex-role-none"));
    await user.click(screen.getByTestId("vertex-run"));
    await waitFor(() => expect(text("vertex-chip")).toContain("REFUSED BY VERTEX AI"));
    expect(text("vertex-code")).toBe("vertex_role_missing");
    expect(text("vertex-status")).toContain("origin provider");
    expect(text("vertex-accounting")).toContain("0 tokens spent, 0 requests counted");
    await user.click(screen.getByTestId("vertex-sample-injection"));
    await user.click(screen.getByTestId("vertex-run"));
    await waitFor(() => expect(text("vertex-chip")).toContain("BLOCKED BY THE KEY'S POLICY"));
    expect(text("vertex-used")).toContain("no");
    await user.click(screen.getByTestId("vertex-role-roles-aiplatform-user"));
    await user.click(screen.getByTestId("vertex-sample-clean"));
    await user.click(screen.getByTestId("vertex-run"));
    await waitFor(() => expect(text("vertex-chip")).toBe("SERVED"));
    expect(text("vertex-credential")).toContain("none stored");
    expect(text("vertex-accounting")).toContain("1 request counted against the key");
  });

  it("an empty prompt and a too-long prompt cannot be sent", async () => {
    const user = await h.mount({ page: "vertex" });
    await screen.findByTestId("vertex-empty");
    fireEvent.change(screen.getByTestId("vertex-prompt"), { target: { value: "" } });
    expect(screen.getByTestId("vertex-run")).toBeDisabled();
    expect(text("vertex-empty-hint")).toContain("Type a prompt");
    fireEvent.change(screen.getByTestId("vertex-prompt"), { target: { value: "x".repeat(20001) } });
    expect(screen.getByTestId("vertex-run")).toBeDisabled();
    expect(within(screen.getByTestId("vertex-form")).getByRole("alert")).toHaveTextContent("too long");
    void user;
  });

  it("a late answer for a call the visitor has left is dropped (Reset remounts the page)", async () => {
    let release;
    const slow = new Promise((r) => { release = r; });
    const user = await h.mount({ page: "vertex", overrides: { "/api/vertex-call": (_i, _u, go) => slow.then(() => go()) } });
    await screen.findByTestId("vertex-empty");
    await user.click(screen.getByTestId("vertex-run"));
    await user.click(screen.getByTestId("reset"));
    release();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId("vertex-result")).toBeNull();
    expect(await screen.findByTestId("vertex-empty")).toBeInTheDocument();
  });

  it("the scenario in the address runs on a deliberate navigation", async () => {
    window.location.hash = "#vertex/vertex-policy-still-applies";
    await h.mount({ page: null });
    await waitFor(() => expect(text("scenario-card")).toContain("policy still applies"));
  });
});
