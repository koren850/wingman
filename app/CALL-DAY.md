# Live call checklist

A checklist for a real call. First time? Do [Getting started](../docs/GETTING-STARTED.md) first. The keys are for a Mac (Ctrl+Opt). On Windows press Ctrl+Alt+Shift and the same letter.

## The day before

- [ ] Add your notes: Home, **Add meeting context…**, then **Prepare**. Read what Wingman understood and fix it.
- [ ] Look at the files: is **Theirs** ticked for the ones the other side wrote, and only for those?
- [ ] Are your prices easy to find? One per line, with subject and currency, under "Client: Name" ([how](../docs/USER-GUIDE.md#write-notes-so-that-prices-are-found)).
- [ ] Do a practice call, so that you know the cards and the keys.

## 10 minutes before

- [ ] Home, **Run readiness check**. Fix what it names. After an update on a Mac, press **Check sound** first.
- [ ] The second screen is connected. Never share the screen that shows the answer window. Sharing one window is safest.
- [ ] The right microphone is chosen (**Settings, Basics**). Use the built-in one or wired headphones. AirPods and other Bluetooth headsets make the sound worse.
- [ ] Do Not Disturb is on.
- [ ] There is credit in your Deepgram and Anthropic accounts, and a spend limit.
- [ ] If the meeting says **changed: prepare again**, press **Prepare** again.
- [ ] For a careful first call, use **Quick call without AI** (Home, **More ways to start**): prepared cards only.

## At the start

- [ ] Tell the other people that you use a live assistant that transcribes the call, and follow the recording laws that apply to you.
- [ ] Press **Start** on the meeting, or **Start a call**. Listening starts at once. To be asked first, turn on **Settings, Privacy, Ask me before listening starts**.

## During the call

- Cards are hints. Read them, say them in your own words, and check a price, a date or a promise in your notes first.
- **Before you share your screen:** Ctrl+Opt+B, or **Hide all**. Wait for **Meeting content is hidden**. If it cannot confirm, do not share; press **Try to hide again** or **Stop call**.
- **Ask Wingman:** Ctrl+Opt+A, then say your question within 10 seconds. The others hear you too, unless you mute yourself in the call app.
- **Lost the thread?** Ctrl+Opt+U shows where the call is. Ctrl+Opt+R shows the last 30 seconds as text.
- **Too much on the screen?** Ctrl+Opt+C clears it, Ctrl+Opt+P pauses it, and **Quiet mode** on Home hides the cards and keeps them for later.
- **A red bar** means that something is not heard. Wingman tries again by itself, so wait a few seconds. What was missed is not transcribed later: ask them to repeat it.
- **"Hearing only you"** is normal when you test alone.
- **Three wrong or late cards in a row?** Turn on **Quiet mode** and go on without Wingman. Nothing is lost: the call is still saved.

## After the call

- [ ] **Stop call**. To throw the call away, choose **Stop and delete this call** in the menu-bar menu.
- [ ] Read the summary (**Calls**) and check the email draft before you send it. Fill the gaps such as `[fill in: price]`.
- [ ] Rate the cards while you remember them. It takes about two minutes and teaches Wingman what helps you.
- [ ] Delete calls that you do not need: open the call, **Delete call**.

Something wrong? [Troubleshooting](../docs/TROUBLESHOOTING.md).

## From a terminal (developers)

`pnpm run doctor` is the readiness check, `pnpm call` starts a call (`q` for quiet, `a` to ask, Ctrl+C to stop), `pnpm tag` rates the cards and `pnpm purge <id>` deletes a call. All options: [app/README.md](README.md#commands).

A first run without a real call:

1. `pnpm run doctor`
2. `pnpm synth` (builds the synthetic audio), then `pnpm start --file data/synthetic/call1.wav --no-ai`
3. `pnpm gate data/gold/synthetic.wav`, then your own recordings
4. `pnpm call` with any call audio playing
5. `pnpm tag`
