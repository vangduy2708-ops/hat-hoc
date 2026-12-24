/* =========================================================
   Hát & Học – echo.js: chế độ "Đọc mẫu"
   Với từng câu: máy đọc câu tiếng Anh -> nhạc chạy đúng câu đó
   cho bạn hát theo -> sang câu kế tiếp. Chạy sau app.js.
   ========================================================= */
'use strict';
{
  let on = false, line = -1, phase = '', turn = 0, inside = false;
  const btn = $('btnEcho');

  function stop() {
    if (!on) return;
    on = false; phase = ''; turn++;
    btn.setAttribute('aria-pressed', false);
    window.speechSynthesis?.cancel();
  }

  function sing(my) {
    if (!on || my !== turn) return;
    phase = 'sing';
    P.play();
  }

  function read(i) {
    const my = ++turn, l = song.lines[i];
    line = i; phase = 'read';
    P.pause();
    inside = true; seekLine(l.t); inside = false;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(l.en);
    u.lang = 'en-US'; u.rate = 0.8;
    const vs = speechSynthesis.getVoices().filter(v => /^en[-_]US/i.test(v.lang));
    const v = vs.find(x => /natural|enhanced|premium|google|siri/i.test(x.name)) || vs[0];
    if (v) u.voice = v;
    u.onend = () => setTimeout(sing, 250, my);
    u.onerror = e => {
      if (my !== turn || /interrupted|canceled/.test(e.error)) return;
      stop(); toast('Máy chưa có giọng đọc tiếng Anh. Cài thêm trong phần Chuyển văn bản thành giọng nói.');
    };
    speechSynthesis.speak(u);
    // Vài máy không báo khi đọc xong: quá lâu thì tự chuyển sang hát
    setTimeout(() => { if (phase === 'read') sing(my); }, 5000 + l.en.length * 150);
  }

  const seekLine = userSeek;
  const nextLine = i => song.lines.findIndex((l, k) => k > i && l.t != null);

  btn.onclick = () => {
    if (on) { stop(); P.pause(); return; }
    if (!('speechSynthesis' in window)) return toast('Trình duyệt này không hỗ trợ đọc phát âm.');
    if (!hasTimes()) return toast('Cần gắn mốc thời gian trước khi dùng Đọc mẫu.', 'Gắn mốc', openSyncSheet);
    if (!P.ready) return needSource();
    setLoop(false);
    on = true;
    btn.setAttribute('aria-pressed', true);
    if (P.kind === 'audio' && audio.paused) audio.play().catch(() => { }); // mở khóa phát tiếng trên iOS
    toast('Nghe câu mẫu, rồi hát theo nhạc. Bấm “Hát lại câu” để nghe lại.');
    read(Math.max(active, firstTimed()));
  };

  setInterval(() => {
    if (!on) return;
    if (loopOn) return stop();
    if (phase !== 'sing' || !P.playing() || P.pend || P.time() < lineEnd(line) - 0.08) return;
    const n = nextLine(line);
    if (n >= 0) read(n); else { stop(); P.pause(); toast('Hết bài rồi. Bạn hát lại cả bài nhé!'); }
  }, 60);
  audio.addEventListener('ended', stop);

  // Chạm câu khác, tua, "Hát lại câu": đọc mẫu câu vừa chọn
  userSeek = (t, play) => {
    if (on && !inside) return read(Math.max(lineAt(t), firstTimed()));
    seekLine(t, play);
  };
  // Nút Phát/Tạm dừng, mở bảng, đổi bài, đổi tab: thoát chế độ
  const play = $('btnPlay').onclick;
  $('btnPlay').onclick = () => { if (on) { stop(); P.pause(); } else play(); };
  const sheet0 = openSheet, tab0 = setTab, song0 = openSong;
  openSheet = (...a) => { if (on) { stop(); P.pause(); } return sheet0(...a); };
  setTab = lib => { if (on) { stop(); P.pause(); } tab0(lib); };
  openSong = s => { stop(); return song0(s); };
}
