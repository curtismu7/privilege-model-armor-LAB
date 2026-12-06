// Text for the Gemini Live and Vertex AI cards, kept apart from data.js (whose lists other tests pin). The Limits page and the cards draw exactly these lists.
// The deck claims are Ping's, from the 2026-11-23 shared-demo deck, written here in the lab's own words: every one is UNVERIFIED on our tenant.
export const DECK_DATE = '2026-11-23';

export const DECK_CLAIMS = Object.freeze([
  `The ${DECK_DATE} deck says a Gemini Live session, which runs over a WebSocket, goes through the gateway and is authenticated with a virtual key, limited to the models the key allows, and metered and audited for every turn.`,
  `The ${DECK_DATE} deck says the gateway does not inspect the content of a Gemini Live session: the guards that run on the ordinary HTTP path do not run there.`,
  `The ${DECK_DATE} deck says a Vertex AI key can store no credential: the gateway reaches Vertex AI through a service account attached to where it runs, and the gateway's policy and accounting still apply to the call.`,
  `The ${DECK_DATE} deck lists the AWS counterpart (the gateway's own AWS identity, or an assumed role, for Bedrock); the sibling lab privilege-bedrock-assume-role-LAB models it, and also has a Vertex tab of its own (a role policy evaluator) whose role names and refusal codes this lab reuses.`,
]);

export const PATHS_MODEL = Object.freeze([
  'Both cards run on the same key as the rest of the lab (key-1, one AI Guard provider, enforcing, fail closed) and the same lab clock. Each run starts from a fresh key and clock: it never uses, and never changes, the key on the AI Guard page.',
  'Gemini Live: the key\'s virtual key is in one of three states (valid, missing, revoked) and its model list holds one lab model. A missing or revoked key is refused at the WebSocket upgrade with 401 and a named code; a model off the list is refused with 403 (model_not_allowed). No session is opened for either.',
  'Gemini Live: each turn costs the lab 150 ms, counts the words of the turn as tokens in and a fixed 60 tokens out, and is spent from the key\'s ledger. One audit row is written per turn and per session event; it holds sizes and counts, never the text.',
  'Gemini Live: the AI Guard provider never runs. For each turn the lab also asks the AI Guard provider what the HTTP path would have said about the same text and shows it as a comparison; that question is not part of the session and costs it nothing.',
  'Vertex AI: the key has no credential field. The gateway\'s attached service account is a placeholder on a reserved .example name. Vertex AI answers for the service account: the role roles/aiplatform.user grants the call, roles/viewer does not, and none does not either (names, codes and the placeholder service account as in the sibling lab).',
  'Vertex AI: the key\'s AI Guard provider runs before the service account is used, so an enforcing finding stops the call and Vertex is never called. A call Vertex refuses for the service account (403, origin provider) is passed on by the gateway and is not counted as a request or as tokens.',
  'The key shape on the Vertex card shows a stored-key variant for contrast only: this lab has no stored-key path and never holds a credential; the mask in that variant is a fixed string.',
]);

export const PATHS_UNVERIFIED = Object.freeze([
  'Everything in the deck claims above, until it is checked on a tenant that runs the 2026-11-23 release.',
  'Whether the product refuses a bad virtual key or a model off the list at the WebSocket upgrade, with which status, or after the session has opened (for example with a close code). The lab refuses at the upgrade with 401 and 403.',
  'What the audit of a Live turn holds, and whether a turn is metered when the session is cut short. The lab writes one row per turn with sizes and counts.',
  'How tokens are counted for a Live turn (audio and video are not modelled). The lab counts words in and a fixed reply size out; the numbers are invented.',
  'Whether a refusal from Vertex AI for the service account is counted by the gateway, and what the gateway returns to the client. The lab does not count it and answers 403 with origin provider.',
  'The role names and the permission that grant the call are copied from the sibling lab\'s own (UNVERIFIED) model; no Google Cloud IAM document was read for this lab.',
  'That the attached service account asks Vertex AI for a short-lived token at call time (the lab simulates it with a mock bearer and keeps nothing): the mechanism is the lab\'s reading of the deck, not a Google or Ping document.',
  'Which of the guards that run on the HTTP path might be added to the Live path later. The lab models none of them.',
]);

export const PATHS_NOT_CLAIMED = Object.freeze([
  'Nothing on these cards is measured. The latencies, token counts and status codes are the lab\'s invented numbers, and no Google Cloud service, Gemini model, WebSocket or gateway was called.',
]);
