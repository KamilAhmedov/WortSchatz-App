<div align="center">

<img src="web/public/logo.svg" width="88" alt="WortSchatz-Logo" />

# WortSchatz

**Ein Vokabeltrainer für Deutsch auf Handy und im Browser, auf deinem eigenen Server.**

[Türkçe](README.tr.md) · [Azərbaycanca](README.az.md) · **Deutsch** · [English](README.md)

![iPhone · Android · PC](https://img.shields.io/badge/iPhone%20%C2%B7%20Android%20%C2%B7%20PC-555)
![Supabase](https://img.shields.io/badge/Supabase-3ecf8e)
![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-555)

</div>

<br />

<img src="docs/screenshots/de/today.png" alt="WortSchatz: die Heute-Ansicht" />

Das ist die Webversion von WortSchatz. Du richtest sie einmal kostenlos ein, danach hast du deine Wörter auf jedem Handy und Computer dabei: am Schreibtisch eintragen, im Bus wiederholen. Sie sieht aus wie die [Windows-App](https://github.com/KamilAhmedov/WortSchatz-App) und funktioniert genauso, läuft aber im Browser und speichert deine Wörter in einer Datenbank, die dir gehört.

Es gibt keinen zentralen Server und kein Abo. Wer ein Konto bekommt, entscheidest nur du.

> [!TIP]
> Du willst nur einen einzigen Windows-Rechner benutzen, ganz ohne Konto? Dann nimm die [Desktop-App](https://github.com/KamilAhmedov/WortSchatz-App). Dort musst du nichts einrichten.

<table>
  <tr>
    <td><img src="docs/screenshots/de/phone-today.png" alt="Heute auf dem Handy" /></td>
    <td><img src="docs/screenshots/de/phone-review.png" alt="Eine Karte auf dem Handy wiederholen" /></td>
    <td><img src="docs/screenshots/de/phone-words.png" alt="Ein Wort auf dem Handy" /></td>
  </tr>
</table>

## Was die App kann

**Wiederholen zur richtigen Zeit.** Verteilte Wiederholung (Spaced Repetition) legt jedes Wort genau dann vor, wenn du es gerade vergessen würdest. Du bewertest die Karte mit *Nochmal*, *Schwer*, *Gewusst* oder *Leicht*, und das nächste Datum passt sich an. Rückgängig machen geht auch.

**Üben, ohne den Plan durcheinanderzubringen.** Es gibt vier Modi:
- Klassischer Mix: erst den Artikel raten, dann das Wort tippen.
- Gegen die Zeit.
- Multiple Choice.
- Zuordnen.

Jeder Modus hat seinen eigenen Rekord.

**Eine Wortliste, die leicht in Ordnung bleibt.** Die Suche findet Wörter auch mit Tippfehlern. Du kannst nach Artikel, Kategorie oder Fortschritt filtern. Mehrere Wörter auf einmal kannst du verschieben, als gelernt markieren oder zurücksetzen. Ein Klick auf ein Wort zeigt seinen ganzen Verlauf.

**Ein Assistent, der deine Wörter kennt.** Lass dir ein Wort erklären, einen Satz korrigieren oder ein Quiz aus den Wörtern bauen, bei denen du oft danebenliegst. Er kann Änderungen vorschlagen und neue Wörter anlegen. Gespeichert wird aber erst, wenn du auf den Knopf drückst. Er sucht dir auch die lernenswerten Wörter aus einem deutschen Text heraus, korrigiert deinen eigenen Text mit einer kurzen Begründung zu jedem Fehler und spielt mit dir Szenen auf Deutsch durch: beim Arzt, in der Bäckerei, im Vorstellungsgespräch.

**Kurze Geschichten aus deinem Wortschatz.** Du liest eine Geschichte auf deinem Niveau, gebaut aus Wörtern, die du gerade lernst. Diese Wörter sind markiert, und mit der Maus oder per Fingertipp siehst du die Bedeutung.

**Statistik.** Lernserie, Tagesziel, ein Aktivitätsdiagramm über 30 oder 90 Tage, eine Heatmap und was als Nächstes ansteht.

**Und die Kleinigkeiten:**
- Fühlt sich auf dem Handy wie eine App an: auf den Startbildschirm legen, und sie öffnet sich im Vollbild.
- Funktioniert ohne Internet. Was du offline machst, wird gesendet, sobald du wieder online bist.
- Hält mehrere Geräte auf demselben Stand, auch wenn du zwei davon gleichzeitig offline benutzt hast.
- Jeden Tag ein Wiederherstellungspunkt, der eine Woche bleibt. Ein Fingertipp holt ihn zurück.
- Dunkles und helles Design.
- Oberfläche auf Deutsch, Englisch, Türkisch, Aserbaidschanisch oder Russisch, Bedeutungen auf Türkisch, Aserbaidschanisch, Englisch oder Russisch.
- Import aus Excel oder CSV, Export nach Excel, CSV oder PDF.

<table>
  <tr>
    <td><img src="docs/screenshots/de/words.png" alt="Die Wortliste" /></td>
    <td><img src="docs/screenshots/de/light.png" alt="Statistik, helles Design" /></td>
  </tr>
</table>

## Einrichten

Das dauert etwa 15 Minuten, programmieren musst du nicht. Du benutzt zwei kostenlose Dienste: **Supabase** speichert deine Wörter, **Vercel** zeigt die Seite an.

### 1. Datenbank anlegen

1. Registriere dich bei [supabase.com](https://supabase.com) und klicke auf **New project**.
2. Gib einen Namen ein, lass ein Passwort erzeugen (gut aufbewahren) und wähle die Region in deiner Nähe.
3. Warte eine Minute, bis das Projekt bereit ist.

### 2. Eine Datei einfügen

1. Öffne [`supabase/setup.sql`](supabase/setup.sql) und kopiere alles mit dem **Kopieren**-Symbol oben rechts.
2. Öffne in Supabase den **SQL Editor**, füge es ein und klicke auf **Run**.

Im Ergebnis steht, dass WortSchatz bereit ist. Mehr ist an der Datenbank nicht zu tun.

### 3. Dein Konto anlegen

1. Öffne in Supabase **Authentication → Users → Add user → Create new user**.
2. Gib deine E-Mail und ein gutes Passwort ein und lass **Auto Confirm User** eingeschaltet.
3. Schalte unter **Authentication → Sign In / Providers** die Einstellung **Allow new users to sign up** aus. Ab jetzt kommen nur Leute hinein, die du selbst hinzufügst.

### 4. Zwei Werte kopieren

1. Klicke oben in Supabase auf **Connect** und kopiere die **Project URL** (`https://….supabase.co`).
2. Öffne **Project Settings → API Keys** und kopiere den **publishable**-Schlüssel (`sb_publishable_…`). Ältere Projekte haben stattdessen einen **anon**-Schlüssel, der geht auch.

> [!CAUTION]
> Benutze niemals den **secret**- oder **service_role**-Schlüssel. Er öffnet alle Daten für jeden. WortSchatz weigert sich, damit zu bauen.

### 5. Online stellen

1. Klicke oben auf dieser Seite auf **Fork**, dann hast du deine eigene Kopie.
2. Registriere dich bei [vercel.com](https://vercel.com) mit deinem GitHub-Konto, klicke auf **Add New → Project** und importiere deine Kopie.
3. Trage unter **Environment Variables** diese beiden ein:

   | Name | Wert |
   | --- | --- |
   | `VITE_SUPABASE_URL` | die Project URL |
   | `VITE_SUPABASE_ANON_KEY` | der publishable-Schlüssel |

4. Klicke auf **Deploy**. Nach einer Minute bekommst du deine Adresse. Öffne sie und melde dich an.

### 6. Aufs Handy legen

Öffne deine Adresse auf dem Handy und melde dich an. Auf dem iPhone tippst du in Safari auf **Teilen → Zum Home-Bildschirm**. Auf Android nimmst du **Zum Startbildschirm hinzufügen** im Browsermenü oder den Knopf unter *Einstellungen → Konto*.

## Aktualisieren

- Klicke in deiner Kopie auf GitHub auf **Sync fork → Update branch**. Vercel baut die neue Version von selbst.
- Sagt die App danach, dass die Datenbank ein Update braucht, füge `supabase/setup.sql` noch einmal in den SQL Editor ein und führe es aus. Deine Wörter bleiben, wo sie sind.

**Du kommst von Version 1?** Dieselben zwei Schritte genügen. Wörter, Statistik und Rekorde bleiben erhalten, vorher wird eine Kopie davon angelegt.

## Zusammen mit der Desktop-App

Unter *Einstellungen → Konto* steht ein **Verbindungscode**. Füge ihn in der [Desktop-App](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest) unter *Einstellungen → Synchronisierung* ein und melde dich mit derselben E-Mail und demselben Passwort an. Ab dann gehen Wörter und Wiederholungen in beide Richtungen. Dafür brauchst du die Desktop-Version 1.1.1 oder neuer. Der Code enthält kein Passwort.

## Mehrere Personen

Lege für jede Person ein Konto an wie in Schritt 3 und schick ihr deine Adresse. Alle sehen nur ihre eigenen Wörter. Dafür sorgt die Datenbank selbst, nicht nur die Seite.

Um ein Passwort zu ändern oder jemanden zu entfernen, öffne in Supabase **Authentication → Users**. Geht ein Handy verloren, sperrt *Einstellungen → Konto → Andere Geräte abmelden* es aus.

## KI-Funktionen (optional)

Alles außer den KI-Funktionen läuft ohne Schlüssel. Wenn du KI-Hilfe möchtest, trage unter *Einstellungen → KI* deinen eigenen kostenlosen Schlüssel ein:

- **[Google Gemini](https://aistudio.google.com/app/apikey)** oder **[Groq](https://console.groq.com/keys)**: Bedeutung, Beispiel und Grammatik eines Wortes ausfüllen, Assistent, Geschichten, Übersetzungsübung.
- **[ElevenLabs](https://elevenlabs.io/app/settings/api-keys)** (optional): natürliche deutsche Aussprache. Ohne den Schlüssel nutzt die App die deutsche Stimme deines Geräts.

Die Schlüssel bleiben in diesem Browser und gehen nur an den Dienst, zu dem sie gehören. In deinem Konto werden sie nicht gespeichert. Gib auf einem gemeinsam genutzten Gerät keinen Schlüssel ein.

## Wenn etwas nicht klappt

| Was du siehst | Was hilft |
| --- | --- |
| „Einrichtung nicht abgeschlossen“ | Einer der beiden Werte aus Schritt 4 fehlt oder ist falsch. Korrigiere ihn in Vercel unter **Settings → Environment Variables**, dann **Deployments → ⋯ → Redeploy**. |
| „Die Datenbank braucht ein Update“ | Führe `supabase/setup.sql` noch einmal aus (Schritt 2). |
| E-Mail oder Passwort ist falsch | Gibt es den Benutzer unter **Authentication → Users**? |
| Es lief schon, jetzt ist der Server nicht erreichbar | Supabase pausiert kostenlose Projekte, die eine Weile niemand benutzt hat. Öffne das Projekt dort und starte es wieder. |

## Auf dem eigenen Rechner starten

Du brauchst [Node.js](https://nodejs.org) 22 oder neuer.

```sh
npm install
npm run dev
```

Ohne `.env`-Datei startet das mit Beispielwörtern und einer Datenbank, die nur im Speicher existiert. So kannst du dich erst einmal umsehen. Für deine eigene Datenbank kopierst du `.env.example` nach `.env` und trägst die zwei Werte ein.

`npm run build` legt die fertige Seite in `dist/` ab. Jeder Anbieter für statische Dateien kann sie ausliefern.

Gebaut mit [Svelte 5](https://svelte.dev), [Vite](https://vite.dev) und [Supabase](https://supabase.com).

## Lizenz

[MIT](LICENSE): benutzen, ändern, weitergeben.
