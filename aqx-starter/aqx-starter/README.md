# AQX Starter

Der Look deiner Projektseiten (aqua.is-a.dev-Stil) zum Weiterbauen:
schwarzer Sternenhimmel, Liquid-Glas-Karten, Bodoni-Überschriften,
interaktive Buttons und eine 3D-Szene. Reines HTML/CSS/JS, kein Build,
nichts wird von fremden Servern geladen.

## Loslegen

1. Ordner kopieren und umbenennen.
2. Farbe in `assets/site.css` setzen (3 Werte, Beispiele stehen drin).
3. `index.html` öffnen: jeder Baustein hat einen Kommentar. Behalten, was du
   brauchst, Rest löschen, Texte tauschen.
4. Ansehen: im Ordner `python -m http.server` ausführen, dann
   http://localhost:8000 öffnen. (Doppelklick auf die Datei reicht nicht.)
5. Online stellen: Ordner auf Vercel/GitHub Pages hochladen, fertig.

## Bausteine (Klassen)

| Was | Klasse |
|---|---|
| Hintergrund (Pflicht) | `.aqx-sky`, `.aqx-aura`, `.aqx-progress` |
| Navigation | `header.nav` |
| Hero mit 3D | `.hero` + `.stage[data-scene]` |
| Buttons | `.btn`, `.btn-primary`, `.btn-sm`, `.btn-lg`, Reihe: `.btn-row` |
| Glas-Karten | `.cards[data-cols=2/3/4]` > `.card` |
| Zahlen, die hochzählen | `.stats` > `.stat` > `b[data-count]` |
| Text + Schritte | `.split`, `.stack`, `ol.steps` |
| Fenster/Terminal | `.panel` > `.panel-bar` + `.panel-body` |
| Code mit Kopieren-Button | `pre[data-label]` |
| Tabs | `.tabs` > `.tabs-list` + `.tabs-panel` |
| Hinweise | `.note`, `.note.warn`, `.note.bad` |
| FAQ | `.faq` > `details` |
| Etiketten | `.pill`, `.pill-accent` |
| Abschluss | `.cta` |
| Einblenden beim Scrollen | `.reveal` an jedem Element |
| Tippende Zeile | `p.typed[data-typed='["…","…"]']` |
| Kursiver Akzent in Überschriften | `<em>` |

## Eigene 3D-Szene

`assets/scene.js` exportiert eine Funktion, die die Bühne bekommt. Kamera,
Licht, Handy-Layout, Maus/Touch und Pausieren macht die Bühne. Die Datei ist
kommentiert. Ohne 3D: das `<div class="stage">` im Hero löschen.

`assets/aqx/` nicht bearbeiten. Dann kannst du ihn später bei allen Seiten
gleich austauschen.
