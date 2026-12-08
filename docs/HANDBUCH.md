# Incuzio – Handbuch

Alles, was Incuzio kann: für Menschen, die damit arbeiten, und für KI-Agenten, die damit arbeiten sollen.
Incuzio läuft auf deinem eigenen Server. In den Beispielen steht dafür die Adresse `https://incuzio.example.com` – setz
dort deine eigene ein. Eine gehostete Instanz gibt es unter **https://app.incuzio.com** (nur mit Einladung).

Die vollständigen Nachschlagewerke zu den Schnittstellen werden aus dem Code erzeugt und sind deshalb immer aktuell:
[`API.md`](../API.md) (REST-API, alle Endpunkte mit Parametern und Beispielen) und [`MCP.md`](../MCP.md) (alle MCP-Werkzeuge
mit Parametern). Dieses Handbuch erklärt das Ganze; für einzelne Parameter dort nachschlagen.

**Inhalt**

1. [Was Incuzio ist](#1-was-incuzio-ist)
2. [Konten, Teams und Rechte](#2-konten-teams-und-rechte)
3. [Bereiche (Boards) und Vorlagen](#3-bereiche-boards-und-vorlagen)
4. [Das Board: Werkzeuge und Elemente](#4-das-board-werkzeuge-und-elemente)
5. [Auswählen, Gruppen, Ausrichten](#5-auswählen-gruppen-ausrichten)
6. [Pfeile, Diagramme und Aufräumen](#6-pfeile-diagramme-und-aufräumen)
7. [ER-Modelle (Datenbank-Entwurf)](#7-er-modelle-datenbank-entwurf)
8. [Details, Threads und Aufgaben-Verknüpfung](#8-details-threads-und-aufgaben-verknüpfung)
9. [Ebenen-Leiste und Navigation](#9-ebenen-leiste-und-navigation)
10. [Export](#10-export)
11. [Aufgaben-Board und Sprints](#11-aufgaben-board-und-sprints)
12. [Aktivität](#12-aktivität)
13. [Claude im Board-Chat](#13-claude-im-board-chat)
14. [Integrationen: API-Schlüssel, MCP, Discord](#14-integrationen-api-schlüssel-mcp-discord)
15. [Alle Tastenkürzel](#15-alle-tastenkürzel)
16. [Grenzen und Limits](#16-grenzen-und-limits)
17. [Datenmodell](#17-datenmodell)
18. [Betrieb](#18-betrieb)
19. [Struktur des Teams (Element-Arten)](#19-struktur-des-teams-element-arten)
20. [Herkunft, Prüfvermerk und Schutz beim Schreiben](#20-herkunft-prüfvermerk-und-schutz-beim-schreiben)
21. [Hier arbeite ich gerade (Markierungen)](#21-hier-arbeite-ich-gerade-markierungen)
22. [KI-Änderungen: Vorschläge, Übernehmen, Rückgängig](#22-ki-änderungen-vorschläge-übernehmen-rückgängig)
23. [Statistik](#23-statistik)
24. [GitHub](#24-github)
25. [Code – die Landkarte aus dem Code](#25-code--die-landkarte-aus-dem-code)
26. [Abspielen – Abläufe und Touren Schritt für Schritt](#26-abspielen--abläufe-und-touren-schritt-für-schritt)
27. [Entscheidungen](#27-entscheidungen)
28. [Neu seit deinem letzten Besuch](#28-neu-seit-deinem-letzten-besuch)
29. [Wissensgraph](#29-wissensgraph)
30. [Berichte](#30-berichte)
31. [Mehrere Repos](#31-mehrere-repos)
32. [Notizbücher](#32-notizbücher)

Kurz gesucht: [Bewegung reduzieren](#bewegung-reduzieren) (Abschnitt 2) · [Repos auswählen](#repos-auswählen) ·
[Kurzname und `api:pfad`](#kurzname-und-die-schreibweise-apipfad) · [Alle Repos auf einen Blick](#alle-repos-auf-einen-blick)

---

## 1. Was Incuzio ist

Incuzio ist ein gemeinsames Planungs- und Referenzboard für Projekte aller Art – Software, Studium, Events, Spiele.
Ein **Team** hat beliebig viele **Bereiche** (Boards): unendliche Zoom-Flächen für Notizen, Texte, Checklisten, Formen,
Pfeile, Rahmen, Bilder, Videos, Dateien, Links, Freihand-Skizzen und Datenbank-Tabellen. Dazu gibt es ein
**Aufgaben-Board** (Kanban) mit Sprints. Alles ist **live**: Änderungen und Mauszeiger der anderen erscheinen sofort.

KI-Systeme arbeiten über eine **REST-API** und über **MCP** am Board wie ein Mitglied des Teams; im Board selbst gibt es
einen **Chat mit Claude**, der Board und Aufgaben liest und bearbeitet.

Aufbau der App (linke Seitenleiste im Team): **Bereiche**, **Aufgaben**, **Code**, **Entscheidungen**,
**Wissensgraph**, **Berichte** – das, womit man täglich arbeitet – und **Einstellungen**. Die Einstellungen haben fünf Reiter: **Allgemein** (Name und Aussehen
des Teams, Projektbeschreibung, Statistik pro Person, Team löschen oder verlassen), **Mitglieder** (Rollen, Rechte,
Einladungslink), **Struktur**, **Integrationen** und **Aktivität** (Protokoll und KI-Änderungen). Solange Vorschläge von
KIs offen sind, steht ihre Zahl am Menüpunkt *Einstellungen* und am Reiter *Aktivität*. Unten links: Profil bearbeiten,
helles/dunkles Design, Sprache, Abmelden; oben links: Team wechseln.

---

## 2. Konten, Teams und Rechte

### Konto

- Registrieren mit **Nutzername** (3–24 Zeichen: Buchstaben, Ziffern, `_ . -`), optional E-Mail und Anzeigename
  (bis 40 Zeichen), Passwort 8–200 Zeichen. Anmelden mit Nutzername **oder** E-Mail; die Anmeldung hält 30 Tage.
- Ob sich jeder registrieren darf, legt der Server fest (`SIGNUP_MODE`): `open` = jeder, `invite` = nur das allererste
  Konto ist frei, danach nur mit Einladungslink eines Teams.
- **Profil bearbeiten** (unten links): Anzeigename, **Profilbild** und Farbe. Das Bild (PNG, JPEG, WebP oder GIF)
  wird vor dem Hochladen auf 256 Pixel verkleinert und quadratisch aus der Mitte geschnitten; es erscheint überall, wo
  sonst die Anfangsbuchstaben stehen (Mitglieder, Aufgaben, Kommentare, Protokoll, „ist hier“ im Bereich). Die Farbe
  bleibt die des eigenen Mauszeigers – und des Avatars, solange kein Bild gesetzt ist. *Bild entfernen* stellt die
  Anfangsbuchstaben wieder her.
- Design: dunkel (Standard) oder hell, umschaltbar im Nutzermenü unten links; dort auch **Bewegung reduzieren**
  (siehe unten) und **Abmelden**.
- **Datenschutz und Impressum:** Hat der Server sie eingestellt (`PRIVACY_URL`, `IMPRINT_URL`, siehe Betrieb), stehen
  die Links unten auf der Anmelde- und Registrierungsseite, auf der Einladungsseite und im Nutzermenü; sie öffnen
  sich in einem neuen Tab. Ohne Einstellung gibt es keine Links.
- **Sprache:** Die App gibt es auf Englisch (Standard), Deutsch und Türkisch. Beim ersten Besuch richtet sie sich nach
  den Spracheinstellungen des Browsers. Umschalten lässt sie sich auf der Anmeldeseite (über dem Formular, rechts) und jederzeit im
  Nutzermenü unten links unter **Sprache**; die Wahl merkt sich der Browser. Meldungen des Servers, das Protokoll und
  Exporte folgen derselben Sprache. Was im Team geschrieben wurde (Notizen, Aufgaben, Namen), bleibt, wie es ist;
  unveränderte Vorlagen der Struktur erscheinen in der gewählten Sprache.
- **Gibt es (noch) nicht:** Passwort ändern oder zurücksetzen, E-Mail oder Nutzername ändern, Konto löschen,
  Zwei-Faktor-Anmeldung, Anmeldung über Google & Co.

### Bewegung reduzieren

Incuzio bewegt sich sparsam – nur dort, wo Bewegung zeigt, was gerade passiert:

- **Neue Elemente** blenden kurz ein (Notizen springen dabei leicht auf) – auch die, die andere oder eine KI anlegen.
- **Aufräumen und Anordnen:** Die Elemente gleiten an ihren neuen Platz, die Pfeile blenden danach ein, Rahmen wachsen
  weich mit. Nach dem Aufräumen des ganzen Bereichs fährt die Ansicht zum Ergebnis.
- **Aufgaben-Board:** Verschiebt jemand anderes eine Karte, fliegt sie sichtbar in ihre neue Spalte, und die Nachbarn
  rücken nach.
- **Leisten und Fenster:** Ebenen-Leiste und KI-Fenster gleiten auf und zu, Dialoge blenden ein. Die Detail-Leiste
  gleitet beim Öffnen und Schließen; klickst du ein anderes Element an, wechselt nur ihr Inhalt.

Wem das zu viel ist, der schaltet im Nutzermenü unten links **Bewegung reduzieren** ein: Dann springt alles sofort an
seinen Platz, und auch „Heute“ im Zeitstrahl springt, statt zu gleiten. Die Wahl merkt sich der Browser, sie gilt in
allen offenen Tabs zugleich. Ist im Betriebssystem weniger Bewegung eingestellt (Windows: *Animationseffekte* aus,
macOS und iOS: *Bewegung reduzieren*, Android: *Animationen entfernen*), ist der Schalter schon an und gesperrt; das
Menü sagt darunter, dass die Systemeinstellung das bewirkt. In einem Tab, der gerade im Hintergrund liegt, bewegt sich
ohnehin nichts.

### Team

- Ein Konto kann in mehreren Teams sein. **Team gründen** auf der Startseite; der Gründer ist **Besitzer**.
- **Einladen:** unter *Einstellungen → Mitglieder* den Einladungslink kopieren. Wer ihn öffnet, kann beitreten (auch direkt mit
  neuem Konto). *Neuen Link erzeugen* macht den alten ungültig.
- **Name und Aussehen** (*Einstellungen → Allgemein*, Besitzer und Admins): Name des Teams und sein Zeichen – ein
  hochgeladenes **Bild**, sonst ein **Icon** aus der Auswahl auf einer **Farbe**, sonst die Anfangsbuchstaben. Das
  Zeichen steht in der Seitenleiste und in der Team-Auswahl. Umbenennen steht im Protokoll.
- **Rollen im Team** (frei wählbar, bis 8 pro Person à 30 Zeichen, z. B. Programmierung, Design, Marketing, 2D Art …):
  jede Person pflegt ihre eigenen; Admins und Besitzer auch die der anderen. Sie dienen als Hinweis, wer was macht, und
  als Vorschläge für Labels bei Aufgaben.
- Neue Mitglieder kommen als *Mitglied* ins Team. Den Besitz eines Teams kann man nicht übertragen.

### Rechte

| Aktion | Mitglied | Admin | Besitzer |
|---|:---:|:---:|:---:|
| Bereiche anlegen und bearbeiten, alles auf dem Board, Aufgaben und Sprints pflegen (auch löschen), kommentieren, mit Claude chatten, exportieren, Wissensgraph ansehen | ✓ | ✓ | ✓ |
| Eigenen Bereich löschen (selbst angelegt) | ✓ | ✓ | ✓ |
| Beliebigen Bereich löschen | | ✓ | ✓ |
| Eigene Kommentare löschen | ✓ | ✓ | ✓ |
| Kommentare anderer löschen | | ✓ | ✓ |
| Eigene Claude-Unterhaltung löschen | ✓ | ✓ | ✓ |
| Fremde Claude-Unterhaltung löschen | | ✓ | ✓ |
| Berichte erstellen, lesen, herunterladen, umbenennen, Fazit schreiben | ✓ | ✓ | ✓ |
| Eigene Berichte löschen (auch die, die die eigene KI erstellt hat) | ✓ | ✓ | ✓ |
| Berichte anderer löschen | | ✓ | ✓ |
| Team umbenennen, Bild/Icon/Farbe des Teams wählen, Einladungslink erneuern, Statistik pro Person ein-/ausschalten | | ✓ | ✓ |
| Projektbeschreibung („Worum es geht“) ändern | | ✓ | ✓ |
| Eigene KI verbinden, eigene Verbindungen trennen | ✓ | ✓ | ✓ |
| KI-Verbindungen anderer trennen | | ✓ | ✓ |
| Integrationen (Discord, API-Schlüssel, Claude-Schlüssel) | | ✓ | ✓ |
| Mitglieder entfernen | | ✓ (keine Admins) | ✓ |
| Rechte vergeben (Admin/Mitglied) | | | ✓ |
| Team löschen (löscht alles darin) | | | ✓ |

Jede Person kann ein Team verlassen – außer dem Besitzer (der löscht das Team stattdessen). Eine Verwaltung über alle
Teams des Servers hinweg gibt es nicht.

KIs löschen Berichte nur über die API und nur mit Lösch-Erlaubnis; eine KI mit dem Konto einer Person darf dabei nicht
mehr als die Person selbst. Claude im Board-Chat kann keine Berichte löschen (Abschnitt 30).

---

## 3. Bereiche (Boards) und Vorlagen

Unter **Bereiche** liegen die Boards des Teams als Karten mit Vorschau; darüber stehen der laufende Sprint und die
eigenen offenen Aufgaben. *Neuer Bereich*: zuerst die **Art** – **Freie Fläche** (die unendliche Fläche, um die es in
den Abschnitten 4 bis 10 geht) oder **Notizbuch** (Seiten mit formatiertem Text, Abschnitt 32) –, dann Name (bis
60 Zeichen), Kurzbeschreibung (bis 200), eine von 9 Farben, eines von 37 Symbolen und eine **Vorlage**. Die Art lässt
sich später nicht mehr ändern. Vorlagen für freie Flächen:

| Vorlage | Inhalt |
|---|---|
| Leer | freie Fläche |
| Projektplan | Rahmen *Ziel & Umfang*, *Meilensteine* (mit Checkliste), *Wer macht was*, *Risiken*, *Offene Fragen*, *Entscheidungen* |
| Brainstorming | *Ideen sammeln*, *Gruppieren*, *Bewerten*, *Nächste Schritte* (mit Checkliste) |
| Sprint-Planung | *Ziele*, *Ideen*, *Blocker*, zwei Retro-Rahmen, Checkliste *Diese Woche* |
| Moodboard | *Inspiration*, *Farben & Stil*, *Beispiele & Vorbilder*, *Eigene Entwürfe* |
| Game Design (für Spiele) | *Vision & Pitch*, *Core Loop*, *Mechaniken*, *Story & Welt*, *Charaktere*, *Offene Fragen* |
| Level Design (für Spiele) | *Level-Übersicht*, *Layout-Skizzen*, *Gegner & Encounter*, *Referenzen* |

Notizbücher haben eigene Vorlagen (*Leer*, *Ideen*, *Besprechungen*, Abschnitt 32). Ihre Karte zeigt statt einer
Vorschau die Zahl der Seiten und die ersten Titel.

Über das Menü einer Bereichskarte: bearbeiten (Name, Beschreibung, Farbe, Symbol) und löschen – **endgültig**, samt
allem Inhalt. Im Board benennt ein Klick auf den Namen oben links den Bereich um. Ein Link mit `?item=<Element-ID>`
öffnet den Bereich direkt bei diesem Element (so verlinken Aufgaben, Aktivität und Discord).

---

## 4. Das Board: Werkzeuge und Elemente

### Bewegen und Zoomen

- **Mausrad** zoomt (Touchpad: zwei Finger verschieben, Zusammenziehen oder Strg + Rad zoomt), **Leertaste + Ziehen**,
  mittlere Maustaste oder das Hand-Werkzeug (H) verschieben die Fläche. Auf Touch-Geräten: zwei Finger zum Zoomen
  und Verschieben. Zoom von 4 % bis 600 %.
- Unten rechts: verkleinern, Zoomstufe (Klick = 100 %), vergrößern, **Alles zeigen** (höchstens 125 %),
  Tastenkürzel-Hilfe. Unten links: Rückgängig, Wiederholen.
- Die Ansicht jedes Bereichs wird pro Browser gemerkt.
- **Live:** Oben rechts sieht man die Avatare der anderen im Bereich, ihre Mauszeiger laufen mit. Bricht die Verbindung
  ab, erscheint ein Hinweis; eigene Änderungen werden gesendet, sobald sie wieder steht.
- Oben rechts außerdem: **Aufräumen**, **Ebenen**, **Exportieren**, Link zum **Aufgaben-Board**, **Claude**.

### Werkzeugleiste (links)

| Werkzeug | Taste | Was es tut |
|---|---|---|
| Auswählen | V | Elemente wählen, ziehen, Größe ändern; Aufziehen auf leerer Fläche = Mehrfachauswahl |
| Verschieben | H | Fläche verschieben |
| Notiz | N | Klick legt einen Notizzettel an (Farbe in der Leiste darüber wählbar) |
| Text | T | Klick legt einen Text an; Größen S/M/L/XL |
| Checkliste | C | Liste mit abhakbaren Einträgen und Fortschrittsbalken |
| Form | R | Rechteck, Ellipse oder Raute aufziehen (mit Text darin) |
| Pfeil | A | Pfeil ziehen; dockt an Elemente an |
| Linie | L | wie Pfeil, ohne Spitze |
| Stift | P | Freihand zeichnen; Stärke wählbar, **Textmarker** halbtransparent |
| Radierer | E | Freihand-Striche und Linien wegwischen |
| Rahmen | F | Rahmen aufziehen – ein Rahmen ist eine **Gruppe** (siehe Abschnitt 5) |
| Tabelle (ER-Modell) | D | Datenbank-Tabelle anlegen (siehe Abschnitt 7) |
| Dateien hochladen | – | Datei-Dialog |
| Link, Video oder Bild-URL | – | Adresse eingeben; wird Vorschaukarte, Einbettung oder Bild |

**Doppelklick auf leere Fläche** legt eine Notiz an. **Doppelklick auf ein Element** bearbeitet es (Text, Titel) bzw.
öffnet ein Bild groß. **Enter** bei genau einem gewählten Element tut dasselbe.

### Elementtypen

| Typ | Beschreibung |
|---|---|
| Notiz | Zettel mit Text in einer Pastellfarbe; *Als Aufgabe anlegen* in der Leiste darüber |
| Text | freier Text, Größe S (16) / M (24) / L (40) / XL (64); ein leer gelassener Text verschwindet wieder |
| Checkliste | Titel und Einträge; Enter = neuer Eintrag, Rücktaste im leeren Eintrag = löschen |
| Form | Rechteck, Ellipse, Raute mit Text, Farbe |
| Pfeil / Linie | angedockt an Elemente, gerade oder rechtwinklig, mit Beschriftung (über die Details) |
| Zeichnung | Freihand-Strich oder Textmarker; Stiftstärken 2 / 4 / 8 / 14 |
| Rahmen | Gruppe mit Titel und Farbe; alles darin gehört dazu |
| Bild | hochgeladen oder per URL; Klick öffnet die Details, Doppelklick groß ansehen |
| Video | hochgeladen (mp4, webm, ogg, mov) mit Player; *Schleife* umschaltbar |
| Datei | beliebige Datei als Karte (auch Audio), herunterladbar |
| Link | Vorschaukarte mit Titel, Beschreibung, Bild der Seite |
| Einbettung | YouTube (auch Shorts und YouTube Music), Vimeo, Spotify, Sketchfab, Figma, SoundCloud – lädt erst nach einem ausdrücklichen Klick auf *‹Anbieter› laden* (siehe unten), dann direkt abspielbar |
| Tabelle | Datenbank-Tabelle mit Feldern, Schlüsseln und Beziehungen (ER-Modell); die Farbe lässt sich nur über API/Claude ändern |

### Medien hinzufügen

- **Dateien reinziehen** (Drag & Drop), Datei-Dialog oder **Strg+V** (auch Screenshots aus der Zwischenablage).
- **Strg+V** prüft der Reihe nach: Dateien → aus Incuzio kopierte Elemente → `CREATE TABLE …` (wird ein ER-Modell)
  → Web-Adresse (wird Link, Einbettung oder Bild) → sonstiger Text (wird eine Notiz).
- Mehrere Dateien auf einmal landen in Reihen zu je vier. Höchstgröße pro Datei: `MAX_UPLOAD_MB` (Standard 200 MB).
- **Einbettungen laden erst nach Klick.** Bis dahin zeigt das Element nur einen Platzhalter: den Knopf
  *‹Anbieter› laden* und darunter den Hinweis, dass der Anbieter beim Laden Daten wie die IP-Adresse bekommt und Cookies
  setzen kann und dass die Daten in die USA gehen können, wo Behörden darauf zugreifen können und man weniger Rechtsschutz
  hat als in der EU – mit Link zur Datenschutzerklärung, wenn der Server eine eingestellt hat (`PRIVACY_URL`). Weder das
  Öffnen des Bereichs noch Doppelklick oder Enter laden den Inhalt; erst der Knopf. Ist das Element zu klein für Knopf
  und ganzen Hinweis, zeigt der Platzhalter nur den Knopf *‹Anbieter› laden …*, der erst in einem Dialog mit dem ganzen
  Hinweis nachfragt. Genauso fragt der Knopf nach, wenn das Board so weit herausgezoomt ist, dass der Hinweis kaum noch
  lesbar ist, oder wenn der Hinweis über den Fensterrand hinausragt. Der Klick gilt nur für dieses Element und bis zum Neuladen der Seite. Das Vorschaubild von YouTube (`i.ytimg.com`) erscheint
  allerdings schon vor dem Klick.

### Auswahlleiste

Über der Auswahl erscheint eine Leiste; was sie zeigt, hängt von der Auswahl ab:

- **Farbe**, bei Texten **Schriftgröße**
- bei Pfeilen/Linien: **Mit Knick führen** (rechtwinklig ↔ gerade), **Eigene Knicke entfernen** (nur wenn der Pfeil welche hat) und das **Beziehungs-Menü** (ER-Modell)
- bei einem Rahmen: **Aufräumen** (Inhalt sortieren), bei mehreren Objekten **Gruppieren**, bei Rahmen **Gruppe auflösen**
- bei Tabellen: **Feld hinzufügen**, **Als SQL kopieren**
- bei einer Notiz: **Als Aufgabe anlegen**; bei Bildern **Groß ansehen**; bei Videos **Schleife**; bei Dateien
  **Herunterladen**; bei Links **Link öffnen**
- bei mehreren Objekten: **Ausrichten & anordnen** (siehe Abschnitt 5)
- bei einem Element: **Details & Thread** (rechte Leiste)
- **Exportieren** der Auswahl, **Nach vorn**, **Nach hinten**, **Duplizieren**, **Löschen**

---

## 5. Auswählen, Gruppen, Ausrichten

### Auswählen

- Klick wählt, **Umschalt+Klick** fügt hinzu/entfernt, Aufziehen auf leerer Fläche wählt alles, was das Rechteck
  berührt (Rahmen nur, wenn ganz darin). **Strg+A** wählt alles.
- **Pfeiltasten** verschieben um 1 px, mit Umschalt um 10 px. Beim Ziehen rasten Elemente an Kanten und Mitten anderer
  ein (Hilfslinien, ab 6 px Nähe); **Strg** beim Ziehen schaltet das kurz ab. Größe ändern an den Griffen; bei Bildern
  und Videos bleibt das Seitenverhältnis, mit **Umschalt** frei.
- **Entf**/Rücktaste löscht die Auswahl; **Strg+Z / Strg+Y** (oder Strg+Umschalt+Z) machen rückgängig/wiederholen –
  bis zu 300 Schritte, nur die eigenen Änderungen und nur bis zum Neuladen der Seite. **Im Web gibt es keinen
  Papierkorb:** Gelöschtes kommt nur mit Strg+Z zurück (der Papierkorb gilt für Löschungen über API/MCP).
- **Strg+C / Strg+X / Strg+V** kopieren, ausschneiden, einfügen (an der Mausposition), **Strg+D** dupliziert (24 px
  versetzt).

### Gruppen = Rahmen

Ein **Rahmen ist eine Gruppe**: Alles, dessen Mitte im Rahmen liegt, gehört dazu – auch Rahmen, die ganz darin liegen
(Gruppen lassen sich verschachteln).

- Ein **Klick** auf etwas in einem Rahmen wählt die **ganze Gruppe**; Ziehen bewegt sie samt Inhalt.
- Ein **zweiter Klick** (ist die Gruppe schon gewählt) wählt das **Element darin**; **Doppelklick** bearbeitet es direkt.
- **Strg+Klick** wählt ein Element in einer Gruppe sofort.
- **Esc** geht vom Element eine Ebene hinauf zur Gruppe, ein weiteres Esc hebt die Auswahl auf.
- **Strg+G** legt einen Rahmen um die Auswahl (= neue Gruppe); was zufällig mit im neuen Rahmen liegt, gehört danach
  auch dazu (die App meldet das). **Strg+Umschalt+G** löst die Gruppe auf: der Rahmen verschwindet, der Inhalt bleibt.
- Rahmen löschen löscht nur den Rahmen, nicht den Inhalt. Kopieren/Duplizieren einer Gruppe nimmt den Inhalt mit.
- Ein Rahmen, der über lose Elemente gezogen wird, nimmt sie in die Gruppe auf.

### Ausrichten & anordnen (Mehrfachauswahl)

- **Ausrichten:** links, Mitte, rechts, oben, Mitte, unten
- **Abstände angleichen:** horizontal/vertikal verteilen (ab drei Objekten)
- **Aufräumen:** als **Raster**, **Reihe** oder **Spalte** mit gleichmäßigen Abständen
- **Als Diagramm** / **Mit Farben**: Diagramm-Aufräumen nur für die Auswahl (Abschnitt 6)

Eine gewählte Gruppe zählt dabei als **ein Objekt** – ihr Inhalt bleibt im Rahmen.

---

## 6. Pfeile, Diagramme und Aufräumen

### Pfeile

- Mit Pfeil (A) oder Linie (L) von einem Element zu einem anderen ziehen: Der Pfeil **dockt an** und wandert mit, wenn
  die Elemente verschoben werden. Die Enden eines markierten Pfeils lassen sich umhängen.
- **Gerade** oder **mit Knick** (rechtwinklig, läuft um andere Elemente herum): beim Werkzeug in der Leiste darüber
  wählen, bei einem markierten Pfeil mit *Mit Knick führen* umschalten. **Umschalt** beim Ziehen eines losen Endes
  rastet in 45°-Schritten.
- **Farbe** über die Auswahlleiste, **Beschriftung** als Titel in den Details. Gestrichelte Linien gibt es bisher nur
  über API/MCP (`dashed`).

### Pfeile selbst führen (eigene Knicke)

Ein markierter Pfeil zeigt in der Mitte jedes Stücks einen kleinen blauen Griff.

- **Gerader Pfeil:** Am Griff ziehen setzt dort einen **neuen Knick**. Knicke haben eigene weiße Griffe zum Verschieben;
  **Doppelklick** auf einen Knick nimmt ihn wieder weg. Der Knick rastet waagrecht bzw. senkrecht zum Nachbarpunkt ein
  (an einem Element auf dessen Mitte) – **Strg** hält das Einrasten an.
- **Rechtwinkliger Pfeil:** Am Griff ziehen **verschiebt das ganze Stück** quer zu seiner Richtung; der Pfeil bleibt
  rechtwinklig. Das erste und letzte Stück rutschen an der Seite des Elements mit; geht es darüber hinaus, bekommt der
  Pfeil einen kurzen Ansatz. Das Stück rastet auf der Höhe anderer Ecken ein (so wird aus einem Z mit einem Zug eine
  Gerade). **Doppelklick** auf einen Griff stellt den Pfeil wieder auf automatisch.
- **Am Strich ziehen:** Ein Pfeil, der an beiden Enden hängt, lässt sich direkt am Strich greifen – das wirkt wie der
  nächstgelegene Griff.
- Eigene Knicke **bleiben stehen**, wenn die Elemente verschoben werden; nur die Enden wandern mit. Verschiebt man den
  Pfeil zusammen mit seinen Elementen (oder allein), wandern die Knicke mit.
- **Eigene Knicke entfernen** (Knopf in der Auswahlleiste) oder **Aufräumen** führen den Pfeil wieder automatisch.

### Abstand zwischen Pfeilen

Automatisch geführte rechtwinklige Pfeile **überlappen sich nicht**: Laufen zwei Pfeile, die nichts miteinander zu tun
haben, nebeneinander her, rückt einer zur Seite, bis **24 Punkte** Platz dazwischen sind (das sind bei 100 % Zoom etwa
6 mm; reicht der Platz nicht, wenigstens die Hälfte). Pfeile mit **demselben Ziel** (oder demselben Start) laufen
dagegen **zusammen** und teilen sich das letzte Stück und die Spitze – das liest sich als ein Pfeil, der sich
verzweigt. Die Regel gilt beim Ziehen neuer Pfeile, beim Verschieben von Elementen und beim Aufräumen. Selbst geführte
Pfeile bleiben, wie sie sind; die anderen weichen ihnen aus.

### Aufräumen (Knopf oben rechts)

Der Knopf **Aufräumen** öffnet ein Menü mit **Sortieren** und **Sortieren mit Farben**. Ist etwas ausgewählt, wird nur
die Auswahl sortiert, sonst der ganze Bereich.

- Alles, was mit Pfeilen zusammenhängt, kommt als **Diagramm** in Ebenen in Leserichtung, nichts überlappt, die Pfeile
  laufen rechtwinklig und nicht mehr quer durch Kästen.
- Rahmen bleiben Gruppen; wechselt ein Ablauf zwischen Rahmen hin und her, werden sie zu **Bahnen** (Swimlanes).
- Was an keinem Pfeil hängt (Überschriften, Bilder, lose Notizen), bleibt, wie es ist, und rückt höchstens als Ganzes
  nach, damit Abstände stimmen. Gelöscht wird nie etwas; **Strg+Z** macht alles rückgängig.
- **Mit Farben:** Pfeile, die vom selben Element ausgehen, bekommen dieselbe Farbe; Pfeile, die sich kreuzen oder
  nebeneinander laufen, verschiedene (8 Farben).
- Ein zweiter Durchlauf ändert nichts mehr.

---

## 7. ER-Modelle (Datenbank-Entwurf)

### Tabellen

- Werkzeug **Tabelle** (Taste **D**), Klick auf die Fläche: neue Tabelle mit den Feldern `id` (Primärschlüssel) und
  `name`; der Name ist sofort bearbeitbar.
- Eine Tabelle hat einen **Namen** und **Felder** mit **Datentyp**. Ist die Tabelle gewählt, sind Name und Felder direkt
  bearbeitbar: Enter im Namen → Typ, Enter im Typ → neues Feld, Rücktaste im leeren Namen → Feld löschen, ✕ entfernt
  ein Feld, *+ Feld* bzw. *Feld hinzufügen* hängt eines an.
- **Schlüssel:** Klick auf das Schlüsselfeld links in der Zeile wechselt *keiner → PK → FK → PK + FK*. Primärschlüssel
  sind unterstrichen (Schlüssel-Symbol), Fremdschlüssel gestrichelt unterstrichen (Ketten-Symbol).
- **NOT NULL** und **UNIQUE** schreibst du einfach hinter den Typ (`VARCHAR(100) NOT NULL UNIQUE`); auch `PK`, `FK`,
  `NN`, `UQ` werden verstanden. Angezeigt werden sie als kleine Kürzel NN/UQ.

### Beziehungen

- Ein **Pfeil zwischen zwei Tabellen** wird automatisch eine **Beziehung** (1 : n, rechtwinklig, ohne Pfeilspitze).
  Ziehst du **von einer Feld-Zeile zu einer Feld-Zeile**, dockt die Beziehung genau an diesen Feldern an und bleibt dort,
  auch beim Verschieben oder Umsortieren der Felder.
- **Beziehungs-Menü** (Netz-Symbol in der Auswahlleiste einer markierten Linie):
  - Voreinstellungen **1:1**, **1:n**, **n:1**, **n:m**
  - jedes Ende einzeln: *genau 1*, *0 oder 1*, *1 oder mehr*, *0 oder mehr*, *viele*
  - Darstellung: **Krähenfuß**, **Chen** („1“, „n“, „m“ an den Enden, der Name der Beziehung in einer Raute) oder
    **(min,max)**
  - **Fremdschlüssel anlegen:** legt auf der „vielen“ Seite ein Feld `tabelle_id` an (Typ wie der Primärschlüssel,
    NOT NULL bei Pflicht, UNIQUE bei 1:1) und dockt die Beziehung an Primär- und Fremdschlüssel an
  - **Zwischentabelle anlegen** (bei n:m): neue Tabelle `a_b` mit zwei Fremdschlüsseln als gemeinsamem Primärschlüssel,
    zwei 1:n-Beziehungen; die n:m-Linie verschwindet
  - **Wieder normaler Pfeil**
- Den Namen einer Beziehung (z. B. „bestellt“) setzt du als Beschriftung der Linie.

### SQL

- **SQL einfügen:** `CREATE TABLE …`-Anweisungen (MySQL, PostgreSQL, SQLite, SQL Server in den üblichen Formen) mit
  **Strg+V** aufs Board oder über *SQL einfügen* (in der Leiste des Tabellen-Werkzeugs). Erkannt werden Spalten mit
  Typ, `PRIMARY KEY` (auch zusammengesetzt), `NOT NULL`, `UNIQUE`, `REFERENCES`, `FOREIGN KEY … REFERENCES` und
  `ALTER TABLE … ADD FOREIGN KEY`. Daraus entstehen Tabellen und Beziehungen, angeordnet und auf freiem Platz.
- **Als SQL kopieren:** schreibt `CREATE TABLE`-Anweisungen der gewählten Tabellen in die Zwischenablage – mit
  Fremdschlüsseln aus den Beziehungen, in einer Reihenfolge, die Datenbanken annehmen (referenzierte Tabellen zuerst).
  n:m-Beziehungen ohne Zwischentabelle stehen als Hinweis darunter.

---

## 8. Details, Threads und Aufgaben-Verknüpfung

Jedes Element hat eine **Detail-Leiste** rechts (Auswahlleiste → *Details & Thread*; bei Bildern genügt ein Klick):

- **Titel**, **Beschreibung**, **Link** – für Erklärungen, Entscheidungen, Quellen
- **Verknüpfte Aufgaben:** bestehende Aufgabe verknüpfen, neue Aufgabe direkt anlegen, Verknüpfung lösen
- **Thread:** Kommentare zum Element (Enter sendet, bis 2 000 Zeichen); eigene Kommentare löschen (Admins alle).
  Kommentare über die API erscheinen als „<Schlüsselname> (API)“.
- **Im Wissensgraphen zeigen** (Netz-Symbol oben neben dem Titel; nicht bei Pfeilen und Skizzen): öffnet den
  Wissensgraphen mit diesem Element ausgewählt – mit allem, was daran hängt (Abschnitt 29).

Am Element zeigen kleine Zähler, wie viele Kommentare und Aufgaben es hat und ob ein Link hinterlegt ist. Die Detail-
Leiste, der Claude-Chat und die Ebenen-Leiste teilen sich den Platz rechts – was zuletzt geöffnet wurde, ist sichtbar.

Außerdem zeigt die Detail-Leiste oben die **Herkunft** (wer angelegt und zuletzt geändert hat, Knopf *Als geprüft
markieren*, Abschnitt 20) und weiter unten **Art und Felder** aus der Struktur des Teams (Abschnitt 19).

---

## 9. Ebenen-Leiste und Navigation

Knopf **Ebenen** oben rechts oder Taste **O**:

- alle Elemente des Bereichs als **Baum**: Rahmen (Gruppen) zum Aufklappen, darin ihre Elemente, mit Anzahl;
  Rahmen ohne Titel heißen wie ihre größte Überschrift
- **Klick** auf einen Eintrag wählt das Element und **fliegt sanft hin** (passend gezoomt)
- **Maus darüber** hebt das Element auf dem Board hervor
- **Suche** über Titel, Texte und Beschreibungen (Enter springt zum ersten Treffer)
- **Doppelklick** auf einen Rahmen benennt ihn um; *Alle auf-/zuklappen*
- Was du auf dem Board auswählst, klappt die Leiste auf und rückt den Eintrag ins Bild
- Der aufgeklappte Zustand wird pro Bereich gemerkt
- **Legende und Filter nach Art:** Oben stehen die Arten aus der Team-Struktur, die auf diesem Board vorkommen, mit
  Anzahl (z. B. *Modul 12*, *Schnittstelle 4*). Ein Klick zeigt nur noch Elemente dieser Art; Einträge mit Art tragen
  deren farbiges Symbol.

**Umschalt+1** zeigt alles, **Strg+0** setzt den Zoom auf 100 %, **Strg+Plus / Strg+Minus** zoomen.

---

## 10. Export

Knopf **Exportieren** oben rechts (ganzer Bereich) oder in der Auswahlleiste (nur die Auswahl; Rahmen bringen ihren
Inhalt mit, Pfeile zwischen gewählten Elementen kommen dazu):

| Format | Inhalt |
|---|---|
| PNG | Bild, sieht aus wie das Board (große Bereiche bis 16 000 px Kantenlänge) |
| PDF | eine Seite in passender Größe, durchsuchbarer Text, anklickbare Links |
| SVG | Vektorgrafik mit echtem Text und eingebetteten Schriften |
| JSON | alle Elemente, Verbindungen, Dateien und Kommentare – genug, um den Bereich wieder aufzubauen (einen Import in der App gibt es noch nicht) |

Das Design (hell/dunkel) folgt der Oberfläche. Grenzen: PNG bis 16 000 px Kantenlänge und 130 Megapixel, PDF bis
14 400 pt Seitengröße. Über die API: `GET /api/v1/boards/:boardId/export?format=png|pdf|svg|json` mit optional `ids` oder `frame`
(nur eine Auswahl), `theme=light|dark`, `scale` und `background`.

---

## 11. Aufgaben-Board und Sprints

### Aufgaben

- **Spalten:** Backlog → To-do → In Arbeit → Review → Fertig. Karten per **Drag & Drop** zwischen Spalten und innerhalb
  einer Spalte verschieben.
- **Schnell anlegen:** in einer Spalte Titel eingeben, Enter. **Neue Aufgabe** (mit Details): Titel, Beschreibung,
  Status, **Priorität** (Niedrig/Mittel/Hoch), **Label / Rolle**, **Zuständig**, **Fällig am**, **Aufwand**,
  **Sprint**, **verknüpfter Bereich**.
- **Aufwand in Punkten:** 1, 2, 3, 5 oder 8 – eine grobe Größe wie bei Sprints üblich, keine Stunden. Noch einmal
  klicken entfernt ihn. Die Karte zeigt ihn als kleine Plakette mit Tacho-Symbol, gefärbt nach Größe: 1 und 2 grün,
  3 blau, 5 orange, 8 rot.
- **Verlauf:** Jeder Statuswechsel wird mit Zeit und Person festgehalten. Daraus ergeben sich *angefangen am* (erster
  Wechsel nach In Arbeit, Review oder Fertig) und *erledigt am* (Wechsel nach Fertig; wird eine Aufgabe wieder
  geöffnet, verschwindet das Datum). Beides steht unten im Bearbeiten-Fenster. Für Aufgaben, die schon vor dem
  Verlauf erledigt waren, kommt das Datum aus der Aktivität oder – als „ungefähr“ markiert – aus der letzten Änderung.
  Das ist die Grundlage für die geplanten Statistiken.
- **Verweise aufs Board:** Board-Elemente hängen als Referenz an Aufgaben (Bild wird zum Kartenbild). *Auf dem Board
  zeigen* springt zum Element, *Lösen* entfernt die Verknüpfung. Notizen lassen sich mit einem Klick in eine Aufgabe
  umwandeln.
- **Filter:** nach Person (*Alle*, *Meine*, einzelne Mitglieder) und nach Sprint (Reiter *Alle*, *Ohne Sprint*, je
  Sprint; die Seite öffnet beim laufenden Sprint).
- **Karten** zeigen Bild (aus einer verknüpften Bild-Referenz), Priorität, Label, Fälligkeit (überfällig in Rot),
  Sprint, Bereich, Referenzen und den Avatar der zuständigen Person.
- **Bearbeiten** einer Karte öffnet alle Felder; dort lässt sich die Aufgabe auch löschen (mit Rückfrage).

### Sprints

- **Neuer Sprint / Sprint planen:** Name, **Sprint-Ziel**, Start und Ende.
- Status: *Geplant* → **Sprint starten** → *Aktiv* → **Abschließen** (meldet, wie viele Aufgaben offen blieben) →
  *Abgeschlossen*; wieder öffnen bzw. zurück in die Planung ist möglich. Ein Banner zeigt Restzeit und
  **Fortschrittsbalken** (erledigte Aufgaben).
- **Erst planen, dann starten:** Beim Start hält Incuzio fest, welche Aufgaben im Sprint liegen, beim Abschließen
  ebenso. Daraus zeigt der Sprint-Bericht, was geplant war, was dazukam und was herausgenommen wurde (Abschnitt 30).
  Ordne die Aufgaben deshalb zu, solange der Sprint noch *Geplant* ist, und starte ihn erst dann. Wird ein Sprint
  ohne Aufgaben gestartet – oder von einer KI gleich als aktiv angelegt –, gibt es keinen Startstand.
- **Sprint-Bericht erstellen** (Menü „…“ im Sprint-Banner) öffnet den Dialog für einen neuen Bericht mit diesem
  Sprint.
- Sprint löschen: die Aufgaben bleiben, nur ohne Sprint. Berichte über den Sprint bleiben vollständig erhalten.

### Ansichten: Board, Kalender, Zeitstrahl

Oben rechts im Aufgabenbereich wechselst du zwischen drei Ansichten (die Wahl merkt sich der Browser). Der
Personen-Filter gilt überall; Kalender und Zeitstrahl zeigen alle Aufgaben, Sprints haben dort ihre eigene Spur.

- **Board:** die Spalten wie oben.
- **Kalender (Monat):** Aufgaben am Tag ihrer Fälligkeit (Punkt in der Statusfarbe, überfällige rot umrandet,
  erledigte durchgestrichen), **Ereignisse** (Meilensteine mit Raute, Zeiträume über mehrere Tage) und Anfang/Ende von
  Sprints. Monat vor/zurück, **Heute**.
  - **Ziehen** einer Aufgabe oder eines Ereignisses auf einen anderen Tag verschiebt das Datum.
  - Rechts die Liste **Ohne Termin**: offene Aufgaben ohne Fälligkeit – auf einen Tag ziehen setzt eine, zurück in
    die Liste ziehen entfernt sie.
  - **+** an einem Tag: *Aufgabe mit diesem Termin* oder *Ereignis / Meilenstein*. Doppelklick auf einen Tag legt
    eine Aufgabe mit diesem Termin an. Mehr als vier Einträge: *+n weitere* öffnet die Tagesliste.
- **Zeitstrahl:** alles mit Datum auf einer Linie, Zoom *Wochen / Monate / Quartale*, **Heute**-Linie.
  - Spuren: **Meilensteine & Termine**, **Sprints**, **Features**, **Aufgaben nach Fälligkeit** (mit verbundenem
    GitHub zusätzlich **Branches**; bei mehreren Repos steht der Kurzname des Repos vor dem Branch, etwa
    „api: qb-12-login“). Meilensteine ziehen eine gestrichelte Linie über alle Spuren.
  - **Features:** ein Balken je Element der Art *Ziel / Feature* – von der ersten angefangenen Aufgabe bis alle
    verknüpften Aufgaben erledigt sind (dann mit Haken); laufende reichen bis heute. Der Tooltip nennt Fortschritt,
    Aufwand und Fertig-Datum, ein Klick zeigt das Element auf dem Board. Die Spur erscheint, sobald ein Feature eine
    angefangene oder erledigte Aufgabe hat.
  - Maus über einem Meilenstein: oben steht *Bis „…“: n offen*, Aufgaben danach oder schon erledigte werden blass.
  - **Ziehen** nach links/rechts verschiebt Aufgaben und Ereignisse tageweise; ein Klick öffnet sie.

### Ereignisse (Meilensteine und Termine)

- **Ereignis** (Knopf oben) oder **+** im Kalender: **Titel** (z. B. *Firmengründung*, *Game-Release*,
  *Produktstart*, *Messe*), Art **Meilenstein** (ein Tag) oder **Termin / Zeitraum** (mit optionalem *Bis*), **Datum**,
  **Farbe**, **Beschreibung**.
- Bei einem Meilenstein zeigt das Fenster **Bis dahin fällig**: wie viele Aufgaben bis zu diesem Tag fällig sind,
  wie viele davon noch offen sind, und die Liste der offenen.
- Bearbeiten und **Löschen** im selben Fenster (mit Rückfrage; Aufgaben bleiben unberührt). Eintragen, Verschieben
  und Löschen erscheinen in der Aktivität.

### Aufgaben exportieren

**Exportieren** (Knopf oben im Aufgabenbereich) lädt die Aufgaben als Datei herunter – zum Weitergeben, Drucken,
Auswerten oder Ablegen. Der Dialog übernimmt, was du gerade gefiltert hast (Sprint, Person), und zeigt vor dem
Herunterladen, wie viele Aufgaben in der Datei landen.

- **Format:**
  - **PDF** – zum Lesen und Drucken (A4 quer): oben der Überblick in Kacheln, dann *Nach Person*, darunter eine
    Tabelle je Gruppe mit Nummer, Titel, Label, Sprint, Bereich, Zuständigen, Priorität, Fälligkeit (überfällig in Rot),
    Aufwand und Erledigt-Datum mit Namen.
  - **CSV** – für Excel und andere Tabellenprogramme: eine Zeile je Aufgabe, Semikolon als Trennzeichen, Umlaute
    stimmen beim Öffnen.
  - **TXT** – reiner Text mit demselben Aufbau wie das PDF, für E-Mail und Chat.
  - **JSON** – für Programme und KIs: Auswahl, Überblick und alle Aufgaben in fester Struktur, Zeitpunkte als ISO-Text.
- **Welche Aufgaben:** *Alle*, *Nur offene* oder *Nur fertige*; dazu **Zuständig** (alle, eine Person oder
  *Niemandem zugewiesen*) und **Sprint** (alle, einer oder *Ohne Sprint*).
- **Ordnen nach:** *Status* (erst In Arbeit, dann Review, To-do, Backlog, zuletzt Fertig), *Person* (ganz oben, was
  noch niemandem zugewiesen ist) oder *Sprint* (der laufende zuerst, Aufgaben ohne Sprint zuletzt).
- **Beschreibungen mit ausgeben** lässt sich abschalten, wenn die Liste kurz bleiben soll.
- **Überblick in jeder Datei:** Aufgaben gesamt, offen, fertig, je Status, nicht zugewiesen, überfällig, Aufwand in
  Punkten (offen und fertig) und – außer wenn im Team *Statistik pro Person* abgeschaltet ist – die Tabelle
  *Nach Person* mit offenen und fertigen Aufgaben je Mitglied.
- **Wer hat es erledigt:** Bei fertigen Aufgaben steht das Datum und der Name aus dem Verlauf – auch eine KI
  („Claude (Anna)“). Bei angefangenen steht *in Arbeit seit*.
- **Für KIs:** dieselbe Übersicht über REST (`GET /api/v1/tasks/export`, alle vier Formate) und über MCP
  (`incuzio_export_tasks`, als Text, CSV oder JSON).

---

## 12. Aktivität

Der Bereich **Aktivität** (unter *Einstellungen*) hat zwei Reiter: **Protokoll** – wer was getan hat – und **KI-Änderungen** –
was KIs geändert haben, zum Übernehmen oder Zurücknehmen ([Abschnitt 22](#22-ki-änderungen-vorschläge-übernehmen-rückgängig)).
Solange Vorschläge von KIs offen sind, steht ihre Zahl am Menüpunkt *Einstellungen* und am Reiter.

Das **Protokoll** zeigt, wer was getan hat – nach Tagen gruppiert und filterbar nach Art: **Aufgaben**,
**Sprints**, **Kommentare**, **Bereiche**, **Board-Änderungen**, **Team**. Handlungen über die API erscheinen als
„<Schlüsselname> (API)“, Handlungen von Claude als „Claude (für …)“.

- **Erfasst:** Mitglieder beigetreten/ausgetreten/entfernt; Bereiche angelegt/gelöscht; Aufgaben angelegt, verschoben,
  erledigt, vergeben, verknüpft, geändert, gelöscht; Sprints angelegt, gestartet, abgeschlossen; Berichte erstellt,
  gelöscht und das erste Fazit dazu (unter *Aufgaben*); Kommentare;
  Board-Änderungen **gebündelt** („hat 7 Elemente hinzugefügt“ – nach 25 s Ruhe, spätestens nach 120 s); Uploads über
  die API.
- **Nicht erfasst:** u. a. Umbenennungen, gelöschte Sprints und Kommentare, Rechteänderungen.
- Aufbewahrt werden etwa die letzten 3 000 Einträge pro Team.

---

## 13. Claude im Board-Chat

Oben rechts im Board öffnet **Claude** einen Chat. Alle im Bereich lesen mit und können mitschreiben; die Antwort
erscheint live.

- **Einrichten:** Ein Admin hinterlegt unter *Einstellungen → Integrationen → Claude im Board* einen Anthropic-API-Schlüssel
  (`sk-ant-…`, *Prüfen & speichern*; später testen, ersetzen, entfernen) und wählt das Modell (Claude Opus 5.5 –
  Standard, Sonnet 5.5, Haiku 5.5). Die Seite zeigt den Verbrauch der letzten 30 Tage. Abgerechnet wird über das
  Anthropic-Konto des Schlüssels. Der Schlüssel liegt verschlüsselt (AES-256-GCM) in der Datenbank. Ohne Team-Schlüssel
  gilt, falls gesetzt, der Server-Schlüssel `ANTHROPIC_API_KEY`.
- **Mehrere Unterhaltungen** pro Bereich (Auswahl oben im Chat, die 40 neuesten; Titel = erste Zeile;
  *Neue Unterhaltung*). Löschen darf, wer sie begonnen hat, und Admins. Eine laufende Antwort lässt sich abbrechen.
- Jede Nachricht bekommt automatisch Kontext mit: wer schreibt, Uhrzeit, Team, Bereich und die aktuelle Auswahl
  (bis 40 Elemente). Claude antwortet in der Sprache der Nachricht.
- **Bezug:** Was vor dem Schreiben ausgewählt ist, geht als Bezug mit („mach aus diesen Notizen Aufgaben“).
- **Claude kann:** Board und Aufgaben lesen, Bilder ansehen (PNG, JPEG, GIF, WebP bis 7 MB; höchstens 20 Bilder bzw.
  24 MB pro Unterhaltung), Elemente anlegen (mit Titel, Beschreibung, Link), ändern, verschieben, anordnen, verbinden,
  Diagramme und ER-Modelle zeichnen, aufräumen (auch mit Farben), Gruppen bilden, Aufgaben anlegen/ändern und mit
  Elementen verknüpfen, Sprints anlegen, die Aktivität auswerten, Berichte erstellen und lesen und ein Fazit
  hineinschreiben („Erstelle den Sprint-Bericht und schreib ein Fazit“).
- **Im Notizbuch** sitzt der Chat neben der Seite. Claude weiß, welche Seite offen ist („fass diese Seite zusammen“),
  liest, durchsucht und schreibt Seiten (neue Seiten, Text anhängen oder ersetzen) und verknüpft Aufgaben mit Seiten
  (Abschnitt 32).
- **Claude kann nicht:** löschen (ein Missverständnis im Chat soll keine Arbeit vernichten – auch keine Berichte),
  kommentieren, Bereiche anlegen, Dateien hochladen oder von Web-Adressen holen, Videos und andere Dateien öffnen.
- Werkzeuge im Chat (41): `get_briefing`, `search_items`, `get_overview`, `read_board`, `get_item`,
  `get_knowledge_graph`, `get_structure`, `view_image`, `create_items`, `update_items`, `move_items`,
  `arrange_items`, `create_diagram`, `tidy_board`, `group_items`, `create_er_model`, `list_tasks`, `create_tasks`,
  `update_tasks`, `save_sprint`, `list_timeline`, `save_events`, `get_activity`, `get_stats`, `mark_working`,
  `end_working`, `lookup_file`, `get_code_map`, `list_code`, `read_code`, `list_repos`, `update_repo`,
  `list_reports`, `get_report`, `create_report`, `update_report`, `list_pages`, `read_page`, `search_pages`,
  `create_pages`, `update_page`.
- Grenzen: Nachrichten bis 8 000 Zeichen, 40 Nachrichten pro Person in 10 Minuten, höchstens 3 Antworten gleichzeitig
  pro Team, bis zu 24 Werkzeug-Schritte pro Antwort.
- **Datenschutz:** Chat-Nachrichten und die Board-Inhalte, die Claude dafür liest, gehen an Anthropic.

---

## 14. Integrationen: API-Schlüssel, MCP, Discord

Die Seite **Integrationen** (unter *Einstellungen*) sehen alle. **Deine KI verbinden** ist für jede Person da; Claude im Board, Discord und
API-Schlüssel richten nur Besitzer und Admins ein.

### Deine KI verbinden (eigener KI-Zugang)

Jede Person kann ihre eigene KI (Claude Code, Codex, claude.ai, Cursor …) mit ihrem **eigenen Konto** verbinden – ohne
Schlüssel. Die KI arbeitet dann mit den Rechten ihres Menschen, und in der Aktivität steht „Claude (Anna)“.

- **Claude Code mit Plugin (empfohlen):** Auf einem eigenen Server zuerst die Adresse setzen, sonst verbindet sich das
  Plugin mit der gehosteten Instanz `https://app.incuzio.com`: `export INCUZIO_URL=https://incuzio.example.com`
  (PowerShell: `$env:INCUZIO_URL = "https://incuzio.example.com"`), ohne `/mcp` am Ende, und Claude Code aus diesem
  Terminal starten. Damit es dauerhaft gilt, gehört die Zeile ins Shell-Profil (mehr dazu in
  [`claude-plugin/README.md`](../claude-plugin/README.md#server-address)). Die Seite *Integrationen* zeigt die Zeile
  mit der richtigen Adresse zum Kopieren. Dann im Ordner des Repos
  `claude plugin marketplace add IboKrb/incuzio` und
  `claude plugin install incuzio@incuzio --scope project`, dann in Claude Code `/mcp` → *plugin:incuzio:incuzio* →
  *Authenticate*. Das Plugin gibt Claude zu Beginn jeder Sitzung den Hinweis, das Briefing zu holen und vor Änderungen
  nachzuschlagen, wozu eine Datei gehört. Dazu kommen vier Befehle: `/incuzio:landkarte` (Code-Landkarte des Repos aufs
  Board zeichnen), `/incuzio:ablauf` (einen Vorgang oder eine Tour als abspielbaren Ablauf zeichnen),
  `/incuzio:projektkarte` (`PROJECT_MAP.md` im Repo erzeugen) und `/incuzio:abschluss`
  (zurückschreiben, was sich geändert hat und was gelernt wurde). `--scope project` schaltet es nur für dieses Repo ein.
  Die Quelle liegt im Ordner `claude-plugin/` dieses Projekts.
- **Claude Code ohne Plugin:** einmal `claude mcp add --transport http incuzio https://incuzio.example.com/mcp`
  ausführen, dann in Claude Code `/mcp` → *incuzio* → *Authenticate*. Der Browser öffnet sich.
- **Codex (OpenAI):** `codex mcp add incuzio --url https://incuzio.example.com/mcp`, dann `codex mcp login incuzio` –
  der Browser öffnet sich. Damit Codex das Board von sich aus nutzt, kommt die Vorlage `codex/AGENTS.md` als
  `AGENTS.md` in den Wurzelordner des Repos (in der App: *Vorlage für AGENTS.md kopieren*). Schritt für Schritt:
  [`CODEX.md`](CODEX.md). In der Aktivität steht dann „Codex (Anna)“.
- **claude.ai:** Einstellungen → Konnektoren → *Eigenen Konnektor hinzufügen* → Adresse `https://incuzio.example.com/mcp`.
- **Im Browser** (Seite „… möchte mit deinem Konto auf Incuzio arbeiten“): Team wählen, wahlweise **Darf Elemente
  löschen** ankreuzen (von Haus aus aus), *Erlauben*. Unten steht, wohin es danach zurückgeht – bei Claude Code „zu
  diesem Gerät (localhost)“. Wer nicht angemeldet ist, meldet sich vorher an.
- **Eine Verbindung gilt für ein Team.** Für ein zweites Team verbindet man die KI ein zweites Mal.
- **Unter Integrationen** stehen die eigenen Verbindungen mit „zuletzt aktiv“, Schalter *Darf löschen* und *Trennen*.
  Admins sehen und trennen auch die Verbindungen der anderen. Trennen wirkt sofort; was die KI angelegt hat, bleibt.
- Verlässt jemand das Team, endet der Zugang seiner KI automatisch.
- Technisch: OAuth 2.1 nach der MCP-Spezifikation (Registrierung, PKCE, Zugangs-Schlüssel 1 Stunde, automatische
  Erneuerung; erst nach 60 Tagen ohne Nutzung muss man sich neu anmelden). Gespeichert werden nur Prüfsummen. Verbinden, Trennen und Lösch-Erlaubnis stehen in der Aktivität.

### Projekt-Briefing für KIs

Damit eine KI ohne Nachfragen loslegen kann, gibt es das **Briefing**: Ein Aufruf liefert den Überblick über das
ganze Projekt, kompakt genug, dass keine KI große Bereiche ganz lesen muss.

- **Inhalt:** Projektbeschreibung, aktuelles Ziel (laufender Sprint, nächster Meilenstein, Ziele/Features in Arbeit),
  Aufbau (Elemente je Art aus der Struktur, z. B. Anwendungen, Module, Schnittstellen), offene und getroffene
  Entscheidungen, Begriffe, Regeln und Hinweise, alle Bereiche mit ihren Rahmen und die letzten Änderungen.
- **Prüfstand:** Zu jedem Eintrag steht *geprüft*, *ungeprüft (KI)*, *seit Prüfung geändert* oder *Prüfung veraltet*,
  oben eine Zählung für alles.
- **Projektbeschreibung:** Besitzer und Admins tragen unter **Einstellungen → Allgemein → Worum es geht** ein paar Sätze ein:
  was ihr baut, für wen, womit. Sie steht ganz oben im Briefing.
- **Zusammenfassungen:** Die Beschreibung eines Rahmens (Detail-Leiste) ist seine Zusammenfassung. Das Briefing
  zeigt sie, nennt Rahmen ohne Zusammenfassung und merkt an, wenn sich der Inhalt seit der Zusammenfassung geändert
  hat. KIs sind angehalten, fehlende Zusammenfassungen zu schreiben.
- **Abrufen:** MCP `incuzio_get_briefing` (Claude im Board-Chat hat es auch), REST `GET /api/v1/briefing`
  (JSON, mit `?format=text` als Markdown). Dazu `incuzio_search_items` bzw. `GET /api/v1/search` (Suche über alle
  Bereiche nach Text, Art und Status) und `incuzio_get_item`, das jetzt auch die Verbindungen eines Elements und
  seinen Rahmen nennt.
- **Zusammenhänge:** `incuzio_get_knowledge_graph` bzw. `GET /api/v1/graph` zeigt, wie die Bausteine aller Bereiche
  über ihre Pfeile zusammenhängen – im Überblick, rund um ein Element oder als Weg zwischen zweien (Abschnitt 29).
- **Datei → Baustein:** `incuzio_lookup_file` bzw. `GET /api/v1/lookup?path=…` schlägt Dateien aus dem Code über die
  Felder vom Typ *Code-Verweis* nach (etwa *Code-Pfad* bei Modulen, mehrere Pfade mit Komma, Ordner mit `/` am Ende):
  Baustein, Rahmen, Verbindungen, Regeln und Entscheidungen dazu, offene Aufgaben und wer dort gerade arbeitet. Auch
  absolute Pfade gehen. Bei mehreren Repos nennt der Pfad das Repo (`api:server/auth.ts`), oder `repo` gilt für alle
  Pfade ohne Angabe (Abschnitt 31).
- **Projektkarte fürs Repo:** `incuzio_get_project_map` bzw. `GET /api/v1/project-map` liefert `PROJECT_MAP.md`:
  das Briefing plus eine Tabelle „Datei → Baustein“. Die Datei wird nur erzeugt, nie von Hand bearbeitet. Mit `repo`
  enthält sie nur die Verweise in dieses Repo – die passende Datei für genau dieses Repo; ohne `repo` alle Verweise,
  bei mehreren Repos mit einer Spalte *Repo*.

### API-Schlüssel

- *Neuer Schlüssel* mit Namen (bis 40 Zeichen, z. B. „Build-Bot“) – der Schlüssel (`qb_` + 40 Zeichen) wird **nur einmal**
  angezeigt; danach sieht man nur noch den Anfang und wann er zuletzt benutzt wurde. Höchstens 20 Schlüssel pro Team.
  Ein Schlüssel gehört zum Team und hat Zugriff auf alle Bereiche, Aufgaben und Sprints des Teams.
- **Darf löschen** ist von Haus aus **aus**. Nur mit diesem Schalter darf der Schlüssel Elemente löschen; Gelöschtes
  liegt **30 Tage im Papierkorb** des Bereichs und lässt sich zurückholen. Auch Berichte löscht ein Schlüssel nur mit
  diesem Schalter – dort endgültig, ohne Papierkorb. Bereiche, Aufgaben, Sprints und Kommentare kann die API nicht
  löschen.
- Schlüssel lassen sich jederzeit **entfernen** (sofort ungültig). Die Seite zeigt Beispiele mit dem eigenen Schlüssel
  zum Kopieren (curl, Claude Code, MCP-Konfiguration).

### REST-API

- Basis: `https://incuzio.example.com/api/v1`, Anmeldung mit `Authorization: Bearer qb_…` (oder Header `X-API-Key: qb_…`),
  höchstens 240 Anfragen pro Minute und Schlüssel.
- Abrufe von Web-Adressen (Datei von URL) gehen nur an öffentliche Adressen über http/https auf Port 80/443; interne
  Adressen und Umleitungen dorthin lehnt der Server ab.
- Selbstauskunft ohne Schlüssel: `GET /api/v1/endpoints` (alle Endpunkte mit Beschreibung, Parametern, curl-Beispiel,
  Beispielantwort) und `GET /api/v1/openapi.json` (OpenAPI 3.1).
- Vollständige Referenz: [`API.md`](../API.md).

### MCP (Model Context Protocol)

- Adresse `https://incuzio.example.com/mcp`, Streamable HTTP (zustandslos). Anmeldung entweder mit dem eigenen Konto
  (OAuth, siehe *Deine KI verbinden*) oder mit einem Team-Schlüssel als Bearer-Header.
- Alle Werkzeuge beginnen mit `incuzio_`; der Server liefert beim Verbinden eine Arbeitsanleitung mit.
- Einrichten, z. B. in Claude Code:
  `claude mcp add --transport http incuzio https://incuzio.example.com/mcp --header "Authorization: Bearer qb_…"`
  oder als JSON (`mcpServers` mit `type: "http"`, `url`, `headers`); Clients ohne HTTP-Unterstützung über `mcp-remote`.
- Vollständige Referenz mit allen Werkzeugen und Parametern: [`MCP.md`](../MCP.md).

**Was ein Agent über API/MCP kann** (Auswahl – Details in API.md/MCP.md):

| Bereich | Fähigkeiten |
|---|---|
| Orientieren | Überblick über Team, Bereiche, Mitglieder, Sprints; **Karte** eines Bereichs (Rahmen mit Inhalt, freie Flächen, auch als Text); Elemente lesen und suchen; ein Element mit Kommentaren und verknüpften Aufgaben; Bilder ansehen; **Wissensgraph** (Überblick, Umgebung eines Elements, Weg zwischen zweien) |
| Anlegen | Notizen, Texte, Checklisten, Rahmen, Formen, Links – mit **Titel, Beschreibung, Link** – frei, in einen Rahmen oder **neben** ein Element (`rightOf`, `leftOf`, `above`, `below`), samt Verbindungen |
| Diagramme | ganze Abläufe, User-Flows, Architekturen aus Knoten und Kanten mit automatischer Anordnung (Gruppen, Bahnen) |
| ER-Modelle | Tabellen mit Spalten und Schlüsseln oder direkt aus SQL; Beziehungen mit Kardinalität; Spalten und Kardinalität später ändern |
| Ändern | Text, Titel, Beschreibung, Link, Farbe, Checklisten-Einträge, Größe, Position; Tabellen-Name und -Felder |
| Ordnen | verschieben (neben ein Element, in einen Rahmen, um ein Stück), anordnen (Raster/Reihe/Spalte), **aufräumen** (auch mit Farben), **Gruppen** bilden |
| Verbindungen | ziehen, umhängen, beschriften, gestrichelt, gerade/rechtwinklig, **eigene Knicke** (`bends`), Kardinalität (ER) |
| Dateien | hochladen (REST, multipart), von einer Web-Adresse holen (bis 50 MB), herunterladen |
| Kommentare | Elemente kommentieren |
| Aufgaben | lesen (mit verknüpften Elementen), anlegen (mit Elementen verknüpft), ändern, **Elemente nachträglich verknüpfen/lösen** |
| Sprints | anlegen, ändern, starten, abschließen |
| Notizbücher | Notizbuch anlegen (`kind: notebook`), Seiten auflisten, lesen (auch als Markdown), durchsuchen, anlegen (mit Unterseiten in einem Zug), ändern oder ergänzen (`append`, `prepend`) mit Schutz vor dem Überschreiben fremder Änderungen (`if_version`), verschieben, löschen (nur mit Erlaubnis), zurückholen |
| Berichte | Sprint-Bericht, Wochenstatus und Projektstand erstellen, frühere auflisten und lesen (Markdown oder Rohdaten als JSON, über REST auch als PDF), umbenennen, **Fazit schreiben**, löschen (nur mit Erlaubnis) |
| Bereiche | anlegen, umbenennen |
| Export | Bereich oder Auswahl als PNG, PDF, SVG, JSON |
| Papierkorb | löschen (nur mit Erlaubnis), Papierkorb ansehen, zurückholen |
| Aktivität | Protokoll lesen |

### Discord

Webhook unter *Discord-Benachrichtigungen* hinterlegen (nur echte `https://discord.com/api/webhooks/…`-Adressen; danach
nur noch gekürzt angezeigt) und wählen, was gemeldet wird: Aufgaben, Sprints, Kommentare, Bereiche, Team (von Haus aus
an) und Board-Änderungen (von Haus aus aus). Gemeldet wird, was auch in der Aktivität steht, mit Link „In Incuzio
öffnen“. *Verbindung testen* schickt eine Probenachricht. Andere Integrationen gibt es nicht.

---

## 15. Alle Tastenkürzel

| Taste | Wirkung |
|---|---|
| V · H · N · T · C · R · A · L · P · E · F · D | Werkzeuge: Auswählen, Verschieben, Notiz, Text, Checkliste, Form, Pfeil, Linie, Stift, Radierer, Rahmen, Tabelle |
| O | Ebenen-Leiste ein/aus |
| Doppelklick (leere Fläche) | neue Notiz |
| Doppelklick (Element) / Enter | bearbeiten bzw. öffnen |
| Klick in einen Rahmen | ganze Gruppe wählen; noch ein Klick: Element darin |
| Strg + Klick | Element in einer Gruppe direkt wählen |
| Umschalt + Klick | zur Auswahl hinzufügen / entfernen |
| Esc | Bearbeiten beenden → vom Element zur Gruppe → Auswahl aufheben; schließt auch die Großansicht und wechselt zum Auswählen |
| Entf / Rücktaste | Auswahl löschen |
| Pfeiltasten | 1 px verschieben (mit Umschalt 10 px) |
| Strg + Z · Strg + Y · Strg + Umschalt + Z | rückgängig · wiederholen · wiederholen |
| Strg + A | alles auswählen |
| Strg + C · Strg + X · Strg + V | kopieren · ausschneiden · einfügen (auch Bilder, Links, Text, SQL) |
| Strg + D | duplizieren |
| Strg + G · Strg + Umschalt + G | gruppieren · Gruppe auflösen |
| Strg beim Ziehen | Einrasten kurz abschalten |
| Umschalt beim Pfeil-Ziehen | Pfeil in 45°-Schritten (lose Enden) |
| Umschalt + 1 | alles zeigen |
| Strg + 0 · Strg + Plus · Strg + Minus | Zoom 100 % · vergrößern · verkleinern |
| Mausrad · Leertaste + Ziehen · mittlere Maustaste | zoomen · Fläche verschieben · Fläche verschieben |
| Enter in einzeiligen Feldern | fertig bzw. nächster Eintrag (Titel, Checklisten-Einträge, Tabellen-Felder) |
| Enter in Notizen und Texten | neue Zeile; fertig mit Esc oder Klick daneben |
| Wissensgraph: + · − · 0 | vergrößern · verkleinern · alles zeigen |
| Wissensgraph: Pfeiltasten | Fläche verschieben (in der Suche: Treffer wählen) |
| Wissensgraph: Enter · Doppelklick | ausgewähltes Element auf dem Board öffnen (in der Suche: Treffer übernehmen) |
| Wissensgraph: Umschalt + Klick | Weg vom ausgewählten zum angeklickten Element |
| Wissensgraph: Esc | erst den Weg schließen, dann die Auswahl aufheben |
| Neuer Bericht: Enter (im Titel oder in der Sprint-Auswahl) · Strg + Enter (im Fazit) | Bericht erstellen |
| Bericht, Fazit bearbeiten: Strg + Enter · Esc | Fazit speichern · Bearbeiten abbrechen (die Änderung wird verworfen) |
| Notizbuch: Strg + S · Strg + K | sofort speichern · Link einfügen |
| Notizbuch: `#` `##` `###` · `-` `*` · `1.` · `[]` · `>` · ```` ``` ```` + Leertaste am Zeilenanfang | Überschrift 1–3 · Aufzählung · nummerierte Liste · Checkliste · Zitat · Codeblock |
| Notizbuch: Tab · Umschalt + Tab (in einer Liste) | Punkt einrücken · ausrücken |
| Notizbuch: Tab · Umschalt + Tab · Enter (in einer Tabelle) | nächste Zelle · vorige Zelle · Zelle darunter (in der letzten Zeile jeweils mit neuer Zeile) |
| Notizbuch: Strg + Klick auf einen Link | Link öffnen (`[[Titel]]` einer fehlenden Seite legt sie an) |

(Auf dem Mac jeweils Cmd statt Strg.)

---

## 16. Grenzen und Limits

| Was | Grenze |
|---|---|
| Elemente pro Bereich | 8 000 |
| Daten eines Elements | 400 KB |
| Live-Verbindung | 2 000 Änderungen pro Nachricht, 4 MB pro Nachricht |
| Bereiche über die API | 200 pro Team |
| API-Schlüssel | 20 pro Team |
| Rollen im Team | 8 pro Person, je 30 Zeichen |
| Kommentar | 2 000 Zeichen |
| Link-Vorschauen (App) | 120 pro Person in 10 Minuten |
| Datei-Upload | `MAX_UPLOAD_MB`, Standard 200 MB |
| Datei von Web-Adresse (API/MCP) | 50 MB, 45 s, 30 Abrufe pro Minute und Schlüssel; nur öffentliche Adressen (Ports 80/443) |
| REST-API | 240 Anfragen pro Minute und Schlüssel |
| Export über die API (Bereiche, Aufgaben, Berichte als Markdown oder PDF) | zusammen 20 pro Minute und Schlüssel (in der App je Art 30 pro Minute und Person) |
| Claude-Chat | 40 Nachrichten pro Person in 10 Minuten; Bilder bis 7 MB, 20 Bilder bzw. 24 MB pro Unterhaltung |
| Anmelden | 30 Versuche pro 10 Minuten und Adresse, 10 pro Konto |
| Registrieren | 15 pro Stunde und Adresse |
| Papierkorb (nur API/MCP-Löschungen) | 30 Tage, wird alle 6 Stunden aufgeräumt |
| Rückgängig im Web | 300 Schritte, nur eigene, bis zum Neuladen |
| Texte über die API | Inhalt 4 000 Zeichen; Beschreibung 5 000 Zeichen beim Anlegen, 4 000 beim Ändern; Titel 200 |
| Wissensgraph | App bis 5 000 Elemente (die am stärksten verbundenen zuerst); API/MCP Standard 200, höchstens 2 000 je Abruf; Umgebung 1–3 Schritte; Weg höchstens 8 Schritte; REST `/graph` 30 Abrufe pro Minute und Schlüssel; „gleicher Name“ nur bei Namen ab 3 Zeichen, die höchstens 8-mal vorkommen |
| Repos im Projekt (GitHub) | `GITHUB_MAX_REPOS`, Standard 12; Kurzname 2–30 Zeichen (Kleinbuchstaben, Ziffern, `-`, `_`), Beschreibung 200 Zeichen; je Repo bis zu 8 frühere Namen gemerkt |
| Code-Landkarten | gleichzeitig eingelesen werden `CODEMAP_BUILD_SLOTS` Karten (Standard 2), weitere warten; nach einem Push neu eingelesen nur, wenn jemand sie in den letzten 14 Tagen angesehen hat; Branch-Karten: 6 je Repo, 12 je Team |
| Mehrere Repos | Suche „in allen Repos“: höchstens 8 Repos, je Art 12 Treffer pro Repo; Branch-Abgleich mit GitHub höchstens 4 Repos auf einmal, je Repo höchstens einmal pro Minute |
| Notizbücher | 1 000 Seiten je Notizbuch, drei Ebenen; Titel 200 Zeichen, Text 100 000 Zeichen; 60 neue Seiten pro Minute und Person bzw. Schlüssel; über API/MCP höchstens 20 Seiten auf einmal anlegen und 50 löschen; Suche Standard 30, höchstens 100 Treffer; 50 frühere Fassungen je Seite; Papierkorb 30 Tage; KI-Werkzeuge geben höchstens 40 000 Zeichen auf einmal zurück |
| Berichte | 500 pro Team; Titel 120 Zeichen, Fazit 4 000 Zeichen; 20 neue pro Minute und Person bzw. Schlüssel; Wochenstatus höchstens zwei Jahre zurück; im Bericht je Liste höchstens 300 Aufgaben, 100 Änderungen im Sprint, 12 Protokolleinträge, 30 Entscheidungen der Woche bzw. 15 offene, 5 Termine, 10 Ziele/Features; über die API höchstens 20 auf einmal löschen, Listen 1–100 Berichte je Abruf (Standard 30) |

---

## 17. Datenmodell

### Elemente

Jedes Element auf einem Board ist ein **Item**:

```json
{ "id": "Nt5wQ8rLp2Xc", "type": "note", "x": 120, "y": 80, "w": 200, "h": 160, "z": 12, "data": { … } }
```

- `x`, `y` = linke obere Ecke in Board-Pixeln (y wächst nach unten), `w`, `h` = Größe, `z` = Ebene (Rahmen liegen
  immer hinter allem anderen).
- Änderungen laufen live als kleine Operationen über den WebSocket: `put` (neu/ersetzen), `patch` (Felder ändern),
  `del` (löschen); der Server prüft, speichert und verteilt sie.

**Gemeinsame Felder in `data`:** `title` (Titel in den Details; bei Rahmen/Checklisten die Überschrift), `desc`
(Beschreibung), `link` (hinterlegter Link), `cc` (Anzahl Kommentare), `tc` (Anzahl verknüpfter Aufgaben),
`via` (`claude` oder `api`, wenn so angelegt), aus der Struktur `role` (ID der Element-Art), `props` (Felder
nach Feld-ID), `state` (ID des Status), bei Linien `rel` (ID der Verbindungs-Art), dazu `verified`
(`{ by, name, at }` – von wem und wann geprüft) und `aiEdit` (Zeitpunkt der letzten inhaltlichen Änderung durch eine KI).

Außerhalb von `data` merkt sich die Datenbank je Element `content_at`, `content_by` und `content_actor`: wann und
von wem der **Inhalt** zuletzt geändert wurde (Verschieben, Größe und Pfeil-Wege zählen nicht). `content_at` ist die
**Version**, die KIs als `if_version` mitschicken.

| Typ | Felder in `data` |
|---|---|
| `note` | `text`, `color` (Pastell: yellow, orange, red, pink, purple, blue, teal, green, gray) |
| `text` | `text`, `size` (16/24/40/64 …), `color` (`auto` oder Farbton) |
| `shape` | `kind` (`rect`, `ellipse`, `diamond`), `text`, `color` |
| `checklist` | `title`, `items` (`[{ id, text, done }]`) |
| `frame` | `title`, `color` |
| `line` | `a`, `b` (Enden relativ zu x/y), `from`, `to` (IDs angedockter Elemente), `arrow`, `color`, `width`, `dash`, `title` (Beschriftung), `route` (`elbow` = rechtwinklig), `pts` (Eckpunkte relativ), `bends` (selbst gesetzte Knicke, x/y abwechselnd relativ zu x/y der Linie; API und MCP nehmen und liefern sie in Board-Koordinaten), `flow`, `bend` |
| `line` als ER-Beziehung | zusätzlich `cardA`, `cardB` (`one`, `zero-one`, `one-many`, `zero-many`, `many` – Ende bei `from` bzw. `to`), `notation` (`crow`, `chen`, `minmax`), `fromField`, `toField` (IDs der Felder, an deren Zeile die Beziehung andockt) |
| `entity` | `name`, `color`, `fields` (`[{ id, name, type, pk?, fk?, nn?, uq?, ref? }]` – `ref` = „tabelle.feld“) |
| `draw` | `pts` (Punkte), `color`, `size`, `marker` (Textmarker) |
| `image` | `fileId` (Upload) oder `src` (Web-Adresse), `name`, `mime` |
| `video` | `fileId`, `name`, `loop` |
| `file` | `fileId`, `name`, `mime`, `size` |
| `link` | `url`, `title`, `description`, `image`, `site` (Vorschau) |
| `embed` | `url`, `provider` (`youtube`, `vimeo`, `spotify`, `sketchfab`, `figma`, `soundcloud`), `key`, `title` |

**Gruppen** sind keine eigenen Datensätze: Ein Element gehört zur Gruppe des kleinsten Rahmens, in dem seine Mitte liegt;
ein Rahmen gehört zu einem größeren, wenn er ganz darin liegt.

Der **Wissensgraph** speichert nichts; er wird bei jedem Abruf aus Elementen und Pfeilen gebildet (Knoten-ID
`boardId:itemId`, weil Element-IDs nur innerhalb eines Bereichs eindeutig sind). Der Papierkorb zählt nie mit.

### Aufgaben und Sprints

- **Aufgabe:** `title`, `description`, `status` (`backlog`, `todo`, `doing`, `review`, `done`), `priority` (`low`,
  `medium`, `high`), `label`, `assignee` (Nutzername), `dueDate` (JJJJ-MM-TT), `effort` (1, 2, 3, 5, 8 oder leer),
  `startedAt` und `doneAt` (Zeitpunkte, vom Server gesetzt; `doneAtGuessed`, wenn nachgetragen), `sprint`,
  verknüpfter Bereich und **Referenzen** auf Board-Elemente (Bereich + Element-ID).
- **Aufgaben-Verlauf:** Tabelle `task_history` – je Statuswechsel `from_status`, `to_status`, Person (`user_id`,
  `actor`) und Zeitpunkt.
- **Struktur:** Tabelle `structures` – je Team die Struktur als JSON (Arten, Verbindungs-Arten, Status) mit `version`.
  Fehlt die Zeile, gilt die Vorlage *Software-Projekt*.
- **Sprint:** `name`, `goal`, `startDate`, `endDate`, `status` (`planned`, `active`, `done`).
- **Ereignis (Zeitstrahl):** `title` (≤120), `kind` (`milestone` = ein Tag, `event` = Termin/Zeitraum),
  `date` und optional `endDate` (JJJJ-MM-TT, Ende nicht vor Start), `color` (Farbton), `description` (≤2000).
  REST: `GET /api/v1/timeline`, `GET/POST /api/v1/events`, `PATCH /api/v1/events/:id`,
  `DELETE /api/v1/events/:id` (nur mit Lösch-Erlaubnis). MCP: `incuzio_list_timeline`,
  `incuzio_save_events`, `incuzio_delete_events` (nur mit Lösch-Erlaubnis). Claude im Chat: lesen und
  eintragen, nicht löschen.

### GitHub und mehrere Repos

- **Repos:** Tabelle `github_repos` – je freigegebenem Repo Name, Hauptzweig, Dateiliste und von welchem GitHub-Konto es
  kommt. Einstellungen je Repo in `github_repo_settings`: Kurzname (`alias`), `role`, `about` (ein Satz), `active`
  (gehört zum Projekt), `ai_access` (KIs dürfen es lesen) und `former_names` (frühere Namen, damit alte Verweise
  weiter passen). Das Haupt-Repo steht als `primary_repo_id` in `github_installs`, weitere GitHub-Konten in einer
  eigenen Tabelle.
- **Branches, Änderungen, Landkarten** hängen je Zeile an `repo_id`. Verlässt ein Repo das Projekt (abgewählt, Konto
  entfernt, auf GitHub nicht mehr freigegeben), bleiben diese Zeilen liegen und werden beim Lesen ausgeblendet; kommt das
  Repo zurück, sind sie wieder da. Nur **Trennen** vergisst alles.
- **Code-Verweise** stehen weiter als Text in den Feldern vom Typ *Code-Verweis* – bei mehreren Repos auf Wunsch mit
  Kurznamen davor (`api:server/auth.ts`). Code-Karten merken sich in `data.code` den Pfad und in `data.code.repo` den
  vollen Namen des Repos (`studio/api`); Incuzio liest dieses Feld und sucht den Pfad zuerst dort, wenn der Pfad selbst
  kein Repo nennt.
- **Auswahl-Werte der Vorlagen** sind gespeicherte Kennungen (auf Deutsch, etwa `entschieden`, `Kritisch`); angezeigt
  werden sie in der Sprache des Lesers (Abschnitt 19).

### Berichte

- **Bericht:** Tabelle `reports` – je Bericht `kind` (`sprint`, `weekly`, `project`), `title` (leer = automatischer
  Titel in der Sprache des Lesers), `note` (Fazit, Markdown) mit `note_by` und `note_at`, `params` (die aufgelösten
  Einstellungen: Sprint-ID, Montag der Woche, Zeitzone), `period_from`/`period_to` (JJJJ-MM-TT), `sprint_id`,
  `created_by` (Nutzer-ID; leer bei einem Team-Schlüssel), `actor` (Name wie „Anna“, „Claude (Anna)“ oder
  „Build-Bot (API)“), `via` (`app`, `chat` = Claude im Board-Chat, `api`) und `facts`.
- **Fakten** (`facts`): die beim Erstellen eingefrorenen Daten als JSON mit Versionsnummer `v` – nur Zahlen, Tage,
  Titel, Namen und Kennungen wie `doing`, keine fertigen Sätze. Sie werden nie neu gerechnet. Überschriften, Sätze und
  Datumsformat entstehen erst beim Anzeigen oder Herunterladen in der Sprache des Lesers.
- **Sprint-Schnappschüsse:** Tabelle `sprint_snapshots` – je Sprint höchstens zwei Zeilen, `phase` `start` (beim
  Starten, nur wenn der Sprint dann Aufgaben hat; ein zweiter Start überschreibt ihn nicht) und `end` (beim
  Abschließen; erneutes Abschließen ersetzt ihn; hat der Sprint dann keine Aufgaben, entfällt `end`, auch ein älteres).
  `tasks` ist die Liste der Aufgaben im Sprint (ID, Nummer, Titel,
  Status, Aufwand, ID der zuständigen Person, erledigt am). Zurück in die Planung löscht beide.
- **Was mit was verschwindet:** Wird ein Team gelöscht, gehen seine Berichte und Schnappschüsse mit. Wird ein Sprint
  gelöscht, verschwinden seine Schnappschüsse; Berichte über ihn bleiben vollständig, weil ihre Fakten Name, Ziel,
  Zeitraum und Aufgaben selbst enthalten. Gelöschte Aufgaben bleiben in alten Berichten stehen (Abschnitt 30).
- REST: `GET/POST /api/v1/reports`, `GET/PATCH/DELETE /api/v1/reports/:id` (`?format=json|md|pdf` beim Lesen;
  Löschen nur mit Lösch-Erlaubnis). MCP: `incuzio_list_reports`, `incuzio_get_report`, `incuzio_create_report`,
  `incuzio_update_report`, `incuzio_delete_reports` (nur mit Lösch-Erlaubnis).

### Notizbücher

- **Art des Bereichs:** Spalte `kind` in `boards` – `canvas` (Standard, auch für alle älteren Bereiche) oder `notebook`.
- **Seite:** Tabelle `pages` – `title`, `body` (der Text als Markdown), `parent_id` (übergeordnete Seite, leer = oberste
  Ebene), `position` (Reihenfolge unter Geschwistern), `version` (wächst mit jeder Änderung von Titel oder Text; Grundlage
  für `if_version`), `created_by`, `content_by`/`content_actor`/`content_ai` (wer zuletzt geschrieben hat und ob das eine
  KI war). Gelöschte Seiten tragen `deleted_at`, `deleted_by` und `deleted_batch` (was in einem Zug gelöscht wurde,
  kommt zusammen zurück) und verschwinden nach 30 Tagen endgültig.
- **Frühere Fassungen:** Tabelle `page_versions` – Titel, Text, wer und wann; die letzten 50 je Seite.
- **Aufgaben an Seiten** stehen in derselben Tabelle `task_refs` wie Aufgaben an Elementen (`item_id` = ID der Seite).
- REST: `GET/POST /api/v1/boards/:boardId/pages`, `GET/PATCH/DELETE /api/v1/boards/:boardId/pages/:pageId`,
  `POST /api/v1/boards/:boardId/pages/:pageId/restore`, `GET /api/v1/pages/search`. MCP: `incuzio_list_pages`,
  `incuzio_read_page`, `incuzio_search_pages`, `incuzio_create_pages`, `incuzio_update_page`, `incuzio_delete_pages`
  (nur mit Lösch-Erlaubnis), `incuzio_restore_page`.

---

## 18. Betrieb

- Läuft als ein Node.js-Prozess (Express, WebSocket, SQLite über `node:sqlite`), im Docker-Image auf Port 3000. Das
  Image baut das `Dockerfile` im Repo. Wo und wie du es startest, ist dir überlassen (Docker, Coolify, …); wichtig ist
  nur ein **dauerhaftes Volume auf `/data`**, sonst sind die Daten beim nächsten Neustart weg.
- **Einstellungen** kommen als Umgebungsvariablen (Tabelle unten) – trag sie bei deinem Hoster ein. Eine Vorlage mit
  Erklärungen liegt in `.env.example`.
- **Daten** liegen in `DATA_DIR` (`/data` im Container): `incuzio.db` (SQLite samt `-wal`/`-shm`; ältere
  Installationen mit `questboard.db` laufen weiter), `uploads/` und `secret.key` (Schlüssel für hinterlegte
  Zugangsdaten). Beim Start nennt der Server die benutzte Datenbank-Datei. Liegen `incuzio.db` und `questboard.db`
  beide da, nimmt er `incuzio.db` und warnt, dass `questboard.db` nicht benutzt wird.
- **Backup:** den ganzen Datenordner sichern.
- **Health-Check:** `GET /healthz`.

| Umgebungsvariable | Standard | Bedeutung |
|---|---|---|
| `PORT` | 4700 (Docker 3000) | Port |
| `DATA_DIR` | `./data` (Docker `/data`) | Datenbank und Uploads |
| `SIGNUP_MODE` | `open` | `open` oder `invite` (nur erstes Konto frei, dann Einladung) |
| `MAX_UPLOAD_MB` | 200 | Höchstgröße pro Upload |
| `PUBLIC_URL` | automatisch | öffentliche Adresse für Links in Discord und API-Antworten |
| `PRIVACY_URL` | leer (kein Link) | optional: Adresse der Datenschutzerklärung (nur `http`/`https`, sonst ignoriert und beim Start gewarnt). Die App verlinkt sie auf Anmeldung, Registrierung, Einladung, im Nutzermenü und auf dem Platzhalter von Einbettungen |
| `IMPRINT_URL` | leer (kein Link) | optional: Adresse des Impressums (nur `http`/`https`). Erscheint neben dem Datenschutz-Link auf Anmeldung, Einladung und im Nutzermenü. Mit `HOMEPAGE_HOSTS` leiten auch `/imprint` und `/impressum` der Startseite dorthin weiter (ohne `IMPRINT_URL`: 404) |
| `ANTHROPIC_API_KEY` | – | Claude-Schlüssel für alle Teams (ein Team-Schlüssel hat Vorrang) |
| `SECRET_KEY` | – | Geheimnis für die Verschlüsselung; sonst `secret.key` im Datenordner |
| `GITHUB_APP_…`, `GITHUB_WEBHOOK_SECRET` | – | GitHub-Anbindung (sechs Werte, optional) – siehe [GITHUB-EINRICHTEN.md](GITHUB-EINRICHTEN.md) |
| `GITHUB_MAX_REPOS` | 12 | optional: wie viele Repos höchstens zu einem Projekt gehören (Abschnitt 31) |
| `CODEMAP_BUILD_SLOTS` | 2 | optional: wie viele Code-Landkarten der Server gleichzeitig einliest; weitere warten |
| `HOMEPAGE_HOSTS` | leer (aus) | optional: Hostnamen mit Komma dazwischen, unter denen statt der App die Startseite aus `site/` erscheint (z. B. `incuzio.com,www.incuzio.com`). Dort zeigen `/privacy` und `/datenschutz` die Datenschutzerklärung; `/imprint` und `/impressum` führen zu `IMPRINT_URL`. Für einen eigenen Server meist nicht nötig |
| `APP_URL` | leer | nur mit `HOMEPAGE_HOSTS`: Wohin alle anderen Pfade dieser Hostnamen weiterleiten, z. B. `https://app.incuzio.com`. Ohne Angabe antworten sie mit 404 |
| `NODE_ENV` | – | `production` im Container |

Lokal entwickeln: `npm install`, `npm run dev` (http://localhost:4700). Prüfen: `npm run typecheck`, `npm test`.
`npm run docs` erzeugt `API.md`, `MCP.md` und `codex/AGENTS.md` neu (nicht von Hand bearbeiten).

**Mobil:** Auf schmalen Bildschirmen (unter etwa 920 / 860 / 700 px) rückt die Werkzeugleiste nach unten und die
Leisten rechts werden zu Blättern, die von unten aufgehen; Zoomen mit zwei Fingern. Die Oberfläche ist auf Deutsch.

---

## 19. Struktur des Teams (Element-Arten)

Die Struktur ist der **gemeinsame Wortschatz** eines Teams – für Menschen und für KIs. Sie legt fest, welche **Arten**
von Elementen es gibt (z. B. *Modul*, *Schnittstelle*, *Entscheidung*), welche **Felder** sie haben, wie
**Verbindungen** heißen (z. B. *ruft auf*) und welche **Status** es gibt (z. B. *geplant*, *fertig*). So beschriften
zehn Leute und zehn KIs ihre Projektkarte gleich.

### Einstellen (Einstellungen → Struktur)

- Jedes Team startet mit der Vorlage **Software-Projekt**: Anwendung, Modul, Schnittstelle, Datenspeicher, Ablauf,
  Entscheidung, Ziel/Feature, Begriff, Hinweis; Verbindungen *ruft auf*, *liest / schreibt*, *hängt ab von*,
  *gehört zu*, *löst aus*, *ersetzt*; Status *geplant*, *in Arbeit*, *fertig*, *veraltet*.
- Weitere Vorlagen: **Game Dev** (Mechanik, Level, Charakter, Asset, Quest …) und **Allgemeines Projekt** (Ziel,
  Arbeitspaket, Risiko, Beteiligte …).
- **Besitzer und Admins** passen alles an: Arten hinzufügen, umbenennen, Symbol, Farbe, Form im Diagramm,
  Beschreibung (lesen auch KIs) und **Felder** (Text kurz/lang, Auswahl, Person, Datum, Link, Code-Verweis;
  wahlweise **Pflicht**). Mitglieder sehen die Struktur, ändern sie aber nicht.
- Wer eine Vorlage verändert, hat danach eine **eigene Struktur**.
- **Auswahl-Werte der Vorlagen** (etwa *offen / entschieden / verworfen* bei Entscheidungen oder *Info / Wichtig /
  Kritisch* bei Hinweisen) werden als deutsche Kennung gespeichert und in der Sprache jedes Lesers angezeigt – in der
  Detail-Leiste, beim Abspielen und auf dieser Seite. Weicht die Anzeige vom gespeicherten Wert ab, steht am Feld
  **Angezeigt als: …**. Eigene Werte eines Teams erscheinen so, wie sie eingetragen sind.
- **Entfernen löscht nichts:** Wird eine Art entfernt, die noch benutzt wird, fragt Incuzio beim Speichern, was aus
  den Elementen werden soll (andere Art oder keine). Gleichnamige Felder kommen mit; Feldwerte, die nirgends hinpassen,
  landen als „Feldname: Wert“ in der Beschreibung des Elements. Strukturänderungen stehen in der Aktivität.
- Grenzen: 30 Arten, je 12 Felder, 20 Verbindungs-Arten, 10 Status.
- **Prüfvermerk:** Unten auf der Seite steht, nach wie vielen Tagen geprüfte Elemente als „lange nicht geprüft“ gelten
  (Abschnitt 20). Diese Einstellung gehört nicht zur Vorlage: Eine Vorlage bleibt Vorlage, und beim Wechsel der
  Vorlage bleibt die Frist erhalten.

### Auf dem Board

- **Art wählen:** Auswahlleiste → Knopf *Art* (bei Pfeilen *Verbindungs-Art*). Die Art bringt ihre Farbe mit.
- **Etikett:** Über jedem Element mit Art steht ein kleines Etikett mit Symbol, Name und Status.
- **Detail-Leiste → Art und Felder:** Art, Status und die Felder der Art; fehlende Pflichtfelder sind rot markiert.
  Wechselt ein Element die Art, gilt dasselbe wie beim Entfernen: nichts geht verloren.
- **Pfeile:** Die Verbindungs-Art steht als Beschriftung auf dem Pfeil (solange keine eigene Beschriftung gesetzt ist).
- **Ebenen-Leiste:** Legende der Arten auf diesem Board mit Anzahl, Klick filtert (Abschnitt 9).
- Lose Notizen und Skizzen ohne Art bleiben erlaubt.

### Für KIs

- `incuzio_get_structure` (MCP) bzw. `GET /api/v1/structure` liefert die Struktur mit Feldern und wie oft jede Art
  vorkommt. Claude im Chat hat dasselbe Werkzeug. An Auswahl-Feldern stehen neben `options` (den gespeicherten Werten)
  `labels`: Wert → Text, nur wo sich beides unterscheidet – im MCP-Werkzeug und im Chat auf Englisch, über REST in der
  Sprache der Anfrage (`X-Lang`; auf Deutsch meist keine). Beim Schreiben nimmt der Server den gespeicherten Wert und
  seinen Text in jeder der drei Sprachen an; `props` in Ausgaben tragen immer den gespeicherten Wert. Briefing,
  „Datei nachschlagen“ und Code-Landkarte schreiben solche Werte in ihren Texten auf Englisch („Importance: Critical“).
- Beim Anlegen und Ändern: `role` (Art), `props` (`{ "Feldname": "Wert" }`), `state` (Status); bei Verbindungen
  `relation` – jeweils Name oder ID. In Diagrammen gibt die Art auch Form und Farbe vor.
- Der Server lehnt unbekannte Arten, falsche Auswahl-Werte und fehlende Pflichtfelder mit einer Erklärung ab.
- Lesen und filtern: `read_board` mit `roles` und `state`, REST `GET …/items?roles=Modul,Schnittstelle&state=fertig`;
  Ausgaben nennen `role`, `props` (nach Feld-Namen), `state` und bei Pfeilen `relation`. Die Board-Karte zeigt Art
  und Status in jeder Zeile.

---

## 20. Herkunft, Prüfvermerk und Schutz beim Schreiben

### Herkunft

Die Detail-Leiste zeigt oben, **wer ein Element angelegt** hat (Person, Claude im Chat oder eine KI über die API) und
**wer den Inhalt zuletzt geändert** hat. Verschieben, Größe ändern oder Pfeil-Wege zählen nicht als Änderung.

### Prüfvermerk

- Inhalte, die eine KI geschrieben oder geändert hat, gelten als **ungeprüft**. Auf dem Board tragen sie oben links ein
  kleines violettes Zeichen.
- **Als geprüft markieren** (Detail-Leiste) bestätigt, dass der Inhalt stimmt – sichtbar für alle und für KIs
  („Geprüft von Anna am …“). Ändert danach jemand den Inhalt, steht dort *seitdem geändert* mit dem Knopf *Erneut
  prüfen*. *Prüfung zurücknehmen* entfernt den Vermerk.
- **Lange nicht geprüft:** Ist ein Prüfvermerk älter als die Frist des Teams (Standard 90 Tage), trägt das Element auf
  dem Board oben links ein kleines oranges Zeichen. Die Detail-Leiste fragt „Lange nicht geprüft – stimmt das noch?“ und
  bietet *Erneut prüfen* an. Die Frist stellen Besitzer und Admins unter **Einstellungen → Struktur → Prüfvermerk** ein (30,
  60, 90, 180 Tage, ein Jahr oder nie).
- KIs sehen in jeder Ausgabe `changed_by`, `verified`, `changed_after_verification`, `verification_outdated` und
  `unverified_ai_content` und wissen so, worauf Verlass ist. Prüfen können nur Menschen in der App.

### Schutz beim gleichzeitigen Schreiben

- Jedes Element hat eine **Version** (Stand des Inhalts). KIs bekommen sie beim Lesen (`version`) und schicken sie
  beim Ändern als `if_version` mit (`update_items`, `update_connections`; bei Aufgaben `update_tasks` mit der
  `version` aus `list_tasks`).
- Hat inzwischen jemand anderes geändert, speichert der Server **nichts** und nennt den neuen Stand und wer geändert
  hat – die KI liest neu und entscheidet dann. Ohne `if_version` gilt wie bisher: Wer zuletzt schreibt, gewinnt.
- In der App sehen alle Änderungen der anderen live; dort gibt es diese Prüfung nicht.

## 21. Hier arbeite ich gerade (Markierungen)

Eine **Markierung** zeigt allen – Menschen und KIs –, wer gerade woran arbeitet. Sie ist ein Signal, keine Sperre:
Niemand wird am Arbeiten gehindert. Jede Markierung läuft nach der gewählten Zeit von selbst ab.

- **Ein Element oder einen Rahmen markieren:** Element auswählen → Detail-Leiste → *Hier arbeite ich gerade* → kurz
  sagen, woran (z. B. „Login-Ablauf umbauen“), Dauer wählen (30 Minuten bis 8 Stunden) → *Markieren*. Unter dem
  Element erscheint ein blaues Schild mit dem Namen (Hammer = Mensch, Roboter = KI).
- **Den ganzen Bereich markieren:** Hammer-Knopf oben rechts im Board. Er zeigt auch, wie viele Markierungen es im
  Bereich gibt, und listet sie mit Link zum Element.
- **Aufgaben:** KIs können auch eine Aufgabe markieren; die Karte im Aufgaben-Board trägt dann das Schild.
- **Beenden:** das × neben der eigenen Markierung. Erneut markieren am selben Ziel ändert und verlängert die eigene.
  Besitzer und Admins können auch fremde Markierungen entfernen (etwa wenn eine KI hängen geblieben ist).
- **Für KIs:** `incuzio_mark_working` (Bereich, Element oder Aufgabe, kurzer Satz, Minuten) und
  `incuzio_end_working`; REST `GET/POST /api/v1/marks` und `POST /api/v1/marks/end`. Markierungen stehen im
  Briefing und bei `get_item`. Schreibt eine KI in einen Bereich, in dem jemand anderes markiert hat, bekommt sie
  einen Hinweis, sich abzustimmen. Eine Person und ihre eigene KI gelten dabei als dieselbe.

## 22. KI-Änderungen: Vorschläge, Übernehmen, Rückgängig

KIs (eigene KI, Claude im Board-Chat) und Bots mit Team-Schlüssel ändern **Kleines direkt** – Notizen, Beschreibungen,
Status, Hinweise und alles, was sie selbst angelegt haben. **Große Umbauten** führt der Server nicht aus, sondern legt sie
als **Vorschlag** ab:

- Bausteine (Elemente mit Art) oder von Menschen geprüfte Elemente löschen,
- die Art fremder Elemente ändern,
- Verbindungen zwischen Bausteinen umhängen oder löschen,
- mehr als 20 fremde Elemente auf einmal ändern (etwa einen ganzen Bereich aufräumen).

Der Reiter **KI-Änderungen** unter **Einstellungen → Aktivität** (am Menüpunkt *Einstellungen* steht eine Zahl, solange Vorschläge
offen sind):

- **Vorschläge:** wer, in welchem Bereich, was und warum. *Annehmen* führt den Umbau aus (Gelöschtes liegt 30 Tage im
  Papierkorb) und markiert das Ergebnis als geprüft; *Ablehnen* ändert nichts.
- **Änderungen** (Heute, Seit gestern, 7 Tage): je Werkzeug-Aufruf eine Zeile, z. B. „Claude (Anna) – 3 Notizen
  angelegt · 1 Element geändert“, aufklappbar mit allen Elementen und Link zum Board.
  - **Übernehmen** (Haken) setzt den Prüfvermerk „Geprüft von dir“.
  - **Rückgängig** stellt den alten Stand her; was die KI neu angelegt hat, kommt in den Papierkorb. Was danach ein
    Mensch oder eine andere KI geändert hat, bleibt unangetastet und wird genannt – es geht keine Arbeit verloren.
  - **Alles übernehmen** und **Alles rückgängig** gelten für alle offenen Änderungen im gewählten Zeitraum.
- Aufgaben sind dabei: Geänderte lassen sich zurücksetzen, angelegte verschwinden beim Rückgängigmachen – aber nur, wenn
  sie seitdem niemand geändert hat.
- Entscheiden darf jedes Mitglied. Das Protokoll reicht 30 Tage zurück; die Inhalte selbst bleiben natürlich auf dem
  Board. Alles steht auch in der Aktivität.
- **Für KIs:** Wird ein Aufruf zum Vorschlag, bekommt die KI das gesagt (über die REST-API: HTTP 202 mit `proposal`).
  Offene Vorschläge stehen im Briefing.

## 23. Statistik

**Aufgaben → Statistik** (vierte Ansicht neben Board, Kalender und Zeitstrahl) zeigt im Nachhinein, was wann von wem mit
wie viel Aufwand geschafft wurde. Auf der Team-Übersicht steht dazu eine Kurzfassung (diese Woche erledigt, offen,
überfällig).

- **Filter:** Zeitraum (Dieser Monat, Dieses Quartal, Dieses Jahr, Alles oder von/bis), Person, Sprint, Label, Bereich.
  Tage und Uhrzeiten gelten in deiner Ortszeit.
- **Kennzahlen:** erledigte Aufgaben, Aufwand in Punkten, offen, überfällig, Durchlaufzeit von „angefangen“ bis
  „erledigt“ (Schnitt und Median).
- **Aufgaben:** erledigt pro Woche oder Monat (Balken nach Person gestapelt), offen und erledigt über die Zeit, die
  längsten Durchlaufzeiten, Überfälliges nach Label und Priorität mit Liste.
- **Sprints:** geplant und erledigt je Sprint, die Abbau-Kurve des laufenden (oder gewählten) Sprints gegen die
  Ideallinie und ein Rückblick: Ziel erreicht? Was blieb liegen? Wer hat was geschafft?
- **Personen:** erledigt, Aufwand und offen je Person; dazu der Anteil von Menschen und KI bei erledigten und angelegten
  Aufgaben und bei Board-Änderungen.
- **Features:** Elemente der Art *Ziel / Feature* mit ihren verknüpften Aufgaben – Fortschritt, Aufwand (Summe der
  Aufgaben), fertig am, Dauer. Ein Feature gilt als fertig, wenn alle verknüpften Aufgaben erledigt sind. Mit
  verbundenem GitHub zeigt eine weitere Spalte die **Branches und Pull Requests**, die an den Aufgaben des Features
  hängen. Dazu der Monat
  mit den meisten fertigen Features und der mit dem meisten Aufwand.
- **Aufwand gegen Dauer:** ein Punkt je fertigem Feature – nach rechts der geschätzte Aufwand (Punkte), nach oben die
  echte Dauer (Tage). Die Linie zeigt, was im Team üblich ist (Median der Tage je Punkt, ab drei Features). Punkte
  darüber haben länger gedauert als üblich; der auffälligste und der längste sind beschriftet. Überfahren zeigt Name,
  Aufwand, Dauer und was bei diesem Aufwand üblich wäre. Features ohne Aufwand oder ohne „angefangen“ fehlen hier.
- **Aktivität:** Wärmebild nach Wochentag und Uhrzeit, aktivste Bereiche.
- **Statistik pro Person ausschalten:** Unter **Einstellungen → Allgemein → Statistik** steht der Schalter *Statistik pro
  Person zeigen* (Besitzer und Admins, standardmäßig an). Ausgeschaltet sehen alle nur Team-Zahlen: kein Filter nach
  Person, die Balken sind nicht mehr nach Person gestapelt, die Tabelle „Personen“, „Wer hat was geschafft?“ und die
  Namen bei den längsten und überfälligen Aufgaben entfallen – auch im CSV und für KIs (`get_stats` nennt keine Namen
  und lehnt den Filter nach Person ab). Wer für eine Aufgabe zuständig ist, bleibt an der Aufgabe selbst sichtbar. Das
  Umschalten steht in der Aktivität.
- **Ausgabe:** Knopf **CSV** (alle Zahlen in einer Datei, für Excel), an jedem Diagramm **Als Tabelle** und **Als Bild**
  (PNG).
- **Zum Festhalten und Weitergeben:** Die Statistik rechnet bei jedem Öffnen neu. Wer den Stand eines Sprints, einer
  Woche oder des Projekts aufbewahren, mit einem Fazit versehen oder als PDF verschicken will, erstellt einen
  **Bericht** (Abschnitt 30).
- **Für KIs:** `incuzio_get_stats` bzw. `GET /api/v1/stats` liefert dieselben Zahlen, auch mit Zeitraum und Filtern –
  für Fragen wie „Wie lief der Oktober?“ oder „Welches Feature hat am meisten Aufwand gekostet?“. Claude im Board-Chat
  hat das Werkzeug auch.
- Nur bei Installationen, die älter sind als der Aufgaben-Verlauf: Aufgaben, die vor dem Update mit dem
  Aufgaben-Verlauf erledigt wurden, haben lückenhafte Daten. Erledigt-Daten sind dort teils geschätzt, „angefangen“
  fehlt.

---

## 24. GitHub

Ein Team kann sein Repo mit dem Board verbinden – oder mehrere, etwa Web-App, Server und Infrastruktur getrennt
(bis zu 12, alles dazu in [Abschnitt 31](#31-mehrere-repos)). Incuzio **liest nur** – es schreibt nie ins Repo. Die
einmalige Einrichtung auf dem Server steht in [GITHUB-EINRICHTEN.md](GITHUB-EINRICHTEN.md) (englisch:
[GITHUB-SETUP.md](GITHUB-SETUP.md)).

### Verbinden

**Einstellungen → Integrationen → GitHub → Mit GitHub verbinden** (Besitzer und Admins). Auf GitHub wählst du, welche Repos die
App sehen darf. Danach zeigt die Karte Repo, Hauptzweig und Zahl der Dateien – bei mehreren Repos die Liste **Repos im
Projekt** mit Kurzname, Rolle, Beschreibung und Haupt-Repo (Abschnitt 31). Zwei Schalter für das ganze Team:

- **KIs dürfen den Code lesen** – aus: weder verbundene KIs noch Claude im Board-Chat bekommen Datei-Inhalte. Bei
  mehreren Repos lässt sich das zusätzlich je Repo abschalten (**KIs dürfen dieses Repo lesen**).
- **Aufgaben-Status folgt den Branches** – aus: Branches werden angezeigt, bewegen aber keine Aufgaben.

**Repos auf GitHub ändern** führt zur Freigabe auf GitHub; **Neu einlesen** holt danach die Liste. Liegen Repos in einem
anderen GitHub-Konto oder einer Organisation, holt **Weiteres GitHub-Konto verbinden** sie ins selbe Projekt
(Abschnitt 31).

**Trennen** löscht Dateilisten, Branches (mit ihren Verknüpfungen zu Aufgaben), die Änderungsspur und die Landkarten
dieses Teams endgültig; der Dialog warnt davor. Verbindest du neu, kommen Dateilisten und Landkarten wieder, die
Änderungsspur und die Verknüpfungen früherer Branches nicht. Dasselbe passiert, wenn jemand die App auf GitHub
deinstalliert. Ein einzelnes Repo nimmst du stattdessen mit **Gehört zum Projekt** heraus – dabei geht nichts verloren. `.env`, Schlüssel, Zertifikate und Ähnliches zeigt Incuzio
nie an und gibt sie nie an eine KI – egal, was im Repo liegt.

### Code auf dem Board

- **Knopf „Code“** im Board-Kopf (Ordner-Symbol): Ordner durchklicken, Dateien suchen, Branch wählen, Datei ansehen.
  **Als Karte aufs Board** legt einen Verweis auf die Datei oder den Ordner ab. Für einen **Ausschnitt**: in der
  Vorschau eine Zeilennummer anklicken, mit Umschalt-Klick bis zur letzten Zeile – der Knopf heißt dann
  „Zeilen 5–12 als Karte“, und der Link führt genau dorthin. Bei mehreren Repos wählst du oben das Repo; mit dem
  Haken **in allen Repos** sucht das Feld in allen auf einmal, und die Karte trägt den Kurznamen („api:server/auth.ts“).
- **Code-Verweise** (Felder der Art „Code“ aus der Struktur und Code-Karten) sind in der Detail-Leiste klickbar und
  führen zu GitHub. Bei mehreren Repos steht der Kurzname des Repos davor; schreib selbst `api:server/auth.ts`, wenn du
  ein bestimmtes Repo meinst (Abschnitt 31).
- **„veraltet“**: Den Pfad gibt es im Hauptzweig nicht (mehr) – umbenannt oder gelöscht. Bei mehreren Repos gilt das je
  Repo: Der Tooltip nennt, in welchem Repo der Pfad fehlt.
- **„mehrdeutig“** (nur bei mehreren Repos): Den Pfad ohne Repo-Angabe gibt es in mehreren Repos, etwa `README.md`.
  Gemeint ist bis dahin das Haupt-Repo (oder das erste mit diesem Pfad). Ein Klick auf **api festlegen** schreibt den
  Kurznamen vor den Pfad, dann ist es eindeutig.
- **„Code seit Prüfung geändert“**: Das Element trägt einen Prüfvermerk, aber sein Code wurde danach geändert. Die
  Leiste nennt Zahl der Commits und die Dateien. Nach erneutem Prüfen verschwindet der Hinweis.
- **Erklärung entwerfen lassen** (an den Code-Verweisen in der Detail-Leiste): öffnet den Chat mit Claude und legt die
  Frage schon ins Eingabefeld – Claude liest den Code des Elements und schreibt einen Entwurf in die Beschreibung: Was
  macht es? Warum so? Wo sind die Stolperfallen? Abschicken musst du selbst (es kostet KI-Guthaben), und der Entwurf
  gilt als ungeprüft, bis ein Mensch ihn als geprüft markiert. Den Knopf gibt es, wenn KIs den Code lesen dürfen.

### Aufgaben und Branches

- Jede Aufgabe hat eine **Nummer** im Team (`#12`). Sie steht auf der Karte und im Aufgaben-Fenster.
- Im Aufgaben-Fenster steht ein **Branch-Name zum Kopieren** (`qb-12-login-bauen`). Ein Branch, dessen Name die Nummer
  so enthält (`qb-12-…`, `feature/qb-12`, `QB_12_fix`), gehört automatisch zur Aufgabe.
- Der **Status wandert mit**: Branch angelegt → *In Arbeit*, Pull Request offen → *Review*, gemerged → *Fertig*. Nie
  rückwärts. Jede dieser Änderungen steht unter **Einstellungen → Aktivität → KI-Änderungen** (Urheber „GitHub“) und lässt sich dort zurücknehmen.
- Die Aufgabenkarte zeigt ein **Branch-Schild**: „Branch“ oder „PR #5“, grün nach dem Mergen, rot bei fehlgeschlagenen
  Tests. Der Tooltip nennt Branch, Pull-Request-Stand und Testergebnis. Hängen mehrere Branches an einer Aufgabe (zum
  Beispiel einer je Repo), zeigt das Schild „1/2 PRs“ – gemergte von allen Pull Requests –, grün erst, wenn alle gemerged
  sind.
- **Branches und Pull Requests** im Aufgaben-Fenster: alle Branches der Aufgabe mit Stand und Link (bei mehreren Repos
  mit Kurznamen). **Lösen** trennt einen Branch von der Aufgabe; **Branch verknüpfen …** hängt einen Branch an, dessen
  Name die Nummer nicht enthält. Eine Verknüpfung von Hand bleibt, wie sie ist – auch nach weiteren Pushes.
- **Mehrere Repos:** Ein Merge schiebt die Aufgabe erst auf *Fertig*, wenn in keinem anderen Repo noch ein Branch
  derselben Aufgabe offen ist; bis dahin steht sie in *Review*, und das Protokoll nennt den Grund („noch offen:
  api: qb-12-login“). Mehr in Abschnitt 31.
- **Releases** auf GitHub erscheinen als Meilenstein im Zeitstrahl – bei mehreren Repos mit dem Kurznamen dahinter,
  etwa „Release v1.0 (web)“.
- **Branches im Zeitstrahl:** Unter **Aufgaben → Zeitstrahl** gibt es die Spur **Branches** – ein Balken je Branch von
  „angelegt“ bis „gemerged“ (laufende reichen bis heute). Der Tooltip nennt Aufgabe, Pull Request und Testergebnis, ein
  Klick öffnet den Pull Request bzw. den Branch auf GitHub.

### Für KIs

- `incuzio_list_code` / `GET /api/v1/code/files` – Dateien des Repos (mit Ordner, Suche, Branch).
- `incuzio_read_code` / `GET /api/v1/code/file` – eine Datei mit Zeilennummern, auch ein Ausschnitt.
- `incuzio_get_item` und das Briefing nennen zu jedem Code-Verweis, ob er noch stimmt, ob der Code seit der Prüfung
  geändert wurde und welche Branches und Pull Requests an offenen Aufgaben hängen.
- **Mehrere Repos:** `incuzio_list_repos` / `GET /api/v1/code/repos` nennt die Repos mit Kurzname, Rolle,
  Beschreibung, Hauptzweig, Größe, Stand der Landkarte und wie sie zusammenhängen (mit `branches` auch offene Branches
  und Pull Requests je Repo). `incuzio_update_repo` / `PATCH /api/v1/code/repos/:repo` setzt Rolle und Beschreibung –
  Kurzname, Haupt-Repo, Auswahl und KI-Zugriff bleiben Sache der Admins in der App. Die Code-Werkzeuge
  (`list_code`, `read_code`, `get_code_map`, `lookup_file`, `get_project_map`) nehmen `repo` (Kurzname oder
  `owner/name`), Pfade dürfen das Repo selbst nennen (`api:server/auth.ts`). Ohne Angabe gilt das einzige Repo, das den
  Pfad hat, sonst das Haupt-Repo (oder das erste mit dem Pfad); Liste, Suche und Übersicht gehen dann über alle Repos.

---

## 25. Code – die Landkarte aus dem Code

Die Seite **Code** (Team-Menü) zeigt, woraus der Code besteht und wie die Teile zusammenhängen. Sie entsteht **aus dem
Code selbst**: Sobald ein Repo verbunden ist (Abschnitt 24), holt Incuzio den Hauptzweig einmal von GitHub, wertet ihn
aus und merkt sich nur das Ergebnis – welche Datei welche benutzt, welche Funktionen, Schnittstellen und Tabellen es
gibt und was Kommentare, README-Dateien und Paket-Beschreibungen darüber sagen. Der Code selbst wird nicht gespeichert. (Liest Claude im Board-Chat eine Datei, steht der gelesene Ausschnitt im Chatverlauf.) Nach jedem Push aktualisiert sich die Karte von selbst (etwa 20 Sekunden
später). Besitzer und Admins können mit **Neu einlesen** nachhelfen. Klappt das Einlesen nicht – auch wenn der Server
mitten darin neu gestartet wird –, steht oben **Einlesen … gescheitert** mit dem Grund, und eine ältere Karte bleibt
sichtbar, wenn es eine gibt. Eine offene Seite fragt danach nicht von selbst nach. Incuzio versucht es erst beim
nächsten Öffnen der Seite (oder wenn eine KI die Karte abfragt) noch einmal, frühestens fünf Minuten später. Und auch
das nur, wenn der Code neuer ist als die Karte, die du siehst (nach einem Push also auch ohne weitere Änderung) oder es
noch keine gibt, oder wenn das Einlesen durch einen Neustart unterbrochen wurde. Sonst (und wenn du nicht warten willst) geht es mit
**Neu einlesen**.

Von sich aus zeigt die Landkarte den **Hauptzweig** (auf GitHub „Default branch“). Ausgewertet werden TypeScript,
JavaScript, Python, GDScript, C#, Go, Rust, Lua, SQL und Prisma. Liegt im Hauptzweig nichts davon – etwa weil dort nur
Dokumente stehen und der Code in Branches –, sagt die Seite das: **„Im Hauptzweig „…“ liegt kein Code“**, mit der Zahl
der gefundenen Dateien, und bietet die Branches des Repos zum Hineinschauen an. „Neu einlesen“ fragt GitHub auch, welcher
Zweig gerade der Hauptzweig ist; nach einem Wechsel zieht Incuzio außerdem beim nächsten Push von selbst nach.

### Welches Repo die Seite zeigt

Mit einem Repo ändert sich nichts. Gehören **mehrere Repos** zum Projekt, steht oben links eine **Repo-Auswahl**: zuerst
**Alle Repos** – die Übersicht mit einer Karte je Repo und dem, was die Repos verbindet ([Abschnitt 31](#alle-repos-auf-einen-blick)) –,
dann jedes Repo mit Kurzname und vollem Namen. Ein einzelnes Repo zeigt die Seite genau so, wie dieser Abschnitt sie
beschreibt: Landkarte, Abgleich, Branches, Daten & Schnittstellen gelten dann für dieses Repo.

- **Gemerkt** wird die Wahl je Team in deinem Browser; beim ersten Besuch steht die Seite auf *Alle Repos*.
- **In der Adresse** steht sie als `?repo=all` oder `?repo=<Nummer des Repos>`. Ein Link darauf zeigt anderen genau dieses
  Repo. Alte Links ohne Repo führen ins Haupt-Repo. Gehört das Repo aus einem Link nicht (mehr) zum Projekt, sagt die
  Seite das.
- Das Einlesen läuft je Repo. Sind gerade mehrere dran, steht bei den übrigen **wartet auf einen freien Platz …**
  (Abschnitt 16).

### In einen Branch hineinschauen

Oben neben dem Repo steht die **Branch-Auswahl**: der Hauptzweig und alle Branches des Repos, zuletzt bearbeitete zuerst.
Wählst du einen Branch, zeigt die ganze Seite **seinen Stand** – Landkarte, Suche, Abgleich, Daten & Schnittstellen. Ein
farbiger Hinweis über der Karte sagt, in welchem Branch du gerade bist; **Zum Hauptzweig** führt zurück. Dasselbe geht im
Reiter *Branches* mit **Hineinschauen**.

- **Beim ersten Mal** holt Incuzio den Branch von GitHub und wertet ihn aus (meist unter einer Minute). Danach liegt
  seine Karte bereit. Hat der Branch inzwischen einen neuen Stand, wird sie beim nächsten Blick von selbst aktualisiert;
  Besitzer und Admins können mit **Neu einlesen** nachhelfen.
- **Gemerkt** wird die Wahl je Team in deinem Browser – bei mehreren Repos je Repo: Beim nächsten Besuch zeigt die
  Seite wieder diesen Branch. Andere im Team sehen weiter, was sie selbst gewählt haben.
- **Abgleich im Branch:** „Verweise ins Leere“ prüft gegen die Dateien des Branches. Die Schilder „veraltet“ auf den
  Boards richten sich weiter nach dem Hauptzweig.
- **Wärmebild im Branch:** zählt die Pushes auf diesen Branch (ab dem Verbinden; ältere kennt Incuzio nicht).
- **Gespeichert** bleiben je Repo die Karten der sechs zuletzt angesehenen Branches; ältere werden beim nächsten
  Hineinschauen neu eingelesen. Der Code selbst wird auch hier nicht gespeichert – nur die Karte mit ihren kurzen Texten
  aus Kommentaren, README- und Paket-Dateien. (Liest Claude im Board-Chat eine Datei, steht der gelesene Ausschnitt im
  Chatverlauf.)
- Soll die Landkarte **von sich aus** einen anderen Stand zeigen (auch für KIs und die Schilder auf den Boards), stell ihn
  auf GitHub als Hauptzweig ein (*Settings → General → Default branch*).

### Landkarte: vier Zoomstufen

1. **System** – die Bereiche des Repos. Ein Bereich ist ein **Paket** (ein Ordner mit eigener Paket-Datei, zum Beispiel
   `apps/api` mit `package.json`) – oder, wo es keine Pakete gibt, ein Ordner ganz oben (`server`, `src`, `shared`).
   Pakete stehen unter ihrem Sammelordner (`apps/`, `packages/`). Ganz oben steht **Worum es geht** – aus der
   Paket-Beschreibung oder der README des Repos.
2. **Bausteine** – ein Ordner je Baustein, sortiert nach dem Ordner, in dem er liegt: unter `src/modules/` stehen alle
   Fachmodule beieinander, unter `test/` die Tests. Liegen in so einem Ordner auch Dateien direkt, ist das die Karte
   **direkt im Ordner**. Große Ordner mit Unterordnern werden so lange geteilt, bis die Teile überschaubar sind
   (`apps/api/src/modules/auth` statt `apps/api/src`). Das sind Vorschläge der Software; die fachlich sinnvolle
   Gruppierung steht auf dem Board.
3. **Dateien** – die Dateien eines Bausteins, sortiert nach ihrer **Rolle** (siehe unten), mit Zeilen, Funktionen und
   Schnittstellen.
4. **Funktionen** – eine Datei von innen: **Was die Datei über sich sagt**, Funktionen und Typen mit Zeile (Klick öffnet
   GitHub an der Stelle) und ihrem Kommentar, die **Methoden einer Klasse** eingerückt darunter, Schnittstellen mit der
   Funktion, die sie bedient, Tabellen, **Benutzt** und **Wird benutzt von** (anklickbar), und **Wozu gehört das?** – die
   Elemente auf den Boards, die auf diese Datei zeigen.

**Beschreibungen – was die Dinge über sich sagen.** Auf jeder Stufe steht unter dem Namen ein kurzer Text. Er stammt
**wörtlich aus dem Code** und ist damit so aktuell wie der Code:

| Wo | Woher der Text kommt (in dieser Reihenfolge) |
|---|---|
| Bereich, Baustein | Beschreibung in der Paket-Datei (`description` in `package.json`, `pyproject.toml`, `Cargo.toml`) → erster Absatz der README im Ordner → Kommentar der wichtigsten Datei (`index`, `main`, die Datei mit dem Namen des Ordners – direkt im Ordner, sonst in `src/` darunter) → die Zeile über den Ordner in der README darüber (Tabelle oder Liste) |
| Datei | Kommentar ganz oben in der Datei → sonst der Kommentar über ihrer Klasse oder ihrer einzigen Funktion |
| Funktion, Klasse, Methode | der Kommentar direkt darüber (`/** … */`, `//`, in Python der Docstring) |

**Die wichtigste Datei** eines Ordners heißt `index`, `main`, `mod`, `__init__`, `lib` oder wie der Ordner selbst (in
`auth/` also `auth`, auch `auth.module`, `auth.service`, `auth.controller`). Gesucht wird in dieser Reihenfolge; es zählt
die erste, die etwas über sich sagt. Bei Paketen liegt sie meist in `src/` (`packages/shared/src/index.ts`,
`apps/api/src/main.ts`) – das zählt mit, eine Datei direkt im Ordner geht aber vor. Ein Baustein schaut dabei nur auf
seine eigenen Dateien: Ist `src/` ein eigener Baustein, steht der Kommentar dort und am Bereich. Ein Bereich schaut auf
die Dateien aller seiner Bausteine – ist `src/` darunter selbst ein Paket (also ein eigener Bereich), beschreibt dessen
Hauptdatei nur dieses Paket.

Unter dem Text der Info-Karte steht die Quelle („aus der README“, „aus dem Code-Kommentar“ …); auf den Karten zeigt sie der
Mauszeiger. Steht im Code **nichts**, erfindet Incuzio nichts: Die Karte zeigt dann kursiv, was abgezählt darin liegt –
zum Beispiel *Darin: Schnittstellen (2), Logik (4), Tests (3)*. Wer bessere Beschreibungen will, schreibt einen Kommentar
über die Klasse oder eine README in den Ordner – beim nächsten Push steht er auf der Karte.

**Rollen – wozu eine Datei da ist.** Abgelesen an Namen, Ordner und Inhalt; sie sortieren die Dateien eines Bausteins:

| Rolle | Bedeutung | Erkannt zum Beispiel an |
|---|---|---|
| Schnittstellen | nehmen Anfragen von außen an | `….controller`, `routes`, Dateien mit erkannten Schnittstellen |
| Logik | prüfen, rechnen, entscheiden | `….service`, `hooks/`, `middleware` |
| Daten | wie Daten aussehen und gespeichert werden | `….dto`, `….entity`, `schema`, Migrationen, SQL, Prisma |
| Oberfläche | was man auf dem Bildschirm sieht | `.tsx`, `.vue`, `.svelte`, `….page` |
| Aufbau | verbindet die Teile, Einstellungen | `….module`, `….config`, `index`, `main` |
| Weiteres | Hilfsfunktionen und alles andere | – |
| Tests | prüfen den Code automatisch | `….test`, `….spec`, Ordner `test/` |

Die Rolle ist eine Einordnung fürs Auge – am Code ändert sie nichts. Ein Baustein, der nur aus Tests besteht, trägt das
Schild **Tests** und fehlt im Abgleich „Bausteine ohne Element auf einem Board“.

**Zurück und wieder hin:**

- **Zurück** (Knopf links über der Karte) geht einen Schritt zurück – genau wie „Zurück“ im Browser oder die
  Zurück-Taste der Maus. Das gilt auch, wenn du über **Benutzt**, die Suche oder den Abgleich gesprungen bist.
- **Stufen** (1 System, 2 Bausteine, 3 Dateien): Die Stufen, die du schon hinter dir hast, sind Knöpfe. Ein Klick führt
  dorthin zurück.
- **Wo bin ich?** Daneben steht der Weg, zum Beispiel *spiel › src › pages › Code.tsx* oder
  *plattform › apps/api › src/modules/auth › auth.service.ts*. Alles vor dem letzten Eintrag ist anklickbar.
- Der Ort steht in der Adresse der Seite. Nach dem Neuladen stehst du wieder dort, und du kannst die Adresse als Link
  weitergeben (wer sie öffnet, sieht den Stand des Zweigs, den er selbst gewählt hat). Gibt es den Ort auf der Karte
  nicht mehr, springt die Seite eine Stufe höher oder zur Übersicht und sagt es.

Auf jeder Stufe:

- **Mauszeiger auf eine Karte:** Blau umrandet ist, wovon sie abhängt; grün gestrichelt, was von ihr abhängt.
- **Auf dem Board:** Jede Karte nennt die Elemente, die auf sie zeigen (grüner Haken = geprüft), oder „auf keinem Board“.
- **Wärmebild:** färbt die Karten danach, wie viele Commits es in den letzten 30 Tagen gab.
- **Datei oder Funktion suchen – wozu gehört sie?** Namen eintippen (Datei, Funktion, Methode, Schnittstelle, Tabelle),
  Enter: Die Karte springt zum Baustein und öffnet die Datei. Methoden stehen mit ihrer Klasse da
  (`VormerkungenService.legeAn`), und so kannst du sie auch eintippen.
- **Was als Verweis zählt:** Code-Pfade in Elementen der Struktur, Code-Karten und Links auf eine Datei oder einen Ordner
  des verbundenen Repos (an Link-Karten und im Link-Feld einer Notiz).

### Abgleich

- **Bausteine ohne Element auf einem Board:** Ordner, die es im Code gibt, die aber kein Element beschreibt. Wähl einen
  Bereich und klick **Aufs Board** (oder **Alle aufs Board**): Incuzio legt je Ordner ein Element der Art „Modul“ mit
  dem Ordner als Code-Pfad an – unter allem, was dort schon liegt. Danach gibst du Namen, Beschreibung und
  Verbindungen. Für eine fachlich gruppierte Karte: Claude Code mit `/incuzio:landkarte`.
- **Verweise ins Leere:** Elemente, deren Code-Pfad es im Hauptzweig (oder im gewählten Branch) nicht (mehr) gibt.
- Bei mehreren Repos gilt der Abgleich für das gewählte Repo; **Aufs Board** schreibt den Kurznamen gleich in den
  Code-Pfad. Mehrdeutige Verweise und Verweise ins Leere über alle Repos stehen unter *Alle Repos*.

### Branches

Alle Branches mit Aufgabe, Pull Request, Testergebnis und Abstand zum Hauptzweig – auch die, die es schon gab, bevor das
Repo verbunden wurde (Incuzio gleicht die Liste mit GitHub ab; solche Branches tragen das Datum ihres letzten Commits
und verschieben keine Aufgaben). **Hineinschauen** zeigt die Landkarte mit dem Stand des Branches. **Was berührt dieser
Branch?** markiert auf der Landkarte die Bausteine und Dateien, die der Branch gegenüber dem Hauptzweig ändert. Bei
mehreren Repos stehen auch die Branches der anderen Repos da („aus api – „Hineinschauen“ wechselt das Repo“); je Repo
zeigt die Liste höchstens 100.

### Daten & Schnittstellen

- **Datenmodell:** Tabellen mit Spalten und Verweisen, erkannt aus `CREATE TABLE` und Prisma-Modellen.
- **Schnittstellen:** die Adressen des Servers je Datei (Express, Fastify, Hono, NestJS, Flask, FastAPI). Bei NestJS
  setzt Incuzio die Adresse zusammen: Präfix der App (`setGlobalPrefix`), Pfad der Klasse (`@Controller`), Pfad der
  Methode (`@Get`, `@Post` …) – auch wenn Pfad oder Präfix in einer Konstante stehen (`@Post(PFADE.vormerkungen)`). Lässt
  sich ein Teil nicht ablesen (er kommt zum Beispiel aus der Konfiguration), steht an seiner Stelle ein Platzhalter in
  geschweiften Klammern, etwa `/{…}/users`. Einen Namen wie `PFADE.vormerkungen` setzt Incuzio nur ein, wenn er in
  derselben Datei steht oder im ganzen Repo nur einen Wert hat – sonst bleibt `{PFADE.vormerkungen}` stehen.
  Der **Präfix** ist der gemeinsame Anfang aller Adressen einer App, zum Beispiel `/api`. Gesetzt wird er in der
  **Start-Datei** der App (meist `main.ts`). Er gilt so:
  - für den Ordner der App: `apps/admin/src/main.ts` setzt `/admin`. Ist `apps/admin` ein eigenes Paket, gilt der
    Präfix für alles darunter, auch wenn die Start-Datei tiefer liegt (`src/bootstrap/main.ts`); `apps/public` daneben
    bekommt ihn nie. Ist `apps/admin` kein eigenes Paket, gilt er genauso für `apps/admin`, wenn daneben eine andere
    App einen anderen Präfix setzt (etwa `apps/public/src/main.ts`) – sonst siehe nächster Punkt. Liegt im Ordner einer
    App eine weitere App mit eigenem Präfix (`src/admin/main.ts` unter `src/main.ts`), gilt in deren Ordner ihr eigener.
  - Setzt im Paket nur eine App einen Präfix, gilt er für das ganze Paket – nie darüber hinaus.
  - Zwei Start-Dateien mit demselben Präfix (`main.ts` und `lambda.ts`) gelten als eine App. Stehen im selben Ordner
    zwei Start-Dateien mit verschiedenem Präfix, bekommt in diesem Ordner und darunter keine Schnittstelle einen – auch
    nicht den einer App weiter oben. Nur eine App tiefer darunter mit eigener Start-Datei behält ihren. Gibt es mehrere
    Apps, bekommt auch nichts einen Präfix, was außerhalb von allen liegt.

  Aufrufe in Testdateien und in Kommentaren zählen nicht. Der Mauszeiger auf einer Zeile nennt die Funktion, die sie
  bedient, und ihren Kommentar.
- **Pakete von außen:** welche fremden Pakete wie oft benutzt werden.

### Was ausgewertet wird

TypeScript und JavaScript (Abhängigkeiten, Funktionen, Klassen mit ihren Methoden, Schnittstellen, Kommentare – gelesen
mit einem richtigen Code-Leser, nicht nur mit Suchmustern), Python und Godot-Skripte (Abhängigkeiten, Funktionen,
Kommentare), C#, Go, Rust und Lua (Funktionen und Klassen mit dem Kommentar darüber), SQL und Prisma (Tabellen). Dazu
README-Dateien und Paket-Dateien – nur für die Beschreibungen. Nicht ausgewertet werden `node_modules`, Erzeugtes
(`dist`, `build` …) und alles, was Geheimnisse enthalten kann. Ebenfalls nicht gelesen werden Code-Dateien über 300 KB,
Code-Dateien mit Null-Bytes am Anfang (so sieht zum Beispiel ein SQL-Skript aus, das als UTF-16 gespeichert wurde),
Dateien mit sehr langem oder sehr tiefem Pfad (über 400 Zeichen oder 40 Ebenen) und alles über 5000 Code-Dateien – die
Seite nennt ihre Zahl als „übersprungen“. Dateien in anderen Kodierungen wie Windows-1252 werden gelesen, Umlaute
erscheinen dann als �.

Ungewöhnlich gebauter Code kann fehlen. Lässt sich eine Datei nicht lesen oder braucht der Code-Leser für sie länger als
eine Sekunde, liest Incuzio sie nur grob mit einfachen Suchmustern – dann ohne Methoden, Kommentare und
NestJS-Schnittstellen. War der Server in dieser Sekunde nur mit anderem beschäftigt, bekommt die Datei vorher einen
zweiten Versuch mit fünf Sekunden (höchstens zwei solche zweiten Versuche je Einlesen – ob sie gelingen oder nicht).
Haben langsame Dateien zusammen drei Sekunden Rechenzeit gekostet, oder sind 20 Dateien über die Zeit gelaufen, liest
Incuzio den Rest des Repos bis zum nächsten Einlesen nur noch grob. Die Karte für KIs nennt dann, wie viele Dateien
nur grob gelesen sind.

Damit kein Repo die Karte sprengt, gibt es Obergrenzen: Namen von Funktionen, Klassen und Methoden werden nach 120
Zeichen gekürzt, Adressen von Schnittstellen nach 300. Je Datei zählen höchstens 300 andere Dateien des Repos, die sie
benutzt. Je Repo zählen höchstens 2000 Tabellen (aus einer Prisma-Datei 500, aus einer Datei mit `CREATE TABLE` 80).
Beim Zusammensetzen der Adressen merkt sich Incuzio je Datei höchstens 4000 Konstanten, im ganzen Repo höchstens
200.000, und setzt höchstens 100.000 Namen ein (4000 je Datei); was darüber liegt, bleibt als Platzhalter stehen, etwa
`/{PFADE.vormerkungen}`. Wäre die fertige Karte größer als 40 MB, wird sie nicht gespeichert: Das Einlesen gilt als
gescheitert. Gibt es eine ältere Karte, bleibt sie sichtbar.

**Noch nicht dabei:** Wer welche Funktion aufruft (geplant als nächster Schritt, mit einem kleinen Diagramm je Funktion),
Beschreibungen von einer KI für Stellen ohne Kommentar, und Verbindungen zwischen Paketen eines Monorepos (`apps/api`
benutzt `packages/shared` über den Paketnamen – das zeigt die Karte noch nicht als Abhängigkeit).

Karten, die vor dieser Fassung eingelesen wurden, liest Incuzio beim nächsten Ansehen von selbst neu ein; bis dahin
bleibt die alte Karte sichtbar.

### Für KIs

`incuzio_get_code_map` bzw. `GET /api/v1/code/map` liefert dieselbe Karte als Text: ohne `path` die Übersicht (worum es
geht, Bereiche, Bausteine mit ihrer Beschreibung, Abgleich), mit `path` = Ordner dessen Dateien nach Rolle, mit `path` =
Datei ihre Funktionen und Methoden mit Kommentar, Schnittstellen, Nachbarn und Board-Elemente, mit `search` den Ort einer
Funktion, Methode, Schnittstelle oder Tabelle (Datei und Zeile). „Sagt über sich“ ist dabei immer wörtlich aus dem Code. Mit `branch` = Name zeigt sie den Stand
eines Branches statt des Hauptzweigs; die Übersicht nennt die vorhandenen Branches. Claude im
Board-Chat hat das Werkzeug auch – „Erklär mir den Bereich `server/export`“ funktioniert damit, ohne dass er jede Datei
ganz lesen muss. Schaltet das Team „KIs dürfen den Code lesen“ aus, bekommen KIs auch die Landkarte nicht.

Bei **mehreren Repos** liefert der Aufruf ohne `repo`, `path` und `search` die Übersicht aller Repos – was jedes enthält
und wie sie zusammenhängen, dazu mehrdeutige Verweise und Verweise ins Leere. `search` ohne `repo` sucht in allen Repos
(höchstens 8, Treffer mit Kurznamen). Für die Karte eines Repos nennst du es mit `repo: "api"` oder direkt im Pfad:
`path: "api:server"` bzw. `path: "api:server/auth.ts"`. Repos, die KIs nicht lesen dürfen, fehlen überall; die Antwort
nennt nur ihre Zahl.

---

## 26. Abspielen – Abläufe und Touren Schritt für Schritt

Im Board-Kopf steht der Knopf **Abspielen** (Dreieck). Er geht einen Ablauf oder eine Tour Schritt für Schritt durch:
Die Ansicht fliegt zum Element, eine Karte unten links zeigt **Name, Beschreibung, Felder und Code-Stellen**.

- **Was abgespielt wird**, bestimmt die Auswahl:
  - ein **Rahmen** → alles darin,
  - ein **einzelnes Element** → von dort den Pfeilen nach,
  - **mehrere Elemente** → genau diese,
  - **nichts** → das ganze Board.
- **Die Reihenfolge** geben die Pfeile vor: Anfang ist, worauf kein Pfeil zeigt; dann den Pfeilen nach. Gibt es Pfeile,
  zählen lose Notizen am Rand nicht mit. Ohne Pfeile geht es Zeile für Zeile von oben links nach unten rechts.
- **Verzweigungen:** Führen mehrere Pfeile weiter, zeigt die Karte die Möglichkeiten mit der Beschriftung des Pfeils
  („ja“ / „nein“). Ein Klick springt dorthin.
- **Bedienen:** **Weiter** / **Zurück**, die Pfeiltasten oder die Leertaste; **Esc** beendet. Das Symbol neben dem
  Schließen-Kreuz öffnet die Details des Schritts (Kommentare, Prüfvermerk, Code-Verweise mit Link zu GitHub).
- **Woher Abläufe kommen:** von Hand gezeichnet, von Claude im Board-Chat („Zeichne den Ablauf der Anmeldung“) oder aus
  Claude Code mit `/incuzio:ablauf` – dann verfolgt die KI den Vorgang im Code und hängt an jeden Schritt die
  Code-Stelle. Ein Mensch geht den Ablauf durch und markiert ihn als geprüft. Ändert sich später der Code einer Stelle,
  trägt der Schritt den Hinweis „Code seit Prüfung geändert“ (Abschnitt 24).
- **Touren** sind dasselbe ohne Verzweigungen: eine Kette von Stationen, in der Reihenfolge, in der man sie am besten
  kennenlernt – gut zum Einarbeiten.

---

## 27. Entscheidungen

Die Seite **Entscheidungen** (Team-Menü) sammelt alle Elemente der Art „Entscheidung“ aus allen Bereichen: was
entschieden wurde, **warum**, wann – und was es betrifft.

- **Festhalten:** Auf einem Bereich ein Element anlegen und ihm die Art **Entscheidung** geben. Felder: **Stand**
  (offen, entschieden, verworfen), **Begründung**, **Datum**. Zieh einen Pfeil zu dem Baustein, den sie betrifft, oder
  leg sie in denselben Rahmen.
- **Übersicht:** Offene zuerst, dann getroffene, dann verworfene. Filter nach Stand, Suche auch nach Datei oder
  Baustein. Jede Karte nennt Begründung, Bereich, Datum, Prüfstand und unter **Betrifft** die Bausteine mit ihren
  Code-Pfaden. Ein Klick springt zum Element auf dem Board.
- **Am Code:** Auf der Seite **Code** zeigt eine Datei unter **Entscheidungen dazu**, welche Entscheidungen an ihren
  Bausteinen hängen.
- **Für KIs:** Offene Entscheidungen stehen im Briefing; `incuzio_lookup_file` und `incuzio_get_code_map` nennen
  zu einer Datei die Entscheidungen dazu. So erfährt eine KI das „Warum“, bevor sie etwas umbaut.

---

## 28. Neu seit deinem letzten Besuch

Auf der Team-Übersicht (**Bereiche**) steht oben eine Karte, sobald sich seit deinem letzten „Gelesen“ etwas getan hat:

- **Was gezählt wird:** Änderungen an Aufgaben, Sprints, Bereichen und auf Boards, Kommentare, Änderungen im Team – und
  mit verbundenem GitHub die Commits auf den Hauptzweig samt den meistgeänderten Dateien.
- **Von wem:** von allen anderen – und von **deiner eigenen KI** („Claude (dein Name)“, dein API-Schlüssel). Nur was du
  selbst von Hand getan hast, zählt nicht.
- **Wo:** die Bereiche mit den meisten Änderungen (anklickbar), die Beteiligten und die sechs neuesten Einträge.
  **Alles in der Aktivität ansehen** führt zum vollständigen Protokoll.
- **Gelesen** blendet die Karte aus und zählt ab jetzt neu. Beim allerersten Besuch gibt es noch nichts Neues.
- Der Stand gilt pro Person und Team, auf allen Geräten.

---

## 29. Wissensgraph

Die Seite **Wissensgraph** (Team-Menü, unter *Entscheidungen*) zeigt das ganze Projekt auf einer Fläche: die Bausteine
aus **allen Bereichen** als Punkte und die Pfeile zwischen ihnen als Linien. So siehst du, wovon ein Modul abhängt, was
alles an einer Schnittstelle hängt, wie zwei Dinge zusammenhängen – und wo noch ein Bezug fehlt. Dafür musst du nichts
zusätzlich pflegen: Der Graph entsteht bei jedem Öffnen aus dem, was auf den Boards steht. Bearbeitet wird weiter auf
dem Board; im Graphen ändert man nichts. Jedes Mitglied sieht den ganzen Graphen des Teams.

### Was im Graphen steht

- **Bausteine** (so ist die Seite eingestellt): jedes Element mit einer **Art** aus der Struktur (z. B. *Modul*,
  *Schnittstelle*, *Entscheidung*, Abschnitt 19), jede **Tabelle** aus einem ER-Modell und jedes Element, an dem ein
  **Pfeil** hängt – auch ein Rahmen oder eine leere Form.
- **Alles** zeigt zusätzlich Notizen, Texte, Checklisten, Formen und Links mit Text sowie Bilder, Videos und Dateien
  mit Titel oder Beschreibung – auch ohne Art und ohne Pfeil.
- **Nie dabei:** Freihand-Skizzen, leere Elemente, Bilder und Dateien ohne Titel (der Dateiname allein sagt noch
  nichts), Rahmen ohne Pfeil und alles im Papierkorb. Rahmen bestimmen aber, in welchem Rahmen ein Punkt steht.
- **Keine Punkte** sind auch Mitglieder, Aufgaben und Code-Dateien – sie liegen nicht auf einem Board. Elemente der Art
  *Beteiligte* und Code-Karten sind dagegen ganz normale Board-Elemente und erscheinen nach denselben Regeln. Wer sie
  nicht sehen will, blendet die Art aus (siehe *Filter*).
- **Linien** sind die Pfeile von den Boards. Hat der Pfeil eine Spitze, hat die Linie auch eine. In der Leiste und beim
  Auswählen steht an der Linie die Verbindungs-Art (z. B. *ruft auf*) oder die eigene Beschriftung des Pfeils.
  Gestrichelt sind gestrichelte Pfeile und gestrichelte Verbindungs-Arten wie *ersetzt*. Pfeile mit einem losen Ende,
  einem Ende an etwas Gelöschtem oder an einer Skizze zählen nicht.
- **Gleicher Name:** Pfeile gibt es nur innerhalb eines Bereichs. Damit trotzdem sichtbar wird, was über Bereiche
  hinweg zusammengehört, verbindet Incuzio Elemente mit **gleicher Art und gleichem Namen** auf verschiedenen Bereichen
  durch eine **graue gestrichelte Linie** – etwa das Modul *Anmeldung* auf der Projektkarte und auf dem Bereich
  *Backend*. Diese Linie hat niemand gezeichnet; Incuzio leitet sie ab. Namen unter 3 Zeichen und Namen, die mehr als
  8-mal vorkommen (etwa „TODO“), bekommen keine.

### Wie der Graph aussieht

- Jeder Bereich ist ein hell eingefärbter **Block** mit seinem Namen oben, in der Reihenfolge, in der die Bereiche
  angelegt wurden. Darin liegen die **Inseln** – Gruppen von Elementen, die über Pfeile zusammenhängen, die großen
  zuerst – und darunter als Raster die Elemente ohne Pfeil.
- Die Farbe eines Punkts ist die Farbe seiner Art; Punkte ohne Art sind grau umrandet. Je mehr Pfeile, desto größer
  der Punkt. Ungeprüfte Inhalte von KIs tragen einen gepunkteten Ring.
- Gleiche Daten ergeben immer dasselbe Bild – nichts springt beim nächsten Öffnen woandershin.

### Bedienen

- **Bewegen:** Ziehen verschiebt die Fläche, das Mausrad zoomt (Touchpad: zwei Finger verschieben, Zusammenziehen oder
  Strg + Rad zoomt) – wie auf dem Board; nur auf schmalen Bildschirmen scrollt das Rad die Seite (siehe unten). Unten rechts: **+**, **−** und **Alles zeigen**. Namen erscheinen, sobald man
  nah genug ist; Punkte mit vielen Pfeilen sind schon von weiter weg beschriftet. Die Maus über einem Punkt zeigt
  „Name · Art · Bereich“. Ist die Fläche angeklickt, wirken auch die Tasten (Abschnitt 15).
- **Filter** (Leiste über der Fläche):
  - **Zeigen:** *Bausteine* oder *Alles* (siehe oben).
  - **Bereich:** alle Bereiche oder nur einer – dann ohne Blöcke und neu angeordnet.
  - **Gleiche Namen verbinden:** blendet die grauen Linien aus und ein; die Punkte bleiben, wo sie sind.
  - **Arten:** ein Chip je Art mit Symbol, Name und Anzahl, dazu *Ohne Art*. Die Chips sind zugleich die Legende. Ein
    Klick blendet die Art aus und wieder ein; die übrigen Punkte bleiben an ihrem Platz.
  - Bleibt nichts übrig: **Filter zurücksetzen**.
- **Suchen:** „Im Graphen suchen …“ sucht ab 2 Zeichen in Name, Beschreibung, Rahmen, Art und Bereich. Treffer bleiben
  hell, der Rest wird blass; die Liste darunter zeigt bis zu 8 Treffer. Pfeiltasten und Enter oder ein Klick wählen
  aus und holen das Element in die Mitte.
- **Ein Element ansehen:** Ein Klick auf einen Punkt hebt ihn mit seinen direkten Nachbarn und den Linien dazwischen
  hervor; alles andere wird blass. Die Leiste rechts zeigt Art, Status, Prüfstand, Name, Bereich und Rahmen, die
  Beschreibung, Code-Pfade (mit Link zur Seite *Code*) und die **Verbindungen**: je Verbindung ein Knopf mit Richtung
  (→ ausgehend, ← eingehend, — ohne Richtung, ≡ gleicher Name), Verbindungs-Art und Name des Nachbarn. Ein Klick darauf
  springt zum Nachbarn – so hangelst du dich von Element zu Element durchs Projekt.
- **Auf dem Board öffnen:** Knopf in der Leiste, Doppelklick auf den Punkt oder Enter. Das Board öffnet sich am Element
  mit offenen Details. **Zurück** im Browser führt in den Graphen zurück, und die Auswahl ist wieder da. Sie steht in
  der Adresse (`?node=…`), so lässt sich auch ein Link darauf weitergeben.
- **Vom Board in den Graphen:** In den Details eines Elements öffnet das Netz-Symbol neben dem Titel (*Im Wissensgraphen
  zeigen*) den Graphen mit diesem Element ausgewählt. Ist es kein Baustein (etwa eine Notiz ohne Art), schaltet die
  Seite dafür auf *Alles* um. Gehört es gar nicht zum Graphen (etwa ein Rahmen ohne Pfeil, eine leere Notiz oder ein
  Bild ohne Titel), sagt die Seite das: „Dieses Element gehört nicht zum Wissensgraphen – gib ihm eine Art oder
  verbinde es mit einem Pfeil.“
- **Abwählen:** Esc, ein Klick ins Leere oder das X in der Leiste.

### Den Weg zwischen zwei Elementen finden

- Ein Element auswählen, dann **Umschalt + Klick** auf ein zweites – oder in der Leiste **Weg zu …** wählen und das Ziel
  anklicken oder in der Suche auswählen.
- Der kürzeste Weg (höchstens 8 Schritte) leuchtet auf. Die Leiste zeigt die Schritte, etwa „Login-Seite — ruft auf →
  POST /auth/login — ruft auf → Anmeldung“; ein Klick auf einen Schritt holt das Element in die Mitte.
- Von Haus aus zählt jede Linie in beide Richtungen („Wie hängen A und B überhaupt zusammen?“). Mit **Pfeilrichtung
  beachten** geht der Weg nur in Pfeilrichtung („Ruft A über Umwege B auf?“); Pfeile ohne Spitze zählen weiter in
  beide Richtungen.
- Gibt es keinen Weg, sagt die Leiste das: „Keine Verbindung innerhalb von 8 Schritten“ – oder, wenn gar nichts die
  beiden verbindet, „Die beiden Elemente liegen auf verschiedenen Inseln“. Oft fehlt genau dort ein Pfeil. Gibt es mit
  *Pfeilrichtung beachten* nur einen Weg gegen die Pfeile, steht dort „Kein Weg in Pfeilrichtung – ohne Pfeilrichtung
  hängen die beiden zusammen.“
- Gezählt wird, was gerade zu sehen ist: Ausgeblendete Arten zählen nicht mit, graue Linien nur, solange *Gleiche Namen
  verbinden* an ist. Esc schließt zuerst den Weg, dann die Auswahl.

### Überblick

Solange nichts ausgewählt ist, zeigt die Leiste den **Überblick** über das, was gerade zu sehen ist:

- **Kacheln:** Elemente, Verbindungen, Bereiche und **Inseln** (Gruppen, die untereinander, aber nicht mit dem Rest
  verbunden sind).
- **Zentrale Bausteine:** die 8 Elemente mit den meisten Pfeilen – oft das Herz des Systems, und das, was man bei
  Änderungen besonders im Blick haben sollte.
- **Ohne Verbindung:** Elemente mit Art, aber ohne Pfeil – gezählt je Art, die ersten 12 als Knöpfe. Hier fehlt oft
  ein Bezug, etwa bei einer Entscheidung, die noch auf keinen Baustein zeigt.
- Ein Klick auf einen Eintrag wählt das Element aus.

### Aktueller Stand und Sonderfälle

- Oben stehen die Zahlen (Elemente, Verbindungen, Bereiche) und die Uhrzeit des Stands. Was andere oder KIs
  inzwischen ändern, baut den Graphen nicht von selbst um – sonst spränge er unter der Maus weg. Stattdessen erscheint
  **Seit dem Laden hat sich etwas geändert**; ein Klick darauf oder auf **Neu laden** holt den aktuellen Stand.
- Gibt es noch nichts mit Art oder Pfeil, steht dort „Noch nichts zu zeigen“ mit dem Weg zu den Bereichen. Gibt es
  Elemente, aber keine Pfeile, erscheinen die Punkte mit dem Hinweis „Noch keine Verbindungen“.
- Sehr große Projekte: Die Seite zeigt höchstens 5 000 Elemente, die am stärksten verbundenen zuerst; ein Hinweis sagt
  das.
- Führt ein Link zu einem Element, das es nicht mehr gibt: „Dieses Element gibt es nicht mehr.“ Gibt es das Element,
  gehört es aber nicht zum Graphen: „Dieses Element gehört nicht zum Wissensgraphen …“ (siehe *Vom Board in den Graphen*).
- Auf schmalen Bildschirmen steht die Leiste unter der Fläche; ein Klick auf einen Punkt holt sie ins Bild. Dort
  scrollt das Mausrad die Seite weiter – gezoomt wird mit Strg + Mausrad, zwei Fingern oder den Knöpfen.

### Für KIs

KIs bekommen dieselbe Auskunft als Text über **ein** Werkzeug: MCP `incuzio_get_knowledge_graph`, REST
`GET /api/v1/graph` (JSON, mit `?format=text` als Markdown). Claude im Board-Chat hat es auch (`get_knowledge_graph`).
Das Werkzeug liest nur; jeder Team-Schlüssel und jede verbundene KI darf es, auch ohne Lösch-Erlaubnis. Es gibt drei
Formen:

- **Ohne `focus` – der Überblick:** Größe, Inseln, zentrale Bausteine, je Bereich jedes Element mit seinen Verbindungen
  und die Elemente mit Art ohne Verbindung.
- **Mit `focus` – die Umgebung eines Elements:** alles bis `depth` Schritte darum herum (1–3, Standard 1). Für Fragen
  wie „Was hängt an X?“ oder „Was berührt eine Änderung an X?“. `focus` ist `boardId:itemId`, die Element-ID oder der
  genaue Name; passt das auf mehrere Elemente, nennt die Antwort sie zur Auswahl.
- **Mit `focus` und `to` – der Weg:** der kürzeste Weg zwischen zwei Elementen (höchstens 8 Schritte, mit `directed`
  nur in Pfeilrichtung). Für „Wie hängt A mit B zusammen?“.

Dazu `scope` (`core` = Bausteine, Standard; `all` = alles), `roles` (nur bestimmte Arten), `board_id` (REST `boardId`,
nur ein Bereich), `same_name` (REST `sameName`; `false` = ohne graue Linien) und `limit` (Standard 200, höchstens 2 000;
die am stärksten verbundenen zuerst). Jedes Element nennt Bereich, ID, Art, Status, Rahmen, Code-Pfade und Prüfstand
und hat einen Link in die App; die Antwort hat dazu einen Link auf die Seite *Wissensgraph*. Beispiele:
`incuzio_get_knowledge_graph` `{ "focus": "Anmeldung", "depth": 2 }` oder
`GET /api/v1/graph?focus=Login-Seite&to=Anmeldung&format=text`. Ein einzelnes Element mit Beschreibung, Kommentaren
und Aufgaben liefert weiter `incuzio_get_item`, die Suche nach Text `incuzio_search_items`.

---

## 30. Berichte

Die Seite **Berichte** (Team-Menü, unter *Wissensgraph*) hält auf Knopfdruck fest, wie es um einen Sprint, eine Woche
oder das ganze Projekt steht. Ein Bericht ist eine **Momentaufnahme**: Seine Zahlen werden beim Erstellen eingefroren
und ändern sich danach nicht mehr – auch wenn das Team weiterarbeitet, Aufgaben löscht oder einen Sprint umbenennt.
So lässt sich später nachlesen, wie es damals stand. Zu jedem Bericht kann ein **Fazit** gehören, das ein Mensch oder
eine KI dazuschreibt, und jeder Bericht lässt sich als **Markdown** oder **PDF** herunterladen und weitergeben – auch
an Leute, die Incuzio gar nicht nutzen. Ein Team kann bis zu 500 Berichte sammeln. Menschen und KIs erstellen und
lesen sie gleichermaßen.

Der Unterschied zur **Statistik** (Abschnitt 23): Die Statistik rechnet bei jedem Öffnen neu und zeigt immer den
heutigen Stand. Ein Bericht bleibt, wie er war.

### Die drei Arten

**Sprint-Bericht** – Plan und Ergebnis eines Sprints:

- **Überblick** in Kacheln: *Geplant* (darunter z. B. „+2 dazu · −1 raus“, wenn der Stand beim Start bekannt ist),
  *Erledigt* („15 von 24 (63 %)“ – gezählt von allen Aufgaben, die am Ende im Sprint liegen, also mit den
  dazugekommenen; darunter zum Vergleich der vorige Sprint, gezählt genauso), *Offen* – bei einem abgeschlossenen
  Sprint *Nicht geschafft* –, *Aufwand erledigt* („34 von 50“ Punkten derselben Aufgaben; darunter „geplant: 40“,
  wenn beim Start ein anderer Aufwand geplant war), *Überfällig* (solange der Sprint nicht abgeschlossen ist) und
  *Ø Durchlaufzeit* von „angefangen“ bis „erledigt“ (darunter der Median).
- **Sprintziel**, wenn eines gesetzt ist.
- **Verlauf:** offene Aufgaben am Ende jedes Tages gegen die Ideallinie – mit *Als Tabelle* und *Als Bild* wie in der
  Statistik.
- Tabellen **Erledigt** (mit Datum und dem Namen dessen, der die Aufgabe auf *Fertig* gesetzt hat – auch einer KI),
  **Offen** bzw. **Nicht geschafft** (Status, Zuständig, Aufwand, Fälligkeit; Überfälliges in Rot und mit dem Wort
  „überfällig“) und **Änderungen während des Sprints**: welche Aufgaben nach dem Start dazugekommen sind und welche
  herausgenommen wurden.
- **Nach Person** und **Menschen und KIs** („12 von Menschen erledigt, 3 von KIs.“).

Der „vorige Sprint“ ist der zuletzt abgeschlossene Sprint, der vor dem Start dieses Sprints zu Ende ging. Fehlen die
Daten (Start oder Ende sind freiwillig), ist es der zuletzt abgeschlossene, der vor diesem Sprint angelegt wurde.

**Wochenstatus** – eine Woche von Montag bis Sonntag:

- **Überblick:** *Erledigt*, *Aufwand erledigt*, *Angefangen* und *Neu angelegt* – jeweils mit dem Wert der Vorwoche
  darunter – sowie *Überfällig* und *Fällig nächste Woche*.
- Tabellen: was in der Woche erledigt wurde; was angefangen wurde und noch nicht fertig ist; was beim Erstellen
  überfällig war; was in den sieben Tagen nach der Woche fällig wird.
- **Laufender Sprint** (erledigt von gesamt, Ende) und **nächster Meilenstein** („bis dahin 8 Aufgaben fällig, davon
  3 offen“).
- **Entscheidungen**, deren Datum in der Woche liegt oder die in der Woche geändert wurden.
- **Aktivität:** Kacheln *Board-Änderungen von Menschen* und *Board-Änderungen von KIs* (gezählt wie in der
  Statistik: als gebündelte Einträge im Protokoll), die erledigten Aufgaben, getrennt nach Menschen und KIs, die
  aktivsten Bereiche (mit der Zahl ihrer *Einträge in der Aktivität*) und bis zu 12 bemerkenswerte Einträge aus dem
  Protokoll – ohne die gebündelten Board-Änderungen.
- **KI-Änderungen:** wie viele einzelne Elemente und Aufgaben KIs in der Woche geändert haben – gezählt wie im Reiter
  *KI-Änderungen* (Abschnitt 22). Diese Zahl ist deshalb meist größer als die Kachel *Board-Änderungen von KIs*.
- **Nach Person**.

**Projektstand** – das ganze Projekt im Moment:

- **Überblick:** Bereiche, Elemente (davon mit Art), offene Aufgaben, insgesamt erledigt, überfällig, offene
  Entscheidungen.
- **Laufende Sprints** mit Ziel, Ende und Fortschritt; die **nächsten Termine** (bis zu 5; bei Meilensteinen, wie
  viele Aufgaben bis dahin fällig und noch offen sind).
- **Aufgaben:** offen je Status, niemandem zugewiesen, Ø Durchlaufzeit; **Erledigt pro Monat** für die letzten sechs
  Monate.
- **Ziele und Features:** die zehn mit dem meisten Aufwand, mit Stand, Fortschritt und Fertig-Datum.
- **Offene Entscheidungen** (bis zu 15) mit Bereich, dazu die Zahl der getroffenen.
- **Bausteine:** Elemente je Art – in der App mit dem Link **Im Wissensgraph ansehen** (Abschnitt 29) –, **Bereiche**
  mit ihren Elementen und Rahmen und der **Prüfstand** (geprüft, ungeprüft von KIs, seit Prüfung geändert, Prüfung
  veraltet, nie geprüft; Abschnitt 20).
- **Nach Person**.

Die Abschnitte **Nach Person** gibt es nur, solange im Team *Statistik pro Person* eingeschaltet ist (siehe
*Datenschutz* unten).

### Einen Bericht erstellen

1. **Neuer Bericht** oben rechts – bei einer leeren Liste *Ersten Bericht erstellen*.
2. **Art** wählen; darunter steht in einem Satz, was hineinkommt.
   - *Sprint-Bericht:* den Sprint auswählen. Vorausgewählt ist der laufende, sonst der zuletzt abgeschlossene. Hat das
     Team noch keinen Sprint, sagt der Dialog das, und der Knopf bleibt gesperrt.
   - *Wochenstatus:* *Diese Woche*, *Letzte Woche* oder *Andere …* mit einem beliebigen Tag der gewünschten Woche
     (nicht in der Zukunft, höchstens zwei Jahre zurück). Darunter steht der Zeitraum, etwa „Mo., 30.11. –
     So., 06.12.2026“. Montags ist *Letzte Woche* vorausgewählt – dann geht es meist um die Woche, die gerade zu Ende
     ging.
   - *Projektstand:* nichts weiter zu wählen.
3. **Titel** (optional): Ohne eigenen Titel heißt der Bericht automatisch, z. B. „Sprint-Bericht: Sprint 3“,
   „Wochenstatus 30.11.–06.12.2026“ oder „Projektstand 07.12.2026“; das Feld zeigt diesen Titel als Vorschlag. Den
   automatischen Titel sieht jede Person in ihrer Sprache.
4. **Fazit** (optional): gleich mitschreiben oder später in der Ansicht.
5. **Bericht erstellen** (oder Enter). Der Bericht ist gespeichert, und seine Ansicht öffnet sich.

Schneller geht es aus dem Sprint heraus: Auf dem Aufgaben-Board steht im Menü „…“ eines Sprints **Sprint-Bericht
erstellen** – der Dialog öffnet sich mit diesem Sprint.

Tage und Wochen zählen in deiner Ortszeit; sie wird mit dem Bericht gespeichert. Für KIs gilt deutsche Zeit
(Europe/Berlin).

### Die Liste

- Neueste zuerst, Filter *Alle · Sprint · Woche · Projekt*. Nach 100 Berichten holt *Ältere laden* die nächsten.
- Jede Zeile nennt den Titel (ein Klick öffnet den Bericht), den Zeitraum, wer ihn erstellt hat („von Anna“, „von
  Claude (Anna)“), das Datum und „mit Fazit“, wenn es eins gibt. Der Chip **KI** zeigt, dass ihn eine KI oder ein
  Programm über die API erstellt hat.
- Das Menü „…“ einer Zeile lädt den Bericht als *Markdown* oder *PDF* herunter; *Löschen* steht dort nur für die, die
  ihn löschen dürfen.
- Erstellt, ändert oder löscht jemand einen Bericht – auch eine KI –, sehen das alle sofort, ohne neu zu laden.

### Die Ansicht

- Oben stehen Titel, Art, **Stand** (wann die Zahlen eingefroren wurden, z. B. „Stand 07.12.2026, 14:32“), wer den
  Bericht erstellt hat und gegebenenfalls der Chip **KI**; darunter Team, Zeitraum und beim Sprint sein Status.
- Knöpfe: **Markdown** und **PDF** zum Herunterladen, **Mit aktuellen Zahlen neu erstellen** und im Menü „…“
  **Umbenennen** (leer lassen = wieder der automatische Titel) und **Löschen**.
- **Mit aktuellen Zahlen neu erstellen** legt einen **neuen** Bericht mit denselben Einstellungen an (derselbe Sprint,
  dieselbe Woche). Der alte bleibt, wie er ist – so lassen sich zwei Stände nebeneinanderlegen. Ist der Sprint
  inzwischen gelöscht, geht das nicht mehr.
- Darunter folgen das **Fazit**, der Kasten **Gut zu wissen** (falls es Hinweise gibt) und die Abschnitte der Art.
- Die Ansicht folgt deiner Sprache: Überschriften, Datumsformat und automatischer Titel wechseln, die Zahlen bleiben
  dieselben. Was im Team geschrieben wurde (Aufgabentitel, Namen, Fazit), bleibt, wie es ist.

### Das Fazit

- Das Fazit sagt in Worten, was die Zahlen bedeuten: was gut lief, was nicht, was als Nächstes kommt. Es steht in der
  Ansicht ganz oben und in Markdown und PDF gleich unter dem Kopf.
- **Fazit schreiben** bzw. **Bearbeiten** öffnet ein Textfeld (bis 4 000 Zeichen; Markdown geht, also **fett**,
  Listen und Links). **Strg + Enter** (Mac: Cmd + Enter) oder *Speichern* speichert, **Esc** oder *Abbrechen* verwirft
  die Änderung. Wer das Feld leert und speichert, entfernt das Fazit.
- Darunter steht, wer es zuletzt geschrieben hat und wann, z. B. „Fazit von Claude (Anna) · 07.12.2026, 14:40“.
- Jedes Mitglied kann das Fazit schreiben oder ändern; eine neue Fassung ersetzt die alte. Im Protokoll steht nur das
  erste Fazit eines Berichts.
- Eine KI kann das Fazit selbst schreiben – Claude im Board-Chat („Lies den Sprint-Bericht und schreib ein Fazit“)
  oder deine verbundene KI über `incuzio_update_report`.
- Titel und Fazit sind das Einzige, was sich nach dem Erstellen noch ändern lässt. Die Zahlen bleiben eingefroren.

### Herunterladen und weitergeben

- **Markdown** (`.md`): reiner Text mit Überschriften und Tabellen – für Wikis, Repos, Chat und E-Mail. Das Fazit steht
  als Zitat darin, der Verlauf als Tabelle (höchstens 15 Tage, gleichmäßig ausgewählt; erster und letzter Tag sind
  immer dabei).
- **PDF**: zum Lesen, Drucken und Verschicken, A4 hochkant – Kopf mit Titel und Stand, das Fazit in einem Kasten, die
  Hinweise, Kacheln, der Verlauf als Diagramm und die Tabellen. Lange Tabellen gehen auf der nächsten Seite mit
  wiederholtem Kopf weiter; unten auf jeder Seite steht „Seite x von y“. Das Fazit erscheint dort als schlichter Text
  (ohne Fett und Links) mit höchstens 40 Zeilen; ist es länger, verweist das PDF auf die App.
- Beide Dateien entstehen in deiner Sprache und tragen einen sprechenden Namen aus Titel und Erstellungstag, z. B.
  „Sprint-Bericht Sprint 3 – 2026-12-07.pdf“. Schrägstriche im Titel (etwa im Datum „30/11–06/12“) werden dabei zu
  Bindestrichen, andere Zeichen, die Dateinamen nicht erlauben, fallen weg.
- Eine heruntergeladene Datei ist eine Kopie: Löschst du den Bericht später in Incuzio, bleibt sie, wo sie ist.

### Gut zu wissen

Haben Zahlen eine Einschränkung, steht über den Abschnitten der Kasten **Gut zu wissen** – in Markdown und PDF
ebenso. Die Hinweise:

- **„Geplant“ ist die Zuordnung beim Erstellen dieses Berichts** – vom Sprintstart gibt es keinen Schnappschuss (siehe
  unten). Als geplant zählt dann, was beim Erstellen im Sprint liegt; Verschiebungen während des Sprints sind nicht
  sichtbar.
- **„Geplant“ ist der Stand beim Abschluss** – vom Sprintstart gibt es keinen Schnappschuss, wohl aber vom Abschluss
  (etwa wenn ein Sprint direkt von *Geplant* auf *Abgeschlossen* gesetzt wurde). Als geplant zählt dann, was beim
  Abschluss im Sprint lag; Verschiebungen während des Sprints sind nicht sichtbar.
- **Vom Abschluss des Sprints gibt es keinen Schnappschuss** – Aufgaben und Stände sind vom Erstellen des Berichts.
- **Erledigt-Daten sind geschätzt (~)** – bei Aufgaben, die schon vor dem Aufgaben-Verlauf erledigt waren
  (Abschnitt 11).
- **Die Woche war beim Erstellen noch nicht vorbei.**
- **Das Aktivitätsprotokoll reicht nur bis … zurück** – es hebt nur etwa die letzten 3 000 Einträge eines Teams auf.
- **KI-Änderungen werden nur 30 Tage aufbewahrt** – für ältere Wochen fehlt diese Zahl.
- **Lange Listen enden nach 300 Einträgen** – darunter steht dann „… und 12 weitere“.
- Stammt ein Bericht aus einer neueren Version von Incuzio, sagt die Ansicht das, statt etwas Falsches zu zeigen.

### Sprint-Schnappschüsse: was beim Start geplant war

Damit der Sprint-Bericht zeigen kann, was **geplant** war und was sich unterwegs geändert hat, merkt sich Incuzio bei
zwei Gelegenheiten, welche Aufgaben im Sprint liegen (ein *Schnappschuss*):

- **Beim Starten** (*Sprint starten*, auch durch eine KI) – das ist der Plan. Er wird nur einmal festgehalten: Wer den
  Sprint abschließt und wieder öffnet, behält den ersten Startstand. Liegt beim Start keine Aufgabe im Sprint, wird
  nichts festgehalten.
- **Beim Abschließen** – das ist das Ergebnis. Wird ein Sprint nach dem Wiederöffnen erneut abgeschlossen, gilt der
  neue Stand. Ein Bericht über einen abgeschlossenen Sprint zeigt deshalb den Stand beim Abschluss, auch wenn Aufgaben
  danach in einen anderen Sprint wandern oder gelöscht werden. Gelöschte Aufgaben erscheinen blass mit „(gelöscht)“.
  Liegt beim Abschließen keine Aufgabe im Sprint, wird nichts festgehalten (ein Stand aus einem früheren Abschluss
  fällt weg). So zeigt der Bericht über einen Sprint, der gleich als *abgeschlossen* nachgetragen wurde, die Aufgaben,
  die ihm danach zugeordnet wurden – mit dem Hinweis, dass es vom Abschluss keinen Schnappschuss gibt.
- **Zurück in die Planung** verwirft beide; beim nächsten Start beginnt es neu. Wird der Sprint gelöscht, verschwinden
  sie ebenfalls – Berichte über ihn bleiben.

**Erst planen, dann starten.** Schnappschüsse gibt es erst seit dem Update, das die Berichte gebracht hat:

- Sprints, die davor gestartet wurden, haben keinen Startstand. Ihr Bericht trägt den Hinweis „„Geplant“ ist die
  Zuordnung beim Erstellen …“. Ab dem nächsten Sprint, der nach dem Update gestartet wird, ist alles da.
- Ein Sprint, der ohne Aufgaben gestartet wird, hat ebenfalls keinen – auch wenn die Aufgaben gleich danach dazukommen.
  Dasselbe gilt, wenn eine KI einen Sprint gleich als *aktiv* anlegt.

So geht es richtig: Sprint anlegen (er ist dann *Geplant*), die Aufgaben zuordnen, dann **Sprint starten**. Was danach
dazukommt oder herausgenommen wird, steht im Bericht unter *Änderungen während des Sprints*, und die Kachel *Geplant*
zeigt „+n dazu · −n raus“.

### Wer darf was

| Aktion | Mitglied | Admin, Besitzer |
|---|:---:|:---:|
| Berichte ansehen, erstellen, herunterladen | ✓ | ✓ |
| Umbenennen, Fazit schreiben und ändern (auch bei Berichten anderer) | ✓ | ✓ |
| Eigene Berichte löschen – auch die, die die eigene KI erstellt hat | ✓ | ✓ |
| Berichte anderer löschen | | ✓ |

Für KIs gilt:

- **Claude im Board-Chat** erstellt und liest Berichte und schreibt das Fazit; löschen kann er nicht.
- **Ein Team-Schlüssel** (Bots, Skripte) darf alles außer löschen – löschen nur mit dem Schalter *Darf löschen*
  (Abschnitt 14).
- **Deine eigene KI** (mit deinem Konto verbunden) darf nur löschen, wenn du ihr beim Verbinden die Lösch-Erlaubnis
  gegeben hast – und dann nur, was du selbst löschen dürftest: deine eigenen Berichte, als Admin oder Besitzer alle.

Löschen ist **endgültig** – für Berichte gibt es keinen Papierkorb. Vorher fragt die App nach: „„Sprint-Bericht:
Sprint 3“ wird endgültig gelöscht. Heruntergeladene Dateien bleiben unberührt.“

### Protokoll und Benachrichtigungen

- Neue Berichte, das erste Fazit und gelöschte Berichte stehen in der Aktivität unter *Aufgaben* (Abschnitt 12), mit
  Link zum Bericht und dem Titel in der Sprache des Lesers. Umbenennen und spätere Fassungen des Fazits erscheinen dort
  nicht.
- Hat das Team Discord eingerichtet und dort *Aufgaben* eingeschaltet (Standard), meldet Discord diese Einträge mit.
- „Neu seit deinem letzten Besuch“ (Abschnitt 28) zählt sie mit.

### Grenzen

- Bis zu 500 Berichte pro Team. Ist die Grenze erreicht, lösche zuerst alte.
- Titel bis 120 Zeichen, Fazit bis 4 000 Zeichen.
- Höchstens 20 neue Berichte pro Minute und Person bzw. Schlüssel.
- Wochenstatus nur für Wochen, die schon angefangen haben, und höchstens zwei Jahre zurück.
- Lange Listen im Bericht sind gekappt: je Liste 300 Aufgaben, 100 Änderungen im Sprint, 12 Protokolleinträge, 30
  Entscheidungen der Woche bzw. 15 offene, 5 Termine, 10 Ziele und Features. Was fehlt, steht als „… und 12 weitere“
  darunter.
- Alte Wochen: Das Aktivitätsprotokoll hebt nur etwa 3 000 Einträge pro Team auf, KI-Änderungen 30 Tage. Die Zahlen zu
  Aufgaben (erledigt, angefangen, Aufwand) kommen dagegen aus den Aufgaben und ihrem Verlauf und sind vollständig.
- **Gibt es (noch) nicht:** eigene Vorlagen oder frei zusammengestellte Abschnitte, Berichte, die von selbst entstehen
  (etwa jeden Freitag), öffentliche Links ohne Anmeldung, eine CSV-Datei, eine eingebaute KI-Zusammenfassung (das Fazit
  schreibt ein Mensch oder eine verbundene KI) und das Neuberechnen eines alten Berichts – dafür gibt es *Mit aktuellen
  Zahlen neu erstellen*.

### Datenschutz

Ein Bericht hält fest, was beim Erstellen da war – auch Namen und Texte:

- **Was drinsteht:** Titel von Aufgaben, Sprints, Entscheidungen, Bereichen und Features; die Namen der Zuständigen und
  derer, die etwas erledigt haben (auch „Claude (Anna)“); im Wochenstatus bis zu 12 Einträge aus dem Protokoll mit
  Namen; im Fazit, was jemand hineinschreibt; dazu, wer den Bericht erstellt und wer das Fazit geschrieben hat.
- **Was bleibt:** All das bleibt im Bericht, auch wenn die Aufgabe später gelöscht wird, jemand das Team verlässt oder
  der Eintrag aus dem Protokoll herausfällt. Das ist der Sinn einer Momentaufnahme – heißt aber auch: Was aus dem
  Projekt entfernt wurde, ist in alten Berichten weiter zu lesen.
- **Sprint-Schnappschüsse** speichern Titel, Nummer, Aufwand und Stand der Aufgaben und die zuständige Person nur als
  interne Kennung; den Namen setzt Incuzio erst beim Erstellen eines Berichts ein. Die Schnappschüsse verschwinden,
  wenn der Sprint zurück in die Planung geht, gelöscht wird oder das Team gelöscht wird.
- **Entfernen:** Wer etwas nicht mehr in einem Bericht haben will, löscht den Bericht – Mitglieder ihre eigenen, Admins
  und Besitzer jeden. Das geht jederzeit und ist endgültig. Heruntergeladene Dateien kann Incuzio nicht zurückholen;
  gib sie bewusst weiter.
- **Statistik pro Person:** Ist sie im Team ausgeschaltet (Abschnitt 23), zählt ein neuer Bericht nichts je Person,
  und die Abschnitte *Nach Person* fehlen in **allen** Berichten – auch in alten, in der App wie in Markdown und PDF.
  Namen an einzelnen Aufgaben (Zuständig, erledigt durch) bleiben sichtbar, so wie an der Aufgabe selbst. Auch die
  Rohdaten, die KIs als JSON abrufen (REST und `incuzio_get_report`), enthalten dann keine Zahlen je Person. Gespeichert
  bleiben die damals gezählten Zahlen trotzdem – wird der Schalter wieder eingeschaltet, erscheinen sie wieder; wer das
  nicht will, löscht solche Berichte.
- Liest Claude im Board-Chat einen Bericht, geht sein Inhalt an Anthropic – wie alles, was Claude liest (Abschnitt 13).

Wie Berichte und Schnappschüsse gespeichert sind, steht in Abschnitt 17 unter *Berichte*.

### Für KIs

KIs arbeiten mit Berichten wie ein Mitglied – über MCP, über REST oder als Claude im Board-Chat:

| Werkzeug (MCP) | REST | Wofür |
|---|---|---|
| `incuzio_create_report` | `POST /api/v1/reports` | Bericht erstellen. `kind`: `sprint` (dazu `sprint` = `active`, `last` oder eine Sprint-ID; ohne Angabe der laufende, sonst der zuletzt abgeschlossene), `weekly` (dazu `week` = `current`, `last` oder ein Tag `JJJJ-MM-TT`; ohne Angabe diese Woche, montags die letzte) oder `project`; optional `title` und `note`. Die Antwort nennt ID und Link und enthält den Bericht als Markdown. |
| `incuzio_update_report` | `PATCH /api/v1/reports/:id` | Fazit schreiben (`note`; ersetzt das bisherige, leer entfernt es) oder umbenennen (`title`; leer = automatischer Titel). |
| `incuzio_list_reports` | `GET /api/v1/reports` | frühere Berichte, neueste zuerst; Filter `kind`, Seiten mit `limit` und `before`. |
| `incuzio_get_report` | `GET /api/v1/reports/:id` | einen Bericht lesen. MCP: als Markdown (`language` `en`, `de` oder `tr`, Standard Englisch) oder als Rohdaten (`format: json`). REST: `?format=json` (Standard), `md` oder `pdf` in der Sprache der Anfrage (`X-Lang` oder `Accept-Language`, sonst Englisch). Als PDF gibt es einen Bericht nur über REST. |
| `incuzio_delete_reports` | `DELETE /api/v1/reports/:id` | löschen – nur mit Lösch-Erlaubnis (siehe *Wer darf was*); über MCP bis zu 20 auf einmal. |

Claude im Board-Chat hat dieselben Werkzeuge ohne Präfix (`create_report`, `update_report`, `list_reports`,
`get_report`), aber kein Löschen. Ein Bericht, den eine KI erstellt, erscheint sofort in der App, mit dem Chip **KI**
und ihrem Namen („Claude (Anna)“, „Build-Bot (API)“); ihr Fazit sehen alle sofort. Ein bewährter Ablauf: Sprint
abschließen → Sprint-Bericht erstellen → lesen → Fazit mit `incuzio_update_report` schreiben → den Link nennen
(Schritt für Schritt in [`KI-ANLEITUNG.md`](KI-ANLEITUNG.md)). Alle Parameter: [`MCP.md`](../MCP.md) und
[`API.md`](../API.md).

---

## 31. Mehrere Repos

Viele Projekte stecken nicht in einem einzigen Repo: Die Web-App liegt in einem, der Server in einem zweiten, die
Einstellungen für den Server-Betrieb in einem dritten. Incuzio verbindet bis zu **12 Repos** mit einem Projekt. Boards,
Aufgaben, die Seite *Code* und die KIs sehen sie dann wie ein Ganzes – und trotzdem bleibt klar, was wo liegt.

**Mit einem Repo ändert sich nichts.** Alles aus diesem Kapitel erscheint erst, wenn mindestens zwei Repos zum Projekt
gehören. Die Beispiele benutzen ein Team mit drei Repos auf GitHub: `studio/web` (die Web-App), `studio/api` (der
Server) und `studio/infra` (Docker und Server-Einstellungen).

### Repos auswählen

Zwei Schritte – erst auf GitHub, dann in Incuzio:

1. **Auf GitHub freigeben.** Beim Verbinden (Abschnitt 24) fragt GitHub, welche Repos die App lesen darf: *Only select
   repositories* und alle Repos des Projekts anhaken. Später geht das über **Repos auf GitHub ändern** in derselben
   Karte. Incuzio merkt die Änderung von selbst; sonst hilft **Neu einlesen**.
2. **In Incuzio auswählen.** Unter **Einstellungen → Integrationen → GitHub** steht die Liste **Repos im Projekt** mit
   der Angabe „3 von höchstens 12“. Jedes Repo hat den Schalter **Gehört zum Projekt**. Nur Repos im Projekt werden
   eingelesen, erscheinen auf der Seite *Code* und sind für KIs sichtbar. Freigegebene Repos, die (noch) nicht dazugehören,
   stehen darunter unter „… weitere freigegebene Repos gehören nicht zum Projekt“ – dort nimmst du sie mit demselben
   Schalter auf.

Auswählen und alles Weitere in der Liste dürfen Besitzer und Admins; alle anderen sehen sie – mit Haupt-Repo, „Gehört
zum Projekt“ und „KIs dürfen dieses Repo lesen“ als ausgegraute Schalter, die den Stand zeigen.

**Was Incuzio von selbst auswählt:** Beim ersten Verbinden gehören alle freigegebenen Repos zum Projekt, solange es
höchstens 12 sind. Sind es mehr (etwa weil eine große Organisation *All repositories* freigegeben hat), gehört zunächst
keins dazu, und die Karte bittet: „Wähle, welche zum Projekt gehören.“ Später freigegebene Repos kommen von selbst dazu,
solange Platz ist – außer bei *All repositories*: Dort wählst du jedes neue Repo selbst aus.

**Abwählen kostet nichts.** Nimmst du ein Repo aus dem Projekt, bleiben seine Branches, Landkarten und die Liste der
geänderten Dateien gespeichert; sie sind nur ausgeblendet. Nimmst du es wieder auf, ist alles wieder da, und Incuzio holt
Dateiliste und Branches frisch. Zwei Dinge fehlen danach: Pushes aus der Zeit, in der das Repo nicht dazugehörte (im
Wärmebild ist dort eine Lücke), und für diese Zeit die Bewegung von Aufgaben. Code-Verweise auf das Repo bleiben auf den
Boards stehen; solange es fehlt, sagt die Detail-Leiste: „Repo „infra“ ist nicht verbunden – gesucht wird in allen.“
Erst **Trennen** (die ganze GitHub-Verbindung) vergisst alles.

### Kurzname, Rolle und Beschreibung

Jedes Repo in der Liste hat vier Angaben:

- **Kurzname** – der Name, unter dem das Repo im Projekt auftaucht: in Code-Verweisen (`api:server/auth.ts`), auf
  Code-Karten, bei Branches im Zeitstrahl und an Releases. Incuzio schlägt den Namen hinter dem Schrägstrich vor
  (`studio/api` → `api`); ist der schon vergeben, Besitzer und Name (`studio-api`), sonst mit angehängter Zahl.
  Erlaubt sind 2–30 Zeichen: Kleinbuchstaben, Ziffern, `-` und `_`, am Anfang ein Buchstabe oder eine Ziffer. Unter dem
  Feld steht, wie ein Verweis damit aussieht. **Umbenennen** ist unbedenklich: Incuzio merkt sich je Repo bis zu acht
  frühere Namen – heißt `backend` jetzt `api`, passen alte Verweise wie `backend:server/auth.ts` weiter. Dasselbe gilt,
  wenn ein Repo auf GitHub umbenannt oder verschoben wird. Frühere Namen bleiben ihrem Repo: Ein neu freigegebenes Repo
  bekommt keinen davon als Kurznamen, und von Hand lässt sich ein früherer Name eines anderen Repos nicht vergeben –
  sonst zeigten alte Verweise plötzlich ins falsche Repo.
- **Rolle** – Frontend, Backend, Full-Stack, Mobile, Infrastruktur, Bibliothek, Daten, Doku, Sonstiges oder *Ohne
  Rolle*. Sie hilft Menschen und KIs, sich zurechtzufinden.
- **Wofür ist es da?** – ein Satz, höchstens 200 Zeichen, etwa „Browser-Client in React“ (Zeilenumbrüche werden zu
  Leerzeichen – der Satz bleibt eine Zeile, auch im Briefing für KIs). Er steht auf der Karte des
  Repos in der Übersicht, im Briefing und bei `list_repos`. Fehlt er, zeigt die Übersicht, was der Code über sich sagt
  (README oder Paket-Beschreibung). Auch KIs können Rolle und Satz eintragen (`update_repo`); das steht im Protokoll.
- **KIs dürfen dieses Repo lesen** – aus: KIs bekommen aus diesem Repo weder Dateien noch Landkarte; sie erfahren nur,
  dass es gesperrte Repos gibt („1 weiteres Repo ist für KIs gesperrt“). Der Schalter für das ganze Team (Abschnitt 24)
  geht vor.

**Landkarte** neben dem Repo öffnet die Seite *Code* mit genau diesem Repo.

### Das Haupt-Repo

Ein Repo trägt das Schild **Haupt-Repo**. Code-Verweise ohne Repo-Angabe und KIs, die kein Repo nennen, schauen zuerst
dort. Von sich aus ist das Haupt-Repo das, was das Team schon vorher hatte: Kommt zu einem verbundenen Repo ein zweites
dazu, bleibt das erste Haupt-Repo – so behalten alle bisherigen Verweise ihre Bedeutung. Ein Klick auf **Haupt-Repo** an
einem anderen Repo ändert das; es muss dazu zum Projekt gehören. Verlässt das Haupt-Repo das Projekt, übernimmt das
nächste. Fehlt es nur in der Freigabe auf GitHub (etwa kurz abgewählt), übernimmt das nächste nur so lange: Kommt es
zurück, ist es wieder Haupt-Repo.

Tipp: Mach das Repo zum Haupt-Repo, auf das die meisten Elemente auf euren Boards zeigen – meist das größte oder das
älteste.

### Kurzname und die Schreibweise `api:pfad`

In Feldern vom Typ *Code-Verweis* (etwa *Code-Pfad* bei Modulen) und auf Code-Karten nennt ein Verweis sein Repo mit dem
Kurznamen und einem Doppelpunkt davor:

| Verweis | bedeutet |
|---|---|
| `api:server/auth.ts` | die Datei `server/auth.ts` im Repo `api` |
| `api:server/` | den Ordner `server` im Repo `api` |
| `api:server/auth.ts:42` | Zeile 42 davon |
| `infra:./Dockerfile` | das `Dockerfile` ganz oben in `infra` (`./` und `/` vorn fallen weg) |
| `studio/api:server/auth.ts` | dasselbe mit dem vollen Namen statt des Kurznamens |
| `server/auth.ts` | ohne Repo – Incuzio sucht in allen (siehe unten) |

Mehrere Verweise trennst du wie bisher mit Komma. Eine Vorsilbe gilt nur, wenn es ein Repo mit diesem Namen gibt: Ein
Pfad wie `docs/a:b.md` oder ein Text wie `TODO: aufräumen` bleibt, was er ist.

**Ohne Repo-Angabe** schaut Incuzio in allen Repos des Projekts nach:

- Hat **ein** Repo den Pfad, ist es dieses.
- Haben ihn **mehrere** (`README.md`, `package.json`, `src/index.ts`), zeigt die Detail-Leiste das Schild
  **mehrdeutig**. Gemeint ist so lange das Haupt-Repo (oder, wenn es den Pfad nicht hat, das erste mit dem Pfad).
  Daneben steht je Repo ein Knopf wie **api festlegen**: Ein Klick schreibt den Kurznamen vor den Pfad, und der Verweis
  ist eindeutig.
- Hat ihn **keins**, steht dort **veraltet** wie bisher.

Code-Karten aus dem Code-Fenster und Elemente, die du im Abgleich mit **Aufs Board** anlegst, bekommen den Kurznamen von
selbst. Willst du sicher sein, schreib ihn immer dazu – KIs werden ausdrücklich darum gebeten.

### Alle Repos auf einen Blick

Auf der Seite **Code** steht oben die Repo-Auswahl. **Alle Repos** zeigt die Übersicht:

- **Eine Karte je Repo** mit Kurzname, Schild *Haupt-Repo*, Rolle und vollem Namen (Link zu GitHub), dem Satz „Wofür ist
  es da?“ (oder, was der Code über sich sagt, mit Quelle), Größe in Dateien und Zeilen, den häufigsten Sprachen, den
  Bereichen (Pakete oder obere Ordner), wie viele Elemente auf den Boards darauf zeigen, Branches und offene Pull
  Requests. Unten steht der Stand der Landkarte – *Karte fertig* mit Alter, *Wird eingelesen …*, *Wartet auf einen
  freien Platz …*, *Einlesen gescheitert* oder *Noch nicht eingelesen* – und **Landkarte öffnen**.
- **Wie die Repos zusammenhängen** – was Incuzio im Code gefunden hat, als Linie von Repo zu Repo:
  - **nutzt Paket …**: Ein Repo bindet ein Paket ein, das ein anderes Repo selbst ist – etwa `web` nutzt `@studio/shared`,
    weil `studio/shared` in seiner `package.json` so heißt.
  - **gleiche Tabellen: …**: Beide Repos beschreiben dieselben Datenbank-Tabellen (aus `CREATE TABLE` und
    Prisma-Modellen) – meist teilen sie sich eine Datenbank.
  - **gleiche Adresse(n): …**: Beide Repos nennen dieselbe Server-Adresse, zum Beispiel `/auth/login`. Meistens ruft das
    eine (die Web-App) das andere (den Server) auf. Verglichen wird großzügig: Groß- und Kleinschreibung und alles ab `?`
    zählen nicht, Platzhalter wie `:id`, `{id}`, `<id>` oder `[id]` gelten als gleich, ein `api/` oder `v1/` vorn fällt weg
    – `/api/v1/Users/:id` und `/users/{id}` sind also dieselbe Adresse. Nicht gezählt werden Adressen, die fast jeder
    Dienst hat (`/health`, `/metrics`, `/ping`, `/status`, `/version` und ähnliche), und Adressen ohne festen Teil.
    Das ist ein **Hinweis, kein Beweis**: Incuzio erkennt keine Aufrufe, nur dieselbe Adresse an zwei Orten. Ein Proxy,
    der Adressen umschreibt, oder ein ganz anderer Präfix können eine echte Verbindung verbergen; zwei Dienste mit einer
    zufällig gleichen Adresse sehen verbunden aus. **Beispiele** nennt die Stellen mit Datei und Zeile zum Nachprüfen.
- **In allen Repos suchen …** – das Suchfeld findet Dateien, Funktionen, Schnittstellen und Tabellen in allen Repos; die
  Treffer tragen den Kurznamen, ein Klick öffnet die Landkarte des Repos an dieser Stelle.
- **Abgleich über alle Repos:** **Verweise, die in mehreren Repos passen** (mit einem Knopf je Repo; der hervorgehobene
  ist der, der zurzeit gilt – ein Klick öffnet die Datei dort) und **Verweise ins Leere** mit dem Repo, in dem der Pfad
  fehlt. Die Liste „Bausteine ohne Element auf einem Board“ steht beim einzelnen Repo.

Wählst du ein einzelnes Repo, ist die Seite genau die aus Abschnitt 25 – nur für dieses Repo. Wie die Wahl gemerkt wird
und in der Adresse steht, steht dort unter „Welches Repo die Seite zeigt“.

### Aufgaben über mehrere Repos

Oft braucht eine Aufgabe Änderungen in mehreren Repos – die Anmeldung zum Beispiel im Server und in der Web-App. Dann
legst du in jedem Repo einen Branch mit der Nummer der Aufgabe an (`qb-12-login` in `web` und in `api`); beide gehören
automatisch zu #12.

- **Status:** Der erste Branch schiebt die Aufgabe nach *In Arbeit*, ein offener Pull Request nach *Review* – wie bei
  einem Repo. Nach einem Merge kommt sie aber erst nach *Fertig*, wenn in keinem anderen Repo noch ein Branch derselben
  Aufgabe offen ist (ohne Pull Request oder mit offenem). Bis dahin bleibt sie in *Review*, und das Protokoll sagt warum:
  „Pull Request #5 gemerged – noch offen: api: qb-12-login“. Mit dem letzten Merge geht sie nach *Fertig*.
- **Ein Branch wird nicht mehr gebraucht?** Lösch ihn auf GitHub oder schließ seinen Pull Request ohne Merge – ist ein
  anderer schon gemerged, geht die Aufgabe dann von selbst nach *Fertig*. **Lösen** im Aufgaben-Fenster nimmt den Branch
  nur von der Aufgabe; danach schiebst du sie selbst weiter.
- **Auf der Karte** zeigt das Branch-Schild „1/2 PRs“; das Aufgaben-Fenster listet unter **Branches und Pull Requests**
  jeden Branch mit Kurznamen, Stand und Link.
- **Zeitstrahl:** In der Spur *Branches* steht der Kurzname vor dem Branch („api: qb-12-login“), Releases heißen
  „Release v1.0 (web)“.
- Jede Bewegung durch GitHub steht unter **Einstellungen → Aktivität → KI-Änderungen** (Urheber „GitHub“) und lässt sich
  dort zurücknehmen. Ohne **Aufgaben-Status folgt den Branches** bewegt sich nichts.

### Mehrere GitHub-Konten

Liegen Repos in verschiedenen Konten – das Frontend in der Organisation, ein Werkzeug im eigenen Konto –, verbindest du
beide mit demselben Projekt:

1. In der GitHub-Karte **Weiteres GitHub-Konto verbinden** klicken.
2. Auf GitHub das andere Konto oder die Organisation wählen und dort die Repos freigeben.
3. Zurück in Incuzio stehen die neuen Repos in der Liste; für sie gilt alles oben (Gehört zum Projekt, höchstens 12
   insgesamt, Kurzname …).

Ab zwei Konten zeigt die Karte den Abschnitt **GitHub-Konten** mit jedem Konto und der Zahl seiner Repos. **Konto
entfernen** nimmt die Repos dieses Kontos aus dem Projekt; ihre Branches und Landkarten bleiben gespeichert und sind
wieder da, wenn du das Konto erneut verbindest. Die App bleibt dabei auf GitHub installiert – deinstallieren musst du sie
dort. Gibt ein Repo über zwei Konten frei, zählt es einmal. **Trennen** trennt alle Konten auf einmal.

Voraussetzung: Die GitHub App muss sich in anderen Konten installieren lassen (*Any account*). Wie das geht, steht in
[GITHUB-EINRICHTEN.md](GITHUB-EINRICHTEN.md) (Schritt 1, Punkt 5).

### Für KIs

- **Zuerst `incuzio_list_repos`** (REST `GET /api/v1/code/repos`): alle Repos mit Kurzname, Rolle, Satz, Hauptzweig,
  Größe, Stand der Landkarte und wie sie zusammenhängen; mit `branches` auch die offenen Branches und Pull Requests je
  Repo (mit `task` nur die einer Aufgabe). Das Briefing hat ab zwei Repos einen Abschnitt *Code (GitHub)* mit denselben
  Namen.
- **`repo`** nehmen `list_code`, `read_code`, `get_code_map`, `lookup_file` und `get_project_map` (Kurzname oder
  `owner/name`). Pfade dürfen das Repo auch selbst nennen: `api:server/auth.ts`. Ohne Angabe gilt das einzige Repo mit
  dem Pfad, sonst das Haupt-Repo; Liste, Suche und Übersicht gehen über alle Repos. Passt ein Name auf mehrere Repos
  oder gibt es einen Branch in mehreren, sagt die Antwort, welche in Frage kommen.
- **Schreiben:** Code-Pfade auf dem Board immer als `alias:pfad`. `incuzio_update_repo` (REST
  `PATCH /api/v1/code/repos/:repo`) trägt Rolle und Satz ein; Kurzname, Haupt-Repo, Auswahl und KI-Zugriff stellen nur
  Admins in der App ein.
- Gesperrte Repos fehlen in allen Antworten; genannt wird nur ihre Zahl. Zeigt ein Verweis auf dem Board in ein
  gesperrtes Repo, bekommt die KI nur den Pfad (`hidden`) – ohne Repo und ohne, ob es die Datei gibt. Verweise ohne Repo
  sucht sie nur in den Repos, die sie lesen darf; findet sie den Pfad dort nicht, gilt er als unbekannt, nicht als
  veraltet (er könnte im gesperrten Repo liegen).
- Das Plugin für Claude Code (`/incuzio:landkarte`, `/incuzio:projektkarte`) und die Vorlage `AGENTS.md` kennen die
  Schreibweise.

### Grenzen

- **Höchstens 12 Repos** im Projekt (der Betreiber stellt das mit `GITHUB_MAX_REPOS` um).
- **Einlesen:** Der Server liest höchstens zwei Landkarten zugleich ein (`CODEMAP_BUILD_SLOTS`); die übrigen warten.
  Nach einem Push wird eine Karte nur dann gleich neu eingelesen, wenn sie in den letzten 14 Tagen jemand angesehen hat –
  sonst beim nächsten Ansehen. Karten von Branches: sechs je Repo, zwölf im ganzen Team.
- **Suchen und Abgleichen:** Die Suche „in allen Repos“ geht über höchstens 8 Repos (je Art 12 Treffer pro Repo). Mit
  GitHub abgeglichen werden bei einem Aufruf höchstens vier Repos, jedes höchstens einmal pro Minute; die Liste der
  Branches zeigt je Repo höchstens 100.
- **Verbindungen zwischen Repos** sind Hinweise aus dem Code (siehe oben). Welche Funktion welche Schnittstelle in einem
  anderen Repo aufruft, erkennt Incuzio nicht.
- **Pushes vor dem Verbinden** oder aus der Zeit, in der ein Repo nicht zum Projekt gehörte, kennt Incuzio nicht
  (Wärmebild, „Code seit Prüfung geändert“).


---

## 32. Notizbücher

Ein Notizbuch ist ein Bereich aus **Seiten** statt einer Fläche – ähnlich wie in OneNote: links die Liste der Seiten,
rechts die offene Seite mit formatiertem Text. Gedacht für Ideen, Brainstorming, Besprechungsnotizen und alles, was
man eher schreibt als zeichnet. Freie Flächen und Notizbücher stehen nebeneinander unter *Bereiche*.

### Anlegen

*Bereiche → Neuer Bereich*, Art **Notizbuch**, dann eine Vorlage:

| Vorlage | Erste Seiten |
|---|---|
| Leer | eine leere *Erste Seite* |
| Ideen | *Ideen sammeln*, *Bewerten* (mit Top 3 und *Später*), *Nächste Schritte* (mit Checkliste) |
| Besprechungen | *Besprechungen* (Übersicht) mit einer Unterseite für die Besprechung von heute |

Die ersten Seiten entstehen in der Sprache der Person, die das Notizbuch anlegt. Name, Farbe und Symbol funktionieren
wie bei jedem Bereich; ein Klick auf den Namen oben links benennt das Notizbuch um. Die Art lässt sich später nicht
ändern.

### Die Seitenliste

- **Neue Seite** (unten links) legt eine leere Seite an. Der Pfeil daneben bietet die **Besprechungsnotiz**: Titel mit
  Datum, darunter *Datum*, *Teilnehmende* und die Abschnitte *Themen*, *Entscheidungen* und *Aufgaben* (als Checkliste).
  Außerdem die **Tabelle**: eine Seite, die nur aus einer Liste als Tabelle besteht – Spalten *Eintrag*, *Wer*,
  *Bis wann* und *Notiz*, drei leere Zeilen, der Titel *Tabelle* ist zum Überschreiben markiert.
- Seiten lassen sich bis zu **drei Ebenen** tief schachteln (Seite, Unterseite, Unter-Unterseite). Das Menü einer Seite
  (⋯) bietet *Unterseite anlegen*, *Nach oben*, *Nach unten*, *Zur Unterseite machen*, *Eine Ebene höher* und *Löschen*.
  Der kleine Pfeil vor einer Seite klappt ihre Unterseiten ein und aus; der Browser merkt sich das.
- Hat zuletzt eine KI eine Seite geändert, steht ein kleiner Funke neben ihrem Titel.
- **Suchen:** Das Feld über der Liste durchsucht Titel und Text aller Seiten des Notizbuchs. Jedes Wort muss vorkommen,
  Treffer im Titel stehen vorn, darunter ein Ausschnitt aus dem Text.
- **Papierkorb** (unten links, mit Zahl): Gelöschte Seiten bleiben samt ihrer Unterseiten 30 Tage dort und lassen sich
  zurückholen. Gibt es die übergeordnete Seite nicht mehr, kommt die Seite auf die oberste Ebene.
- Der Link zu einer Seite ist die Adresse des Notizbuchs mit `?page=<Seiten-ID>`. So verlinken Aufgaben, die Aktivität
  und andere Seiten. Ohne Angabe öffnet das Notizbuch die zuletzt offene Seite.

### Schreiben

- Oben steht der Titel, darunter der Text. Gespeichert wird von selbst knapp eine Sekunde nach dem Tippen (oben rechts:
  *Speichert …*, *Gespeichert*). `Strg + S` speichert sofort, beim Wechseln der Seite und beim Schließen wird ebenfalls
  gespeichert. Unter dem Titel steht, wer die Seite zuletzt geändert hat und wann.
- **Werkzeugleiste:** Überschrift 1–3, normaler Text, fett, kursiv, durchgestrichen, Code, Aufzählung, nummerierte
  Liste, Checkliste, Zitat, Codeblock, Trennlinie, Tabelle, Link, *Aufgabe aus der Markierung* und *Frühere Fassungen*.
  Sie bleibt beim Scrollen oben stehen.
- **Tabellen:** Der Knopf *Tabelle einfügen* setzt unter die Zeile mit dem Cursor eine Tabelle mit drei Spalten, einer
  Kopfzeile (*Spalte 1* bis *Spalte 3*, schon markiert – einfach den Namen tippen) und zwei leeren Zeilen. In die
  Zellen schreibt man direkt. `Tab` springt zur nächsten Zelle, `Umschalt + Tab` zurück, `Enter` in die Zelle darunter;
  in der letzten Zeile entsteht dabei eine neue. Steht der Cursor in einer Tabelle, erscheint unter der Werkzeugleiste
  die **Tabellenleiste**: Zeile darüber oder darunter einfügen, Spalte links oder rechts einfügen, *Zeile löschen*,
  *Spalte löschen* und *Tabelle löschen*. Die Kopfzeile bleibt immer oben; wer die letzte Spalte löscht, löscht die
  Tabelle. Eine Zelle hält eine Zeile Text mit Fett, Kursiv, Code und Links; breite Tabellen lassen sich waagerecht
  scrollen. Die Suche findet auch, was in Zellen steht.
- **Schreiben wie in Markdown:** Am Anfang einer Zeile werden `#`, `##`, `###` und eine Leertaste zur Überschrift,
  `-` oder `*` zur Aufzählung, `1.` zur nummerierten Liste, `[]` zur Checkliste, `>` zum Zitat und ```` ``` ```` zum
  Codeblock. `Tab` und `Umschalt + Tab` rücken Listenpunkte ein und aus. Ein Klick auf das Kästchen hakt einen Punkt
  ab; ein neuer Punkt nach Enter ist nie schon abgehakt.
- **Links:** `Strg + K` öffnet den Dialog für eine Webadresse oder eine Seite dieses Notizbuchs. `[[Seitentitel]]`
  verlinkt eine Seite über ihren Titel; gibt es sie noch nicht, ist der Link gestrichelt. Links öffnen mit
  `Strg + Klick` (Mac: `Cmd + Klick`); bei einer fehlenden Seite legt das die Seite an.
- **Einfügen:** Text aus anderen Programmen behält Überschriften, Listen, Tabellen (etwa aus Excel oder von
  Webseiten), Fett, Kursiv, Code und Links; alles andere wird schlichter Text. In eine Zelle kommt nur Text, in einer
  Zeile.
- Gespeichert wird der Text als **Markdown**, Tabellen als Markdown-Tabellen (`| Was | Wer |`). Genau so lesen und
  schreiben ihn auch KIs; Bilder gibt es in Seiten bisher nicht.

### Unter der Seite: Aufgaben und Verweise

- **Aufgaben:** *Aufgabe verknüpfen* legt eine neue Aufgabe an oder verknüpft eine bestehende. Ist Text markiert, macht
  *Aufgabe aus der Markierung* (Werkzeugleiste) daraus direkt eine Aufgabe. Im Aufgaben-Board steht die Seite dann als
  Verweis an der Aufgabe; ein Klick öffnet sie.
- **Verlinkt von:** Seiten (per Link oder `[[Titel]]`) und Board-Elemente (Link in ihren Details), die auf diese Seite
  zeigen.

### Gemeinsam schreiben

- Wer das Notizbuch offen hat, sieht oben die anderen. Neue, umbenannte und verschobene Seiten erscheinen bei allen
  sofort; ändert jemand die Seite, die du gerade offen hast, aber nicht bearbeitest, lädt sie sich neu.
- **Zwei schreiben gleichzeitig an derselben Seite:** Hat jemand die Seite gespeichert, während du geschrieben hast,
  wird nichts überschrieben. Oben erscheint ein Hinweis mit zwei Knöpfen: *Meine verwerfen* übernimmt die andere
  Fassung, *Meine behalten* speichert deine – die andere bleibt dann unter *Frühere Fassungen* erhalten.
- **Frühere Fassungen:** Bevor jemand anderes eine Seite ändert, hält Incuzio den alten Stand fest; beim eigenen
  Schreiben höchstens alle 15 Minuten. Die letzten 50 Fassungen je Seite bleiben. Jede lässt sich ansehen und
  wiederherstellen; der Stand davor wird dabei selbst zur Fassung. So lässt sich auch eine Seite zurückholen, die eine
  KI überschrieben hat.
- Ohne Verbindung zum Server zeigt die Leiste oben *Offline*.
- **Aktivität:** Anlegen, Löschen, Zurückholen und das Wiederherstellen einer Fassung stehen im Protokoll. Bearbeiten
  steht dort höchstens einmal je 10 Minuten und Person, damit nicht jedes Speichern beim Tippen einen Eintrag ergibt.

### Claude im Notizbuch

- Der Knopf **Claude** oben rechts öffnet den Chat neben der Seite. Claude weiß, welche Seite offen ist („fass diese
  Seite zusammen“), und schlägt zum Einstieg vor: zusammenfassen, Ideen ergänzen, offene Punkte zu Aufgaben machen,
  die Seite aufräumen.
- Claude schreibt direkt in die Seiten – neue Seiten, Text anhängen oder ersetzen – und alle sehen es sofort. Die Seite
  zeigt dann „Geändert von Claude (Anna)“ mit dem Zeichen *KI*. Löschen kann Claude im Chat nicht; was er überschrieben
  hat, holen *Frühere Fassungen* zurück.

### Für KIs (MCP und REST)

- **MCP:** `incuzio_list_pages` (Notizbücher mit ihrem Seitenbaum), `incuzio_read_page` (Text als Markdown mit Version,
  Unterseiten, Aufgaben und Verweisen), `incuzio_search_pages`, `incuzio_create_pages` (bis 20 Seiten auf einmal;
  Unterseiten im selben Aufruf mit `parent_index`), `incuzio_update_page` (`body` ersetzt den Text, `append` und
  `prepend` ergänzen ihn; `parent` und `after` verschieben die Seite), `incuzio_delete_pages` (nur mit Lösch-Erlaubnis)
  und `incuzio_restore_page`. Ein neues Notizbuch legt `incuzio_create_board` mit `kind: "notebook"` an.
- **Tabellen** schreibt eine KI als Markdown-Tabelle in den Text. Steht eine Tabelle am Ende der Seite, hängt `append`
  mit Tabellenzeilen (`| Saft | Jonas | 3 € |`) neue Zeilen an genau diese Tabelle; sonst schreibt die KI die Seite mit
  `body` neu.
- **Schutz beim Schreiben:** Die KI schickt die gelesene Version als `if_version` mit. Hat sich die Seite inzwischen
  geändert, wird nichts gespeichert, und die Antwort nennt den aktuellen Stand.
- **Aufgaben** verknüpft eine KI mit Seiten wie mit Elementen: die Seiten-ID in `item_ids` (`incuzio_create_tasks`)
  oder `link_items` (`incuzio_update_tasks`).
- **REST:** `GET/POST /api/v1/boards/:boardId/pages`, `GET/PATCH/DELETE /api/v1/boards/:boardId/pages/:pageId`
  (`?format=md` liefert die Seite als Markdown; `ifVersion` beim Ändern, bei einem Konflikt antwortet der Server mit 409
  und dem aktuellen Stand), `POST /api/v1/boards/:boardId/pages/:pageId/restore` und `GET /api/v1/pages/search?q=…`.
- Werkzeuge für Elemente (`read_board`, `create_items` …) lehnen ein Notizbuch ab und verweisen auf die Seiten-Werkzeuge;
  die Seiten-Werkzeuge lehnen eine freie Fläche ab.
- Die Grenzen stehen in Abschnitt 16.
