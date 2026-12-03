# Round 33 · 生产域名切换：onefootball.bwin369.fun → kantai.bwin369.fun

- 代码：`90846f6`（域名替换）+ `869bcf5`（robots.txt）；生产 `BUILD_ID=OMQiN83Q-y_Opvt0dAYRn`
- 门禁：本地 38/38（78.4s）、生产 38/38（**67.1s**，新域名）

## 一、前置核验（先确认后操作）

| 检查 | 结果 |
|---|---|
| `dig +short kantai.bwin369.fun @1.1.1.1` | `<prod-server-ip>` ✅ |
| 服务器 `getent hosts kantai.bwin369.fun` | `<prod-server-ip>` ✅ |
| `onefootball.bwin369.fun` A 记录 | 已删除（本地/服务器均无解析）✅ |

## 二、服务器 Nginx 与 HTTPS

### 1. 备份
`/root/nginx-backup/20261127-kantai/`：旧 vhost `onefootball.bwin369.fun.conf`、`crontab.txt`、旧证书续期配置 `onefootball.bwin369.fun.conf`、通配证书续期配置 `bwin369.fun.conf`。

### 2. 新站点 `kantai.bwin369.fun`
由旧配置**逐字继承**（仅替换域名/证书路径/日志名），保留全部既有能力：

| 配置 | 状态 |
|---|---|
| 反代上游 | `http://127.0.0.1:3100`（pm2 `onefootball`）✅ |
| `location = /` | `proxy_cache off` + `Cache-Control: no-store` + `X-Page-Cache: BYPASS`（Round 28 LIVE 旁路）✅ |
| `location /` | `of_html` 微缓存 15s + `proxy_cache_lock` + `use_stale` ✅ |
| `/api/` | `proxy_cache off`（响应自带策略）✅ |
| `/_next/static/` | `immutable` 1 年 ✅ |
| robots | `no-store` + `X-Robots-State: open` ✅ |
| gzip / http2 / 超时 | 原样保留（`proxy_read_timeout 120s`）✅ |
| 限流 | `of_ip` 30r/s burst 60，本机不限 ✅ |

### 3. HTTPS 证书
- 先用临时 HTTP 块打通 ACME（`/.well-known/acme-challenge/` → `/www/wwwroot/onefootball-acme`），
  再 `certbot certonly --webroot -w /www/wwwroot/onefootball-acme -d kantai.bwin369.fun`。
- 证书：`CN=kantai.bwin369.fun`，签发者 Let's Encrypt `YR1`，有效期 **2026-11-27 → 2027-02-25**（89 天）。
- 续期：`authenticator = webroot`、`webroot_map` 正确；`certbot renew --dry-run` 对 kantai **模拟续期成功** ✅。
- HTTP 80 → HTTPS 443 `301` ✅。

### 4. 旧域名彻底下线
| 项 | 结果 |
|---|---|
| `/www/server/panel/vhost/nginx/onefootball.bwin369.fun.conf` | 已从启用目录移除（备份在 `/root/nginx-backup/20261127-kantai/`） |
| 启用目录现存 vhost | `kantai.bwin369.fun.conf`、`ds.bwin369.fun.conf` 等，无 `onefootball` ✅ |
| `certbot delete --cert-name onefootball.bwin369.fun` | 已删除（`/etc/letsencrypt/live/` 与 `renewal/` 均无该 lineage）✅ |
| `nginx -t` + 重载 | BT 二进制 `/www/server/nginx/sbin/nginx -t` 通过，`/etc/init.d/nginx reload` 成功 ✅ |
| 旧域名直连（`--resolve` 到服务器） | 不再落到本站（302 到其它默认站点），应用完全下线 ✅ |

## 三、代码 / 环境变量 / 脚本迁移

全仓 `onefootball.bwin369.fun` 站点 URL 已清零（`grep` 源码 0 命中，`.next` 构建产物重新生成）：

| 文件 | 变更 |
|---|---|
| `lib/brand.ts` | `BRAND.url` → `https://kantai.bwin369.fun`（metadataBase / OG / manifest 由此派生） |
| `app/sitemap.ts` | `BASE` → 新域名（33 条 URL 全为新域名） |
| `public/robots.txt` | `Sitemap:` 与站点注释 → 新域名 |
| `lib/sources/hoofootStream.ts` | Worker 版本探测 `PROBE_ORIGIN`/`PROBE_REFERER` → 新域名（Worker 白名单只放行新域名，旧域名会 403） |
| `scripts/*` | `crawl-name-dict`、`probe-hoofoot`、`probe-hl-stream`、`check-translation-quality`、`loadtest`、`backup-server` 的默认目标域名同步更新 |

**未改动（按要求保留）**：`NEXT_PUBLIC_HL_PROXY_BASE=https://hl.bwin369.fun`（`.env.local`，600）、`/settings` 中 Onefootball GmbH 第三方免责声明、页面布局骨架、队徽原色、SQLite 表结构、HLS 播放、跨零点 LIVE 同步、ShotMap、完赛秒开缓存。

## 四、新域名全量验收

| 检查 | 结果 |
|---|---|
| `https://kantai.bwin369.fun/` | HTTP/2 **200**，`cache-control: no-store`、`x-page-cache: BYPASS` |
| 证书 | `CN=kantai.bwin369.fun`，Let's Encrypt，2027-02-25 到期 ✅ |
| HTTP→HTTPS | 301 ✅ |
| 首页 SSR | 导航深红毛体图标 `brand-icon-v3.webp`、头卡 `fm-hero-card`+「今日焦点」、赛程行均在 ✅ |
| 内容页 | `/leagues/47/overview` 200/0.44s、`/match/6106259` 200/0.95s、`/players/737066` 200/0.65s、`/transfers` 200/0.18s |
| sitemap / robots | 33 条新域名 URL；`Sitemap: https://kantai.bwin369.fun/sitemap.xml`；旧域名 0 处 |
| 页面内旧域名残留 | 0 |
| 视频代理 CORS | `Origin: https://kantai.bwin369.fun` → `hl.bwin369.fun/videos/<id>/master.m3u8` 返回 **200** + `access-control-allow-origin: https://kantai.bwin369.fun` ✅ |
| 集锦站内播放（Chrome） | 点击后 `data-hl-state=playing`、`readyState=4`、`duration=536.55s`、`videoWidth=1920`、`levels=4`、console error 0 ✅ |
| 门禁 | 本地 38/38（78.4s）、生产 38/38（67.1s）✅ |

## 五、遗留风险（非本次迁移引入，需后续处理）

`certbot renew --dry-run` 的另一个 lineage **`bwin369.fun`（通配 `*.bwin369.fun`）模拟续期失败**：

- 其续期用 `authenticator = manual` + `/etc/letsencrypt/scripts/auth-hook.sh`，脚本调用 `aliyun alidns AddDomainRecord` 添加 `_acme-challenge.bwin369.fun` TXT；
- dry-run 日志显示 TXT 记录**添加成功**（返回 RecordId），但 dns-01 校验最终失败 → 疑似 `bwin369.fun` 权威 DNS 已迁到 Cloudflare，而 hook 仍在阿里云 Alidns 上写记录（或传播时间不足，hook 仅 `sleep 10`）。
- 该通配证书当前有效期至 **2027-01-14**（48 天），`ds.bwin369.fun` 正在使用它；kantai 已使用独立 webroot 证书，不受影响。
- 建议：确认 `bwin369.fun` 权威 DNS 所在平台；若在 Cloudflare，把 auth/cleanup hook 改为 Cloudflare API，或为 `ds.bwin369.fun` 单独签发 webroot 证书。

## 六、截图

`docs/round-33/fix/`：`prod-domain-1440-light.png`、`prod-domain-1440-dark.png`、`prod-domain-390-light.png`（新域名生产实拍）。
