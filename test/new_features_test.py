"""새찬송가 645장 · 성경 탭 검증 (Playwright Chromium).

로컬 서버(예: python3 -m http.server 8123)를 띄운 뒤 실행한다.
    python3 test/new_features_test.py http://127.0.0.1:8123/ test/shots
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"
SHOT = sys.argv[2] if len(sys.argv) > 2 else "test/shots"


async def main():
    os.makedirs(SHOT, exist_ok=True)
    logs, errors = [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        page = await browser.new_page(viewport={"width": 1440, "height": 960})
        page.on("console", lambda m: logs.append((m.type, m.text)))
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(400)
        print("TITLE:", await page.title())

        # ── 1. 찬송가 탭 · 645장 로드 ──
        await page.click(".navbtn[data-view=hymnal]")
        await page.wait_for_selector("#hymnList .hymn-item", timeout=15000)
        await page.wait_for_timeout(300)
        print("HYMNS:", await page.text_content("#hymnCount"),
              "| items:", await page.eval_on_selector_all("#hymnList .hymn-item", "e=>e.length"))
        meta = await page.evaluate("""async () => {
          const r = await fetch('data/hymns-645.json'); const d = await r.json();
          const nums = new Set(d.hymns.map(h => h.n));
          const badKey = d.hymns.filter(h => !/^[A-G][#b]?m?$/.test(h.k));
          const badSec = d.hymns.filter(h => !h.sec && !h.ref);
          const emptyProg = d.hymns.filter(h => h.sec && h.sec.some(s => !s.prog || s.prog.split('|').length !== 8));
          return {count: d.hymns.length, missing: [...Array(645)].map((_,i)=>i+1).filter(n=>!nums.has(n)),
                  badKey: badKey.map(h=>[h.n,h.k]).slice(0,5), badSec: badSec.length,
                  emptyProg: emptyProg.length, refs: d.hymns.filter(h=>h.ref).map(h=>h.n)};
        }""")
        print("HYMN DATA:", json.dumps(meta, ensure_ascii=False))

        # 숫자 검색 → 장 즉시 찾기
        await page.fill("#hymnSearch", "438")
        await page.wait_for_timeout(250)
        rows = await page.eval_on_selector_all("#hymnList .hymn-item", "e=>e.map(x=>x.textContent.replace(/\\s+/g,' ').trim())")
        print("SEARCH 438:", rows)
        await page.fill("#hymnSearch", "은혜")
        await page.wait_for_timeout(250)
        print("SEARCH 은혜:", await page.eval_on_selector_all("#hymnList .hymn-item", "e=>e.length"))
        await page.click("#hymnClear")

        # 주제 칩
        await page.click("#hymnCats .chip:has-text('은혜·사랑')")
        await page.wait_for_timeout(200)
        print("CAT 은혜·사랑:", await page.text_content("#hymnCount"))
        await page.click("#hymnCats .chip:has-text('전체')")
        await page.wait_for_timeout(200)

        # ── 2. 305장 상세 → 반주 재생 ──
        await page.fill("#hymnSearch", "305")
        await page.wait_for_timeout(250)
        await page.click("#hymnList .hymn-item")
        await page.wait_for_timeout(300)
        detail = (await page.text_content("#hymnDetail")).replace("\n", " ")
        print("DETAIL 305:", " ".join(detail.split())[:220])
        print("DETAIL BARS:", await page.eval_on_selector_all("#hymnDetail .hd-bar", "e=>e.length"))
        await page.screenshot(path=f"{SHOT}/hymn-detail.png")

        # 가사 검색 바로가기 (저작권 때문에 전곡 가사 미탑재 → 네이버 검색으로 찾아 붙여넣기)
        lyr_link = await page.evaluate("""() => {
          const a = document.querySelector('#hymnDetail [data-hd="lyrics-search"]');
          if (!a) return null;
          return { text: a.textContent.trim(), href: a.href, target: a.target, rel: a.rel,
                   decoded: decodeURIComponent(a.getAttribute('href')),
                   nextToPaste: a.previousElementSibling?.textContent.trim() };
        }""")
        print("LYRIC SEARCH:", json.dumps(lyr_link, ensure_ascii=False))
        print("LYRIC SEARCH ok:", bool(lyr_link) and lyr_link["href"].startswith("https://search.naver.com/search.naver?query=")
              and "새찬송가 305장" in lyr_link["decoded"].replace("+", " ") and lyr_link["decoded"].rstrip().endswith("가사")
              and lyr_link["target"] == "_blank" and lyr_link["nextToPaste"] == "가사 붙여넣기")

        await page.click("#hymnDetail [data-hd=play]")
        await page.wait_for_timeout(1500)
        print("PLAY 305 → view:", await page.evaluate("document.body.dataset.view"),
              "| title:", await page.text_content("#songTitle"),
              "| sub:", await page.text_content("#songSub"),
              "| playing:", await page.evaluate("window.__ccmr.engine.playing"),
              "| meter:", await page.evaluate("window.__ccmr.engine.meter"))

        rms = await page.evaluate("""async () => {
          const {engine} = window.__ccmr;
          if (!engine.ctx) return {state: 'none'};
          const an = engine.ctx.createAnalyser(); an.fftSize = 2048;
          engine.master.connect(an);
          const buf = new Float32Array(an.fftSize);
          let max = 0;
          const t0 = performance.now();
          while (performance.now() - t0 < 2200) {
            an.getFloatTimeDomainData(buf);
            let s = 0; for (let i=0;i<buf.length;i++) s += buf[i]*buf[i];
            const r = Math.sqrt(s/buf.length); if (r > max) max = r;
            await new Promise(r2 => setTimeout(r2, 50));
          }
          return {state: engine.ctx.state, maxRms: +max.toFixed(4), beat: +engine.getBeat().toFixed(2)};
        }""")
        print("AUDIO:", json.dumps(rms))
        print("KARAOKE 305:", await page.text_content("#karaokeSong .kk-base"),
              "| section:", await page.text_content("#karaokeSong .kk-section"))
        await page.screenshot(path=f"{SHOT}/hymn-studio.png")

        # 가사가 있는 곡의 자막 길이 검증 (섹션 박자 합 == 가사 박자 합)
        lyric_check = await page.evaluate("""async () => {
          const mod = await import('./js/hymns.js');
          const out = [];
          for (const n of [94,305,338,370,393,438,540]) {
            const s = mod.hymnToSong(n);
            s.sections.forEach(sec => {
              const bars = sec.prog.split('|').filter(Boolean).length;
              const beats = bars * (s.meter||4);
              const lyr = (sec.lyr||[]).reduce((a,l)=>a+(l.b||0),0);
              out.push([n, sec.name, lyr, beats, lyr === beats]);
            });
          }
          return out;
        }""")
        print("LYRIC BEATS:", json.dumps(lyric_check, ensure_ascii=False))

        # 645장 재생 (생성 반주)
        await page.click(".navbtn[data-view=hymnal]")
        await page.wait_for_timeout(300)
        await page.fill("#hymnSearch", "645")
        await page.wait_for_timeout(250)
        await page.click("#hymnList .hymn-item .h-play")
        await page.wait_for_timeout(900)
        print("PLAY 645:", await page.text_content("#songTitle"),
              "| sub:", await page.text_content("#songSub"),
              "| playing:", await page.evaluate("window.__ccmr.engine.playing"))
        await page.click("#playBtn")
        await page.wait_for_timeout(200)

        # 목록 더 보기 · 상세 이전/다음 · 가사 붙여넣기
        await page.click(".navbtn[data-view=hymnal]")
        await page.click("#hymnClear")
        await page.wait_for_timeout(200)
        before = await page.eval_on_selector_all("#hymnList .hymn-item", "e=>e.length")
        await page.click("#hymnMore")
        await page.wait_for_timeout(300)
        after = await page.eval_on_selector_all("#hymnList .hymn-item", "e=>e.length")
        print("MORE:", before, "→", after, "|", await page.text_content("#hymnMore"))
        await page.fill("#hymnSearch", "393")
        await page.wait_for_timeout(250)
        await page.click("#hymnList .hymn-item")
        await page.wait_for_timeout(250)
        await page.click("#hymnDetail [data-hd=next]")
        await page.wait_for_timeout(300)
        print("DETAIL NEXT:", " ".join((await page.text_content("#hymnDetail")).split())[:40])
        await page.click("#hymnDetail [data-hd=prev]")
        await page.wait_for_timeout(300)
        await page.click("#hymnDetail [data-hd=lyrics]")
        await page.wait_for_timeout(600)
        print("LYRICS BTN → view:", await page.evaluate("document.body.dataset.view"),
              "| title:", await page.text_content("#songTitle"),
              "| tab:", await page.evaluate("document.querySelector('.tab.active')?.dataset.tab"),
              "| lyric:", (await page.input_value("#lyricInput")).split('\n')[0])

        # ── 3. 성경 ──
        await page.click(".navbtn[data-view=bible]")
        await page.wait_for_selector("#verseList .verse", timeout=30000)
        await page.wait_for_timeout(400)
        print("BIBLE books(구약):", await page.eval_on_selector_all("#bookList .book-item", "e=>e.length"),
              "| title:", await page.text_content("#bibleTitle"),
              "| verses:", await page.eval_on_selector_all("#verseList .verse", "e=>e.length"))
        bmeta = await page.evaluate("""async () => {
          const r = await fetch('data/bible-krv.json'); const d = await r.json();
          return {books: d.books.length, old: d.books.filter(b=>b.t==='old').length,
                  new: d.books.filter(b=>b.t==='new').length,
                  chapters: d.books.reduce((a,b)=>a+b.ch.length,0),
                  verses: d.books.reduce((a,b)=>a+b.ch.reduce((x,c)=>x+c.length,0),0),
                  meta: d.meta.license};
        }""")
        print("BIBLE DATA:", json.dumps(bmeta, ensure_ascii=False))

        await page.click(".bible-side-tabs button[data-btab=new]")
        await page.wait_for_timeout(200)
        print("BOOKS 신약:", await page.eval_on_selector_all("#bookList .book-item", "e=>e.length"))
        await page.click("#bookList .book-item:has-text('요한복음')")
        await page.wait_for_timeout(300)
        print("AFTER BOOK:", await page.text_content("#bibleTitle"), "| chips:", await page.eval_on_selector_all("#chapterChips .ch-chip", "e=>e.length"))
        await page.select_option("#bibleChapter", "2")
        await page.wait_for_timeout(300)
        print("CH 3:", await page.text_content("#bibleTitle"))
        await page.click("#bibleNextCh")
        await page.wait_for_timeout(300)
        print("NEXT CH:", await page.text_content("#bibleTitle"))
        await page.click("#biblePrevCh")
        await page.wait_for_timeout(300)

        # 글자 크기
        sizes = {}
        for fs in ["sm", "md", "lg", "xl"]:
            await page.click(f"#bibleMain .font-size button[data-fs={fs}]")
            sizes[fs] = await page.evaluate("getComputedStyle(document.querySelector('#verseList .verse')).fontSize")
        print("FONT SIZES:", json.dumps(sizes))
        await page.click("#bibleMain .font-size button[data-fs=lg]")
        print("FS stored:", await page.evaluate("localStorage.getItem('ccmr:bible:fs')"))

        # 절 선택 · 하이라이트 · 북마크
        await page.click("#verseList .verse[data-v='15'] .vnum")
        print("SELECTED:", await page.eval_on_selector_all("#verseList .verse.selected", "e=>e.length"))
        await page.click("#verseList .verse[data-v='15'] [data-act=hl]")
        await page.click("#verseList .verse[data-v='16'] [data-act=bm]")
        print("HL:", await page.eval_on_selector_all("#verseList .verse.hl", "e=>e.length"),
              "| BM:", await page.eval_on_selector_all("#verseList .verse.bm", "e=>e.length"),
              "| bmCount:", await page.text_content("#bmCount"))
        await page.click(".bible-side-tabs button[data-btab=bm]")
        await page.wait_for_timeout(250)
        print("BM LIST:", await page.eval_on_selector_all("#bookList .bm-item", "e=>e.map(x=>x.textContent.replace(/\\s+/g,' ').trim().slice(0,50))"))
        await page.click("#bookList .bm-item")
        await page.wait_for_timeout(500)
        print("BM JUMP:", await page.text_content("#bibleTitle"),
              "| selected:", await page.evaluate("document.querySelector('#verseList .verse.selected')?.dataset.v"))

        # 검색: 구절 지정 + 키워드
        await page.fill("#bibleSearch", "시편 23:1")
        await page.click("#bibleSearchGo")
        await page.wait_for_timeout(500)
        print("SEARCH 시편23:1:", await page.text_content("#bibleTitle"), "|",
              " ".join((await page.text_content("#verseList .verse[data-v='0'] .vtext")).split())[:60])
        await page.fill("#bibleSearch", "사랑")
        await page.click("#bibleSearchGo")
        await page.wait_for_timeout(1200)
        print("SEARCH 사랑:", await page.text_content("#bibleResults .results-head"),
              "| results:", await page.eval_on_selector_all("#bibleResults .result-item", "e=>e.length"))
        await page.screenshot(path=f"{SHOT}/bible-search.png")
        await page.click("#bibleResults .result-item")
        await page.wait_for_timeout(500)
        print("AFTER SEARCH CLICK:", await page.text_content("#bibleTitle"))

        # 오늘의 말씀 카드
        print("TODAY:", " ".join((await page.text_content("#todayVerse")).split())[:140])
        await page.click("#todayVerse [data-today-jump]")
        await page.wait_for_timeout(500)
        print("TODAY JUMP:", await page.text_content("#bibleTitle"))

        # 음성 낭독 UI (헤드리스에는 음성 엔진이 없으므로 상태만 확인) + 속도 조절
        tts = await page.evaluate("() => ({api: !!window.speechSynthesis, voices: window.speechSynthesis ? window.speechSynthesis.getVoices().length : 0})")
        print("RATE default:", await page.text_content("#bibleRateVal"),
              "| stored:", await page.evaluate("localStorage.getItem('ccmr:bible:rate')"),
              "| down disabled:", await page.is_disabled("#bibleRateDown"),
              "| up disabled:", await page.is_disabled("#bibleRateUp"))

        # 가짜 음성 엔진으로 rate 전달 · 재생 중 속도 변경을 실제로 확인한다
        await page.evaluate("""() => {
          window.__spoken = [];
          const s = window.speechSynthesis;
          s.speak = (u) => { window.__spoken.push({text: u.text, rate: u.rate}); window.__lastUtt = u; };
          s.cancel = () => { window.__cancels = (window.__cancels || 0) + 1; };
          s.pause = () => { window.__paused = true; };
          s.resume = () => { window.__paused = false; };
        }""")
        await page.click("#verseList .verse[data-v='0'] .vnum")
        await page.click("#bibleTtsBtn")
        await page.wait_for_timeout(300)
        print("TTS api:", json.dumps(tts),
              "| button:", (await page.text_content("#bibleTtsBtn")).strip(),
              "| speaking marked:", await page.eval_on_selector_all("#verseList .verse.speaking", "e=>e.length"),
              "| speak:", json.dumps(await page.evaluate("window.__spoken"), ensure_ascii=False))
        await page.evaluate("window.__lastUtt.onend()")
        await page.wait_for_timeout(200)
        print("TTS next verse:", json.dumps(await page.evaluate("window.__spoken.slice(-1)[0]"), ensure_ascii=False))

        # 재생 중 + → 읽던 절부터 새 속도
        await page.click("#bibleRateUp")
        await page.wait_for_timeout(250)
        print("RATE + (playing):", await page.text_content("#bibleRateVal"),
              "| stored:", await page.evaluate("localStorage.getItem('ccmr:bible:rate')"),
              "| again:", json.dumps(await page.evaluate("window.__spoken.slice(-1)[0]"), ensure_ascii=False))

        # 일시정지 중 − → 이어 읽을 때 새 속도로 같은 절부터
        await page.click("#bibleTtsBtn")
        await page.wait_for_timeout(150)
        await page.click("#bibleRateDown")
        await page.wait_for_timeout(150)
        print("RATE - (paused):", await page.text_content("#bibleRateVal"),
              "| label:", (await page.text_content("#bibleTtsBtn")).strip())
        await page.click("#bibleTtsBtn")
        await page.wait_for_timeout(250)
        print("RATE resume:", json.dumps(await page.evaluate("window.__spoken.slice(-1)[0]"), ensure_ascii=False),
              "| button:", (await page.text_content("#bibleTtsBtn")).strip())

        # 한계값에서 버튼이 잠긴다
        for _ in range(8):
            if await page.is_disabled("#bibleRateUp"): break
            await page.click("#bibleRateUp")
            await page.wait_for_timeout(100)
        print("RATE max:", await page.text_content("#bibleRateVal"), "| up disabled:", await page.is_disabled("#bibleRateUp"))
        for _ in range(8):
            if await page.is_disabled("#bibleRateDown"): break
            await page.click("#bibleRateDown")
            await page.wait_for_timeout(100)
        print("RATE min:", await page.text_content("#bibleRateVal"), "| down disabled:", await page.is_disabled("#bibleRateDown"))

        await page.click("#bibleStopBtn")
        await page.wait_for_timeout(300)
        print("TTS stopped:", (await page.text_content("#bibleTtsBtn")).strip(),
              "| speaking marked:", await page.eval_on_selector_all("#verseList .verse.speaking", "e=>e.length"))
        await page.screenshot(path=f"{SHOT}/bible-reader.png")

        # ── 4. 기존 연주 화면 회귀 ──
        await page.click(".navbtn[data-view=studio]")
        await page.wait_for_timeout(300)
        print("STUDIO BACK:", await page.text_content("#songTitle"),
              "| songs:", await page.eval_on_selector_all("#songList .song-item", "e=>e.length"))
        await page.fill("#searchInput", "305")
        await page.wait_for_timeout(250)
        print("STUDIO NUM SEARCH:", await page.eval_on_selector_all("#songList .hymn-jump", "e=>e.map(x=>x.textContent.replace(/\\s+/g,' ').trim())"))
        await page.click("#songList .hymn-jump")
        await page.wait_for_timeout(800)
        print("NUM JUMP:", await page.evaluate("document.body.dataset.view"),
              "| detail:", " ".join((await page.text_content("#hymnDetail")).split())[:50],
              "| play btn:", await page.text_content("#hymnDetail [data-hd=play]"))

        # ── 5. 새로고침 후 저장 유지 ──
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(500)
        await page.click(".navbtn[data-view=bible]")
        await page.wait_for_selector("#verseList .verse", timeout=30000)
        await page.wait_for_timeout(400)
        await page.fill("#bibleSearch", "요한복음 3:16")
        await page.click("#bibleSearchGo")
        await page.wait_for_timeout(500)
        print("PERSIST fs:", await page.get_attribute("#bibleMain", "data-fs"),
              "| bm:", await page.text_content("#bmCount"),
              "| hl on 요한복음 3:16:", await page.eval_on_selector_all("#verseList .verse.hl", "e=>e.length"),
              "| rate:", await page.text_content("#bibleRateVal"),
              "| rate stored:", await page.evaluate("localStorage.getItem('ccmr:bible:rate')"),
              "| title:", await page.text_content("#bibleTitle"))

        # ── 6. 모바일 390 ──
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(500)
        async def overflow():
            return await page.evaluate("""() => {
              const de = document.documentElement, worst = [];
              document.querySelectorAll('body *').forEach(el => {
                const r = el.getBoundingClientRect();
                if (r.width > 0 && r.right > de.clientWidth + 2) {
                  let p = el.parentElement, scroll = false;
                  while (p && p !== document.body) {
                    const s = getComputedStyle(p);
                    if (/(auto|scroll)/.test(s.overflowX)) { scroll = true; break; }
                    p = p.parentElement;
                  }
                  if (!scroll) worst.push([el.id || el.className || el.tagName, Math.round(r.right)]);
                }
              });
              return {scrollW: de.scrollWidth, clientW: de.clientWidth, worst: worst.slice(0, 6)};
            }""")
        print("MOBILE bible:", json.dumps(await overflow(), ensure_ascii=False))
        print("MOBILE rate:", json.dumps(await page.evaluate("""() => {
          const box = document.querySelector('.tts-rate');
          const r = box.getBoundingClientRect();
          const de = document.documentElement;
          return {text: document.querySelector('#bibleRateVal').textContent, left: Math.round(r.left),
                  right: Math.round(r.right), clientW: de.clientWidth, scrollW: de.scrollWidth,
                  fits: r.width > 0 && r.left >= -1 && r.right <= de.clientWidth + 1};
        }"""), ensure_ascii=False))
        await page.screenshot(path=f"{SHOT}/mobile-bible.png", full_page=False)
        await page.click(".navbtn[data-view=hymnal]")
        await page.wait_for_timeout(500)
        print("MOBILE hymnal:", json.dumps(await overflow(), ensure_ascii=False))
        await page.screenshot(path=f"{SHOT}/mobile-hymnal.png", full_page=False)
        await page.click(".navbtn[data-view=studio]")
        await page.wait_for_timeout(400)
        print("MOBILE studio:", json.dumps(await overflow(), ensure_ascii=False))
        await page.screenshot(path=f"{SHOT}/mobile-studio.png", full_page=False)

        errs = [e for e in logs if e[0] == "error"]
        print("CONSOLE_ERRORS:", json.dumps(errs, ensure_ascii=False))
        print("PAGE_ERRORS:", json.dumps(errors, ensure_ascii=False))
        await browser.close()

asyncio.run(main())
