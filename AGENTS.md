# 專案開發規則（Claude Code 與其他 AI 工具共用）

先讀 `DESIGN.md`。回覆與介面文字使用繁體中文。

## 指令
- `npm install`、`npm run dev`、`npm run build`（輸出單檔 `docs/index.html`，可直接雙擊開啟）
- `npm run typecheck`、`npm test`
- `npm run sim`：壓測＋20 分鐘平衡。另有 `npm run sim -- weapons`（武器 DPS 對比）、`-- survive 10`（bot 存活）、`-- balance 25 <seed>`

## 不可違反
1. `src/sim`、`src/config` 不得引用 DOM、Canvas、Audio、`Math.random()`；隨機一律用 `world.rng`。
2. 不做全體敵人雙層迴圈；鄰近查詢走 `spatialGrid`，查詢緩衝用 `pushBuf/popBuf` 成對呼叫。
3. 熱迴圈不用 `filter/map/展開` 複製大陣列；實體從物件池取得，經 `spawn.ts` 工廠建立。
4. 數值、秒數、顏色放 `src/config`；執行期不得修改 config 物件。
5. 敵方高傷攻擊必須先有預警，讀條完成才結算；預警圖層永遠在我方特效之上。
6. 首領名字逐字保留，`右鋭` 的「鋭」是 U+92ED。
7. 單檔超過約 450 行就拆分。

## 常見修改
- 新武器：`config/weapons.ts` 加資料 → `sim/weapons/*` 加行為器 → `render/glyphs.ts` 加圖形（第二批在 weapons2／pack2a、pack2b／glyphs2）。
- 武器新增 `p` 參數：到 `sim/weaponFx.ts` 補上顯示名稱；流派歸屬在 `config/schools.ts`。
- 新被動屬性：`config/passives.ts` 的 `EX_KEYS` → `balance.ts` 的 `EX_CAP` 或 `GROWTH.ex` → 使用處 → `ui/exInfo.ts` 說明。武器與被動只能加在清單最後（存檔用索引）。
- 首領絕技：`config/bossSigs.ts`；新圖案在 `sim/bossSigs.ts` 加 case。地圖外觀：`config/biomes.ts`。
- 被動的 `desc` 不寫數字；新屬性要在 `ui/gains.ts` 的 `GAINS` 補一筆，升級牌的兩層數值由它產生。
- 新首領：只需在 `config/bosses.ts` 加一筆；新招式類型在 `sim/bossAI.ts` 的 `runSkill` 加 case。
- 改平衡後必跑 `npm run sim` 與 `npm test`；動到防禦、控場或成長曲線再跑 `npx tsx scripts/build-bench.ts hell 45 3`，確認沒有配裝承傷接近 0。
- 調難度：改 `config/difficulty.ts`，再跑 `npm run sim -- survive 40`（三段難度各跑一次；少於 40 局誤差很大）。
- 發布：`npm run release`（登記新版本號並 build，舊版玩家才會收到更新提示）更新 `docs/` 後一起提交，GitHub Pages 從 main 分支的 `/docs` 發布。
- 有上限的被動：`max: CAP_LEVEL`，並在 `balance.ts` 設 `[最大值, 每級量×20, 指數]`。
- 新雙生組：`config/bosses.ts` 的 `TWIN_PAIRS`，兩位在 BOSSES 內必須相鄰。靈魂系武器加 `p.soulHold`。
- 首領序號一律經 `bossDefAt`／`tailOf`／`cycleOf`，不可寫 `% BOSSES.length`；改動 `BOSSES` 或 `TAIL` 的順序要把 `ROSTER_VER` 加 1，並在 `sim/migrate.ts` 補對照。
- 會影響模擬但不是操作的變動（選牌、改設定、改裝備）要呼叫 `watched.dirty()`，觀看端才會同步；`sim` 裡不可有任何不確定的來源。被觀看時的標記（標題「歷史紀錄」旁的眼睛＋暫停設定裡的說明＋首頁說明）不可移除。
- 休息時段在 `config/rest.ts`；開局、讀檔、對戰、合作的新入口都要先過 `main.ts` 的 `closed()`。
- 新地方傳奇：`config/legends.ts` 加資料、`render/legendFigures.ts` 加造型，專屬機制寫在 `sim/legendAI.ts` 的 `SPECIAL`。首領序號 ≥1000，取資料用 `bossDefAt`。
- 灰血首領名單：`config/bosses.ts` 的 `GREY.ids`；流程在 `sim/grey.ts`（`grey`：-1 紅血、>0 灰血階段；`gf`：灰血佔整條的比例）。灰血階段的長度不可顯示在介面上。
- 攔截敵彈一律傳入出手的武器（`clearShots(w, i, …)`），額度記在 `i.parry`，每把各自計算。石柱光壁在 `sim/weapons/lightWall.ts`。
- 最後一局決鬥的封印陣與傳奇在 `sim/pvpLegends.ts`：各端自行推算，亂數用 `P.lr`，位置由座位最前面的人校正。傳奇思考別人時 `w.player` 是替身（`P.alt`），會影響玩家本人的新效果要先檢查它。
- 地形攔截：我方飛行物是否被擋由 `projectileSystem.ts` 的 `flies()` 決定；新增投射物若離手後不回來，要把外觀代號加進 `config/legends.ts` 的 `PINNED`（枯竭沙漏會釘住），整把武器都靠它輸出就再加進 `PINNED_GEAR`。
- 會瞄準的程式（含保留目標）一律先過 `targeting.ts` 的 `hidden()`。
- 地標生成規則一改就要調高 `WorldMap.gen` 並在 `migrate` 對應更新。
- 符文石與封印地的位置只看種子（`mapGen.ts` 的 `landmark`／`linksOf`，有快取）；同一位置的上一顆顏色記在 `runeUsed`，合作以 `runeLog`／`syncRunes` 對齊。決鬥場位置用 `m.marked`，不可看目前的區塊內容（清場後會變）。
- 全隊共用裝備在 `sim/team.ts`：`w.team.by[座位]` 記各人投入的等級；被動直接相加，守護類武器自己的全算、隊友每 `COOP.shareEvery` 級算 1 級（向上取整），進化不共享；升級一律走 `grantWeapon`／`grantPassive`／`evolve`，不要直接改 `level`。
- 合作人機在 `sim/bots.ts`：帶隊端的小世界（`ghost === 3`，`host` 指回主世界），共用敵人與格網；會改動敵人或掉落的程式要寫 `w.host ?? w`。交接資料是 `BotRec`。
- 合作的事件若人機也要處理，加進 `coopGame.ts` 的 `ALL` 與 `bots.ts` 的 `botEvent`；`_b`／`_f` 是給人機、由人機發出的座位標記，欄位名稱不可與事件內容重複。
- NvN 發育沿用合作（`ui/teamLink.ts` 把對戰房包成合作房）；決鬥期間 `w.coop` 收在 `pvp.coop`，離場時接回。對戰的人機由 `net/pvpBots.ts` 的 `BotDriver` 推算，真人至少兩位時不計分。
- 傳奇壓力板：單機在 `legends.ts` 的 `revealSites`；合作與 NvN 在 `sim/plates.ts`，每台裝置自己判斷，踩滿就請帶隊者 `openSite`。人機一律不觸發任何壓力板。
- 五大法則壓力板：數值 `config/laws.ts`、流程 `sim/laws.ts`（位置只看種子；`field.lawEnd` 非空＝異常中；召來的敵人用 `e.dieAt` 到期消失，不給獎勵）。
- 傳奇的藍色長條對場上每個人各放一組（`legendAI.ts` 的 `everyone`），亂數次數不可隨人數改變，否則決鬥場各端會不同步。
- 任何傳奇的領域與毒霧一律經 `combat.ts` 的 `mire`（失血＋減速，減速重疊只算一次）；靠近失血在 `legendNear`、毒霧在 `enemyAttacks.ts` 的 `breathe`，人機由 `bots.ts` 的 `auras` 呼叫。不可寫進 `w.field`（人機共用同一份）。
- 廚餘飛鳥毒彈的路徑毒霧是 `gas` 危險區加 `len`（長帶），由每台裝置跟著自己的飛彈生成（`sent = true`，不傳送）。圓形毒霧一律經 `enemyAttacks.ts` 的 `puff`，同一處只延長、不疊加。
- 旋轉光束的臂數只能是 4～6；藍色圓形一律 `LEGEND.fill` 秒灌滿，接續的圈用負的 `t.t` 延後。
- 首領登場的集合只會以真人為中心，離 `COOP.gatherNear` 以內的人不動；新的強制傳送要比照 `tooFar`。
- 觀看入口有三種（`ui/onlineModal.ts` 的 `OnlineMode`）：只有 `all` 能發送戰報。任何人都能觀戰 AI 與對戰，標記與首頁說明不可移除。
- 等待室也列在 `stats/crooms`（`w: 1`），申請通知用 `party.ts` 的 `newAsks`。每一局 AI 模式的明細在 `stats/aiRuns/<日序>`。
- 合作玩家離線或退出：帶隊者的 `standIn` 把座位改成 `人機xx`（`was`＝原玩家、`wn`＝原名），進度放進 `coop.bots`；要先放進度再寫雲端。回來走 `enterCoop`。
- 找人一起玩：`net/party.ts`（在線合作清單 `stats/crooms`、邀請 `stats/inv`），申請寫在房間的 `a`。可點的戰報用 `ui/poke.ts`。
- 多人增益：項目在 `config/multiFx.ts`、存 `stats/fx`，開打時抄進房間的 `fx`，模擬端只讀 `w.fx`（倍率用 `fxMul`）。懸賞在 `net/boost.ts`（`stats/bounty`）。
- 合作長局紀錄 `net/teamLog.ts`（`stats/coopLog`、`stats/coopWins`），畫面 `ui/teamDetail.ts`。
- 合作結算欄位在 `sim/runLog.ts` 的 `KEYS`（順序固定）；畫面在 `ui/coopResult.ts`。
- 「本日」從台灣時間早上 7 點起算：`net/tally.ts` 的 `dayFrom`。AI 模式只寫 `stats/aiAll`。
- 對戰模式：數值在 `config/pvp.ts`，規則純函式在 `sim/pvpRules.ts`，模擬端 `sim/pvp.ts`，真實武器互打 `sim/pvpDuel.ts`＋`sim/ghost.ts`，連線 `net/pvp.ts`（練習用電腦 `net/pvpBots.ts`），控制器與介面 `ui/pvp*.ts`。改完跑 `npx vitest run tests/pvp.test.ts` 、`tests/pvp3.test.ts` 與 `npx tsx scripts/pvp-bench.ts 2 5`、`4 2 team`、`2 2 ffa 8`（最後是人機數）。RTDB 會把連號鍵回傳成陣列、缺項為 null，判斷有無一律用 `!= null`。不可再加回模擬的對手攻擊。
- 合作模式（共用戰場）：數值 `config/coop.ts`、共用 `sim/coop.ts`、帶隊端 `sim/coopHost.ts`、跟隨端 `sim/coopGuest.ts`、快照 `sim/coopWire.ts`、連線 `net/coop.ts`、控制器 `ui/coopGame.ts`、介面 `ui/coopUi.ts`／`ui/coopChat.ts`。改完跑 `npx vitest run tests/coop.test.ts` 與 `npx tsx scripts/coop-bench.ts 2 10 ultra`（第四個參數 `cloud` 測雲端備援，第五個是人機數）。
- 合作救援由倒下的人自己計算進度並廣播（`coop.res`）；產怪一律經 `pickSpawnPos`，才會避開每位隊員的畫面。
- 敵人 AI 執行期間 `w.player` 可能是隊友的替身：新增會影響玩家本人的效果（扣血、位移、封印）要比照 `legendAI2.ts`，替身時改用 `say()` 通知那位隊友；全隊要看到的演出事件加進 `coopHost.ts` 的 `SHOW`。會改動敵人狀態的武器程式要先看 `w.ghost`／`muted()`。
- `sim` 內互相引用的檔案不可在模組頂層使用對方的常數（循環引用，執行時會是未初始化）。
- 直連 `net/rtc.ts`，參數 `config/net.ts`；失敗時自動走雲端，新功能兩條路都要能用。
- 首領招式傷害倍率集中在 `enemyAttacks.ts` 的 `foeMul`。`stats/gm` 互動必須由對方本人開啟才生效，不可移除這個條件。
- 測試權限只看標題的種子碼欄位（`net/cloud.ts` 的 `typedAdmin`），開新局時寫進 `stats.adm` 後就不再改變；`isAdmin()` 局內看 `stats.adm`、局外看欄位。暱稱沒有任何權限。帶 `adm` 的局永遠不計入封神榜。
- 暱稱只有一個（`profile().name`）：改名一律走 `setName`，由 `net/names.ts` 同步各榜；新的排行榜讀取後要套 `withNames`。
- 每日計杯場次 `ELO.perDay`：寫入時以 `stats/pvp/<pid>/day` 為準，房間裡的 `cap` 只供顯示與試算。
- 公告 `net/notice.ts`（`stats/notice`）、看過的懸賞與公告記在 `ui/store.ts`；兩者都不可標紅。
- 不在局內的觀看：`ui/menuShot.ts` 把開著的選單拆成資料，`develop` 只重建白名單的標籤與屬性，不可改用 innerHTML。只有帶 `m: 1` 的請求（在線玩家清單）會收到。
- 多人模式的繪圖簡化由 `renderer.ts` 統一切換（`lod.plain`、`map.plain`）；`LOD` 的門檻單位是每幀毫秒，不是 FPS。
- 愛上雷神（`legendAI2.ts` 的 `thorAct`）：`gate === 1` 為滯空，判斷用 `aloft()`；落地預警的 `blast` 會震開沒被命中的人。
- 閃現存量上限用 `blinkMax(w)`；AI 模式的難度用 `store.play`，榮譽榜門檻是 `honored(w)`；借來的裝備（`temp`）不可出現在任何紀錄或 DPS 顯示。
- `style.css` 是全域的：新增類別名稱前先搜尋是否已被使用。對戰開局一律經 `openPvp`，模式名稱用 `modeName`。
