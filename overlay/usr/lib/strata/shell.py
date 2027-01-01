#!/usr/bin/python3
"""@OSNAME@ — оболочка: окно, веб-приложения, плеер и мост между интерфейсом и системой."""
import json, os, socket, subprocess, sys, threading, time, traceback
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import gi
gi.require_version('Gdk', '4.0')
gi.require_version('Gtk', '4.0')
gi.require_version('WebKit', '6.0')
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import backend

UI = os.environ.get('STRATA_UI', '/usr/share/strata/ui/index.html')
RUN = os.environ.get('XDG_RUNTIME_DIR', '/tmp')
TV_UA = ('Mozilla/5.0 (X11; Linux x86_64) Cobalt/27.lts.3.1040976-gold (unlike Gecko) v8/13.8.258.54-jit gles '
         'Starboard/18, StrataTV_DESKTOP_x8664_2026/%s (StrataTV, Linux) tv.strata.os/%s' % (backend.VERSION, backend.VERSION))

KEYS = {'Up': 'up', 'Down': 'down', 'Left': 'left', 'Right': 'right', 'KP_Up': 'up', 'KP_Down': 'down', 'KP_Left': 'left',
        'KP_Right': 'right', 'Return': 'ok', 'KP_Enter': 'ok', 'ISO_Enter': 'ok', 'Select': 'ok', 'Escape': 'back', 'XF86Back': 'back',
        'F10': 'menu', 'Menu': 'menu', 'XF86MenuKB': 'menu', 'XF86ContextMenu': 'menu', 'XF86HomePage': 'home', 'Super_L': 'home',
        'XF86AudioRaiseVolume': 'volup', 'XF86AudioLowerVolume': 'voldown', 'XF86AudioMute': 'mute', 'BackSpace': 'backspace',
        'XF86AudioPlay': 'play', 'XF86PowerOff': 'power'}
SYSTEM = ('home', 'volup', 'voldown', 'mute', 'power')


def rgba(text):
    c = Gdk.RGBA()
    c.parse(text)
    return c


class Shell(Gtk.Application):
    def __init__(self):
        super().__init__(application_id='tv.strata.shell', flags=Gio.ApplicationFlags.NON_UNIQUE)
        self.pool = ThreadPoolExecutor(12)
        self.app_view = None       # открытое веб-приложение
        self.app_info = None
        self.app_fullscreen = False
        self.overlay_mode = False  # меню оболочки показано поверх веб-приложения
        self.player = None
        self.b = backend.Backend(self.emit_ui)

    # ---------------------------------------------------------------- окно
    def do_activate(self):
        self.win = Gtk.Window(application=self, title='@OSNAME@')
        css = Gtk.CssProvider()
        css.load_from_data(b'window{background:#020611;}', -1)
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, 800)
        self.stack = Gtk.Overlay()
        self.base = Gtk.Box()
        self.stack.set_child(self.base)
        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler('strata', None)
        ucm.connect('script-message-received::strata', self.on_message)
        st = WebKit.Settings(allow_file_access_from_file_urls=True, enable_developer_extras=False, media_playback_requires_user_gesture=False, enable_webaudio=True,
                             enable_write_console_messages_to_stdout=True, enable_page_cache=False)
        self.tune(st)
        self.ui = WebKit.WebView(user_content_manager=ucm, settings=st)
        self.ui.set_background_color(rgba('rgba(0,0,0,0)'))
        self.ui.connect('web-process-terminated', lambda *a: self.ui.reload())
        self.ui.connect('context-menu', lambda *a: True)
        self.stack.add_overlay(self.ui)
        self.win.set_child(self.stack)
        keys = Gtk.EventControllerKey(propagation_phase=Gtk.PropagationPhase.CAPTURE)
        keys.connect('key-pressed', self.on_key, 1)
        keys.connect('key-released', self.on_key, 0)
        self.win.add_controller(keys)
        self.win.fullscreen()
        self.win.present()
        self.ui.load_uri('file://' + UI)
        threading.Thread(target=self.control_socket, daemon=True).start()
        GLib.timeout_add_seconds(20, self.tick)

    @staticmethod
    def tune(st):
        if os.environ.get('STRATA_SAFE') == '1':
            st.set_hardware_acceleration_policy(WebKit.HardwareAccelerationPolicy.NEVER)

    def tick(self):
        self.pool.submit(lambda: self.emit_ui('status', self.b.status()))
        return True

    # ---------------------------------------------------------------- мост JS <-> Python
    def emit_ui(self, event, data):
        js = 'window.strata&&strata.event(%s,%s)' % (json.dumps(event), json.dumps(data))
        GLib.idle_add(self.run_js, js)

    def run_js(self, js):
        self.ui.evaluate_javascript(js, -1, None, None, None, None)
        return False

    def on_message(self, _ucm, value):
        msg = json.loads(value.to_string())
        name, args, mid = msg['m'], msg.get('a', []), msg['id']
        own = getattr(self, 'ui_' + name, None)
        if own:
            self.reply(mid, own(*args), None)
            return
        self.pool.submit(self.call, mid, name, args)

    def call(self, mid, name, args):
        try:
            if name.startswith('_'):
                raise AttributeError(name)
            self.reply(mid, getattr(self.b, name)(*args), None)
        except Exception as e:
            traceback.print_exc()
            self.reply(mid, None, str(e) or type(e).__name__)

    def reply(self, mid, data, err):
        GLib.idle_add(self.run_js, 'strata.reply(%d,%s,%s)' % (mid, json.dumps(data), json.dumps(err)))

    # ---------------------------------------------------------------- кнопки
    def on_key(self, _c, keyval, _code, state, down):
        name = KEYS.get(Gdk.keyval_name(keyval) or '')
        return self.key(name, keyval, down, state)

    def key(self, name, keyval, down, state=0):
        if name in SYSTEM:
            if down:
                self.system_key(name)
            return True
        if self.app_view and not self.overlay_mode:
            if name == 'menu':
                if down:
                    self.show_overlay()
                return True
            if name == 'back' and not self.app_info.get('tv'):
                if down:
                    self.app_back()
                return True
            return False
        if name:
            self.run_js('strata.key(%s,%d)' % (json.dumps(name), down))
        elif down and keyval and not state & Gdk.ModifierType.CONTROL_MASK:
            ch = Gdk.keyval_to_unicode(keyval)
            if ch >= 32:
                self.run_js('strata.char(%s)' % json.dumps(chr(ch)))
        return True

    def system_key(self, name):
        if name == 'home':
            self.b.androidStop()
            self.ui_closeApp()
            self.stop_player()
            self.run_js('strata.home()')
        elif name == 'power':
            self.stop_player()
            if self.app_view:
                self.show_overlay(False)
            self.run_js('strata.powerMenu()')
        else:
            def work():
                v = self.b.volume({'volup': 5, 'voldown': -5}.get(name, 0), name == 'mute')
                self.emit_ui('volume', v)
                self.mpv('show-text', 'Без звука' if v['mute'] else 'Громкость %d%%' % v['vol'])
            self.pool.submit(work)

    def control_socket(self):
        """Команды от службы пульта (strata-input) и от тестов: по строке на команду."""
        path = os.path.join(RUN, 'strata.sock')
        if os.path.exists(path):
            os.unlink(path)
        s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        s.bind(path)
        while True:
            try:
                cmd, _, arg = s.recv(4096).decode().partition(' ')
                if cmd == 'key':
                    GLib.idle_add(lambda n=arg: (self.key(n, 0, 1), self.key(n, 0, 0), False)[2])
                elif cmd == 'remote':
                    self.emit_ui('remote', json.loads(arg))
                elif cmd == 'js':
                    GLib.idle_add(self.run_js, arg)
            except Exception:
                traceback.print_exc()

    # ---------------------------------------------------------------- веб-приложения
    def ui_openWeb(self, info):
        self.close_view()
        st = WebKit.Settings(enable_media_stream=False, enable_smooth_scrolling=True, enable_mediasource=True, enable_encrypted_media=True,
                             media_playback_requires_user_gesture=False, javascript_can_open_windows_automatically=True)
        self.tune(st)
        if info.get('tv'):
            st.set_user_agent(TV_UA)
        v = WebKit.WebView(network_session=self.web_session(), settings=st)
        v.set_background_color(rgba('#020611'))
        v.connect('close', lambda *a: self.ui_closeApp())
        v.connect('create', self.on_create)
        v.connect('enter-fullscreen', self.on_fullscreen, True)
        v.connect('leave-fullscreen', self.on_fullscreen, False)
        v.connect('load-failed', self.on_load_failed)
        v.connect('permission-request', lambda _v, r: (r.deny(), True)[1])
        v.connect('notify::estimated-load-progress', lambda o, _p: self.run_js('strata.loading(%f)' % o.get_estimated_load_progress()))
        v.connect('web-process-terminated', lambda *a: self.fail('Приложение «%s» закрылось из-за ошибки' % info['name']))
        self.app_view, self.app_info, self.app_fullscreen = v, info, False
        self.base.append(v)
        v.set_hexpand(True)
        v.set_vexpand(True)
        v.load_uri(info['url'])
        self.hide_overlay()
        return True

    def on_create(self, view, action):
        view.load_request(action.get_request())  # новые окна открываем в том же экране
        return None

    def on_fullscreen(self, _v, on):
        self.app_fullscreen = on
        return False

    def on_load_failed(self, _v, _ev, uri, err):
        if err.matches(WebKit.NetworkError.quark(), WebKit.NetworkError.CANCELLED) or err.code in (102, 204):
            return False
        self.fail('Не удалось открыть страницу. Проверьте подключение к интернету.\n' + err.message)
        return True

    def fail(self, text):
        self.ui_closeApp()
        self.run_js('strata.alert(%s)' % json.dumps(text))

    def app_back(self):
        if self.app_fullscreen:
            self.app_view.evaluate_javascript('document.exitFullscreen&&document.exitFullscreen()', -1, None, None, None, None)
        elif self.app_view.can_go_back():
            self.app_view.go_back()
        else:
            self.ui_closeApp()

    def show_overlay(self, menu=True):
        self.overlay_mode = True
        self.ui.set_visible(True)
        self.ui.grab_focus()
        self.b.mouse(False)
        if menu:
            self.run_js('strata.webMenu(%s)' % json.dumps(self.app_info['name']))

    def hide_overlay(self):
        self.overlay_mode = False
        self.ui.set_visible(False)
        self.app_view.grab_focus()

    def close_view(self):
        self.b.mouse(False)
        v, self.app_view = self.app_view, None
        if v:
            self.base.remove(v)
            v.terminate_web_process()

    def ui_closeApp(self):
        if self.app_view:
            self.close_view()
            self.overlay_mode = False
            self.ui.set_visible(True)
            self.ui.grab_focus()
            self.run_js('strata.appClosed()')
        return True

    def web_session(self):
        if not getattr(self, 'session', None):
            home = os.path.expanduser('~')
            self.session = WebKit.NetworkSession.new(home + '/.local/share/strata/web', home + '/.cache/strata/web')
            self.session.get_cookie_manager().set_persistent_storage(home + '/.local/share/strata/cookies.db', WebKit.CookiePersistentStorage.SQLITE)
        return self.session

    def ui_webLogout(self):
        self.web_session().get_website_data_manager().clear(WebKit.WebsiteDataTypes.ALL, 0, None, None, None)
        return True

    def ui_webDo(self, what, arg=None):
        """Действия меню поверх веб-приложения."""
        if not self.app_view:
            return False
        v = self.app_view
        if what == 'mouse':
            self.hide_overlay()
            self.b.mouse(True)
        elif what == 'text':
            self.hide_overlay()
            js = ('(function(t){var e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;'
                  'if(!e||!(e.isContentEditable||/^(INPUT|TEXTAREA)$/.test(e.tagName))){e=document.querySelector("input[type=search],input[type=text],input:not([type]),textarea");e&&e.focus()}'
                  'if(e)document.execCommand("insertText",false,t)})(%s)' % json.dumps(arg))
            v.evaluate_javascript(js, -1, None, None, None, None)
        else:
            if what == 'reload':
                v.reload()
            elif what == 'back' and v.can_go_back():
                v.go_back()
            elif what == 'zoom':
                v.set_zoom_level(1.0 if v.get_zoom_level() > 1.6 else v.get_zoom_level() + 0.25)
            self.hide_overlay()
        return True

    # ---------------------------------------------------------------- видео и музыка
    def ui_play(self, item):
        self.stop_player()
        threading.Thread(target=self.play_thread, args=(item,), daemon=True).start()
        return True

    @staticmethod
    def real_gpu():
        """Настоящая видеокарта (Intel, AMD, NVIDIA), а не виртуальная или «экран без драйвера»."""
        import glob
        for d in glob.glob('/sys/class/drm/renderD*/device/driver'):
            if os.path.basename(os.path.realpath(d)) in ('i915', 'xe', 'amdgpu', 'radeon', 'nouveau'):
                return True
        return False

    def play_thread(self, item):
        safe = os.environ.get('STRATA_SAFE') == '1' or not self.real_gpu()
        pos, dur, code, tail = self.run_player(item, safe)
        if code and not safe and time.time() - self.started < 8:
            print('mpv: аппаратный вывод не сработал, повтор в простом режиме', flush=True)
            pos, dur, code, tail = self.run_player(item, True)
        if not item.get('audio') and not item.get('live') and dur:
            self.b.saveProgress(item, pos, dur)
        if code:
            print('mpv exit %d:' % code, ''.join(tail[-8:]), flush=True)
        if code == 2 or (code and code < 0):
            self.emit_ui('alert', 'Не удалось воспроизвести «%s».\nФайл или ссылка не открывается.' % item.get('title', ''))
        self.emit_ui('played', {})

    def run_player(self, item, safe):
        sock = os.path.join(RUN, 'mpv.sock')
        cmd = ['mpv', '--config-dir=/usr/share/strata/mpv', '--input-ipc-server=' + sock, '--fullscreen', '--start=%d' % int(item.get('pos') or 0)]
        cmd += ['--vo=wlshm', '--vd-lavc-fast', '--vd-lavc-threads=0'] if safe else ['--vo=gpu', '--gpu-context=wayland', '--hwdec=auto-safe', '--profile=fast']
        if item.get('audio'):
            cmd += ['--force-window=yes', '--keep-open=no']
        files = item.get('list') or [item['path']]
        if not item.get('list'):
            cmd.append('--force-media-title=' + item.get('title', ''))
        self.started = time.time()
        p = self.player = subprocess.Popen(cmd + ['--'] + files, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        tail, pos, dur = [], 0, 0
        threading.Thread(target=lambda: [tail.append(x) for x in p.stderr], daemon=True).start()
        while p.poll() is None:
            time.sleep(1)
            t, d = self.mpv('get_property', 'time-pos'), self.mpv('get_property', 'duration')
            if t and d:
                pos, dur = t, d
        if self.player is p:
            self.player = None
        return pos, dur, p.returncode, tail

    def mpv(self, *cmd):
        if not self.player:
            return None
        try:
            s = socket.socket(socket.AF_UNIX)
            s.settimeout(1)
            s.connect(os.path.join(RUN, 'mpv.sock'))
            s.sendall((json.dumps({'command': cmd, 'request_id': 7}) + '\n').encode())
            with s, s.makefile() as f:
                for line in f:
                    r = json.loads(line)
                    if r.get('request_id') == 7:
                        return r.get('data')
        except (OSError, ValueError):
            return None

    def stop_player(self):
        if self.player:
            self.player.terminate()


if __name__ == '__main__':
    sys.exit(Shell().run([]))
