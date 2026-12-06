/* 찬양 MR 스튜디오 — 화면 · 상태 · 저장 */
import { SONGS, CATEGORIES } from './data.js';
import { BackingEngine, ARRANGEMENTS, DEFAULT_LEVELS } from './engine.js';
import { buildSongLines, autoLayoutLines, linesFromTaps, parseLRC, autoTimeLines, Prompter } from './karaoke.js';
import { MRPlayer, fmtTime } from './mrplayer.js';
import { transposeKey, transposeChord, prefersFlat, displayKey } from './theory.js';
import { loadHymns, hymnsLoaded, hymnList, getHymn, hymnToSong, searchHymns, HYMN_CATS } from './hymns.js';
import { openBible, loadBible } from './bible.js';
import { MELODIES } from './melody.js';
import { leadSheetFromEngine, leadSheetFromSong, renderLeadSheet, renderStaff, highlightScore } from './score.js';
import { getMyScore, saveMyScore, removeMyScore } from './scores-store.js';
import { unlockIOSAudio, forcePlaybackSession, holdPlaybackSession, audioStatus } from './audio.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem('ccmr:' + k);
      return v ? JSON.parse(v) : d;
    } catch (e) { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('ccmr:' + k, JSON.stringify(v)); } catch (e) { /* 용량 초과 */ }
  }
};

const state = {
  theme: LS.get('theme', 'dark'),
  category: 'all', // 전체
  search: '',
  songId: null,
  shift: 0,
  bpm: 80,
  arrangement: LS.get('arrangement', 'emotional'),
  countIn: LS.get('countIn', true),
  gapParts: LS.get('gapParts', true),
  melodyOn: LS.get('melody', true),
  metronome: false,
  levels: Object.assign({}, DEFAULT_LEVELS, LS.get('levels', {})),
  lastLevels: {},
  songSettings: LS.get('songSettings', {}),
  memos: LS.get('memos', {}),
  lyricOverrides: LS.get('lyrics', {}),
  customs: LS.get('customs', []),
  setlist: LS.get('setlist', []),
  setlistIndex: -1,
  pendingBeat: null,
  stripSection: -1,
  overlayOpen: false,
  overlaySource: 'song',
  stageView: LS.get('stageView', 'lyric') === 'score' ? 'score' : 'lyric',
  mrLines: [],
  mrText: '',
  syncMode: false,
  syncTaps: [],
  lastActiveBar: null
};

const engine = new BackingEngine();
const mr = new MRPlayer();
const prompter = new Prompter($('#karaokeSong'));
const mrPrompter = new Prompter($('#karaokeMr'));
const wPrompter = new Prompter($('.worship-body'));

/* ── 유틸 ─────────────────────────────────────────────── */
function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

function allSongs() {
  return [...SONGS, ...state.customs];
}

function getSong(id) {
  const s = allSongs().find((x) => x.id === id);
  if (s) return s;
  if (typeof id === 'string' && id.startsWith('hymn-')) {
    const n = Number(id.slice(5));
    if (Number.isFinite(n)) return hymnToSong(n);
  }
  return null;
}

function currentSong() {
  return getSong(state.songId);
}

function catLabel(id) {
  const c = CATEGORIES.find((x) => x.id === id);
  return c ? c.icon + ' ' + c.label : id;
}

function useFlat() {
  const s = currentSong();
  return s ? prefersFlat(displayKey(s.key, state.shift)) : false;
}

function keyDisplay() {
  const s = currentSong();
  if (!s) return 'C';
  return displayKey(s.key, state.shift);
}

/* ── 테마 ─────────────────────────────────────────────── */
function applyTheme() {
  document.body.dataset.theme = state.theme;
  $('#themeBtn').textContent = state.theme === 'dark' ? '🌙' : '☀️';
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0b0d13' : '#f4f1ea');
}

/* ── 라이브러리 ───────────────────────────────────────── */
function renderCategories() {
  const wrap = $('#categoryChips');
  wrap.innerHTML = '';
  CATEGORIES.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.category === c.id ? ' active' : '');
    b.dataset.cat = c.id;
    b.innerHTML = `<span>${c.icon}</span>${c.label}`;
    b.addEventListener('click', () => {
      state.category = c.id;
      renderCategories();
      renderLibrary();
    });
    wrap.appendChild(b);
  });

  const hymnChip = document.createElement('button');
  hymnChip.type = 'button';
  hymnChip.className = 'chip chip-hymn645';
  hymnChip.innerHTML = '<span>📖</span>새찬송가 645';
  hymnChip.title = '새찬송가 645장 전체 목록 열기';
  hymnChip.addEventListener('click', () => setView('hymnal'));
  wrap.appendChild(hymnChip);
}

function matchesFilter(song) {
  if (state.category !== 'all' && !(song.tags || []).includes(state.category)) return false;
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  const hay = [song.title, song.sub, song.artist, ...(song.tags || []).map(catLabel)].join(' ').toLowerCase();
  return hay.includes(q);
}

function renderLibrary() {
  const list = $('#songList');
  const songs = allSongs().filter(matchesFilter);
  list.innerHTML = '';
  $('#songCount').textContent = songs.length + '곡';

  // 숫자만 치면 새찬송가 장 번호로 바로 찾아 준다
  const qn = state.search.trim();
  if (/^\d{1,3}$/.test(qn)) {
    const jump = document.createElement('button');
    jump.className = 'song-item hymn-jump';
    jump.innerHTML = `<div class="s-top"><span class="s-title">📖 새찬송가 ${qn}장 열기</span></div>
      <div class="s-sub">찬송가 645장에서 찾아 반주 화면으로 엽니다</div>`;
    jump.addEventListener('click', () => showHymnNumber(Number(qn)));
    list.appendChild(jump);
  }

  if (!songs.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-hint';
    empty.innerHTML = '조건에 맞는 곡이 없습니다.<br>다른 카테고리나 검색어를 시도해 보세요.';
    list.appendChild(empty);
    return;
  }
  songs.forEach((song) => {
    const b = document.createElement('button');
    b.className = 'song-item' + (song.id === state.songId ? ' active' : '');
    b.dataset.id = song.id;
    const badges = [];
    if ((song.tags || []).includes('god')) badges.push('<span class="badge god">신의악단</span>');
    if (song.epic) badges.push('<span class="badge epic">🔥 감동</span>');
    if ((song.tags || []).includes('hymn')) badges.push('<span class="badge">찬송가</span>');
    if (song.custom) badges.push('<span class="badge mine">내 곡</span>');
    b.innerHTML = `
      <div class="s-top"><span class="s-title">${escapeHtml(song.title)}</span></div>
      <div class="s-sub">${escapeHtml(song.sub || '')}</div>
      <div class="s-meta">
        <span class="badge key">${escapeHtml(song.key)}</span>
        <span class="badge">${song.bpm} BPM</span>
        <span class="badge">${song.meter || 4}/4</span>
        ${badges.join('')}
      </div>`;
    b.addEventListener('click', () => selectSong(song.id));
    list.appendChild(b);
  });
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

/* ── 곡 선택 ──────────────────────────────────────────── */
function selectSong(id, opts = {}) {
  const song = getSong(id);
  if (!song) return;
  engine.stop();
  state.songId = id;
  state.pendingBeat = null;
  state.stripSection = -1;

  const saved = state.songSettings[id] || {};
  state.shift = typeof opts.shift === 'number' ? opts.shift : (saved.shift || 0);
  state.bpm = typeof opts.bpm === 'number' ? opts.bpm : (saved.bpm || song.bpm);

  engine.setSong(song);
  engine.setSemis(state.shift);
  engine.setBpm(state.bpm);
  engine.setCountIn(state.countIn);
  engine.setArrangement(state.arrangement);
  state.syncMode = false;
  state.syncTaps = [];
  $('#lyricSyncBox').hidden = true;

  renderSong();
  renderLibrary();
  updatePlayUI();
  renderSetlist();
  if (opts.autoplay) {
    setTimeout(() => { engine.start(state.pendingBeat != null ? state.pendingBeat : engine.loopRange().start); }, 60);
  }
}

function renderSong() {
  const song = currentSong();
  if (!song) return;
  $('#songTitle').textContent = song.title;
  $('#songSub').textContent = song.sub || '코드 진행 기반 실시간 반주';

  const badges = $('#songBadges');
  badges.innerHTML = '';
  const add = (text, cls = '') => {
    const s = document.createElement('span');
    s.className = 'badge ' + cls;
    s.textContent = text;
    badges.appendChild(s);
  };
  add('원곡 ' + song.key + ' · ' + (song.hymnMeter || ((song.meter || 4) + '/4')), 'key');
  add(song.bpm + ' BPM');
  if ((song.tags || []).includes('god')) add('🎬 신의악단', 'god');
  if (song.epic) add('🔥 감동주의', 'epic');
  if ((song.tags || []).includes('hymn')) add('📖 찬송가');
  if (song.custom) add('✍️ 내 곡', 'mine');

  const q = encodeURIComponent(song.title + ' MR ' + (song.artist && !/전통/.test(song.artist) ? song.artist : '찬양'));
  $('#ytBtn').href = 'https://www.youtube.com/results?search_query=' + q;

  $('#bpmSlider').value = state.bpm;
  $('#bpmLabel').textContent = state.bpm;
  $('#countInChk').checked = state.countIn;
  $('#metroChk').checked = state.metronome;
  if ($('#gapChk')) $('#gapChk').checked = state.gapParts;

  updateKeyUI();
  renderArrange();
  renderFaders();
  renderMelodyUI();
  renderSfBadge();
  renderSectionChips();
  renderLoopSelect();
  renderChordStrip(0, true);
  buildPrompterLines();
  syncLyricInput();
  loadMixerChecks();
  updateTransportLabels();
  refreshStudioScore();
  const memo = $('#memoInput');
  if (memo) memo.value = state.memos[song.id] || '';

  // 내 곡 삭제 버튼
  let del = $('#delSongBtn');
  if (song.custom) {
    if (!del) {
      del = document.createElement('button');
      del.id = 'delSongBtn';
      del.className = 'btn btn-ghost';
      del.textContent = '🗑 삭제';
      $('.stage-actions').appendChild(del);
      del.addEventListener('click', deleteCurrentSong);
    }
    del.hidden = false;
  } else if (del) {
    del.hidden = true;
  }

  updateSongDisplay(state.pendingBeat != null ? state.pendingBeat : 0);
}

function deleteCurrentSong() {
  const song = currentSong();
  if (!song || !song.custom) return;
  if (!confirm(`“${song.title}”을(를) 삭제할까요?`)) return;
  state.customs = state.customs.filter((s) => s.id !== song.id);
  LS.set('customs', state.customs);
  state.setlist = state.setlist.filter((i) => i.id !== song.id);
  LS.set('setlist', state.setlist);
  engine.stop();
  state.songId = null;
  $('#songTitle').textContent = '곡을 선택하세요';
  $('#songSub').textContent = '왼쪽 목록에서 찬양을 고르면 반주와 자막이 준비됩니다.';
  renderLibrary();
  renderSetlist();
  refreshStudioScore();
  toast('삭제했습니다');
}

function updateKeyUI() {
  const song = currentSong();
  if (!song) return;
  $('#keyLabel').textContent = keyDisplay();
  const hint = state.shift === 0 ? '원키' : '원곡 ' + song.key;
  $('#keyHint').textContent = hint;
  $('#keyLabel').title = state.shift === 0 ? song.key : `${song.key} → ${keyDisplay()} (+${state.shift})`;
  $('#keyReset').textContent = state.shift === 0 ? '0' : String(state.shift);
  const wk = $('#wKeyLabel');
  if (wk) wk.textContent = keyDisplay();
  const wkey = $('#wKey');
  if (wkey) wkey.textContent = 'KEY ' + keyDisplay();
}

/* 편곡 */
function renderArrange() {
  $$('#arrangeBtns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.arr === state.arrangement);
  });
  $('#arrangeDesc').textContent = (ARRANGEMENTS[state.arrangement] || {}).desc || '';
}

/* 페이더 */
function renderFaders() {
  const wrap = $('#faders');
  const defs = [
    ['piano', '🎹 피아노'],
    ['pad', '🎻 스트링'],
    ['bass', '🎸 베이스'],
    ['guitar', '🪕 기타'],
    ['drums', '🥁 드럼'],
    ['melody', '🎵 멜로디'],
    ['click', '🎚 메트로놈']
  ];
  wrap.innerHTML = '';
  defs.forEach(([bus, label]) => {
    const row = document.createElement('div');
    row.className = 'fader';
    row.dataset.bus = bus;
    row.innerHTML = `<button type="button" class="fader-label" title="켜기 / 끄기">${label}</button>` +
      `<input type="range" min="0" max="1" step="0.02" value="${state.levels[bus]}" aria-label="${label} 볼륨">` +
      `<span class="val">${Math.round(state.levels[bus] * 100)}</span>`;
    const input = $('input', row);
    const val = $('.val', row);
    const nameBtn = $('.fader-label', row);
    const apply = (v) => {
      state.levels[bus] = Math.max(0, Math.min(1, v));
      input.value = state.levels[bus];
      val.textContent = Math.round(state.levels[bus] * 100);
      row.classList.toggle('off', state.levels[bus] === 0);
      nameBtn.setAttribute('aria-pressed', state.levels[bus] > 0 ? 'true' : 'false');
      engine.setLevel(bus, state.levels[bus]);
      if (bus === 'melody') engine.setMelodyLevel(state.levels[bus]);
      LS.set('levels', state.levels);
      if (bus === 'guitar') engine.planSamples();
    };
    input.addEventListener('input', () => apply(Number(input.value)));
    nameBtn.addEventListener('click', () => {
      if (state.levels[bus] > 0) {
        state.lastLevels[bus] = state.levels[bus];
        apply(0);
      } else {
        apply(state.lastLevels[bus] || DEFAULT_LEVELS[bus]);
      }
    });
    row.classList.toggle('off', state.levels[bus] === 0);
    wrap.appendChild(row);
  });
}

function loadMixerChecks() {
  $$('#arrangeBtns button').forEach((b) => b.classList.toggle('active', b.dataset.arr === state.arrangement));
}

/* ── 리얼 악기 배지 · 멜로디 가이드 표시 ───────────────── */
function renderSfBadge(stats) {
  const btn = $('#sfBadge');
  if (!btn) return;
  const s = stats || engine.sfStats();
  btn.dataset.status = s.status;
  const ico = $('#sfBadgeIco');
  const txt = $('#sfBadgeText');
  if (!ico || !txt) return;
  if (s.status === 'ready') {
    ico.textContent = '🎹';
    txt.textContent = '리얼 악기 ON';
    btn.title = `FluidR3 사운드폰트 샘플 ${s.loaded}개 사용 중 · 실패 ${s.errors}개`;
  } else if (s.status === 'loading') {
    ico.textContent = '🎻';
    txt.textContent = `리얼 악기 로딩 중… ${s.loaded}/${s.loaded + s.queued}`;
    btn.title = '실제 악기 음원을 받아오는 중입니다';
  } else if (s.status === 'failed') {
    ico.textContent = '🎹';
    txt.textContent = '신스 모드 · 다시 시도';
    btn.title = '음원을 받지 못해 기본 신스로 연주 중입니다 · 눌러서 다시 시도';
  } else if (s.status === 'off') {
    ico.textContent = '🎹';
    txt.textContent = '신스 모드';
    btn.title = '기본 신스 반주 · 눌러서 리얼 악기 다시 시도';
  } else {
    ico.textContent = '🎻';
    txt.textContent = '리얼 악기 준비';
    btn.title = '재생을 누르면 실제 악기 음원을 받아옵니다';
  }
}

function renderMelodyUI() {
  const song = currentSong();
  const has = !!(song && engine.hasMelody);
  const chk = $('#melodyChk');
  if (chk) chk.checked = !!state.melodyOn;
  const cov = $('#melodyCoverage');
  if (cov) {
    cov.textContent = has ? '🎼 실제 주선율' : '이 곡은 코드 반주 전용';
    cov.classList.toggle('on', has);
  }
  const row = document.querySelector('#faders .fader[data-bus=melody]');
  if (row) row.classList.toggle('na', !has);
}

/* 구간 */
function renderSectionChips() {
  const song = currentSong();
  const wrap = $('#sectionChips');
  wrap.innerHTML = '';
  if (!song) return;
  engine.sections.forEach((sec, idx) => {
    const b = document.createElement('button');
    b.className = 'sec-chip';
    b.dataset.idx = idx;
    b.innerHTML = `${escapeHtml(sec.name)}<small>${sec.startBar + 1}–${sec.endBar}</small>`;
    b.addEventListener('click', () => {
      engine.setLoop('section', idx);
      state.pendingBeat = sec.startBeat;
      engine.jumpToBeat(sec.startBeat);
      renderLoopSelect();
      renderChordStrip(idx);
      updateLoopBadge();
      $$('.sec-chip', wrap).forEach((x) => x.classList.toggle('active', x === b));
      b.classList.add('active');
    });
    wrap.appendChild(b);
  });
}

function renderLoopSelect() {
  const sel = $('#loopSelect');
  sel.innerHTML = '<option value="all">전체 반복</option><option value="none">반복 없음</option>';
  engine.sections.forEach((sec, idx) => {
    const o = document.createElement('option');
    o.value = 's:' + idx;
    o.textContent = sec.name + ' 반복';
    sel.appendChild(o);
  });
  sel.value = engine.loopMode === 'section' ? 's:' + engine.loopSection : engine.loopMode === 'none' ? 'none' : 'all';
  updateLoopBadge();
}

function updateLoopBadge() {
  const badge = $('#loopBadge');
  if (!badge) return;
  badge.textContent = engine.loopMode === 'section'
    ? (engine.sections[engine.loopSection] ? engine.sections[engine.loopSection].name + ' 반복' : '구간 반복')
    : engine.loopMode === 'none' ? '반복 없음' : '전체 반복';
}

/* 코드 스트립 */
function renderChordStrip(sectionIdx = 0, force = false) {
  const song = currentSong();
  if (!song) return;
  const secIdx = Math.max(0, Math.min(engine.sections.length - 1, sectionIdx));
  if (!force && state.stripSection === secIdx) return;
  state.stripSection = secIdx;
  const strip = $('#chordStrip');
  strip.innerHTML = '';
  const sec = engine.sections[secIdx];
  if (!sec) return;
  for (let i = sec.startBar; i < sec.endBar; i++) {
    const bar = engine.bars[i];
    const chip = document.createElement('button');
    chip.className = 'bar-chip';
    chip.dataset.bar = i;
    const names = bar.chords.map((c) => transposeChord(c.sym, engine.semis, useFlat())).join(' ');
    chip.innerHTML = `${escapeHtml(names)}<small>${i + 1}</small>`;
    chip.addEventListener('click', () => {
      engine.jumpToBeat(bar.startBeat);
      state.pendingBeat = bar.startBeat;
      updateTransportLabels();
    });
    strip.appendChild(chip);
  }
}

function highlightBar(barIndex) {
  if (state.lastActiveBar === barIndex) return;
  state.lastActiveBar = barIndex;
  $$('#chordStrip .bar-chip').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.bar) === barIndex);
  });
  const panel = $('#scorePanel');
  if (panel && !panel.hidden) highlightScore(panel, barIndex, { scroll: engine.playing });
}

/* ── 자막 ─────────────────────────────────────────────── */
function songLyricText(song) {
  const ov = state.lyricOverrides[song.id];
  if (ov && typeof ov.text === 'string') return ov.text;
  const lines = [];
  (song.sections || []).forEach((sec) => {
    (sec.lyr || []).forEach((l) => lines.push(l.t));
  });
  return lines.join('\n');
}

function buildPrompterLines() {
  const song = currentSong();
  if (!song) return;
  const ov = state.lyricOverrides[song.id];
  const firstBeat = engine.sections[0] ? engine.sections[0].startBeat : 0;
  let lines;
  if (ov && Array.isArray(ov.lines) && ov.lines.length && (ov.beats == null || ov.beats === engine.totalBeats)) {
    /* 예전에 저장한 자막은 전주·간주가 없던 타임라인 기준이라, 박자가 바뀌었으면 아래에서 다시 배치한다 */
    lines = ov.lines;
  } else if (ov && ov.text) {
    lines = autoLayoutLines(ov.text, firstBeat, engine.totalBeats, song.meter || 4);
  } else {
    lines = buildSongLines(song, engine);
  }
  prompter.setLines(lines);
  const hasBuiltIn = lines.length > 0;
  prompter.setEmptyHint(song.custom
    ? '가사를 붙여넣고 ‘자동 배치’를 누르면 자막이 시작됩니다'
    : '가사를 붙여넣고 ‘자동 배치’를 누르면 노래방 자막이 시작됩니다');
  $('#lyricHint').textContent = hasBuiltIn
    ? '내장 가사 자막을 사용 중입니다. 고치거나 새 가사를 붙여넣은 뒤 저장하면 내 자막으로 바뀝니다.'
    : (song.tip || '가사를 한 줄에 한 줄씩 붙여넣고 ‘자동 배치’를 누르세요.');
}

function syncLyricInput() {
  const song = currentSong();
  if (!song) return;
  $('#lyricInput').value = songLyricText(song);
  $('#lyricStatus').textContent = state.lyricOverrides[song.id] ? '내 자막 저장됨' : '내장 자막 / 가사 없음';
}

function saveLyrics(text, lines) {
  const song = currentSong();
  if (!song) return;
  const rec = { text, beats: engine.totalBeats, intro: engine.sections[0] ? engine.sections[0].startBeat : 0 };
  if (lines) rec.lines = lines;
  state.lyricOverrides[song.id] = rec;
  LS.set('lyrics', state.lyricOverrides);
  buildPrompterLines();
  $('#lyricStatus').textContent = '내 자막 저장됨';
  refreshPrompter();
}

function refreshPrompter() {
  const pos = engine.playing ? engine.getBeat() : (state.pendingBeat != null ? state.pendingBeat : 0);
  updateSongDisplay(pos);
}

/* ── 표시 업데이트 ────────────────────────────────────── */
let lastChord = '';
let lastSection = -1;

function updateSongDisplay(beat) {
  const song = currentSong();
  if (!song) return;
  const meter = song.meter || 4;
  const pos = Math.max(0, beat);
  const bar = engine.barAt(pos);
  const chord = engine.chordNameAt(pos);
  const sec = engine.sectionAt(pos);
  const gap = engine.gapAt(pos);
  const playBeat = Math.max(0, beat);

  updateTransportLabels(playBeat);

  /* 전주·간주: 자막 대신 남은 마디와 다음 가사 첫 줄을 보여 준다 */
  const meta = {
    meter,
    chord: chord || '—',
    section: gap ? gap.label : (sec ? sec.name : ''),
    key: keyDisplay()
  };
  if (gap) {
    meta.gap = {
      label: gap.label,
      span: gap.endBeat - gap.startBeat,
      remainBeats: Math.max(0, gap.endBeat - playBeat),
      next: nextLyricAfter(gap.endBeat)
    };
  }

  prompter.update(beat, meta);
  if (state.overlayOpen && state.overlaySource === 'song') {
    wPrompter.update(beat, meta);
    const fill = $('#wProgressFill');
    if (fill) fill.style.width = (engine.totalBeats ? Math.min(100, (playBeat / engine.totalBeats) * 100) : 0) + '%';
  }
  if (bar) highlightBar(engine.bars.indexOf(bar));
  if (sec && sec.idx !== state.stripSection && beat >= 0) {
    renderChordStrip(sec.idx);
  }
  lastChord = chord;
  lastSection = sec ? sec.idx : -1;
}

/* 다음에 나올 가사 첫 줄 (전주·간주 안내용) */
function nextLyricAfter(beat) {
  const lines = prompter.lines || [];
  for (const l of lines) {
    if (l.start >= beat - 1e-4) return l.text;
  }
  return '';
}

function updateTransportLabels(beat) {
  const song = currentSong();
  if (!song) return;
  const spb = 60 / state.bpm;
  const total = engine.totalBeats * spb;
  const pos = typeof beat === 'number' ? beat : (engine.playing ? engine.getBeat() : (state.pendingBeat || 0));
  const elapsed = Math.max(0, Math.min(engine.totalBeats, pos)) * spb;
  $('#posLabel').textContent = fmtTime(elapsed) + ' / ' + fmtTime(total);
  const pct = engine.totalBeats ? Math.max(0, Math.min(100, (pos / engine.totalBeats) * 100)) : 0;
  $('#songProgressFill').style.width = pct + '%';
  if (state.overlayOpen) {
    const wf = $('#wProgressFill');
    if (wf) wf.style.width = pct + '%';
  }
}

function updatePlayUI() {
  const playing = engine.playing;
  const btn = $('#playBtn');
  btn.classList.toggle('playing', playing);
  $('.play-ico', btn).textContent = playing ? '❚❚' : '▶';
  const wb = $('#wPlayBtn');
  if (wb) wb.textContent = playing ? '❚❚' : '▶';
}

/* ── 재생 제어 ────────────────────────────────────────── */
async function togglePlay() {
  if (!currentSong()) { toast('먼저 곡을 선택하세요'); return; }
  if (engine.playing) {
    engine.stop();
    updateTransportLabels(0);
    return;
  }
  /* iOS: 탭 제스처와 같은 콜백에서(await 전에) 오디오 잠금을 풀어야 소리가 난다 */
  wakeAudioNow();
  const from = state.pendingBeat != null ? state.pendingBeat : engine.loopRange().start;
  state.pendingBeat = null;
  await engine.start(from);
  updatePlayUI();
  syncSessionHold();
  armAudioWatch();
}

/* ── iOS 오디오 경로 ──────────────────────────────────── */
/* 제스처가 닿는 즉시: 오디오 세션 playback + AudioContext 생성/resume + 무음 버퍼 */
function wakeAudioNow() {
  try { unlockIOSAudio(); } catch (e) { /* noop */ }
  try { engine.wake(); } catch (e) { /* noop */ }
}

/* 재생 중일 때만 무음 루프로 오디오 세션을 붙잡아 둔다 */
function syncSessionHold() {
  try { holdPlaybackSession(engine.playing || mr.playing); } catch (e) { /* noop */ }
}

const audioWatch = { timer: null, tries: 0, dismissed: false };

function isIOS() {
  const ua = navigator.userAgent || '';
  return /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function armAudioWatch() {
  clearTimeout(audioWatch.timer);
  audioWatch.tries = 0;
  audioWatch.timer = setTimeout(audioWatchTick, 1100);
  /* 아이폰은 무음 스위치로 막힌 소리를 코드로 알아챌 수 없다 → 첫 재생에 한 번 짧게 안내 */
  if (isIOS() && !audioWatch.dismissed && !audioWatch.tipped) {
    audioWatch.tipped = true;
    setTimeout(() => { if (engine.playing && !audioWatch.dismissed) revealAudioHint('ios-tip'); }, 1200);
  }
}

/* 마스터 출력에 실제 신호가 있는지 (무음 재생 진단) */
function audioHasSignal() {
  const ctx = engine.ctx;
  if (!ctx || !engine.master) return true;
  const levels = engine.levels || {};
  const sum = ['piano', 'pad', 'bass', 'guitar', 'drums', 'click', 'melody'].reduce((a, k) => a + (levels[k] || 0), 0);
  if (sum < 0.02) return true; // 모든 페이더가 꺼진 경우는 안내하지 않는다
  try {
    if (!audioWatch.analyser || audioWatch.analyserCtx !== ctx) {
      audioWatch.analyser = ctx.createAnalyser();
      audioWatch.analyser.fftSize = 2048;
      audioWatch.analyserCtx = ctx;
      engine.master.connect(audioWatch.analyser);
    }
    const buf = new Float32Array(audioWatch.analyser.fftSize);
    audioWatch.analyser.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length) > 0.0008;
  } catch (e) { return true; }
}

async function audioWatchTick() {
  if (!engine.playing) return;
  const ctx = engine.ctx;
  if (!ctx) { revealAudioHint('no-context'); return; }
  if (ctx.state !== 'running') {
    try { await ctx.resume(); } catch (e) { /* noop */ }
    await new Promise((r) => setTimeout(r, 260));
  }
  if (!engine.playing) return;
  if (audioHasSignal()) {
    /* 첫 재생 팁은 제 타이머로 내려가게 두고, 고장으로 띄운 안내만 신호가 돌아오면 내린다 */
    if (audioWatch.shownReason !== 'ios-tip') hideAudioHint();
    return;
  }
  if (audioWatch.tries++ < 2) {
    audioWatch.timer = setTimeout(audioWatchTick, 900);
    return;
  }
  revealAudioHint(ctx.state !== 'running' ? 'suspended' : 'silent');
}

function revealAudioHint(reason) {
  const el = $('#audioHint');
  if (!el || audioWatch.dismissed) return;
  clearTimeout(audioWatch.hideTimer);
  const detail = $('#audioHintDetail');
  if (detail) {
    detail.textContent = reason === 'suspended'
      ? '이 브라우저가 오디오를 잠그고 있습니다. ‘다시 시도’를 눌러 보세요.'
      : reason === 'silent'
        ? '반주는 돌고 있지만 소리가 기기로 나가지 않고 있습니다. 무음 스위치와 자동 재생 차단을 확인해 주세요.'
        : '① 옆면 무음 스위치를 해제하고 ② 앱 안의 브라우저라면 Safari로 열어 주세요.';
  }
  el.hidden = false;
  el.classList.add('show');
  audioWatch.shownReason = reason;
  const wh = $('#wAudioHint');
  if (wh) wh.hidden = false;
  /* 모바일에서는 플레이어 아래라 화면 밖일 수 있으니 보이는 자리로 끌어온다 */
  try { setTimeout(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); } catch (e) { /* noop */ }
  /* 첫 재생 팁은 답답하지 않게 잠시 띄웠다 내린다 (진단으로 띄운 경우는 직접 닫을 때까지 유지) */
  if (reason === 'ios-tip') {
    clearTimeout(audioWatch.hideTimer);
    audioWatch.hideTimer = setTimeout(hideAudioHint, 16000);
  }
}

function hideAudioHint() {
  clearTimeout(audioWatch.hideTimer);
  audioWatch.shownReason = null;
  const el = $('#audioHint');
  if (el) { el.classList.remove('show'); el.hidden = true; }
  const wh = $('#wAudioHint');
  if (wh) wh.hidden = true;
}

async function retryAudio() {
  audioWatch.dismissed = false;
  audioWatch.tries = 0;
  wakeAudioNow();
  const ctx = engine.ctx;
  if (ctx && ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* noop */ } }
  if (engine.playing) armAudioWatch();
  else toast('▶ 를 다시 눌러 주세요');
  if (audioHasSignal()) { hideAudioHint(); toast('소리를 다시 열었습니다'); }
}

/* 전주·간주 켜기/끄기 — 재생 위치를 구간 안 상대 위치로 지켜 준다 */
async function setGapParts(on) {
  const wasPlaying = engine.playing;
  const at = wasPlaying ? engine.getBeat() : (state.pendingBeat != null ? state.pendingBeat : 0);
  state.gapParts = !!on;
  LS.set('gapParts', state.gapParts);
  if (wasPlaying) engine.stop();
  const mapped = engine.setParts(state.gapParts, at);
  engine.setSemis(state.shift);
  state.pendingBeat = mapped;
  renderSectionChips();
  renderLoopSelect();
  renderChordStrip(0, true);
  buildPrompterLines();
  updateTransportLabels(mapped);
  updateSongDisplay(mapped);
  updatePlayUI();
  refreshStudioScore();
  if (wasPlaying) {
    await engine.start(mapped);
    updatePlayUI();
    syncSessionHold();
    armAudioWatch();
  }
  toast(state.gapParts ? '전주·간주 켜짐 · 구간 앞 4마디' : '전주·간주 꺼짐');
}

engine.onState = () => { updatePlayUI(); syncSessionHold(); };
engine.onEnd = () => { updatePlayUI(); syncSessionHold(); toast('반주가 끝났습니다'); };

function setShift(v) {
  const song = currentSong();
  if (!song) return;
  state.shift = Math.max(-6, Math.min(6, v));
  engine.setSemis(state.shift);
  persistSongSetting();
  updateKeyUI();
  renderChordStrip(state.stripSection, true);
  refreshStudioScore();
  if (engine.playing) updateSongDisplay(engine.getBeat());
  else updateSongDisplay(state.pendingBeat || 0);
}

function persistSongSetting() {
  const song = currentSong();
  if (!song) return;
  state.songSettings[song.id] = { shift: state.shift, bpm: state.bpm };
  LS.set('songSettings', state.songSettings);
}

/* ── 콘티 ─────────────────────────────────────────────── */
function renderSetlist() {
  const ol = $('#setlist');
  ol.innerHTML = '';
  $('#setlistCount').textContent = state.setlist.length;
  $('#setlistEmpty').hidden = state.setlist.length > 0;
  state.setlist.forEach((item, i) => {
    const song = getSong(item.id);
    if (!song) return;
    const li = document.createElement('li');
    li.className = item.id === state.songId ? 'active' : '';
    li.innerHTML = `
      <span class="num">${i + 1}</span>
      <div class="sl-main">
        <div class="sl-title">${escapeHtml(song.title)}</div>
        <div class="sl-meta">${transposeKey(song.key, item.shift || 0, prefersFlat(song.key))} · ${item.bpm || song.bpm} BPM</div>
      </div>
      <div class="sl-actions">
        <button data-act="up" title="위로">▲</button>
        <button data-act="down" title="아래로">▼</button>
        <button data-act="del" title="빼기">✕</button>
      </div>`;
    li.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'up' || act === 'down') {
        const j = act === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= state.setlist.length) return;
        const tmp = state.setlist[j];
        state.setlist[j] = state.setlist[i];
        state.setlist[i] = tmp;
        LS.set('setlist', state.setlist);
        renderSetlist();
        return;
      }
      if (act === 'del') {
        state.setlist.splice(i, 1);
        LS.set('setlist', state.setlist);
        renderSetlist();
        return;
      }
      state.setlistIndex = i;
      selectSong(item.id, { shift: item.shift, bpm: item.bpm });
      renderSetlist();
    });
    ol.appendChild(li);
  });
}

function addToSetlist() {
  const song = currentSong();
  if (!song) { toast('먼저 곡을 선택하세요'); return; }
  state.setlist.push({ id: song.id, shift: state.shift, bpm: state.bpm });
  LS.set('setlist', state.setlist);
  renderSetlist();
  toast('콘티에 담았습니다 · ' + song.title);
}

function playSetlistFrom(i) {
  if (!state.setlist.length) { toast('콘티가 비어 있습니다'); return; }
  state.setlistIndex = Math.max(0, Math.min(state.setlist.length - 1, i));
  const item = state.setlist[state.setlistIndex];
  selectSong(item.id, { shift: item.shift, bpm: item.bpm, autoplay: true });
  renderSetlist();
}

function gotoAdjacentSong(dir) {
  if (state.setlist.length) {
    let i = state.setlistIndex;
    if (i < 0) i = state.setlist.findIndex((x) => x.id === state.songId);
    i = (i + dir + state.setlist.length) % state.setlist.length;
    state.setlistIndex = i;
    const item = state.setlist[i];
    const wasPlaying = engine.playing;
    selectSong(item.id, { shift: item.shift, bpm: item.bpm });
    renderSetlist();
    if (wasPlaying) setTimeout(() => engine.start(engine.loopRange().start), 80);
    return;
  }
  const visible = allSongs().filter(matchesFilter);
  if (!visible.length) return;
  const idx = visible.findIndex((s) => s.id === state.songId);
  const nextIdx = (idx + dir + visible.length) % visible.length;
  const wasPlaying = engine.playing;
  selectSong(visible[nextIdx].id);
  if (wasPlaying) setTimeout(() => engine.start(engine.loopRange().start), 80);
}

/* ── 예배 모드 ────────────────────────────────────────── */
function openWorship() {
  const song = currentSong();
  if (!song) { toast('먼저 곡을 선택하세요'); return; }
  state.overlayOpen = true;
  state.overlaySource = (state.mrLines.length && mr.hasFile && $('.tab.active')?.dataset.tab === 'mr') ? 'mr' : 'song';
  $('#worship').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#wTitle').textContent = song.title;
  $('#wBadge').textContent = (song.tags || []).includes('god') ? '🎬 신의악단' : '찬양 MR';
  updateWorshipMeta();
  if (state.overlaySource === 'song') {
    wPrompter.setLines(prompter.lines);
    wPrompter.setEmptyHint('🎵 반주 중 · 가사를 붙여넣으면 노래방 자막이 흐릅니다');
  } else {
    wPrompter.setLines(state.mrLines);
    wPrompter.setEmptyHint('MR 자막을 먼저 만들어 주세요');
  }
  const idx = state.setlist.findIndex((x) => x.id === song.id);
  if (idx >= 0) state.setlistIndex = idx;
  $('#wSetlist').textContent = state.setlist.length
    ? (idx >= 0 ? `콘티 ${idx + 1} / ${state.setlist.length}` : `콘티 ${state.setlist.length}곡`)
    : '';
  updatePlayUI();
  const pos = engine.playing ? engine.getBeat() : (state.pendingBeat != null ? state.pendingBeat : 0);
  if (state.overlaySource === 'song') {
    wPrompter.update(pos, {
      meter: song.meter || 4,
      chord: engine.chordNameAt(Math.max(0, pos)) || '—',
      section: (engine.sectionAt(Math.max(0, pos)) || {}).name || '',
      key: keyDisplay()
    });
  } else {
    wPrompter.update(mr.current, { meter: 4, chord: '', section: '' });
  }
}

function closeWorship() {
  state.overlayOpen = false;
  $('#worship').hidden = true;
  document.body.style.overflow = '';
}

function updateWorshipMeta() {
  const song = currentSong();
  if (!song) return;
  $('#wMeta').textContent = `${keyDisplay()} · ${state.bpm} BPM · ${song.hymnMeter || ((song.meter || 4) + '/4')}`;
}

/* ── MR 파일 ──────────────────────────────────────────── */
function drawWave() {
  const c = $('#waveCanvas');
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 300;
  const h = 88;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const mid = h / 2;
  const peaks = mr.peaks;
  const light = state.theme === 'light';
  if (!peaks) {
    g.strokeStyle = light ? 'rgba(60,66,80,0.35)' : 'rgba(150,160,180,0.35)';
    g.setLineDash([4, 5]);
    g.beginPath();
    g.moveTo(8, mid);
    g.lineTo(w - 8, mid);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(150,160,180,0.7)';
    g.font = '11px Pretendard, sans-serif';
    g.textAlign = 'center';
    g.fillText('MR 파일을 불러오면 파형이 표시됩니다', w / 2, mid - 8);
    return;
  }
  const n = peaks.length;
  const progress = mr.duration ? mr.current / mr.duration : 0;
  const barW = Math.max(1, w / n - 0.4);
  for (let i = 0; i < n; i++) {
    const x = (i / n) * w;
    const amp = Math.max(0.02, Math.min(1, peaks[i])) * (h * 0.42);
    const isPlayed = i / n <= progress;
    g.fillStyle = isPlayed
      ? (light ? 'rgba(196,120,20,0.95)' : 'rgba(255,196,110,0.95)')
      : (light ? 'rgba(30,34,44,0.2)' : 'rgba(255,255,255,0.16)');
    g.fillRect(x, mid - amp, barW, amp * 2);
  }
  // A / B 마커
  const mark = (t, color, label) => {
    if (t == null || !mr.duration) return;
    const x = (t / mr.duration) * w;
    g.fillStyle = color;
    g.fillRect(x - 1, 0, 2, h);
    g.font = '9px JetBrains Mono, monospace';
    g.fillStyle = color;
    g.textAlign = 'left';
    g.fillText(label, Math.min(w - 10, x + 3), 10);
  };
  mark(mr.a, 'rgba(110,220,160,0.95)', 'A');
  mark(mr.b, 'rgba(255,120,120,0.95)', 'B');
}

function updateMrUI() {
  $('#mrFileName').textContent = mr.name || 'MR 파일 불러오기';
  $('#fileDrop').classList.toggle('has-file', mr.hasFile);
  $('#mrCurrent').textContent = fmtTime(mr.current);
  $('#mrDuration').textContent = fmtTime(mr.duration);
  const pct = mr.duration ? (mr.current / mr.duration) * 100 : 0;
  $('#mrProgressFill').style.width = Math.max(0, Math.min(100, pct)) + '%';
  $('#mrPlayBtn').textContent = mr.playing ? '❚❚ 정지' : '▶ 재생';
  const ab = $('#mrABLabel');
  ab.textContent = `A ${mr.a == null ? '—' : fmtTime(mr.a)} · B ${mr.b == null ? '—' : fmtTime(mr.b)}`;
  drawWave();
  if (mrPrompter.lines.length) {
    mrPrompter.update(mr.current, { meter: 4, chord: '', section: '' });
  }
  if (state.overlayOpen && state.overlaySource === 'mr') {
    wPrompter.update(mr.current, { meter: 4, chord: '', section: '' });
    const wf = $('#wProgressFill');
    if (wf) wf.style.width = (mr.duration ? (mr.current / mr.duration) * 100 : 0) + '%';
  }
}

/* ── 프레임 루프 ──────────────────────────────────────── */
function frame() {
  if (engine.playing) {
    updateSongDisplay(engine.getBeat());
  }
  if (mr.hasFile && mr.playing) updateMrUI();
  requestAnimationFrame(frame);
}

/* ── 모달: 내 곡 추가 ─────────────────────────────────── */
function openModal() {
  $('#modal').hidden = false;
  setTimeout(() => $('#newTitle').focus(), 50);
}
function closeModal() {
  $('#modal').hidden = true;
}

function parseProgInput(str) {
  const parts = String(str || '').split(';').map((s) => s.trim()).filter(Boolean);
  const out = [];
  parts.forEach((p, i) => {
    const m = /^([^:|]{1,16})\s*:\s*(.+)$/.exec(p);
    if (m) out.push({ name: m[1].trim(), prog: m[2].trim() });
    else out.push({ name: parts.length > 1 ? 'Part ' + (i + 1) : 'Verse', prog: p });
  });
  return out.length ? out : [{ name: 'Verse', prog: 'G|D|Em|C' }];
}

function saveNewSong() {
  const title = $('#newTitle').value.trim();
  if (!title) { toast('곡 제목을 입력하세요'); return; }
  const key = ($('#newKey').value || 'G').trim();
  const bpm = Math.max(40, Math.min(180, Number($('#newBpm').value) || 72));
  const meter = Number($('#newMeter').value) || 4;
  const cat = $('#newCat').value;
  const sections = parseProgInput($('#newProg').value);
  const song = {
    id: 'my-' + Date.now().toString(36),
    title,
    sub: '내 곡 · ' + catLabel(cat),
    artist: '내 곡',
    tags: ['mine', cat],
    key, bpm, meter, sections,
    custom: true,
    tip: '가사 칸에 가사를 붙여넣고 자동 배치를 누르면 노래방 자막이 만들어집니다.'
  };
  state.customs.push(song);
  LS.set('customs', state.customs);
  closeModal();
  if (state.category !== 'all' && state.category !== 'mine' && state.category !== cat) {
    state.category = 'mine';
    renderCategories();
  }
  renderLibrary();
  selectSong(song.id);
  toast('내 곡을 추가했습니다');
}

/* ── 초기 바인딩 ──────────────────────────────────────── */
function bind() {
  /* 화면 전환 */
  $$('.navbtn').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  bindHymnal();

  /* 검색 */
  const search = $('#searchInput');
  search.addEventListener('input', () => {
    state.search = search.value;
    $('#searchClear').hidden = !search.value;
    renderLibrary();
  });
  $('#searchClear').addEventListener('click', () => {
    search.value = '';
    state.search = '';
    $('#searchClear').hidden = true;
    renderLibrary();
  });

  $('#themeBtn').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    LS.set('theme', state.theme);
    applyTheme();
    if (mr.hasFile) drawWave();
  });

  $('#worshipBtn').addEventListener('click', openWorship);
  $('#worshipClose').addEventListener('click', closeWorship);
  $('#wPlayBtn').addEventListener('click', () => {
    wakeAudioNow();
    if (state.overlaySource === 'mr' && mr.hasFile) mr.toggle();
    else togglePlay();
    setTimeout(syncSessionHold, 120);
    if (state.overlaySource !== 'mr') armAudioWatch();
  });
  $('#wPrevBtn').addEventListener('click', () => gotoAdjacentSong(-1));
  $('#wNextSongBtn').addEventListener('click', () => gotoAdjacentSong(1));
  $('#wKeyDown').addEventListener('click', () => { setShift(state.shift - 1); updateWorshipMeta(); });
  $('#wKeyUp').addEventListener('click', () => { setShift(state.shift + 1); updateWorshipMeta(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.overlayOpen) closeWorship();
  });

  /* iOS 오디오 안내 배너 */
  const retryBtn = $('#audioRetryBtn');
  if (retryBtn) retryBtn.addEventListener('click', retryAudio);
  const hintClose = $('#audioHintClose');
  if (hintClose) {
    hintClose.addEventListener('click', () => {
      audioWatch.dismissed = true;
      hideAudioHint();
    });
  }

  /* 어떤 탭이든 들어오는 즉시 오디오 세션을 playback으로 열어 둔다 (iOS 무음 스위치 대응) */
  const gestureWake = () => {
    forcePlaybackSession();
    if (!engine.ctx) { try { engine.wake(); } catch (e) { /* noop */ } }
    else if (!engine.playing && engine.ctx.state !== 'running') {
      try {
        const p = engine.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (e) { /* noop */ }
    }
  };
  ['pointerdown', 'touchstart', 'click'].forEach((ev) => {
    window.addEventListener(ev, gestureWake, { passive: true, capture: true });
  });

  /* 다른 앱을 다녀와도 반주가 다시 들리도록 */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { holdPlaybackSession(false); return; }
    if (engine.playing) {
      forcePlaybackSession();
      syncSessionHold();
      if (engine.ctx && engine.ctx.state !== 'running') {
        engine.ctx.resume().catch(() => {});
        armAudioWatch();
      }
    }
  });

  /* 가사 / 악보 전환 */
  $$('.stage-tab').forEach((b) => {
    b.addEventListener('click', () => setStageView(b.dataset.sview));
  });
  const svClose = $('#scoreViewerClose');
  if (svClose) svClose.addEventListener('click', closeScoreViewer);
  const svBox = $('#scoreViewer');
  if (svBox) {
    svBox.addEventListener('click', (e) => { if (e.target === svBox || e.target.classList.contains('sv-body')) closeScoreViewer(); });
  }

  /* 재생 */
  $('#playBtn').addEventListener('click', togglePlay);
  $('#countInChk').addEventListener('change', (e) => {
    state.countIn = e.target.checked;
    engine.setCountIn(state.countIn);
    LS.set('countIn', state.countIn);
  });
  $('#gapChk').addEventListener('change', (e) => setGapParts(e.target.checked));
  $('#melodyChk').addEventListener('change', (e) => {
    state.melodyOn = e.target.checked;
    engine.setMelody(state.melodyOn);
    LS.set('melody', state.melodyOn);
    if (state.melodyOn) engine.planSamples();
    renderMelodyUI();
    toast(state.melodyOn
      ? (engine.hasMelody ? '🎵 멜로디 가이드 켜짐' : '이 곡은 코드 반주 전용입니다')
      : '멜로디 가이드 꺼짐');
  });
  const sfBadge = $('#sfBadge');
  if (sfBadge) sfBadge.addEventListener('click', () => {
    engine.sf.retry();
    engine.planSamples();
    renderSfBadge();
    toast('리얼 악기 음원을 다시 불러옵니다');
  });
  $('#metroChk').addEventListener('change', (e) => {
    state.metronome = e.target.checked;
    engine.setMetronome(state.metronome);
  });
  $('#loopSelect').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v.startsWith('s:')) {
      const idx = Number(v.slice(2));
      engine.setLoop('section', idx);
      const sec = engine.sections[idx];
      state.pendingBeat = sec.startBeat;
      engine.jumpToBeat(sec.startBeat);
      renderChordStrip(idx);
    } else {
      engine.setLoop(v);
    }
    updateLoopBadge();
    $$('.sec-chip').forEach((c) => c.classList.remove('active'));
    if (v.startsWith('s:')) $$('.sec-chip')[Number(v.slice(2))]?.classList.add('active');
  });

  $('#keyDown').addEventListener('click', () => setShift(state.shift - 1));
  $('#keyUp').addEventListener('click', () => setShift(state.shift + 1));
  $('#keyReset').addEventListener('click', () => setShift(0));

  $('#bpmSlider').addEventListener('input', (e) => {
    state.bpm = Number(e.target.value);
    $('#bpmLabel').textContent = state.bpm;
    engine.setBpm(state.bpm);
    persistSongSetting();
    updateTransportLabels();
    updateWorshipMeta();
  });

  /* 진행 바 클릭 */
  const seekFromEvent = (el, e) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const beat = ratio * engine.totalBeats;
    engine.jumpToBeat(beat);
    state.pendingBeat = beat;
    updateSongDisplay(beat);
  };
  $('#songProgress').addEventListener('click', (e) => seekFromEvent(e.currentTarget, e));

  /* 편곡 · 믹서 */
  $$('#arrangeBtns button').forEach((b) => {
    b.addEventListener('click', () => {
      state.arrangement = b.dataset.arr;
      LS.set('arrangement', state.arrangement);
      engine.setArrangement(state.arrangement);
      renderArrange();
      toast(ARRANGEMENTS[state.arrangement].name + ' 편곡');
    });
  });

  /* 콘티 */
  $('#setlistAddBtn').addEventListener('click', addToSetlist);
  $('#setlistPlayBtn').addEventListener('click', () => playSetlistFrom(0));
  $('#setlistWorshipBtn').addEventListener('click', () => {
    if (!state.setlist.length) { toast('콘티가 비어 있습니다'); return; }
    state.setlistIndex = 0;
    const item = state.setlist[0];
    selectSong(item.id, { shift: item.shift, bpm: item.bpm });
    openWorship();
    setTimeout(() => { engine.start(engine.loopRange().start); }, 120);
  });
  $('#setlistClearBtn').addEventListener('click', () => {
    state.setlist = [];
    state.setlistIndex = -1;
    LS.set('setlist', state.setlist);
    renderSetlist();
    toast('콘티를 비웠습니다');
  });

  /* 탭 */
  $$('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
      $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === t.dataset.tab));
      if (t.dataset.tab === 'mr') setTimeout(drawWave, 30);
    });
  });

  /* 가사 */
  $('#lyricSaveBtn').addEventListener('click', () => {
    const text = $('#lyricInput').value;
    saveLyrics(text, null);
    toast('가사를 저장했습니다');
  });
  $('#lyricAutoBtn').addEventListener('click', () => {
    const song = currentSong();
    if (!song) return;
    const text = $('#lyricInput').value;
    if (!text.trim()) { toast('가사를 먼저 붙여넣으세요'); return; }
    const lines = autoLayoutLines(text, engine.sections[0] ? engine.sections[0].startBeat : 0, engine.totalBeats, song.meter || 4);
    saveLyrics(text, lines);
    prompter.setLines(lines);
    toast('자막을 만들었습니다 · ' + lines.length + '줄');
  });
  $('#lyricClearBtn').addEventListener('click', () => {
    const song = currentSong();
    if (!song) return;
    delete state.lyricOverrides[song.id];
    LS.set('lyrics', state.lyricOverrides);
    $('#lyricInput').value = '';
    buildPrompterLines();
    $('#lyricStatus').textContent = '내장 자막 / 가사 없음';
    toast('내 자막을 지웠습니다');
  });

  /* 탭 싱크 */
  $('#lyricSyncBtn').addEventListener('click', () => {
    const song = currentSong();
    if (!song) { toast('먼저 곡을 선택하세요'); return; }
    state.syncMode = true;
    state.syncTaps = [];
    $('#lyricSyncBox').hidden = false;
    $('#syncTapCount').textContent = '0';
    $('#syncCurrent').textContent = '반주를 틀고 각 줄 시작에 맞춰 버튼을 누르세요';
    toast('탭으로 싱크를 시작합니다');
  });
  $('#syncPlayBtn').addEventListener('click', async () => {
    engine.stop();
    state.syncTaps = [];
    $('#syncTapCount').textContent = '0';
    await engine.start(0);
    updatePlayUI();
  });
  $('#syncTapBtn').addEventListener('click', recordTap);
  $('#syncDoneBtn').addEventListener('click', finishSync);
  $('#syncResetBtn').addEventListener('click', () => {
    state.syncTaps = [];
    $('#syncTapCount').textContent = '0';
    $('#syncCurrent').textContent = '초기화했습니다';
  });

  /* 메모 */
  $('#memoInput').addEventListener('input', (e) => {
    const song = currentSong();
    if (!song) return;
    state.memos[song.id] = e.target.value;
    LS.set('memos', state.memos);
  });

  /* 내 곡 */
  $('#addSongBtn').addEventListener('click', openModal);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modalCancel').addEventListener('click', closeModal);
  $('#modalSave').addEventListener('click', saveNewSong);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

  /* MR */
  $('#fileDrop').addEventListener('click', () => $('#mrFile').click());
  $('#mrFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    toast('MR 파일을 읽는 중…');
    try {
      await mr.load(file);
      state.mrSync = null;
      state.mrLines = [];
      mrPrompter.setLines([]);
      $('#mrLyricSync').textContent = '탭으로 싱크';
      $('#mrFileName').textContent = file.name;
      $('#fileDrop').classList.add('has-file');
      $('#mrDuration').textContent = fmtTime(mr.duration);
      drawWave();
      if (mr.duration > 0) autoMrLyrics();
      toast('MR 파일을 불러왔습니다 · ' + fmtTime(mr.duration));
    } catch (err) {
      toast('이 파일을 열 수 없습니다');
    }
  });
  $('#mrPlayBtn').addEventListener('click', () => { wakeAudioNow(); mr.toggle(); setTimeout(syncSessionHold, 120); });
  $('#mrRate').addEventListener('input', (e) => {
    mr.setRate(Number(e.target.value));
    $('#mrRateLabel').textContent = Number(e.target.value).toFixed(2) + '×';
  });
  $('#mrSetA').addEventListener('click', () => { mr.markA(); updateMrUI(); toast('A 지점 지정'); });
  $('#mrSetB').addEventListener('click', () => { mr.markB(); updateMrUI(); toast('B 지점 지정'); });
  $('#mrABLoop').addEventListener('change', (e) => mr.setABLoop(e.target.checked));
  $('#mrEQ').addEventListener('input', (e) => mr.setEQ(Number(e.target.value)));
  $('#mrProgress').addEventListener('click', (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    mr.seek(ratio * mr.duration);
    updateMrUI();
  });
  $('#waveCanvas').addEventListener('click', (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    mr.seek(ratio * mr.duration);
    updateMrUI();
  });
  $('#mrLrc').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const lines = parseLRC(text);
    if (!lines.length) { toast('.lrc 형식을 읽지 못했습니다'); return; }
    state.mrLines = lines;
    mrPrompter.setLines(lines);
    $('#mrLyricText').value = text;
    toast('자막 ' + lines.length + '줄을 불러왔습니다');
  });
  $('#mrLyricApply').addEventListener('click', () => autoMrLyrics(true));
  $('#mrLyricClear').addEventListener('click', () => {
    state.mrLines = [];
    mrPrompter.setLines([]);
    $('#mrLyricText').value = '';
  });
  $('#mrLyricSync').addEventListener('click', () => {
    const lines = ($('#mrLyricText').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!mr.hasFile) { toast('MR 파일을 먼저 불러오세요'); return; }
    if (!lines.length) { toast('가사를 먼저 붙여넣으세요'); return; }
    if (!state.mrSync) {
      state.mrSync = { taps: [], lines };
      state.mrLines = [];
      mrPrompter.setLines([]);
      mr.seek(0);
      mr.play();
      $('#mrLyricSync').textContent = '줄 시작 0';
      toast('재생하며 각 줄 시작에 버튼을 누르세요');
      return;
    }
    const taps = state.mrSync.taps;
    taps.push(mr.current);
    const built = linesFromTaps(state.mrSync.lines, taps, mr.duration);
    state.mrLines = built;
    mrPrompter.setLines(built);
    $('#mrLyricSync').textContent = '줄 시작 ' + taps.length;
    if (taps.length >= state.mrSync.lines.length) {
      state.mrSync = null;
      $('#mrLyricSync').textContent = '탭으로 싱크';
      mr.pause();
      toast('MR 자막을 완성했습니다 · ' + built.length + '줄');
    }
  });

  mr.onUpdate = () => {
    if (mr.playing) return;
    updateMrUI();
  };
  mr.onSide = (kind) => {
    if (kind === 'ended') toast('MR 재생이 끝났습니다');
    updateMrUI();
    syncSessionHold();
  };
  mr.onLoaded = () => updateMrUI();

  window.addEventListener('resize', () => {
    clearTimeout(window._rw);
    window._rw = setTimeout(() => {
      drawWave();
      if (state.stageView === 'score') refreshStudioScore();
      if (hymnScoreHost && document.body.dataset.view === 'hymnal') {
        const v = scoreViews.get(hymnScoreHost);
        if (v && v.ctx) refreshScore(hymnScoreHost, v.ctx);
      }
    }, 160);
  });

  /* 키보드 */
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || tag === 'a') return;
    if (e.target.isContentEditable) return;
    if (e.repeat) return;
    if (document.body.dataset.view !== 'studio') return;
    if (state.syncMode && e.code === 'Space') {
      e.preventDefault();
      recordTap();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setShift(state.shift + 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setShift(state.shift - 1);
    } else if (e.key === 'Escape' && !$('#modal').hidden) {
      closeModal();
    }
  });
}

/* ── 탭 싱크 로직 ─────────────────────────────────────── */
function recordTap() {
  if (!state.syncMode) return;
  const beat = Math.max(0, engine.getBeat());
  const lines = ($('#lyricInput').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) { toast('가사를 먼저 붙여넣으세요'); return; }
  if (state.syncTaps.length >= lines.length) {
    toast('모든 줄을 찍었습니다. 완료를 누르세요');
    return;
  }
  state.syncTaps.push(beat);
  $('#syncTapCount').textContent = String(state.syncTaps.length);
  $('#syncCurrent').textContent = `${state.syncTaps.length}번째 줄 · ${lines[state.syncTaps.length - 1] || ''}`;
}

function finishSync() {
  const lines = ($('#lyricInput').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!state.syncTaps.length) { toast('먼저 줄 시작을 찍어 주세요'); return; }
  const built = linesFromTaps(lines, state.syncTaps, engine.totalBeats);
  saveLyrics($('#lyricInput').value, built);
  prompter.setLines(built);
  state.syncMode = false;
  $('#lyricSyncBox').hidden = true;
  toast('노래방 자막을 완성했습니다 · ' + built.length + '줄');
}

/* ── MR 자막 자동 배치 ─────────────────────────────────── */
function autoMrLyrics(force = false) {
  const text = $('#mrLyricText').value.trim();
  if (!text) return;
  const looksLrc = /\[\d{1,2}:\d{2}/.test(text);
  const lines = looksLrc ? parseLRC(text) : autoTimeLines(text, mr.duration || 60);
  state.mrLines = lines;
  mrPrompter.setLines(lines);
  toast('MR 자막 ' + lines.length + '줄');
}

/* ── 악보 (코드 리드시트 · 오선보 · 내 악보) ─────────── */
const scoreViews = new WeakMap();
let hymnScoreHost = null;

function scoreSearchHref(song) {
  const q = song.hymnNo ? `새찬송가 ${song.hymnNo}장 ${song.title} 악보` : `${song.title} 악보`;
  return 'https://search.naver.com/search.naver?query=' + encodeURIComponent(q).replace(/%20/g, '+');
}

function scoreMarkup(ctx) {
  const song = ctx.song;
  const hasMel = !!MELODIES[song.melodyId || song.id];
  const keyName = displayKey(song.key, ctx.semis);
  const hint = ctx.semis === 0 ? '원곡 ' + song.key : `원곡 ${song.key} · ${ctx.semis > 0 ? '+' : ''}${ctx.semis}`;
  return `
    <div class="score-top">
      <div class="score-key">
        ${ctx.keyEditable ? '<button type="button" class="step-btn" data-skey="-1" aria-label="키 내리기">−</button>' : ''}
        <span class="sk-label">KEY</span>
        <b class="sk-val">${escapeHtml(keyName)}</b>
        <small class="sk-hint">${escapeHtml(hint)}</small>
        ${ctx.keyEditable ? '<button type="button" class="step-btn" data-skey="1" aria-label="키 올리기">＋</button><button type="button" class="mini sk-reset" data-skey="0" aria-label="원키로">0</button>' : ''}
      </div>
      <div class="score-tools">
        <a class="btn btn-search" data-ssrch href="${escapeHtml(scoreSearchHref(song))}" target="_blank" rel="noopener" title="네이버에서 이 곡 악보 찾기">🔍 악보 검색하기</a>
        <label class="btn score-upload" title="아이폰 사진첩의 악보 사진이나 파일의 PDF를 올려 이 곡에 맞춰 크게 봅니다">
          <span class="ico">📎</span><span class="label">내 악보 올리기</span><span class="label-short">내 악보</span>
          <input type="file" data-sfile accept="image/*,application/pdf" class="sr-file">
        </label>
        <button type="button" class="mini" data-sdel hidden>🗑 삭제</button>
      </div>
    </div>
    ${hasMel ? `<div class="score-subtabs" role="tablist" aria-label="악보 종류">
      <button type="button" data-sst="code" class="active" role="tab" aria-selected="true">🎼 코드 악보</button>
      <button type="button" data-sst="staff" role="tab" aria-selected="false">🎵 오선보</button>
    </div>` : ''}
    <div class="my-score" data-myscore hidden></div>
    <div class="score-body">
      <div class="lead-sheet" data-leadsheet></div>
      <div class="staff-wrap" data-staffwrap hidden></div>
    </div>
    <p class="score-note">${hasMel
      ? '🎵 오선보는 퍼블릭 도메인 악보(Open Hymnal · Hymnary.org)의 주선율을 옮겨 그렸습니다. 키를 바꾸면 코드와 음높이·조표가 함께 움직입니다.'
      : '🎼 코드 악보는 조·박자에 맞춘 기본 반주 코드라 실제 악보의 화성과 다를 수 있습니다. 이 곡은 저작권 보호 대상이라 오선보를 싣지 않았으니, 보유하신 악보 사진·PDF를 올려 반주와 함께 보세요.'}</p>`;
}

/** 악보 패널을 그린다. ctx = {song, semis, keyEditable, engine?, barGroups?, barClass?, onBar, setSemis} */
function refreshScore(host, ctx) {
  if (!host) return;
  const song = ctx.song;
  if (!song) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  const sig = song.id + '|' + (ctx.kind || '');
  let v = scoreViews.get(host);
  if (!v) {
    v = { sub: 'code', builtSig: null, rec: null, recSong: null, url: null, ctx: null };
    scoreViews.set(host, v);
    host.addEventListener('click', (e) => onScoreClick(e, host));
    host.addEventListener('change', (e) => onScoreChange(e, host));
  }
  v.ctx = ctx;
  if (v.builtSig !== sig) {
    host.innerHTML = scoreMarkup(ctx);
    v.builtSig = sig;
    v.sub = 'code';
    v.rec = null;
    v.recSong = null;
  }
  const semis = ctx.semis || 0;
  const shownKey = displayKey(song.key, semis);
  const flat = prefersFlat(shownKey);
  const hasMel = !!MELODIES[song.melodyId || song.id];

  /* 키 표시 */
  const kv = host.querySelector('.sk-val');
  if (kv) kv.textContent = shownKey;
  const kh = host.querySelector('.sk-hint');
  if (kh) kh.textContent = semis === 0 ? '원곡 ' + song.key : `원곡 ${song.key} · ${semis > 0 ? '+' : ''}${semis}`;
  const srch = host.querySelector('[data-ssrch]');
  if (srch) srch.href = scoreSearchHref(song);

  /* 코드 악보 */
  const groups = ctx.barGroups ? ctx.barGroups() : leadSheetFromSong(song);
  const sheet = host.querySelector('[data-leadsheet]');
  renderLeadSheet(sheet, groups, { semis, flat, onBar: ctx.onBar, barClass: ctx.barClass });

  /* 오선보 · 코드/오선보 전환 */
  const staffWrap = host.querySelector('[data-staffwrap]');
  const tabs = host.querySelectorAll('[data-sst]');
  if (tabs.length) {
    tabs.forEach((b) => {
      const on = b.dataset.sst === v.sub;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  const showStaff = hasMel && v.sub === 'staff';
  if (sheet) sheet.hidden = showStaff;
  if (staffWrap) {
    staffWrap.hidden = !showStaff;
    if (showStaff) {
      renderStaff(staffWrap, { song, keyName: shownKey, semis, flat, engine: ctx.engine, compact: window.innerWidth <= 620 });
    } else {
      staffWrap.innerHTML = '';
    }
  }

  mountMyScore(host, song, v, sig);

  /* 지금 재생 중인 마디 다시 표시 */
  if (ctx.engine) {
    const beat = ctx.engine.playing ? ctx.engine.getBeat() : (ctx.engine.pausedBeat || 0);
    const bar = ctx.engine.barAt ? ctx.engine.barAt(beat) : null;
    if (bar) highlightScore(host, ctx.engine.bars.indexOf(bar));
  }
}

async function mountMyScore(host, song, v, sig) {
  const box = host.querySelector('[data-myscore]');
  const del = host.querySelector('[data-sdel]');
  if (!box) return;
  if (v.recSong !== song.id) {
    v.recSong = song.id;
    const want = song.id;
    let rec = null;
    try { rec = await getMyScore(song.id); } catch (e) { rec = null; }
    if (v.recSong !== want || v.builtSig !== sig) return;
    if (v.url) { try { URL.revokeObjectURL(v.url); } catch (e) { /* noop */ } v.url = null; }
    v.rec = rec;
    v.url = rec ? rec.url : null;
  }
  const rec = v.rec;
  if (del) del.hidden = !rec;
  if (!rec) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const isPdf = /pdf/i.test(rec.type || '') || /\.pdf$/i.test(rec.name || '');
  const name = escapeHtml(rec.name || '내 악보');
  box.innerHTML = isPdf
    ? `<div class="ms-head"><span class="ms-name">📄 ${name}</span>
         <a class="mini" href="${rec.url}" target="_blank" rel="noopener">새 창으로</a></div>
       <iframe class="ms-pdf" src="${rec.url}#view=FitH" title="내 악보 PDF"></iframe>
       <p class="hint tiny">PDF가 보이지 않으면 <b>새 창으로</b>를 눌러 주세요. 사진(캡처)으로 올리면 더 크게 볼 수 있습니다.</p>`
    : `<div class="ms-head"><span class="ms-name">🖼 ${name}</span>
         <button type="button" class="mini" data-szoom>크게 보기</button></div>
       <img class="ms-img" src="${rec.url}" alt="${escapeHtml(song.title)} 내 악보">`;
  const img = box.querySelector('.ms-img');
  if (img) {
    img.addEventListener('error', () => {
      const p = document.createElement('p');
      p.className = 'hint tiny';
      p.textContent = '이 사진을 브라우저가 열지 못했습니다. JPG·PNG로 저장해 다시 올려 주세요.';
      if (img.parentElement) img.parentElement.appendChild(p);
    }, { once: true });
  }
}

function onScoreClick(e, host) {
  const v = scoreViews.get(host);
  const ctx = v && v.ctx;
  if (!v || !ctx) return;
  const keyBtn = e.target.closest('[data-skey]');
  if (keyBtn) {
    const dir = Number(keyBtn.dataset.skey);
    const cur = Number(ctx.semis) || 0;
    const next = dir === 0 ? 0 : Math.max(-6, Math.min(6, cur + dir));
    if (next !== cur) ctx.setSemis(next);
    return;
  }
  const sub = e.target.closest('[data-sst]');
  if (sub) {
    v.sub = sub.dataset.sst === 'staff' ? 'staff' : 'code';
    refreshScore(host, ctx);
    return;
  }
  const zoom = e.target.closest('[data-szoom]');
  if (zoom && v.rec && v.url) {
    openScoreViewer(v.rec.name || '내 악보', v.url);
    return;
  }
  const del = e.target.closest('[data-sdel]');
  if (del && v.rec) {
    if (!confirm('올린 내 악보를 삭제할까요?')) return;
    removeMyScore(ctx.song.id).then(() => {
      v.rec = null;
      v.recSong = null;
      toast('내 악보를 삭제했습니다');
      refreshScore(host, ctx);
    });
  }
}

async function onScoreChange(e, host) {
  const input = e.target.closest('input[data-sfile]');
  if (!input) return;
  const v = scoreViews.get(host);
  const ctx = v && v.ctx;
  if (!v || !ctx) return;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const ok = /^image\//.test(file.type || '') || /pdf/i.test(file.type || '') || /\.(png|jpe?g|webp|heic|pdf)$/i.test(file.name || '');
  if (!ok) { toast('사진(PNG·JPG)이나 PDF만 올릴 수 있습니다'); return; }
  try {
    const saved = await saveMyScore(ctx.song.id, file);
    v.recSong = null;
    toast(saved.store === 'local' ? '내 악보를 저장했습니다 (간이 저장소)' : '내 악보를 저장했습니다');
    refreshScore(host, ctx);
  } catch (err) {
    toast(err && err.code === 'too-big' ? '파일이 너무 큽니다 · 2.4MB 이하로 올려 주세요' : '악보를 저장하지 못했습니다');
  }
}

function openScoreViewer(name, url) {
  const box = $('#scoreViewer');
  if (!box) return;
  $('#scoreViewerName').textContent = name;
  $('#scoreViewerBody').innerHTML = `<img src="${url}" alt="${escapeHtml(name)}">`;
  box.hidden = false;
  document.body.classList.add('sv-open');
}

function closeScoreViewer() {
  const box = $('#scoreViewer');
  if (!box) return;
  box.hidden = true;
  $('#scoreViewerBody').innerHTML = '';
  document.body.classList.remove('sv-open');
}

/* 연주 화면 · 찬송가 상세에서 쓰는 문맥 */
function studioScoreCtx() {
  return {
    kind: 'studio',
    song: currentSong(),
    get semis() { return state.shift; },
    keyEditable: true,
    engine,
    barGroups: () => leadSheetFromEngine(engine),
    onBar: (bar) => {
      engine.jumpToBeat(bar.startBeat);
      state.pendingBeat = bar.startBeat;
      updateTransportLabels();
      updateSongDisplay(bar.startBeat);
    },
    setSemis: (v) => setShift(v)
  };
}

function refreshStudioScore() {
  const host = $('#scorePanel');
  if (!host || state.stageView !== 'score') return;
  refreshScore(host, studioScoreCtx());
}

function setStageView(view, opts = {}) {
  const v = view === 'score' ? 'score' : 'lyric';
  if (state.stageView !== v) LS.set('stageView', v);
  state.stageView = v;
  $$('.stage-tab').forEach((b) => {
    const on = b.dataset.sview === v;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const kk = $('#karaokeSong');
  if (kk) kk.hidden = v !== 'lyric';
  const panel = $('#scorePanel');
  if (panel) panel.hidden = v !== 'score';
  if (v === 'score') {
    refreshStudioScore();
    state.lastActiveBar = null;
    if (engine.playing) updateSongDisplay(engine.getBeat());
  }
}

/* ── 화면 전환 · 새찬송가 645장 ───────────────────────── */
const VIEWS = ['studio', 'hymnal', 'bible'];
const hymnUI = { cat: 'all', q: '', limit: 80, selected: null };

function setView(name) {
  if (!VIEWS.includes(name)) name = 'studio';
  document.body.dataset.view = name;
  $('#viewStudio').hidden = name !== 'studio';
  $('#viewHymnal').hidden = name !== 'hymnal';
  $('#viewBible').hidden = name !== 'bible';
  $$('.navbtn').forEach((b) => {
    const on = b.dataset.view === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  if (name === 'hymnal') openHymnal();
  if (name === 'bible') openBible();
  window.scrollTo(0, 0);
}

function openHymnal() {
  if (!hymnsLoaded()) {
    $('#hymnList').innerHTML = '<p class="empty-hint">새찬송가 645장을 불러오는 중…</p>';
    $('#hymnCount').textContent = '645장';
    loadHymns()
      .then(() => {
        renderHymnCats();
        renderHymnList();
        renderSetlist();
        if (hymnUI.selected) renderHymnDetail(hymnUI.selected);
      })
      .catch(() => {
        $('#hymnList').innerHTML = '<p class="empty-hint">찬송가 목록을 불러오지 못했습니다.<br>잠시 뒤 다시 열어 주세요.</p>';
      });
    return;
  }
  renderHymnCats();
  renderHymnList();
}

function renderHymnCats() {
  const wrap = $('#hymnCats');
  wrap.innerHTML = '';
  HYMN_CATS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (hymnUI.cat === c.id ? ' active' : '');
    b.textContent = c.label;
    b.addEventListener('click', () => {
      hymnUI.cat = c.id;
      hymnUI.limit = 80;
      renderHymnCats();
      renderHymnList();
    });
    wrap.appendChild(b);
  });
}

function renderHymnList() {
  if (!hymnsLoaded()) return;
  const list = $('#hymnList');
  const all = searchHymns(hymnUI.q, hymnUI.cat);
  const shown = all.slice(0, hymnUI.limit);
  $('#hymnCount').textContent = all.length + '장';
  if (!all.length) {
    list.innerHTML = `<p class="empty-hint">‘${escapeHtml(hymnUI.q)}’ 에 맞는 찬송가가 없습니다.<br>장 번호(305)나 제목 일부로 다시 찾아 보세요.</p>`;
    $('#hymnMore').hidden = true;
    return;
  }
  list.innerHTML = shown.map((h) => {
    const active = hymnUI.selected === h.n ? ' active' : '';
    return `<button class="hymn-item${active}" data-n="${h.n}" type="button">
      <span class="h-no">${h.n}</span>
      <span class="h-main"><span class="h-title">${escapeHtml(h.t)}</span>
        <span class="h-meta">${escapeHtml(h.k)} · ${escapeHtml(h.m)} · ${escapeHtml(h.cat)}</span></span>
      <span class="h-play" data-play="${h.n}" role="button" title="바로 반주 재생" aria-label="${escapeHtml(h.t)} 바로 반주">▶</span>
    </button>`;
  }).join('');
  $('#hymnMore').hidden = shown.length >= all.length;
  $('#hymnMore').textContent = `더 보기 (${shown.length} / ${all.length})`;
}

function selectHymn(n, scroll = false) {
  hymnUI.selected = n;
  $$('#hymnList .hymn-item').forEach((el) => el.classList.toggle('active', Number(el.dataset.n) === n));
  renderHymnDetail(n);
  if (scroll) {
    const el = $(`#hymnList .hymn-item[data-n="${n}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function renderHymnDetail(n) {
  const h = getHymn(n);
  const song = hymnToSong(n);
  const box = $('#hymnDetail');
  if (!h || !song) { box.innerHTML = '<p class="empty-hint">찬송가 정보를 찾지 못했습니다.</p>'; return; }

  const secs = '';
  void secs;

  const yt = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`새찬송가 ${h.n}장 ${h.t} MR`);
  /* 가사는 저작권 때문에 전곡을 싣지 않는다 → 검색으로 찾아 붙여넣을 수 있게 바로가기 */
  const lyricSearch = 'https://search.naver.com/search.naver?query='
    + encodeURIComponent(`새찬송가 ${h.n}장 ${h.t} 가사`).replace(/%20/g, '+');
  const hasLyrics = (song.sections || []).some((s) => (s.lyr || []).length);
  const lyricBlock = hasLyrics ? `
    <div class="hd-lyrics">
      <div class="hd-sec-head"><b>가사 (자막 기본 탑재)</b><small>가사 칸에서 고칠 수 있습니다</small></div>
      ${song.sections.filter((s) => (s.lyr || []).length).map((sec) => `
        <div class="hd-lyric-group">
          <span class="hd-lyric-name">${escapeHtml(sec.name)}</span>
          <div class="hd-lyric-lines">${sec.lyr.map((l) => `<p>${escapeHtml(l.t)}</p>`).join('')}</div>
        </div>`).join('')}
    </div>` : '';
  box.innerHTML = `
    <div class="hd-top">
      <span class="hd-no">${h.n}</span>
      <div class="hd-title-wrap">
        <p class="hd-cat">새찬송가 · ${escapeHtml(h.cat)}</p>
        <h2>${escapeHtml(h.t)}</h2>
      </div>
      <div class="hd-nav">
        <button class="mini" data-hd="prev" ${h.n <= 1 ? 'disabled' : ''}>◀ ${h.n > 1 ? h.n - 1 : ''}</button>
        <button class="mini" data-hd="next" ${h.n >= 645 ? 'disabled' : ''}>${h.n < 645 ? h.n + 1 : ''} ▶</button>
      </div>
    </div>
    <div class="hd-badges">
      <span class="badge key">원곡 ${escapeHtml(h.k)}</span>
      <span class="badge">${escapeHtml(h.m)}</span>
      <span class="badge">${song.bpm} BPM</span>
      ${MELODIES[song.melodyId || song.id] ? '<span class="badge melody">🎵 멜로디 가이드</span>' : ''}
      ${h.ref ? '<span class="badge hymn">가사 1절 내장</span>' : '<span class="badge">가사는 붙여넣기</span>'}
    </div>
    <div class="hd-actions">
      <button class="btn btn-gold" data-hd="play"><span class="ico">▶</span> 반주 시작</button>
      <button class="btn" data-hd="lyrics">가사 붙여넣기</button>
      <a class="btn btn-search" data-hd="lyrics-search" href="${lyricSearch}" target="_blank" rel="noopener" title="네이버에서 이 찬송가 가사 찾기">🔍 가사 검색하기</a>
      <a class="btn btn-yt" href="${yt}" target="_blank" rel="noopener">▶ 유튜브 MR 검색</a>
    </div>
    <div class="hd-tabs" role="tablist" aria-label="가사 · 악보">
      <button type="button" class="hd-tab active" data-htab="score" role="tab" aria-selected="true">🎼 악보</button>
      <button type="button" class="hd-tab" data-htab="lyric" role="tab" aria-selected="false">🎤 가사</button>
    </div>
    <div class="hd-panel" data-hpanel="score">
      <div class="score-host" data-hscore></div>
    </div>
    <div class="hd-panel" data-hpanel="lyric" hidden>
      ${lyricBlock || `<div class="hd-no-lyric">
        <p>이 찬송가의 가사는 한국찬송가공회 저작권 때문에 싣지 않습니다. 악보와 코드로 반주하며, 가사는 검색해서 가사 칸에 붙여넣으면 자막이 됩니다.</p>
        <div class="row wrap">
          <a class="btn btn-search" href="${lyricSearch}" target="_blank" rel="noopener">🔍 가사 검색하기</a>
          <button type="button" class="btn" data-hd="lyrics">가사 붙여넣기</button>
        </div>
      </div>`}
    </div>
    <p class="hint hd-tip">${escapeHtml(song.tip || '')}</p>`;

  box.querySelectorAll('[data-hd]').forEach((b) => {
    b.addEventListener('click', () => {
      const act = b.dataset.hd;
      if (act === 'play') playHymn(h.n);
      if (act === 'lyrics') {
        playHymn(h.n, { autoplay: false });
        openLyricsTab();
      }
      if (act === 'prev') selectHymn(Math.max(1, h.n - 1), true);
      if (act === 'next') selectHymn(Math.min(645, h.n + 1), true);
    });
  });

  /* 가사 / 악보 탭 */
  box.querySelectorAll('[data-htab]').forEach((b) => {
    b.addEventListener('click', () => {
      const tab = b.dataset.htab;
      box.querySelectorAll('[data-htab]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      box.querySelectorAll('[data-hpanel]').forEach((p) => { p.hidden = p.dataset.hpanel !== tab; });
    });
  });

  /* 악보 패널 — 키 조절은 연주 화면과 같은 songSettings 를 쓰므로 반주에도 그대로 적용된다 */
  const host = box.querySelector('[data-hscore]');
  if (host) {
    const id = song.id;
    const shiftOf = () => Number((state.songSettings[id] || {}).shift) || 0;
    const ctx = {
      kind: 'hymn',
      song,
      keyEditable: true,
      barClass: 'hd-bar',
      get semis() { return shiftOf(); },
      onBar: (bar) => playHymn(n, { bar }),
      setSemis: (v) => {
        const next = Math.max(-6, Math.min(6, Number(v) || 0));
        state.songSettings[id] = Object.assign({}, state.songSettings[id], { shift: next });
        LS.set('songSettings', state.songSettings);
        refreshScore(host, ctx);
      }
    };
    hymnScoreHost = host;
    refreshScore(host, ctx);
  }
}

function playHymn(n, opts = {}) {
  const song = hymnToSong(n);
  if (!song) { toast('찬송가 정보를 불러오지 못했습니다'); return; }
  selectSong(song.id);
  setView('studio');
  if (opts.bar) {
    setStageView('score', { silent: true });
    const sec = engine.sections[opts.bar.sectionIdx];
    const at = sec ? sec.startBeat + (opts.bar.barInSection || 0) * (song.meter || 4) : 0;
    state.pendingBeat = at;
    engine.jumpToBeat(at);
    updateTransportLabels(at);
    if (opts.autoplay !== false) engine.start(at).then(updatePlayUI).catch(() => {});
    toast(`새찬송가 ${n}장 · ${song.title} ${opts.bar.n}마디부터`);
    return;
  }
  if (opts.autoplay !== false) {
    engine.start(engine.loopRange().start).then(updatePlayUI).catch(() => {});
  }
  toast(`새찬송가 ${n}장 · ${song.title}`);
}

function openLyricsTab() {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'lyrics'));
  $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === 'lyrics'));
  setTimeout(() => { const el = $('#lyricInput'); if (el) el.focus(); }, 120);
}

function showHymnNumber(n) {
  setView('hymnal');
  const open = () => {
    if (!getHymn(n)) { toast(`새찬송가 ${n}장을 찾지 못했습니다`); return; }
    hymnUI.q = '';
    hymnUI.cat = 'all';
    $('#hymnSearch').value = '';
    $('#hymnClear').hidden = true;
    hymnUI.limit = Math.max(80, n + 5);
    renderHymnCats();
    renderHymnList();
    selectHymn(n, true);
  };
  if (hymnsLoaded()) open();
  else loadHymns().then(open).catch(() => toast('찬송가 목록을 불러오지 못했습니다'));
}

function bindHymnal() {
  const search = $('#hymnSearch');
  search.addEventListener('input', () => {
    hymnUI.q = search.value;
    hymnUI.limit = 80;
    $('#hymnClear').hidden = !search.value;
    renderHymnList();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const list = searchHymns(hymnUI.q, hymnUI.cat);
    if (list.length) selectHymn(list[0].n, true);
  });
  $('#hymnClear').addEventListener('click', () => {
    search.value = '';
    hymnUI.q = '';
    $('#hymnClear').hidden = true;
    renderHymnList();
    search.focus();
  });
  $('#hymnList').addEventListener('click', (e) => {
    const playBtn = e.target.closest('[data-play]');
    if (playBtn) {
      e.stopPropagation();
      playHymn(Number(playBtn.dataset.play));
      return;
    }
    const item = e.target.closest('.hymn-item');
    if (!item) return;
    const n = Number(item.dataset.n);
    selectHymn(n);
    if (window.innerWidth <= 900) {
      const det = $('#hymnDetail');
      if (det) det.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  $('#hymnMore').addEventListener('click', () => {
    hymnUI.limit += 120;
    renderHymnList();
  });
}

/* ── 부트스트랩 ───────────────────────────────────────── */
function boot() {
  document.body.dataset.view = 'studio';
  engine.parts = state.gapParts !== false;
  applyTheme();
  renderCategories();
  renderLibrary();
  renderSetlist();
  renderFaders();
  bind();

  engine.setArrangement(state.arrangement);
  engine.setLevel('piano', state.levels.piano);
  engine.setLevel('pad', state.levels.pad);
  engine.setLevel('bass', state.levels.bass);
  engine.setLevel('drums', state.levels.drums);
  engine.setLevel('click', state.levels.click);
  engine.setCountIn(state.countIn);
  engine.setMelody(state.melodyOn);
  engine.setLevel('melody', state.levels.melody);
  engine.setLevel('guitar', state.levels.guitar);
  engine.onSf = renderSfBadge;
  renderSfBadge();
  renderMelodyUI();

  drawWave();
  if (SONGS.length) selectSong(SONGS[0].id);
  if (state.stageView === 'score') setStageView('score', { silent: true });
  window.__ccmr = { engine, state, mr, prompter, mrPrompter, wPrompter, setView, playHymn, selectHymn, loadHymns, loadBible, hymnList, getHymn,
    audio: { status: audioStatus, retry: retryAudio, reveal: revealAudioHint, hide: hideAudioHint, hasSignal: audioHasSignal },
    sf: engine.sf, renderSfBadge, renderMelodyUI,
    score: { setStageView, refreshScore, studioScoreCtx, highlightScore, getMyScore, saveMyScore, removeMyScore },
    setGapParts };

  // 콘티에 새찬송가가 담겨 있으면 목록을 미리 받아 둔다
  if ((state.setlist || []).some((x) => String(x.id).startsWith('hymn-'))) {
    loadHymns().then(renderSetlist).catch(() => {});
  }

  requestAnimationFrame(frame);
}

boot();
