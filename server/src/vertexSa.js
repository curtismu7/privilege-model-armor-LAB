// The Vertex AI path with an attached service account: the key stores NO credential. The gateway's own service account (attached to where the gateway runs)
// reaches Vertex AI; the key only says which provider and model. The same guard path as every other call still runs on top of it: the key's
// inspector (policy) before the model, and the key's usage and ledger (accounting) after it.
//   role granted   -> the call is served, the key's usage and ledger move.
//   role missing   -> Vertex AI refuses the SERVICE ACCOUNT (origin provider, 403): the gateway passes that on; nothing is counted, and the key is not at fault.
//   policy first   -> an enforcing finding stops the call before any service account is used.
// The sibling lab privilege-bedrock-assume-role-LAB has its own Vertex tab (a role policy evaluator); the role names, the permission, the refusal codes and the placeholder service account are the same here so the two read alike (its UNVERIFIED lab model, not a Google IAM document). The service account is
// a placeholder on a reserved name (.example). Every status, code and latency here is the lab's model, UNVERIFIED against the product.
import { invalidRequest } from './errors.js';
import { runGuard, safeShow, validatePrompt } from './guardPath.js';

export const VERTEX_ROLES = ['roles/aiplatform.user', 'roles/viewer', 'none'];
const GRANTS_CALL = ['roles/aiplatform.user'];
export const VERTEX_SERVICE_ACCOUNT = 'gateway-vertex@example-project-0001.iam.example';
export const VERTEX_PERMISSION = 'aiplatform.endpoints.predict';
const REFUSE_MS = 60; // lab ms for Vertex AI to answer 403. UNVERIFIED
const REFUSALS = {
  vertex_role_missing: 'Vertex AI refused the gateway\'s attached service account: no role is bound to it, so it may not call the model. The key is not at fault and holds nothing to fix.',
  vertex_role_insufficient: 'Vertex AI refused the gateway\'s attached service account: its role does not grant the permission the call needs. The key is not at fault and holds nothing to fix.',
};

// The two key shapes, side by side. Same key, same provider; the second one is shown for contrast only (this lab has no stored-key path and never holds a credential).
export function keyShapes() {
  const common = { id: 'key-1', provider: 'vertex-ai', model: 'stub-model', inspector: 'model-armor', authority: 'enforcing' };
  return {
    attached: { ...common, credentialSource: 'attached-service-account', serviceAccount: VERTEX_SERVICE_ACCOUNT },
    stored: { ...common, credentialSource: 'stored-key', credential: '********' },
  };
}

export function validateVertexRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw invalidRequest('send { "role", "prompt" }');
  const extra = Object.keys(body).filter((k) => !['role', 'prompt'].includes(k));
  if (extra.length) throw invalidRequest(`unknown field "${safeShow(extra[0], 40)}"`); // also refuses any credential-like field: the key has none
  if (!VERTEX_ROLES.includes(body.role)) throw invalidRequest(`role must be one of ${VERTEX_ROLES.join(', ')}`);
  validatePrompt(body.prompt);
  return { role: body.role, prompt: body.prompt };
}

// The model stub as Vertex AI answers it for the gateway's service account.
function vertexModel(base, role, clock) {
  return {
    id: 'vertex-ai-stub',
    model: base.model,
    call(args) {
      if (GRANTS_CALL.includes(role)) return base.call(args);
      clock.advance(REFUSE_MS);
      return { ok: false, origin: 'provider', status: 403, error: role === 'none' ? 'vertex_role_missing' : 'vertex_role_insufficient', usage: { inputTokens: 0, outputTokens: 0 } };
    },
  };
}

export function runVertex(lab, body) {
  const { role, prompt } = validateVertexRequest(body);
  const run = runGuard({ ...lab, model: vertexModel(lab.model, role, lab.clock) }, { prompt });
  lab.record(run);
  const refused = run.error?.direction === 'model' ? run.error : null;
  if (refused) { refused.message = REFUSALS[refused.code] ?? refused.message; run.client.body.message = refused.message; } // say what happened, not "the model stub answered"
  const granted = GRANTS_CALL.includes(role);
  return {
    path: 'vertex-service-account', role, granted,
    credential: {
      source: 'attached-service-account', serviceAccount: VERTEX_SERVICE_ACCOUNT, storedCredential: false, permission: VERTEX_PERMISSION,
      roleGrantsPermission: granted, serviceAccountUsed: run.modelCalled && granted,
      note: 'The key holds no credential. The gateway\'s attached service account asks Vertex AI for a short-lived token at call time; this lab simulates that and keeps nothing.',
    },
    policy: { inspector: run.key.inspector, authority: run.key.authority, findings: run.findingCount, stoppedBeforeVertex: run.outcome === 'blocked' && !run.modelCalled },
    accounting: { tokensSpent: run.leftBehind.tokensSpent, requestsCounted: run.leftBehind.modelRequests, ledgerSpent: lab.llmKey.ledger.spent(), counted: run.outcome === 'passed' },
    run,
  };
}
