# Round 34 · 紧急止血与防爆盘加固（磁盘 100% 满 → 全站响应截断）

- 故障时间：2026-11-28 05:52 起（ENOSPC），全天持续
- 代码/脚本提交：`48390c8`
- 生产状态：`df` 100% → **43%（22G 可用）**；生产门禁 **38/38（77.8s）**

## 一、故障现象与根因

现象（真实用户 + `curl` 实测）：
- `https://kantai.bwin369.fun/` HTTP/2 200 但只回 ~138KB 即断开（`INTERNAL_ERROR`）；
- `/news`、`/all-leagues`、`/favourites`、`/faq` 等：200 响应头后 **0 字节**。

证据链：
1. `df -h` → `/dev/vda3 40G 39G 0 100% /`（inode 43%，是容量满）。
2. Nginx error.log：
   `[crit] pwritev() "/www/server/nginx/proxy_cache_dir/of_html/…" failed (28: No space left on device) while reading upstream … request: "GET /match/6139570/table"`。
3. Next pm2 error.log：`Failed to update prerender cache for /match/5113063/lineups Error: ENOSPC`。
4. `.next` 膨胀到 **22G**：
   - `.next/server/route-cache/APP_PAGE` = **14G / 605,888 文件**（ISR 动态页路由缓存）
   - `.next/cache/fetch-cache` = **7.4G / 63,969 文件**
   - 增长：11/27 3.0G（140,492 文件）→ 11/28 9.0G（465,379 文件）
5. 触发源（access log 当日 70,238 请求）：
   - `74.7.227.28` **GPTBot/1.4**：35,432 次
   - `216.73.216.171` **ClaudeBot/1.0**：33,908 次
   - 其中 `/match/*` 49,756、`/players/*` 9,423、`/teams/*` 4,378、`/stadium|coach|referee` 5,137
   - 每个 ISR 再生成都往 `route-cache` 追加文件（avg 20.7KB），`revalidate=30` 反复生成 → 一天涨 ~10G。
6. 次要占用：项目 `_backups` 2.1G（7 份）+ `/root/onefootball-backups` 1.5G（6 份）、access.log 120M。

## 二、阶段 0 · 止血（已执行）

| 动作 | 结果 |
|---|---|
| `rm -rf .next/server/route-cache .next/cache/fetch-cache`（先 `pm2 stop` 避免写入竞争，清完再 start） | `.next` 22G → **60M** |
| 清空 `proxy_cache_dir/of_html/*` | 17M → 0 |
| 备份只留最新 2 份（项目 + /root） | 3.6G → **1.58G** |
| `truncate -s 0 /www/wwwlogs/onefootball.access.log` | 120M → 0 |
| `pm2 restart onefootball` + `nginx -t` + `/etc/init.d/nginx reload` | 服务恢复 |

磁盘：**100% → 43%（22G 可用，16G 已用）**。

> 操作细节：第一次 `rm -rf` 因 Next 进程正在写缓存报 `Directory not empty`；
> 改为「先 `pm2 stop onefootball` → 删除 → 再 `pm2 start`」后清理干净。

## 三、阶段 1 · 永久防爆盘（已执行）

### 1. `public/robots.txt`（提交 `48390c8`）
对 `User-agent: *` 及全部 AI 爬虫分组新增：
```
Disallow: /match/   /players/   /teams/   /stadium/   /coach/   /referee/
```
保留首页/新闻/联赛/转会等公开入口与 sitemap（`Allow: /` 仍在，长匹配规则使深层页对爬虫关闭）。

### 2. Nginx 爬虫硬拦截 + 限速（服务器侧，快照见 `kantai-vhost-botguard.txt`）
在 `kantai.bwin369.fun.conf` 头部（http 作用域）新增：
```nginx
map $http_user_agent $of_bot { default 0; ~*(GPTBot|ClaudeBot|Claude-Web|anthropic-ai|CCBot|Bytespider|Amazonbot|AhrefsBot|SemrushBot|PetalBot|MJ12bot|DotBot) 1; }
map "$of_bot:$uri" $of_bot_deep { default 0; ~^1:/(match|players|teams|stadium|coach|referee)(/|$) 1; }
map $http_user_agent $of_bot_key { default ""; ~*(同上 UA 列表) $binary_remote_addr; }
limit_req_zone $of_bot_key zone=of_bot:10m rate=1r/s;
```
`location /`：`if ($of_bot_deep) { return 403; }` + `limit_req zone=of_bot burst=5 nodelay;`
`location = /`、`location ^~ /api/`：仅加 bot 限速。
- 正常浏览器与 Googlebot 首页：`$of_bot_key` 为空 → 不计入 bot 限速，行为不变；
- 旧配置备份：`/root/nginx-backup/20261128-botguard/`。

### 3. 自动缓存配额清理 Cron（`scripts/prune-next-cache.sh`，提交 `48390c8`）
- route-cache：删除 **> 6 小时** 文件；
- fetch-cache：删除 **> 48 小时** 文件；
- `.next` 总量 **> 2GB** 时按最旧文件清理到 **< 1.5GB**（只碰两个运行时缓存目录，不碰 chunks/static/server/app）；
- 备份目录只留最新 2 份；
- crontab：`40 4 * * * bash /www/wwwroot/onefootball/scripts/prune-next-cache.sh >> .data/cache-prune.log`
- 备份 cron 保留份数：`backup-server.sh 7` → `2`（脚本默认值也改为 2）。

### 4. 访问日志 logrotate
`/etc/logrotate.d/onefootball-access`：`size 100M / rotate 5 / compress / copytruncate`。
（`logrotate -d` 语法检查通过。）

## 四、验收结果

| 项 | 结果 |
|---|---|
| 磁盘 | `/dev/vda3 40G 16G 22G 43%`（可用 22G，`/` 不再 ENOSPC） |
| `.next` | 22G → **60–70M** |
| 备份 | 项目 889M / root 691M，各 2 份 |
| 首页（正常 UA） | 200，695,613B 完整 |
| `/match/6106259` | 200，191,954B |
| `/news` / `/transfers` / `/all-leagues` / `/lineup-builder` / `/favourites` / `/faq` | 200 完整（31KB / 30KB / 29KB / 57KB / 29KB / 52KB） |
| GPTBot 访问 `/match/6106259` | **403** ✅ |
| ClaudeBot 访问 `/players/737066` | **403** ✅ |
| GPTBot 访问 `/`、`/news` | 200（公开页仍开放） |
| GPTBot 连打 `/news` ×10 | `200×6 → 429×4`（1r/s + burst 5 生效） |
| 正常浏览器连打 `/leagues/47/overview` ×10 | `200 ×10`（未受 bot 限速影响） |
| 清理后新 ENOSPC 日志 | **0 条** |
| 此前 122 次 `TypeError … reading 'map'` | 重启后 **0 次**（确认是 ENOSPC 次生错误） |
| 之前报错页面 `/match/6139570/table`、`/match/5113063/lineups` | 200，59KB / 106KB |
| 生产门禁 | **38/38（77.8s）** |

## 五、剩余建议（观察项）

1. 若爬虫换 UA 继续抓深层页，需要按 IP/ASN 限速（Cloudflare 或 nginx `geo` 黑名单）——当前 `of_ip` 30r/s 对低速爬虫不触发。
2. `route-cache` 是 Next 16 按"每次再生成"追加文件的行为，清理 cron 只能兜底；若未来流量上来，建议把 `/match` 页 `revalidate` 从 30s 调到 60–120s（LIVE 分钟由 Round 28 客户端同步负责），可再降一个量级。
3. 40G 盘对"全量数据 + 图片 + ISR 缓存"偏紧，建议升 80–100G 或把 `.data/img` 迁 OSS；并给磁盘加 85% 告警。
4. 服务器侧配置（nginx/robots/cron/logrotate）为直接改动，已快照进 `docs/round-34/`；代码侧改动已入库 `48390c8`。
