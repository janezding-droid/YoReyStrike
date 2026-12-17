import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 輸出單一 index.html（JS/CSS 內嵌），因此 docs/index.html 直接雙擊即可遊玩，不需伺服器。
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  // 輸出到 docs/：GitHub Pages 的「main 分支 /docs」可直接發布
  build: { target: 'es2022', outDir: 'docs' },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
