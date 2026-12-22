# Architecture remediation: tracker

Source: the architecture review of 2026-12 (kept outside the repo). Branch: `refactor/wingman-architecture-remediation`, from `main` at 59bb2a5. The branch is local: not pushed, not merged.

Statuses: Pending, Investigating, Confirmed, In Progress, Implemented, Verified, Already Resolved, Blocked, Rejected With Evidence. **Verified** means that a test failed before the fix and passes after it. It does not mean that a real call with a real model was tried.

## Resume here

- Commands, from `app/`: `pnpm check`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm eval`, `pnpm eval --ship`. Never run two test runs at the same time (they share ports and files).
- The branch starts with eight squashed commits from the open pull requests #22 to #29. Drop those that were merged into main when you rebase.
- Never change: thresholds, expected answers, the baseline file, held-out sets.
- State of 2026-12-22. The finished work is on `refactor/wingman-architecture-remediation`. The unfinished evaluation work (G2, E1 to E6) is one WIP commit on the local branch `arch-next`, which is ahead of it. Continue there, then fast-forward the main work branch.

### State of the WIP commit

New: `qa/slots.ts` (quantities and words, not letters), `qa/exposure.ts` (what the window showed, when), `qa/score2.ts` (method 2, printed beside method 1), `qa/noise.ts`, `qa/evidence.ts`, `pnpm eval --prep`, `--memory-result` in place of a typed `--memory-f1`, minimum cases per line in `qa/ship.json`. Tests: `src/qa-slots.test.ts`, `src/qa-score2.test.ts`, `src/ship-gate.test.ts`. No limit, expected answer or baseline was changed. One old test value changed on purpose: in `ship-gate.test.ts` the "limit itself passes" case uses 50 cases, not 5, because 5 is now too few.

Not done, in this order:

1. Done: `qa-score2.test.ts`. The scorer was wrong: it only counted lines on the main card. It now counts every line that was sent.
2. Done: the 43% was real, not a fault of the measurement. See N1.
3. Done: the negative noise loss was an effect of N1 (which old check held the main card was chance). After the fix: en 2 of 69, he 1 of 69 lost.
4. Done: `--prep` was run. It found N2. With scripted replies `none` and `notes` give the same numbers, as they must; only a recorded run can show what notes are worth.
5. The evaluation took 133 s of play on a loaded Mac; `golden.test.ts` allows 150 s in all. Measure on a quiet machine.
6. Full unit suite: stopped at 1833 passed. Two failures, both in `docs-front.test.ts` (changelog), fixed after the run in e756bb2. Not yet run in full since. End-to-end tests and builds: not run since the first fixes.

After N1 (commit 71c04db), method 2: usable answer visible by 2.5 s 48 of 56 (85.7%), before 22 of 56 (39.3%). Method 1 did not change.
The update button (branch `feature/app-update` from main) is merged into this branch; its ADR 79 is ADR 84 here.

Last `pnpm eval --ship` (scripted replies): no regression against the baseline; 11 ship lines pass, 3 fail (answer precision 70.8%, 73 cards per hour, wrong language 0.7%). Recall of 80% (234 cards) and 40 cards an hour (151 cards) cannot both pass on dev.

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
| D3 | Medium | A mode profile wins over the user's own `moments.minValue`; the log does not say why a card was held | Implemented, 7126d61 |
| N1 | High | New: an old check hid the answer to a new question (19 of 33 in 11 dev meetings) | Verified, 71c04db (ADR 81) |
| N2 | Critical | New, also in main: an empty answer pack was read as a failure, so the AI stopped about a minute into every call of a user without a pack | Verified (`no-pack-engine.test.ts`). Own branch `fix/no-pack-ai` from main. Preparation run `none`: moments sent in time 26.1% before, 89.9% after |
| G2 | High | The evaluation checks cards with another guard than the live call | In Progress (WIP) |
| E1 | High | The ship thresholds need more data than the sets hold (cap 151, about 234 confirmed cards needed) | In Progress (WIP) |
| E2 | High | The final board is graded as if a card was seen at once; an empty class passes | In Progress (WIP) |
| E3 | High | Token matching by substring: 50 is found in $500, five is not 5, Hebrew prefixes | In Progress (WIP) |
| E4 | High | The evaluation uses the demo pack, no plan and no speaker numbers | In Progress (WIP) |
| E5 | Medium | The noisy sample is 8 English and 0 Hebrew; a skipped case counts as no loss | In Progress (WIP) |
| E6 | Medium | No evidence bundle per run | In Progress (WIP) |
| R4 | Medium | Recovery is not tested per channel | Already Resolved in the code: clean close, error then close, dead socket, Stop during a reopen and the bounded buffer were tested (`stt-terminal`, `stt-channel-reliability`, `stt-ring`, `stt-failback-wake`). Two gaps got tests, which passed at once: a retired stream that comes back late, and one side failing alone (`stt-retired.test.ts`) |
| C1 | High | No versioned card event and exposure record; what was visible cannot be rebuilt | Implemented and tested: `schema`, `seq`, `rev` on every card row (`log.ts`), ordered merge of file and pipe (`overlay/resilient.cjs`), `exposure.jsonl` written by the window, reader `shownIn` (`card-order.test.ts`; also the real window, run transparent). Found on the way: after a reload a long-closed card came back as live (N3). Not in the record: cards of the Classic engine, and what the main window shows |
| N3 | High | New, also in main: after a page reload late in a call the answer window replayed newest rows first, so closed cards came back | Verified (964cfd5, `card-order.test.ts`) |
| U1 | Medium | Practice before keys; exact screen-share text; "Hide all meeting content"; accessibility | In Progress. Done: practice call offered before the keys; the review's text in both languages; one switch that hides both windows and names in the menu and notifications (`hide-all.test.ts`, pictures in both languages). Open: a pass by a person with a screen reader and 200% zoom |
| K1 | Medium | README install text, preview and supported gates, hashes, source rewrites in packaging, fixtures in the package | In Progress. Done: the window gets the call id from the engine (`overlay-follow.test.ts`, and the real window with no link and with a stale one); README says there is no download yet and marks Windows as beta; two of three source rewrites are plain imports; developer files stay out of the package (`package-files.test.ts`); a release job checks both files and adds SHA256SUMS.txt (`release-files.test.ts`; the job itself runs first at the next tag). The run-directly rewrite stays: the build fails when it misses one. Open: Windows smoke becomes blocking once it is green |
| S1 | Medium | Import side effects in `engine/boot.ts`; one call per process by module state | First step done, as the review proposes: the admission of cards is a service that gets its clock, state, facts and log (`moments/admission.ts`), and two calls in one process do not touch each other (`admission-sessions.test.ts`). Open: `boot.ts` still reads settings, keys and the call folder at import, and 25 files import it; memory and cost are next. No user-visible defect comes from it: the engine is one process per call |

## Order of work

D3, G2, then the card event contract (C1), the evaluation (E1 to E6), R4, S1, U1, K1. After each: the related tests, then the full unit suite, then the evaluation when cards are involved.
