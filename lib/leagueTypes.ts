export interface LeagueDetails {
  id: number;
  type: string;
  name: string;
  selectedSeason: string;
  latestSeason: string;
  shortName?: string;
  country?: string;
  gender?: string;
  leagueColor?: string;
  isCurrentSeason?: boolean;
  seopath?: string;
}

export interface LeagueTableRow {
  name: string;
  shortName?: string;
  id: number;
  pageUrl?: string;
  deduction?: number | null;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  scoresStr: string;
  goalConDiff: number;
  pts: number;
  idx: number;
  qualColor?: string | null;
}

export interface LeagueLegend {
  title: string;
  tKey: string;
  color: string;
  indices: number[];
}

export interface LeagueTableBlock {
  data: {
    ccode?: string;
    leagueId?: number;
    leagueName?: string;
    legend?: LeagueLegend[];
    table: Record<string, LeagueTableRow[]>;
    selectedSeason?: string;
    isCurrentSeason?: boolean;
  };
  tableFilterTypes?: string[];
  teamForm?: Record<string, string[]>;
}

export interface LeagueFixture {
  round: string;
  roundName?: number;
  id: string;
  pageUrl?: string;
  home: { name: string; shortName?: string; id: string | number };
  away: { name: string; shortName?: string; id: string | number };
  status: {
    utcTime: string;
    started: boolean;
    finished: boolean;
    cancelled?: boolean;
    scoreStr?: string;
    reason?: { short: string; long: string };
    liveTime?: { short: string };
  };
}

export interface LeaderParticipant {
  id: number;
  name: string;
  rank: number;
  ccode?: string;
  teamId?: number;
  teamName?: string;
  value: number;
  stat?: { name: string; value: number; format?: string; fractions?: number };
}

export interface LeaderBoard {
  header: string;
  name?: string;
  category?: string;
  topThree?: LeaderParticipant[];
  participant?: LeaderParticipant;
  order?: number;
}

/* ------------------------------ 杯赛对阵图 ------------------------------ */

/**
 * 对阵图里的一场比赛。上游有两种形状：
 * - 新版（欧冠 / 足总杯）：`{ matchId, home: { id, name, score, winner }, away: {...}, status }`
 * - 旧版（世界杯）：`{ matchID, homeTeam, awayTeam, homeScore, awayScore, started, finished, matchDate }`
 */
export interface BracketMatch {
  matchId?: number;
  matchID?: number;
  home?: { id?: number; name?: string; shortName?: string; score?: number | null; winner?: boolean };
  away?: { id?: number; name?: string; shortName?: string; score?: number | null; winner?: boolean };
  homeTeam?: string;
  awayTeam?: string;
  homeTeamID?: number;
  awayTeamID?: number;
  homeScore?: number | null;
  awayScore?: number | null;
  pageUrl?: string;
  started?: boolean;
  finished?: boolean;
  matchDate?: string;
  status?: {
    utcTime?: string;
    started?: boolean;
    finished?: boolean;
    scoreStr?: string;
    reason?: { short?: string; long?: string };
  };
}

/** 对阵图里的一组对阵（两回合赛制也只是一组，两场在 `matches` 里）。 */
export interface BracketMatchup {
  homeTeamId?: number;
  /** 抽签未定时的「另一个可能的主队」（欧冠 2026/27 这类），正赛阶段没有 */
  homeTeamId2?: number;
  awayTeamId?: number;
  awayTeamId2?: number;
  homeTeam?: string;
  homeTeam2?: string;
  awayTeam?: string;
  awayTeam2?: string;
  homeTeamShortName?: string;
  homeTeamShortName2?: string;
  awayTeamShortName?: string;
  awayTeamShortName2?: string;
  stage?: string;
  drawOrder?: number;
  bestOf?: number;
  winner?: number | null;
  homeScore?: number | null;
  awayScore?: number | null;
  tbdTeam1?: boolean;
  tbdTeam2?: boolean;
  hasTwoPossibleMatchups?: boolean;
  matches?: BracketMatch[];
  aggregatedResult?: { homeScore?: number | null; awayScore?: number | null } | null;
  aggregatedWinner?: number | null;
  aggregatedLoser?: number | null;
}

export interface BracketRound {
  stage: string;
  matchups?: BracketMatchup[];
}

export interface BracketPlayoff {
  rounds?: BracketRound[];
  bronzeFinal?: BracketMatchup | null;
  special?: { stage?: string; matchups?: BracketMatchup[] }[];
  draw?: unknown;
  type?: string | null;
  leagueId?: number;
  liveFixtureApiLink?: string;
}

export interface LeaguePayload {
  details: LeagueDetails;
  tabs?: string[];
  table?: LeagueTableBlock[];
  fixtures?: {
    allMatches?: LeagueFixture[];
    hasOngoingMatch?: boolean;
    firstUnplayedMatch?: { firstUnplayedMatchIndex: number; firstUnplayedMatchId: string };
  };
  stats?: {
    players?: LeaderBoard[];
    teams?: LeaderBoard[];
  };
  transfers?: {
    data?: {
      playerName: string;
      fromClub: string;
      toClub: string;
      fee: string;
      date: string;
      fromClubId?: number;
      toClubId?: number;
    }[];
  };
  overview?: {
    topPlayers?: { players?: unknown[]; teams?: unknown[] };
    matches?: { allMatches?: LeagueFixture[] };
  };
  /** 杯赛淘汰赛对阵图，联赛类赛事为 null */
  playoff?: BracketPlayoff | null;
  allAvailableSeasons?: string[];
  seasons?: unknown[];
}

export interface TeamPayload {
  details: {
    id: number;
    name: string;
    shortName?: string;
    country?: string;
    ccode?: string;
    isNationalTeam?: boolean;
    primaryLeagueId?: number;
    leagueName?: string;
    color?: string;
  };
  fixtures?: {
    allFixtures?: TeamFixture[];
    upcoming?: TeamFixture[];
    past?: TeamFixture[];
  };
  squad?: {
    squad?: { title: string; members: TeamMember[] }[];
    isNationalTeam?: boolean;
  };
  stats?: {
    players?: Record<string, { id: number; name: string; value: number }[]>;
    teams?: unknown[];
  };
  overview?: {
    teamForm?: string[];
    seasonStats?: unknown;
    nextMatch?: TeamFixture;
    table?: { all?: LeagueTableRow[]; leagueId?: number };
  };
  transfers?: { data?: unknown[] };
}

export interface TeamFixture {
  id: number | string;
  opponent?: { id: number; name: string; score?: number };
  home?: { id: number | string; name: string; score?: number };
  away?: { id: number | string; name: string; score?: number };
  status?: {
    utcTime: string;
    started?: boolean;
    finished?: boolean;
    cancelled?: boolean;
    scoreStr?: string;
    reason?: { short: string };
  };
  tournament?: { leagueId?: number; name?: string };
}

export interface TeamMember {
  id: number;
  name: string;
  cname?: string;
  rating?: number;
  goals?: number;
  assists?: number;
  positionIds?: string;
  age?: number;
  shirtNumber?: number;
  ccode?: string;
  countryName?: string;
  role?: { key?: string; name?: string; fallback?: string };
  injuryInformation?: unknown;
  marketValue?: number;
  pageUrl?: string;
}

export interface PlayerPayload {
  name: string;
  id: number;
  teamId?: number;
  teamName?: string;
  primaryTeam?: { teamId: number; teamName: string };
  ccode?: string;
  countryName?: string;
  age?: number;
  height?: number;
  weight?: number;
  foot?: string;
  shirtNumber?: number;
  positionDescription?: { primaryPosition?: { label?: string; key?: string } };
  marketValue?: number;
  contractExpiryDate?: string;
  isCoach?: boolean;
  playerInformation?: Record<string, unknown>;
  statSeasons?: {
    seasons?: {
      seasonName: string;
      tournaments?: {
        tournamentName: string;
        tournamentId: number;
        entryId?: string;
        stats?: { name: string; value: number; statFormat?: string }[];
      }[];
    }[];
  };
  playerStats?: { [k: string]: unknown };
}
