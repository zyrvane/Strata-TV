'use strict';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ic = n => `<svg class="i" viewBox="0 0 24 24"><path d="${ICONS[n] || ICONS.web}"/></svg>`;
const fmt = s => { s = Math.max(0, s | 0); const t = `${String((s / 60 | 0) % 60).padStart(2, 0)}:${String(s % 60).padStart(2, 0)}`; return s >= 3600 ? (s / 3600 | 0) + ':' + t : t; };
const strata = window.strata = {}, pending = {}; let seq = 0;
const call = (m, ...a) => new Promise((ok, no) => { const id = ++seq; pending[id] = [ok, no]; if (window.webkit?.messageHandlers?.strata) webkit.messageHandlers.strata.postMessage(JSON.stringify({ id, m, a })); else no('нет связи с системой'); });
strata.reply = (id, data, err) => { const p = pending[id]; delete pending[id]; if (p) err ? p[1](err) : p[0](data); };

const TABS = [['home', 'Главная'], ['apps', 'Приложения'], ['media', 'Медиа'], ['settings', 'Настройки']];
const SIDE = [['home', 'Главная', 'home'], ['theaters', 'Видео', 'media', 'video'], ['music', 'Музыка', 'media', 'audio'], ['tv', 'ТВ-каналы', 'tv'], ['gridic', 'Все приложения', 'apps']];
// Плитки «Избранное»: что открывают по умолчанию (первые пять можно переназначить)
const TILES = [['youtube', 'YouTube', 'youtube'], ['theaters', 'Медиатека', () => go('media', 'video')], ['music', 'Музыка', () => go('media', 'audio')], ['tv', 'ТВ-каналы', () => go('tv')], ['search', 'Google', 'google'], ['gridic', 'Все приложения', () => go('apps')]];
const GROUPS = [['google', 'Google'], ['video', 'Видео и музыка'], ['other', 'Другое'], ['android', 'Android'], ['user', 'Мои сайты']];
const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'], MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
// Цвета значков: у каждого приложения свой оттенок, фон остаётся графитовым
const HUE = { youtube: ['#ff5a4f', '#cf1d14'], ytmusic: ['#ff6464', '#b3121c'], google: ['#62a0ff', '#2f66e0'], search: ['#62a0ff', '#2f66e0'], gmail: ['#ff7466', '#d93025'], mail: ['#ff7466', '#d93025'],
  drive: ['#3fcf85', '#0f9d58'], photos: ['#ffc44f', '#ef8a00'], photo: ['#ffc44f', '#ef8a00'], maps: ['#52d680', '#1e9e4f'], translate: ['#72aeff', '#3473e8'], news: ['#8aa4ff', '#4a63d9'],
  account: ['#a3afc2', '#5d6778'], rutube: ['#3ad6d6', '#0a8a94'], vk: ['#5a93ff', '#1f5fe0'], twitch: ['#b07cff', '#7a3dfa'], sc: ['#ff9447', '#f05a05'], queue: ['#ff9447', '#f05a05'],
  iptv: ['#34d8c3', '#0f8f80'], tv: ['#34d8c3', '#0f8f80'], media: ['#b196ff', '#6d4ee6'], theaters: ['#b196ff', '#6d4ee6'], music: ['#ff77a6', '#d93a72'], browser: ['#6fb0ff', '#3b6fd8'],
  web: ['#8593ad', '#4b5568'], android: ['#56e396', '#1fa861'], gridic: ['#767d89', '#3e434b'], add: ['#767d89', '#3e434b'], usb: ['#b196ff', '#6d4ee6'],
  wifi: ['#62a0ff', '#2f66e0'], bt: ['#5a93ff', '#2757d6'], sound: ['#b07cff', '#7a3dfa'], display: ['#34d8c3', '#0f8f80'], time: ['#ffae4f', '#e6740b'], remote: ['#8f97a5', '#555c68'],
  shop: ['#56e396', '#1fa861'], power: ['#ff8070', '#d33a2c'], restart: ['#ffae4f', '#e6740b'], sleep: ['#7f8cff', '#4b55d6'], saver: ['#7f8cff', '#4b55d6'], install: ['#52d680', '#1e9e4f'], update: ['#52d680', '#1e9e4f'], info: ['#8f97a5', '#555c68'] };
const hue = (...k) => { const c = k.map(x => HUE[x]).find(Boolean) || HUE.web; return `--c1:${c[0]};--c2:${c[1]};`; };
const ico = (icon, ...k) => `<span class="ico" style="${hue(...k, icon)}">${ic(icon)}</span>`;

/* ------------------------------------------------ звуки интерфейса: свои, синтезированы заранее (ui/snd) */
const sfx = (() => {
  let ctx = null, out = null, nap = 0, last = {}; const buf = {}, VOL = [0, .4, 1];
  const init = () => { if (ctx) return; try { ctx = new AudioContext({ latencyHint: 'interactive' }); out = ctx.createGain(); out.connect(ctx.destination); } catch (e) { ctx = false; return; }
    for (const n of ['move', 'edge', 'ok', 'back', 'open', 'done', 'error', 'notify', 'volume', 'boot']) { const x = new XMLHttpRequest(); x.open('GET', 'snd/' + n + '.wav'); x.responseType = 'arraybuffer';
      x.onload = () => ctx.decodeAudioData(x.response, b => { buf[n] = b; if (n == wait) { wait = null; play(n); } }, () => 0); x.send(); } };
  let wait = null;
  const play = n => { const s = ctx.createBufferSource(); s.buffer = buf[n]; s.connect(out); s.start(); };
  return (n, force) => {
    const lvl = VOL[S.conf.sfx ?? 2]; if (!lvl && !force) return; init(); if (!ctx) return;
    const t = performance.now(); if (t - (last[n] || 0) < (n == 'move' ? 45 : 90)) return; last[n] = t;
    out.gain.value = lvl || 1; clearTimeout(nap); nap = setTimeout(() => ctx.suspend(), 8000);
    if (ctx.state != 'running') ctx.resume();
    if (buf[n]) play(n); else if (n == 'boot') wait = n;
  };
})();

const S = { page: 'home', sub: '', apps: [], media: null, hist: [], conf: {}, info: {}, tv: null, net: 'off', skew: 0, tzoff: 0 };
let focus = null, dialogs = [], osk = null, over = false, idle = Date.now(), act = new Map();

/* ------------------------------------------------ время: считаем сами, система лишь сообщает поправку */
const now = () => new Date(Date.now() + S.skew + S.tzoff * 1000);
const clock = () => { const d = now(); return String(d.getUTCHours()).padStart(2, 0) + ':' + String(d.getUTCMinutes()).padStart(2, 0); };
const dateText = () => { const d = now(); return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
const greet = () => { const h = now().getUTCHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : h < 23 ? 'Добрый вечер' : 'Доброй ночи'; };
const part = () => { const h = now().getUTCHours(); return h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 17 ? 'day' : h >= 17 && h < 22 ? 'evening' : 'night'; };
function minute() {
  const c = clock(); $('#clock').textContent = c; const b = $('#bigclock'); if (b) { b.textContent = c; $('#bigdate').textContent = dateText(); $('#greet').textContent = greet(); $('#amb').className = 'amb ' + part(); }
  if (saver.on) saver.tick();
  setTimeout(minute, 60500 - now().getUTCSeconds() * 1000 - now().getUTCMilliseconds());
}

/* ------------------------------------------------ фокус и навигация */
const layer = () => osk ? $('#osk') : dialogs.length ? dialogs.at(-1).el : $('#shell');
const all = () => [...layer().querySelectorAll('.f')].filter(e => e.offsetParent !== null);
const zone = e => e.dataset.z || 'body';
function setFocus(e, scroll = true) {
  if (!e) return; focus?.classList.remove('focus'); focus = e; e.classList.add('focus');
  if (!scroll) return;
  const box = e.closest('.opts');
  if (box) { const a = e.offsetTop - box.offsetTop; if (a < box.scrollTop + 10) box.scrollTop = a - 10; else if (a + e.offsetHeight > box.scrollTop + box.clientHeight - 10) box.scrollTop = a + e.offsetHeight - box.clientHeight + 10; return; }
  if (zone(e) == 'body' && e.closest('#page')) { const pg = $('#page'), max = Math.max(0, pg.offsetHeight - 948); let y = 0, n = e; while (n && n != pg) { y += n.offsetTop; n = n.offsetParent; }
    const cur = pg._y || 0, h = e.offsetHeight; let t = cur; if (y - cur < 130) t = y - 130; if (y + h - cur > 900) t = y + h - 900; if (y < 420) t = Math.min(t, 0); pg._y = Math.max(0, Math.min(t, max)); pg.style.transform = `translateY(${-pg._y}px)`; }
}
function nearest(dir, list) {
  const a = focus.getBoundingClientRect(); let best = null, bs = 1e9;
  for (const e of list) { if (e == focus) continue; const b = e.getBoundingClientRect(), v = dir == 'up' || dir == 'down';
    const main = dir == 'down' ? b.top - a.bottom : dir == 'up' ? a.top - b.bottom : dir == 'right' ? b.left - a.right : a.left - b.right; if (main < -12) continue;
    const ov = v ? Math.min(a.right, b.right) - Math.max(a.left, b.left) : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (!v && ov <= 0) continue;
    const side = v ? Math.abs(a.left + a.right - b.left - b.right) / 2 : Math.abs(a.top + a.bottom - b.top - b.bottom) / 2, sc = main * 3 + side * (ov > 0 ? .4 : 1); if (sc < bs) { bs = sc; best = e; } }
  return best;
}
const firstBody = () => { const b = all().filter(e => zone(e) == 'body'); return b.find(e => !e.classList.contains('chip')) || b.find(e => e.classList.contains('on')) || b[0] || $('.tab.on'); };
function move(dir) {
  if (!focus?.isConnected) return setFocus(dialogs.length || osk ? all()[0] : firstBody());
  const l = all(), z = zone(focus); let n;
  if (dialogs.length || osk) n = nearest(dir, l);
  else if (z == 'top') n = dir == 'down' ? firstBody() : dir == 'up' ? null : nearest(dir, l.filter(e => zone(e) == 'top'));
  else if (z == 'side') { n = dir == 'right' ? firstBody() : dir == 'left' ? null : nearest(dir, l.filter(e => zone(e) == 'side')); if (!n && dir == 'up') n = $('.tab.on'); }
  else { n = nearest(dir, l.filter(e => zone(e) == 'body')); if (!n && dir == 'up') n = $('.tab.on') || $('.tab'); if (!n && dir == 'left') n = $('.sb.on') || $('.sb'); }
  if (n) { sfx('move'); setFocus(n); } else sfx('edge');
}
const F = (cls, html, ok, o = {}) => { const id = 'x' + ++seq; act.set(id, { ok, menu: o.menu }); return `<div class="f ${cls}" id="${id}" ${o.z ? `data-z="${o.z}"` : ''} ${o.k ? `data-k="${esc(o.k)}"` : ''} style="${o.st || ''}">${html}</div>`; };
const fire = (e, what = 'ok') => { const a = act.get(e?.id); if (!a?.[what]) return; if (what == 'ok') { sfx('ok'); e.classList.remove('press'); void e.offsetWidth; e.classList.add('press'); } a[what](); };

let okTimer = 0, okLong = false;
strata.key = (k, down) => {
  wake(); document.body.classList.add('idle');
  if (saver.on) { if (down) saver.hide(); return; }
  if (k == 'ok') {
    if (down) { if (okTimer) return; okLong = false; okTimer = setTimeout(() => { okLong = true; fire(focus, 'menu'); }, 650); }
    else { const t = okTimer; clearTimeout(okTimer); okTimer = 0; if (t && !okLong) fire(focus); }
    return;
  }
  if (!down) return;
  if (['up', 'down', 'left', 'right'].includes(k)) return move(k);
  if (k == 'menu') return fire(focus, 'menu');
  if (k == 'backspace') return osk ? osk.type('\b') : back();
  if (k == 'back') return back();
};
strata.char = c => { wake(); if (saver.on) return saver.hide(); if (osk) osk.type(c); else if (c == ' ') fire(focus); };
function back() {
  if (osk) { sfx('back'); return osk.close(null); }
  if (dialogs.length) { const d = dialogs.at(-1); if (d.lock) return sfx('edge'); sfx('back'); return closeDlg(); }
  if (S.page != 'home' || S.sub) { sfx('back'); return go('home'); }
  sfx('edge'); setFocus(firstBody());
}
strata.home = () => { osk?.close(null); dialogs.filter(d => !d.lock).forEach(d => d.close()); if (dialogs.length) return; saver.hide(); go('home'); };

/* ------------------------------------------------ экраны */
const netText = () => ({ lan: 'Подключено по кабелю', wifi: 'Подключено по Wi-Fi', off: 'Нет подключения к сети' })[S.net];
function chrome() {
  $('#tabs').innerHTML = TABS.map(([p, n]) => F('tab' + (S.page == p ? ' on' : ''), n, () => go(p), { z: 'top' })).join('');
  $('#gear').innerHTML = ic('gear'); act.set('gear', { ok: () => go('settings') });
  $('#side').innerHTML = SIDE.map(([i, n, p, s]) => F('sb' + (S.page == p && (S.sub || '') == (s || (p == 'media' ? 'video' : '')) ? ' on' : ''), ic(i) + `<span>${n}</span>`, () => go(p, s || ''), { z: 'side' })).join('');
  $('#net').innerHTML = ic(S.net == 'lan' ? 'lan' : S.net == 'wifi' ? 'wifi' : 'wifioff'); $('#net').className = S.net; $('#clock').textContent = clock();
}
function go(page, sub = '') { S.page = page; S.sub = page == 'media' ? sub || 'video' : sub; act.clear(); focus = null; render(); load(); }
async function load() {
  try {
    if (S.page == 'home') { S.hist = await call('history'); if (!S.media) S.media = await call('media'); if (S.page == 'home') render(); }
    if (S.page == 'media') { S.media = await call('media'); if (S.page == 'media') render(); }
    if (S.page == 'tv' && !S.tv && S.conf.iptv) { S.tv = await call('iptv'); if (S.page == 'tv') render(); }
  } catch (e) { if (S.page == 'tv') { S.tvErr = e; render(); } else toast(e); }
}
function render() {
  const keep = focus?.dataset.k, z = focus && zone(focus), y = $('#page')?._y || 0, same = $('#page')?.dataset.p == S.page + S.sub;
  if (!dialogs.length && !osk) act.clear();
  chrome();
  $('#main').innerHTML = `<div id="page" class="${same ? '' : 'enter'}" data-p="${S.page + S.sub}">${PAGES[S.page]()}</div>`;
  if (dialogs.length || osk) return;
  if (same) { $('#page')._y = y; $('#page').style.transform = `translateY(${-y}px)`; }
  const back = keep && [...document.querySelectorAll('#shell [data-k]')].find(e => e.dataset.k == keep);
  setFocus(back || (z == 'top' && same ? $('.tab.on') : z == 'side' && same ? $('.sb.on') : firstBody()));
}
const appById = id => S.apps.find(a => a.id == id);
const card = m => F('card', (m.thumb ? '' : `<div class="noimg">${ic(m.audio ? 'music' : 'film')}</div>`) + `<div class="cap"><u>${esc(m.title)}</u><i>${m.pos ? 'Осталось ' + fmt(m.dur - m.pos) : esc(m.sub || '')}</i></div>${m.pos ? `<div class="bar"><i style="width:${m.pos / m.dur * 100}%"></i></div>` : ''}`, () => play(m), { k: m.path, st: m.thumb ? `background-image:url('${m.thumb}')` : '' });
const ph = (icon, t, s, f, k) => F('card ph', ico(icon) + `<u>${esc(t)}</u><i>${esc(s)}</i>`, f, { k, st: hue(icon) });
const PAGES = {
  home() {
    const pin = S.conf.tiles || {}, h = S.hist.slice(0, 4), recent = (S.media?.recent || []).filter(r => !h.some(x => x.path == r.path));
    const first = h[0], acts = (first ? F('btn pri', ic('play') + 'Продолжить', () => play(first), { k: 'cont' }) : F('btn pri', ic('theaters') + 'Медиатека', () => go('media', 'video'), { k: 'cont' })) + F('btn', ic('youtube') + 'YouTube', () => openApp(appById('youtube')), { k: 'yt' });
    let row, title;
    if (h.length) { title = 'Продолжить просмотр'; row = h.concat(recent).slice(0, 4).map(card); }
    else if (recent.length) { title = 'Недавно добавленные'; row = recent.slice(0, 4).map(card); }
    else { title = 'С чего начать'; row = [ph('usb', 'Медиатека', 'Вставьте флешку или диск с видео', () => go('media', 'video'), 'p1'), ph('youtube', 'YouTube', 'Вход кодом с телефона', () => openApp(appById('youtube')), 'p2'), ph('tv', 'ТВ-каналы', 'Плейлист IPTV в формате M3U', () => go('tv'), 'p3'), ph('account', 'Аккаунт Google', 'Gmail, Диск, Фото и Google Play', setGoogle, 'p4')]; }
    while (row.length < 4) row.push('<div style="width:398px"></div>');
    return `<div id="hero" class="glass"><div class="amb ${part()}" id="amb"></div><div class="hi" id="greet">${greet()}</div><div class="big" id="bigclock">${clock()}</div><div class="date" id="bigdate">${dateText()}</div>
      <div class="side">${netText()}${first ? `<br>Остановились на: ${esc(first.title)}` : ''}</div><div class="act">${acts}</div></div>
      <h2>Избранное</h2><div class="row">${TILES.map((t, i) => { const a = appById(pin[i]) || (typeof t[2] == 'string' && appById(t[2])), name = pin[i] && a ? a.name : t[1], icon = pin[i] && a ? a.icon : t[0];
        return F('tile glass', ico(icon, pin[i] && a ? a.id : t[2] && typeof t[2] == 'string' ? t[2] : '') + `<b>${esc(name)}</b>`, () => openTile(i), { k: 'tile' + i, menu: i < 5 ? () => pickTile(i) : null, st: hue(pin[i] && a ? a.id : typeof t[2] == 'string' ? t[2] : '', icon) + '--i:' + i }); }).join('')}</div>
      <h2>${title}</h2><div class="row">${row.join('')}</div>`;
  },
  apps() {
    let n = 0; const tile = a => F('app glass', ico(a.icon, a.id) + `<b>${esc(a.name)}</b>${a.badge ? `<i>${esc(a.badge)}</i>` : ''}`, () => openApp(a), { k: a.id, menu: () => appMenu(a), st: hue(a.id, a.icon) + '--i:' + Math.min(n++, 18) });
    let b = '<h3>Приложения</h3>';
    for (const [g, n] of GROUPS) { const l = S.apps.filter(a => (a.group || 'other') == g); if (g == 'user' || l.length) b += `<h4 class="grp">${n}</h4><div class="grid g6">${l.map(tile).join('')}${g == 'user' ? F('app glass', ico('add') + '<b>Добавить сайт</b>', addSite, { k: 'add', st: hue('add') }) : ''}</div>`; }
    return b;
  },
  media() {
    const a = S.sub == 'audio', l = S.media?.[a ? 'audio' : 'video'];
    let b = `<h3>Медиа</h3><div class="chips">${[['video', 'Видео'], ['audio', 'Музыка']].map(([k, n]) => F('chip' + (S.sub == k ? ' on' : ''), n, () => go('media', k), { k })).join('')}${F('chip', 'Обновить', () => { S.media = null; go('media', S.sub); }, { k: 'rf' })}</div>`;
    if (!l) return b + '<div class="empty">Ищу файлы…</div>';
    if (!l.length) return b + `<div class="empty">${a ? 'Музыки не найдено.' : 'Видео не найдено.'}\nВставьте флешку или диск и нажмите «Обновить».</div>`;
    return b + (a ? `<div class="grid g2">${l.map((m, i) => F('li glass', `<em>${ic('music')}</em><div><u>${esc(m.title)}</u><i>${esc(m.sub)}</i></div>`, () => play({ ...m, list: l.slice(i).concat(l.slice(0, i)).map(x => x.path) }), { k: m.path })).join('')}</div>`
      : `<div class="grid g4">${l.map(m => F('vid', `<div class="card" style="${m.thumb ? `background-image:url('${m.thumb}')` : ''}">${m.thumb ? '' : `<div class="noimg">${ic('film')}</div>`}${m.dur ? `<div class="dur">${fmt(m.dur)}</div>` : ''}${m.pos ? `<div class="bar"><i style="width:${m.pos / m.dur * 100}%"></i></div>` : ''}</div><p>${esc(m.title)}</p>`, () => play(m), { k: m.path })).join('')}</div>`);
  },
  tv() {
    let b = '<h3>ТВ-каналы</h3>';
    if (S.tvErr) { const e = S.tvErr; S.tvErr = null; return b + `<div class="empty">Плейлист не открылся:\n${esc(e)}<br>${F('btn', 'Указать другой', addTv, { k: 'tv' })}</div>`; }
    if (!S.conf.iptv) return b + `<div class="empty">Добавьте плейлист каналов M3U: ссылку от вашего провайдера\nили файл .m3u на флешке.<br>${F('btn pri', 'Ввести ссылку', addTv, { k: 'tv' })}${F('btn', 'Выбрать файл', tvFile, { k: 'tvf' })}</div>`;
    if (!S.tv) return b + '<div class="empty">Загружаю каналы…</div>';
    const gs = [...new Set(S.tv.map(c => c.sub))].slice(0, 60), l = S.tv.filter(c => !S.grp || c.sub == S.grp).slice(0, 400);
    return b + `<div class="chips">${F('chip on', S.grp || 'Все группы', () => dlg('Группа каналов', '', [['Все группы', () => { S.grp = ''; render(); }], ...gs.filter(Boolean).map(g => [g, () => { S.grp = g; render(); }])]), { k: 'grp' })}${F('chip', 'Сменить плейлист', () => dlg('Плейлист', '', [['Ввести ссылку', addTv], ['Выбрать файл', tvFile], ['Удалить плейлист', async () => { S.conf = await call('set', 'iptv', ''); S.tv = null; render(); }, { red: 1 }]]), { k: 'chg' })}</div><div class="grid g3">${l.map(c => F('li glass', `<em>${ic('tv')}</em><div><u>${esc(c.title)}</u><i>${esc(c.sub)}</i></div>`, () => play(c), { k: c.path })).join('')}</div>`;
  },
  settings() {
    const i = S.info, l = [['wifi', 'Сеть и Wi-Fi', netText(), setWifi], ['bt', 'Bluetooth', 'Пульты, колонки, наушники', setBt], ['sound', 'Звук', 'Выход и громкость', setSound],
      ['display', 'Экран', 'Разрешение и частота', setDisplay], ['time', 'Дата и время', clock() + ' · ' + (S.zone || ''), setTime], ['remote', 'Пульт', 'Проверка и назначение кнопок', setRemote],
      ['account', 'Аккаунт Google', 'YouTube, Gmail, Диск, Фото', setGoogle], ['android', 'Android и Google Play', i.android ? 'Установлено' : 'Экспериментально', setAndroid], ['saver', 'Заставка', S.conf.idle === 0 ? 'Выключена' : `Через ${S.conf.idle || 10} мин`, setIdle],
      i.live ? ['install', 'Установить на диск', 'Сейчас система работает с флешки', setInstall] : ['update', 'Обновление системы', 'Исправления и драйверы', setUpdate], ['info', 'О системе', 'Версия и оборудование', about], ['power', 'Питание', 'Выключить или перезагрузить', () => strata.powerMenu()]];
    return `<h3>Настройки</h3><div class="grid g3">${l.map(([c, n, s, f]) => F('set glass', `<em style="${hue(c)}">${ic(c)}</em><div><u>${n}</u><i>${esc(s)}</i></div>`, f, { k: n, st: hue(c) + '--i:' + l.findIndex(x => x[1] == n) })).join('')}</div>`;
  }
};

/* ------------------------------------------------ приложения */
function openTile(i) { const a = appById((S.conf.tiles || {})[i]); if (a) return openApp(a); const t = TILES[i][2]; typeof t == 'string' ? openApp(appById(t)) : t(); }
function openApp(a) {
  if (!a) return toast('Приложение не найдено');
  if (a.kind == 'page') return go(a.page);
  if (a.kind == 'android') { toast('Запускаю Android…'); return call('android').catch(toast); }
  if (a.kind == 'browser') return ask('Адрес сайта или поисковый запрос', '', t => { t = t.trim(); if (t) web({ name: 'Браузер', url: /^https?:\/\//.test(t) ? t : /^[^\s]+\.[^\s.]{2,}$/.test(t) ? 'https://' + t : 'https://www.google.com/search?q=' + encodeURIComponent(t) }); });
  web(a);
}
const web = a => { if (S.net == 'off') return dlg('Нет подключения к сети', 'Чтобы открыть «' + a.name + '», подключитесь к интернету.', [['Настроить сеть', setWifi], ['Всё равно открыть', () => call('openWeb', a)], ['Отмена']]); call('openWeb', a); };
const setTile = async (i, id) => { S.conf = await call('set', 'tiles', { ...S.conf.tiles, [i]: id }); render(); };
const pickTile = i => dlg('Что открывает плитка?', '', [['По умолчанию: ' + TILES[i][1], () => setTile(i, '')], ...S.apps.map(a => [a.name, () => setTile(i, a.id), { i: a.icon }])]);
const appMenu = a => dlg(a.name, '', [['Открыть', () => openApp(a)], ['Закрепить в «Избранном»', () => dlg('Вместо какой плитки?', '', TILES.slice(0, 5).map((t, i) => ['«' + t[1] + '»', () => setTile(i, a.id), { i: t[0] }]))], a.user && ['Удалить', async () => { await call('delSite', a.id); S.apps = await call('apps'); render(); }, { red: 1 }]]);
const addSite = () => ask('Адрес сайта, например kun.uz', '', u => u.trim() && ask('Название', u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0], async n => { try { await call('addSite', n, u); S.apps = await call('apps'); render(); } catch (e) { toast(e); } }));
const play = m => { call('play', m); if (m.live) toast('Подключаюсь: ' + m.title); };
const useTv = async s => { S.conf = await call('set', 'iptv', s); S.tv = null; S.grp = ''; go('tv'); };
const addTv = () => ask('Ссылка на плейлист M3U', S.conf.iptv?.startsWith('http') ? S.conf.iptv : 'https://', u => u.trim().length > 10 && useTv(u.trim()));
const tvFile = async () => { const m = (await call('media')).m3u; m.length ? dlg('Файл плейлиста', '', m.map(f => [f.title, () => useTv(f.path)])) : toast('На подключённых дисках нет файлов .m3u'); };
strata.webMenu = name => { over = true; $('#shell').hidden = true; dlg(name, '', [['Управлять курсором', () => webDo('mouse'), { i: 'mouse', s: 'стрелки двигают мышь' }], ['Ввести текст', () => ask('Текст для страницы', '', t => webDo('text', t), () => webDo('')), { i: 'keyboard' }], ['Увеличить', () => webDo('zoom'), { i: 'zoom' }], ['Обновить страницу', () => webDo('reload'), { i: 'refresh' }], ['Назад', () => webDo('back'), { i: 'back' }], ['Закрыть приложение', () => call('closeApp'), { i: 'close', red: 1 }]], { cancel: () => webDo('') }); };
const webDo = (w, a) => { call('webDo', w, a); over = false; };
strata.appClosed = () => { over = false; $('#shell').hidden = false; $('#load').hidden = true; osk?.close(null, true); dialogs.slice().forEach(d => d.close()); render(); };
strata.loading = p => { $('#load').hidden = p >= 1; $('#load i').style.width = p * 100 + '%'; };

/* ------------------------------------------------ окна и экранная клавиатура */
function dlg(title, text, opts, o = {}) {
  opts = opts.filter(Boolean); const el = document.createElement('div'), prev = focus; el.className = 'shade';
  const d = { el, lock: o.lock, close() { const i = dialogs.indexOf(d); if (i < 0) return; dialogs.splice(i, 1); el.remove(); d.onclose?.(); if (!dialogs.length && !osk && !over) { if (prev?.isConnected) setFocus(prev, false); else render(); } else if (dialogs.length) setFocus(all()[0]); } };
  d.set = (t, l, keep) => { l = l.filter(Boolean); const at = keep && focus && el.contains(focus) ? [...el.querySelectorAll('.opt')].indexOf(focus) : (o.sel || 0), sc = el.querySelector('.opts')?.scrollTop || 0;
    el.innerHTML = `<div class="dlg ${o.wide ? 'wide' : ''}"><h4>${esc(title)}</h4>${t ? `<div class="t">${esc(t)}</div>` : ''}${o.prog ? '<div class="prog"><i></i></div>' : ''}<div class="opts">${l.map(([n, f, p = {}]) => F('opt' + (p.red ? ' red' : ''), (p.i ? ic(p.i) : '') + `<u>${esc(n)}</u>${p.s ? `<i>${esc(p.s)}</i>` : ''}${p.on ? ic('check') : ''}`, () => { if (!p.stay) d.close(); f?.(d); }, { menu: p.menu })).join('')}</div></div>`;
    if (dialogs.at(-1) == d && !osk) { const f = el.querySelectorAll('.opt'); if (f.length) { el.querySelector('.opts').scrollTop = sc; setFocus(f[Math.min(at, f.length - 1)] || f[0]); } } };
  if (o.cancel) d.cancel = o.cancel; el.classList.add('pop'); setTimeout(() => el.classList.remove('pop'), 450); dialogs.push(d); $('#dialogs').append(el); d.set(text, opts);
  if (!o.quiet) sfx(o.snd || 'open'); return d;
}
const closeDlg = () => { const d = dialogs.at(-1); d.close(); d.cancel?.(); };
strata.alert = t => dlg('Не получилось', t, [['Понятно']], { snd: 'error' });
const toast = (t, snd = 'notify') => { const e = $('#toast'); e.textContent = String(t).replace(/^Error: /, ''); e.hidden = false; e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); sfx(snd); clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 4500); };
const LAY = { en: ['1234567890', 'qwertyuiop', 'asdfghjkl@', 'zxcvbnm-_'], ru: ['1234567890', 'йцукенгшщзх', 'фывапролджэ', 'ячсмитьбюъ'], sy: ['1234567890', '!@#$%^&*()', '-_=+[]{}\\|', ';:\'",.<>/?~`'] };
function ask(title, val, ok, cancel) {
  const el = $('#osk'), prev = focus; let v = val || '', lay = 'en', up = false;
  const draw = k => { const key = (t, f, n = t) => F('k', t, f, { k: 'k' + n }), ch = c => { const s = up ? c.toUpperCase() : c; return key(esc(s), () => osk.type(s), c); };
    el.innerHTML = `<h4>${esc(title)}</h4><div class="in">${esc(v)}</div>` + LAY[lay].map(r => `<div class="kr">${[...r].map(ch).join('')}</div>`).join('') + `<div class="kr">${key('⇧', () => { up = !up; draw('k⇧'); })}${key(lay == 'en' ? 'РУС' : 'ENG', () => { lay = lay == 'en' ? 'ru' : 'en'; draw('kl'); }, 'l')}${key('#+=', () => { lay = 'sy'; draw('kl'); }, 's')}${key('.', () => osk.type('.'))}${key('.com', () => osk.type('.com'), 'com')}${key('Пробел', () => osk.type(' '), 'sp')}${key('⌫', () => osk.type('\b'))}${key('Отмена', () => osk.close(null), 'c')}${key('Готово', () => osk.close(v), 'ok')}</div>`;
    setFocus([...el.querySelectorAll('.k')].find(e => e.dataset.k == k) || el.querySelectorAll('.k')[10]); };
  osk = { type(c) { v = c == '\b' ? v.slice(0, -1) : v + c; el.querySelector('.in').textContent = v; }, close(r, quiet) { osk = null; el.hidden = true; el.innerHTML = ''; if (!over) { if (dialogs.length) setFocus(dialogs.at(-1).el.querySelector('.f')); else if (prev?.isConnected) setFocus(prev, false); else render(); } if (!quiet) r === null ? cancel?.() : ok(r); } };
  el.hidden = false; draw('ky');
}

/* ------------------------------------------------ настройки */
async function setWifi() {
  const d = dlg('Сеть и Wi-Fi', 'Ищу сети…', [['Закрыть']]); let w; try { w = await call('wifi'); } catch (e) { return d.set(String(e), [['Закрыть']]); } if (!dialogs.includes(d)) return;
  const con = async (n, pw, hid) => { const q = dlg('Wi-Fi', `Подключаюсь к «${n.ssid}»…\nЭто может занять до 30 секунд.`, [], { lock: true }); try { await call('wifiConnect', n.ssid, pw ?? null, !!hid); q.close(); toast('Подключено: ' + n.ssid, 'done'); d.close(); status(); } catch (e) { q.close(); const m = String(e).replace(/^Error: /, '');
    if (m.startsWith('Неверный')) ask('Неверный пароль. Пароль сети «' + n.ssid + '»', '', p => con(n, p, hid)); else dlg('Не удалось подключиться', m, [['Повторить', () => pw == null && n.saved ? con(n) : ask('Пароль сети «' + n.ssid + '»', pw || '', p => con(n, p, hid))], ['Закрыть']]); } };
  const hidden = () => ask('Имя скрытой сети (SSID)', '', id => id && ask('Пароль сети «' + id + '» (пусто — без пароля)', '', p => con({ ssid: id }, p, true)));
  const forget = async n => { await call('wifiForget', n.ssid); d.close(); setWifi(); };
  const open = n => n.on ? dlg(n.ssid, 'Подключено', [['Забыть сеть', () => forget(n), { red: 1 }], ['Закрыть']]) : n.saved ? dlg(n.ssid, '', [['Подключиться', () => con(n)], ['Забыть сеть', () => forget(n), { red: 1 }]]) : n.sec && n.sec != '--' ? ask('Пароль сети «' + n.ssid + '»', '', p => con(n, p)) : con(n, '');
  d.set((S.net == 'lan' ? 'Кабель подключён. ' : '') + (w.ip ? 'IP-адрес: ' + w.ip : 'Нет подключения') + (w.has ? '' : '\nWi-Fi адаптер не найден. Подключите сетевой кабель.'), [...w.list.map(n => [n.ssid, () => open(n), { i: n.sec && n.sec != '--' ? 'lock' : 'wifi', s: n.signal + '%', on: n.on, stay: 1 }]), ['Скрытая сеть', hidden, { i: 'add' }], ['Обновить список', setWifi, { i: 'refresh' }], ['Закрыть']]);
}
async function setBt() {
  const d = dlg('Bluetooth', 'Ищу устройства, около 10 секунд…\nВключите на устройстве режим сопряжения.', [['Закрыть']]); let l; try { l = await call('bt'); } catch (e) { return d.set(String(e), [['Закрыть']]); } if (!dialogs.includes(d)) return;
  if (!l) return d.set('Bluetooth-адаптер не найден.', [['Закрыть']]);
  const con = async n => { const q = dlg('Bluetooth', `Подключаю «${n.name}»…`, [], { lock: true }); try { await call('btConnect', n.mac, n.paired); toast('Подключено: ' + n.name); } catch (e) { toast(e); } q.close(); d.close(); };
  d.set(l.length ? '' : 'Устройства не найдены.', [...l.map(n => [n.name, () => n.paired ? dlg(n.name, '', [['Подключить', () => con(n)], ['Удалить', async () => { await call('btRemove', n.mac); d.close(); setBt(); }, { red: 1 }]]) : con(n), { i: 'bt', s: n.on ? 'подключено' : n.paired ? 'сопряжено' : '', stay: 1 }]), ['Искать ещё', setBt, { i: 'refresh' }], ['Закрыть']]);
}
async function setSound() {
  const d = dlg('Звук', 'Загружаю…', [['Закрыть']]);
  const draw = async k => { const a = await call('audio'); if (!dialogs.includes(d)) return; d.set(a.sinks.length ? `Громкость ${a.vol}%${a.mute ? ' · звук выключен' : ''}\nКуда выводить звук:` : 'Звуковые устройства не найдены.', [...a.sinks.map(s => [s.name, async () => { await call('setSink', s.id); draw(1); }, { i: 'sound', on: s.on, stay: 1 }]), ['Громче', async () => { await call('volume', 5); draw(1); }, { stay: 1 }], ['Тише', async () => { await call('volume', -5); draw(1); }, { stay: 1 }], ['Проверить звук', () => call('testSound'), { i: 'play', stay: 1 }], ['Звуки интерфейса', () => dlg('Звуки интерфейса', 'Щелчки при перемещении, выборе и уведомлениях.', [[2, 'Обычные'], [1, 'Тихие'], [0, 'Выключены']].map(([v, n]) => [n, async () => { S.conf = await call('set', 'sfx', v); sfx('done'); draw(1); }, { on: (S.conf.sfx ?? 2) == v }])), { i: 'music', s: ['Выключены', 'Тихие', 'Обычные'][S.conf.sfx ?? 2] }], ['Закрыть']], k); };
  draw().catch(e => d.set(String(e), [['Закрыть']]));
}
async function setDisplay() {
  const l = await call('display').catch(() => []);
  if (!l.length || !l[0].modes.length) return dlg('Экран', 'Используется родное разрешение экрана, его выбирает сам телевизор или монитор.', [['Закрыть']]);
  const o = l.find(x => x.on) || l[0], cur = o.modes.find(m => m.on), name = m => `${m.w}×${m.h}, ${String(m.hz).replace('.', ',')} Гц`;
  dlg('Экран', `${o.name} ${o.title}`, [...o.modes.map(m => [name(m), async () => { try { await call('setMode', o.name, m.mode, false); } catch (e) { return toast(e); }
    let left = 15; const c = dlg('Оставить этот режим?', '', [['Оставить', () => { clearInterval(t); call('setMode', o.name, m.mode); }], ['Вернуть прежний', undo]], { cancel: undo }), t = setInterval(() => { if (--left <= 0) { c.close(); undo(); } else c.el.querySelector('h4').textContent = `Оставить этот режим? Возврат через ${left} с`; }, 1000); function undo() { clearInterval(t); cur && call('setMode', o.name, cur.mode, false); } }, { on: m.on }]), ['Закрыть']]);
}
async function setTime() { const z = await call('zones'); dlg('Часовой пояс', 'Сейчас: ' + z.cur + '. Точное время приходит из интернета.', [...['Asia/Tashkent', 'Europe/Moscow', ...z.list].filter((v, i, a) => a.indexOf(v) == i).map(n => [n, async () => { try { await call('setZone', n); await status(); toast('Часовой пояс: ' + n); } catch (e) { toast(e); } }, { on: n == z.cur }])]); }
const FN = { up: 'Вверх', down: 'Вниз', left: 'Влево', right: 'Вправо', ok: 'OK', back: 'Назад', menu: 'Меню', home: 'Домой', volup: 'Громче', voldown: 'Тише', mute: 'Без звука', play: 'Пауза', power: 'Питание' };
function setRemote() { dlg('Пульт', 'Если кнопка не работает или делает не то, назначьте её.', [['Проверить кнопки', () => learn(null), { i: 'remote' }], ...Object.entries(FN).map(([k, n]) => ['Назначить «' + n + '»', () => learn(k)]), ['Сбросить назначения', async () => { await call('resetKeys'); toast('Кнопки сброшены'); }, { red: 1 }], ['Закрыть']]); }
let onRemote = null;
async function learn(fn) {
  if (!await call('learn', true)) return toast('Служба пульта не запущена'); let left = 10; const rows = [], end = () => { clearInterval(t); onRemote = null; call('learn', false); };
  const d = dlg(fn ? 'Нажмите кнопку для «' + FN[fn] + '»' : 'Нажимайте кнопки пульта', 'Жду нажатия…', [], { lock: true, wide: true }), t = setInterval(() => { if (--left <= 0) { end(); d.close(); } }, 1000);
  onRemote = r => { left = 10; if (fn) { call('mapKey', r.code, fn); end(); d.close(); toast(`${r.key} → ${FN[fn]}`); return; } rows.unshift(`${r.key} · код ${r.code} · ${r.id} ${r.dev}`); d.set(rows.slice(0, 9).join('\n') + '\n\nОкно закроется через 10 секунд без нажатий.', []); };
}
function setGoogle() {
  dlg('Аккаунт Google', 'Вход общий для YouTube, Gmail, Google Диска и Google Фото.\n\nYouTube: откройте YouTube → «Войти» и введите код на телефоне по адресу youtube.com/activate. Пароль на телевизоре вводить не нужно.\n\nОстальные сервисы: войдите на странице Google. Пароль удобнее набирать с USB-клавиатуры; без неё нажмите «Меню» → «Ввести текст».', [
    ['Войти в аккаунт Google', () => web({ name: 'Аккаунт Google', url: 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F' }), { i: 'account' }],
    ['Открыть YouTube', () => openApp(appById('youtube')), { i: 'youtube' }],
    ['Выйти из всех аккаунтов', () => dlg('Выйти из всех аккаунтов?', 'Будут удалены входы и данные всех сайтов.', [['Отмена'], ['Выйти', async () => { await call('webLogout'); toast('Вы вышли из всех аккаунтов'); }, { red: 1 }]]), { i: 'close' }], ['Закрыть']], { wide: true });
}
const setIdle = () => dlg('Когда включать заставку?', 'Заставка — часы на тёмном фоне. Они переезжают раз в минуту, чтобы экран не выгорал.', [[5, '5 минут'], [10, '10 минут'], [30, '30 минут'], [0, 'Никогда']].map(([m, n]) => [n, async () => { S.conf = await call('set', 'idle', m); render(); }, { on: (S.conf.idle ?? 10) == m }]));
const about = async () => { const d = dlg('О системе', 'Загружаю…', [['Закрыть']], { wide: true }); try { d.set((await call('about')).join('\n'), [['Закрыть']]); } catch (e) { d.set(String(e), [['Закрыть']]); } };
strata.powerMenu = () => { if (dialogs.some(d => d.lock || d.pw)) return; const p = k => call('power', k).catch(toast); dlg('Питание', '', [['Выключить', () => p('poweroff'), { i: 'power' }], ['Перезагрузить', () => p('reboot'), { i: 'restart' }], ['Спящий режим', () => p('suspend'), { i: 'sleep' }], ['Отмена']], { cancel: () => over && webDo('') }).pw = 1; };
const job = {}; function runJob(title, name, method, args, done) { const d = dlg(title, 'Начинаю…', [], { lock: true, prog: true, wide: true }); job[name] = e => { if (e.done) { delete job[name]; d.close(); e.ok ? done() : dlg('Не получилось', e.text, [['Закрыть']], { wide: true }); } else { d.el.querySelector('.t').textContent = `${e.text}… ${e.pc}%`; d.el.querySelector('.prog i').style.width = e.pc + '%'; } }; call(method, ...args).catch(e => { delete job[name]; d.close(); toast(e); }); }
async function setInstall() {
  const l = await call('disks').catch(e => (toast(e), null)); if (!l) return; const gb = b => Math.round(b / 1e9) + ' ГБ';
  if (!l.length) return dlg('Установка', 'Диск для установки не найден. Подключите SSD и повторите.', [['Закрыть']]);
  dlg('Куда установить @OSNAME@?', 'Все данные на выбранном диске будут удалены.', [...l.map(x => [x.model, () => x.small ? toast('Диск слишком мал: нужно от 12 ГБ') : dlg('Стереть диск?', `${x.model}, ${gb(x.size)} (${x.dev})\n${x.win ? 'На этом диске, похоже, стоит Windows. ' : ''}${x.parts ? 'Разделов на диске: ' + x.parts + '. ' : ''}Все файлы на нём исчезнут без возможности восстановления.`, [['Отмена'], ['Стереть и установить', () => { dialogs.slice().forEach(d => d.close()); runJob('Установка @OSNAME@', 'install', 'install', [x.dev], () => dlg('@OSNAME@ установлена', 'Выньте флешку и нажмите «Перезагрузить».', [['Перезагрузить', () => call('power', 'reboot')]], { lock: true })); }, { red: 1 }]], { wide: true }), { i: x.usb ? 'usb' : 'storage', s: gb(x.size) + (x.win ? ' · Windows' : ''), stay: 1 }]), ['Отмена']], { wide: true });
}
const setUpdate = () => dlg('Обновление системы', 'Загружаются исправления безопасности и драйверы. Не выключайте ПК.', [['Обновить', () => runJob('Обновление', 'update', 'update', [], () => dlg('Система обновлена', 'Перезагрузите ПК, чтобы изменения вступили в силу.', [['Перезагрузить', () => call('power', 'reboot')], ['Позже']]))], ['Отмена']]);
async function playReg() {
  const d = dlg('Регистрация в Google Play', 'Получаю номер устройства…', [['Закрыть']], { wide: true });
  try { const id = await call('androidId'); d.set(`Google пускает в Play Маркет только зарегистрированные устройства. Это нужно сделать один раз:\n\n1. На телефоне или компьютере откройте google.com/android/uncertified\n2. Войдите в свой аккаунт Google и введите номер устройства:\n\n${id}\n\n3. Подождите 10–20 минут, затем перезапустите Android и войдите в Play Маркет.`, [['Готово']]); }
  catch (e) { d.set(String(e), [['Закрыть']]); }
}
function setAndroid() {
  if (S.info.android) return dlg('Android и Google Play', '«Домой» на пульте закрывает Android и возвращает в @OSNAME@.', [['Открыть Android', () => openApp(appById('android')), { i: 'android' }], ['Регистрация в Google Play', playReg, { i: 'shop' }], ['Закрыть']], { wide: true });
  dlg('Android и Google Play', 'Ставит Android (LineageOS через Waydroid) с сервисами Google и Play Маркетом. Нужны интернет, около 4 ГБ на диске; желательно 8 ГБ ОЗУ.\nФункция экспериментальная: часть приложений с защитой (банки, некоторые кинотеатры) на таких устройствах не запускается.', [['Установить', () => S.info.live ? dlg('Сначала установите систему', 'Android можно добавить только после установки @OSNAME@ на диск.', [['Закрыть']]) : runJob('Установка Android', 'androidjob', 'androidInstall', [], async () => { S.info = await call('info'); S.apps = await call('apps'); render(); setAndroid(); })], ['Отмена']], { wide: true });
}

/* ------------------------------------------------ заставка, события, запуск */
const saver = { on: false, show() { this.on = true; $('#saver').hidden = false; $('#shell').style.visibility = 'hidden'; this.tick(); }, hide() { if (!this.on) return; this.on = false; $('#saver').hidden = true; $('#shell').style.visibility = ''; wake(); },
  n: 0, tick() { const c = $('#saverclock'); c.classList.remove('in'); void c.offsetWidth; c.classList.add('in'); c.querySelector('b').textContent = clock(); c.querySelector('i').textContent = dateText(); c.style.left = 100 + Math.random() * 1100 + 'px'; c.style.top = 80 + Math.random() * 720 + 'px';
    const l = document.querySelectorAll('#saver .aur'), k = this.n++ % 2; l[k].className = 'aur a' + (Math.random() * 5 | 0); l[k].style.opacity = 1; l[1 - k].style.opacity = 0; } };
const wake = () => { idle = Date.now(); };
async function status() { const d = await call('status'); S.skew = d.epoch * 1000 - Date.now(); S.tzoff = d.tzoff; S.zone = d.zone; const ch = d.net != S.net; S.net = d.net; $('#clock').textContent = clock(); if (ch && !dialogs.length && !osk) render(); }
strata.event = (e, d) => {
  if (e == 'status') { S.skew = d.epoch * 1000 - Date.now(); S.tzoff = d.tzoff; S.zone = d.zone; if (d.net != S.net) { S.net = d.net; if (!dialogs.length && !osk && !over) render(); } }
  else if (e == 'thumb') { const m = S.media?.video.find(v => v.path == d.path); if (m) { m.thumb = d.thumb; m.dur ||= d.dur; const c = [...document.querySelectorAll('#main .vid')].find(x => x.dataset.k == d.path)?.firstChild; if (c) { c.style.backgroundImage = `url('${d.thumb}')`; c.innerHTML = `<div class="dur">${fmt(d.dur)}</div>`; } } }
  else if (e == 'volume') { const v = $('#volume'); if (v.hidden) { v.classList.remove('in'); void v.offsetWidth; v.classList.add('in'); } sfx('volume'); v.hidden = false; v.innerHTML = ic('sound') + `<div class="prog"><i style="width:${d.mute ? 0 : d.vol}%"></i></div>${d.mute ? 'Выкл' : d.vol + '%'}`; clearTimeout(v.t); v.t = setTimeout(() => v.hidden = true, 1800); }
  else if (e == 'remote') onRemote?.(d); else if (e == 'alert') strata.alert(d); else if (e == 'played') { wake(); $('#toast').hidden = true; S.media = null; if (S.page == 'home' || S.page == 'media') load(); } else job[e]?.(d);
};
setInterval(() => { const m = S.conf.idle ?? 10; if (Date.now() - idle > 4000) document.body.classList.add('idle'); if (m && !saver.on && !over && !dialogs.length && !osk && Date.now() - idle > m * 60000) saver.show(); }, 5000);
const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080), s = $('#stage').style; s.transform = `scale(${k})`; s.left = (innerWidth - 1920 * k) / 2 + 'px'; s.top = (innerHeight - 1080 * k) / 2 + 'px'; };
addEventListener('resize', fit); fit();
const under = e => e.target.closest?.('.f'); let mx = 0, my = 0;
document.addEventListener('mousemove', e => { if (Math.abs(e.screenX - mx) + Math.abs(e.screenY - my) < 2) return; mx = e.screenX; my = e.screenY; wake(); document.body.classList.remove('idle'); if (saver.on) return saver.hide(); const f = under(e); if (f && f != focus && layer().contains(f)) setFocus(f, false); });
document.addEventListener('click', e => { wake(); if (saver.on) return saver.hide(); const f = under(e); if (f && layer().contains(f)) { setFocus(f, false); fire(f); } else if (e.target.classList.contains('shade')) back(); });
document.addEventListener('contextmenu', e => { e.preventDefault(); const f = under(e); if (f && layer().contains(f)) { setFocus(f, false); fire(f, 'menu'); } });
document.addEventListener('wheel', e => { const b = e.target.closest?.('.opts'); if (b) b.scrollTop += e.deltaY; else { const p = $('#page'); if (p && !dialogs.length) { p._y = Math.max(0, Math.min((p._y || 0) + e.deltaY, Math.max(0, p.offsetHeight - 948))); p.style.transform = `translateY(${-p._y}px)`; } } });
render();
(async () => { let boot = false; try { [S.info, S.conf, S.apps] = await Promise.all([call('info'), call('settings'), call('apps')]); boot = await call('firstStart'); await status(); if (S.conf.mode) call('setMode', S.conf.mode.output, S.conf.mode.mode, false).catch(() => 0); } catch (e) { toast(e); }
  if (S.info.safe) document.body.classList.add('lite');
  document.body.classList.add('intro'); setTimeout(() => document.body.classList.remove('intro'), 2200); if (boot) sfx('boot');
  minute(); render(); load(); })();
