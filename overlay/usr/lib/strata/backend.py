"""Системные функции Strata TV: приложения, медиатека, сеть, звук, экран, установка."""
import hashlib, json, os, re, socket, subprocess, threading, time, urllib.request
from urllib.parse import urlparse

VERSION = '@OSVER@'
HOME = os.path.expanduser('~')
CONF, CACHE = HOME + '/.config/strata', HOME + '/.cache/strata'
VIDEO = ('.mp4', '.mkv', '.avi', '.mov', '.webm', '.m4v', '.ts', '.m2ts', '.mpg', '.mpeg', '.wmv', '.flv', '.3gp')
AUDIO = ('.mp3', '.flac', '.ogg', '.opus', '.m4a', '.wav', '.aac', '.wma')
ROOT = ['sudo', '-n', '/usr/lib/strata/strata-root']


def run(*cmd, timeout=30, check=False):
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env={**os.environ, 'LC_ALL': 'C.UTF-8'})
    if check and r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip() or 'ошибка %d' % r.returncode)
    return r.stdout


def split_nm(line):
    return [x.replace('\\:', ':').replace('\\\\', '\\') for x in re.split(r'(?<!\\):', line)]


class Backend:
    def __init__(self, emit):
        self.emit = emit
        self.lock = threading.Lock()
        os.makedirs(CONF, exist_ok=True)
        os.makedirs(CACHE + '/thumbs', exist_ok=True)
        self.conf = self._load('settings.json', {})
        self.job = None

    # ---------------------------------------------------------------- хранение
    def _load(self, name, default):
        try:
            with open(CONF + '/' + name) as f:
                return json.load(f)
        except (OSError, ValueError):
            return default

    def _save(self, name, data):
        with self.lock:
            tmp = CONF + '/' + name + '.tmp'
            with open(tmp, 'w') as f:
                json.dump(data, f, ensure_ascii=False, indent=1)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, CONF + '/' + name)

    def firstStart(self):
        """True один раз после включения: тогда звучит приветствие."""
        flag = os.path.join(os.environ.get('XDG_RUNTIME_DIR', '/tmp'), 'strata.started')
        if os.path.exists(flag):
            return False
        open(flag, 'w').close()
        return True

    def settings(self):
        return self.conf

    def set(self, key, value):
        self.conf[key] = value
        self._save('settings.json', self.conf)
        return self.conf

    def info(self):
        return {'version': VERSION, 'live': os.path.isdir('/cdrom/casper'), 'gapps': self._gapps(), 'safe': os.environ.get('STRATA_SAFE') == '1',
                'android': os.path.exists('/var/lib/waydroid/waydroid.cfg')}

    def status(self):
        """Дёшево: читаем /sys, внешние программы не запускаем. Время отдаём как поправку, часы считает интерфейс."""
        net = 'off'
        for n in os.listdir('/sys/class/net'):
            d = '/sys/class/net/' + n
            if n == 'lo' or not os.path.exists(d + '/device'):
                continue
            try:
                up = open(d + '/operstate').read().strip() == 'up'
            except OSError:
                continue
            if up and os.path.isdir(d + '/wireless'):
                net = 'wifi' if net == 'off' else net
            elif up:
                net = 'lan'
        t = time.localtime()
        zone = os.path.realpath('/etc/localtime').partition('zoneinfo/')[2]
        return {'net': net, 'epoch': time.time(), 'tzoff': t.tm_gmtoff, 'zone': zone}

    # ---------------------------------------------------------------- приложения
    def apps(self):
        with open('/usr/share/strata/apps.json') as f:
            apps = json.load(f)
        if os.path.exists('/usr/bin/waydroid') and os.path.exists('/var/lib/waydroid/waydroid.cfg'):
            apps.append({'id': 'android', 'name': 'Android', 'kind': 'android', 'icon': 'android', 'group': 'android',
                         'badge': 'Google Play' if self._gapps() else ''})
        return apps + self._load('sites.json', [])

    @staticmethod
    def _gapps():
        try:
            return 'GAPPS' in open('/var/lib/waydroid/waydroid.cfg').read()
        except OSError:
            return False

    def addSite(self, name, url):
        url = url.strip()
        if '://' not in url:
            url = 'https://' + url
        if not urlparse(url).hostname or urlparse(url).scheme not in ('http', 'https'):
            raise RuntimeError('Неверный адрес сайта')
        sites = self._load('sites.json', [])
        sites.append({'id': 'u%d' % time.time(), 'name': name.strip() or urlparse(url).hostname, 'url': url, 'kind': 'web', 'user': True,
                      'icon': 'web', 'group': 'user'})
        self._save('sites.json', sites)
        return True

    def delSite(self, sid):
        self._save('sites.json', [s for s in self._load('sites.json', []) if s['id'] != sid])
        return True

    def android(self):
        self.android_on = True
        subprocess.Popen(['/usr/lib/strata/android'], start_new_session=True)
        return True

    android_on = False

    def androidStop(self):
        """«Домой» на пульте: Android закрывается, память освобождается."""
        if self.android_on:
            self.android_on = False
            subprocess.Popen(['waydroid', 'session', 'stop'], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True

    def androidId(self):
        out = self._root('android-id').strip()
        if not out.isdigit():
            raise RuntimeError('Номер устройства пока не готов. Запустите Android, подождите 1–2 минуты и повторите.')
        return out

    # ---------------------------------------------------------------- медиатека
    def media(self):
        hist = {h['path']: h for h in self._load('history.json', [])}
        out = {'video': [], 'audio': [], 'm3u': []}
        for base in (HOME, '/media'):
            for d, dirs, files in os.walk(base):
                dirs[:] = [x for x in dirs if not x.startswith(('.', '$')) and x not in ('System Volume Information', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', 'AppData', 'node_modules')]
                if d.count('/') - base.count('/') > 8:
                    dirs[:] = []
                for f in files:
                    low, p = f.lower(), os.path.join(d, f)
                    if f.startswith('.'):
                        continue
                    if low.endswith(('.m3u', '.m3u8')):
                        out['m3u'].append({'path': p, 'title': f})
                    kind = 'video' if low.endswith(VIDEO) else 'audio' if low.endswith(AUDIO) else None
                    if kind and len(out[kind]) < 600:
                        try:
                            mt = os.path.getmtime(p)
                        except OSError:
                            continue
                        it = {'path': p, 'title': os.path.splitext(f)[0], 'sub': os.path.basename(d), 'mtime': mt}
                        if kind == 'audio':
                            it['audio'] = True
                        else:
                            h = hist.get(p)
                            if h:
                                it.update(pos=h['pos'], dur=h['dur'])
                            t = self._thumb_path(p)
                            if os.path.exists(t):
                                it['thumb'] = 'file://' + t
                        out[kind].append(it)
        for k in out:
            out[k].sort(key=lambda x: (x.get('sub', ''), x['title'].lower()))
        out['recent'] = sorted(out['video'], key=lambda x: -x['mtime'])[:8]
        threading.Thread(target=self._thumbs, args=([v for v in out['video'] if 'thumb' not in v][:200],), daemon=True).start()
        return out

    def _thumb_path(self, p):
        try:
            key = '%s%d' % (p, os.path.getsize(p))
        except OSError:
            key = p
        return CACHE + '/thumbs/' + hashlib.md5(key.encode('utf8', 'replace')).hexdigest() + '.jpg'

    def _thumbs(self, items):
        with self._thumb_lock:
            for it in items:
                t = self._thumb_path(it['path'])
                if os.path.exists(t):
                    continue
                try:
                    d = float(run('nice', '-n', '19', 'ionice', '-c3', 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', it['path'], timeout=20).strip() or 0)
                    run('nice', '-n', '19', 'ionice', '-c3', 'ffmpeg', '-threads', '1', '-v', 'error', '-y', '-ss', str(d * .15), '-i', it['path'], '-frames:v', '1', '-vf', 'scale=480:-2', t, timeout=40)
                    if os.path.exists(t):
                        self.emit('thumb', {'path': it['path'], 'thumb': 'file://' + t, 'dur': d})
                except (ValueError, subprocess.SubprocessError):
                    pass

    _thumb_lock = threading.Lock()

    def history(self):
        return [h for h in self._load('history.json', []) if os.path.exists(h['path'])][:4]

    def saveProgress(self, item, pos, dur):
        h = [x for x in self._load('history.json', []) if x['path'] != item['path']]
        if pos > 10 and pos < dur * .95:
            t = self._thumb_path(item['path'])
            h.insert(0, {'path': item['path'], 'title': item['title'], 'pos': pos, 'dur': dur, 'thumb': 'file://' + t if os.path.exists(t) else None})
        self._save('history.json', h[:20])

    # ---------------------------------------------------------------- IPTV
    def iptv(self):
        src = self.conf.get('iptv')
        if not src:
            return None
        if src.startswith('http'):
            req = urllib.request.Request(src, headers={'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20'})
            with urllib.request.urlopen(req, timeout=20) as r:
                text = r.read(30_000_000).decode('utf8', 'replace')
        else:
            with open(src, encoding='utf8', errors='replace') as f:
                text = f.read()
        out, name, group = [], None, ''
        for line in text.splitlines():
            line = line.strip()
            if line.startswith('#EXTINF'):
                name = line.rpartition(',')[2].strip()
                g = re.search(r'group-title="([^"]*)"', line)
                group = g.group(1) if g else ''
            elif line and not line.startswith('#'):
                out.append({'title': name or line, 'sub': group, 'path': line, 'live': True})
                name, group = None, ''
        if not out:
            raise RuntimeError('В плейлисте нет каналов')
        return out[:3000]

    # ---------------------------------------------------------------- сеть
    def wifi(self, rescan=True):
        out, seen = [], set()
        if rescan:
            run('nmcli', 'device', 'wifi', 'rescan')
            time.sleep(3)
        saved = {split_nm(l)[0] for l in run('nmcli', '-t', '-f', 'NAME,TYPE', 'connection').splitlines() if 'wireless' in l}
        for l in run('nmcli', '-t', '-f', 'IN-USE,SIGNAL,SECURITY,SSID,MODE', 'device', 'wifi', 'list', '--rescan', 'no').splitlines():
            use, sig, sec, ssid, mode = (split_nm(l) + ['', '', '', '', ''])[:5]
            if int(sig or 0) == 0 and use == '*':
                continue  # это наша собственная точка доступа
            if ssid and ssid not in seen:
                seen.add(ssid)
                out.append({'ssid': ssid, 'signal': int(sig or 0), 'sec': sec, 'on': use == '*', 'saved': ssid in saved})
        out.sort(key=lambda x: (not x['on'], -x['signal']))
        has = any(l.startswith('wifi:') for l in run('nmcli', '-t', '-f', 'TYPE,STATE', 'device').splitlines())
        return {'has': has, 'list': out, 'ip': self._ip()}

    def _ip(self):
        m = re.findall(r'inet (\d+\.\d+\.\d+\.\d+).* (\S+)$', run('ip', '-4', 'addr', 'show', 'scope', 'global'), re.M)
        return ', '.join(a for a, _ in m)

    def wifiConnect(self, ssid, password=None, hidden=False):
        if password is None:
            r = subprocess.run(['nmcli', '--wait', '45', 'connection', 'up', 'id', ssid], capture_output=True, text=True, timeout=60)
            if r.returncode:
                raise RuntimeError(self._nm_error(r, ssid))
            return True
        run('nmcli', 'connection', 'delete', 'id', ssid)
        dev = self._wifi_dev(ssid)
        cmd = ['nmcli', '--wait', '45', 'device', 'wifi', 'connect', ssid] + (['password', password] if password else []) + (['hidden', 'yes'] if hidden else []) + (['ifname', dev] if dev else [])
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if r.returncode and 'key-mgmt' in r.stderr:
            # Известная ошибка nmcli с сетями WPA2/WPA3: создаём подключение явно.
            run('nmcli', 'connection', 'delete', 'id', ssid)
            sec = next((n['sec'] for n in self.wifi(False)['list'] if n['ssid'] == ssid), '')
            km = 'sae' if 'WPA3' in sec and 'WPA2' not in sec else 'wpa-psk'
            add = ['nmcli', 'connection', 'add', 'type', 'wifi', 'con-name', ssid, 'ssid', ssid, 'wifi.hidden', 'yes' if hidden else 'no', 'ifname', dev or '*']
            if password:
                add += ['wifi-sec.key-mgmt', km, 'wifi-sec.psk', password]
            r = subprocess.run(add, capture_output=True, text=True, timeout=20)
            if not r.returncode:
                r = subprocess.run(['nmcli', '--wait', '45', 'connection', 'up', 'id', ssid], capture_output=True, text=True, timeout=60)
        if r.returncode:
            run('nmcli', 'connection', 'delete', 'id', ssid)
            e = (r.stderr or r.stdout)
            # при неверном пароле NetworkManager иногда пишет «сеть не найдена», хотя она видна
            if password and 'could not be found' in e and any(n['ssid'] == ssid and n['signal'] > 0 for n in self.wifi(False)['list']):
                raise RuntimeError('Неверный пароль')
            raise RuntimeError(self._nm_error(r, ssid))
        return True

    @staticmethod
    def _wifi_dev(ssid):
        """Адаптер, который видит эту сеть (если адаптеров несколько или один из них раздаёт точку доступа)."""
        ap = set()
        for l in run('nmcli', '-t', '-f', 'UUID,TYPE,DEVICE', 'connection', 'show', '--active').splitlines():
            u, t, d = (split_nm(l) + ['', '', ''])[:3]
            if 'wireless' in t and run('nmcli', '-g', '802-11-wireless.mode', 'connection', 'show', u).strip() == 'ap':
                ap.add(d)
        for l in run('nmcli', '-t', '-f', 'SSID,DEVICE', 'device', 'wifi', 'list', '--rescan', 'no').splitlines():
            p = split_nm(l)
            if len(p) == 2 and p[0] == ssid and p[1] not in ap:
                return p[1]
        devs = [split_nm(l) for l in run('nmcli', '-t', '-f', 'DEVICE,TYPE,STATE', 'device').splitlines()]
        return next((d[0] for d in devs if len(d) == 3 and d[1] == 'wifi' and d[2] != 'unavailable'), None)

    @staticmethod
    def _nm_error(r, ssid):
        e = (r.stderr or r.stdout).strip()
        if 'ecrets were required' in e or 'property is invalid' in e or 'psk: invalid' in e:
            return 'Неверный пароль'
        if 'Not authorized' in e or 'not authorized' in e:
            return 'Нет прав на изменение сети. Перезагрузите приставку.'
        if 'No network with SSID' in e:
            return 'Сеть «%s» не найдена. Подойдите ближе к роутеру.' % ssid
        e = e.splitlines()[-1] if e else ''
        e = re.sub(r'^Error: ', '', e)
        return 'Не удалось подключиться к «%s»%s' % (ssid, (': ' + e) if e else '')

    def wifiForget(self, ssid):
        run('nmcli', 'connection', 'delete', 'id', ssid)
        return True

    # ---------------------------------------------------------------- Bluetooth
    def bt(self):
        if not os.path.isdir('/sys/class/bluetooth') or not os.listdir('/sys/class/bluetooth'):
            return None
        run('rfkill', 'unblock', 'bluetooth')
        run('bluetoothctl', 'power', 'on')
        run('bluetoothctl', '--timeout', '8', 'scan', 'on', timeout=15)
        known = {l.split()[1] for l in run('bluetoothctl', 'devices', 'Paired').splitlines() if l.startswith('Device')}
        conn = {l.split()[1] for l in run('bluetoothctl', 'devices', 'Connected').splitlines() if l.startswith('Device')}
        out = []
        for l in run('bluetoothctl', 'devices').splitlines():
            p = l.split(' ', 2)
            if len(p) == 3 and p[0] == 'Device' and (p[1] in known or p[2].replace('-', ':') != p[1]):
                out.append({'mac': p[1], 'name': p[2], 'paired': p[1] in known, 'on': p[1] in conn})
        return sorted(out, key=lambda x: (not x['on'], not x['paired'], x['name']))

    def btConnect(self, mac, paired):
        if not paired:
            run('bluetoothctl', '--agent', 'NoInputNoOutput', '--timeout', '20', 'pair', mac, timeout=30)
            run('bluetoothctl', 'trust', mac)
        if 'successful' not in run('bluetoothctl', '--timeout', '15', 'connect', mac, timeout=25):
            raise RuntimeError('Не удалось подключить. Включите на устройстве режим сопряжения и повторите.')
        return True

    def btRemove(self, mac):
        run('bluetoothctl', 'remove', mac)
        return True

    # ---------------------------------------------------------------- звук
    def audio(self):
        data = json.loads(run('pw-dump') or '[]')
        default = None
        for o in data:
            if o.get('type', '').endswith('Metadata') and o.get('props', {}).get('metadata.name') == 'default':
                for m in o.get('metadata', []):
                    if m['key'] == 'default.audio.sink':
                        default = m['value'].get('name')
        sinks = []
        for o in data:
            p = o.get('info', {}).get('props', {}) if o.get('type', '').endswith(':Node') else {}
            if p.get('media.class') == 'Audio/Sink':
                sinks.append({'id': o['id'], 'name': p.get('node.description') or p.get('node.name'), 'on': p.get('node.name') == default})
        return {'sinks': sinks, **self.volume(0, False)}

    def setSink(self, sid):
        run('wpctl', 'set-default', str(sid), check=True)
        return True

    def volume(self, delta, mute=False):
        sink = '@DEFAULT_AUDIO_SINK@'
        if mute:
            run('wpctl', 'set-mute', sink, 'toggle')
        elif delta:
            run('wpctl', 'set-mute', sink, '0')
            run('wpctl', 'set-volume', '-l', '1.0', sink, '%d%%%s' % (abs(delta), '+' if delta > 0 else '-'))
        out = run('wpctl', 'get-volume', sink)
        m = re.search(r'([\d.]+)', out)
        return {'vol': round(float(m.group(1)) * 100) if m else 0, 'mute': 'MUTED' in out}

    def testSound(self):
        run('speaker-test', '-D', 'pipewire', '-c', '2', '-t', 'sine', '-f', '440', '-l', '1', timeout=12)
        return True

    # ---------------------------------------------------------------- экран
    def display(self):
        out = []
        for o in json.loads(run('wlr-randr', '--json') or '[]'):
            modes = {}
            for m in o.get('modes', []):
                key = '%dx%d@%.3f' % (m['width'], m['height'], m['refresh'])
                modes[key] = {'mode': key, 'w': m['width'], 'h': m['height'], 'hz': round(m['refresh'], 2), 'on': m.get('current', False)}
            out.append({'name': o['name'], 'title': ' '.join(filter(None, [o.get('make'), o.get('model')])), 'on': o.get('enabled', True),
                        'modes': sorted(modes.values(), key=lambda m: (-m['w'], -m['h'], -m['hz']))[:40]})
        return out

    def setMode(self, output, mode, save=True):
        run('wlr-randr', '--output', output, '--mode', mode + 'Hz', check=True)
        if save:
            self.set('mode', {'output': output, 'mode': mode})
        return True

    # ---------------------------------------------------------------- время
    def zones(self):
        cur = os.path.realpath('/etc/localtime').partition('zoneinfo/')[2]
        with open('/usr/share/zoneinfo/tzdata.zi') as f:
            names = sorted({l.split()[2 if l[0] == 'L' else 1] for l in f if l[:2] in ('Z ', 'L ')})
        names = [n for n in names if n.split('/')[0] in ('Asia', 'Europe', 'America', 'Africa', 'Australia', 'Pacific', 'Atlantic') and '/' in n]
        return {'cur': cur, 'list': names}

    def setZone(self, z):
        self._root('timezone', z)
        time.tzset()
        return True

    # ---------------------------------------------------------------- привилегированные действия
    def _root(self, *args):
        return run(*ROOT, *args, check=True, timeout=60)

    def power(self, kind):
        return self._root('power', kind)

    def disks(self):
        return json.loads(self._root('disks'))

    def _job(self, event, *args):
        if self.job and self.job.poll() is None:
            raise RuntimeError('Операция уже выполняется')
        self.job = p = subprocess.Popen(ROOT + list(args), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

        def pump():
            last = ''
            for line in p.stdout:
                if line.startswith('@'):
                    pc, _, text = line[1:].strip().partition(' ')
                    self.emit(event, {'pc': int(pc), 'text': text})
                elif line.strip():
                    last = line.strip()
                    print(event, last, flush=True)
            self.emit(event, {'done': True, 'ok': p.wait() == 0, 'text': last})
        threading.Thread(target=pump, daemon=True).start()
        return True

    def install(self, disk):
        return self._job('install', 'install', disk)

    def update(self):
        return self._job('update', 'update')

    def androidInstall(self):
        return self._job('androidjob', 'android')

    # ---------------------------------------------------------------- пульт
    def _input(self, msg):
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
            s.sendto(msg.encode(), '/run/strata-input.sock')
            return True
        except OSError:
            return False

    def mouse(self, on):
        return self._input('mouse ' + ('1' if on else '0'))

    def learn(self, on):
        return self._input('learn ' + ('1' if on else '0'))

    def mapKey(self, code, func):
        return self._input('map %d %s' % (int(code), func))

    def resetKeys(self):
        return self._input('reset')

    # ---------------------------------------------------------------- сведения
    def about(self):
        mem = {l.split(':')[0]: int(l.split()[1]) for l in open('/proc/meminfo') if ':' in l and l.split()[1].isdigit()}
        cpu = next((l.split(':')[1].strip() for l in open('/proc/cpuinfo') if l.startswith('model name')), '?')
        gpu = [l.split(': ', 1)[1] for l in run('lspci').splitlines() if re.search('VGA|3D|Display', l)]
        st = os.statvfs('/')
        va = run('vainfo', timeout=15)
        dec = [n for n, k in (('H.264', 'H264Main'), ('HEVC', 'HEVCMain '), ('HEVC 10 бит', 'HEVCMain10'), ('VP9', 'VP9Profile0'), ('AV1', 'AV1Profile0')) if re.search(k + r'.*VLD', va)]
        gb = lambda b: ('%.1f ГБ' % (b / 2**30)).replace('.', ',')
        return ['@OSNAME@ %s · Linux %s' % (VERSION, os.uname().release), 'Процессор: ' + cpu, 'Графика: ' + (', '.join(gpu) or 'не определена'),
                'Аппаратное видео: ' + (', '.join(dec) or 'нет, видео обрабатывает процессор'),
                'ОЗУ: свободно %s из %s' % (gb(mem['MemAvailable'] * 1024), gb(mem['MemTotal'] * 1024)),
                'Диск: свободно %s из %s' % (gb(st.f_bavail * st.f_frsize), gb(st.f_blocks * st.f_frsize)), 'IP-адрес: ' + (self._ip() or 'нет сети'),
                '', 'Автор: zyrvane', 'Сделано с помощью Claude AI']
