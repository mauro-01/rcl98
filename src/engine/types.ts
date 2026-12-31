import type { RNG } from './rng';

export type Pos = 'GK' | 'LB' | 'CB' | 'RB' | 'LM' | 'CM' | 'CAM' | 'RM' | 'LW' | 'ST' | 'RW';
/** Coarse line a specific position belongs to. */
export type PosLine = 'GK' | 'DEF' | 'MID' | 'ATT';
export type FormArrow = '↑' | '↗' | '→' | '↘' | '↓';
export type Mentality = 'DEFEND' | 'BALANCED' | 'ATTACK';
export type Formation = '4-4-2' | '4-3-3' | '4-3-1-2' | '4-5-1' | '5-3-2';
export type FansMood = 'CALM' | 'RESTLESS' | 'TENSE' | 'HOSTILE' | 'BOILING';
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
/** Team-wide training categories: one slot per trainable attribute, shared by outfielders and keepers. */
export type TeamFocus =
  | 'pace'
  | 'shooting'
  | 'passing'
  | 'defending'
  | 'stamina'
  | 'penalties'
  | 'reflexes'
  | 'handling'
  | 'positioning';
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
  /** OVR when the manager's run began (or when the player first trained): baseline for the Training Camp OVR delta tracker. */
  ovrBaseline?: number;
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
  /** Automatic/emergency suspension call-up (never a manual academy promotion). */
  emergencyCallUp?: boolean;
  /** NEW signing badge: matchdays remaining before it expires. 0 or absent = not a recent signing. */
  newSigningMatches?: number;
  /** Released by the manager's club: blacklisted and barred from re-signing as a free agent. */
  blacklisted?: boolean;
  /** Active position retraining job; absent when the player is not converting. */
  retraining?: { targetPosition: Pos; weeksRemaining: number };
  /** Every primary position this player has previously mastered (instant rollback targets). */
  learnedPositions?: Pos[];
  /** Academy prospects only: nationality, rendered exclusively in the ACADEMY — YOUTH PROSPECTS table. */
  nationality?: string;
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
  /** 0-100 carryover toward the next full-squad block proc per category. */
  teamProgress: Partial<Record<TeamFocus, number>>;
  /** Fractional proportional-credit carryover per category (paid out smoothly across the fit squad). */
  teamCredit: Partial<Record<TeamFocus, number>>;
  /** Rotating squad cursor per category so proportional payouts spread fairly. */
  teamRotation: Partial<Record<TeamFocus, number>>;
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
  /** Rolled layoff length for the training-ground injury scare (optional; normalised in loadGame). */
  weeks?: number;
}

/** FA ruling surfaced as a prominent alert on the Overview tab after a doping / betting / FFP scandal. */
export interface ScandalAlert {
  /** Scandal that fired (`doping`, `betting` or `ffp`). */
  id: string;
  title: string;
  /** Verbatim ruling text naming the banned players or the FFP sanction. */
  text: string;
  /** Players banned until the end of the season (empty for an FFP ruling). */
  playerIds: string[];
  /** FFP only: league points deducted by the ruling. */
  pointsDeducted?: number;
  /** FFP only: the club is under a transfer embargo for the rest of the season. */
  embargo?: boolean;
}

/**
 * FA sanction pre-rolled when the run starts, so matchday-to-matchday player choices cannot cancel
 * or reroll it. `null` means this run was rolled clean; `undefined` marks a legacy save.
 */
export interface FaSanctionPlan {
  /** Sanction variant scheduled to fire (`doping`, `betting` or `ffp`). */
  id: string;
  /** Matchday after which the ruling fires (18-38). */
  matchday: number;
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
  /** Training Camp paid sessions (recovery, spa and morale bonding). */
  recovery: number;
  /** Paid staged attribute training from the Training Camp attribute bench. */
  training: number;
  /** Extra team training points bought at the Training Camp (permanent for the run). */
  trainingPoints: number;
  /** 10% release penalties paid when a player is released to the free agents pool. */
  releasePenalty: number;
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
  /** 0 = boiling (sacked), 100 = calm. */
  fansMood: number;
  formation: Formation;
  /** Player ids in formation-slot order. `null` = let the assistant fill that slot. */
  startingXI: (string | null)[];
  /** Player ids on the substitutes' bench (max 9), in bench order. Disjoint from startingXI; everyone else is a reserve. */
  bench: string[];
  mentality: Mentality;
  training: TrainingState;
  /** Extra team training points bought for the rest of the run (optional; normalised to 0 in loadGame). */
  extraTrainingPointsBought?: number;
  offers: IncomingOffer[];
  pendingDrama: PendingDrama | null;
  dramaCooldown: number;
  /** At most one major scandal (doping / betting) per season. */
  scandalThisSeason: boolean;
  /** Latest scandal ruling shown permanently on the Overview tab, or null. */
  scandalAlert: ScandalAlert | null;
  /** Pre-rolled FA sanction for the run (null = clean run, undefined = legacy save); optional. */
  faSanctionPlan?: FaSanctionPlan | null;
  /** Season in which an FFP ruling imposed a transfer embargo (no incoming signings that season); optional. */
  ffpEmbargoSeason?: string | null;
  /** League points docked by the season's FFP ruling (0 when none); optional and normalised in loadGame. */
  ffpPointsDeducted?: number;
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
  /** Players already revealed as refusing a relegation-battle move (only after a rejected bid). */
  refusedPlayers?: string[];
  /** Season's youth academy prospect pool (10 per season; promoted prospects leave the pool). */
  academy: Player[];
  /** Season the current academy pool was rolled for; re-rolled only when the season changes. */
  academySeason: string;
  /** Pool size rolled for `academySeason`; optional and normalised in loadGame (legacy saves lack it). */
  academyPoolSize?: number;
  /** Append-only ledger of completed moves in this window; moved players are locked for the window. */
  transferLog: TransferRecord[];
  /** Free-agent signings completed in the current transfer window (capped; resets when a new window opens). */
  freeAgentSignings: number;
  /** Emergency academy waivers left: fee-free academy signings granted after a season-ban emergency. */
  freeAcademySigningsRemaining?: number;
  /** Season in which the emergency academy waiver grant already fired (idempotency guard). */
  emergencyWaiverSeason?: string | null;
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
  /** Fans-mood pressure applied to low-nerves players (only for the player's club). */
  pressure: number;
  played: Player[];
  /** Player id -> exact minutes played this match (0-90), starters and substitutes alike. */
  minutes: Record<string, number>;
  /** Player ids already taken off this match; they never come back on. */
  subbedOff: string[];
  /** Player ids who came on as substitutes (never subbed off again in the same match). */
  onAsSub: string[];
  /** Seeded substitution window minutes for this side, strictly increasing. */
  subPlan: number[];
  /** Index of the next substitution window in `subPlan`. */
  subPlanIndex: number;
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
  preMood: FansMood;
  autoManage: boolean;
  /** Optional label, used by the player's match commentary header. */
  venue: string;
  /** Transient: player's own squad injuries picked up during this match (never saved). */
  newInjuries: { playerId: string; weeks: number }[];
}

/** One newly injured player surfaced in the consolidated post-match MEDICAL REPORT. */
export interface PostMatchInjury {
  id: string;
  name: string;
  pos: Pos;
  ovr: number;
  /** Weeks out as shown in the Medical Bay box. */
  weeks: number;
  /** Severity band derived from the layoff length. */
  severity: 'MINOR' | 'MODERATE' | 'SEVERE';
}

export interface MatchdaySession {
  live: LiveMatch[];
  fixtures: Fixture[];
  playerIndex: number;
}
