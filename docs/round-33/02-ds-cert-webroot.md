# Round 33 · 运维专项：通配证书续期风险修复（ds.bwin369.fun 切独立 webroot 证书）

- 关联：[Round 33 域名切换](./01-domain-migration.md) 第五节的遗留风险
- 结论：旧通配 lineage `bwin369.fun` 已无任何启用站点依赖 → 已删除；`ds.bwin369.fun` 改签名到独立证书；全机 `certbot renew --dry-run` **2/2 成功、0 失败**

## 一、盘点（先查后动）

`/etc/nginx` 与 BT vhost 目录全量检索 `/etc/letsencrypt/live/bwin369.fun`：

| 文件 | 状态 | 是否启用 |
|---|---|---|
| `/www/server/panel/vhost/nginx/ds.bwin369.fun.conf` | 唯一实际引用者 | ✅ 启用 |
| `filefinder.conf.bak*` / `filefinder.conf.disabled` | 历史备份/已禁用 | ❌ 不加载 |

`nginx -T` 实测：启用配置中引用旧 lineage 的行数 **0**；全部 `ssl_certificate` 只有 `bwin369.fun`（旧，ds 用）与 `kantai.bwin369.fun` 两条。

另：`ds.bwin369.fun` 的 80 端口块本来就有
`location /.well-known/acme-challenge/ { root /www/wwwroot/onefootball-acme; }`，
webroot 验证路径可直接复用。

备份：`/root/nginx-backup/20261127-ds-cert/`（`ds.bwin369.fun.conf` + 旧 `bwin369.fun.conf` renewal）。

## 二、签发独立证书

```
certbot certonly --webroot -w /www/wwwroot/onefootball-acme \
  -d ds.bwin369.fun --cert-name ds.bwin369.fun \
  --non-interactive --agree-tos --keep-until-expiring
```

- lineage：`/etc/letsencrypt/live/ds.bwin369.fun/`
- 证书：`CN=ds.bwin369.fun`，签发者 Let's Encrypt `YR2`，有效期 **2026-11-27 → 2027-02-25**（89 天）
- 续期：`authenticator = webroot`，`webroot_path = /www/wwwroot/onefootball-acme`，`[[webroot_map]]` 正确

## 三、切换 Nginx

`ds.bwin369.fun.conf` 中两行替换为独立证书：

```
ssl_certificate     /etc/letsencrypt/live/ds.bwin369.fun/fullchain.pem;
ssl_certificate_key /etc/letsencrypt/live/ds.bwin369.fun/privkey.pem;
```

`/www/server/nginx/sbin/nginx -t` 通过 → `/etc/init.d/nginx reload` 成功。
**未改动** `kantai.bwin369.fun` 的配置、证书、代码。

## 四、清理旧 lineage

确认 `nginx -T` 已无任何启用引用后：

```
certbot delete --cert-name bwin369.fun --non-interactive
# Deleted all files relating to certificate bwin369.fun.
```

现状：
```
/etc/letsencrypt/live/     → ds.bwin369.fun, kantai.bwin369.fun
/etc/letsencrypt/renewal/  → ds.bwin369.fun.conf, kantai.bwin369.fun.conf
```

## 五、全机续期演练

```
certbot renew --dry-run
  /etc/letsencrypt/live/ds.bwin369.fun/fullchain.pem      (success)
  /etc/letsencrypt/live/kantai.bwin369.fun/fullchain.pem  (success)
Congratulations, all simulated renewals succeeded
```

**0 失败**。自动续期由 `certbot-renew.timer`（systemd，状态正常）驱动。

> 排障记录：清理后首次几次 dry-run 报
> `HTTPSConnectionPool(host='acme-staging-v02.api.letsencrypt.org'…) Read timed out`（45s），
> 属阿里云 ↔ Let's Encrypt **staging** 端点跨境抖动（同刻 `curl` 目录端点 0.99–1.62s 正常）；
> 重试后即通过，与证书/挑战逻辑无关。

## 六、验收

| 项 | 结果 |
|---|---|
| `https://ds.bwin369.fun/` | HTTP/2 **302** 到 `/__auth/login`（站点本身有登录门，属预期），证书 `CN=ds.bwin369.fun` / LE YR2 / 至 2027-02-25 ✅ |
| `https://kantai.bwin369.fun/` | HTTP 200，证书 `CN=kantai.bwin369.fun`，有效期仍是 2026-11-27 → 2027-02-25（**未被改动**）✅ |
| 启用配置证书引用 | 仅 `ds.bwin369.fun` 与 `kantai.bwin369.fun` 两条 ✅ |
| 续期演练 | 2/2 success，0 failure ✅ |
| 自动续期 | `certbot-renew.timer` 正常，下次 20:11 ✅ |
| Nginx | `-t` 通过、进程正常 ✅ |
