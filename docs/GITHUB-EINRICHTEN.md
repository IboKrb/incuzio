# GitHub mit Incuzio verbinden – einmalige Einrichtung

*English version: [GITHUB-SETUP.md](GITHUB-SETUP.md)*

Diese Anleitung ist für alle, die Incuzio selbst betreiben. Sie ist **einmal pro Server** nötig. Danach verbindet jedes
Team seine Repos mit zwei Klicks unter **Einstellungen → Integrationen → GitHub** – eins oder mehrere, bis zu 12 je
Projekt. Nutzt dein Team einen Server, den jemand anderes betreibt, kümmert sich der Betreiber um die Einrichtung – für
dich zählen nur [Schritt 4](#schritt-4--im-team-verbinden) und [Schritt 5](#schritt-5--mehrere-repos-auswählen-und-beschreiben).

Incuzio benutzt dafür eine **GitHub App**. Die App darf nur **lesen**, nur in den Repos, die du freigibst, und du kannst
sie jederzeit wieder entfernen. Incuzio schreibt nie in dein Repo.

In den Beispielen steht `https://incuzio.example.com` für die Adresse deines Servers – setz überall deine eigene ein.

Dauer: etwa 10 Minuten.

---

## Schritt 1 – Die GitHub App anlegen

1. Öffne <https://github.com/settings/apps> und klick **New GitHub App**.
   (Für eine Organisation: Organisation → Settings → Developer settings → GitHub Apps.)
2. Füll die Felder so aus:

| Feld | Wert |
|---|---|
| GitHub App name | frei wählbar, zum Beispiel `incuzio-<dein-name>` (muss auf ganz GitHub einmalig sein) |
| Homepage URL | `https://incuzio.example.com` |
| Redirect URI (Abschnitt *Identifying and authorizing users*; hieß früher „Callback URL“) | `https://incuzio.example.com/github/callback` |
| Expire user authorization tokens | angehakt lassen |
| **Request user authorization (OAuth) during installation** | **anhaken** (wichtig) |
| Setup URL | leer lassen (wird durch den Haken oben ausgegraut) |
| Webhook → Active | angehakt |
| Webhook URL | `https://incuzio.example.com/github/webhook` |
| Webhook → Secret | ein langes Zufallswort nur aus Buchstaben und Ziffern (siehe unten) – du brauchst es in Schritt 3 noch einmal |

Ein Zufallswort erzeugst du in PowerShell so – es liegt danach in der Zwischenablage und erscheint nirgends auf dem
Bildschirm. Füg es gleich an beiden Stellen ein: hier bei *Secret* und bei deinem Hoster als `GITHUB_WEBHOOK_SECRET`
(Schritt 3).

```powershell
-join ((48..57) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ }) | Set-Clipboard
```

Unter Linux oder macOS geht es mit `openssl rand -hex 20` (das Wort steht dann im Terminal).

3. **Repository permissions** (aufklappen) – alles auf „No access“ lassen, außer:

| Berechtigung | Stufe |
|---|---|
| Contents | Read-only |
| Metadata | Read-only (ist Pflicht und schon gesetzt) |
| Pull requests | Read-only |
| Checks | Read-only |

4. **Subscribe to events** – diese anhaken (sie erscheinen erst, wenn die Berechtigungen aus Punkt 3 gesetzt sind):
   `Push`, `Create`, `Delete`, `Pull request`, `Check suite`, `Release`
5. **Where can this GitHub App be installed?** → `Only on this account` reicht, solange alle Repos in diesem einen Konto
   liegen. Sollen Repos aus **mehreren Konten oder Organisationen** in ein Projekt (zum Beispiel das Frontend in der
   Organisation, die Werkzeuge im eigenen Konto), wähl **`Any account`** – sonst lässt sich die App nirgendwo sonst
   installieren. Das geht auch nachträglich: App → **Advanced** → **Make public**.
6. Klick **Create GitHub App**.

## Schritt 2 – Vier Werte von der App-Seite holen

Nach dem Anlegen bist du auf der Seite der App.

1. **App ID** – steht ganz oben (eine Zahl).
2. **Client ID** – steht direkt darunter (beginnt mit `Iv`).
3. **Client secret** – links im Menü **Credentials** → Reiter **Client secrets** → **New secret**. Kopier den Wert
   sofort (er wird nur einmal gezeigt).
4. **Private key** – **Credentials** → Reiter **Key pairs** → **New key**. Dein Browser lädt eine `.pem`-Datei herunter.
   (Früher standen beide auf der Seite *General* als „Generate a new client secret“ und „Generate a private key“.)
5. Der **Kurzname** der App steht in der Adresse der öffentlichen Seite: `https://github.com/apps/<kurzname>`
   (zum Beispiel `incuzio-anna`; aus Großbuchstaben im Namen werden kleine, aus Leerzeichen `-`).

Der private Schlüssel muss in ein einzeiliges Feld. Am saubersten geht das mit diesem Befehl – er nimmt die neueste
Schlüsseldatei aus deinem Download-Ordner und legt sie als eine Zeile in die Zwischenablage:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Get-ChildItem "$env:USERPROFILE\Downloads\*.private-key.pem" | Sort-Object LastWriteTime | Select-Object -Last 1).FullName)) | Set-Clipboard
```

Unter Linux macht `base64 -w0 <datei>.private-key.pem` dasselbe (unter macOS `base64 -i <datei>.private-key.pem`).

Es geht auch ohne Befehl: die `.pem`-Datei im Editor öffnen, alles markieren, kopieren und einfügen. Der Server liest
beides – auch dann, wenn dabei die Zeilenumbrüche verloren gehen oder nur der Mittelteil ohne die Zeilen
`-----BEGIN …-----` und `-----END …-----` ankommt.

## Schritt 3 – Sechs Umgebungsvariablen beim Hoster eintragen

Trag die Werte als Umgebungsvariablen bei deinem Hoster ein – dort, wo auch die anderen Einstellungen von Incuzio
stehen (Docker, Coolify, …):

| Name | Wert |
|---|---|
| `GITHUB_APP_ID` | die App ID (Zahl) |
| `GITHUB_APP_SLUG` | der Kurzname, zum Beispiel `incuzio-anna` |
| `GITHUB_APP_CLIENT_ID` | die Client ID |
| `GITHUB_APP_CLIENT_SECRET` | das Client secret |
| `GITHUB_WEBHOOK_SECRET` | dein Zufallswort aus Schritt 1 |
| `GITHUB_APP_PRIVATE_KEY` | die eine lange Zeile aus der Zwischenablage |

So geht das zum Beispiel:

- **Docker Compose:** im Dienst von Incuzio unter `environment:` oder in einer `.env`-Datei neben der
  `docker-compose.yml`.
- **`docker run`:** je Wert ein `-e NAME=wert`, oder alle Werte in einer Datei und `--env-file <datei>`.
- **Coolify und ähnliche Oberflächen:** in den Einstellungen der Anwendung unter *Environment Variables*.

Dann Incuzio neu starten (bei Coolify & Co.: neu ausrollen). Sobald der Server wieder läuft, ist die Anbindung da.

Die Werte braucht nur der laufende Server, nicht der Build. Kann dein Hoster sie nur zur Laufzeit bereitstellen, reicht
das.

Tipp: Setz außerdem `PUBLIC_URL` auf die Adresse deines Servers (zum Beispiel `https://incuzio.example.com`). Dann
stimmen alle Links, auch wenn Incuzio hinter einem Proxy läuft.

Zwei weitere Werte sind freiwillig: `GITHUB_MAX_REPOS` (wie viele Repos höchstens zu einem Projekt gehören, Standard 12)
und `CODEMAP_BUILD_SLOTS` (wie viele Code-Landkarten der Server gleichzeitig einliest, Standard 2 – auf einem kleinen
Server lieber 1).

Diese Werte sind geheim. Sie gehören nur in die Einstellungen deines Hosters – nicht in den Chat, nicht ins Repo, nicht
aufs Board. Die `.pem`-Datei kannst du danach löschen oder sicher ablegen.

## Schritt 4 – Im Team verbinden

1. Incuzio → dein Team → **Einstellungen → Integrationen** → Karte **GitHub** → **Mit GitHub verbinden**.
2. GitHub fragt, **welche Repos** die App sehen darf. Wähl „Only select repositories“ und alle Repos, die zum Projekt
   gehören – nur eins oder mehrere, etwa Web-App, Server und Infrastruktur.
3. **Install & Authorize**. Du landest wieder in Incuzio mit der Meldung „GitHub ist verbunden“.

Ab jetzt:

- Im Board-Kopf gibt es den Knopf **Code** (Ordner-Symbol): Dateien ansehen, suchen, als Karte aufs Board legen.
- Im Team-Menü gibt es die Seite **Code**: die Landkarte aus dem Code, Wärmebild, Branches, Abgleich mit dem Board.
- Code-Verweise in Elementen werden klickbar und zeigen **„veraltet“**, wenn es die Datei nicht mehr gibt.
- Ein geprüftes Element zeigt **„Code seit Prüfung geändert“**, wenn sich sein Code danach geändert hat.
- Aufgaben haben eine Nummer (`#12`). Ein Branch namens `qb-12-…` gehört automatisch zur Aufgabe, und ihr Status
  wandert mit: Branch angelegt → in Arbeit, Pull Request offen → Review, gemerged → fertig.

## Schritt 5 – Mehrere Repos auswählen und beschreiben

Hat das Team nur ein Repo freigegeben, ist hier nichts zu tun. Bei mehreren steht in der GitHub-Karte die Liste
**Repos im Projekt** („3 von höchstens 12“). Besitzer und Admins stellen dort je Repo ein:

- **Gehört zum Projekt** – nur diese Repos werden eingelesen, erscheinen auf der Seite **Code** und sind für KIs
  sichtbar. Beim ersten Verbinden gehören alle dazu, solange es höchstens 12 sind; sind es mehr, wählst du selbst.
  Abwählen löscht nichts: Branches und Landkarten bleiben gespeichert und sind wieder da, wenn du das Repo aufnimmst.
- **Kurzname** – damit nennt man das Repo in Code-Verweisen: `api:server/auth.ts`. Vorgeschlagen wird der Name hinter
  dem Schrägstrich (`studio/api` → `api`).
- **Rolle** (Frontend, Backend, Infrastruktur …) und **Wofür ist es da?** (ein Satz) – für Menschen und KIs.
- **Haupt-Repo** – dort schauen Code-Verweise ohne Repo-Angabe zuerst. Von sich aus ist es das Repo, das das Team
  zuerst hatte.
- **KIs dürfen dieses Repo lesen** – einzelne Repos lassen sich für KIs sperren.

Alles Weitere – die Schreibweise `api:pfad`, die Übersicht **Alle Repos**, Aufgaben über mehrere Repos – steht im
[Handbuch, Abschnitt 31](HANDBUCH.md#31-mehrere-repos).

**Repos aus einem weiteren Konto oder einer Organisation:** In derselben Karte **Weiteres GitHub-Konto verbinden**
klicken und auf GitHub das andere Konto wählen. Dessen Repos kommen zum selben Projekt dazu; das erste Konto bleibt
verbunden. Unter **GitHub-Konten** steht danach jedes Konto mit seinen Repos, **Konto entfernen** nimmt eines wieder
heraus (die App bleibt auf GitHub installiert). Das geht nur, wenn die App `Any account` erlaubt (Schritt 1, Punkt 5).

## Wenn etwas nicht klappt

| Meldung | Bedeutung |
|---|---|
| „Die GitHub-Anbindung ist auf diesem Server noch nicht eingerichtet“ | Einer der sechs Einträge fehlt. Die Karte nennt, welcher. |
| „Eingetragen, aber nicht lesbar: `GITHUB_APP_PRIVATE_KEY`“ | Im Feld steht etwas, das kein Schlüssel ist (abgeschnitten oder etwas anderes eingefügt). Schlüsseldatei noch einmal einfügen, dann Incuzio neu starten. |
| „GitHub hat die Anmeldung nicht bestätigt“ | Client ID oder Client secret stimmen nicht, oder die Redirect URI ist falsch geschrieben. |
| „GitHub sagt: Du hast keinen Zugriff auf diese Installation“ | Du hast die App mit einem anderen GitHub-Konto installiert, als gerade angemeldet ist. |
| Verbunden, aber Pushes kommen nicht an | Webhook URL oder Webhook secret stimmen nicht. GitHub zeigt unter App → **Advanced** jede Zustellung mit Antwort. |
| Verbunden, aber kein Repo zu sehen | Der App wurde kein Repo freigegeben: GitHub → Settings → Applications → Configure. Danach in Incuzio „Neu einlesen“. |
| Repo freigegeben, aber nicht auf der Seite **Code** | Es gehört nicht zum Projekt. In der GitHub-Karte unter „… weitere freigegebene Repos gehören nicht zum Projekt“ den Schalter **Gehört zum Projekt** einschalten. |
| „Es wurden mehr als 12 Repos freigegeben. Wähle, welche zum Projekt gehören.“ | Beim ersten Verbinden waren es zu viele (etwa *All repositories* einer Organisation). Wähl die Repos des Projekts mit **Gehört zum Projekt** aus – oder gib auf GitHub nur diese frei. |
| „Höchstens 12 Repos können zum Projekt gehören.“ | Die Grenze ist erreicht (`GITHUB_MAX_REPOS`, Standard 12). Erst ein anderes Repo abwählen. |
| Ein Code-Verweis zeigt **mehrdeutig** | Den Pfad gibt es in mehreren Repos. In der Detail-Leiste auf **… festlegen** klicken oder den Kurznamen davorschreiben (`api:server/auth.ts`). |
| „Weiteres GitHub-Konto verbinden“: GitHub bietet das andere Konto oder die Organisation nicht an | Die App ist nur für das eigene Konto eingerichtet. App → **Advanced** → **Make public** (entspricht `Any account`). |

## Wieder trennen

- In Incuzio: **Einstellungen → Integrationen → GitHub → Trennen**. Incuzio vergisst Dateilisten, Branches und
  Landkarten dieses Teams – auch die Texte aus Kommentaren und README-Dateien, die in den Landkarten stehen. Mit mehreren
  GitHub-Konten trennt das alle auf einmal; ein einzelnes nimmt **Konto entfernen** heraus.
- Nur ein Repo herausnehmen: **Gehört zum Projekt** ausschalten. Seine Branches und Landkarten bleiben gespeichert.
- In GitHub: Settings → Applications → **Uninstall**. Dann hat die App keinen Zugriff mehr. War es das letzte verbundene
  Konto, löscht Incuzio dieselben Daten wie bei **Trennen**.
- Endgültig weg: Die Branches mit ihren Verknüpfungen zu Aufgaben und die Änderungsspur der Dateien kommen beim erneuten
  Verbinden nicht zurück (Dateilisten und Landkarten werden neu eingelesen). Der Dialog zu **Trennen** warnt davor.

## Was Incuzio speichert

- Die **Dateiliste** (Pfade und Größen) der freigegebenen Repos und eine **Landkarte** (welche Datei welche benutzt,
  welche Funktionen, Schnittstellen und Tabellen es gibt – dazu wörtlich kurze Texte aus dem Code: Kommentare über
  Dateien, Klassen und Funktionen, der erste Absatz von README-Dateien und ihre Zeilen über Unterordner,
  Paket-Beschreibungen).
- Branches, Pull-Request-Stand, Testergebnis, und welche Dateien wann geändert wurden.
- Je Repo die Einstellungen aus Schritt 5 (Kurzname, Rolle, Satz, Haupt-Repo, gehört zum Projekt, KI-Zugriff) und
  frühere Namen, damit alte Verweise weiter passen.
- **Nicht den Code selbst.** Für die Landkarte liest Incuzio das Repo ein und merkt sich nur das Ergebnis; eine ganze
  Datei holt es erst in dem Moment, in dem jemand sie öffnet.
- `.env`, Schlüssel, Zertifikate und ähnliche Dateien werden nie angezeigt und nie an eine KI gegeben.
