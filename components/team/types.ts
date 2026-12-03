/**
 * 球队 / 球员页面的本地类型定义。
 *
 * `lib/leagueTypes.ts` 里的 TeamPayload 与真实 payload 有出入（`fixtures.allFixtures`
 * 是对象、`stats.players` 是榜单对象、`table` 是数组），这里按实测结构重新声明，
 * 只在本目录内使用，不改 lib。
 */

/* --------------------------------- 球队 --------------------------------- */

export interface SquadMember {
  id: number;
  name: string;
  shirtNumber?: number | null;
  ccode?: string | null;
  cname?: string | null;
  role?: { key?: string | null; fallback?: string | null } | null;
  injury?: unknown;
  rating?: number | null;
  goals?: number | null;
  penalties?: number | null;
  assists?: number | null;
  ycards?: number | null;
  rcards?: number | null;
  positionIds?: string | null;
  positionIdsDesc?: string | null;
  height?: number | null;
  age?: number | null;
  transferValue?: number | null;
  excludeFromRanking?: boolean;
}

export interface SquadGroup {
  title: string;
  members: SquadMember[];
}

export interface FixtureSide {
  id: number | string;
  name: string;
  score?: number;
}

export interface TeamFixtureItem {
  id: number | string;
  pageUrl?: string;
  opponent?: FixtureSide;
  home?: FixtureSide;
  away?: FixtureSide;
  result?: number;
  notStarted?: boolean;
  displayTournament?: boolean;
  tournament?: { name?: string; stage?: string; leagueId?: number };
  status?: {
    utcTime: string;
    started?: boolean;
    finished?: boolean;
    cancelled?: boolean;
    scoreStr?: string;
    reason?: { short?: string; long?: string };
  };
}

/** `overview.topPlayers` 的榜单条目（按评分/进球/助攻） */
export interface TeamTopPlayer {
  id?: number;
  name?: string;
  rank?: number;
  ccode?: string;
  teamId?: number;
  teamName?: string;
  value?: number;
  stat?: { name?: string; value?: number; format?: string; fractions?: number };
}

export interface TeamTopPlayers {
  byRating?: { players?: TeamTopPlayer[]; seeAllLink?: string };
  byGoals?: { players?: TeamTopPlayer[]; seeAllLink?: string };
  byAssists?: { players?: TeamTopPlayer[]; seeAllLink?: string };
  seeAllUrl?: string;
}

/** `stats.players` 的每一项 —— 队内某榜单的前三名 */
export interface StatLeader {
  id: number;
  name: string;
  rank?: number;
  ccode?: string;
  teamId?: number;
  teamName?: string;
  value: number;
  stat?: { name?: string; value?: number; format?: string; fractions?: number };
}

export interface StatBoard {
  header: string;
  localizedTitleId?: string;
  participant?: StatLeader;
  topThree?: StatLeader[];
}

export interface TableRow {
  name: string;
  shortName?: string;
  id: number;
  idx: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  scoresStr?: string;
  goalConDiff?: number;
  pts: number;
  qualColor?: string | null;
  deduction?: number | null;
}

export interface TableBlock {
  data?: {
    leagueId?: number;
    leagueName?: string;
    ccode?: string;
    legend?: { title: string; tKey?: string; color: string; indices: number[] }[];
    table?: { all?: TableRow[]; home?: TableRow[]; away?: TableRow[] };
  };
}

export interface TransferItem {
  name: string;
  playerId?: number;
  position?: { label?: string; key?: string };
  transferDate?: string;
  fromClub?: string;
  fromClubId?: number;
  toClub?: string;
  toClubId?: number;
  fee?: { feeText?: string; localizedFeeText?: string; value?: number };
  transferType?: { text?: string };
  onLoan?: boolean;
  fromDate?: string;
  toDate?: string;
  marketValue?: number;
}

export interface TrophyEntry {
  name: string;
  leagueId?: string;
  won?: number;
  runnerup?: number;
  seasonsWon?: string;
  seasonsRunnerup?: string;
}

export interface TeamPayloadData {
  details: {
    id: number;
    name: string;
    shortName?: string;
    country?: string;
    ccode?: string;
    isNationalTeam?: boolean;
    primaryLeagueId?: number;
    primaryLeagueName?: string;
    leagueName?: string;
    teamColor?: string;
  };
  history?: { trophyList?: TrophyEntry[] | null; coachHistory?: unknown };
  fixtures?: {
    allFixtures?:
      | { fixtures?: TeamFixtureItem[]; nextMatch?: TeamFixtureItem; lastMatch?: TeamFixtureItem }
      | TeamFixtureItem[];
    upcoming?: TeamFixtureItem[];
    past?: TeamFixtureItem[];
  };
  squad?: { squad?: SquadGroup[]; isNationalTeam?: boolean };
  stats?: {
    players?: Record<string, StatBoard>;
    teams?: StatBoard[];
    primaryLeagueId?: number;
    tournamentSeasons?: {
      name: string;
      season: string;
      leagueName: string;
      tournamentId: string;
      parentLeagueId: string;
    }[];
  };
  table?: TableBlock[] | TableBlock;
  transfers?: { data?: Record<string, TransferItem[]> } | null;
  overview?: {
    teamForm?: (string | { resultString?: string })[];
    /** P6 Top rated（按评分） */
    topPlayers?: TeamTopPlayers | null;
    /** P3 赛程难度 */
    fixtureDifficulty?: import("./TeamInfoPanels").FixtureDifficultyData | null;
    /** P4 教练历史（上游按赛季升序，消费方需自行取最新） */
    coachHistory?: import("./TeamInfoPanels").CoachEntry[] | null;
    /** P5 球场信息 */
    venue?: import("./TeamInfoPanels").VenueData | null;
    /** P9 每日摘要（英文原文） */
    newsSummary?: import("./TeamInfoPanels").NewsSummaryData | null;
  };
}

/* --------------------------------- 球员 --------------------------------- */

export interface PlayerInfoItem {
  title?: string;
  translationKey?: string;
  countryCode?: string;
  value?: {
    fallback?: unknown;
    numberValue?: number;
    key?: string | null;
    dateValue?: string;
  };
}

export interface RecentMatch {
  teamId?: number;
  teamName?: string;
  opponentTeamId?: number;
  opponentTeamName?: string;
  isHomeTeam?: boolean;
  id?: number;
  matchDate?: { utcTime?: string };
  matchPageUrl?: string;
  leagueId?: number;
  leagueName?: string;
  homeScore?: number;
  awayScore?: number;
  minutesPlayed?: number;
  goals?: number;
  assists?: number;
  yellowCards?: number;
  redCards?: number;
  ratingProps?: { rating?: string | number; isTopRating?: boolean };
  playerOfTheMatch?: boolean;
  onBench?: boolean;
  playedInMatch?: boolean;
}

export interface TrophyTournament {
  ccode?: string;
  leagueId?: number;
  leagueName?: string;
  seasonsWon?: string[];
  seasonsRunnerUp?: string[];
}

export interface TrophyTeam {
  ccode?: string;
  teamId?: number;
  teamName?: string;
  tournaments?: TrophyTournament[];
}

export interface PlayerTrophies {
  playerTrophies?: TrophyTeam[];
  coachTrophies?: TrophyTeam[];
}

export interface CareerEntry {
  teamId?: number;
  team?: string;
  startDate?: string;
  endDate?: string | null;
  active?: boolean;
  appearances?: string;
  goals?: string;
  assists?: string;
}

export interface CareerHistory {
  careerItems?: Record<string, { teamEntries?: CareerEntry[] }>;
}

export interface PlayerTraits {
  key?: string;
  title?: string;
  items?: { key?: string; title?: string; value?: number }[];
}

export interface PlayerData {
  id: number;
  name: string;
  birthDate?: string;
  contractEnd?: string;
  isCoach?: boolean;
  isCaptain?: boolean;
  ccode?: string;
  countryName?: string;
  primaryTeam?: { teamId?: number; teamName?: string };
  positionDescription?: {
    primaryPosition?: { label?: string; key?: string };
    positions?: {
      strPos?: { label?: string; key?: string };
      occurrences?: number;
      isMainPosition?: boolean;
    }[];
  };
  playerInformation?: PlayerInfoItem[];
  statSeasons?: {
    seasonName?: string;
    tournaments?: { name?: string; tournamentId?: number; hasDeepStats?: boolean }[];
  }[];
  recentMatches?: RecentMatch[];
  trophies?: PlayerTrophies;
  careerHistory?: CareerHistory;
  traits?: PlayerTraits;
  marketValues?: { values?: { date?: string; value?: number; currency?: string }[] };
  nextMatch?: {
    matchId?: number;
    homeName?: string;
    awayName?: string;
    matchDate?: string;
    leagueName?: string;
    status?: { utcTime?: string };
  };
}
