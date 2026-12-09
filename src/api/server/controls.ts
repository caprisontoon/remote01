// 서버 모드: 퀵 제어(일시정지·건너뛰기)와 제어 위젯(볼륨·후원 사용·알림 설정·영상 설정·그림 자동 재생).
//  - 누르면 화면을 먼저 바꾸고 서버에 명령을 보낸다. 실패하면 화면을 되돌린다.
//  - 다른 기기·크리에이터 페이지에서 바뀐 설정은 웹소켓 remote 패킷으로 받는다 (onRemote).
//  - 서버는 내가 바꾼 값도 모든 기기에 다시 보내므로(메아리), 방금 바꾼 값은 잠시 무시한다 (isEcho).
// 쓰는 곳: serverBackend.ts (공개 메서드·리모컨 설정 받기), realtime.ts (remote 패킷)
// 크루 후원 사용 켜기/끄기는 크루 설정 API로 바꾸므로 crew.ts가 맡는다.
import type { RemoteData } from '../../state/data';
import type { AlertKey, QuickKind, UsageKey, VolumeKey } from '../../types';
import { ALERT_FIELD, PAUSE_TYPE, REMOTE_CANCEL, SKIP_PATH, USAGE_FIELDS, VOLUME_FIELD, configToState, remotePacketToState, type HttpResult } from '../toonaServer';
import { errText, type ServerContext, type ServerFeature } from './context';

/** 내가 바꾼 값의 메아리(서버가 모든 기기에 다시 보내는 같은 변경)를 무시하는 시간 */
const ECHO_MS = 1500;
/** 볼륨 슬라이더를 끄는 동안은 보내지 않고, 멈춘 뒤 한 번만 보낸다 */
const VOLUME_DEBOUNCE_MS = 400;

export class Controls implements ServerFeature {
  /** 상태 키 → 이 기기에서 마지막으로 바꾼 시각 */
  private localAt = new Map<string, number>();
  private volumeTimers = new Map<VolumeKey, ReturnType<typeof setTimeout>>();

  constructor(private ctx: ServerContext) {}

  onLeave() {
    this.volumeTimers.forEach(clearTimeout);
    this.volumeTimers.clear();
    this.localAt.clear();
  }

  /** 리모컨 설정(controller_conf) 응답을 화면 상태로 (로그인·다시 받기) */
  applyConfig(conf: PromiseSettledResult<HttpResult>) {
    const { ctx } = this;
    if (conf.status === 'fulfilled') {
      ctx.set((s) => configToState(conf.value.body, s));
      const data = (conf.value.body as { data?: Record<string, unknown> } | null)?.data;
      if (data && 'advertise_autoplay' in data) ctx.set({ adAutoPlay: !!data.advertise_autoplay });
      if (data && 'painting_autoplay' in data) ctx.set({ drawingAutoplay: !!data.painting_autoplay });
    }
    else ctx.toast(`리모컨 설정을 받지 못했습니다: ${errText(conf.reason)}`, 'error', 5000);
  }

  /** 웹소켓 remote 패킷: 다른 기기·크리에이터 페이지에서 바뀐 설정 */
  onRemote(m: Record<string, unknown>) {
    const { ctx } = this;
    const code = Number(m.code);
    if (code === REMOTE_CANCEL) return;
    if (code === 473) return void ctx.set({ adAutoPlay: !!m.value });
    if (code === 248) return void (this.isEcho({ drawingAutoplay: true }) || ctx.set({ drawingAutoplay: !!m.value }));
    const patch = remotePacketToState(code, m.value, ctx.d);
    if (patch && !this.isEcho(patch)) ctx.set(patch);
  }

  // ------------------------------------------------------------------ 퀵 제어

  togglePause(kind: QuickKind) {
    const { ctx } = this;
    const on = !ctx.d.paused[kind];
    this.touched('paused');
    ctx.set((s) => ({ paused: { ...s.paused, [kind]: on } }));
    void ctx.send({ name: 'pause', type: PAUSE_TYPE[kind], on }, () => ctx.set((s) => ({ paused: { ...s.paused, [kind]: !on } })));
  }

  skip(kind: QuickKind) {
    void this.ctx.send({ name: 'skip', path: SKIP_PATH[kind] });
    this.ctx.toast('건너뛰기를 보냈습니다.');
  }

  // ------------------------------------------------------------------ 제어 위젯

  setVolume(key: VolumeKey, value: number) {
    const { ctx } = this;
    const v = Math.max(0, Math.min(100, Math.round(value)));
    this.touched('volume');
    ctx.set((s) => ({ volume: { ...s.volume, [key]: v } }));
    clearTimeout(this.volumeTimers.get(key));
    this.volumeTimers.set(
      key,
      setTimeout(() => {
        this.touched('volume');
        void ctx.send({ name: 'volume', type: `${VOLUME_FIELD[key]}_volume`, value: v });
      }, VOLUME_DEBOUNCE_MS),
    );
  }

  setUsageMaster(on: boolean) {
    const { ctx } = this;
    this.touched('usageMaster');
    ctx.set({ usageMaster: on });
    void ctx.send({ name: 'switch', type: 'disabled_donation', on: !on }, () => ctx.set({ usageMaster: !on }));
  }

  /** 크루(crew)는 여기로 오지 않는다 (serverBackend.ts가 crew.ts로 보낸다) */
  setUsage(key: UsageKey, on: boolean) {
    const { ctx } = this;
    this.touched('usage');
    ctx.set((s) => ({ usage: { ...s.usage, [key]: on } }));
    for (const type of USAGE_FIELDS[key]) void ctx.send({ name: 'switch', type, on }, () => ctx.set((s) => ({ usage: { ...s.usage, [key]: !on } })));
  }

  setAlert(key: AlertKey, on: boolean) {
    const { ctx } = this;
    this.touched('alerts');
    ctx.set((s) => ({ alerts: { ...s.alerts, [key]: on } }));
    void ctx.send({ name: 'switch', type: ALERT_FIELD[key], on }, () => ctx.set((s) => ({ alerts: { ...s.alerts, [key]: !on } })));
  }

  setVideo(patch: Partial<RemoteData['video']>) {
    const { ctx } = this;
    this.touched('video');
    const before = ctx.d.video;
    ctx.set((s) => ({ video: { ...s.video, ...patch } }));
    const revert = () => ctx.set({ video: before });
    if (patch.autoplay !== undefined) void ctx.send({ name: 'switch', type: 'video_autoplay', on: patch.autoplay }, revert);
    if (patch.audioOnly !== undefined) void ctx.send({ name: 'switch', type: 'video_hide', on: patch.audioOnly }, revert);
  }

  setDrawingAutoplay(on: boolean) {
    const { ctx } = this;
    this.touched('drawingAutoplay');
    ctx.set({ drawingAutoplay: on });
    void ctx.send({ name: 'switch', type: 'painting_autoplay', on }, () => ctx.set({ drawingAutoplay: !on }));
  }

  // ------------------------------------------------------------------ 메아리 무시

  /** 방금 이 기기에서 바꾼 값이면 서버가 되돌려 보낸 같은 변경이므로 무시한다 */
  private isEcho(patch: Partial<RemoteData>) {
    const now = Date.now();
    const keys = Object.keys(patch);
    return keys.length > 0 && keys.every((k) => now - (this.localAt.get(k) ?? 0) < ECHO_MS);
  }
  private touched(...keys: (keyof RemoteData)[]) {
    const now = Date.now();
    keys.forEach((k) => this.localAt.set(k, now));
  }
}
