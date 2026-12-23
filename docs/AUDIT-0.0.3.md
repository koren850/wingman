# Audit of 0.0.3: tracker for 0.0.4

Source: the release audit of 23 December 2026 (kept outside the repo), of the tag v0.0.3. Its wrong examples were run on the code before and after the fixes.

| Audit | Problem | Fix | Test | State |
|---|---|---|---|---|
| 1 | A price under "Client: Globex" backed a price for Acme | `headings.ts`: a heading stays with the lines below it, inside one source | `grounding.test.ts`, `moments-grounded.test.ts` | Tested, English and Hebrew |
| 1 | "Cannot", "may", a question and "excluded" counted as a yes | A line backs only a claim with the same status (`grounding.ts`, `coverage.ts`) | `grounding.test.ts` | Tested |
| 1 | Two months backed two years; "Five." was not checked | Units of time are compared; number words are read as digits | `grounding.test.ts` | Tested |
| 1 | "Included" was not checked when the AI was sure | Checked at every confidence | `moments-grounded.test.ts` | Tested; "included" over a note that only gives a price still passes |
| 2 | An unchecked Ask answer was on the screen while it was written | Nothing leaves the engine before the check | `ask-wiring.test.ts` | Tested |
| 2 | The question backed its own number; subject and currency were not compared | `session/askcheck.ts` | `ask-check.test.ts` | Tested; a price the AI calls general knowledge can still show |
| 3 | An old "hidden" confirmed a newer press | Every press has a number (`hide on n`); a window that restarts gets the last one | `hide-all.test.ts`, and by hand with the real answer window | Tested |
| 3 | What an audience sees in a screen share | - | - | **Open: needs a second device** |
| 4 | Method 3 credited opposite, unsure, foreign and unrelated answers, and refused correct past facts | Method 4 beside the old ones (ADR 92) | `qa-score4.test.ts` | Tested |
| 4 | The language of the window's labels was scored as the language of the answer | Judged apart in method 4 | `qa-score4.test.ts` | Tested |
| 4 | In 6 of the 8 misses the right answer was only a chip | - | - | Later: it changes where cards go |
| 5 | Release limits that exclude each other | A proposal is in `qa/ship-2.json` | - | **Owner decides** |
| Review | An independent review of the first 0.0.4 code found: Ask did not check dates; "Old Mill Bakery" was read as withdrawn; ordinary headings hid right prices; a crashed window came back visible | All fixed before the release | `ask-check.test.ts`, `grounding.test.ts`, `hide-all.test.ts` | Tested |
| Review | "Looking..." goes away too early when two questions overlap, and Home does not show it | - | - | Later |
| - | 30 days and "Theirs" could be misread | Clearer texts | - | Done |
| - | Signing, a real Windows PC, calls with real people | - | - | **Open: needs people, devices and a certificate** |
| - | `boot.ts` sets up a call at import | In small steps | - | Later |
