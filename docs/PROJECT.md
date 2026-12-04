# Semester project explanation

## Project statement

Ghost Mode is a communication digital twin that adapts writing style to a user’s relationships and applies an explainable decision policy before responding. The system asks both “What would this person say?” and “Should this message be handled automatically?”

## What makes the project distinct

- Relationship-specific communication profiles make the same user sound casual with a friend and formal with a professor.
- An explicit decision layer separates response generation from authority to send.
- Memory is visible, editable and removable. Selected context can be inspected alongside a draft.
- Consistent edits generate a small, explainable preference update instead of pretending that every click retrains a model.
- Real connector code is isolated from an offline demonstration, allowing a reliable classroom demo without falsely claiming live accounts are connected.
- The interface uses a custom canvas halftone presence, a dedicated decision drawer, and a relationship palette. It is source-authored, not a copied chat UI or dashboard template.

These are implementation choices and project contributions. They are not claims of globally novel algorithms or patentable techniques.

## Suggested demonstration narrative

**Opening:** “One person writes differently to different people. A generic chatbot misses that context. Ghost Mode models observable communication habits and chooses how much autonomy is appropriate.”

**Show the presence desk:** Explain that initial conversations are fictional. Nothing is connected or sent by default.

**Run three tests:** A simple update can qualify for an acknowledgement; a meeting request needs review because it implies availability; an OTP request is flagged. The same message can get a different style depending on relationship.

**Review a real workflow:** Open the professor’s conversation, show previous messages, readiness factors, selected memories and the draft. Shorten it, approve it locally, then show the feedback event.

**Show persona learning:** Import the universal sample. Explain that at least five outgoing examples are required before measured style fields update. Warmth and relationship are user-controlled rather than inferred facts.

**Explain integration scope:** Telegram and Gmail have implemented local adapters. WhatsApp and Instagram need specific eligible account types and permissions; their outbound adapters are not presented as complete. Live account testing comes next.

## Honest answers to likely viva questions

**Is this machine learning?** The default system is a deterministic prototype with measurable style extraction, lexical memory retrieval, explicit decisions, and a feedback rule. An optional local LLM provides generative drafts. The project is not claiming a fine-tuned personal model.

**What is the digital twin modeling?** Observable communication behavior: greeting, formality, reply length, emoji frequency, phrase patterns, relationship-specific preferences, and approval habits. It does not replicate the user’s full identity.

**How does memory retrieval work?** Contact relevance plus keyword overlap and general boundary context. This is deliberately inspectable and can later be compared with embedding retrieval.

**Why not auto-send every LLM reply?** Fluent wording does not establish truth, availability, or authority. Decision policy and connector permissions remain separate from generation.

**Does a 91 score mean 91% accuracy?** No. It is a heuristic readiness score built from explicit factors. Calibration would require a labeled evaluation dataset.

**How does learning happen?** Outgoing samples update measurable profile fields after a minimum sample count. Feedback is stored, and three consistent shortening edits can add a brevity preference. No hidden fine-tuning is claimed.

**Can it use personal WhatsApp?** It can learn style from a permitted personal export. Official live automation is constrained by the Business Platform and current AI-provider policy. A general personal-account twin is not promised.

**What are the limits of the tests?** The automated suite verifies controlled rules, parsers, storage and security boundaries. It does not establish language quality or prove successful delivery through real authenticated accounts.

## Evaluation plan for the next phase

Build a consented, held-out set of messages labeled by relationship, intent, risk and expected action. Measure decision precision/recall, unsafe-auto-reply rate, memory relevance at three retrieved items, reply acceptance, user edit distance, and style similarity by relationship. Report sample size and failure examples. Compare the default template engine with the optional local model. Avoid presenting heuristic scores as experimental accuracy.

## Team work split

One contributor can own import/persona/feedback evaluation, one can own Telegram and Gmail authentication/delivery testing, and one can own interface/accessibility and the demonstration. Add Meta outbound work only after platform eligibility is confirmed. This is a suggested human team split, not background agents or external messaging.
