// 설정 > 투네이션 연동 탭. 목업/서버 두 가지 데이터 연결(lib/dataSource.ts)에 따라 다른 화면을 보인다.
// - 목업 모드: 통합 알림창(알림박스) URL로 실제 후원만 받아 보기(AlertboxSettings) + 서버 모드로 전환하기
// - 서버 모드(설치형 전용): 서버 주소·연결 상태·통합 알림창 주소·연동 기록 저장(ServerSettings)
// 실제 연결은 설치형 메인 프로세스가 하고(electron/), 여기서는 platform.ts의 desktop.server·desktop.toonation 브리지를 부른다.
// 웹 리모컨에서는 연결 기능이 없어 안내 문구만 보인다.
import { useEffect, useState } from 'react';
import { api, settingsStore } from '../state/app';
import { useStore } from '../state/store';
import { useData } from '../lib/hooks';
import { desktop } from '../platform';
import { Button, fieldClass } from '../components/ui';
import { canUseServer, dataSource, switchDataSource } from '../lib/dataSource';
import { parseControllerUrl } from '../api/toonaServer';
import { ControllerUrlHint } from './Entry';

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
      // 통합 API 주소가 바뀌어 로그아웃된 경우: 안내는 로그아웃 알림이 하고, 다시 연결하지 않는다
      if (!info.loggedIn) return;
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

/** 통합 알림창 주소 칸의 입력 확인. 문제가 없으면 null, 있으면 보여 줄 안내 문구 (alertboxUrl.test.ts) */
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

/** 통합 알림창 주소 (서버 연동). 재생 중인 후원 표시에 쓴다. 키가 들어 있어 가려서 보여 주고 이 PC에만 저장한다 */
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

/** 목업 모드에서 실제 후원만 받아 보기: 통합 알림창(알림박스) URL로 투네이션 웹소켓에 붙는다 (설치형 전용) */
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
