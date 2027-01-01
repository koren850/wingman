# Troubleshooting

Find your problem, then follow the steps. If you are not sure what is wrong, open Home and press **Check again** (the readiness check). It tests the microphone, the system audio, the keys, the speech service and the AI, and says what to fix.

- **Install and start:** [macOS will not open the app](#macos-will-not-open-the-app) · [Windows protected your PC](#windows-shows-windows-protected-your-pc) · [I do not see Wingman on Windows](#windows-i-do-not-see-wingman) · [After an update](#an-update-failed-or-the-new-version-does-not-start) · [Settings file problem](#settings-says-the-settings-file-has-a-problem)
- **Keys and cost:** [A key is not accepted](#a-key-is-not-accepted) · [AI paused](#a-bar-says-ai-paused) · [The AI is slow](#the-ai-is-slow)
- **Sound:** [Other side, Mac](#no-sound-from-the-other-side-on-a-mac) · [Other side, Windows](#no-sound-from-the-other-side-on-windows) · [Microphone](#the-microphone-is-quiet-or-silent) · [After an update](#after-an-update-the-other-side-or-your-voice-is-not-heard-mac) · [Phone on speaker](#a-phone-call-on-speaker) · [Part of the call is missing](#transcription-stopped-or-a-part-of-the-call-is-missing)
- **Answers:** [The answer window does not open](#the-answer-window-does-not-open) · [A price shows as "let me check"](#a-price-or-date-from-your-notes-shows-as-let-me-check) · [Ask says that the call has nothing about it](#ask-wingman-says-nothing-about-that-in-the-call-so-far) · [Hide all cannot confirm](#hide-all-says-cannot-confirm) · [Language](#hebrew-or-english-is-not-recognised)
- **Built from source:** [Developer problems](#built-from-source)
- [Report a bug](#reporting-a-bug)

On Windows, press Ctrl+Alt+Shift where this page says Ctrl+Opt.

## macOS will not open the app

Signs: "Wingman Not Opened. Apple could not verify Wingman is free of malware", or "Wingman is damaged and can't be opened".

The app is not signed by a known Apple developer, so macOS blocks the first start of a copy that you downloaded with a browser. The [one-line install](GETTING-STARTED.md#on-a-mac-macos-142-or-newer-apple-silicon) avoids this. Or do this once:

1. Double-click Wingman in Applications. Press **Done** in the warning.
2. Open **System Settings, Privacy & Security**, scroll to **Security** and press **Open Anyway** next to "Wingman was blocked". Enter your password or use Touch ID, then press **Open Anyway** again.
3. If **Open Anyway** is not there, or "damaged" is shown, run this in Terminal and open the app again:

```bash
xattr -dr com.apple.quarantine /Applications/Wingman.app
```

Right-click, **Open** does not work on macOS 15 and newer. The Open Anyway button shows for about an hour after the block; double-click the app again if it is gone. Permissions are asked again after each new build, because an unsigned build has a new identity each time.

## Windows shows "Windows protected your PC"

This is SmartScreen. The installer is not signed yet. Press **More info**, then **Run anyway**. If your company blocks unsigned installers, ask your administrator or use [build from source](DEVELOPMENT.md#building-the-app-dmg-and-windows-installer). If an antivirus program removes the file, restore it and add an exception.

## Windows: I do not see Wingman

Wingman lives in the notification area at the bottom right. Press the small arrow to show hidden icons, or start **Wingman** from the Start menu again: a second start opens the window of the running app. To remove the app: Settings, Apps, Wingman. Your calls stay in `%APPDATA%\Wingman` until you delete that folder.

## No sound from the other side on Windows

The app records the sound that the computer plays (loopback). It needs no permission, but it needs the call to play on this computer. If it stays silent, run the Readiness check (Home, **Check again**) and close other programs that take the audio device for themselves. Windows audio capture has been tested with fakes only, so please open an issue and say what you see.

## A key is not accepted

The first window checks each key with one small request:

- **"did not accept this key"**: you copied part of it, or it was switched off. Press **Get a new key** and paste the whole key.
- **"The key is right, but the account has no credit"**: add credit in the provider's billing page (Anthropic: platform.claude.com, Billing; Deepgram: the console) and press **Check again**. You can still run a practice call.
- **"Could not reach ..."**: check your internet, a proxy or a firewall, and press **Try again**.
- **Too many tries**: wait a minute. Keys are checked at most 12 times a minute.

Keys are stored in the macOS Keychain, or encrypted for your Windows account. If the store fails, the window says so. Developers: `pnpm keys status` shows where each key comes from and its last 4 characters, never the whole key.

On Windows, the keys live in the `secrets` folder inside the data folder. (Developers: if you set `WINGMAN_DATA_DIR`, that folder moves too. Set the variable the same way every time, or save the keys again.)

## Hebrew or English is not recognised

- The standard setting, **Hebrew and English mixed**, hears both. Under **Settings, Basics, Language the call is heard in**, you can choose **Hebrew only** or **English only**. One language can be steadier on short sentences, but it misses the other one.
- Speech to text is weaker on Hebrew than on English (about 77 to 83 percent of words right, against about 92 percent, in our synthetic tests), and numbers and dates in Hebrew are sometimes written in an odd way ("60 1000"). Check numbers before you say them.
- Other languages are not supported. Wingman shows a notice and suggests no lines to say while the call is in one. Other cards may still appear.
- A microphone that is far away or a Bluetooth headset makes it worse. Use the built-in microphone or wired headphones.

## No sound from the other side on a Mac

Signs: a red bar that says the other side is not heard (no sound data arrives at all); an amber bar that names System Audio Recording (Mac: no sound has come from the computer since the call began); or a calm line "Hearing only you" (sound was heard earlier).

1. (Mac) Is the other side's audio playing on this Mac? Wingman captures what the Mac plays. If the call plays on another device, there is nothing to hear.
2. Check System Audio Recording permission (next section).
3. Run the readiness check on Home. It tests the system audio.
4. If you only wanted to test alone, the calm line is fine. Ask Wingman anything with Ctrl+Opt+A (Ctrl+Alt+Shift+A on Windows).

## After an update, the other side or your voice is not heard (Mac)

The app is not signed by a known developer, so macOS may ask for the microphone and system audio again after an update. Home shows **Wingman was updated: check the sound again**. Press **Check sound**, allow both and say a few words. It is free and takes about 10 seconds. If it does not pass, follow the two permission sections below.

## An update failed, or the new version does not start

- **The update did not work.** Your old version is still there and works. The message on Home says why. "The download did not finish" means the internet connection. "Not enough free space" means that the disk is almost full: free about 500 MB. If it names a setting, the new version cannot read your settings file: open **Settings** and fix or reset that setting, then try again.
- **"The Mac did not let Wingman replace itself."** Open System Settings, Privacy & Security, App Management, turn on Wingman and press **Try again**. If Wingman is not in that list, download the new version from the [releases page](https://github.com/koren850/wingman/releases) and drag it onto Applications.
- **Mac: the new version does not start.** Wait about a minute. Wingman puts the old version back by itself and opens it.
- **It did not come back, or you use Windows.** Download the older version from the [releases page](https://github.com/koren850/wingman/releases) and install it over the new one. Your calls and settings stay.

More: [Update and uninstall](USER-GUIDE.md#update-and-uninstall).

## Transcription stopped, or a part of the call is missing

Signs: a red bar says that transcription has no connection, was disconnected or was refused, and later an amber bar says which minutes were not heard.

- No connection: check your internet. Wingman keeps trying by itself.
- Refused: check the Deepgram key and credit in **Settings, Keys**.
- What was not heard is marked in the transcript and the summary. The lost audio is **not** transcribed later: ask the other side to repeat what matters.

## A phone call on speaker

Signs: the call is on your phone, and Wingman says it hears only you, or it shows no cards for what the other person says. The Mac or PC cannot capture a phone, so both voices arrive on the microphone. There is a phone mode for this: write `Phone call on speaker` on a line of its own in the meeting's text, then start the call from that meeting. See [A phone call on speaker](USER-GUIDE.md#a-phone-call-on-speaker).

## System Audio Recording permission

macOS has **no live status** for this permission, so Wingman cannot tell you if it is on.

1. Open **System Settings, Privacy & Security, Screen & System Audio Recording**.
2. Scroll to **System Audio Recording Only** and switch Wingman on. If you run from a terminal, switch the terminal app on instead. If Wingman is not in the list, macOS has not been asked yet. Start a real call once and press **Allow** when macOS asks. Wingman is in the list after that.
3. **Quit and reopen Wingman.** macOS only applies the permission to a new start.
4. Run the Readiness check again.

Terminal tip: use Terminal.app. If you use iTerm, Warp or an editor terminal, add that app by hand with the plus button.

To start over, remove Wingman from the list with the minus button and add it again.

## Microphone permission

1. Open **System Settings, Privacy & Security, Microphone**.
2. Switch Wingman on (or your terminal app, if you run from a terminal).
3. Quit and reopen Wingman.

Still stuck? Reset the answer and let macOS ask again:

```bash
tccutil reset Microphone com.wingman.app
```

Then open Wingman and allow the question.

## The microphone is quiet or silent

Signs: a red bar that says the microphone is not picking up, ten seconds after listening starts, or the wrong mic is picked.

1. Open **Settings, Basics, Microphone** and choose the right one.
2. If the right microphone is not in the list, plug it in and open the list again. A microphone that another program holds (a video call app in exclusive mode) shows a bar that says so.
   - If the bar says Wingman is not allowed to use the microphone: on macOS open System Settings, Privacy & Security, Microphone and switch Wingman on; on Windows open Settings, Privacy & security, Microphone and switch on "Let desktop apps access your microphone". Then start the call again.
3. Avoid AirPods and other Bluetooth headsets. They drop to phone quality when the mic is in use. Wingman warns you. Use the built-in mic or wired headphones.
4. If the microphone you chose is not connected, Wingman uses the standard one and shows an amber bar. Connect it, or choose another one in Settings.
5. If the device disappears during a call (headphones switched off), Wingman tries again by itself, then uses the standard microphone. A red or amber bar shows while it recovers.

## The AI is slow

Signs: an amber bar "AI slow", cards arrive late, more "Buy time" lines (the bar may be in Hebrew).

Wingman copes by itself. While the AI is slow, an answer that comes too late is not shown. If the AI stops answering, you get only Prepared cards. It goes back to normal after a minute of calm. The call never stops because of this.

What you can do:

1. Check your internet. Run the Readiness check and read the model line.
2. Check the Anthropic status page and your account limits.
3. For a call that must stay calm, use **Start without AI** (Home, **More ways to start**).

## The disk is nearly full

Signs: an amber bar under 500 MB free, a red bar under 100 MB.

A call that cannot write loses its transcript and summary, and a notification tells you. Free some space now.

- Delete calls you do not need: open the call and press **Delete call**. (From source: `pnpm purge --older-than 30` in `app/`.)
- Your calls are in `~/Library/Application Support/Wingman/calls/` on a Mac and `%APPDATA%\Wingman\calls\` on Windows.
- Cards still reach the answer window over a second channel while the disk is full.

## The Mac went to sleep during a call

When you close the lid or the Mac sleeps, audio and the speech connection die. After wake Wingman:

- shows an amber bar "the computer slept for N seconds, part of the call was not heard";
- restarts both audio sources and reopens the speech connection;
- starts the silence timer again, so sleep does not count as "nobody spoke".

If you missed something, ask the other side to repeat it. Wingman keeps the computer awake during a call, but closing the lid still puts it to sleep.

## A price or date from your notes shows as "let me check"

Wingman shows a price only when your own notes clearly give it for the same thing. If it is not sure, you get a safe line. Check these:

1. **Is the file marked Theirs?** Emails (`.eml`), invites, calendar events and web pages are. Wingman reads them but never gives you their prices, dates or promises as your own words. If a file is really yours, untick **Theirs** next to it in the meeting.
2. **Are the notes written so that Wingman can match them?** One price per line, with its subject and its currency, in figures, and a heading "Client: Name" for each client. Tables and CSV lists are often not matched. See [Write notes so that prices are found](USER-GUIDE.md#write-notes-so-that-prices-are-found).
3. **Do two clients have a price for the same thing?** If nobody said which client is meant, no price shows.

A meeting marked **changed: prepare again** was edited after **Prepare**. Press **Prepare** again, or what was read before is not used.

## Ask Wingman says "Nothing about that in the call so far"

The answer shows only after it is finished and checked. If it holds a number, a date or a time that was not said in the call and is not in your notes, you get this line instead. Sometimes a right answer is held back too, for example "2:30 PM" when the call said 14:30. Ask again in other words, or look at the transcript on Home (**Show conversation**).

## Settings says the settings file has a problem

A wrong line in `settings.yaml` stops calls from starting. Open **Settings**: it names the problem. Fix the file (**Show the file in its folder**), or press **Back up and use defaults**. That renames your file to a `.bak` copy next to it and starts with the defaults. Nothing is deleted.

## Hide all says "Cannot confirm"

Wingman could not check that the answer window is closed. Stop sharing your screen first. Then press **Try to hide again**, or stop the call to close the window.

## "A call is still running" after I opened Wingman again

Wingman was closed by the system or crashed during a call. The call goes on without it: the other side is still heard and everything is saved, but your microphone is usually not heard any more, and on Windows the other side is not heard either. It stops by itself after 5 minutes without speech.

From the new window you can only stop the call. Press **Stop call**, wait until it is saved, and start a new one. Until then **Hide all** cannot confirm that the answer window is hidden: stop sharing your screen first.

## The answer window does not open

With one screen, the answer window refuses to open, so it cannot end up in a screen share. Connect a second screen. If you must use one screen, press **Allow the answer window on this screen** in **Settings, Basics, Screens**, and never share that whole screen: share one window. In a practice call the answer window also opens with one screen.

## A bar says "AI paused"

Wingman could not use the AI. The bar says why: a spend cap was reached, the AI does not answer, or there is no internet. Prepared cards and sums still work. The bar goes away by itself when the AI works again.

To change a cap: **Settings, AI and cost, Spend cap per call** (2 USD), or **Settings, Advanced, AI spending limit per hour** (0.40 USD). Developers: the reason is in the call's `events.jsonl`, rows `llm.error` and `ai.paused`.

## A context file or web address is refused

Wingman reads pasted text, `.txt`, `.md`, `.docx`, `.eml`, `.pdf` and `.ics` files, https web addresses, a calendar link and your next calendar event. The full list and its limits are in the [User guide](USER-GUIDE.md#meeting-context-what-you-can-add). A `.docx` works on Mac and Windows. A `.pdf` needs `pdftotext` (`brew install poppler` on a Mac); Windows has no such tool, so save the PDF as .txt or paste its text. Web addresses inside your network and plain http are refused. If a file will not read, paste its text instead.

## Built from source

For developers. `./install.sh --check` shows what is present and what is missing, and changes nothing.

### The Electron download failed (building from source)

The install stops with "could not download the Electron runtime". The cause is almost always the network or a proxy.

```bash
cd app
node node_modules/electron/install.js
pnpm run make-app
```

Or run `./install.sh` again. It is safe to repeat.

### The app says the folder moved (built from source)

A Wingman.app built by `install.sh` remembers the folder it was built from. If you moved or renamed the folder, it shows a dialog.

1. Open Terminal in the new folder.
2. Run `./install.sh`.

That rebuilds the app and fixes the `wingman` command link. Your calls and settings are not touched.

### Node is too old (building from source)

The downloaded app needs no Node. `./install.sh` or `pnpm install` stops with "Node ... is too old". Wingman needs Node 24 or newer.

```bash
brew install node@24       # then: brew link --overwrite node@24
# or
nvm install 24 && nvm use 24
```

Check with `node -v`. The installer never installs Node for you. Only a build from source needs Node; the downloaded app does not.

### "wingman: command not found"

The `wingman` command is a developer feature (a checkout on a Mac). It is not in the downloaded app and not on Windows. The command is a link in `~/.local/bin`. That folder must be on your PATH. Add this line to `~/.zshrc`, then open a new Terminal:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

No link yet? Run `./install.sh` and say yes to the `wingman` command question. Without the link you can run `app/scripts/wingman-cli.sh`.

### Check that the engine works

If you are not sure whether the problem is your setup or the code, run the offline demo. It needs no keys, no microphone and no network:

```bash
cd app
pnpm demo
```

Run `pnpm` from inside `app/`, so corepack uses the pinned pnpm version. A global pnpm of another version prints a notice; it is harmless.

It takes 1 to 2 minutes, prints cards and a call summary, then `Demo done`. If it does, the engine is fine. Then check audio permission, keys (`pnpm keys status`) and the Readiness check (`pnpm run doctor --offline` for the free part; without keys it ends NOT READY, because missing keys count as errors). If `pnpm demo` fails, open an issue with the last lines of its output.

### A call started from the command line does not begin

By default the app first asks you in a window (`privacy.askBeforeCliStart`). Without your click, `wingman start` is refused (exit code 4). Click the window, or turn the setting off in **Settings, Advanced**. Practice calls never ask.

### The wrong microphone in a terminal run

A run from a terminal uses ffmpeg. List the devices with `ffmpeg -f avfoundation -list_devices true -i ""` and set `audio.mic.device` (for example `":1"`).

## Reporting a bug

Open an issue on the [issues page](https://github.com/koren850/wingman/issues/new/choose).

**Downloaded app:** there is no report button in the app yet. Say which version and system you use, what you did and what you saw. The menu-bar menu has **Show log**: read it before you attach any of it, because it can name a client.

**Built from source:** run `pnpm diagnose` in `app/` (or `wingman diagnose`) after the call that went wrong. Use `wingman diagnose <call id>` for an older call. It writes one JSON file and prints where it is.

The file has: the Wingman, Node, Electron and macOS versions, the settings that differ from the defaults, the health, ladder, latency and error events of the call, audio device names, model and prompt ids, and counts. It has no transcript text and no card text (only their lengths). Emails, phone numbers, key-like strings and your home folder name are removed.

Read the file before you share it. Attach it to the issue. Do not paste transcripts, keys or client data.

## Still stuck

- Look at the menu-bar app log: menu bar icon, **Show log**.
- Look at `events.jsonl` in the call folder. Errors are one line each.
- Open an issue (see [Reporting a bug](#reporting-a-bug)). Describe what you did and what you saw. **Do not paste transcripts, keys or client data.** See [SECURITY.md](../SECURITY.md) for anything security-related.

Next: [User guide](USER-GUIDE.md) · [Development](DEVELOPMENT.md) · [Privacy and security](PRIVACY-AND-SECURITY.md)
