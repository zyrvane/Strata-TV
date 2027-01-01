"""Звуки интерфейса Strata TV. Синтезируются с нуля (numpy), без чужих сэмплов.
Мягкие «стеклянные» щелчки и маримба, как в телевизорах с One UI, но свои.
Запуск: python3 tools/sounds.py overlay/usr/share/strata/ui/snd
Автор: zyrvane · Сделано с помощью Claude AI"""
import sys, os, wave
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt

SR = 48000
rng = np.random.default_rng(7)


def t(sec):
    return np.arange(int(SR * sec)) / SR


def env(x, a, d):
    """Атака a секунд, затем экспоненциальный спад с постоянной d."""
    tt = np.arange(len(x)) / SR
    e = np.where(tt < a, tt / max(a, 1e-6), np.exp(-(tt - a) / d))
    return x * e


def sweep(f0, f1, sec, glide, n=None):
    tt = t(sec)
    f = f1 + (f0 - f1) * np.exp(-tt / glide)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def marimba(freq, sec=0.6, bright=1.0):
    tt = t(sec)
    x = np.sin(2 * np.pi * freq * tt) * np.exp(-tt / 0.22)
    x += 0.35 * bright * np.sin(2 * np.pi * freq * 3.93 * tt) * np.exp(-tt / 0.035)
    x += 0.12 * bright * np.sin(2 * np.pi * freq * 9.2 * tt) * np.exp(-tt / 0.012)
    return env(x, 0.002, 10)


def bell(freq, sec=1.2, d=0.45):
    tt = t(sec)
    x = np.zeros_like(tt)
    for r, g, k in ((1, 1, 1), (2.01, .45, .6), (2.76, .25, .45), (5.4, .12, .25), (8.9, .05, .12)):
        x += g * np.sin(2 * np.pi * freq * r * tt) * np.exp(-tt / (d * k))
    return env(x, 0.003, 10)


def place(total, parts):
    out = np.zeros(int(SR * total))
    for at, x in parts:
        i = int(SR * at)
        n = min(len(x), len(out) - i)
        out[i:i + n] += x[:n]
    return out


def reverb(x, sec=1.4, mix=.18, damp=4000):
    n = int(SR * sec)
    tt = np.arange(n) / SR
    outs = []
    for ch in range(2):
        ir = rng.standard_normal(n) * np.exp(-tt / (sec / 5.5))
        ir = sosfilt(butter(2, damp, 'low', fs=SR, output='sos'), ir)
        ir /= np.sqrt(np.sum(ir ** 2))
        wet = np.pad(fftconvolve(x, ir), (0, 1))[:len(x) + n]
        dry = np.concatenate([x, np.zeros(n)])
        outs.append(dry * (1 - mix) + wet * mix)
    y = np.stack(outs, 1)
    # обрезаем хвост, где уже тишина
    lvl = np.abs(y).max(1)
    last = np.nonzero(lvl > 10 ** (-70 / 20) * lvl.max())[0][-1]
    return y[:last + 1]


def hp(x, f=120):
    return sosfilt(butter(2, f, 'high', fs=SR, output='sos'), x, axis=0)


def save(path, x, peak_db):
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    x = hp(x)
    fade = min(len(x), int(SR * .004))
    x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    x = x / np.abs(x).max() * 10 ** (peak_db / 20)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype('<i2').tobytes())


def main(out):
    os.makedirs(out, exist_ok=True)
    N = lambda s: 440 * 2 ** ((s - 69) / 12)  # номер ноты MIDI в герцы

    # перемещение фокуса: короткая «капля» по стеклу
    x = env(sweep(2300, 1500, .07, .008), .0008, .011) + .25 * env(rng.standard_normal(int(SR * .07)), .0003, .0025)
    save(out + '/move.wav', reverb(x, .5, .12, 6000), -17)
    # край списка: глухой тук
    save(out + '/edge.wav', reverb(env(sweep(520, 380, .08, .01), .001, .018), .4, .1), -19)
    # выбор: капля вверх
    x = env(sweep(700, 1350, .14, .02), .001, .045) + .3 * env(sweep(1400, 2700, .14, .02), .001, .02)
    save(out + '/ok.wav', reverb(x, .7, .16), -13)
    # назад: капля вниз
    x = env(sweep(1250, 700, .12, .025), .001, .035)
    save(out + '/back.wav', reverb(x, .6, .14), -15)
    # открытие окна: лёгкий колокольчик
    x = place(.9, [(0, bell(N(91), .9, .22) * .6), (.045, bell(N(98), .8, .18) * .4)])
    save(out + '/open.wav', reverb(x, 1, .2), -18)
    # успех: маримба вверх
    x = place(1, [(0, marimba(N(84))), (.075, marimba(N(88))), (.15, marimba(N(91))), (.225, marimba(N(96), .8) * 1.1)])
    save(out + '/done.wav', reverb(x, 1.2, .2), -12)
    # ошибка: две ноты вниз
    x = place(.8, [(0, marimba(N(69), .6, .6)), (.12, marimba(N(65), .7, .6))])
    save(out + '/error.wav', reverb(x, .9, .18), -12)
    # уведомление
    x = place(1.2, [(0, bell(N(88), 1, .35)), (.12, bell(N(95), 1.1, .4) * .8)])
    save(out + '/notify.wav', reverb(x, 1.2, .22), -14)
    # громкость
    save(out + '/volume.wav', reverb(env(sweep(1900, 1700, .05, .01), .0008, .009), .3, .1), -18)

    # приветствие при включении: мягкий аккорд и колокольчики вверх
    tt = t(3.2)
    pad = np.zeros_like(tt)
    for i, m in enumerate((48, 55, 60, 64, 71, 74)):
        f = N(m)
        vib = 1 + .0015 * np.sin(2 * np.pi * (4.2 + i * .3) * tt)
        pad += (1 - i * .08) * (np.sin(2 * np.pi * f * np.cumsum(vib) / SR) + .25 * np.sin(4 * np.pi * f * np.cumsum(vib) / SR))
    a = np.clip(tt / .7, 0, 1) ** 2
    r = np.clip((3.2 - tt) / 1.6, 0, 1) ** 1.5
    pad = sosfilt(butter(2, 1800, 'low', fs=SR, output='sos'), pad * a * r) * .22
    arp = place(3.2, [(.35 + i * .13, bell(N(m), 2, .6) * g) for i, (m, g) in enumerate(((79, .5), (84, .6), (88, .65), (91, .7), (95, .6), (100, .45)))])
    save(out + '/boot.wav', reverb(pad + arp * .55, 2.2, .3, 5000), -9)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'snd')
