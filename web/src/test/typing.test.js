import { afterEach, describe, expect, it, vi } from "vitest";
import { MOCK_THINK_MS, mockThink } from "../typing.js";

// The response pause is presentation only: no live route is involved in this test.
describe("the agent's Mock response pause", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("holds a Mock answer for 900ms while its run is current", async () => {
    vi.useFakeTimers();
    const current = vi.fn(() => true);
    const waiting = mockThink({ source: "mock", test: false, current });
    await vi.advanceTimersByTimeAsync(MOCK_THINK_MS - 1);
    expect(current).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(waiting).resolves.toBe(true);
    expect(current).toHaveBeenCalledOnce();
  });

  it("adds no wait to Real or to unit-test runs", async () => {
    const wait = vi.fn(() => { throw new Error("must not wait"); });
    await expect(mockThink({ source: "real", test: false, wait })).resolves.toBe(true);
    await expect(mockThink({ source: "mock", test: true, wait })).resolves.toBe(true);
    expect(wait).not.toHaveBeenCalled();
  });

  it("discards a wait invalidated by Reset or a newer conversation", async () => {
    let current = true;
    let release;
    const wait = vi.fn((ms) => {
      expect(ms).toBe(900);
      return new Promise((resolve) => { release = resolve; });
    });
    const waiting = mockThink({ source: "mock", test: false, current: () => current, wait });
    current = false;
    release();
    await expect(waiting).resolves.toBe(false);
  });
});
