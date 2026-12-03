/**
 * 比赛页「数据洞察」的句式翻译。
 *
 * 上游 insights 是模板句 + statValues 数字，{0} {1}… 是占位符。这里按模板做
 * 中文改写，占位符位置可以重排（中文语序和英文不同），替换仍在调用方做。
 *
 * 设计取舍：宁可少显示，也不显示英文。命中不到模板时返回 null，调用方丢弃这条，
 * 而不是把英文原句渲染出来。
 */
const TEMPLATES: Record<string, string> = {
  "Have scored {0} goals in their last {1} matches": "最近{1}场比赛打进{0}球",
  "{0} has created the most big chances for {1} ({2})":
    "{0}为{1}创造了全队最多的绝佳机会（{2}次）",
  "{0} has the most shots on target per match for {1} ({2})":
    "{0}是{1}场均射正最多的球员（{2}次）",
  "{0} have won the previous {2} matches against {1}.":
    "{0}在最近{2}次对阵{1}的比赛中全部取胜。",
  "{0} haven't lost to {1} in their last {2} meetings ({3}W, {4}D).":
    "{0}最近{2}次对阵{1}保持不败（{3}胜、{4}平）。",
  "{0} is ranked {1} in big chances created in the competition ({2})":
    "{0}的绝佳机会创造数在赛事中排第{1}位（{2}次）",
};

/** 返回中文模板（占位符保留），未收录返回 null。 */
export function zhInsight(template: string | undefined | null): string | null {
  if (!template) return null;
  return TEMPLATES[template.trim()] ?? null;
}