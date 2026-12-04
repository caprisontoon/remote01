// 실제 화면·카메라·소리 받기 (설치형 Electron 전용). 스튜디오 미리보기와 숨은 방송 화면 창(#/program)이 같이 쓴다.
import { useEffect, useRef } from 'react';


/** 화면 캡처 (desktopCapturer 화면 id). 같은 조건이면 스트림을 함께 쓴다 */
const screenStreams = new Map<string, Promise<MediaStream>>();
export function getScreenStream(screenId: string, maxWidth: number, maxFps: number): Promise<MediaStream> {
  const key = `${screenId}|${maxWidth}|${maxFps}`;
  let p = screenStreams.get(key);
  if (!p) {
    const c = {
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: screenId, maxWidth, maxHeight: Math.round((maxWidth * 9) / 16), maxFrameRate: maxFps } },
    };
    p = navigator.mediaDevices.getUserMedia(c as unknown as MediaStreamConstraints);
    p.catch(() => screenStreams.delete(key));
    screenStreams.set(key, p);
  }
  return p;
}

/** 데스크톱 소리 (윈도우: 시스템 소리 루프백). 화면 영상도 함께 요청해야 해서 영상 트랙은 바로 끈다 */
export async function getDesktopAudio(screenId: string): Promise<MediaStream | null> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: { chromeMediaSource: 'desktop' } },
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: screenId, maxWidth: 160, maxHeight: 90, maxFrameRate: 1 } },
    } as unknown as MediaStreamConstraints);
    s.getVideoTracks().forEach((t) => t.stop());
    return s.getAudioTracks().length ? s : null;
  } catch {
    return null;
  }
}

export async function getMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 }, video: false });
  } catch {
    return null;
  }
}

let camera: Promise<MediaStream> | null = null;
export function getCamera(): Promise<MediaStream> {
  if (!camera) {
    camera = navigator.mediaDevices.getUserMedia({ audio: false, video: { width: 1280, height: 720, frameRate: 30 } });
    camera.catch(() => (camera = null));
  }
  return camera;
}

/** 스트림을 <video>에 붙이는 영상. 못 받으면 children(대신 보일 것)을 보여 준다 */
export function StreamVideo({ get, fit = 'contain', fallback }: { get: () => Promise<MediaStream>; fit?: 'contain' | 'cover'; fallback?: React.ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const failed = useRef(false);
  useEffect(() => {
    let alive = true;
    get()
      .then((s) => {
        if (!alive || !ref.current) return;
        ref.current.srcObject = s;
        void ref.current.play().catch(() => undefined);
      })
      .catch(() => {
        failed.current = true;
        if (ref.current) ref.current.style.display = 'none';
      });
    return () => {
      alive = false;
    };
  }, [get]);
  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {fallback && <div className="absolute inset-0">{fallback}</div>}
      <video ref={ref} muted playsInline autoPlay className="absolute inset-0 w-full h-full" style={{ objectFit: fit }} />
    </div>
  );
}
