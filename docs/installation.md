# Installation und Bau

[Zurück zur Übersicht](../README.de.md)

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
2. Der Bau startet nach dem Hochladen von selbst. Unter „Actions" siehst du den Stand, dort lässt er sich mit „Run workflow" auch von Hand starten. Beim ersten Mal übersetzt ein Mac die App. Das dauert etwa eine halbe Stunde, und manchmal ist erst nach Stunden ein Mac frei. Danach kommen Änderungen an Oberfläche und App-Code in wenigen Minuten ohne Mac in die fertige App. Neu übersetzt wird nur, wenn sich Pakete, App-Einstellungen, Plugins oder Symbole ändern.
3. Danach liegt `Kontur.ipa` im Repository unter „Releases". Herunterladen und mit Sideloadly, AltStore oder SideStore installieren.

Mit einer kostenlosen Apple-ID muss die App alle sieben Tage neu signiert werden. **Apple Health funktioniert in einer so installierten App meist nicht**, weil die Berechtigung dafür beim Signieren verloren geht. Google Health funktioniert.

**Ohne Mac, mit Apple Health:** Der Expo-Baudienst baut in der Cloud. Dafür ist die kostenpflichtige Mitgliedschaft im Apple Developer Program nötig.

```bash
git init && git add -A && git commit -m "Kontur"    # im Ordner kontur, der Dienst lädt das ganze Repository hoch
npm install && cd mobile && npm install
npx eas-cli@latest login
npx eas-cli@latest device:create                    # iPhone einmal registrieren
npm run ui && npx eas-cli@latest build --platform ios --profile preview
```

## Google-Anmeldung auf dem iPhone

Für Fitbit, Pixel Watch und alles andere, was in der Google-Health-App steht. In der App ist das ein Knopf: „Continue with Google", Konto auswählen, zustimmen, fertig. Kontur liest dann über die Google Health API direkt aus diesem Konto. Das Passwort gibst du nur auf der Seite von Google ein, die Zugangsschlüssel liegen im Schlüsselbund des iPhones.

Damit niemand etwas eintippen muss, trägt die App beim Bauen eine **Client-ID** in sich. Sie ist kein Geheimnis, jede App mit Google-Anmeldung enthält eine. Es gibt zwei Wege, sie einzubauen:

- im Repository unter „Settings", „Secrets and variables", „Actions", Reiter „Variables" eine Variable `GOOGLE_CLIENT_ID` anlegen. GitHub baut sie bei jedem Lauf ein.
- oder sie in `mobile/src/config.ts` eintragen.

Fehlt sie, fragt die App einmal danach und merkt sie sich.

So entsteht eine Client-ID, einmalig und kostenlos, am besten am Computer:

1. Auf [console.cloud.google.com](https://console.cloud.google.com) anmelden und ein Projekt anlegen.
2. „Google Health API" suchen und aktivieren.
3. Unter „Google Auth Platform" die App einrichten: Zielgruppe „Extern", dort jede Adresse eintragen, die sich anmelden darf.
4. Unter „Datenzugriff" diese vier Bereiche hinzufügen:
   - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
   - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `https://www.googleapis.com/auth/googlehealth.location.readonly` (nur für die Strecken deiner Läufe und Touren)
5. Unter „Clients" einen Client vom Typ **iOS** mit der Bundle-ID `app.kontur.health` anlegen und die Client-ID kopieren. Ein Client-Secret gibt es dabei nicht.

Solange das Projekt auf „Test" steht, dürfen sich nur eingetragene Adressen anmelden, und Google beendet die Anmeldung nach sieben Tagen. Unter „Zielgruppe" lässt es sich auf „In Produktion" stellen. Google zeigt dann beim Anmelden, dass die App nicht überprüft ist. Für eine App, die sich an viele Menschen richtet, verlangt Google vorher eine Prüfung.

Auf Android ist nichts davon nötig: Dort schreibt die Google-Health-App in Health Connect, wenn du es ihr erlaubst.

## Auf ein Android-Handy bringen

Voraussetzung: Android 9 oder neuer mit Health Connect (ab Android 14 eingebaut, davor aus Google Play).

**Ohne Android Studio, über den Expo-Baudienst (kostenloses Konto):** wie oben, der letzte Befehl lautet

```bash
npm run ui && npx eas-cli@latest build --platform android --profile preview
```

Am Ende steht ein Link zur APK. **Mit Android Studio und USB-Kabel:** `npm run android` im Ordner `mobile`.
