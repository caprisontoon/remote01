import { ExternalLink, Plus, RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, settingsStore } from '../state/app';
import { uiStore } from '../state/ui';
import { useStore } from '../state/store';
import { NARROW_WIDTH, useData, useViewportWidth } from '../lib/hooks';
import { LANGUAGES, useT } from '../lib/i18n';
import { desktop, isDesktop, openUrl, type UpdateStatus } from '../platform';
import { APP_VERSION } from '../state/data';
import type { Language, Shortcut, ShortcutAction } from '../types';
import { Button, Confirm, IconButton, Modal, Segmented, Toggle, fieldClass } from '../components/ui';
import { uid } from '../api/mockData';
import { useInstall } from '../lib/pwa';
import { canUseServer, dataSource, switchDataSource } from '../lib/dataSource';
import { parseControllerUrl } from '../api/toonaServer';
import { ControllerUrlHint } from './Entry';

type Tab = 'basic' | 'shortcut' | 'live' | 'update' | 'info';

/** 설정 (p14~16, 웹 p87, 모바일 p104~105) */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('basic');
  const narrow = useViewportWidth() < NARROW_WIDTH;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'basic', label: '기본' },
    { id: 'shortcut', label: '단축키' },
    { id: 'live', label: '투네이션 연동' },
    { id: 'update', label: '업데이트' },
    { id: 'info', label: '정보' },
  ];
  return (
    <Modal title={t('설정')} onClose={onClose} width="max-w-2xl">
      {/* 좁은 창: 왼쪽 메뉴 대신 위쪽 밑줄 탭 */}
      <div className={`flex min-h-[380px] ${narrow ? 'flex-col' : ''}`}>
        <nav className={narrow ? 'flex shrink-0 px-2 border-b border-line overflow-x-auto [scrollbar-width:none]' : 'w-40 shrink-0 p-2 space-y-0.5 bg-canvas border-r border-line'}>
          {tabs.map((x) => (
            <button
              key={x.id}
              onClick={() => setTab(x.id)}
              className={
                narrow
                  ? `shrink-0 h-10 px-3 text-body whitespace-nowrap border-b-2 -mb-px ${tab === x.id ? 'border-live text-text font-semibold' : 'border-transparent text-text-secondary hover:text-text'}`
                  : `w-full h-[34px] px-3 rounded-control text-left text-body ${tab === x.id ? 'bg-brand-tint text-text font-semibold shadow-[inset_3px_0_0_rgb(var(--live))]' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`
              }
            >
              {t(x.label)}
            </button>
          ))}
        </nav>
        <div className={`flex-1 overflow-auto ${narrow ? 'p-4' : 'p-5'}`}>{tab === 'basic' ? <BasicSettings /> : tab === 'shortcut' ? <ShortcutSettings /> : tab === 'live' ? <LiveSettings /> : tab === 'update' ? <UpdateSettings /> : <InfoSettings />}</div>
      </div>
    </Modal>
  );
}

export function BasicSettings() {
  const t = useT();
  const s = useStore(settingsStore, (x) => x);
  const [logout, setLogout] = useState(false);
  const row = 'flex items-center justify-between gap-4 py-3 border-b border-line-subtle';
  return (
    <div className="text-body text-text">
      <div className={row}>
        <span className="font-semibold">{t('테마')}</span>
        <Segmented
          className="w-56"
          value={s.theme}
          onChange={(theme) => api.updateSettings({ theme })}
          options={[{ value: 'light', label: t('라이트 모드') }, { value: 'dark', label: t('다크 모드') }]}
        />
      </div>
      <div className={row}>
        <span className="font-semibold">{t('텍스트 크기')}</span>
        <Segmented
          className="w-56"
          value={s.textScale}
          onChange={(textScale) => api.updateSettings({ textScale })}
          options={([100, 125, 150] as const).map((n) => ({ value: n, label: `${n}%` }))}
        />
      </div>
      <div className={row}>
        <label htmlFor="lang" className="font-semibold">{t('언어')}</label>
        {/* 언어 이름은 그 언어로 쓴다 (번역하지 않음) */}
        <select id="lang" translate="no" value={s.language} onChange={(e) => api.updateSettings({ language: e.target.value as Language })} className={`${fieldClass} w-56`}>
          {LANGUAGES.map((l) => (
            <option key={l.value} value={l.value}>{l.label}</option>
          ))}
        </select>
      </div>
      <div className="py-3 border-b border-line-subtle space-y-3">
        <span className="font-semibold">{t('후원 차단 설정')}</span>
        <div className="flex items-center justify-between gap-4 pl-3">
          <span>{t('차단 버튼 표시')}</span>
          <Toggle on={s.showBlockButton} onChange={(v) => api.updateSettings({ showBlockButton: v })} label={t('차단 버튼 표시')} />
        </div>
        {/* '차단 버튼 표시'가 ON일 때만 노출 (p14 ②) */}
        {s.showBlockButton && (
          <div className="flex items-center justify-between gap-4 pl-3">
            <span>{t('후원 차단 시 허용/거절하지 않은 영상후원 상태 유지')}</span>
            <Toggle on={s.keepVideoOnBlock} onChange={(v) => api.updateSettings({ keepVideoOnBlock: v })} label="영상후원 상태 유지" />
          </div>
        )}
      </div>
      <div className="pt-4">
        <Button variant="secondary" onClick={() => setLogout(true)}>{t('로그아웃')}</Button>
      </div>
      {logout && <Confirm danger confirmLabel={t('로그아웃')} message={t('로그아웃 하시겠습니까?')} onConfirm={() => { setLogout(false); uiStore.set({ settingsOpen: false }); api.logout(); }} onCancel={() => setLogout(false)} />}
    </div>
  );
}

const ACTIONS: { id: ShortcutAction; label: string }[] = [
  { id: 'alertPause', label: '알림 일시 정지' },
  { id: 'alertSkip', label: '알림 스킵' },
  { id: 'drawingPause', label: '그림 일시 정지' },
  { id: 'drawingSkip', label: '그림 스킵' },
  { id: 'drawPause', label: '뽑기 일시 정지' },
  { id: 'drawSkip', label: '뽑기 스킵' },
  { id: 'videoAutoplay', label: '영상 자동 재생 켜기/끄기' },
  { id: 'videoAudioOnly', label: '영상 음성만 재생 켜기/끄기' },
];
const MAX_SHORTCUTS = 20;

/** 키 입력을 Electron accelerator 문자열로 (예: Ctrl+Shift+K) */
export function toAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Super');
  let key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.code.startsWith('Numpad') ? `num${e.code.slice(6)}` : e.key;
  if (key === ' ') key = 'Space';
  if (key.length === 1) key = key.toUpperCase();
  // 조합키 없이는 F1~F24만 받는다 (Tab·글자 하나 같은 키를 전역 단축키로 잡으면 다른 프로그램에서도 그 키가 먹지 않는다)
  if (parts.length === 0 && !/^F\d{1,2}$/.test(key)) return null;
  parts.push(key);
  return parts.join('+');
}

/** 단축키 (p15). 설치형 전용 — 웹에서는 안내 문구만 (p87). */
export function ShortcutSettings() {
  const shortcuts = useStore(settingsStore, (s) => s.shortcuts);
  const [failed, setFailed] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!desktop) return;
    desktop.setShortcuts(shortcuts).then((res) => setFailed(new Set(res.filter((r) => !r.ok).map((r) => r.id))));
  }, [shortcuts]);

  if (!isDesktop) return <div className="h-full min-h-[200px] flex items-center justify-center text-body text-text-secondary">PC 버전에서만 이용할 수 있습니다.</div>;

  const update = (list: Shortcut[]) => api.updateSettings({ shortcuts: list });
  return (
    <div className="text-body text-text space-y-3">
      <p className="rounded-card bg-surface-raised border border-warning/60 text-text-body p-3 leading-relaxed">
        리모컨이 실행되는 동안에는 설정 되어있는 단축키가 우선적으로 작동하여 기존 기능이 동작하지 않습니다. ex) ctrl+c로 설정 시 기존 복사하기 기능이 동작하지 않음.
        <br />타 프로그램과 단축키가 중첩 될 경우 정상적으로 작동되지 않을 수 있습니다.
      </p>
      <Button variant="secondary" disabled={shortcuts.length >= MAX_SHORTCUTS} onClick={() => update([...shortcuts, { id: uid('sc'), action: '', accelerator: '' }])}>
        <span className="inline-flex items-center gap-1"><Plus size={13} /> 단축키 추가</span>
      </Button>
      <ul className="space-y-2">
        {shortcuts.map((sc) => (
          <li key={sc.id} className="flex items-center gap-2">
            <select aria-label="기능 선택" value={sc.action} onChange={(e) => update(shortcuts.map((x) => (x.id === sc.id ? { ...x, action: e.target.value as ShortcutAction } : x)))} className={`${fieldClass} w-48`}>
              <option value="">기능 선택</option>
              {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <input
              aria-label="단축키"
              readOnly
              value={sc.accelerator}
              placeholder="단축키를 입력하세요."
              title="Ctrl·Alt·Shift와 함께 누르거나 F1~F12 (Esc·Backspace로 지우기)"
              onKeyDown={(e) => {
                const plain = !e.ctrlKey && !e.altKey && !e.metaKey;
                // Tab·Shift+Tab은 다음 칸으로 이동 (키보드로도 빠져나갈 수 있게)
                if (plain && e.key === 'Tab') return;
                e.preventDefault();
                // Esc·Backspace·Delete: 입력한 단축키 지우기
                if (plain && !e.shiftKey && ['Escape', 'Backspace', 'Delete'].includes(e.key)) {
                  e.stopPropagation();
                  return update(shortcuts.map((x) => (x.id === sc.id ? { ...x, accelerator: '' } : x)));
                }
                const acc = toAccelerator(e.nativeEvent);
                if (acc) update(shortcuts.map((x) => (x.id === sc.id ? { ...x, accelerator: acc } : x)));
              }}
              className={`${fieldClass} flex-1 font-num ${failed.has(sc.id) ? '!border-danger' : ''}`}
            />
            <IconButton label="항목 삭제" onClick={() => update(shortcuts.filter((x) => x.id !== sc.id))} className="hover:!text-danger"><X size={14} /></IconButton>
          </li>
        ))}
      </ul>
      {failed.size > 0 && <p className="text-danger">빨간 테두리의 단축키는 다른 프로그램이 사용 중이라 등록하지 못했습니다.</p>}
      <p className="text-text-tertiary">최대 {MAX_SHORTCUTS}개까지 추가할 수 있습니다.</p>
    </div>
  );
}

const RELEASES_URL = 'https://github.com/caprisontoon/remote01/releases';

/** 업데이트 (설치형): 지금 버전·상태, [지금 확인], 자동으로 확인 켜기/끄기 (electron/updater.ts) */
export function UpdateSettings() {
  const [info, setInfo] = useState<{ version: string; autoCheck: boolean; packaged: boolean } | null>(null);
  const [st, setSt] = useState<UpdateStatus>({ state: 'idle' });
  useEffect(() => {
    if (!desktop?.updates) return;
    void desktop.updates.info().then(setInfo);
    void desktop.updates.status().then(setSt);
    return desktop.updates.onStatus(setSt);
  }, []);
  const version = info?.version ?? APP_VERSION;
  const row = 'flex items-center justify-between gap-4 py-3.5 border-b border-line-subtle';
  const busy = st.state === 'checking' || st.state === 'downloading' || st.state === 'downloaded';
  const statusText =
    !desktop ? '웹 리모컨은 새로 열 때 항상 최신 버전이에요.'
    : st.state === 'checking' ? '새 버전이 있는지 확인하는 중…'
    : st.state === 'latest' ? `최신 버전이에요. (${new Date(st.checkedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 확인)`
    : st.state === 'available' ? `새 버전 ${st.version}이 있어요.`
    : st.state === 'downloading' ? `새 버전 ${st.version} 받는 중… ${st.percent}%`
    : st.state === 'downloaded' ? '설치하고 다시 켜는 중…'
    : st.state === 'checkFailed' ? `확인하지 못했어요. ${st.message}`
    : st.state === 'error' ? `업데이트하지 못했어요. ${st.message}`
    : '[지금 확인]을 누르면 새 버전이 있는지 확인해요.';
  const tone = st.state === 'available' ? 'text-link font-semibold' : st.state === 'checkFailed' || st.state === 'error' ? 'text-danger' : 'text-text-secondary';
  return (
    <div className="text-body text-text">
      <h3 className="text-title-widget mb-1">업데이트</h3>
      <div className={row}>
        <div className="min-w-0">
          <div className="font-semibold">
            지금 버전 <span className="font-num">{version}</span>
          </div>
          <div className={`mt-0.5 text-caption ${tone}`} role="status">
            {statusText}
          </div>
          {st.state === 'downloading' && (
            <div className="mt-2 h-1.5 w-56 rounded-pill bg-surface-raised border border-line overflow-hidden">
              <div className="h-full bg-brand transition-all" style={{ width: `${st.percent}%` }} />
            </div>
          )}
        </div>
        {desktop?.updates && (
          <div className="shrink-0 flex gap-2">
            {(st.state === 'available' || st.state === 'error') && <Button size="sm" onClick={() => void desktop!.updates.download()}>업데이트</Button>}
            <Button size="sm" variant="outline" disabled={busy} className="inline-flex items-center gap-1.5" onClick={() => void desktop!.updates.check()}>
              <RefreshCw size={14} className={st.state === 'checking' ? 'animate-spin' : ''} /> 지금 확인
            </Button>
          </div>
        )}
      </div>
      {desktop?.updates && (
        <div className={row}>
          <div className="min-w-0">
            <div className="font-semibold">자동으로 확인</div>
            <div className="mt-0.5 text-caption text-text-secondary">프로그램을 켤 때 새 버전이 있는지 확인하고 알려 줘요.</div>
          </div>
          <Toggle
            on={info?.autoCheck ?? true}
            label="자동으로 확인"
            onChange={(v) => {
              setInfo((x) => (x ? { ...x, autoCheck: v } : x));
              void desktop!.updates.setAutoCheck(v);
            }}
          />
        </div>
      )}
      <p className="mt-4 rounded-card border border-line bg-surface-raised px-3 py-2.5 text-caption text-text-secondary">
        새 버전은{' '}
        <button className="text-link font-semibold inline-flex items-center gap-0.5 hover:underline" onClick={() => openUrl(RELEASES_URL)}>
          GitHub 릴리스 <ExternalLink size={11} />
        </button>
        에서 받아요.
      </p>
    </div>
  );
}

export function InfoSettings() {
  const version = useData((d) => d.version);
  const method = useData((d) => d.session.user?.loginMethod ?? '-');
  return (
    <div className="text-body text-text space-y-4">
      <h3 className="text-title-widget">투네이션 크리에이터 리모컨</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-text-secondary">리모컨 버전</dt><dd>{version} <span className="text-text-tertiary">({import.meta.env.VITE_BUILD})</span></dd>
        <dt className="text-text-secondary">로그인 방법</dt><dd>{method}</dd>
        <dt className="text-text-secondary">공식 홈페이지</dt>
        <dd><button className="text-link font-semibold inline-flex items-center gap-1" onClick={() => openUrl('https://toon.at')}>https://toon.at <ExternalLink size={11} /></button></dd>
      </dl>
      {!desktop && <InstallApp />}
    </div>
  );
}

/** 웹 리모컨을 PC·휴대폰에 앱처럼 설치 (PWA). 서명이 필요 없어 스마트 앱 컨트롤이 켜진 PC에서도 쓸 수 있다 */
function InstallApp() {
  const { canInstall, installed, install } = useInstall();
  return (
    <div className="rounded-card border border-line bg-surface-raised p-3 space-y-2">
      <p className="font-semibold">앱으로 설치</p>
      {installed ? (
        <p className="text-caption text-text-secondary">설치된 앱으로 실행 중입니다. 새 버전은 다음에 열 때 자동으로 반영됩니다.</p>
      ) : (
        <>
          <p className="text-caption text-text-secondary">웹 리모컨을 시작 메뉴·작업 표시줄에서 여는 앱으로 설치합니다. 설치 파일이 필요 없고, 새 버전은 자동으로 반영됩니다.</p>
          {canInstall ? (
            <Button size="sm" onClick={() => void install()}>앱으로 설치</Button>
          ) : (
            <p className="text-caption text-text-tertiary">Edge·Chrome 주소창 오른쪽의 [앱 설치] 아이콘을 누르거나, 메뉴(⋯) → 앱 → 이 사이트를 앱으로 설치를 선택하세요.</p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * 투네이션 연동: 알림창 웹소켓으로 실제 후원을 받아 후원 리스트에 보여준다.
 * 일시정지·스킵 같은 제어는 아직 서버 프로토콜이 확인되지 않아 연동되지 않는다.
 */
export function LiveSettings() {
  if (dataSource === 'server') return <ServerSettings />;
  return (
    <div className="space-y-6">
      {canUseServer && (
        <div className="rounded-card border border-line bg-surface-raised p-4 space-y-2 text-body text-text">
          <p className="font-semibold">투네이션 서버 연결</p>
          <p className="text-caption text-text-secondary">체험용 목업 대신 투네이션 서버(기본: 개발 서버 dev.toon.at)에 로그인해 실제 데이터로 리모컨을 씁니다. 사내망에서만 접속되는 서버는 사내망에 연결된 PC에서 사용하세요.</p>
          <Button size="sm" onClick={() => switchDataSource('server')}>투네이션 서버로 전환</Button>
          <ControllerConnect onDone={() => switchDataSource('server')} />
        </div>
      )}
      <AlertboxSettings />
    </div>
  );
}

/** 투네이션 서버 연동 상태·주소·연동 기록 (서버 모드) */
function ServerSettings() {
  const live = useData((d) => d.live);
  const user = useData((d) => d.session.user);
  const [host, setHost] = useState('');
  const [ws, setWs] = useState('');
  const [apiHost, setApiHost] = useState('');
  const [apiDefault, setApiDefault] = useState('');
  const [initial, setInitial] = useState({ host: '', ws: '', api: '' });
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => {
    void desktop?.server.info().then((i) => {
      setHost(i.host);
      setWs(i.wsBase);
      setApiHost(i.apiHost);
      setApiDefault(i.apiDefault);
      setInitial({ host: i.host, ws: i.wsBase, api: i.apiHost });
    });
  }, []);
  const save = async () => {
    try {
      const info = await desktop!.server.configure(host, ws, apiHost);
      if (info.host !== initial.host) return location.reload();
      setInitial({ host: info.host, ws: info.wsBase, api: info.apiHost });
      setApiHost(info.apiHost);
      setMsg({ tone: 'ok', text: '저장했습니다. 실시간 연결을 다시 시작합니다.' });
      await desktop!.server.disconnect();
      void desktop!.server.connect();
    } catch (e) {
      setMsg({ tone: 'error', text: (e as Error).message });
    }
  };
  const exportLog = async () => {
    const r = await desktop!.server.exportLog();
    if (r.ok) setMsg({ tone: 'ok', text: `연동 기록을 저장했습니다: ${r.path}` });
  };
  const status =
    live.state === 'connected' ? { dot: 'bg-live', text: `실시간 연결됨 · 받은 후원 ${live.received}건` }
    : live.state === 'connecting' ? { dot: 'bg-warning', text: '실시간 연결 중…' }
    : live.state === 'error' ? { dot: 'bg-danger', text: live.message }
    : { dot: 'bg-text-tertiary', text: '로그인 전' };
  const field = `${fieldClass} w-full h-[34px]`;
  return (
    <div className="text-body text-text space-y-4">
      <div className="rounded-card bg-surface-raised border border-line px-4 py-3 space-y-1">
        <div className="flex items-center gap-2"><span className={`w-2.5 h-2.5 shrink-0 rounded-pill ${status.dot}`} /><span className="font-medium break-all">{status.text}</span></div>
        {user && <p className="text-caption text-text-secondary">로그인: {user.nickname} · {user.loginMethod}</p>}
      </div>
      <label className="block space-y-1">
        <span className="text-caption font-semibold text-text-secondary">서버 주소</span>
        <input aria-label="서버 주소" className={field} value={host} onChange={(e) => setHost(e.target.value)} placeholder="https://dev.toon.at" />
      </label>
      <label className="block space-y-1">
        <span className="text-caption font-semibold text-text-secondary">웹소켓 주소 (비우면 자동으로 찾음)</span>
        <input aria-label="웹소켓 주소" className={field} value={ws} onChange={(e) => setWs(e.target.value)} placeholder="wss://…" />
      </label>
      <label className="block space-y-1">
        <span className="text-caption font-semibold text-text-secondary">통합 API 주소 (크루 후원, 비우면 {apiDefault || '자동'})</span>
        <input aria-label="통합 API 주소" className={field} value={apiHost} onChange={(e) => setApiHost(e.target.value)} placeholder={apiDefault} />
      </label>
      <ControllerConnect onDone={() => location.reload()} />
      <ServerAlertboxField host={initial.host} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={host === initial.host && ws === initial.ws && apiHost === initial.api} onClick={() => void save()}>저장</Button>
        <Button size="sm" variant="secondary" disabled={!user} onClick={() => void api.serverReload()}>서버에서 다시 받기</Button>
        <Button size="sm" variant="secondary" onClick={() => void exportLog()}>연동 기록 저장</Button>
        <Button size="sm" variant="secondary" onClick={() => switchDataSource('mock')}>목업으로 전환</Button>
      </div>
      {msg && <p className={`text-caption break-all ${msg.tone === 'error' ? 'text-danger' : 'text-text-secondary'}`}>{msg.text}</p>}
      <ul className="text-caption text-text-tertiary space-y-1 list-disc pl-4">
        <li>실제 데이터로 동작: 후원 리스트, 퀵 제어, 다시 재생, 차단, 볼륨, 후원 사용, 알림 설정, 영상 설정, 대기 중인 후원, 투표, 크루 후원, 뽑기, 투네애드, 벽지, 공지·알림(종) 목록.</li>
        <li>아직 목업으로 동작: 채팅.</li>
        <li>크루 후원은 [투네이션 로그인]으로 연결했을 때만 됩니다 (로그인 토큰 필요).</li>
        <li>화면이 이상하면 [연동 기록 저장]으로 만든 파일을 전달해 주세요. 알림창 해시·토큰은 가려서 저장됩니다.</li>
      </ul>
    </div>
  );
}

/** 웹 리모컨 주소(…/widget/controller/<해시>)로 바로 연결. 로그인한 것과 같다 */
function ControllerConnect({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true);
    setError(null);
    const r = await desktop!.server.loginController(url);
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  };
  return (
    <div className="space-y-1 pt-2">
      <span className="text-caption font-semibold text-text-secondary">웹 리모컨 주소로 연결</span>
      <div className="flex gap-2">
        <input aria-label="웹 리모컨 주소" type="password" autoComplete="off" className={`${fieldClass} flex-1 h-[34px]`} placeholder="https://…/widget/controller/…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <Button size="sm" disabled={!parseControllerUrl(url) || busy} onClick={() => void connect()}>{busy ? '연결 중…' : '연결'}</Button>
      </div>
      <ControllerUrlHint url={url} />
      {error && <p className="text-caption text-danger">{error}</p>}
    </div>
  );
}

/** 통합 알림창 주소 (서버 연동). 재생 중인 후원 표시에 쓴다. 키가 들어 있어 가려서 보여 주고 이 PC에만 저장한다 */
export function alertboxUrlError(url: string, host: string): string | null {
  const v = url.trim();
  if (!v) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return '주소 형식이 아닙니다. 크리에이터 페이지 > 통합 알림창에서 복사한 주소를 붙여 넣어 주세요.';
  }
  if (!/^https?:$/.test(u.protocol)) return 'http(s) 주소를 넣어 주세요.';
  // 알림창 주소 형식이 확인되지 않아 위젯 주소(/widget/…)인지만 본다
  if (!/\/widget\//.test(u.pathname)) return '투네이션 위젯 주소(…/widget/…)가 아닙니다. 통합 알림창 주소를 넣어 주세요.';
  if (/\/widget\/controller\//.test(u.pathname)) return '웹 리모컨 주소입니다. 통합 알림창 주소를 넣어 주세요.';
  if (host && u.host !== new URL(host).host) return `연결한 서버(${new URL(host).host})의 알림창 주소가 아닙니다.`;
  return null;
}

function ServerAlertboxField({ host }: { host: string }) {
  const saved = useStore(settingsStore, (x) => x.serverAlertbox);
  const state = useData((d) => d.alertbox);
  const loggedIn = useData((d) => d.session.phase === 'ready');
  const [input, setInput] = useState(saved);
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => setInput(saved), [saved]);
  const save = () => {
    const err = alertboxUrlError(input, host);
    if (err) return setMsg({ tone: 'error', text: err });
    api.updateSettings({ serverAlertbox: input.trim() });
    // 저장하면 바로 재생 중인 후원 표시를 시작한다 (로그인된 상태일 때)
    if (loggedIn) void (input.trim() ? desktop?.server.alertboxStart?.(input.trim()) : desktop?.server.alertboxStop?.());
    setMsg({ tone: 'ok', text: input.trim() ? '통합 알림창 주소를 저장했습니다.' : '통합 알림창 주소를 지웠습니다.' });
  };
  const clear = () => {
    setInput('');
    api.updateSettings({ serverAlertbox: '' });
    void desktop?.server.alertboxStop?.();
    setMsg({ tone: 'ok', text: '통합 알림창 주소를 지웠습니다.' });
  };
  return (
    <div className="space-y-1">
      <span className="text-caption font-semibold text-text-secondary">통합 알림창 주소 {saved ? <span className="text-link">· 저장됨</span> : ''}</span>
      <div className="flex gap-2">
        <input
          type={show ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          aria-label="통합 알림창 주소"
          placeholder={`${host || 'https://toon.at'}/widget/alertbox/…`}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setMsg(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          className={`${fieldClass} flex-1 min-w-0 h-[34px]`}
        />
        <Button size="sm" variant="secondary" onClick={() => setShow((v) => !v)}>{show ? '가리기' : '보기'}</Button>
        <Button size="sm" disabled={input.trim() === saved} onClick={save}>저장</Button>
        {saved && <Button size="sm" variant="secondary" onClick={clear}>지우기</Button>}
      </div>
      {saved && (
        <p className="text-caption flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-pill ${state.state === 'ready' ? 'bg-live' : state.state === 'loading' ? 'bg-warning' : state.state === 'error' ? 'bg-danger' : 'bg-text-tertiary'}`} />
          <span className={state.state === 'error' ? 'text-danger' : 'text-text-secondary'}>
            {state.state === 'ready' ? '재생 중인 후원 표시 중 (통합 알림창과 동기화)' : state.state === 'loading' ? '통합 알림창 여는 중…' : state.state === 'error' ? state.message : '로그인하면 재생 중인 후원 표시를 시작합니다.'}
          </span>
        </p>
      )}
      <p className="text-caption text-text-tertiary">크리에이터 페이지 &gt; 통합 알림창에서 복사한 주소를 넣으면, 통합 알림창이 지금 재생 중인 후원을 후원 리스트에 강조해 보여 줍니다 (보이지 않는 알림창을 소리 없이 함께 엽니다). 주소에 알림창 키가 들어 있으니 비밀번호처럼 다뤄 주세요 (이 PC에만 저장).</p>
      {msg && <p className={`text-caption break-all ${msg.tone === 'error' ? 'text-danger' : 'text-text-secondary'}`}>{msg.text}</p>}
    </div>
  );
}

function AlertboxSettings() {
  const saved = useStore(settingsStore, (x) => x.liveAlertbox);
  const live = useData((d) => d.live);
  const [input, setInput] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);

  if (!desktop) return <div className="h-full min-h-[200px] flex items-center justify-center text-body text-text-secondary">설치형(PC) 리모컨에서만 이용할 수 있습니다.</div>;

  const connect = async () => {
    setBusy(true);
    setError(null);
    const res = await desktop!.toonation.connect(input);
    setBusy(false);
    if (res.ok) api.updateSettings({ liveAlertbox: input.trim() });
    else setError(res.error);
  };
  const disconnect = async () => {
    await desktop!.toonation.disconnect();
    api.updateSettings({ liveAlertbox: '' });
  };
  const status =
    live.state === 'connected' ? { dot: 'bg-live', text: `연결됨 · 받은 후원 ${live.received}건` }
    : live.state === 'connecting' ? { dot: 'bg-warning', text: '연결 중…' }
    : live.state === 'error' ? { dot: 'bg-danger', text: live.message + (live.retrying ? ' (자동 재시도)' : '') }
    : { dot: 'bg-text-tertiary', text: '연결 안 됨 · 가상 후원으로 체험 중' };

  return (
    <div className="text-body text-text space-y-4">
      <p className="text-text-secondary leading-relaxed">
        투네이션 <b>통합 알림창(알림박스) URL</b>을 넣으면 실제 후원이 후원 리스트에 실시간으로 들어옵니다.
        URL은 투네이션 크리에이터 페이지 &gt; 통합 알림창에서 복사할 수 있습니다.
      </p>
      <div className="flex items-center gap-2 rounded-card bg-surface-raised border border-line px-4 py-3">
        <span className={`w-2.5 h-2.5 rounded-pill ${status.dot}`} />
        <span className="font-medium break-all">{status.text}</span>
      </div>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          aria-label="알림창 URL"
          placeholder="https://toon.at/widget/alertbox/…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className={`${fieldClass} flex-1 h-[34px]`}
        />
        {live.state === 'off' ? (
          <Button disabled={!input.trim() || busy} onClick={connect}>{busy ? '연결 중…' : '연결'}</Button>
        ) : (
          <Button variant="secondary" onClick={disconnect}>연결 해제</Button>
        )}
      </div>
      {error && <p className="text-danger">{error}</p>}
      <ul className="text-caption text-text-tertiary space-y-1 list-disc pl-4">
        <li>알림창 URL은 비밀번호처럼 다뤄 주세요. 이 PC에만 저장되고 다음 실행 때 자동으로 연결됩니다.</li>
        <li>지금은 <b>후원 받기</b>만 연동됩니다. 일시정지·스킵·차단 같은 제어는 리모컨 안에서만 바뀌고 실제 방송에는 아직 반영되지 않습니다.</li>
        <li>연결되면 체험용 가상 후원은 멈추고 실제 후원만 보입니다.</li>
      </ul>
      {live.state === 'connected' && (
        <div>
          <Button variant="secondary" onClick={async () => setRaw(JSON.stringify(await desktop!.toonation.rawMessages(), null, 2))}>받은 원본 메시지 보기 (진단용)</Button>
          {raw && <pre className="mt-2 max-h-48 overflow-auto rounded-card bg-surface-raised border border-line p-3 text-micro font-num select-text whitespace-pre-wrap">{raw}</pre>}
        </div>
      )}
    </div>
  );
}
