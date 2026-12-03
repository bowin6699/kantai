# 开发与发布流程（本地 → GitHub → 服务器）

> 2026-12-03 起确立。目标：**每一轮改动都先出现在 GitHub，再部署到服务器**，让写提示词/做 Review 的 AI 与人能在 GitHub 上直接看到每一轮的 diff。

## 三个仓库的角色

| 位置 | 角色 | 内容 |
| --- | --- | --- |
| 本地 `the-stand/` | 唯一开发仓库 | **完整 git 历史**（所有 round 的真实 commit） |
| GitHub `<user>/kantai` | 公开只读镜像 | 精简脱敏树；每次同步 = 一个提交，提交信息结尾带 `(synced from <本地短 sha>)` |
| 服务器裸库 `/www/repos/onefootball.git` + 检出 `/www/wwwroot/onefootball` | 生产部署 | **完整 git 历史**，与本地一一对应；hook 自动检出 |

GitHub 镜像与本地/服务器**不共享 commit hash**（因为做了脱敏+去图），对应关系看提交信息里的 `synced from`。GitHub 仓库**不是部署源**，部署仍走服务器裸库。

## 标准流程

```bash
cd "the-stand"

# 1) 开发 + 本地验证（按轮次要求跑 tsc / 单测 / build / 38 项门禁）
npx tsc --noEmit
NODE_OPTIONS=--max-old-space-size=3000 npx next build

# 2) 提交到本地完整历史
git add -A && git commit -m "feat(round-N): ..."

# 3) 一键发布：先同步 GitHub 镜像，再部署服务器
DEPLOY_KEY=<user-home>/.ssh/<ssh-key> bash scripts/release.sh --local-build
```

`release.sh` 的顺序是**固定**的：`github-sync.sh` → `deploy.sh`，不可颠倒。

### 只想更新 GitHub（例如只改了文档、不想部署）

```bash
bash scripts/github-sync.sh
```

### 各脚本职责

- `scripts/github-sync.sh`：导出当前 HEAD → 精简脱敏 → 写入镜像仓库 `../.gh-kantai/mirror` → push GitHub `main`。
  - 首次运行自动回填最近 `GH_SEED_COUNT`（默认 9）个提交作为可见历史；之后每个 HEAD 一个提交。
  - `--dry-run` 只导出+校验不推送；`--force` 用于首次覆盖或历史分叉。
  - 脱敏检查不通过会直接失败，不会把残留敏感串推上去。
- `scripts/release.sh`：`github-sync.sh` + `deploy.sh`，常规发布唯一入口。
- `scripts/deploy.sh`：仅保留应急/排障用途（可单独跑，但会跳过 GitHub 同步，不建议）。

## GitHub 镜像的精简脱敏规则

每次同步自动执行：

1. 删除 `logs/`（本机运行日志）。
2. 删除 `docs/` 下全部截图（`png/jpg/jpeg/webp/gif`，约 320MB；文档正文保留）。
3. 清空 `aha/TinyStorage`（本机 Electron 设备 ID）。
4. 文本脱敏：
   - `/Users/<user>` → `/Users/<user>`；`<user-home>` → `<user-home>`
   - 生产服务器 IP → `<prod-server-ip>`；主机名 `iZ2ze…` → `<prod-host>`
   - SSH 私钥名 `<ssh-key>` → `<ssh-key>`
   - `<user>` → `<user>`；个人邮箱 → `user@example.com` / `user2@example.com`
5. 推送前会再全量扫描一遍敏感串，残留即失败。

真实密钥（`.env.local`、`.data/`）从未进入 git，`.gitignore` 已覆盖。

## 常见问题

- **GitHub 上的 commit 和本地不一样？** 正常：镜像是脱敏后的独立历史，用 `(synced from <sha>)` 对照。
- **写提示词的 AI 该看哪个分支？** GitHub `main`，每次同步后就是最新上线代码。
- **服务器上要构建吗？** 不要。服务器只有 1.8GB 内存，构建一律本地完成，`deploy.sh --local-build` 只同步 `.next` 产物并重启 pm2。
