import asyncio, json, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        page = await b.new_page(viewport={"width": 1440, "height": 960})
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(600)

        # 1) 탭 싱크
        await page.click("#songList .song-item:nth-child(1)")
        await page.uncheck("#countInChk")
        await page.click("#lyricSyncBtn")
        await page.click("#syncPlayBtn")
        for i in range(4):
            await page.wait_for_timeout(900)
            await page.click("#syncTapBtn")
        await page.click("#syncDoneBtn")
        await page.wait_for_timeout(300)
        res = await page.evaluate("""() => ({
          lines: window.__ccmr.prompter.lines.length,
          first: window.__ccmr.prompter.lines[0],
          saved: !!window.__ccmr.state.lyricOverrides['amazing-grace'],
          boxHidden: document.querySelector('#lyricSyncBox').hidden
        })""")
        print("TAP SYNC:", json.dumps(res, ensure_ascii=False))
        await page.click("#playBtn")
        await page.wait_for_timeout(200)

        # 2) 구간 반복 랩
        await page.select_option("#loopSelect", "s:0")
        await page.click("#playBtn")
        beats = []
        for i in range(14):
            await page.wait_for_timeout(500)
            beats.append(await page.evaluate("() => +window.__ccmr.engine.getBeat().toFixed(2)"))
        rng = await page.evaluate("""() => {
          const {engine} = window.__ccmr;
          const r = engine.loopRange();
          return {start: r.start, end: r.end, mode: engine.loopMode, sec: engine.loopSection};
        }""")
        print("LOOP RANGE:", json.dumps(rng), "beats:", beats)
        inside = all(rng["start"] - 0.6 <= x <= rng["end"] + 0.6 for x in beats)
        print("LOOP within range:", inside)
        await page.click("#playBtn")

        # 3) 키보드 스페이스 (버튼 포커스 없음)
        await page.click("#songTitle")
        await page.keyboard.press("Space")
        await page.wait_for_timeout(600)
        playing = await page.evaluate("() => window.__ccmr.engine.playing")
        await page.keyboard.press("Space")
        await page.wait_for_timeout(300)
        stopped = await page.evaluate("() => !window.__ccmr.engine.playing")
        print("KEYBOARD space:", playing, stopped)

        # 4) 320px 넘침
        await page.set_viewport_size({"width": 320, "height": 800})
        await page.wait_for_timeout(500)
        ov = await page.evaluate("() => ({s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth})")
        print("320px:", ov)
        print("ERRORS:", errs)
        await b.close()

asyncio.run(main())
