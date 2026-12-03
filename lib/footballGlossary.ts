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
  { en: "AEK Athens", zh: "雅典AEK", aliases: ["AEK"] },
  { en: "Wrexham", zh: "雷克瑟姆" },
  { en: "Bristol City", zh: "布里斯托城" },
  { en: "Borussia Dortmund", zh: "多特蒙德", aliases: ["Dortmund"] },
  { en: "Bellingham", zh: "贝林厄姆", aliases: ["Jude Bellingham"] },
  { en: "Mourinho", zh: "穆里尼奥", aliases: ["Jose Mourinho", "José Mourinho"] },
  { en: "Pochettino", zh: "波切蒂诺", aliases: ["Mauricio Pochettino"] },
  { en: "Gyökeres", zh: "哲凯赖什", aliases: ["Gyokeres"] },
  { en: "Olise", zh: "奥利塞" },
  { en: "Kompany", zh: "孔帕尼", aliases: ["Vincent Kompany"] },
  { en: "Cherki", zh: "谢尔基" },
  { en: "Madueke", zh: "马杜埃克" },
  { en: "Fernandes", zh: "费尔南德斯", aliases: ["Bruno Fernandes"] },
  { en: "Haaland", zh: "哈兰德" },
  { en: "Dybala", zh: "迪巴拉", aliases: ["Paulo Dybala"] },
  { en: "Infantino", zh: "因凡蒂诺" },
  { en: "Emery", zh: "埃梅里", aliases: ["Unai Emery"] },
  { en: "Garnacho", zh: "加尔纳乔" },
  { en: "Boro", zh: "博罗", aliases: ["Middlesbrough"] },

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
  { en: "Atleti", zh: "马竞", aliases: ["Atlético", "Atletico", "Atlético de Madrid", "Atletico de Madrid"] },
  { en: "The Reds", zh: "红军" },
  { en: "Red Devils", zh: "红魔" },
  { en: "The Citizens", zh: "曼城" },
  { en: "The Blues", zh: "切尔西", aliases: ["Chelsea Blues"] },
  { en: "Bodø/Glimt", zh: "博德闪耀", aliases: ["Bodo/Glimt", "Bodø Glimt", "Bodo Glimt", "Bodø-Glimt"] },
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
