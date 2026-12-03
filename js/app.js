/* 찬양 MR 스튜디오 — 화면 · 상태 · 저장 */
import { SONGS, CATEGORIES } from './data.js';
import { BackingEngine, ARRANGEMENTS, DEFAULT_LEVELS } from './engine.js';
import { buildSongLines, autoLayoutLines, linesFromTaps, parseLRC, autoTimeLines, Prompter } from './karaoke.js';
import { MRPlayer, fmtTime } from './mrplayer.js';
import { transposeKey, transposeChord, prefersFlat } from './theory.js';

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
  return allSongs().find((s) => s.id === id) || null;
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
  return s ? prefersFlat(s.key) : false;
}

function keyDisplay() {
  const s = currentSong();
  if (!s) return 'C';
  return transposeKey(s.key, state.shift, prefersFlat(s.key));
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
  if (!songs.length) {
    list.innerHTML = '<p class="empty-hint">조건에 맞는 곡이 없습니다.<br>다른 카테고리나 검색어를 시도해 보세요.</p>';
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
  add('원곡 ' + song.key + ' · ' + (song.meter || 4) + '/4', 'key');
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

  updateKeyUI();
  renderArrange();
  renderFaders();
  renderSectionChips();
  renderLoopSelect();
  renderChordStrip(0, true);
  buildPrompterLines();
  syncLyricInput();
  loadMixerChecks();
  updateTransportLabels();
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
    ['drums', '🥁 드럼'],
    ['click', '🎚 메트로놈']
  ];
  wrap.innerHTML = '';
  defs.forEach(([bus, label]) => {
    const row = document.createElement('div');
    row.className = 'fader';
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
      LS.set('levels', state.levels);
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
  let lines;
  if (ov && Array.isArray(ov.lines) && ov.lines.length) {
    lines = ov.lines;
  } else if (ov && ov.text) {
    lines = autoLayoutLines(ov.text, 0, engine.totalBeats, song.meter || 4);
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
  const rec = { text };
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
  const playBeat = Math.max(0, beat);

  updateTransportLabels(playBeat);

  prompter.update(beat, {
    meter,
    chord: chord || '—',
    section: sec ? sec.name : '',
    key: keyDisplay()
  });
  if (state.overlayOpen && state.overlaySource === 'song') {
    wPrompter.update(beat, { meter, chord: chord || '—', section: sec ? sec.name : '', key: keyDisplay() });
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
  const from = state.pendingBeat != null ? state.pendingBeat : engine.loopRange().start;
  state.pendingBeat = null;
  await engine.start(from);
  updatePlayUI();
}

engine.onState = () => updatePlayUI();
engine.onEnd = () => { updatePlayUI(); toast('반주가 끝났습니다'); };

function setShift(v) {
  const song = currentSong();
  if (!song) return;
  state.shift = Math.max(-6, Math.min(6, v));
  engine.setSemis(state.shift);
  persistSongSetting();
  updateKeyUI();
  renderChordStrip(state.stripSection, true);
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
  $('#wMeta').textContent = `${keyDisplay()} · ${state.bpm} BPM · ${song.meter || 4}/4`;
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
    if (state.overlaySource === 'mr' && mr.hasFile) mr.toggle();
    else togglePlay();
  });
  $('#wPrevBtn').addEventListener('click', () => gotoAdjacentSong(-1));
  $('#wNextSongBtn').addEventListener('click', () => gotoAdjacentSong(1));
  $('#wKeyDown').addEventListener('click', () => { setShift(state.shift - 1); updateWorshipMeta(); });
  $('#wKeyUp').addEventListener('click', () => { setShift(state.shift + 1); updateWorshipMeta(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.overlayOpen) closeWorship();
  });

  /* 재생 */
  $('#playBtn').addEventListener('click', togglePlay);
  $('#countInChk').addEventListener('change', (e) => {
    state.countIn = e.target.checked;
    engine.setCountIn(state.countIn);
    LS.set('countIn', state.countIn);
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
    const lines = autoLayoutLines(text, 0, engine.totalBeats, song.meter || 4);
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
  $('#mrPlayBtn').addEventListener('click', () => mr.toggle());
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
  };
  mr.onLoaded = () => updateMrUI();

  window.addEventListener('resize', () => {
    clearTimeout(window._rw);
    window._rw = setTimeout(drawWave, 160);
  });

  /* 키보드 */
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || tag === 'a') return;
    if (e.target.isContentEditable) return;
    if (e.repeat) return;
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

/* ── 부트스트랩 ───────────────────────────────────────── */
function boot() {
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

  drawWave();
  if (SONGS.length) selectSong(SONGS[0].id);
  window.__ccmr = { engine, state, mr, prompter, mrPrompter, wPrompter };
  requestAnimationFrame(frame);
}

boot();
