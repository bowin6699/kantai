import type { FmTeamRef } from "./fotmob";

export interface MatchGeneral {
  matchId: string;
  matchName: string;
  matchRound: string;
  leagueId: number;
  leagueName: string;
  leagueRoundName: string;
  parentLeagueId: number;
  countryCode: string;
  homeTeam: { name: string; id: number };
  awayTeam: { name: string; id: number };
  coverageLevel: string;
  matchTimeUTC: string;
  matchTimeUTCDate: string;
  started: boolean;
  finished: boolean;
  teamColors?: {
    lightMode: { home: string; away: string };
    darkMode: { home: string; away: string };
    fontLightMode: { home: string; away: string };
    fontDarkMode: { home: string; away: string };
  };
}

export interface MatchHeader {
  teams: FmTeamRef[];
  status: {
    utcTime: string;
    started: boolean;
    finished: boolean;
    cancelled: boolean;
    scoreStr?: string;
    reason?: { short: string; long: string };
    numberOfHomeRedCards?: number;
    numberOfAwayRedCards?: number;
    liveTime?: { short: string; long: string };
  };
  events?: {
    homeTeamGoals?: Record<string, MatchEvent[]>;
    awayTeamGoals?: Record<string, MatchEvent[]>;
  };
}

export interface MatchEvent {
  reactKey: string;
  type: string;
  time: number;
  timeStr?: number;
  overloadTime?: number | null;
  isHome: boolean;
  player?: { id: number; name: string };
  assistPlayer?: { id: number; name: string } | null;
  playerId?: number;
  nameStr?: string;
  newScore?: [number, number] | null;
  ownGoal?: unknown;
  isPenaltyShootoutEvent?: boolean;
  goalDescription?: string | null;
  card?: string | null;
  swap?: { id: number; name: string }[] | null;
  injury?: boolean;
  [k: string]: unknown;
}

export interface MatchInfoBox {
  "Match Date"?: { utcTime: string };
  Tournament?: { id: number; leagueName: string; roundName?: string; link?: string };
  Stadium?: {
    name: string;
    city: string;
    country: string;
    capacity: number;
    surface?: string;
  };
  Referee?: { text: string; countryCode?: string; country?: string };
  Attendance?: number;
}

export interface StatItem {
  title: string;
  stats: [number | string | null, number | string | null];
  type?: string;
  highlighted?: string;
}

export interface StatGroup {
  title: string;
  stats: StatItem[];
}

export interface MatchStats {
  Periods: Record<string, { stats: StatGroup[] }>;
}

export interface LineupPlayer {
  id: number;
  name: string;
  shirtNumber?: string;
  positionId?: number;
  countryName?: string;
  countryCode?: string;
  age?: number;
  marketValue?: number;
  verticalLayout?: { x: number; y: number };
  horizontalLayout?: { x: number; y: number };
  performance?: { rating?: number | null; fantasyScore?: number | null };
  isStarter?: boolean;
  events?: unknown;
  subbedIn?: number | null;
  subbedOut?: number | null;
}

export interface TeamLineup {
  id: number;
  name: string;
  formation?: string;
  rating?: number;
  starters: LineupPlayer[];
  subs: LineupPlayer[];
  coach?: { id: number; name: string };
  unavailable?: { id: number; name: string; unavailability?: { type: string; expectedReturn?: string } }[];
  averageStarterAge?: number;
  totalStarterMarketValue?: number;
}

export interface MatchLineup {
  homeTeam: TeamLineup;
  awayTeam: TeamLineup;
  lineupType?: string;
}

export interface Shot {
  id: number;
  eventType: string;
  teamId: number;
  playerId: number;
  playerName: string;
  min: number;
  minAdded?: number | null;
  x: number;
  y: number;
  expectedGoals?: number;
  shotType?: string;
  situation?: string;
  period?: string;
  isOnTarget?: boolean;
  isBlocked?: boolean;
  isOwnGoal?: boolean;
  isFromInsideBox?: boolean;
}

export interface H2HMatch {
  time: { utcTime: string };
  league?: { name: string; id: string };
  home: { name: string; id: number };
  away: { name: string; id: number };
  status?: {
    utcTime: string;
    started: boolean;
    finished: boolean;
    cancelled?: boolean;
    scoreStr?: string;
  };
  finished?: boolean;
}

export interface MatchDetail {
  general: MatchGeneral;
  header: MatchHeader;
  nav: string[];
  ongoing?: boolean;
  hasPendingVAR?: boolean;
  content: {
    matchFacts?: {
      events?: { events?: MatchEvent[] };
      infoBox?: MatchInfoBox;
      playerOfTheMatch?: MatchBestPlayer;
      teamForm?: MatchFormRow[][];
      insights?: MatchInsight[];
      topPlayers?: {
        homeTopPlayers?: MatchBestPlayer[];
        awayTopPlayers?: MatchBestPlayer[];
      };
      momentum?: { main?: { data?: { minute: number; value: number }[] } };
    };
    stats?: MatchStats;
    lineup?: MatchLineup;
    shotmap?: { shots: Shot[] };
    h2h?: { matches?: H2HMatch[]; summary?: unknown };
    table?: {
      leagueId: string;
      tournamentNameForUrl?: string;
      teams?: number[];
    };
    liveticker?: { events?: unknown[] };
    momentum?: {
      main?: { data?: { minute: number; value: number }[] };
      [k: string]: unknown;
    };
  };
  seo?: { title?: string; description?: string };
}

export interface MatchBestPlayer {
  id?: number;
  playerId?: number;
  name?: string | { firstName?: string; lastName?: string; fullName?: string };
  teamId?: number | string;
  teamName?: string;
  rating?: number | { num?: string; isTop?: unknown };
  playerRating?: number;
  playerRatingRounded?: string;
  manOfTheMatch?: boolean;
  minutesPlayed?: number;
  color?: string;
  positionLabel?: string;
  isGoalkeeper?: boolean;
}

export interface MatchFormRow {
  result?: number;
  resultString?: string;
  imageUrl?: string;
  linkToMatch?: string;
  date?: { utcTime?: string };
  teamName?: string;
}

export interface MatchInsight {
  type?: string;
  teamId?: number;
  priority?: number;
  defaultText?: string;
  localizedTextId?: string;
  statValues?: { value: number | string; name?: string | null; type?: string }[];
}
