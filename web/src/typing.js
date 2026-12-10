// Presentation only: an offline Mock answer waits briefly with the working mark visible. Real answers arrive when their configured route answers,
// and unit tests run without this pause. A late timer never earns permission to restore an answer its conversation discarded.
export const MOCK_THINK_MS = 900;

export async function mockThink({ source, test, current = () => true, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  if (source !== "mock" || test) return current();
  await wait(MOCK_THINK_MS);
  return current();
}
