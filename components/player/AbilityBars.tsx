import { SectionTitle } from "./ui";
import { groupLabel, traitLabel, traitScopeLabel } from "./labels";
import type { StatGroup } from "./types";
import type { PlayerTraitsData } from "./types";

/**
 * 五维能力分档 + 球员特性。
 *
 * ## 五维数据来源（P1）
 *
 * `firstSeasonStats.statsSection.items` 上游已经把 41 项统计分成 5 组
 * （shooting / passing / possession / defending / discipline），**每项自带
 * `percentileRank`**（同位置百分位 0–100）。所以属于「情况 B：有逐项百分位」，
 * 但比需求书预想的更省事 —— 分组本身就是五维，不需要按统计名手工归并。
 *
 * 聚合方式：每维 = 该组所有条目 `percentileRank` 的**算术平均**，
 * 缺项（`percentileRank` 非数字）直接跳过、不当 0 —— 否则「没统计」会被
 * 误读成「同位置垫底」。
 *
 * **刻意不做加权**：上游没有给权重。自己分配一套权重会让这个数字变成
 * 我们的发明，用户拿去跟 fotmob 对比必然对不上。均值是唯一不需要额外
 * 假设的聚合方式。
 *
 * 纪律维例外：上游只有黄牌 / 红牌两项，且百分位越高 = 牌越多 = 越差。
 * 因此取 `100 - 均值`，保证全表「条越长越好」的语义一致。
 *
 * ## 特性数据来源（P2）
 *
 * `playerData.traits` 形状：
 *   { key: "stats_comparison_att_mid_wingers",
 *     title: "Stats compared to other attacking midfielders/wingers",
 *     items: [{ key: "chances_created", title: "Chances created", value: 0.71 }, ...] }
 *
 * `value` 是 0–1 的百分位（越高越强），不是绝对值 —— 所以既给条形也用整数
 * 直接展示，避免被读成「0.71 个进球」。上游按位置给不同基准（中场 / 门将 /
 * 前锋各 6 项），组件不写死条目，完全照 `items` 渲染。
 *
 * 两块的任一数据缺失都整块不渲染，不造假。
 */

/** 纪律维需要反转：牌越多百分位越高，但那是「越差」 */
const INVERTED = new Set(["discipline"]);

interface Ability {
  key: string;
  label: string;
  score: number;
}

function toAbilities(groups: StatGroup[]): Ability[] {
  const out: Ability[] = [];
  for (const g of groups) {
    const vals = (g.items ?? [])
      .map((it) => it.percentileRank)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (vals.length === 0) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const key = g.localizedTitleId ?? "";
    out.push({
      key: key || g.title || String(out.length),
      label: groupLabel(g),
      score: Math.max(0, Math.min(100, INVERTED.has(key) ? 100 - mean : mean)),
    });
  }
  return out;
}

export function AbilityBars({
  groups,
  traits,
}: {
  groups: StatGroup[];
  traits?: PlayerTraitsData | null;
}) {
  const abilities = toAbilities(groups);
  const traitItems = (traits?.items ?? []).filter(
    (it) => typeof it?.value === "number" && Number.isFinite(it.value),
  );

  if (abilities.length === 0 && traitItems.length === 0) return null;

  return (
    <>
      {abilities.length > 0 ? (
        <section data-p8="ability-bars">
          <SectionTitle
            right={
              <span className="fs-14 tabular-nums" style={{ color: "var(--fm-ink-4)" }}>
                同位置百分位
              </span>
            }
          >
            能力概览
          </SectionTitle>
          <ul className="px-4 pb-3">
            {abilities.map((a) => (
              <li key={a.key} data-p8="ability-bar" className="py-[5px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className="fs-14 font-semibold"
                    style={{ color: "var(--fm-ink-2)" }}
                  >
                    {a.label}
                  </span>
                  <span
                    className="shrink-0 fs-14 tabular-nums"
                    style={{ color: "var(--fm-ink-3)" }}
                  >
                    {Math.round(a.score)}
                  </span>
                </div>
                <div
                  className="mt-1 overflow-hidden"
                  style={{ height: 4, borderRadius: 2, background: "var(--fm-ink-4)" }}
                  role="img"
                  aria-label={`${a.label} ${Math.round(a.score)} 百分位`}
                >
                  <div
                    style={{
                      width: `${a.score}%`,
                      height: "100%",
                      borderRadius: 2,
                      background: "var(--color-brand)",
                      // 低分条淡一些，避免与高分同样抢眼
                      opacity: a.score < 25 ? 0.45 : 1,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {traitItems.length > 0 ? (
        <section
          data-p8="traits"
          style={
            abilities.length > 0
              ? { borderTop: "1px solid var(--fm-line)" }
              : undefined
          }
        >
          <SectionTitle
            right={
              <span className="shrink-0 fs-14" style={{ color: "var(--fm-ink-4)" }}>
                {traitScopeLabel(traits?.key ?? "")}
              </span>
            }
          >
            球员特性
          </SectionTitle>
          <ul className="flex flex-wrap gap-1.5 px-4 pb-3">
            {traitItems.map((it) => {
              const pct = Math.round(Math.max(0, Math.min(1, it.value as number)) * 100);
              const strong = pct >= 70;
              const weak = pct < 30;
              return (
                <li
                  key={it.key ?? it.title}
                  data-p8="trait"
                  className="flex items-center gap-1.5 rounded-full px-[9px] py-[3px]"
                  style={{
                    background: "var(--fm-hover)",
                    // 强项用品牌色描边突出，弱项压暗，中间项保持中性
                    border: `1px solid ${strong ? "var(--color-brand)" : "transparent"}`,
                    opacity: weak ? 0.6 : 1,
                  }}
                  title={`${traitLabel(it.key ?? "", it.title)}：同位置第 ${pct} 百分位`}
                >
                  <span
                    className="fs-14 font-semibold"
                    style={{ color: "var(--fm-ink-2)" }}
                  >
                    {traitLabel(it.key ?? "", it.title)}
                  </span>
                  <span
                    className="fs-14 font-semibold tabular-nums"
                    style={{ color: strong ? "var(--color-brand)" : "var(--fm-ink-4)" }}
                  >
                    {pct}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}