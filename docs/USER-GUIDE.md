# User guide

For people who use Wingman on calls. You do not need to be a developer. To install it, start with [Getting started](GETTING-STARTED.md). If something does not work, go to [Troubleshooting](TROUBLESHOOTING.md).

**Find your step**

- Before a call: [First run](#first-run) · [Add meeting context](#meeting-context-what-you-can-add) · [Write notes so that prices are found](#write-notes-so-that-prices-are-found) · [Check what Wingman knows](#before-a-call-what-wingman-knows)
- During a call: [The answer window](#the-answer-window) · [Keys](#keys) · [Ask Wingman and Catch me up](#ask-wingman-and-catch-me-up) · [Hide all](#hide-all-before-you-share-your-screen)
- After a call: [Summary, ratings and old calls](#calls)
- The app: [Settings](#settings) · [Languages](#languages) · [Update, go back, uninstall](#update-and-uninstall) · [Where your files live](#where-your-files-live)
- More: [Call kinds and modes](#call-kinds-and-modes) · [Several people](#group-call-mode) · [A phone call](#a-phone-call-on-speaker) · [Practice for an interview](#practice-and-prep-mode) · [Long calls](#long-calls-and-lost-connections) · [Your own answers](#profile-and-pack) · [Mac and Windows](#mac-and-windows) · [Words](#words-used-in-wingman) · [Command line](#command-line)

The keys in this guide are for a Mac. On Windows, press **Ctrl+Alt+Shift** where the guide says **Ctrl+Opt**; the letter is the same.

## What Wingman does

Wingman listens to your call and shows short cards on a second screen. A card can answer a question, warn you that a number does not match your notes, or remind you of a topic you wanted to cover. Most lines of a call get no card.

It learns from the call as it goes: who is there, what was decided, which numbers were said, what you promised. You can also give it notes before the call. That is optional. After the call it writes a summary and a draft of a follow-up email. It never sends anything for you.

**A card can be wrong.** Check a price, a date or a promise against your own notes before you say it. What was measured so far is in the [Roadmap](ROADMAP.md#evidence-so-far).

## First run

Open **Wingman**. A downloaded app needs one extra step the first time, because it is not signed yet: see [Getting started](GETTING-STARTED.md#part-1-install-the-app). The first window has three steps. The language box at the top changes the window at once.

You can press **Try a practice call first** before anything else. It is free and needs no keys. The welcome window comes back after it.

1. **Your two keys.** Deepgram turns the call into text. Anthropic writes the answers. **Get a Deepgram key** and **Get an Anthropic key** open the right pages. Paste both keys and press **Check and save**. A key is saved only when its service accepts it. If not, the window says why:
   - **The service did not accept the key.** You copied only part of it, or it was switched off. **Get a new key** opens the page.
   - **The account has no credit.** Press **Add credit**, add a few dollars, then **Check again**.
   - **Wingman could not reach the service.** Check your internet connection and press **Try again**.
2. **Let Wingman hear.** On a Mac, press **Allow the microphone**. For the other side, press **Open System Audio settings** and switch Wingman on. If Wingman is not in the list, that is normal before your first real call: press **OK, go on**, and choose Allow when macOS asks as that call starts. If the other side is still not heard in that call, quit Wingman and open it again. On Windows only the microphone needs a switch.
3. **Ready.** Press **Start a practice call**, **Start a real call** or **Look around first**.

**Set up later** takes you to Home. **Start listening** is then off, with the reason and a button that fixes it. The practice call still works.

With one screen, step 3 also asks if the answer window may open on it.

Nothing else is needed to start. When you want more, open **Settings, Basics**:

- **About you.** Your name and how to address you. Wingman listens for your name.
- **Microphone.** Avoid AirPods and other Bluetooth headsets for the first calls.
- **Starter answers.** Ready-made answers to start from: pick one, press **Copy to my folder** and edit the copy. **Web hosting (example)** is the invented example of the practice call. Until you copy a starter or write your own answers, Wingman has no prepared answers. It still helps from what is said in the call.
- **Screens.** With one screen: allow the answer window on it, or keep it closed.
- **Setup guide.** Opens the first window again.

Two choices about your audio are in **Settings, Privacy**: ask before listening starts, and keep your audio out of Deepgram's model training. **Check again** on Home tests the microphone, the system audio, the keys, the speech service and the AI. It takes about 20 seconds and costs a few cents.

<img src="ux/setup-starter-packs.png" alt="Starter answers in Settings, with a Start from list: Sales, Customer support, Job interview practice, Empty and Web hosting (example), and a Copy to my folder button" width="520">

## Tour of the windows

All pictures use invented data.

### The answer window

This is the window you read during a call. It opens on the second screen. With one screen it stays closed in a real call, so that it cannot end up in a screen share. You can allow it in **Settings, Basics, Screens**; then share one window in your call, never the whole screen.

<img src="ux/answer-window-live.png" alt="The answer window: the last lines of the call, one big card, small chips, a Context button, Catch me up and the key bar" width="560">

1. **Top line.** **Listening** means that Wingman hears the call. The dot is green when everything works, amber when something is weaker than usual and red when something does not work. Point at it to read why. The small label, for example **Client (auto)**, is the kind of call; "(auto)" means that Wingman guessed it.
2. **What was said.** The last line of the other side and your own last line.
3. **The card.** One card, large, with a line that you can say. Its label tells you where it comes from:

   | Label | Meaning |
   |---|---|
   | **Prepared** | You wrote this answer before the call. |
   | **AI · unverified** | The AI wrote it. Check it before you say it. |
   | **Buy time** | A safe line to say while you look for the real answer. |
   | **Careful** | A number, date or promise needs your attention: it may not match what was said, or you made a promise. |
   | **Suggestion** | Something you could say or ask, such as a topic you wanted to cover. |
   | **Fact** | Something useful to know now. |
   | **For you** | The answer to a question that you asked Wingman. |

   "Because: ..." says why the card is there, and "about: ..." which question it is about. **More** opens the details.
4. **Chips.** Small cards that wait, for example because Wingman is not sure about them. An unsure answer to a question you were just asked is the big card, marked **Not sure**: check it before you say it. Press one to open it. A dot means that you have not seen it yet.
5. **Context** opens a list: open questions, promises, topics not covered yet and earlier cards. **Catch me up** writes a short recap.
6. **Key bar.** The three main keys. Press **?** to see all of them.

<img src="ux/answer-window-more.png" alt="The answer window with a card opened by More: three short points and a price from the notes" width="560">

Good to know:

- **Old cards step back.** After 3 minutes an answer fades. After 6 minutes it becomes a chip. A Careful card and a pinned card stay until you handle them.
- **Rate a card** with the thumbs that show when you point at it. Under the three dots are Pin, Copy, **Fewer like this** and Dismiss. **Undo** brings a card back for 30 seconds. Wingman learns from your ratings and shows fewer cards of a kind that you rate down. It keeps only counts, no text. To reset them, open a finished call, **Details**, **What Wingman learned from your ratings**.
- **Full layout.** **Settings, Basics, Answer window layout** switches between **Focus** (one big card, the standard) and **Full** (everything at once).
- **Screen readers** hear a Careful card, and the first card after 90 quiet seconds. Other cards are silent, so that they do not talk over the call.

### Keys

They work from any app during a call. **Hide all** also works before and after a call. On Windows: Ctrl+Alt+Shift and the same letter.

| Key | What it does |
|---|---|
| Ctrl+Opt+A | Ask Wingman: your next sentence is a question for it |
| Ctrl+Opt+B | Hide all, or show again |
| Ctrl+Opt+U | Catch me up |
| Ctrl+Opt+N | Add a note for the AI |
| Ctrl+Opt+R | Show what was said in the last 30 seconds |
| Ctrl+Opt+M | More, or less, of the card |
| Ctrl+Opt+S | Pin the card |
| Ctrl+Opt+H / X | Useful / not useful |
| Ctrl+Opt+D / Z | Dismiss the card / bring it back |
| Ctrl+Opt+L | The checklist and the details that Wingman noted |
| Ctrl+Opt+K | Copy the newest phone number, email or web address that was said (Ctrl+Opt+1, 2 or 3: one of the last three) |
| Ctrl+Opt+P | Pause the answer window: cards are hidden and kept. Wingman still listens |
| Ctrl+Opt+C | Clear the cards |
| Ctrl+Opt+Return | Start listening, when you asked Wingman to ask first |

If the answer window has the keyboard, Tab moves between the card, its buttons and the chips, Enter opens More and Esc dismisses.

### Home, before a call

The window fits itself to its size: two columns in a wide window, one in a narrow one. You can make it as narrow as 420 pixels, to stand beside a call.

- **The big card** shows your next meeting: when it is, with whom, and the topics to cover. **Start listening** uses its notes. **Notes and edit** opens it. **Start without a meeting** starts now, with no notes.
- **The water line** at the foot of the card says if Wingman is ready. **Check again** tests everything. Next to it you see if the AI is on, and the switch that saves the sound of your calls.
- **Your other meetings** lists the rest by day. Press a meeting to see what Wingman knows about it, choose what kind of meeting it is, edit it or delete it. Press **Start** to use its notes. Meetings that are over are folded under **Past meetings**. A meeting stays until you delete it, and you can use it for many calls. If you delete one by mistake, press **Undo** in the message at the bottom of the window, or Cmd+Z (Ctrl+Z on Windows), within a few seconds. One that you do not touch for 180 days is removed.
- **Add a meeting** prepares a meeting. See [Meeting context](#meeting-context-what-you-can-add).
- **Recent calls** opens the summary of a call, or its answers that you have not rated.
- **More ways to start** holds **Start without AI** (prepared cards only, no summary, and nothing goes to Anthropic) and the practice call, which plays an invented call and is free.

If something must be fixed first, the big card says what it is, with a button that fixes it, and **Start listening** is off. After a failed check there is also **Start anyway**.

### Home, during a call

<img src="ux/home-live.png" alt="The Home page during a call, with the timer, quiet mode and a note box" width="640">

1. **Timer and state.** How long the call has run, and whether Wingman is listening. **Stop call** is beside it and stays there: it ends the call, saves it and writes the summary. To stop and delete at once, use **Stop and delete this call** in the menu-bar menu.
2. **Quiet mode** hides the cards in the answer window. They are saved, so you can see them after the call.
3. **Note for the AI** gives Wingman background, for example "this is about the shop migration". **Ask Wingman** asks a question. **Past calls** looks in your finished calls.
4. **So far** and **What Wingman knows** show what it understood. You can correct or remove a line.
5. **Show conversation.** The live text is hidden at the start of each call.
6. **Hide all** is at the top of the window.

### Hide all, before you share your screen

Press **Hide all** at the top of the window, **Hide all meeting content** in the menu, or Ctrl+Opt+B (Windows: Ctrl+Alt+Shift+B). Wingman closes the answer window, covers its own window and keeps names out of its menu and notifications. It keeps listening and saving the call.

1. The cover first says **This window is covered**, and that the answer window is being hidden. **Wait.** This normally takes less than 3 seconds, and longer while a call is starting.
2. When it says **Meeting content is hidden**, the answer window has confirmed that it is off the screen. Now you can share.
3. If it says **Cannot confirm the answer window is hidden**, do not share, or stop sharing. Press **Try to hide again**, or **Stop call** to close the window.

It stays hidden, also for the next call, until you press **Show again** (or the key once more). Hide all cannot remove what another app shows, a picture taken before, or text you copied. Nobody has checked it yet during a real screen share, so sharing one window is still safer than sharing the whole screen.

### Ask Wingman and Catch me up

**Ask with your voice.** Press Ctrl+Opt+A and say your question within 10 seconds. The other people on the call hear you too, unless you mute yourself in the call app. **Ask by typing:** on Home, choose **Ask Wingman**, type and press **Ask**. Ask about the call ("what did they say about the deadline?") or anything else ("what is a CNAME record?").

- "Looking…" shows at once. **The answer shows only after it is finished and checked**, all at one time. Numbers, dates and times about the call must have been said in the call or stand in your notes. If they do not, you get a line that says so, and no guess.
- The check is strict. "2:30 PM" can be held back when the call said 14:30.
- A sum is worked out exactly, without the AI.
- The answer has the label **For you**. It also shows in quiet mode.
- Wingman also answers a question that you say aloud without the key, when it is clearly for Wingman. To change this: **Settings, Advanced, AI answers to my own questions**.
- If the AI is down, the answer comes from your notes and says **AI offline: from notes**.

<img src="ux/for-you-card.png" alt="A For you card in Hebrew: the user's question about CDN and DNS, the answer in large text with two short points, and a sum, 36 + 42 = 78" width="560">

**Catch me up** (the button, the menu, or Ctrl+Opt+U) shows five lines: where we are, what was decided, what is open, what you promised and what they asked of you.

### Calls

<img src="ux/calls-page.png" alt="The Calls page: the calls by day, with their names" width="640">

- Your calls are listed by day. Each one shows its name and one line of what it was about. A call without a name takes the name of its meeting, its topic or its time.
- **Search your calls** finds a word in everything that was said. Press a result to open the transcript at that line.
- **Rate answers**, at the end of a row, asks about the answers of that call, one at a time.
- **Practice calls** and **How useful the answers are** (helpful answers per hour, over the calls you rated; practice calls do not count) are folded below.

On the page of a call, **Rename** changes its name. The bar below the name shows who talked when, with a dot for each answer. Click the bar to read that moment, or a dot to see that answer.

A call has four tabs:

<img src="ux/call-detail-followup.png" alt="A finished call on the Summary tab, with the summary and the email draft" width="640">

1. **Summary**: the summary, the decisions, the next steps (tick them off when they are done) and the open questions, with **Copy summary**, **Copy the email** and **Save meeting summary as a file**. The email is a draft written by the AI. Read it first. Prices, dates and promises are gaps for you to fill in, such as `[fill in: price]`.
2. **Transcript**: what was said. Parts that were not heard are marked. **Save transcript as a file** saves it as a chat, with who said what and when. If the sound was saved, click the time of a line to hear it.
3. **Answers**: one answer at a time, with the question "Did this answer help?". This is optional, and it teaches Wingman what helps you. Below it, **All answers** lists them all, with filters, and **Questions without a quick answer** shows what got no answer, or a late one.
4. **How it went**: how much you talked, how fast the answers came, what Wingman learned from your ratings, and the call as Markdown or JSON. **When Wingman stayed quiet** and **Technical details** (speed, cost, events) are folded.

Both files open in any browser and work without the internet. To make a PDF, print the page and choose **Save as PDF**. The meeting summary has the topic, the decisions, the next steps, the open questions, the key points and, at the end, your own notes. Turn off **Include my notes** before you save a copy for somebody else.

If a summary could not be written, press **Write summary**. If it says that it was made from the call notes, press **Write again with AI**. **Delete call** removes the call and everything saved from it.

### Listen to a call again

Wingman saves the sound of your calls, so you can listen again or check a line of the transcript. If you want only the transcript, turn off **Save the sound of my calls** on Home, under the Start button (it is also in **Settings, Privacy**). For one call, use **Save the sound** in the call panel or the menu. What was saved before you turned it off stays until you delete it. The answer window then shows **Saving sound**. Tell the people on the call that you record it: in many places the law asks for that.

The page of the call then has a player. **Both**, **Me** and **The other side** choose who you hear. Click the time of a transcript line to play from there. The file stays on your computer, about 30 MB for an hour. It is deleted after 30 days, unless you press **Keep**. **Export sound** saves a copy as an `.opus` file, which opens in a browser or in VLC. **Delete sound** removes the sound and keeps the rest of the call.

**Correct transcript** sends the saved sound to Deepgram once more, as one whole recording, and shows the new text. It costs money, so it never runs by itself: the price is next to the button, up to about $0.80 for an hour of call. The original transcript is kept, and **Corrected** and **Original** switch between them. The search, a summary that you write again and the exported files use the one you chose. Names of speakers stay when the voices match. A correction can also be wrong, mostly when several people talk on the other side, so listen to the lines that matter.

If the disk has less than 300 MB free, saving the sound stops and the call goes on.

### The menu-bar menu

The Wingman icon in the menu bar (on Windows in the notification area, bottom right) has a menu: open Wingman, start, stop, ask, add a note, quiet mode, hide all, the readiness check, **Show log** and **Quit Wingman**. It shows **Update to Wingman x.y.z** when there is a new version. If you quit during a call, Wingman asks first, then saves the call and writes the summary (up to 20 seconds).

## Meeting context: what you can add

On Home, press **Add a meeting**. Then add any of these:

- **Text.** Paste an invite, an email or your notes into the big box.
- **Files.** `.txt`, `.md`, `.docx`, `.eml`, `.pdf` or `.ics`: up to 12 files, 2 MB each, 40,000 characters in total. A `.pdf` needs a free tool, `pdftotext` (on a Mac: `brew install poppler`). Without it, and on Windows, paste the text instead.
- **A web page** (only addresses that start with https).
- **Your next calendar event.** The first time, paste the private `.ics` address from the settings of your calendar. Then **Use my next calendar event** shows the event, and Wingman uses it only after you say yes.

Under **More details** you can say who is joining, your goal and what you must cover. If a **Must cover** item has not come up after 15 minutes, you get a reminder.

Press **Prepare**. Wingman reads the text, and you see what it understood. Fix or remove any line. The text goes to your AI service for this. **Save** only keeps the text.

If you change the meeting later, it says **changed: prepare again**. Press **Prepare** again, or what was read before is not used. Wingman tells you when it read only part of a very long text.

### Mine or theirs

Wingman may suggest a price, a date or a promise as your words only when your own text says it. So it must know who wrote a file:

- Emails (`.eml`), invites, calendar events and web pages start as **Theirs**. Wingman reads them, and their text also goes to your AI service, but it never gives you their prices, dates or promises as your own words.
- Text that you paste, and your other files, count as **yours**. If the other side wrote one of those files, tick **Theirs** next to it. Pasted text has no such box: save their text as a file, add it and tick **Theirs**.

### Write notes so that prices are found

Before a card shows a price, Wingman checks it against your notes: is it the price of this thing, for this client, in this currency? If it cannot tell, it holds the price back and you get a safe line instead. Notes in this form work well:

```text
Client: Acme
- Hosting: $50 a month
- Setup: $200, one time
- Support: from $30 a month
- Backups are included in hosting

Client: Globex
- Hosting: $80 a month
```

1. **Put a heading "Client: Name" above the prices of each client.** Then the price of Globex is not used for Acme. "Company: Name" is not enough: Wingman can read it as your own company. In Hebrew, write **לקוח:** before the name. In Hebrew the name alone, or with only a colon after it, does not stop a price of another client.
2. **One price per line, with its subject and its currency.** "Hosting: $50 a month", not "50".
3. **Write figures, not words.** "$50", not "fifty dollars".
4. **Write "from $50" for a lowest price.** Wingman then does not say that the price is $50.
5. **Avoid tables and CSV lists.** A right price is often held back. Worse, in a table with a column for each client, the price of another client can show.

If the meeting is about one client, the safest way is to put only that client in its notes. When your notes have two prices for the same thing and nobody said which client is meant, no price shows.

This check is good, not perfect. Look at your notes before you say a number.

## Before a call: What Wingman knows

If you start a prepared meeting with context, Wingman first shows **What Wingman knows**: who is joining and the facts, each with the line it comes from. Untick a line to leave it out, or edit it. If two facts disagree, for example two numbers for the same thing, you see a warning. **Start without review** skips this step.

A call from the menu, from the command line, or with no context starts without this step.

## Call kinds and modes

Wingman guesses the kind of call after a short time. The kind sets what it looks for, how much it says, and the headings of the summary.

| Kind | What Wingman looks for |
|---|---|
| **Client** | What the client needs, your answers, a price or date that does not match your notes |
| **Support** | What is broken, since when, what was tried |
| **Vendor** | You are the buyer: the full price, the terms, what is not included |
| **Project** | Status with a client or partner: a task with no owner or date, a risk that nobody took up |
| **Presentation** | You present: answers to questions from the audience, a point you did not cover yet |
| **Team** | Your own team. Few cards |
| **One-to-one** | A manager and one person. Few cards: what was promised, a fact that is wrong |
| **Hiring** | You interview a candidate: a topic you did not ask about, an answer that stayed vague |
| **Consult** | A lawyer, doctor or accountant advises you: terms in plain words, what to ask |
| **Personal** | A private call. Almost no cards, and no follow-up email |
| **Interview practice** | [Practice coaching](#practice-and-prep-mode) for you |

To choose it yourself, answer **What kind of meeting is it?** in the meeting form, the list next to the meeting on Home, or the one on the **So far** card during a call. **Auto** lets Wingman decide. A kind that you choose is locked, and Wingman does not change it. In the meeting form, **Add points people often cover** fills **Must cover** with points for that kind. Change or delete them as you like.

**Hiring** and **Interview practice** are never guessed: only you can choose them. In a hiring call, Wingman is told not to score the candidate, not to say who to hire, and not to suggest questions about age, family, health, religion or origin. It is an AI and can still get this wrong, so the judgement is yours. The candidate should know that you use an AI helper; in some places the law asks for it.

You can also write up to 6 modes of your own: see [Custom modes](PACK-FORMAT.md#custom-modes).

## Long calls and lost connections

The summary keeps every action item, decision and question of a long call. A warning shows after 72 minutes. The call is not cut while people speak. After 15 minutes of silence it stops by itself.

If the speech service loses its connection, a red bar says so and Wingman keeps trying. The part that it did not hear is marked in the transcript and the summary. It is not transcribed later, so ask the other side to repeat what matters.

**People you met before.** A new call can start with up to 5 short notes from earlier calls with the same person, such as a promise that is still open. They come from your own saved calls on this computer. During the new call they go to your AI service with the rest of the call. Write the company in brackets, as in "Dana Levi (Acme)", so that notes about another client with the same name do not show. To turn this off: **Settings, Privacy, Remember people from earlier calls**.

## Settings

Settings has five tabs. **Search settings** finds any of them by name. Most changes are used from the next call.

| Tab | What is there |
|---|---|
| **Basics** | Window language, the language the call is heard in, microphone, answer window, About you, starter answers, screens, Setup guide |
| **Keys** | Your two keys: save, test, remove |
| **AI and cost** | AI on or off, quiet mode, summary, spend cap per call (2 USD), nudges about how you talk |
| **Privacy** | Deepgram's model training, ask before listening starts, people from earlier calls, web lookup |
| **Advanced** | Everything else, such as the size of the answer text, the calendar address, new versions and the settings file |

If the settings file has a mistake, Settings names it and offers **Back up and use defaults**. The full list of settings is in [app/README.md](../app/README.md#settings-and-providers).

## Update and uninstall

### Update

Wingman looks for a new version by itself and downloads it in the background, never during a call. When it is there, Home shows **A new version of Wingman is ready**. Press **Update now**: Wingman checks the file, installs it and opens again, in under a minute. Your calls, settings and keys stay. After it, Home shows what is new.

- **Later** hides the message until the next day. The button at the top of the window and in the menu, such as **Update to 0.1.0**, stays.
- Nothing is installed before you press a button.

- You never see the button during a call, and an update never interrupts one.
- **The update did not work** means that your old version is still there and works. The message says why.
- **Version x.y.z is out** means that this copy cannot replace itself: it runs from the disk image, it was built from source, or you may not write to its folder. The button opens the download page.
- On a Mac, macOS can ask for the microphone and the system audio again. Home then shows **Wingman was updated: check the sound again**. Press **Check sound**. It is free and takes about 10 seconds.
- To stop the question for new versions: **Settings, Advanced, Tell me when there is a new version**.

To update by hand, download the new file from the [releases page](https://github.com/koren850/wingman/releases). On a Mac, quit Wingman, drag the new one onto Applications and choose Replace. On Windows, run the new installer.

### Go back to the old version

- **Mac.** If the new version does not start, Wingman puts the old one back by itself within about a minute and opens it.
- **By hand (Mac and Windows).** Quit Wingman. Download the older version from the [releases page](https://github.com/koren850/wingman/releases) and install it over the new one. Your calls and settings are kept in another place and stay. On Windows this is the only way.

Going back by hand was not tried with every pair of versions. If the old version says that the settings file has a problem, press **Back up and use defaults**.

### Uninstall

1. In Wingman, open **Settings, Keys** and press **Remove** for each key.
2. Quit Wingman. On a Mac, drag it from Applications to the Bin. On Windows, open **Settings, Apps**, find Wingman and press Uninstall.
3. Your calls and settings are still there. To delete them too, delete the two folders under [Where your files live](#where-your-files-live).

If you built Wingman from source, see [Install, update, uninstall](DEVELOPMENT.md#install-update-uninstall).

## Where your files live

Everything is on your own computer.

| What | Mac | Windows |
|---|---|---|
| Your calls, meetings and what Wingman remembers | `~/Library/Application Support/Wingman/` | `%APPDATA%\Wingman\` |
| Your settings, your profile and your own answers | `~/.config/wingman/` | `C:\Users\<you>\.config\wingman\` |
| Your keys | The macOS Keychain, under `wingman` | Encrypted for your Windows account, in the `secrets` folder of the first folder |

On a Mac, press Cmd+Shift+G in Finder and paste a path to open it. Every file is described in [Privacy and security](PRIVACY-AND-SECURITY.md#what-is-stored-on-your-computer).

## Profile and pack

**About you** (in Settings) holds your name, other spellings of it, how to address you in Hebrew, a few words about you and your business. It goes into the AI's instructions, so that cards fit you.

**Your own answers** are a folder of plain text files that Wingman calls a pack. An answer from it shows at once, without the AI, with the label **Prepared**. The easy way to begin is **Settings, Basics, Starter answers**. How to write answers: [Getting started, Part 4](GETTING-STARTED.md#part-4-make-your-own-pack) and [Pack format](PACK-FORMAT.md).

## Practice and prep mode

This is a coach for a practice interview: you rehearse with your own notes and look at the result after the call. It is not for a real interview or exam ([why](DECISIONS.md#adr-35-scope-no-real-job-interviews-or-exams)).

1. Press **Add a meeting** and add your notes.
2. Under **What kind of meeting is it?**, choose **Interview practice**. Press **Save** or **Prepare**.
3. Start the meeting, and let a friend ask the questions.

Every question gets an answer, built from your notes. There are no "Buy time" lines and no cards about what you said. The AI may not write a salary figure, or name a tool that your notes do not mention. Prepared cards for a practice interview need the command line: see [Cards for a practice meeting](PACK-FORMAT.md#cards-for-a-practice-meeting).

## Group call mode

When there are several people on the other side, Wingman tells their voices apart (Speaker 1, Speaker 2, or a name it heard).

- When they talk to each other and you are quiet, a small line says **Talking among themselves**, with who and about what. Answer cards wait. Cards about prices and dates, and questions with your name, still show.
- When one of them turns to you, a line says **Addressing you**.

To turn it off, write `flow: {enabled: false}` in the settings file.

## A phone call on speaker

Wingman can also help when the call is on your phone: the phone is on speaker next to the computer, and one microphone hears both of you.

To turn it on, write this line in the meeting's text before the call, on a line of its own:

```text
Phone call on speaker
```

In Hebrew, write `שיחת טלפון ברמקול`. Then start the call from that meeting. There is no switch for it in the window yet.

Limits:

- The louder voice is taken as you. Sit close to the computer and keep the phone a little further away. There is no button to swap the two.
- It does not work with headphones.
- It is new and little tested. Expect some lines to be given to the wrong person, more so in Hebrew or in a noisy room.

## Languages

Wingman works in **English** and **Hebrew**, and in calls that mix them.

- **The call.** **Settings, Basics, Language the call is heard in**. The standard is **Hebrew and English mixed**. Choose **Hebrew only** or **English only** if a call uses one language; this can be steadier.
- **The windows.** **Settings, Basics, Window language**: same as the system, English or Hebrew. It also sets the answer window, the menu and the warnings. To have those in another language than the window, change **Answer window language** after it.
- **The cards, the summary and the email** are in the language of the call.
- **Other languages are not supported yet.** Wingman shows a notice and suggests no lines to say, because its checks for prices, dates and promises read only English and Hebrew. Other cards may still appear. Developers can [add a language](DEVELOPMENT.md#adding-a-language).

## Mac and Windows

Almost everything is the same. The differences:

| | Mac | Windows (beta) |
|---|---|---|
| Permissions | Microphone and System Audio Recording | Microphone only |
| Keys on the keyboard | Ctrl+Opt+... | Ctrl+Alt+Shift+... |
| Menu | Icon in the menu bar | Icon in the notification area (system tray) |
| A new version that does not start | The old one comes back by itself | Install the old one by hand |

The Windows app has not been run on a real Windows computer yet. Please [tell us what you see](TROUBLESHOOTING.md#reporting-a-bug).

## Words used in Wingman

The window uses plain words. Older documents, file names and settings can use other words for the same thing.

| In the app | Other names | What it means |
|---|---|---|
| Your answers, Starter answers | bank (`bank.yaml`), pack | The answers that you wrote before the call. |
| Prepared | bank card | An answer from your own files. |
| AI · unverified | AI card | An answer that the AI wrote. Check it before you say it. |
| Buy time | stall line | A safe line to say while the real answer is found. |
| Careful | check, self-check | Something you said, or a number, needs a second look. |
| Suggestion | prompt | Something you could say or ask. |
| Meeting | plan, brief, prepared meeting | The notes for one call. |
| About the call | call frame | The kind, topic, goal and checklist of a call. |
| Client, Support, Team and so on | kind, mode | The kind of call. |
| Group call mode | flow | Several people on the other side. |
| Readiness check | doctor | Tests the microphone, system audio, keys and services. |
| Notices, the coloured bars | health, degrade ladder | What Wingman says when something is slow or down. |
| Speech to text | STT | Turns the sound of the call into text. |
| AI | LLM, Haiku | The model that writes answers. |
| AI decides | live reading, `moments.engine: v2` | The AI reads the call and decides when a card helps. This is the standard. |
| Classic | `moments.engine: legacy` | The older way that reacts only to questions. You turn it on in the [settings file](../app/README.md#settings-and-providers). |

How Wingman decides, for readers who want to know more: [Architecture, Moment core](ARCHITECTURE.md#moment-core).

## Command line

The `wingman` command is for developers on a Mac. The downloaded app and Windows do not have it: use the window and the menu there. It needs a copy built from source with `./install.sh` ([steps](GETTING-STARTED.md#build-from-source-developers-only)). Open Wingman first, because the command talks to the running app.

```bash
wingman help                       # everything it can do
wingman status                     # is the app running, is there a call
wingman plan new --title "Hosting move" --at "2027-01-12 14:30" --who "Dana Levi (Levy Studio)" --kind client \
  --goal "agree migration date" --must "price" --must "downtime window"
wingman plan list                  # shows the id of each meeting
wingman start --plan <id>          # or: wingman start --quick, wingman start --practice
wingman live --follow              # transcript and cards in the terminal
wingman ask "what did they say about the deadline?"
wingman recap                      # Catch me up
wingman stop                       # saves the call and writes the summary
wingman calls summary latest       # read the summary
```

Before it starts a real call or deletes one, the app asks you in a window. The command cannot read your keys. Without the link in `~/.local/bin`, run `pnpm -s wingman ...` in `app/`.

Next: [Troubleshooting](TROUBLESHOOTING.md) · [Privacy and security](PRIVACY-AND-SECURITY.md) · [Examples](EXAMPLES.md) · [Pack format](PACK-FORMAT.md)
