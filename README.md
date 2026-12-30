<p align="center"><img src="docs/img/icon.png" width="96" alt=""></p>

<h1 align="center">Strata TV</h1>

<p align="center">ТВ-система для обычного компьютера на базе Ubuntu 24.04 LTS. Интерфейс для пульта, YouTube и сервисы Google, медиатека, IPTV.</p>

<p align="center">
  <a href="https://zyrvane.github.io/Strata-TV/">Сайт</a> ·
  <a href="https://github.com/zyrvane/Strata-TV/releases/latest">Скачать ISO</a> ·
  <a href="docs/USAGE.md">Руководство</a>
</p>

![Главный экран](docs/img/home.webp)

Компьютер загружается сразу в полноэкранный интерфейс для телевизора. Управлять можно пультом, клавиатурой или мышью. Систему можно запустить с флешки и поставить на SSD прямо из настроек.

## Возможности

**Интерфейс**
- Графитовый дизайн со стеклянными панелями. Живое размытие не используется, поэтому видеокарта почти не нагружается.
- В простое интерфейс занимает меньше 0,3 % одного ядра: часы обновляются раз в минуту, статус раз в 20 секунд.
- Главная, приложения по группам, медиатека, ТВ-каналы, настройки, экранная клавиатура (RU/EN) и заставка.
- Пульты с USB-приёмником и по Bluetooth. Кнопки можно переназначить, а для сайтов есть режим мыши с пульта.

**Сервисы Google**
- YouTube в ТВ-версии, вход кодом с телефона на youtube.com/activate.
- Gmail, Google Диск, Фото, Карты, Переводчик, Новости и YouTube Music в полноэкранных окнах. Вход в аккаунт Google общий для всех.
- Android (Waydroid) с Google Play ставится из настроек. После установки ID устройства нужно зарегистрировать на google.com/android/uncertified. Функция экспериментальная.

**Медиа**
- Видео и музыка с флешек и дисков подключаются сами, с превью. Плеер mpv с аппаратным декодированием VA-API помнит место остановки.
- IPTV-плейлисты M3U ссылкой или файлом.

**Система**
- Ядро Linux HWE, драйверы Intel, AMD и NVIDIA (nouveau), Wi-Fi, Bluetooth, PipeWire. Сжатая память zram.
- Безопасный режим графики включается сам, если драйвер видеокарты не подошёл.
- Загрузка в UEFI (с Secure Boot) и в старом BIOS. Установщик переносит Wi-Fi, вход в Google и плейлисты.

| | |
|---|---|
| ![Приложения](docs/img/apps.webp) | ![Настройки](docs/img/set.webp) |

## Установка
1. Скачайте `Strata-TV-3.0.iso` из [релизов](https://github.com/zyrvane/Strata-TV/releases/latest) и сверьте SHA-256.
2. Запишите ISO на флешку от 2 ГБ программой Rufus в режиме DD или balenaEtcher.
3. Загрузитесь с флешки (F12, F11, F8 или Esc при включении). Secure Boot выключать не нужно.
4. Настройки → «Установка» → выберите диск. Всё на этом диске будет стёрто.

Требования: 64-битный компьютер x86, от 4 ГБ ОЗУ, диск от 16 ГБ (для Android ещё около 4 ГБ).

## Сборка
На Ubuntu 24.04:
```
sudo apt install mmdebstrap squashfs-tools xorriso grub-pc-bin grub-efi-amd64-bin mtools
sudo ./build.sh                    # Strata-TV-3.0.iso
sudo NAME="Моё ТВ" ./build.sh      # своё название
sudo COMP=xz ./build.sh            # ISO меньше, загрузка медленнее
```
Первая сборка занимает 15–40 минут. Базовая система кэшируется в `work/base`.

## Структура
- `build.sh` — сборка системы и ISO
- `packages.txt` — пакеты системы
- `firmware-skip.txt` — прошивки, которые не попадают в образ
- `overlay/usr/share/strata/ui/` — интерфейс (HTML, CSS, JS)
- `overlay/usr/share/strata/apps.json` — список приложений
- `overlay/usr/lib/strata/` — оболочка, служба пульта, установщик

## Ограничения
- Netflix, Кинопоиск, IVI и другие сервисы с DRM (Widevine) не работают.
- Разрешение экрана выбирается автоматически.
- Проверено в виртуальной машине (UEFI, Secure Boot, BIOS, установка, видео). На реальном оборудовании проверяется.

## Технологии
Ubuntu 24.04 LTS, casper, cage (wlroots), GTK 4 и WebKitGTK 6, Python, mpv, PipeWire, NetworkManager, BlueZ, Waydroid, GRUB и shim. Шрифт Inter (SIL OFL).

## Лицензия
MIT. Пакеты Ubuntu распространяются по своим лицензиям.

**Автор:** zyrvane · **Сделано с помощью Claude AI**
