// 识字小岛 · 应用逻辑 v0.1
'use strict';

/* ============ 工具 ============ */
const $ = (s) => document.querySelector(s);
const pad = (n) => (n < 10 ? '0' + n : '' + n);
function dateStr(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + (offsetDays || 0));
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
const today = () => dateStr(0);
function shuffle(arr) {
  const r = arr.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
function sample(arr, n) { return shuffle(arr).slice(0, n); }

/* ============ 数据 ============ */
const DATA = window.SHIZI_DATA;
const ORACLE = window.ORACLE_SVG;
const PARTS = window.PARTS;
const POEMS = window.POEMS;
const SENT_FIX = window.SENT_FIX;
const byChar = {};
DATA.forEach((c) => { byChar[c.ch] = c; });
const LESSONS = [];
DATA.forEach((c) => { if (LESSONS.indexOf(c.lesson) < 0) LESSONS.push(c.lesson); });
const SVG_POOL = DATA.filter((c) => c.origin.svg).map((c) => c.ch);
// 写字表（要求会写的字，课本 108 页）
const WRITING = (window.WRITING_CHARS || []).filter(function (c) { return byChar[c]; });
const WSET = {}; WRITING.forEach(function (c) { WSET[c] = 1; });
// 游戏全量字池：2026 修订版识字表 280 字（学字页 85 字 + 课文/园地/拼音全部字）
const GAME_POOL = (function () {
  const seen = {};
  const arr = [];
  (window.GAME_CHARS_V2 || []).forEach(function (c) {
    if (!seen[c.ch]) { seen[c.ch] = 1; arr.push({ ch: c.ch, word: c.word, py: c.py }); }
  });
  // 兜底：V2 未加载时退回学字字库 + 旧课文池
  if (!arr.length) {
    DATA.forEach(function (c) { if (!seen[c.ch]) { seen[c.ch] = 1; arr.push({ ch: c.ch, word: c.words[0] }); } });
    (window.GAME_CHARS || []).forEach(function (c) { if (!seen[c.ch]) { seen[c.ch] = 1; arr.push(c); } });
  }
  return arr;
})();
const MODE_LABEL = { image: '🔍 像什么', story: '📖 小故事', life: '🏠 生活里' };
const AGE_MODE = { preschool: 'image', g1: 'story', upper: 'life' };
const AGE_LABEL = { preschool: '5-6岁', g1: '6-7岁', upper: '7岁+' };

/* ============ 状态 ============ */
const LS_KEY = 'shizi_island_v1';
let S = null;
function defaultState() {
  return { stars: 0, learned: {}, review: {}, wrong: {}, written: {}, ui: { open: {} }, settings: { age: null, tts: true, dailyNew: 5, mode: null }, firstRun: true };
}
function load() {
  try { S = JSON.parse(localStorage.getItem(LS_KEY)) || defaultState(); } catch (e) { S = defaultState(); }
  if (!S.settings) S.settings = { age: null, tts: true, dailyNew: 5, mode: null };
  if (!S.ui) S.ui = { open: {} };
  if (!S.written) S.written = {};
}
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) {} }
load();

/* ============ TTS ============ */
function speak(text, rate) {
  if (!S.settings.tts || !window.speechSynthesis || !text) return;
  try {
    speechSynthesis.cancel();
    setTimeout(function () {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = rate || 0.85;
      const vs = speechSynthesis.getVoices();
      for (let i = 0; i < vs.length; i++) {
        if (vs[i].lang && vs[i].lang.indexOf('zh') === 0) { u.voice = vs[i]; break; }
      }
      speechSynthesis.speak(u);
    }, 30);
  } catch (e) {}
}
function speakCh(ch) { speak(ch); }
function speakT(t) { speak(t.replace(/\\n/g, '')); }

/* ============ toast ============ */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
}

/* ============ 复习引擎 ============ */
const INTERVAL_DAYS = [1, 3, 7, 15];
function dueList() {
  const t = today();
  return Object.keys(S.review).filter(function (ch) { return !S.review[ch].mastered && S.review[ch].due <= t; });
}

/* ============ 路由 ============ */
let TAB = 'learn';
function switchTab(t) {
  TAB = t;
  document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === t); });
  render();
}
function render() {
  const v = $('#view');
  if (TAB === 'learn') v.innerHTML = learnHTML();
  else if (TAB === 'review') { v.innerHTML = '<div id="reviewBox"></div>'; startReviewSession(); }
  else if (TAB === 'games') v.innerHTML = gamesHTML();
  else v.innerHTML = meHTML();
  $('#starCount').textContent = S.stars;
  updateReviewBadge();
}
function updateReviewBadge() {
  const n = dueList().length;
  const b = $('#reviewBadge');
  b.textContent = n > 0 ? n : '';
  b.style.display = n > 0 ? 'flex' : 'none';
}

/* ============ 学字 ============ */
function learnedToday() {
  const t = today();
  return Object.keys(S.learned).filter(function (ch) { return S.learned[ch] === t; }).length;
}
function tileClass(ch) {
  let cls = 'tile';
  if (S.learned[ch]) cls += ' learned';
  if (S.review[ch] && !S.review[ch].mastered && S.review[ch].due <= today()) cls += ' due';
  return cls;
}
function tileHTML(c) {
  let badge = '';
  if (S.review[c.ch] && S.review[c.ch].mastered) badge = '🏅';
  else if (S.review[c.ch] && S.review[c.ch].due <= today() && !S.review[c.ch].mastered) badge = '🔁';
  else if (S.learned[c.ch]) badge = '✅';
  const wm = WSET[c.ch] ? '<span class="wmark">✏️</span>' : '';
  return '<button class="' + tileClass(c.ch) + '" onclick="APP.openCard(\'' + c.ch + '\')">' + wm + '<span class="badge">' + badge + '</span><span class="tc kai">' + c.ch + '</span><span class="py">' + c.py + '</span></button>';
}
function learnHTML() {
  const t = today();
  const newToday = learnedToday();
  const done = Object.keys(S.learned).length;
  const dueN = dueList().length;
  let html = '<div class="panel"><div class="row-between"><div><b>🌱 今日新字</b> <span class="muted sm">建议 ' + S.settings.dailyNew + ' 个，已学 ' + newToday + ' 个</span></div></div>' +
    '<div class="pbar"><i style="width:' + Math.min(100, (newToday / S.settings.dailyNew) * 100) + '%"></i></div>' +
    '<div class="muted sm" style="margin-top:6px">已认 ' + done + ' / ' + DATA.length + ' 字 · 今日待复习 ' + dueN + ' 个</div></div>';
  // 写字表速查面板
  if (WRITING.length) {
    const wDone = WRITING.filter(function (c) { return S.learned[c]; }).length;
    const wPass = WRITING.filter(function (c) { return S.written && S.written[c]; }).length;
    const wOpen = !!S.ui.openWrite;
    html += '<div class="lesson-box"><button class="lesson-head" onclick="APP.toggleWritePanel()">' +
      '<span class="l-name">✏️ 写字表</span>' +
      '<span class="l-bar"><i style="width:' + Math.round((wDone / WRITING.length) * 100) + '%"></i></span>' +
      '<span class="l-prog">会认 ' + wDone + '/' + WRITING.length + ' · 默写 ' + wPass + '</span>' +
      '<span class="l-arrow">' + (wOpen ? '▾' : '▸') + '</span></button>';
    if (wOpen) {
      html += '<div class="grid">' + WRITING.map(function (ch) { return tileHTML(byChar[ch]); }).join('') + '</div>';
    }
    html += '</div>';
  }
  LESSONS.forEach(function (ls) {
    const st = lessonState(ls);
    const open = isLessonOpen(ls);
    const pct = st.total ? Math.round((st.n / st.total) * 100) : 0;
    html += '<div class="lesson-box"><button class="lesson-head" onclick="APP.toggleLesson(\'' + ls + '\')">' +
      '<span class="l-name">' + ls + '</span>' +
      '<span class="l-bar"><i style="width:' + pct + '%"></i></span>' +
      '<span class="l-prog">' + st.n + '/' + st.total + '</span>' +
      '<span class="l-arrow">' + (open ? '▾' : '▸') + '</span></button>';
    if (open) {
      html += '<div class="grid">';
      st.chars.forEach(function (c) { html += tileHTML(c); });
      html += '</div>';
    }
    html += '</div>';
  });
  return html;
}
function toggleWritePanel() {
  S.ui.openWrite = !S.ui.openWrite;
  save();
  render();
}
function lessonState(ls) {
  const chars = DATA.filter(function (c) { return c.lesson === ls; });
  return {
    chars: chars,
    n: chars.filter(function (c) { return S.learned[c.ch]; }).length,
    total: chars.length
  };
}
function firstUnfinishedLesson() {
  for (let i = 0; i < LESSONS.length; i++) {
    const cs = DATA.filter(function (c) { return c.lesson === LESSONS[i]; });
    if (cs.some(function (c) { return !S.learned[c.ch]; })) return LESSONS[i];
  }
  return LESSONS[0];
}
function isLessonOpen(ls) {
  if (S.ui.open[ls] !== undefined) return S.ui.open[ls];
  return ls === firstUnfinishedLesson();
}
function toggleLesson(ls) {
  S.ui.open[ls] = !isLessonOpen(ls);
  save();
  render();
}

/* ============ 字卡 ============ */
let cardWriter = null;
let writeCh = null;
function openCard(ch) {
  const c = byChar[ch];
  cardWriter = null;
  const learned = !!S.learned[ch];
  const mode = S.settings.mode || AGE_MODE[S.settings.age] || 'story';
  const svg = c.origin.svg ? ORACLE[c.origin.svg] : null;
  let html = '<div class="card-top"><button class="btn ghost sm" onclick="APP.closeCard()">← 返回</button><span class="muted sm">' + (learned ? '✅ 已学过 · ' : '🌱 新字 · ') + c.lesson + '</span></div>';
  html += '<div class="card-hero"><button class="btn sound" onclick="APP.speakCh(\'' + ch + '\')">🔊</button><span class="hero-char big-char kai" onclick="APP.speakCh(\'' + ch + '\')">' + ch + '</span><span class="py-big">' + c.py + ' · ' + c.strokes + '画</span><span class="muted xs">点字听读音</span></div>';
  if (window.HANZI_DATA && window.HANZI_DATA[ch] && window.HanziWriter) {
    html += '<div class="panel"><b>✍️ 笔顺</b><div class="stroke-row"><div id="strokeBox"></div><div class="stroke-btns"><button class="btn" onclick="APP.strokeAnimate()">▶️ 看笔顺</button><button class="btn" onclick="APP.strokeQuiz()">✍️ 描红</button></div></div></div>';
  }
  html += '<div class="panel"><div class="mode-tabs">' +
    ['image', 'story', 'life'].map(function (m) {
      return '<button class="mtab ' + (m === mode ? 'active' : '') + '" data-mode="' + m + '" onclick="APP.setMode(\'' + m + '\',\'' + ch + '\')">' + MODE_LABEL[m] + '</button>';
    }).join('') + '</div>' +
    '<div id="modeBody" class="mode-body">' + c.modes[mode] + '</div></div>';
  html += '<div class="panel"><b>🧬 字源</b> <span class="tag">' + c.origin.type + '</span><div class="origin-row">';
  if (svg) html += '<div><div class="oracle-box"><svg viewBox="0 0 100 100" class="oracle">' + svg + '</svg></div><div class="muted xs center">甲骨文</div></div><div class="arrow">→</div>';
  html += '<div class="kai-box"><div class="big-char kai" style="font-size:64px">' + ch + '</div><div class="muted xs center">楷体</div></div></div><p class="origin-story">' + c.origin.story + '</p></div>';
  html += '<div class="panel"><b>🔤 组词</b> <span class="muted xs">点点读</span><div class="chips">' +
    c.words.map(function (w) { return '<button class="chip" onclick="APP.speakT(\'' + w + '\')">' + w + '</button>'; }).join('') + '</div></div>';
  const src = c.sentence.src;
  html += '<div class="panel"><b>📚 句子</b> <span class="muted xs">点句子听朗读</span><p class="sentence" onclick="APP.speakT(\'' + c.sentence.text + '\')">' + c.sentence.text + '</p>';
  if (src) {
    html += '<div class="src-card"><div class="src-head">📖 来源卡 <span class="tag">' + src.kind + '</span></div>';
    if (src.excerpt) html += '<div class="src-excerpt kai">' + src.excerpt.replace(/\n/g, '<br>') + '</div>';
    if (src.book) html += '<div class="src-book">' + src.book + '</div>';
    if (src.kw) html += '<button class="btn sm" onclick="APP.openSource(\'' + src.kw + '\')">去微信读书搜这本书 ↗</button><div class="muted xs" style="margin-top:4px">站内不存放正文 · 跳转正版平台阅读</div>';
    html += '</div>';
  }
  html += '</div>';
  const cta = learned
    ? '<button class="btn primary big" onclick="APP.closeCard()">再读一遍，真棒 🎉</button>'
    : '<button class="btn primary big" onclick="APP.openWriteChallenge(\'' + ch + '\')">我学会了 · 写一写 ✏️</button>';
  // 底部悬浮 CTA：滚动到任何位置都可直接点击
  $('#cardLayer').innerHTML = '<div class="scroll card-scroll">' + html + '</div><div class="card-cta">' + cta + '</div>';
  $('#cardLayer').classList.remove('hidden');
  $('#cardLayer').scrollTop = 0;
  if (window.HANZI_DATA && window.HANZI_DATA[ch] && window.HanziWriter) initStroke(ch);
}
function setMode(m, ch) {
  S.settings.mode = m; save();
  document.querySelectorAll('.mtab').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === m); });
  $('#modeBody').textContent = byChar[ch].modes[m];
}
function initStroke(ch) {
  const mount = $('#strokeBox');
  if (!mount || !window.HanziWriter) return;
  try {
    // 书写区随屏幕放大：保证小朋友手指描红空间（200-280px）
    const size = Math.min(280, Math.max(200, Math.floor(window.innerWidth * 0.6)));
    mount.style.width = size + 'px';
    mount.style.height = size + 'px';
    cardWriter = HanziWriter.create(mount, ch, {
      width: size, height: size, padding: 8, showOutline: true,
      strokeAnimationSpeed: 1.2, delayBetweenStrokes: 320,
      charDataLoader: function (c) { return window.HANZI_DATA[c]; }
    });
    cardWriter.animateCharacter();
  } catch (e) { cardWriter = null; }
}
function strokeAnimate() { if (cardWriter) cardWriter.animateCharacter(); }
function strokeQuiz() {
  if (!cardWriter) return;
  cardWriter.quiz({
    showHintAfterMisses: 1,
    leniency: 1.6, // 描红容差放宽，小朋友手抖也容易成功
    onComplete: function () {
      S.stars += 1;
      save();
      const sc = $('#starCount');
      if (sc) sc.textContent = S.stars;
      toast('描红完成 🎉 ⭐+1');
    }
  });
  toast('用手指按笔画顺序描红');
}
function closeCard() { $('#cardLayer').classList.add('hidden'); $('#cardLayer').innerHTML = ''; cardWriter = null; }
function markLearned(ch, stars) {
  stars = stars || 2;
  if (!S.learned[ch]) {
    S.learned[ch] = today();
    S.review[ch] = { stage: 0, due: today(), mastered: false };
    S.stars += stars;
    if (stars >= 3) {
      if (!S.written) S.written = {};
      S.written[ch] = (S.written[ch] || 0) + 1;
    }
    save();
    toast('⭐+' + stars + ' 学会「' + ch + '」！稍后来巩固一下');
  }
  closeCard();
  render();
}
/* ============ 默写挑战（田字格盲写） ============ */
function openWriteChallenge(ch) {
  writeCh = ch;
  cardWriter = null;
  const c = byChar[ch];
  const html = '<div class="card-top"><button class="btn ghost sm" onclick="APP.closeCard()">← 不写了</button><span class="muted sm">✏️ 默写挑战 · 写对 +3⭐</span></div>' +
    '<div class="panel center"><div class="write-hint">🔊 <b>' + c.py + '</b> · ' + c.words.join('、') + '</div>' +
    '<div class="muted xs" style="margin-top:4px">想一想这个字的样子，在田字格里按笔顺写出来</div>' +
    '<div id="writeBox" class="tian-ge"></div>' +
    '<div class="row-center" style="margin-top:12px"><button class="btn" onclick="APP.startWriteQuiz(\'' + ch + '\')">▶️ 开始写</button><button class="btn ghost" onclick="APP.peekCharacter()">👀 看一眼</button></div>' +
    '<div id="writeFb" class="feedback center"></div></div>' +
    '<button class="btn primary big" onclick="APP.markLearned(\'' + ch + '\', 2)">跳过挑战，直接学会 +2⭐</button>';
  $('#cardLayer').innerHTML = '<div class="scroll card-scroll">' + html + '</div>';
  $('#cardLayer').classList.remove('hidden');
  $('#cardLayer').scrollTop = 0;
  speak(c.py);
}
function startWriteQuiz(ch) {
  window.__writeMisses = 0;
  const mount = $('#writeBox');
  if (!mount || !window.HanziWriter || !window.HANZI_DATA[ch]) { markLearned(ch, 2); return; }
  const size = Math.min(300, Math.max(220, Math.floor(window.innerWidth * 0.7)));
  mount.style.width = size + 'px';
  mount.style.height = size + 'px';
  try {
    cardWriter = HanziWriter.create(mount, ch, {
      width: size, height: size, padding: 12,
      showOutline: false, // 盲写：不显示轮廓，凭记忆写
      charDataLoader: function (c) { return window.HANZI_DATA[c]; }
    });
    cardWriter.quiz({
      showHintAfterMisses: 1, // 写错一次后淡提示该笔走向
      leniency: 1.7,
      onMissedStroke: function () {
        window.__writeMisses++;
        if (window.__writeMisses === 3) toast('想不起来？点「👀 看一眼」');
      },
      onComplete: function () {
        const fb = $('#writeFb');
        if (fb) fb.innerHTML = '<div class="good pop">🎉 写对啦！笔顺满分！</div>';
        speak('写得真棒');
        setTimeout(function () { markLearned(ch, 3); }, 1300);
      }
    });
    toast('按笔顺写出「' + byChar[ch].words[0] + '」的字');
  } catch (e) { markLearned(ch, 2); }
}
function peekCharacter() {
  // 未开始写时先自动激活书写，再淡显提示字
  if (!cardWriter && writeCh) startWriteQuiz(writeCh);
  if (!cardWriter) return;
  setTimeout(function () {
    if (!cardWriter) return;
    try {
      cardWriter.showCharacter();
      setTimeout(function () { if (cardWriter) cardWriter.hideCharacter(); }, 1500);
    } catch (e) {}
  }, 600);
}

/* ============ 复习 ============ */
let RQ = null;
function startReviewSession() {
  const box = $('#reviewBox');
  if (!box) return;
  if (!RQ || RQ.done) {
    const list = dueList();
    if (!list.length) {
      const upcoming = Object.keys(S.review).filter(function (ch) { return !S.review[ch].mastered; })
        .sort(function (a, b) { return S.review[a].due.localeCompare(S.review[b].due); }).slice(0, 5);
      box.innerHTML = '<div class="panel center"><div class="emoji">🌤️</div><b>今天没有到期字</b><p class="muted">先去学新字或玩个游戏吧</p>' +
        (upcoming.length ? '<div class="muted sm">最近要复习：' + upcoming.map(function (ch) { return ch + '(' + S.review[ch].due + ')'; }).join('、') + '</div>' : '') +
        '<div class="row-center gap" style="margin-top:10px"><button class="btn primary" onclick="APP.switchTab(\'games\')">去玩游戏 🎮</button></div></div>';
      return;
    }
    RQ = { list: shuffle(list), idx: 0, right: 0, wrong: 0, done: false };
  }
  showReviewCard();
}
function showReviewCard() {
  const box = $('#reviewBox');
  if (!box) return;
  if (RQ.idx >= RQ.list.length) {
    RQ.done = true;
    box.innerHTML = '<div class="panel center"><div class="emoji">🎉</div><b>复习完成！</b><p class="muted">认识 ' + RQ.right + ' 个 · 回炉 ' + RQ.wrong + ' 个</p>' +
      '<div class="row-center gap" style="margin-top:10px"><button class="btn primary" onclick="APP.reviewAgain()">再来一轮</button><button class="btn ghost" onclick="APP.switchTab(\'games\')">去玩游戏</button></div></div>';
    return;
  }
  const ch = RQ.list[RQ.idx];
  box.innerHTML = '<div class="panel center"><div class="progress-mini">' + (RQ.idx + 1) + ' / ' + RQ.list.length + '</div>' +
    '<div class="review-char big-char kai">' + ch + '</div>' +
    '<div class="row-center gap" style="margin-top:14px"><button class="btn primary" onclick="APP.reviewAnswer(\'' + ch + '\', true)">认识 😄</button>' +
    '<button class="btn warn" onclick="APP.reviewAnswer(\'' + ch + '\', false)">不太认识 🤔</button></div>' +
    '<div class="muted xs" style="margin-top:8px"><button class="btn ghost sm" onclick="APP.speakCh(\'' + ch + '\')">🔊 听读音</button></div>' +
    '<div id="reviewFeedback" class="feedback"></div></div>';
  speak(ch);
}
function reviewAnswer(ch, ok) {
  const fb = $('#reviewFeedback');
  const c = byChar[ch];
  const st = S.review[ch];
  if (ok) {
    st.stage += 1;
    if (st.stage > 4) { st.mastered = true; st.due = '9999-12-31'; }
    else st.due = dateStr(INTERVAL_DAYS[st.stage - 1]);
    S.stars += 1; RQ.right++;
    fb.innerHTML = '<div class="good pop">' + ch + '（' + c.py + '）✅ ' + (st.mastered ? '毕业啦！🏅' : '下次 ' + st.due + ' 见') + ' · ⭐+1</div>';
    speak(ch);
  } else {
    st.stage = 0; st.due = today();
    S.wrong[ch] = (S.wrong[ch] || 0) + 1;
    RQ.wrong++;
    RQ.list.push(ch);
    fb.innerHTML = '<div class="bad">' + ch + '（' + c.py + '）回炉再记，等会儿再来 👉 ' + c.words.join('、') + '</div>';
    speak(ch);
  }
  save();
  $('#starCount').textContent = S.stars;
  setTimeout(function () { RQ.idx++; showReviewCard(); }, 1500);
}
function reviewAgain() { RQ = null; startReviewSession(); }

/* ============ 游戏总入口 ============ */
let G = null;
const PART_DISTRACT = ['朋', '森', '众', '尘', '苗', '灯', '唱', '杏', '困', '体'];
function gamesHTML() {
  const games = [
    ['oracle', '🧩', '看图猜字', '甲骨文图画，猜猜是哪个字'],
    ['sound', '👂', '听音选字', '听读音，选出正确的字'],
    ['word', '🔗', '字词连线', '把字和词语连起来'],
    ['part', '🧱', '部件拼装', '日+月=明，拼出新字'],
    ['fix', '🩹', '句子复原', '把打乱的字排回句子'],
    ['find', '🔎', '找字大冒险', '在古诗里点亮学过的字']
  ];
  return '<div class="panel"><b>🎮 游戏岛</b><div class="muted sm">玩对一题 +1⭐，题目都来自你学过的字</div><div class="game-grid">' +
    games.map(function (g) {
      return '<button class="game-card" onclick="APP.openGame(\'' + g[0] + '\')"><span class="gemoji">' + g[1] + '</span><b>' + g[2] + '</b><span class="muted sm">' + g[3] + '</span></button>';
    }).join('') + '</div></div>';
}
function openGame(name) {
  G = { name: name, rounds: (name === 'word' || name === 'fix' || name === 'find') ? 1 : 5, idx: 0, score: 0 };
  $('#gameLayer').classList.remove('hidden');
  $('#gameLayer').scrollTop = 0;
  if (name === 'oracle') oracleRound();
  else if (name === 'sound') soundRound();
  else if (name === 'word') wordRound();
  else if (name === 'part') partRound();
  else if (name === 'fix') fixIntro();
  else findIntro();
}
function closeGame() { $('#gameLayer').classList.add('hidden'); $('#gameLayer').innerHTML = ''; G = null; render(); }
function replayGame() { const n = G.name; closeGame(); openGame(n); }
function gameShell(title, body) {
  $('#gameLayer').innerHTML = '<div class="scroll"><div class="card-top"><button class="btn ghost sm" onclick="APP.closeGame()">← 退出</button><b>' + title + '</b><span class="muted sm">' + (G.idx + 1) + ' / ' + G.rounds + ' · ⭐' + G.score + '</span></div>' + body + '</div>';
  $('#gameLayer').scrollTop = 0;
}
function gameEnd(title) {
  $('#gameLayer').innerHTML = '<div class="scroll"><div class="panel center"><div class="emoji">🎉</div><b>' + title + '完成！</b><p class="muted">得分 ' + G.score + ' ⭐</p>' +
    '<div class="row-center gap" style="margin-top:10px"><button class="btn primary" onclick="APP.replayGame()">再来一次</button><button class="btn ghost" onclick="APP.closeGame()">返回</button></div></div></div>';
}
function addStar() { G.score++; S.stars++; save(); $('#starCount').textContent = S.stars; }

/* ---- 看图猜字 ---- */
function oracleRound() {
  if (G.idx >= G.rounds) return gameEnd('看图猜字');
  const target = SVG_POOL[Math.floor(Math.random() * SVG_POOL.length)];
  const opts = shuffle([target].concat(sample(SVG_POOL.filter(function (c) { return c !== target; }), 3)));
  const c = byChar[target];
  gameShell('🧩 看图猜字', '<div class="oracle-big"><svg viewBox="0 0 100 100" class="oracle">' + ORACLE[c.origin.svg] + '</svg></div>' +
    '<div class="muted sm center">这是古人画的什么字？</div>' +
    '<div class="opt-grid">' + opts.map(function (o) {
      return '<button class="opt big-char kai" onclick="APP.oraclePick(\'' + o + '\',\'' + target + '\',this)">' + o + '</button>';
    }).join('') + '</div><div id="ghint" class="muted sm center"></div>');
}
function oraclePick(pick, target, btn) {
  if (pick === target) {
    btn.classList.add('right');
    addStar(); speak(target); toast('答对啦 ⭐+1');
    setTimeout(function () { G.idx++; oracleRound(); }, 900);
  } else {
    btn.classList.add('shake');
    $('#ghint').textContent = '提示：' + byChar[target].origin.story;
    speak('再想一想');
  }
}

/* ---- 听音选字 ---- */
// 游戏池字信息：优先学字页完整字卡，缺失时回退游戏池条目（修复全量池后 byChar 查不到导致的卡死）
function poolInfo(ch) {
  if (byChar[ch]) return { py: byChar[ch].py, word: byChar[ch].words[0] };
  const g = GAME_POOL.find(function (x) { return x.ch === ch; });
  return g ? { py: g.py || '', word: g.word || ch } : { py: '', word: ch };
}
function soundRound() {
  if (G.idx >= G.rounds) return gameEnd('听音选字');
  const pool = GAME_POOL.map(function (x) { return x.ch; });
  const target = pool[Math.floor(Math.random() * pool.length)];
  G._target = target;
  const opts = shuffle([target].concat(sample(pool.filter(function (c) { return c !== target; }), 3)));
  gameShell('👂 听音选字', '<div class="row-center gap" style="margin:10px 0"><button class="btn" onclick="APP.speakCh(\'' + target + '\')">🔊 再听一遍</button></div>' +
    '<div class="muted sm center">听一听，选出正确的字</div>' +
    '<div class="opt-grid">' + opts.map(function (o) {
      return '<button class="opt big-char kai" onclick="APP.soundPick(\'' + o + '\',this)">' + o + '</button>';
    }).join('') + '</div><div id="ghint" class="muted sm center"></div>');
  speak(target);
}
function soundPick(pick, btn) {
  const t = G._target;
  if (pick === t) {
    btn.classList.add('right');
    addStar(); speak(poolInfo(t).word);
    setTimeout(function () { G.idx++; soundRound(); }, 900);
  } else {
    btn.classList.add('shake');
    $('#ghint').textContent = '提示：拼音是 ' + poolInfo(t).py;
  }
}

/* ---- 字词连线 ---- */
function wordRound() {
  const picks = sample(GAME_POOL, 4);
  const pairs = picks.map(function (p) {
    return { ch: p.ch, word: p.word };
  });
  G.pairs = pairs; G.sel = null; G.left = pairs.length; G.rounds = 1;
  const wordsShuffled = shuffle(pairs);
  G.wchar = wordsShuffled.map(function (p) { return p.ch; });
  gameShell('🔗 字词连线', '<div class="muted sm center">先点一个字，再点它的词语</div>' +
    '<div class="match-wrap"><div class="match-col">' +
    shuffle(pairs).map(function (p) {
      return '<button class="opt kai" onclick="APP.wordSelChar(\'' + p.ch + '\',this)">' + p.ch + '</button>';
    }).join('') + '</div><div class="match-col">' +
    wordsShuffled.map(function (p, i) {
      return '<button class="opt" onclick="APP.wordSelWord(this,' + i + ')">' + p.word + '</button>';
    }).join('') + '</div></div><div id="ghint" class="muted sm center"></div>');
}
function wordSelChar(ch, btn) {
  if (btn.classList.contains('locked')) return;
  document.querySelectorAll('.match-col .opt.sel').forEach(function (e) { e.classList.remove('sel'); });
  btn.classList.add('sel');
  G.sel = { ch: ch, btn: btn };
}
function wordSelWord(btn, i) {
  if (btn.classList.contains('locked')) return;
  if (!G.sel) { toast('先点一个字哦'); return; }
  const ch = G.wchar[i];
  if (ch === G.sel.ch) {
    btn.classList.add('right', 'locked');
    G.sel.btn.classList.add('right', 'locked');
    G.sel.btn.classList.remove('sel');
    G.sel = null; G.left--;
    addStar(); speak(btn.textContent);
    if (G.left === 0) {
      toast('全部连对！⭐+' + G.pairs.length);
      setTimeout(function () { G.idx = G.rounds; gameEnd('字词连线'); }, 900);
    }
  } else {
    btn.classList.add('shake');
    $('#ghint').textContent = '不对哦，再想想「' + G.sel.ch + '」的词语';
    setTimeout(function () { btn.classList.remove('shake'); }, 450);
  }
}

/* ---- 部件拼装 ---- */
function partRound() {
  if (G.idx >= G.rounds) return gameEnd('部件拼装');
  const p = PARTS[Math.floor(Math.random() * PARTS.length)];
  G._p = p;
  const pool = PART_DISTRACT.concat(PARTS.map(function (x) { return x.r; }).filter(function (x) { return x !== p.r; }));
  const opts = shuffle([p.r].concat(sample(pool, 3)));
  gameShell('🧱 部件拼装', '<div class="part-row"><span class="big-char kai">' + p.a + '</span><span class="plus">+</span><span class="big-char kai">' + p.b + '</span><span class="plus">=</span><span class="qbox">?</span></div>' +
    '<div class="muted sm center">两个部件拼一起，是什么字？</div>' +
    '<div class="opt-grid">' + opts.map(function (o) {
      return '<button class="opt big-char kai" onclick="APP.partPick(\'' + o + '\',this)">' + o + '</button>';
    }).join('') + '</div><div id="ghint" class="muted sm center"></div>');
}
function partPick(pick, btn) {
  const p = G._p;
  if (pick === p.r) {
    btn.classList.add('right');
    addStar();
    $('#ghint').textContent = p.hint;
    speak(p.r);
    setTimeout(function () { G.idx++; partRound(); }, 1600);
  } else {
    btn.classList.add('shake');
    speak('不对哦，再试试');
    setTimeout(function () { btn.classList.remove('shake'); }, 450);
  }
}

/* ---- 句子复原 ---- */
function fixIntro() {
  const s = SENT_FIX[Math.floor(Math.random() * SENT_FIX.length)];
  G._fix = s; G.rounds = 1;
  gameShell('🩹 句子复原', '<div class="panel"><b>📖 ' + s.title + '</b><p class="sentence" onclick="APP.speakT(\'' + s.text + '\')">' + s.text + '</p>' +
    '<button class="btn" onclick="APP.speakT(\'' + s.text + '\')">🔊 听一遍</button>' +
    '<div class="muted sm" style="margin-top:8px">听完后，把打乱的字排回原句</div>' +
    '<button class="btn primary" style="margin-top:10px" onclick="APP.fixPlay()">开始拼句子 →</button></div>');
}
function fixPlay() {
  const s = G._fix;
  G.bank = shuffle(s.text.replace(/[^\u4e00-\u9fa5]/g, '').split('').map(function (c, i) { return { c: c, id: i, used: false }; }));
  gameShell('🩹 句子复原', '<div class="fix-slots" id="fixSlots">' +
    s.text.split('').map(function (ch) {
      return /[\u4e00-\u9fa5]/.test(ch)
        ? '<span class="slot kai" onclick="APP.fixUnslot(this)"></span>'
        : '<span class="punct kai">' + ch + '</span>';
    }).join('') + '</div><div class="fix-bank" id="fixBank"></div>' +
    '<div id="ghint" class="muted sm center">点下面的字放进格子里，点格子里的字可以取回</div>');
  renderFixBank();
}
function renderFixBank() {
  const el = $('#fixBank');
  if (!el) return;
  el.innerHTML = G.bank.filter(function (b) { return !b.used; }).map(function (b) {
    return '<button class="opt kai" onclick="APP.fixSlot(this,' + b.id + ')">' + b.c + '</button>';
  }).join('');
}
function fixSlot(btn, id) {
  const slotEls = Array.prototype.slice.call(document.querySelectorAll('#fixSlots .slot'));
  let empty = null;
  for (let i = 0; i < slotEls.length; i++) { if (!slotEls[i].textContent) { empty = slotEls[i]; break; } }
  if (!empty) return;
  const b = G.bank.find(function (x) { return x.id === id; });
  b.used = true;
  empty.textContent = b.c;
  empty.dataset.id = id;
  renderFixBank();
  const all = slotEls.every(function (e) { return e.textContent; });
  if (all) checkFix();
}
function fixUnslot(el) {
  if (el.classList.contains('locked') || !el.textContent || el.dataset.id === undefined) return;
  const b = G.bank.find(function (x) { return x.id === Number(el.dataset.id); });
  if (b) b.used = false;
  el.textContent = '';
  delete el.dataset.id;
  renderFixBank();
}
function checkFix() {
  const s = G._fix;
  const chars = s.text.replace(/[^\u4e00-\u9fa5]/g, '');
  const slotEls = Array.prototype.slice.call(document.querySelectorAll('#fixSlots .slot'));
  let ok = true;
  for (let i = 0; i < slotEls.length; i++) { if (slotEls[i].textContent !== chars[i]) { ok = false; break; } }
  if (ok) {
    slotEls.forEach(function (e) { e.classList.add('locked', 'right'); });
    addStar(); speak(s.text); toast('拼对啦 ⭐+1');
    setTimeout(function () { G.idx = G.rounds; gameEnd('句子复原'); }, 1400);
  } else {
    slotEls.forEach(function (e) { if (e.textContent) e.classList.add('shake'); });
    $('#ghint').textContent = '顺序好像不对，点字块可以取回来重排';
    speak('再试一次');
    setTimeout(function () { slotEls.forEach(function (e) { e.classList.remove('shake'); }); }, 500);
  }
}

/* ---- 找字大冒险 ---- */
function countTargets(p, learned) {
  const set = new Set();
  p.lines.join('').split('').forEach(function (ch) { if (learned.indexOf(ch) >= 0) set.add(ch); });
  return set.size;
}
function findIntro() {
  const learned = Object.keys(S.learned);
  if (!learned.length) {
    $('#gameLayer').innerHTML = '<div class="scroll"><div class="panel center"><div class="emoji">🌱</div><b>先学几个字再来吧</b><p class="muted">学过的字会在古诗里亮起来</p><button class="btn primary" style="margin-top:10px" onclick="APP.closeGame()">好的</button></div></div>';
    return;
  }
  const candidates = POEMS.filter(function (p) { return countTargets(p, learned) >= 1; });
  if (!candidates.length) {
    $('#gameLayer').innerHTML = '<div class="scroll"><div class="panel center"><div class="emoji">🌱</div><b>再学几个字吧</b><p class="muted">学过的字才会出现在诗里哦</p><button class="btn primary" style="margin-top:10px" onclick="APP.closeGame()">好的</button></div></div>';
    return;
  }
  const p = candidates[Math.floor(Math.random() * candidates.length)];
  G._poem = p; G.found = {}; G.rounds = 1;
  const total = countTargets(p, learned);
  gameShell('🔎 找字大冒险', '<div class="panel"><b>《' + p.title + '》</b> <span class="tag">公版古诗</span><div class="muted sm">点一点诗里你学过的字</div>' +
    '<div class="poem kai">' + p.lines.map(function (line) {
      return '<div class="poem-line">' + line.split('').map(function (ch) {
        return /[\u4e00-\u9fa5]/.test(ch)
          ? '<span class="ptile" onclick="APP.findTap(this,\'' + ch + '\')">' + ch + '</span>'
          : '<span class="punct-inline">' + ch + '</span>';
      }).join('') + '</div>';
    }).join('') + '</div>' +
    '<div id="ghint" class="muted sm center">找到 0 / ' + total + ' 个学过的字</div>' +
    '<div class="row-center" style="margin-top:8px"><button class="btn ghost sm" onclick="APP.speakPoem(\'' + p.title + '\')">🔊 朗读全诗</button></div></div>');
}
function findTap(el, ch) {
  if (el.classList.contains('found')) return;
  if (S.learned[ch]) {
    el.classList.add('found');
    speak(ch);
    if (!G.found[ch]) { G.found[ch] = true; addStar(); }
    const total = countTargets(G._poem, Object.keys(S.learned));
    const n = Object.keys(G.found).length;
    $('#ghint').textContent = '找到 ' + n + ' / ' + total + ' 个学过的字';
    if (n >= total) {
      toast('全部找到！⭐+' + G.score);
      setTimeout(function () { G.idx = G.rounds; gameEnd('找字大冒险'); }, 1200);
    }
  } else {
    el.classList.add('shake');
    speak('这个字还没学过');
    setTimeout(function () { el.classList.remove('shake'); }, 450);
  }
}
function speakPoem(title) {
  const p = POEMS.find(function (x) { return x.title === title; });
  if (p) speak(p.lines.join(''), 0.8);
}

/* ============ 我的 ============ */
function ageLabel() { return AGE_LABEL[S.settings.age] || '未设置'; }
function meHTML() {
  const total = DATA.length;
  const learned = Object.keys(S.learned).length;
  const mastered = Object.keys(S.review).filter(function (ch) { return S.review[ch].mastered; }).length;
  const wrongChars = Object.keys(S.wrong);
  let html = '<div class="panel center"><div class="stars-big">⭐ ' + S.stars + '</div><div class="muted sm">已认 ' + learned + ' / ' + total + ' 字 · 毕业 ' + mastered + ' 字 · 错字本 ' + wrongChars.length + ' 个</div></div>';
  if (WRITING.length) {
    const wDone = WRITING.filter(function (c) { return S.learned[c]; }).length;
    const wPass = WRITING.filter(function (c) { return S.written && S.written[c]; }).length;
    html += '<div class="panel"><b>✏️ 写字表（要求会写）</b><div class="ls-row"><span class="ls-name">会认</span><div class="pbar"><i style="width:' + Math.round((wDone / WRITING.length) * 100) + '%"></i></div><span class="muted sm">' + wDone + '/' + WRITING.length + '</span></div>' +
      '<div class="ls-row"><span class="ls-name">默写过关</span><div class="pbar"><i style="width:' + Math.round((wPass / WRITING.length) * 100) + '%"></i></div><span class="muted sm">' + wPass + '/' + WRITING.length + '</span></div></div>';
  }
  html += '<div class="panel"><b>📊 每课进度</b>' + LESSONS.map(function (ls) {
    const cs = DATA.filter(function (c) { return c.lesson === ls; });
    const n = cs.filter(function (c) { return S.learned[c.ch]; }).length;
    const pct = Math.round((n / cs.length) * 100);
    return '<div class="ls-row"><span class="ls-name">' + ls + '</span><div class="pbar"><i style="width:' + pct + '%"></i></div><span class="muted sm">' + n + '/' + cs.length + '</span></div>';
  }).join('') + '</div>';
  if (wrongChars.length) {
    html += '<div class="panel"><b>🩹 错字本</b><div class="muted sm">点字卡再学一遍</div><div class="chips">' +
      wrongChars.map(function (ch) { return '<button class="chip warn" onclick="APP.openCard(\'' + ch + '\')">' + ch + ' ×' + S.wrong[ch] + '</button>'; }).join('') + '</div></div>';
  }
  html += '<div class="panel"><div class="row-between"><b>⚙️ 设置</b><button class="btn ghost sm" onclick="APP.openSettings()">修改</button></div>' +
    '<div class="muted sm" style="margin-top:6px">年龄段：' + ageLabel() + ' · 朗读：' + (S.settings.tts ? '开' : '关') + ' · 每日新字：' + (S.settings.dailyNew === 999 ? '不限' : S.settings.dailyNew) + '</div></div>';
  html += '<div class="panel muted xs">识记节奏：学后 1 / 3 / 7 / 15 天四轮间隔复习，答错自动回炉并重置节奏。</div>';
  return html;
}

/* ============ 设置 / 首次引导 ============ */
function openSettings() {
  const s = S.settings;
  $('#modalLayer').innerHTML = '<div class="modal-bg" onclick="APP.closeModal(event)"><div class="modal" onclick="APP.stopBubble(event)"><b>⚙️ 设置</b>' +
    '<div class="set-row"><span class="sm">孩子年龄段</span><div class="seg">' +
    [['preschool', '5-6岁'], ['g1', '6-7岁'], ['upper', '7岁+']].map(function (a) {
      return '<button class="seg-btn ' + (s.age === a[0] ? 'active' : '') + '" onclick="APP.setAge(\'' + a[0] + '\')">' + a[1] + '</button>';
    }).join('') + '</div></div>' +
    '<div class="set-row"><span class="sm">朗读（TTS）</span><button class="btn sm ' + (s.tts ? 'primary' : 'ghost') + '" onclick="APP.toggleTts()">' + (s.tts ? '已开启 🔊' : '已关闭 🔇') + '</button></div>' +
    '<div class="set-row"><span class="sm">每日新字</span><div class="seg">' +
    [3, 5, 8, 999].map(function (n) {
      return '<button class="seg-btn ' + (s.dailyNew === n ? 'active' : '') + '" onclick="APP.setDaily(' + n + ')">' + (n === 999 ? '不限' : n) + '</button>';
    }).join('') + '</div></div>' +
    '<div class="set-row"><button class="btn ghost sm" onclick="APP.resetAll()">清空学习记录</button><button class="btn primary" onclick="APP.closeModal(event)">完成</button></div>' +
    '</div></div>';
  $('#modalLayer').classList.remove('hidden');
}
function stopBubble(e) { if (e && e.stopPropagation) e.stopPropagation(); }
function closeModal(e) {
  stopBubble(e);
  $('#modalLayer').classList.add('hidden');
  $('#modalLayer').innerHTML = '';
  render();
}
function setAge(a) { S.settings.age = a; S.settings.mode = AGE_MODE[a]; save(); openSettings(); }
function toggleTts() { S.settings.tts = !S.settings.tts; save(); openSettings(); }
function setDaily(n) { S.settings.dailyNew = n; save(); openSettings(); }
function resetAll() {
  if (!confirm('确定清空所有学习记录吗？')) return;
  S = defaultState();
  save();
  closeModal();
  firstRun();
}
function firstRun() {
  $('#modalLayer').innerHTML = '<div class="modal-bg"><div class="modal center"><div class="emoji">🏝️</div><b>欢迎来到识字小岛！</b>' +
    '<p class="muted sm">先告诉我小朋友几岁，我会挑一种最合适的讲法</p><div class="seg col" style="margin-top:12px">' +
    [['preschool', '🎨 5-6岁 · 先看图像记忆'], ['g1', '📖 6-7岁 · 先读小故事'], ['upper', '🏠 7岁+ · 先联系生活']].map(function (a) {
      return '<button class="seg-btn big" onclick="APP.pickAge(\'' + a[0] + '\')">' + a[1] + '</button>';
    }).join('') + '</div></div></div>';
  $('#modalLayer').classList.remove('hidden');
}
function pickAge(a) {
  S.settings.age = a;
  S.settings.mode = AGE_MODE[a];
  S.firstRun = false;
  save();
  $('#modalLayer').classList.add('hidden');
  $('#modalLayer').innerHTML = '';
  render();
  toast('开始探险吧！');
}

/* ============ 启动 ============ */
function init() {
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.dataset.tab); });
  });
  $('#gearBtn').addEventListener('click', openSettings);
  if (window.speechSynthesis) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = function () { speechSynthesis.getVoices(); }; }
  render();
  if (S.firstRun || !S.settings.age) firstRun();
}
document.addEventListener('DOMContentLoaded', init);

window.APP = {
  switchTab: switchTab, toggleLesson: toggleLesson, toggleWritePanel: toggleWritePanel, openWriteChallenge: openWriteChallenge, startWriteQuiz: startWriteQuiz, peekCharacter: peekCharacter,
  openCard: openCard, closeCard: closeCard, setMode: setMode,
  speakCh: speakCh, speakT: speakT, speakPoem: speakPoem,
  markLearned: markLearned, strokeAnimate: strokeAnimate, strokeQuiz: strokeQuiz,
  reviewAnswer: reviewAnswer, reviewAgain: reviewAgain,
  openGame: openGame, closeGame: closeGame, replayGame: replayGame,
  oraclePick: oraclePick, soundPick: soundPick,
  wordSelChar: wordSelChar, wordSelWord: wordSelWord, partPick: partPick,
  fixPlay: fixPlay, fixSlot: fixSlot, fixUnslot: fixUnslot, findTap: findTap,
  openSettings: openSettings, closeModal: closeModal, stopBubble: stopBubble,
  setAge: setAge, toggleTts: toggleTts, setDaily: setDaily, resetAll: resetAll, pickAge: pickAge
};
