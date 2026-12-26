import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 輸出單一 index.html（JS/CSS 內嵌），因此 docs/index.html 直接雙擊即可遊玩，不需伺服器。
// 版本號取自 public/version.json 最後一筆（npm run release 會登記新的一筆）
const list = (JSON.parse(readFileSync(new URL('./public/version.json', import.meta.url), 'utf8')) as { list: { b: string; t: number }[] }).list;
const stamp = list.at(-1)?.b ?? 'dev';
export default defineConfig({
  define: { __BUILD__: JSON.stringify(stamp), __RELEASES__: JSON.stringify(list) },
  base: './',
  plugins: [viteSingleFile()],
  // 輸出到 docs/：GitHub Pages 的「main 分支 /docs」可直接發布
  build: { target: 'es2022', outDir: 'docs' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
});
