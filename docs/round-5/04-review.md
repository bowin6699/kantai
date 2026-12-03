# Round 5 独立复核报告（Agent D）

- 复核时间：2026-11-12 12:50–13:10（Asia/Shanghai）
- 仓库：`fotmob-clone`，基线 `main @ 0d40c0b`；改动面见 `git status`（9 个已改文件 + 10 个未跟踪路径）
- 环境：Node v24.22.2 · Next.js 16.4.6 · dev server 常驻 `:3000`
- 限制：按要求**未**跑 `next build`、`scripts/accept.mjs`，**未**重启 dev server，**未**用浏览器点击；渲染检查用 `curl` 取 SSR HTML；EN 模式按 `lib/i18n.tsx:164`（`localStorage["fm-lang"]`）机制推断，未实际切换。

## 结论

| 块 | 判定 | 一句话 |
|---|---|---|
| A SQLite 数据层 | **PASS-WITH-NOTES** | 参数化/COALESCE/savepoint/WAL 均实测正确；`transaction` 签名可吞 async 回调并静默提交（潜在坑） |
| B 五大联赛词典 | **PASS-WITH-NOTES** | 40 人抽查 39✅/1⚠️/0❌，无编造、无张冠李戴；3 处译名可再斟酌 |
| C 图片本地缓存 | **PASS-WITH-NOTES** | SSRF 白名单、5MiB 双限、并发去重、TTL、原子写全部实测通过；`redirect:"follow"` 与缺 `nosniff` 属加固项 |
| D 主 Agent 接入 | **FAIL** | 阵容/球员页已中文，但**球队「数据」「转会」两个 Tab 的可见球员名仍是英文**；另有 3 处 lang 丢失 |

门禁命令全部通过：

| 命令 | 结果 |
|---|---|
| `env -u NODE_OPTIONS npx tsc --noEmit` | exit 0，无输出 |
| `env -u NODE_OPTIONS node scripts/db-smoke.mjs` | `DB_SMOKE_OK`，`stats {"teams":4,"players":1,"leagues":1,"matches":1,"events":2}` |
| `env -u NODE_OPTIONS node scripts/img-smoke.mjs` | `IMG_SMOKE_OK type=image/png bytes=9457` |
| `env -u NODE_OPTIONS node scripts/zh-dict-stats.mjs` | 2702 人 / 1828 条 / 命中 67.7%；0 unknown key、0 跨联赛冲突 |

---

## A. SQLite 数据层 — PASS-WITH-NOTES

### 实测通过

| 检查 | 做法 | 结果 |
|---|---|---|
| 注入面 | 全部 SQL 均为 `?` 参数（`lib/db.ts` 无字符串拼接）；插入 `name = "Robert'); DROP TABLE teams;--"` | 插入成功，`teams` 仍 4 行，表未损 |
| COALESCE 语义 | 先写 `zh_name=阿尔法 / crest_path=/a.png / league_id=47`，再只 upsert `name` | 三个旧值全部保留（null 不覆盖）✅ |
| 显式清空 | 再传 `zh_name=""`、`crest_path=""` | 均被空串覆盖 ✅（与文档「空串可覆盖」一致） |
| 事务/嵌套 savepoint | 外层插 id=2/4，内层 savepoint 插 id=3 后 throw；外层再 throw 插 id=5 | 2=有、3=无、4=有、5=无，真回滚 ✅ |
| WAL / FK | `PRAGMA` 读回 | `journal_mode=wal`、`foreign_keys=1`、`busy_timeout=5000`、`synchronous=NORMAL` ✅ |
| initDb 异常路径 | 把 schema 指向非法 SQL | `initDb failed for …` 后连接关闭；改回 env 重试成功（teams=4），未见 fd 泄漏 ✅ |
| `match_events` NULL | 同一事件 `player_id=null` upsert 两次；`player_id=0` upsert 两次 | null → **2 行**（NULL 在唯一索引互不相等）；0 → **1 行**且 detail 被更新 ✅ |

`db/schema.sql:63-67` 与 `docs/round-5/01-db.md:108-109` 都写明「无球员事件入库时归一为 `player_id=0`」，文档与代码注释一致；`lib/db.ts:428 upsertEvent` 原样透传 null，归一动作留给尚不存在的入库层。**当前没有入库调用方**，故记为 note。

### 问题（不阻塞当前功能，但建议本轮改掉）

**A-1 `transaction` 接受 async 回调 → 立即 COMMIT + unhandledRejection 崩进程**

- 位置：`lib/db.ts:491`，签名 `export function transaction<T>(fn: () => T): T`
- 复现：
  ```bash
  cat > /tmp/atx.mjs <<'EOF'
  import { mkdtempSync } from "node:fs"; import os from "node:os"; import path from "node:path";
  process.env.ONEFOOTBALL_DB = path.join(mkdtempSync(path.join(os.tmpdir(),"atx-")), "t.db");
  const db = await import("/Users/<user>/Desktop/生产力/deepseek/fotmob-clone/lib/db.ts");
  db.initDb();
  db.transaction(async () => {
    db.upsertTeam({ id: 1, name: "Async" });
    await new Promise(r => setTimeout(r, 50));
    throw new Error("should roll back");
  });
  await new Promise(r => setTimeout(r, 120));
  console.log("committed:", !!db.getTeam(1));
  EOF
  env -u NODE_OPTIONS node /tmp/atx.mjs
  ```
- 期望：async 回调被拒绝（编译期约束），或运行时检测到 Promise 后回滚。
- 实际：立即返回 Promise 并 COMMIT（`getTeam(1)` 为真），随后 throw 变成 unhandledRejection，Node 直接退出（`Error: should roll back`）。
- 建议：签名改为 `TransactionWork<T>`（`T` 不允许是 Promise）或运行时 `if (result instanceof Promise) throw`；当前调用方只有 `scripts/db-smoke.mjs:267,269,278,288`（全部同步），改动零风险。

---

## B. 五大联赛球员中文词典 — PASS-WITH-NOTES

### 数据面

- 2702 名球员（去重）→ 1828 条 / 1826 唯一 key，命中 **67.7%**；英超 85.5% / 西甲 71.7% / 德甲 63.6% / 意甲 66.5% / 法甲 50.3%（与 `docs/round-5/02-dict.md` 一致）。
- `scripts/zh-dict-stats.mjs` 的强校验全部通过：**0 个 unknown key**（词典 key 与 `.data/players-top5.json` 逐字符一致，含 `ø/ß/ć/ı/ğ` 与连字符）、**0 个跨联赛同 key 译名冲突**。
- 共享 key 仅 2 个：`Vítinha`（PSG / Genoa，均「维蒂尼亚」）、`Otávio`（Frankfurt / Paris FC，均「奥塔维奥」），与文档声明一致。
- 同一译名对应多个英文名的 31 组逐组核对：均为同姓不同人（Declan Rice / Ludovit Reis → 赖斯；Krauß / Clauss → 克劳斯；O'Riley / O'Reilly → 奥赖利；Andreas / Oliver Christensen → 克里斯滕森；Luka Sucic / Petar Sučić → 苏契奇 等），**未发现张冠李戴**。
- 未收录的 Salah / Son / Lewandowski / Griezmann / Leão / Osimhen 等，经查均不在 2026/27 五大联赛名单，属刻意留空而非漏收。

### 译名问题（3 处，均为 ⚠️ 不阻塞）

| 英文名 | 词典 | 问题 | 建议 |
|---|---|---|---|
| `Khéphren Thuram-Ulien` | 赫夫伦·图拉姆（`lib/zh/league-55.ts:166`） | 中文媒体通行「凯夫伦·图拉姆」 | 改「凯夫伦·图拉姆」 |
| `Karl Darlow` | 达洛（`lib/zh/league-47.ts:449`） | 同队 `Diogo Dalot=达洛特`，「达洛」恰是 Dalot 的常见简称，易混 | 改「卡尔·达洛」或「达洛（门将）」式区分 |
| `Ivan Provedel` | 普罗韦德尔（`lib/zh/league-55.ts:46`） | 媒体多作「普罗维德尔」 | 可保留，音译可辩 |

### 40 人抽查表（✅ 与中文媒体通行叫法一致 / ⚠️ 可商榷 / ❌ 错译或错人）

| # | 英文名 | 词典译名 | 判定 |
|---:|---|---|:--:|
| 1 | Erling Haaland | 哈兰德 | ✅ |
| 2 | Bukayo Saka | 萨卡 | ✅ |
| 3 | Declan Rice | 赖斯 | ✅ |
| 4 | Cole Palmer | 帕尔默 | ✅ |
| 5 | Alexander Isak | 伊萨克 | ✅ |
| 6 | Bruno Fernandes | 布鲁诺·费尔南德斯 | ✅ |
| 7 | Marcus Rashford | 拉什福德 | ✅ |
| 8 | Harry Kane | 凯恩 | ✅ |
| 9 | Virgil van Dijk | 范戴克 | ✅ |
| 10 | Trent Alexander-Arnold | 阿诺德 | ✅ |
| 11 | Andrew Robertson | 罗伯逊 | ✅ |
| 12 | Rodri | 罗德里 | ✅ |
| 13 | Kevin De Bruyne | 德布劳内 | ✅ |
| 14 | Phil Foden | 福登 | ✅ |
| 15 | Kylian Mbappé | 姆巴佩 | ✅ |
| 16 | Vinícius Júnior | 维尼修斯 | ✅ |
| 17 | Lamine Yamal | 亚马尔 | ✅ |
| 18 | Jude Bellingham | 贝林厄姆 | ✅ |
| 19 | Pedri | 佩德里 | ✅ |
| 20 | Gavi | 加维 | ✅ |
| 21 | Frenkie de Jong | 德容 | ✅ |
| 22 | Thibaut Courtois | 库尔图瓦 | ✅ |
| 23 | Lautaro Martínez | 劳塔罗·马丁内斯 | ✅ |
| 24 | Nicolò Barella | 巴雷拉 | ✅ |
| 25 | Khvicha Kvaratskhelia | 克瓦拉茨赫利亚 | ✅ |
| 26 | Ousmane Dembélé | 登贝莱 | ✅ |
| 27 | Achraf Hakimi | 阿什拉夫 | ✅ |
| 28 | Jamal Musiala | 穆西亚拉 | ✅ |
| 29 | Florian Wirtz | 维尔茨 | ✅ |
| 30 | Joshua Kimmich | 基米希 | ✅ |
| 31 | Manuel Neuer | 诺伊尔 | ✅ |
| 32 | Alisson Becker | 阿利松 | ✅ |
| 33 | Martin Ødegaard | 厄德高 | ✅ |
| 34 | William Saliba | 萨利巴 | ✅ |
| 35 | Kai Havertz | 哈弗茨 | ✅ |
| 36 | Emiliano Martínez | 埃米利亚诺·马丁内斯 | ✅ |
| 37 | Antonio Rüdiger | 吕迪格 | ✅ |
| 38 | Federico Valverde | 巴尔韦德 | ✅ |
| 39 | Aurélien Tchouaméni | 琼阿梅尼 | ✅ |
| 40 | Khéphren Thuram-Ulien | 赫夫伦·图拉姆 | ⚠️ |

**通过率：39/40 = 97.5%**（0 ❌）。扩展抽查到 42 人（加 Darlow、Provedel）后为 39/42 = 92.9%。

---

## C. 图片本地缓存 — PASS-WITH-NOTES

### 实测通过

| 检查 | 结果 |
|---|---|
| 5 并发冷启动 | 仅 1 次上游 fetch：1×`cached:false` + 4×`cached:true`；落盘 1 份 |
| 并发失败 | 3 并发全部 reject；失败后重试成功且再 fetch 1 次 → `inFlight` 已清空，**无 reject Promise 永久驻留** |
| TTL | 把 png+json 的 mtime 改到 8 天前 → 再请求 `cached:false` 并重新 fetch；TTL=7 天，响应 `max-age=604800, immutable` |
| 大小双限 | `Content-Length=5242881` → `body too large (5242881 bytes)`；无 Content-Length 的 6 MiB 流 → `body too large (> 5242880 bytes)`；空 body → `empty response body` |
| content-type | `text/html` → `unexpected content-type`（502） |
| 重定向 | 跳到 `https://evil.example.com` → `redirected to a disallowed URL`（502） |
| 上游 404 | `upstream responded 404`（502） |
| 原子写 | 先写 `.tmp` 再 `rename`；探针后无 `.tmp` 残留；`.data/img` 140 文件（70 图 + 70 json） |
| 正常链路 | `GET /api/img?u=…teamlogo/10260.png` → 200、`image/png`、`X-Image-Cache: HIT` |

### SSRF / 路径穿越实测（`curl -sD - -o /dev/null`）

| 输入 `u` | 状态 |
|---|---|
| 缺失 | 400 |
| `http://images.fotmob.com/x.png` | 400 |
| `https://fotmob.com.evil.com/x.png` | 400 |
| `https://evilfotmob.com/x.png` | 400 |
| `https://images.fotmob.com.evil.com/x.png` | 400 |
| `https://fotmob.com@evil.com/x.png` | 400 |
| `file:///etc/passwd` | 400 |
| `https://127.0.0.1/x.png` | 400 |
| punycode 仿冒域 | 400 |
| `https://images.fotmob.com/../etc/passwd` | 502（URL 先规范化为 `/etc/passwd`，上游 404） |
| 合法 teamlogo | 200 |

补充单元级边界：`https://fotmob.com./x.png` → false；`https://FOTMOB.COM` → true；`https://fotmob.com:8443/x.png` → true（**未限制端口**）；`https://user:pass@fotmob.com/x.png` → true；`https://images.fotmob.com@evil.com/x.png` → false；`https://evil.com\@fotmob.com/x.png` → false。未发现可绕过的 host 伪造。

### 客户端安全

`/teams/10260/squad` 的 client chunk `_1fxpzar68t007._.js` 里确实带上了 `imageCache` 模块，但 `node:fs` **仅**作为 `process.getBuiltinModule("node:fs/promises")` 的字符串实参出现，无静态 `node:` import；`localImage` 在浏览器安全。**副作用**：419 行服务端模块 + Next 的 process polyfill 被打进 client bundle（体积浪费），建议把 `localImage` / `isCacheableImageUrl` 拆到纯字符串模块。

### 加固项（记录）

1. `lib/imageCache.ts:325` `redirect:"follow"`，`:343` 才校验 `res.url` → 出站请求已发出（盲 SSRF）。仅当 `fotmob.com` 子域被控时可利用，风险低；建议 `redirect:"manual"` 或 `"error"`。
2. `app/api/img/route.ts:32-40` 未加 `X-Content-Type-Options: nosniff`，且原样回传 `image/svg+xml`；同源内联 SVG 有理论 XSS 面（内容仍只来自 fotmob.com）。
3. `countryFlag`（`lib/fotmob.ts:120`）指向的 `…/flags/<ccode>.svg` 上游对 eng/esp/ger/ita/fra/bra/arg/por/ned **全部 403**（`.png` 也 403）。改动前直链就是 403（非本轮回归），但本轮把它变成「服务端拉取 → 502 → 每次一条 `console.warn`」；`/referees/1` 页面仍 200，只是旗帜图裂。需单独找正确上游路径，不建议在本轮硬修。

---

## D. 主 Agent 接入 — FAIL

### 已验证 OK

- `/teams/10260/squad`：HTTP 200、85427 bytes，HTML 内 35 个 `/api/img` 引用；球员名中文正常（达洛特/梅努/希顿/芒特/马奎尔），**无乱码**（三个页面 U+FFFD 计数均为 0）。
- `/players/961995` → `<title>萨卡 — 球员资料与数据 · 一个足球</title>`；`701154` 姆巴佩；`1467236` 亚马尔。
- `/api/img` 只 fetch `images.fotmob.com`，**不会请求自身**；SSR HTML 中的 `/api/img` 由浏览器再请求，无循环。
- `lib/fotmob.ts:105-123` 四个 helper 均走 `localImage`；服务端组件里 `localImage` 不会触发 `node:fs` 的静态依赖。
- 空值：`zhPlayer("")` → `""`，调用方 `zhPlayer(x ?? "") || "未知球员"` 有兜底，无崩溃。

### FAIL 项

| # | 位置 | 复现 | 期望 | 实际 |
|---|---|---|---|---|
| D-1 | `components/team/TeamStatsPanel.tsx:207` | `curl -s http://localhost:3000/teams/10260/stats \| python3 -c 'import sys,re;h=re.sub(r"<script.*?</script>","",sys.stdin.read(),flags=re.S);print(re.sub(r"<[^>]+>"," ",h).count("Diogo Dalot"))'` | `0`（可见文本应为「达洛特」） | `1`；同文件 `:205` 只改了下发给 `PlayerAvatar` 的 name，可见 `<span>{r.name}</span>` 未改 |
| D-2 | `components/team/TeamTransfersPanel.tsx:85` | 同上，URL 换 `/teams/10260/transfers`、关键字 `Kobbie Mainoo` | `0` | `1`；`:83` 同样只改了 avatar |
| D-3 | `components/match/LineupPanel.tsx:124` | 点击切 EN（写 `localStorage["fm-lang"]="en"`）后看伤停名单；curl 无法复现（语言只在客户端） | 显示英文名 | `zhPlayer(p.name)` 未传 `lang`，恒中文 |
| D-4 | `app/players/[id]/[[...tab]]/page.tsx:89,116` | `curl -s http://localhost:3000/players/961995 \| grep -o '<title>[^<]*'` | EN 模式应为 `Bukayo Saka …` | 恒为 `<title>萨卡 …`（server component 无 `lang`；`lib/i18n.tsx:164` 语言存 `localStorage`，服务端读不到） |
| D-5 | `components/match/EventTimeline.tsx:64-67` | 打开一场含换人的比赛（zh 模式）看时间线；curl 需先找比赛 id，未取 | 换人双方均中文 | `swapNames = names.join(" / ")` 后整体丢给 `zhPlayer`，词典永不命中 → 换人事件仍英文 |

D-1/D-2 是本轮最直接的「改了但没生效」：两个面板是 server component（被 `app/teams/[id]/[[...tab]]/page.tsx:200,206` 引用），确实读不到 lang，但**可见文本至少应 `zhPlayer(...)`**，与 avatar 保持一致。D-3 是一行能修的 lang 透传；D-4/D-5 属一致性/边角，可本轮或下轮修。

---

## 必须修（按严重度）

| 优先级 | 位置 | 问题 | 修法 |
|---|---|---|---|
| **P1** | `components/team/TeamStatsPanel.tsx:207`、`components/team/TeamTransfersPanel.tsx:85` | 「数据」「转会」Tab 可见球员名仍英文，与阵容页不一致（D-1/D-2） | `<span>{zhPlayer(r.name)}</span>` / `<span>{zhPlayer(t.name)}</span>` |
| **P2** | `lib/db.ts:491` | `transaction` 接受 async 回调 → 立即 COMMIT + unhandledRejection 崩进程（A-1） | 类型上禁止 Promise 返回值，或运行时检测后 throw（当前无 async 调用方） |
| **P2** | `components/match/LineupPanel.tsx:124` | 伤停名单未传 `lang`，EN 模式仍中文（D-3） | 该组件在 client 内，取 `useI18n().lang` 传入 |
| **P3** | `components/match/EventTimeline.tsx:64-67` | 换人事件名拼接后翻译，永不命中（D-5） | 对每个名字分别 `zhPlayer` 后再 `join(" / ")` |

## 可接受但记录

1. `lib/imageCache.ts:325` `redirect:"follow"` + 事后校验 → 盲 SSRF 面（需 fotmob 子域被控）；建议 `manual`/`error`。
2. `/api/img` 响应缺 `nosniff`，允许 `image/svg+xml` 同源内联（理论 XSS，内容源受白名单限制）。
3. `lib/fotmob.ts` 引入 `imageCache` 后，419 行服务端模块 + process polyfill 进入 client bundle；建议拆 `localImage`/`isCacheableImageUrl` 到纯模块。
4. `upsertEvent` 未把 null 归一为 0（`lib/db.ts:428`），只在 `db/schema.sql:63-67` 与文档里约定；入库层落地时必须兑现。
5. `.gitignore` 新增 `.data/`：词典源数据 `.data/players-top5.json` 与抓取脚本未入库，`zh-dict-stats.mjs` 在干净 clone 上无法复跑（词典本身已提交，页面不受影响）。
6. 白名单放行任意端口与 userinfo（`fotmob.com:8443`、`user:pass@fotmob.com`）；host 仍受控，风险低。
7. `countryFlag` 上游 403（pre-existing）：referee 页旗帜裂 + `/api/img` 502 日志噪音；需单独修上游 URL。
8. 球员页 H1/`<title>` 恒中文（server component + localStorage 语言）；中文优先产品可接受，但与 EN 模式不一致。
9. `LineupPanel` 位置图名字用 `label.split(" ").slice(-1)[0]`：中文名无空格 → 52px 内显示全名被截断；英文显示姓氏。
10. 词典覆盖率 67.7% 是「只收有通行译名」的刻意结果；未收录大牌均不在 2026/27 名单。
11. 词典 key 必须与上游逐字符一致（重音/Jr./缩写），上游改名即回退英文；这是既定权衡。
12. `docs/round-5/01-db.md` 中「要清空字段需直接 SQL」略过时（空串即可覆盖），不影响使用。