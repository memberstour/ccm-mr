"""악보 기능 검증 — 코드 리드시트 · 이조 · 오선보(SVG) · 재생 마디 하이라이트 · 내 악보 업로드/보관.

    python3 test/score_test.py http://127.0.0.1:8123/ test/shots
"""
import asyncio
import json
import os
import sys
import urllib.parse

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"
SHOT = sys.argv[2] if len(sys.argv) > 2 else "test/shots"
BASE = os.path.dirname(os.path.abspath(__file__))

CHECKS = []


def check(name, cond, detail=""):
    CHECKS.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + ((" | " + str(detail)) if detail else ""))


def make_png(path):
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (600, 800), "white")
    d = ImageDraw.Draw(img)
    d.text((40, 30), "TEST SHEET MUSIC", fill="black")
    for i in range(5):
        d.line((60, 120 + i * 20, 540, 120 + i * 20), fill="black", width=2)
    for i in range(6):
        y = 132 - (i % 5) * 5
        d.ellipse((90 + i * 68, y, 110 + i * 68, y + 14), fill="black")
    img.save(path)


def make_pdf(path):
    content = b"BT /F1 18 Tf 30 350 Td (Sheet Music Test PDF) Tj ET"
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += str(i).encode() + b" 0 obj\n" + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 " + str(len(objs) + 1).encode() + b"\n0000000000 65535 f \n"
    for off in offsets:
        out += ("%010d 00000 n \n" % off).encode()
    out += b"trailer\n<< /Size " + str(len(objs) + 1).encode() + b" /Root 1 0 R >>\nstartxref\n" + str(xref).encode() + b"\n%%EOF\n"
    with open(path, "wb") as f:
        f.write(bytes(out))


def overflow_js():
    return """() => {
      const de = document.documentElement;
      const worst = [];
      document.querySelectorAll('body *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > de.clientWidth + 2 || r.left < -2)) {
          const cs = getComputedStyle(el);
          if (cs.position === 'fixed') return;
          let p = el.parentElement, scroll = false;
          while (p && p !== document.body) {
            const s = getComputedStyle(p);
            if (/(auto|scroll)/.test(s.overflowX)) { scroll = true; break; }
            p = p.parentElement;
          }
          if (!scroll) worst.push({tag: el.tagName, cls: (el.className && el.className.baseVal != null ? el.className.baseVal : el.className) || '', right: Math.round(r.right), left: Math.round(r.left)});
        }
      });
      return {scrollW: de.scrollWidth, clientW: de.clientWidth, worst: worst.slice(0, 5)};
    }"""


async def main():
    os.makedirs(SHOT, exist_ok=True)
    png = os.path.join(BASE, "sample-score.png")
    pdf = os.path.join(BASE, "sample-score.pdf")
    if not os.path.exists(png):
        make_png(png)
    if not os.path.exists(pdf):
        make_pdf(pdf)

    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        page = await browser.new_page(viewport={"width": 1440, "height": 960})
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" and "403" not in m.text else None)
        page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(700)

        # ── 1. 연주 화면 · 가사/악보 전환 ─────────────────────────
        check("가사·악보 탭", await page.eval_on_selector_all(".stage-tab", "e=>e.map(x=>x.textContent)") == ["🎤 가사", "🎼 악보"])
        await page.click(".stage-tab[data-sview=score]")
        await page.wait_for_timeout(400)
        check("악보 패널 표시", not await page.is_hidden("#scorePanel"))
        check("가사 자막 숨김", await page.is_hidden("#karaokeSong"))

        # 기본 곡(나 같은 죄인 살리신 · 305) — 전주 4마디 + 1절 16마디
        bars = await page.eval_on_selector_all("#scorePanel .ls-bar", "e=>e.length")
        first = await page.eval_on_selector_all("#scorePanel .ls-bar .ls-chords", "e=>e.slice(0,4).map(x=>x.textContent)")
        check("코드 악보 렌더", bars == 20 and first == ["G", "G", "C", "G"], f"{bars}마디 {first}")
        check("오선보 전환 탭", await page.eval_on_selector_all("#scorePanel [data-sst]", "e=>e.length") == 2)
        await page.screenshot(path=f"{SHOT}/score-code.png", full_page=True)

        # ── 2. 이조 시 코드가 함께 바뀐다 ────────────────────────
        await page.click('#scorePanel [data-skey="1"]')
        await page.wait_for_timeout(250)
        up = await page.eval_on_selector_all("#scorePanel .ls-bar .ls-chords", "e=>e.slice(0,4).map(x=>x.textContent)")
        key = await page.text_content("#scorePanel .sk-val")
        check("이조 +1 코드", up == ["Ab", "Ab", "Db", "Ab"] and key == "Ab", f"{key} {up}")
        await page.click('#scorePanel [data-skey="0"]')
        await page.wait_for_timeout(200)
        back = await page.eval_on_selector_all("#scorePanel .ls-bar .ls-chords", "e=>e.slice(0,3).map(x=>x.textContent)")
        check("원키 복귀", back == ["G", "G", "C"], back)

        # ── 3. 오선보 SVG (305장) ───────────────────────────────
        await page.click("#scorePanel [data-sst=staff]")
        await page.wait_for_timeout(500)
        staff = await page.evaluate("""() => {
          const svg = document.querySelector('#scorePanel .staff-svg');
          if (!svg) return null;
          return {
            notes: svg.querySelectorAll('.note-head').length,
            stems: svg.querySelectorAll('.note-stem').length,
            clefs: svg.querySelectorAll('.clef-path').length,
            lines: svg.querySelectorAll('.staff-line').length,
            barlines: svg.querySelectorAll('.staff-bar').length,
            sharps: [...svg.querySelectorAll('.staff-acc')].filter(t=>t.textContent==='♯').length,
            times: [...svg.querySelectorAll('.staff-time')].map(t=>t.textContent),
            chords: [...svg.querySelectorAll('.staff-chord')].slice(0,3).map(t=>t.textContent),
            lyrics: [...svg.querySelectorAll('.staff-lyric')].slice(0,4).map(t=>t.textContent),
            viewBox: svg.getAttribute('viewBox'),
            width: svg.getBoundingClientRect().width
          };
        }""")
        check("오선보 SVG", staff and staff["notes"] == 36 and staff["clefs"] == 5 and staff["lines"] == 25, staff and {k: staff[k] for k in ("notes", "clefs", "lines")})
        check("오선보 조표 G(♯1)", staff and staff["sharps"] == 5 and staff["times"][:2] == ["3", "4"], staff and (staff["sharps"], staff["times"][:2]))
        check("오선보 코드·가사", staff and staff["chords"][:3] == ["G", "G", "C"] and "나" in staff["lyrics"], staff and (staff["chords"], staff["lyrics"]))
        await page.screenshot(path=f"{SHOT}/score-staff-305.png", full_page=True)

        # 이조하면 음높이·조표도 함께
        await page.click('#scorePanel [data-skey="1"]')
        await page.wait_for_timeout(400)
        staff_ab = await page.evaluate("""() => {
          const svg = document.querySelector('#scorePanel .staff-svg');
          return {
            flats: [...svg.querySelectorAll('.staff-acc')].filter(t=>t.textContent==='♭').length,
            notes: svg.querySelectorAll('.note-head').length
          };
        }""")
        check("오선보 이조 조표(Ab ♭4)", staff_ab["flats"] == 20 and staff_ab["notes"] == 36, staff_ab)
        await page.click('#scorePanel [data-skey="0"]')
        await page.wait_for_timeout(200)

        # ── 4. 재생 중 마디 하이라이트 ──────────────────────────
        await page.click("#scorePanel [data-sst=code]")
        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        await page.wait_for_timeout(2200)
        hl1 = await page.evaluate("""() => {
          const el = document.querySelector('#scorePanel .ls-bar.playing');
          return el ? Number(el.dataset.bar) : null;
        }""")
        await page.wait_for_timeout(1600)
        hl2 = await page.evaluate("""() => {
          const el = document.querySelector('#scorePanel .ls-bar.playing');
          return el ? Number(el.dataset.bar) : null;
        }""")
        await page.click("#playBtn")
        await page.wait_for_timeout(200)
        check("재생 마디 하이라이트", hl1 is not None and hl2 is not None and hl2 > hl1, f"{hl1} → {hl2}")

        # 마디를 누르면 그 지점부터 재생
        await page.click("#playBtn")
        await page.wait_for_timeout(100)
        await page.click("#playBtn")
        await page.wait_for_timeout(200)
        await page.click("#scorePanel .ls-bar:nth-child(8)")
        await page.wait_for_timeout(400)
        seek = await page.evaluate("""() => {
          const el = document.querySelector('#scorePanel .ls-bar.playing');
          return {bar: el ? Number(el.dataset.bar) : null, beat: window.__ccmr.engine.pausedBeat};
        }""")
        check("마디 클릭 이동", seek["bar"] is not None and seek["bar"] == 11 and seek["beat"] == 33, seek)

        # 오선보에서도 지금 마디가 표시된다 (전주·간주를 끄면 마디가 1:1로 맞는다)
        await page.uncheck("#gapChk")
        await page.wait_for_timeout(500)
        await page.click("#scorePanel [data-sst=staff]")
        await page.wait_for_timeout(400)
        await page.click("#playBtn")
        await page.wait_for_timeout(1800)
        sh1 = await page.evaluate("()=>[...document.querySelectorAll('#scorePanel .bar-hl.playing')].map(r=>Number(r.dataset.bar))")
        await page.wait_for_timeout(2400)
        sh2 = await page.evaluate("()=>[...document.querySelectorAll('#scorePanel .bar-hl.playing')].map(r=>Number(r.dataset.bar))")
        await page.click("#playBtn")
        await page.wait_for_timeout(200)
        check("오선보 마디 하이라이트", len(sh1) == 1 and len(sh2) == 1 and sh2[0] == sh1[0] + 1, f"{sh1} → {sh2}")
        await page.click("#gapChk")
        await page.wait_for_timeout(400)
        await page.click("#scorePanel [data-sst=code]")
        await page.wait_for_timeout(300)

        # ── 5. CCM 곡 — 오선보 없이 코드 + 업로드/검색 ──────────
        await page.click("#songList .song-item:has-text('은혜')")
        await page.wait_for_timeout(400)
        info = await page.evaluate("""() => {
          const p = document.querySelector('#scorePanel');
          const a = p.querySelector('[data-ssrch]');
          return {
            bars: p.querySelectorAll('.ls-bar').length,
            subtabs: p.querySelectorAll('[data-sst]').length,
            staff: p.querySelectorAll('.staff-svg').length,
            note: p.querySelector('.score-note').textContent,
            href: a.href,
            file: !!p.querySelector('input[data-sfile]'),
            fileAccept: p.querySelector('input[data-sfile]').accept
          };
        }""")
        check("CCM 코드 악보(오선보 없음)", info["bars"] >= 24 and info["subtabs"] == 0 and info["staff"] == 0, info["bars"])
        check("저작권 안내 문구", "저작권" in info["note"])
        check("악보 검색 링크", info["href"].startswith("https://search.naver.com/search.naver?query=")
              and "은혜 악보" in urllib.parse.unquote_plus(info["href"]), info["href"][:90])
        check("내 악보 올리기 입력", info["file"] and "image" in info["fileAccept"] and "pdf" in info["fileAccept"], info["fileAccept"])

        # ── 6. 내 악보 업로드 → 새로고침 후 유지 → 삭제 ─────────
        await page.set_input_files("#scorePanel input[data-sfile]", png)
        await page.wait_for_timeout(900)
        up1 = await page.evaluate("""() => {
          const img = document.querySelector('#scorePanel .my-score img');
          return {has: !!img, src: img ? img.src.slice(0, 5) : '', w: img ? img.getBoundingClientRect().width : 0,
                  del: !document.querySelector('#scorePanel [data-sdel]').hidden};
        }""")
        check("악보 업로드 표시", up1["has"] and up1["src"] == "blob:" and up1["w"] > 100, up1)
        check("삭제 버튼 노출", up1["del"])
        await page.screenshot(path=f"{SHOT}/score-upload.png", full_page=True)

        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(700)
        await page.click(".stage-tab[data-sview=score]")
        await page.click("#songList .song-item:has-text('은혜')")
        await page.wait_for_timeout(900)
        persisted = await page.evaluate("""() => {
          const img = document.querySelector('#scorePanel .my-score img');
          return !!img;
        }""")
        check("새로고침 후 유지", persisted)

        # PDF
        await page.set_input_files("#scorePanel input[data-sfile]", pdf)
        await page.wait_for_timeout(900)
        pdff = await page.evaluate("""() => {
          const f = document.querySelector('#scorePanel .my-score iframe');
          return {has: !!f, src: f ? f.src.slice(0, 5) : ''};
        }""")
        check("PDF 악보 표시", pdff["has"] and pdff["src"] == "blob:", pdff)
        await page.wait_for_timeout(400)
        await page.click("#scorePanel [data-sdel]")
        await page.wait_for_timeout(700)
        gone = await page.evaluate("() => document.querySelectorAll('#scorePanel .my-score img, #scorePanel .my-score iframe').length")
        check("삭제 동작", gone == 0, gone)

        # ── 7. 찬송가 상세 — 가사/악보 탭 + 악보 ────────────────
        await page.click(".navbtn[data-view=hymnal]")
        await page.wait_for_selector("#hymnList .hymn-item", timeout=15000)
        await page.fill("#hymnSearch", "305")
        await page.wait_for_timeout(300)
        await page.click("#hymnList .hymn-item")
        await page.wait_for_timeout(500)
        hd = await page.evaluate("""() => {
          const d = document.querySelector('#hymnDetail');
          return {
            bars: d.querySelectorAll('.hd-bar').length,
            tabs: [...d.querySelectorAll('.hd-tab')].map(x=>x.textContent),
            scoreTab: !d.querySelector('[data-hpanel=score]').hidden,
            lyricTab: d.querySelector('[data-hpanel=lyric]').hidden,
            subtabs: d.querySelectorAll('[data-hscore] [data-sst]').length,
            key: d.querySelector('[data-hscore] .sk-val').textContent,
            upload: !!d.querySelector('[data-hscore] input[data-sfile]'),
            search: !!d.querySelector('[data-hscore] [data-ssrch]')
          };
        }""")
        check("찬송가 악보 탭", hd["bars"] == 16 and hd["tabs"] == ["🎼 악보", "🎤 가사"] and hd["scoreTab"], hd)
        check("찬송가 악보 도구", hd["subtabs"] == 2 and hd["upload"] and hd["search"] and hd["key"] == "G", hd["key"])
        await page.click("#hymnDetail [data-hscore] [data-sst=staff]")
        await page.wait_for_timeout(500)
        hstaff = await page.evaluate("() => document.querySelectorAll('#hymnDetail .staff-svg .note-head').length")
        check("찬송가 상세 오선보", hstaff == 36, hstaff)
        await page.screenshot(path=f"{SHOT}/hymn-score.png", full_page=True)

        await page.click("#hymnDetail .hd-tab[data-htab=lyric]")
        await page.wait_for_timeout(300)
        lyric_txt = await page.text_content("#hymnDetail [data-hpanel=lyric]")
        check("찬송가 가사 탭", "나 같은 죄인 살리신" in lyric_txt)

        # 오선보 없는 찬송가 → 업로드 안내
        await page.evaluate("window.__ccmr.selectHymn(1)")
        await page.wait_for_timeout(500)
        h1 = await page.evaluate("""() => {
          const d = document.querySelector('#hymnDetail');
          return {bars: d.querySelectorAll('.hd-bar').length,
                  subtabs: d.querySelectorAll('[data-hscore] [data-sst]').length,
                  upload: !!d.querySelector('[data-hscore] input[data-sfile]'),
                  note: d.querySelector('[data-hscore] .score-note').textContent};
        }""")
        check("오선보 없는 곡 안내", h1["bars"] == 16 and h1["subtabs"] == 0 and h1["upload"] and "저작권" in h1["note"], h1)

        # ── 8. 모바일 390×844 가로 넘침 0 ───────────────────────
        mob = await browser.new_page(viewport={"width": 390, "height": 844})
        mob.on("pageerror", lambda e: errors.append("mobile pageerror: " + str(e)))
        mob.on("console", lambda m: errors.append("mobile console: " + m.text) if m.type == "error" and "403" not in m.text else None)
        await mob.goto(URL, wait_until="networkidle")
        await mob.wait_for_timeout(700)
        await mob.click(".stage-tab[data-sview=score]")
        await mob.wait_for_timeout(400)
        o1 = await mob.evaluate(overflow_js())
        await mob.click("#scorePanel [data-sst=staff]")
        await mob.wait_for_timeout(500)
        o2 = await mob.evaluate(overflow_js())
        check("모바일 코드 악보 넘침 0", o1["scrollW"] == o1["clientW"] and not o1["worst"], o1)
        check("모바일 오선보 넘침 0", o2["scrollW"] == o2["clientW"] and not o2["worst"], o2)
        await mob.screenshot(path=f"{SHOT}/mobile-score.png", full_page=True)
        await mob.click(".navbtn[data-view=hymnal]")
        await mob.wait_for_selector("#hymnList .hymn-item", timeout=15000)
        await mob.fill("#hymnSearch", "305")
        await mob.wait_for_timeout(300)
        await mob.click("#hymnList .hymn-item")
        await mob.wait_for_timeout(600)
        o3 = await mob.evaluate(overflow_js())
        check("모바일 찬송가 악보 넘침 0", o3["scrollW"] == o3["clientW"] and not o3["worst"], o3)

        print("CONSOLE_ERRORS:", json.dumps(errors[:8], ensure_ascii=False))
        check("콘솔 에러 0", not errors, errors[:3])
        await browser.close()

    failed = [c for c in CHECKS if not c[1]]
    print(f"RESULT: {len(CHECKS) - len(failed)}/{len(CHECKS)} checks passed")
    if failed:
        print("FAILED:", json.dumps([c[0] for c in failed], ensure_ascii=False))
        sys.exit(1)


asyncio.run(main())
