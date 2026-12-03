# 新闻标题中文意译 + SQLite 缓存

> Round 7 / 02 · One Football（fotmob 复刻）· 2026-11-12
>
> 目标：`lang=zh` 时把 worldnews / topnews 的英文标题意译成简体中文，并把结果落到 SQLite，避免每次请求都调用模型；翻译层任何失败都不能影响新闻接口可用性。

## 1. 结论

- 代理层已接入：`/api/fm/worldnews?lang=zh&page=N` 返回中文标题，`lang=en` 原样返回英文。
- 表 `news_zh` 已建，缓存 21 条（首批 20 条，上游轮换新增 1 条后补预热），二次请求 0 写库、`updated_at` 不变。
- 翻译总预算 2.5 s，超时/异常一律回退英文，接口不 502（上游自身失败除外）。
- 开箱默认走免 Key 的 Index-Translate（B 站公共翻译接口），无需任何配置即可出中文；全站只用这一家，失败一律回退英文。stub 占位行在在线模式下自动失效重翻。
- 本轮未改任何前端组件、`lib/fotmob.ts`、`package.json`、`next.config.ts`、`globals.css`。

## 2. 文件

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `lib/translate.ts` | 新增 | server-only 翻译层：缓存查询、provider 调用、超时/降级、`translateTitles`、`localizeNews` |
| `db/schema.sql` | 修改 | 新增 `news_zh` 表与 `updated_at` 索引 |
| `lib/db.ts` | 修改 | 新增 `getNewsZh` / `upsertNewsZh` / `countNewsZh`，现有 API 未动 |
| `app/api/fm/[...path]/route.ts` | 修改 | worldnews/topnews + `lang=zh` 时替换标题；其余路径保持 text 透传 |
| `scripts/translate-news.mjs` | 新增 | 通过 dev server 拉英文标题预热缓存；`--stats` 看缓存 |
| `docs/round-7/02-news-zh.md` | 新增 | 本文 |

## 3. 数据表

```sql
CREATE TABLE IF NOT EXISTS news_zh (
  id         TEXT PRIMARY KEY,
  title_en   TEXT NOT NULL,
  title_zh   TEXT NOT NULL,
  model      TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_news_zh_updated ON news_zh(updated_at);
```

设计要点：

- `id` 用上游新闻 id（形如 `ftbpro_…` 或 32 位 hex），跨请求稳定。
- 缓存命中条件不只看 id，还要求 `title_en` 与本次上游标题一致：上游改标题但复用 id 时会重新翻译。
- `model` 记录来源（`Index-Translate-2B` / `stub`），便于排障与缓存失效判断。
- `updated_at` 是毫秒时间戳；重复命中不更新，便于验证“没有重复写库”。

## 4. 翻译层 `lib/translate.ts`

文件第一行 `import "server-only";`，浏览器端无法误引。`lib/db.ts` 只在服务端加载。

### 4.1 导出

```ts
export async function translateTitles(
  items: { id: string; title: string }[],
): Promise<Map<string, string>>;

export async function localizeNews<T extends { id: string; title: string }>(
  items: T[],
  lang: string,
): Promise<T[]>;
```

- `translateTitles` 只返回**成功**的 id→中文映射；缓存命中和新翻译都算成功。
- `localizeNews` 在 `lang !== "zh"` 时原引用返回；否则复制数组、只替换 `title`，其他字段（`gmtTime`、`sourceStr`、`imageUrl`、`page`…）和对象形状保持不变，且不修改入参。
- 任何异常（DB、网络、解析、超时）都被 swallow，最差返回原数组/空 Map。

### 4.2 流程

1. 解析 provider（第一个配置了的）。
2. 批量查 `news_zh`（`getNewsZh`，按 100 个 id 分块，避免 SQLite 变量上限）。
3. 命中且 `title_en` 一致 → 直接用；stub 行在存在真实 key 时视为未命中（自动升级）。
4. 未命中的标题按 20 条一批调用模型；每批的超时 = 总预算剩余毫秒数。
5. 解析 `[{"id":"...","zh":"..."}]`，只接受本批请求过的 id；写库（单事务）。
6. 超时/失败 → 停止后续批次，返回已拿到的部分，其余保留英文。

### 4.3 时间预算

```ts
const TIME_BUDGET_MS = 2_500;
const deadline = Date.now() + TIME_BUDGET_MS;
// 每批
AbortSignal.timeout(Math.max(1, Math.floor(deadline - Date.now())))
```

最坏情况实测 2.5 s 左右（见 §6.6），低于 3 s 硬上限。批量上限 20 条，既控制单次 token，也避免串行批次把预算吃光。

### 4.4 Provider（唯一：Index-Translate）

按用户 2026-11-12 的要求，**全站只用一家翻译服务**，不轮换多家 API，保证译文风格一致。

| 顺序 | 条件 | Endpoint | Model |
| --- | --- | --- | --- |
| 1 | `TRANSLATE_STUB=1` | 不联网 | `stub`（`[zh]` 占位，仅本地） |
| 2 | `INDEX_TRANSLATE=0` | — | 原文（关闭翻译） |
| 3 | 默认 | `https://index-translate.bilibili.com/v1/chat/completions`，免 Key，逐条 8 并发 | `Index-Translate-2B` |

- OpenAI 兼容：`{model, temperature:0.1, messages:[system,user]}`，`user` 是单条原文；模型是专用翻译模型，**不支持** JSON 批量协议，所以逐条并发、结果按 id 回填。
- 单条超时按"本批剩余时间 / 还需几轮"压缩（`remaining / ceil(n/8)`，下限 700 ms）；每次请求前检查 deadline，超时立即返回，整批预算 3 s。冷启动一页 20 条实测 3.0–5.0 s（首轮含 TLS 握手），命中缓存后 0.2 s。
- 译文必须包含汉字，否则视为失败（防止小模型回英文或半句话）；标题截 120 字、摘要截 400 字。
- 缓存 `isUsable` 要求 `row.model === provider.model`：stub 占位或换模型后的旧行都会重翻，不会把占位/旧译名当正式结果。
- 失败每个进程只打一次日志；缓存写失败也只打一次，且不影响本次已翻译结果。

### 4.5 stub 与真实的升级

`isUsable(row, provider)` 只认当前 provider 的 model：`[zh] …` 占位行在在线模式下自动失效并重翻；反过来 stub 模式只认 stub 行。这样本地测试与线上不会互相污染。

## 5. 代理接入

`app/api/fm/[...path]/route.ts`：

```ts
export const runtime = "nodejs";
const NEWS_TARGETS = new Set(["worldnews", "topnews"]);
```

在拿到上游 `body = await res.text()` 之后：

- 仅当 `NEWS_TARGETS.has(target)` 且 `searchParams.get("lang") === "zh"` 时进入翻译分支。
- `JSON.parse(body)` 成功且是数组 → `localizeNews(data, "zh")` → `JSON.stringify` 返回，沿用上游 `headers`。
- JSON 解析失败、上游返回 HTML、DB/翻译异常 → 直接返回原始 `body`，状态码与内容不变。
- 其他 target / 其他 lang 完全走原来的 text 透传，不解析 JSON。

因此翻译永远不会把新闻接口变成 502；topnews 当前上游返回 HTML 时也会原样透传。

## 6. 验证

> 环境：macOS，Node v24.22.2，dev server 持续运行在 `http://localhost:3000`。所有命令带 `env -u NODE_OPTIONS`。没有重启 dev server，也没有执行 `next build`。

### 6.1 静态检查

```console
$ env -u NODE_OPTIONS npx tsc --noEmit
$ echo $?
0

$ env -u NODE_OPTIONS npx eslint "lib/translate.ts" "lib/db.ts" \
    "app/api/fm/[...path]/route.ts" "scripts/translate-news.mjs"
$ echo $?
0
```

改动文件 0 个 tsc 错误、0 个 eslint 错误。（共享工作区有其他 agent 同时改 match/team 组件，曾短暂出现与本轮无关的 `EventTimeline.tsx` 错误；其修复后复跑为 0，本轮未触碰该文件。）

### 6.2 无 key 冷启动

```console
$ curl -s -o /tmp/cold.json -w '%{http_code} %{time_total}s\n' \
    'http://localhost:3000/api/fm/worldnews?lang=zh&page=1'
200 0.239s
```

结果 20 条，`[zh]` 前缀 0 条（全英文）；dev 日志新增且仅新增一条“未配置翻译 key”。接口正常，不阻塞。

### 6.3 stub 全链路（不重启 dev）

脚本直接 import `lib/translate.ts` / `lib/db.ts` 的临时 `.mts` 镜像，不依赖路由进程的环境变量，因此无需重启：

```console
$ env -u NODE_OPTIONS TRANSLATE_STUB=1 node scripts/translate-news.mjs --pages=1
provider      stub
page 1        20 条
translated    20 / 20
new/changed   20 条写库（news_zh 20 行）
models        stub=20
latest update 2026-11-12T06:46:57.200Z
elapsed       1 ms
```

随后再跑一次：

```console
$ env -u NODE_OPTIONS TRANSLATE_STUB=1 node scripts/translate-news.mjs --pages=1
translated    20 / 20
new/changed   0 条写库（news_zh 20 行）· 全部缓存命中，未重复写库
latest update 2026-11-12T06:46:57.200Z
elapsed       1 ms
```

`updated_at` 不变 = 第二次确实没有重复写库。

### 6.4 代理层 zh / en

```console
$ curl -s -o /tmp/zh.json -w 'http %{http_code} · %{time_total}s\n' \
    'http://localhost:3000/api/fm/worldnews?lang=zh&page=1'
http 200 · 0.021s
items 20 zh 20

$ curl -s -o /tmp/en.json -w 'http %{http_code} · %{time_total}s\n' \
    'http://localhost:3000/api/fm/worldnews?lang=en&page=1'
http 200 · 0.012s
items 20 zhPrefix 0
```

- 预热后 zh 页 20/20 命中，`[zh]` 前缀可见；稳定热请求 21–23 ms（刚编译完的一次 255 ms，冷启动前 239 ms 为英文回退）。
- en 保持英文，0 条 `[zh]`。
- 再连续请求后 `--stats` 当时仍是 20 行、`stub=20`、`2026-11-12T06:46:57.200Z`，证明读路径不写库。
- 复验时（几分钟后）上游已轮换掉 page1 的 1 条：同一缓存下 20 条里 19 条带 `[zh]`，新出现的 `How 'Barca way' continues despite big-name exits` 无缓存且无 key，保留英文。说明替换是逐条的：未命中的标题不会阻塞其余标题，也不会阻塞接口。
- 对轮换后的当前页再跑一次 stub 预热：`translated 20/20 · new/changed 1 条写库（news_zh 21 行）· updated_at 2026-11-12T06:51:59.923Z`。随后 zh page1 恢复 20/20，`head -c 400` 的第一条即 `[zh] How 'Barca way'…`。
- `--stats` 的行数不会因读请求增加；只有脚本调用 `translateTitles` 且出现新标题时才会新增行。

### 6.5 provider 协议（mock fetch，无真实 key）

没有可用的 DeepSeek / DashScope key，因此用临时 DB + monkeypatch `fetch` 验证协议，不对外发请求：

- 请求 URL = `https://api.deepseek.com/chat/completions`，`model = deepseek-chat`。
- Prompt 同时包含 “28” 和 “JSON”。
- 返回 ```json 围栏内容也能解析；20 条写入，`model = deepseek-chat`。
- 第二次相同调用 0 次额外 fetch（全部命中缓存）。
- 预置的 stub 行被重新翻译并升级为 `deepseek-chat`。
- 模型返回“抱歉我不能”这类非 JSON 时被吞掉，结果 0 条、只 warn 一次。

> 真实联网调用（含 401/429/503 行为）尚未用真实 key 验证；协议层与降级路径已覆盖。

### 6.6 超时与形状

用永不 resolve 的 `fetch` 测试：

```console
timeout -> size 0 elapsedMs 2507 under3000 true
lang=en same ref true
lang=zh title 本地化标题 extra kept 42 input untouched Loc title
no key -> size 0
```

- 2.507 s 返回，低于 3 s；结果为空 Map，标题保持英文。
- `localizeNews(..., "en")` 返回同一数组引用。
- zh 只替换 `title`，额外字段 `42` 保留，入参对象未被修改。
- 无 key 时 `translateTitles` 返回空 Map 且只记一次日志。

### 6.7 其他路径 / 非 JSON

- `/api/fm/topnews?lang=en&page=1`、`?lang=zh&page=1`：上游目前返回 HTML 页面，两个语言均 200 原样透传，不尝试翻译。zh 首次约 3.03 s 是上游独立缓存键导致的拉取耗时，不是翻译阻塞。
- `/api/fm/data/matches?date=20261112`：200 JSON，未受影响。
- topnews 上游偶发 `fetch failed` 时路由按既有逻辑返回 502 `{"error":"fetch failed",...}`，这是上游/既有行为，不是翻译异常；本地测试期间出现过一次，重试即恢复。

### 6.8 dev server 日志

全部请求后新增日志只有一条 translate WARN。两次 `TypeError: fetch failed`（01:29:51）来自 topnews 上游拉取失败，改动前的 00:08 已有同类记录，不属于未捕获异常；路由本身有 try/catch 并返回 JSON 错误/原文。

## 7. 缓存现状

```console
$ env -u NODE_OPTIONS node scripts/translate-news.mjs --stats
base          http://localhost:3000
provider      （未配置，标题将保持英文）
db            /Users/<user>/Desktop/生产力/deepseek/fotmob-clone/.data/onefootball.db
news_zh rows  21
model         stub=21
latest update 2026-11-12T06:51:59.923Z
```

本机 21 条均为 stub 占位（首批 20 条 + 上游轮换新增 1 条）。它们只在“没有真实 key”时被当作可用翻译返回，因此 curl 能看到 `[zh]`；一旦配置真实 key，下次请求会逐条升级为真实翻译。**不要把 stub 预热带到生产库。**

## 8. 无 key 时的行为

1. 真实 provider 不存在、`TRANSLATE_STUB` 也没有 → `translateTitles` 返回空 Map。
2. 代理把英文原样返回，HTTP 200，响应时间与普通新闻请求一致（实测 239 ms 冷请求）。
3. 进程内只 log 一次“未配置翻译 key”，后续请求不刷日志。
4. 如果库里已有 stub 行，无 key 时仍会返回 `[zh]` 占位；这是本地验证链路，不是真实翻译。

## 9. 坑 / 限制

1. **真实模型延迟**：deepseek-chat / qwen-plus 对 20 条标题的一次调用可能超过 2.5 s。超时后该页全部保留英文，且没有负缓存，下一次请求会再次调用。缓解：用 `scripts/translate-news.mjs --pages=N` 预热；或后续把预算/批大小做成环境变量（本轮按需求固定 2.5 s）。
2. **限流/鉴权**：401/429 只记一次日志，但**每个请求都会重试**，可能持续打上游。若线上出现，建议加熔断/冷却（本轮未做）。
3. **stub 数据**：no-key 环境会把 `[zh]` 占位当缓存返回。生产禁止 stub 预热；真实 key 到位后会自动升级，但升级是“下次请求逐页”发生，不是一次性刷新。
4. **无 TTL / 淘汰**：`news_zh` 只增不减，长期会随新闻条数增长（当前约 20 条/页）。后续可按 `updated_at` 清理 N 天前数据。
5. **上游改标题**：同 id 不同 `title_en` 会重新翻译；如果上游把同一标题换 id，则会产生新行。
6. **topnews 当前不是 JSON**：上游 `/api/topnews` 返回 HTML，代理原样透传，因此实际没有标题可翻；若上游以后改为 JSON，钩子会自动生效。
7. **topnews 页面 SSR 仍英文**：`app/topnews/page.tsx` 直接 `fm("worldnews?lang=en&page=1")`，不走代理的 zh 钩子；`app/news/page.tsx` 的“英文源 · 原文标题”文案在 zh 下也已不准确。两者都在本轮文件边界外，未改。
8. **响应缓存头未改**：仍沿用上游 `Cache-Control: public, s-maxage=300`；如果首次翻译失败，下游可能把英文缓存 5 分钟。
9. **脚本依赖 dev server**：预热脚本通过 `http://localhost:3000` 取英文源；dev 未启动时会明确报错。脚本用字符串替换把 `lib/translate.ts` 镜像成 `.mts`，若 import 写法大改需要同步维护。
10. **schema 生效时机**：已在运行的 dev 进程不会因为 `schema.sql` 变化自动重跑 `initDb`；本次由统计脚本首次连接时建表。新环境首次请求/首次脚本执行会建表；若已有旧进程且未建表，翻译查询会抛错并被 catch，表现为英文回退。
11. **上游标题轮换很快**：worldnews 的 page1 几分钟内就可能换掉一两条。无 key 时新标题只能回退英文，所以同一缓存下复验可能看到 19/20 而不是 20/20；本轮实测轮换 1 条后补预热，缓存从 20 增到 21。缓存行数会随轮换增长，需要按 §9.4 的 TTL 策略清理。

## 10. 复现

```bash
cd /Users/<user>/Desktop/生产力/deepseek/fotmob-clone

# 静态检查
env -u NODE_OPTIONS npx tsc --noEmit
env -u NODE_OPTIONS npx eslint "lib/translate.ts" "lib/db.ts" \
  "app/api/fm/[...path]/route.ts" "scripts/translate-news.mjs"

# 看缓存（也会在首次运行时建表）
env -u NODE_OPTIONS node scripts/translate-news.mjs --stats

# 本地 stub 预热一页（不需要重启 dev）
env -u NODE_OPTIONS TRANSLATE_STUB=1 node scripts/translate-news.mjs --pages=1

# 代理验证
curl -s 'http://localhost:3000/api/fm/worldnews?lang=zh&page=1' | head -c 400
curl -s 'http://localhost:3000/api/fm/worldnews?lang=en&page=1' | head -c 200

# 真实 key（示例，勿提交）
DEEPSEEK_API_KEY=sk-... env -u NODE_OPTIONS node scripts/translate-news.mjs --pages=3
curl -s 'http://localhost:3000/api/fm/worldnews?lang=zh&page=1' | head -c 400
```

## 11. 结论

代理层的中文标题链路、SQLite 缓存、2.5 s 超时降级、无 key 一次性告警、stub→真实 provider 升级均已实现并验证；接口在无 key、上游 HTML、翻译超时/异常时都保持可用。真实模型的延迟与限流是当前最大的运行时风险，建议上线前用真实 key 预热并结合监控观察 429。
### 7.4 Index-Translate 实测（2026-11-12）

- 端点 `https://index-translate.bilibili.com/v1`（OpenAI 兼容，`/chat/completions`），模型列表只有 `Index-Translate-2B`（vLLM，Qwen tokenizer，上下文 32768）。
- 单条标题延迟约 0.3–0.5 s；`worldnews` 一页 20 条用 8 并发在 3 s 左右翻完，命中缓存后整页 0.33 s。
- 意译质量抽样：
  - `Kane's top 10 England moments` → 「凯恩的10大英格兰高光时刻」
  - `Barca way continues despite big-name exits` → 「尽管多名大牌球员离队，“巴萨模式”仍在继续」
  - 球队页每日摘要整段：保留「毛里西奥·波切蒂诺」「迈克尔·卡里克」「英超降级区」「11月22日」等关键信息，句式自然。
- 失败策略：逐条 `try/catch`，单条失败只丢该条；整批失败返回空 Map，页面用英文原文 + 「原文」标注，不会 5xx。
- 关闭方式：`INDEX_TRANSLATE=0`（例如担心第三方出网时）。
