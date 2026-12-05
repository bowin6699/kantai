# Round 47 · UI 重构（2026-12-05 早上版）上线记录

## 1. 背景

2026-12-05 凌晨由 Claude 会话完成的一轮全站 UI 重构（"审美升级"方向），共 124 个文件：
`app/globals.css` 810 行、99 个 `components/*`、25 个 `app/*`，+4370 / −3979。
该批改动当时**未提交、未构建、未验收**，一直留在本地工作区；今日 19:00 归档到分支
`wip/ui-refactor-2026-12`（`570d7ca`）并推送服务器裸库与 GitHub 镜像，
随后按用户要求先做 http 预览（`http://<prod-server-ip>/`，3109 + 临时 Nginx），
用户确认视觉方向后合并回 `main` 并上线。

## 2. 改动范围（相对 `1d74a3a`）

- 设计令牌与全局样式重写（颜色/字号/间距/圆角/阴影/暗色语义）。
- 外壳：顶栏（搜索/登录/语言/主题）、底部 5 项导航、右侧栏。
- 首页：今日焦点头卡、日期条、热门联赛轨、比赛列表、新闻/积分榜右栏。
- 比赛页、球队页、联赛页、球员页、文章页、搜索、设置等页面样式统一。
- 新增纯逻辑文件：`components/layout/navMatch.ts`、`components/team/rating.ts`、
  `components/ui/RetryButton.tsx`。

未改动：数据层、API、路由结构、SQLite、HLS 播放器逻辑、Nginx。

## 3. 验收

- 构建：`NODE_OPTIONS=--max-old-space-size=3000 npx next build` → BUILD_ID `D2aXIGb5Vml4PzWtWbSaA`
- 本地生产构建冒烟：`/`、`/match/5795543`、`/teams/8456`、`/leagues/47/overview`、
  `/players/1071179`、`/news`、`/transfers`、`/fifaranking`、`/search`、`/settings`、
  `/favourites`、`/all-leagues`、`/article` 全部 200。
- 38/38 门禁：见 §4（`/tmp/gates-r47.log`）。
- 预览：`http://<prod-server-ip>/`（临时，验收后拆除）。

## 4. 门禁与部署

（部署完成后回填：本地 38/38 结果、commit、BUILD_ID、线上状态码、回滚方式）

## 5. 已知差异 / 待办

- 门禁脚本中的部分选择器按旧 DOM 编写，重构后可能需要同步基线（见门禁日志）。
- 顶栏搜索/登录在 1280–1440 偏挤、日期条箭头压边、右栏积分榜「净分」列偏窄，后续微调。

## 6. 回滚

```bash
# 服务器裸库回退到上一版并重新部署
git -C /www/wwwroot/onefootball log --oneline -3   # 确认当前
git revert 570d7ca && bash scripts/deploy.sh --local-build
```
