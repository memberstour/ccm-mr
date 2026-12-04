"""리얼 악기 음원(SoundFont) · 멜로디 가이드 검증 (Playwright Chromium).

로컬 서버를 함께 띄워 실행한다.
    LD_LIBRARY_PATH=/workspace/.libs python3 test/serve_and_run.py test/soundfont_test.py
    LD_LIBRARY_PATH=/workspace/.libs python3 test/soundfont_test.py https://memberstour.github.io/ccm-mr/

확인하는 것
  1. 상단 배지: 준비 → 로딩 중… → 리얼 악기 ON (실제 CDN 200 응답 · 디코딩 성공 음가 수)
  2. 실제 샘플로 소리 나는지 (샘플 재생 호출 기록) + 신스 폴백(CDN 차단)에서도 소리·오류 없음
  3. 멜로디 가이드: 기본 ON, 실제 주선율 음가 재생, 이조 시 반음 이동, 볼륨 슬라이더
  4. 멜로디 데이터가 없는 곡은 토글 옆에 '코드 반주 전용'
  5. 390px 모바일 가로 넘침 없음 · 콘솔/페이지 오류 0건
"""
import asyncio
import json
import sys

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"
SHOT = sys.argv[2] if len(sys.argv) > 2 else "test/shots"

SPY = """
() => {
  const sf = window.__ccmr.sf;
  window.__sfLog = { play: [], drum: [] };
  if (sf.__spied) return true;
  const play = sf.play.bind(sf);
  sf.play = (bus, midi, time, dur, vel, dest, opts) => {
    const ok = play(bus, midi, time, dur, vel, dest, opts);
    if (ok) window.__sfLog.play.push([bus, Math.round(midi)]);
    return ok;
  };
  const drum = sf.playDrum.bind(sf);
  sf.playDrum = (kind, time, vel, dest, opts) => {
    const ok = drum(kind, time, vel, dest, opts);
    if (ok) window.__sfLog.drum.push(kind);
    return ok;
  };
  sf.__spied = true;
  return true;
}
"""


async def rms(page, ms=1600):
    return await page.evaluate(
        """async (ms) => {
          const { engine } = window.__ccmr;
          if (!engine.ctx) return { state: 'none', maxRms: 0 };
          const an = engine.ctx.createAnalyser(); an.fftSize = 2048;
          engine.master.connect(an);
          const buf = new Float32Array(an.fftSize);
          let max = 0;
          const t0 = performance.now();
          while (performance.now() - t0 < ms) {
            an.getFloatTimeDomainData(buf);
            let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
            max = Math.max(max, Math.sqrt(s / buf.length));
            await new Promise((r) => setTimeout(r, 50));
          }
          return { state: engine.ctx.state, maxRms: +max.toFixed(4) };
        }""",
        ms,
    )


async def badge(page):
    return await page.evaluate(
        """() => {
          const b = document.querySelector('#sfBadge');
          return { status: b.dataset.status, text: b.textContent.replace(/\\s+/g, ' ').trim(),
                   title: b.title };
        }"""
    )


async def main():
    out = {}
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])

        # ── 1. 배지 · 샘플 로딩 · 실음 재생 ──────────────────────────
        ctx = await browser.new_context(viewport={"width": 1440, "height": 960})
        page = await ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        logs = []
        page.on("console", lambda m: logs.append((m.type, m.text)))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(900)
        out["badge_idle"] = await badge(page)
        out["faders"] = await page.eval_on_selector_all("#faders .fader", "els => els.map(e => e.dataset.bus)")
        out["melody_default"] = await page.evaluate(
            "() => ({ on: window.__ccmr.state.melodyOn, chk: document.querySelector('#melodyChk').checked,"
            " has: window.__ccmr.engine.hasMelody, events: window.__ccmr.engine.melodyEvents.length })"
        )
        await page.evaluate(SPY)

        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        loading_seen = []
        for _ in range(30):
            await page.wait_for_timeout(500)
            st = await page.evaluate("() => window.__ccmr.sf.stats()")
            loading_seen.append(st["status"])
            if st["status"] == "ready" and st["queued"] == 0:
                break
        out["sf_stats"] = await page.evaluate("() => window.__ccmr.sf.stats()")
        out["badge_after_load"] = await badge(page)
        out["loading_seen"] = sorted(set(loading_seen))
        out["sf_keys"] = await page.evaluate(
            """() => {
              const keys = [...window.__ccmr.sf.buffers.keys()];
              const byBus = {};
              keys.forEach(k => { const b = k.split(':')[0]; byBus[b] = (byBus[b] || 0) + 1; });
              return byBus;
            }"""
        )
        out["audio_samples"] = await rms(page, 1800)
        out["sf_played"] = await page.evaluate(
            """() => {
              const l = window.__sfLog.play;
              const byBus = {};
              l.forEach(([b]) => { byBus[b] = (byBus[b] || 0) + 1; });
              return { total: l.length, byBus, drums: window.__sfLog.drum.length,
                       melodyNotes: l.filter(([b]) => b === 'melody').slice(0, 6) };
            }"""
        )
        await page.screenshot(path=f"{SHOT}/sf-loaded.png")

        # ── 2. 멜로디 가이드: 음가 · 이조 ────────────────────────────
        # 전주 4마디 뒤 첫 구간으로 이동해 멜로디가 실제로 울리는지 본다
        await page.evaluate("() => { window.__ccmr.engine.jumpToBeat(window.__ccmr.engine.sections[0].startBeat + 0.2); window.__sfLog.play.length = 0; }")
        await page.wait_for_timeout(3600)
        out["melody_notes_before"] = await page.evaluate(
            "() => window.__sfLog.play.filter(([b]) => b === 'melody').length"
        )
        out["melody_pitch_before"] = await page.evaluate(
            "() => window.__sfLog.play.filter(([b]) => b === 'melody').slice(0, 8).map(x => x[1])"
        )
        out["melody_volume"] = await page.evaluate(
            "() => +window.__ccmr.engine.buses.melody.gain.value.toFixed(3)"
        )
        await page.click("#keyUp")
        await page.click("#keyUp")
        out["transpose_shift"] = await page.evaluate(
            """async () => {
              const { engine } = window.__ccmr;
              const sf = engine.sf;
              const rec = [];
              const orig = sf.play.bind(sf);
              sf.play = (bus, midi, ...rest) => {
                const ok = orig(bus, midi, ...rest);
                if (ok && bus === 'melody') rec.push(Math.round(midi));
                return ok;
              };
              const lead = engine.lead.bind(engine);
              engine.lead = (midi, ...rest) => { rec.push(Math.round(midi)); return lead(midi, ...rest); };
              const t = engine.ctx.currentTime + 0.05;
              engine.setSemis(0);
              engine.playMelodyNote({ midi: 62, dur: 1 }, t);
              engine.playMelodyNote({ midi: 74, dur: 1 }, t + 0.05);
              const base = rec.slice();
              engine.setSemis(2);
              engine.playMelodyNote({ midi: 62, dur: 1 }, t + 0.1);
              engine.playMelodyNote({ midi: 74, dur: 1 }, t + 0.15);
              sf.play = orig;
              return { base, shifted: rec.slice(base.length), semis: engine.semis };
            }"""
        )
        out["semis"] = await page.evaluate("() => window.__ccmr.engine.semis")
        await page.click("#keyReset")

        # 토글 OFF → 멜로디 재생이 멈춘다
        await page.uncheck("#melodyChk")
        await page.evaluate("() => { window.__ccmr.engine.jumpToBeat(window.__ccmr.engine.sections[0].startBeat + 0.2); window.__sfLog.play.length = 0; }")
        await page.wait_for_timeout(3200)
        out["melody_off_count"] = await page.evaluate(
            "() => window.__sfLog.play.filter(([b]) => b === 'melody').length"
        )
        await page.check("#melodyChk")
        await page.evaluate("() => { window.__ccmr.engine.jumpToBeat(window.__ccmr.engine.sections[0].startBeat + 0.2); window.__sfLog.play.length = 0; }")
        await page.wait_for_timeout(3200)
        out["melody_on_count"] = await page.evaluate(
            "() => window.__sfLog.play.filter(([b]) => b === 'melody').length"
        )

        # 볼륨 슬라이더
        out["melody_fader"] = await page.evaluate(
            """async () => {
              const row = document.querySelector('#faders .fader[data-bus=melody]');
              const input = row.querySelector('input');
              input.value = '0.3';
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await new Promise(r => setTimeout(r, 500));
              return { level: window.__ccmr.state.levels.melody, bus: +window.__ccmr.engine.buses.melody.gain.value.toFixed(3),
                       stored: JSON.parse(localStorage.getItem('ccmr:levels') || '{}').melody };
            }"""
        )
        await page.click("#playBtn")
        await page.wait_for_timeout(300)

        # ── 3. 멜로디 데이터 범위: 찬송가 305 vs 데이터 없는 곡 ──────
        cov = await page.evaluate(
            """async () => {
              const c = window.__ccmr;
              await c.loadHymns();
              const out = {};
              c.playHymn(305);
              await new Promise(r => setTimeout(r, 500));
              out['hymn305'] = { has: c.engine.hasMelody, text: document.querySelector('#melodyCoverage').textContent.trim() };
              const song645 = c.getHymn(600) ? 600 : 645;
              c.playHymn(song645);
              await new Promise(r => setTimeout(r, 500));
              out['other'] = { has: c.engine.hasMelody, text: document.querySelector('#melodyCoverage').textContent.trim() };
              out['hymn305_events'] = null;
              return out;
            }"""
        )
        out["coverage"] = cov
        await page.screenshot(path=f"{SHOT}/sf-melody-coverage.png")

        # 음가 데이터 정합성 (구간 박자 안에 들어오는지 · 이조 전 원음)
        out["melody_data"] = await page.evaluate(
            """async () => {
              const m = await import('./js/melody.js');
              const res = {};
              for (const [id, v] of Object.entries(m.MELODIES)) {
                res[id] = v.sections.map(sec => {
                  const start = Math.min(...sec.map(n => n[0]));
                  const end = Math.max(...sec.map(n => n[0] + n[1]));
                  return { notes: sec.length, start, end };
                });
              }
              return res;
            }"""
        )

        out["page_errors_main"] = list(errors)
        out["console_errors_main"] = [l for l in logs if l[0] == "error"]
        await ctx.close()

        # ── 3b. 로딩 중 배지 (CDN 응답을 늦춰 본다) ─────────────────
        ctx_slow = await browser.new_context(viewport={"width": 1200, "height": 900})
        page_s = await ctx_slow.new_page()

        async def slow(route):
            await asyncio.sleep(0.6)
            await route.continue_()

        await page_s.route("**cdn.jsdelivr.net**", slow)
        await page_s.route("**raw.githubusercontent.com**", slow)
        await page_s.goto(URL, wait_until="domcontentloaded")
        await page_s.wait_for_timeout(500)
        await page_s.uncheck("#countInChk")
        await page_s.click("#playBtn")
        await page_s.wait_for_timeout(220)
        out["badge_loading"] = await badge(page_s)
        await page_s.screenshot(path=f"{SHOT}/sf-loading.png")
        await ctx_slow.close()

        # ── 4. 신스 폴백: CDN 을 막아도 소리가 나야 ─────────────────
        ctx2 = await browser.new_context(viewport={"width": 1200, "height": 900})
        page2 = await ctx2.new_page()
        err2 = []
        page2.on("pageerror", lambda e: err2.append(str(e)))
        await page2.route("**cdn.jsdelivr.net**", lambda route: route.abort())
        await page2.route("**raw.githubusercontent.com**", lambda route: route.abort())
        await page2.goto(URL, wait_until="networkidle")
        await page2.wait_for_timeout(600)
        await page2.uncheck("#countInChk")
        await page2.click("#playBtn")
        await page2.wait_for_timeout(2500)
        out["fallback_audio"] = await rms(page2, 1600)
        out["fallback_badge"] = await badge(page2)
        out["fallback_stats"] = await page2.evaluate("() => window.__ccmr.sf.stats()")
        out["fallback_errors"] = err2
        await page2.screenshot(path=f"{SHOT}/sf-fallback.png")
        await ctx2.close()

        # ── 5. 모바일 390 ──────────────────────────────────────────
        ctx3 = await browser.new_context(**p.devices["iPhone 13"])
        page3 = await ctx3.new_page()
        await page3.goto(URL, wait_until="networkidle")
        await page3.wait_for_timeout(700)
        await page3.click("#playBtn")
        await page3.wait_for_timeout(2500)
        out["mobile"] = await page3.evaluate(
            """() => {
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
              const b = document.querySelector('#sfBadge').getBoundingClientRect();
              const m = document.querySelector('.melody-switch').getBoundingClientRect();
              return { scrollW: de.scrollWidth, clientW: de.clientWidth, worst: worst.slice(0, 6),
                       badgeFits: b.right <= de.clientWidth + 1, melodySwitchFits: m.right <= de.clientWidth + 1 };
            }"""
        )
        await page3.screenshot(path=f"{SHOT}/sf-mobile.png")
        await ctx3.close()
        await browser.close()

    print(json.dumps(out, ensure_ascii=False, indent=1))


asyncio.run(main())
