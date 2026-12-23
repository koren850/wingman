# Scoring method 4: results for 0.0.2 and 0.0.3

What the evaluation says about answers to direct questions, and what it cannot say. The reasons are in [ADR 92](DECISIONS.md#adr-92-an-answer-must-be-seen-belong-to-the-question-and-say-what-was-expected).

Run it again for any version, from `app/` (no keys, no paid calls; a few minutes per version):

```bash
nice ./node_modules/.bin/tsx scripts/compare-versions.ts v0.0.2 v0.0.3 HEAD
```

It prints the tables below and every miss, and keeps the card rows in `qa/out/versions/`. `pnpm eval` prints method 4 for the current code.

## Results, 23 December 2026

32 dev meetings, 3.79 hours, 56 direct questions (28 English, 28 Hebrew). The replies are **scripted**. Both engines ran with the packages and the answer window board of today, so this compares the engines, not two installed apps.

| Question | v0.0.2 | v0.0.3 |
|---|---:|---:|
| Method 3: right answer by 2.5 s | 45/56 (80.4%) | 46/56 (82.1%) |
| Method 3: English / Hebrew | 21/28, 24/28 | 22/28, 24/28 |
| Method 3: no right answer at all | 8/56 | 8/56 |
| Method 3: time to the right answer, p95 | 2900 ms (n=48) | 1600 ms (n=48) |
| Method 4: some answer card seen by 2.5 s | 55/56 (98.2%) | 55/56 (98.2%) |
| Method 4: and it belongs to this question | 50/56 (89.3%) | 50/56 (89.3%) |
| **Method 4: and it says what was expected** | **47/56 (83.9%)** | **48/56 (85.7%)** |
| Method 4: English / Hebrew | 22/28, 25/28 | 23/28, 25/28 |
| Method 4: of those, already on the screen | 0/56 | 0/56 |
| Method 4: right, but late | 2/56 | 2/56 |
| Method 4: not answered within 8 s | 7/56 | 6/56 |
| Method 4: time to a fresh right answer, p95 (misses left out) | 1600 ms (n=49) | 1600 ms (n=50) |
| Method 4: replies in the wrong language | 0/313 | 0/313 |
| Method 4: the window's own words in the wrong language | 0/14 | 0/14 |
| Method 4: chip titles in the wrong language | 0/3 | **11/22** |

How to read it:

- **The two versions differ by one question.** That is no proof of better answers.
- The two extra credits per version are the uptime questions, English and Hebrew ("Uptime was 99.95"). Method 3 refused them by mistake.
- The p95 of 0.0.2 is lower than in method 3 because one answer came after 8.8 s. Method 4 calls that not answered.
- **All 95 credited lines are the scripted reply, word for word.** The run shows that the engine put the right reply in the right place in time. It shows nothing about the wording of a real model.
- The stricter rules cost nothing here, because a scripted model does not deny, guess or mix up clients. They matter for recorded runs.

## Controls

Made-up cards for each of the 56 questions. The number is how many earned credit.

| Card | Method 2 | Method 3 | Method 4 |
|---|---:|---:|---:|
| Warning with the expected words | 56 | 0 | 0 |
| Chip with the expected label | 56 | 0 | 0 |
| Withdrawn after 1 ms | 56 | 0 | 0 |
| The opposite ("It is not ...") | 56 | 46 | 0 |
| A guess ("I am not sure about ...") | 56 | 46 | 0 |
| On the screen since an unrelated line | 56 | 56 | 0 |
| Made for an unrelated line | 56 | 56 | 0 |
| Only the expected words | 56 | 56 | 54, all marked "a person should read it" |
| The expected answer, prepared or generated | - | - | 56 |

The audit had 49 where this table has 46. It used other sentences.

## The misses, read by hand

Read by Claude, not by a person who takes such calls. "Real" means that the user did not get the answer in time.

| Question | Version | What happened | Verdict |
|---|---|---|---|
| Workload (one2one, English and Hebrew) | both | The right answer was only a chip with the word "answer". The answer to the question before kept the main place | Real, 2 |
| What do you need from me (one2one, English) | 0.0.2 | Only a chip for 8 s. An unrelated prepared card and an old warning were in front | Real, fixed in 0.0.3 |
| Why did the price go up (pricing, English) | both | A general prepared line about prices first. The right answer after 2.9 s | Real, late |
| Can you match their price (pricing, English) | both | The same general line stayed. The right answer was only a chip | Real |
| Connect to our inventory (sales, English) | both | Only a chip | Real |
| Connect to our inventory (sales, Hebrew) | both | Right after 3.4 s | Real, late |
| Current setup (vendor, English and Hebrew) | both | Only a chip. The answer about traffic kept the main place | Real, 2 |

No miss is a mistake of the scorer. In 6 of the 8 misses of 0.0.3 the engine had the right answer and showed it only as a chip.

The rules marked no credit as doubtful. Reading the credited lines, these are open to doubt, because the meeting notes do not fully back the expected answer itself:

- Support: "Your data is safe" (the notes only say that a backup runs every night) and "This is covered by your support hours" (the notes do not say how many are left). English and Hebrew.
- Sales: "Yes, we offer hosting and a maintenance plan" (not in the notes of that meeting). English and Hebrew.

The expected answers were not changed.

The 11 chip titles are Hebrew titles of the example pack, shown as chips in English calls. 0.0.2 showed the word "answer" there.

## What it still gets wrong

- It reads words, not sense. "We dropped Postgres" and "We don't, as far as I know, use Postgres" count as right. So does a wrong statement that holds the expected words.
- "The hosting setup is $50" counts for a question about hosting: they share a word.
- Another client is found by a capital letter, by "של" in Hebrew, or by another price in the notes. A bare Hebrew name that the notes do not know is not found.
- Correct lines can be misses: "Currently $500" for a question that names a client (an unknown first word looks like a name), or a line that denies something else in the same part of the sentence.
- The link rests on the line that the engine writes into the row. If the engine names the wrong line, so does the score.
- "Seen" means on the board of an open answer window. It does not say that somebody read it.
- It judges direct questions only. Prompts, checks and facts have methods 1 and 2.
