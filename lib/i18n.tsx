"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type Lang = "zh" | "en";

type Dict = Record<string, { zh: string; en: string }>;

const D: Dict = {
  /* navigation */
  matches: { zh: "比赛", en: "Matches" },
  news: { zh: "新闻", en: "News" },
  transfers: { zh: "转会", en: "Transfers" },
  leagues: { zh: "联赛", en: "Leagues" },
  search: { zh: "搜索", en: "Search" },
  favourites: { zh: "关注", en: "Favourites" },
  tvGuide: { zh: "电视转播", en: "TV Guide" },
  fifaRanking: { zh: "FIFA 排名", en: "FIFA Ranking" },
  bestRated: { zh: "最佳球员", en: "Best Rated" },
  rumours: { zh: "转会传闻", en: "Rumours" },
  topNews: { zh: "头条", en: "Top News" },

  /* tabs */
  overview: { zh: "概览", en: "Overview" },
  fixtures: { zh: "赛程", en: "Fixtures" },
  results: { zh: "赛果", en: "Results" },
  table: { zh: "积分榜", en: "Table" },
  stats: { zh: "数据", en: "Stats" },
  bracket: { zh: "对阵图", en: "Bracket" },
  squad: { zh: "阵容", en: "Squad" },
  history: { zh: "历史", en: "History" },
  summary: { zh: "赛况", en: "Summary" },
  lineups: { zh: "阵容", en: "Lineups" },
  h2h: { zh: "交锋", en: "H2H" },
  playByPlay: { zh: "文字直播", en: "Play-by-play" },

  /* match */
  live: { zh: "直播", en: "LIVE" },
  fullTime: { zh: "完场", en: "FT" },
  halfTime: { zh: "半场", en: "HT" },
  postponed: { zh: "延期", en: "PSTP" },
  cancelled: { zh: "取消", en: "CANC" },
  notStarted: { zh: "未开始", en: "Not started" },
  today: { zh: "今天", en: "Today" },
  yesterday: { zh: "昨天", en: "Yesterday" },
  tomorrow: { zh: "明天", en: "Tomorrow" },
  matchFacts: { zh: "比赛事件", en: "Match facts" },
  possession: { zh: "控球率", en: "Possession" },
  shots: { zh: "射门", en: "Shots" },
  shotsOnTarget: { zh: "射正", en: "Shots on target" },
  bigChances: { zh: "绝佳机会", en: "Big chances" },
  expectedGoals: { zh: "预期进球", en: "Expected goals (xG)" },
  expectedAssists: { zh: "预期助攻", en: "Expected assists (xA)" },
  passAccuracy: { zh: "传球成功率", en: "Pass accuracy" },
  saves: { zh: "扑救", en: "Saves" },
  corners: { zh: "角球", en: "Corners" },
  fouls: { zh: "犯规", en: "Fouls" },
  yellowCards: { zh: "黄牌", en: "Yellow cards" },
  redCards: { zh: "红牌", en: "Red cards" },
  offsides: { zh: "越位", en: "Offsides" },
  tackles: { zh: "抢断", en: "Tackles" },
  duplicate: { zh: "综合", en: "Overall" },
  attendance: { zh: "上座人数", en: "Attendance" },
  referee: { zh: "主裁判", en: "Referee" },
  stadium: { zh: "球场", en: "Stadium" },
  weather: { zh: "天气", en: "Weather" },

  /* table */
  pos: { zh: "#", en: "#" },
  team: { zh: "球队", en: "Team" },
  played: { zh: "场次", en: "P" },
  wins: { zh: "胜", en: "W" },
  draws: { zh: "平", en: "D" },
  losses: { zh: "负", en: "L" },
  goals: { zh: "进球", en: "GF" },
  goalDiff: { zh: "净胜球", en: "GD" },
  points: { zh: "积分", en: "Pts" },
  form: { zh: "近况", en: "Form" },
  promoted: { zh: "升级", en: "Promotion" },
  relegation: { zh: "降级", en: "Relegation" },
  championsLeague: { zh: "欧冠", en: "Champions League" },
  europaLeague: { zh: "欧联", en: "Europa League" },
  conferenceLeague: { zh: "欧协联", en: "Conference League" },
  relegationPlayoff: { zh: "降级附加赛", en: "Relegation play-off" },

  /* misc */
  allLeagues: { zh: "全部联赛", en: "All leagues" },
  showMore: { zh: "展开", en: "Show more" },
  showLess: { zh: "收起", en: "Show less" },
  expandAll: { zh: "全部展开", en: "Expand all" },
  collapseAll: { zh: "全部收起", en: "Collapse all" },
  loading: { zh: "加载中", en: "Loading" },
  topLeagues: { zh: "顶级联赛", en: "Top leagues" },
  playedShort: { zh: "场", en: "P" },
  goalDiffShort: { zh: "净", en: "GD" },
  pointsShort: { zh: "分", en: "Pts" },
  kickoff: { zh: "开赛时间", en: "Kick-off" },
  liveNow: { zh: "直播", en: "Live" },
  tvBroadcast: { zh: "电视播出", en: "On TV" },
  clear: { zh: "清除", en: "Clear" },
  slotNight: { zh: "凌晨 0-6", en: "00:00-06:00" },
  slotMorning: { zh: "上午 6-12", en: "06:00-12:00" },
  slotAfternoon: { zh: "下午 12-18", en: "12:00-18:00" },
  slotEvening: { zh: "晚上 18-24", en: "18:00-24:00" },
  viewAll: { zh: "查看全部", en: "View all" },
  teams: { zh: "球队", en: "Teams" },
  matchCount: { zh: "场", en: "matches" },
  minutesAgo: { zh: "分钟前", en: "min ago" },
  hoursAgo: { zh: "小时前", en: "h ago" },
  daysAgo: { zh: "天前", en: "d ago" },
  followedTeams: { zh: "关注的球队", en: "Favourite teams" },
  noMatches: { zh: "今日无比赛", en: "No matches today" },
  noData: { zh: "暂无数据", en: "No data" },
  retry: { zh: "重试", en: "Retry" },
  error: { zh: "数据加载失败", en: "Failed to load data" },
  player: { zh: "球员", en: "Player" },
  coach: { zh: "主教练", en: "Coach" },
  age: { zh: "年龄", en: "Age" },
  height: { zh: "身高", en: "Height" },
  foot: { zh: "惯用脚", en: "Foot" },
  shirt: { zh: "号码", en: "Shirt" },
  nationality: { zh: "国籍", en: "Nationality" },
  marketValue: { zh: "身价", en: "Market value" },
  appearances: { zh: "出场", en: "Appearances" },
  minutes: { zh: "分钟", en: "Minutes" },
  goalsScored: { zh: "进球", en: "Goals" },
  assists: { zh: "助攻", en: "Assists" },
  rating: { zh: "评分", en: "Rating" },
  topScorers: { zh: "射手榜", en: "Top scorers" },
  topAssists: { zh: "助攻榜", en: "Top assists" },
  season: { zh: "赛季", en: "Season" },
  all: { zh: "全部", en: "All" },
  home: { zh: "主场", en: "Home" },
  away: { zh: "客场", en: "Away" },
  addToFavourites: { zh: "加入关注", en: "Add to favourites" },
  newsFeed: { zh: "新闻资讯", en: "News feed" },
  latest: { zh: "最新", en: "Latest" },
  transferNews: { zh: "转会动态", en: "Transfer news" },
  done: { zh: "已完成", en: "Done" },
  rumour: { zh: "传闻", en: "Rumour" },
  from: { zh: "来自", en: "From" },
  to: { zh: "加盟", en: "To" },
  fee: { zh: "转会费", en: "Fee" },
  free: { zh: "自由转会", en: "Free" },
  language: { zh: "语言", en: "Language" },
  theme: { zh: "主题", en: "Theme" },
  light: { zh: "浅色", en: "Light" },
  dark: { zh: "深色", en: "Dark" },
  settings: { zh: "设置", en: "Settings" },
  dataSource: { zh: "数据来源", en: "Data source" },
  shotmap: { zh: "射门图", en: "Shot map" },
  momentum: { zh: "攻势", en: "Momentum" },
  averageAge: { zh: "平均年龄", en: "Average age" },
  stadiumCapacity: { zh: "容量", en: "Capacity" },
  noUpcoming: { zh: "暂无赛程", en: "No upcoming fixtures" },
  won: { zh: "胜", en: "W" },
  lost: { zh: "负", en: "L" },
  drew: { zh: "平", en: "D" },
};

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: keyof typeof D | string) => string;
  toggle: () => void;
}

const I18nCtx = createContext<Ctx>({
  lang: "zh",
  setLang: () => {},
  t: (k) => String(k),
  toggle: () => {},
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("zh");

  useEffect(() => {
    const saved = localStorage.getItem("fm-lang") as Lang | null;
    if (saved === "zh" || saved === "en") setLangState(saved);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem("fm-lang", l);
    document.documentElement.lang = l === "zh" ? "zh-CN" : "en";
  }, []);

  const t = useCallback(
    (key: string) => {
      const e = D[key];
      return e ? e[lang] : key;
    },
    [lang],
  );

  const toggle = useCallback(
    () => setLang(lang === "zh" ? "en" : "zh"),
    [lang, setLang],
  );

  const value = useMemo(() => ({ lang, setLang, t, toggle }), [lang, setLang, t, toggle]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export const useI18n = () => useContext(I18nCtx);
