import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 輸出單一 index.html（JS/CSS 內嵌），因此 docs/index.html 直接雙擊即可遊玩，不需伺服器。
// 版本號（台北時間建置時刻），顯示在標題畫面與觸控診斷，方便確認不是舊快取
const stamp = new Date(Date.now() + 8 * 3600e3).toISOString().slice(2, 16).replace(/[-:]/g, '').replace('T', '-');
export default defineConfig({
  define: { __BUILD__: JSON.stringify(stamp) },
  base: './',
  plugins: [viteSingleFile()],
  // 輸出到 docs/：GitHub Pages 的「main 分支 /docs」可直接發布
  build: { target: 'es2022', outDir: 'docs' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
