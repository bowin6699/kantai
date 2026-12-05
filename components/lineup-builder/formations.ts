/**
 * 阵型定义：每个位置的归一化坐标（0–1），x 为纵深（0=本方球门，1=对方球门），
 * y 为横向（0=上边线，1=下边线）。渲染时再乘到 viewBox 的 105×68 上。
 *
 * 只放 4 套阵型，覆盖 fotmob 最常用的几种（需求要求至少 4 种）。
 */
export type SlotKey = "GK" | "DEF" | "MID" | "FWD";

export interface Slot {
  /** 稳定的位置 id，用作 React key 与「哪个位置已选人」的标识 */
  id: string;
  /** 位置分组，用来在球员列表里按位置筛人 */
  group: SlotKey;
  /** 位置中文简称 */
  label: string;
  /** 归一化坐标 */
  x: number;
  y: number;
}

export interface Formation {
  name: string;
  slots: Slot[];
}

/** 一行球员：给定 y 值与该行的 x，按人数均分横向位置。 */
function row(group: SlotKey, label: string, count: number, x: number, prefix: string): Slot[] {
  const out: Slot[] = [];
  for (let i = 0; i < count; i++) {
    // 单人居中；多人从 0.5 向两侧展开，避免贴边。
    // 五人一排（3-5-2 中场）时边距收到 0.08：390 宽手机上相邻圆钮间距 ≈45px，
    // 44px 命中区与名字底托都不会压到下一个位置；四人及以下保持原来的 0.12。
    const edge = count >= 5 ? 0.08 : 0.12;
    const spread = count === 1 ? 0.5 : edge + i * ((1 - 2 * edge) / (count - 1));
    out.push({ id: `${prefix}${i}`, group, label, x, y: spread });
  }
  return out;
}

export const FORMATIONS: Formation[] = [
  {
    name: "4-4-2",
    slots: [
      { id: "gk", group: "GK", label: "门将", x: 0.05, y: 0.5 },
      ...row("DEF", "后卫", 4, 0.24, "d"),
      ...row("MID", "中场", 4, 0.48, "m"),
      ...row("FWD", "前锋", 2, 0.74, "f"),
    ],
  },
  {
    name: "4-3-3",
    slots: [
      { id: "gk", group: "GK", label: "门将", x: 0.05, y: 0.5 },
      ...row("DEF", "后卫", 4, 0.24, "d"),
      ...row("MID", "中场", 3, 0.48, "m"),
      ...row("FWD", "前锋", 3, 0.74, "f"),
    ],
  },
  {
    name: "4-2-3-1",
    slots: [
      { id: "gk", group: "GK", label: "门将", x: 0.05, y: 0.5 },
      ...row("DEF", "后卫", 4, 0.24, "d"),
      ...row("MID", "后腰", 2, 0.42, "dm"),
      ...row("MID", "前腰", 3, 0.61, "am"),
      ...row("FWD", "前锋", 1, 0.78, "f"),
    ],
  },
  {
    name: "3-5-2",
    slots: [
      { id: "gk", group: "GK", label: "门将", x: 0.05, y: 0.5 },
      ...row("DEF", "后卫", 3, 0.24, "d"),
      ...row("MID", "中场", 5, 0.48, "m"),
      ...row("FWD", "前锋", 2, 0.74, "f"),
    ],
  },
];

/** 位置分组 → 中文名，用于球员列表筛选。 */
export const GROUP_ZH: Record<SlotKey, string> = {
  GK: "门将",
  DEF: "后卫",
  MID: "中场",
  FWD: "前锋",
};

/** fotmob squad 的分组 key → 我方位置分组。 */
export const SQUAD_GROUP_TO_SLOT: Record<string, SlotKey> = {
  keepers: "GK",
  defenders: "DEF",
  midfielders: "MID",
  attackers: "FWD",
};