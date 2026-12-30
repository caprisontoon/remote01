// 크루 후원 위젯: 크루 방송 준비 → 방송 중(점수·기여도 수정, 내역) → 종료 결과 화면.
// 상태는 dataStore.crew, 동작은 api.startCrew·endCrew·adjustCrew 등. 시작 가능 여부 같은 규칙은 lib/crew.ts에 모았다.
import { DetachIcon, DownloadIcon, FlameIcon, HistoryIcon, MinusIcon, PlusIcon, TargetIcon } from '../components/icons';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../state/app';
import { useData, useNow } from '../lib/hooks';
import { dateTime as fmt, mmss } from '../lib/format';
import { desktop, openUrl } from '../platform';
import { dataSource } from '../lib/dataSource';
import type { CrewLog, CrewMember, CrewState } from '../types';
import { Button, Cash, Confirm, Modal, fieldClass } from '../components/ui';
import {
  CREW_MAX_JOINED,
  MANUAL_MAX,
  MANUAL_MIN,
  START_BLOCK_MESSAGE,
  goalPercent,
  isCrewLive,
  rankMembers,
  receivingPaused,
  startBlockers,
  startWarning,
  validateManual,
  type CrewGate,
  type ManualField,
} from '../lib/crew';
import { focusWidget } from '../shell/focusWidget';

/** 방송 설정 페이지: 크리에이터 페이지의 [크루 후원 위젯 설정] (기존 앱: 연결한 서버 + /streamer/widget_crew) */
const SETTINGS_PATH = '/streamer/widget_crew';
let serverHost: Promise<string> | null = null;
function settingsUrl(): Promise<string> {
  if (dataSource !== 'server' || !desktop?.server) return Promise.resolve(`https://toon.at${SETTINGS_PATH}`);
  serverHost ??= desktop.server.info().then((i) => i.host).catch(() => 'https://toon.at');
  return serverHost.then((h) => `${h}${SETTINGS_PATH}`);
}
const num = (n: number) => n.toLocaleString('ko-KR');

/** 크루 위젯·후원 사용 위젯이 함께 보는 값 묶음 (판단 규칙은 lib/crew.ts) */
function useGate(): CrewGate {
  const crew = useData((d) => d.crew);
  const usageMaster = useData((d) => d.usageMaster);
  const usageCrew = useData((d) => d.usage.crew);
  return { crew, usageMaster, usageCrew };
}

/**
 * 크루 후원 (리모컨 개편 p79~80 + 크루 후원 1.5차 p5~6).
 * 준비 → 방송 중 → 결과. [후원 사용] 위젯과 같은 상태를 본다:
 * - 크루 후원이 꺼져 있으면 방송을 시작할 수 없고, [후원 사용]에서 먼저 켜게 안내한다.
 * - 방송 중에 전체 후원이 꺼지면 방송은 유지되고 "후원 받기 중지됨"을 띄운다.
 */
export default function Crew() {
  const gate = useGate();
  // 크리에이터 페이지에서 시작·종료한 방송을 바로 반영: 위젯을 열 때와 창으로 돌아올 때 다시 받는다
  useEffect(() => {
    api.refreshCrew();
    const onFocus = () => api.refreshCrew();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
  const { crew } = gate;
  if (crew.result) return <Result result={crew.result} />;
  return isCrewLive(crew) ? <Live gate={gate} /> : <Ready gate={gate} />;
}

/** [후원 사용] 위젯으로 안내하는 버튼 */
function OpenUsage({ label = '후원 사용 열기' }: { label?: string }) {
  return (
    <Button size="sm" variant="secondary" className="max-w-full !whitespace-normal !h-auto min-h-[30px] py-1" onClick={() => focusWidget('usage')}>
      {label}
    </Button>
  );
}

function SettingsLink() {
  return (
    <button className="text-caption text-link font-semibold inline-flex flex-wrap items-center gap-1 text-left break-keep" onClick={() => void settingsUrl().then(openUrl)}>
      방송 설정 페이지 <DetachIcon size={13} />
    </button>
  );
}

/** 상단 상자 (p82 ①③, p83 ①): 방송 상태 · [시즌] 방송 제목 · 방송 설정 페이지 링크 · 방송 시작/종료 버튼 */
function HeaderBox({ crew, live, children }: { crew: CrewState; live?: boolean; children: ReactNode }) {
  const now = useNow();
  const ready = !!crew.season && !!crew.title?.trim();
  return (
    // 좁아지면 [방송 시작/종료] 버튼이 아래 줄로 내려간다
    <div className="rounded-card bg-surface-raised border border-line p-3 flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1 basis-[7rem]">
        {live && (
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className="shrink-0 px-1.5 py-0.5 rounded-tag bg-danger text-white text-micro font-bold">LIVE</span>
            <span className="font-num text-caption text-text-secondary">{mmss(now - crew.liveSince!)}</span>
          </div>
        )}
        <p translate={ready ? 'no' : undefined} className="font-semibold text-text break-keep [overflow-wrap:anywhere]">{ready ? `[${crew.season!.name}] ${crew.title}` : '방송 설정이 필요합니다.'}</p>
        <div className="mt-1">
          <SettingsLink />
        </div>
      </div>
      {/* 아주 좁으면 버튼 글자도 줄바꿈해 칸 밖으로 나가지 않게 */}
      <div className="shrink-0 max-w-full [&>button]:max-w-full [&>button]:!whitespace-normal [&>button]:!h-auto [&>button]:min-h-[34px] [&>button]:py-1 [&>button]:break-keep">{children}</div>
    </div>
  );
}

/** 시즌 명 · 방송 제목 칸 (p82). 점수 이벤트·후원 목표가 켜져 있으면 방송 제목 아래에 함께 보여 준다 */
function BroadcastInfo({ crew }: { crew: CrewState }) {
  const box = 'rounded-card bg-surface-raised border border-line p-3';
  return (
    <>
      <section className={box}>
        <h3 className="text-caption font-semibold text-text-secondary mb-1">시즌 명</h3>
        <p translate="no" className="min-h-[1.25rem] font-semibold text-text">{crew.season?.name ?? ''}</p>
      </section>
      <section className={box}>
        <h3 className="text-caption font-semibold text-text-secondary mb-1">방송 제목</h3>
        <p translate="no" className="min-h-[1.25rem] font-semibold text-text">{crew.title ?? ''}</p>
        {(crew.event.on || crew.goal.on) && (
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-text-secondary">
            {crew.event.on && (
              <span>
                <FlameIcon size={14} className="inline -mt-0.5 mr-1 text-warning-text" />
                후원 점수 X{crew.event.score} · 기여도 X{crew.event.contribution}
              </span>
            )}
            {crew.goal.on && (
              <span>
                <TargetIcon size={14} className="inline -mt-0.5 mr-1" />
                후원 목표 <span className="font-num">{num(crew.goal.score)}</span>점
              </span>
            )}
          </p>
        )}
      </section>
    </>
  );
}

/** 방송 참여 크루 (p82 ⑤). 크루원이 없으면 안내 문구 */
function MembersBox({ crew, members, onEdit, extra }: { crew: CrewState; members: CrewMember[]; onEdit?: (m: CrewMember, field: ManualField) => void; extra?: ReactNode }) {
  return (
    <section className="rounded-card bg-surface-raised border border-line p-3">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <h3 className="text-caption font-semibold text-text-secondary">
          방송 참여 크루 <span className="font-num font-normal">{members.length}/{CREW_MAX_JOINED}</span>
        </h3>
        {extra}
      </div>
      {members.length ? (
        <MemberTable crew={crew} members={members} onEdit={onEdit} />
      ) : (
        <p className="py-6 text-center text-caption text-text-tertiary leading-relaxed">
          등록된 크루원이 없습니다.
          <br />
          크루원 설정을 통해 크루원을 추가해 주세요.
        </p>
      )}
    </section>
  );
}

function Ready({ gate }: { gate: CrewGate }) {
  const { crew } = gate;
  const [confirm, setConfirm] = useState(false);
  const blocks = startBlockers(gate);
  const warning = startWarning(gate);
  const joined = crew.members.filter((m) => m.joined);

  return (
    <div className="h-full flex flex-col text-body break-keep [overflow-wrap:anywhere]">
      <div className="flex-1 overflow-auto p-3 space-y-3">
        <HeaderBox crew={crew}>
          <Button disabled={blocks.length > 0} onClick={() => setConfirm(true)}>
            방송 시작
          </Button>
        </HeaderBox>
        {!gate.usageCrew && (
          <div className="rounded-card border border-line-strong bg-surface-raised p-3 space-y-2 break-keep">
            <p className="font-semibold text-text">크루 후원이 꺼져 있습니다.</p>
            <p className="text-caption text-text-secondary">[후원 사용] 위젯에서 크루를 켜면 방송을 시작할 수 있습니다.</p>
            <OpenUsage />
          </div>
        )}
        {/* 크루 OFF는 위 안내 상자에서, 방송 설정이 없는 것은 상단 상자에서 보여 주므로 여기서는 나머지 이유만 */}
        {blocks
          .filter((b) => b !== 'crewOff' && !((b === 'noSeason' || b === 'noTitle') && !(crew.season && crew.title?.trim())))
          .map((b) => (
            <p key={b} className="text-caption text-danger">{START_BLOCK_MESSAGE[b]}</p>
          ))}
        <BroadcastInfo crew={crew} />
        <MembersBox crew={crew} members={joined} />
      </div>
      {confirm && (
        <Confirm
          message="방송 시작"
          note={`크루 방송을 시작 하시겠습니까?${warning ? `\n\n${warning}` : ''}`}
          onConfirm={() => {
            api.startCrew();
            setConfirm(false);
          }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  );
}

function Live({ gate }: { gate: CrewGate }) {
  const { crew } = gate;
  const [confirm, setConfirm] = useState(false);
  const [edit, setEdit] = useState<{ member: CrewMember; field: ManualField } | null>(null);
  const [history, setHistory] = useState(false);
  const joined = crew.members.filter((m) => m.joined);
  const paused = receivingPaused(gate);

  return (
    <div className="h-full flex flex-col text-body break-keep [overflow-wrap:anywhere]">
      <div className="flex-1 overflow-auto p-3 space-y-3">
        <HeaderBox crew={crew} live>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            방송 종료
          </Button>
        </HeaderBox>
        {paused && (
          <div role="status" className="rounded-card border border-warning/40 bg-warning/15 p-3 space-y-2">
            <p className="font-semibold text-warning-text">후원 받기 중지됨</p>
            <p className="text-caption text-text-body">전체 후원이 꺼져 있어 지금은 크루 후원을 받을 수 없습니다. [후원 사용]에서 켜면 이어서 받습니다. 방송은 계속 진행 중입니다.</p>
            <OpenUsage />
          </div>
        )}
        <BroadcastInfo crew={crew} />
        <MembersBox
          crew={crew}
          members={joined}
          onEdit={(member, field) => setEdit({ member, field })}
          extra={
            <button className="text-caption text-link font-semibold inline-flex items-center gap-1" onClick={() => setHistory(true)}>
              <HistoryIcon size={14} /> 점수 / 기여도 내역
            </button>
          }
        />
      </div>
      <div className="px-3 py-2 border-t border-line flex justify-between gap-2 font-semibold text-text">
        <span>이번 방송 후원 캐시</span>
        <span className="whitespace-nowrap">
          <Cash value={crew.totalCash} /> 캐시
        </span>
      </div>
      {confirm && (
        <Confirm
          danger
          message="방송 종료"
          note="현재 방송을 종료 하시겠습니까?"
          onConfirm={() => {
            api.endCrew();
            setConfirm(false);
          }}
          onCancel={() => setConfirm(false)}
        />
      )}
      {edit && (
        <AdjustDialog
          // 점수가 바뀌어도 열려 있는 창에 현재 값이 보이도록 최신 크루 정보를 넘긴다
          member={crew.members.find((m) => m.id === edit.member.id) ?? edit.member}
          field={edit.field}
          onClose={() => setEdit(null)}
        />
      )}
      {history && <HistoryDialog crew={crew} onClose={() => setHistory(false)} />}
    </div>
  );
}

/** 방송 종료 안내 화면 (p83 ③): 방송명 · 방송 시간 · 총 후원 캐시 · 방송 순위 → [확인]하면 방송이 없을 때 화면으로 */
function Result({ result }: { result: NonNullable<CrewState['result']> }) {
  const ranked = rankMembers(result.ranking);
  const box = 'rounded-card bg-surface-raised border border-line p-3';
  return (
    <div className="h-full flex flex-col text-body break-keep [overflow-wrap:anywhere]">
      <div className="flex-1 overflow-auto p-3 space-y-3">
        <div className={`${box} text-center`}>
          <p className="font-semibold text-text">
            방송이 <span className="text-danger">종료</span> 되었습니다.
          </p>
          <p className="text-caption text-text-secondary">방송 결과를 확인해 보세요.</p>
        </div>
        <section className={box}>
          <h3 className="text-caption font-semibold text-text-secondary mb-1">방송명</h3>
          <p className="font-semibold text-text">{result.title}</p>
        </section>
        <section className={box}>
          <h3 className="text-caption font-semibold text-text-secondary mb-1">방송 시간</h3>
          <p className="tabular-nums text-text">
            {fmt(result.startedAt)} ~<br />
            {fmt(result.endedAt)} (총 {Math.round((result.endedAt - result.startedAt) / 60000)}분)
          </p>
        </section>
        <section className={box}>
          <h3 className="text-caption font-semibold text-text-secondary mb-1">총 후원 캐시</h3>
          <p className="font-semibold text-text">
            <Cash value={result.totalCash} /> 캐시
          </p>
        </section>
        <section className={box}>
          <h3 className="text-caption font-semibold text-text-secondary mb-1.5">방송 순위</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[300px] border-collapse text-caption whitespace-nowrap">
              <thead>
                <tr className="bg-surface-sunken text-text-secondary">
                  <th className="h-8 px-2 font-medium text-left">순위</th>
                  <th className="h-8 px-2 font-medium text-left">직급</th>
                  <th className="h-8 px-2 font-medium text-left">크루 명</th>
                  <th className="h-8 px-2 font-medium text-right">후원 점수</th>
                  <th className="h-8 px-2 font-medium text-right">기여도</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((m) => (
                  <tr key={m.id} className="border-b border-line-subtle text-text-body">
                    <td className="py-1.5 px-2 font-semibold text-text">{m.place}</td>
                    <td className="py-1.5 px-2">{m.rank}</td>
                    <td translate="no" className="py-1.5 px-2 font-semibold text-text">{m.name}</td>
                    <td className="py-1.5 px-2 text-right font-num">{num(m.score)}</td>
                    <td className={`py-1.5 px-2 text-right font-num ${m.contribution < 0 ? 'text-danger' : ''}`}>{num(m.contribution)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!ranked.length && <p className="py-4 text-center text-caption text-text-tertiary">순위가 없습니다.</p>}
          </div>
        </section>
      </div>
      <div className="p-2.5 border-t border-line">
        <Button className="w-full" onClick={() => api.closeCrewResult()}>
          확인
        </Button>
      </div>
    </div>
  );
}

/** 참여 크루 표. 방송 중이면 후원 점수·기여도 옆에 ± 버튼, 후원 목표가 켜져 있으면 목표 달성 열 (1.5차 p5·p9) */
function MemberTable({ crew, members, onEdit }: { crew: CrewState; members: CrewMember[]; onEdit?: (m: CrewMember, field: ManualField) => void }) {
  const editBtn = (m: CrewMember, field: ManualField) =>
    onEdit && (
      <button
        type="button"
        onClick={() => onEdit(m, field)}
        aria-label={`${m.name} ${field === 'score' ? '후원 점수' : '기여도'} 수정`}
        title={field === 'score' ? '후원 점수 수정' : '기여도 수정'}
        className="ml-1 w-5 h-5 inline-flex items-center justify-center rounded-tag border border-line-control text-text-secondary hover:text-text hover:bg-surface-raised align-middle"
      >
        <span className="text-[0.6875rem] leading-none font-bold">±</span>
      </button>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[320px] border-collapse text-caption whitespace-nowrap">
        <thead>
          <tr className="bg-surface-sunken text-text-secondary">
            <th className="h-8 px-2 font-medium text-left">직급</th>
            <th className="h-8 px-2 font-medium text-left">크루 명</th>
            <th className="h-8 px-2 font-medium text-right">후원 점수</th>
            <th className="h-8 px-2 font-medium text-right">기여도</th>
            {crew.goal.on && <th className="h-8 px-2 font-medium text-right">목표 달성</th>}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const pct = crew.goal.on ? goalPercent(m.score, crew.goal.score) : null;
            return (
              <tr key={m.id} className="border-b border-line-subtle text-text-body">
                <td className="py-1.5 px-2">{m.rank}</td>
                <td translate="no" className="py-1.5 px-2 font-semibold text-text">{m.name}</td>
                <td className="py-1.5 px-2 text-right font-num">
                  {num(m.score)}
                  {editBtn(m, 'score')}
                </td>
                <td className={`py-1.5 px-2 text-right font-num ${m.contribution < 0 ? 'text-danger' : ''}`}>
                  {num(m.contribution)}
                  {editBtn(m, 'contribution')}
                </td>
                {crew.goal.on && <td className={`py-1.5 px-2 text-right font-num ${pct !== null && pct >= 100 ? 'text-link font-semibold' : ''}`}>{pct === null ? '-' : `${pct.toFixed(1)}%`}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 점수 수정 / 기여도 수정 (1.5차 p5). 플러스·마이너스 + 1~1,000,000. 점수 이벤트 배수는 적용하지 않는다 */
function AdjustDialog({ member, field, onClose }: { member: CrewMember; field: ManualField; onClose: () => void }) {
  const [sign, setSign] = useState<1 | -1>(1);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const label = field === 'score' ? '후원 점수' : '기여도';
  const current = member[field];
  const save = () => {
    const r = validateManual(field, current, sign, value);
    if (!r.ok) return setError(r.error);
    api.adjustCrew(member.id, field, r.delta);
    onClose();
  };
  return (
    <Modal
      title={`${field === 'score' ? '점수' : '기여도'} 수정 · ${member.name}`}
      onClose={onClose}
      width="max-w-sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button onClick={save}>저장</Button>
        </>
      }
    >
      <div className="p-4 space-y-3 text-body">
        <p className="text-text-secondary">
          현재 {label} <span className={`font-num font-semibold ${current < 0 ? 'text-danger' : 'text-link'}`}>{num(current)}</span>
        </p>
        <div className="flex items-center gap-3" role="radiogroup" aria-label="더하기 또는 빼기">
          {([1, -1] as const).map((s) => (
            <label key={s} className="flex items-center gap-1.5 cursor-pointer text-text">
              <input type="radio" name="sign" className="accent-brand" checked={sign === s} onChange={() => setSign(s)} />
              {s === 1 ? <PlusIcon size={13} /> : <MinusIcon size={13} />}
              {s === 1 ? '플러스' : '마이너스'}
            </label>
          ))}
        </div>
        <input
          autoFocus
          inputMode="numeric"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder={`${label} 입력 ${MANUAL_MIN} ~ ${num(MANUAL_MAX)}`}
          className={`${fieldClass} w-full h-[34px] font-num`}
          aria-invalid={!!error}
        />
        {error ? <p className="text-caption text-danger">{error}</p> : <p className="text-caption text-text-tertiary">점수 이벤트 배수는 적용되지 않습니다.</p>}
      </div>
    </Modal>
  );
}

const PAGE = 10;

/** 점수 / 기여도 내역 (1.5차 p6): 후원·수동 구분, 마이너스는 붉게, 엑셀(CSV) 다운로드 */
function HistoryDialog({ crew, onClose }: { crew: CrewState; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const logs = crew.logs;
  const last = Math.max(1, Math.ceil(logs.length / PAGE));
  const rows = logs.slice((page - 1) * PAGE, page * PAGE);
  const signed = (n: number) => (n === 0 ? '' : num(n));
  return (
    <Modal title="점수 / 기여도 내역" onClose={onClose} width="max-w-2xl">
      <div className="p-4 space-y-3 text-body">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-card bg-surface-raised border border-line px-3 py-2">
          <dt className="text-text-secondary">시즌 명</dt>
          <dd className="text-text">{crew.season?.name}</dd>
          <dt className="text-text-secondary">방송 명</dt>
          <dd className="text-text">{crew.title}</dd>
        </dl>
        <div className="flex items-center justify-between">
          <h3 className="text-caption font-bold text-text-secondary">상세 내역 <span className="font-num font-normal">{num(logs.length)}건</span></h3>
          <Button size="sm" variant="outline" disabled={!logs.length} onClick={() => downloadLogs(crew)}>
            <span className="inline-flex items-center gap-1"><DownloadIcon size={15} /> 다운로드</span>
          </Button>
        </div>
        <div className="overflow-x-auto rounded-card border border-line">
          <table className="w-full min-w-[520px] border-collapse text-caption whitespace-nowrap">
            <thead>
              <tr className="bg-surface-sunken text-text-secondary">
                <th className="h-8 px-2 font-medium text-left">구분</th>
                <th className="h-8 px-2 font-medium text-left">크루 명</th>
                <th className="h-8 px-2 font-medium text-right">후원 점수</th>
                <th className="h-8 px-2 font-medium text-right">기여도</th>
                <th className="h-8 px-2 font-medium text-left">비고</th>
                <th className="h-8 px-2 font-medium text-left">일시</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id} className="border-b border-line-subtle text-text-body">
                  <td className="py-1.5 px-2">{l.kind === 'donation' ? '후원' : '수동'}</td>
                  <td className="py-1.5 px-2 font-semibold text-text">{l.name}</td>
                  <td className={`py-1.5 px-2 text-right font-num ${l.score < 0 ? 'text-danger' : ''}`}>{signed(l.score)}</td>
                  <td className={`py-1.5 px-2 text-right font-num ${l.contribution < 0 ? 'text-danger' : ''}`}>{signed(l.contribution)}</td>
                  <td className="py-1.5 px-2 text-text-secondary">{l.note ?? ''}</td>
                  <td className="py-1.5 px-2 font-num text-text-secondary">{fmt(l.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logs.length && <p className="py-8 text-center text-caption text-text-tertiary">아직 내역이 없습니다.</p>}
        </div>
        {last > 1 && (
          <div className="flex items-center justify-center gap-2 text-caption">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</Button>
            <span className="font-num text-text-secondary">{page} / {last}</span>
            <Button size="sm" variant="outline" disabled={page >= last} onClick={() => setPage(page + 1)}>다음</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** 엑셀에서 바로 열리는 CSV (BOM 포함). 맨 위에 시즌 명·방송 명 */
function downloadLogs(crew: CrewState) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ['시즌 명', crew.season?.name ?? ''],
    ['방송 명', crew.title ?? ''],
    [],
    ['구분', '크루 명', '후원 점수', '기여도', '비고', '일시'],
    ...crew.logs.map((l: CrewLog) => [l.kind === 'donation' ? '후원' : '수동', l.name, l.score, l.contribution, l.note ?? '', fmt(l.at)]),
  ];
  const blob = new Blob(['﻿' + lines.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '점수기여도_전체내역.csv';
  // 문서에 붙여야 파일 이름(download 속성)이 적용된다
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
