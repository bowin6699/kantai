# 部署记录（阿里云）

## 机器

| 项 | 值 |
|---|---|
| 公网 IP | <prod-server-ip> |
| 系统 | Alibaba Cloud Linux 3 (OpenAnolis) |
| 规格 | 2 vCPU / 1.8 GB RAM / 40 GB 盘（可用约 24 GB）/ 1 GB swap |
| 登录 | `ssh -i mac.pem root@<prod-server-ip>` |

机器上原有的东西（不要动）：宝塔面板（8888）、filebrowser（127.0.0.1:8080）、
pm2 里的 `sport-source`、Docker。

## Node

系统自带的是 v20，**不够用**：本项目用 `node:sqlite`，需要 ≥ 22.5。单独装了 24：

```
/usr/local/node24/bin/node   # v24.22.3
/usr/local/node24/bin/npm    # 11.19.1
```

没有覆盖系统 node，避免影响机器上的老项目。所有本项目命令都用 `/usr/local/node24/bin` 前缀。

## 应用

| 项 | 值 |
|---|---|
| 目录 | `/www/wwwroot/onefootball` |
| 构建 | `npm ci && npm run build`（用 node24；构建时 `NODE_OPTIONS=--max-old-space-size=1400`） |
| 进程 | pm2：`onefootball`，`next start -p 3100 -H 127.0.0.1` |
| 数据 | `/www/wwwroot/onefootball/.data/`（SQLite + 图片缓存，从本地整目录拷过来） |
| 对外 | nginx 反代到 127.0.0.1:3100 |

## 数据（2026-11-12 首次同步）

回填结果：**3 900 场 / 62 921 事件**（五大联赛 × 2026/2027、2025/2026、2024/2025），
下载 1 012 MB 原始 JSON，耗时 46.5 分钟。同步到服务器的 `.data/`：

- `onefootball.db` 6.4 MB：4 004 场、64 587 事件、97 队、2 824 人（其中中文名 1 834）。
- `img/` 约 330 张已缓存图片，2 MB；其余按需在首次访问时落库。
- 整目录 9.2 MB，同步方式是停 pm2 → `rsync -az .data/` → 启动。

## 域名

- 已备案根域名 `bwin369.fun` → <prod-server-ip>（公网 DNS 已验证）。
- 站点子域名 **`onefootball.bwin369.fun`**：A 记录已通过阿里云 CLI
  （`aliyun alidns AddDomainRecord`，机器上有 AK 配置）指向 `<prod-server-ip>`。
- 证书：Let's Encrypt（certbot，webroot `/www/wwwroot/onefootball-acme`），
  证书在 `/etc/letsencrypt/live/onefootball.bwin369.fun/`，到期 2027-02-10，自动续期。
- 正式地址：**https://onefootball.bwin369.fun**（80 → 443 跳转）。

## nginx

配置：`/www/server/panel/vhost/nginx/onefootball.bwin369.fun.conf`

- 80 端口，`server_name onefootball.bwin369.fun`；
- `proxy_pass http://127.0.0.1:3100`，转发 Host / X-Forwarded-For / Upgrade；
- `/_next/static/` 长缓存；
- 日志 `/www/wwwlogs/onefootball.{access,error}.log`。

改完执行 `/www/server/nginx/sbin/nginx -t && /www/server/nginx/sbin/nginx -s reload`。

## 更新流程

```bash
# 本地
rsync -az --delete --exclude node_modules --exclude .next --exclude .git \
  --exclude .data ./ root@<prod-server-ip>:/www/wwwroot/onefootball/ \
  -e 'ssh -i "/Users/<user>/Desktop/生产力/mac.pem"'

# 服务器
ssh -i mac.pem root@<prod-server-ip>
cd /www/wwwroot/onefootball
PATH=/usr/local/node24/bin:$PATH npm ci --no-audit --no-fund
PATH=/usr/local/node24/bin:$PATH NODE_OPTIONS=--max-old-space-size=1400 npm run build
pm2 restart onefootball
```

只改 `.data/` 时不需要重新构建，重启进程让它重开库即可（SQLite 是文件，WAL 模式）。

## 已知限制

- 这是给外部访问的公开站：fotmob 的上游限流会直接影响首次访问速度（冷请求 p95 4–6 s），
  命中 Next 缓存后是几十毫秒。服务器 IP 被限流的概率比本机高，需要观察。
- 公开上线意味着别人也能通过这台服务器请求 fotmob，限流/ToS 风险由站点承担；
  建议先小范围试用，不要主动提交搜索引擎收录。
- 单机 pm2 单进程；后续要扩再上 `next start` 多实例 + nginx upstream。
## nginx 缓存（重要，2026-11-12 踩坑）

宝塔的 `/www/server/nginx/conf/proxy.conf` 全局开了 `proxy_cache cache_one`（5 GB、1 天）。本站 vhost 没有覆盖，于是 nginx 会缓存旧的 HTML 和旧的 `_next/static` chunk，重新 build + pm2 restart 之后浏览器拿到的仍是上一版页面与 JS——表现为「新闻仍然跳 fotmob」「版面还是旧的 1180px」。

已在 `onefootball.bwin369.fun.conf` 的 `location /` 与 `location /_next/static/` 加 `proxy_cache off;`，并清空 `/www/server/nginx/proxy_cache_dir/` 后 reload。以后每次部署如换过 vhost，需确认这两处仍在。
