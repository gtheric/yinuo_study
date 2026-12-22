# 一诺单词岛 · Yinuo Study

专为小学低年级（1–3 年级）孩子打造的跨端背单词 PWA 应用，采用 **单 Node.js 进程全栈架构**（Vite React PWA + Hono API）与 **本地优先（IndexedDB）+ 轻量 PostgreSQL 云同步**。

详细产品与技术规划见 [docs/PLAN.md](docs/PLAN.md)，日常拍照让 AI 直接录词流程见 [docs/IMPORT_WORKFLOW.md](docs/IMPORT_WORKFLOW.md) 与 [AGENTS.md](AGENTS.md)。

## 核心功能

- **多方式录词（家长工作台）**：
  - 单个录入：输入英文自动补全美/英双音标、中文释义、儿童例句与 Emoji 图标；
  - 批量粘贴 & CSV 导入导出：兼容编号、音标、中英混排自动解析去重；
  - 课本拍照 OCR：接入通用 OpenAI 兼容多模态视觉接口（支持通义千问 VL / 豆包视觉 / Gemini / OpenAI），拍照或 `Cmd+V` 粘贴截图识别。
- **双音标与多层离线发音**：美式 / 英式国际音标一键切换，支持正常（1.0x）与慢速跟读（0.75x 🐢），IndexedDB + 服务端磁盘双层音频缓存，离线自动降级 Web Speech。
- **科学记忆曲线（儿童友好版 FSRS）**：基于 `ts-fsrs`（FSRS-5）调度，3 档童趣反馈 + 当轮错词重现 + 每日新词/复习上限防积压 + 5 阶成长徽章（🌱→🌿→🌷→🌻→⭐）。
- **动态错题本（错题小怪兽）**：答错自动沉淀并记录错因，连续答对达标后自动消灭并归档勋章墙，支持手动加星。
- **小学低龄趣味练习**：智能混合、听音选义、看词选义、趣味闪卡、字母积木拼词（Letter Tiles）。

## 本地开发

```bash
cp .env.example .env
pnpm install
pnpm dev
```

- 前端开发地址：`http://localhost:5173`（自动代理 `/api` 到 `127.0.0.1:3820`）
- 未配置 `DATABASE_URL` 时默认使用本地文件存储（`.data/`），零外部数据库依赖即可开箱体验。

## 测试与构建

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm start
```

生产构建后，`pnpm start` 以**单一 Node.js 进程**同时提供 PWA 静态资源与 `/api/*` 接口（默认监听 `127.0.0.1:3820`）。

## 阿里云 ECS 隔离部署说明（不影响「兆兆」项目）

1. **PostgreSQL 隔离**：在既有 PostgreSQL 中创建独立账号与独立库（见 [server/db/schema.sql](server/db/schema.sql) 头部注释），服务启动时会自动幂等建表，连接池限制 `max: 3`；不读写 Redis。
2. **进程隔离**：在 `.env` 配置 `DATABASE_URL`（及可选的 `OCR_API_BASE_URL` / `OCR_API_KEY` / `OCR_MODEL`），通过 `pm2 start deploy/ecosystem.config.cjs` 启动单进程（`yinuo-study`，端口 `3820`，内存上限 `256M`）。
3. **Nginx 隔离**：参考 [deploy/nginx.yinuo-study.conf.example](deploy/nginx.yinuo-study.conf.example) 独立新增 server 块，避免修改兆兆既有配置。
