/* =========================================================
   Hát & Học – app.js (Vanilla JS, không cần build)

   1. Tiện ích            7. Lời bài hát, highlight, vòng lặp
   2. Lưu trữ             8. Tra từ & điền từ
   3. Bài hát mẫu         9. Gắn mốc nhanh (Sync Tap)
   4. Từ điển gợi ý      10. Ghi âm
   5. Đọc lời / LRC      11. Thư viện & sổ tay
   6. Trình phát         12. Ôn từ vựng
                         13. Sao lưu & khôi phục
                         14. Khởi động
   ========================================================= */
'use strict';

/* ================= 1. TIỆN ÍCH ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const icon = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const setIcon = (id, n) => $(id).setAttribute('href', '#i-' + n);
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
/* Tách câu thành [không-phải-từ, từ, không-phải-từ, từ, ...] */
const WORD_RE = /([A-Za-zÀ-ɏ]+(?:['’-][A-Za-zÀ-ɏ]+)*)/;
const splitWords = s => s.split(WORD_RE);
const normWord = w => w.toLowerCase().replace(/’/g, "'");

let toastTimer;
function toast(msg, action, fn, ms = action ? 6000 : 3200) {
  const el = $('toast');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.onclick = () => { el.classList.remove('show'); fn(); };
    el.append(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/* Gửi file cho người dùng: điện thoại dùng bảng Chia sẻ, máy tính thì tải xuống */
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}
const safeName = s => s.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'bai-hat';

/* ================= 2. LƯU TRỮ =================
   localStorage: bài hát, lời, sổ tay, cài đặt.
   IndexedDB: file nhạc (localStorage chỉ chứa ~5 MB nên không đủ cho mp3). */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('hathoc.' + k)) ?? d; } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem('hathoc.' + k, JSON.stringify(v)); return true; }
    catch { toast('Bộ nhớ trình duyệt đã đầy, chưa lưu được. Hãy xóa bớt bài hát.'); return false; }
  }
};
const idb = {
  _db: null,
  open() {
    return this._db ||= new Promise((ok, no) => {
      const r = indexedDB.open('hathoc', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('audio');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { this._db = null; no(r.error); };
    });
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const tx = db.transaction('audio', mode), rq = fn(tx.objectStore('audio'));
      tx.oncomplete = () => ok(rq.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  },
  put(id, blob) { return this.run('readwrite', s => s.put(blob, id)); },
  get(id) { return this.run('readonly', s => s.get(id)); },
  del(id) { return this.run('readwrite', s => s.delete(id)); }
};
const sessionFiles = new Map(); // dự phòng khi IndexedDB từ chối lưu

/* ================= 3. BÀI HÁT MẪU =================
   "Twinkle, Twinkle, Little Star": lời Jane Taylor (1806), giai điệu dân ca Pháp,
   đều thuộc phạm vi công cộng. Nhạc được tổng hợp ngay trên máy nên không cần file mp3. */
const BEAT = 0.62;
const SAMPLE_SRC = [
  // [phách bắt đầu, giai điệu, số âm tiết từng từ, lời Anh, lời Việt]
  [8, 'A', [2, 2, 2, 1], 'Twinkle, twinkle, little star,', 'Lấp lánh, lấp lánh, ngôi sao nhỏ,'],
  [16, 'B', [1, 1, 2, 1, 1, 1], 'How I wonder what you are!', 'Tôi cứ tự hỏi bạn là gì!'],
  [24, 'C', [1, 2, 1, 1, 1, 1], 'Up above the world so high,', 'Tít trên cao, phía trên thế gian,'],
  [32, 'C', [1, 1, 2, 1, 1, 1], 'Like a diamond in the sky.', 'Như viên kim cương giữa bầu trời.'],
  [40, 'A', [2, 2, 2, 1], 'Twinkle, twinkle, little star,', 'Lấp lánh, lấp lánh, ngôi sao nhỏ,'],
  [48, 'B', [1, 1, 2, 1, 1, 1], 'How I wonder what you are!', 'Tôi cứ tự hỏi bạn là gì!'],
  [60, 'A', [1, 1, 2, 1, 1, 1], 'When the blazing sun is gone,', 'Khi mặt trời rực cháy đã khuất,'],
  [68, 'B', [1, 1, 2, 1, 2], 'When he nothing shines upon,', 'Khi chẳng còn soi sáng nơi nào,'],
  [76, 'C', [1, 1, 1, 1, 2, 1], 'Then you show your little light,', 'Bạn mới thắp lên tia sáng nhỏ,'],
  [84, 'C', [2, 2, 1, 1, 1], 'Twinkle, twinkle, all the night.', 'Lấp lánh, lấp lánh suốt đêm thâu.'],
  [92, 'A', [2, 2, 2, 1], 'Twinkle, twinkle, little star,', 'Lấp lánh, lấp lánh, ngôi sao nhỏ,'],
  [100, 'B', [1, 1, 2, 1, 1, 1], 'How I wonder what you are!', 'Tôi cứ tự hỏi bạn là gì!']
];
const TUNE = { A: [60, 60, 67, 67, 69, 69, 67], B: [65, 65, 64, 64, 62, 62, 60], C: [67, 67, 65, 65, 64, 64, 62] };
const CHORDS = { A: ['C', 'C', 'F', 'C'], B: ['F', 'C', 'G', 'C'], C: ['C', 'F', 'C', 'G'] };
const TRIAD = { C: [48, 55, 64], F: [53, 57, 60], G: [43, 55, 59] };

function sampleSong() {
  const lines = SAMPLE_SRC.map(([b, , syl, en, vi]) => {
    let n = 0;
    const w = syl.map(k => { const t = +((b + n) * BEAT).toFixed(2); n += k; return t; });
    return { t: w[0], en, vi, w };
  });
  return { id: 'sample', title: 'Twinkle, Twinkle, Little Star', artist: 'Jane Taylor · Bài mẫu', type: 'sample', hue: 280, lines, createdAt: Date.now() };
}

function synthSample() {
  const SR = 22050, total = Math.ceil(112 * BEAT * SR), buf = new Float32Array(total);
  const note = (midi, beat, len, vol, bright) => {
    const f = 440 * 2 ** ((midi - 69) / 12), i0 = Math.floor(beat * BEAT * SR);
    const N = Math.min(Math.floor((len * BEAT + 0.5) * SR), total - i0), rel = len * BEAT;
    const k = 2 * Math.PI * f / SR;
    for (let i = 0; i < N; i++) {
      const t = i / SR;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * (bright ? 2.6 : 1.3)) * (t > rel ? Math.max(0, 1 - (t - rel) / 0.5) : 1);
      buf[i0 + i] += vol * env * (Math.sin(k * i) + bright * 0.35 * Math.sin(2 * k * i) * Math.exp(-t * 4) + bright * 0.16 * Math.sin(4 * k * i) * Math.exp(-t * 8));
    }
  };
  const bar = (b, ch) => { // một hợp âm rải dài 2 phách
    const [r, m, h] = TRIAD[ch];
    note(r, b, 2, 0.20, 0); note(m, b + 0.5, 1.5, 0.10, 0.4); note(h, b + 1, 1, 0.10, 0.4); note(m, b + 1.5, 0.5, 0.08, 0.4);
  };
  ['C', 'F', 'G', 'C'].forEach((c, i) => bar(i * 2, c));
  ['G', 'G'].forEach((c, i) => bar(56 + i * 2, c));
  for (const [b, part] of SAMPLE_SRC) {
    TUNE[part].forEach((m, i) => note(m + 12, b + i, i === 6 ? 2 : 1, 0.30, 1));
    CHORDS[part].forEach((c, i) => bar(b + i * 2, c));
  }
  note(48, 108, 4, 0.2, 0); note(64, 108, 4, 0.1, 0.4); note(72, 108, 4, 0.16, 1);
  // Đóng gói WAV 16-bit mono
  const dv = new DataView(new ArrayBuffer(44 + total * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + total * 2, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, total * 2, true);
  for (let i = 0; i < total; i++) dv.setInt16(44 + i * 2, clamp(buf[i], -1, 1) * 32000, true);
  return new Blob([dv.buffer], { type: 'audio/wav' });
}

/* ================= 4. TỪ ĐIỂN GỢI Ý =================
   Nghĩa phổ biến của các từ hay gặp trong bài hát; người dùng luôn sửa được. */
const DICT = Object.fromEntries((
  'twinkle:lấp lánh|little:nhỏ bé|star:ngôi sao|how:như thế nào|wonder:tự hỏi; điều kỳ diệu|what:gì, cái gì|are:là, thì (với you, we, they)|up:lên trên|above:ở phía trên|world:thế giới|so:rất; vì vậy|high:cao|like:giống như; thích|diamond:kim cương|sky:bầu trời|when:khi|blazing:rực cháy, chói lọi|sun:mặt trời|is:là, thì (với he, she, it)|gone:đã đi mất, đã khuất|nothing:không có gì|shine:tỏa sáng, chiếu sáng|upon:lên trên (trang trọng)|then:sau đó; khi ấy|show:cho thấy, thể hiện|light:ánh sáng; nhẹ|all:tất cả, suốt|night:đêm|' +
  'love:yêu; tình yêu|heart:trái tim|dream:giấc mơ; mơ|baby:em yêu, anh yêu; em bé|time:thời gian|life:cuộc sống|day:ngày|today:hôm nay|tonight:đêm nay|tomorrow:ngày mai|yesterday:hôm qua|forever:mãi mãi|never:không bao giờ|always:luôn luôn|again:lần nữa|alone:một mình|lonely:cô đơn|together:cùng nhau|away:xa, rời đi|back:trở lại; lưng|home:nhà, tổ ấm|house:ngôi nhà|eye:mắt|hand:bàn tay|arm:cánh tay|face:khuôn mặt|smile:nụ cười; mỉm cười|tear:nước mắt; xé|cry:khóc|laugh:cười lớn|kiss:nụ hôn; hôn|touch:chạm|hold:ôm, giữ|feel:cảm thấy|feeling:cảm giác, cảm xúc|felt:đã cảm thấy|fall:rơi, ngã|fell:đã rơi, đã ngã|fallen:đã rơi, sa ngã|break:làm vỡ, tan vỡ|broke:đã làm vỡ|broken:tan vỡ|leave:rời đi, để lại|left:đã rời đi; bên trái|stay:ở lại|wait:chờ đợi|need:cần|want:muốn|wanna:muốn (= want to)|gonna:sẽ (= going to)|gotta:phải (= have got to)|know:biết|knew:đã biết|known:được biết|think:nghĩ|thought:đã nghĩ; suy nghĩ|believe:tin tưởng|remember:nhớ|forget:quên|forgot:đã quên|find:tìm thấy|found:đã tìm thấy|lose:đánh mất, thua|lost:lạc lối; đã mất|give:cho, trao|gave:đã cho|take:lấy, đưa|took:đã lấy|make:làm, tạo ra|made:đã làm|come:đến|came:đã đến|go:đi|went:đã đi|run:chạy|ran:đã chạy|walk:đi bộ|fly:bay|flew:đã bay|dance:nhảy múa|sing:hát|sang:đã hát|song:bài hát|music:âm nhạc|hear:nghe thấy|heard:đã nghe thấy|listen:lắng nghe|see:nhìn thấy|saw:đã nhìn thấy|seen:đã được thấy|look:nhìn|watch:xem, dõi theo|say:nói|said:đã nói|tell:kể, bảo|told:đã kể, đã bảo|talk:nói chuyện|word:từ, lời nói|name:tên|call:gọi|ask:hỏi|' +
  'moon:mặt trăng|rain:mưa|snow:tuyết|wind:gió|storm:cơn bão|sea:biển|ocean:đại dương|river:dòng sông|mountain:núi|road:con đường|street:đường phố|city:thành phố|fire:lửa|water:nước|summer:mùa hè|winter:mùa đông|spring:mùa xuân; suối|autumn:mùa thu|morning:buổi sáng|evening:buổi tối|dark:tối, bóng tối|darkness:bóng tối|bright:sáng rực|shadow:cái bóng|cold:lạnh|warm:ấm áp|hot:nóng|blue:xanh dương; buồn|red:đỏ|black:đen|white:trắng|gold:vàng|golden:bằng vàng, óng vàng|beautiful:đẹp|pretty:xinh đẹp; khá là|sweet:ngọt ngào|happy:hạnh phúc, vui|sad:buồn|crazy:điên rồ|young:trẻ|old:già, cũ|new:mới|good:tốt|bad:tệ, xấu|better:tốt hơn|best:tốt nhất|right:đúng; bên phải|wrong:sai|true:thật, đúng|real:thật|perfect:hoàn hảo|strong:mạnh mẽ|weak:yếu đuối|free:tự do; miễn phí|afraid:sợ hãi|fear:nỗi sợ|scared:hoảng sợ|hurt:tổn thương, đau|pain:nỗi đau|die:chết|live:sống|alive:còn sống|hope:hy vọng|wish:ước|pray:cầu nguyện|promise:lời hứa; hứa|lie:nói dối; nằm|truth:sự thật|soul:tâm hồn|mind:tâm trí; bận tâm|body:cơ thể|angel:thiên thần|heaven:thiên đường|friend:bạn bè|girl:cô gái|boy:chàng trai|man:người đàn ông|woman:người phụ nữ|mother:mẹ|father:cha|child:đứa trẻ|children:những đứa trẻ|people:mọi người|everybody:mọi người|everything:mọi thứ|something:điều gì đó|someone:ai đó|nobody:không ai|anything:bất cứ điều gì|way:con đường; cách|place:nơi chốn|far:xa|near:gần|close:gần; đóng|open:mở|door:cánh cửa|window:cửa sổ|inside:bên trong|outside:bên ngoài|down:xuống|around:xung quanh|through:xuyên qua|without:không có|with:với, cùng|before:trước khi|after:sau khi|until:cho đến khi|while:trong khi|because:bởi vì|maybe:có lẽ|only:chỉ|just:chỉ; vừa mới|still:vẫn|enough:đủ|every:mỗi, mọi|more:nhiều hơn|much:nhiều|many:nhiều|long:dài, lâu|last:cuối cùng; kéo dài|first:đầu tiên|try:cố gắng, thử|help:giúp đỡ|save:cứu; để dành|keep:giữ|turn:xoay, rẽ|change:thay đổi|start:bắt đầu|stop:dừng lại|end:kết thúc|begin:bắt đầu|grow:lớn lên|burn:cháy|sleep:ngủ|wake:thức dậy|breathe:thở|breath:hơi thở|stand:đứng|sit:ngồi|play:chơi|fight:chiến đấu, cãi nhau|win:chiến thắng|miss:nhớ nhung; bỏ lỡ|hello:xin chào|goodbye:tạm biệt|sorry:xin lỗi|please:làm ơn|thank:cảm ơn|' +
  "don't:không (= do not)|doesn't:không (= does not)|didn't:đã không (= did not)|can't:không thể (= cannot)|won't:sẽ không (= will not)|isn't:không phải là (= is not)|ain't:không (văn nói)|wouldn't:sẽ không (= would not)|couldn't:đã không thể (= could not)|i'm:tôi là, tôi đang (= I am)|you're:bạn là, bạn đang (= you are)|we're:chúng ta là, chúng ta đang (= we are)|it's:đó là (= it is)|i'll:tôi sẽ (= I will)|you'll:bạn sẽ (= you will)|we'll:chúng ta sẽ (= we will)|i've:tôi đã (= I have)|i'd:tôi sẽ, tôi đã (= I would / I had)|let's:hãy cùng (= let us)|that's:đó là (= that is)|there's:có (= there is)|'cause:bởi vì (= because)|" +
  'i:tôi|you:bạn|he:anh ấy|she:cô ấy|it:nó|we:chúng ta|they:họ|me:tôi (tân ngữ)|him:anh ấy (tân ngữ)|her:cô ấy; của cô ấy|us:chúng ta (tân ngữ)|them:họ (tân ngữ)|my:của tôi|your:của bạn|his:của anh ấy|our:của chúng ta|their:của họ|the:(mạo từ xác định) cái, con… ấy|a:một|an:một|and:và|or:hoặc|but:nhưng|if:nếu|in:trong|on:trên|at:ở, tại|to:đến, để|for:cho, vì|from:từ|of:của|by:bởi; bên cạnh|as:như, khi|be:là, thì|am:là, thì (với I)|was:đã là, đã thì|were:đã là, đã thì (số nhiều)|been:đã từng là|do:làm|does:làm|did:đã làm|have:có|has:có|had:đã có|will:sẽ|would:sẽ (giả định)|can:có thể|could:đã có thể; có thể|should:nên|must:phải|may:có thể|might:có lẽ|not:không|no:không|yes:có, vâng|this:này|that:đó, kia|these:những cái này|those:những cái đó|here:ở đây|there:ở đó|where:ở đâu|why:tại sao|who:ai|which:cái nào|now:bây giờ|too:quá; cũng|very:rất|over:hơn; kết thúc; phía trên|under:ở dưới|into:vào trong|out:ra ngoài|off:tắt; rời khỏi|let:để cho|got:đã có, đã nhận|get:có được, nhận'
).split('|').map(x => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));

function lookup(word) {
  const w = normWord(word), has = k => Object.hasOwn(DICT, k) ? DICT[k] : '';
  if (has(w)) return has(w);
  const tries = [];
  if (/in$/.test(w)) tries.push(w + 'g');                                    // lovin' -> loving
  const b = tries[0] || w;
  if (/'s$/.test(b)) tries.push(b.slice(0, -2));
  if (/ies$/.test(b)) tries.push(b.slice(0, -3) + 'y');
  if (/es$/.test(b)) tries.push(b.slice(0, -2));
  if (/s$/.test(b)) tries.push(b.slice(0, -1));
  if (/ied$/.test(b)) tries.push(b.slice(0, -3) + 'y');
  if (/ed$/.test(b)) tries.push(b.slice(0, -1), b.slice(0, -2), b.slice(0, -3));
  if (/ing$/.test(b)) tries.push(b.slice(0, -3) + 'e', b.slice(0, -3), b.slice(0, -4));
  if (/er$/.test(b)) tries.push(b.slice(0, -2), b.slice(0, -1));
  if (/est$/.test(b)) tries.push(b.slice(0, -3), b.slice(0, -2));
  if (/ly$/.test(b)) tries.push(b.slice(0, -2));
  for (const t of tries) if (t.length > 1 && has(t)) return has(t);
  return '';
}

/* ================= 5. ĐỌC LỜI / LRC =================
   Nhận: LRC (cả dạng nhiều mốc một dòng và mốc từng từ <mm:ss.xx>),
   "English | Tiếng Việt", xen kẽ từng dòng Anh/Việt, hoặc nguyên khối Anh rồi khối Việt. */
const TAG = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const toSec = (m, s) => +m * 60 + parseFloat(s.replace(':', '.'));
const VI_SURE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịĩọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/i;
const VI_SOFT = /[àáâãèéêìíòóôõùúý]/i;
function isVi(s) {
  if (VI_SURE.test(s.normalize('NFC'))) return true;
  const ws = s.normalize('NFC').split(/\s+/).filter(Boolean);
  return ws.length > 0 && ws.filter(w => VI_SOFT.test(w)).length / ws.length >= 0.25;
}

function parseLyrics(text) {
  const meta = {}, rows = [];
  let offset = 0;
  for (let raw of text.normalize('NFC').replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    raw = raw.trim();
    if (!raw) continue;
    const m = raw.match(/^\[(ti|ar|al|by|re|ve|au|la|offset|length|#)\s*:(.*)\]$/i);
    if (m) {
      const k = m[1].toLowerCase();
      if (k === 'offset') offset = (parseFloat(m[2]) || 0) / 1000; else meta[k] = m[2].trim();
      continue;
    }
    const times = [];
    let body = raw.replace(TAG, (_, a, b) => { times.push(toSec(a, b)); return ''; }).trim();
    if (!body || /^\[[^\]]*\]$/.test(body)) continue; // dòng trống hoặc nhãn [Chorus]
    let en = body, vi = '';
    const bar = body.indexOf('|');
    if (bar > 0) { en = body.slice(0, bar).trim(); vi = body.slice(bar + 1).trim(); }
    // Mốc từng từ
    let w = null;
    if (/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/.test(en)) {
      const parts = en.split(/<(\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?)>/);
      w = []; let clean = '';
      parts.forEach((p, i) => {
        if (i % 2) return;
        clean += p;
        const at = i ? toSec(...parts[i - 1].split(/:(.*)/)) : (times[0] ?? null);
        const n = Math.floor(splitWords(p).length / 2);
        for (let j = 0; j < n; j++) w.push(j ? null : at);
      });
      en = clean.replace(/\s+/g, ' ').trim();
      if (w.length !== Math.floor(splitWords(en).length / 2)) w = null;
    }
    if (!en) continue;
    if (!times.length) times.push(null);
    for (const t of times) {
      const d = t != null && times[0] != null ? t - times[0] : 0;
      rows.push({ t: t == null ? null : Math.max(0, t - offset), en, vi, w: w && w.map(x => x == null ? null : x + d - offset) });
    }
  }
  if (rows.some(r => r.t != null)) {
    rows.forEach((r, i) => r.i = i);
    // Dòng dịch không có mốc đi theo dòng ngay trước nó
    let last = 0;
    rows.forEach(r => { r.key = r.t ?? last; if (r.t != null) last = r.t; });
    rows.sort((a, b) => a.key - b.key || a.i - b.i);
  }
  const lines = pairUp(rows).map(r => {
    const o = { t: r.t == null ? null : +r.t.toFixed(2), en: r.en, vi: r.vi };
    if (r.w && o.t != null) o.w = r.w.map(x => x == null ? null : +x.toFixed(2));
    return o;
  });
  return { meta, lines };
}

function pairUp(rows) {
  if (rows.some(r => r.vi)) { // có dòng "Anh | Việt": chỉ ghép thêm những dòng dịch còn đứng riêng
    const out = [];
    for (const r of rows) {
      const p = out.at(-1);
      if (p && !p.vi && !r.vi && (isVi(r.en) || (r.t != null && r.t === p.t))) p.vi = r.en; else out.push({ ...r });
    }
    return out;
  }
  const flags = rows.map(r => isVi(r.en)), n = rows.length;
  const nVi = flags.filter(Boolean).length;
  if (!nVi) {
    // Hai dòng liền nhau trùng mốc: dòng sau là bản dịch (kể cả khi không có dấu)
    const out = [];
    for (const r of rows) {
      const p = out.at(-1);
      if (p && r.t != null && p.t === r.t && !p.vi) p.vi = r.en; else out.push({ ...r });
    }
    return out;
  }
  const join = (e, v) => ({ ...e, vi: v ? v.en : '' });
  if (n % 2 === 0) {
    const h = n / 2;
    // Nguyên khối Anh rồi nguyên khối Việt
    const wrongBlock = flags.filter((f, i) => f !== (i >= h)).length;
    if (h > 1 && wrongBlock <= n * 0.1) return rows.slice(0, h).map((r, i) => join(r, rows[h + i]));
    // Xen kẽ đều; vài dòng tiếng Việt không dấu vẫn ghép đúng
    const wrongAlt = flags.filter((f, i) => f !== (i % 2 === 1)).length;
    if (wrongAlt <= n * 0.15) return rows.filter((_, i) => i % 2 === 0).map((r, i) => join(r, rows[i * 2 + 1]));
  }
  // Trường hợp lẫn lộn: dòng Việt gắn vào câu Anh ngay trên nó
  const out = [];
  rows.forEach((r, i) => {
    const p = out.at(-1);
    if (flags[i] && p) p.vi = p.vi ? p.vi + ' ' + r.en : r.en;
    else out.push({ ...r });
  });
  return out;
}

const lrcTime = t => { const c = Math.round(t * 100); return String(Math.floor(c / 6000)).padStart(2, '0') + ':' + (c % 6000 / 100).toFixed(2).padStart(5, '0'); };
function toLrc(lines) {
  return lines.map(l => {
    let en = l.en;
    if (l.t != null && l.w) {
      const p = splitWords(l.en);
      en = p.map((x, i) => i % 2 && l.w[(i - 1) / 2] != null ? `<${lrcTime(l.w[(i - 1) / 2])}>${x}` : x).join('');
    }
    return (l.t != null ? `[${lrcTime(l.t)}]` : '') + en + (l.vi ? ' | ' + l.vi : '');
  }).join('\n');
}
async function readText(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  const enc = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
  return new TextDecoder(enc).decode(b);
}

/* ================= 6. TRÌNH PHÁT =================
   Một giao diện chung cho thẻ <audio> và YouTube IFrame Player. */
const audio = $('audio');
const RATES = [0.75, 0.85, 1];
const P = {
  kind: null, ready: false, token: 0, url: null,
  yt: null, ytReady: null, ytState: -1, pend: null, want: 1,

  time() {
    if (this.kind === 'audio') return audio.currentTime || 0;
    if (this.kind !== 'yt' || !this.yt?.getCurrentTime) return 0;
    const t = this.yt.getCurrentTime() || 0;
    // Sau khi tua, YouTube còn trả mốc cũ trong chốc lát
    if (this.pend) {
      if (Math.abs(t - this.pend.t) < 0.8 || Date.now() > this.pend.until) this.pend = null;
      else return this.pend.t;
    }
    return t;
  },
  dur() {
    const d = this.kind === 'audio' ? audio.duration : this.kind === 'yt' ? this.yt?.getDuration?.() : 0;
    return Number.isFinite(d) ? d : 0;
  },
  playing() {
    return this.kind === 'audio' ? !audio.paused && !audio.ended
      : this.kind === 'yt' && (this.ytState === 1 || this.ytState === 3);
  },
  async play() {
    if (!this.ready) { needSource(); return; }
    if (this.kind === 'audio') {
      try { await audio.play(); } catch (e) { if (e.name === 'NotAllowedError') toast('Hãy bấm nút Phát để bắt đầu.'); }
    } else {
      this.yt.playVideo();
      clearTimeout(this._chk);
      this._chk = setTimeout(() => {
        if (this.kind === 'yt' && (this.ytState === -1 || this.ytState === 5)) toast('Chạm vào video một lần để YouTube cho phép phát.');
      }, 2500);
    }
  },
  pause() {
    clearTimeout(this._chk);
    if (this.kind === 'audio') audio.pause(); else if (this.kind === 'yt') this.yt?.pauseVideo?.();
  },
  seek(t) {
    if (!this.ready) return;
    t = clamp(t, 0, this.dur() || 1e6);
    if (this.kind === 'audio') audio.currentTime = t;
    else { this.pend = { t, until: Date.now() + 1500 }; this.yt.seekTo(t, true); }
    tick();
  },
  setRate(r) {
    this.want = r;
    if (this.kind === 'yt') {
      if (!this.yt?.setPlaybackRate) return showRate();
      this.yt.setPlaybackRate(r);
      clearTimeout(this._rt);
      this._rt = setTimeout(() => {
        if (this.kind !== 'yt') return;
        const got = this.rate();
        if (Math.abs(got - r) > 0.01) toast(`YouTube không hỗ trợ ${r}x cho video này, đang phát ở ${got === 1 ? '1.0' : got}x.`);
        showRate();
      }, 700);
    } else audio.defaultPlaybackRate = audio.playbackRate = r;
    showRate();
  },
  rate() { return this.kind === 'yt' ? this.yt?.getPlaybackRate?.() || 1 : audio.playbackRate; },

  async load(song) {
    const my = ++this.token;
    this.pause();
    this.ready = false; this.pend = null; this.ytState = -1;
    if (this.url) { audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(this.url); this.url = null; }
    if (song.type === 'youtube') {
      this.kind = 'yt';
      try { await this.initYT(song.ytId); } catch (e) { if (my === this.token) toast(e.message, 'Thử lại', () => P.load(song), 9000); return; }
      if (my !== this.token) return;
      if (this.yt.getVideoData?.()?.video_id !== song.ytId || this.loadedId !== song.ytId) this.yt.cueVideoById(song.ytId);
      this.loadedId = song.ytId;
      this.ready = true;
      this.setRate(this.want);
      return;
    }
    this.kind = 'audio';
    let blob;
    if (song.type === 'sample') { await new Promise(r => setTimeout(r, 30)); blob = this.sample ||= synthSample(); }
    else blob = sessionFiles.get(song.id) || await idb.get(song.id).catch(() => null);
    if (my !== this.token) return;
    if (!blob) { needSource(); return; }
    this.url = URL.createObjectURL(blob);
    audio.src = this.url;
    this.setRate(this.want);
    this.ready = true;
  },

  initYT(id) {
    if (!/^https?:$/.test(location.protocol)) return Promise.reject(new Error('YouTube chỉ chạy khi app được mở qua link web (https), không chạy khi mở file trực tiếp.'));
    return this.ytReady ||= new Promise((ok, no) => {
      const fail = () => { this.ytReady = null; no(new Error('Không tải được YouTube. Kiểm tra kết nối mạng.')); };
      const make = () => {
        this.loadedId = id;
        this.yt = new YT.Player('ytPlayer', {
          videoId: id,
          playerVars: { playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => ok(),
            onStateChange: e => {
              this.ytState = e.data;
              if (e.data === 0) onEnded();
              if (e.data === 1) {
                if (Math.abs(this.rate() - this.want) > 0.01) this.setRate(this.want);
                const name = this.yt.getVideoData?.()?.title;
                if (song && song.type === 'youtube' && song.autoTitle && name && this.loadedId === song.ytId) {
                  song.title = name; delete song.autoTitle; saveSongs(); $('songTitle').textContent = name;
                }
              }
              onState();
            },
            onPlaybackRateChange: showRate,
            onError: e => toast({
              2: 'Link YouTube không hợp lệ.', 100: 'Video không tồn tại hoặc đang ở chế độ riêng tư.',
              101: 'Chủ video không cho phát ngoài YouTube. Hãy thử video khác của bài này.',
              150: 'Chủ video không cho phát ngoài YouTube. Hãy thử video khác của bài này.',
              153: 'YouTube không nhận diện được trang. Hãy mở app qua link https.'
            }[e.data] || 'YouTube không phát được video này.', null, null, 6000)
          }
        });
      };
      if (window.YT?.Player) return make();
      window.onYouTubeIframeAPIReady = make;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { s.remove(); fail(); };
      document.head.append(s);
    });
  }
};
['play', 'pause', 'ended'].forEach(ev => audio.addEventListener(ev, () => { if (ev === 'ended') onEnded(); onState(); }));
audio.addEventListener('error', () => { if (P.kind === 'audio' && audio.getAttribute('src')) { P.ready = false; toast('Trình duyệt không đọc được file nhạc này. Hãy thử .mp3 hoặc .m4a khác.'); } });

function needSource() {
  if (song?.type === 'file') toast('Chưa có file nhạc trên máy này.', 'Chọn lại', () => openSongForm(song));
  else if (song?.type === 'youtube') toast('YouTube đang tải, đợi một chút nhé.');
}
function showRate() {
  const r = P.kind === 'yt' && P.yt?.getPlaybackRate ? P.rate() : P.want;
  $('rateVal').textContent = (r === 1 ? '1.0' : r) + 'x';
}
let wake = null;
async function onState() {
  const on = P.playing();
  setIcon('playIcon', on ? 'pause' : 'play'); setIcon('syncPlayIcon', on ? 'pause' : 'play');
  $('btnPlay').ariaLabel = $('syncPlay').ariaLabel = on ? 'Tạm dừng' : 'Phát';
  // Giữ màn hình sáng khi đang hát
  try {
    if (on && !wake && navigator.wakeLock && !document.hidden) { wake = 'chờ'; wake = await navigator.wakeLock.request('screen'); wake.onrelease = () => wake = null; if (!P.playing()) wake?.release(); }
    else if (!on && wake?.release) wake.release();
  } catch { wake = null; }
}
function onEnded() {
  if (loopOn && loopIdx >= 0 && song.lines[loopIdx]?.t != null && !sync) { P.seek(song.lines[loopIdx].t); P.play(); }
}

/* ================= 7. LỜI, HIGHLIGHT, VÒNG LẶP ================= */
let songs = store.get('songs', null);
if (!Array.isArray(songs)) songs = [sampleSong()];
let vocab = store.get('vocab', []);
const settings = Object.assign({ showVi: true, songId: 'sample' }, store.get('settings', {}));
const saveSongs = () => store.set('songs', songs);
const saveVocab = () => store.set('vocab', vocab);
const saveSettings = () => store.set('settings', settings);

let song = null, active = -1, loopOn = false, loopIdx = -1;
let gapOn = false, gaps = new Map(), solved = new Set();
let scrollHold = 0, dragging = false;

function coverSvg(s) {
  const r = hash(s.title + s.id), h = s.hue, cx = [0, 64][r & 1], cy = [0, 64][r >> 1 & 1];
  let o = `<rect width="64" height="64" fill="oklch(.42 .12 ${h})"/>`;
  for (let i = 4; i >= 1; i--) o += `<circle cx="${cx}" cy="${cy}" r="${i * 13 + (r >> i * 3 & 7)}" fill="oklch(${(.42 + (5 - i) * .1).toFixed(2)} .12 ${h + (5 - i) * 12})"/>`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${o}<circle cx="${cx}" cy="${cy}" r="9" fill="oklch(.87 .135 88)"/></svg>`;
}
const coverHtml = s => s.type === 'youtube' ? `<img alt="" loading="lazy" src="https://i.ytimg.com/vi/${encodeURIComponent(s.ytId)}/mqdefault.jpg">` : coverSvg(s);

function openSong(s) {
  if (rec) stopRec(true);
  song = s; active = -1; loopIdx = -1; setLoop(false);
  settings.songId = s.id; saveSettings();
  document.documentElement.style.setProperty('--h', s.hue);
  document.body.classList.toggle('is-yt', s.type === 'youtube');
  $('ytWrap').hidden = s.type !== 'youtube';
  $('songTitle').textContent = s.title;
  $('songArtist').textContent = s.artist || (s.type === 'youtube' ? 'YouTube' : 'File trên máy');
  $('cover').innerHTML = coverHtml(s);
  if (gapOn) makeGaps();
  renderLyrics();
  $('lyrics').scrollTop = 0;
  return P.load(s);
}

const hasTimes = () => song.lines.some(l => l.t != null);

function lineHtml(l, i) {
  const parts = splitWords(l.en), g = gapOn ? gaps.get(i) : undefined;
  const html = parts.map((p, k) => {
    if (k % 2 === 0) { // dấu câu dính liền sau từ thì sáng cùng từ đó
      const m = k && p.match(/^\S+/);
      return m ? `<i class="p" data-n="${k / 2 - 1}">${esc(m[0])}</i>${esc(p.slice(m[0].length))}` : esc(p);
    }
    const n = (k - 1) / 2;
    if (g === n && !solved.has(i)) return `<span class="gap" role="button" data-n="${n}" aria-label="Từ còn thiếu">${esc(p[0])}…</span>`;
    const cls = 'w' + (savedSet.has(normWord(p)) ? ' saved' : '') + (g === n ? ' solved' : '');
    return `<span class="${cls}" data-n="${n}">${esc(p)}</span>`;
  }).join('');
  return `<div class="lyr${l.w ? ' timed' : ''}" data-i="${i}"><div class="en" lang="en">${html}</div>${l.vi ? `<div class="vi">${esc(l.vi)}</div>` : ''}</div>`;
}
let savedSet = new Set();
function renderLyrics() {
  savedSet = new Set(vocab.map(v => normWord(v.word)));
  const box = $('lyrics');
  box.classList.toggle('no-vi', !settings.showVi);
  box.classList.toggle('unsynced', !hasTimes());
  let head = '';
  if (!song.lines.length) head = `<div class="empty"><p>Bài này chưa có lời.</p><button class="btn primary" data-act="edit">Thêm lời bài hát</button></div>`;
  else if (!hasTimes()) head = `<div class="notice"><p>Lời chưa có mốc thời gian nên chưa chạy theo nhạc. Bật nhạc và chạm một lần ở đầu mỗi câu là xong.</p><button class="btn primary" data-act="sync">${icon('tap')}Gắn mốc nhanh</button></div>`;
  box.innerHTML = head + song.lines.map(lineHtml).join('');
  const a = active; active = -1; setActive(a, false);
  showGapScore();
}
function refreshLine(i) {
  const el = $('lyrics').querySelector(`.lyr[data-i="${i}"]`);
  if (!el) return;
  const t = document.createElement('div');
  t.innerHTML = lineHtml(song.lines[i], i);
  if (i === active) t.firstChild.classList.add('on');
  el.replaceWith(t.firstChild);
}

function setActive(i, smooth = true) {
  if (i === active) return;
  active = i;
  const box = $('lyrics');
  box.querySelector('.lyr.on')?.classList.remove('on');
  const el = i >= 0 && box.querySelector(`.lyr[data-i="${i}"]`);
  if (el) el.classList.add('on');
  if (Date.now() > scrollHold) centerActive(smooth);
}
function centerActive(smooth = true) {
  const box = $('lyrics'), el = box.querySelector('.lyr.on');
  const top = el ? el.offsetTop - box.clientHeight * 0.36 + el.offsetHeight / 2 : (active < 0 && hasTimes() ? 0 : null);
  if (top == null) return;
  box.scrollTo({ top: Math.max(0, top), behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
}

function lineAt(t) {
  let r = -1;
  song.lines.forEach((l, i) => { if (l.t != null && l.t <= t + 0.02) r = i; });
  return r;
}
function lineEnd(i) {
  const t = song.lines[i].t;
  const next = song.lines.slice(i + 1).find(l => l.t != null && l.t > t);
  return next ? next.t : P.dur() || t + 6;
}

/* Nhịp chính: 80 ms một lần, đủ mượt cho lời và đủ nhanh cho vòng lặp */
function tick() {
  if (!song) return;
  let t = P.time();
  const d = P.dur();
  if (loopOn && !sync && loopIdx >= 0 && P.playing() && !P.pend && t >= lineEnd(loopIdx) - 0.08) {
    P.pend = null; breakTake();
    t = song.lines[loopIdx].t;
    if (P.kind === 'audio') audio.currentTime = t;
    else { P.pend = { t, until: Date.now() + 1500 }; P.yt.seekTo(t, true); }
  }
  if (!dragging) {
    const s = $('seek'), v = d ? t / d * 1000 : 0;
    s.value = v; s.style.setProperty('--p', v / 10 + '%');
    $('tCur').textContent = fmt(t);
    s.setAttribute('aria-valuetext', fmt(t));
  }
  $('tDur').textContent = fmt(d);
  if (sync) return;
  setActive(lineAt(t));
  const l = song.lines[active];
  if (l?.w) {
    const el = $('lyrics').querySelector('.lyr.on');
    let on = true;
    el?.querySelectorAll('[data-n]').forEach(w => {
      const x = l.w[+w.dataset.n];
      if (x != null) on = x <= t + 0.04;
      w.classList.toggle('sung', on);
    });
  }
  playTakeTick(t);
}
setInterval(tick, 80);

/* Người dùng tự tua */
function userSeek(t, play) {
  breakTake();
  P.seek(t);
  if (loopOn) loopIdx = Math.max(lineAt(t), firstTimed());
  scrollHold = 0;
  setActive(lineAt(t)); centerActive();
  if (play && !P.playing()) P.play();
}
const firstTimed = () => song.lines.findIndex(l => l.t != null);

function setLoop(on) {
  loopOn = on;
  $('btnLoop').setAttribute('aria-pressed', on);
  loopIdx = on ? Math.max(active, firstTimed()) : -1;
}

$('btnPlay').onclick = () => { if (P.playing()) { breakTake(); P.pause(); } else P.play(); };
$('btnReplay').onclick = () => {
  const i = loopOn && loopIdx >= 0 ? loopIdx : active;
  userSeek(i >= 0 ? song.lines[i].t : hasTimes() ? 0 : P.time() - 5, true);
};
$('btnLoop').onclick = () => {
  if (!hasTimes()) return toast('Cần gắn mốc thời gian trước khi lặp câu.', 'Gắn mốc', openSyncSheet);
  setLoop(!loopOn);
  toast(loopOn ? `Đang lặp: ${song.lines[loopIdx].en}` : 'Đã tắt lặp câu');
};
$('btnRate').onclick = () => { breakTake(); P.setRate(RATES[(RATES.indexOf(P.want) + 1) % RATES.length]); };
$('seek').oninput = e => {
  dragging = true;
  e.target.style.setProperty('--p', e.target.value / 10 + '%');
  $('tCur').textContent = fmt(e.target.value / 1000 * P.dur());
};
$('seek').onchange = e => { dragging = false; userSeek(e.target.value / 1000 * P.dur()); };

$('btnVi').onclick = () => { settings.showVi = !settings.showVi; saveSettings(); applyVi(); centerActive(false); };
function applyVi() {
  $('btnVi').setAttribute('aria-pressed', settings.showVi);
  $('lyrics').classList.toggle('no-vi', !settings.showVi);
}

/* Chạm vào lời:
   - câu khác câu đang hát  -> tua tới câu đó
   - từ trong câu đang hát  -> tra từ
   - nhấn giữ một từ bất kỳ -> tra từ ngay, không cần tua */
let press = null, skipClick = false;
const lyr = $('lyrics');
['touchmove', 'wheel'].forEach(ev => lyr.addEventListener(ev, () => { scrollHold = Date.now() + 3000; }, { passive: true }));
lyr.addEventListener('pointerdown', e => {
  skipClick = false;
  const w = e.target.closest('.w');
  if (!w) return;
  press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { press = null; skipClick = true; navigator.vibrate?.(12); wordFrom(w); }, 450) };
});
const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
lyr.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress(); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => lyr.addEventListener(ev, cancelPress));
lyr.addEventListener('contextmenu', e => e.preventDefault());
lyr.addEventListener('click', e => {
  if (skipClick) { skipClick = false; return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'edit') return openSongForm(song);
  if (act === 'sync') return openSyncSheet();
  const row = e.target.closest('.lyr');
  if (!row) return;
  const i = +row.dataset.i, w = e.target.closest('.w'), g = e.target.closest('.gap');
  if (g) return openGap(i);
  if (w && (i === active || song.lines[i].t == null)) return wordFrom(w);
  if (song.lines[i].t != null) userSeek(song.lines[i].t, true);
});
function wordFrom(el) {
  const l = song.lines[+el.closest('.lyr').dataset.i];
  openWord({ word: el.textContent, sentence: l.en, sentenceVi: l.vi, song: song.title });
}

/* ================= BOTTOM SHEET ================= */
let sheetClose = null, sheetOpen = false, ignorePop = 0;
function openSheet(html, onClose) {
  if (sheetOpen && sheetClose) { const f = sheetClose; sheetClose = null; f(true); }
  $('sheetBody').innerHTML = html;
  $('sheetBody').scrollTop = 0;
  sheetClose = onClose || null;
  $('sheet').style.transform = '';
  const h = $('sheetBody').querySelector('h2');
  if (h) $('sheet').setAttribute('aria-label', h.textContent);
  if (!sheetOpen) {
    sheetOpen = true;
    document.body.classList.add('sheet-open');
    $('app').inert = true;
    try { history.pushState({ sheet: 1 }, ''); } catch { }
    $('sheet').focus({ preventScroll: true });
  }
}
function closeSheet(fromBack) {
  if (!sheetOpen) return;
  sheetOpen = false;
  document.body.classList.remove('sheet-open');
  $('app').inert = false;
  $('sheet').style.transform = '';
  document.activeElement?.blur();
  const f = sheetClose; sheetClose = null;
  if (fromBack !== true && history.state?.sheet) { ignorePop++; history.back(); }
  f?.();
}
addEventListener('popstate', () => { if (ignorePop) ignorePop--; else closeSheet(true); }); // nút Back của Android đóng bảng
$('backdrop').onclick = closeSheet;
addEventListener('keydown', e => {
  if (e.key === 'Escape') closeSheet();
  else if (e.code === 'Space' && !sheetOpen && !sync && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName) && !$('tabSing').hidden) { e.preventDefault(); $('btnPlay').click(); }
});
{ // Kéo xuống để đóng
  let y0 = null, dy = 0;
  const g = $('grab'), s = $('sheet');
  g.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; g.setPointerCapture(e.pointerId); s.style.transition = 'none'; });
  g.addEventListener('pointermove', e => { if (y0 != null) { dy = Math.max(0, e.clientY - y0); s.style.transform = `translateY(${dy}px)`; } });
  const end = () => { if (y0 == null) return; y0 = null; s.style.transition = ''; if (dy > 80) closeSheet(); else s.style.transform = ''; };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
}
// iOS: bàn phím phủ lên trang chứ không đẩy trang, nên nâng sheet lên theo
if (window.visualViewport) {
  const f = () => {
    const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--kb', (kb > 80 && visualViewport.scale < 1.05 ? kb : 0) + 'px');
  };
  visualViewport.addEventListener('resize', f); visualViewport.addEventListener('scroll', f);
}
/* Tạm dừng nhạc khi mở bảng, đóng thì phát tiếp */
function holdMusic() {
  const was = P.playing();
  if (was) { breakTake(); P.pause(); }
  return swapped => { speechSynthesis?.cancel(); if (was && !swapped) P.play(); };
}
const markWord = (s, w) => {
  let done = false;
  return splitWords(s).map((p, i) => i % 2 && !done && normWord(p) === normWord(w) ? (done = true, `<mark>${esc(p)}</mark>`) : esc(p)).join('');
};

/* ================= 8. TRA TỪ & ĐIỀN TỪ ================= */
function speak(text, lang = 'en-US', rate = 0.95) {
  if (!('speechSynthesis' in window)) return toast('Trình duyệt này không hỗ trợ đọc phát âm.');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang; u.rate = rate;
  const vs = speechSynthesis.getVoices().filter(v => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
  const v = vs.find(v => /natural|enhanced|premium|google|siri/i.test(v.name)) || vs.find(v => v.default) || vs[0];
  if (v) u.voice = v;
  u.onerror = e => { if (!/interrupted|canceled/.test(e.error)) toast('Máy chưa có giọng đọc tiếng Anh. Cài thêm trong phần Chuyển văn bản thành giọng nói.'); };
  speechSynthesis.speak(u);
}
window.speechSynthesis?.getVoices(); // nạp sẵn danh sách giọng

function openWord({ word, sentence, sentenceVi, song: from }) {
  const release = holdMusic();
  const saved = vocab.find(v => normWord(v.word) === normWord(word));
  const shown = saved?.word || (/^I('|’|$)/.test(word) ? word : word.toLowerCase());
  const guess = lookup(word), mean = saved?.meaning ?? guess;
  openSheet(`
    <h2 class="big" lang="en">${esc(shown)}</h2>
    <div class="row">
      <button class="btn" data-say="en-US">${icon('sound')}US</button>
      <button class="btn" data-say="en-GB">${icon('sound')}UK</button>
      <button class="btn" data-say="line">Cả câu</button>
    </div>
    <div class="quote"><p lang="en">${markWord(sentence, word)}</p>${sentenceVi ? `<p>${esc(sentenceVi)}</p>` : ''}</div>
    <form>
      <label class="field"><span>Nghĩa tiếng Việt</span>
        <input type="text" id="mean" value="${esc(mean)}" placeholder="Nhập nghĩa của từ" autocomplete="off" enterkeyhint="done">
        ${!saved && guess ? '<small>Nghĩa gợi ý có sẵn, bạn sửa lại cho hợp ngữ cảnh nhé.</small>' : ''}
      </label>
      <div class="stack">
        <button class="btn primary">${saved ? 'Cập nhật Sổ tay' : 'Lưu vào Sổ tay'}</button>
        <a class="btn" target="_blank" rel="noopener" href="https://translate.google.com/?sl=en&tl=vi&op=translate&text=${encodeURIComponent(shown)}">Tra trên Google Dịch</a>
      </div>
    </form>`, release);
  const b = $('sheetBody');
  b.querySelectorAll('[data-say]').forEach(x => x.onclick = () =>
    x.dataset.say === 'line' ? speak(sentence, 'en-US', 0.85) : speak(shown, x.dataset.say));
  b.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const meaning = $('mean').value.trim();
    if (saved) saved.meaning = meaning;
    else vocab.unshift({ id: uid(), word: shown, meaning, sentence, sentenceVi: sentenceVi || '', song: from || '', at: Date.now() });
    if (!saveVocab()) return;
    closeSheet();
    renderLyrics(); renderLib();
    toast(saved ? `Đã cập nhật “${shown}”` : `Đã lưu “${shown}” vào Sổ tay`);
  };
}

const STOP = new Set('a an the i you he she it we they me him her us them my your his our their am is are was were be been do does did have has had will would can could to of in on at by for from and or but if so as not no oh ooh ah yeah hey la na uh'.split(' '));
function makeGaps() {
  gaps = new Map(); solved = new Set();
  song.lines.forEach((l, i) => {
    const c = splitWords(l.en).filter((_, k) => k % 2).map((w, n) => ({ w: normWord(w), n })).filter(x => x.w.length > 2 && !STOP.has(x.w));
    if (c.length) gaps.set(i, c[Math.floor(Math.random() * c.length)].n);
  });
}
$('btnGap').onclick = () => {
  if (!song.lines.length) return toast('Bài này chưa có lời để điền từ.');
  gapOn = !gapOn;
  $('btnGap').setAttribute('aria-pressed', gapOn);
  if (gapOn) { makeGaps(); toast('Nhẩm từ còn thiếu khi hát, hoặc chạm ô trống để gõ.'); }
  renderLyrics();
};
function showGapScore() {
  $('gapScore').hidden = !gapOn;
  $('gapScore').textContent = `${solved.size}/${gaps.size} từ`;
}
function openGap(i) {
  const release = holdMusic(), l = song.lines[i], n = gaps.get(i);
  const parts = splitWords(l.en), answer = parts[n * 2 + 1];
  let hint = 1;
  const masked = () => parts.map((p, k) => k === n * 2 + 1 ? `<mark>${esc(answer.slice(0, hint))}${' _'.repeat(answer.length - hint)}</mark>` : esc(p)).join('');
  openSheet(`
    <h2 id="gapLine" lang="en">${masked()}</h2>
    ${l.vi ? `<p class="hint" style="margin:0 0 14px">${esc(l.vi)}</p>` : ''}
    <form class="stack">
      <input type="text" id="gapIn" lang="en" placeholder="Gõ từ còn thiếu" aria-label="Từ còn thiếu" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
      <p id="gapMsg" class="hint" role="status"></p>
      <button class="btn primary">Kiểm tra</button>
      <div class="row">
        <button type="button" class="btn" id="gapHint">Thêm chữ cái</button>
        <button type="button" class="btn" id="gapShow">Hiện đáp án</button>
      </div>
    </form>`, release);
  const inp = $('gapIn');
  inp.focus({ preventScroll: true });
  const finish = () => { solved.add(i); closeSheet(); refreshLine(i); showGapScore(); if (solved.size === gaps.size) toast('Bạn đã điền đủ tất cả các từ!'); };
  const clean = s => normWord(s).replace(/[^\p{L}]/gu, '');
  $('sheetBody').querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (!inp.value.trim()) return;
    if (clean(inp.value) === clean(answer)) { finish(); toast(`Đúng rồi: ${answer}`); }
    else { $('gapMsg').textContent = `Chưa đúng, từ này có ${answer.length} ký tự. Thử lại nhé.`; inp.select(); }
  };
  $('gapHint').onclick = () => { hint = Math.min(answer.length, hint + 1); $('gapLine').innerHTML = masked(); inp.focus(); };
  $('gapShow').onclick = () => { gaps.delete(i); closeSheet(); refreshLine(i); showGapScore(); };
}

/* ================= 9. GẮN MỐC NHANH (SYNC TAP) ================= */
let sync = null;
const REACT = 0.12; // bù độ trễ phản xạ của ngón tay (giây)
$('btnSync').onclick = openSyncSheet;
function openSyncSheet() {
  if (!song.lines.length) return toast('Thêm lời bài hát trước khi gắn mốc.', 'Thêm lời', () => openSongForm(song));
  const from = song.lines.findIndex(l => l.t == null), some = hasTimes();
  P.pause(); breakTake();
  openSheet(`
    <h2>Gắn mốc thời gian</h2>
    <p style="margin-bottom:16px">Nhạc sẽ chạy. Mỗi khi ca sĩ bắt đầu một câu mới, chạm vào màn hình một lần. Chạm nhầm thì bấm “Lùi 1 câu”.</p>
    <div class="stack">
      ${some && from > 0 ? `<button class="btn primary" data-from="${from}">Tiếp tục từ câu ${from + 1}</button>` : ''}
      <button class="btn ${some && from > 0 ? '' : 'primary'}" data-from="0">${some ? 'Gắn lại từ đầu' : 'Bắt đầu'}</button>
      <button class="btn" id="lineEdit">Sửa mốc từng câu</button>
      ${some ? `</div><div class="field" style="margin-top:20px"><span>Lời lệch đều so với nhạc?</span>
        <div class="row">
          <button class="btn" data-off="-0.5">−0.5s</button><button class="btn" data-off="-0.1">−0.1s</button>
          <button class="btn" data-off="0.1">+0.1s</button><button class="btn" data-off="0.5">+0.5s</button>
        </div><small id="offMsg">Bấm − nếu lời hiện muộn, bấm + nếu lời hiện sớm.</small>` : ''}
    </div>`);
  const b = $('sheetBody');
  $('lineEdit').onclick = () => openLineEditor(active >= 0 ? active : 0);
  b.querySelectorAll('[data-from]').forEach(x => x.onclick = () => { closeSheet(); startSync(+x.dataset.from); });
  let sum = 0;
  b.querySelectorAll('[data-off]').forEach(x => x.onclick = () => {
    const d = +x.dataset.off, f = song.lines[firstTimed()].t;
    if (f + d < 0) return toast('Câu đầu đã ở giây 0, không lùi thêm được.');
    song.lines.forEach(l => { if (l.t != null) l.t = +(l.t + d).toFixed(2); if (l.w) l.w = l.w.map(v => v == null ? null : +(v + d).toFixed(2)); });
    sum += d; saveSongs();
    $('offMsg').textContent = `Đã dịch lời ${sum > 0 ? '+' : sum < -0.001 ? '−' : ''}${Math.abs(sum).toFixed(1)} giây.`;
  });
}
/* Sửa mốc của riêng một câu */
function openLineEditor(i) {
  if (!P.ready) return needSource();
  setLoop(false);
  let stopAt = null;
  const L = song.lines;
  openSheet(`
    <div class="line-nav">
      <button class="icon-btn flip" id="lePrev" aria-label="Câu trước">${icon('next')}</button>
      <span class="time" id="leCount"></span>
      <button class="icon-btn" id="leNext" aria-label="Câu sau">${icon('next')}</button>
    </div>
    <h2 id="leText" lang="en"></h2>
    <p id="leTime" role="status"></p>
    <div class="row">
      <button class="btn" data-d="-0.5">−0.5s</button><button class="btn" data-d="-0.1">−0.1s</button>
      <button class="btn" data-d="0.1">+0.1s</button><button class="btn" data-d="0.5">+0.5s</button>
    </div>
    <p class="hint" style="margin-bottom:16px">Bấm − nếu câu này hiện muộn, bấm + nếu hiện sớm. App tự phát lại để bạn nghe thử.</p>
    <div class="stack">
      <button class="btn" id="lePlay"></button>
      <button class="btn primary" id="leHere">${icon('tap')}Câu này bắt đầu ngay lúc này</button>
    </div>`, () => { clearInterval(timer); P.pause(); active = -1; renderLyrics(); tick(); centerActive(false); });
  const nearest = (step) => { for (let k = i + step; k >= 0 && k < L.length; k += step) if (L[k].t != null) return L[k].t; return null; };
  const draw = () => {
    $('leCount').textContent = `Câu ${i + 1} / ${L.length}`;
    $('leText').textContent = L[i].en;
    $('leTime').textContent = L[i].t == null ? 'Chưa có mốc' : fmtFine(L[i].t);
    $('lePrev').disabled = i === 0; $('leNext').disabled = i === L.length - 1;
    $('sheetBody').querySelectorAll('[data-d]').forEach(b => b.disabled = L[i].t == null);
  };
  const preview = () => {
    // Câu chưa có mốc: phát từ mốc gần nhất phía trước để người dùng chờ tới câu này
    P.seek(L[i].t ?? nearest(-1) ?? 0);
    stopAt = L[i].t == null ? null : Math.min(lineEnd(i), L[i].t + 6);
    if (!P.playing()) P.play();
  };
  const setTime = t => {
    const lo = nearest(-1), hi = nearest(1);
    t = +Math.max(0, t).toFixed(2);
    if (lo != null && t < lo + 0.1) return toast(`Phải sau câu trước (${fmtFine(lo)}).`);
    if (hi != null && t > hi - 0.1) return toast(`Phải trước câu sau (${fmtFine(hi)}).`);
    const d = L[i].t == null ? 0 : t - L[i].t;
    if (L[i].w) L[i].w = L[i].w.map(v => v == null ? null : +Math.max(0, v + d).toFixed(2));
    L[i].t = t; saveSongs(); draw();
    return true;
  };
  const go = k => { i = clamp(k, 0, L.length - 1); draw(); if (L[i].t != null) preview(); };
  $('lePrev').onclick = () => go(i - 1);
  $('leNext').onclick = () => go(i + 1);
  $('sheetBody').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (setTime(L[i].t + +b.dataset.d)) preview(); });
  $('lePlay').onclick = () => P.playing() ? P.pause() : preview();
  $('leHere').onclick = () => {
    if (!P.playing()) { P.seek(Math.max(0, (L[i].t ?? nearest(-1) ?? 0) - 2)); stopAt = null; P.play(); return toast('Nhạc đang chạy, bấm lại đúng lúc câu này bắt đầu.'); }
    if (setTime(P.time() - REACT * P.rate())) { stopAt = null; toast(`Đã đặt mốc ${fmtFine(L[i].t)}`); }
  };
  const timer = setInterval(() => {
    const on = P.playing();
    $('lePlay').textContent = on ? `Dừng (${fmtFine(P.time())})` : 'Nghe thử câu này';
    if (on && stopAt != null && !P.pend && P.time() >= stopAt) { stopAt = null; P.pause(); }
  }, 100);
  $('lePlay').textContent = 'Nghe thử câu này';
  draw();
}
const fmtFine = s => { const c = Math.round(s * 100); return Math.floor(c / 6000) + ':' + (c % 6000 / 100).toFixed(2).padStart(5, '0'); };

function startSync(from) {
  if (!P.ready) return needSource();
  setLoop(false);
  sync = { pos: from, times: song.lines.map((l, i) => i < from ? l.t : null), from };
  document.body.classList.add('syncing');
  $('lyrics').hidden = $('controls').hidden = $('chips').hidden = true;
  $('syncPad').hidden = $('syncControls').hidden = false;
  drawSync();
  P.seek(from ? song.lines[from - 1].t : 0);
  P.play();
}
function drawSync() {
  const L = song.lines, p = sync.pos;
  $('syncCount').textContent = `Câu ${p + 1} / ${L.length}`;
  $('syncPrev').textContent = p ? L[p - 1].en : '';
  $('syncNow').textContent = L[p]?.en || '';
  $('syncNext').textContent = L[p + 1]?.en || '';
}
function syncTap() {
  if (!sync) return;
  if (!P.playing()) return P.play();
  const prev = sync.pos ? sync.times[sync.pos - 1] : -1;
  const t = Math.max(0, P.time() - REACT * P.rate());
  if (t <= prev + 0.15) return; // chạm đúp ngoài ý muốn
  sync.times[sync.pos++] = +t.toFixed(2);
  navigator.vibrate?.(10);
  $('syncPad').classList.add('hit'); setTimeout(() => $('syncPad').classList.remove('hit'), 110);
  if (sync.pos >= song.lines.length) endSync(true); else drawSync();
}
$('syncPad').addEventListener('pointerdown', e => { if (e.isPrimary) syncTap(); });
$('syncPad').addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); syncTap(); } });
$('syncPlay').onclick = () => P.playing() ? P.pause() : P.play();
$('syncUndo').onclick = () => {
  if (sync.pos <= 0) return P.seek(0);
  const t = sync.times[--sync.pos] ?? 0;
  sync.times[sync.pos] = null;
  P.seek(Math.max(t - 3, sync.pos ? sync.times[sync.pos - 1] ?? 0 : 0));
  drawSync(); P.play();
};
$('syncDone').onclick = () => endSync(sync.pos > sync.from);
$('syncCancel').onclick = () => endSync(false);
function endSync(keep) {
  if (!sync) return;
  const s = sync; sync = null;
  if (keep) {
    song.lines.forEach((l, i) => { if (l.t !== s.times[i]) { l.t = s.times[i] ?? null; delete l.w; } });
    saveSongs();
  }
  P.pause();
  document.body.classList.remove('syncing');
  $('lyrics').hidden = $('controls').hidden = $('chips').hidden = false;
  $('syncPad').hidden = $('syncControls').hidden = true;
  active = -1; renderLyrics(); $('lyrics').scrollTop = 0; tick();
  const left = song.lines.filter(l => l.t == null).length;
  if (!keep) toast('Đã thoát, giữ nguyên mốc cũ.');
  else toast(left ? `Đã lưu. Còn ${left} câu chưa có mốc.` : 'Đã gắn mốc xong cả bài!', 'Hát thử', () => userSeek(0, true));
}

/* ================= 10. GHI ÂM =================
   Mic thu bằng MediaRecorder; nhớ vị trí bài hát lúc bắt đầu để phát chồng lại với nhạc. */
let rec = null, take = null, takeAudio = null;
$('btnRec').onclick = () => rec ? stopRec() : startRec();
const breakTake = () => { if (rec) rec.clean = false; if (takeAudio?.mix) stopMix(); };

async function startRec() {
  if (rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    return toast('Ghi âm cần trình duyệt mới và link https.');
  rec = { clean: true, chunks: [], starting: true };
  const mine = rec;
  let stream;
  try {
    // Tắt khử vọng: nếu bật, nhiều điện thoại tự vặn nhỏ nhạc nền
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  } catch (e) {
    rec = null;
    return toast(e.name === 'NotAllowedError' ? 'Bạn chưa cho phép dùng micro. Bật lại trong cài đặt trang của trình duyệt.' : 'Không mở được micro.');
  }
  if (rec !== mine) return stream.getTracks().forEach(t => t.stop());
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t));
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  Object.assign(mine, { mr, stream, songId: song.id, starting: false });
  mr.ondataavailable = e => { if (e.data.size) mine.chunks.push(e.data); };
  mr.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    clearInterval(mine.timer);
    recUi(false);
    if (rec === mine) rec = null;
    if (mine.discard || !mine.chunks.length) return;
    if (take) URL.revokeObjectURL(take.url);
    const blob = new Blob(mine.chunks, { type: mr.mimeType || type || 'audio/webm' });
    take = { blob, url: URL.createObjectURL(blob), pos: mine.pos, rate: mine.rate, clean: mine.clean, songId: mine.songId, title: song.title };
    openTake();
  };
  if (!P.playing()) await P.play();
  if (rec !== mine) return stream.getTracks().forEach(t => t.stop());
  // Chờ nhạc thật sự chạy rồi mới thu để hai bên khớp nhau
  for (let i = 0; i < 25 && P.kind === 'yt' && P.ytState !== 1; i++) await new Promise(r => setTimeout(r, 100));
  mr.start(1000);
  mine.pos = P.time(); mine.rate = P.rate(); mine.t0 = Date.now();
  if (!P.playing()) mine.clean = false;
  recUi(true);
  mine.timer = setInterval(() => { $('recLabel').textContent = fmt((Date.now() - mine.t0) / 1000); }, 250);
}
function recUi(on) {
  $('btnRec').setAttribute('aria-pressed', on);
  setIcon('recIcon', on ? 'stop' : 'mic');
  $('recLabel').textContent = on ? '0:00' : 'Ghi âm';
}
function stopRec(discard) {
  const r = rec; if (!r) return;
  if (discard) r.discard = true;
  if (r.mr?.state === 'recording') { const c = r.clean; if (!discard) P.pause(); r.clean = c; r.mr.stop(); }
  else if (discard) { r.stream?.getTracks().forEach(t => t.stop()); rec = null; recUi(false); }
}
function openTake() {
  const canMix = take.clean && take.songId === song.id;
  openSheet(`
    <h2>Bản thu của bạn</h2>
    <div class="stack">
      <audio id="takeEl" controls playsinline src="${take.url}"></audio>
      <button class="btn primary" id="mixBtn" ${canMix ? '' : 'disabled'}>Nghe cùng nhạc nền</button>
      ${canMix ? '' : '<p class="hint">Bạn đã tua, lặp, tạm dừng hoặc đổi tốc độ khi thu, nên không ghép được với nhạc nền.</p>'}
      <div class="row">
        <button class="btn" id="takeSave">${icon('down')}Lưu file</button>
        <button class="btn" id="takeRedo">${icon('mic')}Thu lại</button>
      </div>
      <p class="hint">Đeo tai nghe khi thu để chỉ có giọng bạn. Bản thu mất khi đóng app, hãy lưu file nếu muốn giữ.</p>
    </div>`, () => { stopMix(); takeAudio?.pause(); takeAudio = null; });
  const a = takeAudio = $('takeEl');
  a.mix = false;
  // Chrome ghi webm không có thời lượng; tua tới cuối để trình duyệt tự tính
  a.addEventListener('loadedmetadata', () => {
    if (a.duration === Infinity) { a.currentTime = 1e7; a.addEventListener('durationchange', () => { a.currentTime = 0; }, { once: true }); }
  }, { once: true });
  a.onended = stopMix;
  $('mixBtn').onclick = () => {
    if (a.mix) return stopMix();
    a.pause();
    P.setRate(RATES.includes(take.rate) ? take.rate : 1);
    P.seek(take.pos);
    a.mix = 'wait'; $('mixBtn').textContent = 'Dừng';
    P.play();
    a.muted = true; a.play().then(() => { if (a.mix === 'wait') a.pause(); a.muted = false; }).catch(() => { a.muted = false; }); // mở khóa phát tiếng trên iOS
  };
  $('takeSave').onclick = () => saveFile(take.blob, `${safeName(take.title)} - ban thu.${/mp4/.test(take.blob.type) ? 'm4a' : /ogg/.test(take.blob.type) ? 'ogg' : 'webm'}`);
  $('takeRedo').onclick = () => { const p = take.pos; closeSheet(); P.seek(p); startRec(); };
}
function playTakeTick(t) {
  const a = takeAudio;
  if (a?.mix !== 'wait' || a.muted || !P.playing() || P.pend || t < take.pos + 0.02) return;
  a.mix = 'on';
  a.currentTime = Math.max(0, (t - take.pos) / take.rate);
  a.play().catch(stopMix);
}
function stopMix() {
  const a = takeAudio;
  if (!a?.mix) return;
  a.mix = false; a.pause(); P.pause();
  if ($('mixBtn')) $('mixBtn').textContent = 'Nghe cùng nhạc nền';
}

/* ================= 11. THƯ VIỆN & SỔ TAY ================= */
let seg = 'songs';
function setTab(lib) {
  $('tabSing').hidden = lib; $('tabLib').hidden = !lib;
  $('navSing').toggleAttribute('aria-current', !lib); $('navLib').toggleAttribute('aria-current', lib);
  if (!lib) $('navSing').setAttribute('aria-current', 'page'); else $('navLib').setAttribute('aria-current', 'page');
  if (lib) renderLib(); else centerActive(false);
}
$('navSing').onclick = () => setTab(false);
$('navLib').onclick = () => setTab(true);
const setSeg = s => { seg = s; $('segSongs').ariaSelected = s === 'songs'; $('segVocab').ariaSelected = s === 'vocab'; renderLib(); $('libBody').scrollTop = 0; };
$('segSongs').onclick = () => setSeg('songs');
$('segVocab').onclick = () => setSeg('vocab');

const SRC = { sample: 'Bài mẫu', youtube: 'YouTube', file: 'File trên máy' };
function renderLib() {
  updateBadge();
  if (seg === 'songs') {
    $('libBody').innerHTML = `<button class="btn primary" data-act="add" style="margin-bottom:12px">${icon('plus')}Thêm bài hát</button>` +
      songs.map(s => {
        const left = s.lines.filter(l => l.t == null).length;
        const st = !s.lines.length ? 'chưa có lời' : left === s.lines.length ? 'chưa gắn mốc' : left ? `còn ${left} câu chưa có mốc` : `${s.lines.length} câu`;
        return `<div class="song${s === song ? ' cur' : ''}"><button class="open" data-act="open" data-id="${s.id}"><span class="cover">${coverHtml(s)}</span>
          <span class="min-w-0" style="min-width:0"><strong class="truncate">${esc(s.title)}</strong><small class="truncate">${SRC[s.type]}, ${st}</small></span></button>
          <button class="icon-btn" data-act="more" data-id="${s.id}" aria-label="Tùy chọn cho ${esc(s.title)}">${icon('more')}</button></div>`;
      }).join('') +
      `<button class="btn" data-act="backup" style="margin-top:20px">Sao lưu & khôi phục</button>
       <p class="hint" style="text-align:center">${settings.backupAt ? 'Sao lưu gần nhất: ' + new Date(settings.backupAt).toLocaleDateString('vi-VN') : 'Bạn chưa sao lưu lần nào'}</p>`;
  } else {
    $('libBody').innerHTML = !vocab.length
      ? `<div class="empty"><p>Sổ tay chưa có từ nào. Khi đang hát, chạm vào một từ trong câu sáng rồi bấm “Lưu vào Sổ tay”.</p><button class="btn primary" data-act="sing">Vào bài hát</button></div>`
      : reviewHead() + `<button class="btn" data-act="csv">${icon('down')}Xuất ${vocab.length} từ ra file .csv</button>` + vocab.map(v => `
        <div class="word"><button class="body" data-act="word" data-id="${v.id}">
          <b lang="en">${esc(v.word)}</b><div class="mean">${esc(v.meaning) || '<span class="from">Chưa có nghĩa, chạm để thêm</span>'}</div>
          <div class="sent" lang="en">${markWord(v.sentence, v.word)}</div><div class="from truncate">${dueText(v)}${v.song ? ' · ' + esc(v.song) : ''}</div></button>
          <button class="icon-btn" data-act="say" data-id="${v.id}" aria-label="Phát âm ${esc(v.word)}">${icon('sound')}</button>
          <button class="icon-btn" data-act="delword" data-id="${v.id}" aria-label="Xóa ${esc(v.word)}">${icon('trash')}</button></div>`).join('');
  }
}
$('libBody').onclick = e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const { act, id } = b.dataset;
  const s = songs.find(x => x.id === id), v = vocab.find(x => x.id === id);
  if (act === 'add') openSongForm();
  else if (act === 'open') { setTab(false); if (s !== song) openSong(s); }
  else if (act === 'more') openSongMenu(s);
  else if (act === 'sing') setTab(false);
  else if (act === 'say') speak(v.word);
  else if (act === 'word') openWord(v);
  else if (act === 'csv') exportCsv();
  else if (act === 'review') startReview(false);
  else if (act === 'practice') startReview(true);
  else if (act === 'backup') openBackup();
  else if (act === 'delword') {
    const i = vocab.indexOf(v);
    vocab.splice(i, 1); saveVocab(); renderLib(); renderLyrics();
    toast(`Đã xóa “${v.word}”`, 'Hoàn tác', () => { vocab.splice(Math.min(i, vocab.length), 0, v); saveVocab(); renderLib(); renderLyrics(); });
  }
};
function exportCsv() {
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['Từ', 'Nghĩa', 'Câu tiếng Anh', 'Câu tiếng Việt', 'Bài hát', 'Ngày lưu'],
    ...vocab.map(v => [v.word, v.meaning, v.sentence, v.sentenceVi, v.song, new Date(v.at).toLocaleDateString('vi-VN')])];
  // BOM để Excel đọc đúng dấu tiếng Việt
  saveFile(new Blob(['\uFEFF' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'so-tay-tu-vung.csv');
}

$('btnMore').onclick = () => openSongMenu(song);
function openSongMenu(s) {
  openSheet(`<h2>${esc(s.title)}</h2><div class="stack">
    <button class="btn" id="mEdit">Sửa bài hát và lời</button>
    <button class="btn" id="mLrc" ${s.lines.length ? '' : 'disabled'}>Xuất lời ra file .lrc</button>
    <button class="btn danger" id="mDel" ${songs.length > 1 ? '' : 'disabled'}>Xóa bài hát</button>
    ${songs.length > 1 ? '' : '<p class="hint">Đây là bài duy nhất trong thư viện nên chưa xóa được.</p>'}</div>`);
  $('mEdit').onclick = () => openSongForm(s);
  $('mLrc').onclick = () => saveFile(new Blob([`[ti:${s.title}]\n[ar:${s.artist || ''}]\n${toLrc(s.lines)}\n`], { type: 'text/plain;charset=utf-8' }), safeName(s.title) + '.lrc');
  $('mDel').onclick = () => {
    openSheet(`<h2>Xóa “${esc(s.title)}”?</h2><p style="margin-bottom:16px">Nhạc, lời và mốc thời gian của bài này sẽ mất hẳn. Từ vựng đã lưu vẫn còn.</p>
      <div class="row"><button class="btn" id="dNo">Giữ lại</button><button class="btn danger" id="dYes">Xóa</button></div>`);
    $('dNo').onclick = closeSheet;
    $('dYes').onclick = () => {
      songs = songs.filter(x => x !== s); saveSongs();
      sessionFiles.delete(s.id); idb.del(s.id).catch(() => { });
      closeSheet();
      if (s === song) openSong(songs[0]);
      renderLib(); toast('Đã xóa bài hát');
    };
  };
}

function ytId(u) {
  u = u.trim();
  if (/^[\w-]{11}$/.test(u)) return u;
  return u.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:.*[?&]v=|(?:shorts|embed|live|v)\/))([\w-]{11})(?![\w-])/i)?.[1] || null;
}

/* Thêm / sửa bài hát */
function openSongForm(s) {
  const isSample = s?.type === 'sample';
  let src = s?.type === 'youtube' ? 'youtube' : 'file', file = null;
  P.pause();
  openSheet(`
    <h2>${s ? 'Sửa bài hát' : 'Thêm bài hát'}</h2>
    <form>
      ${isSample ? '' : `
      <div class="field"><span>Nguồn nhạc</span>
        <div class="seg" style="background:var(--bg)"><button type="button" data-src="file">File trên máy</button><button type="button" data-src="youtube">YouTube</button></div>
      </div>
      <div class="field" id="fFile">
        <button type="button" class="btn" id="pickAudio">${icon('note')}<span class="truncate" id="fileName">${s?.type === 'file' ? esc(s.fileName || 'Đổi file nhạc') : 'Chọn file .mp3, .m4a'}</span></button>
        <input type="file" id="audioFile" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg" hidden>
      </div>
      <label class="field" id="fYt"><span>Link YouTube</span>
        <input type="url" id="ytUrl" inputmode="url" autocomplete="off" placeholder="https://youtu.be/…" value="${s?.ytId ? 'https://youtu.be/' + esc(s.ytId) : ''}"></label>`}
      <label class="field"><span>Tên bài hát</span><input type="text" id="fTitle" autocomplete="off" value="${esc(s?.title)}" placeholder="Để trống sẽ lấy theo file hoặc video"></label>
      <label class="field"><span>Ca sĩ</span><input type="text" id="fArtist" autocomplete="off" value="${esc(s?.artist)}"></label>
      <div class="field"><span>Lời bài hát</span>
        <textarea id="fLyrics" aria-label="Lời bài hát" autocapitalize="off" spellcheck="false" placeholder="Mỗi câu tiếng Anh một dòng, câu dịch ở ngay dòng dưới.&#10;&#10;Hoặc: English line | Câu dịch&#10;Hoặc dán nội dung file .lrc">${esc(s ? toLrc(s.lines) : '')}</textarea>
        <small id="lyrInfo" role="status"></small>
        <button type="button" class="btn" id="pickLrc" style="margin-top:10px">Nhập từ file .lrc hoặc .txt</button>
        <input type="file" id="lrcFile" hidden>
      </div>
      <button class="btn primary">${s ? 'Lưu thay đổi' : 'Thêm vào thư viện'}</button>
    </form>`);
  const b = $('sheetBody');
  const showSrc = () => {
    if (isSample) return;
    b.querySelectorAll('[data-src]').forEach(x => x.setAttribute('aria-pressed', x.dataset.src === src));
    $('fFile').hidden = src !== 'file'; $('fYt').hidden = src !== 'youtube';
  };
  const info = () => {
    const { lines } = parseLyrics($('fLyrics').value);
    const nv = lines.filter(l => l.vi).length, nt = lines.filter(l => l.t != null).length;
    $('lyrInfo').textContent = !lines.length ? '' : `Nhận được ${lines.length} câu tiếng Anh, ${nv} câu có dịch, ${nt} câu có mốc thời gian. Câu đầu: “${lines[0].en}”${lines[0].vi ? ` = “${lines[0].vi}”` : ''}`;
  };
  showSrc(); info();
  $('fLyrics').oninput = info;
  if (!isSample) {
    b.querySelectorAll('[data-src]').forEach(x => x.onclick = () => { src = x.dataset.src; showSrc(); });
    $('pickAudio').onclick = () => $('audioFile').click();
    $('audioFile').onchange = e => { if (e.target.files[0]) { file = e.target.files[0]; $('fileName').textContent = file.name; } };
  }
  $('pickLrc').onclick = () => $('lrcFile').click();
  $('lrcFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 1e6) return toast('File này quá lớn, không phải file lời bài hát.');
    const txt = await readText(f), { meta, lines } = parseLyrics(txt);
    if (!lines.length) return toast('Không tìm thấy lời trong file này.');
    $('fLyrics').value = txt.trim();
    if (!$('fTitle').value && meta.ti) $('fTitle').value = meta.ti;
    if (!$('fArtist').value && meta.ar) $('fArtist').value = meta.ar;
    info();
  };
  b.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const { lines } = parseLyrics($('fLyrics').value);
    const o = s || { id: uid(), createdAt: Date.now() };
    const title = $('fTitle').value.trim(), artist = $('fArtist').value.trim();
    const was = s && { type: s.type, ytId: s.ytId };
    let vid = null;
    if (!isSample) {
      if (src === 'youtube') {
        vid = ytId($('ytUrl').value);
        if (!vid) { $('ytUrl').focus(); return toast('Link YouTube chưa đúng. Ví dụ: https://youtu.be/abc123def45'); }
      } else if (!file && s?.type !== 'file') return toast('Hãy chọn một file nhạc.');
    }
    if (vid) { o.type = 'youtube'; o.ytId = vid; delete o.fileName; }
    else if (!isSample) {
      o.type = 'file'; delete o.ytId;
      if (file) {
        o.fileName = file.name;
        sessionFiles.delete(o.id);
        try { await idb.put(o.id, file); navigator.storage?.persist?.(); }
        catch { sessionFiles.set(o.id, file); toast('Máy không đủ chỗ lưu file nhạc. Bài này chỉ nghe được đến khi đóng app.', null, null, 6000); }
      }
    }
    if (o.type === 'youtube' && !title) o.autoTitle = true; else delete o.autoTitle;
    o.title = title || (o.type === 'youtube' ? 'Video YouTube' : (o.fileName || 'Bài hát').replace(/\.[^.]+$/, ''));
    o.artist = artist; o.lines = lines;
    o.hue ??= [20, 230, 165, 330, 200, 300, 45, 255][hash(o.id) % 8];
    if (!s) songs.unshift(o);
    if (!saveSongs()) { if (!s) songs.shift(); return; }
    closeSheet();
    if (s && s === song && !file && was.type === s.type && was.ytId === s.ytId) {
      $('songTitle').textContent = s.title; $('songArtist').textContent = s.artist || SRC[s.type];
      if (gapOn) makeGaps();
      active = -1; setLoop(false); renderLyrics(); tick(); renderLib();
    } else if (!s || s === song) { setTab(false); openSong(o); }
    else renderLib();
  };
}

/* ================= 12. ÔN TỪ VỰNG =================
   Lặp lại ngắt quãng: mỗi lần nhớ đúng thì từ lên một bậc và khoảng cách ôn dài ra;
   quên thì về bậc 0 và gặp lại ngay trong lượt ôn. v.box = bậc, v.due = ngày đến hạn. */
const STEPS = [0, 1, 3, 7, 14, 30, 60]; // số ngày chờ ở mỗi bậc
const ROUND = 20;                       // số từ tối đa mỗi lượt
const dayStart = (add = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + add); return d.getTime(); };
const isDue = v => !v.due || v.due <= Date.now();
const dueList = () => vocab.filter(isDue).sort((a, b) => (a.due || 0) - (b.due || 0) || a.at - b.at);
const daysLeft = v => Math.max(1, Math.round((v.due - dayStart()) / 864e5));
const dueText = v => !v.due ? 'Từ mới' : isDue(v) ? 'Cần ôn hôm nay' : `Ôn lại sau ${daysLeft(v)} ngày`;

function updateBadge() {
  const n = dueList().length, b = $('dueBadge');
  b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
  b.setAttribute('aria-label', `${n} từ cần ôn`);
  try { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch?.(() => { }); } catch { }
}
function reviewHead() {
  const n = dueList().length;
  if (n) return `<button class="btn primary" data-act="review" style="margin-bottom:10px">Ôn ${Math.min(n, ROUND)} từ${n > ROUND ? ` (còn ${n} từ đến hạn)` : ' hôm nay'}</button>`;
  const next = Math.min(...vocab.map(daysLeft));
  return `<div class="notice" style="margin-bottom:10px"><p>Hôm nay bạn đã ôn xong. Lượt tiếp theo sau ${next} ngày.</p><button class="btn primary" data-act="practice">Luyện thêm</button></div>`;
}

function startReview(extra) {
  const queue = (extra ? [...vocab].sort(() => Math.random() - 0.5) : dueList()).slice(0, ROUND);
  if (!queue.length) return;
  const total = queue.length, missed = new Set();
  const release = holdMusic();
  let done = 0;
  openSheet('<div id="rv"></div>', sw => { release(sw); renderLib(); });
  const card = () => {
    const v = queue[0];
    if (!v) {
      $('rv').innerHTML = `<h2>Xong lượt ôn!</h2><p style="margin-bottom:16px">Bạn ôn ${total} từ, nhớ ngay ${total - missed.size} từ.${missed.size ? ' Từ còn quên: ' + esc([...missed].join(', ')) + '.' : ''}</p>
        <div class="stack">${dueList().length && !extra ? '<button class="btn primary" id="rvMore">Ôn tiếp</button>' : ''}<button class="btn" id="rvEnd">Đóng</button></div>`;
      $('rvEnd').onclick = closeSheet;
      if ($('rvMore')) $('rvMore').onclick = () => startReview(false);
      return;
    }
    // Từ đã khá quen thì đảo chiều: nhìn nghĩa, nhớ ra từ tiếng Anh
    const flip = (v.box || 0) >= 2 && !!v.meaning;
    const blank = markWord(v.sentence, v.word).replace(/<mark>.*?<\/mark>/, '<mark>____</mark>');
    $('rv').innerHTML = `
      <p class="time" style="margin-bottom:10px">${done + 1} / ${done + queue.length}</p>
      <h2 class="big" ${flip ? '' : 'lang="en"'}>${esc(flip ? v.meaning : v.word)}</h2>
      <p lang="en" id="rvSent">${flip ? blank : markWord(v.sentence, v.word)}</p>
      <div id="rvBack" hidden>
        <p class="rv-ans">${flip ? `<span lang="en">${esc(v.word)}</span>` : esc(v.meaning) || 'Chưa có nghĩa. Bạn thêm trong Sổ tay nhé.'}</p>
        ${v.sentenceVi ? `<p class="hint">${esc(v.sentenceVi)}</p>` : ''}
      </div>
      <div class="stack" style="margin-top:20px">
        <button class="btn" id="rvSay" ${flip ? 'hidden' : ''}>${icon('sound')}Nghe phát âm</button>
        <button class="btn primary" id="rvShow">Hiện đáp án</button>
        <div class="row" id="rvRate" hidden>
          <button class="btn rate" data-r="0">Quên<small>gặp lại ngay</small></button>
          <button class="btn rate primary" data-r="1">Nhớ<small>${nextText(v, 1)}</small></button>
          <button class="btn rate" data-r="2">Quá dễ<small>${nextText(v, 2)}</small></button>
        </div>
      </div>`;
    $('rvSay').onclick = () => speak(v.word);
    $('rvShow').onclick = () => {
      $('rvBack').hidden = $('rvRate').hidden = $('rvSay').hidden = false;
      $('rvShow').hidden = true;
      if (flip) { $('rvSent').innerHTML = markWord(v.sentence, v.word); speak(v.word); }
    };
    $('rvRate').onclick = e => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      speechSynthesis?.cancel();
      queue.shift();
      const g = +b.dataset.r;
      if (!g) { missed.add(v.word); v.box = 0; v.due = dayStart(); v.last = Date.now(); queue.splice(Math.min(3, queue.length), 0, v); }
      else {
        done++;
        // "Luyện thêm" trước hạn không đẩy lịch ôn ra xa hơn
        if (isDue(v)) { v.box = Math.min(STEPS.length - 1, (v.box || 0) + g); v.due = dayStart(STEPS[v.box]); v.last = Date.now(); }
      }
      saveVocab(); updateBadge(); card();
    };
  };
  const nextText = (v, g) => isDue(v) ? `sau ${STEPS[Math.min(STEPS.length - 1, (v.box || 0) + g)]} ngày` : 'giữ lịch cũ';
  card();
}

/* ================= 13. SAO LƯU & KHÔI PHỤC =================
   Một file .hathoc gồm: "HATHOC1\n" + độ dài phần JSON (10 chữ số) + "\n" + JSON + các file nhạc nối tiếp.
   Nhạc để nguyên dạng nhị phân nên không phải nạp hết vào bộ nhớ. */
const MAGIC = 'HATHOC1\n';
const mb = n => n < 1e5 ? 'dưới 0.1 MB' : (n / 1e6).toFixed(1) + ' MB';

async function openBackup() {
  const music = [];
  for (const s of songs) if (s.type === 'file') {
    const f = sessionFiles.get(s.id) || await idb.get(s.id).catch(() => null);
    if (f) music.push([s.id, f]);
  }
  const size = music.reduce((a, [, f]) => a + f.size, 0);
  openSheet(`
    <h2>Sao lưu & khôi phục</h2>
    <p style="margin-bottom:16px">Tạo một file chứa bài hát, lời, mốc thời gian và từ vựng (kèm lịch ôn). Cất file ở Google Drive, iCloud hoặc gửi cho chính bạn.</p>
    <div class="stack">
      <button class="btn primary" data-bk="1">${music.length ? `Sao lưu kèm nhạc (${mb(size)})` : 'Sao lưu'}</button>
      ${music.length ? '<button class="btn" data-bk="0">Sao lưu không kèm nhạc</button>' : ''}
      <button class="btn" id="bkOpen">Khôi phục từ file</button>
      <input type="file" id="bkFile" hidden>
    </div>`);
  $('sheetBody').querySelectorAll('[data-bk]').forEach(b => b.onclick = async () => {
    const files = b.dataset.bk === '1' ? music : [];
    const head = new Blob([JSON.stringify({
      v: 1, at: Date.now(), songs, vocab,
      audio: files.map(([id, f]) => ({ id, size: f.size, type: f.type, name: f.name || '' }))
    })]);
    const d = new Date(), name = `hat-hoc-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.hathoc`;
    if (await saveFile(new Blob([MAGIC, String(head.size).padStart(10, '0') + '\n', head, ...files.map(x => x[1])], { type: 'application/octet-stream' }), name)) {
      settings.backupAt = Date.now(); saveSettings();
      closeSheet(); renderLib(); toast('Đã tạo file sao lưu. Nhớ cất ở nơi ngoài điện thoại này.');
    }
  });
  $('bkOpen').onclick = () => $('bkFile').click();
  $('bkFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { confirmRestore(await readBackup(f)); }
    catch { toast('File này không phải bản sao lưu của Hát & Học, hoặc đã bị hỏng.'); }
  };
}

/* Đọc và kiểm tra kỹ: file có thể hỏng hoặc bị sửa */
async function readBackup(f) {
  const H = MAGIC.length + 11;
  const pre = await f.slice(0, H).text();
  if (!pre.startsWith(MAGIC)) throw new Error('magic');
  const n = parseInt(pre.slice(MAGIC.length), 10);
  const j = JSON.parse(await f.slice(H, H + n).text());
  if (j.v !== 1 || !Array.isArray(j.songs) || !Array.isArray(j.vocab)) throw new Error('shape');
  const str = x => typeof x === 'string' ? x : '', num = x => Number.isFinite(x) ? x : null;
  const okId = x => typeof x === 'string' && /^[\w-]{1,40}$/.test(x);
  const cleanSongs = j.songs.filter(s => s && okId(s.id) && ['sample', 'file', 'youtube'].includes(s.type) && Array.isArray(s.lines) && (s.type !== 'youtube' || /^[\w-]{11}$/.test(s.ytId))).map(s => {
    const o = { id: s.id, type: s.type, title: str(s.title) || 'Bài hát', artist: str(s.artist), hue: num(s.hue) ?? 280, createdAt: num(s.createdAt) ?? Date.now() };
    if (s.type === 'youtube') { o.ytId = s.ytId; if (s.autoTitle) o.autoTitle = true; }
    if (s.type === 'file') o.fileName = str(s.fileName);
    o.lines = s.lines.filter(l => l && str(l.en)).map(l => {
      const x = { t: num(l.t), en: l.en, vi: str(l.vi) };
      if (x.t != null && Array.isArray(l.w)) x.w = l.w.map(num);
      return x;
    });
    return o;
  });
  const cleanVocab = j.vocab.filter(v => v && okId(v.id) && str(v.word)).map(v => {
    const o = { id: v.id, word: v.word, meaning: str(v.meaning), sentence: str(v.sentence), sentenceVi: str(v.sentenceVi), song: str(v.song), at: num(v.at) ?? Date.now() };
    if (num(v.due)) { o.due = v.due; o.box = clamp(Math.round(num(v.box) ?? 0), 0, STEPS.length - 1); o.last = num(v.last) ?? 0; }
    return o;
  });
  const audio = new Map();
  let pos = H + n;
  for (const a of Array.isArray(j.audio) ? j.audio : []) {
    if (!(a?.size >= 0) || pos + a.size > f.size) throw new Error('cut');
    if (okId(a.id)) audio.set(a.id, new File([f.slice(pos, pos + a.size)], str(a.name) || 'audio', { type: str(a.type) }));
    pos += a.size;
  }
  if (!cleanSongs.length && !cleanVocab.length) throw new Error('empty');
  return { at: num(j.at), songs: cleanSongs, vocab: cleanVocab, audio };
}

function confirmRestore(bk) {
  openSheet(`
    <h2>Khôi phục bản sao lưu${bk.at ? ' ngày ' + new Date(bk.at).toLocaleDateString('vi-VN') : ''}</h2>
    <p style="margin-bottom:16px">File có ${bk.songs.length} bài hát, ${bk.vocab.length} từ vựng, ${bk.audio.size} file nhạc.</p>
    <div class="stack">
      <button class="btn primary" id="rsMerge">Gộp vào dữ liệu hiện có</button>
      <p class="hint">Chỉ thêm những gì máy này chưa có, không xóa gì.</p>
      ${bk.songs.length ? `<button class="btn danger" id="rsAll">Thay toàn bộ</button>
      <p class="hint">Xóa ${songs.length} bài và ${vocab.length} từ đang có trên máy này, dùng dữ liệu trong file.</p>` : ''}
    </div>`);
  $('rsMerge').onclick = () => restore(bk, false);
  if ($('rsAll')) $('rsAll').onclick = () => restore(bk, true);
}

let restoring = false;
async function restore(bk, replace) {
  if (restoring) return;
  restoring = true;
  $('sheetBody').querySelectorAll('.btn').forEach(b => b.disabled = true);
  try {
    const oldSongs = songs, oldVocab = vocab;
    let nextSongs, nextVocab;
    if (replace) { nextSongs = bk.songs; nextVocab = bk.vocab; }
    else {
      const have = new Set(songs.map(s => s.id));
      nextSongs = [...songs, ...bk.songs.filter(s => !have.has(s.id))];
      const mine = new Map(vocab.map(v => [normWord(v.word), { ...v }]));
      for (const v of bk.vocab) {
        const m = mine.get(normWord(v.word));
        if (!m) mine.set(normWord(v.word), v);
        else {
          if (!m.meaning) m.meaning = v.meaning;
          if ((v.last || 0) > (m.last || 0)) { m.box = v.box; m.due = v.due; m.last = v.last; } // giữ tiến độ ôn mới hơn
        }
      }
      nextVocab = [...mine.values()].sort((a, b) => b.at - a.at);
    }
    // Lưu phần chữ trước; hết chỗ thì trả lại như cũ
    songs = nextSongs; vocab = nextVocab;
    if (!saveSongs() || !saveVocab()) { songs = oldSongs; vocab = oldVocab; saveSongs(); saveVocab(); closeSheet(); return; }
    let fail = 0;
    for (const s of songs) if (s.type === 'file' && bk.audio.has(s.id)) {
      if (!replace && (sessionFiles.has(s.id) || await idb.get(s.id).catch(() => null))) continue;
      try { await idb.put(s.id, bk.audio.get(s.id)); sessionFiles.delete(s.id); } catch { fail++; }
    }
    const keep = new Set(songs.map(s => s.id));
    for (const s of oldSongs) if (!keep.has(s.id)) { sessionFiles.delete(s.id); idb.del(s.id).catch(() => { }); }
    navigator.storage?.persist?.();
    closeSheet();
    openSong(songs.find(s => s.id === song.id) || songs[0]);
    renderLib();
    const miss = [];
    for (const s of songs) if (s.type === 'file' && !sessionFiles.has(s.id) && !await idb.get(s.id).catch(() => null)) miss.push(s);
    toast(fail ? `Đã khôi phục, nhưng ${fail} file nhạc không lưu được vì máy hết chỗ.`
      : miss.length ? `Đã khôi phục. ${miss.length} bài cần chọn lại file nhạc.` : 'Đã khôi phục xong.', null, null, 6000);
  } finally { restoring = false; }
}

/* ================= 14. KHỞI ĐỘNG ================= */
updateBadge();
applyVi();
openSong(songs.find(s => s.id === settings.songId) || songs[0]);
saveSongs();
if (!settings.hinted) {
  settings.hinted = true; saveSettings();
  setTimeout(() => toast('Chạm một câu để tua tới. Chạm từ trong câu đang sáng để tra nghĩa.', null, null, 6000), 900);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { onState(); updateBadge(); if (!$('tabLib').hidden && !sheetOpen) renderLib(); } });
addEventListener('resize', () => { if (!sheetOpen) centerActive(false); });

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol))
  navigator.serviceWorker.register('sw.js').catch(() => { });
