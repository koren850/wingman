# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.0.8 - 2026-12-31

Easier updates, a window that fits any screen, and better hearing. The updates were tried with real installs on a Mac and on Windows, the hearing with the real speech service and recorded voices, and the window on Linux. None of it was measured in calls with real people yet.

On a Mac, macOS may ask for the microphone and the system sound once more after this update. From this version on, every Mac version carries the same signature of our own, so later updates should keep these permissions.

### Added

- **Updates are easier.** Wingman downloads a new version by itself, never during a call, and installs it with one click. It tells you what is new, and why if an update did not work. **Tell me when there is a new version** in Settings turns off both the question and the download.
- **Install on a Mac with one line in Terminal**, without the "Open Anyway" steps. See the README.
- **Names from your meeting reach the speech service:** your own name, the people that Prepare found, and product and company names in your notes. In a test with recorded voices, English technical words inside Hebrew were right 55 percent of the time instead of 33. The names go to Deepgram, and calls that sent no words before cost about $0.16 an hour more. The setting `stt.keyterms.enabled: off` stops it.

### Changed

- **The main window fits any size:** two columns on a wide screen, one on a small one, and nothing cut off.
- **Home lists the meetings that are coming first** and folds the past ones.
- **Stop call stays in one place** during a call, also when a notice appears.

### Fixed

- **Quiet speakers are no longer cut up.** A quiet voice was taken for silence in the middle of a sentence.
- **A dropped connection to the speech service comes back sooner**, so fewer words are lost.
- **An answer that corrects the other side is no longer held back:** "3 hours a month, not 5" shows when your notes say 3.
- **A right line in Hebrew with "השנה" (this year)** is no longer replaced by "I will check".
- Titles and names that mix Hebrew and English read in the right order.
- Wingman starts from a folder with Hebrew or accented letters in its name.
- Security updates of the parts that Wingman is built with, among them the one that holds the connection to the speech service (`ws`).

## 0.0.7 - 2026-12-31

0.0.6 was built and tested on a Mac with the real services, but not published: the faults marked with (0.0.7) were found there. Everything else here is new since 0.0.5.

Easier for people who are not technical, the sound of your calls, and answers that use your whole notes. The way Wingman decides on answers changed a lot since 0.0.5. That was checked with scripted and recorded meetings, and with 31 invented calls through the real speech service and the real AI, not yet in calls with real people. Check a price, a date or a limit before you say it.

### Added

- **The sound of a call is saved**, on your computer only, so you can listen again and jump to any line. It is on by default and is deleted after 30 days, unless you press Keep. Turn it off in Settings or for one call if you only want the transcript. Tell the people on the call. Practice calls save no sound.
- **Correct transcript** on a finished call sends its saved sound to Deepgram once more, as one whole recording. It costs money and runs only when you press it; the price is next to the button. The original stays, and you can switch between the two. In three short test calls with computer voices it helped only a little. (0.0.7) Each turn stays a line of its own, in the order it was said.
- **Save a call as a file:** the transcript as a chat, and the meeting summary on one page. Both open in any browser. You can leave your own notes out of the summary.
- **More kinds of meeting:** project, presentation, one-to-one and hiring. You choose the kind in the meeting form, and the summary has headings that fit it. Private, hiring and practice calls get no follow-up email.
- **"From your notes: ..."** on a card shows your own line behind the answer.

### Fixed

- (0.0.7) **A long word list no longer keeps all your words from the speech service.** Deepgram refuses a request with too many words, and then Wingman went on without any of them. Now the end of a long list is left out. This fault was in earlier versions too.
- (0.0.7) **A demand for a promise, a guarantee or a discount always gets a line to say.** "Promise me that it never goes down" is not a question, and got nothing. Now your prepared line shows, and not again while the last one of its kind (price, date or promise) is still fresh.
- (0.0.7) **One question gets one full card.** What the AI adds to a price, date or promise card that is already up is a small chip beside it, and the same line does not come up twice.
- (0.0.7) **A card no longer says "I checked" for you** when neither you nor your notes said so. The same goes for "we fixed it" and "we renewed it".
- (0.0.7) **The extra lines under an answer are whole.** Before, most answers in Hebrew stopped in the middle of the last line.
- (0.0.7) **"Yes, it is included" from an unsure answer** shows only when your notes say that it is included. Before, it was enough that they mentioned the thing.
- (0.0.7) **A prepared card that only resembles the question goes away** when the AI says that it does not answer it. In the example pack, the card about domains and hosting no longer comes up for every question with one of these words, and questions about the launch date get the card about dates.
- **A saved meeting is no longer overwritten.** With the empty meeting form open, a click on another meeting's pencil showed blank fields, and Save then replaced that meeting. Now each meeting keeps its own text.
- **Typed text is not lost.** Escape, or opening another meeting, asks first: save it, or not. A visit to Settings or a change of language brings the text back.
- **The kind of meeting is saved** when you choose it in the meeting form, and choosing it after Prepare no longer throws the prepared notes away.
- **One screen:** before your first real call Wingman asks if the answers should show on it. Before, the call ran with no answers in sight. You can change it in Settings, Screens.
- **The readiness check speaks plainly**, in English and Hebrew. Notes that only a developer can use are gone from the app, and each line has a button that does something about it.
- **"More" in the answer window** shows what is behind it. Before, the answers vanished and nothing opened. The same button now hides it again.
- **Quiet mode** also takes away the cards that are already on screen. They come back when you turn it off.
- **An old answer steps back.** When the other side asks something new, the answer on screen turns small and says "For the earlier question", until a new one comes.
- **A new language shows at once**, without a restart.
- **A call that cannot start has a Stop button**, and says in plain words that there is no internet. A call that was cut off says so in plain words too.
- **Your whole notes reach the AI.** Attached files of up to about 12,000 tokens (in English roughly 9,000 words) go whole into every answer. Before, it often got one piece of a file, and notes that you typed during the call could be lost.
- **Your own notes stay as you wrote them.** The call memory could change one of them after the other side said something else.
- **Right answers are no longer held back** for harmless words such as "this year", or because a note says "expected" or "about".
- The practice call in Hebrew shows its answer cards.
- The Summary tab no longer shows the word "null" for a call without a summary.

### Changed

- **Fewer empty cards.** The AI has new instructions: no "I will check and come back", no repeats, and nothing for a question to somebody else. A card closes when you have said it.
- **An unsure answer to a direct question** takes the main place, marked **Not sure**, instead of waiting as a small chip.
- **Shorter waits.** A question with a remark behind it, a question without a question mark, and a second try after a blocked answer start sooner.
- **No reminders in the middle of a call** about promises and open questions. They are under Context, in the summary and in the follow-up draft.
- **One setup.** The first window is the only place that asks for keys and permissions. Settings, Setup guide opens it again.

### Removed

- The speech services Soniox and Gladia, and the AI from OpenAI, Google, Mistral and Groq. Wingman uses Deepgram and Anthropic. A settings file that names another one still loads, and the default counts.
- The fact cards and the "Confirm client" box, which needed a list (`entities.json`) that Wingman never made. Your own file is left alone, but no longer read.
- 48 fine-tuning settings that only the settings file could reach. Old files still load; these values are ignored.

If you go back to 0.0.5, first turn on the saving of sound in Settings: 0.0.5 does not know this setting and stops at it.

## 0.0.5 - 2026-12-24

Two fixes in the answer window, both seen in the first day of use. How Wingman finds and checks its answers did not change.

### Fixed

- **The logo in the answer window is back.** The installed app of 0.0.4 left the picture out and showed a broken image. The start check of every build now looks for it.
- **The live text is large enough to read.** It was drawn at 60 percent of the size in Settings (13 pixels instead of 22). It now has the size that you set. A long sentence takes two lines, so its end stays in view. If you made this text larger in 0.0.4, set it back.

## 0.0.4 - 2026-12-23

The first public version with files to download. 0.0.3 was built and checked, but an audit found the problems below before it went out; what is new in 0.0.3 is new here too. It is still an early version: card quality with the real AI is not proven. Check a price, a date or a limit against your own notes before you say it.

### Fixed

- **Hide all: an old "hidden" no longer counts for a new press.** Only the answer window's reply to your last press does. When the window cannot be reached, Wingman warns you at once and offers "Try to hide again". If the answer window crashes while it is hidden, it comes back hidden.
- **Ask Wingman shows nothing before the whole answer is checked.** A wrong price could flash up while the answer was written. A number in your question no longer proves itself, and the currency, the subject and the date must match the call.
- **Whose price it is.** A heading such as "Client: Globex" stays with the lines below it, so its price is not given for another client. An ordinary heading ("Design", "Frequently asked questions") does not get in the way.
- **What the note really says.** "We cannot", "maybe", a question and "excluded" are no longer read as a yes. Two months are not two years, and "five" is checked like 5. "It is included" is checked also when the AI is sure.
- Notes written as "Q: How much is hosting?" and "A: $50" back that price. So does "Hourly rate: $95" for "$95 an hour".
- **A phone call on speaker** can be turned on in the downloaded app: write "Phone call on speaker" on a line of its own in the meeting's text. Before, this needed the command line.
- The chips of an English call no longer take the Hebrew title of a prepared card. A title that mixes both languages can still show.
- **More ways to write a price or a date are read right.** "+ VAT" is not "including VAT". What something costs you is not the price. A client's price in a plain sentence ("Globex pays $90") stays with that client. Dates such as 2027-04-20 are compared, and a date or price that was moved ("from May 3 to June 7") no longer counts. "Yes, it is included" is held back when your notes say you do not offer it, and so is a guarantee that your notes refuse. A right date in Hebrew is no longer held back.
- **If the app crashes during a call, the call goes on and is saved.** Open Wingman again to stop it. Your microphone is not heard after the crash, and Hide all then says that it cannot confirm, instead of "hidden".
- **The follow-up email written without the AI** no longer contains your agenda or your notes about the other side. No summary and no email when nobody spoke.
- "Use my next calendar event" finds the right meeting in long calendars, on holidays, and when a repeating meeting was moved or cancelled.
- "Last time" notes about one client no longer show for a person with the same name at another company.
- The hourly AI limit also stops the call memory. Calls cut off by a power loss are marked and can be searched. Wingman says why when it cannot create its data folder.
- The questions before deleting are in Hebrew in a Hebrew window. The privacy page says that notes from earlier calls go to your AI service.

### Changed

- The 30 days in the settings only make the Readiness check list old calls. The texts now say that nothing is deleted by itself.
- The preparation screen says that files marked "Theirs" are still sent to your AI service.
- The evaluation has a new method: an answer must be seen in time, belong to the question and say what was expected. Every miss is listed. On these scripted meetings 0.0.4 scores the same as 0.0.3: this version is safer, not better at answering.
- The README and the guides are rewritten for people who are not developers, with new pictures. The code has comments that explain the hard parts.

## 0.0.3 - 2026-12-23

Built and checked, but not published. 0.0.2 was built and checked too, but an audit found the problems below before it went out.

### Added

- **Hide all tells you when it is done.** The answer window confirms that it is off the screen. If it cannot, Wingman says so and asks you to stop sharing. The main window covers itself at once, and stays covered when it cannot read its own state.
- A more honest evaluation: right answers in time, refused figures, and interruptions, as three numbers.
- The Hebrew status lines name the Hebrew buttons.
- **Whose words.** Mail, invites and web pages you attach are marked "Theirs": Wingman reads them, but never suggests their prices or dates as your words. You can change it per file.
- "Looking..." shows as soon as you ask, and the answer also shows in quiet mode.
- Settings can back up a broken settings file and start with the defaults, and names the key that is wrong.
- Home says whether a summary is being written or failed, and a notification comes when one made in the background is ready. A summary made without the AI says so and can be written again.
- Prices for the current Claude models.
- **Hide all has a key**: Ctrl+Opt+B (Ctrl+Alt+Shift+B on Windows), at any time.
- Mac: Wingman names the permission when no sound ever came from the computer, and offers a free sound check after an update.
- **Every answer says who wrote it** in the answer window: Prepared, AI · unverified, or Buy time. The text is larger, and so is the newest card on Home.
- The size of the answer text can be set, and practice works on a computer with one screen.

### Fixed

- **Attached files reach the answers.** A small file was never used. Small files are now sent whole, each under its own name, and Ask can read them and your typed notes.
- **The preparation is kept** when you press Save or Start. When the meeting or its files change, Wingman says to prepare again. It also says when it read only part of long material.
- **Long meetings keep every action item, decision and question** in the summary, the export and the follow-up. One bad item in an AI reply no longer drops the rest of it.
- **A transcription outage is not silence.** The call no longer stops itself while people talk, the other service is tried again, and what was not heard is marked in the transcript and the summary. The lost audio is not transcribed later.
- **The language of a new install follows the system.** An English user no longer gets Hebrew menus and warnings. An install that showed Hebrew stays Hebrew. The line you say at the start is in the language of the call.
- "AI paused" shows only when the AI is paused, and says why. The Focus layout keeps one important warning readable.
- **A call that stopped early shows what was saved.** It said "Nothing was saved" and offered only Delete.
- The Privacy page says what is sent: the sound of both sides goes to Deepgram during a call. The choice to keep it out of Deepgram's training is on that page.
- **Fewer questions without an answer.** The AI is told which language to write in, so an answer is no longer lost because it came in the other one. "You keep them 60 days." and "Correct?" are read as one question. A good answer under a stray remark is used.
- **Stricter checks of what the notes say.** Percentages, counts, durations and prices without a currency sign are checked against your notes. When the AI is not sure, "it is included" is not shown for something your notes never mention. Dates such as "March 5" and prices such as "640 a month" are no longer blocked by mistake.
- A price, date or promise that your notes do not cover gets a safe line to say, not an empty screen.
- **Summary:** a promise of the other side is no longer listed as yours as often, a task is not listed twice for an unnamed voice, and a question stays open until someone else has spoken.
- A tapped warning no longer keeps newer answers away for the rest of the call.
- An answer that the AI labelled in an unexpected way is shown, not dropped. The summary lists a question or a task once.
- The Summary tab opens with the summary and what was agreed. The key bar names the right key for More. When the AI is paused, the answer window says why.
- The first screen says what Wingman does and how long the setup takes. The setup and review texts no longer say things that are not so, and a call that waits for you no longer says it is listening.
- The "Help engine" tab in Settings is now called "AI and cost". A failed summary no longer shows in green.
- Hebrew: bullets are no longer cut off, the arrow keys move the right way, and "suggestion" no longer reads as a price offer.
- Windows: Stop no longer cuts off a long summary, and the screen stays awake during a call (not tried on a real PC).
- Deleting a prepared meeting also removes it from the recent ones. Notifications no longer name a client or a meeting. The Clear key empties the whole card area.
- Settings say what they do, and one that did nothing is gone. Diagnose explains why a card did not show, without what was said.
- **Voices without a name are told apart** (Speaker 1, 2, 3), so an action item does not land on "them".
- The ask key takes your whole question. Only a newer question cancels its answer.
- A check-in ("Right?"), a side remark or an unsure guess no longer removes the answer you are reading.
- A price from your notes is accepted in other words too: 1,200 ₪ and 1200 ש"ח, $50 and 50 dollars, and after "it costs". Another currency is refused.
- Prices with the sign after the number and in other currencies are checked (500€, ₹5000, CHF 1'500). Ask no longer accepts a number because its digits appear somewhere.
- In a language Wingman cannot check, it suggests no lines to say.
- "Last time" notes show only for the same person, not for another one with the same first name.
- The follow-up draft keeps only links and numbers that you gave.
- Reading an old call never renames or rewrites its files, and a damaged people list is not written over.
- Choosing Sonnet 5.6 or Opus 5.6 no longer makes the calls to that model fail (checked against the documentation, not with a real call). A model without a price counts at a high price, so the spending limits hold.
- Long meetings get more room for the summary, and one that was cut off is asked again.
- The call pages are in Hebrew in a Hebrew window. "Copy summary" includes the open questions.
- "Catch me up" from the menu opens in the answer window and no longer stays on "loading".
- Phone mode no longer swaps the two voices after a reconnect.
- A badly formed web page or mail cannot freeze the app. The installed app ignores settings that are only for tests.
- **A price of another customer.** "Acme hosting is $500" is no longer accepted when your notes only give the price for Globex, for another plan (also when it is called "business" or "team"), or for another service. The same for dates: a planning call by Friday is not the delivery.
- A count that your notes contradict is held back, also when it is below 10, written as a word, or came from the question ("does it include 60?").
- A lowest price ("from $50") is not said as the price, and an expired offer does not count.
- The "latest answer" on Home no longer jumps back to a warning that was already resolved.
- "Cost $50" and "Cost $500" are both shown in the details of a card.
- A prepared answer that quiet mode hid no longer counts as shown, so you get it the next time you are asked. A weak match waits as a small chip until the AI agrees.
- Windows: the global keys use Shift too, so letters typed with AltGr stay letters.

### Changed

- After an update the old app is kept until the new one has started, and comes back if it does not (Mac).
- An update is refused when it cannot start, and on a Mac also when it cannot read your settings.
- The release check refuses files that the update button would not offer. A release is built only from a commit on main whose tests pass, and a published one is never changed.
- The AI no longer guesses that a call is an interview, because that turns on practice coaching. You or your plan choose it.
- The evaluation counts a question without an answer as slow, and gives nothing for repeating the question or pasting the notes.

## 0.0.2 - 2026-12-22

Not published. It is still an early version: card quality with the real AI is not proven, and nobody has made a real call with this version on Windows yet. The apps are not signed, so macOS and Windows warn at the first start.

### Added

- **Hide all meeting content.** One switch in the window and in the menu: it closes the answer window, covers the Wingman window (Stop stays) and keeps names out of the menu and notifications, until you turn it off.
- **Practice before keys.** The first window offers a practice call before it asks for any key, and comes back after the call.
- **Update button.** When a new version is published on GitHub, the window and the menu show a button. A click downloads it, checks it, installs it and restarts Wingman. `updates.check: false` turns the question to GitHub off.
- **Checked downloads.** Every release has a `SHA256SUMS.txt`, and the files are compared with it before the release goes out. Developer files are no longer inside the app.

### Fixed

- **Closed cards stay closed.** When the answer window had to reload late in a long call, cards that were closed long before could come back as new. Card rows now carry a number and a revision, and the window applies them in order.
- **Answer window on Windows.** The window now gets the call's id from the engine, so the transcript, pins and call state also work when the `calls/latest` link cannot be made, and a link left from an older call is never shown.
- **No answer pack.** Without an answer pack (a new user, or the empty starter pack), the AI stopped answering about a minute into every call. It now answers for the whole call.
- "Ask me before listening starts": the speech service is contacted after you press Start listening, not before.
- `stt.keyterms.enabled: off` also stops the names from your plan.
- Deleting a call also removes its rescue copies and what `people.json` remembers from it, checks the result, and says when something is left. "Stop and delete" no longer says deleted when it was not.
- The example pack no longer fills files that your own pack lacks.
- A price or a date from your notes is accepted in an answer only when the notes state it about the same thing.
- A card that code sends as a small chip stays a chip. A card that was stopped no longer blocks the next one. Details are not shown twice.
- The monthly cost in the readiness check counts each call once, and only this year's month.
- A summary written in the background keeps the call's `--set` settings and its spending cap.
- Lines are not lost from the call memory when the model's answer cannot be used once.
- An old warning no longer keeps the large card when a new question gets its answer. The warning waits as a chip.
- **Hebrew window.** The setup page, the menu status, the notifications and the questions before a delete are in Hebrew too. A currency sign or a percent sign stays on the right side of its number.
- **Settings.** "Answer window layout" is under Basics, no setting shows twice, and the "Live tips" switch works in the live reading engine.
- **Windows.** The app can start its bundled tools without hanging on a hidden error window, notifications carry the app's id, a left click on the tray icon opens the window, and helper files stay in one folder.
- Speech recovers at once when the service closes the connection cleanly.
- Reminders of open points come only near the end of a call.
- `ANTHROPIC_BASE_URL` in your environment is ignored: call text and the key go only to the official address.
- A refused Start names the real reason, and a key saved in Settings is checked at once.

## 0.0.1 - 2026-11-10

Initial release. This is an early version.

Highlights: a live agent for meetings that builds context as the call goes and shows short cards from what happens, in English and Hebrew, on macOS and Windows, with a practice call that needs no keys. You download the app and paste two keys; no Node, Homebrew or ffmpeg is needed. A first run with the real AI did not pass the quality lines, so card quality is not proven; see [docs/ROADMAP.md](docs/ROADMAP.md#evidence-so-far).

### Added

- **No ffmpeg for users.** The app records the microphone itself in a hidden window and hands 16 kHz audio to the engine over a private local socket. On Windows the other side's audio is captured with Electron's loopback audio. macOS system audio is still the bundled AudioTee. ffmpeg stays only as a developer fallback (`WINGMAN_MIC_ENGINE=ffmpeg`, terminal runs, file replay). A blocked microphone or a microphone used by another program now shows its own bar, in English and Hebrew.
- **Live call loop.** Two audio channels (microphone for you, system audio for the other side through a Core Audio tap on macOS or loopback on Windows) go to two Deepgram Nova-3 streams, so the speaker is always known. A reconnect buffer replays the last two seconds after a dropped connection, and speaker numbers restart with each connection so one person never gets another person's label.
- **Live reading.** The default engine. The AI reads the call as it grows and decides when a card helps: answers, replies, checks, terms, prompts and notes. A strong question asks the model at once; other lines wait in an observer window. Classic (the older question gate) is kept as a fallback: set `moments: {engine: legacy}` in the settings file.
- **Call memory.** A small model keeps a short memory of the call (topic, people, numbers, promises, open questions) and every model call reads it. A new call can start with "Last time" facts about people you met before. The memory is checked on a long call, after a name the speech-to-text garbles, and at Stop.
- **Cards that stay short.** Answer, Check, Prompt and Fact cards. A line is shown whole. Low-confidence cards become small chips, and "Fewer like this" teaches Wingman what you do not want. Open, Promises, Cover and Earlier cards sit behind one Context button, and Catch me up is the main button.
- **Guards in code.** Prices, dates and promises in AI text become a "Buy time" line. Numbers you say are checked against your notes and the call memory, and a mismatch shows a Check card. Practice mode adds a salary guard.
- **A floor without AI.** When the AI is paused, a language-neutral floor (speech-to-text question marks, digits and money, your name, short sentence shape) and your prepared answers still decide where a card helps. A calm "AI paused" bar says so. An optional early start (off) begins the direct call on a stable partial.
- **Your own answers.** A pack holds your answer bank, house style and keyterms, and a profile holds your name and business. Starter packs for sales, support, job-interview practice and an empty pack come in Hebrew and English. `wingman pack from-notes` drafts cards from your own notes; every draft goes through the guards.
- **Context and modes.** Give context as pasted text, dropped files (.txt, .md, .docx, .eml, .pdf, .ics), a web address (https), a calendar link, or your next calendar event. Wingman shows **What Wingman knows** once before the call: untick or edit lines. Wingman guesses the kind of call; you can lock it or write your own mode. Web lookup of one term is opt-in, with a source and a cost cap.
- **Ask, recap and summary.** Ctrl+Opt+A asks Wingman a question and shows a "For you" card; arithmetic is computed locally. Catch me up gives a five-line sheet. After the call, a summary with decisions, next steps and a follow-up email draft; prices, dates and promises become placeholders.
- **First run is two keys.** The first window asks only for the Deepgram and Anthropic keys. Each is checked with one cheap request and saved only when the service accepts it. A wrong key, no credit, no network and a blocked microphone each get a plain message and a fix button, in English and Hebrew. Then it offers a practice call and a real call. Keys are kept in the macOS Keychain, or encrypted with Windows data protection on Windows (ADR 70).
- **Menu-bar app.** Home, Calls and Settings; a guided first-run setup (Try it, Connect, Allow); a readiness check; quick calls, prepared meetings and an offline practice call with a pretend client. The window follows the system language (English or Hebrew), including right-to-left layout.
- **Answer window.** A second-screen window with one large card, small chips, a status dot and a Focus layout. Long lines clamp with More and are never cut with an ellipsis. Cards fade after a few minutes. Hebrew and mixed text is right-to-left aware.
- **Group calls and practice.** Several speakers on the other side are told apart; their own talk is shown muted and cards wait; an alert shows when someone turns to you. Interview mode is a practice coach that builds on your own notes.
- **Command line and installer.** The `wingman` command drives the running app over an owner-only local socket. `install.sh` has check, dry run, update and uninstall modes and never uses sudo. `pnpm dist` builds an unsigned, self-contained `Wingman.app` and `.dmg` on a Mac, and an unsigned per-user `Wingman-Setup-<version>-x64.exe` on Windows (keys kept with Windows data protection, `Wingman --wingman-smoke` install check). The release workflow builds and attaches both on a `v*` tag. If a release has no file for your system, build from source.
- **Evaluation tools.** `pnpm eval` with a quality baseline and ship thresholds (`pnpm eval:ship`, which fails today on purpose until a recorded run exists); 32 invented dev meetings and three held-out splits; a memory eval of 24 invented calls; a 120-case judgement set; cassette recording and replay (`pnpm morning`, `pnpm replay`); and a bad-model control that must fail the gate. See [docs/RECORDING-EVALS.md](docs/RECORDING-EVALS.md).
- **Tests and CI.** About 2,000 unit and end-to-end tests on a virtual clock with fake models and streams, snapshot checks for the windows in English and Hebrew, and a CI workflow. Windows CI runs the type check, the unit tests and a packaging check (build, install, start, uninstall); Linux and macOS also run end-to-end tests and `pnpm eval`.
- **Documentation.** Step-by-step install for macOS and Windows (including the unsigned-app steps), the two-key setup with costs, languages and how to add one, the call memory design, troubleshooting, architecture, 105 architecture decision records, privacy and security guide, user guide, getting started, development guide, troubleshooting, pack format, examples and the roadmap.

### Changed in the last round before release

- **Example answers are opt-in.** A new user has no prepared cards until they copy a starter pack or write one. The practice call and the demo still use the invented example pack.
- **Hebrew numbers and weekdays.** Speech to text sometimes writes "60 1000" or "יום 4º"; these are now read as 60000 and as the weekday name before Wingman uses the text.
- **Fewer false "still unanswered" tips.** No tip while the memory is being updated, none for a question the user answered, and no repeat of a promise that was already offered.
- **Replies with a missing field are kept.** A card is no longer dropped because its value or aim line is missing. The memory patch reader accepts plain-text facts.
- **Card language follows the call.** A card in the wrong language for the question is dropped, and a promise tip carries a label in its own language.
- **Unused settings removed.** `cards.lockoutMs`, `frame.model`, `frame.everyMs`, `frame.minNewWords`, `frame.timeoutMs`, `frame.enabled` and `privacy.storeAudio` did nothing, so they are gone. Audio is still never saved.
- **Direct questions get an answer.** The live reading no longer skips a direct question when the notes, the memory or a prepared card hold the answer. With no answer it says what to ask or check, not a bare "I will check". Lines under a card (why, more) are always in the card's language. Reminders for promises need a named owner.
- **Faster first card.** The connection to the model is opened when the call starts, so the first question no longer waits for it (measured 1.3 to 2.5 s cold, 0.8 to 0.9 s warm). Speech-to-text ends a sentence sooner when its own end mark does not come (ADR 77).
- **Figures from your own notes.** An answer card may now show a price, number or date when your notes, brief, background files, prepared cards or your own words in the call hold that exact figure. A figure from anywhere else, a near miss ($45 when the notes say $49) and anything the other side said stay blocked, and a promise stays blocked unless your notes state it (ADR 78). A question that opens with another person's name no longer gets a "buy time" line when its answer is blocked.
- **Recording tools.** `--pace` above 1 is refused for a real recording unless `--fast-ok` is given, and the evaluation refuses a paced recording for the ship lines.
- **A truer card count in the replay.** The test engine now starts the call clock on its virtual clock, so "Before you finish" reminders no longer fire in the first minute of every replayed meeting, and a replay against a recording uses the shipped `reflex.stall: false` (no generic "I will check" cards). The replay shows 123 cards (32 an hour) where it showed 178 (47 an hour). The app is unchanged. `scripts/card-breakdown.ts` lists the cards by kind, source, VALUE, CONF and silent window with the recorded judge verdict.

### Fixed
- **Practice call without ffmpeg.** The practice call and `pnpm demo` stopped with "ffmpeg not runnable" on any computer without ffmpeg (every Windows PC). A plain WAV file is now read directly.
- **Practice call stays offline.** With an Anthropic key saved, the practice call still sent a few model requests. All its AI roles are now scripted, so nothing leaves the computer.
- **Downloaded app.** The tray menu, note window and practice call now follow the language setting; Export, the call mode picker, earlier calls, learning and lookup work; opening Wingman again on a Mac brings up the window.
- **First run.** After you save the keys, Start no longer says a key is missing, and "Start a real call" no longer empties the page. The practice call plays in the language of the window you pressed it in. The macOS step 2 text no longer asks you to start a call you cannot start yet.
- **Deleting a call** also removes the names, topic and open promises Wingman remembered from it.
- **Mixed Hebrew and English lines** in the main window keep English phrases in order ("Google Cloud Platform", "PHP 8.2").
- **Answer window states.** The window now keeps one value for each thing it used to read back from the screen. One sheet is open at a time (rewind, Catch me up, More or checklist) with one timer. A closed Catch me up sheet stays closed, and recap rows nobody asked for (after a reload or in a new call) do not open it. Pause is kept by the app and sent in full, so a new call never starts paused and a page reload keeps it. Rows that arrive after the call ended are dropped. Tip timers can no longer remove a newer tip. An empty "me" line no longer hides the other side's line. A card you pinned keeps a close from the engine and dims when you unpin it, and pins come back after a reload.

- **Windows.** The call memory file could not be saved on Windows (the disk flush needed a writable handle). Short tools now end after a time limit instead of staying open, and the install check says how a tool ended.
- **Reliability.** Audio sources restart by themselves and the call survives sleep, stray errors and a full disk. A speech socket that opens but hears nothing for 20 s is reopened. Opens and reconnects have a time limit, and the red bar shows if the call starts without speech. Stop writes the call record first, and shutdown has one deadline. A failing AI never leaves an empty screen: an ask that fails shows a short card and the "AI not answering" bar.
- **Hebrew Settings and Calls screens.** In Hebrew, 33 of the 38 settings still showed their English label and help, and the Settings page text, the keys block, the Calls list, the usefulness strip and the call review tabs were English. They are now in Hebrew (the microphone "System default" too), and any English text left in the Hebrew window keeps its own direction.
- **Dock icon.** On macOS the Dock icon was larger than other apps (it used the full-bleed tile). It now uses the Mac icon with the Apple grid margin.
- **Edits during a call.** A change you made to "What Wingman knows" during a call was saved but never used. The engine now applies it within a second, and a line you removed does not come back.
- **One screen.** On a laptop with one screen the readiness check said "not ready" and Start was disabled. It is now a warning: the call works, the answer window stays closed unless you turn on the one-screen option.
- **Very long calls.** On a call of about 40,000 words the memory loop keeps a call-wide cursor, so it does not stop reading new lines after the transcript drops its middle.
- **Window flows.** Pasted API keys now survive a redraw of the first-run window and of Settings (they are kept in page memory until sent). The readiness check, the Start flow, the plan editor, the first-run steps, Stop and Quiet each have one explicit state, so a double click or a late answer no longer starts twice, shows the wrong plan, rates the wrong call or pulls you back a step. Sheets close when you change view, and the note window sends a note only once.

- **State machines.** The menu-bar controller has one slot (idle, readiness check or call), the call phase moves only along allowed steps, and each capture channel has a state with a start token. This fixes: a call starting during the readiness check, a late "listening" line undoing Stop, an old call's output leaking into the new call, a second readiness check getting no result, the microphone opening after the macOS prompt when the call had already stopped, a background summary reported as a failure (and a second writer allowed), a new call starting while the app quits, `wingman start` reporting success for a call that never started, a hidden capture window left after a failed load, the Start listening key retried every second, an older key check overwriting a newer key, and two audio processes holding the mic together.

- **Stop and the engine state.** The call phase is one forward-only value, so nothing starts after Stop (no late ask or recap card, no health timer after a Stop during startup, no restarted observer or memory timer). An STT channel runs one socket operation at a time, so a reopen, a failback and a provider switch can no longer leave a socket open. A permanent STT error takes over a running wake-up retry. The mic bar shows the worst of "device down", "never heard" and "long silence". A flow topic is dropped when its discussion has ended.

### Security and privacy

- No telemetry and no cloud account. Audio is never stored. By default nothing leaves your Mac except audio to Deepgram and call text to Anthropic. Three opt-in features contact the hosts you give them: a web address as context, a calendar .ics link, and web lookup (off by default).
- API keys are kept in the Keychain on macOS and in files encrypted for your Windows user (DPAPI) on Windows, with one lookup order everywhere (key store, then environment variable, then a legacy `keys.env`).
- The control socket and call files are owner-only. The app asks for confirmation before a call is started or deleted from the command line.
- Strict Content-Security-Policy in the Electron windows; Electron fuses are set at build time.
- Optional Deepgram model-improvement opt-out (`stt.deepgram.mipOptOut`).

### Known limits

- The app supports macOS 14.2 or newer (Apple Silicon) and Windows 10 or 11 (64-bit). Windows audio capture, the key store and the tool process were tested with fakes only, not yet on a real Windows machine. There is no Linux app. See [docs/ROADMAP.md](docs/ROADMAP.md).
- English and Hebrew (including mixed speech) are supported; other languages are not supported yet and show a notice.
- Builds are unsigned: macOS needs the Open Anyway step and Windows shows SmartScreen.
- A first recorded run with the real AI failed most quality lines (few useful cards, some wrong or in the wrong language). Hebrew speech to text is weaker than English. See [docs/ROADMAP.md](docs/ROADMAP.md#evidence-so-far).
