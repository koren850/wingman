<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/png/lockup-dark.png">
    <img src="brand/png/lockup.png" alt="Wingman" width="420">
  </picture>
</h1>

<p align="center"><b>Short answers from your own notes, on your screen, while you are still on the call.</b></p>

<p align="center"><b>Early version (v0.0.8).</b> It works, but check a price, a date or a promise before you say it. See <a href="#how-good-is-it">How good is it?</a></p>

<p align="center">
  <img alt="Version 0.0.8, early" src="https://img.shields.io/badge/version-0.0.8%20early-orange.svg">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Platforms: macOS 14.2+ (Apple Silicon) and Windows 10/11 (beta)" src="https://img.shields.io/badge/platform-macOS%2014.2%2B%20%7C%20Windows%2010%2F11%20beta-lightgrey.svg">
</p>

<p align="center">
  <a href="docs/ux/demo-en.mp4"><img src="docs/ux/demo-en.gif" alt="The practice call in English (invented client): she asks about a slow site, backups and the price, and a prepared answer appears in the answer window after each question" width="560"></a>
</p>

<p align="center"><sub>The free practice call, with an invented client and prepared answers. Cut to three questions, with the pauses shortened. Video: <a href="docs/ux/demo-en.mp4">English</a> · <a href="docs/ux/demo-he.mp4">Hebrew</a></sub></p>

<p align="center">
  <a href="docs/ux/demo-he.mp4"><img src="docs/ux/demo-he.gif" alt="The same practice call in Hebrew (invented client), right to left" width="340"></a>
  <img src="docs/ux/home-live.png" alt="The Wingman window, Home page, during a live call (invented example)" width="340">
</p>

Wingman is a free desktop app for Mac and Windows. It listens to your client, support and team calls, in English and Hebrew. When a short, private hint would help, it shows a card on your second screen:

- **They ask a question.** "Does the business plan cover 15 sites?" You see "Yes, the business plan covers up to 15 sites", from your own price list.
- **They get a number wrong.** "You keep the backups for sixty days, correct?" You see "Our backups are kept for 30 days, not 60."
- **They ask something your notes do not say.** You see a safe line such as "I want to check that and come back with an exact answer."

After the call you get a summary, the open promises and a draft of the follow-up email.

## What you get

- **Answers from your notes.** Paste an invite, an email or your price list before the call, or add files. It is optional: Wingman also learns from the call as it goes.
- **A check on every price, date and promise.** Code compares it with your notes before it shows. What does not match is held back. The check is good, not perfect.
- **Ask Wingman.** Type or say a question during the call: "What did they say about the deadline?"
- **Quiet by default.** Most lines get no card. Less certain ones are small chips, and **Fewer like this** teaches Wingman what you do not want.
- **Hide all.** One button, or Ctrl+Opt+B (Windows: Ctrl+Alt+Shift+B), takes the meeting off your screen and tells you when it has. This has not been tried in a real screen share yet.
- **A free practice call.** A pretend client talks and the cards appear. No keys, and nothing leaves your computer.
- **English and Hebrew**, also mixed in one call, with right-to-left text.

## Before you start

- **A Mac** with Apple Silicon and macOS 14.2 or newer, or **Windows 10 or 11** (64-bit, beta: not yet tried on a real PC).
- **A second screen** is best. With one screen, the answer window stays closed in a real call until you allow it.
- **The call on this computer** (Zoom, Teams, Meet or any other app). For a call on your phone, see [phone on speaker](docs/USER-GUIDE.md#a-phone-call-on-speaker).
- **Two keys of your own** for real calls, from Deepgram and Anthropic. A call costs about $1.50 an hour, paid to them. Wingman itself is free.
- **Tell the people on the call** that you use an assistant, and follow the recording laws that apply to you.

## Install

On a Mac, paste one line into Terminal. On Windows, [download the installer](https://github.com/koren850/wingman/releases/latest). You install nothing else, and later versions show an update button in the app.

### macOS (14.2 or newer, Apple Silicon)

1. Open **Terminal** (press Cmd+Space, type `Terminal`, press Return).
2. Paste this line and press Return:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/koren850/wingman/main/get-wingman.sh | bash
   ```

3. Wait about a minute. Wingman is put in Applications and opens.

If macOS says "Possible malware, Paste blocked", that is its [warning for people who rarely use Terminal](https://support.apple.com/en-us/127377). Paste only a line that you trust. [The script](get-wingman.sh) is short and you can read it first: it downloads the newest release from this page, checks the file against `SHA256SUMS.txt`, and never asks for your password. To go on, press **Paste Anyway**.

The app is **not signed by a known Apple developer**. That is why the normal download below needs extra steps, and the line above does not. To update later, use the button in the app, or quit Wingman and run the line again.

<details>
<summary><b>Without Terminal: download the .dmg</b></summary>

1. Download `Wingman-<version>-arm64.dmg` from the [latest release](https://github.com/koren850/wingman/releases/latest) and open it.
2. Drag **Wingman** onto **Applications**.
3. Open **Applications** and double-click **Wingman**. macOS says it cannot verify the app. Press **Done** (not "Move to Bin").
4. Open **System Settings, Privacy & Security** and scroll down to **Security**. You see "Wingman was blocked". Press **Open Anyway**, enter your password or use Touch ID, and press **Open Anyway** once more.
5. Wingman starts and its window opens. You do this once; later starts open normally.

On macOS 15 and newer, right-click, **Open** no longer works for this. If the steps above do not work, run this in Terminal once, then open the app again: `xattr -dr com.apple.quarantine /Applications/Wingman.app`.

</details>

If an update does not start, Wingman puts the version before it back by itself within about a minute. If that did not happen, download the older `.dmg` from the [releases page](https://github.com/koren850/wingman/releases) and drag it onto Applications again. Your calls and settings are kept somewhere else (`~/Library/Application Support/Wingman`) and stay.

### Windows (10 or 11, 64-bit) - beta

Windows is a **beta**. The installer is built and tested automatically, but nobody has run it on a real Windows PC with real sound yet. It may fail; please [report what you see](https://github.com/koren850/wingman/issues).

1. Download `Wingman-Setup-<version>-x64.exe` and run it.
2. If Windows shows "Windows protected your PC" (SmartScreen), press **More info**, then **Run anyway**.
3. The installer asks for no administrator rights. It installs for your user, adds a Start menu shortcut and starts Wingman.
4. The Wingman icon lives in the notification area (the system tray, bottom right; it may be under the small arrow).

If an update does not start, run the installer of the version before it from the [releases page](https://github.com/koren850/wingman/releases). Your calls and settings stay.

To remove it, use Settings, Apps, Wingman. Your calls and notes stay in `%APPDATA%\Wingman` until you delete that folder.

### The two keys

Wingman needs two keys. The first window asks for them and checks each with one small request before it saves it.

| Key | What it does | Where to get it | Cost |
|---|---|---|---|
| Deepgram | Turns the call audio into text | [console.deepgram.com/signup](https://console.deepgram.com/signup), then create a key in the console | About $1.30 to $1.40 an hour of call |
| Anthropic | The AI (Claude) that reads the call and writes cards | [platform.claude.com](https://platform.claude.com): add credit under Billing, then create a key under [Settings, API keys](https://platform.claude.com/settings/keys) | About 5 to 20 cents an hour |

A call costs about $1.40 to $1.50 an hour in total. Speech to text is most of it. These are estimates; check both price pages. A cap per call (`budget.maxUsdPerCall`, $2 by default) limits the AI spend. Set a spend limit in both consoles too. Keys are kept in the macOS Keychain, or encrypted for your Windows account. They are never saved in a plain file.

### First run

1. **Your two keys.** Paste both and press **Check and save**.
2. **Let Wingman hear.** macOS: allow the microphone, switch on System Audio Recording for Wingman in System Settings (if Wingman is not listed, that is normal before your first real call: go on, and press Allow when macOS asks as the first real call starts). If the other side is still not heard in that call, quit and open Wingman again. Windows: only the microphone switch; the sound of the call needs no permission.
3. **Ready.** Press **Start a practice call**. A pretend client talks and the cards appear. No keys needed, and nothing leaves your computer. It plays in the language of the window you pressed it in. When you are ready, press **Start a real call**.

Full steps and pictures: [Getting started](docs/GETTING-STARTED.md). If something fails: [Troubleshooting](docs/TROUBLESHOOTING.md).

### Build from source

Only developers need this. Node is needed to build and run the code, not to use the app.

You need Node 24 or newer, git and (on a Mac) macOS 14.2 or newer. A clean Mac also needs Xcode Command Line Tools, Homebrew and Node 24: see [a Mac with no developer tools](docs/GETTING-STARTED.md#build-from-source-developers-only). Windows steps are in [DEVELOPMENT.md](docs/DEVELOPMENT.md).

```bash
git clone https://github.com/koren850/wingman.git
cd wingman && ./install.sh        # macOS: checks the Mac, installs, builds Wingman.app
```

No Mac at hand? (On Windows, use the [PowerShell steps](docs/DEVELOPMENT.md#building-from-source-on-windows).) `cd app && WINGMAN_SKIP_APP=1 pnpm install && pnpm demo` plays a scripted call in the terminal (about 1 to 2 minutes; run pnpm from `app/` so corepack uses the pinned version). Developers: [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## How good is it?

This is an early version. How well it does in calls with real people has not been measured yet. What we know:

- **Test calls with 0.0.7** (real speech service, real AI, invented meetings with computer voices and the example notes, 31 December 2026): 31 calls ran without a crash. Eight of them were played again after the last fixes and read by hand: 29 of 38 questions got a card that fits, usually within a second, 6 got a card that does not quite answer the question and 3 got none. No price, date or guarantee was made up.
- **Test calls with 0.0.4** (other meetings, and older rules for the answers; real speech service, real AI, an invented customer with a computer voice, 23 December 2026): in five calls, 25 of 28 questions got a useful answer in time, and no wrong price, date or promise was shown. Two answers came too late, on a very busy computer. One said "Yes, the business plan is $180" when the customer had asked about a "premium" plan that does not exist. Five calls are a small test, and real voices are harder.
- **Speed:** a card usually shows 1 to 2 seconds after the question.
- **Hearing:** in older tests with computer voices, about 92 percent of the words were right in English, and 77 to 83 percent in Hebrew. Check numbers you hear in Hebrew.
- **Where it is still weak:** prices in tables or CSV lists are often not matched. In Hebrew, write "לקוח:" before a client's name above their prices, or the price can be taken for another client's. In a larger test with v0.0.1, only a quarter to a third of all cards were rated useful, and that test was not repeated.

Treat every card as a hint. All numbers, how they were measured and what is still open: [Roadmap](docs/ROADMAP.md#evidence-so-far).

## Privacy

- **During a call**, the sound of both sides goes to Deepgram to become text. The text, your meeting notes and the files you attach go to Anthropic for the cards and the summary; notes and files already go when you press **Prepare**.
- **Deepgram may use the audio to improve its models** unless you turn that off under Settings, Privacy.
- **Saved only on your computer**: calls, summaries, notes and keys. The sound of a call is saved there too and deleted after 30 days, unless you keep it. You can turn that off and keep only the transcript. There is no Wingman account and no tracking.
- **When the app opens** it asks GitHub for the newest version. You can turn that off.
- **Only if you use them**, three features contact other addresses: a web page as context, a calendar link, and web lookup.

Practice mode is for rehearsal, not for real exams or interviews. Details: [Privacy and security](docs/PRIVACY-AND-SECURITY.md).

## How it works

```mermaid
flowchart LR
  mic["You (microphone)"] --> stt["Speech to text<br/>one stream per side"]
  sys["Them (system audio)"] --> stt
  ctx["Optional context<br/>(invite, notes)"] --> mem
  stt --> mem["Call memory<br/>(grows during the call)"]
  stt --> pick["Live reading<br/>is a card useful now?"]
  mem --> pick
  bank["Your prepared answers"] --> pick
  pick --> guards["Guards in code<br/>price, date, promise"]
  guards --> win["Cards on your second screen"]
```

Each side has its own audio stream, so Wingman knows who said what. A small memory of the call (topic, people, numbers, promises, open questions) grows as you talk, and every answer is written with it. If the AI is down, your prepared answers still work. More: [Architecture](docs/ARCHITECTURE.md).

## Guides

- **Use it:** [Getting started](docs/GETTING-STARTED.md), [User guide](docs/USER-GUIDE.md), [Call-day checklist](app/CALL-DAY.md), [Troubleshooting](docs/TROUBLESHOOTING.md)
- **Make it yours:** [Pack format](docs/PACK-FORMAT.md), [Examples](docs/EXAMPLES.md), [Settings and hotkeys](app/README.md)
- **How it works:** [Architecture](docs/ARCHITECTURE.md), [Decisions](docs/DECISIONS.md), [Privacy and security](docs/PRIVACY-AND-SECURITY.md)
- **Project:** [Roadmap and known limits](docs/ROADMAP.md), [Changelog](CHANGELOG.md), [Development](docs/DEVELOPMENT.md), [Recording evals](docs/RECORDING-EVALS.md), [Contributing](CONTRIBUTING.md), [Security](SECURITY.md)

## Languages

English and Hebrew, and calls that mix them. The window and the answer window have both languages, with right-to-left layout. Wingman hears both by default; you can set one language under Settings.

Other languages are not supported yet: Wingman says so and suggests no lines to say, because its price, date and promise checks read English and Hebrew only. Each language is one set of files; [how to add one](docs/DEVELOPMENT.md#adding-a-language).

## How it was built

Wingman is a solo project by [koren850](https://github.com/koren850), built with [Claude Code](https://claude.com/claude-code) as the coding agent. The decisions, trade-offs and quality bars are written down in [docs/DECISIONS.md](docs/DECISIONS.md). MIT license, see [LICENSE](LICENSE).

Wingman is not affiliated with Zoom, Microsoft, Google, Anthropic, Deepgram or Clari.
