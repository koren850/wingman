# Architecture remediation: results

Date: 2026-12-22. Branch: `refactor/wingman-architecture-remediation`, from `main` at 59bb2a5; part of 0.0.2, which was not published. Details per finding: [ARCHITECTURE-REMEDIATION.md](ARCHITECTURE-REMEDIATION.md).

Words used here. **Implemented**: the code is there. **Tested**: automated tests cover it. **Verified**: a test failed before the fix and passes after it, or the real program was run. **Unverified**: nobody tried it for real. **Blocked**: needs something that this work may not do or have.

## 1. Executive summary

The review was right in most points. The privacy, card, evaluation and packaging findings were real and are fixed. Four further defects were found on the way. Two of them reach every user of `main` today:

- Without an answer pack, the AI stopped answering about a minute into every call (N2).
- An old warning kept the large card while the answer to a new question sat in a small chip (N1).

Wingman is **not ready for a supported release**. The quality of the answers with a real model is not proven, no real call was made with this code, and Windows was never run on a real PC.

## 2. Findings and final status

| Findings | Status |
|---|---|
| D1, D2, G1, G3, P1, P2, P3, P4, R1, R3 | Verified |
| N1, N2, N3 (new) | Verified |
| E2, E3 | Verified |
| D3, R2, G2, E1, E4, E5, E6, C1 | Implemented and tested |
| R4 | Already resolved in the code; two missing tests added |
| K1 | Implemented and tested. The Windows packaging check now blocks a merge |
| U1 | Implemented and tested, except: a pass by a person with a screen reader and 200% zoom |
| S1 | First step only |

No finding was rejected.

## 3. Root causes

- **Two owners of one decision.** Placement, deleting, keyterms and the address of a call were each decided in several places.
- **A plan written down as a fact.** A card counted as shown when it was planned; "Deleted" was shown before the delete.
- **"Empty" read as "broken".** An empty pack counted as a failed one, and an empty test class counted as a pass.
- **No order between two copies of the same stream.** Card rows came by file and by pipe, so a page reload could bring closed cards back.
- **Measuring what was sent, not what was visible.** That is why N1 was not seen.

## 4. Fixes

Privacy: nothing goes to the speech service before the yes; keyterms off sends no names; one delete that checks itself. Cards: explicit placement, history only for cards that went out, a price must be about the same thing, a new answer takes the main card after 8 seconds. Calls without a pack get AI for the whole call. The window follows the call id of the engine. New for users: Hide all meeting content, a practice call before the keys, an update button.

## 5. Architectural changes

- `shared/delete-call.cjs`: the only way to delete a call.
- `moments/admission.ts`: a card becomes part of the call here. It gets its clock, state and log from outside; two calls in one process stay apart.
- Card rows have `schema`, `seq` and `rev`. `overlay/resilient.cjs` puts file and pipe in order.
- `exposure.jsonl`: the window writes which card was where, and when. No text.
- `tray/updates.cjs`: check, download, verify, swap.
- `qa/`: a second evaluation method beside the first.

No new framework, database or package. Older calls are read as before.

## 6. Before and after

```text
Before
  model -> scheduler (writes "shown") -> guard -> card row -> file ------> window (own placement rule,
                                                          \-> pipe ------>  finds the call by calls/latest)

After
  model -> admission -> guard -> card row (seq, rev, placement) -> commit "shown"
                                    |-> file --\
                                    \-> pipe ---> ordered, each row once -> window (follows placement and call id)
                                                                              \-> exposure.jsonl
```

## 7. Evaluation

Scripted replies on the 32 dev meetings. They prove plumbing and timing. **They say nothing about a real model.** The baseline file, the limits, the expected answers and the held-out sets were not changed or used.

| Method 1 | Before | After |
|---|---|---|
| Recall | 84.6% | 84.2% |
| Precision | 79.9% | 89.1% |
| Wrong card | 0.5% | 0.0% |
| Cards per hour | 82 | 73 |

Ship lines: 11 pass, 3 fail (answer precision 70.8% against 80%, 73 cards an hour against 40, wrong language 0.7% against 0%), 2 need a recorded run. Six lines failed before; these three are what is left.

**Read the next table with care.** The audit of 0.0.2 showed that method 2 gives full credit to a warning, the label of a chip or a card that flashed for a millisecond, when the words match. It is a count of visible labels, not of right answers. Method 3 (ADR 85) replaces it as the headline.

| Method 2 (visible label coverage) | Before N1 | After |
|---|---|---|
| Words of the label visible within 2.5 s | 39.3% (22 of 56) | 85.7% (48 of 56) |

The "before" of method 2 still counted details behind More; the "after" does not. The two numbers are therefore close to comparable, not exactly.

Without a pack (N2, 12 meetings, before the details were corrected): moments sent in time 26.1% before, 89.9% after.

## 8. Test results

| Run | Where | Commit | Result |
|---|---|---|---|
| CI of the release: unit, end-to-end, evaluation, lint, types; Windows packaging; macOS install check | GitHub runners (Ubuntu, macOS, Windows) | c7c1e3a, the same tree as the tag d46b7a4 | all five jobs passed, see [pull request #32](https://github.com/koren850/wingman/pull/32) |
| Unit tests | a Mac (Apple Silicon) | ba685f0 | 2123 pass, 0 fail, 6 skipped |
| Unit tests | the same Mac | c4d9318 | 2126 pass, 2 fail; both fixed before the release commit |
| End-to-end tests | the same Mac, busy | c4d9318 | 157 pass, 1 fail: a test that waited a fixed time; it now waits for the card (after 0.0.2) |
| Build and install checks of the files | [release run](https://github.com/koren850/wingman/actions/runs/51026705519) | d46b7a4 | passed |

The skipped tests need another system or a tool that is not there (Windows only, ffmpeg).

Also run by hand on this Mac: an app built from the source tree and its install check; a real update from 0.0.1 to 0.0.2 with a stand-in for GitHub (19 s); the real answer window with a missing and a stale link, with the display record, and with Hide all; pictures of the new screens in English and Hebrew.

## 9. Performance and cost

- Model cost in the scripted evaluation: 0.031 USD per hour of call, not changed. A user without a pack now pays for the whole call instead of the first minute.
- The evaluation plays 84 runs, 12 more than before.
- Card rows are about 25 bytes longer. `exposure.jsonl` has one short line per change of place.
- Delay with real services: not measured.

## 10. Remaining debt

- `engine/boot.ts` reads settings and keys and opens the call folder at import; 25 files import it.
- The build still rewrites one source pattern (the run-directly test). It fails when it misses one.
- The browser scripts of the main window share globals and have no type check.
- Classic engine cards are not in the display record.

## 11. Limitations

- Grounding compares figures, units and subjects as text. A note in other words can block a right answer, and a wrong sentence without a figure passes.
- After the yes, words beyond the first 2 seconds can be lost when the connection takes longer.
- 8 seconds for the main card is a judgement, not a measurement.
- Hide all does not reach other apps or pictures taken before.

## 12. Release blockers

1. A recorded run with the real model must pass the ship lines. **Blocked**: it costs money and needs approval.
2. Two ship lines cannot both pass on the present sets: 80% recall needs about 234 cards, 40 cards an hour allows 151. The owner decides.
3. Windows: someone must install, call and update on a real PC.
4. A real call on a Mac: both voices, sleep and wake, second screen removed, stop, delete.
5. The app is not signed. macOS and Windows warn, and macOS may ask for access again after an update.

## 13. Next priorities

1. One recorded run, then limits for method 2 from it.
2. The real calls of blocker 4, with their `exposure.jsonl`.
3. Memory and cost behind small interfaces, then `boot.ts`.

## 14. Production readiness

Good enough for the owner and a few people who know it is early and read a number before they say it. Not good enough to offer as a supported product. The tests show that the parts do what they are told; they do not show that a real model says the right thing in a real call.
