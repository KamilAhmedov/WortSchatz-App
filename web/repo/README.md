<div align="center">

<img src="web/public/logo.svg" width="88" alt="WortSchatz logo" />

# WortSchatz

**A German vocabulary trainer for your phone and your browser, on your own server.**

[Türkçe](README.tr.md) · [Azərbaycanca](README.az.md) · [Deutsch](README.de.md) · **English**

![iPhone · Android · PC](https://img.shields.io/badge/iPhone%20%C2%B7%20Android%20%C2%B7%20PC-555)
![Supabase](https://img.shields.io/badge/Supabase-3ecf8e)
![license: MIT](https://img.shields.io/badge/license-MIT-555)

</div>

<br />

<img src="docs/screenshots/en/today.png" alt="WortSchatz: the Today screen" />

This is the web version of WortSchatz. You set it up once, for free, and then your words are with you on every phone and computer: add one at your desk, review it on the bus. It looks and works like the [desktop app for Windows](https://github.com/KamilAhmedov/WortSchatz-App), but it runs in the browser and keeps your words in a database that belongs to you.

There is no central server and no subscription. Nobody but you decides who gets an account.

> [!TIP]
> Only want it on one Windows computer, without any account? Then take the [desktop app](https://github.com/KamilAhmedov/WortSchatz-App). It needs no setup at all.

<table>
  <tr>
    <td><img src="docs/screenshots/en/phone-today.png" alt="Today on a phone" /></td>
    <td><img src="docs/screenshots/en/phone-review.png" alt="Reviewing a card on a phone" /></td>
    <td><img src="docs/screenshots/en/phone-words.png" alt="A word on a phone" /></td>
  </tr>
</table>

## What it does

**Reviews at the right time.** Spaced repetition schedules each word for when you're about to forget it. Rate a card *Again*, *Hard*, *Good* or *Easy* and the next date adjusts. Undo works too.

**Practice that doesn't touch your schedule.** Classic mix (guess the article, then type the word), Time attack, Multiple choice and Matching. Each has its own high score.

**A word list that's easy to keep tidy.** The search finds words even with typos. You can filter by article, category or progress, tick several words at once to move them to another category, mark them learned or reset them, and open any word to see its full history.

**An assistant that knows your words.** Ask it to explain a word, fix a sentence or build a quiz from the words you get wrong. It can suggest changes and add new words, but nothing is saved until you press the button. It can also pick the words worth learning out of a German text you paste, correct your own text with a short reason for each mistake, and play a scene with you in German: at the doctor's, in a bakery, at a job interview.

**Short stories from your own vocabulary.** Read a story at your level made of words you're learning, with those words highlighted. Hover or tap one to see its meaning.

**Statistics.** Streak, daily goal, a 30/90-day activity chart, a heatmap and what's coming up next.

**And the small things:**
- Feels like an app on the phone: add it to the home screen and it opens full screen.
- Works without internet. What you do offline is sent as soon as you are back online.
- Keeps several devices in step, even if you used two of them offline at the same time.
- A restore point every day, kept for a week. One tap brings it back.
- Dark and light theme.
- The interface in English, German, Turkish, Azerbaijani or Russian, meanings in Turkish, Azerbaijani, English or Russian.
- Import from Excel or CSV, and export to Excel, CSV or PDF.

<table>
  <tr>
    <td><img src="docs/screenshots/en/words.png" alt="The word list" /></td>
    <td><img src="docs/screenshots/en/light.png" alt="Statistics, light theme" /></td>
  </tr>
</table>

## Setting it up

You need about 15 minutes and no programming. You will use two free services: **Supabase** keeps your words, **Vercel** shows the page.

### 1. Create the database

1. Sign up at [supabase.com](https://supabase.com) and click **New project**.
2. Pick any name, let it generate a password (keep it somewhere safe) and choose the region closest to you.
3. Wait a minute until the project is ready.

### 2. Paste one file

1. Open [`supabase/setup.sql`](supabase/setup.sql) and copy all of it with the **copy** icon at the top right of the file.
2. In Supabase, open **SQL Editor**, paste it and press **Run**.

The last line of the result says that WortSchatz is ready. That was the whole database part.

### 3. Create your account

1. In Supabase, open **Authentication → Users → Add user → Create new user**.
2. Enter your e-mail and a good password, and leave **Auto Confirm User** switched on.
3. Open **Authentication → Sign In / Providers** and switch **Allow new users to sign up** off. From now on only people you add yourself can get in.

### 4. Copy two values

1. Click **Connect** at the top of Supabase and copy the **Project URL** (`https://….supabase.co`).
2. Open **Project Settings → API Keys** and copy the **publishable** key (`sb_publishable_…`). Older projects have an **anon** key instead; that works too.

> [!CAUTION]
> Never use the **secret** or **service_role** key. It opens all data to everybody. WortSchatz refuses to build with it.

### 5. Put it online

1. Click **Fork** at the top of this page to get your own copy.
2. Sign up at [vercel.com](https://vercel.com) with your GitHub account, click **Add New → Project** and import your copy.
3. Under **Environment Variables**, add these two:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | the Project URL |
   | `VITE_SUPABASE_ANON_KEY` | the publishable key |

4. Click **Deploy**. After a minute you get your address. Open it and sign in.

### 6. Add it to your phone

Open your address on the phone and sign in. On an iPhone, tap **Share → Add to Home Screen** in Safari. On Android, use **Add to Home screen** in the browser menu, or the button under *Settings → Account*.

## Updating

- On your copy at GitHub, click **Sync fork → Update branch**. Vercel builds the new version by itself.
- If the app then says that the database needs an update, paste `supabase/setup.sql` into the SQL Editor again and run it. Your words stay where they are.

**Coming from version 1?** The same two steps are all you need. Your words, statistics and records are kept, and a copy of them is made first.

## Together with the desktop app

*Settings → Account* shows a **connection code**. Paste it in the [desktop app](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) under *Settings → Sync* and sign in with the same email and password. From then on words and reviews go both ways. This needs desktop version 1.1.1 or later. The code contains no password.

## More people

Add an account for each person as in step 3 and send them your address. Everybody sees only their own words. The database itself makes sure of that, not just the page.

To change a password or remove somebody, open **Authentication → Users** in Supabase. If a phone gets lost, *Settings → Account → Sign out other devices* locks it out.

## AI features (optional)

Everything except the AI features works without a key. If you want AI help, add your own free key in *Settings → AI*:

- **[Google Gemini](https://aistudio.google.com/app/apikey)** or **[Groq](https://console.groq.com/keys)**: fill in a word's meaning, example and grammar; the assistant; stories; translation practice.
- **[ElevenLabs](https://elevenlabs.io/app/settings/api-keys)** (optional): natural German pronunciation. Without it, the app uses the German voice of your device.

Keys stay in that browser and are sent only to the service they belong to. They are never stored in your account. Don't enter one on a shared device.

## If something doesn't work

| What you see | What to do |
| --- | --- |
| "Setup isn't finished" | One of the two values from step 4 is missing or wrong. Correct it in Vercel under **Settings → Environment Variables**, then **Deployments → ⋯ → Redeploy**. |
| "The database needs an update" | Run `supabase/setup.sql` again (step 2). |
| E-mail or password is wrong | Does the user exist under **Authentication → Users**? |
| It worked before, now it can't reach the server | Supabase pauses free projects that nobody used for a while. Open the project there and restore it. |

## Running it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Without a `.env` file this starts with sample words and a database that exists only in memory, so you can look around first. To use your own database, copy `.env.example` to `.env` and fill in the two values.

`npm run build` puts the finished page into `dist/`. Any host for static files can serve it.

Built with [Svelte 5](https://svelte.dev), [Vite](https://vite.dev) and [Supabase](https://supabase.com).

## License

[MIT](LICENSE): use it, change it, share it.
