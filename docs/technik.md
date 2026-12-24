# So funktioniert Kontur

[Zurück zur Übersicht](../README.de.md)

## Unterschiede zwischen den Plattformen

| | Apple Health | Google Health (iPhone) | Health Connect |
|---|---|---|---|
| HRV | SDNN | RMSSD, mit SDNN nicht vergleichbar | RMSSD |
| Herzfrequenz | jede Messung | ein Mittelwert pro Minute | jede Messung |
| Schlaf | einzelne Abschnitte, Kontur setzt sie zu Nächten zusammen | fertige Sitzungen | fertige Sitzungen |
| Einschlafzeit | nur bekannt, wenn dieselbe App auch die Zeit im Bett schreibt | nur bekannt, wenn die Aufzeichnung wach beginnt | wie Google Health |
| HRV, Atmung, Sauerstoff der Nacht | Einzelwerte | Mittelwert der Nacht von Google | Einzelwerte |
| Hauttemperatur | absolut, Kontur bildet die Abweichung aus deinen Vornächten (ab 5 Nächten) | Nachtwert minus Googles Basiswert | fertige Abweichung |
| Blutdruck | ja | bietet Google nicht an | ja |
| Doppelte Schritte von Handy und Uhr | verrechnet Apple Health selbst | verrechnet Google selbst | Kontur nimmt pro Tag eine Quelle |
| GPS-Strecke | ja, mit eigener Freigabe | ja, als TCX-Datei pro Einheit | Health Connect fragt beim Öffnen der Einheit, einmal oder für alle |
| Erteilte Freigaben | für Apps nicht sichtbar, Kontur zeigt nur, ob Daten ankommen | vier Gruppen, sichtbar | sichtbar |
| Gespeichert | berechnete Tage und Strecken, Messwerte bleiben in Apple Health | berechnete Tage, Strecken, Messwerte der letzten 30 Tage | Messwerte, Strecken und berechnete Tage |
| Sync im Hintergrund | ja | nein, beim Öffnen und alle 5 Minuten | ja |

Auf dem iPhone ist immer eine Quelle aktiv. Beim Wechsel beginnt der Verlauf neu, weil sich die HRV-Werte nicht mischen lassen. Das Tagebuch bleibt.

## So funktioniert der Sync

**Beim Öffnen** sind die Tage vom letzten Mal sofort da. Die App liest sie aus der verschlüsselten Datenbank, noch bevor die Oberfläche geladen ist, und erst danach beginnt der Sync. Was auf dem Bildschirm steht, bleibt stehen, bis etwas Neueres eintrifft. Oben rechts steht, wie alt die Daten sind.

**iPhone mit Apple Health** (`mobile/src/health.apple.ts`): Der erste Import liest ein Jahr in 30-Tage-Schritten, neueste zuerst. Danach liest jeder Sync heute und gestern neu, einmal täglich zwei Wochen und einmal wöchentlich 90 Tage. So kommen auch spät gelieferte Werte, Korrekturen und Löschungen an. Bei geöffneter App löst ein neuer Messwert den Sync aus, im Hintergrund weckt Apple Health die App höchstens stündlich. Solange das iPhone gesperrt ist, sind die Gesundheitsdaten nicht lesbar; der Sync wartet dann.

**iPhone mit Google Health** (`mobile/src/health.google.ts`, Anmeldung in `googleclient.ts`): Der erste Import beginnt mit den Nachtwerten eines ganzen Jahres, die in einer Antwort kommen und schon Recovery ergeben. Dann folgen die letzten drei Tage, danach der Rest in Zwei-Wochen-Schritten rückwärts. Jeder Tag erscheint, bevor seine GPS-Strecken geladen sind. Später liest jeder Sync heute und gestern neu, einmal täglich sieben Tage und einmal wöchentlich 28 Tage. Bremst Google die Anfragen, wartet Kontur. Ohne Internet bleiben alle Auswertungen und die Diagramme der letzten 30 Tage sichtbar.

**Android** (`mobile/src/health.android.ts`): Verlauf in Zwei-Wochen-Schritten, danach nur noch Änderungen. Ohne die Zusatzfreigabe für ältere Daten liefert Health Connect nur 30 Tage. Sync beim Öffnen, alle 5 Minuten im Vordergrund und etwa stündlich im Hintergrund, falls erlaubt. Entzogene Berechtigungen löschen die zugehörigen Daten in Kontur.

`health.ios.ts` schaltet zwischen den beiden iPhone-Quellen um. Alle erfüllen dieselbe Schnittstelle (`mobile/src/backend.ts`), die Oberfläche merkt keinen Unterschied.

**Nach einem Update mit neuen Formeln** rechnet die App die gespeicherten Tage selbst neu. Auf dem iPhone mit Google Health geschieht das für die letzten 30 Tage beim ersten Öffnen und ohne Internet, ältere Tage liest der nächste Sync noch einmal ein. Bis dahin zeigt ein alter Tag bei Strain und Stress, dass er neu berechnet wird, und keinen Wert nach der alten Rechnung (`CALC` in `core/analyze.ts`).

## Strain und Stress

**Strain** (`core/strain.ts`) steht in Prozent und hat nach oben kein Ende. Jede Minute zählt nach ihrer Herzfrequenzzone, im Training und im Alltag. Die Zonen beginnen bei 50, 60, 70, 80 und 90 % der maximalen Herzfrequenz, jede zählt 1,7-mal so viel wie die darunter. Die Skala steigt immer langsamer: Eine harte Einheit an einem normalen Tag ergibt etwa 100 %. Jede Einheit hat ihren eigenen Wert, der Alltag auch. Der Zielbereich geht vom üblichen Strain der letzten 14 Tage aus, steigt mit guter Recovery und sinkt mit schlechter und nach mehreren harten Tagen.

**Stress** (`core/stress.ts`) reicht von 0 bis 100 mit den Stufen Low, Medium ab 40 und High ab 70. Alle fünf Minuten vergleicht Kontur Herzfrequenz und, wenn vorhanden, HRV mit dem, was für dich üblich ist. Dein üblicher Puls im Sitzen ergibt 30. Was Schritte erklären, wird abgezogen. Während einer Einheit und zwölf Minuten danach pausiert die Bewertung. Der Schlaf wird für sich bewertet, gegen deinen üblichen Ruhepuls und deine übliche nächtliche HRV.

Beides hängt an der maximalen Herzfrequenz, die unter More, „You and your goals" steht.

## Strecken und Karte

Kontur liest die GPS-Punkte einer Einheit einmal, wirft ungenaue Punkte und Sprünge weg und behält etwa alle vier Sekunden einen (`core/track.ts`). Daraus entstehen Kilometerzeiten, Tempo, Höhenmeter und schnellste Abschnitte. Gesamtstrecke und Höhenmeter der Uhr haben Vorrang, wenn sie vorliegen.

Die Karte zeichnet Kontur selbst (`web/src/map/`). Ohne weitere Freigabe siehst du nur deine Strecke. Mit „Show streets" lädt die App Straßen und Wege von [OpenFreeMap](https://openfreemap.org), einem freien Dienst ohne Konto und Schlüssel. Dessen Server sieht, welches Gebiet du ansiehst, aber weder die Strecke noch andere Daten. Geladene Kacheln bleiben im Zwischenspeicher.

Ein Tippen auf die Karte öffnet sie in groß. Dort lädt sie beim Verschieben und Zoomen die Straßen für den neuen Ausschnitt nach. Grobe Kacheln der Umgebung kommen zuerst und bleiben sichtbar, bis die genauen da sind. Fehlt eine, versucht Kontur es dreimal von selbst und bietet dann einen neuen Versuch an.

Sagt Google bei einer Einheit im Freien nicht, ob es eine Strecke gibt, fragt Kontur trotzdem danach. Hat eine Einheit keine Karte, nennt ihre Seite den Grund.

## Einheiten aus Dateien

Unter More, „Runs from Strava" liest Kontur GPX-, TCX- und FIT-Dateien und das ZIP-Archiv, das Strava auf Wunsch schickt ([Anleitung](strava.md)). Welche Art Datei es ist, erkennt es am Inhalt (`core/recording.ts`). Ein Archiv liest die Oberfläche in Stücken und entpackt nur, was sie braucht (`web/src/files.ts`), deshalb darf es größer sein als der Speicher.

Zwei Aufzeichnungen gelten als dieselbe Einheit, wenn sie sich über mindestens die Hälfte der längeren überschneiden (`core/same.ts`). Das gilt auch, wenn Uhr und Strava denselben Lauf an Google Health oder Apple Health liefern: Er zählt einmal, die Aufzeichnung mit der Strecke bleibt. Dann liefert die Datei Strecke, Name, Distanz und Höhenmeter, die Uhr die Energie, und der Puls kommt von dort, wo er dichter gemessen ist.

Keine Gesundheitsquelle kann diese Einheiten noch einmal liefern. Sie liegen deshalb verschlüsselt neben dem Tagebuch, bleiben beim Wechsel der Quelle erhalten und verschwinden mit „Delete all data in Kontur" (`mobile/src/imports.ts`). Alte Tage zeigen die Einheit sofort, ihren Strain rechnet Kontur neu, sobald der nächste Sync die Messwerte dieses Tages gelesen hat.

## Tagebuch

Verglichen wird der Morgen nach einem Tag mit und ohne die Notiz, jeweils als Abstand zu deinem eigenen gleitenden Mittel. So zählt langsamer Fortschritt nicht als Wirkung. Kontur nennt einen Unterschied erst klar, wenn der Zufall ihn kaum erklärt (p < 0,005), und braucht mindestens fünf Tage mit und fünf ohne. Einiges erkennt es ohne Notiz, zum Beispiel spätes Training. Die Einträge und die Einstellungen liegen in einer eigenen verschlüsselten Datei, denn sie lassen sich nicht neu berechnen.

## Was die App ehrlich hält

- Fehlende Werte sind `null` und werden als Lücke gezeigt. Der Cursor im Schlafdiagramm zeigt nur echte Messungen samt ihrer eigenen Uhrzeit.
- Weder Apple Health noch Health Connect hat einen Datentyp für Stress in diesem Sinn. Der Wert ist eine Schätzung aus Herzfrequenz und HRV. Die Stress-Seite sagt das und nennt, was sie nicht unterscheiden kann.
- Alle Hinweise sind Statistik auf dem Gerät, kein Sprachmodell. Zusammenhänge erscheinen erst ab 21 Tagespaaren und p < 0,01 und nie als Ursache.
- Der Plan sagt, was bei dir üblicherweise passiert, nicht was passieren wird.
- Der übliche Bereich eines Messwerts umfasst zwei Streuungen um dein gleitendes Mittel, also etwa 19 von 20 gewöhnlichen Tagen. Er ist kein medizinischer Grenzwert.
- Die Formeln stehen in der App unter More und im Code in `core/analyze.ts`, `core/strain.ts` und `core/stress.ts`.
