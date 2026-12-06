import { Card } from "./Bits.jsx";

// The important distinction is visible before any run, not hidden in Limits or a tooltip.
export default function ModelArmorExplainer({ compact = false }) {
  return (
    <Card tone="lesson" kicker="Start here: inspection is not enforcement" title="Model Armor inspects. The key’s policy decides." testId="model-armor-explainer" className={compact ? "armor-explainer armor-explainer--compact" : "armor-explainer"}>
      <div className="armor-explainer__flow">
        <div><span className="step-num">1</span><h3>Model Armor inspects</h3><p>In this lab, the Model Armor stub examines prompts and model responses, then supplies <strong>findings</strong> such as prompt injection, sensitive data, harmful content or a malicious URL.</p></div>
        <div><span className="step-num">2</span><h3>The LLM key decides</h3><p>The key’s policy determines what those findings do. <strong>Enforcing blocks</strong> a call with a finding. <strong>Advisory records the finding and the call continues.</strong> The AI Guard provider and the model do not make that policy decision.</p></div>
        <div><span className="step-num">3</span><h3>The outcome follows the path</h3><p>A blocked prompt never reaches the model. A blocked response was already produced, but the application does not receive it. AI Guard unavailability follows the key’s separately configured failure setting.</p></div>
      </div>
      <p className="armor-explainer__truth"><strong>Important:</strong> this demo uses a deterministic <strong>local stub, not Google Cloud Model Armor</strong>. The rules, detection categories, fail-open/fail-closed choices and gateway behavior are illustrative lab models, marked UNVERIFIED. They do not demonstrate Google’s detection quality or a live product integration.</p>
    </Card>
  );
}
