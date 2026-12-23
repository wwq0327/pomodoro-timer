# pomodoro-timer

## 目标
番茄时钟：可自定义时长的在线番茄工作法计时器，三种风格随意切换

## 技术栈
- Astro + TypeScript（strict）
- 原生 CSS
- pnpm

## 启动方式
- 开发：`pnpm dev`（默认 http://localhost:4321）
- 验证：`pnpm check && pnpm typecheck && pnpm build`
- 子路径构建：`BASE_PATH=/pomodoro-timer pnpm build`
- 发布：推送到 GitHub `main` 后由 GitHub Actions 自动部署到 https://wanqing.wang/pomodoro-timer/

## 约定
- 所有站内链接和静态资源必须经过 `src/lib/url.ts` 的 `withBase()`
- 只做好这一个核心功能，保持轻快、打开即用
