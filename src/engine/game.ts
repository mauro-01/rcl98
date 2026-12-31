import { RNG, mixSeed, useRng } from './rng';
import { formatDate, dateForMatchday, dateNum, DEADLINE_DATE, WINDOW_CLOSE_NUM, WINDOW_OPEN_NUM } from './dates';
import { createTable, fixturesForMatchday, money, positionOf, recordFixture, remainingFixtures, rowOf, safetyMargin, sortTable, teamById } from './league';
import { generateFixtures } from './league';
import { ACADEMY_POOL_SIZE, academySigningFee, academyWage, calcOvr, calcValue, calcWage, generateAcademyPool, generateFreeAgents, generateTeams, refreshArrow, POS_ORDER, YOUTH_ID_PREFIX } from './generator';
import { autoStartingXI, createLiveMatch, FORMATIONS, matchdayProblems, medicalReportEntry, refillBench, resolveXI, simMinute, simToEnd } from './matchSim';
import { rollDrama, rollFaSanctionPlan } from './drama';
import {
  EMERGENCY_ACADEMY_WAIVERS,
  EMERGENCY_ACADEMY_WAIVER_NOTICE,
  SQUAD_LIMIT,
  academyWaiversRemaining,
  avgOvr,
  ffpEmbargoActive,
  ffpEmbargoText,
  rollAiTransfers,
  rollIncomingOffers,
  squadFullText,
  triggerDeadlineDay,
} from './transfers';
import { ATTR_LABELS, MAX_INDIVIDUAL_PROGRAMS, TEAM_FOCUSES, applyWeeklyTraining, emptyTraining, trainingKeysFor } from './training';
import { RETRAIN_WEEKS, advanceRetraining } from './retraining';
import type {
  AttrKey,
  FansMood,
  Fixture,
  League,
  LiveMatch,
  MatchdaySession,
  MoneyLedger,
  Player,
  Pos,
  PostMatchInjury,
  ResultKind,
  SaveState,
  Team,
  TeamFocus,
  Tier,
  Verdict,
} from './types';

export const TOTAL_MATCHDAYS = 38;
export const FIRST_MATCHDAY = 18;
/** Bumped whenever the save schema changes; older saves are discarded. */
export const SAVE_VERSION = 10;

/** Express treatment fee in £k per remaining week, paid from the team budget. */
export const DOCTOR_COST_PER_WEEK = 50;

/** Express treatment cost in £k to clear every remaining week of an injury. */
export function expressTreatmentCost(weeks: number): number {
  return Math.max(0, Math.trunc(weeks)) * DOCTOR_COST_PER_WEEK;
}

/** Single-player physio fee in £k, paid from the team budget. */
export const PHYSIO_ONE_COST = 10;

/** Squad-wide morale top-up fee in £k per +1 MOR, paid from the team budget. */
export const MORALE_SQUAD_COST = 10;

/** Staged attribute training fee in £k per attribute point, paid from the team budget. */
export const ATTR_POINT_COST = 25;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function fansMoodOf(v: number): FansMood {
  if (v > 80) return 'CALM';
  if (v > 55) return 'RESTLESS';
  if (v > 33) return 'TENSE';
  if (v > 14) return 'HOSTILE';
  return 'BOILING';
}

export function isWindowOpen(state: SaveState): boolean {
  const v = dateNum(state.date);
  return v >= WINDOW_OPEN_NUM && v <= WINDOW_CLOSE_NUM;
}

export function currentClub(state: SaveState): Team {
  return teamById(state.league, state.clubId);
}

export function recoverSquads(teams: Team[], rng: RNG, playedIds: ReadonlySet<string> = new Set()): void {
  for (const t of teams) {
    for (const p of t.squad) {
      if (p.injuredWeeks > 0) {
        // Injured players recover in the treatment room: no passive FIT gain while out.
        // Once fit again they must rebuild match fitness (rest, camp sessions or single-player physio).
        p.injuredWeeks--;
      } else {
        // Starters who played keep their matchday drain: only a token top-up so nobody recovers to 100.
        // Bench / reserve players (who did not play) recover far more per matchday.
        p.fitness = Math.min(100, p.fitness + (playedIds.has(p.id) ? rng.int(0, 2) : rng.int(24, 34)));
      }
      if (p.suspendedMatches > 0) p.suspendedMatches--;
    }
  }
}

/**
 * Starting rescue budget (£k): a triangular roll across £1.0M-£3.0M centred on £2.0M,
 * nudged slightly by club tier, board trust and fans mood so no run starts with a £5M war chest.
 */
export function rollRescueBudget(tier: Tier, boardTrust: number, fansMood: number, rng: RNG): number {
  const base = 1000 + rng.int(0, 1000) + rng.int(0, 1000);
  const tierAdj = tier === 'CONTENDER' ? 150 : tier === 'MID' ? 50 : -100;
  const moodAdj = clamp(Math.round((fansMood - 40) / 4), -50, 50);
  const boardAdj = clamp(Math.round((boardTrust - 50) * 4), -50, 50);
  const rolled = clamp(base + tierAdj + moodAdj + boardAdj, 1000, 3000);
  return Math.round(rolled / 10) * 10;
}

/** Creates a fresh run: 20 clubs, MD1-17 pre-simulated, player takes over a bottom-3 club on MD18. */
export function createGame(seed: number): SaveState {
  const rng = new RNG(seed);
  const teams = generateTeams(rng);
  const usedNames = new Set<string>();
  for (const t of teams) for (const p of t.squad) usedNames.add(p.name);
  const fixtures = generateFixtures(teams, rng);
  const league: League = { teams, fixtures, table: createTable(teams) };

  for (let md = 1; md <= FIRST_MATCHDAY - 1; md++) {
    const list = fixturesForMatchday(league, md);
    const played = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const home = teamById(league, f.homeId);
      const away = teamById(league, f.awayId);
      const live = createLiveMatch(
        home,
        away,
        { playerClubId: null, fansMood: 60, preMood: 'RESTLESS', autoManage: true, venue: '' },
        mixSeed(seed, md, i * 17 + 3),
      );
      simToEnd(live);
      recordFixture(league, f, live.home.score, live.away.score);
      for (const p of live.home.played) played.add(p.id);
      for (const p of live.away.played) played.add(p.id);
    }
    recoverSquads(teams, rng, played);
  }

  const sorted = sortTable(league.table);
  const bottom3 = sorted.slice(17);
  const chosenRow = bottom3[rng.int(0, bottom3.length - 1)];
  const club = teamById(league, chosenRow.teamId);
  for (const p of club.squad) {
    p.injuredWeeks = p.injuredWeeks > 2 ? rng.int(1, 2) : 0;
    p.suspendedMatches = 0;
    p.yellows = 0;
    p.fitness = rng.int(84, 100);
    p.morale = rng.int(42, 62);
    // Nothing is transfer-listed at your club by default; the manager opts players in.
    p.listed = false;
    p.transferable = false;
    // Baseline OVR for the Training Camp squad progress / OVR delta tracker.
    p.ovrBaseline = p.ovr;
    refreshArrow(p, rng);
  }

  const startPosition = positionOf(league.table, club.id);
  const boardTrust = 52;
  const fansMood = 70;
  const initialBudget = rollRescueBudget(club.tier, boardTrust, fansMood, rng);
  club.budget = initialBudget;
  // Matchday squad split: 11 starters, a 9-man substitutes' bench, everyone else in the reserves.
  const startingXI = autoStartingXI(club, '4-4-2');
  const bench = resolveXI(club, startingXI, '4-4-2').bench.map((p) => p.id);
  const state: SaveState = {
    version: SAVE_VERSION,
    seed,
    rngState: rng.state,
    clubId: club.id,
    season: '1998/99',
    date: dateForMatchday(FIRST_MATCHDAY),
    matchday: FIRST_MATCHDAY,
    league,
    freeAgents: generateFreeAgents(rng, usedNames),
    budget: club.budget,
    startBudget: initialBudget,
    initialBudget,
    ledger: { transferIn: 0, fines: 0, transferOut: 0, wages: 0, doctor: 0, recovery: 0, training: 0, trainingPoints: 0, releasePenalty: 0, extraBudget: 0 },
    boardTrust,
    fansMood,
    formation: '4-4-2',
    startingXI,
    bench,
    mentality: 'BALANCED',
    training: emptyTraining(),
    offers: [],
    pendingDrama: null,
    dramaCooldown: 2,
    scandalThisSeason: false,
    scandalAlert: null,
    ffpEmbargoSeason: null,
    ffpPointsDeducted: 0,
    deadlineDone: false,
    verdict: null,
    log: [],
    signings: [],
    startPoints: chosenRow.pts,
    startPosition,
    lastResults: [],
    form: [],
    counterOffers: {},
    deadlineSpecials: [],
    history: [],
    blockedClubs: [],
    refusedPlayers: [],
    academy: [],
    academySeason: '',
    academyPoolSize: ACADEMY_POOL_SIZE,
    transferLog: [],
    freeAgentSignings: 0,
    freeAcademySigningsRemaining: 0,
    emergencyWaiverSeason: null,
  };
  // Season-start check: roll the club's 10-man academy pool for the 1998/99 campaign.
  ensureAcademyPool(state);
  // Pre-roll this run's FA sanction (1 in 3 chance) on its own seeded stream so later player
  // choices and tactics cannot cancel or reroll it.
  state.faSanctionPlan = rollFaSanctionPlan(new RNG(mixSeed(seed, 0, 57)), FIRST_MATCHDAY, TOTAL_MATCHDAYS);
  state.log.unshift({
    date: formatDate(state.date),
    text: `${club.name} are ${ordinal(startPosition)} on ${chosenRow.pts} points. You have 21 matches to keep them up.`,
  });
  return state;
}

export function playerFixtureOf(state: SaveState): Fixture {
  const f = state.league.fixtures.find(
    (x) => x.matchday === state.matchday && (x.homeId === state.clubId || x.awayId === state.clubId),
  );
  if (!f) throw new Error(`No fixture for your club on matchday ${state.matchday}`);
  return f;
}

/** Builds live matches for all 10 fixtures of the current matchday. */
export function beginMatchday(state: SaveState, autoManage: boolean): MatchdaySession {
  const club = currentClub(state);
  club.formation = state.formation;
  club.mentality = state.mentality;
  const problems = matchdayProblems(club, state.startingXI, state.formation, state.bench);
  if (problems.length > 0) {
    throw new Error(
      `Invalid matchday squad: ${problems
        .map((p) => `${p.name} (${p.area === 'BENCH' ? 'Bench' : p.slotPos}) ${p.reason}`)
        .join(', ')}`,
    );
  }
  // Only the named 9-man bench is eligible to come on; reserves never see match minutes.
  state.bench = refillBench(club.squad, state.startingXI, state.bench);
  const playerPick = resolveXI(club, state.startingXI, state.formation, true, state.bench);
  const fixtures = fixturesForMatchday(state.league, state.matchday);
  const live: LiveMatch[] = [];
  let playerIndex = -1;
  const mood = fansMoodOf(state.fansMood);
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    const home = teamById(state.league, f.homeId);
    const away = teamById(state.league, f.awayId);
    const isPlayerMatch = f.homeId === state.clubId || f.awayId === state.clubId;
    if (isPlayerMatch) playerIndex = i;
    live.push(
      createLiveMatch(
        home,
        away,
        {
          playerClubId: isPlayerMatch ? state.clubId : null,
          fansMood: state.fansMood,
          preMood: mood,
          autoManage,
          venue: `${home.name} vs ${away.name}`,
          playerPick: isPlayerMatch ? playerPick : undefined,
        },
        mixSeed(state.seed, state.matchday, i * 31 + 11),
      ),
    );
  }
  if (playerIndex < 0) throw new Error('Your club has no fixture on this matchday');
  return { live, fixtures, playerIndex };
}

/** Advances every match in the session by `minutes` (skips finished ones). */
export function tickSession(session: MatchdaySession, minutes: number): void {
  for (let i = 0; i < minutes; i++) {
    let anyLive = false;
    for (const m of session.live) {
      if (!m.finished) {
        simMinute(m);
        anyLive = true;
      }
    }
    if (!anyLive) break;
  }
}

/** Records all results, then runs the between-matchdays bookkeeping. Returns this match's injury report. */
export function finishMatchday(state: SaveState, session: MatchdaySession): PostMatchInjury[] {
  for (const m of session.live) {
    if (!m.finished) simToEnd(m);
  }
  const played = new Set<string>();
  for (let i = 0; i < session.fixtures.length; i++) {
    const m = session.live[i];
    recordFixture(state.league, session.fixtures[i], m.home.score, m.away.score);
    for (const p of m.home.played) played.add(p.id);
    for (const p of m.away.played) played.add(p.id);
  }
  const fresh = session.live[session.playerIndex].newInjuries.map((e) => e.playerId);
  const trained = concludeMatchday(state, session.fixtures[session.playerIndex], played);
  return injuryReportFor(state, [...fresh, ...trained]);
}

/** Consolidated MEDICAL REPORT entries for the given squad players, deduped and still in the treatment room. */
export function injuryReportFor(state: SaveState, playerIds: readonly string[]): PostMatchInjury[] {
  if (playerIds.length === 0) return [];
  const club = currentClub(state);
  const seen = new Set<string>();
  const report: PostMatchInjury[] = [];
  for (const id of playerIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = club.squad.find((x) => x.id === id);
    // Matchday recovery has already ticked: only players still in the treatment room are reported.
    if (!p || p.injuredWeeks <= 0) continue;
    report.push(medicalReportEntry(p));
  }
  return report;
}

/** Instant sim: your match is played headless along with the other nine. */
export function simFullMatchday(state: SaveState): void {
  const session = beginMatchday(state, true);
  tickSession(session, 200);
  finishMatchday(state, session);
}

/** Fast-forwards every remaining matchday of the season, stopping on a verdict (relegation, survival or sacking). */
export function simulateToSeasonEnd(state: SaveState): void {
  while (!state.verdict && state.matchday <= TOTAL_MATCHDAYS) {
    // Stop the moment the Starting XI or bench needs manual repair (new injury, suspension or ban).
    if (matchdayProblems(currentClub(state), state.startingXI, state.formation, state.bench).length > 0) break;
    simFullMatchday(state);
  }
}

export function pointsToSafety(state: SaveState): number {
  return safetyMargin(state.league.table, state.clubId);
}

/**
 * Chance of avoiding relegation, 1-99%. Derived from squad quality vs the league, the points
 * cushion, remaining fixtures and recent form (win streaks lift it). Recalculates on every call,
 * so it updates after every match and transfer.
 */
/** Highest points total a club can still reach: current points + 3 per unplayed fixture. */
function maxPossiblePoints(state: SaveState, teamId: string): number {
  const row = rowOf(state.league.table, teamId);
  const remaining = state.league.fixtures.filter(
    (f) => !f.played && (f.homeId === teamId || f.awayId === teamId),
  ).length;
  return row.pts + remaining * 3;
}

/**
 * True when finishing in 18th-20th is mathematically impossible: the manager's current points
 * are strictly greater than the maximum possible total of every club currently in the drop zone.
 */
export function mathematicallySafe(state: SaveState): boolean {
  const sorted = sortTable(state.league.table);
  const me = sorted.find((r) => r.teamId === state.clubId);
  if (!me) return false;
  const dropZone = sorted.slice(17);
  return dropZone.every((r) => me.pts > maxPossiblePoints(state, r.teamId));
}

/**
 * True when staying up is mathematically impossible: even winning every remaining fixture cannot
 * lift the club above all 17 clubs currently outside the drop zone. False once no matches remain.
 */
export function mathematicallyRelegated(state: SaveState): boolean {
  const remaining = state.league.fixtures.filter(
    (f) => !f.played && (f.homeId === state.clubId || f.awayId === state.clubId),
  ).length;
  if (remaining === 0) return false;
  const sorted = sortTable(state.league.table);
  const me = sorted.find((r) => r.teamId === state.clubId);
  if (!me) return false;
  const myMax = maxPossiblePoints(state, state.clubId);
  const above = sorted.filter((r) => r.teamId !== state.clubId).slice(0, 17);
  return above.length >= 17 && above.every((r) => r.pts > myMax);
}

export function permanenceChance(state: SaveState): number {
  if (mathematicallySafe(state)) return 100;
  if (mathematicallyRelegated(state)) return 0;
  const club = currentClub(state);
  const safety = safetyMargin(state.league.table, state.clubId);
  const remaining = Math.max(0, TOTAL_MATCHDAYS - (state.matchday - 1));
  const leagueAvg =
    state.league.teams.length > 0
      ? state.league.teams.reduce((s, t) => s + avgOvr(t.squad), 0) / state.league.teams.length
      : 65;
  const squadEdge = avgOvr(club.squad) - leagueAvg;

  let formPts = 0;
  let streak = 0;
  for (const r of state.form) formPts += r === 'W' ? 3 : r === 'D' ? 1 : 0;
  for (let i = state.form.length - 1; i >= 0; i--) {
    if (state.form[i] === 'W') streak++;
    else break;
  }

  let fixtureAdj = 0;
  if (remaining > 0) {
    const games = remainingFixtures(state.league, state.clubId, state.matchday);
    if (games.length > 0) {
      const avgOppPos =
        games.reduce((s, f) => s + positionOf(state.league.table, f.homeId === state.clubId ? f.awayId : f.homeId), 0) /
        games.length;
      fixtureAdj = (avgOppPos - 10.5) * 1.6;
    }
  }

  const cushionWeight = remaining <= 5 ? 7 : remaining <= 10 ? 5.5 : 4.2;
  // Before any match is played, empty form is neutral rather than a penalty.
  const formExpected = state.form.length * 1.3;
  const base =
    45 + safety * cushionWeight + squadEdge * 2.2 + (formPts - formExpected) * 1.8 + streak * 4 + fixtureAdj;
  return Math.round(clamp(base, 1, 99));
}

/** Express treatment: clears every remaining week of an injury at £50k per remaining week. */
export function sendToDoctor(state: SaveState, playerId: string): string {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p) return 'Player not found.';
  if (p.injuredWeeks <= 0) return `${p.name} is not injured.`;
  const cost = expressTreatmentCost(p.injuredWeeks);
  if (state.budget < cost) {
    return `Express treatment costs ${money(cost)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= cost;
  state.ledger.doctor += cost;
  const before = p.injuredWeeks;
  p.injuredWeeks = 0;
  p.fitness = Math.max(p.fitness, 70);
  const text = `EXPRESS TREATMENT: ${p.name} is passed fit ahead of schedule (was out ${before} week(s)) for ${money(cost)}.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/** Training Camp paid sessions: recovery, spa and morale bonding, paid from the team budget. */
export type CampSessionId = 'CRYO' | 'SPA' | 'DINNER';

export interface CampSession {
  id: CampSessionId;
  label: string;
  /** £k */
  cost: number;
  desc: string;
  effect: string;
}

export const CAMP_SESSIONS: CampSession[] = [
  {
    id: 'CRYO',
    label: 'Cryo / Physio Recovery',
    cost: 100,
    desc: '+12 FIT',
    effect: '+12 FIT to every fit player under 90 fitness.',
  },
  {
    id: 'SPA',
    label: 'Yoga & Mobility / Spa Day',
    cost: 80,
    desc: '+7 FIT +3 MOR',
    effect: '+7 FIT and +3 MOR to the fit squad.',
  },
  {
    id: 'DINNER',
    label: 'Team Dinner & Bonding',
    cost: 100,
    desc: '+8 MOR',
    effect: '+8 MOR to the squad.',
  },
];

/**
 * Books a paid Training Camp session: debits the budget, logs the ledger line under
 * `recovery` and applies the boost to the manager's squad. When nobody in the squad would
 * actually change, the session is not charged and nothing is written to the ledger.
 */
export function bookCampSession(state: SaveState, id: string): string {
  const session = CAMP_SESSIONS.find((s) => s.id === id);
  if (!session) return 'Unknown Training Camp session.';
  const club = currentClub(state);
  // Count who would actually change before charging: 0 qualifiers means no fee is taken.
  let changed = 0;
  for (const p of club.squad) {
    if (session.id === 'CRYO') {
      if (p.injuredWeeks > 0 || p.fitness >= 90) continue;
    } else if (session.id === 'SPA') {
      if (p.injuredWeeks > 0 || (p.fitness >= 100 && p.morale >= 100)) continue;
    } else if (p.morale >= 100) {
      continue;
    }
    changed++;
  }
  if (changed === 0) {
    if (session.id === 'CRYO') {
      return 'TRAINING CAMP: Cryo / physio recovery — nobody needed treatment. No charge taken.';
    }
    if (session.id === 'SPA') {
      return 'TRAINING CAMP: Yoga, mobility and spa day — nobody needed treatment. No charge taken.';
    }
    return 'TRAINING CAMP: Team dinner and bonding — squad morale is already at maximum. No charge taken.';
  }
  if (state.budget < session.cost) {
    return `${session.label} costs ${money(session.cost)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= session.cost;
  state.ledger.recovery += session.cost;
  let text: string;
  if (session.id === 'CRYO') {
    for (const p of club.squad) {
      if (p.injuredWeeks > 0 || p.fitness >= 90) continue;
      p.fitness = Math.min(100, p.fitness + 12);
    }
    text = `TRAINING CAMP: Cryo / physio recovery — ${changed} tired player(s) topped up (+12 FIT).`;
  } else if (session.id === 'SPA') {
    for (const p of club.squad) {
      if (p.injuredWeeks > 0) continue;
      p.fitness = Math.min(100, p.fitness + 7);
      p.morale = clamp(p.morale + 3, 0, 100);
    }
    text = `TRAINING CAMP: Yoga, mobility and spa day — ${changed} player(s) freshened up (+7 FIT, +3 MOR).`;
  } else {
    for (const p of club.squad) p.morale = clamp(p.morale + 8, 0, 100);
    text = `TRAINING CAMP: Team dinner and bonding session — ${changed} player(s) in better spirits (+8 MOR).`;
  }
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/**
 * One-to-one physio for a single player: debits the budget, logs the ledger line under
 * `recovery` and adds +10 FIT (clamped to 100). No charge when the player is already at
 * full fitness or out injured.
 */
export function physioOne(state: SaveState, playerId: string): string {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p) return 'Player not found.';
  if (p.injuredWeeks > 0) {
    return `${p.name} is out injured — the physio table cannot shortcut that. No charge taken.`;
  }
  if (p.fitness >= 100) {
    return `${p.name} is already at full fitness. No charge taken.`;
  }
  if (state.budget < PHYSIO_ONE_COST) {
    return `A single-player physio session costs ${money(PHYSIO_ONE_COST)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= PHYSIO_ONE_COST;
  state.ledger.recovery += PHYSIO_ONE_COST;
  const before = Math.round(p.fitness);
  p.fitness = Math.min(100, p.fitness + 10);
  const after = Math.round(p.fitness);
  const text = `TRAINING CAMP: Individual physio — ${p.name} recovers from ${before} to ${after} FIT.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/**
 * Squad-wide morale top-up: +1 MOR to every fit player under 100, charged at
 * `MORALE_SQUAD_COST` from the team budget and logged under `recovery` in the ledger.
 * No charge when nobody would change or the budget cannot cover the session.
 */
export function topUpSquadMorale(state: SaveState): string {
  const club = currentClub(state);
  const eligible = club.squad.filter((p) => p.injuredWeeks === 0 && p.morale < 100);
  if (eligible.length === 0) {
    return 'TRAINING CAMP: Squad morale top-up — every fit player is already at maximum morale. No charge taken.';
  }
  if (state.budget < MORALE_SQUAD_COST) {
    return `A squad morale top-up costs ${money(MORALE_SQUAD_COST)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= MORALE_SQUAD_COST;
  state.ledger.recovery += MORALE_SQUAD_COST;
  for (const p of eligible) p.morale = clamp(p.morale + 1, 0, 100);
  const text = `TRAINING CAMP: Morale top-up — ${eligible.length} player(s) gained +1 MOR.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/** Every full name already taken by a league player, free agent or academy prospect in the save. */
function usedPlayerNames(state: SaveState): Set<string> {
  const names = new Set<string>();
  for (const t of state.league.teams) for (const p of t.squad) names.add(p.name);
  if (Array.isArray(state.freeAgents)) for (const p of state.freeAgents) names.add(p.name);
  if (Array.isArray(state.academy)) for (const p of state.academy) names.add(p.name);
  return names;
}

/** Season tag every academy prospect id generated for `season` carries. */
function academyPoolPrefix(season: string): string {
  return `${YOUTH_ID_PREFIX}acad_${season.replace(/[^0-9]/g, '')}_`;
}

/**
 * True when the persisted pool matches the current 10-prospect generator shape: at most
 * ACADEMY_POOL_SIZE entries, each carrying this season's generated id prefix and a nationality.
 * Legacy 5-prospect pools (and older nationality-less pools) fail this check and get re-rolled.
 */
function isCurrentAcademyPool(state: SaveState): boolean {
  if (!Array.isArray(state.academy)) return false;
  if (state.academy.length > ACADEMY_POOL_SIZE) return false;
  const prefix = academyPoolPrefix(state.season);
  return state.academy.every(
    (p) =>
      !!p &&
      typeof p.id === 'string' &&
      p.id.startsWith(prefix) &&
      typeof p.nationality === 'string' &&
      p.nationality.length > 0,
  );
}

/**
 * Season-start check for the club academy: rolls a fresh 10-prospect pool whenever the pool is
 * missing, rolled for another season, or a legacy short pool. A current-season 10-prospect pool is
 * preserved as-is (even after promotions) so reloads never re-roll a wonderkid.
 */
export function ensureAcademyPool(state: SaveState): void {
  if (
    state.academySeason === state.season &&
    state.academyPoolSize === ACADEMY_POOL_SIZE &&
    isCurrentAcademyPool(state)
  ) {
    return;
  }
  const club = currentClub(state);
  const tag = `acad_${state.season.replace(/[^0-9]/g, '')}`;
  const pool = useRng(state, (rng) => generateAcademyPool(rng, tag, usedPlayerNames(state)));
  const taken = new Set(club.squad.map((p) => p.id));
  for (const p of pool) {
    let id = p.id;
    let n = 0;
    while (taken.has(id)) id = `${p.id}_${++n}`;
    p.id = id;
    taken.add(id);
  }
  state.academy = pool;
  state.academySeason = state.season;
  state.academyPoolSize = ACADEMY_POOL_SIZE;
}

/**
 * Promotes an academy prospect into the senior squad on a formal youth contract: tags him with
 * the ACADEMY flag, charges the OVR-scaled weekly salary (Salaries) plus the signing fee (Transfer
 * fees) unless an emergency waiver covers it, and removes him from the season's pool so it cannot
 * be re-rolled. While emergency academy waivers remain the signing fee is 0 and the counter drops
 * by one — the salary always applies as normal.
 */
export function promoteAcademyProspect(state: SaveState, playerId: string): string {
  const club = currentClub(state);
  const pool = Array.isArray(state.academy) ? state.academy : [];
  const prospect = pool.find((p) => p.id === playerId);
  if (!prospect) return 'That academy prospect is no longer available.';
  if (ffpEmbargoActive(state)) return ffpEmbargoText();
  if (club.squad.some((p) => p.id === playerId)) return `${prospect.name} is already in your squad.`;
  if (club.squad.length >= SQUAD_LIMIT) return squadFullText();
  const waivers = academyWaiversRemaining(state);
  const waived = waivers > 0;
  const fee = waived ? 0 : academySigningFee(prospect.ovr);
  const salary = academyWage(prospect.ovr);
  if (fee + salary > state.budget) {
    return `${prospect.name}'s youth contract costs ${money(fee)} signing fee plus ${money(salary)} salary — you only have ${money(state.budget)}.`;
  }
  state.academy = pool.filter((p) => p.id !== playerId);
  state.budget -= fee + salary;
  state.ledger.transferOut += fee;
  state.ledger.wages += salary;
  if (waived) state.freeAcademySigningsRemaining = waivers - 1;
  prospect.fromAcademy = true;
  // Manual promotion: never an automatic suspension call-up, so no ACADEMY CALL-UP post-it.
  prospect.emergencyCallUp = false;
  prospect.listed = false;
  prospect.transferable = false;
  prospect.freeAgent = false;
  prospect.newSigningMatches = 0;
  prospect.ovrBaseline = prospect.ovr;
  prospect.wage = salary;
  prospect.morale = Math.max(prospect.morale, 70);
  prospect.fitness = Math.max(prospect.fitness, 85);
  club.squad.push(prospect);
  state.bench = refillBench(club.squad, state.startingXI, state.bench);
  const feeText = waived ? 'signing fee waived (emergency waiver) plus' : `${money(fee)} signing fee plus`;
  const text = `ACADEMY PROMOTION: ${prospect.name} (${prospect.age}yo, ${prospect.pos}, OVR ${prospect.ovr}) signs his first pro contract — ${feeText} ${money(salary)} salary.${
    waived ? ` ${academyWaiversRemaining(state)} fee-free academy signing(s) left.` : ''
  }`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/** Staged paid attribute purchases: attribute key -> number of +1 points to buy. */
export type AttrPurchase = Partial<Record<AttrKey, number>>;

/**
 * Commits staged paid attribute training for one player: debits the team budget, logs the spend
 * under the training ledger line, raises the purchased attributes (capped at 99) and recomputes
 * OVR, value and wage. The baseline OVR is stamped on the first gain so the OVR delta tracker
 * always has a starting point. Nothing is charged when no points are staged.
 */
export function applyAttributeTraining(state: SaveState, playerId: string, staged: AttrPurchase): string {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p) return 'Player not found.';
  const allowed = trainingKeysFor(p.pos === 'GK');
  const plan: { key: AttrKey; points: number }[] = [];
  let total = 0;
  for (const key of allowed) {
    const want = Math.max(0, Math.trunc(staged[key] ?? 0));
    if (want <= 0) continue;
    const room = Math.max(0, 99 - p.attrs[key]);
    const points = Math.min(want, room);
    if (points > 0) {
      plan.push({ key, points });
      total += points;
    }
  }
  if (total === 0) {
    return `ATTRIBUTE TRAINING: no points staged for ${p.name}. No charge taken.`;
  }
  const cost = total * ATTR_POINT_COST;
  if (state.budget < cost) {
    return `Attribute training costs ${money(cost)} from the team budget — you only have ${money(state.budget)}.`;
  }
  state.budget -= cost;
  state.ledger.training += cost;
  if (p.ovrBaseline === undefined) p.ovrBaseline = p.ovr;
  for (const item of plan) p.attrs[item.key] = clamp(p.attrs[item.key] + item.points, 20, 99);
  p.ovr = calcOvr(p.pos, p.attrs);
  p.value = calcValue(p.ovr, p.age);
  p.wage = calcWage(p.value);
  const summary = plan.map((item) => `+${item.points} ${ATTR_LABELS[item.key]}`).join(', ');
  const text = `ATTRIBUTE TRAINING: ${p.name} ${summary} — ${money(cost)} from the team budget. OVR now ${p.ovr}.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/** Runs the between-matchdays bookkeeping. Returns player ids who picked up a training injury this week. */
function concludeMatchday(state: SaveState, pf: Fixture, playedIds: ReadonlySet<string>): string[] {
  // Season rollover: a changed season always rolls a fresh 10-prospect academy pool.
  ensureAcademyPool(state);
  const rng = new RNG(state.rngState);
  const club = currentClub(state);
  const isHome = pf.homeId === state.clubId;
  const gf = isHome ? pf.hg : pf.ag;
  const ga = isHome ? pf.ag : pf.hg;
  const oppId = isHome ? pf.awayId : pf.homeId;
  const opp = teamById(state.league, oppId);
  const res: ResultKind = gf > ga ? 'W' : gf === ga ? 'D' : 'L';
  const oppPos = positionOf(state.league.table, oppId);

  state.form.push(res);
  if (state.form.length > 5) state.form.shift();
  state.lastResults.unshift(
    `MD${pf.matchday} ${isHome ? 'H' : 'A'} ${gf}-${ga} v ${opp.short} — ${res === 'W' ? 'WIN' : res === 'D' ? 'DRAW' : 'LOSS'}`,
  );
  state.lastResults = state.lastResults.slice(0, 6);
  state.history.push({
    md: pf.matchday,
    res,
    text: `${isHome ? 'vs' : 'at'} ${opp.name} ${gf}-${ga}`,
    oppPos,
    gf,
    ga,
  });

  // Board trust: results, opponent quality, margin.
  let trust = res === 'W' ? 7 : res === 'D' ? 2 : -7;
  if (oppPos <= 6) trust += 3;
  if (oppPos >= 18) trust -= 3;
  if (gf - ga >= 3) trust += 3;
  if (ga - gf >= 3) trust -= 4;
  state.boardTrust = clamp(state.boardTrust + trust, 0, 100);

  // Fans mood: the terraces react harder to home defeats.
  let mood = res === 'W' ? 12 : res === 'D' ? -1 : -13;
  if (ga - gf >= 3) mood -= 6;
  if (!isHome && res === 'W') mood += 4;
  if (isHome && res === 'D') mood -= 3;
  // The table tempers the terraces: a cushion above the drop settles nerves.
  const safety = safetyMargin(state.league.table, state.clubId);
  if (safety >= 8) mood += 5;
  else if (safety >= 4) mood += 3;
  else if (safety >= 1) mood += 1;
  else if (safety <= -4) mood -= 2;
  let nextMood = clamp(state.fansMood + mood, 0, 100);
  // Safely clear of the drop zone can never read as TENSE or worse.
  if (safety >= 10) nextMood = Math.max(nextMood, 81);
  else if (safety >= 4) nextMood = Math.max(nextMood, 56);
  state.fansMood = nextMood;

  // Dressing-room morale follows results.
  const moraleDelta = res === 'W' ? 5 : res === 'D' ? 1 : -5;
  for (const p of club.squad) p.morale = clamp(p.morale + moraleDelta, 0, 100);

  // NEW signing badge: one matchday closer to expiring.
  for (const p of club.squad) p.newSigningMatches = Math.max(0, (p.newSigningMatches ?? 0) - 1);

  // Weekly training (2 clicks set on the Training tab) + recovery.
  const fitBefore = new Map(club.squad.map((p) => [p.id, p.injuredWeeks > 0]));
  for (const line of applyWeeklyTraining(state, rng)) {
    state.log.unshift({ date: formatDate(state.date), text: line });
  }
  // Weekly position retraining tick: jobs started on the Training Ground finish here.
  for (const line of advanceRetraining(state)) {
    state.log.unshift({ date: formatDate(state.date), text: line });
  }
  const trainingInjured = club.squad.filter((p) => !fitBefore.get(p.id) && p.injuredWeeks > 0).map((p) => p.id);
  recoverSquads(state.league.teams, rng, playedIds);

  const scare = rollDrama(state, rng);
  if (scare) trainingInjured.push(scare.id);

  // Season-long bans no longer bulk-add academy prospects: once per season the board grants three
  // emergency fee-free academy signings instead, surfaced with a clear notice.
  const hasSeasonBan = club.squad.some((p) => p.suspendedUntilSeasonEnd);
  if (hasSeasonBan && state.emergencyWaiverSeason !== state.season) {
    state.emergencyWaiverSeason = state.season;
    state.freeAcademySigningsRemaining = EMERGENCY_ACADEMY_WAIVERS;
    state.log.unshift({ date: formatDate(state.date), text: EMERGENCY_ACADEMY_WAIVER_NOTICE });
  }

  // Calendar: advance, open/close the January window, roll AI bids.
  state.matchday += 1;
  if (state.matchday > TOTAL_MATCHDAYS) {
    state.date = dateForMatchday(TOTAL_MATCHDAYS);
    finalizeSeason(state);
  } else {
    const next = dateForMatchday(state.matchday);
    const wasOpen = isWindowOpen(state);
    if (!state.deadlineDone && wasOpen && dateNum(next) > WINDOW_CLOSE_NUM) {
      state.date = { ...DEADLINE_DATE };
      triggerDeadlineDay(state, rng);
      state.deadlineDone = true;
    } else {
      state.date = next;
      // A new transfer window opening resets the free-agent signing cap.
      if (!wasOpen && isWindowOpen(state)) state.freeAgentSignings = 0;
      if (isWindowOpen(state)) {
        rollIncomingOffers(state, rng);
        rollAiTransfers(state, rng);
      }
    }
  }

  if (!state.verdict) {
    if (state.boardTrust <= 0) sackManager(state, 'BOARD');
    else if (state.fansMood <= 0) sackManager(state, 'FANS');
  }
  state.rngState = rng.state;
  return trainingInjured;
}

export function playerAvgRating(p: Player): number {
  return p.ratingCount > 0 ? p.ratingSum / p.ratingCount : 0;
}

function recordLine(state: SaveState, res: ResultKind): number {
  return state.history.filter((h) => h.res === res).length;
}

function finalizeSeason(state: SaveState): void {
  // Season-end check: keep the academy pool aligned with the season being rolled over.
  ensureAcademyPool(state);
  const table = sortTable(state.league.table);
  const pos = positionOf(table, state.clubId);
  const row = rowOf(table, state.clubId);
  const club = currentClub(state);
  const wins = recordLine(state, 'W');
  const draws = recordLine(state, 'D');
  const losses = recordLine(state, 'L');
  const outcome: 'WIN' | 'LOSE' = pos <= 17 ? 'WIN' : 'LOSE';

  const rated = club.squad.filter((p) => p.ratingCount >= 5).sort((a, b) => playerAvgRating(b) - playerAvgRating(a));
  const mvp = rated[0] ?? null;

  const signStats = state.signings
    .map((s) => {
      const p = club.squad.find((x) => x.id === s.playerId);
      if (!p || p.ratingCount < 3) return null;
      return { name: s.name, fee: s.fee, rating: playerAvgRating(p), apps: p.ratingCount };
    })
    .filter((x): x is { name: string; fee: number; rating: number; apps: number } => x !== null);
  const best = signStats.slice().sort((a, b) => b.rating - a.rating)[0] ?? null;
  const worst = signStats.slice().sort((a, b) => a.rating - b.rating)[0] ?? null;

  const winHistory = state.history.filter((h) => h.res === 'W');
  const clutch =
    winHistory
      .slice()
      .sort((a, b) => b.oppPos - a.oppPos || b.gf - b.ga - (a.gf - a.ga))[0] ?? null;

  const lines: string[] = [];
  lines.push(`Final position: ${ordinal(pos)} on ${row.pts} points (${row.won}W ${row.drawn}D ${row.lost}L)`);
  lines.push(`Since you took over: ${wins}W ${draws}D ${losses}L — you inherited ${state.startPoints} pts in ${ordinal(state.startPosition)}.`);
  lines.push(`Points swing: ${row.pts - state.startPoints >= 0 ? '+' : ''}${row.pts - state.startPoints} pts across ${state.history.length} matches.`);
  lines.push(mvp ? `PLAYER OF THE SEASON: ${mvp.name} — average rating ${playerAvgRating(mvp).toFixed(2)} (${mvp.goals} goals)` : 'PLAYER OF THE SEASON: nobody stood up.');
  if (best) lines.push(`BEST SIGNING: ${best.name} — ${best.fee > 0 ? money(best.fee) : 'free'} (avg ${best.rating.toFixed(2)})`);
  if (worst && worst !== best) lines.push(`WORST FLOP: ${worst.name} — ${worst.fee > 0 ? money(worst.fee) : 'free'} (avg ${worst.rating.toFixed(2)})`);
  if (clutch) lines.push(`CLUTCH MATCH: Matchday ${clutch.md} — ${clutch.text}`);

  const verdict: Verdict = {
    outcome,
    sacked: false,
    position: pos,
    points: row.pts,
    title: outcome === 'WIN' ? 'SURVIVAL!' : 'RELEGATED',
    lines,
  };
  state.verdict = verdict;
}

function sackManager(state: SaveState, cause: 'BOARD' | 'FANS'): void {
  const table = sortTable(state.league.table);
  const pos = positionOf(table, state.clubId);
  const row = rowOf(table, state.clubId);
  const wins = recordLine(state, 'W');
  const draws = recordLine(state, 'D');
  const losses = recordLine(state, 'L');
  const reason =
    cause === 'FANS'
      ? 'Fans Mood hit 0%. The terraces turned and the chairman called you in at 8am to clear your desk.'
      : 'Board Trust hit 0%. The chairman called you in at 8am and told you to clear your desk.';
  state.verdict = {
    outcome: 'LOSE',
    sacked: true,
    position: pos,
    points: row.pts,
    title: 'SACKED',
    lines: [
      reason,
      `You leave ${currentClub(state).name} ${ordinal(pos)} on ${row.pts} points after ${state.history.length} matches.`,
      `Your record: ${wins}W ${draws}D ${losses}L.`,
      'The relegation fight goes on without you.',
    ],
  };
}

export const SAVE_KEY = 'rcl98.save.v1';

export function saveGame(state: SaveState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('RCL98 autosave failed', err);
  }
}

/** True when every player in the saved league uses a valid specific position. */
function positionsValid(state: SaveState): boolean {
  const known = new Set<string>(POS_ORDER);
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents]);
  for (const squad of squads) {
    if (!Array.isArray(squad)) return false;
    for (const p of squad) {
      if (!p || !known.has(p.pos)) return false;
    }
  }
  return true;
}

/**
 * Older v10 saves predate the `fromAcademy` flag: normalise it from the legacy `youthAcademy`
 * alias or the `youth_` id prefix rather than dropping the save or bumping SAVE_VERSION.
 */
function normaliseAcademyFlags(state: SaveState): void {
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents]);
  for (const squad of squads) {
    for (const p of squad) {
      const legacy = (p as Player & { youthAcademy?: boolean }).youthAcademy === true;
      p.fromAcademy = p.fromAcademy === true || legacy || p.id.startsWith(YOUTH_ID_PREFIX);
      // Automatic suspension call-ups use the `youth_t<team>_<n>` ids; academy-pool promotions
      // (`youth_acad_...`) are manual and never raise the ACADEMY CALL-UP alert.
      p.emergencyCallUp = p.emergencyCallUp === true || (p.fromAcademy && /^youth_t\d+_\d+$/.test(p.id));
    }
  }
}

/**
 * Older v10 saves predate the `newSigningMatches` counter: default it to 0 (no badge) rather than
 * dropping the save or bumping SAVE_VERSION.
 */
function normaliseNewSigningFlags(state: SaveState): void {
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents]);
  for (const squad of squads) {
    for (const p of squad) {
      const v = p.newSigningMatches;
      p.newSigningMatches = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
    }
  }
}

/**
 * Older v10 saves predate the released-player blacklist flag: normalise it to a strict boolean
 * (false when absent) rather than dropping the save or bumping SAVE_VERSION.
 */
function normaliseBlacklistFlags(state: SaveState): void {
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents]);
  for (const squad of squads) {
    for (const p of squad) {
      p.blacklisted = p.blacklisted === true;
    }
  }
}

/**
 * Older v10 saves predate the `fines` ledger counter: default it to 0 rather than dropping the
 * save or bumping SAVE_VERSION.
 */
function normaliseLedger(state: SaveState): void {
  const ledger = state.ledger as MoneyLedger & { other?: unknown };
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  ledger.transferIn = num(ledger.transferIn);
  // Youth academy signing fees land here; older v10 saves may lack a clean number.
  ledger.transferOut = num(ledger.transferOut);
  ledger.wages = num(ledger.wages);
  ledger.doctor = num(ledger.doctor);
  const v = ledger.fines as number | undefined;
  ledger.fines = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  // Older v10 saves predate the Training Camp recovery ledger line: default it to 0.
  const recovery = ledger.recovery as number | undefined;
  ledger.recovery = typeof recovery === 'number' && Number.isFinite(recovery) ? recovery : 0;
  // Older v10 saves predate the staged attribute training ledger line: default it to 0.
  const training = ledger.training as number | undefined;
  ledger.training = typeof training === 'number' && Number.isFinite(training) ? training : 0;
  // Older v10 saves predate bought extra team training points: default the ledger line to 0.
  const trainingPoints = ledger.trainingPoints as number | undefined;
  ledger.trainingPoints = typeof trainingPoints === 'number' && Number.isFinite(trainingPoints) ? trainingPoints : 0;
  // Older v10 saves predate the release penalty ledger line: default it to 0.
  const releasePenalty = ledger.releasePenalty as number | undefined;
  ledger.releasePenalty = typeof releasePenalty === 'number' && Number.isFinite(releasePenalty) ? releasePenalty : 0;
  const extra = ledger.extraBudget as number | undefined;
  if (typeof extra === 'number' && Number.isFinite(extra)) {
    ledger.extraBudget = extra;
  } else {
    // v10 saves stored board grants in `other`; migrate so the Overview Extra budget row stays true.
    const legacy = ledger.other;
    ledger.extraBudget = typeof legacy === 'number' && Number.isFinite(legacy) ? legacy : 0;
  }
  delete ledger.other;
}

/**
 * Older v10 saves predate the `freeAgentSignings` window counter: default it to 0 rather than
 * dropping the save or bumping SAVE_VERSION.
 */
/**
 * Older v10 saves predate the `ovrBaseline` training tracker: default each player's baseline to
 * his current OVR (zero delta) rather than dropping the save or bumping SAVE_VERSION.
 */
function normaliseOvrBaseline(state: SaveState): void {
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents]);
  for (const squad of squads) {
    for (const p of squad) {
      const v = p.ovrBaseline;
      p.ovrBaseline = typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : p.ovr;
    }
  }
}

function normaliseFreeAgentSignings(state: SaveState): void {
  const v = state.freeAgentSignings;
  state.freeAgentSignings = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

/**
 * Older v10 saves predate revealed transfer refusals: keep the list clean (unique non-empty player
 * ids) so the save loads without a SAVE_VERSION bump.
 */
function normaliseRefusedPlayers(state: SaveState): void {
  const raw = state.refusedPlayers as unknown;
  const ids = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && v.length > 0) : [];
  state.refusedPlayers = Array.from(new Set(ids));
}

/**
 * The sound system is gone: strip any legacy audio/mute flags a v10 save may still carry instead
 * of dropping the save or bumping SAVE_VERSION.
 */
function normaliseLegacySound(state: SaveState): void {
  const legacy = state as SaveState & Record<string, unknown>;
  for (const key of ['muted', 'sound', 'sfx', 'audio', 'soundEnabled']) {
    if (key in legacy) delete legacy[key];
  }
}

/**
 * Older v10 saves predate the FFP sanction: default the embargo season to null and the docked
 * points to 0 so pre-FFP saves load cleanly, and make sure any stored alert carries a player list.
 */
function normaliseFfpSanction(state: SaveState): void {
  const season = state.ffpEmbargoSeason as string | null | undefined;
  state.ffpEmbargoSeason = typeof season === 'string' ? season : null;
  const pts = state.ffpPointsDeducted;
  state.ffpPointsDeducted = typeof pts === 'number' && Number.isFinite(pts) ? Math.max(0, Math.trunc(pts)) : 0;
  const alert = state.scandalAlert;
  if (alert && !Array.isArray(alert.playerIds)) alert.playerIds = [];
}

/**
 * Older v10 saves predate the pre-rolled FA sanction plan: absent stays undefined (legacy
 * per-matchday roll), malformed values collapse to null so the save still loads.
 */
function normaliseFaSanctionPlan(state: SaveState): void {
  const raw = state.faSanctionPlan as { id?: unknown; matchday?: unknown } | null | undefined;
  if (raw === undefined) return;
  if (!raw || typeof raw.id !== 'string' || typeof raw.matchday !== 'number' || !Number.isFinite(raw.matchday)) {
    state.faSanctionPlan = null;
    return;
  }
  state.faSanctionPlan = { id: raw.id, matchday: Math.trunc(raw.matchday) };
}

/**
 * Older v10 saves predate the emergency academy waiver fields: accept either
 * `freeAcademySigningsRemaining` or the legacy `emergencyAcademyWaivers` alias, defaulting to 0.
 */
function normaliseEmergencyAcademyWaivers(state: SaveState): void {
  const legacy = state as SaveState & { emergencyAcademyWaivers?: unknown };
  const raw = state.freeAcademySigningsRemaining ?? legacy.emergencyAcademyWaivers;
  state.freeAcademySigningsRemaining =
    typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
  if ('emergencyAcademyWaivers' in legacy) delete legacy.emergencyAcademyWaivers;
  const season = state.emergencyWaiverSeason as string | null | undefined;
  state.emergencyWaiverSeason = typeof season === 'string' ? season : null;
}

/**
 * Legacy team focus keys (`STAMINA`, `SET_PIECES`, `PRESSING`, `FINISHING`) map onto the unified
 * per-attribute categories so old v10 allocations keep their points after the grid rework.
 */
const LEGACY_TEAM_FOCUS: Record<string, TeamFocus> = {
  STAMINA: 'stamina',
  SET_PIECES: 'penalties',
  PRESSING: 'defending',
  FINISHING: 'shooting',
};

function resolveTeamFocusKey(rawKey: string): TeamFocus | null {
  if (rawKey in LEGACY_TEAM_FOCUS) return LEGACY_TEAM_FOCUS[rawKey];
  return TEAM_FOCUSES.some((f) => f.key === rawKey) ? (rawKey as TeamFocus) : null;
}

/**
 * Older v10 saves carry the original 4 team focus blocks and the original individual programmes.
 * Migrate focus allocations/progress onto the unified 2x5 attribute grid (points are summed into
 * the mapped category so nothing is lost), pad or trim the individual list to the current
 * MAX_INDIVIDUAL_PROGRAMS, and normalise the proportional-credit carryover fields.
 */
function normaliseTraining(state: SaveState): void {
  const fresh = emptyTraining();
  const raw = state.training as SaveState['training'] | undefined;
  if (!raw || typeof raw !== 'object') {
    state.training = fresh;
    return;
  }
  // Trim older 10-programme lists to 3, keeping the first entries intact; pad missing slots.
  const individuals = (
    Array.isArray(raw.individuals) ? raw.individuals.slice(0, MAX_INDIVIDUAL_PROGRAMS) : []
  ).map((prog, i) => {
    const fallback = fresh.individuals[i];
    const progress = prog?.progress;
    return {
      playerId: typeof prog?.playerId === 'string' ? prog.playerId : null,
      attrA: prog?.attrA ?? fallback.attrA,
      attrB: prog?.attrB ?? fallback.attrB,
      progress: typeof progress === 'number' && Number.isFinite(progress) ? progress : 0,
    };
  });
  while (individuals.length < MAX_INDIVIDUAL_PROGRAMS) {
    individuals.push({ ...fresh.individuals[individuals.length] });
  }
  raw.individuals = individuals;

  // Unified team categories: fill every grid slot, mapping legacy focus keys onto attribute keys.
  const teamPoints = { ...fresh.teamPoints };
  const legacyPoints = (raw.teamPoints && typeof raw.teamPoints === 'object' ? raw.teamPoints : {}) as Record<
    string,
    unknown
  >;
  for (const [rawKey, value] of Object.entries(legacyPoints)) {
    const key = resolveTeamFocusKey(rawKey);
    if (!key) continue;
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
    teamPoints[key] += n;
  }
  raw.teamPoints = teamPoints;

  const numMap = (source: unknown): Partial<Record<TeamFocus, number>> => {
    const out: Partial<Record<TeamFocus, number>> = {};
    const entries = (source && typeof source === 'object' ? source : {}) as Record<string, unknown>;
    for (const [rawKey, value] of Object.entries(entries)) {
      const key = resolveTeamFocusKey(rawKey);
      if (!key || typeof value !== 'number' || !Number.isFinite(value)) continue;
      out[key] = (out[key] ?? 0) + Math.max(0, value);
    }
    return out;
  };
  const legacyProgress = numMap(raw.teamProgress);
  const progress: Partial<Record<TeamFocus, number>> = {};
  for (const [key, value] of Object.entries(legacyProgress) as [TeamFocus, number][]) {
    progress[key] = value % 100;
  }
  raw.teamProgress = progress;
  raw.teamCredit = numMap(raw.teamCredit);
  const legacyRotation = numMap(raw.teamRotation);
  const rotation: Partial<Record<TeamFocus, number>> = {};
  for (const [key, value] of Object.entries(legacyRotation) as [TeamFocus, number][]) {
    rotation[key] = Math.trunc(value);
  }
  raw.teamRotation = rotation;
  state.training = raw;
}

/**
 * Older v10 saves predate the optional extra training point counter: default it to 0 (base 10-point
 * pool) rather than dropping the save or bumping SAVE_VERSION.
 */
function normaliseExtraTrainingPoints(state: SaveState): void {
  const v = state.extraTrainingPointsBought;
  state.extraTrainingPointsBought = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

/**
 * Older v10 saves predate position retraining: default `learnedPositions` to the player's
 * current role, drop malformed entries, and discard invalid or expired `retraining` jobs.
 */
function normaliseRetraining(state: SaveState): void {
  const known = new Set<string>(POS_ORDER);
  const squads = state.league.teams
    .map((t) => t.squad)
    .concat([state.freeAgents], Array.isArray(state.academy) ? [state.academy] : []);
  for (const squad of squads) {
    if (!Array.isArray(squad)) continue;
    for (const p of squad) {
      if (!p) continue;
      const learned = Array.isArray(p.learnedPositions)
        ? p.learnedPositions.filter((pos): pos is Pos => typeof pos === 'string' && known.has(pos))
        : [];
      p.learnedPositions = [...new Set<Pos>([p.pos, ...learned])];
      const job = p.retraining as { targetPosition?: unknown; weeksRemaining?: unknown } | undefined;
      if (
        job &&
        typeof job === 'object' &&
        typeof job.targetPosition === 'string' &&
        known.has(job.targetPosition) &&
        typeof job.weeksRemaining === 'number' &&
        Number.isFinite(job.weeksRemaining) &&
        job.weeksRemaining > 0
      ) {
        p.retraining = {
          targetPosition: job.targetPosition as Pos,
          weeksRemaining: Math.max(1, Math.min(RETRAIN_WEEKS, Math.trunc(job.weeksRemaining))),
        };
      } else {
        delete p.retraining;
      }
    }
  }
}

/**
 * Older v10 saves predate the season academy pool: keep a current-season 10-prospect pool as-is and
 * roll when the season has none yet, so reloads can never re-roll a wonderkid. Legacy 5-prospect or
 * nationality-less pools are upgraded to the current 10-prospect pool.
 */
function normaliseAcademyPool(state: SaveState): void {
  const pool = state.academy as Player[] | undefined;
  state.academy = Array.isArray(pool)
    ? pool.filter((p): p is Player => !!p && typeof p.id === 'string' && typeof p.ovr === 'number')
    : [];
  const season = state.academySeason as string | undefined;
  state.academySeason = typeof season === 'string' ? season : '';
  const size = state.academyPoolSize as number | undefined;
  state.academyPoolSize = typeof size === 'number' && Number.isFinite(size) ? Math.trunc(size) : undefined;
  ensureAcademyPool(state);
}

/**
 * Older v10 saves predate the 11/9 bench split: sanitise a persisted bench (squad members only,
 * never a starter, max 9) or seed the first 9 available non-XI players so reserves start at zero.
 */
/**
 * Older v10 saves predate the rolled weeks on a pending dressing-room injury scare: keep a clean
 * 1-8 week value when present and drop anything invalid rather than dropping the save.
 */
function normalisePendingDrama(state: SaveState): void {
  const pending = state.pendingDrama as { weeks?: unknown; [k: string]: unknown } | null | undefined;
  if (!pending || typeof pending !== 'object') return;
  const w = pending.weeks;
  if (typeof w === 'number' && Number.isFinite(w) && w >= 1) {
    pending.weeks = Math.max(1, Math.min(8, Math.trunc(w)));
  } else {
    delete pending.weeks;
  }
}

function normaliseBench(state: SaveState): void {
  const club = state.league.teams.find((t) => t.id === state.clubId);
  if (!club) return;
  const raw = state.bench as unknown;
  if (Array.isArray(raw)) {
    state.bench = refillBench(club.squad, state.startingXI, raw);
    return;
  }
  const seeded = resolveXI(club, state.startingXI, state.formation).bench.map((p) => p.id);
  state.bench = refillBench(club.squad, state.startingXI, seeded);
}

/**
 * Older v10 saves stored the terrace temperature in `moodValue` (0 = calm, 100 = boiling); migrate it
 * to the 0-100 `fansMood` scale (100 = calm, 0 = boiling) rather than dropping the save or bumping
 * SAVE_VERSION.
 */
function normaliseFansMood(state: SaveState): void {
  const legacy = state as SaveState & { moodValue?: unknown };
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const current = num(legacy.fansMood);
  const old = num(legacy.moodValue);
  const raw = current !== null ? current : old !== null ? 100 - old : 70;
  state.fansMood = clamp(Math.round(raw), 0, 100);
  if ('moodValue' in legacy) delete legacy.moodValue;
}

/** Older v10 saves predate academy nationality: keep it a clean optional code, never a stray value. */
function normaliseNationalities(state: SaveState): void {
  const squads = state.league.teams.map((t) => t.squad).concat([state.freeAgents], [state.academy]);
  for (const squad of squads) {
    for (const p of squad) {
      if (p.nationality === undefined) continue;
      p.nationality =
        typeof p.nationality === 'string' && p.nationality.trim().length > 0
          ? p.nationality.trim().toUpperCase()
          : undefined;
    }
  }
}

/** V10 saves predate 4-3-1-2: unknown formations fall back to 4-4-2 rather than crashing the load. */
function normaliseFormation(state: SaveState): void {
  const known = new Set<string>(FORMATIONS);
  if (!known.has(state.formation)) state.formation = '4-4-2';
  for (const team of state.league.teams) {
    if (!known.has(team.formation)) team.formation = '4-4-2';
  }
}

/**
 * V10 saves still carry the legacy `mentality` field from the removed Watch Match buttons. The UI
 * no longer dispatches it, so any missing/unknown value normalises to BALANCED rather than failing.
 */
const LEGACY_MENTALITIES = new Set<string>(['DEFEND', 'BALANCED', 'ATTACK']);

function normaliseMentality(state: SaveState): void {
  if (!LEGACY_MENTALITIES.has(state.mentality)) state.mentality = 'BALANCED';
  for (const team of state.league.teams) {
    if (!LEGACY_MENTALITIES.has(team.mentality)) team.mentality = 'BALANCED';
  }
}

export function loadGame(): SaveState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveState;
    if (!parsed || parsed.version !== SAVE_VERSION || !parsed.league || !parsed.clubId) return null;
    // Old saves (v2 and earlier carries loan fields / old mood bands) are dropped cleanly.
    if (!Array.isArray(parsed.startingXI) || parsed.startingXI.length !== 11) return null;
    if (!Array.isArray(parsed.blockedClubs)) return null;
    if (!Array.isArray(parsed.transferLog)) return null;
    if (!parsed.ledger || typeof parsed.startBudget !== 'number' || typeof parsed.initialBudget !== 'number') return null;
    if (typeof parsed.scandalThisSeason !== 'boolean') return null;
    // Older v10 saves predate the Overview scandal alert; normalise rather than drop the save.
    parsed.scandalAlert = parsed.scandalAlert ?? null;
    normaliseFfpSanction(parsed);
    normaliseFaSanctionPlan(parsed);
    if (!positionsValid(parsed)) return null;
    normaliseFansMood(parsed);
    normaliseAcademyFlags(parsed);
    normaliseNewSigningFlags(parsed);
    normaliseBlacklistFlags(parsed);
    normaliseOvrBaseline(parsed);
    normaliseLedger(parsed);
    normaliseFreeAgentSignings(parsed);
    normaliseRefusedPlayers(parsed);
    normaliseLegacySound(parsed);
    normaliseEmergencyAcademyWaivers(parsed);
    normaliseTraining(parsed);
    normaliseExtraTrainingPoints(parsed);
    normaliseAcademyPool(parsed);
    normaliseRetraining(parsed);
    normaliseFormation(parsed);
    normaliseMentality(parsed);
    normaliseNationalities(parsed);
    normalisePendingDrama(parsed);
    normaliseBench(parsed);
    return parsed;
  } catch (err) {
    console.error('RCL98 save could not be read', err);
    return null;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (err) {
    console.error('RCL98 could not clear the save', err);
  }
}


