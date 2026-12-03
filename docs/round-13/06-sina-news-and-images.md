# 13-06 新浪体育中文资讯源 + 新闻封面同源代理

日期：2026-11-18　提交：`feat(news): 接入新浪体育中文足球资讯源…`、`fix(news): 新闻封面统一走 /api/img 同源代理…`

## 1. 为什么要接中文源

FotMob 只有英文新闻，机器翻译能读但「中文母语内容」一直缺；用户提的差距清单里第 13 项就是「中文源」。
先探测了四家：

| 站点 | 实测结果 |
|---|---|
| 新浪体育 `sports.sina.com.cn` | 200 / 424KB，**可抓** |
| 懂球帝 `www.dongqiudi.com/api/v3/home/news/list` | 403 |
| 懂球帝 `api.dongqiudi.com/v2/home/news` | 404 |
| 虎扑 `www.hupu.com/api/v1/news/list` | 302（跳转，无公开接口） |

结论：先做新浪。

## 2. 抓取方式（关键发现）

新浪栏目页的可见列表是 JS 渲染的（`#feed-content` 是空壳），但**页面尾部有一份给搜索引擎的隐藏列表**：

```html
<div style="display:none!important">
  <ul>
    <li><a href="https://sports.sina.com.cn/china/2026-11-18/doc-inizcexi1254257.shtml">日本男足结束森保一时代 亮点与软肋之外</a></li>
    …
  </ul>
</div>
```

每页约 800 条，按日期倒序。直接正则解析即可，不需要逆向接口。两条硬约束：必须带浏览器 UA；任何异常都只能返回空数组（新闻区块不能把 `/news` 拖崩）。

## 3. 新增文件

- `lib/sources/sina.ts`（265 行）
  - `SinaNewsItem { id, title, url, source: "新浪体育", publishedAt, image?, channel: "国际" | "国内" }`
  - `fetchSinaNews(limit = 24)`：并行抓 `/global/` 与 `/china/`，8s 超时，10 分钟模块级缓存 + inflight 去重，失败返回 `[]`。
  - 只收 `https://sports.sina.com.cn/**/doc-xxxx.shtml` 形式的文章链接，标题 6–80 字、必须含汉字。
- `app/api/news/cn/route.ts`：`GET /api/news/cn?limit=` → `{ items }`，`Cache-Control: public, max-age=300, stale-while-revalidate=600`，limit clamp 1–48。
- `lib/imgSrc.ts`：`remoteImg(src)`，纯字符串函数（不能复用 `lib/imageCache.ts` 的 `localImage()`，那个依赖 `node:fs`，进客户端包会把 node 模块打进去）。

## 4. 改动文件

- `lib/article.ts`：新增 `isSinaUrl()`、`extractSinaArticle()`、`fetchSinaArticle()`；`requestHtml()` 增加可选 `userAgent` 参数（默认行为不变，fotmob/SI 链路未动）。
  - 正文按 div 深度定位 `#artibody` / `.article`，取 `<p>`（10–2000 字），过滤「责任编辑 / 原标题 / 声明 / 新浪网独家 / All Rights Reserved」等噪声。
- `app/article/page.tsx`：`?url=` 与 `?u=` 同义；新浪正文**直出中文**，`body_en = body_zh = JSON.stringify(paragraphs)`，不占翻译预算；失败走原有「正文抓取失败，去原文阅读」降级卡片。
- `app/news/page.tsx`：新增 `SinaNewsSection`，在 fotmob 新闻下方渲染「中文足球资讯 · 新浪体育」，卡片 1 / sm:2 / xl:3 列，链接到站内 `/article?url=…`。
- `lib/imageCache.ts` + `app/news/page.tsx` + `components/extra/NewsFeed.tsx`：新闻封面统一走 `/api/img?u=` 同源代理。
  - 放行主机新增 `images.performgroup.com`、`*.minutemediacdn.com`（fotmob 新闻合作方图床）。
  - 服务端抓取带 UA + Referer + 8s 超时；上游 403/404 回中性占位图（`X-Image-Cache: MISSING`，浏览器缓存 7 天），不再裂图。

## 5. 验收数据

- `fetchSinaNews()`：24 条 / 566ms，二次 0ms；国际 16 / 国内 8；标题示例「日本男足结束森保一时代 亮点与软肋并存」「欧国联升降级一览：北爱尔兰将首次征战A级」。
- 服务器 `/api/news/cn?limit=4` → 200，返回中文条目。
- 服务器 `/article?url=<新浪文章>` → 200 / 0.39s，标题 + 20 处「森保一」正文，无降级；二次访问走 DB 缓存 0.016s。
- `/news` 桌面端图片：裂图 6 张 → **0 张**（同一轮截图 DIAG `failedImgs:0`）。
- 生产门禁 `ACCEPT_BASE=https://onefootball.bwin369.fun node scripts/accept.mjs` → **38/38 exit=0**（54.9s / 55.3s）。

## 6. 已知限制

- 新浪列表页无图 → 中文资讯卡片是纯文字卡（样式与 fotmob 卡片一致，不裂图）。
- 新浪视频类文章没有 `<p>` 正文，走「正文抓取失败，去原文阅读」降级。
- `images2.minutemediacdn.com` 首字节约 2–3s（跨洋），代理有磁盘缓存后二次访问为毫秒级；少数图首访会落到渐变占位（`onError` 兜底），不裂图。
- 懂球帝/虎扑接口不可用，若后续要接需要走 HTML 或第三方镜像。
