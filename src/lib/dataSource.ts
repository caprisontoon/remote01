// 데이터 연결: 목업(체험용 가상 데이터) 또는 투네이션 서버(설치형 전용).
// 바꾸면 앱을 다시 불러온다 (메인 창의 백엔드가 처음 한 번 정해지기 때문).
import { desktop } from '../platform';

export type DataSource = 'mock' | 'server';
const KEY = 'toona.dataSource';

function read(): DataSource {
  try {
    return localStorage.getItem(KEY) === 'server' ? 'server' : 'mock';
  } catch {
    return 'mock';
  }
}

/** 서버 연동은 설치형에서만 된다 (웹은 투네이션 서버가 다른 사이트의 요청을 막는다) */
export const canUseServer = !!desktop?.server;
export const dataSource: DataSource = canUseServer ? read() : 'mock';

export function switchDataSource(next: DataSource) {
  try {
    localStorage.setItem(KEY, next);
    // 목업의 '로그인 상태 유지'가 서버 모드로 넘어가지 않게 한다
    localStorage.removeItem('toona.keepLogin');
  } catch {
    /* noop */
  }
  location.reload();
}
