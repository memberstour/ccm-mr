#!/usr/bin/env python3
"""새찬송가 645장 데이터 생성.

입력 (tools/sources/)
  - hymns_raw.json : 장번호 · 제목 · 분류 · 조 · 박자 (ccm4u.tistory.com 공개 정리표)
  - hanoon.json    : 장번호 · 제목 (hymn.hanoon.app 목록) — 제목 교차 검증용

출력
  - data/hymns-645.json

가사는 저작권 문제로 싣지 않는다. 앱에 이미 퍼블릭 도메인으로 수록된 7곡만
`ref`(js/data.js 의 곡 id)로 연결해 두고, 실행 시점에 그 곡의 가사를 그대로 쓴다.
반주는 조·박자에 맞춘 기본 코드 진행을 만들어 넣는다(실제 악보 화성과는 다를 수 있음).
"""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'sources')

# 이미 가사(퍼블릭 도메인)가 들어 있는 곡 — 장번호 → js/data.js 곡 id
LYRIC_REFS = {
    94: 'jesus-precious',
    305: 'amazing-grace',
    338: 'nearer-my-god',
    370: 'in-thee',
    393: 'great-is-thy-faithfulness',
    438: 'oh-my-soul',
    540: 'i-am-thine',
}

MAJOR = {
    'C': ['C', 'Dm', 'Em', 'F', 'G', 'Am'],
    'Db': ['Db', 'Ebm', 'Fm', 'Gb', 'Ab', 'Bbm'],
    'D': ['D', 'Em', 'F#m', 'G', 'A', 'Bm'],
    'Eb': ['Eb', 'Fm', 'Gm', 'Ab', 'Bb', 'Cm'],
    'E': ['E', 'F#m', 'G#m', 'A', 'B', 'C#m'],
    'F': ['F', 'Gm', 'Am', 'Bb', 'C', 'Dm'],
    'F#': ['F#', 'G#m', 'A#m', 'B', 'C#', 'D#m'],
    'Gb': ['Gb', 'Abm', 'Bbm', 'Cb', 'Db', 'Ebm'],
    'G': ['G', 'Am', 'Bm', 'C', 'D', 'Em'],
    'Ab': ['Ab', 'Bbm', 'Cm', 'Db', 'Eb', 'Fm'],
    'A': ['A', 'Bm', 'C#m', 'D', 'E', 'F#m'],
    'Bb': ['Bb', 'Cm', 'Dm', 'Eb', 'F', 'Gm'],
    'B': ['B', 'C#m', 'D#m', 'E', 'F#', 'G#m'],
}

# 단조: i, III, iv, v, V, VI, VII
MINOR = {
    'Am': ['Am', 'C', 'Dm', 'Em', 'E', 'F', 'G'],
    'Bbm': ['Bbm', 'Db', 'Ebm', 'Fm', 'F', 'Gb', 'Ab'],
    'Bm': ['Bm', 'D', 'Em', 'F#m', 'F#', 'G', 'A'],
    'Cm': ['Cm', 'Eb', 'Fm', 'Gm', 'G', 'Ab', 'Bb'],
    'C#m': ['C#m', 'E', 'F#m', 'G#m', 'G#', 'A', 'B'],
    'Dm': ['Dm', 'F', 'Gm', 'Am', 'A', 'Bb', 'C'],
    'Ebm': ['Ebm', 'Gb', 'Abm', 'Bbm', 'Bb', 'Cb', 'Db'],
    'Em': ['Em', 'G', 'Am', 'Bm', 'B', 'C', 'D'],
    'Fm': ['Fm', 'Ab', 'Bbm', 'Cm', 'C', 'Db', 'Eb'],
    'F#m': ['F#m', 'A', 'Bm', 'C#m', 'C#', 'D', 'E'],
    'Gm': ['Gm', 'Bb', 'Cm', 'Dm', 'D', 'Eb', 'F'],
    'G#m': ['G#m', 'B', 'C#m', 'D#m', 'D#', 'E', 'F#'],
    'Abm': ['Abm', 'Cb', 'Dbm', 'Ebm', 'Eb', 'Fb', 'Gb'],
}

BPM_BY_METER = {
    '4/4': 76, '4/2': 58, '2/2': 84, '2/4': 92,
    '3/4': 92, '3/2': 66, '3/8': 120,
    '6/8': 100, '6/4': 88, '9/8': 108, '9/4': 72, '5/4': 84, '12/8': 100,
}

# 마디별 화성 (I, IV, V …) — 1절 / 후렴
PROG_MAJOR = {
    'verse': [1, 4, 1, 5, 1, 4, 5, 1],
    'chorus': [4, 1, 5, 6, 4, 1, 5, 1],
}
PROG_MAJOR_3 = {
    'verse': [1, 4, 5, 1, 1, 4, 5, 1],
    'chorus': [4, 1, 5, 6, 4, 1, 5, 1],
}
PROG_MINOR = {
    'verse': [1, 3, 1, 5, 1, 3, 5, 1],      # i, iv, i, V …
    'chorus': [6, 2, 7, 1, 6, 2, 5, 1],     # VI, III, VII, i …
}


def chords_for(key, meter, part):
    """조와 구간에 맞는 8마디 코드 진행 문자열."""
    m = re.match(r'^([A-G][#b]?)(m?)$', key)
    root, minor = (m.group(1), m.group(2) == 'm') if m else ('C', False)
    if minor:
        names = MINOR.get(root + 'm') or MINOR['Am']
        # i=0, III=1, iv=2, v=3, V=4, VI=5, VII=6
        degs = PROG_MINOR[part]
        return '|'.join(names[d - 1] for d in degs)
    names = MAJOR.get(root) or MAJOR['C']
    # I=0, ii=1, iii=2, IV=3, V=4, vi=5
    pattern = PROG_MAJOR_3 if meter.startswith('3') else PROG_MAJOR
    degs = pattern[part]
    return '|'.join(names[d - 1] for d in degs)


def norm(s):
    return re.sub(r'[\s·,.\'"()\[\]~\-]', '', s)


def main():
    raw = json.load(open(os.path.join(SRC, 'hymns_raw.json'), encoding='utf-8'))
    titles = json.load(open(os.path.join(SRC, 'hanoon.json'), encoding='utf-8'))

    hymns = []
    problems = []
    for row in sorted(raw, key=lambda r: r['n']):
        n = row['n']
        title = (titles.get(str(n)) or row['title']).strip()
        if norm(title) != norm(row['title']):
            problems.append((n, row['title'], title))
        key = row['key'].strip()
        meter = row['meter'].strip().replace(' ', '')
        cat = (row['cat'] or '찬송가').replace(')', '').replace('(', '·').strip()
        if meter not in BPM_BY_METER:
            problems.append((n, 'meter?', meter))
        item = {
            'n': n,
            't': title,
            'k': key,
            'm': meter,
            'cat': cat,
            'bpm': BPM_BY_METER.get(meter, 76),
        }
        if n in LYRIC_REFS:
            item['ref'] = LYRIC_REFS[n]
        else:
            item['sec'] = [
                {'name': '1절 반주', 'prog': chords_for(key, meter, 'verse')},
                {'name': '후렴 반주', 'prog': chords_for(key, meter, 'chorus')},
            ]
        hymns.append(item)

    missing = [i for i in range(1, 646) if i not in {h['n'] for h in hymns}]
    if missing:
        raise SystemExit('누락된 장: %s' % missing)

    meta = {
        'title': '새찬송가 645장',
        'edition': '새찬송가 (2006, 대한예수교장로회 총회)',
        'count': len(hymns),
        'notice': '장 번호·제목·조·박자는 공개 정리표와 공개 목록을 대조해 정리했습니다. '
                  '가사는 저작권 보호를 위해 수록하지 않았으며, 가사 칸에 붙여넣어 자막을 만들 수 있습니다. '
                  '반주는 조·박자에 맞춘 기본 코드 진행으로 실제 악보의 화성과 다를 수 있습니다.',
        'sources': [
            'https://ccm4u.tistory.com/entry/새찬송가-TXT-가사파일-645개-압축파일 (조·박자·분류)',
            'https://hymn.hanoon.app/ko/hymn/new/ (제목 대조)',
        ],
    }
    out_path = os.path.join(ROOT, 'data', 'hymns-645.json')
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump({'meta': meta, 'hymns': hymns}, f, ensure_ascii=False, separators=(',', ':'))
    print('wrote', out_path, os.path.getsize(out_path), 'bytes,', len(hymns), 'hymns')
    print('title diffs:', problems)


if __name__ == '__main__':
    main()
