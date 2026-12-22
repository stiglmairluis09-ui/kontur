# Kontur

Fitness-, Schlaf- und Recovery-App. Eine Oberfläche, drei Ziele: Web-Prototyp, iPhone-App mit Apple Health oder Google Health und Android-App mit Health Connect.

```
core/     Datenmodell, Scores, Strecken, Tagesplan, Tagebuch-Statistik, Bridge-Protokoll (TypeScript, ohne Abhängigkeiten)
web/      Oberfläche: React, eigene Charts auf d3-Basis, Ringe in WebGL, eigene Karte. Baut zu einer einzigen HTML-Datei
mobile/   iPhone- und Android-App: React Native (Expo), Apple Health, Google Health, Health Connect, verschlüsselte Datenbank, Hintergrund-Sync
tests/    121 Tests für Berechnungen, Strecken, Karte, Plan, Tagebuch, Datenübernahme, Google-Anmeldung und Sync-Ablauf
.github/  Baut die iPhone-App auf GitHubs Macs, ohne eigenen Mac
```

| Tab | Was er zeigt |
|---|---|
| **Home** | Drei ineinander gehängte Ringe für Schlaf, Recovery und Strain. Das Feld aus Höhenlinien darum folgt Puls und Stress. Darunter der nächste sinnvolle Schritt, der Stressverlauf und die Messwerte |
| **Plan** | Der Tag als Uhr: Schlafenszeit zum Ziehen, Wecker, wie lange Training heute noch passt. „Try a session" rechnet vor, was eine Einheit mit dem Strain machen würde. Dazu zwei Minuten Atmen |
| **Activity** | Eine Woche pro Seite. Jede Einheit öffnet mit Strecke, Tempo, Puls und Höhe auf einer gemeinsamen Achse, Kilometerzeiten, Zonen und dem Vergleich mit deinen früheren |
| **Journal** | Kurze Notizen zum Tag, zum Beispiel Alkohol oder Sauna, und was sie am nächsten Morgen mit Recovery, HRV und Schlaf machen |
| **Profile** | Datenquelle, Freigaben, Ziele, Export, Löschen |

Trends stehen auf den Detailseiten, dort wo der Messwert steht.

Die Oberfläche kennt nur die Schnittstelle `HealthSource` (`core/types.ts`). Beispieldaten, Dateiimport und die Gesundheitsdaten des Handys sind Umsetzungen davon. In der Handy-App läuft die Oberfläche in einer lokalen WebView; Berechtigungen, Sync, Speicherung und Haptik sind nativ.

## Web

```bash
npm install
npm run dev        # Entwicklung
npm run build      # dist/index.html
npm test
```

## Aufs iPhone bringen

Voraussetzung: iOS 16.4 oder neuer. Expo Go reicht nicht, weil Apple Health nativen Code und eine eigene Berechtigung braucht.

**Mit einem Mac und Xcode, kostenlos:** In Xcode mit deiner Apple-ID anmelden, iPhone per Kabel verbinden und auf dem iPhone den Entwicklermodus einschalten (Einstellungen, Datenschutz & Sicherheit). In `mobile/app.json` unter `ios` eine eigene `bundleIdentifier` eintragen, zum Beispiel `de.deinname.kontur`. Dann:

```bash
npm install && cd mobile && npm install && npm run ios
```

Mit einer kostenlosen Apple-ID läuft die App sieben Tage, danach baust du sie neu. Falls Xcode die Hintergrund-Zustellung mit dem kostenlosen Konto ablehnt, in `mobile/app.json` beim HealthKit-Plugin `"background": false` setzen.

**Ohne Mac, kostenlos, zum Sideloaden:** GitHub baut eine unsignierte `Kontur.ipa`, ein Sideload-Programm signiert sie mit deiner Apple-ID.

1. Auf github.com ein neues Repository anlegen und den Inhalt des Ordners `kontur` hochladen, am einfachsten mit GitHub Desktop. Der Ordner `.github` muss dabei sein. In öffentlichen Repositorys sind die Mac-Rechner kostenlos, in privaten zählt der Bau gegen das monatliche Freikontingent. Im Code stehen keine Gesundheitsdaten und keine Schlüssel.
2. Der Bau startet nach dem Hochladen von selbst. Unter „Actions" siehst du den Stand, dort lässt er sich mit „Run workflow" auch von Hand starten.
3. Danach liegt `Kontur.ipa` im Repository unter „Releases". Herunterladen und mit Sideloadly, AltStore oder SideStore installieren.

Mit einer kostenlosen Apple-ID muss die App alle sieben Tage neu signiert werden. **Apple Health funktioniert in einer so installierten App nicht**, weil die Berechtigung dafür beim Signieren verloren geht. Google Health funktioniert.

**Ohne Mac, mit Apple Health:** Der Expo-Baudienst baut in der Cloud. Dafür ist die kostenpflichtige Mitgliedschaft im Apple Developer Program nötig.

```bash
git init && git add -A && git commit -m "Kontur"    # im Ordner kontur, der Dienst lädt das ganze Repository hoch
npm install && cd mobile && npm install
npx eas-cli@latest login
npx eas-cli@latest device:create                    # iPhone einmal registrieren
npm run ui && npx eas-cli@latest build --platform ios --profile preview
```

## Google Health auf dem iPhone verbinden

Für Fitbit, Pixel Watch und alles andere, was in der Google-Health-App steht. Kontur liest über die Google Health API direkt aus deinem Google-Konto. Google verlangt dafür ein eigenes, kostenloses Cloud-Projekt. Einmalig, am besten am Computer:

1. Auf [console.cloud.google.com](https://console.cloud.google.com) mit dem Google-Konto anmelden, in dem deine Gesundheitsdaten liegen, und ein Projekt anlegen.
2. „Google Health API" suchen und aktivieren.
3. Unter „Google Auth Platform" die App einrichten: Zielgruppe „Extern", dort die eigene Adresse als Testnutzer eintragen.
4. Unter „Datenzugriff" diese vier Bereiche hinzufügen:
   - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
   - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `https://www.googleapis.com/auth/googlehealth.location.readonly` (nur für die Strecken deiner Läufe und Touren)
5. Unter „Clients" einen Client vom Typ **iOS** mit der Bundle-ID `app.kontur.health` anlegen und die Client-ID kopieren. Ein Client-Secret gibt es dabei nicht und braucht es nicht.
6. In Kontur „Connect your health data", „Google Health" wählen, Client-ID einfügen, anmelden und alle vier Häkchen setzen. Ohne das vierte fehlen nur die Strecken.

Solange das Projekt auf „Test" steht, beendet Google die Anmeldung nach sieben Tagen. Unter „Zielgruppe" lässt es sich auf „In Produktion" stellen. Google zeigt dann beim Anmelden, dass die App nicht überprüft ist. Das ist deine eigene App.

Das Passwort gibst du nur auf der Seite von Google ein. Die Zugangsschlüssel liegen im Schlüsselbund des iPhones, und „Sign out of Google" im Profil widerruft sie.

Auf Android ist nichts davon nötig: Dort schreibt die Google-Health-App in Health Connect, wenn du es ihr erlaubst.

## Auf ein Android-Handy bringen

Voraussetzung: Android 9 oder neuer mit Health Connect (ab Android 14 eingebaut, davor aus Google Play).

**Ohne Android Studio, über den Expo-Baudienst (kostenloses Konto):** wie oben, der letzte Befehl lautet

```bash
npm run ui && npx eas-cli@latest build --platform android --profile preview
```

Am Ende steht ein Link zur APK. **Mit Android Studio und USB-Kabel:** `npm run android` im Ordner `mobile`.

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

**iPhone mit Apple Health** (`mobile/src/health.apple.ts`): Der erste Import liest ein Jahr in 30-Tage-Schritten, neueste zuerst. Danach liest jeder Sync heute und gestern neu, einmal täglich zwei Wochen und einmal wöchentlich 90 Tage. So kommen auch spät gelieferte Werte, Korrekturen und Löschungen an. Bei geöffneter App löst ein neuer Messwert den Sync aus, im Hintergrund weckt Apple Health die App höchstens stündlich. Solange das iPhone gesperrt ist, sind die Gesundheitsdaten nicht lesbar; der Sync wartet dann.

**iPhone mit Google Health** (`mobile/src/health.google.ts`, Anmeldung in `googleclient.ts`): Der erste Import holt ein Jahr in Zwei-Wochen-Schritten aus dem Internet, neueste zuerst. Danach liest jeder Sync heute und gestern neu, einmal täglich sieben Tage und einmal wöchentlich 28 Tage. Bremst Google die Anfragen, wartet Kontur. Ohne Internet bleiben alle Auswertungen und die Diagramme der letzten 30 Tage sichtbar.

**Android** (`mobile/src/health.android.ts`): Verlauf in Zwei-Wochen-Schritten, danach nur noch Änderungen. Ohne die Zusatzfreigabe für ältere Daten liefert Health Connect nur 30 Tage. Sync beim Öffnen, alle 5 Minuten im Vordergrund und etwa stündlich im Hintergrund, falls erlaubt. Entzogene Berechtigungen löschen die zugehörigen Daten in Kontur.

`health.ios.ts` schaltet zwischen den beiden iPhone-Quellen um. Alle erfüllen dieselbe Schnittstelle (`mobile/src/backend.ts`), die Oberfläche merkt keinen Unterschied.

## Strecken und Karte

Kontur liest die GPS-Punkte einer Einheit einmal, wirft ungenaue Punkte und Sprünge weg und behält etwa alle vier Sekunden einen (`core/track.ts`). Daraus entstehen Kilometerzeiten, Tempo, Höhenmeter und schnellste Abschnitte. Gesamtstrecke und Höhenmeter der Uhr haben Vorrang, wenn sie vorliegen.

Die Karte zeichnet Kontur selbst (`web/src/map/`). Ohne weitere Freigabe siehst du nur deine Strecke. Mit „Show streets" lädt die App Straßen und Wege von [OpenFreeMap](https://openfreemap.org), einem freien Dienst ohne Konto und Schlüssel. Dessen Server sieht, welches Gebiet du ansiehst, aber weder die Strecke noch andere Daten. Geladene Kacheln bleiben im Zwischenspeicher.

## Tagebuch

Verglichen wird der Morgen nach einem Tag mit und ohne die Notiz, jeweils als Abstand zu deinem eigenen gleitenden Mittel. So zählt langsamer Fortschritt nicht als Wirkung. Kontur nennt einen Unterschied erst klar, wenn der Zufall ihn kaum erklärt (p < 0,005), und braucht mindestens fünf Tage mit und fünf ohne. Einiges erkennt es ohne Notiz, zum Beispiel spätes Training. Die Einträge liegen in einer eigenen verschlüsselten Datei, denn sie lassen sich nicht neu berechnen.

## Was die App ehrlich hält

- Fehlende Werte sind `null` und werden als Lücke gezeigt. Der Cursor im Schlafdiagramm zeigt nur echte Messungen samt ihrer eigenen Uhrzeit.
- Weder Apple Health noch Health Connect hat einen Datentyp für Stress in diesem Sinn. Der Wert ist eine Schätzung aus Herzfrequenz und HRV und überall so beschriftet.
- Alle Hinweise sind Statistik auf dem Gerät, kein Sprachmodell. Zusammenhänge erscheinen erst ab 21 Tagespaaren und p < 0,01 und nie als Ursache.
- Der Plan sagt, was bei dir üblicherweise passiert, nicht was passieren wird.
- Die Formeln stehen in der App unter Profile und im Code in `core/analyze.ts`.

## Stand

Geprüft: Typen, 121 Tests, die gebündelten Apps für iOS und Android und die erzeugten nativen Projekte samt Berechtigungen. Die Sync-Abläufe liefen gegen nachgebaute Dienste für Apple Health, Google Health und Health Connect.

**Noch nicht geprüft:** eine fertige App auf einem echten iPhone oder Android-Handy, echte GPS-Strecken aus den drei Quellen, die Anmeldung und der Abruf bei der echten Google Health API, echte Kacheln von OpenFreeMap, der Bau der IPA auf GitHub, und die Oberfläche in Safaris Browser-Engine. Beim ersten Build also mit kleineren Anpassungen rechnen.

Vor einer Veröffentlichung fehlen: eine Datenschutzerklärung (beide Stores verlangen sie für Gesundheitsdaten), die Angaben zu Gesundheitsdaten in App Store Connect und der Play Console, bei Apple zusätzlich die Angabe zur Verschlüsselung der lokalen Datenbank, und eigene App-Kennungen in `mobile/app.json`.

## Lizenzen Dritter

Karte: © OpenStreetMap contributors (ODbL), in der Handy-App zusätzlich © OpenMapTiles über OpenFreeMap, siehe `licenses/Kartendaten.txt`. Schrift: „Kontur Sans", ein reduzierter und umbenannter Zeichensatz auf Basis von Mona Sans (SIL OFL 1.1, siehe `licenses/MonaSans-OFL.txt`). Bibliotheken: React, React Native, Expo, react-native-health-connect, @kingstinct/react-native-healthkit (MIT), d3 (ISC).
