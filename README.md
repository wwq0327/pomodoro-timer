# 番茄时钟

可自定义专注 / 小憩 / 长休息时长的在线番茄钟，同一套计时逻辑配三种设计风格：

- **纸本** `/editorial/` — 杂志版式：竖排宋体标题、超大衬线数字与朱红刻度
- **山气** `/still/` — 宣纸底色：柔光圆盘、柿红进度弧、竖排题句与红印
- **仪表** `/instrument/` — 暗色机壳：刻度表盘、荧光黄绿余量弧与参数格

- 线上地址：https://wanqing.wang/pomodoro-timer/
- 仓库：https://github.com/wwq0327/pomodoro-timer

## 本地开发

```bash
pnpm install
pnpm dev
```

## 验证与子路径构建

```bash
pnpm check && pnpm typecheck && BASE_PATH=/pomodoro-timer pnpm build
```

## 自动部署

推送到 `main` 分支后，`.github/workflows/deploy.yml` 会自动构建并部署到 GitHub Pages。

## 目录说明

- `src/pages/`：总览页与三个风格页面
- `src/styles/`：各风格独立样式
- `src/scripts/pomodoro.ts`：计时核心（时间戳驱动、阶段轮转、提示音、设置持久化）
- `src/scripts/mount.ts`：把页面上的 `data-*` 钩子接到计时核心
- `DESIGN.md`：设计说明