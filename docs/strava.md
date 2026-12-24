# Läufe aus Strava

[Zurück zur Übersicht](../README.de.md)

Zwei Wege, beide kostenlos: Neue Läufe können auf dem iPhone von selbst über Apple Health und Google Health ankommen. Alles Bisherige, und jeder Lauf mit seiner genauen Strecke, kommt über Dateien, die Strava dir selbst gibt. In der App steht beides unter **More**, „Runs from Strava".

## Neue Läufe von selbst (iPhone)

1. In der Strava-App unter „Du" auf das Zahnrad tippen, dann „Apps und Geräte verwalten" (Manage Apps and Devices) und „Health". Verbinden, Trainings und Trainingsrouten erlauben und „An Health senden" (Send to Health) einschalten.
2. In der Google-Health-App „Verbindungen" (Connections) öffnen, dann „Apps und Dienste" und „Apple Health". Mindestens Trainings, Trainingsrouten und Distanz erlauben. Google verlangt dafür ein Google-Konto für Erwachsene.
3. Kontur findet neue Läufe danach zusammen mit allem anderen in Google Health.

Strava gibt die Strecke nur bei Läufen weiter, die mit der Strava-App selbst aufgezeichnet wurden, Google Health liest derzeit drei Monate zurück ([Strava](https://support.strava.com/hc/en-us/articles/216917527-Health-App-Integration), [Google](https://support.google.com/googlehealth/answer/17037331)). Ob Google die Strecke auch an Kontur weitergibt, ist noch nicht mit echten Konten erprobt. Fehlt sie, holst du sie mit der Datei des Laufs nach. Hat auch deine Uhr den Lauf aufgezeichnet, macht Kontur aus beiden eine Einheit.

## Alle Aktivitäten auf einmal

1. Im Browser auf strava.com anmelden. In der Strava-App gibt es den Export nicht.
2. „Einstellungen" öffnen, dann „Mein Konto". Beim Abschnitt zum Herunterladen des Kontos auf „Erste Schritte" (Get Started) gehen und den Download anfordern (Request download). **Nur diesen einen Schritt machen:** Auf derselben Seite lässt sich auch das Konto löschen.
3. Strava schickt dir einen Link per E-Mail, das kann ein paar Stunden dauern. Den Link am besten gleich auf dem iPhone öffnen, dann liegt die ZIP-Datei in „Dateien" unter „Downloads".
4. In Kontur unter More, „Runs from Strava" auf „Choose files" tippen und die ZIP-Datei auswählen. Entpacken ist nicht nötig.

## Ein einzelner Lauf

1. Den Lauf auf strava.com öffnen, auf die drei Punkte tippen und „GPX exportieren" (Export GPX) wählen.
2. Die Datei in Kontur auswählen, oder in „Dateien" auf „Teilen" tippen und Kontur wählen.

GPX-, TCX- und FIT-Dateien aus anderen Apps und von Uhren funktionieren genauso.

## Was Kontur damit macht

- Von einem Archiv öffnet Kontur nur die Aktivitäten und ihre Liste, keine Nachrichten, Fotos oder Profildaten. Übernommen werden die letzten zwölf Monate. Alles bleibt auf dem Handy.
- Hat deine Uhr denselben Lauf schon aufgezeichnet, wird daraus eine Einheit: Strecke, Name und Distanz aus der Datei, Energie aus der Uhr, der Puls von dort, wo er genauer gemessen ist. Dieselbe Datei zweimal zu wählen, ändert nichts.
- Strain, Zonen und Kilometerzeiten rechnet Kontur für diese Tage neu.
- Unter „Runs from Strava" lassen sich alle Einheiten aus Dateien wieder entfernen. Was deine Uhr aufgezeichnet hat, bleibt.

## Warum keine direkte Verbindung

Strava lässt Apps seit Juni 2026 nur noch an seine Schnittstelle, wenn dafür ein bezahltes Strava-Abo läuft. Außerdem dürfen Apps die Daten höchstens sieben Tage zwischenspeichern und nicht mit anderen Daten zusammenführen ([API Policy](https://www.strava.com/legal/api_policy), Abschnitte 3.3, 5.4 und 6.2). Kontur lebt aber gerade davon, einen Lauf mit Schlaf, Puls und Erholung über Monate zu verbinden. Der eigene Export ist davon nicht betroffen: Er steht jedem frei und kostet nichts (Abschnitt 6.6).

Kontur ist ein unabhängiges Projekt und gehört nicht zu Strava.
