/* 아이폰(iOS Safari · 홈 화면 앱) 오디오 잠금 해제
 *
 * iOS는 ① 화면을 한 번도 탭하지 않았거나 ② 옆면 무음 스위치(사일런트)가 켜져 있으면
 * Web Audio 소리를 내보내지 않는다. 인앱 브라우저(카톡·인스타 등)는 한술 더 떠
 * 오디오 세션 자체를 열어 주지 않는 경우가 있다.
 *
 * 이 모듈은 사용자가 화면을 탭한 그 순간(같은 제스처 안, await 없이) 다음을 한다.
 *   1. navigator.audioSession.type = 'playback'   (iOS 17+ 미디어 채널 강제)
 *   2. 0.1초짜리 무음 WAV <audio playsinline> 재생 (iOS 세션을 playback으로 잠금 해제)
 *   3. (엔진 쪽에서) AudioContext 생성·resume·1샘플 무음 버퍼 재생
 * 셋 중 하나만 통해서도 소리가 나도록 겹겹이 둔 장치이고, 실제 재생 중에는
 * 무음 엘리먼트를 loop로 돌려 세션이 ambient로 되돌아가지 않게 붙잡는다.
 */

export const audioStatus = {
  session: false,      // navigator.audioSession.type = 'playback' 성공 여부
  silentPlayed: false, // 무음 엘리먼트 재생 시작 성공 여부
  silentError: null,   // 무음 엘리먼트 재생 실패 사유 (진단용)
  wakes: 0             // 제스처로 잠금 해제를 시도한 횟수
};

/* 0.1초 · 8kHz · 8bit 모노 무음 WAV를 data URI로 만든다 (외부 파일 요청 없음) */
function silentWavDataUri(seconds = 0.1, rate = 8000) {
  const samples = Math.round(seconds * rate);
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const str = (off, s) => { for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i); };
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);       // fmt 청크 크기
  view.setUint16(20, 1, true);        // PCM
  view.setUint16(22, 1, true);        // 모노
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);     // 바이트/초 (8bit 모노)
  view.setUint16(32, 1, true);        // 블록 정렬
  view.setUint16(34, 8, true);        // 비트/샘플
  str(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44);                // 8bit 무음 = 128
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:audio/wav;base64,' + btoa(bin);
}

let silentEl = null;

/* iOS 무음 엘리먼트 (한 번만 만들어 재사용) */
export function silentElement() {
  if (silentEl) return silentEl;
  if (typeof document === 'undefined') return null;
  const el = document.createElement('audio');
  el.setAttribute('playsinline', '');
  el.setAttribute('webkit-playsinline', '');
  el.setAttribute('x-webkit-airplay', 'deny');
  el.setAttribute('aria-hidden', 'true');
  el.preload = 'auto';
  el.loop = false;
  try { el.volume = 0; } catch (e) { /* iOS는 무시하지만 내용이 무음이라 문제 없음 */ }
  el.src = silentWavDataUri();
  el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none';
  (document.body || document.documentElement).appendChild(el);
  silentEl = el;
  return el;
}

/* iOS 17+ : 오디오 세션을 'playback'으로 (무음 스위치 우회) */
export function forcePlaybackSession() {
  let ok = false;
  try {
    if (navigator.audioSession) {
      navigator.audioSession.type = 'playback';
      ok = navigator.audioSession.type === 'playback';
    }
  } catch (e) { /* iOS 16.3 이하 · 미지원 브라우저 */ }
  audioStatus.session = ok;
  return ok;
}

/* 탭 제스처 안에서 동기 호출 — 무음 엘리먼트로 오디오 세션을 열어 둔다 */
export function unlockIOSAudio() {
  forcePlaybackSession();
  audioStatus.wakes += 1;
  const el = silentElement();
  if (!el) return false;
  try {
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => { audioStatus.silentPlayed = true; })
        .catch((err) => { audioStatus.silentError = (err && err.name) || String(err); });
    }
    return true;
  } catch (e) {
    audioStatus.silentError = String(e);
    return false;
  }
}

/* 재생 중일 때만 세션을 붙잡아 둔다 (다른 앱 음악을 막지 않도록 재생이 끝나면 놓아 준다) */
export function holdPlaybackSession(on) {
  if (!silentEl) return;
  try {
    if (on) {
      silentEl.loop = true;
      if (silentEl.paused) {
        const p = silentEl.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } else {
      silentEl.loop = false;
      silentEl.pause();
    }
  } catch (e) { /* noop */ }
}

/* 진단용: 지금 어떤 상태인지 한 줄로 */
export function audioDiagnostics(ctx) {
  return {
    session: audioStatus.session,
    silentPlayed: audioStatus.silentPlayed,
    silentError: audioStatus.silentError,
    wakes: audioStatus.wakes,
    ctx: ctx ? ctx.state : 'none'
  };
}
