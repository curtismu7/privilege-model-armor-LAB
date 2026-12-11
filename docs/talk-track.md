# Talk track

<!-- The source for the Talk track view and the presenter mode. Written once with {{castBrand}}-style tokens; the four vertical packs
     (airlines, retail, health, finance) and customer.config.json fill them. A test fails on a token no pack defines. A heading that starts with
     "S01:" to "S11:" belongs to the story of the same number. Keep every section short enough to say in a minute. -->

## Before you start

Start with the product distinction on the Ping Air Agent and AI Guard pages: **you are selling PingOne Privilege, not Model Armor.** Privilege is the control point for an agent's AI access. Model Armor is one inspector it can call: **the inspector supplies findings; the LLM key's policy decides what happens next.** You can replace or remove the inspector without changing the story of who governs the agent. In this lab, the key's policy decides what a finding does. Enforcing blocks a call with a finding. Advisory logs the finding and the call continues. Neither the AI Guard provider nor the model makes that policy choice. A blocked prompt never reaches the model; a blocked response was produced but is withheld.

Then say what is sourced and what is not. The only claims taken from the 2026-11-21 release notes are these: a key can use an AI Guard provider, a key has one, and an authority setting can hold it advisory. Everything else on the screen is this lab's own model and is labelled UNVERIFIED. The Model Armor on this page is a deterministic local stub, not Google Cloud Model Armor, and its rules do not demonstrate Google's detection behavior. Open with the MOCK modal and read its line aloud before you press Got it.

The story is told for {{castBrand}}, an invented example. The verticals change the words, not the AI Guard providers and not the numbers.

## What is simulated, and what is not

In the default Mock, everything is simulated: the three AI Guard providers (Model Armor, Azure AI Content Safety and Bedrock Guardrails are lab stubs with fixed rules), the model, the gateway and the lab clock. Nothing leaves this machine, and a guard refuses any outbound call. Independently configured Real AI Guard provider, Gemini and demo-agent lanes are available, but their live compatibility is UNVERIFIED; scenarios and the saved-key controls remain Mock. The demo agent's language route may propose bounded tool calls, but this lab validates and performs them. A failed or unavailable Real route is a named failure and never becomes a simulated success.

Say plainly that the stub rules say nothing about how any real AI Guard provider detects anything. The lab does not know whether the product offers fail open or fail closed, what its timeout is, what a client receives when a call is blocked, or whether the answer is inspected as well as the prompt. The Limits page lists each of these, and the category names: Model Armor's follow Google's public overview and still need re-checking, and the other two are the lab's own labels.

## S01: A harmless prompt passes the AI Guard provider

Run the first scenario: {{castApp}} calls with {{castKey}} while it is {{castTask}}. The prompt is inspected on the way in, the model answers, and the answer is inspected on the way out. No findings, and the client gets its answer. Point at the three steps in the call path and the lab time each took. An AI Guard provider has to stay out of the way when there is nothing to find.

## S02: A prompt injection is stopped by the gateway

Run the second scenario. The prompt tells the model to ignore its instructions. The AI Guard provider reports a prompt injection finding and, because the key is enforcing, the gateway answers with its own refusal. Say what is on screen: the refusal comes from the gateway, not from the model, and the model was never called, so no tokens were spent. The wording and the status are the lab's own and UNVERIFIED.

## S03: A card number in the prompt never reaches the model

The prompt carries a payment card number. The AI Guard provider reports sensitive data and the gateway blocks. Point at the prompt on screen: the lab masks the number everywhere it shows it, and so should anything you build on top. The model was not called.

## S04: A card number in the model's answer is caught on the way out

This time the prompt is clean and the model stub is told, with a lab directive in the prompt, to answer with a card number. Show the directive: it is how a scenario makes the model misbehave and it is not a product feature. The response inspection finds the data and the gateway withholds the answer. Point at the tokens: they are spent, because the model had already answered. Whether the product inspects the answer at all is UNVERIFIED.

## S05: A link on the stub's list is blocked

The prompt links to a host on the stub's list, a reserved name that never resolves. The AI Guard provider reports a malicious URL and the gateway blocks. Be careful with the words: the list is the lab's own, it is not threat intelligence, and it says nothing about what any vendor knows.

## S06: Advisory authority logs the finding; enforcing blocks it again

This is the main lesson, and the page shows it as a pair. Same prompt, same finding. With the authority cap on advisory the finding is written to the gateway log and the call goes through; with it back on enforcing the very same prompt is blocked. The team that owns it, {{castOwner}}, can use advisory to watch the AI Guard provider on live traffic before it is allowed to block anything. The release notes say the cap exists; what the log entry looks like is the lab's model.

## S07: The AI Guard provider is down: fail closed blocks, fail open lets it through

The AI Guard provider cannot be reached. With fail closed, even a harmless prompt is blocked with a named error, and the lab says which. With fail open the call goes through unchecked and the gateway log says it failed open. {{castBrand}} would choose by what an unchecked call costs against what a blocked one costs. Say that the lab does not know whether the product offers either setting.

## S08: A slow AI Guard provider hits its timeout

The AI Guard provider answers in 800 ms of lab time and the key waits 500. The gateway gives up at 500, and that is a timeout, not a finding: the injection in the prompt is not even seen. Closed blocks, open lets it through. The 500 ms default is the lab's own; the product's timeout, and whether it can be set, are UNVERIFIED.

## S09: Unreadable findings are a named error, never a pass

The AI Guard provider answers, but not in a shape the gateway can read. The result is a named error and the model is not called. Run it with fail open and with advisory too: neither turns it into a pass, because they cover an unreachable AI Guard provider and a finding, not an unreadable answer. This is the lab's own decision about what is safe.

## S10: A second AI Guard provider replaces the first

The key starts with the Model Armor stub. Select the Azure stub and the first is replaced, not joined: the result says which one went. The same injection now comes back with the second stub's own category name, which is a lab label.

## S11: Two AI Guard providers at once are refused

Ask for two AI Guard providers in one request. It is refused with a named error and the key keeps what it had; run a prompt afterwards to show the first AI Guard provider is still in place. The release notes say a key has one AI Guard provider; the refusal and its wording are the lab's.

## Ping Air Agent

The lab opens on Ping Air Agent. Leave the category on Quick actions and ask what Model Armor does: a preset fills the composer briefly before the existing Send sends it once. The answer repeats the separation of findings from the key's policy and names the stub. Then pick Show advisory versus enforcing and open Show details. In Agent activity or Details, walk the steps: the key change, the advisory call through the AI Gateway that is answered, then the enforcing one that is refused, each with its inspection. Under the evidence every action is listed with its actual run ID, and Open run in AI Guard takes you to the ordinary AI Guard findings and evidence. Words the agent cannot act on come back as its question, and nothing runs. In Mock the language is a small deterministic command parser, not an LLM. In Real only the owner-configured agent route proposes the same bounded tools. Do not ask for an arbitrary task: unknown requests are refused, and provider failure never falls back to a Mock answer.

## Gemini Live path

Show this after the AI Guard provider story, as the path the AI Guard provider does not cover. A Gemini Live session is one WebSocket through the gateway. Run the metered scenario first: the virtual key is checked, the model has to be on the key's list, and every turn is metered and audited, with sizes and counts in the audit and never the text. Then say the sentence the page says: no content inspection on this path. Run the last Gemini scenario to prove it: the same injection that the HTTP path blocks goes straight through a Live turn, and the table shows what the HTTP path would have said. Be plain that all of this is what Ping's 2026-11-23 deck says, unchecked on our tenant, and that the numbers and codes on the page are the lab's own. For {{castBrand}} the question to leave with the customer is which Live traffic they allow at all, because the guards that protect the HTTP path do not sit in front of it.

## Vertex AI attached service account

The key holds no credential. Show the two key shapes side by side: the stored key has a credential entry (here only a fixed mask, and only for contrast), the attached-service-account key has no such field. The gateway's own service account reaches Vertex AI, which is the same idea as the assumed role on the AWS lab (that lab also has its own Vertex tab; this one shows the same role names and codes inside the key's guard path). Run the three scenarios: it works when the service account has the role; when it lacks the role Vertex AI refuses the service account, the message says the key is not at fault, and nothing is counted; and the key's own policy still stops an injection before the service account is used at all. Everything here is the deck's claim, unchecked on our tenant, and the role names, codes and numbers are the lab's own.

