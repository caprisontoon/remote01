// 개발 서버 연결 안내 (설치형 전용, 로그인 전 화면).
// 처음 리모컨을 켠 투네이션 직원이 개발 서버(dev.toon.at)에 붙는 방법을 그림 위주의 단계별 안내로 보여 준다.
//  - DevServerBanner: 목업 로그인 화면 아래의 직원용 띠. 3단계 요약 + [개발 서버로 전환] + [연결 안내 보기]
//  - DevServerGuide: 단계별 안내 창 (준비 → 전환 → 로그인 → 연결 확인 → 문제 해결)
// 웹 리모컨은 투네이션 서버에 연결할 수 없어(dataSource.ts의 canUseServer) 이 안내를 보이지 않는다.
// 그림은 실제 화면을 작게 흉내 낸 것이다. 로그인 화면·설정 화면 문구가 바뀌면 여기 그림의 문구도 맞춘다.
import {
  ArrowRightIcon, BuildingIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClickIcon, CloseIcon, CopyIcon, FileDownIcon,
  HelpIcon, KeyIcon, MonitorIcon, ResetIcon, ShieldAlertIcon, SignalIcon, UserIcon, WifiOffIcon,
} from '../components/icons';
import { useState, type ReactNode } from 'react';
import { Button, IconButton } from '../components/ui';
import { dataSource, switchDataSource } from '../lib/dataSource';
import { useOutsideClick } from '../lib/hooks';

/** 안내 단계. 로그인 화면에서 바로 3단계(로그인)를 열 때 쓴다 */
export const GUIDE_STEP = { prepare: 0, switch: 1, login: 2, check: 3, help: 4 } as const;

const STEPS = ['준비', '개발 서버로 전환', '로그인', '연결 확인', '문제가 생기면'];

// ---------------------------------------------------------------- 로그인 화면의 직원용 띠

/** 목업 로그인 화면 아래: 직원에게 개발 서버 연결을 알리는 띠 */
export function DevServerBanner() {
  const [open, setOpen] = useState(false);
  return (
    <div className="w-full max-w-sm mt-3 rounded-card border border-brand-tint-line bg-brand-tint p-4 text-text">
      <div className="flex items-center gap-2 text-caption font-semibold text-link">
        <BuildingIcon size={17} /> 투네이션 직원용 · 개발 서버 연결
      </div>
      {/* 3단계 요약: 글 대신 아이콘과 짧은 이름으로 흐름을 보여 준다 */}
      <ol className="mt-3 flex items-center justify-between gap-1">
        {[
          { icon: <BuildingIcon size={20} />, label: '사내망 연결' },
          { icon: <ClickIcon size={20} />, label: '개발 서버로 전환' },
          { icon: <KeyIcon size={20} />, label: '로그인' },
        ].map((s, i) => (
          <li key={s.label} className="contents">
            {i > 0 && <ArrowRightIcon size={16} className="shrink-0 text-text-tertiary" aria-hidden />}
            <div className="flex-1 min-w-0 flex flex-col items-center gap-1 text-center">
              <span className="relative w-9 h-9 rounded-pill bg-surface border border-brand-tint-line text-link flex items-center justify-center">
                {s.icon}
                <span className="absolute -top-1 -left-1 w-4 h-4 rounded-pill bg-brand text-text-on-brand text-[10px] font-bold flex items-center justify-center">{i + 1}</span>
              </span>
              <span className="text-micro font-medium text-text-secondary leading-tight">{s.label}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button size="sm" onClick={() => switchDataSource('server')}>개발 서버로 전환</Button>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>연결 안내 보기</Button>
      </div>
      {open && <DevServerGuide onClose={() => setOpen(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- 단계별 안내 창

export function DevServerGuide({ onClose, start = GUIDE_STEP.prepare }: { onClose: () => void; start?: number }) {
  const [step, setStep] = useState(start);
  const ref = useOutsideClick<HTMLDivElement>(onClose);
  const last = step === STEPS.length - 1;
  const body = [<PrepareStep key="p" />, <SwitchStep key="s" />, <LoginStep key="l" />, <CheckStep key="c" />, <HelpStep key="h" />][step];
  return (
    // 위 48px은 창 끌기 띠(TitleBar.tsx EntryBar) 자리라 비운다. 띠 아래에 닫기 버튼이 가려지지 않게
    <div className="fixed inset-0 z-modal flex items-center justify-center bg-scrim p-3 pt-12 sm:p-6 sm:pt-12">
      <div ref={ref} role="dialog" aria-modal aria-label="개발 서버 연결 안내" className="pop w-full max-w-3xl max-h-full flex flex-col rounded-card bg-surface border border-line shadow-float text-text overflow-hidden">
        <div className="h-11 shrink-0 flex items-center gap-2 pl-4 pr-2 border-b border-line">
          <BuildingIcon size={18} className="text-link" />
          <h2 className="text-title-widget truncate">개발 서버 연결 안내</h2>
          <IconButton label="닫기" onClick={onClose} className="ml-auto"><CloseIcon size={16} /></IconButton>
        </div>
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* 단계 목록: 넓으면 왼쪽 세로, 좁으면 위쪽 가로 점 */}
          <nav aria-label="단계" className="shrink-0 sm:w-44 border-b sm:border-b-0 sm:border-r border-line bg-surface-raised p-2 sm:p-3">
            <ol className="flex sm:flex-col gap-1 justify-center">
              {STEPS.map((name, i) => (
                <li key={name}>
                  <button
                    onClick={() => setStep(i)}
                    aria-current={i === step ? 'step' : undefined}
                    className={`w-full flex items-center gap-2 rounded-control p-1.5 sm:px-2 text-left text-caption ${i === step ? 'bg-brand-tint text-link font-semibold' : 'text-text-secondary hover:bg-surface-sunken'}`}
                  >
                    <span className={`w-6 h-6 shrink-0 rounded-pill flex items-center justify-center text-micro font-bold ${i < step ? 'bg-live text-white' : i === step ? 'bg-brand text-text-on-brand' : 'bg-surface border border-line text-text-tertiary'}`}>
                      {i < step ? <CheckIcon size={13} /> : i + 1}
                    </span>
                    <span className="hidden sm:inline">{name}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="flex-1 min-h-0 overflow-auto p-4 sm:p-6">
            <h3 className="text-title-widget mb-4"><span className="text-link mr-1.5">{step + 1}.</span>{STEPS[step]}</h3>
            {body}
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-t border-line">
          <span className="text-caption text-text-tertiary">{step + 1} / {STEPS.length}</span>
          <Button variant="secondary" className="ml-auto" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeftIcon size={15} className="inline -mt-0.5" /> 이전</Button>
          {last ? <Button onClick={onClose}>닫기</Button> : <Button onClick={() => setStep(step + 1)}>다음 <ChevronRightIcon size={15} className="inline -mt-0.5" /></Button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 단계별 내용

/** 1. 준비물 세 가지 */
function PrepareStep() {
  const items = [
    { icon: <BuildingIcon size={26} />, title: '사내망', desc: '회사 네트워크 또는 VPN', sub: 'dev.toon.at은 사내망에서만 열려요' },
    { icon: <UserIcon size={26} />, title: '개발 서버 계정', desc: 'dev.toon.at 크리에이터 계정', sub: '운영(toon.at) 계정과 따로일 수 있어요' },
    { icon: <MonitorIcon size={26} />, title: '설치형 리모컨', desc: '지금 이 프로그램', sub: '웹 리모컨은 개발 서버에 연결할 수 없어요', done: true },
  ];
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {items.map((it) => (
        <div key={it.title} className="rounded-card border border-line bg-surface-raised p-4 flex sm:flex-col items-center sm:text-center gap-3">
          <span className="relative w-14 h-14 shrink-0 rounded-pill bg-brand-tint text-link flex items-center justify-center">
            {it.icon}
            {it.done && <span className="absolute -right-1 -bottom-1 w-5 h-5 rounded-pill bg-live text-white flex items-center justify-center"><CheckIcon size={12} /></span>}
          </span>
          <div className="min-w-0">
            <div className="text-body font-semibold">{it.title}</div>
            <div className="text-caption text-text-secondary">{it.desc}</div>
            <div className="mt-1 text-micro text-text-tertiary">{it.sub}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 2. 로그인 화면 아래 버튼으로 개발 서버 로그인 화면으로 바꾸기 */
function SwitchStep() {
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        {/* 전: 체험용(목업) 로그인 화면, 아래 버튼을 강조 */}
        <MiniScreen caption="지금: 체험용 로그인">
          <MiniLine w="w-3/4" /><MiniLine w="w-full" /><MiniLine w="w-full" />
          <div className="h-5 rounded bg-brand/70" />
          <div className="mt-1 rounded-control border-2 border-brand ring-4 ring-brand/30 animate-pulse bg-brand-tint px-1.5 py-1 text-[10px] font-semibold text-link text-center">개발 서버로 전환</div>
        </MiniScreen>
        <ArrowRightIcon size={22} className="text-link rotate-90 sm:rotate-0" aria-hidden />
        {/* 후: 개발 서버 로그인 화면 */}
        <MiniScreen caption="바뀐 뒤: 개발 서버 로그인">
          <div className="text-[10px] text-center text-text-tertiary">투네이션 서버 · <b className="text-text-secondary">dev.toon.at</b></div>
          <div className="h-5 rounded bg-brand/70 flex items-center justify-center text-[10px] text-white font-semibold">투네이션 로그인</div>
          <MiniLine w="w-full" />
          <div className="h-4 rounded border border-line-strong" />
        </MiniScreen>
      </div>
      <Tip icon={<ResetIcon size={16} />}>누르면 리모컨이 잠깐 다시 열려요. 다음부터는 켤 때 바로 개발 서버 로그인 화면이 나와요.</Tip>
      {dataSource === 'mock'
        ? <Button className="w-full sm:w-auto" onClick={() => switchDataSource('server')}>지금 개발 서버로 전환</Button>
        : <p className="flex items-center gap-1.5 text-caption font-semibold text-live"><CheckIcon size={15} /> 지금 개발 서버 로그인 화면이에요. 다음 단계로 넘어가세요.</p>}
    </div>
  );
}

/** 3. 로그인 방법 두 가지 비교 */
function LoginStep() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <MethodCard
        title="투네이션 로그인"
        badge="추천"
        flow={[
          { icon: <ClickIcon size={18} />, text: '버튼 누르기' },
          { icon: <KeyIcon size={18} />, text: '로그인 창에서 아이디·SNS 로그인' },
          { icon: <CheckIcon size={16} />, text: '창이 닫히고 자동 연결' },
        ]}
        pros={['모든 기능 사용', '크루 후원까지']}
      >
        {/* 로그인 창 그림 */}
        <div className="rounded-control border border-line bg-surface overflow-hidden">
          <div className="h-4 bg-surface-head flex items-center gap-1 px-1.5">{[0, 1, 2].map((k) => <span key={k} className="w-1.5 h-1.5 rounded-pill bg-line-strong" />)}<span className="ml-1 text-[9px] text-text-tertiary">dev.toon.at/streamer/login</span></div>
          <div className="p-2 space-y-1"><MiniLine w="w-full" /><MiniLine w="w-full" /><div className="h-3 rounded bg-brand/70" /><div className="flex justify-center gap-1 pt-0.5">{[0, 1, 2, 3].map((k) => <span key={k} className="w-3 h-3 rounded-pill bg-line" />)}</div></div>
        </div>
      </MethodCard>
      <MethodCard
        title="웹 리모컨 주소로 연결"
        flow={[
          { icon: <CopyIcon size={18} />, text: '크리에이터 페이지 리모컨 창의 주소 복사' },
          { icon: <ClickIcon size={18} />, text: '로그인 화면 입력칸에 붙여 넣기' },
          { icon: <CheckIcon size={16} />, text: '[웹 리모컨 주소로 연결]' },
        ]}
        pros={['로그인 창 없이 바로']}
        cons={['크루 후원은 안 돼요']}
      >
        {/* 주소창 그림: 실제 주소의 키는 가린다 */}
        <div className="rounded-control border border-line bg-surface p-2 space-y-1.5">
          <div className="flex items-center gap-1 rounded border border-line-strong px-1.5 h-5 text-[9px] text-text-secondary">
            <span className="truncate">dev.toon.at/widget/controller/••••••</span><CopyIcon size={12} className="ml-auto shrink-0 text-link" />
          </div>
          <div className="text-[9px] text-danger font-semibold flex items-center gap-1"><ShieldAlertIcon size={12} /> 이 주소는 비밀번호처럼 다뤄 주세요</div>
        </div>
      </MethodCard>
    </div>
  );
}

/** 4. 연결됐는지 확인 */
function CheckStep() {
  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-3 items-stretch">
        {/* 설정 > 투네이션 연동 그림 */}
        <div className="flex-1 rounded-card border border-line bg-surface-raised p-3">
          <div className="text-micro font-semibold text-text-tertiary mb-2">① 설정 &gt; 투네이션 연동</div>
          <div className="flex gap-1 mb-2 text-[10px]">
            {['기본', '단축키', '투네이션 연동', '업데이트'].map((t) => (
              <span key={t} className={`px-1.5 py-0.5 rounded ${t === '투네이션 연동' ? 'bg-brand text-text-on-brand font-semibold' : 'bg-surface border border-line text-text-tertiary'}`}>{t}</span>
            ))}
          </div>
          <div className="rounded-control bg-surface border border-line px-2.5 py-2 flex items-center gap-2 text-caption">
            <span className="w-2.5 h-2.5 rounded-pill bg-live animate-pulse" />
            <span className="font-medium">실시간 연결됨 · 받은 후원 3건</span>
          </div>
          <p className="mt-2 text-micro text-text-tertiary">점이 켜지고 '실시간 연결됨'이 보이면 연결된 거예요.</p>
        </div>
        {/* 테스트 후원 그림 */}
        <div className="flex-1 rounded-card border border-line bg-surface-raised p-3">
          <div className="text-micro font-semibold text-text-tertiary mb-2">② 테스트 후원 보내 보기</div>
          <div className="space-y-1">
            <div className="rounded-control bg-brand-tint border border-brand-tint-line px-2 py-1.5 flex items-center gap-2 text-caption pop">
              <SignalIcon size={15} className="text-link" /><span className="font-semibold">텍스트</span><span className="text-text-secondary truncate">테스트 후원</span><span className="ml-auto font-mono font-semibold">1,000</span>
            </div>
            <MiniLine w="w-full" /><MiniLine w="w-5/6" />
          </div>
          <p className="mt-2 text-micro text-text-tertiary">dev.toon.at에서 후원하면 후원 리스트 맨 위에 바로 들어와요.</p>
        </div>
      </div>
      <Tip icon={<SignalIcon size={16} />}>선택: '재생 중인 후원' 강조를 쓰려면 같은 화면의 [통합 알림창 주소]에 개발 서버 알림창 주소를 넣어 주세요.</Tip>
    </div>
  );
}

/** 5. 자주 생기는 문제와 해결 */
function HelpStep() {
  const cases = [
    { icon: <WifiOffIcon size={20} />, tone: 'text-warning-text', problem: '로그인 창이 하얗게 비어 있어요', fix: '사내망(VPN)에 연결됐는지 확인' },
    { icon: <SignalIcon size={20} />, tone: 'text-warning-text', problem: "'실시간 연결 중…'에서 멈춰요", fix: '설정 > 투네이션 연동 > 웹소켓 주소를 비우고 [저장]' },
    { icon: <ShieldAlertIcon size={20} />, tone: 'text-danger', problem: "빨간 '운영 서버' 경고가 떠요", fix: '주소가 toon.at(운영)이에요. 조작이 실제 방송에 반영되니 dev 주소인지 확인' },
    { icon: <FileDownIcon size={20} />, tone: 'text-link', problem: '그 밖에 안 될 때', fix: '[연동 기록 저장] 파일을 개발 담당자에게 전달 (비밀값은 가려져요)' },
    { icon: <ResetIcon size={20} />, tone: 'text-text-secondary', problem: '체험용으로 돌아가고 싶어요', fix: '로그인 화면 아래 [체험용 목업 데이터로 돌아가기]' },
  ];
  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
      {cases.map((c) => (
        <li key={c.problem} className="rounded-card border border-line bg-surface-raised p-3 flex gap-3">
          <span className={`w-9 h-9 shrink-0 rounded-pill bg-surface border border-line flex items-center justify-center ${c.tone}`}>{c.icon}</span>
          <div className="min-w-0">
            <div className="text-body font-semibold">{c.problem}</div>
            <div className="mt-0.5 text-caption text-text-secondary flex gap-1"><ArrowRightIcon size={15} className="shrink-0 mt-0.5 text-link" /><span>{c.fix}</span></div>
          </div>
        </li>
      ))}
      <li className="md:col-span-2 flex items-center gap-2 text-caption text-text-tertiary pt-1"><HelpIcon size={16} /> 이 안내는 로그인 화면의 [연결 안내 보기]로 언제든 다시 볼 수 있어요.</li>
    </ul>
  );
}

// ---------------------------------------------------------------- 그림 부품

/** 작은 화면 그림 (로그인 카드 흉내) */
function MiniScreen({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure className="flex flex-col items-center gap-1.5">
      <div className="w-40 rounded-card border border-line bg-surface shadow-float p-2.5 space-y-1.5">
        <div className="mx-auto w-10 h-2 rounded-pill bg-text-tertiary/50" />
        {children}
      </div>
      <figcaption className="text-micro text-text-secondary">{caption}</figcaption>
    </figure>
  );
}

/** 그림 속 입력칸·글줄 자리 */
function MiniLine({ w }: { w: string }) {
  return <div className={`${w} h-3 rounded bg-surface-sunken border border-line`} />;
}

/** 로그인 방법 카드: 그림 + 순서 + 장단점 */
function MethodCard({ title, badge, flow, pros, cons = [], children }: { title: string; badge?: string; flow: { icon: ReactNode; text: string }[]; pros: string[]; cons?: string[]; children: ReactNode }) {
  return (
    <div className={`rounded-card border p-3 space-y-3 ${badge ? 'border-brand bg-brand-tint/40' : 'border-line bg-surface-raised'}`}>
      <div className="flex items-center gap-2">
        <span className="text-body font-semibold">{title}</span>
        {badge && <span className="px-1.5 py-0.5 rounded-pill bg-brand text-text-on-brand text-micro font-bold">{badge}</span>}
      </div>
      {children}
      <ol className="space-y-1.5">
        {flow.map((f, i) => (
          <li key={f.text} className="flex items-center gap-2 text-caption">
            <span className="w-5 h-5 shrink-0 rounded-pill bg-surface border border-line text-micro font-bold text-text-secondary flex items-center justify-center">{i + 1}</span>
            <span className="text-link shrink-0">{f.icon}</span>
            <span className="text-text-body">{f.text}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-1">
        {pros.map((p) => <span key={p} className="px-2 py-0.5 rounded-pill bg-surface border border-line text-micro text-live font-semibold">✓ {p}</span>)}
        {cons.map((c) => <span key={c} className="px-2 py-0.5 rounded-pill bg-surface border border-line text-micro text-danger font-semibold">✕ {c}</span>)}
      </div>
    </div>
  );
}

/** 짧은 도움말 한 줄 */
function Tip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <p className="flex gap-2 rounded-control bg-surface-raised border border-line px-3 py-2 text-caption text-text-secondary"><span className="shrink-0 mt-0.5 text-link">{icon}</span><span>{children}</span></p>;
}
