// 벽지 관리창 — 메인 창과 따로 뜨는 창(#/wallpaper, App.tsx가 이 화면을 고른다).
// 벽지 = 후원 한 건을 카드로 만들어 방송 화면 위에 배치하는 기능. 이 창은 그 배치 편집기다.
//
// 데이터 흐름
//   - 열 때: api.loadWallpaper()로 서버의 보드(디자인 conf + 배치된 카드 목록)를 받는다.
//   - 후원 리스트에서 [벽지]를 누르면 dataStore.wallpaperInbox에 들어오고, 이 창이 받아 새 카드로 만든 뒤 받은 목록에서 뺀다.
//   - 편집(이동·크기·이미지·복사·삭제)은 이 창의 상태(items)에만 하고, [저장]을 눌러야 api.saveWallpaper로 서버에 보낸다.
//   - 크리에이터 페이지에서 디자인을 바꾸면 dataStore.wallpaperConf로 와서 바로 반영된다.
// 카드 위치·크기는 서버 형식 그대로 화면에 대한 0~1 비율이고, 계산(이동·크기 조절·저장 요청 만들기)은 lib/wallpaper.ts에 있다.
// 이 창은 기존 앱 디자인(어두운 배경·고정 색)을 그대로 옮겨서, 리모컨 디자인 토큰 대신 색을 직접 쓴다.
import {
  ChevronLeftIcon, ChevronRightIcon, CloseIcon, CopyIcon, DetachIcon, EyeIcon, EyeOffIcon, FirstIcon, ImageIcon,
  LastIcon, ResetIcon, SaveIcon, TrashIcon,
} from '../components/icons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { api } from '../state/app';
import { useData } from '../lib/hooks';
import { decodeText } from '../api/toonaServer';
import { closeWallpaperWindow, desktop, openUrl } from '../platform';
import { Button } from '../components/ui';
import {
  copyPosition,
  imageUrls,
  itemFromEntry,
  minWidthRatio,
  moveBox,
  resizeBox,
  savePayload,
  uploadedUrls,
  type Box,
  type Handle,
  type WallpaperBoard,
  type WallpaperConf,
  type WallpaperItem,
} from '../lib/wallpaper';

/**
 * 벽지 관리창 (기존 설치형 리모컨의 벽지 창을 옮김, 기획서 v0.22 p10 ② '레거시 벽지 창 새 창 오픈').
 * 후원 리스트의 [벽지]로 보낸 후원을 카드로 방송 화면 위에 배치한다: 끌어서 이동 · 8방향 크기 조절 · 이미지 바꾸기 · 복사 · 삭제 → [저장].
 * 디자인(레이아웃·글꼴·색·이미지 목록)은 크리에이터 페이지 벽지 위젯 설정에서 정하고, 여기서는 그대로 보여 준다.
 * 방송 화면 미리보기(기존 앱의 트위치·유튜브 영상 배경)는 아직 넣지 않았다.
 */
export function WallpaperWindow() {
  const [board, setBoard] = useState<WallpaperBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [original, setOriginal] = useState<WallpaperItem[]>([]);
  const [items, setItems] = useState<WallpaperItem[]>([]);
  /** 이번에 새로 만든 카드(서버에 아직 없는 것). 저장 때 '추가'로 따로 보낸다 */
  const [added, setAdded] = useState<Set<number>>(new Set());
  // 저장 요청이 끝났을 때의 최신 값 (저장 중에 바뀐 것을 남기려고).
  // save()는 await 뒤에 실행이 이어지는데, 그 안의 items는 저장을 시작할 때 값에 묶여 있다. ref는 항상 지금 값을 본다.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const addedRef = useRef(added);
  addedRef.current = added;
  const [dirty, setDirty] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  const [imagePicker, setImagePicker] = useState<{ idx: number; before: Pick<WallpaperItem, 'path' | 'extra_path'> } | null>(null);
  const [dialog, setDialog] = useState<'close' | 'reset' | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  /** 같은 카드를 같은 자리에서 몇 번 복사했는지 — 복사본을 조금씩 비켜 놓으려고 (copyPosition) */
  const copies = useRef(new Map<string, number>());
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 1, h: 1 });

  useEffect(() => {
    document.title = '벽지 관리창';
  }, []);

  const load = useCallback(async () => {
    setError(null);
    const r = await api.loadWallpaper();
    if ('error' in r) return setError(r.error);
    setBoard(r);
    setOriginal(r.items);
    setItems(r.items);
    setAdded(new Set());
    setDirty(false);
  }, []);
  useEffect(() => void load(), [load]);

  // 화면 크기 (카드 위치·크기는 화면에 대한 비율)
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth || 1, h: el.clientHeight || 1 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [board]);

  const flash = (text: string, isError = false) => {
    setStatus({ text, error: isError });
    window.setTimeout(() => setStatus((s) => (s?.text === text ? null : s)), 3000);
  };

  // 후원 리스트 [벽지]로 보낸 후원 → 새 카드
  const inbox = useData((d) => d.wallpaperInbox);
  const taken = useRef(new Set<string>());
  useEffect(() => {
    // 받은 후원을 목록에서 빼는 동안 같은 후원이 다시 보일 수 있어 한 번만 받는다
    const list = board ? inbox.filter((e) => !taken.current.has(e.key)) : [];
    if (!board || !list.length) return;
    list.forEach((e) => taken.current.add(e.key));
    const now = Date.now();
    const fresh = list.map((e, i) => itemFromEntry(e, board.conf, now, i));
    setItems((xs) => [...xs, ...fresh]);
    setAdded((s) => new Set([...s, ...fresh.map((x) => x.wall_paper_idx)]));
    setFocus(fresh[fresh.length - 1].wall_paper_idx);
    setDirty(true);
    api.takeWallpaperInbox(list.map((e) => e.key));
    window.focus();
  }, [board, inbox]);

  // 크리에이터 페이지에서 디자인을 바꾸면 바로 반영 (웹소켓 480)
  const liveConf = useData((d) => d.wallpaperConf);
  useEffect(() => {
    if (liveConf) setBoard((b) => (b ? { ...b, conf: liveConf.conf } : b));
  }, [liveConf]);

  const patch = (idx: number, p: Partial<WallpaperItem>) => {
    setItems((xs) => xs.map((x) => (x.wall_paper_idx === idx ? { ...x, ...p, is_changed: true, last_update_time: Date.now() } : x)));
    setDirty(true);
  };

  const bringToFront = (idx: number) => {
    setFocus(idx);
    setItems((xs) => {
      const i = xs.findIndex((x) => x.wall_paper_idx === idx);
      return i < 0 || i === xs.length - 1 ? xs : [...xs.slice(0, i), ...xs.slice(i + 1), xs[i]];
    });
  };

  const remove = (idx: number) => {
    setFocus(null);
    setImagePicker(null);
    setItems((xs) => xs.filter((x) => x.wall_paper_idx !== idx));
    setAdded((s) => {
      const n = new Set(s);
      n.delete(idx);
      return n;
    });
    setDirty(true);
  };

  const copy = (idx: number) => {
    const src = items.find((x) => x.wall_paper_idx === idx);
    if (!src) return;
    const key = `${src.origin_idx ?? idx}:${src.position.x_coordinate.toFixed(4)}:${src.position.y_coordinate.toFixed(4)}`;
    const n = (copies.current.get(key) ?? 0) + 1;
    copies.current.set(key, n);
    const { is_changed: _c, is_deleted: _d, ...rest } = src;
    const now = Date.now();
    const c: WallpaperItem = { ...structuredClone(rest), wall_paper_idx: now, origin_idx: src.origin_idx ?? idx, offset: n, position: copyPosition(src.position, n), last_update_time: now };
    setItems((xs) => [...xs, c]);
    setAdded((s) => new Set([...s, c.wall_paper_idx]));
    setFocus(c.wall_paper_idx);
    setDirty(true);
  };

  /**
   * 저장 결과 적용: 저장하는 동안 옮긴 카드·새로 들어온 후원은 덮어쓰지 않고 남긴다
   * (저장 중에 받은 후원은 후원 리스트의 받은 목록에서 이미 빠져, 덮어쓰면 다시 받을 수 없다)
   */
  const applySaved = (result: WallpaperItem[], sent: WallpaperItem[], sentAdded: Set<number>) => {
    const later = itemsRef.current.filter((x) => !sent.includes(x) && !sentAdded.has(x.wall_paper_idx));
    const laterIdx = new Set(later.map((x) => x.wall_paper_idx));
    setOriginal(result);
    setItems([...result.filter((x) => !laterIdx.has(x.wall_paper_idx)), ...later]);
    setAdded(new Set([...addedRef.current].filter((i) => !sentAdded.has(i))));
    setDirty(later.length > 0);
    setFocus(null);
  };

  const save = async (): Promise<boolean> => {
    if (!board || saving) return false;
    setSaving(true);
    const sent = items;
    const sentAdded = added;
    const result = await api.saveWallpaper(savePayload(board, original, items, added));
    setSaving(false);
    if (!result) {
      flash('저장에 실패하였습니다.', true);
      return false;
    }
    applySaved(result, sent, sentAdded);
    flash('저장했습니다. 방송 화면에 반영됩니다.');
    return true;
  };

  const reset = async () => {
    if (!board) return;
    setDialog(null);
    setSaving(true);
    const sent = items;
    const sentAdded = added;
    const result = await api.saveWallpaper(savePayload(board, original, [], new Set()));
    setSaving(false);
    if (!result) return flash('저장에 실패하였습니다.', true);
    applySaved(result, sent, sentAdded);
    flash('배치된 벽지를 모두 초기화했습니다.');
  };

  const toggleHidden = async () => {
    if (!board) return;
    const next = !board.disabled;
    if (await api.setWallpaperHidden(next)) {
      setBoard({ ...board, disabled: next });
      flash(next ? '방송 화면에서 벽지를 숨겼습니다.' : '방송 화면에 벽지를 다시 보여 줍니다.');
    } else flash('숨김 설정 변경에 실패하였습니다.', true);
  };

  const closeWindow = () => {
    if (desktop?.wallpaper) closeWallpaperWindow();
    else window.close();
  };
  const requestClose = () => (dirty ? setDialog('close') : closeWindow());

  // 단축키: Ctrl+S 저장, Delete 선택한 벽지 삭제.
  // 의존성 배열 없이 매번 다시 붙인다 — 처리기가 항상 지금의 dirty·focus·save를 보게 (오래된 값에 묶이지 않게)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty) void save();
      } else if (e.key === 'Delete' && focus !== null && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        remove(focus);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const focused = items.find((x) => x.wall_paper_idx === focus) ?? null;

  return (
    <div className="h-screen flex flex-col bg-[#1a1e29] text-white select-none overflow-hidden">
      {/* 타이틀바 (설치형: 이 줄을 끌어서 창 이동) */}
      <div className="app-drag h-[30px] shrink-0 flex items-center gap-2 pl-4 bg-[#12151d] border-b border-white/10">
        <ImageIcon size={16} className="text-[#519cff]" />
        <span className="text-[12px] font-bold">벽지 관리창</span>
        {dirty && <span className="text-[11px] text-[#ffb547]">· 저장하지 않은 변경</span>}
        <button aria-label="닫기" onClick={requestClose} className="app-no-drag ml-auto w-[38px] h-[30px] flex items-center justify-center text-white/70 hover:text-white hover:bg-[#e5484d]">
          <CloseIcon size={15} />
        </button>
      </div>

      {error ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[14px] font-semibold">{error}</p>
          <p className="text-[12px] text-white/60">투네이션 서버에 연결되어 있는지 확인해 주세요.</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={closeWindow}>닫기</Button>
            <Button onClick={() => void load()}>다시 시도</Button>
          </div>
        </div>
      ) : !board ? (
        <div className="flex-1 flex items-center justify-center text-[13px] text-white/60">벽지 정보를 불러오는 중…</div>
      ) : (
        <div
          ref={stageRef}
          className="relative flex-1 overflow-hidden"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setFocus(null);
              setImagePicker(null);
            }
          }}
        >
          <StageBackground hidden={board.disabled} empty={items.length === 0} />
          {/* 그리는 순서는 번호순으로 고정하고 겹침 순서는 zIndex로 — 앞으로 가져오기가 DOM을 옮기면 끌던 카드가 포인터 캡처를 잃는다 */}
          {[...items].sort((a, c) => a.wall_paper_idx - c.wall_paper_idx).map((it) => (
            <Card
              key={it.wall_paper_idx}
              z={items.indexOf(it) + 1}
              item={it}
              conf={board.conf}
              board={board}
              stage={stage}
              focused={it.wall_paper_idx === focus}
              onFocus={() => bringToFront(it.wall_paper_idx)}
              onCommit={(b) => patch(it.wall_paper_idx, { position: { x_coordinate: b.x, y_coordinate: b.y }, size: { width: b.w, height: b.h } })}
            />
          ))}
          {focused && !imagePicker && (
            <FloatingBox
              item={focused}
              stage={stage}
              onImage={() => setImagePicker({ idx: focused.wall_paper_idx, before: { path: focused.path, extra_path: focused.extra_path } })}
              onCopy={() => copy(focused.wall_paper_idx)}
              onDelete={() => remove(focused.wall_paper_idx)}
            />
          )}
          {imagePicker && focused && (
            <ImagePicker
              item={focused}
              board={board}
              stage={stage}
              onPick={(path) => patch(focused.wall_paper_idx, { path, extra_path: 2 })}
              onRevert={() => patch(focused.wall_paper_idx, imagePicker.before)}
              onClose={() => setImagePicker(null)}
            />
          )}

          {/* 툴바: 초기화 · 방송 화면에서 숨김 · 저장 */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-[1000] flex items-center gap-2 rounded-[12px] bg-[#1a1e29]/95 border border-white/10 px-3 py-2 shadow-lg">
            <ToolButton label="벽지 초기화" onClick={() => setDialog('reset')} disabled={saving || (!items.length && !original.length)}>
              <ResetIcon size={18} />
            </ToolButton>
            <ToolButton label={board.disabled ? '방송 화면에 보이기 (지금 숨김)' : '방송 화면에서 숨기기'} onClick={() => void toggleHidden()} active={board.disabled}>
              {board.disabled ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
            </ToolButton>
            <Button size="sm" className="min-w-[85px]" disabled={!dirty || saving} onClick={() => void save()}>
              <span className="inline-flex items-center gap-1.5">
                <SaveIcon size={16} /> {saving ? '저장 중…' : '저장'}
              </span>
            </Button>
          </div>
          {status && (
            <div role="status" className={`absolute top-[60px] left-1/2 -translate-x-1/2 z-[1000] rounded-[8px] px-3 py-1.5 text-[12px] font-semibold shadow ${status.error ? 'bg-[#e5484d]' : 'bg-[#2b3142]'}`}>
              {status.text}
            </div>
          )}
        </div>
      )}

      {dialog === 'close' && (
        <Dialog
          title="닫기 전 저장"
          lines={['저장을 하지 않으면 배치가 반영되지 않습니다.', '저장하시겠습니까?']}
          left={{ label: '닫기', onClick: closeWindow }}
          right={{
            label: '저장',
            onClick: () => {
              setDialog(null);
              void save().then((ok) => ok && closeWindow());
            },
          }}
          onDismiss={() => setDialog(null)}
        />
      )}
      {dialog === 'reset' && (
        <Dialog
          title="벽지 초기화"
          lines={['배치된 벽지들을 모두 초기화 하시겠습니까?', '※ 확인 완료 처리할 경우 취소가 불가합니다.']}
          left={{ label: '취소', onClick: () => setDialog(null) }}
          right={{ label: '확인', danger: true, onClick: () => void reset() }}
          onDismiss={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function StageBackground({ hidden, empty }: { hidden: boolean; empty: boolean }) {
  return (
    <div className="absolute inset-0 pointer-events-none">
      {/* 방송 화면 자리 (16:9 안내선) */}
      <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '10% 10%' }} />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-white/25">
        <p className="text-[18px] font-bold">방송 화면</p>
        {empty && <p className="text-[13px]">후원 리스트에서 후원의 [벽지] 버튼을 누르면 이곳에 벽지가 추가됩니다.</p>}
      </div>
      {hidden && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-[8px] bg-black/60 px-3 py-1.5 text-[12px] text-white/80 flex items-center gap-1.5">
          <EyeOffIcon size={15} /> 방송 화면에서 벽지가 숨겨져 있습니다.
        </div>
      )}
    </div>
  );
}

function ToolButton({ label, onClick, children, active, disabled }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-white/10 disabled:opacity-40 ${active ? 'text-[#ffb547]' : 'text-white/85'}`}
    >
      {children}
    </button>
  );
}

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const HANDLE_POS: Record<Handle, string> = {
  nw: 'left-0 top-0 cursor-nwse-resize',
  n: 'left-1/2 top-0 cursor-ns-resize',
  ne: 'left-full top-0 cursor-nesw-resize',
  e: 'left-full top-1/2 cursor-ew-resize',
  se: 'left-full top-full cursor-nwse-resize',
  s: 'left-1/2 top-full cursor-ns-resize',
  sw: 'left-0 top-full cursor-nesw-resize',
  w: 'left-0 top-1/2 cursor-ew-resize',
};

/**
 * 벽지 카드: 끌어서 이동, 선택하면 8방향 손잡이로 크기 조절. 놓을 때 저장 대기 목록에 반영.
 * 끄는 동안의 위치는 이 카드의 live 상태에만 두고, 손을 뗄 때 바뀌었으면 한 번만 onCommit으로 올린다
 * (움직일 때마다 부모 목록을 바꾸면 모든 카드가 매번 다시 그려진다. 누르기만 하고 움직이지 않았으면 변경으로 치지 않는다).
 * 포인터 캡처로 카드 밖으로 빠르게 끌어도 이 카드가 계속 움직임을 받는다.
 */
function Card({ item, z, conf, board, stage, focused, onFocus, onCommit }: { item: WallpaperItem; z: number; conf: WallpaperConf; board: WallpaperBoard; stage: { w: number; h: number }; focused: boolean; onFocus: () => void; onCommit: (b: Box) => void }) {
  const box0: Box = { x: item.position.x_coordinate, y: item.position.y_coordinate, w: item.size.width, h: item.size.height };
  const [live, setLive] = useState<Box | null>(null);
  const drag = useRef<{ mode: 'move' | Handle; sx: number; sy: number; box: Box } | null>(null);
  const b = live ?? box0;

  const start = (e: ReactPointerEvent, mode: 'move' | Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onFocus();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, box: box0 };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / stage.w;
    const dy = (e.clientY - d.sy) / stage.h;
    setLive(d.mode === 'move' ? moveBox(d.box, dx, dy) : resizeBox(d.box, d.mode, dx, dy, minWidthRatio(stage.w)));
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (d && live && (live.x !== d.box.x || live.y !== d.box.y || live.w !== d.box.w || live.h !== d.box.h)) onCommit(live);
    setLive(null);
  };

  const W = b.w * stage.w;
  const H = b.h * stage.h;
  return (
    <div
      role="button"
      aria-label={`벽지 ${decodeText(item.donation_information.name) || '익명의 후원자'} ${item.donation_information.donation_amount}캐시`}
      className={`absolute touch-none cursor-move ${focused ? 'outline outline-2 outline-dashed outline-[#519cff] outline-offset-2' : ''}`}
      style={{ left: b.x * stage.w, top: b.y * stage.h, width: W, height: H, zIndex: focused ? 500 : z }}
      onPointerDown={(e) => start(e, 'move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={(e) => {
        // 버튼이 아직 눌려 있으면 다시 잡고 계속 끈다 (Windows에서 빠르게 끌 때 캡처가 풀리기도 한다)
        if (e.buttons & 1 && drag.current) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          } catch {
            /* 다시 잡을 수 없으면 끝낸다 */
          }
        }
        end();
      }}
    >
      <CardFace item={item} conf={conf} board={board} w={W} h={H} />
      {focused &&
        HANDLES.map((h) => (
          <span
            key={h}
            aria-hidden
            className={`absolute w-2 h-2 -ml-1 -mt-1 bg-white border border-[#519cff] ${HANDLE_POS[h]}`}
            onPointerDown={(e) => start(e, h)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        ))}
    </div>
  );
}

/** 카드 모양: 크리에이터 페이지의 디자인 설정(레이아웃 3종·글꼴·색)을 따른다 */
function CardFace({ item, conf, board, w, h }: { item: WallpaperItem; conf: WallpaperConf; board: WallpaperBoard; w: number; h: number }) {
  const info = item.donation_information;
  const cash = Number(info.donation_amount || 0).toLocaleString('ko-KR');
  const urls = useMemo(() => imageUrls(item, conf, board.assets), [item, conf, board.assets]);
  const nameSize = Math.max(10, Math.min(h * 0.11, w * 0.09));
  const cashText = `${cash} 캐시`;
  const cashSize = Math.max(10, Math.min(h * 0.13, (w * 0.9) / Math.max(4, cashText.length * 0.62)));
  const name = (
    <span className="block truncate text-center font-bold" style={{ fontFamily: conf.text_font, fontSize: nameSize, lineHeight: 1.25 }}>
      <span style={{ color: conf.nickname_color }}>{decodeText(info.name) || '익명의 후원자'}</span>
      <span style={{ color: conf.text_font_color }}>님</span>
    </span>
  );
  const cashEl = (text: string) => (
    <span className="block truncate text-center font-extrabold" style={{ fontFamily: conf.cash_font, fontSize: cashSize, color: conf.cash_font_color, WebkitTextStroke: `${Math.max(1, cashSize * 0.06)}px ${conf.cash_font_border_color}`, paintOrder: 'stroke fill', lineHeight: 1.1 }}>
      {text}
    </span>
  );
  const img = <FallbackImage urls={urls} className="w-full h-full object-contain" />;

  if (Number(conf.layout) === 1) {
    // 말풍선: 카드 전체 배경 + 위에 금액 알약(숫자만)
    return (
      <div className="relative w-full h-full rounded-[12px] flex flex-col p-[4%] pt-[10%]" style={{ background: conf.text_box_color }}>
        <div className="absolute left-1/2 -translate-x-1/2 -top-[12%] h-[25%] min-w-[50%] px-3 rounded-full border-[3px] border-white bg-[#519cff] flex items-center justify-center">
          {cashEl(cash)}
        </div>
        <div className="flex-1 min-h-0">{img}</div>
        {name}
      </div>
    );
  }
  if (Number(conf.layout) === 2) {
    // 콜라주: 이미지 위, 아래에 이름 → 금액
    return (
      <div className="w-full h-full rounded-[16px] overflow-hidden flex flex-col p-[4%]" style={{ background: conf.text_box_color }}>
        <div className="flex-1 min-h-0">{img}</div>
        {name}
        {cashEl(cashText)}
      </div>
    );
  }
  // 기본: 이미지(금액을 아래에 겹침) + 이름 상자
  return (
    <div className="w-full h-full flex flex-col gap-[3%]">
      <div className="relative flex-1 min-h-0 rounded-[16px] overflow-hidden">
        {img}
        <div className="absolute inset-x-0 bottom-[4%] px-[4%]">{cashEl(cashText)}</div>
      </div>
      <div className="shrink-0 rounded-[10px] border border-white/10 px-2 py-[2%]" style={{ background: conf.text_box_color }}>
        {name}
      </div>
    </div>
  );
}

/** 주소 후보를 차례로 시도하는 이미지 (개발 서버 이미지 위치가 확인되지 않아 여러 곳을 시도한다) */
function FallbackImage({ urls, className }: { urls: string[]; className?: string }) {
  const [i, setI] = useState(0);
  // 주소 목록 내용이 바뀔 때만 처음 후보로 (배열은 그릴 때마다 새로 만들어져, 배열로 비교하면 이미지가 깜빡인다)
  const key = urls.join('|');
  useEffect(() => setI(0), [key]);
  if (i >= urls.length) return <div className={`${className} flex items-center justify-center text-white/40`}><ImageIcon size={22} /></div>;
  return <img src={urls[i]} alt="" draggable={false} className={className} onError={() => setI((n) => n + 1)} />;
}

/** 선택한 카드의 도구: 이미지 바꾸기 · 복사 · 삭제 (카드 위, 위쪽이 모자라면 아래) */
function FloatingBox({ item, stage, onImage, onCopy, onDelete }: { item: WallpaperItem; stage: { w: number; h: number }; onImage: () => void; onCopy: () => void; onDelete: () => void }) {
  const x = item.position.x_coordinate * stage.w;
  const y = item.position.y_coordinate * stage.h;
  const w = item.size.width * stage.w;
  const h = item.size.height * stage.h;
  const boxW = 140;
  const top = y - 56 >= 50 ? y - 56 : Math.min(y + h + 10, stage.h - 50);
  const left = Math.min(Math.max(x + w / 2 - boxW / 2, 4), stage.w - boxW - 4);
  const btn = 'w-10 h-10 rounded-[8px] flex items-center justify-center text-[#1a1e29] hover:bg-[#e6eaed]';
  return (
    <div className="absolute z-[900] flex gap-1 rounded-[12px] bg-white p-1 shadow-lg" style={{ top, left, width: boxW }} onPointerDown={(e) => e.stopPropagation()}>
      <button aria-label="이미지 바꾸기" title="이미지 바꾸기" className={btn} onClick={onImage}>
        <ImageIcon size={20} />
      </button>
      <button aria-label="복사" title="복사" className={btn} onClick={onCopy}>
        <CopyIcon size={20} />
      </button>
      <button aria-label="삭제" title="삭제 (Delete)" className={`${btn} hover:!text-[#e5484d]`} onClick={onDelete}>
        <TrashIcon size={20} />
      </button>
    </div>
  );
}

const PER_PAGE = 4;

/** 벽지 이미지 커스텀: 기본 이미지 + 크리에이터 페이지에 올린 이미지. 4개씩 */
function ImagePicker({ item, board, stage, onPick, onRevert, onClose }: { item: WallpaperItem; board: WallpaperBoard; stage: { w: number; h: number }; onPick: (path: string) => void; onRevert: () => void; onClose: () => void }) {
  const options = useMemo(() => [{ hash: '', image_idx: 0 }, ...(board.conf.wallpaper_image_list ?? [])], [board.conf.wallpaper_image_list]);
  const last = Math.max(1, Math.ceil(options.length / PER_PAGE));
  const [page, setPage] = useState(1);
  const rows = options.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const W = 333;
  const x = item.position.x_coordinate * stage.w;
  const w = item.size.width * stage.w;
  const left = x + w + 12 + W <= stage.w ? x + w + 12 : Math.max(4, x - W - 12);
  const top = Math.min(Math.max(item.position.y_coordinate * stage.h, 50), Math.max(50, stage.h - 330));
  const pages = Array.from({ length: last }, (_, i) => i + 1).filter((p) => Math.abs(p - page) <= 2 || (page <= 3 && p <= 5) || (page >= last - 2 && p > last - 5));
  const nav = 'w-6 h-6 rounded flex items-center justify-center text-white/70 hover:bg-white/10 disabled:opacity-30';
  return (
    <div className="absolute z-[950] rounded-[16px] bg-[#16171f] border border-white/10 p-3 shadow-2xl" style={{ left, top, width: W }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-[13px] font-bold">벽지 이미지 커스텀</h2>
        <button aria-label="닫기" className="w-6 h-6 rounded flex items-center justify-center text-white/70 hover:bg-white/10" onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {rows.map((o) => {
          const selected = (item.path || '') === o.hash;
          const urls = o.hash ? uploadedUrls(o.hash, board.assets) : imageUrls({ path: '', extra_path: 2 }, board.conf, board.assets);
          return (
            <button
              key={`${o.hash}:${o.image_idx}`}
              aria-label={o.hash ? `업로드 이미지 ${o.image_idx}` : '기본 이미지'}
              aria-pressed={selected}
              onClick={() => onPick(o.hash)}
              className={`h-[75px] rounded-[8px] bg-black/40 overflow-hidden border-2 ${selected ? 'border-[#519cff]' : 'border-transparent hover:border-white/30'}`}
            >
              <FallbackImage urls={urls} className="w-full h-full object-contain" />
            </button>
          );
        })}
      </div>
      {last > 1 && (
        <div className="mt-2 flex items-center justify-center gap-1 text-[12px]">
          <button aria-label="처음" className={nav} disabled={page === 1} onClick={() => setPage(1)}><FirstIcon size={13} /></button>
          <button aria-label="이전" className={nav} disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeftIcon size={13} /></button>
          {pages.slice(0, 5).map((p) => (
            <button key={p} className={`min-w-6 h-6 px-1 rounded ${p === page ? 'bg-[#519cff] text-white' : 'text-white/70 hover:bg-white/10'}`} onClick={() => setPage(p)}>{p}</button>
          ))}
          <button aria-label="다음" className={nav} disabled={page === last} onClick={() => setPage(page + 1)}><ChevronRightIcon size={13} /></button>
          <button aria-label="끝" className={nav} disabled={page === last} onClick={() => setPage(last)}><LastIcon size={13} /></button>
        </div>
      )}
      <div className="mt-3 grid grid-cols-5 gap-2">
        <button className="col-span-2 h-9 rounded-[8px] bg-[#3d4356] text-[12px] font-semibold hover:brightness-110" onClick={onRevert}>되돌리기</button>
        <button className="col-span-3 h-9 rounded-[8px] bg-[#3084f2] text-[12px] font-semibold hover:brightness-110 inline-flex items-center justify-center gap-1" onClick={() => openUrl(board.settingsUrl)}>
          <DetachIcon size={15} /> 추가 설정하기
        </button>
      </div>
    </div>
  );
}

function Dialog({ title, lines, left, right, onDismiss }: { title: string; lines: string[]; left: { label: string; onClick: () => void }; right: { label: string; onClick: () => void; danger?: boolean }; onDismiss: () => void }) {
  return (
    <div className="fixed inset-0 z-[2000] bg-black/50 flex items-center justify-center p-4" onPointerDown={(e) => e.target === e.currentTarget && onDismiss()}>
      <div role="dialog" aria-label={title} className="w-full max-w-[340px] rounded-[14px] bg-[#232838] border border-white/10 p-5 text-center shadow-2xl">
        <h2 className="text-[15px] font-bold mb-2">{title}</h2>
        {lines.map((l) => (
          <p key={l} className="text-[13px] text-white/75 leading-relaxed">{l}</p>
        ))}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={left.onClick}>{left.label}</Button>
          <Button variant={right.danger ? 'danger' : 'primary'} onClick={right.onClick}>{right.label}</Button>
        </div>
      </div>
    </div>
  );
}
