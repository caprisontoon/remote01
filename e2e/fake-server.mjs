// 가짜 투네이션 개발 서버 (E2E 테스트 전용)
//
// 설치형 리모컨(Electron)이 실제 투네이션 서버(dev.toon.at)에 붙었을 때와 같은 흐름을 사내망·계정 없이 확인하려고 만든 서버다.
// 경로와 응답 모양은 기존 앱이 실제로 주고받던 것을 흉내 낸다. 데이터는 전부 고정된 가짜 값이다.
//
// 흉내 내는 것
//   - 로그인: /streamer/login(가짜 로그인 화면, #go 버튼) → /login-submit → 쿠키 sid=OK → /service/login/session
//   - 후원 목록·설정·차단 목록·공지·퀘스트·럭키박스·플레이박스·투표·뽑기판(v2)·투네애드·게임 후원·치지직 이모티콘
//   - 리모컨 명령(/streamer/submit/...): 받으면 { result: 'ok' }, 일부는 웹소켓으로 메아리(다른 기기 반영)를 보낸다
//   - 크루 후원(/crewdonation/...): 방송 시작·종료·점수 조정, 토큰 만료(401) 흉내
//   - 시작 팝업: 광고 배너 · 투네애드 약관 동의(광고 서버 암호 헤더 복호화) · 기프트 도착 · 7일 동안 열지 않음
//   - 벽지 관리 요청
//   - 웹소켓: 실시간 알림(/<base64 인증>) · 트위치 채팅(IRC, /irc)
//   - 가짜 통합 알림창 페이지 3종 (/widget/alertbox/KEY123 · LIVE2 · LIVEQ): 지금 재생 중인 알림을 리모컨이 읽어 가는지 확인용
//
// 테스트 조종용 주소 (/__로 시작, 요청 기록 /__log에는 남지 않는다)
//   /__log                  지금까지 받은 요청 기록 [{ method, path, body, auth, cookie }] (웹소켓은 method 'WS'·'IRC')
//   /__push?k=...           웹소켓으로 패킷 보내기
//                             k=donation  실시간 후원 1건 (LIVE2·LIVEQ 알림창 대기열에도 넣는다)
//                             k=remote&code=210&value=12  다른 기기에서 바꾼 리모컨 설정
//                             k=video     수락 대기 영상 후원    k=painting  그림 후원
//                             k=chat      트위치 채팅 1줄 (IRC)  k=kick      서버가 연결을 4001로 끊음(강제 로그아웃)
//   /__crewlive?on=0|1      크루 방송 중 여부 (크리에이터 페이지에서 방송을 시작·종료한 것처럼)
//   /__jwt?v=TOKEN          서버 토큰을 바꾼다. 이후 크루 요청은 새 토큰이 아니면 401
//   /__popups?on=0|1        시작 팝업(광고·약관·기프트 도착) 켜기/끄기 (기본: 끔)
//   /__pop                  팝업 관련으로 받은 요청 { agree, alertChange, block }
//   /__aboxskip             LIVE2 알림창에서 지금 알림을 스킵(다음으로)
//   /__aboxskips            지금까지 스킵 횟수
//   /__aboxnext             LIVE2·LIVEQ 알림창이 다음에 재생할 알림을 가져간다 (알림창 페이지가 부른다)
//   /__aboxnow?t= · /__aboxget   알림창이 지금 재생 중인 후원 시각(틱)을 알린다 / 테스트가 읽는다
//   /__wp · /__wpconf       벽지 상태 보기 / 벽지 설정 변경 패킷(480) 보내기
//   /__lazy · /__lazycount  세션 쿠키를 늦게 만드는 서버 흉내(재현용) / 그때 로그인 횟수
//   /__lag?n=&json=&nocreator=&clobber=   로그인 직후 세션 응답 지연·실패 흉내(재현용)
//   /__sawauth              /service/login/session 요청의 Authorization 헤더 기록
//
// 실행
//   테스트 실행기(e2e/run.mjs)가 테스트마다 새로 띄우므로 보통은 직접 실행할 일이 없다.
//   손으로 확인하려면: node e2e/fake-server.mjs  (포트 4555)
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import LZ from 'lz-string';
import nacl from 'tweetnacl';

export const FAKE_PORT = 4555;
/** 가짜 서버가 로그인 후 돌려주는 값. 테스트에서 "기록에 새지 않았는지" 확인할 때 쓴다 */
export const HASH = 'HASH1234567';
export const JWT = 'JWTTOKEN123';

/** 밀리초 → .NET 틱(문자열). 투네이션 서버는 후원 시각을 틱으로 준다 */
const TICK = (ms) => String(ms * 1e4 + 621355968e9);
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const iso = (ms) => new Date(ms).toISOString();
const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
/** 이 PC 시간대 기준 YYYY-MM-DD */
const ymd = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

/**
 * 가짜 서버를 띄운다. 상태(후원 목록, 퀘스트 진행 등)는 띄울 때마다 새로 만든다.
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export function startFakeServer({ port = FAKE_PORT } = {}) {
  const BASE = `http://127.0.0.1:${port}`;
  const now = Date.now();
  /** 테스트 조종용 상태 (/__lazy, /__lag, /__jwt 등이 바꾼다) */
  const S = {};
  const log = [];

  // ---------------------------------------------------------------- 고정 데이터
  const list = [
    { time: TICK(now - 60000), alert_type: 100, cash: 1000, name: '개발시청자$1A$2', acc: 'viewer01@gmail.com', message: '첫 후원입니다 #emote:25 {:ok_1:}', replay_data: b64url({ code: 101, code_ex: 100 }) },
    { time: TICK(now - 120000), alert_type: 300, cash: 5000, name: '영상러', acc: 'video99@naver.com', message: '이 노래 틀어 주세요', replay_data: b64url({ code_ex: 300, video_info: { title: '테스트 영상', thumbnail: { medium: '' }, type: 'youtube' } }) },
    { time: TICK(now - 150000), alert_type: 1400, cash: 5000, name: '시그니처러', acc: 'sig@x.com', message: '하트', replay_data: b64url({ code: 101, code_ex: 1400, image: null, signature_name: '하트', signature: { Signatures: [{ Name: '하트', Thumbnail: 'SIGTHUMB1' }] } }) },
    { time: TICK(now - 180000), alert_type: 1120, cash: 3000, name: 'YT후원자', acc: 'yt-user', message: '슈퍼챗!', replay_data: b64url({ code_ex: 1120 }) },
  ];
  const conf = { data: { alert_pause: 0, tts_volume: 31, video_volume: 62, recorder_volume: 44, roulette_volume: 50, luckybox_volume: 70, playbox_volume: 80, roulette_v2_volume: 20, enabled_tts: 1, enabled_mini: 0, enabled_recorder: 1, enabled_mediashare: 1, enabled_roulette: 1, enabled_roulette_v2: 1, enabled_quest: 1, enabled_painting: 0, enabled_gift: 1, enabled_luckybox: 1, enabled_playbox: 1, enabled_signature: 1, enabled_game: 0, enabled_crew: 0, donation: 1, twitch_cheer: 0, twitch_subs: 1, youtube_schat: 1, youtube_sponsor: 1, chzzk_subs: 1, chzzk_donation: 1, twitch_subgift: 1, twitch_subgiftone: 1, twitch_raid: 1, advertise_alert: 1, video_autoplay: 1, video_hide: 0, disabled_donation: 0 } };
  // 공지: 첫 항목 = 상단 공지. time은 초 단위, date는 같은 날의 YYYY-MM-DD
  const notices = [
    { time: Math.floor(now / 1000), title: '[안내] 2026년 12월 고객센터 휴무 안내', link: 'https://help.toon.at/notice/101' },
    { time: Math.floor(now / 1000) - 86400, title: '[정산] 정산 신청 마감 3일전 입니다.', link: 'https://help.toon.at/notice/100' },
    { time: Math.floor(now / 1000) - 2 * 86400, title: '[점검] 12월 2일(화) 긴급 점검 안내', link: 'https://help.toon.at/notice/99' },
  ].map((n) => ({ ...n, date: ymd(n.time * 1000) }));
  let quest = { quest_id: 7, state: 1, quest_title: '노래 한 곡 부르기', bounty: 5000, duration: 300, time_created: iso(now - 30000), time_accepted: null, extra_quest_account: 'quest01@gmail.com', extra_quest_nickname: '퀘스트러', self_control: 1 };
  let lucky = { luckybox_id: 3, state: 1, time_created: iso(now - 10000), duration: 600, box_count: 4, bounty: 3000, extra_luckybox_donate_name: '럭키러', extra_luckybox_account: 'lucky@x.com' };
  let play = { code: 251, code_ex: 1301, content: { account: 'play@x.com', amount: 2000, name: '플레이어', playbox: { playbox_id: 9, state: 1, playbox_type: 1, playbox_question: '리모컨 출시 연도는?', playbox_hint: ['2015', '2016', '2017'], playbox_word_count: 0, playbox_chance: 1, duration: 600, time_created_number: now - 5000 } } };
  let vote = { hash: 'vote1', info: { title_text: '오늘 점심', duration: 600, price: 1000, freetickets: 1, items: ['짜장면', '짬뽕'], reserve: false, reserve_time: utc(now) }, duration: 600, time_start: utc(now - 60000), time_finish: utc(now + 540000), time_pause: null };
  const rv2 = { roulette_v2_pending: [{ idx: 11, time: iso(now - 70000), donator_name: '뽑기왕', acc: 'draw@x.com', price: 1000, name: '럭키뽑기판', reward_name: '스티커', is_checked: 0 }], roulette_v2_remaining_list: [{ hash: 'b1', reward_name: '스티커', limit_count: 10, rewards_count: 3 }], roulette_v2_search_list: [{ hash: 'b1', name: '럭키뽑기판', is_expendable: 1 }], is_limit_over: false };
  const ads = [{ hash: 'ad1', Idx: 1, name: 1, cash_sum: 500, ad_title: '신작 게임 광고', ad_thumbnail: '', duration: 30, time: TICK(now - 20000), expire_ticks: 6e9, data_type: 2 }];
  let crewLive = true;
  const crewManage = { streamInfo: { streamId: 55, seasonId: 2, seasonName: '겨울 시즌', title: '크루 대전', cashUnit: 1000, pointUnit: 1, eventScoreMultiply: 2, eventContributionMultiply: 1, isScoreEvent: true, isTargetScore: true, targetScore: 50000 }, memberList: [{ memberId: 'm1', isOpen: true, position: '대장', nickname: '크루가', score: 120, contribution: 300 }, { memberId: 'm2', isOpen: true, position: '막내', nickname: '크루나', score: 40, contribution: 90 }] };
  const strokes = LZ.compressToBase64(JSON.stringify([{ x: 200, y: 200, color: '#ff0000', size: 40, isRoot: true }, { x: 1700, y: 900, color: '#ff0000', size: 40 }, { x: 960, y: 540, color: '#0000ff', size: 200, isRoot: true }]));
  const wp = { board_idx: 7, disabled: 0, conf: { layout: 0, basic_image: 1, wallpaper_image_list: [{ hash: 'IMG1', image_idx: 1 }], nickname_color: '#519CFF' }, wall_papers: [], saves: [], visible: [] };
  const P = { adKeys: nacl.box.keyPair(), agree: [], alertChange: [], block: [], blockCheckCode: 401 };

  // ---------------------------------------------------------------- 응답 도우미
  const ircSockets = new Set();
  const sockets = new Set();
  /** 실시간 알림 웹소켓에 붙은 모든 기기로 보낸다 */
  const send = (o) => sockets.forEach((s) => s.send(JSON.stringify(o)));
  const json = (res, o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const html = (res, body) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(body); };
  const crew = (res, result) => json(res, { statusCode: 200, result });

  // ---------------------------------------------------------------- HTTP
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const p = u.pathname;
      const cookie = req.headers.cookie ?? '';
      if (!p.startsWith('/__')) log.push({ method: req.method, path: p + u.search, body, auth: req.headers.authorization ?? '', cookie: cookie.includes('sid=OK') });

      // --- 로그인
      if (p === '/streamer/login') return html(res, '<!doctype html><meta charset=utf-8><title>투네이션 로그인(가짜)</title><form method=post action=/login-submit><input name=id value=dev><input name=pw type=password value=pw><button id=go>로그인</button></form>');
      if (p === '/service/login/payload') return json(res, { payload_twitch: 'ST-TW', payload_google: 'ST-GG', payload_mixer: 'ST-MX', payload_naver: 'ST-NV' });
      if (p === '/streamer/redirect') {
        const ok = ['ST-TW', 'ST-GG', 'ST-NV'].includes(u.searchParams.get('state') ?? '') && u.searchParams.get('code') === 'OK';
        res.writeHead(302, ok ? { 'set-cookie': 'sid=OK; Path=/; HttpOnly', location: '/streamer/dashboard' } : { location: '/streamer/dashboard' });
        return res.end();
      }
      // 재현(lazysid): 서버 세션 쿠키 psid는 /service/login/session이 처음 만든다. psid 없이 로그인하면 서버 세션에 묶이지 않는다
      if (S.lazysid) {
        const psid = /psid=(\w+)/.exec(cookie)?.[1];
        if (p === '/login-submit') { if (psid) S.bound.add(psid); S.lazyLogins++; res.writeHead(302, { location: '/streamer/dashboard' }); return res.end(); }
        if (p === '/service/login/session') {
          if (!psid && S.skipfirst) { S.skipfirst = false; return json(res, {}); }
          if (!psid) { res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `psid=P${Date.now()}; Path=/; HttpOnly` }); return res.end('{}'); }
          return S.bound.has(psid) ? json(res, { hash: HASH, linktag: 'devtag', toonnation_api_jwt: JWT, acctwitch: '' }) : json(res, {});
        }
      }
      if (p === '/__lazy') { S.lazysid = u.searchParams.get('on') === '1'; S.skipfirst = u.searchParams.get('skipfirst') === '1'; S.bound = new Set(); S.lazyLogins = 0; return json(res, { ok: true }); }

      // --- 벽지 (기존 앱과 같은 요청: {code, message:"<JSON>"})
      if (p === `/dapi/streamer/get/wallpapers/${HASH}`) return json(res, { code: 200, message: JSON.stringify({ board_idx: wp.board_idx, disabled: wp.disabled, conf: wp.conf, wall_papers: wp.wall_papers, is_onair: false, onair_platform: 1, v: '' }) });
      if (p === `/dapi/streamer/wallpaper/update/${HASH}` && req.method === 'POST') {
        const data = JSON.parse(new URLSearchParams(body).get('data'));
        wp.saves.push(data);
        let idx = 1000 + wp.saves.length * 10;
        wp.wall_papers = [...data.wallpapers.filter((x) => !x.is_deleted), ...data.add_wallpapers.map((x) => ({ ...x, wall_paper_idx: idx++ }))].map(({ is_changed, is_deleted, origin_idx, offset, ...x }) => x);
        wp.disabled = data.disabled;
        return json(res, { code: 200, message: JSON.stringify({ wall_papers: wp.wall_papers }) });
      }
      if (p === `/dapi/streamer/wallpaper/update/visible/${HASH}` && req.method === 'POST') { const v = new URLSearchParams(body).get('disabled'); wp.visible.push(v); wp.disabled = Number(v); return json(res, { code: 200, message: 'ok' }); }
      if (p === '/__wp') return json(res, wp);
      if (p === '/__wpconf') { send({ code: 480, wall_paper_board_information: JSON.stringify({ conf: { ...wp.conf, layout: 2, text_box_color: '#223355' } }) }); return json(res, { ok: true }); }

      // --- 공지
      if (p === '/service/notice') return json(res, notices);

      // --- 가짜 통합 알림창 (리모컨이 "지금 재생 중인 후원"을 읽어 가는지 확인용)
      // KEY123: Vue처럼 .content-alertbox.__vue__.CurrentAlert.Object 에 지금 재생 중인 패킷을 둔다 (2초마다 다음 → 빈 시간)
      if (p === '/widget/alertbox/KEY123') {
        const seq = JSON.stringify([list[0].time, null, list[1].time, null]);
        return html(res, `<!doctype html><meta charset=utf-8><title>alertbox</title><div class="content-alertbox"></div><script>
          const seq = ${seq}; let i = 0; const el = document.querySelector('.content-alertbox');
          const vm = { manager: {}, CurrentAlert: null };
          el.__vue__ = vm;
          const step = () => { const t = seq[i % seq.length]; vm.CurrentAlert = t ? { CodeName: 'donation', Object: { code: 101, code_ex: 100, replay_data: btoa('{"code":101,"donate_time":' + t + ',"name":"x"}'), content: { name: 'x', amount: 1000 } } } : null; fetch('/__aboxnow?t=' + (t || '')); i++; };
          // 화면 그리기(requestAnimationFrame)로만 넘어간다 — 실제 알림창의 애니메이션처럼
          step(); let last = performance.now(); const loop = (t) => { if (t - last >= 2000) { last = t; step(); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
        </script>`);
      }
      if (p === '/__aboxskip') { S.aboxSkips = (S.aboxSkips ?? 0) + 1; return json(res, { ok: true }); }
      if (p === '/__aboxskips') return json(res, S.aboxSkips ?? 0);
      // LIVE2: 실제 알림창 구조를 흉내. manager.scheduleManager 대기열(맨 앞 = 지금 재생), 끝나거나 스킵하면 맨 앞을 빼고 1초 뒤 다음.
      // 스킵이 알림 사이(1초)에 오면 아직 보여 주지 않은 다음 알림을 버린다 (content_alertbox.js CleanupAlert → scheduleManager.skip)
      if (p === '/widget/alertbox/LIVE2') {
        return html(res, `<!doctype html><meta charset=utf-8><div class="content-alertbox"></div><script>
          const tOf = new WeakMap(); let token = 0, skips = 0;
          // 실제 구조: StoredQueueManager(values·shift·push·update) + ScheduleManager(queue·push·skip) + manager(CleanupAlert·Next)
          const store = { values: [], shift() { const e = this.values.shift(); this.update(); return e; }, push(...a) { this.values.push(...a); this.update(); return true; }, update() {}, get length() { return this.values.length; } };
          const sm = { queue: store, skipping: false,
            push(e) { this.queue.push(e); if (this.queue.length === 1 && !this.skipping) manager.FetchAlertData(); },
            unshift(e) { this.queue.values.unshift(e); },
            skip(t) { this.queue.shift(); this.skipping = true; setTimeout(() => { manager.FetchAlertData(); this.skipping = false; }, t); } };
          const manager = { pCurrentAlert: null, scheduleManager: sm, get CurrentAlert() { return this.pCurrentAlert; },
            FetchAlertData() { this.pCurrentAlert = null; const i = sm.queue.values[0]; if (!i) return; this.pCurrentAlert = { Object: i, CodeName: 'donation' }; fetch('/__aboxnow?t=' + tOf.get(i)); const my = ++token; setTimeout(() => my === token && this.CleanupAlert(), 2000); },
            CleanupAlert() { token++; this.pCurrentAlert = null; fetch('/__aboxnow?t='); sm.skip(1000); },
            Next() { this.CleanupAlert(); } };
          const vm = { manager, get CurrentAlert() { return manager.CurrentAlert; } };
          document.querySelector('.content-alertbox').__vue__ = vm;
          const cleanup = () => manager.Next();
          setInterval(async () => {
            const n = await (await fetch('/__aboxnext')).json();
            if (n) { const o = { code: 101, code_ex: n.code_ex, intercept: 0, content: { name: n.name, amount: n.amount }, tryCount: 0, confVersionOnQueue: 1 }; tOf.set(o, n.t); sm.push(o); }
            const k = await (await fetch('/__aboxskips')).json(); while (skips < k) { skips++; cleanup(); }
          }, 100);
        </script>`);
      }
      if (p === '/__aboxnext') { const n = (S.aboxQ ??= []).shift(); return json(res, n ?? null); }
      // LIVEQ: 실제 알림창처럼 받은 순서대로 재생, 패킷에는 시각이 없다 (code·code_ex·intercept·content·tryCount·confVersionOnQueue)
      if (p === '/widget/alertbox/LIVEQ') {
        return html(res, `<!doctype html><meta charset=utf-8><div class="content-alertbox"></div><script>
          const el = document.querySelector('.content-alertbox'); const vm = { manager: {}, CurrentAlert: null }; el.__vue__ = vm;
          let busy = false;
          setInterval(async () => {
            if (busy) return; const n = await (await fetch('/__aboxnext')).json(); if (!n) return; busy = true;
            vm.CurrentAlert = { CodeName: 'donation', Object: { code: 101, code_ex: n.code_ex, intercept: 0, content: { name: n.name, amount: n.amount }, tryCount: 0, confVersionOnQueue: 1 } };
            fetch('/__aboxnow?t=' + n.t);
            setTimeout(() => { vm.CurrentAlert = null; fetch('/__aboxnow?t='); setTimeout(() => (busy = false), 800); }, 2000);
          }, 300);
        </script>`);
      }
      if (p === '/__aboxnow') { S.aboxNow = u.searchParams.get('t'); return json(res, { ok: true }); }
      if (p === '/__aboxget') return json(res, { now: S.aboxNow ?? null });

      // --- 시작 팝업: 배너 · 투네애드 약관 · 기프트 도착 · 광고 서버(공개키·동의). /__popups?on=1 일 때만 뜬다
      if (p === '/__popups') { S.popupsOn = u.searchParams.get('on') === '1'; P.agree = []; P.alertChange = []; P.block = []; P.blockCheckCode = 401; return json(res, { ok: true }); }
      if (!S.popupsOn && (p === '/dapi/service/banner/get/list' || p.startsWith('/service/advertise/terms/popup/') || p.startsWith('/streamer/inventory/delivery/ready/'))) return json(res, p.startsWith('/dapi') ? { code: 200, data: {} } : p.includes('terms') ? { popup: false } : 0);
      if (p === '/dapi/service/banner/get/list') return json(res, { code: 200, data: { main: [{ image_path: `${BASE}/__img/banner1.png`, banner_link: 'https://toon.at/event/1' }, { image_path: `${BASE}/__img/banner2.png`, banner_link: 'https://toon.at/event/2' }] }, area: u.searchParams.get('area_name') });
      if (p.startsWith('/__img/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#3b6cf6"/><text x="320" y="190" font-size="40" text-anchor="middle" fill="#fff">${p.slice(7)}</text></svg>`); }
      if (p === `/service/advertise/terms/popup/${HASH}`) return json(res, { popup: true });
      if (p.startsWith(`/service/toonaad/alert/change/${HASH}/`)) { P.alertChange.push(p.split('/').pop()); return json(res, { code: 200 }); }
      if (p === '/system/pubkey') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(Buffer.from(P.adKeys.publicKey).toString('base64')); }
      if (p === '/creator/area' && req.method === 'PUT') {
        // 광고 서버 약관 동의: toonad-creator 헤더(nacl box로 암호화한 본문)를 풀어 기록한다
        let plain = null;
        try {
          const env = JSON.parse(Buffer.from(String(req.headers['toonad-creator'] ?? ''), 'base64').toString('utf-8'));
          const out = nacl.box.open(Buffer.from(env.MSG, 'base64'), Buffer.from(env.NOC, 'base64'), Buffer.from(env.PUB, 'base64'), P.adKeys.secretKey);
          plain = out ? Buffer.from(out).toString('utf-8') : null;
        } catch (e) { plain = 'ERR ' + e.message; }
        P.agree.push({ agree: u.searchParams.get('agree'), linktag: req.headers['toonad-linktag'], plain });
        return json(res, { ErrorCode: plain === '""' ? 200 : 400 });
      }
      if (p === `/streamer/inventory/delivery/ready/${HASH}`) return json(res, 3);
      if (p === `/streamer/expire_warn/${HASH}`) return json(res, 1);
      if (p === `/streamer/inventory/review/writeable/${HASH}`) return json(res, 2);
      if (p === `/streamer/popup/v1/check/block_period/${HASH}`) return json(res, { code: P.blockCheckCode });
      if (p === `/streamer/popup/v1/set/popup_block/${HASH}`) { P.block.push(u.searchParams.get('block_days')); P.blockCheckCode = 403; return json(res, { code: 200 }); }
      if (p === '/__pop') return json(res, { agree: P.agree, alertChange: P.alertChange, block: P.block });

      // --- 테스트 조종: 크루 방송 · 재현용 세션 문제
      if (p === '/__crewlive') { crewLive = u.searchParams.get('on') === '1'; return json(res, { ok: true, crewLive }); }
      if (p === '/__lazycount') return json(res, { logins: S.lazyLogins ?? 0 });
      if (p === '/login-submit') { S.loginAt = Date.now(); res.writeHead(302, { 'set-cookie': 'sid=OK; Path=/; HttpOnly', location: '/streamer/dashboard' }); return res.end(); }
      if (p === '/streamer/dashboard') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>dashboard</h1>'); }
      if (p === '/__lag') { S.lag = Number(u.searchParams.get('n') ?? 0); S.lagJson = u.searchParams.get('json') === '1'; S.nocreator = u.searchParams.get('nocreator') === '1'; S.clobber = u.searchParams.get('clobber') === '1'; S.sawAuth = []; return json(res, { ok: true }); }
      if (p === '/__sawauth') return json(res, S.sawAuth ?? []);

      // --- 로그인 세션 (/service/login/session): 쿠키 sid=OK 이면 hash·토큰을 준다
      if (p === '/service/login/session') {
        if (cookie.includes('sid=OK') && S.nocreator) return json(res, { linktag: '' });
        (S.sawAuth ??= []).push(req.headers.authorization ?? '');
        // 재현: 로그인 직후(0.8초 안) 세션을 물으면 막 만든 로그인 쿠키를 덮어써 로그인이 풀린다
        if (S.clobber && cookie.includes('sid=OK') && Date.now() - (S.loginAt ?? 0) < 800) { res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'sid=GONE; Path=/' }); return res.end('{}'); }
        if (cookie.includes('sid=OK') && S.lag > 0 && S.lagJson) { S.lag--; return json(res, { result: false, message: 'session not ready' }); }
        if (cookie.includes('sid=OK') && S.lag > 0) { S.lag--; return html(res, '<html>login</html>'); }
        return cookie.includes('sid=OK') ? json(res, { hash: HASH, linktag: 'devtag', toonnation_api_jwt: S.jwtNow ?? JWT, acctwitch: '' }) : html(res, '<html>login</html>');
      }

      // --- 리모컨 데이터
      if (p.startsWith('/dapi/fetch/streamingapp/v3/')) return json(res, { widget: { alert_controller: `${BASE}/widget/controller/${HASH}` }, donation_link: `${BASE}/donate/devtag` });
      if (p === `/service/alertlist/${HASH}`) return json(res, { list, voting: null });
      if (p === `/dapi/v2/configure/streamer/fetch/controller_conf/${HASH}`) return json(res, conf);
      if (p === `/service/blocklist/${HASH}`) return json(res, { list: [{ acc: 'blocked@x.com' }] });
      if (p === `/streamer/submit/alert/switch/${HASH}`) {
        const f = new URLSearchParams(body);
        const code = { alert_pause: 206, video_autoplay: 249, donation: 211, enabled_mini: 233 }[f.get('type')];
        if (code) setTimeout(() => send({ code, remote: 1, value: Number(f.get('on')) }), 100); // 모든 기기에 다시 보냄(메아리)
        return json(res, { result: 'ok' });
      }
      if (p === `/service/login/linked_accounts/${HASH}`) return json(res, { linked_accounts: [{ type: 1, account: 'https://www.twitch.tv/TestChan' }] });
      if (p === '/painting/1.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(strokes); }
      if (p === `/service/fetch/gamedonation/${HASH}`) return json(res, { code: 200, data: [{ donationId: 77, displayName: '게임러', donatorAccount: 'game@x.com', amount: 15000, applicationName: '1', characterServerName: '1서버', characterName: '용사', productName: '체력 물약', quantity: 3, message: '힘내세요' }] });
      if (p === `/dapi/streamer/chzzk_get_emoji_packs/${HASH}`) return json(res, { code: 0, data: { emojiPacks: [{ emojis: [{ emojiId: 'ok_1', imageUrl: 'https://static-cdn.jtvnw.net/emoticons/v1/25/1.0' }] }] } });
      if (p === `/streamer/fetch/quest/list/${HASH}`) return json(res, { quest_active: quest ? [quest] : [] });
      if (p === '/streamer/submit/quest/accept/7') { quest = { ...quest, state: 3, time_accepted: iso(Date.now()) }; setTimeout(() => send({ code: 53, info: quest }), 100); return json(res, { result: 'ok' }); }
      if (p === '/streamer/submit/quest/finalize/7') { const f = new URLSearchParams(body); const done = { ...quest, state: f.get('quest_result') === '1' ? 10 : 11 }; quest = null; setTimeout(() => send({ code: 55, info: done }), 100); return json(res, { result: 'ok' }); }
      if (p === `/streamer/fetch/luckybox/list/${HASH}`) return json(res, { luckybox_pending: lucky ? [lucky] : [] });
      if (p === '/streamer/submit/luckybox/finalize/3') { const done = { ...lucky, state: 2 }; lucky = null; setTimeout(() => send({ code: 321, code_ex: 1200, content: { luckybox: done } }), 100); return json(res, { result: 'ok' }); }
      if (p === `/streamer/fetch/playbox/list/${HASH}`) return json(res, { playbox_pending: play ? [play] : [] });
      if (p === '/streamer/submit/playbox/accept/9') { const lt = iso(Date.now() + 60000); play.content.playbox = { ...play.content.playbox, state: 2, limit_time: lt }; setTimeout(() => send({ ...play, code: 252 }), 100); return json(res, { code: 200, limit_time: lt }); }
      if (p === '/streamer/submit/playbox/solve/9') { const ok = u.searchParams.get('answer') === '2'; const m = { ...play, code: ok ? 255 : 254 }; play = null; setTimeout(() => send(m), 100); return json(res, { code: 200 }); }
      if (p === `/service/voting/preset/${HASH}`) return json(res, [{ title_text: '저녁 메뉴', duration: '00:05:00', price: 1000, freetickets: 0, items: ['치킨', '피자'] }]);
      if (p === `/service/voting/current/${HASH}`) return json(res, vote ?? {});
      if (p === `/streamer/submit/voting/pause/${HASH}`) { vote = { ...vote, time_pause: utc(Date.now()) }; setTimeout(() => send({ code: 43, voting: 1, data: vote }), 100); return json(res, {}); }
      if (p === `/streamer/submit/voting/resume/${HASH}`) { vote = { ...vote, time_pause: null }; setTimeout(() => send({ code: 44, voting: 1, data: vote }), 100); return json(res, {}); }
      if (p === `/streamer/submit/voting/abort/${HASH}`) { vote = null; setTimeout(() => send({ code: 42, voting: 1, data: null }), 100); return json(res, {}); }
      if (p === `/streamer/fetch/roulette_v2/list/${HASH}`) return json(res, rv2);
      if (p === `/dapi/streamer/submit/roulette_v2/reward_check/${HASH}`) { rv2.roulette_v2_pending.forEach((r) => (r.is_checked = 1)); return json(res, { result: 'ok' }); }
      if (p === `/service/toonadlist/${HASH}`) return json(res, { toonation_ad_list: ads });
      if (p === `/service/toonaad/manual/changed/state/1/${HASH}`) return json(res, { code: 200 });

      // --- 크루 후원
      if (p === '/__jwt') { S.jwtNow = u.searchParams.get('v'); S.jwtStrict = true; return json(res, { ok: true }); }
      // 토큰 만료 흉내: 바꾼 뒤에는 새 토큰만 받는다 (HTTP 401 + statusCode 401)
      if (p.startsWith('/crewdonation/') && S.jwtStrict && req.headers.authorization !== `Bearer ${S.jwtNow}`) return json(res, { statusCode: 401, result: null, message: 'Unauthorized' }, 401);
      if (p === '/crewdonation/creator/stream/broadcast' && req.method === 'GET') return crew(res, { isLive: crewLive });
      if (p === '/crewdonation/creator/stream/broadcast' && req.method === 'DELETE') { crewLive = false; return crew(res, { seasonName: '겨울 시즌', title: '크루 대전', startDateTime: iso(now - 3600000), endDateTime: iso(Date.now()), totalCash: 98000, leaderboard: [{ rank: 1, position: '대장', nickname: '크루가', upCount: 3, score: 125, contribution: 300 }, { rank: 2, position: '막내', nickname: '크루나', upCount: 1, score: 40, contribution: 90 }] }); }
      if (p === '/crewdonation/creator/stream/manage') return crew(res, crewManage);
      if (p === '/crewdonation/creator/conf' && req.method === 'GET') return crew(res, { isDonation: true, isContribution: true, textConf: { isText: true, cashUnit: 1000 }, upConf: { isUp: true, defaultCash: 1000, message: '' }, leaderboard: { leaderboardStyle: [{ isSelected: true, styleType: 'A', scopes: { base: {}, header: {}, rank: [{ property: 'p' }] } }] } });
      if (p === '/crewdonation/creator/stream/adjust/m1' && req.method === 'PUT') { const j = JSON.parse(body); crewManage.memberList[0].score += j.type === 'PLUS' ? j.adjustAmount : -j.adjustAmount; return crew(res, {}); }
      if (p.startsWith('/crewdonation/creator/stream/adjust/history/55')) return crew(res, { content: [{ index: 1, adjustType: 'CUSTOM_ADJUST', memberName: '크루가', score: 5, contribution: 0, createdDateTime: iso(Date.now()) }], pageable: { pageNo: 1, totalPages: 1 } });
      if (p.startsWith('/crewdonation/')) return crew(res, {});

      // --- 그 밖의 명령: 차단은 block=숫자만 받는다 (실서버처럼 'true'를 보내면 500)
      if (p.startsWith('/service/block/') && !/^-?\d+$/.test(u.searchParams.get('block') ?? '')) { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end("System.FormatException: The input string 'true' was not in a correct format."); }
      if (p.startsWith('/streamer/submit/') || p.startsWith('/service/block/') || p.startsWith('/dapi/')) return json(res, { result: 'ok' });

      // --- 테스트 조종: 기록 · 웹소켓 패킷 보내기
      if (p === '/__log') return json(res, log);
      if (p === '/__push') {
        const k = u.searchParams.get('k');
        if (k === 'donation') { const tt = TICK(Date.now()); send({ code: 101, code_ex: 100, time: tt, content: { name: '실시간후원', account: 'live@x.com', amount: 7777, message: '웹소켓으로 왔어요', message_ver: 1 }, replay_data: b64url({ code: 101, code_ex: 100 }) }); (S.aboxQ ??= []).push({ t: tt, code_ex: 100, name: '실시간후원', amount: 7777 }); }
        if (k === 'remote') send({ code: Number(u.searchParams.get('code')), remote: 1, value: Number(u.searchParams.get('value')) });
        if (k === 'video') send({ code: 101, code_ex: 300, time: TICK(Date.now()), donate_time: TICK(Date.now()), intercept: 1, forward_data: 'FWD-DATA-1', content: { name: '영상신청', account: 'vid@x.com', amount: 3000, message: '이 영상', video_info: { title: '수락 대기 영상', type: 'youtube' } }, replay_data: b64url({ code_ex: 300, video_info: { title: '수락 대기 영상', type: 'youtube', v: 'dQw4w9WgXcQ' }, video_begin: 10, video_length: 30 }) });
        if (k === 'painting') send({ code: 124, code_ex: 1100, time: TICK(Date.now()), donate_time: TICK(Date.now()), content: { name: '그림러', account: 'paint@x.com', amount: 4000, message: '' }, replay_data: b64url({ code_ex: 1100, painting: { painting_title: '고양이 그림', painting_info: `${BASE}/painting/1.txt` } }) });
        if (k === 'chat') ircSockets.forEach((s) => s.send('@badge-info=subscriber/5;badges=subscriber/0;color=#00FF00;display-name=채팅러;emotes=25:6-10;id=m1;tmi-sent-ts=' + Date.now() + ';user-id=9 :chatter!chatter@chatter.tmi.twitch.tv PRIVMSG #testchan :안녕하세요 Kappa\r\n'));
        if (k === 'kick') sockets.forEach((s) => s.close(4001, 'logout'));
        return json(res, { ok: true, sockets: sockets.size });
      }
      res.writeHead(404); res.end('not found');
    });
  });

  // ---------------------------------------------------------------- 웹소켓
  const wss = new WebSocketServer({ noServer: true });
  srv.on('upgrade', (req, sock, head) => {
    // 트위치 채팅(IRC): JOIN에 응답하고, /__push?k=chat 으로 채팅을 보낸다
    if (req.url === '/irc') {
      return wss.handleUpgrade(req, sock, head, (ws) => {
        ircSockets.add(ws);
        ws.on('message', (m) => { const t = m.toString(); log.push({ method: 'IRC', path: t.startsWith('PASS') ? 'PASS ***' : t }); if (t.startsWith('JOIN')) ws.send(':tmi.twitch.tv 366 justinfan #testchan :End of /NAMES list\r\n'); });
        ws.on('close', () => ircSockets.delete(ws));
      });
    }
    // 실시간 알림: 주소가 base64 JSON { auth: hash, service: 'alertcontroller' } 이어야 붙는다
    const seg = req.url.slice(1);
    let auth = null;
    try { auth = JSON.parse(Buffer.from(seg, 'base64').toString()); } catch {}
    log.push({ method: 'WS', path: '/<base64>', body: JSON.stringify(auth) });
    if (!auth || auth.auth !== HASH || auth.service !== 'alertcontroller') { sock.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return sock.destroy(); }
    wss.handleUpgrade(req, sock, head, (ws) => {
      sockets.add(ws);
      ws.on('message', (m) => { if (m.toString() === '#ping') ws.send('#pong'); });
      ws.on('close', () => sockets.delete(ws));
    });
  });

  return new Promise((resolve, reject) => {
    srv.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`포트 ${port}를 이미 다른 프로그램이 쓰고 있습니다 (가짜 서버를 따로 띄워 두었다면 끄세요)`) : e));
    srv.listen(port, '127.0.0.1', () => resolve({
      url: BASE,
      close: () => new Promise((done) => {
        for (const ws of [...sockets, ...ircSockets]) ws.terminate();
        wss.close();
        srv.closeAllConnections?.();
        srv.close(() => done());
      }),
    }));
  });
}

/**
 * 가짜 서버를 새로 띄워 fn(url)을 실행하고, 끝나면(실패해도) 끈다.
 * 실행기는 설치형 테스트마다 이걸로 새 서버를 띄운다 — 앞 테스트가 바꾼 상태(크루 방송, 토큰 등)가 남지 않게.
 */
export async function withFakeServer(fn, opts) {
  const server = await startFakeServer(opts);
  try {
    return await fn(server.url);
  } finally {
    await server.close();
  }
}

// node e2e/fake-server.mjs 로 직접 실행하면 띄워 두고 기다린다 (손으로 확인할 때)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { url } = await startFakeServer({ port: Number(process.env.E2E_FAKE_PORT) || FAKE_PORT });
  console.log(`가짜 투네이션 서버: ${url} (끄려면 Ctrl+C)`);
}
