# SuperHeat OS for Raspberry Pi 5

SuperHeat OS turns a Raspberry Pi 5 into a games console. It starts straight into SuperHeat full-screen, and SuperHeat's **System** screen handles everything else:

- **Wi-Fi**: pick a network and type the password with the on-screen keyboard (a controller works).
- **Bluetooth**: pair controllers (Xbox, PlayStation, Switch Pro, 8BitDo), headphones and speakers, keyboards and mice.
- **Sound**: volume and mute. Sound goes to Bluetooth headphones/speakers automatically when they connect.
- **Firefox**: opens full-screen. Close it to come back to SuperHeat.
- **Files**: your files and USB drives. Unzip, copy, move, rename, delete, make folders, and add games to your library.
- **Restart / Shut down**.

It's Raspberry Pi OS Lite (64-bit) underneath, with SuperHeat installed.

## What you need

- Raspberry Pi 5 (4 GB or 8 GB) with its official power supply
- A microSD card, 32 GB or bigger
- A TV or monitor (micro-HDMI cable), and a controller or keyboard

## Install

1. Download **SuperHeat-OS-*version*.img.xz** from the [Releases page](https://github.com/Jamezno99/SuperHeat/releases).
2. Open **Raspberry Pi Imager** on your computer. Choose **Raspberry Pi 5**, then **Choose OS → Use custom** and pick the .img.xz file. Choose your SD card.
3. When Imager asks about OS customisation, choose **No** (SuperHeat OS sets itself up). If you do use it, keep the username **superheat**.
4. Put the card in the Pi and turn it on. The first start takes a minute or two.
5. In SuperHeat, open **System** (top bar) → **Wi-Fi** and connect.

## Adding games

- Copy them to a USB drive, plug it into the Pi, then **System → Files**: pick the drive, select the games (or a .zip and press **Unzip**), and press **Add to library**.
- Or use **Firefox** to download them, then find them under **Files → Downloads**.

## Good to know

- Login name and password (for the text console, Ctrl+Alt+F2): **superheat** / **superheat**. Change it with `passwd` if your Pi is on a shared network. Remote login (SSH) is off.
- Updates: **Settings → Updates** installs new SuperHeat versions on the Pi.
- Desktop-only consoles (PS2, GameCube, Wii, 3DS, Xbox) need their PC emulators, so they aren't available on the Pi. NES through PS1, Game Boy, GBA and DS run in SuperHeat itself.

## Building the image (for maintainers)

The **Build SuperHeat OS (Raspberry Pi 5)** workflow (Actions tab) builds the image with [pi-gen](https://github.com/RPi-Distro/pi-gen) through [pi-gen-action](https://github.com/usimd/pi-gen-action) and adds it to the current version's release. Run it after **Build and release SuperHeat** has finished, because it installs that release's `linux-arm64.deb`. The custom build stage is in `os/stage-superheat`.
