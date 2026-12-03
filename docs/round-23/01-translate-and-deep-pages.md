# Round 23：翻译系统升级 + 深层页面/手机端修复

## 一、翻译系统升级（智谱 GLM-4-Flash 主力 + B 站小模型降级）

### 结构
| 模块 | 作用 |
| --- | --- |
| `lib/translateConfig.ts` | 读取 `ZHIPU_API_KEY` / `ZHIPU_MODEL` / `TRANSLATE_TIMEOUT_MS`；`redactKey()` 只允许日志输出首尾各 4 位 |
| `lib/footballGlossary.ts` | 约 30 条足球术语/绰号（Atleti→马竞、The Reds→红军、Bodø/Glimt→博德闪耀…），`matchGlossaryForText()` 只把**本文实际命中**的词条注入 Prompt，避免静态大词典串台 |
| `lib/translateGuard.ts` | `preCleanEn()`：`(W1 D2 L3)`→`（1胜2平3负）`、清 `[Viking]` 抓取残留；`postCleanZh()`：叠字勘误、引号成对、CJK 空格、拉丁粘连；`inspectTranslation()`：段落数/空段/成句英文/W-D-L 残留/引号奇偶/方括号/拉丁泄漏 7 项质检 |
| `lib/translate.ts` | 新增 `{kind:"zhipu"}` Provider；`translateArticle()` 一次请求翻译整篇 `{title, paragraphs}`，质检失败把 `reasons` 回传重试 1 次，仍失败则 `postCleanZh()` 收尾；智谱未配 Key/超时/429/异常时自动降级原 B 站逐段通道 |
| `app/article/page.tsx`、`app/api/news/prefetch/route.ts` | 标题+正文改为整篇一次翻译并落库（避免拆开调用导致译名分裂、重复耗额） |
| `app/api/news/retranslate/route.ts` + `scripts/retranslate-recent.sh` | 本机专用重译（仅 127.0.0.1/localhost），逐批输出新旧对照 |

### 超时
首版 `TRANSLATE_TIMEOUT_MS=20000` 在生产长文上会 20s 超时误降级（实测 `provider=index ms=29724`）。
现改为：默认 **45s**，文章页 45s、预取与重译 60s；本地与服务器 `.env.local` 均 `TRANSLATE_TIMEOUT_MS=45000`。
改后生产长文实测 `provider=zhipu ms=34583`。

### 密钥安全
- `ZHIPU_API_KEY` 只写本地与服务器 `.env.local`（`-rw-------`，600），`.gitignore` 已忽略 `.env*`。
- `.env.example` 只保留占位 `ZHIPU_API_KEY=`、`ZHIPU_MODEL=glm-4-flash-250414`、`TRANSLATE_TIMEOUT_MS=45000`。
- 对 `ZHIPU_API_KEY` 前缀做 `git grep` 检查零命中（仓库内不出现任何密钥片段）。

### 验证
- 本地：`/api/news/retranslate?limit=2&dry=1` → `provider=zhipu`、17.3s / 14.9s，标题中文化。
- 生产：`provider=zhipu`、`ms=34583`；服务器直连智谱 `HTTP 200 / 0.76s`。
- 降级：`ZHIPU_API_KEY=` 空启动 → `provider=index`、`ms=2345`，无 Key 也能出中文。
- 段落对齐：原文/译文 12/12；`W/D/L` 残留 0、纯英文段落 0、方括号残留 0。

## 二、深层页面（6 项）

| 页面 | 修复 |
| --- | --- |
| `/all-leagues` | 新增 `lib/countryFlagEmoji.ts`（FIFA 三字码→国旗，94 国全覆盖）；国家级按钮加国旗 + 悬停底色；联赛行 `hv-line`（悬停不再变浅灰）+ 图标底色占位；两列改 CSS columns 消除展开后留白；`zhNames` 补联合会前缀/通用词（`UEFA Youth League`→欧足联青年联赛）、`Baller League`→球星联赛 |
| `/favourites` | 本地保存的英文队名实时转中文；整行 `hv-line` 悬停（含移除按钮，不裁切）；空状态按钮强制白字；新增「关注球队的近期赛程」聚合卡片（新接口 `/api/favourites/fixtures`，10 天窗口、最多 12 场） |
| `/compare` | 行间新增中间双色对比条（左蓝右酒红）；修复一侧为「—」时另一侧不高亮；整行 `hv-line` 悬停；数值保持 `tabular-nums` |
| `/teams/8456/overview` | 复核后**无需改代码**：`fixtures.allFixtures.fixtures[].status.utcTime` 与 `overview.fixtureDifficulty.fixtures[].matchDateUtc` 对同一场（matchId 5795525）都是 `2026-11-29T16:30:00Z`，生产两处均显示「11月30日 00:30」 |
| `/settings` | 新增「反馈与联系」区块（`#feedback`）：帮助中心、`mailto:feedback@bwin369.fun`；`/faq` 的「联系我们」直达该区块 |

### 生产实测
- `/all-leagues`：95 个国家 / 431 条联赛 / 94 面国旗；仅美国 4 条品牌缩写保留拉丁（`USL冠军联赛`、`USL甲级联赛`、`NISA联赛`、`USL杯`）。
- `/favourites`：注入 2 支关注球队后渲染「曼城 / 阿森纳 / 移除」+「关注球队的近期赛程：11月30日 阿森纳 vs 曼城 00:30；12月3日 曼城 vs 利兹联 03:30；12月3日 布伦特福德 vs 阿森纳 04:15」。
- `/compare?p1=1071179&p2=955406`：41 行数据、16 条双色对比条、行悬停 `hv-line` 生效、单边高亮 `rgb(95,146,232)`。
- `/settings`：`#feedback` 锚点、mailto、FAQ 链接均存在。

## 三、手机端 390×844 巡检

Electron 探针 10 个页面：`/`、`/leagues/47/overview`、`/leagues/47/table`、`/match/5795521/lineups`、`/teams/9847/overview`、`/players/737066`、`/lineup-builder`、`/compare`、`/favourites`、`/all-leagues`。

- `documentElement.scrollWidth - innerWidth = -15px`（全部零横向溢出），越界元素 0。
- 宽表格在容器内 `overflow-x:auto` 滚动，不撑破页面。
- `/lineup-builder`：11 个 `.lb-node-name` 重叠 0、被裁 0、拉丁残留 0。
- 底部导航 58px，`app/layout.tsx` 的 `<main>` 在移动端 `pb-24`（96px），页脚不被遮挡。

## 四、构建与部署

- 本地构建：`rm -rf .next && NODE_OPTIONS=--max-old-space-size=3000 ./node_modules/.bin/next build`
- 部署：`bash scripts/deploy.sh --local-build`（push 源码 → rsync `.next` → 清 `of_html` → pm2 restart → 校验远端 BUILD_ID）
- 提交：`f682b26`（12 项主体）→ `d6eeb86`（翻译超时修复）；生产 BUILD_ID `R7TPSgcf5RR1AcrWX0gtZ`。
- 门禁：本地 **38/38（70.8s）**、生产 **38/38（74.4s）**。

## 五、已知限制

- `/compare` 的对比条只在「两侧都有数字」时绘制（41 行中 16 行满足），缺数据行保持文字对比。
- 美国 4 条联赛名保留品牌缩写（USL/NISA），属中文媒体通行写法。
- 智谱长文翻译约 30–35s，首次打开未缓存的文章会有等待（预取任务已覆盖热门新闻）。

## 六、译文抽检与质量加固（上线后复检）

### 批量重译（最新 20 篇，服务器本机执行）
- `provider` 分布：智谱 **15** 条 / B 站降级 **5** 条，失败 **0**，标题变化 **17**。
- 结论：主力通道稳定，长文（>60s）会自动降级到 B 站，不会出现空标题或英文原文。

### 抽检发现的 3 个质量问题与修复
| 原文 | 修复前 | 修复后 |
| --- | --- | --- |
| `Como 1-0 AEK Athens: Milla stunner spares Da Cunha's penalty miss` | `como 1-0 阿埃科斯`（丢信息 + 小写英文） | `科莫1-0雅典：米拉绝杀救主邓卡恩点球偏出` |
| `'Almost'—Jose Mourinho Sounds Alarms With Jude Bellingham Injury Admission` | `'差点'—穆里尼奥就 Jude Bellingham 伤情发出警告`（拉丁残留 + 单引号） | `「几乎」—穆里尼奥透露贝林厄姆伤情引发担忧` |
| `Arsenal Player Ratings vs. Borussia Dortmund: Gunners Endure Rare League Phase Blip` | `…枪手罕见联赛阶段不胜`（blip 误译） | `…多特蒙德主场逼平枪手，联赛阶段遭遇罕见波折` |

加固内容：
1. `inspectTranslation()` 新增 4 条标题级校验（单引号、疑似未翻译小写英文、原文长而译文过短、原文含比分而译文丢比分）与段落级小写英文检查；不通过时把 reasons 回灌智谱重译 1 次。
2. `lib/footballGlossary.ts` 扩充 20 条球队/教练/球员条目（科莫、雷克瑟姆、贝林厄姆、穆里尼奥、哲凯赖什、奥利塞、孔帕尼、谢尔基等），命中才注入，避免串台。
3. `ARTICLE_SYSTEM_PROMPT` 增加第 9/10 条：标题必须完整（比分/进球者/原因）、队名必须汉化且禁止小写英文。
4. `/api/news/retranslate` 支持 `?key=<sha1>` 单篇复核。

### 复测（新引擎，生产实测）
- 科莫：`provider=zhipu 22.1s`，标题完整、无拉丁残留。
- 穆里尼奥/贝林厄姆：`provider=zhipu 18.2s`，人名统一为「贝林厄姆」。
- 阿森纳评分：`provider=zhipu 74.8s`（触发一次质检重试），语义正确。

### 仍存在的已知限制
- 极少数球队译名（如 `Milla`）按音译处理，可能与人名库通行译法有出入，后续在术语库持续补条目即可。
- 智谱长文偶发超过 60s 会降级 B 站（结果仍为中文，只是风格略有差异）。
