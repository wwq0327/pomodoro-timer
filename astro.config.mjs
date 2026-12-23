import { defineConfig } from 'astro/config';

// 本地默认挂在根路径；GitHub Pages 项目页用 BASE_PATH=/<repo> 构建。
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  trailingSlash: 'always',
});
