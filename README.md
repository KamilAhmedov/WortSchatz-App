<div align="center">

<img src="public/logo.svg" width="88" alt="WortSchatz logo" />

# WortSchatz

**A German vocabulary trainer for Windows that works without the internet.**

[Türkçe](README.tr.md) · [Azərbaycanca](README.az.md) · [Deutsch](README.de.md) · **English**

[![Download](https://img.shields.io/github/v/release/KamilAhmedov/WortSchatz-App?label=download&color=2383e2)](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-555)
![License: MIT](https://img.shields.io/badge/license-MIT-555)

</div>

<br />

<img src="docs/screenshots/en/today.png" alt="WortSchatz: the Today screen" />

I'm learning German, and I wanted one place for all my words: add a word, review it at the right time, practise it a few different ways, and see how I'm doing. No account, no subscription, no "please log in again". WortSchatz is that app. Your words live in a file on your own computer, and the internet is only used if you turn on the optional AI features or sync.

> [!WARNING]
> **Windows may warn you the first time you run the installer.**
>
> You may see a blue window saying *"Windows protected your PC"*. This happens because the app isn't signed with a paid code-signing certificate, and Windows SmartScreen hasn't seen many downloads of it yet. It is not a sign of a virus: the full source code is right here, and the installer is built from it.
>
> To continue: click **More info**, then **Run anyway**.
>
> Your browser may also say the file is "not commonly downloaded". Choose **Keep**. Installing doesn't need administrator rights, and you can check the file against the SHA-256 checksum listed with each release.

## What it does

**Reviews at the right time.** Spaced repetition schedules each word for when you're about to forget it. Rate a card *Again*, *Hard*, *Good* or *Easy* and the next date adjusts. Undo works too.

**Practice that doesn't touch your schedule.** Classic mix (guess the article, then type the word), Time attack, Multiple choice and Matching. Each has its own high score.

**A word list that's easy to keep tidy.** The search finds words even with typos. You can filter by article, category or progress, tick several words at once to move them to another category, mark them learned or reset them, and open any word to see its full history.

**An assistant that knows your words.** Ask it to explain a word, fix a sentence or build a quiz from the words you get wrong. It can suggest changes and add new words, but nothing is saved until you press the button. It can also pick the words worth learning out of a German text you paste, correct your own text with a short reason for each mistake, and play a scene with you in German: at the doctor's, in a bakery, at a job interview.

**Short stories from your own vocabulary.** Read a story at your level made of words you're learning, with those words highlighted. Hover one to see its meaning.

**Statistics.** Streak, daily goal, a 30/90-day activity chart, a heatmap and what's coming up next.

<table>
  <tr>
    <td><img src="docs/screenshots/en/review.png" alt="Reviewing a card" /></td>
    <td><img src="docs/screenshots/en/words.png" alt="The word list" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/assistant.png" alt="The assistant suggesting a change" /></td>
    <td><img src="docs/screenshots/en/practice.png" alt="Multiple choice practice" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/stats.png" alt="Statistics" /></td>
    <td><img src="docs/screenshots/en/light.png" alt="Light theme" /></td>
  </tr>
</table>

**And the small things:**
- Dark and light theme.
- The interface in English, German, Turkish, Azerbaijani or Russian.
- Meanings in Turkish, Azerbaijani, English or Russian.
- A command palette (`Ctrl K`) and keyboard shortcuts everywhere.
- A short guided tour on first start that shows every part of the app in place. Replay it, or any chapter, from Settings.
- Reminders as Windows notifications: you choose the days, times, quiet hours and a streak guard.
- Import from Excel or CSV, and export to Excel, CSV or PDF.
- Automatic daily backups, checked before they are saved, with older weekly and monthly ones kept for up to a year. Restore any of them with one click.

## Download

1. Open the [latest release](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest).
2. Download **`WortSchatz-Setup-x.y.z.exe`** and run it. See the warning above if Windows stops it.
3. Choose your shortcuts and click **Install**. That's it.

Prefer not to install anything? **`WortSchatz-Portable-x.y.z.exe`** runs as-is, from any folder.

**Updating:** download the new setup and run it. It finds the installed version and keeps your words. If WortSchatz is still open, the setup closes it for you.

**Uninstalling:** use *Settings → Apps* in Windows, like any other app. Your words are kept unless you delete the folder yourself.

## Your data

Everything is stored in `Documents\WortSchatz`:

| File | What it is |
| --- | --- |
| `wortschatz.db` | your words and statistics (SQLite) |
| `Yedekler\` | automatic and manual backups |
| `ayarlar.json` | settings |
| `anahtarlar.dat` | AI keys, encrypted with your Windows account |
| `baglanti.dat` | connection to your web version, encrypted the same way (only if you use sync) |

*Settings → Data & files* shows the exact paths and opens them in Explorer.

## On your phone too (optional)

Review at your desk, go on with your phone, and find everything in the app again. For this the app can sync with the [web version of WortSchatz](https://github.com/KamilAhmedov/WortSchatz), which you set up for yourself for free. It is off by default. Without it the app needs no account and works offline as always.

1. Set up the [web version](https://github.com/KamilAhmedov/WortSchatz) and sign in to it.
2. Copy the **connection code** from its *Settings → Account*.
3. In the app, paste it under *Settings → Sync* and sign in with the same email and password.
4. Choose how to start: app to web, web to app, or merge. You see first how many words are on each side, and a backup is made before anything is written.

After that it runs by itself. Without internet, changes wait and are sent later. Words, reviews, statistics, records and the review frequency are synced. Stories, theme, language, reminders, the daily goal and AI keys stay on each device. Your password is never stored.

## AI features (optional)

The app works fully offline. If you want AI help, add your own free API key in *Settings → AI*:

- **Google Gemini** or **Groq**: fill in a word's meaning, example and grammar; the assistant; stories; translation practice.
- **ElevenLabs** (optional): natural German pronunciation. Without it, the app uses the German voice built into Windows.

Your keys are encrypted with your Windows account and sent only to the provider they belong to. When you're offline, AI buttons say so politely and everything else keeps working.

## Keyboard shortcuts

| | |
| --- | --- |
| `Ctrl K` | search and commands |
| `Ctrl N` | add a word |
| `Ctrl J` | assistant |
| `Ctrl 1` … `Ctrl 6` | Today, Review, Words, Practice, Story, Statistics |
| `Space` · `1`–`4` | flip the card · rate it (in Review) |
| `Ctrl Shift L` | switch theme |

## Building from source

You need [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) and the [Tauri prerequisites for Windows](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev      # run the app with live reload
npm run tauri build    # src-tauri/target/release/wortschatz.exe
```

`npm run dev` alone opens a browser preview with sample words, which is handy for working on the interface.

The project is built with [Tauri 2](https://tauri.app) (Rust) and [Svelte 5](https://svelte.dev). Data is stored in SQLite.

## License

[MIT](LICENSE): use it, change it, share it.
