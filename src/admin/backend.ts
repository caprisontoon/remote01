// 관리자 웹이 데이터를 받는 곳. 지금은 목업(api/adminMock.ts — localStorage가 서버 역할)이다.
import type { AdminBackend } from '../api/admin';
import { MockAdminBackend } from '../api/adminMock';

/** 관리자 웹이 쓰는 서버. 실서버 연동 시 이 한 줄만 바꾼다. */
export const admin: AdminBackend = new MockAdminBackend();
