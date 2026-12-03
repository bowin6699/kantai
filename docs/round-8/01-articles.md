# 新闻站内阅读：正文抓取 + 中文翻译 + 来源标注

> Round 8 / 01 · One Football（fotmob 复刻）· 2026-11-12
>
> 目标：新闻列表点击不再跳外站，进入 `/article` 站内阅读页；服务端抓取原文正文、翻译成简体中文、落 SQLite 缓存，正文末尾右下角标注来源并保留「阅读原文」。不新增 npm 依赖，不改 `app/page.tsx`、`app/layout.tsx`、`app/globals.css`、`lib/translate.ts`、`components/home/*`、`scripts/accept.mjs`。

## 1. 结论

- `/article?u=<原文URL>&s=<来源>&t=<标题>` 可用：首次抓取 + 翻译 + 落库，二次访问直接读缓存。
- 三条真实来源实测通过：BBC 43 段 / 32 段中文，Sky Sports 21 段 / 21 段中文，FotMob `/news/…` 13 段 / 13 段中文；标题均为中文，页脚有来源和「阅读原文 ↗」。
- 二次访问耗时从 3–9 s 降到 0.02–0.10 s。
- 抓取失败不报错：渲染「正文抓取失败，去原文阅读」降级页，仍保留原文链接。
- `env -u NODE_OPTIONS npx tsc --noEmit` 0 错。

## 2. 文件

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `lib/article.ts` | 新增 | `newsKey` / `extractArticle` / `fetchArticle`；正则解析、SSRF 防护、2 MB 截断、12 s 超时 |
| `db/schema.sql` | 修改 | 追加 `articles` 表（`IF NOT EXISTS`） |
| `lib/db.ts` | 修改 | 追加 `ArticleRow` / `ArticleInput` / `getArticle` / `upsertArticle`，现有导出与签名未动 |
| `app/article/page.tsx` | 新增 | Server Component 阅读页：缓存 → 抓取 → 标题/正文翻译 → 落库 → 渲染；失败降级 |
| `components/extra/NewsFeed.tsx` | 修改 | 新增 `articleHref(item)`，hero 与列表链接改指 `/article`；图片逻辑未动 |
| `docs/round-8/01-articles.md` | 新增 | 本文 |

## 3. 数据表与 DB 层

```sql
CREATE TABLE IF NOT EXISTS articles (
  key        TEXT PRIMARY KEY,   -- sha1(原文 URL)
  url        TEXT NOT NULL,
  source     TEXT,
  title_en   TEXT,
  title_zh   TEXT,
  body_en    TEXT,               -- JSON string[]
  body_zh    TEXT,               -- JSON string[]，与 body_en 逐段对齐
  fetched_at INTEGER
);
```

- `newsKey(url)` 用 `node:crypto` 的 SHA-1 hex；同一 URL（含 query）稳定命中同一行。
- `body_zh[i]` 与 `body_en[i]` 一一对应：翻译成功放中文，失败/超时放英文原文，因此渲染时无需再对齐。
- `upsertArticle` 沿用现有 `ON CONFLICT … DO UPDATE` + `COALESCE` 风格，`NULL` 不覆盖旧值；`fetched_at` 默认 `Date.now()`。
- 缓存命中路径只读 DB，不再发任何网络请求。

## 4. 抓取与解析 `lib/article.ts`

`import "server-only"`，不引入依赖；解析全部用正则。

### 4.1 `extractArticle(html)`

标题优先级：`og:title` → `twitter:title` → `<title>` → `<h1>`。

正文优先级（前一级有合格段落就不降级）：

1. `<article>…</article>` 内 `<p>`；页面有多个 `<article>` 时取合格段落最多的一个，避免顶部小卡片抢先。
2. `[data-component="text-block"]` 容器内 `<p>`（OneFootball 风格，每个段落一个 block）。
3. 全页 `<p>`。

清洗规则：

- 先去掉 `script/style/noscript/template`，防止 Sky 页面内联 JSON 里的 `<\/p>` 被当成正文（实测该段会膨胀到 19 KB）。
- 去注释、剥标签、解码常见实体（`&amp;` `&#39;` `&quot;` `&nbsp;` `&mdash;` 以及数字/十六进制实体），压缩空白。
- 只保留 trim 后 ≥ 60 字符且 ≤ 4000 字符的段落；连续重复段落去重；最多 60 段。
- 空标题返回 `null`，没有合格段落返回 `[]`（`fetchArticle` 据此判失败）。

### 4.2 `fetchArticle(url)`

- 只接受 `http:` / `https:`；拒绝 `localhost`、`*.localhost`、`*.local`、metadata 主机，拒绝 10/8、172.16–31、192.168/16、127/8、169.254/16、100.64/10、组播/保留段、IPv6 回环/ULA/链路本地。
- 十进制/十六进制 IP（`2130706433`、`0x7f000001`）、IPv4 简写（`127.1`）、带前导 0 的八进制写法也拒绝。
- `redirect: "manual"` 逐跳跟最多 4 次，每次重定向重新做上述检查；带浏览器 UA、`Accept: text/html`、12 s `AbortSignal.timeout`。
- 只接受 `content-type` 含 `text/html`；流式读取最多 2 MB，超出即 `cancel`。
- 任何异常、非 2xx、非 HTML、0 段正文都返回 `null`；不把错误抛给页面。

## 5. 阅读页 `/article`

- `searchParams` 在 Next 16 是 Promise，页面 `await` 后读取 `u`（原文 URL）、`s`（来源）、`t`（兜底标题）。
- 流程：`key = newsKey(u)` → `getArticle(key)` 命中且正文非空则直接渲染；否则 `fetchArticle(u)`。
- 抓取失败：降级页「正文抓取失败，去原文阅读」，显示来源与原文按钮；非法 URL 不渲染 `javascript:` 等 href。
- 翻译：
  - 标题 `translateTitles([{ id: key, title }])`，与正文并行。
  - 正文每 8 段一次 `translateParagraphs([{ id: key + ":p" + i, text }])`，最多 32 段，总预算 8 s；超时/失败/空译文逐段回退英文。
  - 翻译层自身的 `news_zh` 缓存继续生效，段落 id 带 `key` 前缀，跨文章不串。
- 成功后 `upsertArticle`（写库失败只 `console.warn`，不影响阅读），再渲染。
- 版式：容器 `max-w-3xl mx-auto px-4 py-8`；标题 `text-[30px] font-extrabold leading-tight`；正文 `text-[17px] leading-[1.9]`、段间距 `mb-5`；顶部来源小字；正文末尾右下角「来源：{source}（可点原文）+ 阅读原文 ↗」。

## 6. 列表入口 `NewsFeed`

`articleHref(item)`：

- `item.page.url` 是相对路径时补成 `https://www.fotmob.com/...`，绝对 URL 原样使用。
- 生成 `/article?u=<encode>&s=<encode>&t=<encode>`；来源缺省 `FotMob`，标题缺省空串。
- 没有 `page.url` 时退回 fotmob 首页，不生成指向空 URL 的阅读页。
- hero 与列表 `<a>` 都改用该函数，并去掉 `target="_blank"`；图片组件与懒加载逻辑未动。

实测 `/topnews` 首屏 20 条链接均为 `/article?u=https%3A%2F%2F…`。

## 7. 实测

命令：`curl --get http://localhost:3000/article --data-urlencode 'u=…' --data-urlencode 's=…'`。段落数按渲染后的 `p.mb-5` 统计，中文段按含汉字统计。

| 来源 | 原文 URL | 段落数 | 中文段 | 首次耗时 | 二次（缓存） |
| --- | --- | ---: | ---: | ---: | ---: |
| BBC Sport | `https://www.bbc.co.uk/sport/football/articles/c64g12w5zpjpo` | 43 | 32 | 9.45 s（含路由首次编译）；编译后再抓同文 3.33 s | 0.099 s |
| Sky Sports | `https://www.skysports.com/football/news/13610251/harry-kane-ballon-dor-winner-set-for-wembley-celebration-of-england-record` | 21 | 21 | 5.48 s | 0.056 s |
| FotMob | `https://www.fotmob.com/news/qq4qpxe22gdd13m6afwji13hp-i-cannot-stand-people-who-lie-de-la-fuente-slams-claims-yamal-privileges` | 13 | 13 | 4.10 s | 0.024 s |

三条均确认：

- `<h1>` 是中文（如「哈里·凯恩为英格兰队贡献的10大经典瞬间，他正为打破出场次数纪录做准备」）。
- 中文正文 ≥ 5 段（32 / 21 / 13）。
- 页脚出现「来源：{source}」与「阅读原文 ↗」。
- SQLite `articles` 行可查，`body_en` / `body_zh` 为 JSON 数组；同一 URL 二次访问不再抓取。

BBC 43 段中只有前 32 段翻译，剩余 11 段保留英文——符合「最多处理 32 段」的预算；Sky/FotMob 段落数未触顶。

## 8. 已知失败源与原因

| 来源 | 现象 | 原因 |
| --- | --- | --- |
| The Analyst（`theanalyst.com/articles/…`） | HTTP 403，降级页 | Cloudflare 人机校验，返回 `Just a moment...`，无正文 |
| SI（fotmob 的 `/embed/news/…`） | HTTP 200 但 0 段合格正文，降级页 | embed 页只有 1 个 `<p>`（壳页面），正文由前端另行加载，静态 HTML 抓不到 |
| 任意 localhost / 私网 / 非 http(s) URL | 降级页，0 网络请求 | SSRF 防护主动拒绝 |
| 非 `text/html` 响应 | 降级页 | `fetchArticle` 只接受 HTML |

失败源统一走降级页，不抛错、不 500；原文链接始终保留（非法协议除外）。

## 9. 验证与约束

- `env -u NODE_OPTIONS npx tsc --noEmit`：0 错。
- 未新增依赖，未使用 `as any`。
- 未运行 `next build`、`scripts/accept.mjs`（由主 Agent 统一跑）。
- 未修改任务边界外的文件。
- 运行中的 dev server 未重启；`articles` 表已对当前 `.data/onefootball.db` 执行 `db/schema.sql` 建表。新进程启动时 `initDb()` 也会自动建表。
## 续翻：每次访问推进一点（主 Agent）

首版正文只翻 32 段，BBC 长文余 11 段英文。改为「渐进式」：

- 去掉 32 段上限，遍历全部段落，仍受 8 s 总预算约束；
- 命中 `news_zh` 缓存的段落几乎零成本，剩余预算自然落到未翻段落；
- 缓存命中路径若发现仍有英文段，用剩余预算续翻并 upsert 合并结果（优先已有中文，其次本轮新译文，最后英文）；
- 下次访问继续，直到全文中文。

实测 BBC 长文（43 段）：一次续翻后 43/43 中文，首访 1.23 s、再访 0.031 s。

## 线上可用性（阿里云实测）

- Sky Sports、The Analyst、FotMob 在服务器上可直连，正文抓取 + 中文翻译全流程正常（Sky 21/21 中文，首访 4.3 s）。
- **BBC 在服务器网络不可达**（`curl` 返回 000，BBC 主站/RSS 均被阻断），因此 BBC 来源的新闻在线上只能降级到「去原文阅读」；本地开发机不受影响。
- 已把降级文案改为说明网络限制，避免用户误以为是本站故障。
