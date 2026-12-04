#!/bin/bash -e
# Turn the Raspberry Pi OS Lite image into a SuperHeat console.
VER=$(cat files/version 2>/dev/null || echo dev)
echo "$VER" > "${ROOTFS_DIR}/etc/superheat-os"

# start SuperHeat on boot
install -d "${ROOTFS_DIR}/etc/systemd/system/getty@tty1.service.d"
install -m 644 files/autologin.conf "${ROOTFS_DIR}/etc/systemd/system/getty@tty1.service.d/autologin.conf"
install -m 644 -o 1000 -g 1000 files/bash_profile "${ROOTFS_DIR}/home/${FIRST_USER_NAME}/.bash_profile"

# permissions for Wi-Fi, Bluetooth, power, updates and USB drives
install -m 644 files/50-superheat.rules "${ROOTFS_DIR}/etc/polkit-1/rules.d/50-superheat.rules"
install -m 755 files/superheat-update "${ROOTFS_DIR}/usr/local/bin/superheat-update"
install -m 440 files/superheat-sudoers "${ROOTFS_DIR}/etc/sudoers.d/superheat-update"
install -m 755 files/superheat-usb "${ROOTFS_DIR}/usr/local/bin/superheat-usb"
install -m 644 files/99-superheat-usb.rules "${ROOTFS_DIR}/etc/udev/rules.d/99-superheat-usb.rules"
install -d -m 755 -o 1000 -g 1000 "${ROOTFS_DIR}/media/superheat"

# quiet boot straight into SuperHeat; use the 4K-page kernel, which Electron apps run on reliably
CMD="${ROOTFS_DIR}/boot/firmware/cmdline.txt"
[ -f "$CMD" ] && sed -i 's/$/ quiet loglevel=3 logo.nologo vt.global_cursor_default=0/' "$CMD"
CFG="${ROOTFS_DIR}/boot/firmware/config.txt"
grep -q '^kernel=kernel8.img' "$CFG" || printf '\n[pi5]\nkernel=kernel8.img\n[all]\n' >> "$CFG"

on_chroot << CHEOF
usermod -aG bluetooth,video,render,input,audio ${FIRST_USER_NAME}
systemctl enable bluetooth NetworkManager
visudo -cf /etc/sudoers.d/superheat-update
CHEOF
