import { RNG, useRng } from './rng';
import { formatDate } from './dates';
import { money, rowOf, safetyMargin, teamById } from './league';
import { medicalReportEntry, resolveXI } from './matchSim';
import type { FaSanctionPlan, Player, PostMatchInjury, SaveState, Team } from './types';

export interface DramaOutcome {
  text: string;
  teamMorale: number;
  playerMorale: number;
  secondMorale: number;
  boardTrust: number;
  mood: number;
  /** Set when the chosen option actually left a player injured (routed into MEDICAL REPORT). */
  injury?: PostMatchInjury;
}

export interface DramaCtx {
  state: SaveState;
  club: Team;
  player: Player;
  second: Player | null;
  /** Rolled layoff length in weeks (used by the training-ground injury scare). */
  weeks: number;
}

export interface DramaChoiceDef {
  label: string | ((ctx: DramaCtx) => string);
  apply: (ctx: DramaCtx, rng: RNG) => DramaOutcome;
}

export interface DramaTarget {
  playerId: string;
  secondPlayerId: string | null;
  /** Rolled layoff length in weeks for events that roll one (optional). */
  weeks?: number;
}

export interface DramaEventDef {
  id: string;
  title: string;
  icon: 'info' | 'warn' | 'error';
  text: (ctx: DramaCtx) => string;
  pick: (state: SaveState, rng: RNG) => DramaTarget | null;
  choices: DramaChoiceDef[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function out(text: string, partial: Partial<Omit<DramaOutcome, 'text'>> = {}): DramaOutcome {
  return { text, teamMorale: 0, playerMorale: 0, secondMorale: 0, boardTrust: 0, mood: 0, ...partial };
}

/** Flat disciplinary fine in £k per fined player. */
const FINE_COST = 10;

/** Express treatment fee in £k per week, paid from the team budget. */
const EXPRESS_COST_PER_WEEK = 50;

function weekLabel(n: number): string {
  return `${n} week${n === 1 ? '' : 's'}`;
}

/** Event id of the training-ground scare: auto-rested instead of opening its dressing-room modal. */
const TRAINING_SCARE_ID = 'injury';

/** Applies the standard rest layoff after a training-ground scare and returns its report entry. */
function restTrainingInjury(state: SaveState, player: Player, weeks: number): PostMatchInjury {
  player.injuredWeeks = Math.max(1, Math.trunc(weeks));
  player.morale = clamp(player.morale + 1, 0, 100);
  state.log.unshift({
    date: formatDate(state.date),
    text: `${player.name} sits out ${weekLabel(player.injuredWeeks)} on the physio's table after a training-ground scare.`,
  });
  return medicalReportEntry(player);
}

function captainOf(club: Team): Player {
  return club.squad.slice().sort((a, b) => b.apps - a.apps || b.ovr - a.ovr)[0];
}

function pickCaptain(state: SaveState): DramaTarget | null {
  const club = teamById(state.league, state.clubId);
  if (club.squad.length === 0) return null;
  return { playerId: captainOf(club).id, secondPlayerId: null };
}

export const DRAMA_EVENTS: DramaEventDef[] = [
  {
    id: 'minutes',
    title: 'PLAYER DEMANDS MINUTES',
    icon: 'warn',
    pick: (state, rng) => {
      const club = teamById(state.league, state.clubId);
      const pool = club.squad.filter((p) => p.pos !== 'GK' && p.injuredWeeks === 0 && p.traits.ambition >= 45);
      if (pool.length < 5) return null;
      const fringe = pool.slice().sort((a, b) => a.apps - b.apps).slice(0, 4);
      return { playerId: rng.pick(fringe).id, secondPlayerId: null };
    },
    text: (c) =>
      `${c.player.name} storms into your office: "I am not here to sit on the bench. Play me or sell me." His agent is already on the phone.`,
    choices: [
      {
        label: 'Promise more minutes',
        apply: (c) =>
          c.player.traits.loyalty >= 50
            ? out(`"You won't regret this, boss." ${c.player.name} is fired up.`, { playerMorale: 18, teamMorale: 2 })
            : out(`${c.player.name} nods, but you can tell he does not believe a word of it.`, { playerMorale: 8 }),
      },
      {
        label: 'Earn it in training',
        apply: (c, rng) =>
          c.player.traits.ambition > 62 && rng.chance(0.65)
            ? out(`${c.player.name} rolls up his sleeves. The challenge clearly appeals.`, { playerMorale: 6, teamMorale: 2 })
            : out(`${c.player.name} mutters something about "no respect" and walks out.`, { playerMorale: -12, teamMorale: -2 }),
      },
      {
        label: 'Transfer-list him',
        apply: (c) => {
          c.player.transferable = true;
          c.player.listed = true;
          return out(`${c.player.name} is transfer-listed. The dressing room has taken sides.`, {
            playerMorale: -25,
            teamMorale: -3,
            boardTrust: 2,
          });
        },
      },
    ],
  },
  {
    id: 'clash',
    title: 'LOCKER-ROOM CLASH',
    icon: 'error',
    pick: (state, rng) => {
      const club = teamById(state.league, state.clubId);
      const fit = club.squad.filter((p) => p.injuredWeeks === 0);
      if (fit.length < 2) return null;
      const a = rng.pick(fit);
      const rest = fit.filter((p) => p.id !== a.id);
      return { playerId: a.id, secondPlayerId: rng.pick(rest).id };
    },
    text: (c) =>
      `${c.player.name} and ${c.second ? c.second.name : 'another senior pro'} had to be pulled apart in the dressing room after training. The squad is watching what you do next.`,
    choices: [
      {
        label: `Fine both \u00a310k each (${money(FINE_COST * 2)})`,
        apply: (c) => {
          const total = FINE_COST * (c.second ? 2 : 1);
          c.state.budget += total;
          c.state.ledger.fines += total;
          return out(`Two fines, no favourites. Nobody argues with the man in charge. ${money(total)} recovered into the club budget.`, {
            playerMorale: -6,
            secondMorale: -6,
            boardTrust: 2,
            teamMorale: -2,
          });
        },
      },
      {
        label: 'Back the senior pro',
        apply: (c) => out(`${c.player.name} is told to shut up and learn from his elders.`, { playerMorale: -12, secondMorale: 10, teamMorale: -2 }),
      },
      {
        label: 'Let them sort it out themselves',
        apply: (c, rng) => {
          const loyal = c.player.traits.loyalty + (c.second ? c.second.traits.loyalty : 50);
          return loyal > 105 || rng.chance(0.4)
            ? out('They shake hands in the corridor. Crisis averted.', { teamMorale: 5 })
            : out('That festered. Half the dressing room has stopped talking to the other half.', { teamMorale: -8, mood: 3 });
        },
      },
    ],
  },
  {
    id: 'injury',
    title: 'TRAINING GROUND SCARE',
    icon: 'warn',
    pick: (state, rng) => {
      const club = teamById(state.league, state.clubId);
      const fit = club.squad.filter((p) => p.injuredWeeks === 0);
      if (fit.length < 2) return null;
      // Most scares are 1-3 weeks; roughly 4% are a serious 8-week layoff.
      const weeks = rng.chance(0.04) ? 8 : rng.int(1, 3);
      return { playerId: rng.pick(fit).id, secondPlayerId: null, weeks };
    },
    text: (c) => `${c.player.name} went down clutching his hamstring in a rondo drill. The physio says it is tight, not torn — your call.`,
    choices: [
      {
        label: (c) => `Express treatment (${money(c.weeks * EXPRESS_COST_PER_WEEK)})`,
        apply: (c) => {
          const cost = c.weeks * EXPRESS_COST_PER_WEEK;
          if (c.state.budget < cost) {
            c.player.injuredWeeks = c.weeks;
            return out(
              `Express treatment costs ${money(cost)} and the budget cannot cover it. ${c.player.name} is wrapped up — OUT ${weekLabel(c.weeks).toUpperCase()}.`,
              { playerMorale: 1 },
            );
          }
          c.state.budget -= cost;
          c.state.ledger.doctor += cost;
          c.player.injuredWeeks = 0;
          c.player.fitness = Math.max(c.player.fitness, 85);
          return out(`${c.player.name} is passed fit on the spot. The ${money(cost)} express treatment bill is paid once, from the team budget.`, {
            playerMorale: 6,
            boardTrust: -1,
          });
        },
      },
      {
        label: (c) => `Rest him (${weekLabel(c.weeks)})`,
        apply: (c) => {
          c.player.injuredWeeks = c.weeks;
          return out(`${c.player.name} sits out ${weekLabel(c.weeks)} on the physio's table.`, { playerMorale: 1 });
        },
      },
      {
        label: 'Play through it (Injury could worsen)',
        apply: (c, rng) => {
          if (rng.chance(0.45)) {
            const weeks = rng.int(3, 5);
            c.player.injuredWeeks = weeks;
            return out(`He pulled up again in the next drill. ${c.player.name} is OUT ${weeks} WEEKS.`, {
              playerMorale: -10,
              teamMorale: -2,
            });
          }
          c.player.injuredWeeks = 0;
          c.player.fitness = Math.max(40, c.player.fitness - 10);
          return out(`${c.player.name} straps it up and trains on — available next match, but the physio is watching him.`, {
            playerMorale: -2,
          });
        },
      },
    ],
  },
  {
    id: 'press',
    title: 'PRESS PANIC',
    icon: 'warn',
    pick: pickCaptain,
    text: () => 'The local paper runs a back page calling your players "overpaid and spineless". The phone has not stopped ringing since.',
    choices: [
      {
        label: 'Ban the reporter from the ground',
        apply: () => out('The ban dominates the news for a week. The fans love the defiance.', { mood: 8, boardTrust: -3 }),
      },
      {
        label: 'Laugh it off on the radio',
        apply: (_c, rng) =>
          rng.chance(0.5)
            ? out('You crack a joke about the back page. The players loved it.', { teamMorale: 5, mood: -4 })
            : out('The joke lands badly. "Out of his depth," says the phone-in.', { mood: -6, boardTrust: -2 }),
      },
      {
        label: 'Call a fans\u2019 forum',
        apply: () => out('A boiling-hot meeting in the club bar. They want to believe you.', { mood: -12, boardTrust: 2, teamMorale: 2 }),
      },
    ],
  },
  {
    id: 'sulk',
    title: 'A REJECTED BID LEAVES A CLOUD',
    icon: 'info',
    pick: (state, rng) => {
      const club = teamById(state.league, state.clubId);
      const pool = club.squad.filter((p) => p.traits.ambition >= 60);
      if (pool.length === 0) return null;
      return { playerId: rng.pick(pool).id, secondPlayerId: null };
    },
    text: (c) => `${c.player.name} has not spoken since the club turned down an approach for him. His body language in training is dreadful.`,
    choices: [
      {
        label: 'Clear the air face to face',
        apply: (c, rng) =>
          c.player.traits.loyalty > 50 || rng.chance(0.4)
            ? out(`${c.player.name} will stay and fight. He shook your hand at the end of it.`, { playerMorale: 12, teamMorale: 2 })
            : out(`${c.player.name} listened, said nothing, and left.`, { playerMorale: -5, teamMorale: -1 }),
      },
      {
        label: `Fine him ${money(FINE_COST)}`,
        apply: (c) => {
          const total = FINE_COST;
          c.state.budget += total;
          c.state.ledger.fines += total;
          return out(`${c.player.name} is furious, but the rest of the squad know the rules apply to everyone. ${money(total)} recovered into the club budget.`, {
            playerMorale: -18,
            boardTrust: 2,
            teamMorale: -2,
          });
        },
      },
      {
        label: 'Praise his commitment in the press',
        apply: (c) =>
          c.player.traits.loyalty > 45
            ? out(`${c.player.name} reads the quotes and smiles for the first time in weeks.`, { playerMorale: 8 })
            : out(`"Praising me? After that? Sure," ${c.player.name} tells a reporter.`, { playerMorale: -8, mood: -3 }),
      },
    ],
  },
  {
    id: 'rally',
    title: 'THE CAPTAIN CALLS A MEETING',
    icon: 'info',
    pick: pickCaptain,
    text: (c) => `${c.player.name} has gathered the squad in the gym without being asked. He wants your blessing to speak.`,
    choices: [
      {
        label: 'Let him speak',
        apply: (c) =>
          c.player.traits.loyalty > 45
            ? out(`${c.player.name} delivers a speech the lads will remember.`, { teamMorale: 8, mood: -4 })
            : out(`${c.player.name} rambles. A few players roll their eyes.`, { teamMorale: 2, mood: -2 }),
      },
      {
        label: 'Keep it short and get out on the grass',
        apply: () => out('Twenty seconds, then training. Professional enough.', { teamMorale: 3, boardTrust: 1 }),
      },
      {
        label: 'Tell them the board expects better',
        apply: (c) =>
          c.state.boardTrust > 60
            ? out('The hard words land. There is a bit of steel about training this week.', { teamMorale: 6 })
            : out('The players have heard it all before. A couple of them snort.', { teamMorale: -7, mood: 3 }),
      },
    ],
  },
  {
    id: 'board',
    title: 'THE CHAIRMAN WANTS A WORD',
    icon: 'info',
    pick: pickCaptain,
    text: (c) =>
      `The chairman corners you in the corridor: "You are getting the headlines, ${c.player.name} is getting the goals. Where is this season going?"`,
    choices: [
      {
        label: 'Promise the board results',
        apply: () => out('You talked a good game. The board is watching closely now.', { boardTrust: 4, mood: 2 }),
      },
      {
        label: 'Demand more transfer funds',
        apply: (c, rng) => {
          if (c.state.boardTrust >= 55 || rng.chance(0.35)) {
            c.state.budget += 300;
            c.state.ledger.extraBudget += 300;
            return out('The chairman blinks first: another £300k has been released.', { boardTrust: -4, mood: -3 });
          }
          return out('"You have had enough of my money." The chairman walks away.', { boardTrust: -6 });
        },
      },
      {
        label: 'Say nothing',
        apply: () => out('You hold his gaze and say nothing. He backs down first.', { boardTrust: 2 }),
      },
    ],
  },
];
// ---------------------------------------------------------------- scandals

export type ScandalId = 'doping' | 'betting' | 'ffp';

export interface ScandalEventDef {
  id: ScandalId;
  title: string;
  /** Ruling copy. The player-ban variants name the banned players; FFP ignores the list. */
  text: (names: string[]) => string;
}

export const SCANDAL_EVENTS: ScandalEventDef[] = [
  {
    id: 'doping',
    title: 'DOPING SUSPENSION',
    text: (names) =>
      `${nameList(names)} ${names.length > 1 ? 'have' : 'has'} been suspended for the rest of the season after a failed drugs test. The club will not appeal.`,
  },
  {
    id: 'betting',
    title: 'ILLEGAL BETTING RING',
    text: (names) =>
      `${nameList(names)} ${names.length > 1 ? 'have' : 'has'} been banned for the rest of the season after an FA probe into illegal betting on their own matches.`,
  },
  {
    id: 'ffp',
    title: 'FINANCIAL FAIR PLAY BREACH',
    text: () =>
      'An FA audit has found the club in breach of Financial Fair Play regulations. The club is docked league points and placed under a transfer embargo for the rest of the season.',
  },
];

/** FFP points deduction roll: one of 6, 9 or 12 points off the current-season total. */
export const FFP_POINTS: readonly number[] = [6, 9, 12];

/** Chance a run is assigned an FA sanction up front (1 in 3). */
export const FA_SANCTION_CHANCE = 1 / 3;
/** Legacy fallback for saves created before pre-rolled sanctions: per-matchday chance (~33% per run). */
export const SCANDAL_CHANCE = 0.019;
/** Never ban so many players that the manager is left without an XI. */
const MIN_AVAILABLE_SQUAD = 11;

function nameList(names: string[]): string {
  if (names.length <= 1) return names.join('');
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Picks 1-3 players to ban, guaranteeing at least two from the current XI when it has them. */
function pickScandalPlayers(state: SaveState, rng: RNG, club: Team): Player[] {
  const resolved = resolveXI(club, state.startingXI, state.formation);
  const xiPool = resolved.xi.filter((p) => !p.suspendedUntilSeasonEnd);
  const eligible = club.squad.filter((p) => p.injuredWeeks === 0 && p.suspendedMatches === 0 && !p.suspendedUntilSeasonEnd);
  const maxBannable = clamp(eligible.length - MIN_AVAILABLE_SQUAD, 1, 3);
  const wanted = xiPool.length >= 2 ? rng.int(2, 3) : rng.int(1, 3);
  const total = Math.min(wanted, maxBannable);
  const fromXi = rng.shuffle(xiPool).slice(0, Math.min(total, xiPool.length >= 2 ? 2 : xiPool.length));
  const picked = fromXi.slice();
  const rest = rng.shuffle(club.squad.filter((p) => !p.suspendedUntilSeasonEnd && !picked.some((x) => x.id === p.id)));
  for (const p of rest) {
    if (picked.length >= total) break;
    picked.push(p);
  }
  return picked;
}

/**
 * Pre-rolls the run's FA sanction plan from the seeded RNG: 1-in-3 chance of a sanction, a
 * uniform pick across the active sanction pool (1/N per variant) and a scheduled matchday.
 */
export function rollFaSanctionPlan(rng: RNG, firstMatchday: number, lastMatchday: number): FaSanctionPlan | null {
  if (!rng.chance(FA_SANCTION_CHANCE)) return null;
  const def = rng.pick(SCANDAL_EVENTS);
  return { id: def.id, matchday: rng.int(firstMatchday, lastMatchday) };
}

/**
 * Player-ban scandals (doping / betting) suspend 1-3 players. FFP instead docks 6, 9 or 12 league
 * points and puts the club under a transfer embargo for the rest of the season.
 */
function applyFfpSanction(state: SaveState, rng: RNG, def: ScandalEventDef): ScandalEventDef {
  const points = rng.pick(FFP_POINTS);
  const row = rowOf(state.league.table, state.clubId);
  row.pts -= points;
  state.ffpEmbargoSeason = state.season;
  state.ffpPointsDeducted = points;
  state.scandalThisSeason = true;
  const text = def.text([]);
  state.scandalAlert = {
    id: def.id,
    title: def.title,
    text,
    playerIds: [],
    pointsDeducted: points,
    embargo: true,
  };
  state.log.unshift({
    date: formatDate(state.date),
    text: `SCANDAL — ${def.title}: ${text} (-${points} pts · Transfer embargo)`,
  });
  return def;
}

/**
 * Fires the pre-rolled run sanction on its scheduled matchday (once per season). Runs created
 * before the pre-roll plan existed (plan === undefined) fall back to the old per-matchday roll.
 */
export function rollScandal(state: SaveState, rng: RNG): ScandalEventDef | null {
  if (state.scandalThisSeason) return null;
  const plan = state.faSanctionPlan;
  let def: ScandalEventDef;
  if (plan === undefined) {
    if (!rng.chance(SCANDAL_CHANCE)) return null;
    def = rng.pick(SCANDAL_EVENTS);
  } else {
    if (!plan || plan.matchday !== state.matchday) return null;
    const planned = SCANDAL_EVENTS.find((e) => e.id === plan.id);
    if (!planned) return null;
    def = planned;
  }
  if (def.id === 'ffp') return applyFfpSanction(state, rng, def);
  const club = teamById(state.league, state.clubId);
  const picked = pickScandalPlayers(state, rng, club);
  if (picked.length === 0) return null;
  for (const p of picked) {
    p.suspendedUntilSeasonEnd = true;
    p.suspendedMatches = 0;
  }
  // Banned players stay on the team sheet: the manager must replace them manually before playing.
  state.scandalThisSeason = true;
  const names = picked.map((p) => `${p.name} (${p.pos})`);
  const text = def.text(names);
  state.scandalAlert = { id: def.id, title: def.title, text, playerIds: picked.map((p) => p.id) };
  state.log.unshift({ date: formatDate(state.date), text: `SCANDAL — ${def.title}: ${text}` });
  return def;
}

function pickEvent(state: SaveState, rng: RNG): { def: DramaEventDef; target: DramaTarget } | null {
  const order = rng.shuffle(DRAMA_EVENTS.slice());
  for (const def of order) {
    const target = def.pick(state, rng);
    if (target) return { def, target };
  }
  return null;
}

/** Called once per matchday. Roughly one event every 2-3 weeks. Returns a scare injury entry when one lands. */
export function rollDrama(state: SaveState, rng: RNG): PostMatchInjury | null {
  rollScandal(state, rng);
  if (state.pendingDrama) return null;
  if (state.dramaCooldown > 0) {
    state.dramaCooldown--;
    return null;
  }
  if (!rng.chance(0.5)) return null;
  const picked = pickEvent(state, rng);
  if (!picked) return null;
  state.dramaCooldown = rng.int(0, 1);
  if (picked.def.id === TRAINING_SCARE_ID) {
    // Never opens the interactive DRESSING ROOM — TRAINING GROUND SCARE modal: auto-rest into the Medical Bay.
    const club = teamById(state.league, state.clubId);
    const player = club.squad.find((p) => p.id === picked.target.playerId);
    if (!player) return null;
    return restTrainingInjury(state, player, picked.target.weeks ?? 2);
  }
  state.pendingDrama = {
    eventId: picked.def.id,
    playerId: picked.target.playerId,
    secondPlayerId: picked.target.secondPlayerId,
    weeks: picked.target.weeks,
  };
  state.log.unshift({ date: formatDate(state.date), text: `DRESSING ROOM: ${picked.def.title}` });
  return null;
}

/**
 * Older v10 saves can still hold a pending training-ground scare. Rest the player and clear the
 * pending drama instead of ever opening the interactive popup.
 */
export function autoResolvePendingTrainingInjury(state: SaveState): PostMatchInjury | null {
  const pending = state.pendingDrama;
  if (!pending || pending.eventId !== TRAINING_SCARE_ID) return null;
  state.pendingDrama = null;
  const club = teamById(state.league, state.clubId);
  const player = club.squad.find((p) => p.id === pending.playerId);
  if (!player) return null;
  return restTrainingInjury(state, player, pending.weeks ?? 2);
}

export function currentDrama(state: SaveState): { def: DramaEventDef; ctx: DramaCtx } | null {
  const pending = state.pendingDrama;
  if (!pending) return null;
  const def = DRAMA_EVENTS.find((e) => e.id === pending.eventId);
  if (!def) return null;
  const club = teamById(state.league, state.clubId);
  const player = club.squad.find((p) => p.id === pending.playerId);
  if (!player) return null;
  const second = pending.secondPlayerId ? club.squad.find((p) => p.id === pending.secondPlayerId) ?? null : null;
  return { def, ctx: { state, club, player, second, weeks: pending.weeks ?? 2 } };
}

export function resolveDrama(state: SaveState, choiceIdx: number): DramaOutcome | null {
  const cur = currentDrama(state);
  if (!cur) {
    state.pendingDrama = null;
    return null;
  }
  const choice = cur.def.choices[choiceIdx];
  if (!choice) {
    state.pendingDrama = null;
    return null;
  }
  const before = cur.ctx.player.injuredWeeks;
  const outcome = useRng(state, (rng) => choice.apply(cur.ctx, rng));
  applyOutcome(state, cur.ctx, outcome);
  state.log.unshift({ date: formatDate(state.date), text: outcome.text });
  state.pendingDrama = null;
  // Only a confirmed layoff (a new injury) surfaces in the consolidated MEDICAL REPORT.
  if (cur.ctx.player.injuredWeeks > before) outcome.injury = medicalReportEntry(cur.ctx.player);
  return outcome;
}

function applyOutcome(state: SaveState, ctx: DramaCtx, o: DramaOutcome): void {
  if (o.teamMorale !== 0) {
    for (const p of ctx.club.squad) p.morale = clamp(p.morale + o.teamMorale, 0, 100);
  }
  if (o.playerMorale !== 0) ctx.player.morale = clamp(ctx.player.morale + o.playerMorale, 0, 100);
  if (o.secondMorale !== 0 && ctx.second) ctx.second.morale = clamp(ctx.second.morale + o.secondMorale, 0, 100);
  if (o.boardTrust !== 0) state.boardTrust = clamp(state.boardTrust + o.boardTrust, 0, 100);
  if (o.mood !== 0) {
    // Comfortably clear of the drop? The terraces shrug off the noise.
    const safety = safetyMargin(state.league.table, state.clubId);
    const delta = -o.mood;
    const swing = delta < 0 && safety >= 8 ? Math.ceil(delta * 0.25) : delta < 0 && safety >= 4 ? Math.ceil(delta * 0.5) : delta;
    state.fansMood = clamp(state.fansMood + swing, 0, 100);
  }
}



