// 서버 기능 모듈이 함께 쓰는 연결 고리 (ServerContext)와 기능 모듈의 모양 (ServerFeature).
//
// ServerBackend가 ServerContext를 하나 만들어 모든 기능 모듈(server/*.ts)에 넘긴다.
// 기능 모듈은 이것만 알면 된다: 상태 읽기·쓰기, 토스트, 리스트에 넣기, 서버 요청, 로그인 세션 번호, 바뀐 순번 기록.
// 그래서 기능 모듈끼리, 또는 ServerBackend 내부를 서로 몰라도 된다 (필요한 다른 기능은 생성자에서 받는다).
import type { DesktopBridge } from '../../platform';
import type { RemoteData } from '../../state/data';
import type { Store } from '../../state/store';
import type { Donation } from '../../types';
import type { ServerCall, ServerCommand, ServerInfo } from '../toonaServer';
import { TouchLog } from './touchLog';

/** 설치형 메인 프로세스가 대신 서버와 통신하는 창구 (electron/server/, preload의 window.toona.server) */
export type Server = DesktopBridge['server'];

/**
 * 기능 모듈이 로그인 흐름에 끼어드는 곳. 필요한 것만 구현한다.
 * ServerBackend의 features 목록에 넣으면 순서대로 불린다 (목록 순서 = 서버에 요청하는 순서).
 */
export interface ServerFeature {
  /** 로그인 직후, 서버에서 받기 전: 이전 계정에서 받아 둔 값을 비운다 */
  onEnter?(): void;
  /** 서버에서 다시 받을 때 (로그인 직후, [서버에서 다시 받기], 다른 기기의 remote_sync) */
  onReload?(): Promise<void>;
  /** 로그아웃·강제 로그아웃: 타이머를 멈추고 다음 로그인(다른 계정일 수 있다)으로 넘어가면 안 되는 값을 비운다 */
  onLeave?(): void;
}

/** 백엔드가 컨텍스트에 빌려주는 동작 */
interface Host {
  toast(message: string, tone?: 'info' | 'error', durationMs?: number): void;
  /** 리스트에 넣기 (같은 후원 한 줄, 바뀐 순번 기록 포함) */
  addToList(items: Donation[]): void;
}

export class ServerContext {
  /**
   * 로그인 세션 번호. 로그아웃하면 올린다.
   * 비동기 요청은 시작할 때 이 값을 받아 두고, 끝났을 때 값이 바뀌었으면(그 사이 로그아웃) 상태·타이머를 되살리지 않는다.
   */
  session = 0;
  /** 로그인한 서버 정보 (로그인 전·로그아웃 뒤에는 null) */
  info: ServerInfo | null = null;
  /** 웹소켓·이 기기 조작으로 리스트·대기 카드가 바뀐 순번 (HTTP 목록이 그보다 늦게 도착해도 덮어쓰지 않게) */
  readonly touches = new TouchLog();

  constructor(
    readonly srv: Server,
    private store: Store<RemoteData>,
    private host: Host,
  ) {}

  /** 지금 상태 */
  get d(): RemoteData {
    return this.store.get();
  }
  set(patch: Partial<RemoteData> | ((s: RemoteData) => Partial<RemoteData>)) {
    this.store.set(patch);
  }
  toast(message: string, tone?: 'info' | 'error', durationMs?: number) {
    this.host.toast(message, tone, durationMs);
  }
  /** 후원 리스트에 넣는다 (이미 있는 후원은 건너뛴다) */
  addToList(items: Donation[]) {
    this.host.addToList(items);
  }

  /** 로그인한 사이트 주소 (공지·벽지·기프트 링크). 모르면 운영 서버 */
  get siteHost() {
    return this.info?.host ?? 'https://toon.at';
  }

  /** 범용 요청 (2단계 위젯). HTTP 오류면 예외 */
  async call(c: ServerCall): Promise<unknown> {
    const r = await this.srv.call(c);
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return r.body;
  }

  /** 리모컨 명령 (1단계: 일시정지·볼륨·스위치 등). 실패하면 revert로 화면을 되돌리고 알린다 */
  async send(c: ServerCommand, revert?: () => void) {
    try {
      const r = await this.srv.command(c);
      if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
      const body = r.body as { error?: unknown; code?: unknown } | null;
      if (body && typeof body === 'object' && 'error' in body && body.error) throw new Error(String(body.error));
    } catch (e) {
      revert?.();
      this.toast(`서버에 반영하지 못했습니다: ${errText(e)}`, 'error', 4000);
    }
  }

  /** "~하지 못했습니다: 이유" 오류 토스트 */
  fail(what: string, e: unknown) {
    this.toast(`${what}: ${errText(e)}`, 'error', 4000);
  }
}

export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
