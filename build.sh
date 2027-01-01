#!/usr/bin/env bash
# Сборка Strata TV с нуля из пакетов Ubuntu 24.04. Запуск от root на Ubuntu 24.04: ./build.sh
# Нужны: mmdebstrap xorriso squashfs-tools mtools dosfstools grub-pc-bin grub-efi-amd64-bin, 10 ГБ диска.
# Каждая сборка идёт в новой папке work/build.*, старые можно удалить вручную.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
# Название системы задаётся здесь, оно подставляется везде вместо @OSNAME@
NAME=${NAME:-Strata TV} VER=3.1 MIRROR=${MIRROR:-http://archive.ubuntu.com/ubuntu} SEC=${SEC:-http://security.ubuntu.com/ubuntu} COMP=${COMP:-zstd}
mkdir -p work; BASE=$PWD/work/base W=$(mktemp -d "$PWD/work/build.XXXXXX"); R=$W/root ISO=$W/iso OUT=$PWD/${NAME// /-}-$VER.iso
step() { echo "==> $*"; }
if [ ! -d "$BASE" ]; then
  step "Базовая система"
  P=$(tr '\n' ' ' < packages.txt | sed 's/  */,/g; s/,$//'); C="main restricted universe multiverse"; FW=()
  while read -r f; do FW+=(--dpkgopt="path-exclude=/lib/firmware/$f/*" --dpkgopt="path-exclude=/usr/lib/firmware/$f/*"); done < firmware-skip.txt
  mmdebstrap --mode=root --variant=minbase --aptopt='APT::Install-Recommends "false"' --aptopt='Acquire::Retries "5"' "${FW[@]}" \
    --dpkgopt='path-exclude=/usr/share/man/*' --dpkgopt='path-exclude=/usr/share/info/*' --dpkgopt='path-exclude=/usr/share/doc/*' --dpkgopt='path-include=/usr/share/doc/*/copyright' \
    --dpkgopt='path-exclude=/usr/share/locale/*' --dpkgopt='path-include=/usr/share/locale/ru/*' --dpkgopt='path-include=/usr/share/locale/locale.alias' \
    --include="$P" noble "$W/base" "deb $MIRROR noble $C" "deb $MIRROR noble-updates $C" "deb $SEC noble-security $C"
  mv "$W/base" "$BASE"
fi
step "Система $NAME"
cp -a "$BASE" "$R"
cp -rT --preserve=mode overlay "$R"
grep -rlIE "@OS(NAME|VER)@" "$R/usr/lib/strata" "$R/usr/share/strata" "$R/usr/share/plymouth/themes/strata" "$R/etc" | xargs -r sed -i "s/@OSNAME@/$NAME/g; s/@OSVER@/$VER/g"
chown root:root "$R/etc/sudoers.d/strata"; chmod 440 "$R/etc/sudoers.d/strata"
ch() { chroot "$R" env DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8 "$@"; }
ch useradd -m -s /bin/bash -G video,audio,input,render,netdev,bluetooth strata
ch passwd -d strata >/dev/null; ch passwd -l root >/dev/null
ch install -d -o strata -g strata /home/strata/Видео /home/strata/Музыка /var/lib/strata
echo strata-tv > "$R/etc/hostname"; printf '127.0.0.1 localhost\n127.0.1.1 strata-tv\n' > "$R/etc/hosts"
printf 'ru_RU.UTF-8 UTF-8\nen_US.UTF-8 UTF-8\n' > "$R/etc/locale.gen"; ch locale-gen >/dev/null; echo LANG=ru_RU.UTF-8 > "$R/etc/default/locale"
ln -sfn /usr/share/zoneinfo/Asia/Tashkent "$R/etc/localtime"; echo Asia/Tashkent > "$R/etc/timezone"
ln -sfn ../run/systemd/resolve/stub-resolv.conf "$R/etc/resolv.conf"
sed -i "s/^PRETTY_NAME=.*/PRETTY_NAME=\"$NAME $VER\"/" "$R/usr/lib/os-release"; printf '%s \\n \\l\n\n' "$NAME" > "$R/etc/issue"; echo "$NAME" > "$R/etc/issue.net"
mkdir -p "$R/etc/NetworkManager/conf.d"; : > "$R/etc/NetworkManager/conf.d/10-globally-managed-devices.conf"   # NM управляет и кабелем
printf '[Daemon]\nTheme=strata\nShowDelay=0\nDeviceTimeout=8\n' > "$R/etc/plymouth/plymouthd.conf"
ch update-alternatives --install /usr/share/plymouth/themes/default.plymouth default.plymouth /usr/share/plymouth/themes/strata/strata.plymouth 200 >/dev/null
# Живой режим: от casper берём только поиск образа и оверлей, без настроек рабочего стола Ubuntu
for s in "$R"/usr/share/initramfs-tools/scripts/casper-bottom/*; do case ${s##*/} in 05mountpoints|12fstab) ;; *) chmod -x "$s" ;; esac; done
printf 'export USERNAME="strata"\nexport USERFULLNAME="Strata"\nexport HOST="strata-tv"\nexport BUILD_SYSTEM="Ubuntu"\nexport FLAVOUR="Strata"\n' > "$R/etc/casper.conf"
printf '%s\n' overlay squashfs isofs vfat nls_iso8859-1 nls_cp437 usb-storage uas nvme ahci sd_mod sr_mod loop >> "$R/etc/initramfs-tools/modules"
for u in casper casper-md5check getty@tty1 NetworkManager-wait-online apt-daily.timer apt-daily-upgrade.timer e2scrub_all.timer; do ch systemctl mask $u >/dev/null 2>&1 || true; done
rm -f "$R"/etc/update-motd.d/* "$R"/etc/legal; sed -i "/pam_lastlog/d" "$R"/etc/pam.d/login; for u in strata-debug NetworkManager bluetooth systemd-resolved systemd-timesyncd strata-input strata-shell fstrim.timer; do ch systemctl enable $u >/dev/null 2>&1 || echo "нет службы $u"; done
ch systemctl --global enable pipewire.socket pipewire-pulse.socket wireplumber.service >/dev/null 2>&1
ch systemctl set-default graphical.target >/dev/null 2>&1
step "Ядро и initrd"
KV=$(ls "$R/usr/lib/modules" | sort -V | tail -1)
ch depmod "$KV"; ch update-initramfs -c -k "$KV" 2>&1 | grep -viE 'generating|possible missing firmware' || true
mkdir -p "$ISO"/{casper,.disk,EFI/boot,boot/grub/{x86_64-efi,i386-pc}}
cp "$R/boot/vmlinuz-$KV" "$ISO/casper/vmlinuz"; cp "$R/boot/initrd.img-$KV" "$ISO/casper/initrd"
: > "$R/etc/machine-id"
step "Сжатие ($COMP)"
du -sx --block-size=1 "$R" | cut -f1 > "$ISO/casper/filesystem.size"
case $COMP in xz) A="-comp xz -b 1M -Xbcj x86";; *) A="-comp $COMP -b 256K";; esac
printf '%s\n' 'boot/vmlinuz*' 'boot/initrd*' 'proc/*' 'sys/*' 'dev/*' 'tmp/*' 'run/*' 'var/cache/apt/*' 'var/lib/apt/lists/*' 'var/log/*' '... __pycache__' 'usr/lib/firmware/v4l*' 'usr/lib/firmware/dvb*' > "$W/exclude"
mksquashfs "$R" "$ISO/casper/filesystem.squashfs" -noappend -quiet -no-progress $A -wildcards -ef "$W/exclude"
step "Загрузчик и ISO"
echo "$NAME $VER" > "$ISO/.disk/info"
cat > "$ISO/boot/grub/grub.cfg" <<'X'
set timeout=5
set default=0
if loadfont /boot/grub/font.pf2; then set gfxmode=auto; insmod all_video; insmod gfxterm; terminal_output gfxterm; fi
set menu_color_normal=light-gray/black
set menu_color_highlight=white/blue
set args="boot=casper ignore_uuid noprompt quiet splash loglevel=3 vt.global_cursor_default=0"
menuentry "@OSNAME@" { linux /casper/vmlinuz $args ; initrd /casper/initrd }
menuentry "@OSNAME@ - safe graphics" { linux /casper/vmlinuz $args nomodeset strata.safe ; initrd /casper/initrd }
menuentry "@OSNAME@ - show boot log" { linux /casper/vmlinuz boot=casper ignore_uuid noprompt console=tty0 ; initrd /casper/initrd }
menuentry "Boot from internal disk" { exit 1 }
X
sed -i "s/@OSNAME@/$NAME/g" "$ISO/boot/grub/grub.cfg"
cp /usr/share/grub/unicode.pf2 "$ISO/boot/grub/font.pf2"
cp "$R/usr/lib/shim/shimx64.efi.signed.latest" "$ISO/EFI/boot/bootx64.efi"; cp "$R/usr/lib/shim/mmx64.efi" "$ISO/EFI/boot/"
cp "$R/usr/lib/grub/x86_64-efi-signed/gcdx64.efi.signed" "$ISO/EFI/boot/grubx64.efi"
for a in x86_64-efi i386-pc; do cp "$R/usr/lib/grub/$a"/*.{mod,lst} "$ISO/boot/grub/$a/"; done
truncate -s 8M "$W/efi.img"; mkfs.vfat -n STRATAEFI "$W/efi.img" >/dev/null; mmd -i "$W/efi.img" ::EFI ::EFI/boot; mcopy -i "$W/efi.img" "$ISO"/EFI/boot/* ::EFI/boot/
printf 'search --file --set=root /.disk/info\nset prefix=($root)/boot/grub\n' > "$W/early.cfg"
grub-mkimage -O i386-pc -d "$R/usr/lib/grub/i386-pc" -p /boot/grub -c "$W/early.cfg" -o "$W/core.img" biosdisk iso9660 part_msdos part_gpt fat search search_fs_file normal linux all_video gfxterm
cat "$R/usr/lib/grub/i386-pc/cdboot.img" "$W/core.img" > "$ISO/boot/grub/i386-pc/eltorito.img"
xorriso -as mkisofs -quiet -iso-level 3 -V STRATA_TV -J -joliet-long -r -b boot/grub/i386-pc/eltorito.img -c boot.catalog -no-emul-boot -boot-load-size 4 -boot-info-table --grub2-boot-info \
  --grub2-mbr "$R/usr/lib/grub/i386-pc/boot_hybrid.img" -append_partition 2 0xef "$W/efi.img" -appended_part_as_gpt -eltorito-alt-boot -e '--interval:appended_partition_2:all::' -no-emul-boot -partition_offset 16 -o "$W/out.iso" "$ISO"
mv -f "$W/out.iso" "$OUT"; (cd "$(dirname "$OUT")"; sha256sum "$(basename "$OUT")" > "$OUT.sha256"); ls -lh "$OUT"; du -sh "$ISO"/casper/*; echo "$W" > work/last
