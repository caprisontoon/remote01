// toonaServer.ts(1단계 서버 응답 변환·명령 매핑·재생 중인 알림 맞추기) 단위 테스트
import { describe, expect, it } from 'vitest';
import { initialData } from './mock';
import {
  alertItemToDonation,
  alertListToDonations,
  bannersFrom,
  configToState,
  decodeReplayData,
  decodeText,
  fillPath,
  findSocketBase,
  kindOf,
  maskSecrets,
  isProductionHost,
  parseControllerUrl,
  parseLoginSession,
  remotePacketToState,
  replayTypeOf,
  crewText,
  socketToDonation,
  socketUrl,
  tickToMs,
  noticesFrom,
  matchByArrival,
  matchFromQueue,
  playingDonationId,
  replayDonateTime,
  sameAlert,
  wallImageOf,
} from './toonaServer';

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TICK = (ms: number) => String(ms * 1e4 + 621355968e9);

describe('값 변환', () => {
  it('.NET 틱을 밀리초로', () => {
    const ms = Date.UTC(2026, 11, 3, 1, 2, 3);
    expect(tickToMs(TICK(ms))).toBe(ms);
    expect(tickToMs(ms)).toBe(ms);
  });
  it('특수문자 표기를 되돌린다', () => {
    expect(decodeText('$1b$2안녕$3$0')).toBe('<b>안녕&$');
  });
  it('replay_data(base64url JSON)', () => {
    expect(decodeReplayData(b64url({ code_ex: 300, video_info: { title: '영상' } }))).toEqual({ code_ex: 300, video_info: { title: '영상' } });
    expect(decodeReplayData('!!!')).toBeNull();
  });
  it('경로 채우기', () => {
    expect(fillPath('/a/{hash}/{type}', { hash: 'h1', type: 2 })).toBe('/a/h1/2');
  });
});

describe('후원 종류', () => {
  it('code_ex 우선, 없으면 알림 code', () => {
    expect(kindOf(1600)).toBe('crew');
    expect(kindOf(701)).toBe('draw');
    expect(kindOf(1301)).toBe('play');
    expect(kindOf(undefined, 109)).toBe('ytSuperchat');
    expect(kindOf(undefined, 141)).toBe('chzzkCheese');
  });
  it('다시 재생 type', () => {
    expect(replayTypeOf({ code_ex: 100 })).toBe(1);
    expect(replayTypeOf({ code_ex: 1120 })).toBe(2);
    expect(replayTypeOf({ code_ex: 2200 })).toBeNull();
  });
});

describe('알림 목록', () => {
  it('목록 항목 → 후원', () => {
    const ms = Date.UTC(2026, 0, 1);
    const d = alertItemToDonation({
      time: TICK(ms),
      alert_type: 300,
      cash: 5000,
      name: '시청자$1',
      acc: 'viewer01@gmail.com',
      message: '보고 가요',
      replay_data: b64url({ code_ex: 300, video_info: { title: '노래', thumbnail: { medium: 'http://t' }, type: 'youtube' } }),
    });
    expect(d).toMatchObject({ kind: 'video', nickname: '시청자<', cash: 5000, createdAt: ms, text: '보고 가요', title: '노래', thumbnail: 'http://t', account: 'view***@gmail.com' });
    expect(d.server).toMatchObject({ time: TICK(ms), replay: 1, acc: 'viewer01@gmail.com' });
  });
  it('list가 없으면 빈 목록', () => {
    expect(alertListToDonations({})).toEqual([]);
    expect(alertListToDonations({ list: [{ time: '1', alert_type: 100, name: 'a' }] })).toHaveLength(1);
  });
});

describe('웹소켓 메시지', () => {
  it('후원 알림(101)', () => {
    const d = socketToDonation({ code: 101, code_ex: 100, time: TICK(1000), content: { name: '닉', account: 'abc', amount: 1000, message: '하이' } });
    expect(d).toMatchObject({ kind: 'text', nickname: '닉', cash: 1000, text: '하이' });
  });
  it('치지직 치즈는 count가 금액', () => {
    expect(socketToDonation({ code: 141, content: { name: 'a', count: 300 } })?.cash).toBe(300);
  });
  it('설정 변경·진행 메시지는 후원이 아니다', () => {
    expect(socketToDonation({ code: 206, remote: 1, value: 1 })).toBeNull();
    expect(socketToDonation({ code: 101, content: { luckybox: {} } })).toBeNull();
    expect(socketToDonation({ code: 999, content: { name: 'x' } })).toBeNull();
  });
});

describe('리모컨 설정', () => {
  it('controller_conf → 상태', () => {
    const cur = initialData(0);
    const s = configToState(
      { data: { alert_pause: 1, tts_volume: 30, recorder_volume: 40, roulette_v2_volume: 20, enabled_tts: 0, enabled_roulette: 0, enabled_roulette_v2: 1, disabled_donation: 1, twitch_cheer: 0, video_hide: 1 } },
      cur,
    );
    expect(s.paused?.alert).toBe(true);
    expect(s.volume).toMatchObject({ tts: 30, voice: 40, draw: 20, video: cur.volume.video });
    expect(s.usage).toMatchObject({ text: false, roulette: true, mini: cur.usage.mini });
    expect(s.usageMaster).toBe(false);
    expect(s.alerts?.twitchBits).toBe(false);
    expect(s.video).toEqual({ autoplay: cur.video.autoplay, audioOnly: true });
  });
  it('원격 패킷 → 상태', () => {
    const cur = initialData(0);
    expect(remotePacketToState(206, 1, cur)?.paused?.alert).toBe(true);
    expect(remotePacketToState(210, 15, cur)?.volume?.tts).toBe(15);
    expect(remotePacketToState(230, 1, cur)?.usageMaster).toBe(false);
    expect(remotePacketToState(1002, 0, cur)?.usage?.crew).toBe(false);
    expect(remotePacketToState(12345, 1, cur)).toBeNull();
  });
});

describe('로그인·접속', () => {
  it('세션 응답', () => {
    expect(parseLoginSession({ hash: 'h', linktag: 'l', toonnation_api_jwt: 'j' })).toEqual({ hash: 'h', linktag: 'l', jwt: 'j', method: 'web' });
    expect(parseLoginSession('<html>')).toBeNull();
  });
  it('웹 리모컨 주소', () => {
    expect(parseControllerUrl('https://dev.toon.at/widget/controller/abcDEF123456')).toEqual({ host: 'https://dev.toon.at', hash: 'abcDEF123456' });
    expect(parseControllerUrl(' toon.at/widget/controller/abcDEF123456/ ')).toEqual({ host: 'https://toon.at', hash: 'abcDEF123456' });
    expect(parseControllerUrl('https://toon.at/widget/alertbox/abcDEF123456')).toBeNull();
    expect(parseControllerUrl('아무 글자')).toBeNull();
    expect(isProductionHost('https://toon.at')).toBe(true);
    expect(isProductionHost('https://dev.toon.at')).toBe(false);
  });
  it('웹소켓 주소', () => {
    const url = socketUrl('wss://ws.example/', 'HASH');
    expect(JSON.parse(Buffer.from(url.split('/').pop()!, 'base64').toString())).toEqual({ auth: 'HASH', service: 'alertcontroller' });
    expect(findSocketBase('a "wss://irc-ws.chat.twitch.tv" b "wss://dev-ws.toon.at/x"')).toBe('wss://dev-ws.toon.at');
  });
  it('기록에서 비밀값을 가린다', () => {
    expect(maskSecrets('/x/ABCDEFGH/y', ['ABCDEFGH'])).toBe('/x/ABC…(가림)/y');
  });
});


describe('벽지 카드 이미지 (wallImageOf)', () => {
  it('extra_image가 있으면 그대로', () => {
    expect(wallImageOf({ extra_image: 'EXTRA' }, 100)).toMatchObject({ extraImage: 'EXTRA' });
  });
  it('시그니처: extra_image가 없으면 Signatures[0] 이미지 (주소면 파일 이름만)', () => {
    expect(wallImageOf({ signature_name: '하트', signature: { Signatures: [{ Name: '하트', Thumbnail: 'SIGHASH' }] } }, 1400)).toMatchObject({ signatureImage: 'SIGHASH', signatureNoThumb: false });
    expect(wallImageOf({ signature: { Signatures: [{ Thumbnail: 'https://cache.cdn.toona.xyz/dev/uploaded/__signature__/ABC.img?v=1' }] } }, 1400)?.signatureImage).toBe('ABC');
    expect(wallImageOf({ signature: { Signatures: [{ Name: 'x' }] } }, 1400)?.signatureNoThumb).toBe(true);
  });
  it('크루 시그니처', () => {
    expect(wallImageOf({ crew: { crew_donation_type: 'SIGNATURE', signature: { Signatures: [{ Thumbnail: 'CREWSIG' }] } } }, 1600)).toMatchObject({ signatureImage: 'CREWSIG', crewSignature: true });
  });
  it('이미지 정보가 없으면 없음', () => {
    expect(wallImageOf({ code: 1, image: null }, 100)?.extraImage).toBeUndefined();
    expect(wallImageOf(null, 100)).toBeUndefined();
  });
});

describe('공지 (GET /service/notice)', () => {
  it('배열 [{time, date, title, link}] → 공지 목록', () => {
    const list = noticesFrom([
      { time: 1767225600, date: '2026-01-01', title: '[점검] 1월 2일 임시 점검 안내', link: 'https://help.toon.at/hc/ko/articles/1' },
      { date: '2025-12-30', title: '[정산] 정산 신청 마감 3일전 입니다.', link: '/notice/2' },
      { title: '' },
    ], 'https://dev.toon.at');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ title: '[점검] 1월 2일 임시 점검 안내', url: 'https://help.toon.at/hc/ko/articles/1', createdAt: 1767225600000 });
    expect(list[1].url).toBe('https://dev.toon.at/notice/2');
    expect(list[1].createdAt).toBe(new Date('2025-12-30T00:00:00').getTime());
  });
  it('{list:[…]} 모양도 읽는다, 아니면 빈 목록', () => {
    expect(noticesFrom({ list: [{ title: 'a', link: 'x' }] }, 'https://toon.at')).toHaveLength(1);
    expect(noticesFrom(null, 'https://toon.at')).toEqual([]);
  });
});

describe('재생 중인 후원 (통합 알림창 → 후원 id)', () => {
  const list = [{ id: 'a', server: { time: '639000000000010001' } }, { id: 'b', server: { time: '639000000000020002' } }];
  const base = { time: '', donateTime: '', replayData: '', code: 101, codeEx: 100, name: 'n', amount: 1000, codeName: 'donation' };
  it('donate_time → time 순서로 같은 시각 키의 후원을 찾는다', () => {
    expect(playingDonationId({ ...base, donateTime: '639000000000020002', time: '639000000000090009' }, list)).toBe('b');
    expect(playingDonationId({ ...base, time: '639000000000010001' }, list)).toBe('a');
  });
  it('replay_data.donate_time도 본다, 없으면 null', () => {
    const rd = Buffer.from(JSON.stringify({ donate_time: 12345 })).toString('base64');
    expect(playingDonationId({ ...base, replayData: rd, time: 'x' }, [...list, { id: 'c', server: { time: '12345' } }])).toBe('c');
    expect(playingDonationId({ ...base, time: 'zzz' }, list)).toBeNull();
  });
});

describe('광고 팝업 배너 (banner/get/list)', () => {
  it('code 200이면 data의 모든 그룹을 이어 붙이고 image_path·banner_link만 쓴다', () => {
    expect(bannersFrom({ code: 200, data: { top: [{ image_path: 'a.png', banner_link: 'https://x' }], etc: [{ image_path: 'b.png' }, { banner_link: 'no-image' }] } })).toEqual([
      { image: 'a.png', url: 'https://x' },
      { image: 'b.png', url: '' },
    ]);
    expect(bannersFrom({ code: 500, data: {} })).toEqual([]);
    expect(bannersFrom(null)).toEqual([]);
  });
});

describe('재생 중인 후원 매칭 보강', () => {
  const base = { time: '', donateTime: '', replayData: '', code: 101, codeEx: 700, name: '룰렛러', amount: 1000, codeName: 'donation' };
  it('18자리 틱의 끝자리가 바뀌어도(숫자로 읽힘) 같은 후원', () => {
    const list = [{ id: 'r1', server: { time: '639319697403044180' } }];
    expect(playingDonationId({ ...base, donateTime: String(639319697403044180) }, list)).toBe('r1');
  });
});

describe('재생 중인 후원: 실제 알림창 패킷에는 시각이 없어 받은 순서로 맞춘다', () => {
  const p = { time: '', donateTime: '', replayData: '', code: 101, codeEx: 700, name: 'dm', amount: 1000, codeName: 'donation' };
  const ds = [
    { id: 'old', nickname: 'dm', cash: 1000, server: { code: 700 } }, // 알림창을 열기 전 받은 후원 (줄에 없음)
    { id: 'a', nickname: 'dm', cash: 1000, server: { code: 700 } },
    { id: 't', nickname: 'dm', cash: 1000, server: { code: 100 } },
    { id: 'b', nickname: 'dm', cash: 1000, server: { code: 700 } },
  ];
  it('줄 앞에서부터 같은 알림(종류·후원자·금액)인 첫 후원, 앞의 것은 줄에서 뺀다', () => {
    const r1 = matchFromQueue(['a', 't', 'b'], ds, p);
    expect(r1).toEqual({ id: 'a', queue: ['t', 'b'] });
    const r2 = matchFromQueue(r1.queue, ds, p);
    expect(r2).toEqual({ id: 'b', queue: [] }); // 텍스트(t)는 알림창이 건너뜀
    expect(matchFromQueue(['t'], ds, { ...p, codeEx: 100 })).toEqual({ id: 't', queue: [] });
  });
  it('줄에 없으면(알림창을 열기 전 후원) 고르지 않는다', () => {
    expect(matchFromQueue([], ds, p)).toEqual({ id: null, queue: [] });
    expect(matchFromQueue(['t'], ds, p)).toEqual({ id: null, queue: ['t'] });
  });
});

describe('재생 중인 후원: 알림창이 받은 시각으로 맞춘다 (같은 후원 연타 + 스킵)', () => {
  const p = { time: '', donateTime: '', replayData: '', code: 101, codeEx: 100, name: 'dm', amount: 1000, codeName: 'donation' };
  const ids = ['t1', 't2', 't3', 't4', 't5'];
  const ds = [...ids.map((id) => ({ id, nickname: 'dm', cash: 1000, server: { code: 100 } })), { id: 'r1', nickname: 'dm', cash: 1000, server: { code: 700 } }];
  // 리모컨이 받은 시각: 1초 간격 (r1은 t3과 거의 같은 때)
  const arrivals = [...ids.map((id, i) => ({ id, at: 10_000 + i * 1000 })), { id: 'r1', at: 12_050 }];
  it('받은 시각이 가장 가까운 같은 알림 (스킵으로 t2·t3을 건너뛰어도 t4를 정확히)', () => {
    expect(matchByArrival(arrivals, ds, { ...p, arrivedAt: 10_040 })).toBe('t1');
    expect(matchByArrival(arrivals, ds, { ...p, arrivedAt: 13_030 })).toBe('t4');
    expect(matchByArrival(arrivals, ds, { ...p, arrivedAt: 13_980 })).toBe('t5');
    // 종류가 다르면 시각이 가까워도 고르지 않는다
    expect(matchByArrival(arrivals, ds, { ...p, codeEx: 700, arrivedAt: 12_000 })).toBe('r1');
  });
  it('받은 시각이 없거나 너무 멀면 null', () => {
    expect(matchByArrival(arrivals, ds, p)).toBeNull();
    expect(matchByArrival(arrivals, ds, { ...p, arrivedAt: 60_000 })).toBeNull();
  });
});

describe('18자리 시각 키는 글자 그대로 (숫자로 읽으면 끝자리가 바뀐다)', () => {
  // replay_data 원본 JSON에 숫자로 들어 있는 donate_time
  const rawB64 = (json: string) => Buffer.from(json).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rd = rawB64('{"code_ex":100,"donate_time":639319697403044183}');
  it('replay_data 글자에서 donate_time을 꺼낸다', () => {
    expect(String(639319697403044183)).not.toBe('639319697403044183'); // 숫자로 읽으면 이렇게 바뀐다
    expect(replayDonateTime(rd)).toBe('639319697403044183');
    expect(replayDonateTime(rawB64('{"donate_time":"639319697403044183"}'))).toBe('639319697403044183');
    expect(replayDonateTime('!!!')).toBeUndefined();
  });
  it('웹소켓 후원: 숫자 donate_time 대신 replay_data 글자를 쓴다 (id·다시 재생 시각)', () => {
    const d = socketToDonation({ code: 101, code_ex: 100, donate_time: 639319697403044183, replay_data: rd, content: { name: '닉', account: 'abc', amount: 1000 } });
    expect(d?.server.time).toBe('639319697403044183');
    expect(d?.id).toBe('srv-639319697403044183-abc');
  });
  it('맨 위 글자 시각이 있으면 그것을 쓰고, 2^53을 넘는 숫자뿐이면 시각 키를 비운다', () => {
    expect(socketToDonation({ code: 101, code_ex: 100, donate_time: '639319697403044183', time: 639319697403044183, content: { name: 'a', amount: 1 } })?.server.time).toBe('639319697403044183');
    const d = socketToDonation({ code: 101, code_ex: 100, time: 639319697403044183, content: { name: 'a', account: 'x', amount: 1 } });
    expect(d?.server.time).toBe('');
    expect(d?.createdAt).toBe(tickToMs(639319697403044183)); // 표시 시각은 밀리초면 충분
  });
  it('알림 목록: 숫자 time이면 replay_data의 donate_time 글자', () => {
    const d = alertItemToDonation({ time: 639319697403044183, alert_type: 100, name: 'a', acc: 'x', replay_data: rd });
    expect(d.server.time).toBe('639319697403044183');
  });
});

describe('같은 알림인지 (sameAlert): code_ex가 0인 플랫폼 알림은 code로 종류를 본다', () => {
  const p = { time: '', donateTime: '', replayData: '', code: 107, codeEx: 0, name: 'twitchuser', amount: 0, codeName: 'bits' };
  it('같은 이름의 팔로우(103)와 비트(107)를 섞지 않는다', () => {
    expect(sameAlert({ id: 'f', nickname: 'twitchuser', cash: 0, server: { code: 103 } }, p)).toBe(false);
    expect(sameAlert({ id: 'b', nickname: 'twitchuser', cash: 0, server: { code: 107 } }, p)).toBe(true);
    const ds = [{ id: 'f', nickname: 'twitchuser', cash: 0, server: { code: 103 } }, { id: 'b', nickname: 'twitchuser', cash: 0, server: { code: 107 } }];
    expect(matchFromQueue(['f', 'b'], ds, p)).toEqual({ id: 'b', queue: [] });
  });
});

describe('크루 후원 (2.17.22)', () => {
  it('텍스트가 아니라 크루로 표시하고 멤버 이름을 앞에 붙인다', () => {
    const d = socketToDonation({ code: 101, code_ex: 1600, time: TICK(1000), content: { name: '닉', account: 'a', amount: 5000, message: '화이팅', crew: { memberName: '멤버', crew_donation_type: 'TEXT' } } });
    expect(d).toMatchObject({ kind: 'crew', text: '[멤버] 화이팅' });
  });
  it('메시지에 이미 멤버 이름이 있으면 두 번 붙이지 않는다', () => {
    expect(crewText({ memberName: '멤버' }, '[멤버] 화이팅')).toBe('[멤버] 화이팅');
    expect(crewText({ memberName: '멤버' }, '')).toBe('[멤버]');
    expect(crewText(undefined, '화이팅')).toBe('화이팅');
  });
});
