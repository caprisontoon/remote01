// 리스트·대기 카드가 "언제" 바뀌었는지 순번으로 적어 두는 기록 (TouchLog).
//
// 왜 필요한가: HTTP 목록(알림 목록·대기 후원·게임 후원)은 요청하고 응답이 오기까지 시간이 걸린다.
// 그 사이 웹소켓이나 이 기기 조작으로 새 후원이 들어오거나 카드가 바뀌면, 늦게 온 목록이 그것을 덮어쓰거나 되살린다.
// 그래서 바뀔 때마다 순번을 올려 적고(touch), 목록을 요청하기 전 순번(now)을 받아 두었다가
// 응답을 합칠 때 "그 뒤에 바뀐 것(touchedAfter)"은 지금 상태를 따른다.
// 쓰는 곳: server/context.ts(ServerContext.touches) → donations.ts, pending.ts, games.ts, serverBackend.ts
export class TouchLog {
  private seq = 0;
  private at = new Map<string, number>();

  /** @param limit 기억할 최대 id 수 (넘으면 오래된 것부터 버린다) */
  constructor(private limit = 5000) {}

  /** 지금 순번. 목록을 요청하기 직전에 받아 둔다 */
  get now() {
    return this.seq;
  }

  touch(id: string) {
    this.at.delete(id);
    this.at.set(id, ++this.seq);
    // 오래된 기록부터 버린다 (Map은 넣은 순서를 지킨다)
    if (this.at.size > this.limit) this.at.delete(this.at.keys().next().value!);
  }

  /** since(요청 직전 순번) 뒤에 바뀌었는지 */
  touchedAfter(id: string, since: number) {
    return (this.at.get(id) ?? 0) > since;
  }

  /** 기록만 비운다. 순번은 계속 올라가므로, 비우기 전에 받아 둔 순번과 비교해도 틀리지 않는다 */
  clear() {
    this.at.clear();
  }
}
