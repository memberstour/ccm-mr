/* 새찬송가 645장 데이터 — data/hymns-645.json 을 지연 로드하고 연주 가능한 곡으로 변환 */
import { SONGS } from './data.js';

const DATA_URL = 'data/hymns-645.json';

const cache = {
  loaded: false,
  loading: null,
  meta: null,
  list: [],          // 원본 항목 (장번호 순)
  songCache: new Map()
};

export function hymnsLoaded() {
  return cache.loaded;
}

export function hymnsMeta() {
  return cache.meta;
}

/** 645장 목록 (로드 전이면 빈 배열) */
export function hymnList() {
  return cache.list;
}

export function getHymn(no) {
  return cache.list.find((h) => h.n === Number(no)) || null;
}

/** JSON을 한 번만 불러온다. */
export function loadHymns() {
  if (cache.loaded) return Promise.resolve(cache.list);
  if (cache.loading) return cache.loading;
  cache.loading = fetch(DATA_URL, { cache: 'force-cache' })
    .then((res) => {
      if (!res.ok) throw new Error('hymns ' + res.status);
      return res.json();
    })
    .then((data) => {
      cache.meta = data.meta || null;
      cache.list = data.hymns || [];
      cache.loaded = true;
      cache.loading = null;
      return cache.list;
    })
    .catch((err) => {
      cache.loading = null;
      throw err;
    });
  return cache.loading;
}

/** 대분류 묶음 — 목록 위 칩 */
export const HYMN_CATS = [
  { id: 'all', label: '전체', cats: null },
  { id: 'grace', label: '은혜·사랑', cats: ['은혜와사랑'] },
  { id: 'jesus', label: '예수 그리스도', cats: ['예수그리스도', '고난', '부활', '구주강림', '재림'] },
  { id: 'praise', label: '경배·찬양', cats: ['경배', '찬양', '경배와찬양', '송영', '주일', '봉헌', '예배마침'] },
  { id: 'pray', label: '기도·간구', cats: ['기도와간구', '회개와용서', '회개와사죄', '거듭남'] },
  { id: 'comfort', label: '평안·위로', cats: ['평안과위로', '인도와보호', '시련과극복', '고난'] },
  { id: 'hope', label: '소망·천국', cats: ['미래와소망', '천국', '생애'] },
  { id: 'faith', label: '믿음·헌신', cats: ['믿음과확신', '소명과충성', '제자의도리', '헌신과봉사', '성결한생활', '거룩한생활', '감사의생활'] },
  { id: 'life', label: '삶·가정', cats: ['가정', '어버이', '어린이', '청년', '나라사랑', '자연과환경', '감사절', '화해와평화'] },
  { id: 'church', label: '교회·절기', cats: ['성탄', '주현', '종려주일', '성령강림', '강림', '성찬', '세례·침례', '혼례', '장례', '추모', '임직', '헌당', '종교개혁기념일', '새해송구영신'] },
  { id: 'mission', label: '전도·선교', cats: ['전도', '전도와교훈', '세계선교', '부르심과영접'] },
  { id: 'etc', label: '송영·아멘', cats: ['입례송', '축도송', '아멘송', '주기도송', '기도송', '말씀응답송', '헌금응답송', '성경', '은사', '섭리', '하나님나라', '분투와승리', '신유의권능', '주와동행', '성도의교제'] }
];

/**
 * 찬송가 → 연주 엔진이 먹는 곡 객체.
 * 가사가 내장된 7곡(ref)은 data.js 곡의 가사를 그대로 쓰고, 박자가 다르면
 * 줄 길이(b)를 같은 비율로 늘려 자막이 어긋나지 않게 한다.
 */
export function hymnToSong(no) {
  const h = getHymn(no);
  if (!h) return null;
  if (cache.songCache.has(h.n)) return cache.songCache.get(h.n);

  const meterNum = parseInt(String(h.m).split('/')[0], 10) || 4;
  let sections = null;
  let key = h.k;
  let bpm = h.bpm;
  let meter = meterNum;
  let tip = '조·박자에 맞춘 기본 반주 코드입니다. 실제 악보의 화성과 다를 수 있으니 필요하면 코드를 고쳐 쓰세요. '
    + '가사를 가사 칸에 붙여넣고 ‘자동 배치’를 누르면 노래방 자막이 만들어집니다.';
  let melodyId = null;

  if (h.ref) {
    const base = SONGS.find((s) => s.id === h.ref);
    if (base) {
      const factor = meterNum / (base.meter || 4);
      const ok = Number.isInteger(factor) || factor === 1;
      const scale = ok ? factor : 1;
      sections = (base.sections || []).map((sec) => ({
        name: sec.name,
        prog: sec.prog,
        lyr: (sec.lyr || []).map((l) => ({ ...l, b: Math.round(l.b * scale) }))
      }));
      if (!ok) meter = base.meter || 4;
      key = base.key || key;
      bpm = base.bpm || bpm;
      tip = base.tip || tip;
      melodyId = base.id;
    }
  }
  if (!sections) sections = h.sec || [];

  const song = {
    id: 'hymn-' + h.n,
    title: h.t,
    sub: `새찬송가 ${h.n}장 · ${h.cat}`,
    artist: '새찬송가',
    tags: ['hymn', 'hymn645'],
    key,
    bpm,
    meter,
    sections,
    tip,
    melodyId,
    hymnNo: h.n,
    hymnKey: h.k,
    hymnMeter: h.m,
    cat: h.cat
  };
  cache.songCache.set(h.n, song);
  return song;
}

function norm(s) {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

/** 검색: '305' → 305장, '나같은죄인' → 제목 부분일치, '은혜' → 제목/주제 */
export function searchHymns(query, catId = 'all', limit = Infinity) {
  const q = String(query || '').trim();
  const cat = HYMN_CATS.find((c) => c.id === catId);
  let items = cache.list;
  if (cat && cat.cats) items = items.filter((h) => cat.cats.includes(h.cat));
  if (q) {
    const nq = norm(q);
    const isNum = /^\d{1,3}$/.test(q);
    items = items.filter((h) => {
      if (isNum && h.n === Number(q)) return true;
      if (norm(h.t).includes(nq)) return true;
      if (isNum) return String(h.n).startsWith(q);
      return norm(h.cat).includes(nq);
    });
    if (isNum) items = items.slice().sort((a, b) => (a.n === Number(q) ? -1 : b.n === Number(q) ? 1 : a.n - b.n));
  }
  return limit === Infinity ? items : items.slice(0, limit);
}
