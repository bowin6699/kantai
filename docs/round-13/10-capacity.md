# 500 人在线容量加固（2026-11-20）

目标：用户 m11106 定的「先把 1~500 人撑住」，并且**不能因为人多就向上游狂刷**
（历史上 6 并发持续 20 分钟抓大包，触发过 CloudFront/WAF 层 403，整站降级了一段时间）。

结论先放前面：

| 页面类型 | 加固前（100 并发） | 加固后（500 并发） | 官方压测 |
|---|---|---|---|
| 联赛页 `/leagues/47/overview` | **20.7 rps**（4.8s/请求） | **548 rps** | `ab -n 3000 -c 500` |
| 联赛赛程页 `/leagues/47/fixtures`（615KB HTML） | 19.9 rps | **461 rps** | 同上 |
| 比赛页 `/match/…` | 349 rps（已 ISR） | **640 rps** | 同上 |
| 球员页 `/players/…`（force-dynamic） | — | **659 rps** | 同上 |
| 首页 `/`、`/news` | 1 100+ rps | 1 100+ rps | `ab -n 2000 -c 100` |
| 上游取数速率 | 3–16 req/s（随比赛数） | **0.04 req/s**（压测期间只回源 1 次） | 压测读数 |

压测期间 500 并发 0 个非 2xx、p99 未超时；服务器为 2 vCPU / 1.8GB。

---

## 一、四层结构

```
500 个浏览器
   │
   ├─(1) nginx 每 IP 限流 30 req/s + burst 60      ← 拦异常脚本，不拦正常人
   ├─(2) nginx 页面微缓存 45s（动态页）            ← 动态页从 20 rps → 500+ rps
   ├─(3) Next ISR（比赛 30s / 球队 120s / 首页静态）+ Data Cache
   └─(4) BFF 上游闸门：令牌桶 2.5 req/s → 单飞合并 → 磁盘快照 → 熔断 → ESPN → 本地镜像
```

### (1) 每 IP 限流（nginx）

`/www/server/panel/vhost/nginx/onefootball.bwin369.fun.conf`：

```nginx
geo $of_limit_key {
    default $binary_remote_addr;
    127.0.0.1 "";   # 本机（定时任务/压测）不参与限流：空 key 时 limit_req 不生效
    ::1 "";
}
limit_req_zone $of_limit_key zone=of_ip:10m rate=30r/s;
limit_req_status 429;

location / {
    limit_req zone=of_ip burst=60 nodelay;
    ...
}
```

### (2) 页面微缓存（nginx，关键的一层）

Next 对带 `searchParams` 的联赛页、`force-dynamic` 的球员页会发
`Cache-Control: private, no-cache, no-store`，因此 nginx 默认**不会**缓存它们 ——
100 并发时联赛页只有 20 rps（4.8s/请求），就是被「每次请求都要跑 50ms 服务端渲染」
串行卡住。解法是在 nginx 层按 URL 缓存 45 秒，并强制忽略上游的缓存头：

```nginx
proxy_cache_path /www/server/nginx/proxy_cache_dir/of_html
                 levels=1:2 keys_zone=of_html:32m max_size=1g inactive=10m use_temp_path=off;

location / {
    proxy_cache of_html;
    proxy_cache_key "$scheme$request_method$host$request_uri";
    proxy_cache_valid 200 45s;
    proxy_cache_lock on;              # 回源合并：缓存过期瞬间只放一个请求到 Next
    proxy_cache_use_stale updating error timeout http_500 http_502 http_503 http_504;
    proxy_ignore_headers Cache-Control Expires Set-Cookie;
    add_header X-Page-Cache $upstream_cache_status always;
}

location ^~ /api/ {                   # API 走自己的 Cache-Control，nginx 不缓存
    proxy_cache off;
    ...
}
```

**必须知道的坑**：缓存的是 HTML，部署后旧 HTML 会引用已不存在的旧 chunk →
白屏。所以**每次部署完要清一次页面缓存**：

```bash
rm -rf /www/server/nginx/proxy_cache_dir/of_html/*
/www/server/nginx/sbin/nginx -s reload
```

### (3) Next ISR

- 比赛页 `app/match/[matchId]/[[...tab]]/page.tsx`：`export const revalidate = 30`
  + `generateStaticParams()` 返回空数组。没有 `generateStaticParams` 时 Next 16 会把
  带动态段的页面一律当 Dynamic 渲染（构建表里是 `ƒ`），每次请求都跑服务端渲染；
  加上之后变成 `●`，首次访问渲染并写入 Full Route Cache，之后 30 秒内直接命中
  （响应头 `x-nextjs-cache: HIT`）。
- 球队页：`revalidate = 120`，同上。
- 首页/新闻/全部联赛本来就是 ISR，未改动。
- **联赛页没法 ISR**：它读 `searchParams`（`?season=`），Next 规定这类页面必须动态。
  所以靠第 (2) 层 nginx 微缓存兜。
- 球员页 `force-dynamic`（要写穿生涯镜像），同样靠 nginx 微缓存兜。

### (4) BFF 上游闸门

新增文件：

| 文件 | 作用 |
|---|---|
| `lib/upstreamGuard.ts` | 令牌桶（`FM_UPSTREAM_RPS` 默认 2.5、`FM_UPSTREAM_BURST` 默认 10）+ 统计 |
| `lib/fmSnapshot.ts` | 上游 JSON 磁盘快照 `.data/fm-cache/<sha1>.json`，7 天过期、单条 ≤1.5MB、同内容 10 分钟内不重复写 |
| `lib/matchTtl.ts` | 自适应 TTL：进行中 20s、开赛前 30 分钟 60s、赛前 3 小时 10 分钟、已完赛 30 分钟；`data/matches?date=` 今天 30s / 昨天 60s / 更早 30 分钟 / 明天 5 分钟 / 更远 1 小时 |
| `lib/ingestThrottle.ts` | 写库节流：同一联赛-赛季/同一场比赛 60 秒内只写一次 SQLite |
| `app/api/health/upstream/route.ts` | 监控端点 |

`app/api/fm/[...path]/route.ts` 的取数顺序：

1. `adaptiveRevalidate(key) ?? revalidateFor(key)` 决定这次取数的缓存时长（ISR 页面也用它）；
2. 熔断器没跳闸时，先过令牌桶：拿不到令牌**不发请求**，直接读磁盘快照（响应头
   `X-Data-Source: snapshot`、`Cache-Control: no-store`，浏览器不会缓存旧数据）；
3. 拿到令牌 → 单飞合并（同一 key 并发只打一次上游）→ 成功则写快照；
4. 403/429 才记熔断失败（404/5xx 是上游对不存在资源的正常回应，曾因误判让全站降级到 ESPN）；
5. 全都不行才走 ESPN 备用源 → 本地镜像。

新增两个运维开关（不需要改代码）：

- `FM_UPSTREAM_GUARD=0`：关闭令牌桶，回到「不限速」（一键回滚）
- `FM_SNAPSHOT=0`：关闭磁盘快照

---

## 二、监控

```bash
# 上游闸门实时状态
curl -s http://127.0.0.1:3100/api/health/upstream | jq
# 清空统计（仅本机）
curl -s "http://127.0.0.1:3100/api/health/upstream?reset=1"

# 数据源健康 / 熔断
curl -s http://127.0.0.1:3100/api/health/sources | jq
```

关注指标：

- `allowed`：允许出网的取数次数（≈上游请求数；命中 Next Data Cache 时不出网）
- `denied`：被令牌桶拒绝次数；持续增长说明 RPS 定得比真实流量低
- `coalesced`：被合并掉的并发重复请求（越大越省额度）
- `snapshots`：走磁盘快照兜底的次数（和 denied 同量级属正常）
- `tokens`：当前剩余令牌，长期贴近 0 说明在打满

## 三、压测

```bash
# 从服务器本机压（最准，不经公网）
cd /www/wwwroot/onefootball
/usr/local/node24/bin/node scripts/loadtest.mjs \
  --base=http://127.0.0.1:3100 --users=200 --seconds=25 --think=1000

# 单页限流/缓存能力（经 nginx，本机 IP 不限流）
ab -n 3000 -c 500 -H "Host: onefootball.bwin369.fun" https://127.0.0.1/leagues/47/overview
```

`scripts/loadtest.mjs` 会读 `/api/health/upstream` 前后的 `allowed` 差值，直接给出
「上游 req/s」并判定 `SAFE(<=3/s)` / `TOO_HOT`。

## 四、已知限制与下一步

- 联赛页靠 nginx 45 秒缓存，**赛季切换（`?season=`）后最多 45 秒才刷新**，可接受。
- nginx 微缓存对未登录页面生效；将来上线账号系统后，`/account*`、`/favourites` 等
  需要个人化的路径必须加 `proxy_cache off`（或在 `location` 里单独声明）。
- 快照目录会随访问的 URL 增长，单个 JSON 上限 1.5MB、7 天过期；目前
  `/www/wwwroot/onefootball/.data/fm-cache` 只有几十个文件。磁盘剩余 26G，无需清理。
- `pm2` 已设置 `max_memory_restart=900M`（当前常驻约 130–280MB），内存涨到 900M
  会自动重启，避免 OOM 拖垮整机。
- 5xx 熔断：连续 3 次 403/429 或网络失败才跳闸 10 分钟；`FM_FORCE_FAIL` 演练后
  记得 `export FM_FORCE_FAIL=0 && pm2 restart onefootball --update-env`
  （`--update-env` 会把当前 shell 的环境变量写进 pm2 进程环境）。
