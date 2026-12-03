#!/usr/bin/env python3
"""성경전서 개역한글판(KRV, 1961) 66권 데이터 생성.

입력 (tools/sources/ko_krv.json)
  - https://raw.githubusercontent.com/thiagobodruk/bible/master/json/ko_krv.json
    (English name "Korean Revised", JSON 구조·도구는 MIT, 본문은 각 소유자에게 있음)

출력
  - data/bible-krv.json  (앱이 📖 성경 탭을 처음 열 때 fetch)

개역한글판의 저작재산권은 2011-12-31 만료(대한성서공회 공지). 인격저작권(성명표시권·
동일성유지권)을 존중해 본문은 고치지 않고 그대로 옮기며, 대한성서공회를 출처로 밝힌다.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'sources', 'ko_krv.json')
SRC_URL = 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/ko_krv.json'
OUT = os.path.join(ROOT, 'data', 'bible-krv.json')

OLD = 39  # 구약 권수

def main():
    if not os.path.exists(SRC):
        import urllib.request
        os.makedirs(os.path.dirname(SRC), exist_ok=True)
        urllib.request.urlretrieve(SRC_URL, SRC)
        print('downloaded', SRC_URL)
    books = json.load(open(SRC, encoding='utf-8'))
    assert len(books) == 66, len(books)
    out = []
    for i, b in enumerate(books):
        chapters = [[v.strip() for v in ch if v and v.strip()] for ch in b['chapters']]
        out.append({
            'name': b['name'],
            'abbr': b['abbrev'],
            't': 'old' if i < OLD else 'new',
            'ch': chapters,
        })
    meta = {
        'version': '성경전서 개역한글판 (KRV, 1961)',
        'copyright': '대한성서공회',
        'license': '퍼블릭 도메인 — 저작재산권 보호기간 2011-12-31 만료 (성명표시권·동일성유지권 준수)',
        'source': 'https://github.com/thiagobodruk/bible (json/ko_krv.json)',
        'books': len(out),
        'chapters': sum(len(b['ch']) for b in out),
        'verses': sum(len(c) for b in out for c in b['ch']),
        'notice': '본문은 개역한글판을 그대로 옮겼습니다. 저작재산권은 만료되었으나 대한성서공회의 '
                  '성명표시권·동일성유지권을 존중합니다.',
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'meta': meta, 'books': out}, f, ensure_ascii=False, separators=(',', ':'))
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')
    print(meta)


if __name__ == '__main__':
    main()
