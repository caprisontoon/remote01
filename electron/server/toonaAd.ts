// 투네애드(광고) 서비스 약관 동의/거절 — 기존 앱 mediaModule.agreeDonateAD → requestMakeArea를 옮겼다.
// 화면의 투네애드 약관 팝업이 server.toonaAdAgree로 부르고, ToonaServer.toonaAdAgree가 이 함수를 쓴다.
//
// 광고 서버는 투네이션 서버와 따로 있다 (주소 규칙: endpoints.ts의 toonaAdHost).
//  1. GET {광고 서버}/system/pubkey 로 광고 서버 공개키를 받는다.
//  2. 빈 creatorHash("")를 tweetnacl box(공개키 암호)로 암호화해 {MSG, PUB, NOC}를 base64로 묶어 Toonad-Creator 헤더에 넣는다.
//  3. PUT {광고 서버}/creator/area?agree=Y|N, Toonad-Linktag 헤더. 응답 ErrorCode 200이면 성공.
// 쿠키·로그인 토큰은 보내지 않는다 (기존 앱도 보내지 않았다).
import { net } from 'electron';
import nacl from 'tweetnacl';
import type { RecordFn } from './activityLog';
import { sendRequest } from '../netUtil';

export async function agreeToonaAd(o: { adHost: string; linktag: string; agree: boolean; record: RecordFn }): Promise<{ ok: boolean; error?: string }> {
  const { adHost, record } = o;
  // 15초 안에 응답이 없으면 실패로 끝낸다 (중간에 끊겨도 반드시 끝난다)
  const send = async (method: 'GET' | 'PUT', url: string, headers: Record<string, string> = {}) => {
    const req = net.request({ url, method });
    for (const [k, v] of Object.entries(headers)) req.setHeader(k, v);
    const r = await sendRequest(req, 15_000);
    return { status: r.status, text: r.body.toString('utf-8') };
  };
  try {
    const pk = await send('GET', `${adHost}/system/pubkey`);
    record('http', `GET ${adHost}/system/pubkey → ${pk.status}`);
    if (pk.status !== 200 || !pk.text.trim()) return { ok: false, error: `광고 서버 공개키를 받지 못했습니다 (HTTP ${pk.status})` };
    const keys = nacl.box.keyPair();
    const nonce = nacl.randomBytes(24);
    const msg = new TextEncoder().encode(JSON.stringify(''));
    const box = nacl.box(msg, nonce, new Uint8Array(Buffer.from(pk.text.trim(), 'base64')), keys.secretKey);
    const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
    const creator = Buffer.from(JSON.stringify({ MSG: b64(box), PUB: b64(keys.publicKey), NOC: b64(nonce) }), 'utf-8').toString('base64');
    const url = `${adHost}/creator/area?agree=${o.agree ? 'Y' : 'N'}`;
    const r = await send('PUT', url, { 'Toonad-Creator': creator, 'Toonad-Linktag': o.linktag });
    let body: unknown = r.text;
    try {
      body = JSON.parse(r.text);
    } catch {
      /* 문자열 그대로 */
    }
    record('http', `PUT ${url} → ${r.status}`, body);
    const code = Number((body as { ErrorCode?: unknown } | null)?.ErrorCode);
    return r.status < 400 && code === 200 ? { ok: true } : { ok: false, error: `HTTP ${r.status}${Number.isFinite(code) ? `, ErrorCode ${code}` : ''}` };
  } catch (e) {
    record('info', `투네애드 약관 요청 실패: ${(e as Error).message}`);
    return { ok: false, error: (e as Error).message };
  }
}
