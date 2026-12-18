/* ציד העלים: מצגת + משחק כיתתי חי.
   מחשב הכיתה (בלי ?c=) מציג מצגת, ברקוד ולוח תוצאות.
   טלפון (עם ?c=CODE) הוא שחקן. התקשורת עוברת דרך שרת MQTT ציבורי וחינמי. */
{
const E = window.ECO;
const Q = E.questions;
const $ = id => document.getElementById(id);
const P = new URLSearchParams(location.search);
const code = (P.get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
let custom = P.get('broker');
if (custom && !/^wss?:\/\/[\w.:\-\/]+$/.test(custom)) custom = null;
const ROOT = 'ecoquest-il/v1/';

const rid = n => { const s = 'abcdefghijkmnpqrstuvwxyz23456789'; let o = ''; const r = crypto.getRandomValues(new Uint8Array(n)); for (const x of r) o += s[x % s.length]; return o; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 14);
const num = (v, max = 1e7) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0; };
const avi = v => num(v, 9);
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

/* ---------- ציורים ---------- */
const face = (x, y) => `<circle cx="${x - 12}" cy="${y}" r="8" fill="#fff"/><circle cx="${x + 12}" cy="${y}" r="8" fill="#fff"/><circle cx="${x - 10}" cy="${y + 1}" r="4" fill="#1b1b1b"/><circle cx="${x + 14}" cy="${y + 1}" r="4" fill="#1b1b1b"/><path d="M${x - 8} ${y + 13}q8 7 16 0" stroke="#1b1b1b" stroke-width="3" fill="none" stroke-linecap="round"/>`;
const AV = [
  `<path d="M50 24c0-11 7-18 18-20 0 11-7 18-18 20z" fill="#2fa35c"/><path d="M50 30v-8" stroke="#2a8a4f" stroke-width="3"/><circle cx="50" cy="62" r="34" fill="#5ccf7f"/>${face(50, 60)}`,
  `<path d="M50 6c12 22 34 40 34 58a34 34 0 0 1-68 0c0-18 22-36 34-58z" fill="#4aa8ff"/><ellipse cx="32" cy="58" rx="5" ry="9" fill="#fff" opacity=".5"/>${face(50, 64)}`,
  `<g fill="#ffb703">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="45" y="2" width="10" height="18" rx="5" transform="rotate(${a} 50 52)"/>`).join('')}</g><circle cx="50" cy="52" r="31" fill="#ffd23f"/>${face(50, 50)}`,
  `<rect x="39" y="4" width="22" height="13" rx="4" fill="#1f6feb"/><rect x="22" y="15" width="56" height="80" rx="20" fill="#7fd8d0"/><rect x="22" y="58" width="56" height="16" fill="#fff" opacity=".55"/>${face(50, 38)}`,
  `<path d="M22 82a18 18 0 0 1 2-36 24 24 0 0 1 46-6 20 20 0 0 1 10 42z" fill="#d7e8ff"/>${face(52, 60)}`,
  `<rect x="12" y="40" width="14" height="30" rx="7" fill="#3a9d5d"/><rect x="74" y="28" width="14" height="30" rx="7" fill="#3a9d5d"/><rect x="30" y="16" width="40" height="80" rx="20" fill="#47b26c"/><circle cx="50" cy="13" r="7" fill="#ff5d8f"/>${face(50, 46)}`,
  `<rect x="30" y="48" width="40" height="46" rx="15" fill="#f4e1c1"/><path d="M8 56a42 38 0 0 1 84 0z" fill="#ff4d4d"/><circle cx="30" cy="38" r="6" fill="#fff"/><circle cx="58" cy="28" r="7" fill="#fff"/><circle cx="76" cy="46" r="5" fill="#fff"/>${face(50, 70)}`,
  `<path d="M40 26 32 8M60 26l8-18" stroke="#222" stroke-width="3"/><circle cx="32" cy="8" r="4" fill="#222"/><circle cx="68" cy="8" r="4" fill="#222"/><ellipse cx="50" cy="60" rx="36" ry="34" fill="#ffd23f"/><path d="M17 72h66M27 85h46" stroke="#222" stroke-width="7"/>${face(50, 50)}`,
  `<path d="M76 58 96 40v36z" fill="#ff8a3d"/><ellipse cx="46" cy="58" rx="38" ry="30" fill="#ffa552"/>${face(40, 54)}`,
  `<g fill="#ff8fc6">${[0, 60, 120, 180, 240, 300].map(a => `<circle cx="50" cy="18" r="16" transform="rotate(${a} 50 52)"/>`).join('')}</g><circle cx="50" cy="52" r="27" fill="#ffe066"/>${face(50, 52)}`
];
const avatar = i => `<svg viewBox="0 0 100 100" aria-hidden="true">${AV[avi(i)]}</svg>`;
const LEAF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3C10 3 3 9 3 18c0 1 .2 2 .5 2.6C5 15 9 11 15 8.5 10 12 7.5 16 6.4 21.5c1 .3 2 .5 3 .5C17 22 21 14 21 3z" fill="currentColor"/></svg>';
const chest = (c, d) => `<svg viewBox="0 0 100 92" aria-hidden="true"><rect x="8" y="32" width="84" height="56" rx="9" fill="${c}"/><rect x="3" y="18" width="94" height="22" rx="7" fill="${d}"/><rect x="42" y="18" width="16" height="70" fill="#ffd23f"/><path d="M50 18c-10-16-28-14-22-2 4 6 14 4 22 2zm0 0c10-16 28-14 22-2-4 6-14 4-22 2z" fill="#ffd23f"/></svg>`;

/* ---------- חיבור לשרת ---------- */
function net(urls, h) {
  let client = null, idx = 0, up = false, gen = 0;
  const subs = new Set();
  function attempt() {
    const my = ++gen;
    const url = urls[idx % urls.length];
    let ok = false;
    const c = mqtt.connect(url, { clientId: 'eq_' + rid(10), clean: true, keepalive: 30, connectTimeout: 8000, reconnectPeriod: 2500, resubscribe: true });
    client = c;
    const t = setTimeout(() => { if (!ok && my === gen) { c.end(true); idx++; h.fail && h.fail(); attempt(); } }, 9000);
    c.on('connect', () => {
      ok = true; clearTimeout(t); up = true;
      if (subs.size) c.subscribe([...subs], { qos: 0 });
      h.up && h.up(idx % urls.length);
    });
    c.on('close', () => { if (up) { up = false; h.down && h.down(); } });
    c.on('error', () => {});
    c.on('message', (topic, buf) => {
      let d; try { d = JSON.parse(buf.toString()); } catch { return; }
      if (d && typeof d === 'object') h.msg(topic, d);
    });
  }
  attempt();
  return {
    sub(t) { subs.add(t); if (client && client.connected) client.subscribe(t, { qos: 0 }); },
    pub(t, d, retain) { if (client && client.connected) client.publish(t, JSON.stringify(d), { qos: 0, retain: !!retain }); },
    get up() { return up; }
  };
}

/* =====================================================================
   מחשב הכיתה
   ===================================================================== */
function host() {
  $('host').hidden = false;
  const stage = $('stage');
  const fit = () => stage.style.setProperty('--k', Math.min(innerWidth / 1600, innerHeight / 900));
  addEventListener('resize', fit); fit();

  /* --- שקופיות --- */
  const TOPICS = [
    ['אופנה מהירה', 'מה המחיר האמיתי של חולצה ב-30 ₪?', 'M16 6 8 10 4 20l7 3v19h26V23l7-3-4-10-8-4c-2 4-14 4-16 0z', true],
    ['טביעת רגל דיגיטלית', 'הענן הוא בעצם חוות שרתים שצורכות חשמל ומים', 'M14 36a8 8 0 0 1 0-16 12 12 0 0 1 22-2 9 9 0 0 1 0 18z'],
    ['מיקרופלסטיק', 'פלסטיק שכבר נמצא בדם, במים ובמלח', 'M20 4h8v6c6 2 8 6 8 12v20H12V22c0-6 2-10 8-12zM18 28h.1M26 34h.1M30 26h.1'],
    ['פסולת אלקטרונית', 'לאן נעלמים הטלפונים הישנים שלנו?', 'M15 4h18a2 2 0 0 1 2 2v36a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM21 38h6'],
    ['אוכל וסביבה', 'כשליש מהמזון בעולם הולך לאיבוד', 'M24 14c-6-6-16-2-16 10s8 20 16 16c8 4 16-4 16-16s-10-16-16-10zm0 0c0-6 4-9 7-10'],
    ['אקלים וגלי חום', 'איך ייראה הקיץ בישראל ב-2050?', 'M20 30V8a4 4 0 0 1 8 0v22a9 9 0 1 1-8 0zM24 16v18'],
    ['מים בישראל', 'מי ים שהפכו למי ברז, וים המלח שמתייבש', 'M24 4c6 10 14 18 14 26a14 14 0 0 1-28 0c0-8 8-16 14-26z']
  ];
  $('topics').innerHTML = TOPICS.map(([t, s, d, pick]) => `<div class="topic${pick ? ' pick' : ''}"><svg viewBox="0 0 48 48" fill="none" stroke="${pick ? '#10231b' : '#13644a'}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg><b>${t}</b><span>${s}</span></div>`).join('');
  const PLAN = [
    ['פתיחה', '5 דק׳', 5, 'בודקים את התווית על הבגד שלכם: מאיפה הוא הגיע וממה הוא עשוי?'],
    ['חקר', '15 דק׳', 15, 'המסע של זוג ג׳ינס: מהשדה, דרך המפעל והחנות, ועד הפח'],
    ['משחק', '10 דק׳', 10, 'ציד העלים: משחק חי בטלפונים'],
    ['דיון', '10 דק׳', 10, 'מה אפשר לעשות? יד שנייה, החלפות בגדים, תיקון'],
    ['אתגר', '5 דק׳', 5, 'שבוע שלם בלי לקנות בגד חדש']
  ];
  $('plan').innerHTML = PLAN.map(([h, m, w, t]) => `<div class="prow"><h3>${h}<small>${m}</small></h3><div class="pbar${h === 'משחק' ? ' game' : ''}"><i style="width:${w / 15 * 100}%"></i><span>${t}</span></div></div>`).join('');

  const slides = [...document.querySelectorAll('.slide')];
  let si = Math.min(num(sessionStorage.getItem('eq-slide')), slides.length - 1);
  function show(i) {
    si = Math.max(0, Math.min(slides.length - 1, i));
    slides.forEach((s, k) => s.classList.toggle('on', k === si));
    $('slideNo').textContent = (si + 1) + ' / ' + slides.length;
    $('notesText').textContent = slides[si].dataset.notes || '';
    try { sessionStorage.setItem('eq-slide', si); } catch {}
  }
  show(si);
  $('nextBtn').onclick = () => view === 'deck' ? (si === slides.length - 1 ? go('lobby') : show(si + 1)) : null;
  $('prevBtn').onclick = () => view === 'deck' && show(si - 1);
  $('notesBtn').onclick = () => { $('notes').hidden = !$('notes').hidden; };
  $('fsBtn').onclick = () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => {}); };
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (view !== 'deck') return;
    if (['ArrowLeft', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); si === slides.length - 1 ? go('lobby') : show(si + 1); }
    if (['ArrowRight', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); show(si - 1); }
    if (e.key === 'n' || e.key === 'N' || e.key === 'ן') $('notes').hidden = !$('notes').hidden;
  });

  /* --- מצב המשחק --- */
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem('eq-host')); } catch { return null; } })();
  const H = saved && saved.code ? saved : { code: rid(6).toUpperCase(), ph: 'lobby', r: 1, dur: 420, endAt: 0, ban: [] };
  const players = new Map();      // id -> {n,a,s,c,t,last}
  const qstat = {};               // qid -> [ok, bad]
  let feed = [];
  let view = 'deck';
  const saveH = () => { try { sessionStorage.setItem('eq-host', JSON.stringify(H)); } catch {} };
  saveH();
  const T = ROOT + H.code + '/';

  function joinUrl(b) {
    const u = new URL(location.href);
    u.search = ''; u.hash = '';
    u.searchParams.set('c', H.code);
    if (custom) u.searchParams.set('broker', custom); else u.searchParams.set('b', b);
    return u.toString();
  }
  function drawQR(b) {
    const url = joinUrl(b);
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    const svg = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    $('qr').innerHTML = svg; $('qrMini').innerHTML = svg;
    $('urlTxt').textContent = url;
  }
  $('codeTxt').textContent = H.code; $('codeMini').textContent = H.code;
  drawQR(0);

  const urls = custom ? [custom] : BROKERS;
  const N = net(urls, {
    up(b) {
      drawQR(b);
      $('netHost').textContent = 'מחובר. אפשר לסרוק'; $('netHost').className = 'net ok';
      publishState(); publishLb();
    },
    down() { $('netHost').textContent = 'החיבור נפל, מתחבר מחדש…'; $('netHost').className = 'net bad'; },
    fail() { $('netHost').textContent = 'אין חיבור לשרת המשחק. אם זה נמשך, חברו את המחשב לנקודה חמה מהטלפון ורעננו'; $('netHost').className = 'net bad'; },
    msg(topic, d) {
      const k = topic.slice(T.length);
      if (k.startsWith('p/')) {
        const id = k.slice(2).replace(/[^a-z0-9]/g, '').slice(0, 12);
        if (!id || H.ban.includes(id)) return;
        if (num(d.r) !== H.r) return;
        const n = cleanName(d.n); if (!n) return;
        const was = players.get(id);
        players.set(id, { n, a: avi(d.a), s: num(d.s), c: num(d.c, 9999), t: num(d.t, 9999), last: Date.now() });
        if (!was && view === 'lobby') renderLobby();
      } else if (k === 'ev') {
        if (num(d.r) !== H.r || H.ph !== 'play') return;
        addFeed(d);
      } else if (k === 'ans') {
        if (num(d.r) !== H.r) return;
        const q = Q.find(x => x.id === d.q); if (!q) return;
        const s = qstat[q.id] || (qstat[q.id] = [0, 0]);
        s[d.ok ? 0 : 1]++;
      }
    }
  });
  N.sub(T + 'p/+'); N.sub(T + 'ev'); N.sub(T + 'ans');

  const rem = () => Math.max(0, (H.endAt - Date.now()) / 1000);
  function publishState() { N.pub(T + 'state', { ph: H.ph, r: H.r, rem: H.ph === 'play' ? Math.round(rem()) : 0, ban: H.ban.slice(-40) }, true); }
  function sorted() { return [...players.entries()].filter(([id]) => !H.ban.includes(id)).sort((a, b) => b[1].s - a[1].s); }
  function publishLb() {
    const list = sorted().slice(0, 60).map(([i, p]) => ({ i, n: p.n, a: p.a, s: p.s }));
    N.pub(T + 'lb', { r: H.r, ph: H.ph, list }, true);
  }

  function addFeed(d) {
    const n = cleanName(d.n), vn = cleanName(d.vn), v = num(d.v);
    if (!n) return;
    let html = '';
    if (d.k === 'add') html = `<b>${esc(n)}</b> מצאו תיבה עם <b>${v}</b> עלים`;
    else if (d.k === 'dbl') html = `<b>${esc(n)}</b> הכפילו את העלים!`;
    else if (d.k === 'steal') html = `<b>${esc(n)}</b> לקחו <b>${v}</b> עלים מ${esc(vn)}`;
    else if (d.k === 'lose') html = `ל<b>${esc(n)}</b> נשרו ${v} עלים`;
    else return;
    feed.unshift(html); feed = feed.slice(0, 7);
    $('feed').innerHTML = feed.map(h => `<li>${h}</li>`).join('');
  }

  /* --- לובי --- */
  function lobbyPlayers() { const now = Date.now(); return [...players.entries()].filter(([id, p]) => now - p.last < 20000 && !H.ban.includes(id)); }
  function renderLobby() {
    const list = lobbyPlayers();
    $('pCount').textContent = list.length;
    $('lobbyPlayers').innerHTML = list.length ? list.map(([id, p]) => `<button class="pchip" data-ban="${esc(id)}" title="הסרה">${avatar(p.a)}<span>${esc(p.n)}</span></button>`).join('') : '<p class="empty">מחכים לשחקן הראשון…</p>';
  }
  $('lobbyPlayers').onclick = e => {
    const b = e.target.closest('[data-ban]'); if (!b) return;
    H.ban.push(b.dataset.ban); players.delete(b.dataset.ban); saveH(); publishState(); renderLobby();
  };
  document.querySelectorAll('[data-dur]').forEach(b => {
    b.classList.toggle('on', num(b.dataset.dur) === H.dur);
    b.onclick = () => { H.dur = num(b.dataset.dur); saveH(); document.querySelectorAll('[data-dur]').forEach(x => x.classList.toggle('on', x === b)); };
  });
  $('startBtn').onclick = () => {
    H.ph = 'play'; H.endAt = Date.now() + H.dur * 1000; saveH();
    for (const p of players.values()) { p.s = 0; p.c = 0; p.t = 0; }
    feed = []; $('feed').innerHTML = '';
    publishState(); go('live');
  };
  $('endNow').onclick = () => { H.endAt = Date.now(); finish(); };
  $('againBtn').onclick = () => {
    H.r++; H.ph = 'lobby'; H.endAt = 0; saveH();
    for (const p of players.values()) { p.s = 0; p.c = 0; p.t = 0; }
    for (const k in qstat) delete qstat[k];
    publishState(); publishLb(); go('lobby');
  };

  /* --- לוח תוצאות חי --- */
  const rows = new Map();
  function renderBoard() {
    const list = sorted();
    const max = Math.max(1, ...list.map(([, p]) => p.s));
    const top = list.slice(0, 10);
    const keep = new Set(top.map(([id]) => id));
    for (const [id, el] of rows) if (!keep.has(id)) { el.remove(); rows.delete(id); }
    top.forEach(([id, p], i) => {
      let el = rows.get(id);
      if (!el) {
        el = document.createElement('div'); el.className = 'row';
        el.innerHTML = `<span class="rk"></span>${avatar(p.a)}<div class="bar"><div class="fill"></div><span class="nm"></span></div><span class="sc"></span>`;
        el.style.top = (i * 60) + 'px';
        $('board').appendChild(el); rows.set(id, el);
      }
      el.style.top = (i * 60) + 'px';
      el.querySelector('.rk').textContent = i + 1;
      el.querySelector('.nm').textContent = p.n;
      el.querySelector('.sc').textContent = p.s;
      el.querySelector('.fill').style.width = Math.max(4, p.s / max * 100) + '%';
    });
    let c = 0, t = 0; for (const p of players.values()) { c += p.c; t += p.t; }
    $('liveCount').textContent = list.length;
    $('liveAcc').textContent = (t ? Math.round(c / t * 100) : 0) + '%';
  }

  /* --- סיום --- */
  function finish() {
    H.ph = 'end'; saveH(); publishState(); publishLb(); go('final');
  }
  function renderFinal() {
    const list = sorted();
    const pod = [list[1], list[0], list[2]];
    $('podium').innerHTML = pod.map((e, k) => {
      if (!e) return '<div class="pod"></div>';
      const place = [2, 1, 3][k];
      return `<div class="pod p${place}">${avatar(e[1].a)}<div class="pn">${esc(e[1].n)}</div><div class="blk">${place}<small>${e[1].s} עלים</small></div></div>`;
    }).join('');
    $('rest').innerHTML = list.slice(3, 15).map(([, p]) => `<li>${esc(p.n)} · ${p.s}</li>`).join('');
    $('rest').start = 4;
    $('rest').hidden = list.length < 4;
    let worst = null, wr = 2;
    for (const q of Q) {
      const s = qstat[q.id]; if (!s || s[0] + s[1] < 2) continue;
      const r = s[0] / (s[0] + s[1]); if (r < wr) { wr = r; worst = q; }
    }
    $('hardest').innerHTML = worst
      ? `<b>השאלה שהכי הפתיעה את הכיתה (${Math.round(wr * 100)}% צדקו)</b><p>${esc(worst.q)}</p>התשובה: <strong>${esc(worst.a[worst.ok])}</strong>. ${esc(worst.f)}`
      : '<b>לדיון</b><p>איזו עובדה מהמשחק הכי הפתיעה אתכם?</p>ומה דבר אחד שאפשר לשנות כבר השבוע?';
  }

  /* --- מעבר בין מסכים --- */
  function go(v) {
    if (v === 'lobby' && H.ph === 'play') v = 'live';
    if (v === 'lobby' && H.ph === 'end') v = 'final';
    view = v;
    for (const id of ['deck', 'lobby', 'live', 'final']) $(id).hidden = id !== v;
    $('ctrl').querySelectorAll('#prevBtn,#nextBtn,#slideNo,#notesBtn').forEach(x => x.hidden = v !== 'deck');
    if (v === 'lobby') renderLobby();
    if (v === 'live') renderBoard();
    if (v === 'final') renderFinal();
  }
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  go(H.ph === 'play' ? 'live' : H.ph === 'end' ? 'final' : 'deck');

  /* --- שעון --- */
  let tick = 0;
  setInterval(() => {
    tick++;
    if (H.ph === 'play') {
      const r = rem();
      $('timer').textContent = mmss(r);
      $('timer').classList.toggle('low', r <= 30);
      if (view === 'live') renderBoard();
      if (r <= 0) finish();
    }
    if (view === 'lobby' && tick % 3 === 0) renderLobby();
    if (tick % 2 === 0 && N.up) { publishState(); if (H.ph !== 'lobby') publishLb(); }
  }, 1000);
}

/* =====================================================================
   טלפון של תלמיד
   ===================================================================== */
function phone() {
  $('phone').hidden = false;
  document.title = 'ציד העלים · מצטרפים';
  const KEY = 'eq-p-' + code;
  const T = ROOT + code + '/';
  const me = Object.assign({ id: rid(10), n: '', a: Math.floor(Math.random() * 10), s: 0, c: 0, t: 0, r: 0, order: [], qi: 0 }, store.get(KEY) || {});
  const save = () => store.set(KEY, me);
  let hs = null;            // מצב מהמורה
  let lb = [];              // לוח תוצאות
  let endLocal = 0;         // מתי נגמר הזמן אצלי
  let solo = false;
  let screen = '';
  let busy = false;         // באמצע משוב/תיבה
  let lastPub = '';

  /* --- מסכים --- */
  function showScreen(s) {
    if (screen === s) return;
    screen = s;
    if (s !== 'pPlay') { busy = false; $('sheet').hidden = true; }
    for (const id of ['pJoin', 'pWait', 'pPlay', 'pEnd']) $(id).hidden = id !== s;
    if (s === 'pWait') { $('meBig').innerHTML = avatar(me.a); $('meName').textContent = me.n; }
    if (s === 'pPlay') { $('pMe').innerHTML = avatar(me.a) + `<span>${esc(me.n)}</span>`; askQ(); }
    if (s === 'pEnd') renderEnd();
  }
  function route() {
    if (!me.n) return showScreen('pJoin');
    if (solo) return showScreen(Date.now() < endLocal ? 'pPlay' : 'pEnd');
    if (!hs) return showScreen('pWait');
    if (hs.ph === 'lobby') return showScreen('pWait');
    if (hs.ph === 'play') return showScreen(Date.now() < endLocal ? 'pPlay' : 'pEnd');
    return showScreen('pEnd');
  }

  /* --- הצטרפות --- */
  $('avPick').innerHTML = AV.map((_, i) => `<button data-a="${i}" aria-label="${E.avatarNames[i]}">${avatar(i)}</button>`).join('');
  const markAv = () => $('avPick').querySelectorAll('button').forEach(b => b.classList.toggle('on', num(b.dataset.a) === me.a));
  markAv();
  $('avPick').onclick = e => { const b = e.target.closest('[data-a]'); if (b) { me.a = avi(b.dataset.a); markAv(); } };
  $('nameIn').value = me.n;
  $('joinBtn').onclick = () => {
    const n = cleanName($('nameIn').value);
    if (!n) { $('nameIn').focus(); $('nameIn').placeholder = 'צריך שם כדי להיכנס'; return; }
    me.n = n; save(); pubMe(true); route();
  };
  $('nameIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });

  /* --- רשת --- */
  if (!code) return;
  const b = num(P.get('b'), BROKERS.length - 1);
  const urls = custom ? [custom] : [BROKERS[b]];
  let failTimer = setTimeout(() => { if (!N.up) offerSolo(); }, 12000);
  const N = net(urls, {
    up() { $('netPhone').textContent = 'מחוברים למשחק של הכיתה'; $('soloBtn').hidden = true; pubMe(true); },
    down() { $('netPhone').textContent = 'החיבור נפל, מתחברים מחדש…'; },
    fail() {},
    msg(topic, d) {
      const k = topic.slice(T.length);
      if (k === 'state') onState(d);
      else if (k === 'lb') { if (num(d.r) === me.r && Array.isArray(d.list)) { lb = d.list.slice(0, 80).map(x => ({ i: String(x.i || '').slice(0, 12), n: cleanName(x.n), a: avi(x.a), s: num(x.s) })); if (screen === 'pEnd') renderEnd(); } }
      else if (k === 'hit/' + me.id) onHit(d);
    }
  });
  N.sub(T + 'state'); N.sub(T + 'lb'); N.sub(T + 'hit/' + me.id);

  function offerSolo() {
    if (N.up || hs) return;
    $('netPhone').textContent = 'לא מצליחים להתחבר למשחק של הכיתה. בדקו שיש אינטרנט, או שחקו לבד.';
    $('soloBtn').hidden = false;
  }
  $('soloBtn').onclick = () => { solo = true; endLocal = Date.now() + 300000; route(); };

  function onState(d) {
    const ban = Array.isArray(d.ban) ? d.ban : [];
    if (ban.includes(me.id)) {
      Object.assign(me, { id: rid(10), n: '', s: 0, c: 0, t: 0 }); save();
      N.sub(T + 'hit/' + me.id);
      $('joinMsg').textContent = 'המורה הסירו את השם. אפשר להיכנס שוב עם שם אחר.'; $('joinMsg').hidden = false; $('nameIn').value = '';
      screen = ''; route(); return;
    }
    const r = num(d.r);
    if (r !== me.r) { me.r = r; me.s = 0; me.c = 0; me.t = 0; save(); pubMe(true); }
    hs = { ph: ['lobby', 'play', 'end'].includes(d.ph) ? d.ph : 'lobby', r };
    if (hs.ph === 'play') endLocal = Date.now() + num(d.rem, 3600) * 1000;
    if (hs.ph === 'end') endLocal = 0;
    solo = false; $('soloBtn').hidden = true;
    clearTimeout(failTimer);
    route();
  }

  function pubMe(force) {
    if (!me.n || solo) return;
    const d = { n: me.n, a: me.a, s: me.s, c: me.c, t: me.t, r: me.r };
    const js = JSON.stringify(d);
    if (!force && js === lastPub) return;
    lastPub = js; N.pub(T + 'p/' + me.id, d);
  }
  setInterval(() => { lastPub = ''; pubMe(); }, 4000);

  function onHit(d) {
    if (num(d.r) !== me.r) return;
    const amt = Math.min(num(d.amt), me.s);
    if (!amt) return;
    me.s -= amt; save(); pubMe(); updTop();
    toast(`גניבה! ${cleanName(d.f) || 'מישהו'} לקחו מכם ${amt} עלים`);
  }
  function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3200); }

  /* --- שאלות --- */
  function nextIndex() {
    if (!Array.isArray(me.order) || me.order.length !== Q.length || me.qi >= Q.length) {
      me.order = Q.map((_, i) => i).sort(() => Math.random() - .5); me.qi = 0;
    }
    return me.order[me.qi++];
  }
  let cur = null;
  function updTop() { $('pScore').innerHTML = LEAF + '<span>' + me.s + '</span>'; }
  function askQ() {
    cur = Q[nextIndex()]; save();
    $('qTag').textContent = cur.t;
    $('qText').textContent = cur.q;
    const tf = cur.a.length === 2;
    $('ans').className = 'ans' + (tf ? ' tf' : '');
    $('ans').innerHTML = cur.a.map((a, i) => `<button data-i="${i}">${esc(a)}</button>`).join('');
    updTop();
  }
  $('ans').onclick = e => {
    const btn = e.target.closest('[data-i]'); if (!btn || busy || !cur) return;
    busy = true;
    const i = num(btn.dataset.i), ok = i === cur.ok;
    me.t++; if (ok) me.c++; save();
    if (!solo) N.pub(T + 'ans', { q: cur.id, ok, r: me.r });
    $('ans').querySelectorAll('button').forEach((b, k) => { b.classList.toggle('dim', k !== cur.ok); b.classList.toggle('right', k === cur.ok); });
    setTimeout(() => feedback(ok), 350);
  };

  /* --- תיבות הפתעה --- */
  const COLORS = [['#3a86ff', '#2257b8'], ['#ff4d6d', '#b8283f'], ['#22b573', '#137a4b']];
  function feedback(ok) {
    const sh = $('sheet');
    sh.className = 'sheet ' + (ok ? 'good' : 'bad'); sh.hidden = false;
    $('fbTitle').textContent = ok ? 'נכון!' : 'לא בדיוק…';
    $('fbFact').textContent = (ok ? '' : 'התשובה: ' + cur.a[cur.ok] + '. ') + cur.f;
    $('reveal').hidden = true; $('targets').hidden = true;
    if (ok) {
      $('chests').innerHTML = '<p>בחרו תיבה</p>' + COLORS.map((c, i) => `<button data-c="${i}" aria-label="תיבה ${i + 1}">${chest(c[0], c[1])}</button>`).join('');
      $('chests').hidden = false; $('nextQ').hidden = true;
    } else {
      $('chests').hidden = true; $('nextQ').hidden = false; $('nextQ').disabled = true;
      setTimeout(() => $('nextQ').disabled = false, 1200);
    }
  }
  function roll() {
    const others = lb.filter(x => x.i !== me.id && x.s > 0);
    const W = [['add', 10, 14], ['add', 20, 14], ['add', 30, 12], ['add', 50, 10], ['add', 100, 5], ['dbl', 0, 6], ['pct', 25, 8], ['lose', 25, 7], ['steal', 20, solo || !others.length ? 0 : 10], ['none', 0, 4]];
    for (let tries = 0; tries < 3; tries++) {
      let x = Math.random() * W.reduce((s, w) => s + w[2], 0);
      for (const w of W) { x -= w[2]; if (x <= 0) { if (me.s < 20 && ['dbl', 'pct', 'lose'].includes(w[0]) && tries < 2) break; return { k: w[0], v: w[1] }; } }
    }
    return { k: 'add', v: 20 };
  }
  function ev(d) { if (!solo) N.pub(T + 'ev', Object.assign({ n: me.n, a: me.a, r: me.r }, d)); }
  $('chests').onclick = e => {
    const btn = e.target.closest('[data-c]'); if (!btn || btn.dataset.done) return;
    $('chests').querySelectorAll('button').forEach(b => { b.dataset.done = 1; if (b !== btn) b.classList.add('gone'); });
    btn.classList.add('shake');
    setTimeout(() => open(roll()), 520);
  };
  function reveal(big, sub) { $('revBig').textContent = big; $('revSub').textContent = sub; $('reveal').hidden = false; }
  function open(o) {
    let v;
    if (o.k === 'add') { me.s += o.v; reveal('+' + o.v, 'עלים נכנסו לשק'); if (o.v >= 50) ev({ k: 'add', v: o.v }); }
    else if (o.k === 'dbl') { v = me.s; me.s *= 2; reveal('פי 2!', 'כל העלים שלכם הוכפלו'); ev({ k: 'dbl', v }); }
    else if (o.k === 'pct') { v = Math.max(5, Math.round(me.s * .25)); me.s += v; reveal('+25%', `קיבלתם עוד ${v} עלים`); }
    else if (o.k === 'lose') { v = Math.round(me.s * .25); me.s -= v; reveal('−25%', `אופס, נשרו לכם ${v} עלים`); if (v) ev({ k: 'lose', v }); }
    else if (o.k === 'steal') { reveal('גניבה!', 'בחרו ממי לקחת 20% מהעלים'); return pickTarget(); }
    else reveal('ריקה…', 'אין כלום בתיבה הזאת');
    after();
  }
  function pickTarget() {
    const others = lb.filter(x => x.i !== me.id && x.s > 0).slice(0, 8);
    if (!others.length) { me.s += 20; reveal('+20', 'אין ממי לגנוב, אז קיבלתם 20 עלים'); return after(); }
    $('targets').innerHTML = others.map(x => `<button data-t="${esc(x.i)}">${avatar(x.a)}<span>${esc(x.n)}<small>${x.s} עלים</small></span></button>`).join('');
    $('targets').hidden = false;
  }
  $('targets').onclick = e => {
    const btn = e.target.closest('[data-t]'); if (!btn) return;
    const t = lb.find(x => x.i === btn.dataset.t); if (!t) return;
    const amt = Math.max(1, Math.round(t.s * .2));
    $('targets').hidden = true;
    me.s += amt; t.s -= amt;
    N.pub(T + 'hit/' + t.i, { f: me.n, amt, r: me.r });
    ev({ k: 'steal', v: amt, vn: t.n });
    reveal('+' + amt, `לקחתם ${amt} עלים מ${t.n}`);
    after();
  };
  function after() {
    save(); pubMe(); updTop();
    $('nextQ').hidden = false; $('nextQ').disabled = true;
    setTimeout(() => $('nextQ').disabled = false, 700);
  }
  $('nextQ').onclick = () => {
    $('sheet').hidden = true; busy = false;
    if (screen === 'pPlay' && Date.now() < endLocal) askQ(); else route();
  };

  /* --- סיום --- */
  function renderEnd() {
    $('endAv').innerHTML = avatar(me.a);
    $('endScore').textContent = me.s;
    const i = lb.findIndex(x => x.i === me.id);
    $('endRank').textContent = solo ? 'שיחקתם לבד. כל הכבוד!' : i >= 0 ? `מקום ${i + 1} מתוך ${lb.length}` : '';
  }

  /* --- שעון --- */
  setInterval(() => {
    if (screen === 'pPlay') {
      const r = (endLocal - Date.now()) / 1000;
      $('pTime').textContent = mmss(r);
      $('pTime').classList.toggle('low', r <= 30);
      if (r <= 0) { $('sheet').hidden = true; busy = false; if (solo) showScreen('pEnd'); else route(); }
    }
  }, 500);

  route();
}

if (code) phone(); else host();
}
