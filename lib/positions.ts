/**
 * 位置缩写 → 中文。
 *
 * 上游（FotMob 转会/传闻接口）给的是 `GK / LWB / CDM / ST` 这类缩写，
 * 直接渲染会在中文页面里漏英文。这里给一份共享映射，转会页与传闻页共用。
 */
export const POSITION_ZH: Record<string, string> = {
  GK: "门将",
  CB: "中后卫",
  LB: "左后卫",
  RB: "右后卫",
  LWB: "左翼卫",
  RWB: "右翼卫",
  DM: "后腰",
  CDM: "后腰",
  CM: "中前卫",
  AM: "前腰",
  CAM: "前腰",
  LM: "左前卫",
  RM: "右前卫",
  LW: "左边锋",
  RW: "右边锋",
  ST: "中锋",
  CF: "中锋",
  SS: "影锋",
};

/** 认不出的缩写原样返回（例如上游新加的位号），不硬编。 */
export function zhPosition(label?: string | null): string {
  if (!label) return "";
  const key = label.trim().toUpperCase();
  return POSITION_ZH[key] ?? label;
}
