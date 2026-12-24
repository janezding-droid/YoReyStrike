/** 正式發布前執行：登記新版本號與時間到 public/version.json（build 會複製到 docs/，也會內嵌為目前版本）。 */
import { readFileSync, writeFileSync } from 'node:fs';
const F = new URL('../public/version.json', import.meta.url), d = JSON.parse(readFileSync(F, 'utf8')) as { list: { b: string; t: number }[] };
const t = Date.now(), b = new Date(t + 8 * 3600e3).toISOString().slice(2, 16).replace(/[-:]/g, '').replace('T', '-');
d.list.push({ b, t }); d.list = d.list.slice(-60); writeFileSync(F, JSON.stringify(d) + '\n'); console.log('版本', b);
