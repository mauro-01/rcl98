import type { RNG } from './rng';

export type Pos = 'GK' | 'LB' | 'CB' | 'RB' | 'LM' | 'CM' | 'RM' | 'LW' | 'ST' | 'RW';
/** Coarse line a specific position belongs to. */
export type PosLine = 'GK' | 'DEF' | 'MID' | 'ATT';
export type FormArrow = '↑' | '↗' | '→' | '↘' | '↓';
export type Mentality = 'DEFEND' | 'BALANCED' | 'ATTACK';
export type Formation = '4-4-2' | '4-3-3' | '4-5-1' | '5-3-2';
export type CityMood = 'CALM' | 'RESTLESS' | 'TENSE' | 'HOSTILE' | 'BOILING';
export type Tier = 'CONTENDER' | 'MID' | 'SCRAPPER';
export type AttrKey =
  | 'pace'
  | 'shooting'
  | 'passing'
  | 'defending'
  | 'stamina'
  | 'penalties'
  | 'reflexes'
  | 'handling'
  | 'positioning';
export type TeamFocus = 'STAMINA' | 'SET_PIECES' | 'PRESSING' | 'FINISHING';
export type MatchSide = 'home' | 'away';
export type MatchEventKind = 'goal' | 'chance' | 'save' | 'card' | 'red' | 'injury' | 'sub' | 'info' | 'pen' | 'whistle';
export type ResultKind = 'W' | 'D' | 'L';

export interface Attrs {
  pace: number;
  shooting: number;
  passing: number;
  defending: number;
  stamina: number;
  penalties: number;
  /** Goalkeeper-only attributes. Outfield lines carry no weight on them. */
  reflexes: number;
  handling: number;
  positioning: number;
}

/** Hidden personality traits, 0-100. */
export interface Traits {
  ambition: number;
  loyalty: number;
  nerves: number;
}

export interface Player {
  id: string;
  name: string;
  pos: Pos;
  age: number;
  /** True base overall skill (weighted attributes). Never altered by form, fitness or mood — only by generation and completed training. */
  ovr: number;
  attrs: Attrs;
  /** 0-100. Depletes during matches, recovers weekly. */
  fitness: number;
  /** 0-100. */
  morale: number;
  formArrow: FormArrow;
  /** £k */
  value: number;
  /** £k per week */
  wage: number;
  injuredWeeks: number;
  suspendedMatches: number;
  /** Major-scandal ban: ineligible for selection for the rest of the season. */
  suspendedUntilSeasonEnd: boolean;
  yellows: number;
  traits: Traits;
  // season stats
  apps: number;
  goals: number;
  assists: number;
  ratingSum: number;
  ratingCount: number;
  lastRating: number;
  // transfer flags
  listed: boolean;
  /** Manager opt-in: only transferable players attract bids and can be sold. */
  transferable: boolean;
  freeAgent: boolean;
  /** Youth academy call-up: promoted into the squad after a season-long ban. */
  fromAcademy: boolean;
  /** NEW signing badge: matchdays remaining before it expires. 0 or absent = not a recent signing. */
  newSigningMatches?: number;
}

export interface Team {
  id: string;
  name: string;
  short: string;
  tier: Tier;
  shirt: string;
  trim: string;
  formation: Formation;
  mentality: Mentality;
  squad: Player[];
  /** £k */
  budget: number;
}

export interface TeamStats {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  pts: number;
}

export interface Fixture {
  matchday: number;
  homeId: string;
  awayId: string;
  played: boolean;
  hg: number;
  ag: number;
}

export interface League {
  teams: Team[];
  fixtures: Fixture[];
  table: TeamStats[];
}

export interface MatchEvent {
  minute: number;
  kind: MatchEventKind;
  side: MatchSide | 'none';
  text: string;
}

export interface SimDate {
  day: number;
  month: number;
  year: number;
}

/** One persistent individual training programme: a player plus two attributes. */
export interface IndividualProgram {
  playerId: string | null;
  attrA: AttrKey;
  attrB: AttrKey;
  /** 0-100. At 100 both attributes gain a permanent point. */
  progress: number;
}

export interface TrainingState {
  /** Set-and-forget allocation of the fixed team training point pool. */
  teamPoints: Record<TeamFocus, number>;
  teamProgress: Partial<Record<TeamFocus, number>>;
  /** Up to three persistent programmes. */
  individuals: IndividualProgram[];
}

export interface IncomingOffer {
  id: string;
  playerId: string;
  fromClubId: string;
  fee: number;
  note: string;
}

export interface PendingDrama {
  eventId: string;
  playerId: string;
  secondPlayerId: string | null;
}

/** FA ruling surfaced as a prominent alert on the Overview tab after a doping / betting scandal. */
export interface ScandalAlert {
  /** Scandal that fired (`doping` or `betting`). */
  id: string;
  title: string;
  /** Verbatim ruling text naming the banned players and the reason. */
  text: string;
  /** Players banned until the end of the season. */
  playerIds: string[];
}

export interface LogEntry {
  date: string;
  text: string;
}

export interface SigningRecord {
  playerId: string;
  name: string;
  fee: number;
  /** Signing salary paid out of the same budget pool. */
  salary: number;
}

/** Append-only record of a completed move in the January window (AI-to-AI or involving the manager). */
export interface TransferRecord {
  date: string;
  playerId: string;
  name: string;
  pos: Pos;
  fromClubId: string | null;
  fromClub: string;
  toClubId: string;
  toClub: string;
  /** £k */
  fee: number;
  /** True when the manager's club was either side of the deal. */
  mine: boolean;
}

export interface MatchHistoryEntry {
  md: number;
  res: ResultKind;
  text: string;
  oppPos: number;
  gf: number;
  ga: number;
}

/** Cumulative budget movements for the Overview ledger (£k). */
export interface MoneyLedger {
  /** Fees received for players sold (accepted bids and counters). */
  transferIn: number;
  /** Dressing-room fines recovered into the budget. */
  fines: number;
  /** Fees paid for signings. */
  transferOut: number;
  /** Signing salaries paid from the same budget pool. */
  wages: number;
  /** Specialist doctor fees (Medical Bay and dressing-room events). */
  doctor: number;
  /** President / board extra-budget grants. */
  extraBudget: number;
}

export interface Verdict {
  outcome: 'WIN' | 'LOSE';
  sacked: boolean;
  position: number;
  points: number;
  title: string;
  lines: string[];
}

export interface SaveState {
  version: number;
  seed: number;
  rngState: number;
  clubId: string;
  season: string;
  date: SimDate;
  /** Upcoming matchday, 18-38 (39+ = season over). */
  matchday: number;
  league: League;
  freeAgents: Player[];
  budget: number;
  /** Budget at the start of the run (£k), for the Money Movements ledger. */
  startBudget: number;
  /** Starting rescue budget rolled at run creation (£k). */
  initialBudget: number;
  ledger: MoneyLedger;
  boardTrust: number;
  /** 0 = calm, 100 = boiling. */
  moodValue: number;
  formation: Formation;
  /** Player ids in formation-slot order. `null` = let the assistant fill that slot. */
  startingXI: (string | null)[];
  mentality: Mentality;
  training: TrainingState;
  offers: IncomingOffer[];
  pendingDrama: PendingDrama | null;
  dramaCooldown: number;
  /** At most one major scandal (doping / betting) per season. */
  scandalThisSeason: boolean;
  /** Latest scandal ruling awaiting acknowledgement on the Overview tab, or null. */
  scandalAlert: ScandalAlert | null;
  deadlineDone: boolean;
  verdict: Verdict | null;
  log: LogEntry[];
  signings: SigningRecord[];
  startPoints: number;
  startPosition: number;
  lastResults: string[];
  form: ResultKind[];
  counterOffers: Record<string, number>;
  deadlineSpecials: string[];
  history: MatchHistoryEntry[];
  /** Club ids that have blacklisted the manager for the rest of the season after a lowball. */
  blockedClubs: string[];
  /** Append-only ledger of completed moves in this window; moved players are locked for the window. */
  transferLog: TransferRecord[];
  /** Free-agent signings completed in the current transfer window (capped; resets when a new window opens). */
  freeAgentSignings: number;
}

// ---------------------------------------------------------------- live match

export interface LiveSide {
  teamId: string;
  short: string;
  formation: Formation;
  mentality: Mentality;
  onPitch: Player[];
  /** Player id -> the formation slot they were picked for. */
  roles: Record<string, Pos>;
  bench: Player[];
  subsUsed: number;
  score: number;
  isPlayer: boolean;
  /** City-mood pressure applied to low-nerves players (only for the player's club). */
  pressure: number;
  played: Player[];
}

export interface LiveMatch {
  home: LiveSide;
  away: LiveSide;
  minute: number;
  events: MatchEvent[];
  finished: boolean;
  rng: RNG;
  possession: MatchSide;
  ballX: number;
  ballY: number;
  momentum: number;
  preMood: CityMood;
  autoManage: boolean;
  /** Optional label, used by the player's match commentary header. */
  venue: string;
}

export interface MatchdaySession {
  live: LiveMatch[];
  fixtures: Fixture[];
  playerIndex: number;
}
