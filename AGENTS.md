# AGENTS.md — Yinuo Study（一诺单词岛）协作与录词工作流

## 项目说明
- 主仓库路径：`/Users/eric/Projects/yinuo_study`（常驻服务也运行在此路径）
- 架构：单 Node.js 进程（Vite React PWA + Hono API），默认监听 `0.0.0.0:3820`，数据存储在 `.data/families/<familyCode>.json`（或配置 `DATABASE_URL` 时存 PostgreSQL）。
- 服务运行时，`FileSyncStore` 每次 `pull` 都会重新读盘，因此通过 CLI 导入新单词后**无需重启服务**，iPad / iPhone 切回前台或点云端同步图标即可 1 秒自动拉取。

---

## 核心日常工作流：拍照给 AI 直接录词

当用户发来课本单词表、补习班作业单或绘本生词照片，要求录入单词时，严格按以下 4 步执行：

### 第 1 步：先查现有目录树（避免建出重名/风格不一致的文件夹）
在主仓库路径运行：
```bash
pnpm run import-words -- --list-folders
```
- 如果用户未显式说明放哪个目录，结合现有目录树和图片中的单元标题（如 `Unit 3` / `Module 2` / `第4周`）确定规范的 `folderPath`（例如：`校内课本/二年级上/Unit 3`、`课外补习班/春季班/Week 4`、`日常积累/绘本生词`）。
- 若尚未建立家庭同步空间，先提醒用户在 App「家长工作台 → 设置与同步」里绑定一个家庭口令，或征得同意后用 `pnpm run import-words -- --init-family <口令> --passcode <密码>` 初始化。

### 第 2 步：精准识别图片 + 小学 1–3 年级儿童化加工
逐词提取并补全以下字段（JSON 格式）：
- `text`：准确英文拼写（忽略课本序号、星号 `*`、页码）
- `meaning`：**优先保留课本/作业原中文释义**，若图上没写再补简洁易懂的小学中文意思
- `phoneticUS` / `phoneticUK`：美式与英式国际音标（`/` 包裹，如 `/ˈæp.əl/`）
- `pos`：词性（`n.` / `v.` / `adj.` 等）
- `exampleEn` / `exampleZh`：**专为小学 1–3 年级编写的简短生活化例句（5–9 个词）及自然中文翻译**
- `emoji`：贴合词义的单个 Emoji 视觉锚点（如 `🐘`、`✏️`、`🌈`）
- `tags`：合理标签（如 `["课本必背", "听写重点"]` 或专题标签 `["动物"]`）
- `notes`：如遇到易错拼写或自然拼读规律，附一句简短提示（选填，如 `ph 发 /f/ 音`）

### 第 3 步：执行导入
- 如果用户明确说「直接录入 / 直接导进去」，直接运行导入命令；
- 如果图片有模糊/遮挡字迹或用户未要求直接入库，可先列出简洁核对表，或先 `--dry-run` 确认后再正式写入。

导入命令（通过 stdin 传入 JSON，工具会自动建好缺失的多级目录、同目录同名词智能更新不重复、且**绝对保留女儿已有的 FSRS 记忆曲线进度**）：
```bash
pnpm run import-words <<'EOF'
{
  "folderPath": "校内课本/二年级上/Unit 3",
  "defaultTags": ["二年级上", "课本必背"],
  "words": [
    {
      "text": "elephant",
      "meaning": "大象",
      "phoneticUS": "/ˈel.ə.fənt/",
      "phoneticUK": "/ˈel.ɪ.fənt/",
      "pos": "n.",
      "exampleEn": "The elephant has a long nose.",
      "exampleZh": "大象有长长的鼻子。",
      "emoji": "🐘",
      "tags": ["动物"],
      "notes": "ph 发 /f/ 音"
    }
  ]
}
EOF
```

### 第 4 步：汇报结果
- 用简洁表格列出本次导入的目标目录路径、新增/更新数量和完整单词列表（含音标、释义、例句）。
- 提醒用户：女儿 iPad 切回「一诺单词岛」页面（或点右上角云朵图标）即可自动同步看到新单词。
