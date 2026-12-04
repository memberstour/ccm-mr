import asyncio, json, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"
SHOT = sys.argv[2] if len(sys.argv) > 2 else "test/shots"
BASE = os.path.dirname(os.path.abspath(__file__))


def ensure_fixtures():
    wav = os.path.join(BASE, "sample-mr.wav")
    if not os.path.exists(wav):
        import wave, struct, math
        w = wave.open(wav, "w")
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
        frames = bytearray()
        n = 44100 * 6
        for i in range(n):
            t = i / 44100
            v = 0.25*math.sin(2*math.pi*220*t) + 0.2*math.sin(2*math.pi*277.18*t) + 0.15*math.sin(2*math.pi*329.63*t)
            v *= 0.6 + 0.4*math.sin(2*math.pi*1.5*t)
            frames += struct.pack('<h', int(max(-1, min(1, v)) * 32000))
        w.writeframes(bytes(frames)); w.close()

async def main():
    os.makedirs(SHOT, exist_ok=True)
    ensure_fixtures()
    logs, errors = [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        page = await browser.new_page(viewport={"width": 1440, "height": 960})
        page.on("console", lambda m: logs.append((m.type, m.text)))
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(800)

        print("TITLE:", await page.title())
        print("SONGS:", await page.eval_on_selector_all("#songList .song-item", "els => els.length"))

        dc = await page.evaluate("""async () => {
          const d = await import('./js/data.js');
          const bad = [];
          d.SONGS.forEach(s => {
            s.sections.forEach(sec => {
              const bars = sec.prog.split('|').map(x=>x.trim()).filter(Boolean);
              const secBeats = bars.length * (s.meter||4);
              const lyrBeats = (sec.lyr||[]).reduce((a,l)=>a+(l.b||0)+(l.r||0),0);
              if ((sec.lyr||[]).length && lyrBeats !== secBeats) bad.push([s.id, sec.name, lyrBeats, secBeats]);
            });
          });
          return {total: d.SONGS.length, mismatch: bad};
        }""")
        print("DATA:", json.dumps(dc, ensure_ascii=False))

        # 카테고리 필터
        await page.click("#categoryChips .chip[data-cat=god]")
        god = await page.eval_on_selector_all("#songList .song-item", "els=>els.map(e=>e.querySelector('.s-title').textContent)")
        print("GOD:", god)
        await page.click("#categoryChips .chip[data-cat=epic]")
        epic = await page.eval_on_selector_all("#songList .song-item", "els=>els.map(e=>e.querySelector('.s-title').textContent)")
        print("EPIC:", len(epic))
        await page.click("#categoryChips .chip[data-cat=all]")

        # 찬송가 선택 + 재생
        await page.click("#songList .song-item:nth-child(2)")
        await page.wait_for_timeout(200)
        print("SELECTED:", await page.text_content("#songTitle"), "| line:", await page.text_content("#karaokeSong .kk-base"))
        await page.screenshot(path=f"{SHOT}/01-desktop.png")

        # 오디오 신호 측정
        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        await page.wait_for_timeout(2200)
        rms = await page.evaluate("""async () => {
          const {engine} = window.__ccmr;
          if (!engine.ctx) return {state: 'none'};
          const an = engine.ctx.createAnalyser(); an.fftSize = 2048;
          engine.master.connect(an);
          const buf = new Float32Array(an.fftSize);
          let max = 0, nonZero = 0;
          const t0 = performance.now();
          while (performance.now() - t0 < 2500) {
            an.getFloatTimeDomainData(buf);
            let s = 0; for (let i=0;i<buf.length;i++) s += buf[i]*buf[i];
            const r = Math.sqrt(s/buf.length);
            if (r > max) max = r; if (r > 0.0005) nonZero++;
            await new Promise(r2 => setTimeout(r2, 50));
          }
          return {state: engine.ctx.state, maxRms: +max.toFixed(4), nonZero, beat: +engine.getBeat().toFixed(2)};
        }""")
        print("AUDIO:", json.dumps(rms))
        line = await page.text_content("#karaokeSong .kk-base")
        fill = await page.evaluate("() => document.querySelector('#karaokeSong .kk-fill').style.getPropertyValue('--p')")
        dots = await page.eval_on_selector_all("#karaokeSong .bdot", "els=>els.map(e=>e.classList.contains('on'))")
        print("KARAOKE:", line, "| fill:", fill, "| dots:", dots)
        await page.screenshot(path=f"{SHOT}/02-playing.png")

        # 키 이조
        await page.click("#keyUp"); await page.click("#keyUp")
        key = await page.text_content("#keyLabel")
        strip = await page.eval_on_selector_all("#chordStrip .bar-chip", "els=>els.slice(0,4).map(e=>e.textContent.trim())")
        print("TRANSPOSE: key", key, "strip", strip)
        shift = await page.evaluate("() => window.__ccmr.state.shift")
        await page.click("#keyReset")
        print("SHIFT:", shift)

        # 템포
        await page.fill("#bpmSlider", "96"); await page.dispatch_event("#bpmSlider", "input")
        print("BPM:", await page.text_content("#bpmLabel"))
        # 구간 반복
        await page.select_option("#loopSelect", "s:1")
        print("LOOP:", await page.text_content("#loopBadge"), "| mode", await page.evaluate("() => window.__ccmr.engine.loopMode"))
        # 편곡
        await page.click("#arrangeBtns button[data-arr=anthem]")
        print("ARRANGE:", await page.evaluate("() => window.__ccmr.engine.arrangement"))
        await page.wait_for_timeout(600)
        await page.click("#playBtn")
        await page.wait_for_timeout(200)

        # 콘티
        await page.click("#setlistAddBtn")
        print("SETLIST:", await page.eval_on_selector_all("#setlist li", "els=>els.length"))

        # 내 곡 + 가사 자막
        await page.click("#addSongBtn")
        await page.fill("#newTitle", "테스트 내곡")
        await page.fill("#newKey", "D"); await page.fill("#newBpm", "88")
        await page.fill("#newProg", "D|A|Bm|G")
        await page.click("#modalSave")
        await page.wait_for_timeout(250)
        print("CUSTOM:", await page.text_content("#songTitle"))
        await page.fill("#lyricInput", "첫 번째 줄입니다\n두 번째 줄입니다\n세 번째 줄입니다\n네 번째 줄입니다")
        await page.click("#lyricAutoBtn")
        await page.wait_for_timeout(300)
        print("AUTOLYRICS: ", await page.text_content("#karaokeSong .kk-base"),
              "| lines:", await page.evaluate("() => window.__ccmr.prompter.lines.length"))
        # 재생해서 자막 스윕 확인 (카운트인 끔)
        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        await page.wait_for_timeout(3200)
        print("AUTOLYRICS PLAY:", await page.text_content("#karaokeSong .kk-base"),
              "| fill:", await page.evaluate("() => document.querySelector('#karaokeSong .kk-fill').style.getPropertyValue('--p')"),
              "| chord:", await page.text_content("#karaokeSong .kk-chord"))
        await page.click("#playBtn")

        # 페이더 끄기/켜기 + 메모
        await page.click("#faders .fader:first-child .fader-label")
        off1 = await page.evaluate("() => window.__ccmr.state.levels.piano")
        await page.click("#faders .fader:first-child .fader-label")
        on1 = await page.evaluate("() => window.__ccmr.state.levels.piano")
        await page.click(".memo summary")
        await page.fill("#memoInput", "테스트 메모 · 후렴에서 키 올리기")
        print("FADER toggle:", off1, "->", on1,
              "| memo saved:", await page.evaluate("() => Object.values(window.__ccmr.state.memos)[0]"))

        # 예배 모드
        await page.click("#worshipBtn")
        await page.wait_for_timeout(400)
        print("WORSHIP visible:", await page.is_visible("#worship"),
              "| line:", await page.text_content("#wLine .kk-base"),
              "| chord:", await page.text_content("#wChord"),
              "| dots:", await page.eval_on_selector_all("#wBeats .bdot", "e=>e.length"))
        await page.screenshot(path=f"{SHOT}/03-worship.png")
        await page.click("#wPlayBtn")
        await page.wait_for_timeout(1200)
        await page.screenshot(path=f"{SHOT}/03b-worship-playing.png")
        await page.click("#worshipClose")
        await page.wait_for_timeout(200)
        await page.click("#playBtn")
        await page.wait_for_timeout(200)

        # 내 MR
        await page.click(".tab[data-tab=mr]")
        await page.set_input_files("#mrFile", os.path.join(BASE, "sample-mr.wav"))
        await page.wait_for_timeout(1600)
        print("MR:", await page.text_content("#mrFileName"), "| dur:", await page.text_content("#mrDuration"),
              "| peaks:", await page.evaluate("() => !!window.__ccmr.mr.peaks"))
        await page.set_input_files("#mrLrc", os.path.join(BASE, "sample.lrc"))
        await page.wait_for_timeout(500)
        print("MR LRC lines:", await page.evaluate("() => window.__ccmr.state.mrLines.length"))
        await page.click("#mrPlayBtn")
        await page.wait_for_timeout(1600)
        print("MR playing:", await page.evaluate("() => window.__ccmr.mr.playing"),
              "| t:", await page.evaluate("() => window.__ccmr.mr.current.toFixed(2)"),
              "| line:", await page.text_content("#karaokeMr .kk-base"))
        await page.fill("#mrRate", "0.75"); await page.dispatch_event("#mrRate", "input")
        print("MR rate:", await page.evaluate("() => window.__ccmr.mr.rate"),
              "label:", await page.text_content("#mrRateLabel"))
        await page.click("#mrSetA")
        await page.wait_for_timeout(700)
        await page.click("#mrSetB")
        await page.check("#mrABLoop")
        print("MR AB:", await page.text_content("#mrABLabel"))
        await page.screenshot(path=f"{SHOT}/05-mr.png")
        await page.click("#mrPlayBtn")
        await page.wait_for_timeout(200)

        # 테마
        await page.click("#themeBtn")
        theme = await page.get_attribute("body", "data-theme")
        await page.wait_for_timeout(300)
        await page.screenshot(path=f"{SHOT}/06-light.png")
        await page.click("#themeBtn")
        print("THEME:", theme)

        # 새로고침 유지
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(700)
        print("PERSIST setlist:", await page.eval_on_selector_all("#setlist li", "els=>els.length"),
              "customs:", await page.evaluate("() => JSON.parse(localStorage.getItem('ccmr:customs')||'[]').length"),
              "lyricOverrides:", await page.evaluate("() => Object.keys(JSON.parse(localStorage.getItem('ccmr:lyrics')||'{}')).length"),
              "arrangement:", await page.evaluate("() => window.__ccmr.state.arrangement"))

        # 성경 · 낭독 속도 조절 (신규)
        await page.click(".navbtn[data-view=bible]")
        await page.wait_for_selector("#verseList .verse", timeout=30000)
        await page.wait_for_timeout(400)
        await page.click("#bibleRateUp")
        await page.wait_for_timeout(200)
        print("BIBLE RATE:", await page.text_content("#bibleRateVal"),
              "| stored:", await page.evaluate("localStorage.getItem('ccmr:bible:rate')"),
              "| tts:", (await page.text_content("#bibleTtsBtn")).strip(),
              "| overflow:", await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"))
        await page.click("#bibleRateDown")
        await page.wait_for_timeout(150)
        print("BIBLE RATE back:", await page.text_content("#bibleRateVal"))
        await page.click(".navbtn[data-view=studio]")
        await page.wait_for_timeout(300)

        # 모바일 390
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(600)
        mob = await page.evaluate("""() => {
          const de = document.documentElement;
          const worst = [];
          document.querySelectorAll('body *').forEach(el => {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.right > de.clientWidth + 2) {
              let p = el.parentElement, inScroll = false;
              while (p && p !== document.body) {
                const s = getComputedStyle(p);
                if (/(auto|scroll)/.test(s.overflowX)) { inScroll = true; break; }
                p = p.parentElement;
              }
              if (!inScroll) worst.push([el.id || el.className || el.tagName, Math.round(r.right)]);
            }
          });
          return {scrollW: de.scrollWidth, clientW: de.clientWidth, worst: worst.slice(0, 8)};
        }""")
        print("MOBILE:", json.dumps(mob, ensure_ascii=False))
        await page.screenshot(path=f"{SHOT}/04-mobile.png")
        await page.evaluate("window.scrollTo(0, 520)")
        await page.wait_for_timeout(300)
        await page.screenshot(path=f"{SHOT}/04b-mobile-player.png")

        errs = [e for e in logs if e[0] == "error"]
        print("CONSOLE_ERRORS:", json.dumps(errs, ensure_ascii=False))
        print("PAGE_ERRORS:", json.dumps(errors, ensure_ascii=False))
        await browser.close()

asyncio.run(main())
