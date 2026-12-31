// 설정 (p14~16, 웹 p87, 모바일 p104~105).
// PC는 SettingsModal(왼쪽 탭 메뉴 + 오른쪽 내용), 모바일은 MobileApp이 탭 내용(BasicSettings 등)을 전체 화면으로 하나씩 연다.
// 바꾼 값은 api.updateSettings로 settingsStore에 저장되고(이 기기 localStorage), 모든 창에 바로 퍼진다.
// [투네이션 연동] 탭은 내용이 많아 LiveSettings.tsx로 나눴다.
import { CloseIcon, DetachIcon, PlusIcon, RefreshIcon } from '../components/icons';
import { useEffect, useState } from 'react';
import { api, settingsStore } from '../state/app';
import { uiStore } from '../state/ui';
import { useStore } from '../state/store';
import { useData } from '../lib/hooks';
import { LANGUAGES, useT } from '../lib/i18n';
import { desktop, isDesktop, openUrl, type UpdateStatus } from '../platform';
import { APP_VERSION } from '../state/data';
import type { Language, Shortcut, ShortcutAction } from '../types';
import { Button, Confirm, IconButton, Modal, Segmented, Toggle, fieldClass } from '../components/ui';
import { uid } from '../api/mockData';
import { useInstall } from '../lib/pwa';
import { LiveSettings } from './LiveSettings';

type Tab = 'basic' | 'shortcut' | 'live' | 'update' | 'info';

/** PC 설정 창. 창 폭이 768px 이하면 모바일 화면이 쓰이므로 여기는 넓은 창 모양(왼쪽 메뉴)만 있다 */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('basic');
  const tabs: { id: Tab; label: string }[] = [
    { id: 'basic', label: '기본' },
    { id: 'shortcut', label: '단축키' },
    { id: 'live', label: '투네이션 연동' },
    { id: 'update', label: '업데이트' },
    { id: 'info', label: '정보' },
  ];
  return (
    <Modal title={t('설정')} onClose={onClose} width="max-w-2xl">
      <div className="flex min-h-[380px]">
        <nav className="w-40 shrink-0 p-2 space-y-0.5 bg-canvas border-r border-line">
          {tabs.map((x) => (
            <button
              key={x.id}
              onClick={() => setTab(x.id)}
              className={`w-full h-[34px] px-3 rounded-control text-left text-body ${tab === x.id ? 'bg-brand-tint text-text font-semibold shadow-[inset_3px_0_0_rgb(var(--live))]' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}
            >
              {t(x.label)}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-auto p-5">{tab === 'basic' ? <BasicSettings /> : tab === 'shortcut' ? <ShortcutSettings /> : tab === 'live' ? <LiveSettings /> : tab === 'update' ? <UpdateSettings /> : <InfoSettings />}</div>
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
        <select id="lang" translate="no" value={s.language} onChange={(e) => api.updateSettings({ language: e.target.value as Language })} className={`${fieldClass} select w-56`}>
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

/** 단축키로 부를 수 있는 기능. 실행은 App.tsx의 SHORTCUT_RUN이 맡는다 */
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
function toAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>): string | null {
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
        <span className="inline-flex items-center gap-1"><PlusIcon size={13} /> 단축키 추가</span>
      </Button>
      <ul className="space-y-2">
        {shortcuts.map((sc) => (
          <li key={sc.id} className="flex items-center gap-2">
            <select aria-label="기능 선택" value={sc.action} onChange={(e) => update(shortcuts.map((x) => (x.id === sc.id ? { ...x, action: e.target.value as ShortcutAction } : x)))} className={`${fieldClass} select w-48`}>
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
            <IconButton label="항목 삭제" onClick={() => update(shortcuts.filter((x) => x.id !== sc.id))} className="hover:!text-danger"><CloseIcon size={14} /></IconButton>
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
              <RefreshIcon size={16} className={st.state === 'checking' ? 'animate-spin' : ''} /> 지금 확인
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
          GitHub 릴리스 <DetachIcon size={13} />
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
      <h3 className="text-title-widget">투네이션 리모컨</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-text-secondary">리모컨 버전</dt><dd>{version} <span className="text-text-tertiary">({import.meta.env.VITE_BUILD})</span></dd>
        <dt className="text-text-secondary">로그인 방법</dt><dd>{method}</dd>
        <dt className="text-text-secondary">공식 홈페이지</dt>
        <dd><button className="text-link font-semibold inline-flex items-center gap-1" onClick={() => openUrl('https://toon.at')}>https://toon.at <DetachIcon size={13} /></button></dd>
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
