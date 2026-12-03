import asyncio, json, sys, os
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        page = await browser.new_page(viewport={"width": 1280, "height": 900})
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL, wait_until="networkidle")
        await page.wait_for_timeout(600)

        # 카운트인 끄고 찬송가 재생
        await page.click("#songList .song-item:nth-child(1)")
        await page.uncheck("#countInChk")
        await page.click("#playBtn")
        await page.wait_for_timeout(700)
        probe = await page.evaluate("""async () => {
          const {engine} = window.__ccmr;
          const an = engine.ctx.createAnalyser(); an.fftSize = 2048;
          engine.master.connect(an);
          const buf = new Float32Array(an.fftSize);
          let max = 0, samples = 0, nonZero = 0;
          const t0 = performance.now();
          while (performance.now() - t0 < 3000) {
            an.getFloatTimeDomainData(buf);
            let s = 0;
            for (let i = 0; i < buf.length; i++) s += buf[i]*buf[i];
            const rms = Math.sqrt(s/buf.length);
            if (rms > max) max = rms;
            if (rms > 0.0005) nonZero++;
            samples++;
            await new Promise(r => setTimeout(r, 60));
          }
          return {state: engine.ctx.state, maxRms: +max.toFixed(5), samples, nonZero,
                  beat: +engine.getBeat().toFixed(2), bars: engine.bars.length,
                  buses: Object.fromEntries(Object.entries(engine.buses).map(([k,v])=>[k, +v.gain.value.toFixed(3)]))};
        }""")
        print("PROBE:", json.dumps(probe))
        # 스윕 확인
        await page.wait_for_timeout(1200)
        info = await page.evaluate("""() => ({
          line: document.querySelector('#karaokeSong .kk-base').textContent,
          p: document.querySelector('#karaokeSong .kk-fill').style.getPropertyValue('--p'),
          beat: +window.__ccmr.engine.getBeat().toFixed(2),
          chord: document.querySelector('#karaokeSong .kk-chord').textContent
        })""")
        print("PLAY STATE:", json.dumps(info, ensure_ascii=False))
        await page.screenshot(path="test/shots/07-audio-check.png")
        print("ERRORS:", errs)
        await browser.close()

asyncio.run(main())
