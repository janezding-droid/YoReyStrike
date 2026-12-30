/** 名詞說明：首頁（收合）與圖鑑共用。數值直接讀 config。 */
import { BLINK, OVERLEVEL } from '../config/balance';
import { TWIN } from '../config/bosses';
import { LAW } from '../config/laws';
import { LEGEND } from '../config/legends';
import { WEAPON_MAX } from '../config/weapons';
import { el } from './dom';

export const TERMS = (): readonly (readonly [string, string])[] => [
  ['進化', `武器升到 Lv.${WEAPON_MAX}，並持有配方指定的被動（少數是另一把武器），打開寶箱就會變成更強的超武，外觀與效果都會改變。配方在「暫停 → 圖鑑」。`],
  ['超限', `Lv.${WEAPON_MAX} 之後還能繼續升級，超過的等級就叫超限。例如「超限 +3」＝Lv.${WEAPON_MAX + 3}，武器每級傷害約 +${Math.round(OVERLEVEL.dmgPer * 100)}%，越高增加得越慢。沒進化也能超限。`],
  ['MAX', '少數被動有上限，到頂後顯示 MAX，不會再出現在升級選項。'],
  ['流派', '同流派武器湊到 3、5、7 件會啟動額外加成。'],
  ['地方傳奇', `沿著地上的刻線可以找到封印陣，地上的箭頭會指向還沒被擊敗的一方。踩完 ${LEGEND.plates} 塊壓力板就會解封開戰，擊敗後掉 ${LEGEND.chests} 個寶箱。靠近紅色虛線圈會持續失血。合作時還有更大的紅色壓力板，踩住 ${LAW.hold} 秒會讓全隊遭遇「五大法則異常」，撐過去每人得 ${LAW.chests} 個寶箱。`],
  ['藍色攻擊', '只有地方傳奇會用。命中的那一瞬間站著不動就不會受傷，正在移動就會；閃避類被動與閃現都躲不掉：閃現碰到會吃滿傷害，並失去所有閃現次數。'],
  ['閃現', `按右側按鈕、空白鍵或 Shift，往移動方向瞬移，期間無敵並震開附近敵人；移速越快閃得越遠。最多存 ${BLINK.max} 次（獲得疾行皮靴時與升到 Lv.${BLINK.boots[1]} 時各加一次），每 ${BLINK.cd} 秒回復一次。用過後移速 +${Math.round((BLINK.fast - 1) * 100)}%，持續 ${BLINK.fastT} 秒，連用時秒數累加。閃現碰到藍色攻擊會吃滿傷害，並失去所有次數。`],
  ['地形', '石頭與樹會擋下雙方的劍氣、子彈與投擲物。環身旋轉的武器、地刺與從天而降的攻擊不受影響。'],
  ['雙生首領', `先倒下的會在 ${TWIN.window} 秒後復活，要在時限內打倒另一位。`],
  ['灰血', '部分首領打空紅血後會進入灰血：血條變空，這段時間造成的傷害讓灰血從最右側往左長。時間到牠會帶著剩下的紅血再起，反覆幾次直到灰血佔滿整條才會倒下。災厄武器與被動會延長灰血的時間。'],
  ['符文石', '走過去碰到就會觸發。紫：懸賞敵群，擊敗大隻的首腦就掉寶箱與經驗；黃：借一組武器與被動；綠：攻擊範圍提升。'],
];
export function glossary(): HTMLElement { const d = el('dl', 'terms'); for (const [a, b] of TERMS()) d.append(el('dt', '', a), el('dd', '', b)); return d; }
