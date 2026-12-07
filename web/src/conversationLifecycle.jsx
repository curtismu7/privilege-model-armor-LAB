/* ui-pattern: allow U1 reset or eviction clears saved chat even while the agent page is away */
import { clearChat } from "./agent-run/chatResume.js";

export const AGENT_LAB_ID = "privilege-model-armor";

// This must not depend on AgentPage being mounted, or on its passive save effect.
export function queueConversationReset() {
  clearChat(AGENT_LAB_ID);
}

export { default } from "./agent-run/useChatResume.js";
