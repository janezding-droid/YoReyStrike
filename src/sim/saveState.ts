/**
 * 局內存檔：把整個 World 轉成字串，再還原成可直接接著跑的 World。
 * - 物件身分保留（同一個武器實例被多處引用，還原後仍是同一個）。
 * - 設定資料（config）不存內容，只存路徑；還原時指回同一個 config 物件。
 * - 物件池只存存活中的物件與空槽順序，其餘沿用新建世界的預配置物件。
 * 本檔不碰 DOM／localStorage，讀寫由 UI 層負責。
 */
import { LEGENDS } from '../config/legends';
import * as balance from '../config/balance';
import * as bosses from '../config/bosses';
import * as difficulty from '../config/difficulty';
import * as legends from '../config/legends';
import * as enemies from '../config/enemies';
import * as passives from '../config/passives';
import * as pickups from '../config/pickups';
import * as waves from '../config/waves';
import * as weapons from '../config/weapons';
import { WorldMap } from './mapGen';
import { newCoop } from './coop';
import { newLog } from './runLog';
import { claimGear, newTeam } from './team';
import { migrateRoster, oldPath } from './migrate';
import { Pool } from './pool';
import { SeededRng } from './rng';
import { refreshStats } from './progression';
import { SpatialGrid } from './spatialGrid';
import { BLINK } from '../config/balance';
import { newField, baseStats, createWorldState, emptyRaw, type World } from './world';

export const SAVE_VERSION = 2;
type Any = Record<string, unknown>;

let cfgByObj: Map<object, string> | null = null, cfgByKey: Map<string, object> | null = null;
function registry(): void {
  if (cfgByObj) return;
  cfgByObj = new Map(); cfgByKey = new Map();
  const walk = (o: unknown, path: string): void => {
    if (!o || typeof o !== 'object' || ArrayBuffer.isView(o) || cfgByObj!.has(o)) return;
    cfgByObj!.set(o, path); cfgByKey!.set(path, o);
    for (const k of Object.keys(o)) walk((o as Any)[k], path + '.' + k);
  };
  const mods: Record<string, object> = { legends, balance, bosses, difficulty, enemies, passives, pickups, waves, weapons };
  for (const m of Object.keys(mods)) for (const k of Object.keys(mods[m])) walk((mods[m] as Any)[k], m + '.' + k);
}
const CLASSES: Record<string, { prototype: object }> = { SeededRng, WorldMap, SpatialGrid };
const TYPED: Record<string, new (b: ArrayBuffer) => ArrayBufferView> = {
  Int32Array, Float32Array, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int8Array,
};
const b64 = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string): Uint8Array => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
/** 每個 tick 重建的暫存區，不存 */
const SKIP = new Set(['events', 'evN', 'scratch', 'depth', 'ghosts', 'host']);

export function saveWorld(w: World): string {
  registry();
  const ids = new Map<object, number>();
  const enc = (v: unknown): unknown => {
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'number' && !Number.isFinite(v)) return { $n: String(v) };
      if (typeof v === 'function') return null;
      return v;
    }
    const cfg = cfgByObj!.get(v);
    if (cfg) return { $c: cfg };
    const seen = ids.get(v);
    if (seen !== undefined) return { $r: seen };
    const id = ids.size; ids.set(v, id);
    if (ArrayBuffer.isView(v)) { const t = v as unknown as { constructor: { name: string }; buffer: ArrayBuffer; byteOffset: number; byteLength: number }; return { $id: id, $t: t.constructor.name, d: b64(new Uint8Array(t.buffer, t.byteOffset, t.byteLength)) }; }
    if (Array.isArray(v)) return { $id: id, $a: v.map(enc) };
    if (v instanceof Map) return { $id: id, $m: [...v].map(([k, x]) => [enc(k), enc(x)]) };
    if (v instanceof Set) return { $id: id, $s: [...v].map(enc) };
    if (v instanceof Pool) {
      const p = v as unknown as { items: Any[]; live: Any[]; free: number[]; peak: number; dropped: number };
      return { $id: id, $pool: { live: p.live.map((it) => [it.idx, enc(it)]), free: p.free.slice(), peak: p.peak, dropped: p.dropped } };
    }
    // 類別以 instanceof 辨識：正式版程式碼經壓縮，constructor.name 不可靠
    let cls = '';
    if (Object.getPrototypeOf(v) !== Object.prototype) {
      for (const k of Object.keys(CLASSES)) if (Object.getPrototypeOf(v) === CLASSES[k].prototype) cls = k;
      if (!cls) throw new Error('存檔不支援的類別：' + (v as object).constructor.name);
    }
    const o: Any = { $id: id };
    if (cls) o.$k = cls;
    for (const k of Object.keys(v)) if (v !== w || !SKIP.has(k)) o[k] = enc((v as Any)[k]);
    return o;
  };
  return JSON.stringify({ v: SAVE_VERSION, seed: w.seed, diff: w.diff.id, w: enc(w) });
}

export function loadWorld(text: string): World {
  registry();
  const root = JSON.parse(text) as { v: number; seed: number; diff: difficulty.DifficultyId; w: Any };
  if (root.v !== SAVE_VERSION) throw new Error('存檔版本不符');
  const fresh = createWorldState(root.seed, difficulty.DIFFICULTY_MAP[root.diff]);
  const objs: unknown[] = [], old = (root.w.wave as Any | undefined)?.rv !== bosses.ROSTER_VER;
  const dec = (v: unknown, target?: object): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => dec(x));
    const o = v as Any;
    if ('$n' in o) return Number(o.$n);
    if ('$c' in o) { const c = cfgByKey!.get(old ? oldPath(o.$c as string) : (o.$c as string)); if (!c) throw new Error('找不到設定：' + o.$c); return c; }
    if ('$r' in o) return objs[o.$r as number];
    const id = o.$id as number;
    if ('$t' in o) { const u = unb64(o.d as string), T = TYPED[o.$t as string]; const t = new T(u.slice().buffer); objs[id] = t; return t; }
    if ('$a' in o) { const a: unknown[] = []; objs[id] = a; for (const x of o.$a as unknown[]) a.push(dec(x)); return a; }
    if ('$m' in o) { const m = new Map(); objs[id] = m; for (const [k, x] of o.$m as [unknown, unknown][]) m.set(dec(k), dec(x)); return m; }
    if ('$s' in o) { const s = new Set(); objs[id] = s; for (const x of o.$s as unknown[]) s.add(dec(x)); return s; }
    if ('$pool' in o) {
      const p = target as unknown as { items: Any[]; live: Any[]; free: number[]; peak: number; dropped: number };
      objs[id] = p;
      const P = o.$pool as { live: [number, Any][]; free: number[]; peak: number; dropped: number };
      p.live.length = 0;
      for (const it of p.items) { it.alive = false; it.livePos = -1; }
      for (const [idx, data] of P.live) { const it = p.items[idx]; dec(data, it); p.live.push(it); }
      p.free.length = 0; p.free.push(...P.free);
      // 池子容量比存檔時大：把多出來的槽位補進空槽
      const used = P.live.length + P.free.length; for (let k = used; k < p.items.length; k++) p.free.unshift(k); p.peak = P.peak; p.dropped = P.dropped;
      return p;
    }
    const cls = o.$k as string | undefined;
    const out = (target ?? (cls ? Object.create(CLASSES[cls].prototype) : {})) as Any;
    objs[id] = out;
    for (const k of Object.keys(o)) {
      if (k === '$id' || k === '$k') continue;
      const x = o[k];
      const sub = x && typeof x === 'object' && '$pool' in (x as Any) ? (out[k] as object) : undefined;
      out[k] = dec(x, sub);
    }
    return out;
  };
  // 頂層直接寫進新建世界：保留 events、scratch 等暫存區，物件池沿用預配置物件
  const w = dec(root.w, fresh) as World;
  w.evN = 0; w.depth = 0;
  // 舊存檔沒有首領傷害欄位：補上預設值
  w.stats.bossTime ??= 0; w.stats.shotHits ??= 0; w.stats.parried ??= 0; w.player.shotT ??= 0;
  for (const e of w.enemies.live) { e.stunCd ??= 0; e.kbFat ??= 0; e.bounty ??= 0; e.group ??= 0; e.phantom ??= false; e.tide ??= false; e.dieAt ??= 0; e.rival ??= -1; e.tgt ??= -1; e.tgtT ??= 0; e.net ??= null; if (e.bossRt) { e.bossRt.volT ??= 2; e.bossRt.grey ??= 0; e.bossRt.gf ??= 0; e.bossRt.foe ??= 0; e.bossRt.lg ??= null; e.bossRt.by ??= {}; } }
  for (const t of w.telegraphs.live) { t.blue ??= false; t.inv ??= false; t.side ??= -1; t.sent ??= true; }
  for (const h of w.hazards.live) { h.blue ??= false; h.cut = Infinity; h.arm ??= 0; h.vx ??= 0; h.vy ??= 0; h.touch ??= false; h.sent ??= true; }
  for (const p of w.projectiles.live) { p.inWall ??= true; p.pin ??= 0; }
  for (const p of w.pickups.live) { p.nid ??= 0; }
  { const p = w.player; p.blueT ??= 0; p.gasT ??= 0; p.mireT ??= 0; p.blinkN ??= BLINK.max; p.blinkCd ??= 0; p.blinkT ??= 0; p.fastT ??= 0; w.input.blink = false; }
  for (const s of w.shots.live) { s.by ??= ''; s.inWall ??= false; s.fuse ??= false; s.timed ??= false; s.lane ??= null; s.port ??= 0; s.hop ??= 0; s.side ??= -1; s.sent ??= true; s.tgt ??= -1; }
  w.stats.killer ??= ''; w.player.plagueT ??= 0; w.wave.legendsAlive ??= 0; w.field ??= newField(); w.loan ??= null; w.wideT ??= 0; w.offT ??= 0; w.lastTop ??= ''; w.born ??= LEGENDS.map(() => 0); while (w.born.length < LEGENDS.length) w.born.push(0); w.field = { ...newField(), ...w.field }; w.field.lock ??= null; w.field.portals ??= []; w.field.spent ??= []; w.field.portT ??= 0; w.field.splats ??= []; w.map.voids ??= []; w.field.met ??= 0; w.field.runes ??= 0; w.field.mercy ??= 0; w.field.guideT ??= 0; migrateRoster(w);
  const st = w.player.stats as unknown as Record<string, number>, def = baseStats() as unknown as Record<string, number>, raw = w.raw as unknown as Record<string, number>, raw0 = emptyRaw() as unknown as Record<string, number>;
  for (const k in def) st[k] ??= def[k];
  for (const k in raw0) raw[k] ??= 0;
  for (const i of w.weapons) { i.bossDmg ??= 0; i.bossAt ??= 0; i.bossRing ??= new Array<number>(60).fill(0); i.bossStamp ??= new Array<number>(60).fill(-1); }
  for (const r of w.retired) { r.bossDmg ??= 0; r.bossDps ??= 0; r.boss60 ??= 0; }
  for (const k in w.sets) { const id = k as keyof World['sets']; w.setCd[id] ??= 0; }
  // 舊存檔：移除已刪除的被動與磁鐵道具
  w.passives = w.passives.filter((p) => passives.PASSIVE_MAP[p.id]); w.choices = w.choices.filter((c) => c.kind !== 'passive' || passives.PASSIVE_MAP[c.id as passives.PassiveId]);
  for (const p of w.pickups.live) if ((p.kind as string) === 'magnet' || p.kind === 'coin') p.kind = 'meat'; // 磁鐵與金幣已移除
  for (const b of w.banished) if (b === 'lode_charm' || b === 'thorn_mail') w.banished.delete(b);
  const seals = w.enemies.live.flatMap((e) => (e.alive && e.bossRt?.lg ? [e.bossRt.lg] : [])), to = w.map.migrate(new Set(seals.map((l) => l.site)));
  if (to) { for (const l of seals) l.site = to.get(l.site) ?? 0; }
  w.pvp ??= null; w.twins ??= []; w.mates ??= []; w.coop ??= null; if (w.coop) w.coop = { ...newCoop(w.coop.side), bots: w.coop.bots ?? [],  down: w.coop.down, downs: w.coop.downs, xp0: w.coop.xp0 ?? [], tiers: w.coop.tiers ?? [], lead: false, term: 0 }; w.lastBoss ??= null; w.cheats.noXp ??= false; w.cheats.last ??= false; w.cheats.bossLock ??= false; w.cheats.blink ??= false; w.cheats.noBoss ??= false; w.cheats.oneHit ??= false; w.cheats.freeRoll ??= false; w.map.seals ??= []; { const o = w as unknown as Any; delete o.circles; w.map.runeUsed ??= new Map(); } w.wave.vacT ??= 0;
  w.host = null; w.side ??= 0; w.team ??= null; w.log ??= newLog(); w.fx ??= null; if (w.coop && !w.team) { w.team = newTeam(w.coop.side); claimGear(w); }
  // 重算屬性：config 與流派加成可能已隨版本更新
  const hp = w.player.hp; refreshStats(w); w.player.hp = Math.min(hp, w.player.stats.maxHp);
  return w;
}
