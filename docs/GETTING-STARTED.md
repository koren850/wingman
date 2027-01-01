# Getting started

For someone who has just found Wingman and wants to use it on a real call. You do not need to be a developer. Plan about 15 minutes, most of it for the two accounts that Wingman needs.

1. [Install the app](#part-1-install-the-app): download it, open it once, paste two keys.
2. [Try a practice call](#part-2-try-a-practice-call): a pretend client, free, no keys needed.
3. [Start a real call](#part-3-start-a-real-call).
4. [Write your own answers](#part-4-make-your-own-pack). Optional.

Developers can also [build it from source](#build-from-source-developers-only) or [try the engine with no keys](DEVELOPMENT.md#try-it-from-the-code-with-no-keys).

**What Wingman does.** It listens to both sides of a call and shows short cards on a second screen: an answer you can say, a warning when a number does not match your notes, or a reminder of something you wanted to cover. After the call it writes a summary and a draft of a follow-up email. Most lines of a call get no card, and a card can be wrong: check a price, a date or a promise before you say it.

**What you need**

- A Mac with Apple Silicon and macOS 14.2 or newer, or a PC with 64-bit Windows 10 or 11 (beta).
- Calls in English, in Hebrew, or both mixed. Other languages are not supported yet.
- A second screen, if you can. The answer window opens there, so that nobody sees it when you share your main screen. With one screen it stays closed in a real call until you allow it.
- Two paid accounts, for speech and for the AI. A call costs about $1.50 an hour in total ([details](#the-two-keys)).

## Part 1: Install the app

### On a Mac (macOS 14.2 or newer, Apple Silicon)

1. Open **Terminal**: press Cmd+Space, type `Terminal` and press Return. A window with text opens.
2. Copy this line, paste it into that window and press Return:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/koren850/wingman/main/get-wingman.sh | bash
   ```

3. macOS may say "Possible malware, Paste blocked". It [shows this to people who rarely use Terminal](https://support.apple.com/en-us/127377), for any command copied from a web page. Paste only a line that you trust. To go on, press **Paste Anyway**, then Return.
4. Wait about a minute. The line downloads the newest Wingman, checks it and puts it in Applications. It never asks for your password.
5. The Wingman window opens and a small icon appears in the menu bar. You can close Terminal.

If it stops, it says why and what to do, and an older Wingman on your Mac stays as it was.

Next: [the two keys](#the-two-keys).

#### Without Terminal

The app is not signed by a known Apple developer, so macOS blocks a copy that you download with a browser. These steps get past it once.

1. Download `Wingman-<version>-arm64.dmg` from the [latest release](https://github.com/koren850/wingman/releases/latest) and double-click it. A window opens with the Wingman icon and an Applications folder.
2. Drag **Wingman** onto **Applications**. Eject the disk image.
3. Open **Applications** and double-click **Wingman**. macOS says "Wingman Not Opened" because it cannot check the app for malware. Press **Done**. Do not press "Move to Bin".
4. Open **System Settings**, then **Privacy & Security**. Scroll down to the **Security** section. It says "Wingman was blocked to protect your Mac". Press **Open Anyway**. Enter your password or use Touch ID. In the last dialog press **Open Anyway** again.
5. The Wingman window opens and a small icon appears in the menu bar. Later starts open normally.

On macOS 15 and newer, the old way (right-click the app, then **Open**) no longer gets past this warning. If **Open Anyway** is missing or does nothing, open Terminal and run this once, then open Wingman again:

```bash
xattr -dr com.apple.quarantine /Applications/Wingman.app
```

The command removes the "downloaded from the internet" mark from the app. It changes nothing else.

Next: [the two keys](#the-two-keys).

### On Windows (10 or 11, 64-bit) - beta

Windows is a **beta**. The installer is built and checked by a machine, but nobody has used the app on a real Windows PC yet, and the sound capture was only tested with stand-ins. It may fail. Please [report what you see](TROUBLESHOOTING.md#reporting-a-bug).

1. Download `Wingman-Setup-<version>-x64.exe` from the [latest release](https://github.com/koren850/wingman/releases/latest) and double-click it.
2. Windows may show a blue box, "Windows protected your PC" (SmartScreen), because the installer is not signed yet. Press **More info**, then **Run anyway**.
3. The installer does everything in one step. It installs for your user only, asks for no administrator rights, adds a **Wingman** shortcut to the Start menu and starts the app.
4. The Wingman icon is in the notification area at the bottom right. If you do not see it, press the small arrow to show hidden icons.

Next: [the two keys](#the-two-keys).

To remove Wingman later, see [Uninstall](USER-GUIDE.md#uninstall).

### The two keys

Wingman uses two online services. You pay them directly, and only for what you use. For each one you create an account and a **key**: a long line of letters and digits that lets Wingman use the service for you. Treat a key like a password.

| Service | What it does | Where to get the key | Cost |
|---|---|---|---|
| Deepgram | Turns speech into text | Sign up at [console.deepgram.com/signup](https://console.deepgram.com/signup), then create a key in the console | About $1.30 to $1.40 an hour of call. New accounts get free credit |
| Anthropic | The AI (Claude) that writes the cards and the summary | Create an account at [platform.claude.com](https://platform.claude.com), add a few dollars under Billing, then create a key under [Settings, API keys](https://platform.claude.com/settings/keys) | About 5 to 20 cents an hour |

These are estimates; check both price pages. Wingman stops using the AI in a call when it has cost 2 USD (you can change this in **Settings, AI and cost**). Speech to text has no such stop, so also set a spend limit in both accounts.

### The first window

The welcome window has three steps: **Your two keys**, **Let Wingman hear** and **Ready**. No keys yet? Press **Try a practice call first**.

![The first window: two key boxes, one for Deepgram and one for Anthropic, and a Check and save button](ux/first-run-keys.png)

**Step 1.** Paste both keys and press **Check and save**. Each key is checked with one small request and saved only when the service accepts it. If something is wrong, the window says what, with a button that helps. Your keys are kept in the macOS Keychain, or encrypted for your Windows account.

![Step 2 on a Mac: allow the microphone and System Audio Recording](ux/first-run-allow-mac.png)

**Step 2 on a Mac.**

1. Press **Allow the microphone** and choose Allow.
2. Press **Open System Audio settings** and switch Wingman on under **System Audio Recording Only**. This lets Wingman hear the other side.
3. If Wingman is not in that list, that is normal before your first real call. Press **OK, go on**. Choose **Allow** when macOS asks as your first real call starts.

If the other side is still not heard in that call, quit Wingman and open it again.

![Step 2 on Windows: only the microphone needs a switch](ux/first-run-allow-win.png)

**Step 2 on Windows.** Only the microphone needs a switch. If Windows blocks it, press **Open Windows microphone settings**, switch on microphone access for desktop apps, and press **Check again**.

![Step 3: start a practice call, or a real call](ux/first-run-ready.png)

**Step 3.** Press **Start a practice call**.

## Part 2: Try a practice call

Press **Start a practice call** in the first window, or **Practice call (offline, free)** on Home. An invented client, Dana, asks about a slow site, backups and a price. It is free, needs no keys, and nothing leaves your computer. The speech and the AI answers are written in advance. So it shows how the windows work, not how good the AI is.

![The answer window in the practice call: the newest card large, older ones small (invented example)](ux/answer-window-hero.png)

Look at the **answer window**. The big card is the newest help. Its label says where it comes from:

- **Prepared**: you wrote this answer before the call (here it comes from an example).
- **AI · unverified**: the AI wrote it. Check it before you say it.
- **Buy time**: a safe line while you look for the real answer.
- **Careful**: a number, a date or a promise needs your attention.

When Dana asks "how much", Wingman shows a safe line and not an invented number. That is the main idea.

The **Wingman window** has three pages: **Home** (start and follow a call), **Calls** (summaries and old calls) and **Settings**.

![The Wingman window, Home page, during a live call (invented example)](ux/home-live.png)

## Part 3: Start a real call

1. **Check that all is ready.** On Home, press **Run the full check** or **Check again**, at the foot of the big card. It takes about 20 seconds, costs a few cents and tells you what to fix.
2. **Tell the other people** that you use a call assistant that transcribes the call. Many places require it. See [Privacy and security](PRIVACY-AND-SECURITY.md#your-responsibility).
3. **Press Start listening**, and join your call as usual. Wingman hears what your computer plays and what you say. The call must run on this computer, not on your phone.
4. **Read the cards** on the second screen. To ask Wingman something, press **Ctrl+Opt+A** (Windows: **Ctrl+Alt+Shift+A**) and say your question.
5. **Before you share your screen**, press **Hide all** at the top of the window, or **Ctrl+Opt+B** (Windows: **Ctrl+Alt+Shift+B**). Wait until it says **Meeting content is hidden**. [More about Hide all](USER-GUIDE.md#hide-all-before-you-share-your-screen).
6. **Press Stop call** at the end. The summary and the draft of the follow-up email are under **Calls**. Wingman never sends anything.

**Better answers: add your notes first.** On Home, press **Add a meeting**, paste an invite, an email or your notes, or add a file, and press **Prepare**. Then start that meeting. Wingman suggests a price only when your own notes clearly give it, so it helps to [write notes in a simple form](USER-GUIDE.md#write-notes-so-that-prices-are-found).

For the day of an important call there is a [checklist](../app/CALL-DAY.md). If something does not work: [Troubleshooting](TROUBLESHOOTING.md).

## Part 4: Make your own pack

Optional. A **pack** is a folder with your own answers, your tone and a few word lists, as plain text files. An answer from it shows at once, with the label **Prepared**. With no pack, Wingman has no prepared answers; it still helps from the call and your notes.

### 1. Copy a starter pack

In the app, open **Settings, Basics, Starter answers**. Pick one (sales, customer support, job interview practice, empty, or the web hosting example) and press **Copy to my folder**. Then press **Show my answers folder** to open it. The starters are in Hebrew, with English text for English calls.

The folder is `~/.config/wingman/pack/` (on Windows `C:\Users\<you>\.config\wingman\pack\`). You can edit the files with any plain text editor. On a Mac, use TextEdit with **Format, Make Plain Text**.

If a file is missing from your folder, that part is empty: the example never fills it. The readiness check lists what is missing.

### 2. Edit `bank.yaml`

One card looks like this:

```yaml
- id: backups
  title: Backups
  triggers: [backup, backups, restore, "do you have a backup"]
  say: Yes, we can set up automatic backups of the files and the database, and restore from them if something goes wrong.
  facts: [Files and database, Keep a copy off the server, How often depends on the plan]
```

Write what people really say in `triggers`. Write `say` as one or two short sentences you would say out loud. No prices, no dates, no promises: your own cards are shown as you wrote them, with no check. Keep the spaces at the start of the lines as they are.

### 3. Edit the other files, if you like

- `bank.en.yaml` for English versions of the cards.
- `house-style.md` for tone and never-say rules, sent to the AI.
- `keyterms.txt` with product names and tech words, to help speech to text.
- `topics.txt` with words that mean "this call is about my work".

All of them are explained, with examples, in [EXAMPLES.md](EXAMPLES.md).

### 4. Run the readiness check

On Home, press **Check again**. It says how many answers were loaded and names a mistake in a file. Changes apply to the next call.

Developers can also [test which card a sentence finds](PACK-FORMAT.md#check-your-pack), and [let the AI draft cards from an FAQ](PACK-FORMAT.md#build-answers-from-your-notes).

## Build from source (developers only)

Node is needed only to build and run the code, never to use the downloaded app. You need macOS 14.2 or newer (or Windows, see [Development](DEVELOPMENT.md#building-the-app-dmg-and-windows-installer)), Node 24 or newer (the installer does not install it), git and pnpm 11 (comes with corepack; run pnpm from `app/` so it uses the pinned version). `ffmpeg` is only for terminal runs and file replay: the app records the microphone itself.

```bash
brew install node@24 && brew link --overwrite node@24   # skip if you already have Node 24
git clone https://github.com/koren850/wingman.git
cd wingman
./install.sh --check                       # only reports what is present; changes nothing
./install.sh                               # checks the Mac, installs, builds Wingman.app
```

The installer never uses sudo. It asks before it copies the app to `/Applications`, adds the `wingman` command in `~/.local/bin` or runs `brew install ffmpeg` (only needed for terminal runs). It is safe to run again. `./install.sh --dry-run` shows every step; `--uninstall` removes it. Put `~/.local/bin` on your PATH (`export PATH="$HOME/.local/bin:$PATH"` in `~/.zshrc`). A `MISSING` line from `--check` tells you what to install; see [Troubleshooting](TROUBLESHOOTING.md#node-is-too-old-building-from-source) if Node is too old. An app you build yourself is not quarantined by macOS, so it normally opens without **Open Anyway**. That step is only for the downloaded app.

A Mac with no developer tools: install them first (each step is skipped if you already have it):

```bash
xcode-select --install                                  # git; finish the dialog that opens
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"   # Homebrew, from brew.sh
eval "$(/opt/homebrew/bin/brew shellenv)"               # Apple silicon: brew on PATH for this shell
brew install node@24 && brew link --overwrite node@24   # Node 24 (or: nvm install 24)
corepack enable                                         # gives you pnpm; ./install.sh also does this
brew install ffmpeg                                     # developer file replay and terminal runs (the app does not need it)
brew install poppler                                    # optional: read PDF files as context
```

Next: [Examples](EXAMPLES.md) · [User guide](USER-GUIDE.md) · [Pack format](PACK-FORMAT.md)
