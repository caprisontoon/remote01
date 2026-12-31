# 서버 연동 2단계 — 기존 앱에서 확인한 API 계약

기존 설치형 리모컨(1.66.0)을 분석해 확인한 내용이다. `{hash}` = 로그인 세션의 알림창 해시.
- 기본 호스트는 서버 주소(toon.at·dev.toon.at)이다. **크루 후원만 통합 API 주소**(api.toon.at, 개발은 devapi.toon.at — 개발 크리에이터 페이지 요청에서 확인)를 쓰고, `Authorization: Bearer <JWT>`가 필요하다.
- 폼 전송은 qs 방식이다.

## 대기 중인 후원

### 퀘스트
- **목록:** `GET /streamer/fetch/quest/list/{hash}` → `quest_active[]`
  - 필드: `quest_id`, `state`, `quest_title`, `bounty`, `duration`(초, 수락 시각부터), `time_created`, `time_accepted`, `extra_quest_account`, `extra_quest_nickname`(없으면 `extra_quest_qname`/`extra_quest_name`), `self_control`(1일 때만 성공 처리 가능), `tier`
  - `state`: 1 대기, 2 취소, 3 수락, 4 거절, 10 성공, 11 실패
- **수락 / 거절:** `POST /streamer/submit/quest/accept|reject/{quest_id}` 폼 `hash`
- **결과:** `POST /streamer/submit/quest/finalize/{quest_id}` 폼 `hash`, `quest_result` = 1 성공 / 0 실패
- **웹소켓:** `{code, info:{…목록 항목과 같은 필드}}`
  - 51 생성, 52 취소, 53 수락, 54 거절, 55 성공, 56 실패, 57·58·59 현상금·시간 변경 → `info.state`로 판단

### 럭키박스
- **목록:** `GET /streamer/fetch/luckybox/list/{hash}` → `luckybox_pending[]`
  - 필드: `luckybox_id`, `state`, `time_created`, `duration`(초, 생성 시각부터), `box_count`, `bounty`(없으면 `donate_amount`), `extra_luckybox_donate_name`, `extra_luckybox_account`
  - `state`: 1 대기, 2 완료, 3 실패, 98 취소, 99 시간 만료
- **상자 고르기:** `POST /streamer/submit/luckybox/finalize/{luckybox_id}` 폼 `hash`, `box_num`(1부터)
- **웹소켓:** `code_ex 1200` + `content.luckybox.state`

### 플레이
- **목록:** `GET /streamer/fetch/playbox/list/{hash}` → `playbox_pending[]`
  - 항목: `{code, code_ex, content:{account, amount, name, playbox:{…}}}`
  - `playbox` 필드: `playbox_id`, `state`(1 대기, 2 도전 중), `playbox_type`(1 객관식, 2 초성, 3 그림), `playbox_question`, `playbox_hint`(객관식은 보기 배열, 초성은 문자열, 그림은 이미지 URL), `playbox_word_count`, `playbox_chance`, `duration`(초), `time_created_number`, `limit_time`
- **요청:** 모두 POST이고 값은 주소에 넣는다.
  - 수락 `/streamer/submit/playbox/accept/{id}?hash=` → `{code:200, limit_time}`
  - 답 제출 `/solve/{id}?hash=&answer=` (객관식은 1부터 시작하는 번호)
  - 포기 `/giveup/{id}?hash=`
  - 맞힘/틀림은 응답이 아니라 웹소켓으로 온다
- **웹소켓:** `content.playbox`
  - 251 생성, 252 수락(`limit_time`), 254 실패, 255 성공, 256 만료, 257 시간 초과, 258 포기

### 영상 수락 대기
- 웹소켓 알림의 `intercept === 1`이면 수락 대기 영상이다. `forward_data`, `donate_time` 또는 `time`을 함께 받는다.
- **수락:** `POST /streamer/submit/alert/forward/{hash}` 폼 `p=forward_data` → 그다음 `POST /streamer/submit/alert/broadcast/{hash}` 폼 `p=time_raw`, `s=1`
- **거절:** `POST /streamer/submit/alert/deny/{time_raw}` (빈 본문) → 그다음 `broadcast` `s=2`

## 투표
- **프리셋:** `GET /service/voting/preset/{hash}` → 배열 `[{title_text, duration("HH:MM:SS" 또는 초), price, freetickets, items[]}]`
- **현재 상태:** `GET /service/voting/current/{hash}`
  - 응답: `{hash, info:{title_text, duration, price, freetickets, items, reserve, reserve_time}, duration, time_start, time_finish, time_pause}`
  - `hash`가 없으면 진행 중인 투표가 없다
  - 시각은 UTC `YYYY-MM-DD HH:MM:SS`
- **시작:** `POST /streamer/submit/voting/create/{hash}` 폼 `data=<JSON>`
  - JSON: `{title_text, duration(초), price, freetickets, reserve, reserve_time(UTC), items}`
  - 응답에 `code`가 있으면 실패 (투표 위젯 사용이 꺼져 있을 때)
- **정지·재개·종료:** `GET /streamer/submit/voting/pause|resume|abort/{hash}`
- **시간 변경:** `GET /streamer/submit/voting/changetime/{hash}?duration=<새 총 시간(초)>`
- **웹소켓:** `voting` 키가 있는 메시지면 `data` = 현재 상태와 같은 모양
  - 기존 앱은 `data`가 있으면 진행 중인 투표로 본다 (`hash`가 없어도). 리모컨은 패킷을 먼저 반영하고 0.8초 뒤 현재 상태를 다시 받아 맞춘다
- **시각 해석(2.10.0):** 시간대 없는 `YYYY-MM-DD HH:MM:SS`는 UTC로 읽되, 예약이 아닌 투표인데 시작이 미래이거나 종료가 투표 시간보다 멀면 PC 현지 시각으로 읽는다
  - 서버가 한국 시각을 주면 UTC로 읽은 시작이 9시간 뒤가 되어 '예약 대기 중'으로 보이고 정지 버튼이 막히기 때문
- **시간 수정:** 진행 중 화면의 투표 시간 칸을 고친 뒤 [시간 수정] → `changetime?duration=<새 총 시간(초)>` (기존 앱과 같음)
- **투표 후원:** `replay_data.voting = {hash, value(항목 번호, 0부터)}`
  - 투표 제목·항목은 알림 목록의 `voting` 표 또는 `GET /streamer/fetch/voting/hash/{투표 해시}`에서 얻는다
- 항목별 득표 수는 기존 앱도 보여 주지 않는다

## 크루 후원 (통합 API, JWT)
- 응답 봉투: `{statusCode, result}`. `statusCode` 401이면 로그아웃.
- **방송 중 여부:** `GET /crewdonation/creator/stream/broadcast` → `result.isLive`
  - 방송 시작·종료는 웹소켓으로 오지 않는다. 기존 앱은 크루 창을 열 때마다 다시 받았고, 리모컨(2.10.1)은 10초마다 · 크루 위젯을 열 때 · 창으로 돌아올 때 · 크루 후원이 올 때 다시 받는다 (크리에이터 페이지에서 시작·종료한 방송 반영)
- **방송 시작:** `POST /crewdonation/creator/stream/broadcast` JSON
  - 본문: `{streamTitle, seasonId, cashUnit, eventContributionMultiply, eventScoreMultiply, isScoreEvent, isTargetScore, pointUnit, targetScore, streamMembers:[memberId]}`
- **방송 종료:** `DELETE /crewdonation/creator/stream/broadcast`
  - 응답 `result`: `{seasonName, title, startDateTime, endDateTime, totalCash, leaderboard:[{rank, position, nickname, upCount, score, contribution}]}`
- **방송 정보:** `GET /crewdonation/creator/stream/manage`
  - `result.streamInfo`: `{streamId, seasonId, seasonName, title, cashUnit, pointUnit, eventScoreMultiply, eventContributionMultiply, isScoreEvent, isTargetScore, targetScore}`
  - `result.memberList`: `[{memberId, isOpen, position, nickname, score, contribution}]`
- **설정:** `GET /crewdonation/creator/conf`, `PUT` 같은 주소 (`isDonation` = 크루 후원 사용)
  - PUT 본문은 받은 설정 전체에 일부를 덮어쓴 것
- **점수 수정:** `PUT /crewdonation/creator/stream/adjust/{memberId}` JSON `{streamId, adjustTarget: SCORE|CONTRIBUTION, adjustAmount(양수), type: PLUS|MINUS}`
- **수정 내역:** `GET /crewdonation/creator/stream/adjust/history/{streamId}?pageNo=&pageSize=`
  - `result.content[]`: `{adjustType(CUSTOM_ADJUST = 수동), memberName, score, contribution, multiplyDescription, createdDateTime}`
  - 엑셀은 주소 끝에 `/excel`
- **웹소켓:** `eventType === "CREW_CONF"` → `payload.isDonation`. 점수는 실시간으로 오지 않는다(방송 정보를 다시 받아야 한다).
- **크루 후원 알림:** `code_ex 1600`, `content.crew = {memberName, crew_donation_type(TEXT|SIGNATURE|UP), seasonName, broadcastName}`. UP은 목록에 넣지 않는다. 리스트에서는 "크루" 종류로 표시한다 (2.17.22, 그전에는 텍스트로 표시).

## 뽑기 (룰렛 v2) — 서버 주소
- **목록:** `GET /streamer/fetch/roulette_v2/list/{hash}`. 최상위 키로 온다.
  - `roulette_v2_pending[]` 당첨 기록
  - `roulette_v2_remaining_list[]` 상품별 잔여
  - `roulette_v2_search_list[]` 뽑기판
  - `is_limit_over`
- **당첨 기록 필드:** `idx`, `time`(날짜 문자열), `donator_name`, `acc`, `price`, `name`(뽑기판), `reward_name`, `is_checked`(확인 완료)
- **잔여 필드:** `hash`(뽑기판), `reward_name`, `limit_count`, `rewards_count` (잔여 = limit − rewards)
- **뽑기판 필드:** `hash`, `name`, `is_expendable`(소진형)
- **완료 처리:** `POST /dapi/streamer/submit/roulette_v2/reward_check/{hash}` 폼 `target=idx1,idx2` (되돌릴 수 없음)
- **다시 재생:** `POST /dapi/streamer/submit/roulette_v2/replay/{hash}` 폼 `idx_log=idx`
- **검색:** `POST /dapi/streamer/submit/roulette_v2/search/{hash}`
  - 폼: `hash`(뽑기판, 전체는 빈 값), `category`(0 전체, 1 닉네임, 2 금액, 3 상품), `from`·`to`(YYYY-MM-DD), `keyword`
  - 응답: `data.roulette_rewards`, `data.roulette_remaining_list`, `data.is_limit_over`(최근 1,000건 제한)
- **웹소켓:** code 403, code_ex 701 → 목록을 다시 받는다

## 투네애드 — 서버 주소
- **목록:** `GET /service/toonadlist/{hash}` → `toonation_ad_list[]`
  - 필드: `hash`, `name`, `cash_sum`, `ad_title`, `ad_thumbnail`, `ad_url`, `duration`(초), `time`(틱), `expire_ticks`, `data_type`(2 수동 재생 대기, 1 기록)
- **재생 / 건너뛰기:** `POST /service/toonaad/manual/changed/state/{1|2}/{hash}` 폼 `hash=<광고 hash>`
  - 응답 `code`: 200 성공, 500 유효하지 않은 광고, 501 재생할 수 없는 상태(알림창 숨김·방송 중 아님)
- **자동 재생:** `POST /dapi/streamer/toonaad/autoplay` 폼 `advertise_autoplay=1|0&hash=`
  - 리모컨 설정의 `advertise_autoplay`, 웹소켓 remote 473
- **웹소켓:** 475 `content.toonad` 추가, 474 `content.{hash,state}` 제거, 463 `content.toonad` 재생 기록

## 공지 · 알림(종) (2.12.0)
- `GET /service/notice` (로그인 없이도 됨) → 배열 `[{time, date, title, link}]` (기존 앱 RequestNotice, 응답 그대로 noticeData)
  - 기존 앱: 첫 항목 제목을 하단 바 공지로, 누르면 link를 연다
  - 리모컨: 첫 항목 = 상단 공지 바, 전체 = 알림(종) 목록(누르면 link, 고객센터). 읽음은 이 PC에 저장(`toona.readNotices`), 10분마다 다시 받는다
  - time은 틱·밀리초·초 어느 것이든 읽고, 없으면 date를 쓴다 (실제 형식 미확인)
- 관리자 배너: `GET /dapi/service/banner/get/list?area_name=streamer_controller(_eng)` → `{code, data:{그룹:[{image_path, banner_link}]}}` — 기존 앱은 시작할 때 배너 이미지 팝업에 썼다 (리모컨 미연동)

## 재생 중인 후원 통합 알림창 싱크 (기획서 p46, 2.13.0)
- 서버는 '지금 재생 중' 정보를 보내지 않는다 (웹소켓에 재생 시작·종료 메시지 없음, 기존 앱에도 없는 기능)
- 그래서 설정 > 투네이션 연동의 **통합 알림창 주소**로 알림창 페이지를 보이지 않는 창(소리 끔, `persist:toona-alertbox`)으로 함께 열고,
  알림창 Vue 컴포넌트(`.content-alertbox`의 `__vue__.CurrentAlert.Object` = 서버 패킷)를 0.5초마다 읽는다 (`electron/alertboxMirror.ts`)
  - 패킷의 donate_time → replay_data.donate_time → time 순서로 후원 리스트의 후원(server.time)과 맞춰 강조 (`playingDonationId`)
- 알림창 분석 (2026-12-04, content_alertbox.js · chunk-core.js): 알림창이 서버로 보내는 것은 받은 패킷 확인(`#message`/`#connect`, `{type:'alert', time, userAgent}`)과
  오류·추적 기록뿐 → 하나 더 열어도 후원 처리(영상 수락 등)가 두 번 되지 않는다. 대기열은 localStorage `toonation-alertbox-queue-data`
- 개발 서버 주소(host.js): 업로드 `https://dev.cdn.toona.xyz/dev/uploaded`, 에셋 `https://dev-front.cdn.toona.xyz/assets`, 웹소켓 `wss://dev.toon.at:8444`

## 벽지 (2.11.0부터 연동 — 자세한 내용은 `docs/server/벽지.md`)
- 보드: `GET /dapi/streamer/get/wallpapers/{hash}` → `{code, message:"<JSON>"}`
- 저장: `POST /dapi/streamer/wallpaper/update/{hash}` 폼 `data=<JSON {board_idx, disabled, wallpapers, add_wallpapers}>`
- 숨김: `POST /dapi/streamer/wallpaper/update/visible/{hash}` 폼 `disabled=1|0`
- 웹소켓 480: `wall_paper_board_information`(JSON 문자열)의 `conf`로 디자인 갱신
