import { SNS_MARK, type SnsName } from '../components/icons/brands';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon } from '../components/icons';
import { useEffect, useState } from 'react';
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import { LOGIN_CANCELLED, openUrl, type LoginMethodId, type LoginMethodInfo } from '../platform';
import { Alert, Button, fieldClass } from '../components/ui';
import { Logo } from '../components/Brand';
import { MaintenanceView, SUPPORT_URL, SuspendedView } from '../components/StatusScreens';
import { canUseServer, dataSource, switchDataSource } from '../lib/dataSource';
import { isProductionHost, parseControllerUrl } from '../api/toonaServer';
import { desktop } from '../platform';
import { DevServerBanner, DevServerGuide, GUIDE_STEP } from './DevServerGuide';

const LOGIN_HELP = 'https://toon.at/streamer/login';
const ID_MAX = 25;

/** 진입 화면 바탕. 설치형은 맨 위 40px에 창 끌기 띠(EntryBar)가 있어 그만큼 위를 비운다 */
function Screen({ children }: { children: React.ReactNode }) {
  return <div className={`fixed inset-0 z-entry flex items-center justify-center bg-canvas text-text p-4 overflow-auto ${desktop ? 'pt-12' : ''}`}>{children}</div>;
}

/** 스플래시 (p30) — 로고/네이밍 확정 전 임시 */
export function Splash() {
  return (
    <Screen>
      <div className="text-center">
        <Logo height={32} className="mx-auto" />
        <p className="mt-3 text-body font-semibold text-text-secondary">투네이션 리모컨</p>
        <div className="mt-8 mx-auto w-6 h-6 rounded-pill border-2 border-live border-t-transparent animate-spin" aria-label="불러오는 중" />
      </div>
    </Screen>
  );
}

const savedId = () => {
  try {
    return localStorage.getItem('toona.savedId') ?? '';
  } catch {
    return '';
  }
};

/** 투네이션 리모컨 로그인 (p31, 모바일 p90) */
export function Login() {
  return dataSource === 'server' ? <ServerLogin /> : <MockLogin />;
}

/**
 * 투네이션 서버(개발 서버) 로그인. 보여 줄 로그인 방법은 메인 프로세스가 정한다
 * (electron/server/endpoints.ts의 LOGIN_METHODS → server.loginMethods()). 순서대로 한 칸씩 그린다.
 *  - web: 투네이션 웹 로그인 창. 아이디·비밀번호·캡차·SNS는 그 창이 처리하고, 끝나면 리모컨이 세션(알림창 해시)을 받아 온다
 *  - controller: 웹 리모컨 주소 붙여 넣기
 *  - password: 앱 안 아이디·비밀번호 로그인 (기존 앱 방식, 켰을 때만 보인다)
 */
function ServerLogin() {
  const [host, setHost] = useState('');
  const [methods, setMethods] = useState<LoginMethodInfo[] | null>(null);
  const [url, setUrl] = useState('');
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState<LoginMethodId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  // 로그인이 안 될 때 원인 확인용: 서버와 주고받은 기록(비밀값은 가림)을 파일로 저장
  const exportLog = async () => {
    const r = await desktop?.server.exportLog();
    if (r?.ok) setSaved(r.path ?? '');
  };
  useEffect(() => {
    void desktop?.server.info().then((i) => setHost(new URL(i.host).host));
    void desktop?.server.loginMethods().then(setMethods);
  }, []);
  // 로그인 창에서 로그인을 마치면 창을 숨기고 로그인 정보를 확인한다. 그동안 버튼에 확인 중임을 보여 준다
  const [checking, setChecking] = useState(false);
  useEffect(() => desktop?.server.onEvent((ev) => ev.type === 'loginCheck' && setChecking(ev.state === 'checking')), []);
  const run = async (kind: LoginMethodId) => {
    setBusy(kind);
    setError(null);
    const r = await api.serverLogin(kind, kind === 'controller' ? url : kind === 'password' ? { username: id, password: pw } : undefined);
    setBusy(null);
    setChecking(false);
    if (!r.ok && r.error !== LOGIN_CANCELLED) setError(r.error);
  };
  const field = `${fieldClass} w-full !h-11 px-3`;
  /** 로그인 방법 하나의 칸. 두 번째 칸부터는 위에 구분선을 둔다 */
  const section = (m: LoginMethodInfo, first: boolean) => {
    const divided = first ? '' : 'mt-6 pt-4 border-t border-line';
    switch (m.id) {
      case 'web':
        return (
          <div key={m.id} className={divided}>
            <Button size="lg" className="w-full" disabled={!!busy} onClick={() => void run('web')}>{busy === 'web' ? (checking ? '로그인 확인 중…' : '로그인 창에서 로그인해 주세요…') : m.label}</Button>
            <p className="mt-2 text-micro text-text-tertiary text-center">투네이션 로그인 창이 열립니다. 아이디·SNS 로그인 모두 그 창에서 하면 됩니다.</p>
          </div>
        );
      case 'password':
        return (
          <form key={m.id} className={`${divided} space-y-2`} onSubmit={(e) => { e.preventDefault(); void run('password'); }}>
            <div className="text-caption font-semibold text-text-secondary">투네이션 통합 계정</div>
            <input aria-label="아이디" className={field} placeholder="아이디" maxLength={ID_MAX} value={id} onChange={(e) => setId(e.target.value.slice(0, ID_MAX))} autoComplete="username" />
            <input aria-label="비밀번호" className={field} placeholder="비밀번호" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            <Button type="submit" size="lg" className="w-full" disabled={!id.trim() || !pw || !!busy}>{busy === 'password' ? '보안 확인 창에서 계속해 주세요…' : m.label}</Button>
          </form>
        );
      case 'controller':
        return (
          <div key={m.id} className={`${divided} space-y-2`}>
            <div className="text-caption font-semibold text-text-secondary">{m.label}</div>
            <input aria-label="웹 리모컨 주소" type="password" autoComplete="off" className={field} placeholder="https://…/widget/controller/…" value={url} onChange={(e) => setUrl(e.target.value)} />
            <ControllerUrlHint url={url} />
            <Button variant="secondary" className="w-full" disabled={!parseControllerUrl(url) || !!busy} onClick={() => void run('controller')}>{busy === 'controller' ? '연결 중…' : m.label}</Button>
          </div>
        );
    }
  };
  return (
    <Screen>
      <div className="w-full max-w-sm rounded-card bg-surface border border-line p-6">
        <div className="text-center mb-6">
          <Logo height={32} lang="kr" className="mx-auto" />
          <h1 className="mt-2 text-body font-semibold text-text-secondary">투네이션 리모컨 로그인</h1>
          <p className="mt-1 text-caption text-text-tertiary">투네이션 서버 · <b className="text-text-secondary">{host || '…'}</b></p>
        </div>
        {methods?.map((m, i) => section(m, i === 0))}
        <div className="mt-5 flex flex-wrap justify-center gap-x-4 gap-y-1 text-caption text-text-tertiary">
          <button className="hover:underline text-link font-semibold" onClick={() => setGuide(true)}>연결 안내 보기</button>
          <button className="hover:underline" onClick={() => void exportLog()}>연동 기록 저장</button>
          <button className="hover:underline" onClick={() => switchDataSource('mock')}>체험용 목업 데이터로 돌아가기</button>
        </div>
        {saved && <p className="mt-2 text-micro text-text-secondary text-center break-all">저장했습니다: {saved}</p>}
      </div>
      {error && <Alert title="로그인 실패" message={error} onClose={() => setError(null)} />}
      {guide && <DevServerGuide start={GUIDE_STEP.login} onClose={() => setGuide(false)} />}
    </Screen>
  );
}

/** 웹 리모컨 주소 입력 안내: 어느 서버인지, 운영 서버면 경고 */
export function ControllerUrlHint({ url }: { url: string }) {
  if (!url.trim()) return <p className="text-micro text-text-tertiary">웹 리모컨(투네이션 크리에이터 페이지의 리모컨) 창의 주소를 붙여 넣으세요. 이 주소는 비밀번호처럼 다뤄 주세요.</p>;
  const c = parseControllerUrl(url);
  if (!c) return <p className="text-micro text-danger">…/widget/controller/… 형식의 주소가 아닙니다.</p>;
  const host = new URL(c.host).host;
  return isProductionHost(c.host)
    ? <p className="text-micro text-danger font-semibold">운영 서버({host})입니다. 연결하면 일시정지·볼륨·후원 사용 등 조작이 실제 방송에 바로 반영됩니다.</p>
    : <p className="text-micro text-text-secondary">서버: {host}</p>;
}

function MockLogin() {
  const [id, setId] = useState(savedId);
  const [pw, setPw] = useState('');
  const [keep, setKeep] = useState(true);
  const [remember, setRemember] = useState(() => !!savedId());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await api.login(id, pw, keep);
    setBusy(false);
    try {
      if (remember) localStorage.setItem('toona.savedId', id);
      else localStorage.removeItem('toona.savedId');
    } catch {
      /* noop */
    }
    if (!res.ok) setError(res.reason === 'mismatch' ? '아이디 또는 비밀번호가 일치하지 않습니다.' : '로그인에 실패했습니다.');
  };
  const sns = async (provider: string) => {
    const res = await api.loginWithSns(provider);
    if (!res.ok) setError('로그인에 실패했습니다.');
  };
  const field = `${fieldClass} w-full !h-11 px-3`;

  return (
    <Screen>
      {/* 카드 아래에 직원용 개발 서버 연결 띠를 붙이려고 세로로 묶는다 (설치형만, DevServerGuide.tsx) */}
      <div className="w-full max-w-sm flex flex-col items-center my-auto">
      <div className="w-full rounded-card bg-surface border border-line p-6">
        <div className="text-center mb-6">
          <Logo height={32} lang="kr" className="mx-auto" />
          <h1 className="mt-2 text-body font-semibold text-text-secondary">투네이션 리모컨 로그인</h1>
        </div>
        <form onSubmit={submit} className="space-y-2.5">
          <div className="text-caption font-semibold text-text-secondary">투네이션 통합 계정</div>
          <input aria-label="아이디" className={field} placeholder="아이디" maxLength={ID_MAX} value={id} onChange={(e) => setId(e.target.value.slice(0, ID_MAX))} autoComplete="username" />
          <input aria-label="비밀번호" className={field} placeholder="비밀번호" type="password" maxLength={ID_MAX} value={pw} onChange={(e) => setPw(e.target.value.slice(0, ID_MAX))} autoComplete="current-password" />
          <div className="flex items-center gap-4 text-caption text-text-secondary">
            <label className="flex items-center gap-1.5"><input type="checkbox" className="check" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> 로그인 상태 유지</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" className="check" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> 아이디 저장</label>
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? '로그인 중…' : '로그인'}</Button>
        </form>
        <div className="mt-3 flex justify-center gap-3 text-caption text-text-secondary">
          {['아이디 찾기', '비밀번호 찾기', '회원가입'].map((l) => (
            <button key={l} onClick={() => openUrl(LOGIN_HELP)} className="hover:underline">{l}</button>
          ))}
        </div>
        <div className="mt-6">
          <div className="text-center text-caption font-semibold text-text-secondary mb-2">SNS 계정으로 로그인</div>
          <div className="grid grid-cols-4 gap-2">
            {(Object.keys(SNS_MARK) as SnsName[]).map((name) => (
              <Button key={name} variant="secondary" size="sm" className="!px-0 flex items-center justify-center gap-1.5" onClick={() => sns(name)}>{SNS_MARK[name]}{name}</Button>
            ))}
          </div>
          <p className="mt-3 text-micro text-text-tertiary text-center">※ 일부 플랫폼 로그인 기능의 "이 컴퓨터를 기억합니다" 기능은 작동되지 않습니다.</p>
        </div>
      </div>
      {canUseServer && <DevServerBanner />}
      </div>
      {error && <Alert title="로그인 실패" message={error} onClose={() => setError(null)} />}
    </Screen>
  );
}

/** 로그인 계정 선택 (p32) — 차세대 통합계정 적용 시 삭제 예정 */
export function Accounts() {
  const accounts = useData((d) => d.session.accounts) ?? [];
  return (
    <Screen>
      <div className="w-full max-w-sm">
        <h1 className="text-center text-title-widget mb-4">로그인 계정 선택</h1>
        <ul className="space-y-2">
          {accounts.map((a) => (
            <li key={a.id}>
              <button onClick={() => api.selectAccount(a.id)} className="w-full h-14 px-4 rounded-card bg-surface border border-line flex items-center gap-3 hover:border-live hover:bg-surface-raised">
                <span className="w-9 h-9 rounded-pill bg-brand-tint text-link font-bold flex items-center justify-center">{a.nickname[0]}</span>
                <span className="text-body font-semibold">{a.nickname}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Screen>
  );
}

/** 광고 팝업 (p33): 관리자 배너 연동, 좌우 롤링, 오늘 하루 열지 않음 */
export function AdPopup() {
  // 투네이션 관리자 배너 시스템 이미지 (서버: banner/get/list, 목업: 체험 이미지). 10초마다 다음으로 넘긴다 (기존 앱)
  const banners = useData((d) => d.banners);
  const [i, setI] = useState(0);
  const [hideToday, setHideToday] = useState(false);
  const n = banners.length;
  useEffect(() => {
    if (n < 2) return;
    const t = setTimeout(() => setI((x) => (x + 1) % n), 10_000);
    return () => clearTimeout(t);
  }, [i, n]);
  if (!n) return null;
  const b = banners[Math.min(i, n - 1)];
  return (
    <div className="fixed inset-0 z-modal flex items-center justify-center bg-scrim p-4">
      <div role="dialog" aria-label="광고" className="pop w-full max-w-sm rounded-card overflow-hidden bg-surface border border-line shadow-float text-text">
        <div className="relative">
          <button className="block w-full" onClick={() => b.url && openUrl(b.url)} aria-label="광고 새 창">
            <img src={b.image} alt="" className="w-full aspect-video object-cover bg-surface-sunken" />
          </button>
          {n > 1 && (
            <>
              <button aria-label="이전" onClick={() => setI((i + n - 1) % n)} className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-pill bg-black/40 text-white flex items-center justify-center"><ChevronLeftIcon size={18} /></button>
              <button aria-label="다음" onClick={() => setI((i + 1) % n)} className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-pill bg-black/40 text-white flex items-center justify-center"><ChevronRightIcon size={18} /></button>
              <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1.5">
                {banners.map((_, k) => <span key={k} className={`w-1.5 h-1.5 rounded-pill ${k === i ? 'bg-white' : 'bg-white/40'}`} />)}
              </div>
            </>
          )}
        </div>
        <div className="flex items-center justify-between px-4 h-11 text-caption border-t border-line">
          <label className="flex items-center gap-1.5 text-text-secondary"><input type="checkbox" className="check" checked={hideToday} onChange={(e) => setHideToday(e.target.checked)} /> 오늘 하루 열지 않음</label>
          <button className="font-semibold text-text hover:text-link" onClick={() => api.dismissAd(hideToday)}>닫기</button>
        </div>
      </div>
    </div>
  );
}

/** 점검 화면 (p34). 관리자 웹에서 정한 점검이면 기간·안내 문구·공지 링크를 함께 보여 준다. */
export function Maintenance() {
  const info = useData((d) => d.session.maintenance);
  return (
    <Screen>
      <MaintenanceView info={info} onRetry={api.retryMaintenance} onOpenNotice={openUrl} />
    </Screen>
  );
}

/** 이용 정지 화면: 관리자 웹에서 정지한 회원 */
export function Suspended() {
  const info = useData((d) => d.session.suspended);
  if (!info) return null;
  return (
    <Screen>
      <SuspendedView info={info} onLogout={api.leaveSuspended} onContact={() => openUrl(SUPPORT_URL)} />
    </Screen>
  );
}

/** 버전 업데이트 (p35) */
export function Update() {
  const version = useData((d) => d.version);
  const progress = useData((d) => d.session.updateProgress);
  return (
    <Screen>
      <div className="w-full max-w-xs text-center">
        <DownloadIcon size={36} className="mx-auto text-link" />
        <p className="mt-4 text-[0.875rem] font-semibold">버전이 업데이트 되었습니다.</p>
        <p className="text-caption text-text-secondary mt-1">투네이션 리모컨 V{version}</p>
        {progress === undefined ? (
          <Button className="mt-6 w-full" onClick={api.installUpdate}>지금 설치</Button>
        ) : (
          <div className="mt-6">
            <div className="h-2 rounded-pill bg-surface-raised border border-line overflow-hidden"><div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} /></div>
            <p className="mt-2 text-caption text-text-secondary">업데이트 파일을 다운 받는 중입니다.</p>
          </div>
        )}
      </div>
    </Screen>
  );
}

/** 투네이션 ID 없는 크리에이터의 로그인 만료 (p36) */
export function Expired() {
  return (
    <Screen>
      <div className="w-full max-w-xs text-center">
        <p className="text-[0.875rem] font-semibold">다시 로그인 해주세요.</p>
        <p className="mt-2 text-caption text-text-secondary">로그인 유지 시간이 만료되어 자동으로 로그아웃 되었습니다.</p>
        <Button className="mt-6 w-full" onClick={api.logout}>로그인</Button>
      </div>
    </Screen>
  );
}
