// 로그인 직후 차례로 띄우는 팝업: 투네애드 약관 동의 → 기프트 도착. 띄울지와 '다시 열지 않음'은 백엔드가 정한다 (dataStore.startup).
import { CheckIcon, CloseIcon } from '../components/icons';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import { openUrl } from '../platform';
import { Button } from '../components/ui';

/**
 * 시작할 때 띄우는 팝업 (기존 설치형 리모컨과 같은 동작, 분석: docs/server/시작팝업.md)
 * 광고 팝업(관리자 배너) → 투네애드 약관 동의 → 기프트 도착 순서로 하나씩 띄운다 (기존 앱은 겹쳐 떴다).
 */
export function StartupPopups({ adOpen }: { adOpen: boolean }) {
  const adTerms = useData((d) => d.startup.adTerms);
  const delivery = useData((d) => d.startup.delivery);
  if (adOpen) return null;
  if (adTerms) return <AdTermsPopup />;
  if (delivery) return <DeliveryPopup d={delivery} />;
  return null;
}

function Shell({ label, children, onClose, width = 'max-w-[480px]' }: { label: string; children: ReactNode; onClose: () => void; width?: string }) {
  // ESC로 닫기 (기존 앱 exclusive-popup)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-modal flex items-center justify-center bg-scrim p-4">
      <div role="dialog" aria-label={label} className={`pop relative w-full ${width} max-h-[calc(100vh-32px)] flex flex-col rounded-card bg-surface border border-line shadow-float text-text`}>
        <button aria-label="닫기" onClick={onClose} className="absolute right-3 top-3 w-8 h-8 rounded-control flex items-center justify-center text-text-tertiary hover:text-text hover:bg-surface-raised">
          <CloseIcon size={16} />
        </button>
        {children}
      </div>
    </div>
  );
}

function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 cursor-pointer select-none text-body text-text">
      <input type="checkbox" className="accent-brand w-4 h-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

// ------------------------------------------------------------------ 투네애드 서비스 약관 동의

const NOTICE = [
  '이용자는 비용 지급이 확인된 즉시 서비스를 이용할 수 있습니다.',
  '유료서비스 콘텐츠는 디지털콘텐츠로서 이용자가 다운로드 받은 콘텐츠는 반품이 불가능하며(전자상거래법 제17조), 청약철회와 계약해지, 환불에 대하여는 이용약관(계약의 청약철회 및 해지 조항)에 따릅니다.',
  '이용자의 피해 및 불만 처리는 소비자보호지침에 따릅니다.',
  '라이선스는 1사업자 또는 1개인을 기준으로 합니다.',
];

/** 약관 본문: 리모컨에 함께 넣은 terms_ad.html의 본문 요소를 태그·내용만 옮긴다 (기존 앱 onFetchPolicy와 같은 방식) */
function useTermsHtml() {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${import.meta.env.BASE_URL}toonaad/terms_ad.html`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => {
        const body = new DOMParser().parseFromString(t, 'text/html').body;
        const out = document.createElement('div');
        for (const el of Array.from(body.children)) {
          const c = document.createElement(el.tagName);
          c.innerHTML = el.innerHTML;
          out.appendChild(c);
        }
        if (alive) setHtml(out.innerHTML);
      })
      .catch(() => alive && setHtml(''));
    return () => {
      alive = false;
    };
  }, []);
  return html;
}

function AdTermsPopup() {
  const terms = useTermsHtml();
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [caution, setCaution] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const answer = async (agree: boolean) => {
    // 동의는 두 체크를 모두 확인한다. 거절은 바로 보낸다 (기존 앱)
    if (agree && !agreeTerms) return setMsg('서비스 이용 약관에 동의해주세요.');
    if (agree && !caution) return setMsg('주의사항을 확인해주세요.');
    setBusy(true);
    setMsg(null);
    const r = await api.answerAdTerms(agree);
    setBusy(false);
    if (r.ok) api.toast(r.message, 'info', 5000);
    else setMsg(r.message);
  };
  return (
    <Shell label="투네애드 서비스 약관 동의" onClose={() => api.closeAdTerms(false)}>
      <h1 className="shrink-0 px-5 py-4 pr-12 border-b border-line text-[1rem] font-bold">투네애드 서비스 약관 동의</h1>
      <section className="flex-1 min-h-0 overflow-auto px-[17.5px] py-4 space-y-3">
        <button className="block w-full" aria-label="투네애드 이벤트 새 창" onClick={() => openUrl('https://toon.at/streamer/ad_event')}>
          <img src={`${import.meta.env.BASE_URL}toonaad/ad_popup.png`} alt="투네애드" className="w-full rounded-[8px]" />
        </button>
        <h2 className="text-body font-bold">서비스 이용약관</h2>
        <div className="max-h-[104px] overflow-auto rounded-[8px] bg-surface-sunken p-3 text-caption text-text-body leading-relaxed [&_h1]:font-bold [&_h1]:text-body [&_h1]:mb-1 [&_h2]:font-semibold [&_h2]:mt-2 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4">
          {terms === null ? '약관을 불러오는 중…' : terms ? <div dangerouslySetInnerHTML={{ __html: terms }} /> : '약관을 불러오지 못했습니다.'}
        </div>
        <h2 className="text-body font-bold">추가 안내 및 주의사항</h2>
        <ul className="max-h-[89px] overflow-auto space-y-1 text-caption text-text-secondary">
          {NOTICE.map((t) => (
            <li key={t} className="flex gap-1.5"><span aria-hidden>·</span><span>{t}</span></li>
          ))}
        </ul>
        <div className="space-y-2 pt-1">
          <CheckRow checked={agreeTerms} onChange={setAgreeTerms}>서비스 이용 약관 동의</CheckRow>
          <CheckRow checked={caution} onChange={setCaution}>주의사항을 확인하였습니다.</CheckRow>
        </div>
        {msg && <p role="alert" className="text-caption text-danger">{msg}</p>}
      </section>
      <footer className="shrink-0 px-5 pt-3 pb-4 border-t border-line">
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" disabled={busy} onClick={() => void answer(true)}>
            <span className="inline-flex items-center gap-1.5"><CheckIcon size={15} /> 동의하기</span>
          </Button>
          <Button size="lg" variant="danger" disabled={busy} onClick={() => void answer(false)}>거절하기</Button>
        </div>
        <div className="mt-2 text-right">
          <button className="text-caption text-text-secondary underline hover:text-text" onClick={() => api.closeAdTerms(true)}>오늘 하루 열지 않음</button>
        </div>
      </footer>
    </Shell>
  );
}

// ------------------------------------------------------------------ 기프트 도착 (인벤토리)

function DeliveryPopup({ d }: { d: { ready: number; expire: number; review: number; inventoryUrl: string } }) {
  const [today, setToday] = useState(false);
  const [week, setWeek] = useState(false);
  // 닫을 때 보지 않기: 7일이 체크돼 있으면 7일, 아니면 오늘 하루 (둘 다 켤 수 있고 7일이 우선, 기존 앱)
  const close = () => api.closeDelivery(week ? 7 : today ? 1 : 0);
  const go = (url: string) => {
    openUrl(url);
    close();
  };
  const cells: { label: string; value: number; url: string }[] = [
    { label: '미사용 아이템', value: d.ready, url: d.inventoryUrl },
    { label: '유효기간\n3일 남은 아이템', value: d.expire, url: `${d.inventoryUrl}?imminent` },
    { label: '작성 가능한 후기', value: d.review, url: `${d.inventoryUrl}?review` },
  ];
  return (
    <Shell label="기프트후원이 도착했어요!" onClose={close} width="max-w-[400px]">
      <div className="px-6 pt-6 pb-5 text-center space-y-4">
        <div>
          <h1 className="text-[1.0625rem] font-bold">기프트후원이 도착했어요!</h1>
          <p className="mt-1 text-caption text-text-secondary">받은 후원을 확인 하시고, 보내주신 분께 감사의 후기도 등록해 보세요~</p>
        </div>
        <div className="grid grid-cols-3 rounded-card border border-line overflow-hidden">
          {cells.map((c, i) => (
            <button key={c.label} onClick={() => go(c.url)} className={`py-3 px-2 hover:bg-surface-raised ${i > 0 ? 'border-l border-line' : ''}`}>
              <span className="block text-micro text-text-secondary whitespace-pre-line leading-snug min-h-[2.4em]">{c.label}</span>
              <span className="block mt-1 font-num text-[1.25rem] font-bold text-link">{c.value}</span>
            </button>
          ))}
        </div>
        <Button size="lg" className="w-full" onClick={() => go(d.inventoryUrl)}>인벤토리 바로가기</Button>
        <div className="flex items-center justify-center gap-4 text-caption">
          <CheckRow checked={today} onChange={setToday}>오늘 하루 열지 않음</CheckRow>
          <CheckRow checked={week} onChange={setWeek}>7일 동안 열지 않음</CheckRow>
        </div>
      </div>
    </Shell>
  );
}
