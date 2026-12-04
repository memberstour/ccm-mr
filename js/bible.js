/* 📖 성경 — 개역한글판(KRV) 읽기: 장 선택 · 글자 크기 · 음성 낭독 · 검색 · 북마크/하이라이트 */
import { forcePlaybackSession, unlockIOSAudio } from './audio.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const DATA_URL = 'data/bible-krv.json';

/* 낭독 속도 — 기본은 차분하게 0.85× */
const RATES = [0.6, 0.75, 0.85, 1.0, 1.2];
const DEFAULT_RATE = 0.85;

const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem('ccmr:bible:' + k);
      return v ? JSON.parse(v) : d;
    } catch (e) { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('ccmr:bible:' + k, JSON.stringify(v)); } catch (e) { /* noop */ }
  }
};

const state = {
  started: false,
  loaded: false,
  loading: null,
  meta: null,
  books: [],
  book: 0,
  chapter: 0,
  tab: 'old',
  fontSize: LS.get('fs', 'md'),
  rate: normalizeRate(LS.get('rate', DEFAULT_RATE)),
  bm: LS.get('bm', []),
  hl: LS.get('hl', {}),
  sel: null,
  results: null,
  tts: { on: false, paused: false, idx: 0, utt: null, token: 0, ratePending: false }
};

function normalizeRate(v) {
  const n = Number(v);
  if (!isFinite(n)) return DEFAULT_RATE;
  return RATES.reduce((best, r) => (Math.abs(r - n) < Math.abs(best - n) ? r : best), RATES[0]);
}

function fmtRate(r) {
  return (Number.isInteger(r) ? r.toFixed(1) : String(r)) + '×';
}

/* 오늘의 말씀 후보 — 날짜로 한 구절을 고른다 */
const TODAY_VERSES = [
  ['시편', 23, 1], ['요한복음', 3, 16], ['시편', 46, 1], ['이사야', 41, 10],
  ['마태복음', 11, 28], ['빌립보서', 4, 6], ['로마서', 8, 28], ['시편', 119, 105],
  ['잠언', 3, 5], ['여호수아', 1, 9], ['시편', 37, 4], ['데살로니가전서', 5, 16],
  ['고린도전서', 13, 13], ['시편', 121, 1], ['갈라디아서', 5, 22], ['베드로전서', 5, 7],
  ['시편', 27, 1], ['예레미야', 29, 11], ['히브리서', 11, 1], ['시편', 34, 8],
  ['마태복음', 6, 33], ['에베소서', 2, 8], ['시편', 51, 10], ['이사야', 40, 31],
  ['요한일서', 4, 19], ['시편', 100, 4], ['누가복음', 1, 37], ['빌립보서', 4, 13],
  ['시편', 62, 1], ['골로새서', 3, 23], ['시편', 19, 14]
];

function toast(msg, ms = 2200) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function norm(s) {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

function bookByName(name) {
  const n = norm(name);
  let idx = state.books.findIndex((b) => norm(b.name) === n);
  if (idx >= 0) return idx;
  idx = state.books.findIndex((b) => norm(b.name).startsWith(n) || n.startsWith(norm(b.name)));
  if (idx >= 0) return idx;
  return state.books.findIndex((b) => norm(b.abbr) === n);
}

/* ── 데이터 ─────────────────────────────────────────────── */
export function loadBible() {
  if (state.loaded) return Promise.resolve(state.books);
  if (state.loading) return state.loading;
  state.loading = fetch(DATA_URL)
    .then((res) => {
      if (!res.ok) throw new Error('bible ' + res.status);
      return res.json();
    })
    .then((data) => {
      state.meta = data.meta || null;
      state.books = data.books || [];
      state.loaded = true;
      state.loading = null;
      return state.books;
    })
    .catch((err) => {
      state.loading = null;
      const list = $('#bookList');
      if (list) list.innerHTML = '<p class="empty-hint">성경 본문을 불러오지 못했습니다.<br>잠시 뒤 다시 열어 주세요.</p>';
      throw err;
    });
  return state.loading;
}

/* ── 화면 ───────────────────────────────────────────────── */
export async function openBible() {
  if (!state.started) initBible();
  if (!state.loaded) {
    $('#bookList').innerHTML = '<p class="empty-hint">성경 본문을 불러오는 중… (66권 · 1,189장)</p>';
    try {
      await loadBible();
    } catch (e) { return; }
    $('#bibleCount').textContent = state.books.length + '권';
    renderBooks();
    renderTodayVerse();
    renderChapter();
  } else {
    renderTodayVerse();
  }
}

function initBible() {
  state.started = true;
  $('#bibleMain').dataset.fs = state.fontSize;

  $$('.bible-side-tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      state.tab = b.dataset.btab;
      $$('.bible-side-tabs button').forEach((x) => x.classList.toggle('active', x === b));
      if (state.tab === 'bm') renderBookmarks();
      else { $('#bibleResults').hidden = true; renderBooks(); }
    });
  });

  $('#bookList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      state.bm.splice(Number(del.dataset.del), 1);
      LS.set('bm', state.bm);
      updateBmCount();
      renderBookmarks();
      return;
    }
    const b = e.target.closest('button[data-book]');
    if (!b) return;
    if (b.dataset.v !== undefined) {
      jumpTo(Number(b.dataset.book), Number(b.dataset.ch), Number(b.dataset.v));
      return;
    }
    selectBook(Number(b.dataset.book), b.dataset.ch ? Number(b.dataset.ch) : 0);
  });

  $('#bibleResults').addEventListener('click', (e) => {
    const item = e.target.closest('[data-rbook]');
    if (!item) return;
    jumpTo(Number(item.dataset.rbook), Number(item.dataset.rch), Number(item.dataset.rv));
  });

  $('#bibleBook').addEventListener('change', (e) => selectBook(Number(e.target.value), 0));
  $('#bibleChapter').addEventListener('change', (e) => selectChapter(Number(e.target.value)));
  $('#biblePrevCh').addEventListener('click', () => moveChapter(-1));
  $('#bibleNextCh').addEventListener('click', () => moveChapter(1));

  $('#chapterChips').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ch]');
    if (b) selectChapter(Number(b.dataset.ch));
  });

  $$('#bibleMain .font-size button').forEach((b) => {
    b.addEventListener('click', () => setFont(b.dataset.fs));
  });

  $('#bibleTtsBtn').addEventListener('click', () => toggleTTS());
  $('#bibleStopBtn').addEventListener('click', () => stopTTS(true));
  $('#bibleRateDown').addEventListener('click', () => stepRate(-1));
  $('#bibleRateUp').addEventListener('click', () => stepRate(1));
  updateRateUI();

  $('#bibleSearchGo').addEventListener('click', runSearch);
  $('#bibleSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } });
  $('#bibleSearch').addEventListener('search', () => { if (!$('#bibleSearch').value) clearSearch(); });

  $('#todayVerse').addEventListener('click', (e) => {
    if (e.target.closest('[data-today-jump]')) {
      const [name, ch, v] = currentTodayRef();
      const bi = bookByName(name);
      if (bi >= 0) jumpTo(bi, ch - 1, v - 1);
    }
    if (e.target.closest('[data-today-close]')) $('#todayVerse').hidden = true;
  });

  $('#verseList').addEventListener('click', (e) => {
    const verse = e.target.closest('.verse');
    if (!verse) return;
    const v = Number(verse.dataset.v);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'hl') return toggleHighlight(v);
    if (act === 'bm') return toggleBookmark(v);
    if (act === 'tts') { state.sel = v; return speakFrom(v); }
    selectVerse(v);
  });

  window.addEventListener('beforeunload', () => stopTTS());
}

function setFont(fs) {
  state.fontSize = fs;
  LS.set('fs', fs);
  $('#bibleMain').dataset.fs = fs;
  $$('#bibleMain .font-size button').forEach((b) => b.classList.toggle('active', b.dataset.fs === fs));
}

/* ── 낭독 속도 ───────────────────────────────────────────── */
function updateRateUI() {
  const val = $('#bibleRateVal');
  if (val) val.textContent = fmtRate(state.rate);
  const i = RATES.indexOf(state.rate);
  const down = $('#bibleRateDown'), up = $('#bibleRateUp');
  if (down) down.disabled = i <= 0;
  if (up) up.disabled = i >= RATES.length - 1;
}

function stepRate(dir) {
  const i = RATES.indexOf(state.rate);
  const next = RATES[Math.max(0, Math.min(RATES.length - 1, (i < 0 ? RATES.indexOf(DEFAULT_RATE) : i) + dir))];
  if (next === state.rate) {
    toast(dir > 0 ? '가장 빠른 속도입니다' : '가장 느린 속도입니다');
    return;
  }
  setRate(next);
}

/* 속도를 바꾸면 저장하고, 읽는 중이면 지금 읽던 절부터 새 속도로 다시 읽는다 */
function setRate(rate) {
  state.rate = normalizeRate(rate);
  LS.set('rate', state.rate);
  updateRateUI();
  const t = state.tts;
  toast('읽기 속도 ' + fmtRate(state.rate));
  if (!t.on) return;
  if (t.paused) { t.ratePending = true; return; }
  speakFrom(t.idx);
}

function fmtRef(bi, ci, vi) {
  const b = state.books[bi];
  if (!b) return '';
  return `${b.name} ${ci + 1}장` + (typeof vi === 'number' ? ` ${vi + 1}절` : '');
}

/* ── 책 목록 ─────────────────────────────────────────────── */
function renderBooks() {
  const wrap = $('#bookList');
  $('#bibleResults').hidden = true;
  wrap.hidden = false;
  const list = state.books
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b.t === state.tab);
  wrap.innerHTML = list
    .map(({ b, i }) => `<button class="book-item${i === state.book ? ' active' : ''}" data-book="${i}">
      <span class="bi-name">${escapeHtml(b.name)}</span><span class="bi-ch">${b.ch.length}장</span></button>`)
    .join('');
}

function renderBookmarks() {
  const wrap = $('#bookList');
  wrap.hidden = false;
  $('#bibleResults').hidden = true;
  if (!state.bm.length) {
    wrap.innerHTML = '<p class="empty-hint">북마크가 없습니다. 절 번호 옆 <b>🔖</b>를 누르면 여기에 모입니다.</p>';
    return;
  }
  wrap.innerHTML = state.bm.map((m, i) => {
    const b = state.books[m.b];
    if (!b) return '';
    const text = (b.ch[m.c] || [])[m.v] || '';
    return `<button class="bm-item" data-book="${m.b}" data-ch="${m.c}" data-v="${m.v}">
      <span class="bm-ref">${escapeHtml(b.name)} ${m.c + 1}:${m.v + 1}</span>
      <span class="bm-text">${escapeHtml(text.slice(0, 70))}${text.length > 70 ? '…' : ''}</span>
      <span class="bm-del" data-del="${i}" title="북마크 빼기">✕</span></button>`;
  }).join('');
}
function updateBmCount() {
  $('#bmCount').textContent = state.bm.length;
}

/* ── 장 선택 ─────────────────────────────────────────────── */
function selectBook(bi, ci = 0) {
  if (!state.books[bi]) return;
  stopTTS();
  state.book = bi;
  state.chapter = Math.max(0, Math.min(state.books[bi].ch.length - 1, ci));
  state.sel = null;
  renderBooks();
  renderChapter();
}

function selectChapter(ci) {
  const b = state.books[state.book];
  if (!b) return;
  stopTTS();
  state.chapter = Math.max(0, Math.min(b.ch.length - 1, ci));
  state.sel = null;
  renderChapter();
}

function moveChapter(dir) {
  const b = state.books[state.book];
  if (!b) return;
  let ci = state.chapter + dir;
  let bi = state.book;
  if (ci < 0) {
    bi = Math.max(0, bi - 1);
    ci = state.books[bi].ch.length - 1;
  } else if (ci >= b.ch.length) {
    bi = Math.min(state.books.length - 1, bi + 1);
    ci = 0;
  }
  selectBook(bi, ci);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderChapter() {
  const b = state.books[state.book];
  if (!b) return;
  const verses = b.ch[state.chapter] || [];
  const bookSel = $('#bibleBook');
  if (bookSel.options.length !== state.books.length) {
    bookSel.innerHTML = state.books.map((x, i) => `<option value="${i}">${escapeHtml(x.name)} (${x.t === 'old' ? '구약' : '신약'})</option>`).join('');
  }
  bookSel.value = String(state.book);

  const chSel = $('#bibleChapter');
  chSel.innerHTML = b.ch.map((_, i) => `<option value="${i}">${i + 1}장</option>`).join('');
  chSel.value = String(state.chapter);

  $('#bibleTitle').textContent = `${b.name} ${state.chapter + 1}장`;
  $('#bibleSub').textContent = `${state.chapter + 1} / ${b.ch.length}장 · ${verses.length}절`;

  $('#chapterChips').innerHTML = b.ch
    .map((_, i) => `<button class="ch-chip${i === state.chapter ? ' active' : ''}" data-ch="${i}">${i + 1}</button>`)
    .join('');

  $('#verseList').innerHTML = verses.map((text, i) => {
    const key = verseKey(state.book, state.chapter, i);
    const hl = state.hl[key] ? ' hl' : '';
    const bm = state.bm.some((m) => m.b === state.book && m.c === state.chapter && m.v === i) ? ' bm' : '';
    return `<p class="verse${hl}${bm}" data-v="${i}">
      <button class="vnum" aria-label="${i + 1}절">${i + 1}</button>
      <span class="vtext">${escapeHtml(text)}</span>
      <span class="vops">
        <button data-act="hl" title="하이라이트">🖍</button>
        <button data-act="bm" title="북마크">🔖</button>
        <button data-act="tts" title="이 절부터 읽기">🔊</button>
      </span>
    </p>`;
  }).join('');

  const activeChip = $('#chapterChips .ch-chip.active');
  if (activeChip && activeChip.scrollIntoView) {
    try { activeChip.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* noop */ }
  }
  updateBmCount();
}

/* ── 절 선택 · 하이라이트 · 북마크 ───────────────────────── */
function verseKey(b, c, v) {
  return `${b}-${c}-${v}`;
}

function selectVerse(v) {
  state.sel = v;
  $$('#verseList .verse').forEach((el) => el.classList.toggle('selected', Number(el.dataset.v) === v));
}

function toggleHighlight(v) {
  const key = verseKey(state.book, state.chapter, v);
  if (state.hl[key]) delete state.hl[key];
  else state.hl[key] = 1;
  LS.set('hl', state.hl);
  const el = $(`#verseList .verse[data-v="${v}"]`);
  if (el) el.classList.toggle('hl', !!state.hl[key]);
}

function toggleBookmark(v) {
  const b = state.book, c = state.chapter;
  const i = state.bm.findIndex((m) => m.b === b && m.c === c && m.v === v);
  if (i >= 0) {
    state.bm.splice(i, 1);
    toast('북마크를 뺐습니다');
  } else {
    state.bm.push({ b, c, v, at: Date.now() });
    toast('북마크에 담았습니다 · ' + fmtRef(b, c, v));
  }
  LS.set('bm', state.bm);
  updateBmCount();
  const el = $(`#verseList .verse[data-v="${v}"]`);
  if (el) el.classList.toggle('bm', i < 0);
  if (state.tab === 'bm') renderBookmarks();
}

function jumpTo(bi, ci, vi) {
  stopTTS();
  state.book = bi;
  state.chapter = ci;
  if (state.tab === 'bm') {
    state.tab = 'old';
    $$('.bible-side-tabs button').forEach((x) => x.classList.toggle('active', x.dataset.btab === 'old'));
  }
  renderChapter();
  if (typeof vi === 'number' && vi >= 0) {
    selectVerse(vi);
    const el = $(`#verseList .verse[data-v="${vi}"]`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1600);
    }
  }
}

/* ── 음성 낭독 (Web Speech API ko-KR) ───────────────────── */
function koreanVoice() {
  const synth = window.speechSynthesis;
  if (!synth) return null;
  const voices = synth.getVoices() || [];
  return voices.find((v) => /ko(-|_)?KR/i.test(v.lang)) || voices.find((v) => /^ko/i.test(v.lang)) || null;
}

function updateTtsBtn() {
  const btn = $('#bibleTtsBtn');
  if (!btn) return;
  const t = state.tts;
  const label = btn.querySelector('.tts-label');
  if (t.on && !t.paused) {
    btn.classList.add('playing');
    if (label) label.textContent = '일시정지';
  } else if (t.on && t.paused) {
    btn.classList.remove('playing');
    if (label) label.textContent = '이어 읽기';
  } else {
    btn.classList.remove('playing');
    if (label) label.textContent = '읽어주기';
  }
}

function toggleTTS() {
  const synth = window.speechSynthesis;
  if (!synth) { toast('이 브라우저에서는 읽어주기를 지원하지 않습니다'); return; }
  /* iOS: 낭독도 탭 제스처 안에서 오디오 세션을 playback으로 올려야 무음 스위치에 막히지 않는다 */
  try { unlockIOSAudio(); } catch (e) { /* noop */ }
  if (state.tts.on) {
    if (state.tts.paused) {
      if (state.tts.ratePending) { state.tts.ratePending = false; speakFrom(state.tts.idx); return; }
      synth.resume();
      state.tts.paused = false;
    } else { synth.pause(); state.tts.paused = true; }
    updateTtsBtn();
    return;
  }
  speakFrom(typeof state.sel === 'number' ? state.sel : 0);
}

function speakFrom(start) {
  const synth = window.speechSynthesis;
  if (!synth) { toast('이 브라우저에서는 읽어주기를 지원하지 않습니다'); return; }
  try { forcePlaybackSession(); } catch (e) { /* noop */ }
  stopTTS();
  state.tts.on = true;
  state.tts.paused = false;
  state.tts.ratePending = false;
  state.tts.idx = Math.max(0, start || 0);
  speakNext();
}

function speakNext() {
  const t = state.tts;
  if (!t.on) return;
  const verses = (state.books[state.book].ch[state.chapter] || []);
  if (t.idx >= verses.length) {
    stopTTS();
    toast('이 장을 다 읽었습니다');
    return;
  }
  const synth = window.speechSynthesis;
  const i = t.idx;
  const u = new SpeechSynthesisUtterance(`${i + 1}절. ${verses[i]}`);
  u.lang = 'ko-KR';
  u.rate = state.rate;
  u.pitch = 1.0;
  const voice = koreanVoice();
  if (voice) u.voice = voice;
  const token = t.token;
  u.onend = () => {
    if (!t.on || token !== t.token) return;
    t.idx += 1;
    speakNext();
  };
  u.onerror = (ev) => {
    if (!t.on || token !== t.token) return;
    t.on = false;
    updateTtsBtn();
    clearSpeakingMark();
    if (ev && !/interrupted|canceled/.test(ev.error || '')) {
      toast('읽어주기를 시작할 수 없습니다 · 기기 음성을 확인해 주세요');
    }
  };
  t.utt = u;
  markSpeaking(i);
  synth.speak(u);
  updateTtsBtn();
}

function markSpeaking(i) {
  $$('#verseList .verse').forEach((el) => el.classList.toggle('speaking', Number(el.dataset.v) === i));
  const el = $(`#verseList .verse[data-v="${i}"]`);
  if (el) {
    const rect = el.getBoundingClientRect();
    if (rect.top < 70 || rect.bottom > (window.innerHeight - 60)) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
}

function clearSpeakingMark() {
  $$('#verseList .verse.speaking').forEach((el) => el.classList.remove('speaking'));
}

function stopTTS(manual = false) {
  const synth = window.speechSynthesis;
  state.tts.on = false;
  state.tts.paused = false;
  state.tts.ratePending = false;
  state.tts.idx = 0;
  state.tts.token += 1;
  state.tts.utt = null;
  if (synth) { try { synth.cancel(); } catch (e) { /* noop */ } }
  clearSpeakingMark();
  updateTtsBtn();
  if (manual) toast('읽기를 멈췄습니다');
}

/* ── 검색 ───────────────────────────────────────────────── */
function runSearch() {
  if (!state.loaded) { toast('성경을 아직 불러오는 중입니다'); return; }
  const raw = $('#bibleSearch').value.trim();
  if (!raw) { clearSearch(); return; }

  // "시편 23", "시편 23:1", "요한복음 3장 16절" → 바로 이동
  const m = /^([1-3]?\s?[가-힣]+)\s*(\d{1,3})\s*(?:[:장]\s*(\d{1,3}))?\s*절?$/.exec(raw);
  if (m) {
    const bi = bookByName(m[1]);
    if (bi >= 0) {
      const ci = Math.min(state.books[bi].ch.length - 1, Math.max(0, Number(m[2]) - 1));
      const vi = m[3] ? Math.max(0, Number(m[3]) - 1) : 0;
      jumpTo(bi, ci, vi);
      $('#bibleResults').hidden = true;
      $('#bookList').hidden = false;
      toast(fmtRef(bi, ci, vi) + '로 이동했습니다');
      return;
    }
  }

  const q = norm(raw);
  const out = [];
  const MAX = 300;
  for (let bi = 0; bi < state.books.length && out.length < MAX; bi++) {
    const b = state.books[bi];
    for (let ci = 0; ci < b.ch.length && out.length < MAX; ci++) {
      const ch = b.ch[ci];
      for (let vi = 0; vi < ch.length; vi++) {
        if (norm(ch[vi]).includes(q)) {
          out.push({ b: bi, c: ci, v: vi, text: ch[vi] });
          if (out.length >= MAX) break;
        }
      }
    }
  }
  renderResults(raw, out);
}

function renderResults(query, rows) {
  const wrap = $('#bibleResults');
  $('#bookList').hidden = true;
  wrap.hidden = false;
  if (!rows.length) {
    wrap.innerHTML = `<div class="results-head"><span>‘${escapeHtml(query)}’ 검색 결과가 없습니다</span><button class="mini" data-close>닫기</button></div>`;
  } else {
    wrap.innerHTML = `<div class="results-head"><span>‘${escapeHtml(query)}’ <b>${rows.length}</b>곳${rows.length >= 300 ? ' (최대 300)' : ''}</span><button class="mini" data-close>닫기</button></div>`
      + rows.map((r) => `<button class="result-item" data-rbook="${r.b}" data-rch="${r.c}" data-rv="${r.v}">
          <span class="r-ref">${escapeHtml(state.books[r.b].name)} ${r.c + 1}:${r.v + 1}</span>
          <span class="r-text">${escapeHtml(r.text)}</span></button>`).join('');
  }
  wrap.querySelector('[data-close]').addEventListener('click', clearSearch);
}

function clearSearch() {
  $('#bibleResults').hidden = true;
  $('#bookList').hidden = false;
  $('#bibleSearch').value = '';
}

/* ── 오늘의 말씀 ─────────────────────────────────────────── */
function currentTodayRef() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const doy = Math.floor((now - start) / 86400000);
  return TODAY_VERSES[doy % TODAY_VERSES.length];
}

function renderTodayVerse() {
  if (!state.loaded) return;
  const [name, ch, v] = currentTodayRef();
  const bi = bookByName(name);
  if (bi < 0) { $('#todayVerse').hidden = true; return; }
  const text = (state.books[bi].ch[ch - 1] || [])[v - 1];
  if (!text) { $('#todayVerse').hidden = true; return; }
  const d = new Date();
  $('#todayVerse').hidden = false;
  $('#todayVerse').innerHTML = `
    <div class="tv-head"><span class="tv-badge">오늘의 말씀</span>
      <span class="tv-date">${d.getMonth() + 1}월 ${d.getDate()}일</span>
      <button class="tv-close" data-today-close aria-label="닫기">✕</button></div>
    <p class="tv-text">${escapeHtml(text)}</p>
    <div class="tv-foot"><span class="tv-ref">${escapeHtml(name)} ${ch}:${v}</span>
      <button class="mini" data-today-jump>본문 열기</button></div>`;
}
