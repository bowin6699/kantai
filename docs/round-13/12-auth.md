# 邮箱验证码登录 + 关注云同步

> 用户 m11106 提出「登录用邮箱验证码」；m11131 批准「按你思路来」。本条记录实现、验证与启用步骤。

## 1. 为什么是「邮箱验证码」而不是账号密码

- 自用/小站：不想维护密码找回、密码强度、撞库防护。
- 邮箱是唯一身份；验证码 6 位、**10 分钟有效、一次性**（校验成功即删除）。
- 验证码在库里只存 `sha256(站点密钥:邮箱:验证码)`，站点密钥存在 meta 表，所以**即使数据库泄露也拿不到验证码**。
- 会话是 32 字节随机 token，库里只存 `sha256(token)`；Cookie `of_session`，`HttpOnly` + `SameSite=Lax`，https 下自动加 `Secure`，30 天有效。

## 2. 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/code` | 请求验证码 `{email}`；返回 `{ok, provider, expiresIn, devCode?}` |
| POST | `/api/auth/verify` | 校验并登录 `{email, code}`；成功时 `Set-Cookie: of_session`，返回 `{user, favourites}` |
| GET | `/api/auth/me` | 当前用户 + 云端关注；未登录 `{user:null, favourites:[]}` |
| POST | `/api/auth/logout` | 退出登录并清 Cookie |
| GET | `/api/favourites` | 云端关注列表（未登录 401） |
| POST | `/api/favourites` | `{items:[…]}` 整表覆盖（登录合并用）/ `{add:{kind,id,name}}` / `{remove:{kind,id}}` |
| DELETE | `/api/favourites?kind=team&id=9825` | 删除单条 |

`kind` 只允许 `team` / `league`；未登录一律 401，前端**不弹窗、不报错**，继续用 localStorage。

`devCode` 只在请求来自 `127.0.0.1` / `localhost` 时返回，线上真实用户拿不到（避免验证码泄漏）。

## 3. 频率限制

| 维度 | 限制 | 超限返回 |
| --- | --- | --- |
| 同邮箱 | 60 秒 1 次 | 429 `too_soon` + `retryAfter` |
| 同邮箱 | 1 小时 5 次 | 429 `hourly_limit` |
| 同邮箱 | 1 天 10 次 | 429 `daily_limit` |
| 同 IP | 1 小时 10 次 | 429 `ip_limit` |
| 同一验证码 | 最多试 5 次 | 第 6 次起作废并要求重新获取 |

事件记在 `auth_events` 表（滑动窗口），每次发码顺手清理 2 天前的记录，不会无限增长。

## 4. 数据表

```sql
users(id INTEGER PK, email TEXT UNIQUE, created_at, last_login_at)
email_codes(email TEXT PK, code_hash, expires_at, attempts, created_at)   -- 一次性，成功后删除
sessions(token_hash TEXT PK, user_id, created_at, expires_at, user_agent)
auth_events(kind, key, ts)                                               -- 频率限制
favourites(user_id, kind, ref_id, name, created_at, PRIMARY KEY(user_id, kind, ref_id))
```

全部惰性建表（`ensureAuth()`），首次调用接口时创建；本地空库也能直接跑。

## 5. 发信方式（当前状态：阿里云邮件推送 API 已启用，真实可投递）

`lib/mail.ts` 支持四种 provider，优先级：`.data/mail.json` > 环境变量 > 默认 `console`。

| provider | 行为 | 适用 |
| --- | --- | --- |
| `smtp`（**当前线上主通道**） | 走 nodemailer + 网易 126 邮箱授权码 | 正式启用（永久免费） |
| `aliyun-dm` | 走阿里云邮件推送 `SingleSendMail` API（AK 签名） | 备用（仅在 126 发信失败时兜底，平时不消耗额度） |
| `console`（默认回退） | 验证码 `console.log` 到 pm2 日志，用户收不到邮件 | 本地自测 |
| `off` | 不发信，仅落库 | 压测 |

### 5.1 为什么是 API 而不是 SMTP

阿里云邮件推送的 **SMTP 密码只能在控制台「发信地址 → 设置 SMTP 密码」里逐地址点出来，没有对应 API**（`ModifyPWByDomain` 返回 200 但 SMTP 仍 `535 Authentication failure`，实测 465/80、账号名带/不带域名都失败）。而 `SingleSendMail` 用 AccessKey 做 HMAC-SHA1 签名即可发送，可无人值守，所以线上用 API 通道。

### 5.2 已完成的阿里云侧配置

- 发信域名：`bwin369.fun`（`DomainId 585583`），`CheckDomain` 返回 `DomainStatus=0`，`MxAuthStatus/SpfAuthStatus/DkimAuthStatus/CnameAuthStatus` 全部 0（已通过）。
- 已加 5 条 DNS 记录（阿里云 Alidns，`bwin369.fun` 下）：
  | 类型 | 主机记录 | 记录值 |
  | --- | --- | --- |
  | MX(10) | `@` | `mx01.dm.aliyun.com` |
  | TXT | `@` | `v=spf1 include:spf1.dm.aliyun.com -all` |
  | TXT | `aliyun-cn-hangzhou._domainkey` | `v=DKIM1; k=rsa; p=MIGf…` |
  | TXT | `_dmarc` | `v=DMARC1;p=none;rua=mailto:dmarc_report@service.aliyun.com` |
  | CNAME | `dmtrace` | `tracedm.aliyuncs.com` |
- 发信地址：`noreply@bwin369.fun`（`MailAddressId 540060`，`AccountStatus=0`，类型 trigger，单发无需模板审核）。
- 免费额度：每账号共 **2,000 封**，每天最多 **200 封**；超出 2 元/1000 封。登录验证码一天几十封，够用很久。

### 5.3 线上配置（服务器 `.data/mail.json`，chmod 600，不进仓库）

```json
{
  "provider": "aliyun-dm",
  "accessKeyId": "LTAI…",
  "accessKeySecret": "…",
  "regionId": "cn-hangzhou",
  "accountName": "noreply@bwin369.fun",
  "fromAlias": "One Football",
  "from": "One Football <noreply@bwin369.fun>"
}
```

AK 用的是服务器上已有的 RAM 子账号（`/root/.aliyun/config.json`，具备 DirectMail + Alidns 权限）。
改完 `pm2 restart onefootball`（只改配置不用重新构建）。

**端点注意**：DirectMail API 端点是 `https://dm.aliyuncs.com/`；`dm.aliyun.com` 已无 DNS 解析（`ENOTFOUND`），曾因此踩坑。

### 5.4 投递验证（2026-11-21，真实投递到临时邮箱）

| 步骤 | 结果 |
| --- | --- |
| 直接调 `lib/mail.ts` 发信 | `{"ok":true,"provider":"aliyun-dm"}`；临时邮箱收到「【One Football】登录验证码 / 你的验证码是：482913」 |
| 站点 `POST /api/auth/code` | `{"ok":true,"provider":"aliyun-dm","mailOk":true,"expiresIn":600}`；临时邮箱收到「One Football 登录验证码 / 200508」 |
| `POST /api/auth/verify` | `{"ok":true,"user":{...}}` 并下发会话 Cookie |
| `GET /api/auth/me`（带 Cookie） | 返回同一用户 |
| `POST /api/favourites` + `GET` | 写入「阿森纳」并原样读回（云同步通路正常） |

测试用户、会话、验证码、`auth_events` 已全部清理（`users/sessions` 归零）。

### 5.5 免费兜底通道：126 邮箱 SMTP（已接入）

阿里云免费额度是「一共 2000 封 + 每天 200 封」，用户多了会耗尽。所以加了一条**免费的备用通道**，主通道额度用完或发信失败时自动切过去，用户完全无感。

- 账号：`user@example.com`（网易免费邮箱，已开 POP3/SMTP 并生成授权码）
- 配置（`.data/mail.json` 的 `smtp` 子对象，与顶层 SMTP 字段等价）：
  ```json
  "smtp": { "host": "smtp.126.com", "port": 465, "secure": true,
            "user": "user@example.com", "pass": "<16 位授权码>",
            "from": "One Football <user@example.com>" }
  ```
- 免费额度：网易免费邮箱普通用户每天 300–400 封（比阿里云日额度还高）。
- 实测（2026-11-22）：`smtp.126.com:465` 可达、`AUTH LOGIN/PLAIN` 支持；`smtplib` 直接登录成功；把 chain 临时改成 `["smtp","aliyun-dm"]` 后调 `/api/auth/code` → 返回 `provider: "smtp"`，临时邮箱收到邮件，`From: user@example.com`、`name: One Football`。验证完已恢复 `["aliyun-dm","smtp"]`。

**多通道规则（`lib/mail.ts`）**

| 规则 | 行为 |
| --- | --- |
| 按 `chain` 顺序依次尝试 | 前一个成功即返回，不浪费后面的额度 |
| 阿里云每天发满 `dailyLimit`（默认 150） | 自动跳过阿里云，走下一个通道（避免把 2000 封总量耗光） |
| 某个通道发信失败（额度耗尽/网络/认证） | 自动降级到下一个通道 |
| 通道没配凭据 | 跳过（例如 `smtp` 未填授权码时不会报错） |
| 计数 | 存 meta 表 `mail:dm:<北京日期>`，进程重启不清零 |

运维查状态：`/api/health/sources` → `mail` 字段（`chain` / `configured` / `dmDailySent` / `dmDailyLimit`）。当前线上：`{"chain":["smtp","aliyun-dm"],"configured":true,"dmDailySent":2,"dmDailyLimit":150}`。

### 5.6 通道顺序调整（2026-11-22，用户决定）

用户提出「阿里云一共就 2000 封免费，迟早会用完，主用网易免费邮箱」。于是把 `chain` 改成：

```json
"chain": ["smtp", "aliyun-dm"]
```

- **平时**：全部验证码走网易 126 SMTP（每天 300–400 封免费，永久），阿里云一封都不用，2000 封额度留着当应急储备。
- **126 出问题**（授权码失效、网易限流、网络故障）时：自动降级到阿里云发，用户照常收信。
- 实测（2026-11-22 16:06）：`POST /api/auth/code` → `provider: "smtp"`，临时邮箱收到，`From: user@example.com`、显示名「One Football」；给本人 126 邮箱自发自收也正常。

后续若想「发件人显示自己域名」且仍有大免费额度，可接 Resend（免费 3000 封/月、100 封/天，需注册 + 域名验证，DNS 记录可用 Alidns API 自动加）。

### 5.7 双邮箱轮换（126 + 163，已上线）

用户又注册了一个网易 163 免费邮箱，两个账号轮流发，额度翻倍、互为容灾。

```json
"chain": ["smtp", "smtp2", "aliyun-dm"],
"smtp":  { "host": "smtp.126.com", "port": 465, "secure": true,
           "user": "user@example.com", "pass": "<126 授权码>",
           "from": "One Football <user@example.com>" },
"smtps": [{ "host": "smtp.163.com", "port": 465, "secure": true,
            "user": "user2@example.com", "pass": "<163 授权码>",
            "from": "One Football <user2@example.com>" }]
```

- `smtp` = 账号 1，`smtp2` / `smtp3` = `smtps[0]` / `smtps[1]`；最多 3 个。
- **按封轮换**：meta 表 `mail:smtp:cursor` 记录顺序，每成功一封前进一格 → A、B、A、B……两个账号压力均摊，都不容易触发网易频控。
- 某个账号发信失败（授权码失效/限流/网络）→ 自动切到下一个 SMTP，最后才落到阿里云。
- 实测（2026-11-22 16:17）：连发两封 → 第 1 封 `provider: "smtp2"`（163 发出）、第 2 封 `provider: "smtp"`（126 发出）；临时邮箱收件箱确认 `From: user2@example.com` 与 `From: user@example.com` 各一封。
- 踩坑：163 刚开启「POP3/SMTP 服务」时立刻登录会返回 `550 User has no permission`，等 1–2 分钟服务生效后即成功；`IMAP/SMTP服务` 关闭不影响 SMTP（走 POP3/SMTP 那个开关）。

## 6. 前端

- 顶栏右侧 `AuthMenu`：未登录显示「登录」→ Dialog 两步（邮箱 → 验证码）；已登录显示邮箱首字母圆形头像 + 下拉菜单（我的关注 / 账号与设置 / 退出登录）。
- 登录成功时把 **本地关注 + 云端关注取并集** 写回，并整体同步到云端（`mergeFavourites()`）；此后每次本地增删关注都会 fire-and-forget 同步云端（`lib/favourites.ts` 的 `pushRemote()`）。
- `/favourites` 页副标题会显示「已同步到云端 / 保存在本地」。
- `/settings` 页新增「账号」区块：未登录给引导文案，已登录显示邮箱 + 退出登录。

## 7. 验证记录（2026-11-20，服务器本机 curl）

```
POST /api/auth/code   {email}         → {"ok":true,"provider":"console","mailOk":true,"expiresIn":600,"devCode":"260891"}
POST /api/auth/verify {email, code}   → {"ok":true,"user":{"id":1,...},"favourites":[]}
GET  /api/auth/me                     → {"user":{...},"favourites":[]}
POST /api/favourites  {items:[阿森纳,英超]} → {"items":[{team,9825,阿森纳},{league,47,英超}]}
GET  /api/auth/me                     → 同上（已持久化）
POST /api/auth/logout                 → {"ok":true}
GET  /api/auth/me                     → {"user":null,"favourites":[]}
POST /api/auth/code（60 秒内第二次）   → 429 {"error":"too_soon","retryAfter":60}
POST /api/auth/verify（错码）          → 400 {"error":"mismatch","message":"验证码不正确"}
```

测试用户与 auth_events 已清理。

## 8. 尚未做

- **比赛提醒/推送**（用户 m09046 要求暂缓）。
- 手机号登录（需要短信服务商实名资质，用户已知情；邮箱方案先行）。
- 昵称修改 / 头像上传（目前用户名 = 邮箱；如需昵称，可在 `users.nickname` 上补一个小表单）。
- 第三方登录（微信/GitHub）：需要 OAuth 应用审核，暂不做。
