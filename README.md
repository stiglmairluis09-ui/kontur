# Kontur

A sleep, recovery and strain app for iPhone and Android. It reads your data from Google Health, Apple Health or Health Connect, calculates everything on your phone and has no account and no server of its own.

[![Tests](https://github.com/stiglmairluis09-ui/kontur/actions/workflows/tests.yml/badge.svg)](https://github.com/stiglmairluis09-ui/kontur/actions/workflows/tests.yml)

**[Download for iPhone (Kontur.ipa)](https://github.com/stiglmairluis09-ui/kontur/releases/download/ipa/Kontur.ipa)** · [Deutsche Version](README.de.md)

| Home | Strain | Stress | Recovery |
|:---:|:---:|:---:|:---:|
| ![Home](docs/bilder/home.webp) | ![Strain](docs/bilder/strain.webp) | ![Stress](docs/bilder/stress.webp) | ![Recovery](docs/bilder/recovery.webp) |

| Sleep | Health | Session | Your week |
|:---:|:---:|:---:|:---:|
| ![Sleep](docs/bilder/sleep.webp) | ![Health](docs/bilder/health.webp) | ![Session](docs/bilder/run.webp) | ![Your week](docs/bilder/week.webp) |

The pictures show sample data, no real person.

## What it does

- **Sleep, recovery and strain** as three rings. Each opens a page with what shaped the score and how it develops over a week, a month or a year.
- **Strain** in per cent, from the time in your heart-rate zones, with training and everyday movement kept apart and a target that follows your recovery.
- **Stress** through the day and the night, measured against what is usual for you and paused while you train.
- **Sessions** with route, pace, heart rate, height and splits, on a map you can move and zoom.
- **Runs from Strava**: new ones by themselves through Apple Health and Google Health, everything before from the archive or single files that Strava gives you. Any other GPX, TCX or FIT file works as well. Kontur joins them with what your watch recorded.
- **Planning and journal**: when to go to bed tonight, which training still fits, and what late meals or alcohol do to your next morning.

Missing values stay missing. The scores are Kontur's own estimates, not medical values.

## Install on an iPhone

You need iOS 16.4 or newer, a computer and a sideloading tool such as Sideloadly, AltStore or SideStore.

1. Download [`Kontur.ipa`](https://github.com/stiglmairluis09-ui/kontur/releases/download/ipa/Kontur.ipa).
2. Install it with your sideloading tool and your own Apple ID. With a free Apple ID you have to sign it again every seven days.
3. Open Kontur, choose "Continue with Google" and pick the account you use in Google Health. This build contains no Google client ID, so the app asks for one once. The [installation guide](docs/installation.md#google-anmeldung-auf-dem-iphone) (in German) shows how to create it for free.

Apple Health usually does not work in a sideloaded copy, because the permission is lost when it is signed again. It needs an install through Xcode.

For Android, or to build the app yourself, see the [installation guide](docs/installation.md).

## Develop

```bash
npm install
npm install --prefix mobile
npm run dev        # the interface with sample data
npm test
```

| Folder | Content |
|---|---|
| `core/` | Data model, scores, routes, plan and statistics in TypeScript, without dependencies |
| `web/` | The interface in React, built into a single HTML file |
| `mobile/` | iPhone and Android app with Expo: health data, sync, encrypted storage |
| `tests/` | Tests for calculations, statistics, sign-in and sync |
| `docs/` | Guides in German: [installation](docs/installation.md), [runs from Strava](docs/strava.md), [how it works](docs/technik.md) |

## State

Version 0.4.1. The sync was tested against simulated services, not systematically with real accounts and devices, so expect rough edges.

## Third parties

Kontur is an independent project. It is not affiliated with Strava, Google or Apple.

Map: © OpenStreetMap contributors (ODbL), in the app also © OpenMapTiles through OpenFreeMap, see [licenses/Kartendaten.txt](licenses/Kartendaten.txt). Typeface: "Kontur Sans", based on Mona Sans (SIL OFL 1.1), see [licenses/MonaSans-OFL.txt](licenses/MonaSans-OFL.txt). Libraries: React, React Native, Expo, react-native-health-connect, @kingstinct/react-native-healthkit (MIT), d3 (ISC).
