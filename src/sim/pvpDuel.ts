/** 決鬥場上的真實互打：把每位玩家的武器在本機重現，打到我的身體就結算。 */
import { PVP } from '../config/pvp';
import { ccPlayer } from './combat';
import type { Enemy } from './contracts';
import { dropBody, ghostBody, loadGhost, newGhost, poseGhost, stepGhost, syncCd } from './ghost';
import { rivalOf, takeHits, type PvpSim } from './pvp';
import type { World } from './world';

const team = (P: PvpSim, i: number): number => (P.teams.length ? P.teams[i] : i);
/** 在本機重現每一位玩家的武器：打到我的身體就算數，打到別人只是畫面 */
export function updateDuel(w: World, dt: number): void {
  const P = w.pvp!, p = w.player; if (!P.on) return;
  if (!w.ghosts.length) for (const o of [...P.rivals, ...w.mates]) w.ghosts.push(newGhost(w, o.side, 1, o.load));
  // 枯竭沙漏與黑夜射手對全場有效：對手的投擲物也會釘住，黑暗裡的人誰都鎖定不到
  const stop = w.field.stop > w.time;
  for (const G of w.ghosts) { const f = G.w.field; if (f.stop > 0 && !stop) for (const q of G.w.projectiles.live) if (q.pin > 0) q.alive = false; f.stop = stop ? 1e12 : 0; f.dark = w.field.dark; }
  for (const G of w.ghosts) {
    const r = rivalOf(w, G.side), m = r ? undefined : w.mates.find((q) => q.side === G.side), o = r ?? m, body = r ? w.enemies.live.find((q) => q.alive && q.uid === r.uid) : m; if (!o || !body || o.down) { G.on = false; continue; }
    G.on = true; loadGhost(G, o.load); poseGhost(G, body.x, body.y, o.f, Math.hypot(o.vx, o.vy) > 20, o.vw, o.vh, dt); if (o.cds) { syncCd(G, o.cds); o.cds = null; }
    // 他能打的對象：所有不同隊、還站著的人，放在我畫面上看到的位置
    const mine = team(P, G.side); let me: Enemy | null = null; const has = (side: number, x: number, y: number, vx: number, vy: number): Enemy | null => (team(P, side) === mine ? null : ghostBody(G, side, x, y, vx, vy, dt));
    me = has(P.side, p.x, p.y, (p.x - p.px) / dt, (p.y - p.py) / dt); if (P.hp <= 0 && me) { me.alive = false; me = null; }
    for (const q of P.rivals) { if (q.side === G.side) continue; const e = w.enemies.live.find((z) => z.alive && z.uid === q.uid); if (e && !q.down) has(q.side, e.x, e.y, q.vx, q.vy); else dropBody(G, q.side); }
    for (const q of w.mates) if (q.side !== G.side) { if (!q.down) has(q.side, q.x, q.y, q.vx, q.vy); else dropBody(G, q.side); }
    stepGhost(G, dt); const out = G.w.pvp!.out, raw = out[P.side]; out.fill(0); if (!r || !me) continue;
    if (p.blinkT <= 0) r.acc += raw; if (me.slowT > 0 || me.stunT > 0) { me.slowT = me.stunT = 0; me.frozen = false; if (p.blinkT <= 0) ccPlayer(w, 0, PVP.hitSlow, PVP.hitSlowT); }
    if ((r.accT += dt) >= PVP.flush) { r.accT = 0; if (r.acc > 0) takeHits(w, r.acc, r.bl); r.acc = 0; }
  }
}
