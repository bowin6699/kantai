# Round 5 · 图片本地缓存（`/api/img`）

> Agent C 交付 · 2026-11-12 12:38（Asia/Shanghai）
> 环境：Next.js 16.4.6（App Router）+ TS strict · Node v24.22.2 · dev server 常驻 `:3000`

## 一、交付文件

| 文件 | 作用 |
|---|---|
| `lib/imageCache.ts` | 缓存核心：URL 白名单、sha256 文件名、磁盘读写、TTL、并发去重、`localImage()` |
| `app/api/img/route.ts` | `GET /api/img?u=…` 路由，400/502 映射与响应头 |
| `scripts/img-smoke.mjs` | 冒烟：真实图片首下 + 二次命中（mtime 不变）+ URL 辅助函数断言 |
| `docs/round-5/03-img.md` | 本文 |

未改动任何边界外文件（`app/api/fm/[...path]/route.ts`、组件、`next.config.ts`、`package.json` 均未碰）。

## 二、路由契约

```
GET /api/img?u=<encodeURIComponent(https://images.fotmob.com/…png)>
```

- **URL 规则**：仅 `https:`；host 必须是 `fotmob.com` 本身或其子域（`*.fotmob.com`，覆盖 `images.fotmob.com`、`www.fotmob.com`）。其他一律 **400**，`u` 缺失也是 400。
- **成功**：`200`，`Content-Type` 取上游原值，`Cache-Control: public, max-age=604800, immutable`；调试头 `X-Image-Cache: HIT|MISS`。
- **失败**：**502**（上游非 2xx、超时、content-type 非 `image/*`、> 5 MB、重定向出白名单、写盘失败），响应体为短文本，`Cache-Control: no-store`；`console.warn` 打一行 `[api/img] 502 for <url>: <reason>`。
- Next 16 的路由处理器默认不缓存，每次请求都读磁盘/命中判断，HTTP 层由上面的 `immutable` 头交给浏览器缓存。

## 三、缓存设计

### 3.1 布局

```
.data/img/
  <sha256(url)>.png|jpg|webp|svg|bin     # 图片本体
  <sha256(url)>.json                     # 元数据边车（contentType/ext/url/fetchedAt）
```

- 扩展名由上游 `Content-Type` 推导：`image/webp→webp`、`image/png→png`、`image/jpeg→jpg`、`image/svg+xml→svg`、其他→`bin`。
- 边车 JSON 保存**原始** content-type：`bin` 类图片（gif/avif 等）命中时仍能原样回 `Content-Type`，不依赖扩展名猜测。无边车的旧文件会按扩展名回退（`bin` 回退为 `application/octet-stream`）。
- 刷新后若 content-type 变化（如 png→webp），会清掉同 hash 的旧扩展名文件，一个 URL 只留一份。

### 3.2 命中 / 未命中

1. `sha256(normalizedUrl)` → 读边车 → 校验文件存在、`0 < size ≤ 5 MiB`、`mtime` 在 **7 天 TTL** 内 → 读文件直接返回（`cached: true`）。
2. 未命中：`fetch` 上游，带项目同款 Chrome UA、`Referer: https://www.fotmob.com/`、`Accept: image/*`、`AbortSignal.timeout(10_000)`。
3. 校验：`res.ok`；最终 `res.url` 仍在白名单（防跳转 SSRF）；content-type media type 以 `image/` 开头；`Content-Length` 预检 + 流式累计双重限制 **5 MiB**（超限即 `reader.cancel()`）。
4. 落盘：先写 `<final>.<pid>.<time>.<nonce>.tmp` 与边车 `.tmp`，再 `rename()` 到最终名；任一步失败只删临时文件，**不会留下半截正式文件**。
5. 返回内存中的同一份字节，`cached: false`。

### 3.3 并发去重

模块级 `Map<url, Promise<CachedImage>>`：同一 URL 的并发请求共享一次下载；Promise settle 后（成功或失败）删除条目。实测 5 个并发请求 = **1 个 MISS + 4 个 HIT**，只产生一个文件。

限制：去重是**进程内**的。多进程部署时同一 URL 可能被并行下载两次，但原子 rename 保证最终文件完整（后写覆盖前写，内容一致）。

## 四、代码接口

```ts
// lib/imageCache.ts
export function localImage(src: string | null | undefined): string;
export function isCacheableImageUrl(raw: string | null | undefined): boolean;
export function fetchAndCache(raw: string): Promise<CachedImage>;

interface CachedImage {
  body: ArrayBuffer;   // 可直接 new Response(body)
  contentType: string; // 上游原值
  size: number;
  cached: boolean;
  filePath: string;
}
```

### 组件接入（主 Agent 负责）

```tsx
import { localImage } from "@/lib/imageCache";

<img src={localImage(player.imageUrl)} alt="" width={24} height={24} />
```

- FotMob 绝对 URL → `/api/img?u=…`；`/icon.svg`、`data:`、非 FotMob 外链**原样返回**（proxy 只收 FotMob，改写外链只会拿到 400）。
- `null`/`undefined` → `""`，与原 `<img src={undefined}>` 行为一致。
- `localImage()` 是纯字符串函数，可安全用于 client component；`fetchAndCache()` 含 Node 文件操作，只能在服务端/脚本里用。
- 为了 client 可导入，模块**没有**顶层 `node:fs` import：缓存函数内部通过 `process.getBuiltinModule("node:fs/promises")` 懒加载（因此运行时要求 **Node ≥ 22.3**；本机 24.22.2 满足）。SHA-256 用 Web Crypto `crypto.subtle`，同样无 Node 依赖。
- `localImage` 不负责 `onError` 兜底；头像 403 等场景仍由各组件的现有 fallback 逻辑处理。

## 五、冒烟与实测

### 5.1 类型检查

```
$ env -u NODE_OPTIONS npx tsc --noEmit
（无输出，exit 0）
```

**TS 错误数：0。**

### 5.2 `node scripts/img-smoke.mjs`

```
IMG_SMOKE_URL https://images.fotmob.com/image_resources/logo/teamlogo/10252.png
IMG_SMOKE_OK type=image/png bytes=9457 mtime=2026-11-12T04:38:37.504Z file=…/.data/img/ab22f7…cc54.png
exit=0
```

脚本断言：`localImage` 的 4 种输入、http/仿冒域/其他域拒绝、首次 `cached=false`、二次 `cached=true`、两次 `mtimeMs` 完全相等、size/content-type 不变；结束时删除自己产生的图片与边车。

> 说明：team 10260 的 `squad.members` 里**没有 `imageUrl` 字段**（已遍历确认），所以脚本取该 payload 中第一个 `imageUrl`（table 里的真实队徽地址），再回退到 `teamlogo/10260.png`。
> stderr 里的 `MODULE_TYPELESS_PACKAGE_JSON` 警告来自 Node 直接加载仓库内 `.ts`（`package.json` 没有 `"type": "module"`，不在本 Agent 文件边界），不影响结果。

### 5.3 路由实测（curl）

| 请求 | 状态 | 字节 | 头 |
|---|---|---|---|
| `…u=…teamlogo/10260.png` 首次 | 200 | 18765 | `content-type: image/png`、`cache-control: public, max-age=604800, immutable`、`x-image-cache: MISS` |
| 同 URL 再次 | 200 | 18765 | `x-image-cache: HIT` |
| `…u=…teamlogo/8678.png`（清缓存后） | 200 | 9598 | `MISS`，随后 `HIT` |
| `u=http://images.fotmob.com/a.png` | 400 | — | — |
| `u=https://example.com/a.png` | 400 | — | — |
| 缺少 `u` | 400 | — | — |
| 上游 403 的球员头像 | 502 | 18 | 无缓存文件、无 `.tmp` 残留 |

### 5.4 并发去重

```
$ seq 1 5 | xargs -P 5 -I{} curl -s -o /dev/null -D - "…u=…teamlogo/8678.png"
5 × 200，其中 x-image-cache: 1 MISS + 4 HIT
```

### 5.5 TTL

把某条目 mtime 改为 8 天前 → 再请求返回 `MISS` 且文件 mtime 刷新为当前时间，证明 7 天过期逻辑生效。

### 5.6 `.data/img` 体积

实测 3 张测试图片 + 3 个边车：**60 KB**（`du -sh`）。冒烟自身产物已清理；剩下的 3 张均为真实队徽，属于正常缓存。`.data/` 已在 `.gitignore`（Agent A 添加）中，不入库。

## 六、已知限制 / 后续

- 无主动淘汰：仅靠 TTL 过期后“读时刷新”，不扫盘删过期文件；按需缓存场景下体积增长缓慢。后续可加 LRU/定时清理。
- 进程内去重，多实例不共享 in-flight Map（磁盘结果仍然一致）。
- 缓存目录相对 `process.cwd()`；dev server / 脚本都须从仓库根启动（`img-smoke.mjs` 会自行 `chdir` 到仓库根，避免在别处执行时写错目录）。
- 安全：文件名只由 sha256 生成，不接受用户路径；URL 校验 + 跳转后再校验 host；5 MB/10 s 双上限。