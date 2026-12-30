/** 等待室裡的「邀請在線玩家」清單。 */
import { fetchOnline } from '../net/online';
import { sendInvite, type RoomKind } from '../net/party';
import { btn, el } from './dom';

export function invitePanel(kind: RoomKind, code: string, inside: () => readonly string[]): HTMLElement {
  const root = el('details', 'hist invite'), list = el('div', 'invlist'), done = new Set<string>(); root.append(el('summary', '', '邀請在線玩家'), list);
  const load = async (): Promise<void> => {
    if (!root.open) return; const l = await fetchOnline(); if (!root.isConnected) return; const on = new Set(inside()), rows = (l ?? []).filter((r) => !on.has(r.pid));
    if (!rows.length) { list.replaceChildren(el('p', 'note', l ? '目前沒有其他玩家在線。' : '暫時讀不到在線玩家。')); return; }
    list.replaceChildren(...rows.map((r) => { const q = el('div', 'pvprow wait'), b = btn(done.has(r.pid) ? '已邀請' : '邀請', 'btn small', () => { b.disabled = true; void sendInvite(r.pid, kind, code).then((ok) => { if (ok) done.add(r.pid); b.textContent = ok ? '已邀請' : '請稍候再邀'; setTimeout(() => { b.disabled = false; b.textContent = '再邀一次'; }, 10_000); }); }); q.append(el('span', 'nm', r.name), el('span', '', r.idle ? '離線' : r.menu ? r.mode : `${r.mode}中`), b); return q; }));
  };
  root.addEventListener('toggle', () => void load()); const t = setInterval(() => { if (!root.isConnected) { if (root.dataset.on) clearInterval(t); return; } root.dataset.on = '1'; void load(); }, 15_000); return root;
}
