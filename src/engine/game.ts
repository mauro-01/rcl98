import { RNG, mixSeed } from './rng';
import { formatDate, dateForMatchday, dateNum, DEADLINE_DATE, WINDOW_CLOSE_NUM, WINDOW_OPEN_NUM } from './dates';
import { createTable, fixturesForMatchday, money, positionOf, recordFixture, remainingFixtures, rowOf, safetyMargin, sortTable, teamById } from './league';
import { generateFixtures } from './league';
import { ensureAcademyCoverForBans, generateFreeAgents, generateTeams, refreshArrow, POS_ORDER, YOUTH_ID_PREFIX } from './generator';
import { autoStartingXI, createLiveMatch, resolveXI, simMinute, simToEnd } from './matchSim';
import { rollDrama } from './drama';
import { avgOvr, rollAiTransfers, rollIncomingOffers, triggerDeadlineDay } from './transfers';
import { applyWeeklyTraining, emptyTraining } from './training';
import type {
  CityMood,
  Fixture,
  League,
  LiveMatch,
  MatchdaySession,
  MoneyLedger,
  Player,
  ResultKind,
  SaveState,
  Team,
  Tier,
  Verdict,
} from './types';

export const TOTAL_MATCHDAYS = 38;
export const FIRST_MATCHDAY = 18;
/** Bumped whenever the save schema changes; older saves are discarded. */
export const SAVE_VERSION = 10;

/** Specialist doctor fee in £k, paid from the transfer budget. */
export const DOCTOR_COST = 150;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function cityMoodOf(v: number): CityMood {
  if (v < 20) return 'CALM';
  if (v < 45) return 'RESTLESS';
  if (v < 67) return 'TENSE';
  if (v < 86) return 'HOSTILE';
  return 'BOILING';
}

export function isWindowOpen(state: SaveState): boolean {
  const v = dateNum(state.date);
  return v >= WINDOW_OPEN_NUM && v <= WINDOW_CLOSE_NUM;
}

export function currentClub(state: SaveState): Team {
  return teamById(state.league, state.clubId);
}

export function recoverSquads(teams: Team[], rng: RNG): void {
  for (const t of teams) {
    for (const p of t.squad) {
      if (p.injuredWeeks > 0) {
        p.injuredWeeks--;
        p.fitness = Math.min(100, p.fitness + 10);
        if (p.injuredWeeks === 0) p.fitness = Math.max(p.fitness, 70);
      } else {
        p.fitness = Math.min(100, p.fitness + rng.int(16, 24));
      }
      if (p.suspendedMatches > 0) p.suspendedMatches--;
    }
  }
}

/**
 * Starting rescue budget (£k): a triangular roll across £1.0M-£3.0M centred on £2.0M,
 * nudged slightly by club tier and board mood so no run starts with a £5M war chest.
 */
export function rollRescueBudget(tier: Tier, boardTrust: number, moodValue: number, rng: RNG): number {
  const base = 1000 + rng.int(0, 1000) + rng.int(0, 1000);
  const tierAdj = tier === 'CONTENDER' ? 150 : tier === 'MID' ? 50 : -100;
  const moodAdj = clamp(Math.round((60 - moodValue) / 4), -50, 50);
  const boardAdj = clamp(Math.round((boardTrust - 50) * 4), -50, 50);
  const rolled = clamp(base + tierAdj + moodAdj + boardAdj, 1000, 3000);
  return Math.round(rolled / 10) * 10;
}

/** Creates a fresh run: 20 clubs, MD1-17 pre-simulated, player takes over a bottom-3 club on MD18. */
export function createGame(seed: number): SaveState {
  const rng = new RNG(seed);
  const teams = generateTeams(rng);
  const fixtures = generateFixtures(teams, rng);
  const league: League = { teams, fixtures, table: createTable(teams) };

  for (let md = 1; md <= FIRST_MATCHDAY - 1; md++) {
    const list = fixturesForMatchday(league, md);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const home = teamById(league, f.homeId);
      const away = teamById(league, f.awayId);
      const live = createLiveMatch(
        home,
        away,
        { playerClubId: null, moodValue: 40, preMood: 'RESTLESS', autoManage: true, venue: '' },
        mixSeed(seed, md, i * 17 + 3),
      );
      simToEnd(live);
      recordFixture(league, f, live.home.score, live.away.score);
    }
    recoverSquads(teams, rng);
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
    refreshArrow(p, rng);
  }

  const startPosition = positionOf(league.table, club.id);
  const boardTrust = 52;
  const moodValue = 30;
  const initialBudget = rollRescueBudget(club.tier, boardTrust, moodValue, rng);
  club.budget = initialBudget;
  const state: SaveState = {
    version: SAVE_VERSION,
    seed,
    rngState: rng.state,
    clubId: club.id,
    season: '1998/99',
    date: dateForMatchday(FIRST_MATCHDAY),
    matchday: FIRST_MATCHDAY,
    league,
    freeAgents: generateFreeAgents(rng),
    budget: club.budget,
    startBudget: initialBudget,
    initialBudget,
    ledger: { transferIn: 0, fines: 0, transferOut: 0, wages: 0, doctor: 0, extraBudget: 0 },
    boardTrust,
    moodValue,
    formation: '4-4-2',
    startingXI: autoStartingXI(club, '4-4-2'),
    mentality: 'BALANCED',
    training: emptyTraining(),
    offers: [],
    pendingDrama: null,
    dramaCooldown: 2,
    scandalThisSeason: false,
    scandalAlert: null,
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
    transferLog: [],
    freeAgentSignings: 0,
  };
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
  const playerPick = resolveXI(club, state.startingXI, state.formation);
  // Season-banned picks: log the cover (bench swap or youth call-up differently) and seat it in the saved XI.
  for (let i = 0; i < state.startingXI.length; i++) {
    const id = state.startingXI[i];
    if (!id) continue;
    const want = club.squad.find((p) => p.id === id);
    if (!want || !want.suspendedUntilSeasonEnd) continue;
    const pick = playerPick.assigned[i];
    if (!pick || pick.id === id) continue;
    const role = playerPick.roles[pick.id] ?? pick.pos;
    const text = pick.fromAcademy || pick.id.startsWith(YOUTH_ID_PREFIX)
      ? `YOUTH ACADEMY CALL-UP: ${club.name} promote 17-year-old ${pick.name} (${role}, OVR ${pick.ovr}) into the ${role} slot after ${want.name}'s season ban.`
      : `SQUAD COVER: ${pick.name} drafted in from the bench for the ${role} slot after ${want.name}'s season ban.`;
    state.log.unshift({ date: formatDate(state.date), text });
    state.startingXI[i] = pick.id;
  }
  const fixtures = fixturesForMatchday(state.league, state.matchday);
  const live: LiveMatch[] = [];
  let playerIndex = -1;
  const mood = cityMoodOf(state.moodValue);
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
          moodValue: state.moodValue,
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

/** Records all results, then runs the between-matchdays bookkeeping. */
export function finishMatchday(state: SaveState, session: MatchdaySession): void {
  for (const m of session.live) {
    if (!m.finished) simToEnd(m);
  }
  for (let i = 0; i < session.fixtures.length; i++) {
    recordFixture(state.league, session.fixtures[i], session.live[i].home.score, session.live[i].away.score);
  }
  concludeMatchday(state, session.fixtures[session.playerIndex]);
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

export function permanenceChance(state: SaveState): number {
  if (mathematicallySafe(state)) return 100;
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

/** Sends an injured player to a specialist doctor: costs budget and cuts up to 2 weeks out. */
export function sendToDoctor(state: SaveState, playerId: string): string {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p) return 'Player not found.';
  if (p.injuredWeeks <= 0) return `${p.name} is not injured.`;
  if (state.budget < DOCTOR_COST) {
    return `The specialist costs ${money(DOCTOR_COST)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= DOCTOR_COST;
  state.ledger.doctor += DOCTOR_COST;
  const before = p.injuredWeeks;
  p.injuredWeeks = Math.max(0, p.injuredWeeks - 2);
  if (p.injuredWeeks === 0) p.fitness = Math.max(p.fitness, 70);
  const text =
    p.injuredWeeks === 0
      ? `SPECIALIST DOCTOR: ${p.name} is passed fit ahead of schedule (was out ${before} week(s)).`
      : `SPECIALIST DOCTOR: ${p.name}'s recovery is cut from ${before} to ${p.injuredWeeks} week(s).`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

function concludeMatchday(state: SaveState, pf: Fixture): void {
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

  // City mood: the streets react harder to home defeats.
  let mood = res === 'W' ? -12 : res === 'D' ? 1 : 13;
  if (ga - gf >= 3) mood += 6;
  if (!isHome && res === 'W') mood -= 4;
  if (isHome && res === 'D') mood += 3;
  // The table tempers the streets: a cushion above the drop settles nerves.
  const safety = safetyMargin(state.league.table, state.clubId);
  if (safety >= 8) mood -= 5;
  else if (safety >= 4) mood -= 3;
  else if (safety >= 1) mood -= 1;
  else if (safety <= -4) mood += 2;
  let nextMood = clamp(state.moodValue + mood, 0, 100);
  // Safely clear of the drop zone can never read as TENSE or worse.
  if (safety >= 10) nextMood = Math.min(nextMood, 19);
  else if (safety >= 4) nextMood = Math.min(nextMood, 44);
  state.moodValue = nextMood;

  // Dressing-room morale follows results.
  const moraleDelta = res === 'W' ? 5 : res === 'D' ? 1 : -5;
  for (const p of club.squad) p.morale = clamp(p.morale + moraleDelta, 0, 100);

  // NEW signing badge: one matchday closer to expiring.
  for (const p of club.squad) p.newSigningMatches = Math.max(0, (p.newSigningMatches ?? 0) - 1);

  // Weekly training (2 clicks set on the Training tab) + recovery.
  for (const line of applyWeeklyTraining(state, rng)) {
    state.log.unshift({ date: formatDate(state.date), text: line });
  }
  recoverSquads(state.league.teams, rng);

  rollDrama(state, rng);

  // Season-long bans always bring a youth academy player into the squad in that exact position.
  for (const call of ensureAcademyCoverForBans(club)) {
    const kid = call.player;
    state.log.unshift({
      date: formatDate(state.date),
      text: `YOUTH ACADEMY CALL-UP: ${kid.name} (${kid.age}yo, ${kid.pos}, OVR ${kid.ovr}) joins the squad in place of season-banned ${call.bannedName}.`,
    });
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

  if (state.boardTrust <= 0 && !state.verdict) sackManager(state);
  state.rngState = rng.state;
}

export function playerAvgRating(p: Player): number {
  return p.ratingCount > 0 ? p.ratingSum / p.ratingCount : 0;
}

function recordLine(state: SaveState, res: ResultKind): number {
  return state.history.filter((h) => h.res === res).length;
}

function finalizeSeason(state: SaveState): void {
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

function sackManager(state: SaveState): void {
  const table = sortTable(state.league.table);
  const pos = positionOf(table, state.clubId);
  const row = rowOf(table, state.clubId);
  const wins = recordLine(state, 'W');
  const draws = recordLine(state, 'D');
  const losses = recordLine(state, 'L');
  state.verdict = {
    outcome: 'LOSE',
    sacked: true,
    position: pos,
    points: row.pts,
    title: 'SACKED',
    lines: [
      'Board Trust hit 0%. The chairman called you in at 8am and told you to clear your desk.',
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
 * Older v10 saves predate the `fines` ledger counter: default it to 0 rather than dropping the
 * save or bumping SAVE_VERSION.
 */
function normaliseLedger(state: SaveState): void {
  const ledger = state.ledger as MoneyLedger & { other?: unknown };
  const v = ledger.fines as number | undefined;
  ledger.fines = typeof v === 'number' && Number.isFinite(v) ? v : 0;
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
function normaliseFreeAgentSignings(state: SaveState): void {
  const v = state.freeAgentSignings;
  state.freeAgentSignings = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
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
    if (!positionsValid(parsed)) return null;
    normaliseAcademyFlags(parsed);
    normaliseNewSigningFlags(parsed);
    normaliseLedger(parsed);
    normaliseFreeAgentSignings(parsed);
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


