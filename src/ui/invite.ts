/** 等待室裡的「邀請在線玩家」：一個按鈕，按下才列出名單；正在打 AI 模式的玩家不列。 */
import { fetchOnline } from '../net/online';
import { sendInvite, type RoomKind } from '../net/party';
import { btn, el } from './dom';

export function invitePanel(kind: RoomKind, code: string, inside: () => readonly string[]): HTMLElement {
  const root = el('div', 'invite'), list = el('div', 'invlist'), done = new Set<string>(), go = btn('邀請在線玩家', 'btn', () => { list.hidden = !list.hidden; go.textContent = list.hidden ? '邀請在線玩家' : '收起名單'; if (!list.hidden) { list.replaceChildren(el('p', 'note', '讀取中…')); void load(); } }); list.hidden = true; root.append(go, list);
  const load = async (): Promise<void> => {
    if (list.hidden) return; const l = await fetchOnline(); if (!root.isConnected) return; const on = new Set(inside()), rows = (l ?? []).filter((r) => !on.has(r.pid) && r.mode !== 'AI');
    if (!rows.length) { list.replaceChildren(el('p', 'note', l ? '目前沒有可以邀請的玩家。' : '暫時讀不到在線玩家。')); return; }
    list.replaceChildren(...rows.map((r) => { const q = el('div', 'pvprow wait'), b = btn(done.has(r.pid) ? '已邀請' : '邀請', 'btn small', () => { b.disabled = true; void sendInvite(r.pid, kind, code).then((ok) => { if (ok) done.add(r.pid); b.textContent = ok ? '已邀請' : '請稍候再邀'; setTimeout(() => { b.disabled = false; b.textContent = '再邀一次'; }, 10_000); }); }); q.append(el('span', 'nm', r.name), el('span', '', r.idle ? '離線' : r.menu ? r.mode : `${r.mode}中`), b); return q; }));
  };
  const t = setInterval(() => { if (!root.isConnected) { if (root.dataset.on) clearInterval(t); return; } root.dataset.on = '1'; void load(); }, 15_000); return root;
}
