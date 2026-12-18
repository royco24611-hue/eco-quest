/* ציד העלים: מצגת + משחק כיתתי חי.
   מחשב הכיתה (בלי ?c=) מציג מצגת, ברקוד ולוח תוצאות.
   טלפון (עם ?c=CODE) הוא שחקן. התקשורת עוברת דרך שרת MQTT ציבורי וחינמי.

   הודעות (כדי לחסוך בעומס על השרת הציבורי):
   - טלפון -> p/<id>: {n,a,s,c,t,r,l,e}. נשלחת רק כשיש שינוי (לכל היותר פעם ב-0.8 שנ׳), ועוד דופק כל 10 שנ׳.
     l = [מספר השאלה האחרונה, נכון?]. e = [מספר אירוע, סוג, ערך, מזהה הקורבן].
   - מחשב -> state (שמורה בשרת): {ph,r,rem,ban,list}. list = [[id, שם תצוגה, דמות, ניקוד], ...].
     נשלחת כל 2 שנ׳ כשיש שינוי, ולפחות כל 6 שנ׳.
   - גונב -> hit/<id>: {f,amt,r}. */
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
const cleanName = (s, max = 14) => String(s || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v, max = 1e7) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0; };
const avi = v => num(v, AV.length - 1);
const okId = s => typeof s === 'string' && /^[a-z0-9]{6,12}$/.test(s);
// "מ" או "ל" לפני שם: בשם באנגלית מוסיפים מקף (ל-Omer), והשם מבודד כדי שהכיוון לא יתבלבל
const pre = (p, n) => (/^[\u05d0-\u05ea]/.test(n) ? p : p + '-') + '<bdi>' + esc(n) + '</bdi>';
const mmss = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

/* ---------- סינון בסיסי של שמות גסים ---------- */
const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const fold = s => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u0591-\u05c7]/g, '').replace(/[ךםןףץ]/g, c => FINAL[c]).replace(/[013457@$!]/g, c => LEET[c]);
const squeeze = s => s.replace(/(.)\1+/g, '$1');
// חלקי מילים: נחסמים גם בתוך מילה ארוכה יותר
const BAD_PART = ['fuck', 'bitch', 'cunt', 'whore', 'slut', 'pussy', 'penis', 'vagina', 'porn', 'nigg', 'faggot', 'retard', 'hitler', 'asshole', 'bastard', 'dildo', 'bullshit', 'motherf', 'sharmut', 'sharmot', 'kusem', 'kusom', 'kusam', 'benzona',
  'שרמוט', 'זונה', 'בנזונ', 'בןזונ', 'מזדיינ', 'לזיינ', 'זיונ', 'כוסאמ', 'כוסעמ', 'כוסאח', 'כוסית', 'מניאק', 'מניוק', 'היטלר', 'נאצי', 'מפגר', 'מטומטמ', 'אידיוט', 'דביל'].map(fold);
// מילים שלמות: נחסמות רק כמילה בפני עצמה (כדי לא לחסום שמות כמו Shitrit או "אחראי")
const BAD_WORD = new Set(['shit', 'ass', 'dick', 'cock', 'sex', 'rape', 'fag', 'nazi', 'kus', 'zona', 'kys', 'tits', 'cum',
  'כוס', 'זין', 'תחת', 'חרא', 'זיין', 'סקס'].map(fold));
function rude(s) {
  const words = fold(s).split(/[^a-z\u05d0-\u05ea]+/).filter(Boolean);
  const j = words.join(''), sq = squeeze(j);
  return BAD_PART.some(w => j.includes(w) || (squeeze(w) === w && sq.includes(w))) || words.some(w => BAD_WORD.has(w) || BAD_WORD.has(squeeze(w)));
}

/* ---------- ציורים ---------- */
const face = (x, y) => `<circle cx="${x - 12}" cy="${y}" r="8" fill="#fff"/><circle cx="${x + 12}" cy="${y}" r="8" fill="#fff"/><circle cx="${x - 10}" cy="${y + 1}" r="4" fill="#1b1b1b"/><circle cx="${x + 14}" cy="${y + 1}" r="4" fill="#1b1b1b"/><path d="M${x - 8} ${y + 13}q8 7 16 0" stroke="#1b1b1b" stroke-width="3" fill="none" stroke-linecap="round"/>`;
const starPts = (cx, cy, R, r) => Array.from({ length: 10 }, (_, k) => { const a = (k * 36 - 90) * Math.PI / 180, d = k % 2 ? r : R; return (cx + d * Math.cos(a)).toFixed(1) + ' ' + (cy + d * Math.sin(a)).toFixed(1); }).join(' ');
// 30 דמויות מקוריות (ציורי SVG שנעשו לפרויקט). השמות נמצאים ב-data.js באותו סדר.
const AV = [
  // נבט
  `<path d="M50 24c0-11 7-18 18-20 0 11-7 18-18 20z" fill="#2fa35c"/><path d="M50 30v-8" stroke="#2a8a4f" stroke-width="3"/><circle cx="50" cy="62" r="34" fill="#5ccf7f"/>${face(50, 60)}`,
  // טיפה
  `<path d="M50 6c12 22 34 40 34 58a34 34 0 0 1-68 0c0-18 22-36 34-58z" fill="#4aa8ff"/><ellipse cx="32" cy="58" rx="5" ry="9" fill="#fff" opacity=".5"/>${face(50, 64)}`,
  // שמשי
  `<g fill="#ffb703">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="45" y="2" width="10" height="18" rx="5" transform="rotate(${a} 50 52)"/>`).join('')}</g><circle cx="50" cy="52" r="31" fill="#ffd23f"/>${face(50, 50)}`,
  // בקבוקי
  `<rect x="39" y="4" width="22" height="13" rx="4" fill="#1f6feb"/><rect x="22" y="15" width="56" height="80" rx="20" fill="#7fd8d0"/><rect x="22" y="58" width="56" height="16" fill="#fff" opacity=".55"/>${face(50, 38)}`,
  // ענני
  `<path d="M22 82a18 18 0 0 1 2-36 24 24 0 0 1 46-6 20 20 0 0 1 10 42z" fill="#d7e8ff"/>${face(52, 60)}`,
  // קקטוס
  `<rect x="12" y="40" width="14" height="30" rx="7" fill="#3a9d5d"/><rect x="74" y="28" width="14" height="30" rx="7" fill="#3a9d5d"/><rect x="30" y="16" width="40" height="80" rx="20" fill="#47b26c"/><circle cx="50" cy="13" r="7" fill="#ff5d8f"/>${face(50, 46)}`,
  // פטרי
  `<rect x="30" y="48" width="40" height="46" rx="15" fill="#f4e1c1"/><path d="M8 56a42 38 0 0 1 84 0z" fill="#ff4d4d"/><circle cx="30" cy="38" r="6" fill="#fff"/><circle cx="58" cy="28" r="7" fill="#fff"/><circle cx="76" cy="46" r="5" fill="#fff"/>${face(50, 70)}`,
  // דבורי
  `<path d="M40 26 32 8M60 26l8-18" stroke="#222" stroke-width="3"/><circle cx="32" cy="8" r="4" fill="#222"/><circle cx="68" cy="8" r="4" fill="#222"/><ellipse cx="50" cy="60" rx="36" ry="34" fill="#ffd23f"/><path d="M17 72h66M27 85h46" stroke="#222" stroke-width="7"/>${face(50, 50)}`,
  // דגדג
  `<path d="M76 58 96 40v36z" fill="#ff8a3d"/><ellipse cx="46" cy="58" rx="38" ry="30" fill="#ffa552"/>${face(40, 54)}`,
  // פרחי
  `<g fill="#ff8fc6">${[0, 60, 120, 180, 240, 300].map(a => `<circle cx="50" cy="18" r="16" transform="rotate(${a} 50 52)"/>`).join('')}</g><circle cx="50" cy="52" r="27" fill="#ffe066"/>${face(50, 52)}`,
  // צבצב (צב ים)
  `<g fill="#3a9d5d"><ellipse cx="17" cy="62" rx="13" ry="7" transform="rotate(-25 17 62)"/><ellipse cx="83" cy="62" rx="13" ry="7" transform="rotate(25 83 62)"/><ellipse cx="27" cy="90" rx="10" ry="6" transform="rotate(30 27 90)"/><ellipse cx="73" cy="90" rx="10" ry="6" transform="rotate(-30 73 90)"/></g><ellipse cx="50" cy="70" rx="34" ry="24" fill="#2f7f4f"/><path d="M50 64l11 6v12l-11 6-11-6V70z" fill="#58b77a"/><circle cx="26" cy="74" r="6" fill="#58b77a"/><circle cx="74" cy="74" r="6" fill="#58b77a"/><circle cx="50" cy="34" r="25" fill="#8fd694"/>${face(50, 33)}`,
  // ינשופי (ינשוף)
  `<path d="M24 32 18 8l22 16zM76 32l6-24-22 16z" fill="#8a5a2b"/><ellipse cx="50" cy="58" rx="36" ry="38" fill="#a0703c"/><ellipse cx="50" cy="74" rx="22" ry="20" fill="#e8c48c"/><path d="M40 74q5 4 10 0M50 82q5 4 10 0" stroke="#c99a5b" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="38" cy="46" r="13" fill="#f6e3bf"/><circle cx="62" cy="46" r="13" fill="#f6e3bf"/>${face(50, 46)}<path d="M50 56l-4-6h8z" fill="#ff9f1c"/>`,
  // דוקרני (קיפוד)
  `<g fill="#6b4626">${[-75, -50, -25, 0, 25, 50, 75].map(a => `<path d="M50 4 60 34H40z" transform="rotate(${a} 50 60)"/>`).join('')}</g><circle cx="50" cy="60" r="32" fill="#7a5230"/><ellipse cx="50" cy="67" rx="27" ry="24" fill="#f1d3a6"/>${face(50, 62)}<circle cx="50" cy="70" r="3" fill="#1b1b1b"/>`,
  // קרקור (צפרדע)
  `<circle cx="38" cy="34" r="14" fill="#5cc06b"/><circle cx="62" cy="34" r="14" fill="#5cc06b"/><ellipse cx="50" cy="64" rx="40" ry="30" fill="#5cc06b"/><ellipse cx="50" cy="78" rx="24" ry="13" fill="#a8e6a3"/><circle cx="23" cy="60" r="5" fill="#ff8fa3" opacity=".7"/><circle cx="77" cy="60" r="5" fill="#ff8fa3" opacity=".7"/>${face(50, 34)}`,
  // שבלולי (שבלול)
  `<rect x="6" y="80" width="88" height="14" rx="7" fill="#b5e48c"/><circle cx="34" cy="58" r="28" fill="#ff9f43"/><path d="M30 58a4 4 0 1 1 8 0a8 8 0 1 1-16 0a12 12 0 1 1 24 0a16 16 0 1 1-32 0" fill="none" stroke="#c46a1b" stroke-width="4" stroke-linecap="round"/><path d="M62 34 56 12M84 34l6-22" stroke="#9fd27a" stroke-width="4" stroke-linecap="round"/><circle cx="56" cy="11" r="5" fill="#9fd27a"/><circle cx="90" cy="11" r="5" fill="#9fd27a"/><rect x="52" y="30" width="42" height="58" rx="21" fill="#b5e48c"/>${face(73, 50)}`,
  // נקודי (פרת משה רבנו)
  `<path d="M40 24 30 7M60 24l10-17" stroke="#1b1b1b" stroke-width="3" stroke-linecap="round"/><circle cx="30" cy="7" r="4" fill="#1b1b1b"/><circle cx="70" cy="7" r="4" fill="#1b1b1b"/><circle cx="50" cy="34" r="18" fill="#1b1b1b"/><circle cx="50" cy="60" r="36" fill="#ff4d4d"/><g fill="#1b1b1b"><circle cx="21" cy="56" r="6"/><circle cx="79" cy="56" r="6"/><circle cx="30" cy="80" r="6"/><circle cx="70" cy="80" r="6"/><circle cx="50" cy="87" r="5"/></g>${face(50, 56)}`,
  // פרפרי (פרפר)
  `<g fill="#b57bff"><ellipse cx="23" cy="34" rx="20" ry="22" transform="rotate(-20 23 34)"/><ellipse cx="77" cy="34" rx="20" ry="22" transform="rotate(20 77 34)"/></g><g fill="#ff8fc6"><ellipse cx="27" cy="76" rx="16" ry="15"/><ellipse cx="73" cy="76" rx="16" ry="15"/></g><g fill="#fff" opacity=".55"><circle cx="19" cy="30" r="6"/><circle cx="81" cy="30" r="6"/></g><path d="M44 32q-6-18-14-24M56 32q6-18 14-24" stroke="#5a3d8a" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="50" cy="55" r="24" fill="#ffe0f0"/>${face(50, 55)}`,
  // שפריץ (לווייתן)
  `<path d="M50 6v16M38 10l6 12M62 10l-6 12" stroke="#7fd8ff" stroke-width="5" stroke-linecap="round"/><path d="M80 60 96 44 91 63 98 80z" fill="#2f6fd6"/><path d="M10 62a40 32 0 0 1 80 0c0 16-18 26-40 26S10 78 10 62z" fill="#3a86ff"/><path d="M16 70q34 26 68 0q-34 10-68 0z" fill="#bfe1ff"/>${face(42, 55)}`,
  // תמני (תמנון)
  `<g stroke="#a96cff" stroke-width="10" stroke-linecap="round" fill="none"><path d="M26 62q-10 14-2 28"/><path d="M41 66q-4 16 2 26"/><path d="M59 66q4 16-2 26"/><path d="M74 62q10 14 2 28"/></g><path d="M16 56a34 36 0 0 1 68 0c0 10-8 14-34 14S16 66 16 56z" fill="#a96cff"/><g fill="#d2b0ff"><circle cx="30" cy="30" r="4"/><circle cx="72" cy="28" r="5"/></g>${face(50, 46)}`,
  // כוכבי (כוכב ים)
  `<polygon points="${starPts(50, 56, 43, 22)}" fill="#ff9f1c" stroke="#ff9f1c" stroke-width="10" stroke-linejoin="round"/><g fill="#ffd29a"><circle cx="50" cy="24" r="3"/><circle cx="22" cy="46" r="3"/><circle cx="78" cy="46" r="3"/><circle cx="32" cy="81" r="3"/><circle cx="68" cy="81" r="3"/></g>${face(50, 54)}`,
  // מדוזי (מדוזה)
  `<g stroke="#ffc2e2" stroke-width="5" stroke-linecap="round" fill="none"><path d="M30 62q-6 12 2 30"/><path d="M44 64q6 14-2 28"/><path d="M56 64q-6 14 2 28"/><path d="M70 62q6 12-2 30"/></g><path d="M14 58a36 40 0 0 1 72 0q-6 8-12 0-6 8-12 0-6 8-12 0-6 8-12 0-6 8-12 0-6 8-12 0z" fill="#ff8fc6"/><ellipse cx="32" cy="34" rx="6" ry="9" fill="#fff" opacity=".45"/>${face(50, 44)}`,
  // זיקי (זיקית)
  `<path d="M74 70c14 0 20 8 20 15s-7 11-12 8-3-10 3-9" fill="none" stroke="#7bd389" stroke-width="10" stroke-linecap="round"/><path d="M30 82v12M58 82v12" stroke="#5aa86a" stroke-width="8" stroke-linecap="round"/><path d="M8 56c0-22 20-34 42-34 20 0 30 16 30 34 0 18-16 30-36 30C22 86 8 74 8 56z" fill="#7bd389"/><path d="M26 26q10-16 24-12 12-2 18 10" fill="#5aa86a"/><g fill="#5aa86a"><circle cx="64" cy="60" r="4"/><circle cx="70" cy="72" r="3"/><circle cx="55" cy="76" r="3"/></g>${face(36, 52)}`,
  // אלוני (עץ)
  `<rect x="42" y="66" width="16" height="30" rx="5" fill="#8b5a2b"/><g fill="#3fae5a"><circle cx="27" cy="54" r="20"/><circle cx="73" cy="54" r="20"/><circle cx="50" cy="40" r="32"/></g><circle cx="36" cy="22" r="6" fill="#62c97b"/>${face(50, 44)}`,
  // בלוטי (בלוט)
  `<path d="M50 6v12" stroke="#6b4423" stroke-width="5" stroke-linecap="round"/><ellipse cx="50" cy="62" rx="30" ry="32" fill="#e0a96d"/><path d="M12 40a38 22 0 0 1 76 0c0 6-6 8-38 8S12 46 12 40z" fill="#8b5a2b"/><path d="M26 30h48M18 39h64" stroke="#6b4423" stroke-width="3" opacity=".6" stroke-linecap="round"/>${face(50, 64)}`,
  // אבוקי (אבוקדו)
  `<path d="M50 6c16 0 24 16 26 32 8 10 14 20 14 34a40 26 0 0 1-80 0c0-14 6-24 14-34 2-16 10-32 26-32z" fill="#3f7d3a"/><path d="M50 13c12 0 18 13 20 27 7 9 12 18 12 31a32 20 0 0 1-64 0c0-13 5-22 12-31 2-14 8-27 20-27z" fill="#cde89a"/><circle cx="50" cy="75" r="13" fill="#a0612b"/><circle cx="46" cy="71" r="4" fill="#c98b4f"/>${face(50, 44)}`,
  // רימוני (רימון)
  `<path d="M40 23 37 8l8 7 5-9 5 9 8-7-3 15z" fill="#c1121f"/><circle cx="50" cy="58" r="37" fill="#e63946"/><ellipse cx="31" cy="42" rx="7" ry="10" fill="#fff" opacity=".3" transform="rotate(30 31 42)"/>${face(50, 58)}`,
  // טיחטיח (אבטיח)
  `<path d="M6 36h88a44 44 0 0 1-88 0z" fill="#2a9d4b"/><path d="M10 36h80a40 40 0 0 1-80 0z" fill="#b7e4a8"/><path d="M14 36h72a36 36 0 0 1-72 0z" fill="#ff5d73"/><g fill="#2b2b2b"><ellipse cx="24" cy="46" rx="2.5" ry="4"/><ellipse cx="76" cy="46" rx="2.5" ry="4"/><ellipse cx="33" cy="62" rx="2.5" ry="4"/><ellipse cx="67" cy="62" rx="2.5" ry="4"/><ellipse cx="50" cy="66" rx="2.5" ry="4"/></g>${face(50, 46)}`,
  // ירחי (ירח)
  `<g fill="#ffd23f"><path d="M14 12l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="M87 76l2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/></g><circle cx="50" cy="52" r="36" fill="#f3efc6"/><g fill="#ddd69a"><circle cx="29" cy="38" r="6"/><circle cx="71" cy="72" r="7"/><circle cx="67" cy="30" r="4"/><circle cx="32" cy="74" r="4"/></g>${face(50, 54)}`,
  // קרחי (קוביית קרח נמסה)
  `<ellipse cx="50" cy="91" rx="40" ry="7" fill="#7fd8ff"/><rect x="18" y="18" width="64" height="66" rx="14" fill="#c9f1ff"/><path d="M28 28h18M28 38h8" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M12 50c0 5 4 8 4 11a4 4 0 0 1-8 0c0-3 4-6 4-11z" fill="#7fd8ff"/><path d="M78 84c0 3 3 5 3 7a3 3 0 0 1-6 0c0-2 3-4 3-7z" fill="#9fe3ff"/>${face(50, 54)}`,
  // מחזורי (פח מחזור)
  `<rect x="40" y="6" width="20" height="9" rx="4" fill="#178a57"/><rect x="14" y="13" width="72" height="15" rx="6" fill="#178a57"/><path d="M20 30h60l-6 62H26z" fill="#22b573"/><path d="M50 88c-11-4-11-15 0-21 11 6 11 17 0 21z" fill="#fff"/><path d="M50 88v-14" stroke="#22b573" stroke-width="2.5" stroke-linecap="round"/>${face(50, 50)}`
];
const avatar = i => `<svg viewBox="0 0 100 100" aria-hidden="true">${AV[avi(i)]}</svg>`;
const LEAF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3C10 3 3 9 3 18c0 1 .2 2 .5 2.6C5 15 9 11 15 8.5 10 12 7.5 16 6.4 21.5c1 .3 2 .5 3 .5C17 22 21 14 21 3z" fill="currentColor"/></svg>';
const chest = (c, d) => `<svg viewBox="0 0 100 92" aria-hidden="true"><rect x="8" y="32" width="84" height="56" rx="9" fill="${c}"/><rect x="3" y="18" width="94" height="22" rx="7" fill="${d}"/><rect x="42" y="18" width="16" height="70" fill="#ffd23f"/><path d="M50 18c-10-16-28-14-22-2 4 6 14 4 22 2zm0 0c10-16 28-14 22-2-4 6-14 4-22 2z" fill="#ffd23f"/></svg>`;

/* ---------- חיבור לשרת ---------- */
function net(urls, h) {
  let client = null, idx = 0, up = false, gen = 0, ended = false;
  const subs = new Set();
  function attempt() {
    if (ended) return;
    const my = ++gen;
    const url = urls[idx % urls.length];
    let ok = false;
    // זמן המתנה אקראי לחיבור מחדש, כדי ש-40 טלפונים לא יתחברו כולם באותה שנייה אחרי נפילה
    const c = mqtt.connect(url, { clientId: 'eq_' + rid(10), clean: true, keepalive: 30, connectTimeout: 8000, reconnectPeriod: 2500 + Math.floor(Math.random() * 1500), resubscribe: true });
    client = c;
    const t = setTimeout(() => { if (!ok && my === gen && !ended) { c.end(true); idx++; h.fail && h.fail(); attempt(); } }, 9000);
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
    unsub(t) { subs.delete(t); if (client && client.connected) client.unsubscribe(t); },
    pub(t, d, retain) { if (client && client.connected) client.publish(t, JSON.stringify(d), { qos: 0, retain: !!retain }); },
    end() { ended = true; up = false; if (client) client.end(true); },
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

  /* --- מצב המשחק (נשמר כדי ששום דבר לא יאבד ברענון) --- */
  const ss = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const saved = ss.get('eq-host');
  const H = saved && saved.code ? saved : { code: rid(6).toUpperCase(), ph: 'lobby', r: 1, dur: 420, endAt: 0, ban: [] };
  if (!Array.isArray(H.ban)) H.ban = [];
  const players = new Map();      // id -> {raw, n (שם תצוגה), a, s, c, t, e, last}
  const qstat = {};               // qid -> [נכון, לא נכון]
  const PS = ss.get('eq-pl');
  if (PS && PS.code === H.code && Array.isArray(PS.list)) {
    const seen = Date.now() - 10000;
    for (const x of PS.list) if (Array.isArray(x) && okId(x[0])) players.set(x[0], { raw: cleanName(x[1]), n: cleanName(x[2], 18), a: avi(x[3]), s: num(x[4]), c: num(x[5], 9999), t: num(x[6], 9999), e: num(x[7]), last: seen });
    if (PS.qs && typeof PS.qs === 'object') for (const q of Q) if (Array.isArray(PS.qs[q.id])) qstat[q.id] = [num(PS.qs[q.id][0]), num(PS.qs[q.id][1])];
  }
  let feed = [];
  let view = 'deck';
  let dirty = true, plDirty = false, finalDirty = false, lastPubAt = 0;
  const saveH = () => ss.set('eq-host', H);
  const savePl = () => ss.set('eq-pl', { code: H.code, list: [...players].map(([id, p]) => [id, p.raw, p.n, p.a, p.s, p.c, p.t, p.e]), qs: qstat });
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

  /* --- שמות: בלי כפילויות ובלי מילים גסות --- */
  function uniqueName(id, raw) {
    const taken = new Set();
    for (const [k, q] of players) if (k !== id && q.n) taken.add(q.n.toLowerCase());
    let n = raw, i = 2;
    while (taken.has(n.toLowerCase())) n = raw + ' ' + i++;
    return n;
  }
  function ban(id) {
    if (!H.ban.includes(id)) H.ban.push(id);
    players.delete(id); saveH(); plDirty = true; dirty = true;
    publishState();
    if (view === 'lobby') renderLobby();
  }

  const urls = custom ? [custom] : BROKERS;
  const N = net(urls, {
    up(b) {
      drawQR(b);
      $('netHost').textContent = 'מחובר. אפשר לסרוק'; $('netHost').className = 'net ok';
      publishState();
    },
    down() { $('netHost').textContent = 'החיבור נפל, מתחבר מחדש…'; $('netHost').className = 'net bad'; },
    fail() { $('netHost').textContent = 'אין חיבור לשרת המשחק. אם זה נמשך, חברו את המחשב לנקודה חמה מהטלפון ורעננו'; $('netHost').className = 'net bad'; },
    msg(topic, d) {
      const k = topic.slice(T.length);
      if (!k.startsWith('p/')) return;
      const id = k.slice(2);
      if (!okId(id) || H.ban.includes(id)) return;
      if (num(d.r) !== H.r) return;
      const raw = cleanName(d.n); if (!raw) return;
      if (rude(raw)) return ban(id);
      let p = players.get(id);
      const isNew = !p;
      if (isNew) { p = { raw: '', n: '', a: 0, s: 0, c: 0, t: 0, e: 0, last: 0 }; players.set(id, p); }
      let changed = isNew;
      if (p.raw !== raw) { p.raw = raw; p.n = uniqueName(id, raw); changed = true; }
      const a = avi(d.a), s = num(d.s), c = num(d.c, 9999), t = num(d.t, 9999);
      // סטטיסטיקה ל"שאלה שהכי הפתיעה": כל תשובה חדשה נספרת פעם אחת
      if (t > p.t && Array.isArray(d.l)) {
        const q = Q[num(d.l[0], Q.length - 1)];
        if (q) { const st = qstat[q.id] || (qstat[q.id] = [0, 0]); st[d.l[1] ? 0 : 1]++; }
      }
      // אירוע ל"קורה עכשיו": מוצג פעם אחת לפי מספר רץ
      if (Array.isArray(d.e)) {
        const seq = num(d.e[0]);
        if (seq > p.e) { if (!isNew && H.ph === 'play') addFeed(p.n, d.e); p.e = seq; }
      }
      if (a !== p.a || s !== p.s || c !== p.c || t !== p.t) changed = true;
      Object.assign(p, { a, s, c, t, last: Date.now() });
      if (changed) { dirty = true; plDirty = true; if (H.ph === 'end') finalDirty = true; }
      if (isNew && view === 'lobby') renderLobby();
    }
  });
  N.sub(T + 'p/+');

  const rem = () => Math.max(0, (H.endAt - Date.now()) / 1000);
  function sorted() { return [...players.entries()].filter(([id]) => !H.ban.includes(id)).sort((a, b) => b[1].s - a[1].s); }
  function publishState() {
    const list = sorted().slice(0, 80).map(([i, p]) => [i, p.n, p.a, p.s]);
    N.pub(T + 'state', { ph: H.ph, r: H.r, rem: H.ph === 'play' ? Math.round(rem()) : 0, ban: H.ban.slice(-40), list }, true);
    lastPubAt = Date.now(); dirty = false;
  }

  function addFeed(n, e) {
    const k = e[1], v = num(e[2]);
    let html = '';
    if (k === 'add') html = `<b><bdi>${esc(n)}</bdi></b> מצאו תיבה עם <b>${v}</b> עלים`;
    else if (k === 'dbl') html = `<b><bdi>${esc(n)}</bdi></b> הכפילו את העלים!`;
    else if (k === 'steal') { const vp = players.get(String(e[3])); html = `<b><bdi>${esc(n)}</bdi></b> לקחו <b>${v}</b> עלים ${pre('מ', vp ? vp.n : 'שחקן אחר')}`; }
    else if (k === 'lose') html = `<b>${pre('ל', n)}</b> נשרו ${v} עלים`;
    else return;
    feed.unshift(html); feed = feed.slice(0, 7);
    $('feed').innerHTML = feed.map(h => `<li>${h}</li>`).join('');
  }

  /* --- לובי: גריד שמתכווץ לפי מספר השחקנים --- */
  const chips = new Map();
  function lobbyPlayers() { const now = Date.now(); return [...players.entries()].filter(([id, p]) => now - p.last < 30000 && !H.ban.includes(id)); }
  function renderLobby() {
    const list = lobbyPlayers();
    $('pCount').textContent = list.length;
    const box = $('lobbyPlayers');
    const keep = new Set(list.map(([id]) => id));
    for (const [id, el] of chips) if (!keep.has(id)) { el.remove(); chips.delete(id); }
    for (const [id, p] of list) {
      let el = chips.get(id);
      if (!el) { el = document.createElement('button'); el.className = 'pchip'; el.dataset.ban = id; el.title = 'הסרה'; box.appendChild(el); chips.set(id, el); }
      const sig = p.n + '|' + p.a;
      if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = avatar(p.a) + `<span>${esc(p.n)}</span>`; }
    }
    $('lobbyEmpty').hidden = list.length > 0;
    for (const t of ['d1', 'd2', 'd3', 'd4', 'd5']) { box.className = 'players ' + t; if (box.scrollHeight <= box.clientHeight + 1) break; }
  }
  $('lobbyPlayers').onclick = e => { const b = e.target.closest('[data-ban]'); if (b) ban(b.dataset.ban); };
  document.querySelectorAll('[data-dur]').forEach(b => {
    b.classList.toggle('on', num(b.dataset.dur) === H.dur);
    b.onclick = () => { H.dur = num(b.dataset.dur); saveH(); document.querySelectorAll('[data-dur]').forEach(x => x.classList.toggle('on', x === b)); };
  });
  function resetScores() { for (const p of players.values()) { p.s = 0; p.c = 0; p.t = 0; } plDirty = true; }
  $('startBtn').onclick = () => {
    // מי שלא נראה כבר דקה (סגר את הדף) לא נכנס לטבלה. אם יחזור, יתווסף מחדש.
    const now = Date.now();
    for (const [id, p] of players) if (now - p.last > 60000) players.delete(id);
    H.ph = 'play'; H.endAt = now + H.dur * 1000; saveH();
    resetScores();
    feed = []; $('feed').innerHTML = '';
    publishState(); go('live');
  };
  $('endNow').onclick = () => { H.endAt = Date.now(); finish(); };
  $('againBtn').onclick = () => {
    H.r++; H.ph = 'lobby'; H.endAt = 0; saveH();
    resetScores();
    for (const k in qstat) delete qstat[k];
    publishState(); go('lobby');
  };

  /* --- לוח תוצאות חי: 10 המובילים בגדול, וכל תלמיד רואה את המקום שלו בטלפון --- */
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
        el.innerHTML = `<span class="rk"></span><span class="av"></span><span class="nm"></span><div class="bar"><div class="fill"></div></div><span class="sc"></span>`;
        el.style.top = (i * 60) + 'px';
        $('board').appendChild(el); rows.set(id, el);
      }
      el.classList.toggle('first', i === 0);
      el.style.top = (i * 60) + 'px';
      el.querySelector('.rk').textContent = i + 1;
      if (el.dataset.a !== String(p.a)) { el.dataset.a = p.a; el.querySelector('.av').innerHTML = avatar(p.a); }
      el.querySelector('.nm').textContent = p.n;
      el.querySelector('.sc').textContent = p.s;
      el.querySelector('.fill').style.width = Math.max(3, p.s / max * 100) + '%';
    });
    let c = 0, t = 0; for (const p of players.values()) { c += p.c; t += p.t; }
    $('liveCount').textContent = list.length;
    $('liveAcc').textContent = (t ? Math.round(c / t * 100) : 0) + '%';
  }

  /* --- סיום --- */
  function finish() {
    H.ph = 'end'; saveH(); publishState(); go('final');
  }
  let finalSig = '';
  function renderFinal() {
    const list = sorted();
    const sig = list.slice(0, 18).map(([id, p]) => id + p.s + p.n).join() + '|' + list.length;
    if (sig !== finalSig) {
      finalSig = sig;
      const pod = [list[1], list[0], list[2]];
      $('podium').innerHTML = pod.map((e, k) => {
        if (!e) return '<div class="pod"></div>';
        const place = [2, 1, 3][k];
        return `<div class="pod p${place}">${avatar(e[1].a)}<div class="pn">${esc(e[1].n)}</div><div class="blk">${place}<small>${e[1].s} עלים</small></div></div>`;
      }).join('');
      $('rest').innerHTML = list.slice(3, 18).map(([, p]) => `<li><span>${esc(p.n)}</span> <b>${p.s}</b></li>`).join('');
      $('rest').start = 4;
      $('rest').hidden = list.length < 4;
      $('finalCount').textContent = list.length > 18 ? `${list.length} שחקנים. כל אחד רואה בטלפון באיזה מקום סיים.` : '';
    }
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
    if (v === 'final') { finalSig = ''; renderFinal(); }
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
    if (view === 'lobby' && tick % 2 === 0) renderLobby();
    if (view === 'final' && finalDirty) { finalDirty = false; renderFinal(); }
    if (N.up) { const age = Date.now() - lastPubAt; if ((dirty && age >= 2000) || age >= 6000) publishState(); }
    if (plDirty) { plDirty = false; savePl(); }
  }, 1000);
}

/* =====================================================================
   טלפון של תלמיד
   ===================================================================== */
function phone() {
  $('phone').hidden = false;
  document.title = 'ציד העלים · מצטרפים';
  const KEY = 'eq-p-' + code, TABK = 'eq-tab-' + code, TAB = rid(8);
  const me = Object.assign({ id: rid(10), n: '', a: Math.floor(Math.random() * AV.length), s: 0, c: 0, t: 0, r: 0, order: [], qi: 0, e: 0, l: null, ev: null }, store.get(KEY) || {});
  if (!okId(me.id)) me.id = rid(10);
  me.a = avi(me.a);
  let dead = false;                // המשחק נפתח בכרטיסייה אחרת באותו טלפון
  const save = () => { if (!dead) store.set(KEY, me); };
  let N = null;
  let hs = null;            // מצב מהמורה
  let lb = [];              // לוח תוצאות
  let endLocal = 0;         // מתי נגמר הזמן אצלי
  let solo = false;
  let screen = '';
  let busy = false;         // באמצע משוב/תיבה
  const over = () => Date.now() >= endLocal;

  // שתי כרטיסיות עם אותו שחקן היו נלחמות על הניקוד. הכרטיסייה החדשה מנצחת.
  store.set(TABK, TAB);
  addEventListener('storage', e => { if (e.key === TABK && e.newValue && e.newValue !== JSON.stringify(TAB)) gone(); });
  function gone() { if (dead) return; dead = true; if (N) N.end(); showScreen('pGone'); }

  /* --- מסכים --- */
  function showScreen(s) {
    if (screen === s) return;
    screen = s;
    if (s !== 'pPlay') { busy = false; $('sheet').hidden = true; }
    for (const id of ['pJoin', 'pWait', 'pPlay', 'pEnd', 'pGone']) $(id).hidden = id !== s;
    if (s === 'pWait') { $('meBig').innerHTML = avatar(me.a); $('meName').textContent = myName(); }
    if (s === 'pPlay') { $('pMe').innerHTML = avatar(me.a) + `<span id="pMeName">${esc(myName())}</span>`; updRank(); askQ(); }
    if (s === 'pEnd') renderEnd();
  }
  function route() {
    if (dead) return showScreen('pGone');
    if (!me.n) return showScreen('pJoin');
    if (solo) return showScreen(!over() ? 'pPlay' : 'pEnd');
    if (!hs) return showScreen('pWait');
    if (hs.ph === 'lobby') return showScreen('pWait');
    if (hs.ph === 'play') return showScreen(!over() ? 'pPlay' : 'pEnd');
    return showScreen('pEnd');
  }

  /* --- הצטרפות --- */
  $('avPick').innerHTML = AV.map((_, i) => `<button type="button" data-a="${i}" aria-label="${esc(E.avatarNames[i] || '')}">${avatar(i)}</button>`).join('');
  const markAv = () => {
    $('avPick').querySelectorAll('button').forEach(b => { const on = num(b.dataset.a) === me.a; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('avName').textContent = E.avatarNames[me.a] || '';
  };
  markAv();
  $('avPick').onclick = e => { const b = e.target.closest('[data-a]'); if (b) { me.a = avi(b.dataset.a); markAv(); } };
  $('nameIn').value = me.n;
  const warn = t => { $('joinMsg').textContent = t; $('joinMsg').hidden = !t; };
  $('joinBtn').onclick = () => {
    const n = cleanName($('nameIn').value);
    if (!n) { $('nameIn').focus(); $('nameIn').placeholder = 'צריך שם כדי להיכנס'; return; }
    if (rude(n)) { warn('השם הזה לא מתאים. נסו שם אחר.'); $('nameIn').select(); return; }
    warn('');
    me.n = n; save(); pubMe(true); route();
  };
  $('nameIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });

  /* --- רשת --- */
  const T = ROOT + code + '/';
  const b = num(P.get('b'), BROKERS.length - 1);
  const urls = custom ? [custom] : [BROKERS[b]];
  const failTimer = setTimeout(() => { if (!N.up) offerSolo(); }, 12000);
  N = net(urls, {
    up() { $('netPhone').textContent = 'מחוברים למשחק של הכיתה'; $('soloBtn').hidden = true; pubMe(true); },
    down() { $('netPhone').textContent = 'החיבור נפל, מתחברים מחדש…'; },
    fail() {},
    msg(topic, d) {
      const k = topic.slice(T.length);
      if (k === 'state') onState(d);
      else if (k === 'hit/' + me.id) onHit(d);
    }
  });
  N.sub(T + 'state'); N.sub(T + 'hit/' + me.id);

  function offerSolo() {
    if (N.up || hs || dead) return;
    $('netPhone').textContent = 'לא מצליחים להתחבר למשחק של הכיתה. בדקו שיש אינטרנט, או שחקו לבד.';
    $('soloBtn').hidden = false;
  }
  $('soloBtn').onclick = () => { solo = true; endLocal = Date.now() + 300000; route(); };

  function onState(d) {
    if (dead) return;
    const ban = Array.isArray(d.ban) ? d.ban : [];
    if (ban.includes(me.id)) {
      N.unsub(T + 'hit/' + me.id);
      Object.assign(me, { id: rid(10), n: '', s: 0, c: 0, t: 0, l: null, ev: null }); save();
      N.sub(T + 'hit/' + me.id);
      warn('השם הוסר. נסו שם אחר.'); $('nameIn').value = '';
      lb = []; screen = ''; route(); return;
    }
    const r = num(d.r);
    if (r !== me.r) { me.r = r; me.s = 0; me.c = 0; me.t = 0; me.l = null; save(); pubMe(true); }
    if (Array.isArray(d.list)) {
      lb = d.list.slice(0, 100).filter(Array.isArray).map(x => ({ i: String(x[0] || '').slice(0, 12), n: cleanName(x[1], 18), a: avi(x[2]), s: num(x[3]) }));
    }
    hs = { ph: ['lobby', 'play', 'end'].includes(d.ph) ? d.ph : 'lobby', r };
    if (hs.ph === 'play') endLocal = Date.now() + num(d.rem, 3600) * 1000;
    if (hs.ph === 'end') endLocal = 0;
    solo = false; $('soloBtn').hidden = true;
    clearTimeout(failTimer);
    route();
    updRank();
  }

  // השם כמו שמופיע במקרן (אם יש עוד "רוי", כאן יופיע "רוי 2")
  function myName() { const x = lb.find(x => x.i === me.id); return x ? x.n : me.n; }
  function updRank() {
    const i = lb.findIndex(x => x.i === me.id);
    const nm = myName();
    if (screen === 'pWait' && $('meName').textContent !== nm) $('meName').textContent = nm;
    const el = document.getElementById('pMeName'); if (el && el.textContent !== nm) el.textContent = nm;
    $('pRank').textContent = i >= 0 && lb.length > 1 ? `מקום ${i + 1}/${lb.length}` : '';
    if (screen === 'pEnd') renderEnd();
  }

  // שולחים רק כשמשהו השתנה, לכל היותר פעם ב-0.8 שנ׳, ועוד דופק כל 10 שנ׳
  let lastSent = '', lastAt = 0, pend = null;
  function pubMe(force) {
    if (!me.n || solo || dead || !N) return;
    const d = { n: me.n, a: me.a, s: me.s, c: me.c, t: me.t, r: me.r };
    if (me.l) d.l = me.l;
    if (me.ev) d.e = me.ev;
    const js = JSON.stringify(d);
    if (!force && js === lastSent) return;
    const wait = 800 - (Date.now() - lastAt);
    if (!force && wait > 0) { if (!pend) pend = setTimeout(() => { pend = null; pubMe(); }, wait); return; }
    clearTimeout(pend); pend = null;
    if (!N.up) return;
    lastSent = js; lastAt = Date.now();
    N.pub(T + 'p/' + me.id, d);
  }
  setInterval(() => pubMe(true), 10000);

  function onHit(d) {
    if (num(d.r) !== me.r || dead) return;
    const amt = Math.min(num(d.amt), me.s);
    if (!amt) return;
    me.s -= amt; save(); pubMe(); updTop();
    if (screen === 'pEnd') renderEnd();
    toast(`גניבה! ${cleanName(d.f, 18) || 'מישהו'} לקחו מכם ${amt} עלים`);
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
    const btn = e.target.closest('[data-i]'); if (!btn || busy || !cur || over()) return;
    busy = true;
    const i = num(btn.dataset.i), ok = i === cur.ok;
    me.t++; if (ok) me.c++;
    me.l = [Q.indexOf(cur), ok ? 1 : 0]; save();
    if (!ok) pubMe();   // בתשובה נכונה שולחים אחרי פתיחת התיבה, בהודעה אחת
    $('ans').querySelectorAll('button').forEach((b, k) => { b.classList.toggle('dim', k !== cur.ok); b.classList.toggle('right', k === cur.ok); });
    setTimeout(() => feedback(ok), 350);
  };

  /* --- תיבות הפתעה --- */
  const COLORS = [['#3a86ff', '#2257b8'], ['#ff4d6d', '#b8283f'], ['#22b573', '#137a4b']];
  function feedback(ok) {
    if (screen !== 'pPlay') return;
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
  function ev(k, v, vid) { me.ev = [++me.e, k, v]; if (vid) me.ev.push(vid); }
  $('chests').onclick = e => {
    const btn = e.target.closest('[data-c]'); if (!btn || btn.dataset.done || over()) return;
    $('chests').querySelectorAll('button').forEach(b => { b.dataset.done = 1; if (b !== btn) b.classList.add('gone'); });
    btn.classList.add('shake');
    setTimeout(() => { if (!over() && screen === 'pPlay') open(roll()); }, 520);
  };
  function reveal(big, sub) { $('revBig').textContent = big; $('revSub').textContent = sub; $('reveal').hidden = false; }
  function open(o) {
    let v;
    if (o.k === 'add') { me.s += o.v; reveal('+' + o.v, 'עלים נכנסו לשק'); if (o.v >= 50) ev('add', o.v); }
    else if (o.k === 'dbl') { v = me.s; me.s *= 2; reveal('פי 2!', 'כל העלים שלכם הוכפלו'); ev('dbl', v); }
    else if (o.k === 'pct') { v = Math.max(5, Math.round(me.s * .25)); me.s += v; reveal('+25%', `קיבלתם עוד ${v} עלים`); }
    else if (o.k === 'lose') { v = Math.round(me.s * .25); me.s -= v; reveal('−25%', `אופס, נשרו לכם ${v} עלים`); if (v) ev('lose', v); }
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
    const btn = e.target.closest('[data-t]'); if (!btn || over()) return;
    const t = lb.find(x => x.i === btn.dataset.t); if (!t) return;
    const amt = Math.max(1, Math.round(t.s * .2));
    $('targets').hidden = true;
    me.s += amt; t.s -= amt;
    N.pub(T + 'hit/' + t.i, { f: myName(), amt, r: me.r });
    ev('steal', amt, t.i);
    reveal('+' + amt, `לקחתם ${amt} עלים ${/^[\u05d0-\u05ea]/.test(t.n) ? 'מ' : 'מ-'}${t.n}`);
    after();
  };
  function after() {
    save(); pubMe(); updTop();
    $('nextQ').hidden = false; $('nextQ').disabled = true;
    setTimeout(() => $('nextQ').disabled = false, 700);
  }
  $('nextQ').onclick = () => {
    $('sheet').hidden = true; busy = false;
    if (screen === 'pPlay' && !over()) askQ(); else route();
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
      if (r <= 0) { $('sheet').hidden = true; busy = false; save(); pubMe(true); route(); }
    }
  }, 500);

  route();
}

if (code) phone(); else host();
}
