import { zhTeam } from "@/lib/zhNames";
import { zhPosition } from "@/lib/positions";

/**
 * 转会用到的共享本地化与判定工具。
 *
 * 背景：全局 /transfers 页早就有一份中文映射，但联赛页的 `TransfersPanel`
 * 自己又写了一份英文直出（球队名 Manchester United、位置 RW/CB/ST），
 * 而且把上游 `transferType.localizationKey === "contract"` 直接当成「续约」——
 * 实际上上游对**所有**已签合同都返回 contract，跨队转会也会被标成续约。
 * 这里把映射与判定收敛到一处，两个页面共用。
 */

export interface TransferFee {
  feeText?: string;
  localizedFeeText?: string;
  value?: number | null;
}

export interface TransferLike {
  name?: string;
  playerId?: number;
  position?: { label?: string; key?: string } | null;
  transferDate?: string;
  fromClub?: string;
  fromClubFullName?: string;
  fromClubId?: number;
  toClub?: string;
  toClubFullName?: string;
  toClubId?: number;
  fee?: TransferFee | string | null;
  amountEuroEstimated?: number | null;
  transferType?: { text?: string; localizationKey?: string } | null;
  onLoan?: boolean;
  contractExtension?: boolean;
}

/** 自由球员不是俱乐部，zhTeam 查不到，单独给中文。 */
const FREE_AGENT = new Set(["Free agent", "Free Agent", "Without Club", "No club"]);

/**
 * zhTeam 的词典以主流联赛为主，转会流里的小球队（爱尔兰、以色列、哥伦比亚等）
 * 查不到就会原样返回英文。这里给当前上游里出现的写法补一层兜底；
 * 长期还是应该收进 `lib/zhNames.ts`。
 */
const CLUB_ZH_EXTRA: Record<string, string> = {
  "Sligo Rovers": "斯莱戈流浪者",
  "Bohemian FC": "波希米亚人",
  "FC Vaduz": "瓦杜兹",
  "Nordic United FC": "北欧联",
  "San Jose": "圣何塞",
  "Argentinos Juniors": "阿根廷青年人",
  "Maccabi Petach Tikva": "佩塔提克瓦马卡比",
  KACM: "马拉喀什卡瓦卡布",
  Derby: "德比郡",
  "NFC Volos": "沃洛斯NFC",
  Örebro: "厄勒布鲁",
  "Charleston Battery": "查尔斯顿电池",
  "IFK Värnamo": "韦纳穆",
  "IFK Norrköping": "北雪平",
  "Racing Club": "竞技俱乐部",
  Estudiantes: "拉普拉塔大学生",
  "San Lorenzo": "圣洛伦索",
  "Independiente Rivadavia": "里瓦达维亚独立",
  Cincinnati: "辛辛那提",
  "Beitar Jerusalem": "耶路撒冷贝塔",
  "Ironi Ashdod": "阿什杜德伊罗尼",
  "Internacional de Bogotá": "波哥大国际",
  "Al-Jazira": "半岛",
  Orlando: "奥兰多城",
  Hatta: "哈塔",
  Padova: "帕多瓦",
  "Forte Virtus": "维尔图斯",
  Dumbarton: "邓巴顿",
  Stenhousemuir: "斯坦豪斯缪尔",
  Philadelphia: "费城联",
  Tigre: "蒂格雷",
  Independiente: "独立",
  "Real Valladolid": "巴拉多利德",
  "FC Midtjylland": "中日德兰",
  "St. Johnstone": "圣约翰斯通",
  Rudeš: "鲁代什",
  Khorfakkan: "豪尔费坎",
  "Shabab Al-Ahli Dubai FC": "迪拜青年国民",
  "Kalba FC": "卡尔巴",
  TPS: "TPS图尔库",
  AIK: "AIK索尔纳",
};

/** 俱乐部名 → 中文（自由球员、词典兜底、查不到原样返回）。 */
export function clubName(name: string | undefined | null, lang = "zh"): string {
  if (!name) return "—";
  const n = name.trim();
  if (FREE_AGENT.has(n)) return lang === "en" ? n : "自由球员";
  const hit = zhTeam(n, lang);
  return lang !== "en" && hit === n ? CLUB_ZH_EXTRA[n] ?? n : hit;
}

/** 金额统一大写简写：€159.3M / €70M / €689K。 */
export function euro(v: number): string {
  if (v >= 1_000_000_000) {
    const b = v / 1_000_000_000;
    return `€${b >= 10 ? Math.round(b) : Math.round(b * 10) / 10}B`;
  }
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `€${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10}M`;
  }
  if (v >= 1_000) return `€${Math.round(v / 1_000)}K`;
  return `€${v}`;
}

/** 可读金额：fee.value 优先，其次 amountEuroEstimated。 */
export function transferAmount(t: TransferLike): number | null {
  if (typeof t.fee === "object" && t.fee && typeof t.fee.value === "number" && t.fee.value > 0) {
    return t.fee.value;
  }
  if (typeof t.amountEuroEstimated === "number" && t.amountEuroEstimated > 0) {
    return t.amountEuroEstimated;
  }
  return null;
}

function feeTextOf(t: TransferLike): string {
  if (typeof t.fee === "string") return t.fee.trim();
  const raw = (t.fee?.feeText ?? "").trim();
  return raw;
}

/** 位置标签：缩写 → 中文全称（RW → 右边锋）。 */
export function positionLabel(position?: { label?: string; key?: string } | null): string {
  const raw = position?.label ?? position?.key ?? "";
  return zhPosition(raw);
}

/** 同队前后 = 续约；其余按租借/自由转会/转会判定，不信任上游的 contract 枚举。 */
export function transferKind(t: TransferLike, lang = "zh"): string {
  const en = lang === "en";
  const sameClub =
    t.fromClubId != null &&
    t.toClubId != null &&
    String(t.fromClubId) === String(t.toClubId);
  if (sameClub || t.contractExtension) return en ? "Extension" : "续约";
  if (t.onLoan) return en ? "Loan" : "租借";

  const key = (t.transferType?.localizationKey ?? "").toLowerCase();
  const raw = feeTextOf(t).toLowerCase();
  if (key.includes("free") || raw === "free transfer" || raw === "free") {
    return en ? "Free" : "自由转会";
  }
  if (transferAmount(t)) return en ? "Transfer" : "转会";
  if (raw === "undisclosed") return en ? "Undisclosed" : "未披露";
  // 上游对已签合同统一返回 contract，跨队情况下按普通转会显示
  return en ? "Transfer" : "转会";
}

/** 费用列：有金额显示金额，否则显示判定出的转会类型。 */
export function feeLabel(t: TransferLike, lang = "zh"): string {
  const amount = transferAmount(t);
  if (amount) return euro(amount);
  return transferKind(t, lang);
}

/** 只保留「转入或转出方属于当前联赛」的记录（用于联赛页过滤）。 */
export function filterByLeagueTeams(
  list: TransferLike[],
  teamIds?: Iterable<number | string>,
): TransferLike[] {
  const ids = new Set<string>();
  if (teamIds) for (const id of teamIds) ids.add(String(id));
  if (!ids.size) return list;
  return list.filter(
    (t) =>
      (t.fromClubId != null && ids.has(String(t.fromClubId))) ||
      (t.toClubId != null && ids.has(String(t.toClubId))),
  );
}
