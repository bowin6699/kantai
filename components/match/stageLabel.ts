/**
 * `match.tournamentStage` → 中文阶段名。
 *
 * ## ⚠️ 这个字段有两种来源，且分数不是比分
 *
 * 上游同一字段混用两种写法：
 *
 * 1. **分数形式**（杯赛轮次）：`"1/8"` `"1/4"` `"1/2"`
 *    `"1/8"` 表示「八分之一决赛」（16 强，8 场比赛各取 1 名胜者），
 *    **绝不是 1 比 8 的比分**。同理 `"1/2"` 是半决赛，不是 1 比 2。
 * 2. **纯数字**（联赛轮次）：`"1"` `"16"` `"38"` → 第 N 轮。
 * 3. **英文串**（部分国际赛事）：`"8th Finals"` `"Quarter-final"` `"Final"`。
 * 4. **复合串**：`"Clausura - Quadrangular - Round 4"` 这类分段淘汰赛，
 *    里层还有 `Round 4`，需要单独抽出来。
 *
 * 实测全部取值（2026-11-11，24 个联赛分组）：
 * `["1","1/2","1/4","1/8","10","16","18","20","26","3","38","4","6","7","8th Finals","Clausura - Quadrangular - Round 4"]`
 *
 * 未收录的写法原样返回，不猜、不硬编。
 */

/** 精确匹配的映射表（键统一小写、去掉尾部 s 后再查）。 */
const CUP_STAGE_ZH: Record<string, string> = {
  // ── 分数形式：杯赛轮次，不是比分 ──
  "1/2": "半决赛",
  "1/4": "四分之一决赛",
  "1/8": "八分之一决赛",
  "1/16": "十六分之一决赛",
  "1/32": "三十二分之一决赛",
  // ── 英文串形式 ──
  final: "决赛",
  "semi final": "半决赛",
  "quarter final": "四分之一决赛",
  "eighth final": "八分之一决赛",
  "8th final": "八分之一决赛",
  "4th final": "四分之一决赛",
  "2nd final": "半决赛",
  "round of 16": "八分之一决赛",
  "round of 32": "十六分之一决赛",
  "round of 64": "三十二分之一决赛",
};

/** 分组赛：`Group A` / `Grp. A` / `Group 3` → `A 组` / `3 组` */
const GROUP_RE = /^(?:group|grp\.?)\s*([a-z0-9]+)$/i;
/** 复合串里的 `Round N` 段，如 `Clausura - Quadrangular - Round 4` */
const ROUND_IN_RE = /\bround\s*(\d+)\b/i;

/** 归一化：小写、去多余空格、去掉末尾的 `(s)` 与复数 s。 */
function normalize(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\(s\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/s$/, "");
}

/**
 * 把单个阶段值转成中文。识别不出时返回 `null`（由调用方决定怎么兜底）。
 */
export function stageToZh(raw?: string): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // 纯数字 → 联赛轮次
  if (/^\d+$/.test(s)) return `第 ${s} 轮`;

  // 分组
  const g = s.match(GROUP_RE);
  if (g) return `${g[1].toUpperCase()} 组`;

  // 精确表（先查原串小写，再查归一化后的）
  const direct = CUP_STAGE_ZH[normalize(s)];
  if (direct) return direct;

  // 复合串里抽 Round N（`Clausura - Quadrangular - Round 4`）
  const r = s.match(ROUND_IN_RE);
  if (r) return `第 ${r[1]} 轮`;

  return null;
}

/**
 * 计算一个分组里所有比赛的阶段标签。
 *
 * 两个必须处理的情况：
 * 1. **联赛名里已经带阶段**：实测 `league.name = "UEFA Women's Europa Cup - 8th Finals"`
 *    同时 `tournamentStage = "8th Finals"`。直接拼接会渲染成
 *    `… - 8th Finals 八分之一决赛`（阶段重复一次）。这里检测到名称末尾
 *    已含同一阶段时，把它从名称里剥掉，只显示一次中文。
 * 2. **一天内有多个阶段**：去重后全部保留（`第 1 轮 / 第 2 轮`），不丢掉信息。
 *
 * @returns `stage` 为去重后的阶段标签；`name` 为剥掉重复阶段后的联赛名。
 */
export function stageSummary(
  leagueName: string,
  matches: { tournamentStage?: string }[],
): { name: string; stages: string[]; rawStages: string[] } {
  const rawStages: string[] = [];
  for (const m of matches) {
    const raw = m.tournamentStage?.trim();
    if (raw && !rawStages.includes(raw)) rawStages.push(raw);
  }

  let name = leagueName;
  const stages: string[] = [];
  for (const raw of rawStages) {
    // 名称末尾已含该阶段（大小写不敏感）→ 从名称里剥掉，避免重复。
    // 两个护栏：
    //  - 纯数字阶段（轮次）绝不参与剥离：`Friendlies U21` 的 `tournamentStage = "1"`
    //    会把 U21 的尾巴当阶段削掉，变成 `Friendlies U2`；
    //  - 必须是词边界（前面是空格/连字符/括号），避免削到单词内部。
    if (/^\d+$/.test(raw.trim())) {
      const zhNum = stageToZh(raw);
      if (zhNum && !stages.includes(zhNum)) stages.push(zhNum);
      continue;
    }
    const lowerName = name.toLowerCase();
    const idx = lowerName.lastIndexOf(raw.toLowerCase());
    const before = idx > 0 ? name[idx - 1] : " ";
    const after = idx + raw.length < name.length ? name[idx + raw.length] : " ";
    const boundary = /[\s\-–—(（·]/.test(before) && /[\s)）\-–—·]/.test(after);
    if (idx >= 0 && boundary && idx + raw.length >= name.trim().length - 1) {
      name = name.slice(0, idx).replace(/[\s-]+$/, "");
    }
    const zh = stageToZh(raw);
    const label = zh ?? raw;
    if (!stages.includes(label)) stages.push(label);
  }

  return { name: name.trim(), stages, rawStages };
}