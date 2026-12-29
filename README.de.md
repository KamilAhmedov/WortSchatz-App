<div align="center">

<img src="public/logo.svg" width="88" alt="WortSchatz-Logo" />

# WortSchatz

**Ein Vokabeltrainer für Deutsch unter Windows, der ohne Internet funktioniert.**

[Türkçe](README.tr.md) · [Azərbaycanca](README.az.md) · **Deutsch** · [English](README.md)

[![Download](https://img.shields.io/github/v/release/KamilAhmedov/WortSchatz-App?label=download&color=2383e2)](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest)
![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-555)
![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-555)

</div>

<br />

<img src="docs/screenshots/de/today.png" alt="WortSchatz: die Heute-Ansicht" />

Ich lerne Deutsch und wollte einen Ort für alle meine Wörter: Wort eintragen, zum richtigen Zeitpunkt wiederholen, auf verschiedene Arten üben und sehen, wo ich stehe. Kein Konto, kein Abo, kein „Bitte melde dich erneut an“. Genau das ist WortSchatz. Deine Wörter liegen in einer Datei auf deinem eigenen Rechner. Das Internet wird nur genutzt, wenn du die optionalen KI-Funktionen oder die Synchronisierung einschaltest.

> [!WARNING]
> **Windows warnt beim ersten Start des Setups möglicherweise.**
>
> Es kann ein blaues Fenster mit *„Der Computer wurde durch Windows geschützt“* erscheinen. Der Grund: Die App ist nicht mit einem kostenpflichtigen Code-Signing-Zertifikat signiert, und Windows SmartScreen hat die Datei noch nicht oft heruntergeladen gesehen. Das ist kein Hinweis auf einen Virus. Der komplette Quellcode liegt hier, und das Setup wird daraus gebaut.
>
> Zum Fortfahren erst auf **Weitere Informationen** klicken, dann auf **Trotzdem ausführen**.
>
> Auch dein Browser meldet vielleicht, die Datei werde „nicht häufig heruntergeladen“. Wähle dann **Beibehalten**. Für die Installation sind keine Administratorrechte nötig. Die Datei kannst du mit der SHA-256-Prüfsumme vergleichen, die bei jedem Release steht.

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

**Kurze Geschichten aus deinem Wortschatz.** Du liest eine Geschichte auf deinem Niveau, gebaut aus Wörtern, die du gerade lernst. Diese Wörter sind markiert, und mit der Maus siehst du die Bedeutung.

**Statistik.** Lernserie, Tagesziel, ein Aktivitätsdiagramm über 30 oder 90 Tage, eine Heatmap und was als Nächstes ansteht.

<table>
  <tr>
    <td><img src="docs/screenshots/de/review.png" alt="Eine Karte wiederholen" /></td>
    <td><img src="docs/screenshots/de/words.png" alt="Die Wortliste" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/de/assistant.png" alt="Der Assistent schlägt eine Änderung vor" /></td>
    <td><img src="docs/screenshots/de/practice.png" alt="Multiple-Choice-Übung" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/de/stats.png" alt="Statistik" /></td>
    <td><img src="docs/screenshots/de/light.png" alt="Helles Design" /></td>
  </tr>
</table>

**Und die Kleinigkeiten:**
- Dunkles und helles Design.
- Oberfläche auf Deutsch, Englisch, Türkisch, Aserbaidschanisch oder Russisch.
- Bedeutungen auf Türkisch, Aserbaidschanisch, Englisch oder Russisch.
- Befehlspalette (`Strg K`) und Tastenkürzel überall.
- Eine kurze Einführungstour beim ersten Start, die jeden Bereich direkt an Ort und Stelle zeigt. Die Tour oder einzelne Kapitel lassen sich in den Einstellungen wiederholen.
- Erinnerungen als Windows-Benachrichtigung: Tage, Uhrzeiten, Ruhezeiten und Serien-Schutz wählst du selbst.
- Import aus Excel oder CSV, Export nach Excel, CSV oder PDF.
- Automatische tägliche Sicherungen, vor dem Speichern geprüft. Ältere Wochen- und Monatssicherungen bleiben bis zu einem Jahr erhalten, und jede lässt sich mit einem Klick zurückholen.

## Download

1. Öffne das [neueste Release](https://github.com/KamilAhmedov/WortSchatz-App/releases/latest).
2. Lade **`WortSchatz-Setup-x.y.z.exe`** herunter und starte die Datei. Wenn Windows sie stoppt, siehe den Hinweis oben.
3. Verknüpfungen auswählen, auf **Installieren** klicken. Fertig.

Lieber nichts installieren? **`WortSchatz-Portable-x.y.z.exe`** läuft direkt, aus jedem Ordner.

**Aktualisieren:** Neues Setup herunterladen und starten. Es findet die installierte Version und lässt deine Wörter, wo sie sind. Ist WortSchatz noch geöffnet, schließt das Setup die App selbst.

**Deinstallieren:** wie jede andere App über *Einstellungen → Apps* in Windows. Deine Wörter bleiben erhalten, solange du den Ordner nicht selbst löschst.

## Deine Daten

Alles liegt in `Dokumente\WortSchatz`:

| Datei | Inhalt |
| --- | --- |
| `wortschatz.db` | deine Wörter und Statistiken (SQLite) |
| `Yedekler\` | automatische und manuelle Sicherungen |
| `ayarlar.json` | Einstellungen |
| `anahtarlar.dat` | KI-Schlüssel, mit deinem Windows-Konto verschlüsselt |
| `baglanti.dat` | Verbindung zu deiner Web-Version, ebenso verschlüsselt (nur wenn du die Synchronisierung nutzt) |

Unter *Einstellungen → Daten & Dateien* stehen die genauen Pfade, und die Ordner lassen sich im Explorer öffnen.

## Auch auf dem Handy (optional)

Am Schreibtisch wiederholen, am Handy weitermachen und danach alles in der App wiederfinden. Dafür kann sich die App mit der [Web-Version von WortSchatz](https://github.com/KamilAhmedov/WortSchatz) abgleichen, die du dir selbst kostenlos einrichtest. Am Anfang ist das ausgeschaltet. Ohne braucht die App kein Konto und läuft wie immer offline.

1. Richte die [Web-Version](https://github.com/KamilAhmedov/WortSchatz) ein und melde dich dort an.
2. Kopiere dort unter *Einstellungen → Konto* den **Verbindungscode**.
3. Füge ihn in der App unter *Einstellungen → Synchronisierung* ein und melde dich mit derselben E-Mail und demselben Passwort an.
4. Wähle, wie es losgeht: App zu Web, Web zu App oder zusammenführen. Du siehst vorher, wie viele Wörter auf jeder Seite sind, und bevor etwas geschrieben wird, wird eine Sicherung angelegt.

Danach läuft alles von selbst. Ohne Internet warten Änderungen und werden später gesendet. Abgeglichen werden Wörter, Wiederholungen, Statistiken, Rekorde und die Wiederholungshäufigkeit. Geschichten, Design, Sprache, Erinnerungen, Tagesziel und KI-Schlüssel bleiben auf dem jeweiligen Gerät. Dein Passwort wird nie gespeichert.

## KI-Funktionen (optional)

Die App funktioniert komplett offline. Wenn du KI-Hilfe möchtest, trag unter *Einstellungen → KI* deinen eigenen kostenlosen API-Schlüssel ein:

- **Google Gemini** oder **Groq**:
  - Bedeutung, Beispielsatz und Grammatik eines Wortes ausfüllen;
  - der Assistent, Geschichten und die Übersetzungsübung.
- **ElevenLabs** (optional): natürliche deutsche Aussprache. Ohne den Schlüssel nutzt die App die deutsche Stimme von Windows.

Die Schlüssel werden mit deinem Windows-Konto verschlüsselt und nur an den jeweiligen Anbieter geschickt. Ohne Internet sagen die KI-Knöpfe das freundlich, und alles andere läuft normal weiter.

## Tastenkürzel

| | |
| --- | --- |
| `Strg K` | Suche und Befehle |
| `Strg N` | Wort hinzufügen |
| `Strg J` | Assistent |
| `Strg 1` … `Strg 6` | Heute, Wiederholen, Wörter, Üben, Geschichte, Statistik |
| `Leertaste` · `1`–`4` | Karte umdrehen · bewerten (beim Wiederholen) |
| `Strg Umschalt L` | Design wechseln |

## Selbst bauen

Du brauchst:
- [Node.js](https://nodejs.org) 20 oder neuer;
- [Rust](https://rustup.rs);
- die [Tauri-Voraussetzungen für Windows](https://tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev      # App mit Live-Reload starten
npm run tauri build    # src-tauri/target/release/wortschatz.exe
```

`npm run dev` allein öffnet eine Browser-Vorschau mit Beispielwörtern. Das ist praktisch, wenn man an der Oberfläche arbeitet.

Gebaut mit [Tauri 2](https://tauri.app) (Rust) und [Svelte 5](https://svelte.dev). Die Daten liegen in SQLite.

## Lizenz

[MIT](LICENSE): benutzen, ändern, weitergeben.
