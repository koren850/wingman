# Privacy and security

For anyone who will use Wingman on a real call, and for anyone judging whether it is safe to run. Wingman listens to calls. Read this before you use it on one.

In short: during a call, audio goes to Deepgram and text goes to Anthropic. Outside a call, text goes to Anthropic when you press **Prepare** on a meeting or ask for a summary again, and both get a small request when a key or your setup is checked. By default nothing else is sent about you or your calls. When the app opens it asks GitHub for the newest version (you can turn this off). Three features that you turn on yourself contact the addresses you give them (see the table). The sound of a call is saved only on your computer and deleted after 30 days; you can turn that off. Your transcripts and notes stay on your computer, and you can delete them any time. Keys are in the Keychain (Mac) or encrypted for your Windows account.

**For everyone:** [Your responsibility](#your-responsibility) · [What leaves your computer](#what-leaves-your-computer) · [What is stored](#what-is-stored-on-your-computer) · [Delete your data](#delete-your-data) · [Screen sharing](#the-answer-window-and-screen-sharing) · [Known gaps](#known-gaps)

**For a closer look:** [API keys](#api-keys) · [Control socket](#the-control-socket) · [The app itself](#the-app-itself) · [Updates](#updates) · [Safety of the answers](#safety-of-the-answers)

## Your responsibility

- **Tell the people on your call** that a transcription and AI tool is running, if the law or good manners require it. Recording, transcription and cloud processing of calls are regulated differently in different countries and states, and some require consent from everyone on the call.
- **Saving the sound of a call is recording it.** It is on by default. Turn it off with the switch on Home or in **Settings, Privacy**, and only the transcript is kept. When it is on, tell everyone on the call before you start: in many places recording without the consent of everyone is not allowed. Wingman shows a sign to you only. It tells nobody else.
- Wingman does **not manage consent** and gives no legal advice. By default it starts listening as soon as you start a call and it does not ask for consent. If you want a pause first, turn on **Settings, Privacy, Ask me before listening starts**: then nothing is sent to the cloud until you press **Start listening**.
- Do not use it where hidden AI help is not allowed, such as real job interviews or exams. The interview mode is a practice coach.
- Do not use it on calls covered by an NDA or a client policy that forbids cloud processing.

## What leaves your computer

| Data | Goes to | When | Why |
|---|---|---|---|
| **Audio** of both channels (your microphone and the system audio, 16 kHz) | **Deepgram** (speech to text) | While a call is listening | Transcription. Also sent during the full Readiness check (a short test tone or silence). |
| **Name and term hints**: up to 100 keyterms, made of your own name, the people and company names from your Plan (who, title) and from what Prepare found, product and company names in the Plan's notes, in your prepared cards' titles and in the notes you type during a call, names you give to voices, plus your pack's `keyterms.txt`. Only the names are sent, not the sentences. Addresses, long numbers and anything that looks like a key are left out | **Deepgram** | When a call connects, and again when you type a note or name a voice. With "Ask me before listening starts" on, that is after you press **Start listening** | They improve recognition of names and terms. They travel as `keyterm=` parameters in the connection URL, so they can appear in Deepgram's request logs or in a proxy you use. Set `stt.keyterms.enabled: off` if you do not want that: then no word is sent this way. |
| **Text**: transcript lines, the Plan (who, goal, notes, must-cover items), background files you attach, the answer bank text, house style, your profile (name, "about", business), the call frame, client facts matched in the call, and up to 5 short notes from earlier calls with the same people (the last topic and open promises; turn off with **Settings, Privacy, Remember people from earlier calls**) | **Anthropic** (the Claude model) | During a call (answers, frame, notes, tips, "is this for me" classifier) and after (summary and follow-up email) | AI answers and the summary |
| **Meeting context**: your pasted text and the text of attached files, the other side's too | **Anthropic** | When you press **Prepare** (from source also `wingman digest`, and `wingman pack from-notes` with the file you give it) | To pick out people, agenda and facts |
| **The saved sound of one call**, with your pack's `keyterms.txt` | **Deepgram** | Only when you press **Correct transcript** on the call's page | A better transcript. It costs money; the price is next to the button. |
| A tiny test request with your key | Deepgram, Anthropic | When you press Test on a key, or run the Readiness check | Checks the key works |
| **Update check** (on by default, `updates.check`): the question "what is the newest version". No name, no version, no id. GitHub sees your IP address, as any web site does | **GitHub** (`api.github.com`; the download comes from `github.com`) | When the app starts, every four hours while it is open, and at most once an hour when you open the window. A new version is downloaded in the background. Never during a call | Tells you that a new version is ready. Turn it off in **Settings, Advanced, Tell me when there is a new version** |
| **A web address as context** (opt-in) | The host in the address you give (https only; private, loopback and link-local addresses are refused) | When you add the address to a meeting | Wingman reads that one page (8 second limit, 1 MB) as background. Nothing from your Mac is sent except the request itself. |
| **A calendar link** (opt-in): `context.calendarUrl`, a private .ics address | The host of that link, usually your calendar provider | When you press "Use my next calendar event" | Wingman reads the next event. The link is a secret address: keep it out of screenshots. |
| **Web lookup** (opt-in, off by default): `lookup.enabled` | The public web page for the term | One request each time you use the lookup button or `wingman lookup` | Shows the page address and one sentence. No AI is used. Never started by itself during a call. |

By default nothing else is sent about you or your calls. Three opt-in features contact the hosts you give them: a web address as context, a calendar .ics link, and web lookup (off by default). There is no telemetry, no analytics and no cloud account. (`wingman update` runs only when you start it, and talks to your git remote.) The window and the answer window load no web content (strict Content-Security-Policy, navigation blocked).

**Deepgram model improvement.** By default Deepgram may use audio sent to it for its Model Improvement Program, under its own terms. **Settings, Privacy, Keep my audio out of Deepgram's model training** (`stt.deepgram.mipOptOut: true`) makes Wingman send `mip_opt_out=true` with every connection, which is Deepgram's documented opt-out ([docs](https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program)). The default here is **off**: Deepgram's documentation states no price for opting out, and community reports say that opting out can raise the rate, so Wingman does not change your bill without you choosing it. If call audio is sensitive, turn it on (and check the price with Deepgram).

Read your providers' own data-retention and training policies. Wingman does not control what they do with data they receive.

## What is stored on your computer

Your data folder is `~/Library/Application Support/Wingman/` on a Mac and `%APPDATA%\Wingman\` on Windows (override: `WINGMAN_DATA_DIR`). Your settings, profile and pack are in `.config/wingman` in your home folder on both systems. It is outside the repo. On a Mac, folders are mode 700 and files mode 600.

| What | Where | How long | Protection |
|---|---|---|---|
| Per call: `call.json`, `events.jsonl`, `transcript.jsonl`, `cards.jsonl`, `exposure.jsonl` (which card was on screen and when; no text), `latency.jsonl`, `usage.jsonl`, `summary.json`, `tags.jsonl`, `session.json` (the call memory) and `user-edits.jsonl` (your changes to it) | `<data folder>/calls/<id>/` | Until you delete it. The Readiness check lists calls older than `privacy.retentionDays` (30) as a reminder; it deletes nothing. | Owner-only file permissions (mode 600, umask 077). **Not encrypted**: use FileVault. |
| **Sound of a call**: `audio.opus` and `audio.json` (its dates). Not saved when **Save the sound of my calls** is off (Home or **Settings, Privacy**; `audio.record.enabled`, on by default). **Save the sound** in the call panel changes it for one call | `<data folder>/calls/<id>/` | Deleted 30 days after the call, unless you press **Keep** on the call's page. Wingman deletes it when it is open, so an old file can stay until you open Wingman again. | Mode 600. **Not encrypted**: use FileVault. It is not sent anywhere from this file. |
| **Corrected transcript**: `transcript.corrected.jsonl` and `correction.json` (your choice and the cost), only after **Correct transcript** | `<data folder>/calls/<id>/` | Until you delete the call. **Delete sound** does not remove it |
| Prepared meetings and their background files | `<data folder>/briefs/` (each meeting in `briefs/plans/<id>/`, with its files in `files/`) | A meeting never expires and a call does not use it up. You can delete it any time: it is gone from Wingman at once, and its files are erased about 15 seconds later, or when you close Wingman, so that **Undo** works. Housekeeping removes a meeting, with its files, after 180 days with no edit and no call. | Mode 600 |
| What Wingman remembers about the people you met (the other side's names, the last topic, open promises, a few search words) | `<data folder>/people.json` | Until you delete it. Deleting a call removes that call's entries; **Settings, Privacy** lists the rest and lets you forget a person or a call. | Mode 600 |
| Which kinds of card you rated down (counts only: no card text, no names) | `<data folder>/learn.json` | Until you reset it: open a finished call, **Details**, **What Wingman learned from your ratings** | Mode 600 |
| Recently used meeting plans (who, goal, notes) | `<data folder>/briefs/recent.json` | Deleting a prepared meeting removes its text from this list | Mode 600 |
| Your settings | `~/.config/wingman/settings.yaml` | Until you delete it | Mode 600; never contains keys |
| Your profile (name, "about", business, time zone) | `~/.config/wingman/profile.yaml` | Until you delete it | Never in the repo |
| Your pack (answer cards, house style, word lists) | `~/.config/wingman/pack/` | Until you delete it | Never in the repo |
| A copy of a settings file that could not be read (only if you press **Back up and use defaults**) | next to `settings.yaml`, ending `.bak` | Until you delete it | As your settings file |
| Menu-bar app log | `<data folder>/calls/tray.log` | Until you delete it | Status lines, short error text and the matched client name; no transcript, no keys |
| Rescue copy (only if a call folder could not be written) | `<data folder>/rescue/<call id>/`, else `<temp folder>/wingman-rescue/<call id>/` | Until you delete the call | Folder 700, files 600; a shared or linked temp folder is refused |
| API keys | macOS: Keychain, service `wingman`. Windows: `<data folder>/secrets/*.dpapi`, encrypted for your Windows account. Other systems: `<data folder>/secrets/*.key`, readable by your user account only | Until you remove them | The system store, or a private file |

The data folder is also where Electron keeps its own files (cache, local storage). Wingman does not put call content there.

## Delete your data

**One call:** open it under **Calls** and press **Delete call**, or during a call choose **Stop and delete this call** in the menu-bar menu. From source also `wingman calls purge <id> --yes` or `pnpm purge <id> | --older-than N | --all`. Each of them removes the call folder (transcript, cards, summary, saved sound), its rescue copies and what `people.json` remembers from it, and then looks whether everything is gone. If a part could not be removed, Wingman says so instead of "deleted", and the same action tries again.

**Only the sound:** open the call and press **Delete sound**. The transcript, cards and summary stay. A copy that you made with **Export sound** is yours to delete.

**Everything:** press **Remove** for each key in **Settings, Keys**, quit Wingman, and delete the two folders named above. Removing the app alone keeps your data ([steps](USER-GUIDE.md#uninstall)). From source, `wingman uninstall --purge` removes the data folder, `~/.config/wingman` and the stored keys, after you type `DELETE`. Plain `wingman uninstall` removes only the app and the command link.

What Deepgram and Anthropic received is under their own rules. Deleting a call here does not delete it there.

**Older versions.** A first start copies calls and meetings from older in-repo folders (`calls/` and `data/private/`) into the data folder. It never moves or overwrites anything. The old folders stay where they were: delete them yourself when you are happy with the copy, and check they are not in a backup you share.

Important: the transcript and the summary of a real call can contain personal data and client secrets. Keep them out of backups you do not control and do not share the calls folder or the `qa/` output of real calls.

## API keys

- Stored in the secure store of the platform (see ADR 70). On a Mac that is the Keychain (service `wingman`). On Windows each key is encrypted with Windows data protection (DPAPI, current user) and only the encrypted text is saved in `<data folder>/secrets/`; another Windows user, or the same files on another PC, cannot decrypt it. On other systems it is a file that only your user account can read, which is weaker. The first-run window checks a key with one request to the service (Deepgram: the project list and balance; Anthropic: a one-word message on the cheapest model, about 0.00002 dollars) and saves it only when the service accepts it. A legacy `~/.config/wingman/keys.env` is still read if present; **Settings, Keys, Move to Keychain** (or `pnpm keys migrate`) moves it: each key is written to the Keychain and read back, and only then is its line removed from `keys.env`. No backup copy is made (it would be one more plaintext copy of the key); if the Keychain write fails, `keys.env` is left untouched.
- **What the Keychain does and does not protect.** Items are created through `/usr/bin/security`, so `security` itself is the trusted program in the item's access list. Any other program you run as the same macOS user can run `security find-generic-password -s wingman ...` and read a key **without a prompt** while your login keychain is unlocked. The threat model: this protects against copies of files, backups, synced folders, screenshots and keys leaking into the repo. It does **not** protect against malware or a malicious script that runs as you. Run only code you trust, and set spend limits in the Deepgram and Anthropic consoles.
- All store access goes through `src/keychain.cjs` (macOS, `/usr/bin/security`, no shell) and `src/securestore.cjs` (Windows: a fixed PowerShell script, no shell, the key on stdin; other systems: a file only your user account can read). Keys are written through stdin, so they never show in the process list or the environment, and each write is read back.
- Keys are held in memory only. They are never written to call folders, logs, settings, events or snapshots. The engine removes key variables from its own environment after loading and starts the answer window, ffmpeg and caffeinate without them.
- The window only ever receives the last 4 characters of a key. The key box is write-only. The main window is the only one allowed to use the key IPC, with a provider allow-list, format checks and a rate limit (5 Save or Test per minute in Settings, 12 in the first-run window).
- The CLI can report "present or missing" only. It cannot read, set or move keys.
- Never put keys in this repo or paste them into a chat. A `.gitignore` rule blocks `*.env`.
- Set spend limits in the Deepgram and Anthropic consoles.

## The control socket

This is for the `wingman` command. The menu-bar app listens on `~/.config/wingman/run/control.sock`.

- Directory mode 700, socket mode 600, and the user that owns the socket is checked at start.
- A Unix socket: no network listener, nothing reachable from other machines.
- A fixed list of commands. Starts are rate-limited. Destructive commands need `--yes`.
- Any process running as your macOS user can reach the socket, so treat your user account as the trust boundary. Three things are asked of **you**, in a window in the app, because a script cannot click:
  - **Starting a real call from the command line** (`privacy.askBeforeCliStart`, on by default). Without your click the start is refused. Practice calls never ask.
  - **Stopping and deleting a call** (`wingman stop --delete`). It always asks.
  - **"Start listening"** when `privacy.requireConsentAck` is on (`wingman confirm --yes`). It always asks.
- `wingman plan attach --file` refuses symbolic links, key and `.env` style files, and the folders `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/wingman` and `~/Library/Keychains`. A file outside your home folder needs `--force`.
- Call content is private: the CLI help tells agents not to paste transcripts anywhere but your own terminal.

## The app itself

- The window and the answer window load no web content. They run with a strict Content-Security-Policy (every page loads only its own script and style files: no inline script, no inline style, no `unsafe-inline`), navigation is blocked, and the preload bridge exposes only a fixed list of commands.
- The built `Wingman.app` has three Electron fuses turned off: `RunAsNode`, the `NODE_OPTIONS` variable and `--inspect`. So the app cannot be used as a general Node runtime through these, and the app refuses start-up switches that open a debugging port. This does not stop other software running as you from attaching a system debugger or reading the app's files: the builds are not signed or hardened yet.
- Errors are printed as short text, never as the raw error object, because it can contain prompts.
- Text the AI reads (transcript, background, notes) is wrapped in tags. Any tag-like text inside it is stripped until none is left, so a spoken or pasted payload cannot close the wrapper.
- Your profile file is checked on load. A bad file at start gives a clear error. A bad edit during a call keeps the last good profile.

## Updates

- A new version is downloaded in the background, about 120 MB, never during a call. It waits in a cache folder of your computer. Nothing is installed before you press **Update now**. To stop both, turn off **Settings, Advanced, Tell me when there is a new version**.
- The downloaded file must have the size and the SHA-256 that GitHub lists for it. On a Mac the new app must also be Wingman of the promised version, have an intact signature, be signed by the same developer when your copy is signed, and pass its own install check. If one check fails, the new version is not installed and your copy is not touched.
- The builds are not signed by a known developer yet. So the checks prove that the file is the one on the project's release page. They do not protect you if someone takes over the project's GitHub account.
- The swap happens after Wingman has closed. If it fails, the old copy is put back. On a Mac the old copy also comes back when the new one does not start within about a minute. On Windows it does not: install the older version by hand.

## Git-ignored private folders

These are in `.gitignore` and must never be committed: `app/calls/` and `app/data/private/` (the old in-repo locations and the optional denylist), `app/data/gold/recordings/`, `app/qa/out/`, `app/qa/cache/`, `app/qa/calls/`, `*.env`. Your real data is outside the repo, in the data folder and `~/.config/wingman`. The QA scenarios and the demo call use invented clients only. Before you publish a fork, check `git status` and your history for anything from a real call. A test (the repo guard) can check the tracked files against your own private word list: see [CONTRIBUTING.md](../CONTRIBUTING.md#the-private-word-list-repo-guard).

## The answer window and screen sharing

**Hide all** (top of the window during a call, **Hide all meeting content** in the menu, or Ctrl+Opt+B; on Windows Ctrl+Alt+Shift+B) is the surest way: the answer window is closed and the Wingman window is covered, so there is nothing to capture. The cover first says that it is hiding the answer window and says "hidden" only after that window confirmed it. If it cannot confirm, stop sharing, then press **Try to hide again** or stop the call. If the answer window crashes and starts again, it stays hidden. It does not reach other apps, a picture taken before, or text you copied. The rest of this section is about windows that stay open.

The answer window has content protection on, which asks macOS to hide it from screen capture. This is untested with Zoom and may not work with every sharing tool. The real protection is the second screen: with one screen, the window does not open in a real call unless you allow it. Never share the screen that shows it.

## Safety of the answers

- AI text passes through code guards that replace prices, dates, timelines and promises with a stall line, unless your own notes or words state that figure about the same thing. The other side's mail, invites and web pages (marked **Theirs**) do not count as yours. The checks are patterns: they can miss a price said in other words, and in a table with a column for each client they can take the price of another client ([how to write notes](USER-GUIDE.md#write-notes-so-that-prices-are-found)). Treat every card as a hint.
- An answer to a question that you asked Wingman shows only after the whole answer is checked: a number, date or time about the call must have been said in it or stand in your notes. An answer from general knowledge is checked less.
- AI cards are labelled "AI · unverified". Prepared cards are the ones you wrote.
- The summary and the follow-up email draft are drafts, marked "Written by AI, so check it before you send". Prices, dates and promises become placeholders for you to fill in (`[fill in: ...]` on an English call, `[להשלים: ...]` on a Hebrew one). So does every link, web address (also an IP address, or one hidden with zero-width or fullwidth characters), email address and phone number that is not in your own notes, because the other side of a call can try to make the model write one into your email.

## Known gaps

- **Prebuilt audio binary.** System audio comes from the npm package `audiotee` (version pinned in `pnpm-lock.yaml` with a sha512 hash). It contains only a prebuilt universal Mach-O binary, ad-hoc signed, with no source in the package. Upstream source: [github.com/makeusabrew/audiotee](https://github.com/makeusabrew/audiotee). It receives system-audio access, so a compromised release would hear the other side of your calls. A lockfile install gets exactly the pinned file; review the diff before you update it.
- Keys in the Keychain or in Windows data protection can be read by other programs you run as your user (see API keys above).
- Call files are not encrypted at rest.
- Nobody has checked what another person really sees while you share your screen. Share one window, not the whole screen.
- Content protection is untested with real screen-sharing tools.
- No code signing or notarisation: the app runs the repo's code. It is only ad hoc signed.

## Reporting a problem

See [../SECURITY.md](../SECURITY.md).

Next: [User guide](USER-GUIDE.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Architecture](ARCHITECTURE.md)
