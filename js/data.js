/* 곡 데이터: 찬송가(퍼블릭 도메인) + CCM 코드 진행 + 신의악단 컬렉션 */
export const CATEGORIES = [
  { id: 'all', label: '전체', icon: '✦' },
  { id: 'god', label: '신의악단', icon: '🎬' },
  { id: 'epic', label: '감동주의·소름주의', icon: '🔥' },
  { id: 'worship', label: '경배와 찬양', icon: '🙌' },
  { id: 'grace', label: '은혜·고백', icon: '🕊' },
  { id: 'hymn', label: '찬송가', icon: '📖' },
  { id: 'mine', label: '내 곡', icon: '✍️' }
];

export const SONGS = [
  /* ─────────────── 찬송가 (퍼블릭 도메인 · 가사 자막 기본 탑재) ─────────────── */
  {
    id: 'amazing-grace',
    title: '나 같은 죄인 살리신',
    sub: 'Amazing Grace · 새찬송가 305장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'G',
    bpm: 74,
    meter: 3,
    sections: [
      {
        name: '1절',
        prog: 'G|G|C|G|G|C|D|G|G|G|C|G|G|C|D|G',
        lyr: [
          { t: '나 같은 죄인 살리신', b: 12 },
          { t: '주 은혜 놀라워', b: 12 },
          { t: '잃었던 생명 찾았고', b: 12 },
          { t: '광명을 얻었네', b: 12 }
        ]
      }
    ],
    tip: '1절 가사 자막이 기본 탑재되어 있습니다. 2~4절 가사는 가사 칸에 붙여넣고 자동 배치를 누르면 이어서 자막이 만들어집니다.'
  },
  {
    id: 'oh-my-soul',
    title: '내 영혼이 은총 입어',
    sub: 'Where Jesus Is · 새찬송가 438장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'Ab',
    bpm: 78,
    meter: 3,
    sections: [
      {
        name: '1절',
        prog: 'Ab|Db|Ab|Eb|Ab|Db|Eb|Ab',
        lyr: [
          { t: '내 영혼이 은총 입어', b: 6 },
          { t: '중한 죄짐 벗고 보니', b: 6 },
          { t: '슬픔 많은 이 세상도', b: 6 },
          { t: '천국으로 화하도다', b: 6 }
        ]
      },
      {
        name: '후렴',
        prog: 'Db|Ab|Eb|Ab|Db|Ab|Eb|Ab',
        lyr: [
          { t: '할렐루야 찬양하세', b: 6 },
          { t: '내 모든 죄 사함 받고', b: 6 },
          { t: '주 예수와 동행하니', b: 6 },
          { t: '그 어디나 하늘 나라', b: 6 }
        ]
      }
    ],
    tip: '1절과 후렴 자막 탑재. 2·3절은 같은 후렴을 반복하니 후렴 구간을 반복 재생해 연습하세요.'
  },
  {
    id: 'great-is-thy-faithfulness',
    title: '오 신실하신 주',
    sub: 'Great Is Thy Faithfulness · 새찬송가 393장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'Eb',
    bpm: 78,
    meter: 3,
    sections: [
      {
        name: '1절',
        prog: 'Eb|Ab|Eb|Bb|Eb|Ab|Bb|Eb|Ab|Eb|Bb|Eb|Ab|Bb|Eb|Eb',
        lyr: [
          { t: '오 신실하신 주', b: 6 },
          { t: '내 아버지여', b: 6 },
          { t: '늘 함께 계시니', b: 6 },
          { t: '두렴 없네', b: 6 },
          { t: '그 사랑 변찮고', b: 6 },
          { t: '날 지키시며', b: 6 },
          { t: '어제나 오늘이', b: 6 },
          { t: '한결같네', b: 6 }
        ]
      },
      {
        name: '후렴',
        prog: 'Eb|Ab|Eb|Bb|Eb|Ab|Bb|Eb|Ab|Bb|Eb|Eb',
        lyr: [
          { t: '오 신실하신 주', b: 6 },
          { t: '오 신실하신 주', b: 6 },
          { t: '날마다 자비를 베푸시며', b: 6 },
          { t: '일용할 모든 것 내려주시니', b: 6 },
          { t: '오 신실하신 주', b: 6 },
          { t: '나의 구주', b: 6 }
        ]
      }
    ],
    tip: '후렴 자막이 준비되어 있습니다. 감동주의 편곡과 잘 어울리는 곡입니다.'
  },
  {
    id: 'in-thee',
    title: '주 안에 있는 나에게',
    sub: 'Singing I Go · 새찬송가 370장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'G',
    bpm: 88,
    meter: 4,
    sections: [
      {
        name: '1절',
        prog: 'G|C|G|D|G|C|D|G',
        lyr: [
          { t: '주 안에 있는 나에게', b: 8 },
          { t: '딴 근심 있으랴', b: 8 },
          { t: '십자가 밑에 나아가', b: 8 },
          { t: '내 짐을 풀었네', b: 8 }
        ]
      },
      {
        name: '후렴',
        prog: 'C|G|D|G|C|G|D|G',
        lyr: [
          { t: '주님을 찬송하면서', b: 8 },
          { t: '할렐루야 할렐루야', b: 8 },
          { t: '내 앞길 멀고 험해도', b: 8 },
          { t: '나 주님만 따라가리', b: 8 }
        ]
      }
    ],
    tip: '원곡은 6/8박자입니다. 연습용으로 4/4로 정리했으니 필요하면 BPM을 조절하세요.'
  },
  {
    id: 'i-am-thine',
    title: '주의 음성을 내가 들으니',
    sub: 'I Am Thine, O Lord · 새찬송가 540장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'G',
    bpm: 78,
    meter: 4,
    sections: [
      {
        name: '1절',
        prog: 'G|G|C|G|G|D|D|G|D|G',
        lyr: [
          { t: '주의 음성을 내가 들으니', b: 10 },
          { t: '사랑한단 말일세', b: 10 },
          { t: '믿는 맘으로 주께 가오니', b: 10 },
          { t: '나를 영접하소서', b: 10 }
        ]
      },
      {
        name: '후렴',
        prog: 'C|C|G|G|D|D|G|G|D|G',
        lyr: [
          { t: '내가 매일 십자가 앞에', b: 10 },
          { t: '더 가까이 가오니', b: 10 },
          { t: '구세주의 흘린 보배피로써', b: 10 },
          { t: '나를 정케 하소서 아멘', b: 10 }
        ]
      }
    ],
    tip: '후렴의 마지막 “아멘”은 다음 절로 넘어갈 때 길게 끌면 좋습니다.'
  },
  {
    id: 'nearer-my-god',
    title: '내 주를 가까이 하게 함은',
    sub: 'Nearer, My God, to Thee · 통일찬송가 364장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'G',
    bpm: 82,
    meter: 4,
    sections: [
      {
        name: '1절',
        prog: 'G|C|G|D|G|C|D|G|G|C|D|G',
        lyr: [
          { t: '내 주를 가까이 하게 함은', b: 12 },
          { t: '십자가 짐 같은 고생이나', b: 12 },
          { t: '내 일생 소원은 늘 찬송하면서', b: 12 },
          { t: '주께 더 나가기 원합니다', b: 12 }
        ]
      }
    ],
    tip: '원곡은 6/8박자입니다. 잔잔한 피아노 모드로 천천히 연습해 보세요.'
  },
  {
    id: 'jesus-precious',
    title: '주 예수보다 더 귀한 것은 없네',
    sub: '새찬송가 94장',
    artist: '전통 찬송가',
    tags: ['hymn', 'grace'],
    key: 'Db',
    bpm: 78,
    meter: 3,
    sections: [
      {
        name: '1절',
        prog: 'Db|Gb|Db|Ab|Db|Gb|Ab|Db',
        lyr: [
          { t: '주 예수보다 더 귀한 것은 없네', b: 6 },
          { t: '이 세상 부귀와 바꿀 수 없네', b: 6 },
          { t: '영 죽은 내 대신 돌아가신', b: 6 },
          { t: '그 놀라운 사랑 잊지 못해', b: 6 }
        ]
      },
      {
        name: '후렴',
        prog: 'Gb|Db|Ab|Db|Gb|Db|Ab|Db',
        lyr: [
          { t: '세상 즐거움 다 버리고', b: 6 },
          { t: '세상 자랑 다 버렸네', b: 6 },
          { t: '주 예수보다 더 귀한 것은 없네', b: 6 },
          { t: '예수밖에는 없네', b: 6 }
        ]
      }
    ],
    tip: '내림라장조(Db)는 조금 어둡고 따뜻한 색을 냅니다. 필요하면 키를 2~3반음 내려 부르세요.'
  },

  /* ─────────────── 경배와 찬양 ─────────────── */
  {
    id: 'grace-song',
    title: '은혜',
    sub: '손경민 · 신의악단 OST',
    artist: '손경민',
    tags: ['worship', 'god', 'epic'],
    key: 'Bb',
    bpm: 66,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'Bb|Eb|Bb|F' },
      { name: 'Verse', prog: 'Bb|Bb/D|Eb|F|Bb|Bb/D|Eb|F' },
      { name: 'Chorus', prog: 'Eb|F|Dm|Gm|Eb|F|Bb|Bb' },
      { name: 'Bridge', prog: 'Cm7|Gm|Eb|F' },
      { name: 'Final', prog: 'Eb|F|Bb|Bb' }
    ],
    tip: '가사는 저작권 보호를 위해 수록하지 않았습니다. 가사 칸에 붙여넣고 “자동 배치”를 누르면 노래방 자막이 됩니다.'
  },
  {
    id: 'mission',
    title: '사명',
    sub: '이권희 · 감동주의',
    artist: '이권희',
    tags: ['worship', 'epic'],
    key: 'D',
    bpm: 74,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'D|A/C#|Bm|G' },
      { name: 'Verse', prog: 'D|A/C#|Bm|G|D/F#|A|D|D' },
      { name: 'Chorus', prog: 'G|A|F#m|Bm|G|A|D|D' },
      { name: 'Bridge', prog: 'Em|A|F#m|Bm' },
      { name: 'Final', prog: 'G|A|D|D' }
    ],
    tip: '후렴 “사명”에서는 소름주의 모드로 드럼·베이스를 올리면 클라이맥스가 살아납니다.'
  },
  {
    id: 'until-he-comes',
    title: '주님 다시 오실 때까지',
    sub: '김명식',
    artist: '김명식',
    tags: ['worship'],
    key: 'G',
    bpm: 74,
    meter: 4,
    sections: [
      { name: 'Intro', prog: 'G|D/F#|Em|C' },
      { name: 'Verse', prog: 'G|D/F#|Em|C|G|D|G|G' },
      { name: 'Chorus', prog: 'C|D|Bm|Em|C|D|G|G' }
    ],
    tip: '잔잔한 피아노 모드로 시작해 마지막 후렴만 감동주의로 바꾸는 콘티를 추천합니다.'
  },
  {
    id: 'only-look',
    title: '주만 바라볼찌라',
    sub: '김명식 · 소름주의 단골',
    artist: '김명식',
    tags: ['worship', 'epic'],
    key: 'G',
    bpm: 78,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'G|D/F#|Em|C' },
      { name: 'Verse', prog: 'G|D/F#|Em|C|G/B|Am7|D|D' },
      { name: 'Chorus', prog: 'C|D|Bm7|Em|C|D|G|G' },
      { name: 'Bridge', prog: 'Am7|Bm7|C|D' },
      { name: 'Final', prog: 'C|D|G|G' }
    ],
    tip: '브릿지에서 소름주의 편곡으로 전환하면 빌드업이 확 살아납니다.'
  },
  {
    id: 'gaze',
    title: '시선',
    sub: '김명식',
    artist: '김명식',
    tags: ['worship', 'epic'],
    key: 'A',
    bpm: 72,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'A|E/G#|F#m7|D' },
      { name: 'Verse', prog: 'A|E/G#|F#m7|D|A|E|A|A' },
      { name: 'Chorus', prog: 'D|E|C#m7|F#m7|D|E|A|A' }
    ],
    tip: '후렴에서 스트링을 키우면 영화 같은 울림이 납니다.'
  },
  {
    id: 'flowers',
    title: '꽃들도',
    sub: '마커스워십',
    artist: '마커스워십',
    tags: ['worship', 'epic'],
    key: 'A',
    bpm: 74,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'A|E|F#m7|D' },
      { name: 'Verse', prog: 'A|E|F#m7|D|A|E|F#m7|D' },
      { name: 'Chorus', prog: 'D|E|C#m7|F#m7|D|E|A|A' }
    ],
    tip: '후렴 마지막 두 마디에서 드럼을 살짝 키우면 전환부가 자연스럽습니다.'
  },

  /* ─────────────── 은혜 · 고백 ─────────────── */
  {
    id: 'jacobs-blessing',
    title: '야곱의 축복',
    sub: '김민정',
    artist: '김민정',
    tags: ['grace'],
    key: 'G',
    bpm: 80,
    meter: 4,
    sections: [
      { name: 'Intro', prog: 'G|D|Em|C' },
      { name: 'Verse', prog: 'G|D|Em|C|G|D|G|G' },
      { name: 'Chorus', prog: 'C|D|Bm|Em|C|D|G|G' }
    ],
    tip: '축복 선포용으로는 잔잔한 피아노 모드, 축제 분위기는 소름주의 모드를 추천합니다.'
  },
  {
    id: 'born-to-be-loved',
    title: '당신은 사랑받기 위해 태어난 사람',
    sub: '이재학',
    artist: '이재학',
    tags: ['grace', 'epic'],
    key: 'C',
    bpm: 74,
    meter: 4,
    epic: true,
    sections: [
      { name: 'Intro', prog: 'C|G/B|Am|F' },
      { name: 'Verse', prog: 'C|G/B|Am|Am7/G|F|C/E|Dm7|G' },
      { name: 'Chorus', prog: 'F|G|Em|Am|F|G|C|C' }
    ],
    tip: '감동주의 모드에서 스트링이 피아노를 감싸는 편곡으로 들어 보세요.'
  },
  {
    id: 'your-grace',
    title: '주의 은혜라',
    sub: '조은아',
    artist: '조은아',
    tags: ['grace'],
    key: 'D',
    bpm: 72,
    meter: 4,
    sections: [
      { name: 'Intro', prog: 'D|A|Bm|G' },
      { name: 'Verse', prog: 'D|A/C#|Bm|G|D|A|D|D' },
      { name: 'Chorus', prog: 'G|A|F#m|Bm|G|A|D|D' }
    ],
    tip: '고백의 흐름이 길게 이어지는 곡이라 브릿지 없이 후렴을 반복하는 편이 편합니다.'
  },
  {
    id: 'want-and-pray',
    title: '원하고 바라고 기도합니다',
    sub: '히즈윌',
    artist: '히즈윌',
    tags: ['grace', 'worship'],
    key: 'D',
    bpm: 70,
    meter: 4,
    sections: [
      { name: 'Intro', prog: 'D|A|Bm|G' },
      { name: 'Verse', prog: 'D|A|Bm|G|D|A|D|D' },
      { name: 'Chorus', prog: 'G|A|F#m|Bm|G|A|D|D' }
    ],
    tip: '기도의 자리에서 천천히 반복하기 좋습니다. 마지막 구간 반복을 후렴으로 잡으세요.'
  },

  /* ─────────────── 신의악단 컬렉션 ─────────────── */
  {
    id: 'through-the-wilderness',
    title: '광야를 지나며',
    sub: '히즈윌 · 영화 〈신의악단〉',
    artist: '히즈윌',
    tags: ['worship', 'god', 'epic'],
    key: 'F',
    bpm: 68,
    meter: 4,
    epic: true,
    film: true,
    sections: [
      { name: 'Intro', prog: 'F|C|Dm|Bb' },
      { name: 'Verse', prog: 'F|C|Dm|Bb|F|C|Dm|Dm' },
      { name: 'Chorus', prog: 'Bb|C|Am|Dm|Bb|C|F|F' },
      { name: 'Bridge', prog: 'Gm|Bb|C|C' },
      { name: 'Final', prog: 'Bb|C|F|F' }
    ],
    tip: '영화의 고음 클라이맥스는 파이널 코러스입니다. 브릿지 뒤에서 소름주의로 전환해 보세요.'
  },
  {
    id: 'living-hope',
    title: '주 예수 나의 산 소망',
    sub: 'Living Hope · 필 위컴 · 신의악단 OST',
    artist: 'Phil Wickham',
    tags: ['worship', 'god', 'epic'],
    key: 'G',
    bpm: 76,
    meter: 4,
    epic: true,
    film: true,
    sections: [
      { name: 'Intro', prog: 'G|D|Em|C' },
      { name: 'Verse', prog: 'G|D/F#|Em|C|G|D|G|G' },
      { name: 'Chorus', prog: 'G|D|Em|C|G|D|C|C' },
      { name: 'Bridge', prog: 'C|D|Em|G|C|D|G|G' }
    ],
    tip: '브릿지 “할렐루야” 부분은 감동주의 편곡의 스트링이 가장 크게 열립니다.'
  },
  {
    id: 'way-maker',
    title: 'Way Maker (길을 만드시는 주)',
    sub: 'Sinach · 신의악단 OST',
    artist: 'Sinach',
    tags: ['worship', 'god', 'epic'],
    key: 'B',
    bpm: 68,
    meter: 4,
    epic: true,
    film: true,
    sections: [
      { name: 'Intro', prog: 'E|B|F#|G#m' },
      { name: 'Verse', prog: 'E|B|F#|G#m|E|B|F#|G#m' },
      { name: 'Chorus', prog: 'E|B|F#|G#m|E|B|F#|G#m' },
      { name: 'Bridge', prog: 'E|B|F#|G#m|E|B|F#|G#m' }
    ],
    tip: '원곡은 66~68 BPM의 느린 4/4입니다. 브릿지에서 반복 재생하며 빌드업을 연습하세요.'
  }
];

export const DEFAULT_MIX = { piano: 0.85, pad: 0.6, bass: 0.5, drums: 0.55, click: 0.5 };
