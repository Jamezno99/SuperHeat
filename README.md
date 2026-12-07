<p align="center"><img src="build/icon-256.png" width="160" alt="SuperHeat logo"></p>

<h1 align="center">SuperHeat</h1>

<p align="center">A console-style home screen for your game library, playable with an Xbox or PlayStation controller, a keyboard or a mouse.</p>

## Download

Get the latest version from the **[Releases page](../../releases/latest)**:

| System | File |
|---|---|
| Windows | `SuperHeat-Setup-x.y.z.exe` (installer) or `SuperHeat-Portable-x.y.z.exe` (no install) |
| Mac (Intel and Apple Silicon) | `SuperHeat-x.y.z-mac.dmg` |
| Linux | `SuperHeat-x.y.z-linux-x86_64.AppImage` or the `.deb` |

SuperHeat is not code-signed yet, so the first launch needs one extra step:

- **Windows:** if SmartScreen says "Windows protected your PC", click **More info**, then **Run anyway**.
- **Mac:** open the `.dmg` and drag SuperHeat into Applications. The first time, right-click SuperHeat and choose **Open**. If macOS says the app "is damaged", open Terminal and run `xattr -cr /Applications/SuperHeat.app`, then open it again.
- **Linux (AppImage):** right-click the file, then Properties, then allow it to run as a program (or run `chmod +x SuperHeat-*.AppImage`).

## SuperHeat OS (Raspberry Pi 5)

Turn a Raspberry Pi 5 into a SuperHeat console: it boots straight into SuperHeat, and the **System** screen handles Wi-Fi, Bluetooth (controllers, headphones, keyboards), sound, Firefox, files and power. Download **SuperHeat-OS-*version*.img.xz** from Releases and write it with Raspberry Pi Imager. Full guide: [os/README.md](os/README.md).

The desktop app also has the **Files** screen (top bar): browse your files and USB drives, unzip, copy, move, rename and delete, and add games to your library.

## Phones and tablets

SuperHeat also runs on iPhone, iPad and Android phones and tablets as an installable app, with touch controls or a Bluetooth controller.

1. Open **https://jamezno99.github.io/SuperHeat/** on the device (Safari on iPhone and iPad, Chrome on Android).
3. Install it: on iPhone or iPad, tap **Share**, then **Add to Home Screen**. On Android, tap **Install** (or the menu, then **Add to Home screen**).
4. Open SuperHeat from its new icon. It runs full screen and works offline after the first visit.

**Controllers:** pair an Xbox, PlayStation or other Bluetooth controller in the device's Bluetooth settings, then press any button in SuperHeat. The on-screen touch controls hide while a controller is connected.

**Touch:** Game Boy, Game Boy Advance, Lynx and DS games appear inside a handheld shell whose buttons and D-pad work as touch controls. DS games also accept taps on the bottom screen. Other consoles show on-screen touch controls.

PS2, GameCube, Wii, 3DS, Xbox and Xbox 360 need the desktop app. Games and saves are stored on each device, so use **Settings → Export** in the desktop app if you want a backup.

## What it plays

**Built in:** NES, SNES, Nintendo 64, Nintendo DS, PlayStation, Game Boy and Game Boy Color, Game Boy Advance, Sega Genesis / Mega Drive, and Atari 2600, 5200, 7800, Lynx and Jaguar.

**Built-in desktop emulators** (installed by SuperHeat with one click):

| Console | Emulator | Notes |
|---|---|---|
| PlayStation 2 | [PCSX2](https://pcsx2.net) | Needs a PS2 BIOS dumped from your own console (PCSX2 asks for it the first time) |
| GameCube and Wii | [Dolphin](https://dolphin-emu.org) | On Linux it installs through Flatpak |
| Nintendo 3DS | [Azahar](https://azahar-emu.org) | |
| Xbox | [xemu](https://xemu.app) | Needs the BIOS, MCPX boot ROM and hard-drive image from your own console, set up in xemu |
| Xbox 360 | [Xenia Canary](https://xenia.jp) | Windows only |

Open **Desktop consoles** (the monitor icon on the home screen) and click **Install all**, or **Install** for one emulator. SuperHeat downloads the official latest release for your computer, sets it up inside its own folder and links it automatically. **Update** gets a newer version and **Remove** deletes it. Already have an emulator? Use **Use my own copy** or **Browse…** instead. Then choose each console's games folder and click **Scan for games**. These emulators keep their own saves, shared by every SuperHeat profile.

SuperHeat sets each emulator up so it feels built in: games open straight into full screen with no emulator windows or menus, your controller works with the same buttons as the other consoles, and holding **Select + Start** closes the game and brings you back to SuperHeat. In PS2, GameCube, Wii and 3DS games, **Select + R1** saves, **Select + L1** loads and holding **Select + R2** fast-forwards. SuperHeat also picks a sharper picture for your graphics card. It only changes settings that are still at the emulator's defaults, so anything you change in an emulator's own settings stays the way you set it. The first PS2 and Xbox game still opens each emulator's one-time setup, which asks for the console's BIOS files.

## Features

- CRT-style startup screen, and a home screen with animated waves and a row of game tiles.
- Four profiles that share one library but keep separate saves.
- Admin mode (Settings): Player 1 becomes the admin. Adding or removing games needs Player 1 and the admin PIN, which unlocks for 30 minutes. Admin mode can only be turned off with the PIN.
- 8-bit pixel-art icons with their own hover and tap animations.
- Save slots with screenshots, an auto-save every two minutes, and in-game saves kept automatically.
- Box art downloaded automatically from the [libretro thumbnail library](https://github.com/libretro-thumbnails), or captured from the game's title screen.
- Full controller and keyboard navigation, with Xbox or PlayStation button hints.
- Local multiplayer: up to 4 controllers, one per player, for games with 2–4 player modes. The **Players** screen shows which controller is which player and lets players 2–4 use their own profile's controller layout.
- Per-player controls: each profile sets its own keyboard keys and controller buttons (Settings → Controls), used in every game.
- Neon Drive, an original 80s synthwave menu theme synthesized live, plus menu sound effects.
- Settings to start SuperHeat when the computer turns on and to open it in full screen, for a console-like setup.
- Export and import: one `.superheat` backup file with every game, profile, save, cover and setting.
- Pokémon randomizer: select an English Pokémon Red, Blue, Yellow, Gold, Silver, Crystal, Ruby, Sapphire, Emerald, FireRed or LeafGreen game and press **Randomize**. SuperHeat adds a shuffled copy to your library: new starters, wild Pokémon and trainer teams, with options to keep strength similar and leave out legendaries. The original game isn't changed. Works on phones too.
- Favorites and search: star games for each profile and find them under **Favorites**, or type in the search box (press `/` on a keyboard) to filter the library.
- Play time: SuperHeat counts how long each profile has played each game, including PS2, GameCube, Wii, 3DS and Xbox games.
- Cheats: add Game Genie, Action Replay or GameShark codes to any game and switch them on or off, before or while playing.
- Avatars: 10 original pixel-art characters for the profiles (Settings → Avatar). Each avatar can belong to one profile at a time.
- Themes: Classic Waves, Sunset Grid, Embers and Starfield, each with an animated background. Every profile keeps its own theme (Settings → Theme). There's also a hidden one.
- Game details: release year, genre, publisher and developer from the libretro database, plus a short description from Wikipedia. Sort the library by recent, A–Z, most played or newest.
- Controller shortcuts while playing: hold Select (View / Share) and press R1 to save, L1 to load your last save, or hold R2 to fast-forward. On a keyboard, F5 saves and F9 loads.
- Automatic updates (desktop app): SuperHeat checks GitHub for a new version when it starts and updates itself in one click. You can turn this off in Settings.
- Copy games to a 3DS: Settings → **Copy games to a 3DS** downloads your DS, Game Boy and GBA games as one zip laid out for a modded 3DS's SD card (for TWiLight Menu++), with DS games trimmed and a step-by-step guide.
- Rewind: hold Select + L2 (Backspace on a keyboard, REWIND on a phone) to go back a few seconds in NES, SNES, Game Boy, GBA, Genesis, Atari and Lynx games.
- Screen filters: Retro TV, Curved TV, Handheld LCD, Sharp HD or Smooth, set per console in Settings, on a game's page, or with Select + X / F8 while playing.
- Continue: the home screen shows your last game with a picture of your latest save. One press picks up right there.
- Pokémon games you can randomize show a Randomize button in the in-game top bar.
- Saves screen: press **Saves** while playing (or Select + Y, or F7) to see every save with a picture of that moment, load one, or save again.
- ROM hack patcher: **Apply a patch** on a game's page takes an .ips, .ups or .bps file (or a .zip holding one) and adds the patched game as a new copy, checking that the patch matches your version of the game.
- Collections: make your own shelves, like "Couch co-op" or "Finish these". Each profile has its own; they appear next to Favorites.
- Year in Review: Settings → **Year in Review** shows each profile's hours played, top games, longest streak, biggest day and a month-by-month chart.
- Convert 3DS games: Settings → **Convert 3DS games** turns a .cxi or a decrypted .cia into a .3ds card image (desktop and web), keeping the game's manual and Download Play parts. A .cxi or a .3ds can also become an installable .cia (desktop app, using the open-source [makerom](https://github.com/3DSGuy/Project_CTR), downloaded on first use). Updates and DLC can't become .3ds files, since they aren't whole games.
- Universal Pokémon Randomizer (desktop app): one-click install from **Desktop consoles**, for many more options and Pokémon games up to the 3DS. SuperHeat downloads Java for it if your computer doesn't have it.
- One-click 3DS randomizing (desktop app): on the page of Pokémon X, Y, Omega Ruby, Alpha Sapphire, Sun, Moon, Ultra Sun or Ultra Moon, **Randomize** runs Universal Pokémon Randomizer with your saved settings file (and the game update, if you use one), then puts the result in Azahar, on your 3DS's SD card, or both. Switch between the randomized and normal game any time.
- 3DS SD card (desktop app): Settings → **3DS SD card** finds your 3DS's SD card, shows free space, turns Luma game patching on or off, turns randomized games and mods in `luma/titles` on or off, and copies .cia files over to install with FBI.
- Run tracker: Settings → **Run tracker** keeps track of a Nuzlocke or other challenge run: what you caught on each route, who fainted, and your badges. A randomizer log fills in every route with the Pokémon found there.
- Handheld backdrop: DS, Game Boy, GBA and Lynx games sit in a SuperHeat console frame with your profile's theme moving behind it. Settings → Playing → **Around handheld games** switches between moving, still, or plain.
- Per-game controls: **Controls** on a game's page gives that game its own button layout, for that player only. Other games keep the player's usual layout.
- Save sync: Settings → **Save sync** carries save slots and in-game saves between your devices (for example your PC and phone) through a private GitHub repository of yours, using a fine-grained token that can only touch that repository. The newest save wins. Saves kept by the desktop emulators aren't included.
- Play together: press **Invite** in a game to open a room with a code and QR code. Up to three others join from SuperHeat or the web version: a friend anywhere sees the game and plays with their own controller, keyboard or touch screen, or a phone next to you becomes a controller. Works with the built-in consoles; devices connect directly, introduced by the free PeerJS service.
- Screenshots and clips: **Screenshot** and **Record** in a game (or Select + R3 / Select + L3, F10 / F6) save to the game's **Gallery**, where you can watch and download them.
- Play-time limits: Settings → **Play-time limits** sets a daily play time and a bedtime per player. SuperHeat warns 5 minutes before time's up, then saves and closes the game; the admin PIN allows 30 more minutes.
- Widescreen and picture presets (desktop app): Settings → Playing → **Widescreen PS2 and GameCube games** turns on PCSX2's widescreen patches and Dolphin's widescreen hack. Each desktop-console game's **Picture** button picks Smooth, Sharp or Max.
- 3DS updates and DLC (desktop app): **Updates & DLC** on a 3DS game's page shows what Azahar has installed, installs a decrypted update or DLC after checking it belongs to that game, and warns when a randomized version doesn't match the installed update.

Play games you own. SuperHeat does not include any games or BIOS files.

## Building it yourself

```bash
npm install
npm start          # run SuperHeat
npm run dist       # build installers into dist/
```

## Turning on the phone and tablet version (one time)

1. On GitHub, open the repo's **Settings**, then **Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open **Actions**, then **Publish mobile and web version**, then **Run workflow**. A couple of minutes later SuperHeat is live at `https://YOUR-USERNAME.github.io/SuperHeat/`, and it updates by itself every time you push.

The repository must be public for free GitHub Pages hosting.

## Publishing a new release

1. Change `"version"` in `package.json` (for example to `1.0.1`) and commit.
2. On GitHub, open **Actions**, then **Build and release SuperHeat**, then **Run workflow**.
3. About 10 to 15 minutes later the Windows, Mac and Linux downloads appear on the Releases page.

## Credits

SuperHeat runs [EmulatorJS](https://github.com/EmulatorJS/EmulatorJS) with [libretro](https://www.libretro.com) cores (FCEUmm, Snes9x, Mupen64Plus-Next, melonDS, PCSX ReARMed, Gambatte, mGBA, Genesis Plus GX, Stella, a5200, ProSystem, Handy and Virtual Jaguar). The Pokémon randomizer reads each game's data the way [Universal Pokémon Randomizer ZX](https://github.com/Ajarmar/universal-pokemon-randomizer-zx) (GPL-3.0) does and uses its table locations; species data comes from the [pret/pokeemerald](https://github.com/pret/pokeemerald) disassembly. Online play uses [PeerJS](https://github.com/peers/peerjs) (MIT) and QR codes use [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). Licensed under the GPL-3.0; see `LICENSE`.
