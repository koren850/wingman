# User guide

For people who have installed Wingman and use it on calls. It covers everyday use after it is installed: what Wingman does, the first run, the windows, the review step before a call, call kinds and modes, updating, where your files live, profile and pack, practice and prep mode, group call mode, words used in Wingman and the command line. For install and requirements see the [README](../README.md#install); for a first walk-through see [Getting started](GETTING-STARTED.md); for every setting and hotkey see [app/README.md](../app/README.md).

Contents: [What Wingman does](#what-wingman-does) · [First run](#first-run) · [Tour of the windows](#tour-of-the-windows) · [Before a call: What Wingman knows](#before-a-call-what-wingman-knows) · [Meeting context](#meeting-context-what-you-can-add) · [Call kinds and modes](#call-kinds-and-modes) · [Long calls and lost connections](#long-calls-and-lost-connections) · [The menu-bar menu](#the-menu-bar-menu) · [Update and uninstall](#update-and-uninstall) · [Where your files live](#where-your-files-live) · [Profile and pack](#profile-and-pack) · [Practice and prep mode](#practice-and-prep-mode) · [Group call mode](#group-call-mode) · [Languages](#languages) · [How Wingman decides and remembers](#how-wingman-decides-and-remembers) · [Mac and Windows](#mac-and-windows) · [Words used in Wingman](#words-used-in-wingman) · [Command line](#command-line)

## What Wingman does

Wingman is a live agent for your meeting. You can give it context before the meeting (optional). During the meeting it builds context by itself, like a Claude session that listens: who is there, what was decided, which numbers were said, what you promised, what is still open. From what happens it shows short cards in the answer window.

A **moment** is a point in the call where a short private nudge would help: a question, an objection, a number that does not fit, a term you may not know, a promise, a topic you planned to cover. Wingman checks the call after each line and decides if a card helps. Most lines are not a moment and get no card.

**Live reading** is the default help engine. **Classic** is the older mode that reacts to questions only; you turn it on with `moments: {engine: legacy}` in the settings file (see "Words used in Wingman" below), and it is also what runs when the AI is down. **Scripted** and **recorded** are words you will see in the docs: a scripted number comes from test replies written in advance and shows that the parts work; a recorded number comes from the real AI. Recorded numbers for live reading exist, and card quality is still the weak part ([ROADMAP](ROADMAP.md#evidence-so-far)).

## First run

Open **Wingman** (Spotlight or Launchpad on a Mac, the Start menu on Windows). A downloaded app that is not signed yet needs one extra step the first time: see [Getting started](GETTING-STARTED.md#part-1-install-the-app). The first window is a short welcome with three steps. You need no terminal and you edit no file. English and Hebrew both work: the language box at the top changes the window at once.

1. **Your two keys.** Wingman needs two keys, one from Deepgram (it turns the call into text) and one from Anthropic (it writes the answers). Each box has a button that opens the right page, a plain line about what it does and what it costs: about $1.40 per hour of call for Deepgram plus about 5 to 20 cents an hour for Anthropic. Paste each key and press **Check and save**. Wingman checks each key with one small request, and saves it only when the service accepts it. It then tells you in plain words if something is wrong:
   - **The service did not accept the key.** You copied only part of it, or it was switched off. **Get a new key** opens the page.
   - **The key is right but the account has no credit.** Press **Add credit**, add a few dollars, then **Check again**. You can still go on to a practice call.
   - **Wingman cannot reach the service.** Check your internet connection and press **Try again**. You do not paste the key a second time.
2. **Let Wingman hear.** On a Mac, allow the microphone (a box from macOS asks once) and switch on System Audio Recording for Wingman in System Settings, then press **I switched it on**. After you switch it on, **quit Wingman and open it again**: macOS gives no live status for it. On Windows, only the microphone switch exists. If Windows blocks it, **Open Windows microphone settings** takes you to the right page. Windows needs no permission for the sound of the other people on the call.
3. **Ready.** Press **Start a practice call**: a pretend client plays through the real call loop and the real answer window. It is free, needs no internet, and nothing leaves your computer. When you are ready, press **Start a real call**.

Where the keys are kept: in the macOS Keychain on a Mac, encrypted for your account with Windows data protection on Windows. They are never written to a plain file.

If you press **Set up later**, you land on Home. Start is off with the reason and a **Fix it** button, and the practice call still works. **Settings, Setup guide** opens the welcome again when keys are missing.

The three-step setup card on Home (**Try it**, **Connect**, **Allow**) stays for people who set Wingman up the older way, and it shows what is still open.

**Meeting context (optional).** Choose **Add meeting context** to give Wingman background before a call: paste an invite, an email or notes, or add a file, a web address or your next calendar event (the full list is under [Meeting context](#meeting-context-what-you-can-add)). Under **More details** you can add who is joining, the goal and what you must cover. **Prepare** shows what Wingman understood; you can fix or remove any line. A saved meeting stays until you delete it and can start many calls. **Two language settings.** The Wingman window follows your system language (English or Hebrew). Change it under Settings, Basics, Window language: Same as the system, English or Hebrew. The answer window, the menu and the warnings follow `ui.language` (**Answer window language**): see [Languages](#languages).

Below the setup card is **Make it yours (optional)**. Nothing in it is needed to start, and each item can be skipped:

- **About you.** Your name and how to address you. (Also in Settings later.)
- **Your privacy.** Two choices: ask before listening starts, and keep your audio out of Deepgram's model training.
- **Choose your microphone.** Pick the one you use. Avoid AirPods for the first call.
- **Starter answers.** Pick a starter (sales, customer support, job interview practice, empty, or the web hosting example). It is copied to your own folder and you edit the copy.
- **Run the readiness check.** Tests the mic, system audio, keys, speech service and the AI.

Every step can be skipped and reopened from **Settings, Setup guide**.

Without the app, from the terminal: `cd app && pnpm dashboard`. See [app/README.md](../app/README.md) for all commands, settings and hotkeys.

Notes:
- `pnpm run doctor`, not `pnpm doctor` (the second one is pnpm's own command).
- Never put keys in the repo. Wingman keeps them in the secure store of your system (macOS Keychain, Windows data protection).
- No second screen yet? Turn on the one-screen option in the setup (Home, setup card, Allow), and never share that screen.

## Tour of the windows

All pictures use invented data. The client, the numbers and the answers are made up.

### The answer window

This is the window you read during a call. Put it on the second screen. With live reading (the default) it shows one card at a time, large, and keeps the others as small chips.

<img src="ux/answer-window-live.png" alt="The answer window with live reading: a transcript strip, one big Check card, four chips, a Context button, Catch me up and the key bar" width="560">

1. **Header.** **Listening** means Wingman hears the call (it says **Paused** when you pause it). The dot next to it is the health dot: green means everything works, amber means something is weaker than usual (for example a weak microphone), red means something does not work. Point at it to read the reason. The pill at the end is the kind of call, for example **Client (auto)**. "(auto)" means Wingman is guessing.
2. **What was said.** The last line of the other side and your own last line, small, so you can see what the card is about.
3. **The card.** One big card with its line in full. The mark and the word say what it is. An answer says who wrote it: **Prepared** (you did), **AI · unverified** or **Buy time**. The other cards are **Careful**, **Suggestion** and **Fact**. A line under it says why ("Because: ...") and what it is about ("about: ..."). Check the answer before you say it.
4. **Chips.** The cards that wait. Each chip has its label, its kind mark and its age. A bold dot means you have not seen it yet.
5. **Context** and **Catch me up.** Context opens the open questions, the promises, the topics you wanted to cover and the earlier cards. Catch me up writes a short recap of the call so far.
6. **Key bar.** Ctrl+Opt+A asks Wingman, M opens the rest of the card, P pauses. Press **?** to see all keys.

#### More on a card

<img src="ux/answer-window-more.png" alt="The answer window with a card opened by More: three short points and a price from the brief" width="560">

**More** opens the rest of the card: short points, a number from your notes, and the reason. **Less** closes it. Cards are short on purpose: the line you can say comes first.

#### The classic window

If you set the help engine to Classic in the settings file, or the AI is down, the window shows the older layout: what they said, one big answer (**Prepared** in green when it comes from your own answer pack, **AI, unverified** with a dashed border when the AI wrote it), a small "buy time" line, a **More** button with the extra panel (numbered chips for phone numbers, emails and domains, your checklist, the client card and the AI notes), and the key bar. In **Settings, Answer window layout** you can switch between **Focus** (default) and **Full**, which shows everything at once. The rest of this guide applies to both windows.

#### For you cards

A **For you** card answers a question you ask Wingman: say it out loud (Ctrl+Opt+A, or by voice when `assist.answerMe` is `always`) or type it. A sum is worked out in code, never by the AI. The card is marked **For you**, and the other side's question stays above it.

<img src="ux/for-you-card.png" alt="A For you card in Hebrew: the user's question about CDN and DNS, the answer in large text with two short points, and a For you math line, 36 + 42 = 78" width="560">

#### Cards, chips and keys

- **The card is the biggest thing on screen.** What they said is one small line above it. The card shows its line in full. A long line shows three lines and a **More** button; More opens the rest. A card never ends in a cut sentence.
- **A card Wingman is unsure about** becomes a chip, not a card. Wingman shows a card only when it is useful enough; the bar is higher for kinds of cards you rated down.
- **Chips** are the waiting cards. A chip shows its label, or the kind word (Answer, Careful, Suggestion, Fact) when it has no label. A fact chip reads "label: value". Every chip has a small mark for its kind, its age, and a bold dot while you have not seen it yet.
- **Old cards fade.** After 3 minutes an answer fades, its age turns amber, and a line "about: ..." says which question it answered. After 6 minutes an answer or a suggestion becomes a chip. A Careful card and a pinned card stay until you handle them.
- **Careful.** A number, date or promise does not match what was said. A new one flashes amber and takes the card seat. The card it replaced moves to the chips.
- **Context** is one button with a count. It opens a small list: open questions, promises, topics not covered yet, and earlier cards. **Catch me up** is the one highlighted button.
- **Buttons on a card** (useful, not useful, more) appear when you point at the card, when the card has the keyboard focus, or when it is a minute old. Under the three dots: Pin, Copy, **Fewer like this** and Dismiss. Fewer like this tells Wingman that this kind of card was not worth showing. The card leaves, and Wingman raises the bar for that kind for the rest of the call. Undo brings the card back for 30 seconds. Wingman also remembers across calls which kinds of cards you rate down, and shows fewer of them. It keeps only counts, no text.
- **Keys.** The window never takes the focus by itself, so the global keys (Ctrl+Opt+S pin, Ctrl+Opt+H useful, Ctrl+Opt+X not useful, Ctrl+Opt+D dismiss, Ctrl+Opt+M more, Ctrl+Opt+Z undo, Ctrl+Opt+U catch me up; on Windows Opt is Alt) are the normal way. If you give the window the keyboard focus, Tab moves between the card, its buttons and the chips, with a clear ring. Enter opens More, Esc dismisses (or closes a list first), P pins, 1 and 2 rate.
- **Screen readers** hear a Check, and the first card after a quiet time of 90 seconds. Other cards are silent, so they do not talk over the call.
- **Key hints** at the bottom show for the first 3 cards you ever see. After that only a small ? stays; press it to see all keys.

### Home, before a call

**Start** is the one main button. If Wingman is not ready (a key is missing, or the readiness check failed), Start is off and a line under it says why in plain words, with a **Fix it** button. After a failed check, a small **Start anyway** link remains. Until you have saved a first call, **Practice call** sits next to Start. The next meeting is a row of the meetings list with a **Next** tag.

### Home, during a call

<img src="ux/home-window.png" alt="The Home view of the main window during a call, with the timer, a client suggestion, quiet mode and a note box" width="640">

1. **Timer and state**: how long the call has run, and whether Wingman is listening. The dot next to the timer is green while it listens, and amber or red if something needs attention.
2. **Looks like ... Confirm client**: Wingman guesses who the call is with. Press **Confirm client** if it is right. The AI then gets that client's details.
3. **Quiet mode**: hides the cards in the answer window. They are still saved for the review.
4. **Note for the AI** and **Ask Wingman**: type a short note, or ask a question. **Listen for my question** lets you ask by voice.
5. **Show conversation**: the live text is hidden so it does not appear if you share your screen.
6. **Hide all** (top of the window, **Hide all meeting content** in the menu, or Ctrl+Opt+B; on Windows Ctrl+Alt+Shift+B) closes the answer window, covers this window and keeps names out of the menu and notifications. Wingman keeps listening. **Stop call** and **Show again** stay on the cover. It stays on, also for the next call, until you press **Show again**. The cover says when the answer window is really closed. If it says **Cannot confirm**, stop sharing your screen, then press **Try to hide again** or stop the call.
7. **Stop call** ends the call. To remove a call and everything saved from it, use **Calls**, then **Delete call**.

### Calls

<img src="ux/calls-page.png" alt="The Calls page with the next call to review, the card usefulness meter and a table of calls" width="640">

1. **Next up**: the call that most needs you. **Review** opens it.
2. **Card usefulness**: a meter of useful cards per hour, built from the calls you rated. It shows a dash until you have rated a few calls, and it names how many more it needs for a final result.
3. **Search transcripts**: find a word in all your calls.
4. **To do** column: **3 to rate** means three cards wait for a rating. **Summary ready** opens the written summary and email draft.
5. **Useful per h**: the useful cards per hour of that call. It stays empty until you rate its cards. A call is marked **Real call** or **Practice**.

### One call: Summary

<img src="ux/call-detail-followup.png" alt="A finished call opening on the Summary tab: big Copy follow-up email and Copy summary buttons, the summary, next steps, decisions and the email draft" width="640">

1. **Real call** or **Practice** shows what kind of call it was. **Delete call** removes it.
2. **Tabs**: **Summary**, **Rate** (mark each card useful or not), **Transcript**, **Missed questions** (questions with no card) and **Details**.
3. **Next steps**: tick them off when done. **Me** is for you, **Client** is for the other side.
4. **Follow-up email**: a draft written by the AI. Read it, then press **Copy follow-up email** (big button at the top; **Copy summary** is next to it). Placeholders such as `[fill in: ...]` are highlighted. The ended banner has an **Open summary** button, and a finished call opens on this tab. Rating cards (**Rate**) is optional. Wingman never sends anything.

### Setup guide

<img src="ux/setup-step.png" alt="The setup guide on the Home page: three steps (Try it, Connect, Allow) with the practice call open, then Make it yours (optional)" width="520">

1. **Set up Wingman** shows how many of the 3 steps are done ("1 of 3"). The first step, **Try it**, is a free practice call: a pretend caller talks to Wingman on your Mac, so you can see the windows before you pay for anything.
2. **Open** shows the details of a step. **Close** hides them again.
3. **Connect** has the two key fields (Deepgram and Anthropic). Paste a key, press **Save**, then **Test**. **Allow** covers the microphone, System Audio Recording and your screens.
4. **Make it yours (optional)** lists About you, Your privacy, Choose your microphone, Starter answers and the readiness check.
5. **Skip this step** is always allowed. You can come back from **Settings, Setup guide**.

The **Starter answers** item offers starter packs, so you do not begin with an empty folder:

<img src="ux/setup-starter-packs.png" alt="The Starter answers item open, with a Start from list: Sales, Customer support, Job interview practice, Empty pack and Web hosting example, and a Copy to my folder button" width="520">

1. **Start from**: pick the starter closest to your work. **Web hosting (example)** is the invented example that the practice call uses. Until you copy a starter, Wingman has no prepared cards.
2. **Copy to my folder** copies the starter to your own pack folder. You edit the copy there. **Not now** changes nothing.

## Before a call: What Wingman knows

If a meeting has context (pasted text, a file, a calendar event), Wingman shows **What Wingman knows** once, before the call starts. It lists who is joining, the kind of call, and the facts, each with the line it came from. Untick a line to leave it out, or edit it. A warning appears if two facts disagree, for example the same item with two different numbers. **Start without review** skips the step in one click. A meeting with no context goes straight to the call; that is a normal state, because Wingman learns from the call itself. The tray menu and the command line start a call without this step, because they have no window.

During the call the same lists grow in the live view (**So far**, **What Wingman knows**). You can fix or remove a line there too.

## Meeting context: what you can add

The Meeting context box takes any of these, in any mix:

- Pasted text, such as an invite, an email or notes.
- A file: `.txt`, `.md`, `.docx`, `.eml`, `.pdf` or `.ics` (up to 12 files, 2 MB each, 40,000 characters in total). A `.docx` works on Mac and Windows. A `.pdf` needs the `pdftotext` tool (`brew install poppler` on a Mac); Windows has no such tool, so there Wingman says "Save as .txt or paste" and you paste the text instead.
- A web address (https only).
- A calendar link: the private `.ics` address from your calendar settings, set under Settings, "My calendar address".
- Your next calendar event ("Use my next calendar event"). Wingman shows it and uses it only after you say yes.

**Whose words.** A price, date or link can be suggested as yours only when your own text holds it. Mail (`.eml`), invites, calendar events and web pages are marked **Theirs**: Wingman reads them (their text goes to your AI service too), but never gives you their prices or dates as your own words. Tick or untick **Theirs** next to a file to change it. Text you paste counts as yours, and so do files attached before version 0.0.3.

If you change a meeting or its files after **Prepare**, press **Prepare** again (the meeting is marked **changed: prepare again**). Very long material is read only in part, and Wingman says so.

Everything is read on your computer and treated as untrusted text. By default nothing else about you or your calls is sent anywhere. Three opt-in features contact the hosts you give them: a web address as context, a calendar `.ics` link, and web lookup (off by default).

## Call kinds and modes

Wingman guesses the kind of call after about 20 words: client, support, vendor, team, consult, personal or other. It never guesses an interview: that is yours to choose, because it turns on practice coaching. The kind sets how much Wingman says: a practice call gets an answer for every question; a team call gets fewer cards. The guess is shown on the **So far** card, in the review step and on a meeting row, as a guess. Choosing a kind yourself, a picker on Home and in the live view, locking the kind so a later guess cannot change it, and your own modes (up to 6, written in your pack, see [PACK-FORMAT](PACK-FORMAT.md#custom-modes)) are in this build.

## Long calls and lost connections

The summary, the export and the follow-up keep every action item, decision and question of a long call. You get a warning after 72 minutes (80 percent of `budget.maxMinutesPerCall`, 90), and the call is never cut while people speak.

If transcription loses its connection, a red bar says so and Wingman keeps trying. The part it did not hear is marked in the transcript and the summary. That audio is not transcribed later. If the summary could not be written, Home and the call say so. A summary made from the call notes, without the AI, says so too, and you can write it again.

## The menu-bar menu

The menu-bar icon has: **Open Wingman**, **Update to Wingman x.y.z** (only when there is a new version), **Start quick call**, **Start prepared meeting**, **Prepare a meeting**, **Practice call (free)**, **Start listening** (when you asked to be asked first), **Confirm client**, **Ask Wingman: my next sentence is for you**, **Catch me up: where we are**, **Add a note for the AI**, **Quiet mode**, **Stop call**, **Stop and delete this call**, **Hide all meeting content**, **Run readiness check**, **Show log** and **Quit Wingman**. A call without AI (prepared cards only) starts from Home: **Quick call without AI**. If you quit during a call, Wingman asks first; quitting stops the call, saves it and writes the summary (up to 20 seconds). If the engine does not answer to Stop, quitting ends it for you. The note window follows the interface language and works in the dark theme.

## Settings

Settings has five tabs: **Basics** (window language, call language, microphone, answer window, About you, the setup guide), **Keys**, **AI and cost** (AI on or off, quiet mode, summary, spend cap, nudges), **Privacy** and **Advanced** (every other setting, for example the size of the answer text). If the settings file has a mistake, Settings says what it is and offers **Back up and use defaults**. Plain words are used for every status, and a message that needs an action has a button for it (Open Keys, Allow microphone).

## Update and uninstall

### Downloaded app

**The Update button.** When a new version is out, a button such as **Update to 0.1.0** shows at the top of the window and in the menu-bar menu. Press it. Wingman downloads the new version, checks it, installs it and opens again. This takes about a minute. Your data and settings stay.

- The button is hidden during a call, and an update never interrupts one.
- After an update, the old app is kept until the new one has started (Mac). Wingman does not install an update that cannot start, or on a Mac one that cannot read your settings.
- On a Mac, macOS can ask for the microphone and the system audio again after an update, because the app is not signed by a known developer yet. Home then offers a free sound check (**Check sound**). If the other side is still not heard, open **System Settings, Privacy & Security** and turn Wingman off and on there.
- If the button says that a version is out but does not install it, this copy cannot replace itself: it was built from source, it runs from the disk image, or you may not write to its folder. The button then opens the download page.
- To never be asked: **Settings, Advanced, Tell me when there is a new version**.

You can also update by hand.

**Mac.** To update, download the new `.dmg` and drag Wingman to Applications. Replace the old copy. Your data and settings stay.

To uninstall on a Mac:

1. In Wingman, open **Settings, Keys** and press Remove for each key.
2. Quit Wingman. Drag it from Applications to the Bin.
3. To delete your data and settings, delete `~/Library/Application Support/Wingman` and `~/.config/wingman`. Also delete any `Wingman-helper-*` folders in `~/Library/Application Support`.

**Windows.** To update, download the new `.exe` and run it. It replaces the old copy. Your data and settings stay.

To uninstall on Windows:

1. In Wingman, open **Settings, Keys** and press Remove for each key.
2. Quit Wingman. Open **Settings, Apps**, find Wingman and press Uninstall. This keeps your data.
3. To delete your data and settings, delete `%APPDATA%\Wingman` (your calls, briefs and the encrypted keys) and `C:\Users\<you>\.config\wingman`. Also delete any `Wingman-helper-*` folders in `%APPDATA%`.

### Built from source

```bash
wingman update                 # git pull (fast-forward only), install, rebuild the app
wingman uninstall              # removes the app copies and the wingman link; your data stays
wingman uninstall --purge      # also deletes your data and settings, after you type DELETE
```

The same work is done by `./install.sh --update` and `./install.sh --uninstall [--purge]`. The app starts from the folder you cloned. If you move that folder, run `./install.sh` again from the new place.

## Where your files live

Nothing about you is stored in this repository.

| Folder | What is there |
|---|---|
| `~/Library/Application Support/Wingman/` (Mac) or `%APPDATA%\Wingman\` (Windows) | Your data: `calls/` (transcripts, cards, summaries), `briefs/` (prepared meetings, one folder each in `briefs/plans/<id>/`, with their files), `entities.json` (optional client snapshot). Override with `WINGMAN_DATA_DIR`. |
| `~/.config/wingman/` (on Windows `C:\Users\<you>\.config\wingman\`) | `settings.yaml`, `profile.yaml`, `pack/`, and the old `keys.env` if you still have one. |
| macOS Keychain, service `wingman` (Mac) or `<data folder>/secrets/*.dpapi` (Windows, encrypted) | Your API keys. |

If you used an older version that kept calls in the repo folder (`calls/` and `data/private/` inside the repo folder), the first start **copies** them to the new folder. It never moves or overwrites. The old folders stay until you delete them.

## Profile and pack

- A **profile** file (`~/.config/wingman/profile.yaml`): your name and spellings, how to address you in Hebrew, a short "about", your business and your time zone (for example `Asia/Jerusalem`). Set it in **Settings, About you**, or from the terminal (see `wingman help`):

  ```bash
  wingman profile set --name Dana --spelling Dana --address female --timezone Asia/Jerusalem
  wingman profile show
  ```
- A **pack** folder (`~/.config/wingman/pack/`, or `WINGMAN_PACK_DIR`): your answers (the file `bank.yaml`), house style, keyterms and topic words. Without one, a new user has no prepared cards until they copy a starter pack or write one. Wingman still helps from what is said in the call. The practice call and the demo use the invented example web/hosting pack in `app/data/example-pack/`. If your pack has its own `bank.yaml`, files it lacks are filled from the example pack, and the Readiness check lists them. File formats: [docs/PACK-FORMAT.md](PACK-FORMAT.md).
- **Build answers from your notes.** If you have an FAQ file, `pnpm run pack:from-notes <file.txt|.md|.pdf>` (in `app/`) drafts the cards for you into a separate folder. You read and fix them, then copy them into your pack. Prices, dates and promises in your notes become safe "I will check" cards. Details: [Build answers from your notes](PACK-FORMAT.md#build-answers-from-your-notes).

Do not confuse these with a **settings preset** (`app/profiles/<name>.yaml`, used with `--profile <name>`). A preset is a set of setting overrides, such as `first-client-call`. It has nothing to do with `profile.yaml`.

## Practice and prep mode

A mock-interview and practice coach: rehearse with your own notes, get suggested answers in your own words, and review after the call. It is not for live use in a real interview. Create a prepared meeting with kind `interview` (`wingman plan new --kind interview ...`; the kind is set from the command line). Attach your prep notes as background files.

In this mode:

- Every question gets an answer, with no card limit.
- There are no "Buy time" lines.
- Answers are built from your notes only, never invented experience.
- The AI may not write a salary figure. Salary comes only from your own prepared card.
- There are no fact cards and no self-check cards.
- To use your own prepared answers, add the meeting note `Prepared cards: /full/path/cards.yaml`. The file has the same format as the answer bank ([docs/PACK-FORMAT.md](PACK-FORMAT.md#cards-for-a-practice-meeting)). For that call it replaces the normal bank. Each meeting can point to its own file.

Real interviews and exams that forbid outside help are out of scope ([ADR 35](DECISIONS.md#adr-35-scope-no-real-job-interviews-or-exams)). You are responsible for following the rules that apply to you.

## Group call mode

For calls with several people on the other side (needs `stt.speakers`, on by default; turn it off with `flow.enabled: false`). The setting keys still start with `flow`.

- When two or more of them talk to each other and you are quiet, a muted line shows who is talking and about what. Answer cards wait (`flow.holdCards`). Price and date cards, and questions with your name, still show.
- When someone turns to you (says your name, or "you" right after their own discussion), an orange alert shows who.
- Nothing is kept between calls. Names only live for the call.

## A phone call on speaker

For a call on your phone, put the phone on speaker next to the computer. In **Prepare**, add a note to the meeting that says **phone call on speaker**, **speakerphone** or **phone mode** (in Hebrew: **טלפון ברמקול**), and start the call from that meeting. One microphone then hears both of you, and Wingman tells the two voices apart. From the command line, `WINGMAN_PHONE=1` does the same.

Limits:

- A quick call has no notes, so it cannot use phone mode.
- The louder voice is taken as you. Sit close to the computer and keep the phone a little further away. If the guess is wrong there is no button to swap the two yet.
- It needs speaker labels from the speech service (Deepgram or Soniox, not Gladia), which adds to the speech-to-text cost.
- Headphones do not work with it, and the echo filter is off.
- It is new and little tested on real calls. Expect some lines to be given to the wrong person, more so in Hebrew or in a noisy room.

## Languages

Wingman works in **English** and **Hebrew**, and in calls that mix them.

- **Language of the call.** Settings, "Language the call is heard in" (`stt.language`). The default is `multi`: speech to text hears Hebrew and English in the same call. Choose `he` or `en` to force one language, which can be steadier on short clips.
- **Language of the windows.** The Wingman window follows your system language (**Settings, Basics, Window language**: Same as the system, English or Hebrew). The answer window, the menu and the warnings follow `ui.language` (**Answer window language**: Automatic, Hebrew or English). Automatic is your system language, and English when the call language is English only. Changing Window language sets both. A call started from a terminal without the app reads Automatic as Hebrew. Hebrew is shown right to left.
- **Language of the cards.** A card is written in the language of the call. The summary and the follow-up email follow it too.
- **Other languages are not supported yet.** If a call is in another language, Wingman shows a notice and suggests no lines to say, because its price, date and promise checks read English and Hebrew only. Other cards may still appear. The speech service and the AI themselves handle many languages, so more can be added. What is missing is Wingman's own language file (question hints, and the price, date and promise guards) and the window texts. A developer adds a language in [Development, Adding a language](DEVELOPMENT.md#adding-a-language).

## How Wingman decides and remembers

Wingman does not wait for a question mark. It works in three steps.

1. **It remembers the call.** While the call runs, a small AI model keeps short notes: the topic, who is there, the numbers that were said (and who said them), what was promised, what is still open, what was decided. The notes are updated when enough new words were said, at most every 20 seconds, and older notes are folded into a summary every few minutes so a long call stays small. You can see them in the live view (**So far**, **What Wingman knows**) and fix or remove a line. Context you add before the meeting is the first content of the notes. The notes stay on your computer, in the call folder. A new call can start with up to 5 short "Last time" facts about people you met before.
2. **It looks at each new line.** A direct question to you goes to the AI at once. Other lines wait in a short window, and the AI sees the last minute or so of the call and the notes. It then decides whether a short private nudge helps at this moment: an answer, a check on a number, a prompt for a topic you wanted to cover, a fact. Most lines get no card. Code checks the numbers you say against your notes and the call, with no AI call.
3. **It checks before it shows.** Your own prepared answers come first and need no AI. Guards in code replace any price, date or promise in AI text with a safe "Buy time" line. Cards the AI is unsure about become small chips. If the AI is down or the spend cap is reached, a language-neutral floor (question marks from speech to text, digits and money, your name, short sentence shape) and your prepared answers keep working, and a calm bar says "AI paused".

Details and reasons: [Architecture](ARCHITECTURE.md#moment-core) and [DECISIONS](DECISIONS.md).

## Mac and Windows

Almost everything is the same on both. The differences:

| | macOS | Windows |
|---|---|---|
| Keys | Keychain (service `wingman`) | Encrypted for your Windows account (Windows data protection), in the data folder |
| Data folder | `~/Library/Application Support/Wingman/` | `%APPDATA%\Wingman\` |
| Settings, profile, pack | `~/.config/wingman/` | `C:\Users\<you>\.config\wingman\` |
| Permissions | Microphone and System Audio Recording | Microphone only |
| Hotkeys | Ctrl+Opt+... (Control and Option) | Ctrl+Alt+Shift+... (the same letters; Shift keeps them apart from AltGr) |
| Menu | Menu-bar icon | Icon in the notification area (system tray) |
| Install | `.dmg`, drag to Applications | `.exe`, one click, no administrator rights |
| Command line (`wingman ...`) | Developer feature, needs a checkout | Not available |

Windows audio capture has been tested with fakes only; please report problems.

## Words used in Wingman

The window uses plain words. Some older docs, file names and settings keep the internal names. This table links the two. Names in files and settings did not change.

| Old or internal term | Name in the app | What it means |
|---|---|---|
| Bank, answer bank (`bank.yaml`) | Your answers | The answers you wrote before the call. Cards from it are marked **Prepared**. |
| Pack, answer pack | Starter answers / your answers folder | The folder of your answers, tone rules and word lists. |
| Bank card | Prepared | An answer from your own files. Local and instant. |
| AI card | AI · unverified | An answer written by the AI. Check it before you say it. |
| Stall line | Buy time | A safe line to say while the real answer is found. |
| Moment | (not shown) | A point in the call where a short private nudge would help. The engine decides moment by moment if a card is useful. |
| Live reading, `moments.engine: v2` | Live reading (default) | The AI reads the call as it grows and decides when a card helps. |
| Classic, `moments.engine: legacy` | Classic (rollback) | The older mode that reacts to questions. Also what runs with no AI. |
| Scripted, recorded | (docs only) | A number from replies written in advance, or from the real AI. |
| Call frame | About the call | What kind of call it is, its topic and goal, and a checklist of what to cover. |
| Frame kind | Client, Support, Vendor, Team, Consult, Personal, Interview, Other | The kind of call. |
| Flow mode | Group call mode | Several people on the other side: cards wait while they talk to each other. |
| Capture chip | Detail 1 to 3 (phone, email, domain) | Details Wingman picked up, ready to copy. |
| Reflex | Answers (in the cost table) | The part that writes answers while someone speaks. |
| STT | Speech to text | Turns the call audio into text. Shown as a cost. |
| LLM | AI | The model that writes answers. Shown as a cost. |
| Haiku tag | AI decision | What the AI chose for a question: No card, Buy time, Prepared or AI. |
| Latency | Time to answer | How long after the question a card showed. |
| Degrade ladder, rung | Health bar | The steps Wingman takes when something is slow or down. |
| Brief, plan, prepared meeting | Plan, prepared meeting | The notes for one specific call. |
| Doctor | Readiness check | Tests the microphone, system audio, keys and services. |

## Ask the call and Catch me up

- **Catch me up** (Ctrl+Opt+U): a sheet with five lines: where we are, decided, open, you promised, they asked of you. It fills in about two seconds. `wingman recap` prints the same in the terminal.
- **Ask the call**: type `ask what did they say about the deadline?` or run `wingman ask "..."`. Wingman looks in what it learned in the call, then in the transcript, then uses general knowledge. If the call does not say, it says so. It never invents a number.
- **Follow-up**: `wingman followup` prints a draft message for the other side from the saved call. Prices, dates and promises show as `[fill in]` for you to complete.
- **Pre-meeting digest**: `wingman digest` reads pasted notes and files and finds people, agenda, facts and likely questions. This is optional. With no AI, the raw text is kept as background.
- **Meeting context box**: one box for everything Wingman should know before a call (what you can add: [Meeting context](#meeting-context-what-you-can-add)). Below the box, "Wingman understood: ..." says what it took from it, and "What Wingman knows" lists each fact with where it came from. You can remove any fact.
- **Web addresses and calendar**: only public https pages are read (8 seconds, 1 MB). Addresses inside your network are refused. For the calendar, paste the private .ics address from your calendar settings into Settings, "My calendar address". Wingman picks the meeting nearest to now, shows it, and uses it only after you say yes.
- **Last time**: when a person on the call was on an earlier call, the new call starts with up to 5 short notes (open promises first, then the last topic). The first time that person is named, one Fact card may show a note. This is local and uses no AI call. Turn it off with "Remember people from earlier calls".
- When the AI is offline, answers come from your notes and are labelled "AI offline: from notes".

## Command line

The `wingman` command is a Mac and developer feature. It needs a checkout of the source and `./install.sh` on a Mac. The downloaded app, and Windows, do not have it; use the app window and the menu-bar menu there.

```bash
cd app
pnpm -s wingman help         # full help
pnpm -s wingman status       # is the app running, is a call live
pnpm -s wingman start --practice
pnpm -s wingman start --quick           # no Plan; or: wingman plan list, then wingman start --plan <id>
```

After `./install.sh` you can type `wingman ...` from any folder.

A prepared meeting for a client call, then a start (these talk to the running app, so open Wingman first):

```bash
wingman plan new --title "Hosting move" --at "2026-11-03 14:30" --who "Dana, Levy Studio" --kind client \
  --topic "hosting move" --goal "agree migration date" --must "price" --must "downtime window"
wingman plan list                  # shows the id of each meeting
wingman start --plan <id>          # or: wingman start --quick
wingman live --follow              # transcript and cards in the terminal
wingman stop                       # saves the call and writes the summary
wingman calls summary latest       # read the summary
```

The `wingman` command talks to the running menu-bar app over an owner-only local socket. It cannot read API keys. By default the app asks you in a window before it starts a real call that came from the command line (setting `privacy.askBeforeCliStart`), and before it deletes a call.

Next: [Examples](EXAMPLES.md) · [Pack format](PACK-FORMAT.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Privacy and security](PRIVACY-AND-SECURITY.md)
