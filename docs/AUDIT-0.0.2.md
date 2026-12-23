# Audit of 0.0.2: tracker for 0.0.3

Source: the release audit of 22 December 2026 (kept outside the repo), of commit d46b7a4. The script in the audit was run on the code before and after the fixes: the wrong prices and counts, the lost "Cost $500", the false "hidden" and the wrong latest answer all showed before and are gone after. Its five scoring controls still get 56, 56, 56, 56 and 0 from method 2, which was left as it was on purpose; method 3 gives the first three 0 and a prepared answer the same as a generated one. The other rows were found by reading the code, and have a test for the new behaviour only. "Tested" means a test in the repo; it does not mean a real call or a real model.

| Audit | Problem | Fix | Test | State |
|---|---|---|---|---|
| 1 | A price of another client, service, tier or event was accepted | `grounding.ts`: another name next to the same word is another thing; the question gives the name when the answer does not | `grounding.test.ts`, `qa/safeguard-cases.ts` | Tested, English and Hebrew |
| 1 | One-digit counts, and a number the other side put in the question | A number in the question is no support; number words are read | the same | Tested |
| 1 | "from $50" said as "$50"; expired offers | Lowest and highest prices are kept apart | the same | Tested |
| 1 | No trace of the note behind a figure | `claim.backed` in the call's `events.jsonl` names the source and the line | `grounding.test.ts` (the line) | Tested in part |
| 2 | Hide all said "hidden" without delivery | The answer window confirms; else a warning (ADR 87) | `hide-all.test.ts` | Tested; what an audience sees is open |
| 2 | The cover opened when the state could not be read; Stop lost the focus | Unknown stays covered; the buttons are not rebuilt | `hide-all.test.ts` | Tested |
| 3 | A resolved warning became the latest answer | One reading of a row (ADR 86); a close keeps the time | `livefeed.test.ts` | Tested |
| 3 | "Cost $50" removed "Cost $500" | Only equal lines, or one marked as cut, collapse | `card-placement.test.ts` | Tested |
| 3 | A hidden prepared answer counted as shown | Only a visible card enters the history | `card-admission.test.ts` | Tested |
| 4 | The score rewarded warnings, chips and flashes, and missed prepared answers | Method 3 beside the old ones (ADR 85) | `qa-score3.test.ts` | Tested |
| 5 | Two release limits exclude each other | Marked INVALID in the output; policy 2 proposed in `qa/ship-2.json` | `qa-score3.test.ts` | **Owner decides** |
| 5 | A memory result was trusted without its inputs | Recording, code, calls and counts are checked again | `qa-evidence.test.ts` | Tested |
| 5 | No recording of the real model for this version | The recorder can play calls without the example pack (`--prep none`, `--prep notes`) and shares its cap | `verify-core.test.ts` | **Open: costs money** |
| 6 | A release the update button declines could pass the check | The check asks the button's own rule | `release-files.test.ts` | Tested |
| 6 | The old app was deleted before the new one started | Kept until the new one says so; else it comes back | `updates.test.ts` | Tested with stand-ins |
| 6 | The summary of the release run said too much; results had a placeholder | Corrected | - | Done |
| 6 | Hardware checks, signing | - | - | **Open: needs people, devices and a certificate** |
| 7 | `boot.ts` sets up a call at import; zero means different things in the budget settings | After 0.0.3, in small steps | - | Later |
