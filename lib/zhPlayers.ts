/**
 * 球员中文名对照（五大联赛 + 确定性音译兜底 + 汉语拼音守卫）。
 *
 * 与 `lib/zhNames.ts`（队名/联赛名）同一套约定：词典按**上游完整英文名**精确匹配，
 * 命中时优先使用中文媒体的通行叫法；未命中时调用 `translitName` 做确定性音译，
 * 保证冷门联赛、青年队和替补球员在中文模式下也有可读的中文名。
 * `lang === "en"` 时仍返回原名。
 *
 * 拼音守卫（isPinyinName）：上游 FotMob 对没有中文词条的中国球员/教练会直接返回
 * **汉语拼音**（如 "Shuai Weihao"、"Xu Haoyang"）。这类名字不是欧美名，交给
 * `translitName` 会按英文音节硬译成「舒阿伊·韦哈奥」「克斯乌·哈奥扬」这种乱码。
 * 因此先做一次严格的「姓氏 + 拼音音节」判定：是拼音就**原样返回拉丁写法**
 * （拼音本身可读，也比乱码更可预期），只有判定为非拼音时才走音译。
 *
 * 词典按联赛拆分，便于维护与 review：
 *   47 英超 / 87 西甲 / 54 德甲 / 55 意甲 / 53 法甲
 * 数据来源：本地代理 /api/fm/data（FotMob），2026-11 抓取的 2026/27 赛季名单。
 */
import { translitName } from "./translit";
import { ZH_47 } from "./zh/league-47";
import { ZH_87 } from "./zh/league-87";
import { ZH_54 } from "./zh/league-54";
import { ZH_55 } from "./zh/league-55";
import { ZH_53 } from "./zh/league-53";

/** 词典补充：亚洲球员等高频、音译容易走样的名字。 */
const ZH_EXTRA: Record<string, string> = {
  "Son Heung-min": "孙兴慜",
  "Hee-Chan Hwang": "黄喜灿",
  "Lee Kang-In": "李刚仁",
  "Wataru Endo": "远藤航",
  "Ko Itakura": "板仓滉",
  "Ritsu Doan": "堂安律",
  "Daizen Maeda": "前田大然",
  "Takefusa Kubo": "久保建英",
  "Hiroki Ito": "伊藤洋辉",
  "Kaoru Mitoma": "三笘薰",
  "Keito Nakamura": "中村敬斗",
  "Rihito Yamamoto": "山本理仁",
  "Yuito Suzuki": "铃木唯人",
};

/**
 * 球星全名：中文媒体正文用简称（cleanZh 负责），但球队/球员页展示用全名，
 * 避免出现「C罗」「姆巴佩」这种在阵容里读起来太随意的写法。
 */
const ZH_FULL: Record<string, string> = {
  "Lionel Messi": "利昂内尔·梅西",
  "Cristiano Ronaldo": "克里斯蒂亚诺·罗纳尔多",
  "Kylian Mbappé": "基利安·姆巴佩",
  "Erling Haaland": "埃尔林·哈兰德",
  "Mohamed Salah": "穆罕默德·萨拉赫",
  "Kevin De Bruyne": "凯文·德布劳内",
  "Vinícius Júnior": "维尼修斯·儒尼奥尔",
  "Vinicius Junior": "维尼修斯·儒尼奥尔",
  "Jude Bellingham": "裘德·贝林厄姆",
  "Lamine Yamal": "拉明·亚马尔",
  "Robert Lewandowski": "罗伯特·莱万多夫斯基",
  "Harry Kane": "哈里·凯恩",
  "Bukayo Saka": "布卡约·萨卡",
  "Phil Foden": "菲尔·福登",
  "Declan Rice": "德克兰·赖斯",
  "Bruno Fernandes": "布鲁诺·费尔南德斯",
  "Marcus Rashford": "马库斯·拉什福德",
  "Virgil van Dijk": "维吉尔·范戴克",
};

export const ZH_PLAYERS: Record<string, string> = {
  ...ZH_FULL,
  ...ZH_EXTRA,
  ...ZH_47,
  ...ZH_87,
  ...ZH_54,
  ...ZH_55,
  ...ZH_53,
};

/**
 * 已知教练专条：教练名也走 `zhPlayer`（阵容面板、球队教练履历、/coach/[id]），
 * 但这些名字不是球员，单独放一张表，避免并入 `ZH_PLAYERS` 后污染
 * `lib/searchZh.ts` 的球员反查索引。只收录能确认通行中文译名的。
 */
const ZH_COACHES: Record<string, string> = {
  // 中国 U17 主教练（日本籍）：中文媒体通行译名「浮嶋敏」。
  "Bin Ukishima": "浮嶋敏",
  "Ukishima Bin": "浮嶋敏",
};

/** 合法拼音音节（不带声调；含 lv/lyu/nv 等 ü 的 ASCII 写法）。 */
const PINYIN_SYLLABLES = new Set(
  `
a ai an ang ao
ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo
da dai dan dang dao de dei deng di dia dian diao die ding diu dong dou du duan dui dun duo
e ei en eng er
fa fan fang fei fen feng fo fou fu
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
ka kai kan kang kao ke ken keng kong kou ku kua kuai kuan kuang kui kun kuo
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo lv lve lyu
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nuo nv nve
o ou
pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
wa wai wan wang wei wen weng wo wu
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo
  `
    .trim()
    .split(/\s+/),
);

/**
 * 常见中文姓氏拼音（含复姓）。上游词序不稳定，姓可能在第一段，也可能在最后一段。
 * 只收常见姓氏：像 kou(寇)/rui(芮) 这种极罕见姓氏与日语、葡语名（Kou Sakai / Rui Mota）
 * 冲突频率更高，刻意不收，宁可对极少数冷门中文名不做守卫。
 */
const CHINESE_SURNAMES = new Set(
  `
an ba bai bao bi bian bu
cai cao cen chai chang che chen cheng chi chu cui
dai dan deng di diao ding dong dou du duan
fan fang fei feng fu
gan gao ge geng gong gou gu guan guang guo
han hao he hou hu hua huai huan huang hui huo
ji jia jian jiang jiao jin jing ju
kan kang ke kong ku kuai kuang kui
lai lan lang lao lei leng li lian liang liao lin ling liu long lou lu luo lv lyu
ma mai man mao mei meng mi miao min ming mo mou mu
ni nie ning niu nong nu
ou
pan pang pei peng pi piao ping
qi qian qiao qin qiu qu quan que
ran rao ren rong ruan
sha shan shang shao she shen sheng shi shou shu shuai shuang shui si song su sun suo
tan tang tao teng tian tong tu
wan wang wei wen weng wu
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
yan yang yao ye yi yin ying yong you yu yuan yue yun
zang zeng zhai zhan zhang zhao zhen zheng zhi zhong zhou zhu zhuang zhuo zi zong zou zu zuo
dongfang gongsun huangfu murong ouyang shangguan sima xiahou yuchi zhuge
  `
    .trim()
    .split(/\s+/),
);

/**
 * 明显是欧美姓名成分的音节（西/法/葡/荷语介词与后缀）。
 * 注意：不要放 "bin"（中国球员 Xu Bin 的拼音）或 "du"/"la"/"le"/"di" 等
 * 同时也是合法拼音的片段，否则会误杀中文名。
 */
const NON_PINYIN_PARTICLES = new Set([
  "abd",
  "abdul",
  "abu",
  "bou",
  "das",
  "de",
  "dei",
  "del",
  "della",
  "delle",
  "den",
  "der",
  "dos",
  "ibn",
  "ii",
  "iii",
  "iv",
  "jr",
  "junior",
  "mac",
  "mc",
  "ould",
  "sr",
  "st",
  "ten",
  "ter",
  "van",
  "von",
]);

/**
 * 常见英文名（同时也是合法拼音音节）：出现在「名字」位置时不做守卫，
 * 避免 Ben Long 这类英国球员被误判成拼音。
 */
const NON_PINYIN_GIVEN_NAMES = new Set(["ben"]);

/**
 * 一个 token 最少能切成几个拼音音节；切不出来返回 -1。
 * 例：shuai → 1，haoyang → 2，diomande → 4（di-o-man-de）。
 */
function minSyllableCount(token: string): number {
  const length = token.length;
  const inf = Number.POSITIVE_INFINITY;
  const dp = new Array<number>(length + 1).fill(inf);
  dp[0] = 0;
  for (let end = 1; end <= length; end++) {
    // 最长拼音音节是 6 个字母（zhuang/shuang/chuang）。
    for (let start = Math.max(0, end - 6); start < end; start++) {
      if (dp[start] + 1 >= dp[end]) continue;
      if (PINYIN_SYLLABLES.has(token.slice(start, end))) dp[end] = dp[start] + 1;
    }
  }
  return Number.isFinite(dp[length]) ? dp[length] : -1;
}

/** 各段是否都像拼音名字（1~2 个音节、总音节不超过 3，排除 4 音节的欧美名）。 */
function isGivenNamePart(syllableCounts: number[], tokens: string[]): boolean {
  if (syllableCounts.length === 0 || syllableCounts.length > 2) return false;
  let total = 0;
  for (let i = 0; i < syllableCounts.length; i++) {
    const count = syllableCounts[i];
    if (count < 1 || count > 2) return false;
    if (NON_PINYIN_GIVEN_NAMES.has(tokens[i])) return false;
    total += count;
  }
  return total <= 3;
}

/**
 * 判断一个名字是否是汉语拼音（如 "Xu Haoyang"、"Shuai Weihao"、"Weihao Shuai"）。
 *
 * 规则（严格，宁可漏判也不误伤欧美名）：
 *   1. 只允许 ASCII 字母与空格：连字符、撇号、点号、重音字母（é/ü）一律 false；
 *   2. 2~3 段、段间不重复，且不含 Jr./van/de 这类欧美姓名成分；
 *   3. 每段都必须能**完整**切成合法拼音音节，名字段 1~2 个音节（总 ≤3）；
 *   4. 第一段或最后一段必须是常见中文姓氏（兼容「姓在前」「名在前」两种词序）。
 * 典型反例："Yan Diomande"（di-o-man-de 4 音节）、"Virgil van Dijk"（van）、
 * "Bernardo Silva"（silva 切不出）、"João Félix"（非 ASCII）。
 */
export function isPinyinName(name: string): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!/^[A-Za-z][A-Za-z ]*$/.test(trimmed)) return false;

  const tokens = trimmed.toLowerCase().split(/\s+/);
  if (tokens.length < 2 || tokens.length > 3) return false;

  const syllableCounts: number[] = [];
  for (const token of tokens) {
    if (token.length < 2 || NON_PINYIN_PARTICLES.has(token)) return false;
    const count = minSyllableCount(token);
    if (count < 1) return false;
    syllableCounts.push(count);
  }

  // 姓在前（Xu Haoyang）或姓在后（Haoyang Xu / Weihao Shuai）都接受。
  const surnameFirst =
    CHINESE_SURNAMES.has(tokens[0]) &&
    isGivenNamePart(syllableCounts.slice(1), tokens.slice(1));
  const surnameLast =
    CHINESE_SURNAMES.has(tokens[tokens.length - 1]) &&
    isGivenNamePart(syllableCounts.slice(0, -1), tokens.slice(0, -1));
  return surnameFirst || surnameLast;
}

export function zhPlayer(name: string, lang?: string): string {
  if (!name || lang === "en") return name;
  // 词典 → 教练专条 → 拼音守卫 → 音译。
  // 音译对西里尔/韩文/阿拉伯文返回空串时保留原名，不显示空名字。
  // 这里返回**全名**；简称只在新闻译文里用（见 lib/translate.ts 的 cleanZh）。
  const dictHit = ZH_PLAYERS[name] ?? ZH_COACHES[name];
  if (dictHit) return dictHit;
  // 汉语拼音不是欧美名，直接保留原写法，避免被 translitName 硬译成乱码。
  if (isPinyinName(name)) return name;
  return translitName(name) || name;
}