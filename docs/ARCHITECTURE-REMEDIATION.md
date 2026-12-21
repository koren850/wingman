# Architecture remediation: tracker

Source: the architecture review of 2026-12 (kept outside the repo). Branch: `refactor/wingman-architecture-remediation`, from `main` at 59bb2a5. The branch is local: not pushed, not merged.

Statuses: Pending, Investigating, Confirmed, In Progress, Implemented, Verified, Already Resolved, Blocked, Rejected With Evidence. **Verified** means that a test failed before the fix and passes after it. It does not mean that a real call with a real model was tried.

## Resume here

- Commands, from `app/`: `pnpm check`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm eval`, `pnpm eval --ship`. Never run two test runs at the same time (they share ports and files).
- The branch starts with eight squashed commits from the open pull requests #22 to #29. Drop those that were merged into main when you rebase.
- Never change: thresholds, expected answers, the baseline file, held-out sets.
- Next step: see "Order of work" at the end.

## Baseline (before the first fix, with the eight pull requests applied)

| Check | Result |
|---|---|
| End-to-end tests | 156 pass, 0 fail (1243 s on a loaded Mac) |
| Scripted evaluation (stored baseline) | recall 84.6%, precision 79.9%, wrong card 0.5%, duplicates 1.0%, cards per hour 82 |
| After card and grounding fixes | recall 84.2%, precision 89.1%, wrong card 0.0%, duplicates 0.7%, cards per hour 73, direct questions 100%, guard breaches 0%, 0.031 USD per hour |
| CI before the work | the tests failed on GitHub's Macs: Reduce Motion is on there and the snapshot tool did not set it for every page (fixed in #22) |

The evaluation uses scripted model replies. It says nothing about the quality of a real model.

## Phase 1: correctness and privacy

| ID | Severity | Finding | Root cause | Fix and files | Tests | Status | Commit |
|---|---|---|---|---|---|---|---|
| D1 | High | The window could show a chip as the large card | Two places decided the placement | `cards-v2.ts`, `overlay/v2.js`: explicit placement | `card-placement.test.ts` | Verified | 22b030a |
| D2 | High | History changed before a card went out; details were doubled | The plan and the result were one step | `scheduler.ts`, `engine/moments.ts`: admission with `commit` | `card-admission.test.ts` | Verified | 22b030a |
| G1 | High | A price in the notes backed the same price about another thing | Only the figure was compared | `grounding.ts`, `guards.ts`: subject, unit, currency, status, count | `grounding.test.ts`, `moments-grounded.test.ts` | Verified | 4692940 |
| G3 | High | The example pack filled gaps in a real pack | Fallback per file | `pack.ts`, `doctor.ts` | `pack-optin.test.ts`, `profile.test.ts` | Verified | see log |
| P1 | High | Keyterms off still sent the names from the plan | The setting was read in one of two sources | `providers/stt/index.ts`: `effectiveKeyterms` | `keyterms.test.ts` | Verified | f360a0c |
| P2 | High | "Deleted" was shown before or without the delete; copies stayed | Four separate delete paths, no check | `shared/delete-call.cjs` and its callers | `delete-call.test.ts`, `controller.test.ts` | Verified | 3fec813 |
| P3 | High | The speech service was contacted before the yes | Channels opened before the consent step | `run.ts`, `engine/consent.ts`, `engine/degrade.ts` (wake) | `e2e/engine-reliability.test.ts` | Verified | see log |
| P4 | Medium | The Anthropic address could be set from the shell | See pull request #23 | `providers/llm.ts` | in #23 | Verified | 5c7bb55 |
| R1 | Medium | The monthly cost added running totals, followed `latest`, ignored the year | Rows were summed | `spend.ts`, `doctor.ts` | `spend.test.ts` | Verified | see log |
| R2 | Medium | The background summary lost `--set` and the spent amount; a failed one was not counted | A new process with a new meter | `summary.ts`, `cost.ts`, `engine/shutdown.ts` | `summary.test.ts`, `spend.test.ts` | Implemented | see log |
| R3 | Medium | One unusable model answer lost the lines of that batch | Only a failed request put them back | `engine/memory.ts`: one retry | `memory-loop.test.ts` | Verified | see log |

Remaining risks: grounding is a text rule, not understanding; a note in other words still blocks an answer. After the yes, words beyond the first 2 seconds are lost when the connection takes longer.

## Open findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| D3 | Medium | A mode profile wins over the user's own `moments.minValue`; the log does not say why a card was held | Confirmed |
| G2 | High | The evaluation checks cards with another guard than the live call | Confirmed |
| E1 | High | The ship thresholds need more data than the sets hold (cap 151, about 234 confirmed cards needed) | Pending |
| E2 | High | The final board is graded as if a card was seen at once; an empty class passes | Pending |
| E3 | High | Token matching by substring: 50 is found in $500, five is not 5, Hebrew prefixes | Pending |
| E4 | High | The evaluation uses the demo pack, no plan and no speaker numbers | Pending |
| E5 | Medium | The noisy sample is 8 English and 0 Hebrew; a skipped case counts as no loss | Pending |
| E6 | Medium | No evidence bundle per run | Pending |
| R4 | Medium | Recovery is not tested per channel | Pending |
| C1 | High | No versioned card event and exposure record; what was visible cannot be rebuilt | Pending |
| U1 | Medium | Practice before keys; exact screen-share text; "Hide all meeting content"; accessibility | Pending |
| K1 | Medium | README install text, preview and supported gates, hashes, source rewrites in packaging, fixtures in the package | Pending |
| S1 | Medium | Import side effects in `engine/boot.ts`; one call per process by module state | Pending |

## Order of work

D3, G2, then the card event contract (C1), the evaluation (E1 to E6), R4, S1, U1, K1. After each: the related tests, then the full unit suite, then the evaluation when cards are involved.
