/** 合作：在本機重現附近隊友的武器（只有畫面，傷害由他自己的裝置結算）。 */
import { COOP } from '../config/coop';
import { canAct, mateOf } from './coop';
import { loadGhost, newGhost, poseGhost, stepGhost, syncCd } from './ghost';
import { stepBot } from './bots';
import type { World } from './world';

/** 效能不足時關閉（由主程式設定） */
export const mateFx = { on: true };
export function mateGhosts(w: World, dt: number): void {
  for (let k = w.ghosts.length - 1; k >= 0; k--) if (!mateOf(w, w.ghosts[k].side)) w.ghosts.splice(k, 1);
  for (const m of w.mates) {
    if (m.bot && w.coop?.lead) { stepBot(w, m, dt); continue; }
    if (!m.load) continue; let G = w.ghosts.find((g) => g.side === m.side); const near = Math.abs(m.x - w.player.x) < w.view.hw + COOP.ghostPad && Math.abs(m.y - w.player.y) < w.view.hh + COOP.ghostPad, on = mateFx.on && near && canAct(m);
    if (!on) { if (G) G.on = false; continue; } if (!G) w.ghosts.push((G = newGhost(w, m.side, 2, m.load)));
    G.on = true; loadGhost(G, m.load); poseGhost(G, m.x, m.y, m.f, Math.hypot(m.vx, m.vy) > 20, m.vw, m.vh, dt); if (m.cds) { syncCd(G, m.cds); m.cds = null; } stepGhost(G, dt);
  }
}
