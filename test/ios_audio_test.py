"""아이폰 오디오 잠금 해제 · 전주/간주 검증 (Playwright Chromium).

로컬 정적 서버가 필요하다. 래퍼를 쓰면 서버까지 같이 띄운다.
    LD_LIBRARY_PATH=/workspace/.libs python3 test/serve_and_run.py test/ios_audio_test.py

iOS 실기기가 없으므로 아이폰 UA + navigator.audioSession 스텁으로 코드 경로를 검증한다.
(아이폰 무음 스위치 자체는 기기에서만 확인할 수 있다. 이 테스트는
 'playback' 세션이 요청되었는지, 무음 엘리먼트가 실제로 재생되는지,
 AudioContext 가 running 이 되고 마스터 출력에 신호가 있는지를 본다.)
"""
import asyncio
import json
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"

IPHONE_UA = ("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 "
             "(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")

SESSION_STUB = """
(() => {
  const store = { type: 'auto' };
  window.__audioSessionLog = [];
  try {
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      get() {
        return {
          get type() { return store.type; },
          set type(v) { store.type = v; window.__audioSessionLog.push(v); }
        };
      }
    });
    window.__hasAudioSession = true;
  } catch (e) { window.__hasAudioSession = false; window.__audioSessionErr = String(e); }
})();
"""


async def rms(page, ms=1600):
    return await page.evaluate(
        """async (ms) => {
          const { engine } = window.__ccmr;
          if (!engine.ctx) return { state: 'none' };
          const an = engine.ctx.createAnalyser(); an.fftSize = 2048;
          engine.master.connect(an);
          const buf = new Float32Array(an.fftSize);
          let max = 0;
          const t0 = performance.now();
          while (performance.now() - t0 < ms) {
            an.getFloatTimeDomainData(buf);
            let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
            const r = Math.sqrt(s / buf.length); if (r > max) max = r;
            await new Promise((r2) => setTimeout(r2, 50));
          }
          return { state: engine.ctx.state, maxRms: +max.toFixed(4) };
        }""",
        ms,
    )


async def visible(page, sel):
    return await page.evaluate(
        """(s) => {
          const el = document.querySelector(s);
          if (!el || el.hidden) return false;
          const cs = getComputedStyle(el);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
        }""",
        sel,
    )


async def ensure_playing(page):
    playing = await page.evaluate("() => window.__ccmr.engine.playing")
    if not playing:
        await page.click("#playBtn")
        await page.wait_for_timeout(450)
    return await page.evaluate("() => window.__ccmr.engine.playing")


async def main():
    out = {}
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ── 1. 아이폰 Safari 흉내: 오디오 세션 · 무음 엘리먼트 · AudioContext ──
        ctx_iphone = await browser.new_context(**p.devices["iPhone 13"])
        page = await ctx_iphone.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.add_init_script(SESSION_STUB)
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(500)
        out["has_audio_session_stub"] = await page.evaluate("() => window.__hasAudioSession")

        await page.click("#songList .song-item:nth-child(2)")
        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        await page.wait_for_timeout(1400)

        out["session_log"] = await page.evaluate("() => window.__audioSessionLog")
        out["session_type"] = await page.evaluate("() => navigator.audioSession.type")
        out["silent_el"] = await page.evaluate(
            """() => {
              const el = document.querySelector('audio[playsinline]');
              if (!el) return null;
              return { paused: el.paused, loop: el.loop, src: el.src.slice(0, 24), currentTime: +el.currentTime.toFixed(3) };
            }"""
        )
        out["ctx_state"] = await page.evaluate("() => window.__ccmr.engine.ctx?.state || 'none'")
        out["audio"] = await rms(page)
        out["hint_shown_first_play"] = await visible(page, "#audioHint")
        out["hint_detail"] = (await page.text_content("#audioHintDetail") or "").strip()[:70]
        out["worship_hint"] = await page.evaluate("() => !document.querySelector('#wAudioHint').hidden")
        await page.screenshot(path="test/shots/ios-audio-playing.png")

        # 한 번 닫으면 다시 재생해도 다시 뜨지 않는다
        await page.click("#audioHintClose")
        await page.wait_for_timeout(300)
        out["hint_after_close"] = await visible(page, "#audioHint")
        await page.evaluate("() => window.__ccmr.engine.stop()")
        await page.wait_for_timeout(200)
        await page.click("#playBtn")
        await page.wait_for_timeout(1600)
        out["hint_after_replay"] = await visible(page, "#audioHint")

        # 정지하면 무음 루프도 놓아 준다 (다른 앱 음악을 막지 않도록)
        await page.click("#playBtn")
        await page.wait_for_timeout(400)
        out["silent_after_stop"] = await page.evaluate(
            """() => { const el = document.querySelector('audio[playsinline]'); return el ? { paused: el.paused, loop: el.loop } : null; }"""
        )
        # ── 성경 낭독 속도 조절 — 아이폰 폭에서 조작・저장 ──
        await page.click(".navbtn[data-view=bible]")
        await page.wait_for_selector("#verseList .verse", timeout=30000)
        await page.wait_for_timeout(400)
        before = await page.text_content("#bibleRateVal")
        await page.click("#bibleRateUp")
        await page.wait_for_timeout(200)
        out["bible_rate"] = {
            "before": before,
            "after": await page.text_content("#bibleRateVal"),
            "stored": await page.evaluate("localStorage.getItem('ccmr:bible:rate')"),
            "fits": await page.evaluate(
                """() => { const r = document.querySelector('.tts-rate').getBoundingClientRect();
                            return r.left >= -1 && r.right <= document.documentElement.clientWidth + 1; }"""
            ),
            "overflow": await page.evaluate(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth"
            ),
        }
        await page.screenshot(path="test/shots/ios-bible-rate.png")
        await ctx_iphone.close()

        # ── 2. 오디오가 잠긴 상태(자동재생 차단·오류) → 배너로 진단 안내 ──
        ctx_blocked = await browser.new_context(viewport={"width": 900, "height": 800})
        page3 = await ctx_blocked.new_page()
        page3.on("pageerror", lambda e: errors.append(str(e)))
        await page3.goto(URL, wait_until="networkidle")
        await page3.wait_for_timeout(400)
        await page3.uncheck("#countInChk")
        await page3.click("#playBtn")
        await page3.wait_for_timeout(500)
        blocked = await page3.evaluate(
            """async () => {
              const e = window.__ccmr.engine;
              e.stop();
              await e.ctx.suspend();
              e.ctx.resume = () => Promise.reject(new Error('blocked by test'));
              document.querySelector('#playBtn').click();
              await new Promise((r) => setTimeout(r, 600));
              return { state: e.ctx.state, playing: e.playing };
            }"""
        )
        await page3.wait_for_timeout(5200)
        out["blocked"] = blocked
        out["blocked_hint"] = {
            "shown": await visible(page3, "#audioHint"),
            "detail": await page3.text_content("#audioHintDetail"),
        }
        await page3.screenshot(path="test/shots/audio-suspended-hint.png")
        await ctx_blocked.close()

        # ── 3. 전주 · 간주 ──
        ctx = await browser.new_context(viewport={"width": 1440, "height": 960})
        page2 = await ctx.new_page()
        page2.on("pageerror", lambda e: errors.append(str(e)))
        await page2.goto(URL, wait_until="networkidle")
        await page2.wait_for_timeout(400)

        for hymn in (94, 393):
            info = await page2.evaluate(
                """async (n) => {
                  const c = window.__ccmr;
                  await c.loadHymns();
                  c.playHymn(n);
                  await new Promise((r) => setTimeout(r, 350));
                  const e = c.engine;
                  const sec = e.sections[1];
                  return {
                    hymn: n, meter: e.meter, parts: e.parts,
                    total: e.totalBeats,
                    secs: e.sections.map((s) => [s.name, s.startBeat, s.endBeat]),
                    secBars: e.bars.filter((b) => b.section >= 0).length,
                    gaps: e.gaps.map((g) => [g.kind, g.label, g.startBeat, g.endBeat, g.nextSection]),
                    gapChord0: e.bars[e.gaps[0].startBar].chords[0].sym,
                    sec1Chord0: e.bars[sec.startBar].chords[0].sym,
                    gapAt0: (e.gapAt(0) || {}).label,
                    gapBeforeSec1: (e.gapAt(sec.startBeat - 0.5) || {}).label,
                    sectionAtIntro: e.sectionAt(0),
                    lines: c.prompter.lines.slice(0, 2).map((l) => [l.text, l.start]),
                    firstLyricStart: c.prompter.lines[0]?.start
                  };
                }""",
                hymn,
            )
            out[f"hymn{hymn}"] = info

        # 간주/전주 마디 수 · 다음 가사 첫 줄이 안내에 쓰이는지 (자막 표시)
        await page2.evaluate("() => window.__ccmr.loadHymns()")
        await page2.evaluate("() => window.__ccmr.playHymn(94)")
        await page2.wait_for_timeout(400)
        await page2.uncheck("#countInChk")
        out["playing_for_gap"] = await ensure_playing(page2)
        await page2.wait_for_timeout(600)
        out["gap_banner_line"] = (await page2.text_content("#karaokeSong .kk-base") or "").strip()
        out["gap_next_line"] = (await page2.text_content("#karaokeSong .kk-next") or "").strip()
        out["gap_section_label"] = (await page2.text_content("#karaokeSong .kk-section") or "").strip()
        await page2.screenshot(path="test/shots/intro-playing.png")

        # 첫 가사가 시작되면 자막이 정상으로 돌아온다
        first_start = out["hymn94"]["firstLyricStart"]
        await page2.evaluate("""(b) => { window.__ccmr.engine.jumpToBeat(b + 0.3); }""", first_start)
        await page2.wait_for_timeout(700)
        out["after_intro_line"] = (await page2.text_content("#karaokeSong .kk-base") or "").strip()
        out["after_intro_next"] = (await page2.text_content("#karaokeSong .kk-next") or "").strip()
        out["after_intro_section"] = (await page2.text_content("#karaokeSong .kk-section") or "").strip()

        # 구간 반복은 간주를 빼고 해당 구간만 돈다
        loop = await page2.evaluate(
            """() => {
              const e = window.__ccmr.engine;
              e.setLoop('section', 1);
              const r = e.loopRange();
              return { start: r.start, end: r.end, secStart: e.sections[1].startBeat, secEnd: e.sections[1].endBeat };
            }"""
        )
        out["section_loop"] = loop

        # 조옮김: 전주·간주 코드도 함께 올라간다
        shift = await page2.evaluate(
            """async () => {
              const e = window.__ccmr.engine;
              const before = [e.bars[e.gaps[0].startBar].chords[0].sym, e.chordNameAt(0)];
              document.querySelector('#keyUp').click();
              document.querySelector('#keyUp').click();
              await new Promise((r) => setTimeout(r, 200));
              return { semis: e.semis, before, after: e.chordNameAt(0), gapChordSym: e.bars[e.gaps[0].startBar].chords[0].sym,
                       strip: [...document.querySelectorAll('#chordStrip .bar-chip')].slice(0, 3).map((x) => x.textContent.trim()) };
            }"""
        )
        out["transpose"] = shift
        await page2.click("#keyReset")

        # 예배 모드에서도 전주 안내가 보인다 (구간 반복을 먼저 해제)
        await page2.evaluate("() => window.__ccmr.engine.setLoop('all')")
        await page2.evaluate("() => window.__ccmr.engine.jumpToBeat(0)")
        await page2.click("#worshipBtn")
        await page2.wait_for_timeout(700)
        out["playing_in_worship"] = await page2.evaluate("() => window.__ccmr.engine.playing")
        out["worship_gap_line"] = (await page2.text_content("#wLine .kk-base") or "").strip()
        await page2.screenshot(path="test/shots/worship-intro.png")
        await page2.click("#worshipClose")
        await page2.wait_for_timeout(200)

        # 전주·간주 끄면 타임라인이 원래대로, 다시 켜면 복구
        toggle = await page2.evaluate(
            """async () => {
              const c = window.__ccmr;
              const e = c.engine;
              const onTotal = e.totalBeats, onGaps = e.gaps.length;
              c.setGapParts(false);
              await new Promise((r) => setTimeout(r, 300));
              const offTotal = e.totalBeats, offGaps = e.gaps.length, offSecStart = e.sections[0].startBeat;
              c.setGapParts(true);
              await new Promise((r) => setTimeout(r, 300));
              return { onTotal, onGaps, offTotal, offGaps, offSecStart,
                       backTotal: e.totalBeats, backGaps: e.gaps.length,
                       chk: document.querySelector('#gapChk').checked,
                       stored: localStorage.getItem('ccmr:gapParts') };
            }"""
        )
        out["toggle"] = toggle

        # 전주·간주 상태에서도 소리가 나는지 + 오탐 배너가 없는지
        await page2.uncheck("#countInChk")
        out["playing_before_audio"] = await ensure_playing(page2)
        await page2.wait_for_timeout(500)
        out["audio_with_gaps"] = await rms(page2, 1400)
        out["hint_with_gaps"] = await visible(page2, "#audioHint")
        await page2.evaluate("() => window.__ccmr.engine.stop()")

        # 모바일 폭에서 배너가 화면을 넘지 않는지
        await page2.set_viewport_size({"width": 390, "height": 844})
        await page2.evaluate("() => window.__ccmr.audio.reveal('silent')")
        await page2.wait_for_timeout(300)
        out["mobile_hint"] = await page2.evaluate(
            """() => {
              const el = document.querySelector('#audioHint');
              const r = el.getBoundingClientRect();
              return { visible: r.height > 0, right: Math.round(r.right), clientW: document.documentElement.clientWidth,
                       scrollW: document.documentElement.scrollWidth, top: Math.round(r.top), innerH: window.innerHeight };
            }"""
        )
        await page2.screenshot(path="test/shots/mobile-audio-hint.png")
        await page2.evaluate("() => window.__ccmr.audio.hide()")

        out["page_errors"] = errors
        await browser.close()

    print(json.dumps(out, ensure_ascii=False, indent=1))


asyncio.run(main())
