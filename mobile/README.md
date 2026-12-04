# SuperHeat for Google Play and the App Store

This folder holds the phone and tablet apps. They're the **store edition** of SuperHeat: the same app, minus features app stores don't allow or that don't apply on phones:

- Pokémon randomizer (edits Nintendo's games; the biggest rejection and takedown risk)
- 3DS tools (.cxi → .cia, Copy games to a modded 3DS)
- PS1 BIOS setup (PS1 games still play, using the emulator's built-in BIOS replacement)
- Desktop-only consoles (PS2, GameCube, Wii, 3DS, Xbox), install prompts, and links to other downloads

Everything is built by the **Build phone apps (Google Play + App Store)** workflow in the Actions tab. It reads the version from the main `package.json`.

## 1. Signing secrets (one time)

Add these under **GitHub → SuperHeat → Settings → Secrets and variables → Actions → New repository secret**. Only you should handle these values; never paste them anywhere else.

### Google Play (Android)
You need an *upload key*. Make one on any computer with Java (Android Studio includes it):

```
keytool -genkeypair -v -keystore superheat-upload.jks -alias superheat -keyalg RSA -keysize 4096 -validity 10000
```

Keep `superheat-upload.jks` and its passwords somewhere safe (a password manager). Then add:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the .jks file as base64 (PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("superheat-upload.jks"))`) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `superheat` |
| `ANDROID_KEY_PASSWORD` | the key password |

### App Store (iPhone / iPad)
1. In **App Store Connect → Apps → +**, create an app named SuperHeat with bundle ID **com.jamezno99.superheat** (register it under Certificates, Identifiers & Profiles → Identifiers if it isn't offered).
2. In **App Store Connect → Users and Access → Integrations → App Store Connect API**, make a key with the **App Manager** role and download the .p8 file (you only get one download).
3. Add:

| Secret | Value |
|---|---|
| `APP_STORE_CONNECT_KEY_ID` | the key's ID |
| `APP_STORE_CONNECT_ISSUER_ID` | the Issuer ID shown above the keys list |
| `APP_STORE_CONNECT_KEY_P8` | the whole text of the .p8 file |
| `APPLE_TEAM_ID` | your Team ID (Membership details in your Apple Developer account) |

## 2. Build

Actions → **Build phone apps (Google Play + App Store)** → Run workflow.

- **Android:** download the `superheat-android` artifact. It has `SuperHeat-<version>-googleplay.aab` (upload this to Play) and `SuperHeat-<version>-test.apk` (install directly on a phone to try it).
- **iPhone/iPad:** with the Apple secrets set, the build uploads itself to App Store Connect. It appears in **TestFlight** after Apple processes it (usually 10–30 minutes). Without the secrets it only checks that everything compiles.

Each run must have a higher version for the stores to accept it: Android uses the version from `package.json` (1.6.0 → 10600), iOS uses the run number as its build number.

## 3. Store listings

- **Category:** Games (Arcade or Casual); content rating questionnaire: no violence/content of its own.
- **Description:** describe it as a player for games you own. Naming the consoles in text is fine. Don't use console logos, Nintendo/Sony characters, or screenshots of commercial games; use screenshots of the home screen, Year in Review, themes, and homebrew games.
- **Privacy:** SuperHeat collects no data. Games and saves stay on the device. It downloads cover art and game descriptions from public databases (libretro thumbnails, Wikipedia) when online.
- **Google Play, new personal accounts:** run a closed test with at least 12 testers for 14 days before you can publish to production.
- **App Review notes (Apple):** "SuperHeat is a retro game console emulator (guideline 4.7). It ships with no games; users add their own game files from Files."

## Working on the native projects

`android/` opens in Android Studio and `ios/App/App.xcodeproj` in Xcode. After changing the app, run `npm install` and `npm run sync` in this folder (Node 24+) to copy it into both projects.
