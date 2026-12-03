# 2026-11-23 rsync 事故复盘 + 部署流程改造

## 1. 事故经过

在修悬停 bug 后部署时，我执行了：

```bash
rsync -az --delete --exclude node_modules --exclude .next --exclude .data --exclude .git \
  ./ root@<prod-server-ip>:/www/wwwroot/onefootball/
```

但这行命令的**工作目录不是项目根，而是它的上一层**（`…/deepseek`）。于是：

- 源目录变成了「工作区根」，同步的是 `fotmob-clone/` 子目录 + 其他无关文件；
- `--delete` 把服务器 `/www/wwwroot/onefootball/` 下**不在源里的文件**全部删掉——包括 `app/`、`components/`、`lib/`、`scripts/`、`public/`、`package.json` 等全部源码；
- 因为排除了 `.data`、`.next`、`node_modules`，这三块（数据库、构建产物、依赖）没有被删。

**影响时间**：约 10 分钟（发现 → 恢复）。**站点未中断**：pm2 里跑着的 Next 进程用的是内存里的旧代码与 `.next` 构建，恢复前首页/联赛/比赛页一直返回 200。

## 2. 恢复过程

1. 事故发生时 `fotmob-clone/` 子目录刚被 rsync 完整拷到服务器（即我们的仓库快照）；
2. `rsync -a --exclude .git fotmob-clone/ ./` 把源码拷回原位（不带 `--delete`，不会二次误删）；
3. 校验 `package.json`、`app/`、`scripts/deploy-server.sh` 存在 → 用 `deploy-server.sh` 重新构建（`BUILD_ID=Kk4aAFy7pRb_m3qxQoy62`）→ pm2 重启 → 冒烟 4 条 200；
4. 删除被误留下的 `fotmob-clone/` 嵌套副本（已确认 `_backups` + 裸仓库 + 本次校验都在）。

## 3. 恢复后的完整性验证（证据）

| 检查项 | 命令 | 结果 |
|---|---|---|
| 本地工作区 | `git status --porcelain` | 空（干净） |
| 服务器文件 = Git HEAD | 对 `git ls-files`（排除 docs）260 个文件逐一 `sha1sum` 比对 | **260/260 一致，0 差异** |
| 服务器当前 commit | `git --git-dir=/www/repos/onefootball.git rev-parse --short HEAD` | `1001fca` = 本地 HEAD |
| 数据库完整性 | `PRAGMA integrity_check` | `ok` |
| 数据行数 | players / matches / match_events / league_leaders / player_career | 71,805 / 63,780 / 440,483 / 716 / 2,546 |
| 图片缓存 | `.data/img` | 3,940 个文件 |
| 邮件配置 | `.data/mail.json` | `chain=["smtp","smtp2","aliyun-dm"]`，SMTP 与阿里云凭据都在 |
| 环境变量 | 服务器 `ls .env*` | 只有 `.env.example`——本项目运行时配置在 `ecosystem.config.cjs`（pm2 env）与 `.data/mail.json`，**没有 `.env` 文件可丢** |
| 用户上传目录 | `public/` | 无 `uploads/`（站内图片全部走 `.data/img` 磁盘缓存，未受影响） |
| 站点 | `/`、`/leagues/47/overview`、`/match/5795517/summary` | 200 / 200 / 200 |

**独立备份（本次新建）：**

- 服务器本地：`/www/wwwroot/onefootball/_backups/20261123-1726/`（源码 tar.gz + `onefootball.db` + `mail.json` + nginx vhost + crontab + MANIFEST，260M）
- 独立目录：`/root/onefootball-backups/20261123-1726.tar.gz`（与 `_backups` 分开存放，避免同目录误删）
- 定时：`30 3 * * *` 每天跑 `scripts/backup-server.sh 7`（保留 7 份，双份保存）

## 4. 部署流程改造（已上线并实测）

### 4.1 主路径：git push 部署

```
本地 bash scripts/deploy.sh
  ├─ 1. 环境检查：必须在项目根（有 package.json/app/lib），工作区必须干净（--allow-dirty 可绕过）
  ├─ 2. 确保 remote deploy 存在：ssh://root@…/www/repos/onefootball.git
  ├─ 3. --dry-run 预演：只打印将 push 的 commit
  ├─ 4. git push → 服务器裸仓库 post-receive hook：
  │       git --git-dir=/www/repos/onefootball.git --work-tree=/www/wwwroot/onefootball checkout -f
  │       （只覆盖 git 跟踪的文件，不删除 .data / .next / node_modules / _backups）
  └─ 5. ssh 执行 scripts/deploy-server.sh（清缓存 → 构建 → pm2 → 冒烟 → nginx -t）
```

关键点：**源是 Git 提交，不是某个本地目录**，从根上消灭「工作目录写错」这一类事故；推送内容里根本不含 `node_modules`、`.next`、`.data`，也就不可能误删它们。

### 4.2 deploy-server.sh 新增护栏

- **目录完整性预检**：`app/ components/ lib/ public/ package.json next.config.ts` 缺任一 → 拒绝构建，并打印恢复命令。
- **BUILD_ID 前后对比**：构建前后各读一次，没变化时给出警告；`/tmp/build.log` 为空直接报错（防止「构建没执行但退出码 0」）。
- 原有：清 nginx 页面微缓存 → `npm install`（package.json 变过才装）→ 构建 → pm2 → 4 条冒烟 → `nginx -t`。

### 4.3 rsync 仅作应急，且必须先预览

```bash
# 1) 绝对路径 + -n 预览
rsync -azn --itemize-changes --delete \
  --exclude node_modules --exclude .next --exclude .data --exclude .git \
  -e "ssh -i <key>" /绝对路径/项目根/ root@<prod-server-ip>:/www/wwwroot/onefootball/
# 2) 确认预览里没有意外删除后，去掉 -n 再执行
```

脚本 `scripts/deploy.sh` 与 `scripts/deploy-server.sh` 的头部注释都写了这条规则和本次事故教训。

## 5. 实测记录（2026-11-23 17:30）

- `bash scripts/deploy.sh --dry-run` → 只打印 `HEAD (dff8f92) -> deploy/main`，不 push。
- `bash scripts/deploy.sh` → push 成功 → hook 检出 → 服务器构建 `BUILD_ID=K93FaPZO5RUq4lyQNf-dT` → pm2 up 1s → 冒烟 4 条 200 → `nginx config ok` → `✅ 部署完成：1001fca`。
- 部署后：服务器 `rev-parse` = `1001fca`（与本地一致），260 个跟踪文件 sha1 全一致。
- 生产门禁 **38/38 exit=0（69.7s）**。
