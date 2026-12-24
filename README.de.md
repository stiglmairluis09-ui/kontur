# Kontur

Schlaf-, Recovery- und Strain-App für iPhone und Android. Sie liest deine Daten aus Google Health, Apple Health oder Health Connect, rechnet alles auf dem Handy und hat kein eigenes Konto und keinen eigenen Server.

[![Tests](https://github.com/stiglmairluis09-ui/kontur/actions/workflows/tests.yml/badge.svg)](https://github.com/stiglmairluis09-ui/kontur/actions/workflows/tests.yml)

**[Für das iPhone laden (Kontur.ipa)](https://github.com/stiglmairluis09-ui/kontur/releases/download/ipa/Kontur.ipa)** · [English version](README.md)

| Home | Strain | Stress | Recovery |
|:---:|:---:|:---:|:---:|
| ![Home](docs/bilder/home.webp) | ![Strain](docs/bilder/strain.webp) | ![Stress](docs/bilder/stress.webp) | ![Recovery](docs/bilder/recovery.webp) |

| Schlaf | Health | Einheit | Deine Woche |
|:---:|:---:|:---:|:---:|
| ![Schlaf](docs/bilder/sleep.webp) | ![Health](docs/bilder/health.webp) | ![Einheit](docs/bilder/run.webp) | ![Deine Woche](docs/bilder/week.webp) |

Die Bilder zeigen Beispieldaten, keine echte Person.

## Installieren

1. [`Kontur.ipa`](https://github.com/stiglmairluis09-ui/kontur/releases/download/ipa/Kontur.ipa) herunterladen.
2. Mit Sideloadly, AltStore oder SideStore und deiner Apple-ID installieren. Mit einer kostenlosen Apple-ID muss die App alle sieben Tage neu signiert werden.
3. Kontur öffnen, „Continue with Google" wählen und das Konto aussuchen. Beim ersten Mal fragt die App nach einer Google-Client-ID, [so bekommst du sie](docs/installation.md#google-anmeldung-auf-dem-iphone).

Android, Xcode und eigener Bau: [Installation und Bau](docs/installation.md). Formeln, Sync und Datenquellen: [So funktioniert Kontur](docs/technik.md).

## Aufbau

```
core/     Datenmodell, Scores, Strecken, Tagesplan, Tagebuch-Statistik, Bridge-Protokoll (TypeScript, ohne Abhängigkeiten)
web/      Oberfläche: React, eigene Charts auf d3-Basis, Ringe in WebGL, eigene Karte. Baut zu einer einzigen HTML-Datei
mobile/   iPhone- und Android-App: React Native (Expo), Apple Health, Google Health, Health Connect, verschlüsselte Datenbank, Hintergrund-Sync
tests/    184 Tests für Berechnungen, Statistiken, Strecken, Karte, Plan, Tagebuch, Datenübernahme, Google-Anmeldung und Sync-Ablauf
.github/  Tests und Bau der iPhone-App auf GitHub, ohne eigenen Mac
```

| Bereich | Was er zeigt |
|---|---|
| **Home** | Drei Ringe nebeneinander für Schlaf, Recovery und Strain, jeder öffnet seine eigene Seite. Darunter, was der Tag verträgt, Health Monitor und Stress, der Tag als Liste, die Ziele der letzten sieben Tage, ein Dashboard mit selbst gewählten Messwerten und Strain gegen Recovery |
| **Sleep, Recovery, Strain** | Was den Wert geformt hat und wie er sich entwickelt. Ein Tippen auf die Reiter oder ein Wisch über den Ring wechselt zwischen ihnen |
| **Health** | Fünf Nachtwerte gegen deinen eigenen üblichen Bereich, Stress in der Nacht und am Tag, Gewicht und Blutdruck |
| **Plus-Knopf** | Notiz, heute Nacht planen, atmen, jetzt aktualisieren |
| **Activity** | Eine Woche pro Seite und der Umfang von zwölf Wochen. Jede Einheit öffnet mit Strecke, Tempo, Puls und Höhe, Kilometerzeiten, Zonen und dem Vergleich mit deinen früheren |
| **More** | Wochenbericht, Tagebuch, Schlafplan, Atmen und die Einstellungen |

Die Pfeile neben dem Datum wechseln auf jeder Seite den Tag, ein Tippen auf das Datum öffnet den Kalender.

**Statistiken** (`web/src/charts/Stats.tsx`, Rechenlogik in `core/report.ts`): Ein Zeitraum gilt für alle Diagramme einer Seite, als sieben Tage, 30 Tage, 26 Wochen oder zwölf Monate. Jedes Diagramm nennt den Durchschnitt und den Unterschied zum gleich langen Zeitraum davor. Ein Tippen auf eine Säule zeigt ihren Wert und führt vom Jahr zum Monat, zur Woche und zum Tag.

Die Oberfläche kennt nur die Schnittstelle `HealthSource` (`core/types.ts`). Beispieldaten, Dateiimport und die Gesundheitsdaten des Handys sind Umsetzungen davon. In der Handy-App läuft die Oberfläche in einer lokalen WebView; Berechtigungen, Sync, Speicherung und Haptik sind nativ.

## Stand

Geprüft: Typen, 184 Tests, die Darstellung aller Seiten in Chrome und in WebKit (der Engine des iPhones), der Bau der IPA auf GitHub, die gebündelten Apps für iOS und Android und die erzeugten nativen Projekte samt Berechtigungen. Die Sync-Abläufe liefen gegen nachgebaute Dienste für Apple Health, Google Health und Health Connect.

**Nicht systematisch mit echten Diensten und Geräten geprüft:** das Verhalten auf einem echten iPhone oder Android-Handy, die Anmeldung und der Abruf bei der echten Google Health API, echte GPS-Strecken und echte Kacheln von OpenFreeMap.

Vor einer Veröffentlichung fehlen: eine Datenschutzerklärung (beide Stores verlangen sie für Gesundheitsdaten), die Angaben zu Gesundheitsdaten in App Store Connect und der Play Console, bei Apple zusätzlich die Angabe zur Verschlüsselung der lokalen Datenbank, und eigene App-Kennungen in `mobile/app.json`.


## Lizenzen Dritter

Karte: © OpenStreetMap contributors (ODbL), in der Handy-App zusätzlich © OpenMapTiles über OpenFreeMap, siehe `licenses/Kartendaten.txt`. Schrift: „Kontur Sans", ein reduzierter und umbenannter Zeichensatz auf Basis von Mona Sans (SIL OFL 1.1, siehe `licenses/MonaSans-OFL.txt`). Bibliotheken: React, React Native, Expo, react-native-health-connect, @kingstinct/react-native-healthkit (MIT), d3 (ISC).
