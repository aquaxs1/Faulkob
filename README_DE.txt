FAULKOB 0.5.4 – WINDOWS CONTROL PANEL
=====================================

WAS FAULKOB IST
- Windows-Setup-Skript installiert Node.js LTS und Ollama über winget
  (nur falls noch nicht vorhanden).
- Lädt das KI-Modell (Standard: Qwen3 14B) lokal herunter.
- Richtet einen lokalen Hintergrunddienst ein, der bei der Windows-Anmeldung startet.
- Chrome-Popup als Control Panel mit Status, Start, Stopp, Aufgabenanalyse,
  automatischer Eingabe, automatischer Abgabe und Automatik über mehrere Aufgaben.
- Keine kostenpflichtige KI-API, alles läuft auf deinem PC.

NEU IN 0.5.4
- An Helbling e-zone angepasst (Details in HELBLING.txt):
  - Das Modell bekommt die Übung als Text, in dem jedes Feld an seiner Stelle
    steht, z. B. "It was a [[ref: scam | fake]] ." oder "Prof [[ref]]". Bisher
    sah es nur eine Liste von Feldern ohne Bezug zum Satz.
  - Helblings Lücken (bearbeitbare Textstellen ohne Rolle) werden auch im
    Testlauf ohne KI ausgefüllt.
  - Der Prompt verlangt das Antwortformat der Aufgabe, z. B. nur den Buchstaben.
  - "Schließen" wird nie als Weiter-Knopf geklickt.
- Neuer Prüfstand extension/test/helbling-test.html: Nachbau einer Helbling-
  Übung mit Auswahlfeldern, Lücken und Abgabe-Knopf.
- Faulkob Export 1.0.1 exportiert zusätzlich diesen Aufgabentext.

NEU IN 0.5.3
- Eigene Erweiterung "Faulkob Export" im Ordner export-extension: nur der
  Export, ohne Setup, ohne Ollama, ohne Modell. Siehe "FAULKOB EXPORT" unten.
- Steckt die Übung in einem Frame einer fremden Domain, bietet Faulkob Export
  an, genau diese Domain freizugeben, und exportiert danach neu. Freigaben
  lassen sich im Popup wieder zurücknehmen.
- Der Export im Control Panel benutzt jetzt dieselbe Datei (export.js) wie
  Faulkob Export.

NEU IN 0.5.2
- Setup per Doppelklick: Setup-Faulkob.bat startet das PowerShell-Setup, ohne
  dass die Ausführungsrichtlinie geändert werden muss.
- Rückfrage nach der Abgabe: Plattformen wie Helbling fragen nach "Abgeben"
  noch einmal nach. Mit dem Schalter "Rückfrage nach der Abgabe bestätigen"
  (standardmäßig an) sucht Faulkob danach vier Sekunden lang eine Rückfrage
  und klickt "Bestätigen", "Ja, abgeben", "OK" usw. Gesucht wird in sichtbaren
  Dialogen; außerhalb eines Dialogs zählen nur eindeutige Wörter wie
  "Bestätigen". "Abbrechen", "Nein" und "Zurück" werden nie geklickt.
  Browser-Rückfragen (window.confirm) werden im Frame der Abgabe 20 Sekunden
  lang mit OK beantwortet. Bisher blieb die Automatik dadurch nach der ersten
  Aufgabe stehen, weil die Abgabe nie wirklich ankam.
- Karte "Export": speichert die offene Aufgabe als JSON-Datei in
  Downloads\Faulkob-Export\. Drin stehen alle lesbaren Frames als HTML mit
  Shadow-DOM, aktuellen Feldwerten, Sichtbarkeit und Position, die Liste der
  Frames ohne Zugriff, alle Bilder, offene Dialoge, was Faulkob als Abgabe-,
  Bestätigungs- und Weiter-Knopf klicken würde, und ein Bildschirmfoto.
  Der Export klickt nichts. Passwörter und versteckte Felder werden ohne Wert
  exportiert. Die Datei enthält den Seiteninhalt, also auch deinen Namen.
- Neue Berechtigung "Downloads" für den Export.

NEU IN 0.5.1
- Testmodus: die Erweiterung startet jetzt auch ohne lokalen Dienst und ohne
  Modell. Fehlt config.json, schaltet das Popup auf "Testmodus ohne KI",
  erzwingt den Platzhalter-Lauf und sperrt nur die Analyse. Ausfüllen, Abgeben
  und Automatik funktionieren vollständig.
- Der Bericht nennt jetzt "Gelesen: n Frame(s), m Bedienelement(e), k Zeichen".
  Damit ist auf einer echten Seite sofort sichtbar, ob der Übungsrahmen gelesen
  wurde oder nicht.
- Zweiter Prüfstand: extension/test/popup-test.html fährt das echte Popup im
  Testmodus über zwei Aufgaben einer Attrappe im Rahmen.

NEU IN 0.5.0
- Karte "Automatik": füllt aus, gibt ab, öffnet die nächste Aufgabe und
  wiederholt das so oft wie eingestellt (1 bis 50 Aufgaben pro Lauf).
  "Stoppen" beendet den Lauf nach dem laufenden Schritt.
- Faulkob erkennt an einem Fingerabdruck der Aufgabe, ob wirklich eine neue
  Aufgabe geladen ist. Der Abdruck zählt nur den Block um die Eingabefelder,
  nicht die ganze Seite, und ignoriert die eigenen Eingaben.
- Springt die Seite schon durch die Abgabe weiter, klickt Faulkob keinen
  Weiter-Knopf. Erst wenn sich nach acht Sekunden nichts geändert hat, sucht es
  "Nächste Aufgabe", "Weiter", "Next" oder "Fortsetzen".
- Rückwärts-Knöpfe ("Zurück", "Previous") werden nie geklickt. Taucht dieselbe
  Aufgabe ein zweites Mal auf, stoppt die Automatik statt im Kreis zu laufen.
- Jede Runde wird einzeln geplant: für jede Aufgabe liest Faulkob die Seite neu.

NEU IN 0.4.0
- "Ausfüllen" trägt Lösungen in die Felder der Seite ein: Textfelder, Textbereiche,
  Auswahlfelder, Kontrollkästchen, Optionsfelder und contenteditable-Felder,
  auch in eingebetteten Frames und Shadow-DOM.
- Das Modell liefert dafür keinen Fließtext, sondern einen Plan aus Feld-Referenz
  und Wert. Der lokale Dienst wirft jede Referenz weg, die nicht von der gelesenen
  Seite kommt, und beschreibt keine Knöpfe und keine gesperrten Felder.
- Schalter "Nach dem Ausfüllen automatisch abgeben" klickt den Abgabe-Knopf.
  Faulkob sucht ihn zuerst in allen Frames, ohne zu klicken, und klickt dann in
  genau einem Frame. "Abmelden", "Löschen", "Zurücksetzen" und ähnliche Knöpfe
  werden nie geklickt.
- Schalter "Testlauf ohne KI" trägt Platzhalter ein, ohne das Modell zu benutzen.
  Damit lässt sich prüfen, ob Eingabe und Abgabe auf einer Seite funktionieren.
- Das Eingabe-Fenster listet jedes eingetragene Feld mit Wert, jedes übersprungene
  Feld mit Grund und die Abgabe.

NEU IN 0.3.1
- Analysen laufen im Hintergrund: Das Popup darf währenddessen geschlossen
  werden, das Ergebnis bleibt erhalten. Die Antwort erscheint schon während
  sie entsteht und kann abgebrochen werden.
- Antworten werden formatiert angezeigt und lassen sich kopieren.
- Modell-Download mit Fortschrittsanzeige, ohne Abbruch nach 5 Minuten.
- Stopp entlädt das Modell aus dem Grafikspeicher, auch wenn Ollama über die
  Ollama-App läuft.
- Übungen in eingebetteten Frames und Shadow-DOM werden mitgelesen, Eingabefelder
  mit Beschriftung und bereits eingetragenen Werten.
- Der lokale Dienst ist durch ein zufälliges Zugriffstoken geschützt.
- Setup funktioniert auch mit Umlauten im Windows-Benutzernamen und ersetzt
  bei Updates den laufenden Dienst.

INSTALLATION
1. ZIP entpacken.
2. Doppelklick auf Setup-Faulkob.bat.
   Zeigt Windows "Der Computer wurde durch Windows geschützt", auf
   "Weitere Informationen" > "Trotzdem ausführen" klicken.
   Für Grafikkarten mit weniger als 16 GB VRAM ein kleineres Modell wählen:
   Eingabeaufforderung im entpackten Ordner öffnen und eingeben:
      Setup-Faulkob.bat -Model qwen3:8b
   (Setup-Faulkob.ps1 lässt sich weiterhin direkt mit PowerShell starten.)
3. Das Setup nutzt winget. Bei Bedarf fragt Windows nach Berechtigungen.
4. Danach Chrome öffnen: chrome://extensions
5. Entwicklermodus aktivieren > Entpackte Erweiterung laden.
6. Diesen Ordner auswählen:
   %LOCALAPPDATA%\Faulkob\extension
7. Faulkob-Symbol anklicken. Der Start-Button startet Ollama und stellt sicher,
   dass das Modell installiert ist.

UPDATE
- Neue Version entpacken und Setup-Faulkob.bat erneut ausführen.
- Danach in chrome://extensions bei Faulkob auf "Neu laden" (Pfeil-Symbol) klicken.

TESTEN OHNE KI-MODELL (kein Setup, kein Ollama, kein Download)
Damit lässt sich prüfen, ob Faulkob eine Seite lesen, ausfüllen, abgeben und zur
nächsten Aufgabe weiterschalten kann, ohne ein Modell herunterzuladen.
1. chrome://extensions öffnen, Entwicklermodus aktivieren.
2. "Entpackte Erweiterung laden" und den Ordner "extension" aus dem entpackten
   ZIP wählen (nicht den Ordner unter %LOCALAPPDATA%).
3. Faulkob-Symbol anklicken. Es muss "Testmodus ohne KI" stehen. "Testlauf ohne
   KI" ist dann fest eingeschaltet, "Seite analysieren" ist gesperrt.
4. Auf der Übungsseite anmelden, eine Übung öffnen, Popup öffnen, "Ausfüllen".
   In jedem Feld muss "Faulkob Testeingabe n" stehen. Im Bericht steht
   "Gelesen: n Frame(s), m Bedienelement(e)".
     - 1 Frame und 0 bis 2 Bedienelemente: der Übungsrahmen wurde nicht gelesen.
       Dann die Frame-Adressen melden, damit die Domains in host_permissions kommen.
     - mehrere Felder eingetragen: Lesen und Schreiben funktionieren.
5. Seite neu laden. Dann Schalter "Nach dem Ausfüllen automatisch abgeben" an und
   "Ausfüllen": jetzt wird auch der Abgabe-Knopf geklickt, mit Namen im Bericht.
6. Seite neu laden, Rundenzahl auf 2, "Automatik starten" und die Laufzeile lesen.
Was dieser Test zeigt: Lesen der Seite, Treffen der Felder, Schreiben mit echten
Ereignissen, Finden und Klicken der Abgabe, Erkennen der nächsten Aufgabe.
Was er nicht zeigt: wie gut die Antworten des Modells sind. Dafür braucht es das
Modell. Der Weg vom Plan in die Felder ist in beiden Fällen derselbe.

SELBSTTESTS (ohne KI)
- Eingabe und Abgabe im Browser prüfen: in Chrome die Datei
  %LOCALAPPDATA%\Faulkob\extension\test\selbsttest.html öffnen und
  "Selbsttest starten" klicken. Die Attrappe enthält alle Feldarten und einen
  Abgabe-Knopf, einen Weiter-Knopf und einen Zurück-Knopf; geprüft werden auch
  drei Automatik-Runden hintereinander. Das Protokoll rechts muss mit
  "ALLES GRÜN." enden.
- Helbling-Attrappe prüfen: in Chrome
  %LOCALAPPDATA%\Faulkob\extension\test\helbling-test.html öffnen. Der Test
  läuft sofort; das Protokoll rechts muss mit "ALLES GRÜN." enden.
- Popup im Testmodus prüfen: die Erweiterung laden, in chrome://extensions die ID
  von Faulkob kopieren und chrome-extension://<ID>/test/popup-test.html öffnen.
  Der Prüfstand fährt das echte Popup über zwei Aufgaben einer Attrappe; das
  Protokoll rechts muss mit "ALLES GRÜN." enden.
- Kopien prüfen: page-actions.js und export.js müssen in "extension" und
  "export-extension" gleich sein:
      node export-extension\test\sync-test.mjs
- Plan-Job des lokalen Dienstes prüfen (ohne Ollama, ohne Modell):
      node "%LOCALAPPDATA%\Faulkob\local-server\test\solve-test.mjs"

FAULKOB EXPORT (eigene Erweiterung, ohne Setup und ohne Modell)
Wer nur Aufgaben exportieren will, braucht weder Setup noch Ollama noch Modell.
1. chrome://extensions öffnen, Entwicklermodus aktivieren.
2. "Entpackte Erweiterung laden" und den Ordner "export-extension" aus dem
   entpackten ZIP wählen.
3. Aufgabe öffnen, Symbol "Faulkob Export" anklicken, "Aufgabe exportieren".
4. Erscheint "Zugriff erlauben und neu exportieren": die Übung steckt in einem
   Frame einer anderen Domain. Knopf klicken und in Chrome bestätigen. Schließt
   sich das Popup dabei, einfach noch einmal öffnen und exportieren.
Die Datei landet in Downloads\Faulkob-Export\. Sie ist dieselbe wie beim
Export aus dem Control Panel. Beide Erweiterungen können gleichzeitig geladen
sein. Prüfstand: chrome-extension://<ID>/test/export-test.html öffnen, das
Protokoll muss mit "ALLES GRÜN." enden.

AUFGABE EXPORTIEREN (z. B. Helbling)
Damit Faulkob an eine Plattform angepasst werden kann, braucht es Exporte echter
Aufgaben. So geht es:
1. Aufgabe öffnen, Popup öffnen, "Aufgabe exportieren". Das Popup zeigt, wie
   viele Frames gelesen wurden, welche Frames gesperrt sind und welche Knöpfe
   Faulkob gefunden hat.
2. Pro Aufgabe am besten drei Exporte:
   a) die Aufgabe vor der Abgabe,
   b) nach dem Klick auf "Abgeben", während die Rückfrage offen ist,
   c) nach der Bestätigung (Ergebnis- oder Weiter-Seite).
3. Je ein Beispiel für Reading, Writing und eine Aufgabe mit Bild.
4. Die Dateien liegen in Downloads\Faulkob-Export\.
Ist ein Browser-Dialog offen (graues Fenster von Chrome selbst), reagiert die
Seite nicht. Dann meldet der Export das nach 15 Sekunden; den Dialog dann
fotografieren und schließen.
Steht unter "Frames ohne Zugriff" eine Adresse, steckt die Übung in einem Frame
einer fremden Domain. Diese Domain muss in host_permissions eingetragen werden.

FEHLERSUCHE
- Protokoll des Hintergrunddienstes: %LOCALAPPDATA%\Faulkob\server.log
- "Lokaler Dienst nicht erreichbar": Setup erneut ausführen oder Windows neu anmelden.
- "Zugriff verweigert": Setup erneut ausführen und die Erweiterung neu laden.
- Einstellungen (Modell, Pfade): %LOCALAPPDATA%\Faulkob\config.json
  Nach Änderungen Setup erneut ausführen oder Windows neu anmelden.

WICHTIGE TECHNISCHE GRENZEN
- Eine Chrome-Erweiterung kann nicht selbstständig Windows-Programme installieren,
  UAC/Admin-Abfragen auslösen oder beliebige Prozesse starten. Deshalb gibt es
  einen kleinen lokalen Begleitdienst.
- Der Begleitdienst wird bei der Windows-Anmeldung gestartet. Die Extension
  steuert Ollama über 127.0.0.1.
- Stopp entlädt immer das Modell. Den Ollama-Prozess beendet Faulkob nur, wenn
  Faulkob ihn selbst gestartet hat; die Ollama-App bleibt unangetastet.
- Das Setup lädt mehrere GB herunter. Die Modellgröße und Laufzeit hängen von
  Netzwerk, freiem Speicher und Hardware ab.
- Qwen3 14B ist für Grafikkarten mit 16 GB VRAM (z. B. RTX 4080 SUPER) gedacht;
  je nach Textlänge kann Ollama Teile im normalen RAM ausführen.
- Eingebettete Frames von fremden Domains können ohne zusätzliche Berechtigung
  nicht gelesen werden.
- Diese Version schreibt in die Seite und kann die Abgabe klicken. Beides passiert
  nur auf Knopfdruck im Popup, nie von selbst und nie im Hintergrund.
- Das Eintragen markiert jedes Bedienelement mit data-faulkob-ref. Das Attribut
  verschwindet beim nächsten Neuladen der Seite.
- Felder, die nach dem Lesen der Seite neu entstehen oder verschwinden (dynamische
  Übungen), werden beim Eintragen als "nicht gefunden" gemeldet. Dann Seite neu
  laden und erneut ausfüllen.
- Passwort-, Zahlungs-, Datei- und versteckte Felder werden weder gelesen noch
  beschrieben.
- Die Automatik braucht ein offenes Popup: nur das Popup hat Zugriff auf den Tab.
  Wird es geschlossen, bleibt der letzte Plan im Dienst und lässt sich mit
  "Plan erneut eintragen" anwenden.
- Läuft im Aufgabenblock eine Uhr oder ein Zähler mit, kommt die Seite für
  Faulkob nie zur Ruhe. Die Automatik stoppt dann mit einer Meldung statt zu raten.
- Vor der Nutzung auf echten Aufgaben bitte die Seite und erkannte Inhalte prüfen.

SICHERHEIT
- Das Setup lädt Software über Windows winget aus den jeweiligen Paketquellen.
- Führe das Skript nur aus, wenn du den Inhalt und die Herkunft der ZIP geprüft hast.
- Der lokale Dienst bindet nur an 127.0.0.1, lehnt Anfragen von Webseiten ab und
  verlangt ein zufälliges Zugriffstoken, das das Setup erzeugt
  (gespeichert in config.json). Er ist ein Prototyp, kein gehärteter
  Unternehmensdienst.
- Passwortfelder und Zahlungsfelder werden nicht ausgelesen.
- Keine Zugangsdaten, privaten Nachrichten oder andere sensible Inhalte analysieren.
