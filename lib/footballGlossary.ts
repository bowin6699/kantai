/**
 * 足球术语库（动态匹配注入）。
 *
 * 背景：大模型（含 glm-4-flash）如果一次性塞进几百条无关词条，会出现「串台」——
 * 把别的球队/球员译名硬套进当前文章。所以这里不整本注入，而是：
 *   `matchGlossaryForText(原文)` → 只返回本文真正命中的词条，
 * 由 `lib/translate.ts` 拼成"仅本次命中的词条"再塞进 prompt。
 *
 * 维护约定
 *  - `en` 是主词条（prompt 里显示用），`aliases` 是常见变体（大小写/重音/斜杠）。
 *  - 只收「确定、唯一定义」的术语与绰号；容易误伤的泛词（如 The Blues 也可能指
 *    切尔西之外的蓝衣球队）要么不收，要么在注释里写明歧义。
 *  - 新增词条不用改 prompt，vercel 构建后自动生效。
 */

export interface GlossaryEntry {
  /** 主词条（展示给模型的英文原文写法）。 */
  en: string;
  /** 通行大陆中文译法。 */
  zh: string;
  /** 常见变体（大小写不敏感匹配，支持空格/斜杠/重音）。 */
  aliases?: string[];
}

export const FOOTBALL_GLOSSARY: GlossaryEntry[] = [
  /* 球队 / 教练 / 球员：只做“命中即注入”，不会影响未出现的条目 */
  { en: "Como", zh: "科莫" },
  { en: "AEK Athens", zh: "AEK雅典", aliases: ["AEK"] },
  { en: "Wrexham", zh: "雷克瑟姆" },
  { en: "Bristol City", zh: "布里斯托尔城" },
  { en: "Borussia Dortmund", zh: "多特蒙德", aliases: ["Dortmund"] },
  { en: "Bellingham", zh: "贝林厄姆", aliases: ["Jude Bellingham"] },
  { en: "Mourinho", zh: "穆里尼奥", aliases: ["Jose Mourinho", "José Mourinho"] },
  { en: "Pochettino", zh: "波切蒂诺", aliases: ["Mauricio Pochettino"] },
  {
    en: "Gyökeres",
    zh: "哲凯赖什",
    aliases: ["Gyokeres", "Viktor Gyökeres", "Viktor Gyokeres"],
  },
  { en: "Olise", zh: "奥利塞" },
  { en: "Kompany", zh: "孔帕尼", aliases: ["Vincent Kompany"] },
  { en: "Cherki", zh: "谢尔基", aliases: ["Rayan Cherki"] },
  { en: "Madueke", zh: "马杜埃克", aliases: ["Noni Madueke"] },
  { en: "Fernandes", zh: "费尔南德斯", aliases: ["Bruno Fernandes"] },
  { en: "Haaland", zh: "哈兰德", aliases: ["Erling Haaland"] },
  { en: "Dybala", zh: "迪巴拉", aliases: ["Paulo Dybala"] },
  { en: "Infantino", zh: "因凡蒂诺" },
  { en: "Emery", zh: "埃梅里", aliases: ["Unai Emery"] },
  { en: "Garnacho", zh: "加尔纳乔" },
  { en: "Boro", zh: "米德尔斯堡", aliases: ["Middlesbrough"] },

  // ── round-24：线上高频误译 / 漏译（每条都先线上抽检确认过） ──
  // Sporting 是普通英文单词（sporting director / sporting chance），裸词条靠下方
  // FORM_GUARDS 排除误伤；Sporting CP / Sporting Lisbon 走完整写法。
  { en: "Sporting CP", zh: "葡萄牙体育", aliases: ["Sporting Lisbon", "Sporting"] },
  // Opta 是数据源品牌名，必须保留拉丁写法；线上出现过「欧宝体育」「奥塔」的灾难译法。
  { en: "Opta", zh: "Opta" },
  { en: "Andoni Iraola", zh: "安东尼·伊拉奥拉", aliases: ["Iraola"] },
  { en: "Villarreal", zh: "比利亚雷亚尔" },
  // 巴萨绰号；线上出现过被译成「蓝衣军」的情况（蓝衣军团是意大利队）。
  { en: "Blaugrana", zh: "红蓝军团" },
  // 线上同篇混用「拉米内·亚马尔 / 拉米恩·亚马尔」，统一为「拉明·亚马尔」。
  { en: "Lamine Yamal", zh: "拉明·亚马尔" },

  // ── 足球时间短语（固定译法，避免「on the hour mark → 下半场一小时后」） ──
  { en: "on the hour mark", zh: "第60分钟" },
  {
    en: "on the stroke of half-time",
    zh: "半场结束前",
    aliases: ["on the stroke of half time", "stroke of half-time", "stroke of half time"],
  },
  { en: "in the dying minutes", zh: "最后阶段", aliases: ["in the dying embers", "dying minutes"] },

  // ── 球队绰号 / 简称 ──
  { en: "Atleti", zh: "马德里竞技", aliases: ["Atlético", "Atletico", "Atlético de Madrid", "Atletico de Madrid"] },
  { en: "The Reds", zh: "红军" },
  { en: "Red Devils", zh: "红魔" },
  { en: "The Citizens", zh: "曼城" },
  { en: "The Blues", zh: "切尔西", aliases: ["Chelsea Blues"] },
  { en: "Bodø/Glimt", zh: "博多格林特", aliases: ["Bodo/Glimt", "Bodø Glimt", "Bodo Glimt", "Bodø-Glimt"] },
  { en: "Real Madrid", zh: "皇家马德里", aliases: ["Madridistas"] },

  // ── 人名（音译易错） ──
  { en: "Xabi Alonso", zh: "哈维·阿隆索", aliases: ["Xabi alonso"] },
  { en: "Simeone", zh: "西蒙尼", aliases: ["Diego Simeone", "Cholo Simeone"] },
  { en: "Mainoo", zh: "梅努", aliases: ["Kobbie Mainoo"] },
  { en: "Sørloth", zh: "索洛特", aliases: ["Sorloth", "Alexander Sørloth", "Alexander Sorloth"] },
  { en: "Inácio", zh: "伊纳西奥", aliases: ["Inacio", "Gonçalo Inácio", "Goncalo Inacio"] },
  { en: "Bukayo Saka", zh: "萨卡", aliases: ["Saka"] },
  { en: "Ødegaard", zh: "厄德高", aliases: ["Odegaard", "Martin Ødegaard", "Martin Odegaard"] },
  { en: "Ødegård", zh: "厄德高", aliases: ["Odegard", "Martin Ødegård"] },

  // ── 数据 / 报道常用术语 ──
  { en: "Opta-defined big chances", zh: "绝佳得分机会", aliases: ["big chances", "Opta big chances"] },
  { en: "joint-heaviest defeat", zh: "并列最惨重失利", aliases: ["joint heaviest defeat", "heaviest defeat"] },
  { en: "clean sheet", zh: "零封", aliases: ["clean sheets"] },
  { en: "brace", zh: "梅开二度" },
  { en: "hat-trick", zh: "帽子戏法", aliases: ["hat trick"] },
  { en: "derby", zh: "德比", aliases: ["derby day"] },
  { en: "set-piece", zh: "定位球", aliases: ["set piece", "set-pieces", "set pieces"] },
  { en: "aggregate", zh: "总比分", aliases: ["on aggregate", "aggregate score"] },
  { en: "penalty shootout", zh: "点球大战", aliases: ["penalties"] },
  { en: "own goal", zh: "乌龙球", aliases: ["own goals"] },
  { en: "injury time", zh: "伤停补时", aliases: ["stoppage time", "added time"] },
  { en: "relegation", zh: "降级", aliases: ["relegated", "relegation battle"] },
  { en: "play-off", zh: "附加赛", aliases: ["playoff", "play-offs", "playoffs"] },
  { en: "Gegenpressing", zh: "高位逼抢", aliases: ["gegenpress"] },
  { en: "xG", zh: "预期进球", aliases: ["expected goals"] },

  // ── round-41-D：大俱乐部标准译名 ──
  // 同一支队在多篇摘要里被译成「曼城 / 曼彻斯特城 / 曼城队」是 Round 41-A 之前
  // 混引擎遗留的主要观感问题；这里只补标准译名与常见别名，匹配算法不动。
  { en: "Arsenal", zh: "阿森纳", aliases: ["Gunners"] },
  { en: "Manchester City", zh: "曼城", aliases: ["Man City"] },
  { en: "Manchester United", zh: "曼联", aliases: ["Man United", "Man Utd"] },
  { en: "Liverpool", zh: "利物浦" },
  { en: "Tottenham Hotspur", zh: "托特纳姆热刺", aliases: ["Tottenham", "Spurs"] },
  { en: "Chelsea", zh: "切尔西" },
  { en: "Everton", zh: "埃弗顿" },
  { en: "Bournemouth", zh: "伯恩茅斯", aliases: ["AFC Bournemouth"] },
  { en: "Leeds United", zh: "利兹联", aliases: ["Leeds"] },
  { en: "Aston Villa", zh: "阿斯顿维拉" },
  { en: "Newcastle United", zh: "纽卡斯尔联", aliases: ["Newcastle"] },
  { en: "West Ham", zh: "西汉姆联", aliases: ["West Ham United"] },
  { en: "Crystal Palace", zh: "水晶宫" },
  {
    en: "Brighton",
    zh: "布莱顿",
    aliases: ["Brighton & Hove Albion", "Brighton and Hove Albion"],
  },
  {
    en: "Wolves",
    zh: "狼队",
    aliases: ["Wolverhampton Wanderers", "Wolverhampton"],
  },
  { en: "Fulham", zh: "富勒姆" },
  { en: "Brentford", zh: "布伦特福德" },
  { en: "Nottingham Forest", zh: "诺丁汉森林", aliases: ["Forest"] },
  { en: "Barcelona", zh: "巴塞罗那", aliases: ["Barca", "Barça"] },
  {
    en: "Atletico Madrid",
    zh: "马德里竞技",
    aliases: ["Atlético Madrid", "Atletico de Madrid", "Atlético de Madrid"],
  },
  { en: "Bayern Munich", zh: "拜仁慕尼黑", aliases: ["Bayern München", "Bayern"] },
  { en: "Juventus", zh: "尤文图斯", aliases: ["Juve"] },
  { en: "Inter Milan", zh: "国际米兰", aliases: ["Internazionale"] },
  { en: "AC Milan", zh: "AC米兰" },
  { en: "Napoli", zh: "那不勒斯" },
  {
    en: "Paris Saint-Germain",
    zh: "巴黎圣日耳曼",
    aliases: ["PSG", "Paris Saint Germain", "Paris SG"],
  },
  { en: "Ajax", zh: "阿贾克斯" },
  { en: "Benfica", zh: "本菲卡", aliases: ["SL Benfica"] },
  { en: "Porto", zh: "波尔图", aliases: ["FC Porto"] },
  { en: "Celtic", zh: "凯尔特人" },
  { en: "Rangers", zh: "格拉斯哥流浪者", aliases: ["Glasgow Rangers"] },
  { en: "Flamengo", zh: "弗拉门戈", aliases: ["CR Flamengo"] },
  { en: "Boca Juniors", zh: "博卡青年" },
  { en: "River Plate", zh: "河床" },

  // ── round-41-D：常用球员全名（覆盖无变音符写法） ──
  { en: "Jobe Bellingham", zh: "乔布·贝林厄姆" },
  { en: "Phil Foden", zh: "福登", aliases: ["Foden"] },
  { en: "Mohamed Salah", zh: "萨拉赫", aliases: ["Salah"] },
  {
    en: "Virgil van Dijk",
    zh: "范戴克",
    aliases: ["Van Dijk", "Virgil Van Dijk"],
  },
  { en: "Harry Kane", zh: "凯恩", aliases: ["Kane"] },
  {
    en: "Kylian Mbappé",
    zh: "姆巴佩",
    aliases: ["Kylian Mbappe", "Mbappe", "Mbappé"],
  },
  {
    en: "Vinicius Junior",
    zh: "维尼修斯",
    aliases: ["Vinícius Júnior", "Vinicius", "Vinícius"],
  },
  { en: "Rodri", zh: "罗德里" },
  { en: "Cole Palmer", zh: "帕尔默", aliases: ["Palmer"] },
  { en: "Alexander Isak", zh: "伊萨克", aliases: ["Isak"] },
  { en: "Bruno Fernandes", zh: "布鲁诺·费尔南德斯" },
  { en: "Declan Rice", zh: "赖斯" },
  {
    en: "Lautaro Martínez",
    zh: "劳塔罗",
    aliases: ["Lautaro Martinez", "Lautaro"],
  },
  { en: "Marcus Rashford", zh: "拉什福德", aliases: ["Rashford"] },
];

/** 转义正则里的特殊字符。 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 泛义词条的反面守卫：别名本身就是普通英文单词时，后面紧跟这些词说明是普通用法，
 * 不是术语。例如 `sporting director`（体育总监）、`sporting chance`（渺茫机会）、
 * `Sporting Kansas City`（堪萨斯城竞技）都不该注入「葡萄牙体育」。
 * key 用小写形式（匹配不区分大小写），value 是拼在别名后的负向前瞻。
 */
const FORM_GUARDS: Record<string, string> = {
  sporting:
    "(?!\\s+(?:director|directors|chance|chances|goods|life|integrity|events?|activities|calendar|success|successes|achievement|achievements|excellence|spirit|public|assets|quarter|kansas|braga|gijón|gijon|cristal|charleroi|covilhã|covilha|hasselt|jax))",
};

/** 拉丁词边界：前后不能紧贴拉丁字母（避免 `Spain` 命中 `Spanish`）。 */
function wordPattern(term: string, guard?: string): RegExp {
  const escaped = escapeRegExp(term).replace(/[\s/\-]+/g, "[\\s/\\-]*");
  const suffix = guard ? guard : "";
  return new RegExp(`(?<![A-Za-zÀ-ÿ])${escaped}${suffix}(?![A-Za-zÀ-ÿ])`, "i");
}

interface PreparedEntry {
  entry: GlossaryEntry;
  patterns: { pattern: RegExp; length: number }[];
}

const PREPARED: PreparedEntry[] = FOOTBALL_GLOSSARY.map((entry) => {
  const forms = [entry.en, ...(entry.aliases ?? [])].filter(Boolean);
  return {
    entry,
    patterns: forms.map((form) => ({
      pattern: wordPattern(form, FORM_GUARDS[form.toLowerCase()]),
      length: form.length,
    })),
  };
});

/**
 * 只返回本文实际命中的词条（最多 24 条），按命中词长度倒序，
 * 保证长词条（Bodø/Glimt）排在短词条（Glimt 之类）前面。
 */
export function matchGlossaryForText(text: string): GlossaryEntry[] {
  const source = (text ?? "").trim();
  if (!source) return [];

  const hits: { entry: GlossaryEntry; weight: number; order: number }[] = [];
  PREPARED.forEach(({ entry, patterns }, order) => {
    let best = 0;
    for (const { pattern, length } of patterns) {
      if (length > best && pattern.test(source)) best = length;
    }
    if (best > 0) hits.push({ entry, weight: best, order });
  });

  hits.sort((a, b) => b.weight - a.weight || a.order - b.order);
  return hits.slice(0, 24).map((hit) => hit.entry);
}

/** 供 prompt 动态注入的 `- EN → ZH` 多行文本；无命中返回空串。 */
export function glossaryPromptBlock(entries: GlossaryEntry[]): string {
  if (!entries || entries.length === 0) return "";
  return entries.map((entry) => `- ${entry.en} → ${entry.zh}`).join("\n");
}

/**
 * Round 41-D：同一段原文里「全名 + 短名」同时命中时只保留最长条目，
 * 例如 "Jobe Bellingham" 命中后不再注入 "Bellingham → 贝林厄姆"，
 * 避免 prompt 里出现互相矛盾的译名、也避免实体校验要求两个写法同时出现。
 */
export function filterOverlappingEntries(entries: GlossaryEntry[]): GlossaryEntry[] {
  return entries.filter((entry) => {
    const own = entry.en.toLowerCase();
    return !entries.some((other) => {
      if (other === entry) return false;
      const longer = other.en.toLowerCase();
      if (longer.length <= own.length || !longer.includes(own)) return false;
      // 要求是“词级包含”，避免偶然子串被当成重叠。
      const escaped = own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`).test(longer);
    });
  });
}
