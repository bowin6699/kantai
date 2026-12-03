# Round 7 · 球员中文名：词典优先 + 确定性音译兜底

**结论先说：2824 名回填球员现在 100% 有中文名。** 其中词典命中 1834 人（64.9%），
音译兜底 990 人（35.1%），仍为空 0 人，输出仍是拉丁字母 0 人。音译是纯函数，
无网络、无 IO、无第三方依赖，可以直接被客户端组件引用。

## 1. 改动文件

| 文件 | 动作 | 说明 |
|---|---|---|
| `lib/translit.ts` | 新增 | 确定性音译引擎，导出 `translitName(name: string): string` |
| `lib/zhPlayers.ts` | 修改 | 词典命中优先，未命中调用 `translitName`；补充 13 个亚洲球员词典项 |
| `scripts/zh-coverage.mjs` | 新增 | 用 `node:sqlite` 读 `.data/onefootball.db`，统计覆盖并抽样 |
| `docs/round-7/01-names.md` | 新增 | 本文 |

没有改 `docs/round-7/00-team.md`，没有改 schema，没有回填数据库，也没有 git commit。

## 2. 优先级与调用链

`lib/zhPlayers.ts` 的 `zhPlayer(name, lang?)`：

```ts
if (!name || lang === "en") return name;
return ZH_PLAYERS[name] ?? translitName(name);
```

顺序是固定的：

1. `lang === "en"`：原样返回英文名；
2. `ZH_PLAYERS` 精确命中：用词典（五大联赛 1826 条 + 亚洲球员补充 13 条）；
3. 未命中：`translitName` 音译。

词典是**精确 key**，不做大小写/重音归一化；音译内部会自己做 fold。因此同一个名字
只要词典里有，就一定走词典，不会被音译覆盖。`lib/ingest.ts` 仍然可以在入库时把
`zhPlayer(name, "zh")` 写进 `players.zh_name`，但页面显示不依赖这次回填——这次
`zhPlayer` 的运行时兜底已经生效。

## 3. 引擎设计（`lib/translit.ts`）

### 3.1 纯函数与体积

- 文件约 396 行，只有类型和常量表，没有 `import`、没有 `fs`/`db`/`server-only`；
- 每次调用只做字符串处理，确定性、无随机数、无 `Date`、无网络；
- 表驱动，最长匹配优先；打包进客户端不会拉入服务端代码。

### 3.2 fold：先统一字母，再音译

`fold()` 先 `toLowerCase()`，再按顺序替换特殊字母，最后用 NFD 去掉组合重音：

| 输入 | 归一化 | 例子 |
|---|---|---|
| `é è ê ë` / 其它拉丁重音 | 去重音 | `Mbappé → mbappe` |
| `ø` | `oe` | `Højlund → hoejlund` |
| `å` | `o` | `Haaland` 不受影响 |
| `æ` / `œ` | `ae` / `oe` | `Møller` 类 |
| `ß` | `ss` | `Weiß → weiss` |
| `ł` | `w` | `Łukasz → wukasz` |
| `đ` / `ð` | `d` | `Đorđe → dorde` |
| `þ` | `th` | 北欧/冰岛名 |
| `ñ` | `ny` | `Iñigo → inyigo` |
| `ç` | `q` | `Gonçalo → gonqalo`，再由葡/西/法规则读作 s |
| `ş` | `x` | 土耳其名 |
| `ğ` | 删除 | `Gündoğan → gundoan` |
| `ı` | `i` | 土耳其名 |
| `č ć` / `š` / `ž` | `ch` / `sh` / `zh` | 斯拉夫名 |
| `ãe õe ão` | `aing oing ang` | 葡语鼻化元音 |

撇号 `'` `’` 直接删除：`N'Diaye → ndiaye`、`O'Neil → oneil`。这样 `N'Diaye`
会读成「恩迪亚耶」，而不是把 `N` 当独立字母。

### 3.3 音节表

核心是 22 个声母 × 5 个元音的 CV 表（`c` 单独给 `卡塞西科库`，避免 `co → 克奥`），
再加上：

- 鼻音尾 `n` / `ng`：`guardNasal` 只在后面是元音时拒绝鼻音尾，避免 `Mangas` 被读成「曼加斯」；
- 双元音 `ai ei au ou oi eu`；
- 介音组合 `ia io iu ua ue uo ui`；
- 双写辅音（`ll`、`rr`、`ss`、`tt` 等），并区分词尾/闭音节；
- 常见词块 `sch tsch sh ch th ph qu ck fl fr phl vr vl`、`mann berg sson sen ski ić` 等；
- 语言 overlay：it / es / pt / fr / de / nl / nordic / slavic / tr / ar，按最长匹配覆盖默认英语规则。

`guardClosed` 只作用于“包含元音且以辅音结尾”的规则，不再误伤 `th` 这种纯辅音块，
所以 `Jorthy` 读 `乔尔蒂`，不会读成 `乔尔特赫伊`。

### 3.4 语言识别

`detectLang()` 依次看：

1. 原始字符串里的特殊字母（`ø`、`å`、`ł`、`ğ`、`ı`、`č`、`ş` 等）；
2. 姓氏后缀（`-sson`、`-sen`、`-gaard`、`-ski`、`-ić`、`-ov`、`-enko`、`-zadeh` 等）；
3. 助词（`van`、`von`、`de`、`di`、`dos`、`del`、`al`、`el` 等）；
4. 常见首名提示（如 `Jean`、`João`、`Santiago`、`Mateo`、`Luka`）；
5. 阿拉伯/非洲转写常见词块；
6. 都不命中时用 `en`。

这里的取舍是“可读优先”，不追求语言学精确。识别错了会退化成英语规则，通常仍然可读。

### 3.5 名字组装

| 情况 | 规则 | 例子 |
|---|---|---|
| 空格分词 | 各段音译后用 `·` 连接 | `Lamine Yamal → 拉米内·亚马尔` |
| 连字符 | 各段分别音译，仍用 `·` 连接 | `Jahmai Simpson-Pusey → 贾迈·辛普森·普西` |
| 助词 | 助词与下一段直接拼接，不加 `·` | `Virgil van Dijk → 维吉尔·范戴克` |
| `Jr.` / `Junior` | `儒尼奥尔` | `Vinícius Júnior` 类 |
| `Sr.` | `老` | 置于名字前/后按整名 override 处理 |
| `II/III/IV` | `二世/三世/四世` | 罗马数字后缀 |
| 已是中文 | 原样返回 | `孙兴慜 → 孙兴慜` |
| 空串 | 空串 | `"" → ""` |

连字符从最初的 `-` 改成 `·`，原因是父级抽查时指出 `Thuram-Ulien` 会留下
`-乌利昂` 这种“半截”观感。`Khéphren Thuram-Ulien` 另有整名 override
`凯夫伦·图拉姆`，所以这个高频例子直接命中 override，不显示母姓部分；
其它连字符双姓仍保留两段，用 `·` 连接，不静默丢信息。

### 3.6 OVERRIDES

`OVERRIDES` 约 364 条，远小于 1826 条的五大联赛词典，主要是：

- 媒体高频错译：`Mbappé → 姆巴佩`、`Thuram → 图拉姆`、`Haaland → 哈兰德`；
- 常见首名：`Kevin → 凯文`、`Enzo → 恩佐`、`Santiago → 圣地亚哥`；
- 已确认的姓氏：`Valverde → 巴尔韦德`、`Højlund → 霍伊伦`、`Cunha → 库尼亚`；
- 少量整名特例：`Khéphren Thuram-Ulien → 凯夫伦·图拉姆`。

override 同时支持整名 key 和逐 token 查找；整名优先，所以不会出现
`De Bruyne` 被助词 `De` 再拼一次「德德布劳内」的问题。

## 4. 覆盖率实测

命令：

```bash
env -u NODE_OPTIONS node scripts/zh-coverage.mjs
```

真实输出（前 6 行）：

```text
DB: /Users/<user>/Desktop/生产力/deepseek/fotmob-clone/.data/onefootball.db
players: 2824
dictionary hit: 1834
translit fallback: 990
still empty: 0
translit unchanged (Latin): 0
```

| 指标 | 数量 | 占比 |
|---|---:|---:|
| 球员总数 | 2824 | 100% |
| 词典命中 | 1834 | 64.9% |
| 音译兜底 | 990 | 35.1% |
| 仍为空 | 0 | 0% |
| 输出仍含拉丁字母 | 0 | 0% |

统计口径：`players` 表全部行（含教练、青年队）；词典 key 用 `ZH_PLAYERS[name]` 精确匹配；
其余都算音译；最后检查结果是否为空、是否仍匹配 `[A-Za-z]`。

## 5. 随机 40 个名字（seed 20261112）

脚本用固定 LCG（seed `20261112`）抽样，保证每次结果一致，方便复核。

| # | 英文 | 中文 | 来源 |
|---:|---|---|---|
| 1 | Vincent Kompany | 文森特·孔帕尼 | translit |
| 2 | Iago Aspas | 阿斯帕斯 | dict |
| 3 | Lucas Digne | 迪涅 | dict |
| 4 | Leon Goretzka | 格雷茨卡 | dict |
| 5 | Habibou Mouhamadou Diallo | 哈比布·穆哈马杜·迪亚洛 | translit |
| 6 | Oliver Burke | 伯克 | dict |
| 7 | Marius Funk | 马里乌斯·丰克 | translit |
| 8 | Finn Porath | 波拉特 | dict |
| 9 | Ethan Ampadu | 阿姆帕杜 | dict |
| 10 | Gabriel | 加布里埃尔 | dict |
| 11 | Fernando Calero | 卡莱罗 | dict |
| 12 | Dejan Ljubičić | 柳比契奇 | dict |
| 13 | Alessio Pozzi | 阿莱西奥·波齐 | translit |
| 14 | Lewis Ferguson | 弗格森 | dict |
| 15 | Milutin Osmajić | 奥斯马伊奇 | dict |
| 16 | Oihan Sancet | 桑塞特 | dict |
| 17 | Marco Brescianini | 布雷夏尼尼 | dict |
| 18 | Armel Bella-Kotchap | 贝拉-科查普 | dict |
| 19 | Eros Maddy | 埃罗斯·马迪 | translit |
| 20 | Antony | 安东尼 | dict |
| 21 | Kenneth Taylor | 肯尼思·泰勒 | dict |
| 22 | Abner | 阿布内尔 | dict |
| 23 | Youri Regeer | 雷赫尔 | dict |
| 24 | Luis Henrique | 路易斯·恩里克 | dict |
| 25 | Stefan Drljača | 德尔利亚查 | dict |
| 26 | Ansgar Knauff | 克瑙夫 | dict |
| 27 | Nico González | 尼科·冈萨雷斯 | dict |
| 28 | Chris Rigg | 里格 | dict |
| 29 | Oumar Ngom | 乌马尔·恩戈姆 | translit |
| 30 | Luca Lipani | 利帕尼 | dict |
| 31 | Manu Bueno | 马努·布埃诺 | dict |
| 32 | Ali Dembélé | 阿里·登贝莱 | translit |
| 33 | Dani Requena | 达尼·雷克纳 | translit |
| 34 | Héctor Fort | 埃克托·福特 | dict |
| 35 | Justin Bengui | 贾斯廷·本古伊 | translit |
| 36 | Patrick Dorgu | 多古 | dict |
| 37 | Alessandro Sugamele | 亚历山德罗·苏加梅莱 | translit |
| 38 | Jofre Torrents | 若弗雷·托伦茨 | translit |
| 39 | Joseph Liteta | 约瑟夫·利特塔 | translit |
| 40 | Erblin Osmani | 埃尔布林·奥斯马尼 | translit |

高频抽查（脚本里的 `SPOT`，全部 PASS）：

```text
PASS  Son Heung-min -> 孙兴慜  (expected: 孙兴慜)
PASS  Federico Valverde -> 巴尔韦德  (expected: 巴尔韦德)
PASS  Rasmus Højlund -> 霍伊伦  (expected: 霍伊伦)
PASS  Matheus Cunha -> 库尼亚  (expected: 库尼亚)
PASS  Khéphren Thuram-Ulien -> 凯夫伦·图拉姆  (expected: 凯夫伦·图拉姆)
PASS  Mohamed Salah -> 穆罕默德·萨拉赫  (expected: 穆罕默德·萨拉赫)
PASS  Jahmai Simpson-Pusey -> 贾迈·辛普森·普西  (expected: 贾迈·辛普森·普西)
PASS  Kylian Mbappé -> 姆巴佩  (expected: 姆巴佩)
```

## 6. 页面抽查

### 6.1 Brentford / Mbeumo

```bash
curl -s 'http://localhost:3000/teams/10260/overview' \
  | grep -o '姆伯莫\|Mbeumo\|姆贝乌莫' | sort | uniq -c
```

真实输出：

```text
   1 Mbeumo
   2 姆贝乌莫
```

`Mbeumo` 的 1 次出现在 RSC payload 的原始 `name` prop 里（客户端组件的数据），
页面可见文本是 `姆贝乌莫`。词典里 Bryan Mbeumo 的既有译名是「姆贝乌莫」。

### 6.2 Ajax（8593）青年队/替补

```bash
curl -s 'http://localhost:3000/teams/8593/squad' \
  | grep -o '戴利·布林德\|Daley Blind\|乔尔蒂·莫基奥\|Jorthy Mokio\|尤里·巴斯\|Youri Baas\|若弗雷·托伦茨\|Jofre Torrents\|奥斯卡·格卢赫\|Oscar Gloukh' \
  | sort | uniq -c
```

真实输出：

```text
   1 Daley Blind
   1 Jofre Torrents
   1 Jorthy Mokio
   1 Oscar Gloukh
   1 Youri Baas
   1 乔尔蒂·莫基奥
   1 奥斯卡·格卢赫
   1 尤里·巴斯
   1 戴利·布林德
   1 若弗雷·托伦茨
```

英文同样只存在于 RSC payload 的原始字段；可见 HTML 已经出现
`戴利·布林德`、`尤里·巴斯`、`若弗雷·托伦茨`、`乔尔蒂·莫基奥`、`奥斯卡·格卢赫`。
`/teams/8593/overview` 也能看到 `乔尔蒂·莫基奥`、`奥斯卡·格卢赫`。

## 7. 准确率自查：5 个仍不理想的例子

这些不是空值，也不是英文回退，而是“能读，但和中文媒体习惯可能不一致”。保留在文档里，
方便后续用词典或 override 精修。

| 英文 | 当前音译 | 问题 |
|---|---|---|
| Teddy Sharman-Lowe | 特德德伊·沙尔曼·洛韦 | `Teddy` 应为「特迪」，当前多出一个「德」 |
| David Møller Wolfe | 大卫·莫埃莱尔·沃尔费 | `Møller` 丹麦语更接近「默勒」，当前按 `oe` 拆成了「莫埃莱尔」 |
| Isak Steiner Jensen | 伊萨克·斯特伊内尔·詹森 | `Steiner` 德语/英语媒体通常「施泰纳」或「斯坦纳」，当前「斯特伊内尔」偏长 |
| Jens Hjertø-Dahl | 詹斯·伊埃尔托埃·达尔 | `Hjertø` 的 `hj` 组合应更接近「耶尔托」，当前保留了「伊埃」 |
| Lilian Rao-Lisoa | 利利亚恩·拉奥·利索阿 | `Lilian` 通常「利利安」，当前「利利亚恩」；连字符双姓按新规则用 `·` 连接 |

## 8. 已知问题与边界

1. **词典里有些条目只有姓氏。** 例如 `Kylian Mbappé` 词典命中「姆巴佩」，
   不会输出「基利安·姆巴佩」；`Jude Bellingham → 贝林厄姆`、`Lamine Yamal → 亚马尔`、
   `Viktor Gyökeres → 哲凯赖什`、`Joško Gvardiol → 格瓦迪奥尔` 同理。
   这是词典优先的既有行为，不是音译引擎把首名丢了。父级抽查里这些名字的“可接受”
   也是按媒体常用简称判断的。
2. **日韩/中文姓名不走算法。** `Son Heung-min` 这类必须靠词典；`ZH_EXTRA` 已补
   `孙兴慜`、`黄喜灿`、`李刚仁`、`远藤航`、`三笘薰` 等 13 条。没有词典的日韩名
   仍可能被按拉丁字母音译，这是本轮的已知边界。
3. **语言识别是启发式。** 同一个后缀可能跨语言（`-is` 既像希腊/意大利，也像荷兰）；
   识别错会退化成英语规则，通常仍可读，但不保证媒体用字。
4. **连字符双姓不静默丢段。** 除整名 override（如 `Thuram-Ulien`）外，两段都会保留，
   用 `·` 连接。若媒体习惯只叫父姓，需要后续加 override。
5. **不追求语言学精确。** 目标排序是“可读、像中文媒体叫法、稳定”，不是 IPA 或
   新华社译名表的逐条一致；冷门联赛/青年队尤其如此。
6. **没有回填 `players.zh_name`。** 当前页面通过 `zhPlayer` 运行时兜底；如果后续有
   离线导出/搜索依赖 `zh_name`，需要另跑一次回填（不在本轮文件边界内）。
7. **客户端安全。** `lib/translit.ts` 没有 `import "server-only"`，也没有 `fs`/`db`
   引用；`lib/zhPlayers.ts` 只 import 词典模块和 `./translit`。`scripts/zh-coverage.mjs`
   里的 `typescript`/`node:sqlite` 只在 Node 脚本中使用，不会进客户端 bundle。

## 9. 验证命令汇总

```bash
env -u NODE_OPTIONS npx tsc --noEmit
# 退出码 0，无输出

env -u NODE_OPTIONS npx eslint lib/translit.ts lib/zhPlayers.ts scripts/zh-coverage.mjs
# 退出码 0，无输出

env -u NODE_OPTIONS node scripts/zh-coverage.mjs
# players: 2824 / dictionary hit: 1834 / translit fallback: 990
# still empty: 0 / translit unchanged (Latin): 0
```

页面抽查：

```bash
curl -s 'http://localhost:3000/teams/10260/overview' | grep -o '姆伯莫\|Mbeumo\|姆贝乌莫' | sort | uniq -c
# 1 Mbeumo / 2 姆贝乌莫

curl -s 'http://localhost:3000/teams/8593/squad' | grep -o '戴利·布林德\|Daley Blind\|乔尔蒂·莫基奥\|Jorthy Mokio' | sort | uniq -c
# 中英文各 1 次；英文在 RSC payload，中文在可见 HTML
```