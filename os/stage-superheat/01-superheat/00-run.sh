#!/bin/bash -e
# Install the SuperHeat app (the arm64 .deb the workflow downloaded from the GitHub release)
DEB=$(ls files/SuperHeat-*-linux-arm64.deb | head -n1)
install -m 644 "$DEB" "${ROOTFS_DIR}/tmp/superheat.deb"
on_chroot << CHEOF
apt-get install -y /tmp/superheat.deb
rm -f /tmp/superheat.deb
CHEOF
