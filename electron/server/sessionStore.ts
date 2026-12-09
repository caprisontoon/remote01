// 서버 연결 설정과 로그인 세션을 이 PC에 저장한다 (userData/toona-server.json).
// ToonaServer(toonaServer.ts)만 쓴다.
//
// 로그인 세션(알림창 해시·로그인 토큰)은 비밀번호와 같아서 평문으로 두지 않는다.
// Electron safeStorage로 암호화해 base64로 저장한다 — Windows는 DPAPI(지금 Windows 사용자만 풀 수 있다),
// macOS는 키체인을 쓴다. 암호화를 쓸 수 없는 환경(일부 리눅스)에서는 base64로만 저장된다.
// 파일을 다른 PC로 복사하면 풀리지 않으므로 그때는 그냥 다시 로그인하게 된다.
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ServerSession } from '../../src/api/toonaServer';
import { DEFAULT_SERVER_HOST } from './endpoints';
import type { SessionMethod } from './login/shared';
import { normalizeHost } from './urlRules';

/**
 * 로그인 쿠키를 담는 Electron 세션(저장 공간) 이름. 웹 로그인 창·캡차 창과 서버 요청이 같은 쿠키를 쓴다.
 * 로그아웃하면 이 저장 공간을 비운다. main.ts는 이 이름으로 권한(마이크 등)을 모두 막는다.
 */
export const SERVER_PARTITION = 'persist:toona-server';

/** 저장하는 로그인 세션. 화면 쪽 ServerSession과 같고, 메인 프로세스에서는 password 방법도 담을 수 있다 */
export type StoredSession = Omit<ServerSession, 'method'> & { method: SessionMethod };

export interface SavedSettings {
  /** 투네이션 서버 주소 (https://dev.toon.at 꼴) */
  host: string;
  /** 통합 API 주소 (크루 후원 등). 비우면 서버 주소에서 정한다 */
  apiHost?: string;
  /** 직접 지정한 웹소켓 주소 (비우면 자동으로 찾는다) */
  wsBase: string;
  /** 자동으로 찾아 연결에 성공했던 주소 */
  wsDetected?: string;
  /** 로그인 세션 (safeStorage로 암호화한 base64) */
  session?: string;
}

export class ServerSettingsFile {
  private file = path.join(app.getPath('userData'), 'toona-server.json');
  data: SavedSettings = { host: DEFAULT_SERVER_HOST, wsBase: '' };

  constructor() {
    try {
      this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf-8')) };
    } catch {
      /* 처음 실행 */
    }
    // 예전에 저장된 주소가 지금 규칙(https, 이 PC의 http만 예외)에 맞지 않으면 기본 서버로 되돌리고 세션은 버린다
    if (normalizeHost(this.data.host) !== this.data.host) {
      this.data.host = DEFAULT_SERVER_HOST;
      delete this.data.session;
      delete this.data.wsDetected;
    }
    if (this.data.apiHost && normalizeHost(this.data.apiHost) !== this.data.apiHost) delete this.data.apiHost;
  }

  save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch {
      /* 저장 실패는 무시 (다음 실행에 다시 로그인) */
    }
  }

  /** 저장된 로그인 세션을 푼다. 풀 수 없으면(다른 PC·다른 사용자) null */
  readSession(): StoredSession | null {
    if (!this.data.session) return null;
    try {
      const buf = Buffer.from(this.data.session, 'base64');
      return JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString());
    } catch {
      return null;
    }
  }

  /** 로그인 세션을 암호화해 저장한다. null이면 지운다 */
  writeSession(s: StoredSession | null) {
    if (!s) delete this.data.session;
    else {
      const raw = JSON.stringify(s);
      this.data.session = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(raw).toString('base64') : Buffer.from(raw).toString('base64');
    }
    this.save();
  }
}
