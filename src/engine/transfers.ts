import { RNG, mixSeed, useRng } from './rng';
import { calcOvr, calcValue, lineOf, makePlayer } from './generator';
import { dateNum, formatDate, WINDOW_CLOSE_NUM, WINDOW_OPEN_NUM } from './dates';
import { money, sortTable, teamById } from './league';
import { FORMATION_LAYOUT, refillBench } from './matchSim';
import type { IncomingOffer, Player, Pos, PosLine, SaveState, Team, TransferRecord } from './types';

export type TargetMode = 'ALL' | 'BUY' | 'FREE';
export type TargetSort = 'ovr' | 'value' | 'salary' | 'age';
export type SortDir = 'asc' | 'desc';

export interface TransferFilter {
  pos: Pos | 'ALL';
  mode: TargetMode;
  maxFee: number | null;
  /** Hide every target valued above the manager's current budget. */
  hideOverBudget: boolean;
  sort: TargetSort;
  dir: SortDir;
  /** Only show roles that exist in the manager's current formation. */
  tacticOnly: boolean;
  /** Only show players transfer-listed by their club. */
  listedOnly: boolean;
}

export interface TargetRow {
  player: Player;
  clubId: string | null;
  clubName: string;
  asking: number;
  free: boolean;
  listed: boolean;
  counter: number | null;
  /** Signing salary, paid out of the same budget pool as the fee. */
  salary: number;
  /** Selling club has blacklisted the manager for the rest of the season. */
  blocked: boolean;
  /** Player already flatly refused a relegation-battle move (revealed only after a rejected bid). */
  refuses: boolean;
  /** Player already moved this transfer window — locked, won't move again. */
  locked: boolean;
  /** Banned until the end of the season after a doping / betting scandal — never transferable. */
  suspended: boolean;
  /** Player already belongs to the manager's squad — non-purchasable. */
  mine: boolean;
}

/** Message shown whenever a season-banned player is targeted by any deal. */
function suspendedText(p: Player): string {
  return `${p.name} is suspended until the end of the season and cannot be transferred.`;
}

export type BidOutcome =
  | { status: 'ACCEPTED'; text: string }
  | { status: 'COUNTER'; text: string; fee: number }
  | { status: 'PLAYER_TERMS'; text: string; fee: number; salary: number; baseSalary: number }
  | { status: 'REJECTED'; text: string };

export type WageOutcome =
  | { status: 'ACCEPTED'; text: string }
  | { status: 'COUNTER'; text: string; salary: number }
  | { status: 'WALKED'; text: string };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Every signing costs a salary too, drawn from the same budget as the fee.
 * Tiered on OVR so an elite player commands several times a squad filler's wages.
 */
export function transferSalary(p: Player): number {
  const ovr = p.ovr;
  const base =
    ovr < 70
      ? 25 + Math.max(0, ovr - 55) * 1.5
      : ovr < 80
        ? 60 + (ovr - 70) * 4.5
        : 125 + (ovr - 80) * 9;
  return Math.max(25, Math.round(base / 5) * 5);
}

export function isBlocked(state: SaveState, clubId: string | null): boolean {
  return clubId !== null && state.blockedClubs.includes(clubId);
}

/**
 * Bottom-five clubs see the manager as a direct relegation rival and may blacklist him for
 * making contact at all. Rolled only when the manager bids/offers; never pre-applied in the list.
 */
function rivalContactRoll(state: SaveState, club: Team): boolean {
  if (!windowOpen(state)) return false;
  if (club.id === state.clubId) return false;
  if (!relegationRivals(state).has(club.id)) return false;
  return useRng(state, (rng) => rng.chance(0.28));
}

function blacklistForContact(state: SaveState, club: Team, player: Player): BidOutcome {
  if (!state.blockedClubs.includes(club.id)) state.blockedClubs.push(club.id);
  const text = `${club.name} are a relegation rival and refuse to do business with you — they have BLACKLISTED you for the rest of the season over your approach for ${player.name}.`;
  log(state, text);
  return { status: 'REJECTED', text };
}

/** Transfer refusals are only revealed once the January window is actually open. */
function windowOpen(state: SaveState): boolean {
  const v = dateNum(state.date);
  return v >= WINDOW_OPEN_NUM && v <= WINDOW_CLOSE_NUM;
}

export function isTransferWindowOpen(state: SaveState): boolean {
  return windowOpen(state);
}

/** A player who has already moved in this window cannot be moved again until it shuts. */
export function movedThisWindow(state: SaveState, playerId: string): boolean {
  return state.transferLog.some((r) => r.playerId === playerId);
}

/** Number of players in the market for the current MARKET mode, ignoring all other filters. */
export function marketTotal(state: SaveState, mode: TargetMode): number {
  let total = 0;
  if (mode === 'ALL' || mode === 'FREE') total += state.freeAgents.length;
  if (mode !== 'FREE') {
    for (const t of state.league.teams) total += t.squad.length;
  }
  return total;
}

function pushTransferLog(state: SaveState, record: TransferRecord): void {
  state.transferLog.push(record);
}

export function askingPrice(p: Player): number {
  const raw = p.listed ? p.value * 0.8 : p.value * 1.15;
  return Math.max(50, Math.round(raw / 10) * 10);
}

/**
 * Hidden reserve price, anchored on the player's value (listed players haggle much cheaper,
 * unlisted ones want a premium) and never above the public asking price. No salary is ever mixed in.
 */
export function reservePrice(p: Player, rng: RNG): number {
  const raw = p.listed ? p.value * rng.range(0.6, 0.85) : p.value * rng.range(1.0, 1.25);
  const capped = Math.min(raw, askingPrice(p));
  return Math.max(50, Math.round(capped / 10) * 10);
}

/** Bottom five clubs in the live league table are relegation-battle rivals. */
export function relegationRivals(state: SaveState): Set<string> {
  return new Set(sortTable(state.league.table).slice(15).map((r) => r.teamId));
}

/** Contender-club stars with ambition refuse to drop into a relegation scrap. */
export function refusesToJoin(state: SaveState, club: Team | null, player: Player): boolean {
  if (!club) return false;
  const rivals = relegationRivals(state);
  const mine = clubOf(state, state.clubId);
  const mineInBattle = mine.tier === 'SCRAPPER' || rivals.has(mine.id);
  if (!mineInBattle || rivals.has(club.id)) return false;
  return club.tier === 'CONTENDER' && player.traits.ambition > 60;
}

/** True once this player has publicly refused the manager (kept private until a bid is rejected). */
export function hasRefused(state: SaveState, playerId: string): boolean {
  const list = state.refusedPlayers;
  return Array.isArray(list) && list.includes(playerId);
}

/** Records a revealed refusal so the REFUSES marker sticks for the rest of the save. */
function markRefusal(state: SaveState, playerId: string): void {
  if (!Array.isArray(state.refusedPlayers)) state.refusedPlayers = [];
  if (!state.refusedPlayers.includes(playerId)) state.refusedPlayers.push(playerId);
}

export function avgOvr(squad: Player[]): number {
  if (squad.length === 0) return 55;
  return squad.reduce((s, p) => s + p.ovr, 0) / squad.length;
}

export function clubOf(state: SaveState, teamId: string): Team {
  return teamById(state.league, teamId);
}

function log(state: SaveState, text: string): void {
  state.log.unshift({ date: formatDate(state.date), text });
}

export function listTargets(state: SaveState, filter: TransferFilter): TargetRow[] {
  const rows: TargetRow[] = [];
  if (filter.mode === 'ALL' || filter.mode === 'FREE') {
    for (const p of state.freeAgents) {
      rows.push({
        player: p,
        clubId: null,
        clubName: 'FREE AGENT',
        asking: 0,
        free: true,
        listed: false,
        counter: null,
        salary: transferSalary(p),
        blocked: false,
        refuses: false,
        locked: false,
        suspended: p.suspendedUntilSeasonEnd,
        mine: false,
      });
    }
  }
  if (filter.mode !== 'FREE') {
    for (const t of state.league.teams) {
      const mine = t.id === state.clubId;
      const blocked = isBlocked(state, t.id);
      for (const p of t.squad) {
        rows.push({
          player: p,
          clubId: t.id,
          clubName: t.name,
          asking: mine ? 0 : askingPrice(p),
          free: false,
          listed: p.listed,
          counter: mine ? null : state.counterOffers[p.id] ?? null,
          salary: transferSalary(p),
          blocked: !mine && blocked,
          // Refusals stay private: only revealed once a bid has actually been rejected.
          refuses: !mine && hasRefused(state, p.id),
          locked: movedThisWindow(state, p.id),
          suspended: p.suspendedUntilSeasonEnd,
          mine,
        });
      }
    }
  }
  let out = rows.filter((r) => filter.pos === 'ALL' || r.player.pos === filter.pos);
  if (filter.listedOnly) out = out.filter((r) => r.listed);
  if (filter.tacticOnly) {
    const roles = new Set<Pos>(FORMATION_LAYOUT[state.formation].map((s) => s.pos));
    out = out.filter((r) => roles.has(r.player.pos));
  }
  const maxFee = filter.maxFee;
  if (maxFee !== null) out = out.filter((r) => r.mine || r.free || r.player.value <= maxFee);
  // Strict affordability: fee actually shown (counter ?? asking) plus signing salary.
  // Free agents ask 0, so the check naturally reduces to salary <= budget.
  if (filter.hideOverBudget) out = out.filter((r) => r.mine || (r.counter ?? r.asking) + r.salary <= state.budget);
  const dir = filter.dir === 'asc' ? 1 : -1;
  const feeOf = (r: TargetRow): number => r.counter ?? r.asking;
  const metric = (r: TargetRow): number =>
    filter.sort === 'ovr'
      ? r.player.ovr
      : filter.sort === 'salary'
        ? r.salary
        : filter.sort === 'age'
          ? r.player.age
          : feeOf(r);
  out.sort(
    (a, b) =>
      dir * (metric(a) - metric(b)) ||
      b.player.ovr - a.player.ovr ||
      feeOf(a) - feeOf(b) ||
      a.player.name.localeCompare(b.player.name),
  );
  return out;
}

function findMarketPlayer(state: SaveState, playerId: string): { player: Player; club: Team } | null {
  for (const t of state.league.teams) {
    if (t.id === state.clubId) continue;
    const p = t.squad.find((x) => x.id === playerId);
    if (p) return { player: p, club: t };
  }
  return null;
}

/** Looks up one target row (market player or free agent) by id. */
export function targetInfo(state: SaveState, playerId: string): TargetRow | null {
  const found = findMarketPlayer(state, playerId);
  if (found) {
    const { player, club } = found;
    return {
      player,
      clubId: club.id,
      clubName: club.name,
      asking: askingPrice(player),
      free: false,
      listed: player.listed,
      counter: state.counterOffers[player.id] ?? null,
      salary: transferSalary(player),
      blocked: isBlocked(state, club.id),
      refuses: hasRefused(state, player.id),
      locked: movedThisWindow(state, player.id),
      suspended: player.suspendedUntilSeasonEnd,
      mine: false,
    };
  }
  const fa = state.freeAgents.find((p) => p.id === playerId);
  if (fa) {
    return {
      player: fa,
      clubId: null,
      clubName: 'FREE AGENT',
      asking: 0,
      free: true,
      listed: false,
      counter: null,
      salary: transferSalary(fa),
      blocked: false,
      refuses: false,
      locked: false,
      suspended: fa.suspendedUntilSeasonEnd,
      mine: false,
    };
  }
  return null;
}

/** Matchdays a freshly signed player carries the NEW badge in the squad tables. */
export const NEW_SIGNING_MATCHES = 4;

/** Hard cap on free-agent signings per transfer window — extra additions must cost a transfer fee. */
export const FREE_AGENT_WINDOW_CAP = 2;

/** Hard squad size cap: no signing, promotion or release-loophole can push the squad past this. */
export const SQUAD_LIMIT = 28;

/** Shared rejection copy whenever a signing is blocked by the squad-size limit. */
export function squadFullText(): string {
  return `Your squad is at the ${SQUAD_LIMIT}-player limit. No signing will go through — release or sell a player first.`;
}

/** Free-agent signings already completed in the current transfer window. */
export function freeAgentSigningsUsed(state: SaveState): number {
  return state.freeAgentSignings ?? 0;
}

/** Emergency academy waivers granted when a season-long ban crisis hits the squad. */
export const EMERGENCY_ACADEMY_WAIVERS = 3;

/** Exact board notice shown when the emergency academy waivers are granted (and while any remain). */
export const EMERGENCY_ACADEMY_WAIVER_NOTICE =
  'Given the circumstances, you can sign 3 young players without paying signing fee.';

/** Fee-free academy signings still available from the emergency waiver grant. */
export function academyWaiversRemaining(state: SaveState): number {
  const v = state.freeAcademySigningsRemaining;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

/** True while an emergency waiver covers the next academy signing fee. */
export function academySigningFeeWaived(state: SaveState): boolean {
  return academyWaiversRemaining(state) > 0;
}

/** True once the 2-free-agent window cap has been reached. */
export function freeAgentCapReached(state: SaveState): boolean {
  return freeAgentSigningsUsed(state) >= FREE_AGENT_WINDOW_CAP;
}

/** Shared rejection text whenever a free-agent deal is blocked by the window cap. */
export function freeAgentCapText(): string {
  return `You have already signed ${FREE_AGENT_WINDOW_CAP} free agents this transfer window. Pay a transfer fee for any further additions.`;
}

/** Shared rejection text whenever a player released by the manager's club tries to re-sign. */
export function releasedBlacklistText(): string {
  return 'This player was released by your club and is blacklisted from re-signing.';
}

/** True while a season-long FFP ruling bars the club from signing or registering new players. */
export function ffpEmbargoActive(state: SaveState): boolean {
  return typeof state.ffpEmbargoSeason === 'string' && state.ffpEmbargoSeason === state.season;
}

/** Points docked by the season's FFP ruling (0 when the club has not been sanctioned). */
export function ffpPointsDeducted(state: SaveState): number {
  const v = state.ffpPointsDeducted;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

/** Shared rejection text whenever an incoming deal is blocked by the FFP transfer embargo. */
export function ffpEmbargoText(): string {
  return 'Financial Fair Play embargo: the club cannot sign or register any new players for the rest of the season. Outgoing transfers and sales are still allowed.';
}

function completeSigning(state: SaveState, player: Player, from: Team | null, fee: number, salary: number): void {
  const mine = clubOf(state, state.clubId);
  if (from) from.squad = from.squad.filter((p) => p.id !== player.id);
  else {
    state.freeAgents = state.freeAgents.filter((p) => p.id !== player.id);
    state.freeAgentSignings = freeAgentSigningsUsed(state) + 1;
  }
  player.freeAgent = false;
  player.listed = false;
  player.transferable = false;
  player.newSigningMatches = NEW_SIGNING_MATCHES;
  player.morale = 70;
  player.fitness = Math.max(player.fitness, 85);
  mine.squad.push(player);
  state.bench = refillBench(mine.squad, state.startingXI, state.bench);
  state.budget -= fee + salary;
  state.ledger.transferOut += fee;
  state.ledger.wages += salary;
  delete state.counterOffers[player.id];
  state.signings.push({ playerId: player.id, name: player.name, fee, salary });
  pushTransferLog(state, {
    date: formatDate(state.date),
    playerId: player.id,
    name: player.name,
    pos: player.pos,
    fromClubId: from ? from.id : null,
    fromClub: from ? from.name : 'Free agency',
    toClubId: mine.id,
    toClub: mine.name,
    fee,
    mine: true,
  });
  state.fansMood = clamp(state.fansMood + 4, 0, 100);
  const fromText = from ? from.name : 'free agency';
  log(
    state,
    `SIGNED: ${player.name} (${player.pos}, ${player.ovr}) from ${fromText}${fee > 0 ? ` for ${money(fee)}` : ' on a free'} plus ${money(salary)} salary.`,
  );
}

/** Stage two: the club accepted the fee, now the player's agent haggles over salary. */
function playerTerms(state: SaveState, player: Player, fee: number, baseSalary: number, lead: string): BidOutcome {
  const salary = useRng(state, (rng) => {
    const listedRelief = player.listed ? -0.1 : 0;
    const greed = clamp((player.traits.ambition - 40) / 100, 0, 0.5) + (player.ovr >= 75 ? 0.15 : 0) + listedRelief;
    const mult = 1 + rng.range(0.05, Math.max(0.1, 0.25 + greed));
    return Math.max(baseSalary, Math.round((baseSalary * mult) / 5) * 5);
  });
  return {
    status: 'PLAYER_TERMS',
    text: `${lead} ${player.name}'s agent now wants ${money(salary)} salary (you budgeted ${money(baseSalary)}).`,
    fee,
    baseSalary,
    salary,
  };
}

/**
 * Some players sign on the listed salary at the first attempt; others haggle. The roll leans on
 * the fee relative to the player's valuation, how transfer-listed he is and his hidden ambition.
 */
function acceptsTermsCleanly(state: SaveState, player: Player, fee: number, listed: boolean): boolean {
  const ratio = fee > 0 && player.value > 0 ? fee / player.value : 1;
  const feePush = clamp((ratio - 1) * 0.5, -0.2, 0.2);
  const listedPush = listed ? 0.28 : 0;
  const ambitionDrag = clamp((player.traits.ambition - 50) / 250, -0.2, 0.2);
  const chance = clamp(0.5 + feePush + listedPush - ambitionDrag, 0.05, 0.9);
  return useRng(state, (rng) => rng.chance(chance));
}

/** Either the player accepts the salary on the table, or his agent opens a wage haggle. */
function playerTermsOrAccept(
  state: SaveState,
  player: Player,
  fee: number,
  salary: number,
  lead: string,
  listed: boolean,
): BidOutcome {
  if (!acceptsTermsCleanly(state, player, fee, listed)) return playerTerms(state, player, fee, salary, lead);
  const done = completeTerms(state, player.id, fee, salary);
  if (done.status !== 'ACCEPTED') return done;
  return { status: 'ACCEPTED', text: `${lead} ${done.text}` };
}

/**
 * Selling club has accepted the fee: the player may still flatly refuse to drop into a relegation
 * battle. Only here (never in the transfer lists) is the refusal revealed and remembered.
 */
function afterClubAcceptance(state: SaveState, player: Player, club: Team, fee: number, salary: number): BidOutcome {
  if (refusesToJoin(state, club, player)) {
    markRefusal(state, player.id);
    const text = `${player.name} refuses to drop into a relegation battle. He will not discuss terms.`;
    log(state, text);
    return { status: 'REJECTED', text };
  }
  return playerTermsOrAccept(state, player, fee, salary, `${club.name} accept ${money(fee)}.`, player.listed);
}

/** Accepts the player's personal terms after the club agreed a fee. Deducts fee + salary. */
export function completeTerms(state: SaveState, playerId: string, feeInput: number, salaryInput: number): BidOutcome {
  const fee = Math.round(feeInput);
  const salary = Math.round(salaryInput);
  const found = findMarketPlayer(state, playerId);
  const player = found ? found.player : state.freeAgents.find((p) => p.id === playerId) ?? null;
  if (!player) return { status: 'REJECTED', text: 'That player is no longer available.' };
  if (ffpEmbargoActive(state)) return { status: 'REJECTED', text: ffpEmbargoText() };
  if (!found && player.blacklisted === true) return { status: 'REJECTED', text: releasedBlacklistText() };
  if (!found && freeAgentCapReached(state)) return { status: 'REJECTED', text: freeAgentCapText() };
  if (player.suspendedUntilSeasonEnd) return { status: 'REJECTED', text: suspendedText(player) };
  if (!Number.isFinite(fee) || !Number.isFinite(salary) || fee < 0 || salary <= 0) {
    return { status: 'REJECTED', text: 'Invalid contract terms.' };
  }
  const mine = clubOf(state, state.clubId);
  if (fee + salary > state.budget) {
    return {
      status: 'REJECTED',
      text: `Fee plus salary comes to ${money(fee + salary)} — you only have ${money(state.budget)}.`,
    };
  }
  if (mine.squad.length >= SQUAD_LIMIT) return { status: 'REJECTED', text: squadFullText() };
  completeSigning(state, player, found ? found.club : null, fee, salary);
  return {
    status: 'ACCEPTED',
    text:
      fee > 0
        ? `${player.name} puts pen to paper: ${money(fee)} fee, ${money(salary)} salary.`
        : `${player.name} signs on a free: ${money(salary)} salary.`,
  };
}

/**
 * Agent wage negotiation on the player-terms step. Offering close to the demand usually closes
 * the deal, a middling offer gets a counter, and a lowball makes the agent walk away.
 */
export function negotiateWage(
  state: SaveState,
  playerId: string,
  feeInput: number,
  demandInput: number,
  offerInput: number,
): WageOutcome {
  const fee = Math.round(feeInput);
  const demand = Math.round(demandInput);
  const offer = Math.round(offerInput);
  const found = findMarketPlayer(state, playerId);
  const player = found ? found.player : state.freeAgents.find((p) => p.id === playerId) ?? null;
  if (!player) return { status: 'WALKED', text: 'That player is no longer available.' };
  if (ffpEmbargoActive(state)) return { status: 'WALKED', text: ffpEmbargoText() };
  if (player.suspendedUntilSeasonEnd) return { status: 'WALKED', text: suspendedText(player) };
  if (!Number.isFinite(fee) || fee < 0 || !Number.isFinite(demand) || demand <= 0) {
    return { status: 'WALKED', text: 'Invalid contract terms.' };
  }
  if (!Number.isFinite(offer) || offer <= 0) {
    return { status: 'WALKED', text: 'Enter a positive salary offer.' };
  }
  if (offer >= demand) {
    const done = completeTerms(state, playerId, fee, demand);
    return { status: done.status === 'ACCEPTED' ? 'ACCEPTED' : 'WALKED', text: done.text };
  }
  if (fee + offer > state.budget) {
    return {
      status: 'WALKED',
      text: `Fee plus salary comes to ${money(fee + offer)} — you only have ${money(state.budget)}.`,
    };
  }
  const mine = clubOf(state, state.clubId);
  if (mine.squad.length >= SQUAD_LIMIT) return { status: 'WALKED', text: squadFullText() };

  const ratio = offer / demand;
  // Transfer-listed players have less leverage: softer acceptance floor and cheaper counters.
  const listed = player.listed;
  const rolled = useRng(state, (rng) => ({
    soft: listed ? rng.range(0.78, 0.88) : rng.range(0.86, 0.94),
    floor: listed ? rng.range(0.48, 0.6) : rng.range(0.6, 0.7),
    split: listed ? rng.range(0.55, 0.75) : rng.range(0.45, 0.65),
  }));
  if (ratio >= rolled.soft) {
    const done = completeTerms(state, playerId, fee, offer);
    return {
      status: done.status === 'ACCEPTED' ? 'ACCEPTED' : 'WALKED',
      text:
        done.status === 'ACCEPTED'
          ? `${player.name}'s agent accepts ${money(offer)} salary. ${done.text}`
          : done.text,
    };
  }
  if (ratio < rolled.floor) {
    return {
      status: 'WALKED',
      text: `${player.name}'s agent laughs at ${money(offer)} salary — the deal is off. He wanted ${money(demand)}.`,
    };
  }
  const counter = Math.min(
    demand,
    Math.max(offer + 5, Math.round((demand - (demand - offer) * rolled.split) / 5) * 5),
  );
  return {
    status: 'COUNTER',
    text: `${player.name}'s agent turns down ${money(offer)} and comes back at ${money(counter)} (was ${money(demand)}).`,
    salary: counter,
  };
}

/**
 * One-click bid at the asking price (or the club's outstanding counter). The club fee is settled
 * here — the asking price is the ceiling, anchored on the player's value, and salary is never
 * added into the fee. Only the player can refuse (relegation battle) or haggle over wages.
 */
export function bidForPlayer(state: SaveState, playerId: string): BidOutcome {
  const target = findMarketPlayer(state, playerId);
  if (!target) return { status: 'REJECTED', text: 'That player is no longer available.' };
  if (ffpEmbargoActive(state)) return { status: 'REJECTED', text: ffpEmbargoText() };
  const { player, club } = target;
  if (player.suspendedUntilSeasonEnd) return { status: 'REJECTED', text: suspendedText(player) };
  if (isBlocked(state, club.id)) {
    return { status: 'REJECTED', text: `${club.name} have blacklisted you for the rest of the season.` };
  }
  const mine = clubOf(state, state.clubId);
  const asking = askingPrice(player);
  const pending = state.counterOffers[playerId];
  const fee = pending ?? asking;
  const salary = transferSalary(player);
  if (fee + salary > state.budget) {
    return {
      status: 'REJECTED',
      text: `${club.name} want ${money(fee)} plus ${money(salary)} salary. You only have ${money(state.budget)}.`,
    };
  }
  if (mine.squad.length >= SQUAD_LIMIT) return { status: 'REJECTED', text: squadFullText() };
  if (movedThisWindow(state, playerId)) {
    return { status: 'REJECTED', text: `${player.name} joined a new club this window and won't move again.` };
  }
  if (rivalContactRoll(state, club)) return blacklistForContact(state, club, player);
  return afterClubAcceptance(state, player, club, fee, salary);
}

/**
 * Custom-fee bid. The selling club rolls a hidden reserve price anchored on the player's value —
 * transfer-listed players haggle cheaply, unlisted ones want a premium. Close offers get a counter,
 * lowballs get laughed off.
 */
export function makeOffer(state: SaveState, playerId: string, feeInput: number): BidOutcome {
  const target = findMarketPlayer(state, playerId);
  if (!target) return { status: 'REJECTED', text: 'That player is no longer available.' };
  if (ffpEmbargoActive(state)) return { status: 'REJECTED', text: ffpEmbargoText() };
  const { player, club } = target;
  if (player.suspendedUntilSeasonEnd) return { status: 'REJECTED', text: suspendedText(player) };
  if (isBlocked(state, club.id)) {
    return { status: 'REJECTED', text: `${club.name} have blacklisted you for the rest of the season.` };
  }
  const mine = clubOf(state, state.clubId);
  const fee = Math.round(feeInput);
  const salary = transferSalary(player);
  if (!Number.isFinite(fee) || fee <= 0) return { status: 'REJECTED', text: 'Enter a positive fee in thousands.' };
  if (fee + salary > state.budget) {
    return {
      status: 'REJECTED',
      text: `Fee plus salary comes to ${money(fee + salary)} — beyond your ${money(state.budget)} team budget.`,
    };
  }
  if (mine.squad.length >= SQUAD_LIMIT) return { status: 'REJECTED', text: squadFullText() };
  if (movedThisWindow(state, playerId)) {
    return { status: 'REJECTED', text: `${player.name} joined a new club this window and won't move again.` };
  }
  if (rivalContactRoll(state, club)) return blacklistForContact(state, club, player);
  const pending = state.counterOffers[playerId];
  if (pending !== undefined && fee >= pending) {
    return afterClubAcceptance(state, player, club, fee, salary);
  }

  const rolled = useRng(state, (rng) => {
    const threshold = reservePrice(player, rng);
    const hardball = rng.chance(player.listed ? 0.03 : 0.35);
    return { threshold, hardball };
  });

  // Only once the selling club would accept the fee does the player's private refusal surface.
  if (fee >= rolled.threshold) {
    return afterClubAcceptance(state, player, club, fee, salary);
  }

  const gap = fee / rolled.threshold;
  // Way-too-low offers can burn the bridge for the rest of the season.
  if (gap < 0.5) {
    const blacklisted = useRng(state, (rng) => rng.chance(player.listed ? 0.06 : gap < 0.35 ? 0.65 : 0.35));
    if (blacklisted) {
      if (!state.blockedClubs.includes(club.id)) state.blockedClubs.push(club.id);
      const text = `${club.name} are furious at your ${money(fee)} offer for ${player.name} — they have BLACKLISTED you for the rest of the season.`;
      log(state, text);
      return { status: 'REJECTED', text };
    }
  }
  const counterAt = gap >= 0.82 || (player.listed && gap >= 0.55);
  if (counterAt && !rolled.hardball) {
    state.counterOffers[playerId] = rolled.threshold;
    return {
      status: 'COUNTER',
      text: `${club.name} reject ${money(fee)} but will do business at ${money(rolled.threshold)}.`,
      fee: rolled.threshold,
    };
  }
  if (gap < 0.6) {
    return { status: 'REJECTED', text: `${club.name} laugh off your ${money(fee)} offer for ${player.name}.` };
  }
  return {
    status: 'REJECTED',
    text: `${club.name} reject ${money(fee)} for ${player.name} — they value him well above that.`,
  };
}

export function signFreeAgent(state: SaveState, playerId: string): BidOutcome {
  const player = state.freeAgents.find((p) => p.id === playerId);
  if (!player) return { status: 'REJECTED', text: 'He has already found a club.' };
  if (ffpEmbargoActive(state)) return { status: 'REJECTED', text: ffpEmbargoText() };
  if (player.blacklisted === true) return { status: 'REJECTED', text: releasedBlacklistText() };
  if (freeAgentCapReached(state)) return { status: 'REJECTED', text: freeAgentCapText() };
  if (player.suspendedUntilSeasonEnd) return { status: 'REJECTED', text: suspendedText(player) };
  const mine = clubOf(state, state.clubId);
  if (mine.squad.length >= SQUAD_LIMIT) return { status: 'REJECTED', text: squadFullText() };
  const salary = transferSalary(player);
  if (salary > state.budget) {
    return { status: 'REJECTED', text: `${player.name} wants ${money(salary)} salary — you only have ${money(state.budget)}.` };
  }
  return playerTermsOrAccept(state, player, 0, salary, 'He is a free agent, so there is no fee.', true);
}

/** Manager opt-in / opt-out for the transfer list; only transferable players attract bids. */
export function toggleTransferable(state: SaveState, playerId: string): void {
  const mine = clubOf(state, state.clubId);
  const p = mine.squad.find((x) => x.id === playerId);
  if (!p) return;
  // A season ban freezes the player: he cannot be listed, sold or released.
  if (p.suspendedUntilSeasonEnd) return;
  p.transferable = !p.transferable;
  p.listed = p.transferable;
  log(
    state,
    p.transferable
      ? `${p.name} has been made available for transfer.`
      : `${p.name} has been taken off the transfer list.`,
  );
}

/** Minimum squad size the manager must keep after releasing a player (matchday XI + cover). */
export const MIN_SQUAD_AFTER_RELEASE = 14;

/** Release penalty: share of the player's value paid out of the team budget when he is released. */
export const RELEASE_PENALTY_RATE = 0.1;

/** Release penalty in £k for one player: 10% of his value (e.g. £70k value -> £7k penalty). */
export function releasePenalty(player: Player): number {
  return Math.round(player.value * RELEASE_PENALTY_RATE);
}

/**
 * Releases a squad player into the free agents pool, freeing a roster slot for new signings.
 * Charges a 10% penalty of the player's value out of the team budget (logged under the ledger's
 * Release penalties line). Refuses to strip the squad below MIN_SQUAD_AFTER_RELEASE and frozen
 * season-banned players.
 */
export function releasePlayer(state: SaveState, playerId: string): string {
  const mine = clubOf(state, state.clubId);
  const player = mine.squad.find((p) => p.id === playerId);
  if (!player) return 'That player is not in your squad.';
  if (player.suspendedUntilSeasonEnd) {
    const text = `${player.name} is suspended until the end of the season and cannot be released.`;
    log(state, text);
    return text;
  }
  if (mine.squad.length <= MIN_SQUAD_AFTER_RELEASE) {
    return `${player.name} cannot be released — you must keep at least ${MIN_SQUAD_AFTER_RELEASE} players for matchday.`;
  }
  const penalty = releasePenalty(player);
  state.budget -= penalty;
  state.ledger.releasePenalty += penalty;
  mine.squad = mine.squad.filter((p) => p.id !== playerId);
  player.listed = false;
  player.transferable = false;
  player.freeAgent = true;
  player.blacklisted = true;
  player.morale = clamp(player.morale - 10, 0, 100);
  state.freeAgents.push(player);
  state.startingXI = state.startingXI.map((id) => (id === playerId ? null : id));
  state.bench = refillBench(mine.squad, state.startingXI, state.bench);
  state.offers = state.offers.filter((o) => o.playerId !== playerId);
  delete state.counterOffers[playerId];
  const text = `RELEASED: ${player.name} (${player.pos}, ${player.ovr}) has been released and joins the free agents pool. ${Math.round(
    RELEASE_PENALTY_RATE * 100,
  )}% release penalty ${money(penalty)} paid from the team budget.`;
  log(state, text);
  return text;
}

function pushOffer(state: SaveState, player: Player, buyer: Team, fee: number, note: string): void {
  const offer: IncomingOffer = {
    id: `off_${state.matchday}_${player.id}_${state.offers.length}`,
    playerId: player.id,
    fromClubId: buyer.id,
    fee,
    note,
  };
  state.offers.push(offer);
  log(state, note);
}

/** Most simultaneous incoming bids the manager's inbox will hold. */
export const MAX_OPEN_OFFERS = 3;

/** A player can be bid on when fit, not season-banned and not already the subject of an open bid. */
function offerable(state: SaveState, p: Player): boolean {
  return p.injuredWeeks === 0 && !p.suspendedUntilSeasonEnd && !state.offers.some((o) => o.playerId === p.id);
}

/**
 * AI clubs occasionally come in for your players during the window. Transfer-listed players attract
 * frequent bids at around market value; unlisted squad players draw rarer poaching raids at a
 * premium, weighted toward starters and high-OVR players so the manager can weigh cashing in.
 */
export function rollIncomingOffers(state: SaveState, rng: RNG): void {
  const mine = clubOf(state, state.clubId);
  if (state.offers.length >= MAX_OPEN_OFFERS) return;
  const buyers = state.league.teams.filter((t) => t.id !== state.clubId && t.tier !== 'SCRAPPER');
  if (buyers.length === 0) return;

  // Listed players: the headline business, bid at around market value.
  if (rng.chance(0.55)) {
    const listed = mine.squad.filter((p) => p.transferable && offerable(state, p));
    if (listed.length > 0) {
      const ambitious = listed.filter((p) => p.traits.ambition >= 60);
      const pool = ambitious.length > 0 && rng.chance(0.7) ? ambitious : listed;
      const player = rng.pick(pool);
      const buyer = rng.pick(buyers);
      const fee = Math.round((player.value * rng.range(0.8, 1.3)) / 10) * 10;
      pushOffer(state, player, buyer, fee, `${buyer.name} have lodged a cash offer of ${money(fee)} for ${player.name}.`);
      if (state.offers.length >= MAX_OPEN_OFFERS) return;
    }
  }

  // Unlisted squad players: rarer raids, fee pitched above market value.
  if (!rng.chance(0.22)) return;
  const unlisted = mine.squad.filter((p) => !p.transferable && offerable(state, p));
  if (unlisted.length === 0) return;
  const starters = new Set(state.startingXI.filter((id): id is string => typeof id === 'string'));
  const squadAvg = avgOvr(mine.squad);
  const rated = unlisted.filter((p) => starters.has(p.id) || p.ovr >= squadAvg);
  const player = rng.pick(rated.length > 0 ? rated : unlisted);
  const raiders = buyers.filter((t) => t.tier === 'CONTENDER');
  const buyer = rng.pick(raiders.length > 0 ? raiders : buyers);
  const premium = (starters.has(player.id) ? 1.15 : 1) * (player.ovr >= 75 ? 1.1 : 1);
  const fee = Math.round((player.value * rng.range(0.95, 1.35) * premium) / 10) * 10;
  pushOffer(
    state,
    player,
    buyer,
    fee,
    `${buyer.name} have made a surprise cash offer of ${money(fee)} for ${player.name} — he is not on your transfer list.`,
  );
}

function completeSale(state: SaveState, offer: IncomingOffer, player: Player, fee: number): string {
  const mine = clubOf(state, state.clubId);
  const buyer = clubOf(state, offer.fromClubId);
  state.offers = state.offers.filter((o) => o.playerId !== offer.playerId);
  if (player.suspendedUntilSeasonEnd) return suspendedText(player);
  mine.squad = mine.squad.filter((p) => p.id !== player.id);
  state.bench = refillBench(mine.squad, state.startingXI, state.bench);
  player.listed = false;
  player.transferable = false;
  delete state.counterOffers[player.id];
  buyer.squad.push(player);
  state.budget += fee;
  state.ledger.transferIn += fee;
  pushTransferLog(state, {
    date: formatDate(state.date),
    playerId: player.id,
    name: player.name,
    pos: player.pos,
    fromClubId: mine.id,
    fromClub: mine.name,
    toClubId: buyer.id,
    toClub: buyer.name,
    fee,
    mine: true,
  });
  state.fansMood = clamp(state.fansMood - 6, 0, 100);
  for (const p of mine.squad) p.morale = clamp(p.morale - 2, 0, 100);
  const text = `SOLD: ${player.name} joins ${buyer.name} for ${money(fee)}.`;
  log(state, text);
  return text;
}

export function acceptOffer(state: SaveState, offerId: string): string {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer) return 'That offer has expired.';
  const mine = clubOf(state, state.clubId);
  const player = mine.squad.find((p) => p.id === offer.playerId);
  if (!player) {
    state.offers = state.offers.filter((o) => o.playerId !== offer.playerId);
    return 'The player has already left the club.';
  }
  if (player.suspendedUntilSeasonEnd) {
    state.offers = state.offers.filter((o) => o.playerId !== player.id);
    const text = suspendedText(player);
    log(state, text);
    return text;
  }
  return completeSale(state, offer, player, offer.fee);
}

/** Demands a higher fee for an incoming bid on one of your players. */
export function counterIncomingOffer(state: SaveState, offerId: string, feeInput: number): string {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer) return 'That offer has expired.';
  const mine = clubOf(state, state.clubId);
  const player = mine.squad.find((p) => p.id === offer.playerId);
  if (!player) {
    state.offers = state.offers.filter((o) => o.id !== offerId);
    return 'The player has already left the club.';
  }
  const buyer = clubOf(state, offer.fromClubId);
  const fee = Math.round(feeInput);
  if (!Number.isFinite(fee) || fee <= offer.fee) return `Your counter must be higher than ${money(offer.fee)}.`;
  if (player.suspendedUntilSeasonEnd) {
    state.offers = state.offers.filter((o) => o.playerId !== player.id);
    const text = suspendedText(player);
    log(state, text);
    return text;
  }
  const ceiling = useRng(state, (rng) => Math.round((player.value * rng.range(1.35, 2.15)) / 10) * 10);
  if (fee > ceiling) {
    const walk = useRng(state, (rng) => rng.chance(clamp((fee / ceiling - 1) * 1.4, 0.15, 0.9)));
    if (walk) {
      state.offers = state.offers.filter((o) => o.id !== offerId);
      const text = `${buyer.name} refuse to go anywhere near ${money(fee)} and withdraw their interest in ${player.name}.`;
      log(state, text);
      return text;
    }
    offer.fee = ceiling;
    const text = `${buyer.name} reject ${money(fee)} but come back with ${money(ceiling)}.`;
    log(state, text);
    return text;
  }
  return completeSale(state, offer, player, fee);
}

/** Rejecting a bid may upset a high-ambition player — never guaranteed. */
export function rejectOffer(state: SaveState, offerId: string): string {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer) return 'That offer has expired.';
  const mine = clubOf(state, state.clubId);
  const player = mine.squad.find((p) => p.id === offer.playerId);
  state.offers = state.offers.filter((o) => o.id !== offerId);
  if (!player) return 'The offer has been withdrawn.';
  const upset = useRng(state, (rng) => {
    const drive = clamp((player.traits.ambition - 50) / 100, 0, 0.4);
    const ratio = clamp(offer.fee / Math.max(1, player.value), 0.4, 1.6);
    return rng.chance(clamp(drive * ratio * 1.1, 0, 0.7));
  });
  let text: string;
  if (upset) {
    player.morale = clamp(player.morale - 15, 0, 100);
    text = `BID REJECTED: ${player.name} is furious the move was blocked. His morale has taken a hit.`;
  } else {
    text = `BID REJECTED: ${player.name} accepts the club's decision.`;
  }
  log(state, text);
  return text;
}

function weaknessPos(squad: Player[]): Pos {
  const avgAt = (line: PosLine, n: number): number => {
    const list = squad.filter((p) => lineOf(p.pos) === line).sort((a, b) => b.ovr - a.ovr).slice(0, n);
    return list.length === 0 ? 0 : list.reduce((s, p) => s + p.ovr, 0) / list.length;
  };
  const scores: [PosLine, number][] = [
    ['GK', avgAt('GK', 1)],
    ['DEF', avgAt('DEF', 4)],
    ['MID', avgAt('MID', 4)],
    ['ATT', avgAt('ATT', 2)],
  ];
  scores.sort((a, b) => a[1] - b[1]);
  const weakest = scores[0][0];
  return weakest === 'GK' ? 'GK' : weakest === 'DEF' ? 'CB' : weakest === 'MID' ? 'CM' : 'ST';
}

/** Jan 31: 1-2 urgent surprise offers. */
export function triggerDeadlineDay(state: SaveState, rng: RNG): void {
  const mine = clubOf(state, state.clubId);
  log(state, 'DEADLINE DAY: the transfer window slams shut at midnight.');
  const fitStars = mine.squad
    .filter((p) => p.transferable && p.injuredWeeks === 0 && !p.suspendedUntilSeasonEnd)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 3);
  if (fitStars.length > 0) {
    const star = rng.pick(fitStars);
    const buyers = state.league.teams.filter((t) => t.id !== state.clubId && t.tier === 'CONTENDER');
    const pool = buyers.length > 0 ? buyers : state.league.teams.filter((t) => t.id !== state.clubId);
    const buyer = rng.pick(pool);
    const fee = Math.round((star.value * rng.range(1.15, 1.6)) / 10) * 10;
    pushOffer(state, star, buyer, fee, `DEADLINE DAY BID! ${buyer.name} table ${money(fee)} for ${star.name}. Decide now.`);
  }
  // A cut-wage veteran throws his hat in the ring at the weakest position.
  const pos = weaknessPos(mine.squad);
  const ovr = Math.round(avgOvr(mine.squad) - 2);
  const vet = makePlayer(rng, `fa_deadline_${state.matchday}`, pos, ovr);
  vet.age = rng.int(31, 35);
  vet.value = Math.round(calcValue(vet.ovr, vet.age) * 0.35);
  vet.attrs.pace = clamp(vet.attrs.pace - 6, 20, 99);
  vet.ovr = calcOvr(vet.pos, vet.attrs);
  // Same OVR-tiered salary source as the Wanted list and the squad wage column.
  vet.wage = transferSalary(vet);
  vet.freeAgent = true;
  vet.morale = 65;
  state.freeAgents.push(vet);
  state.deadlineSpecials.push(vet.id);
  log(state, `DEADLINE DAY: veteran ${vet.name} (${vet.age}, ${pos}) offers to join on a cut-price deal.`);
}

// ------------------------------------------------------------ rival rumours

export interface RivalRumour {
  player: Player;
  /** Current club of the target. */
  clubId: string;
  clubName: string;
  rivalId: string;
  rivalName: string;
  listed: boolean;
  /** Rival bid in £k; null while the window is shut (passive interest only). */
  bid: number | null;
  /** True when the rival has actually tabled an offer (window open). */
  offer: boolean;
}

/**
 * Relegation rivals circling the same targets. Derived deterministically from live squads on each
 * render (no save field), so a gazumped signing drops out of the list immediately. Rival offers
 * are only generated while the window is open; before then it is passive interest only.
 */
export function listRivalRumours(state: SaveState): RivalRumour[] {
  const rng = new RNG(mixSeed(state.seed, state.matchday, 811));
  const open = windowOpen(state);
  const table = sortTable(state.league.table);
  let rivals = table
    .slice(14)
    .map((r) => teamById(state.league, r.teamId))
    .filter((t) => t.id !== state.clubId);
  if (rivals.length === 0) {
    rivals = table
      .map((r) => teamById(state.league, r.teamId))
      .filter((t) => t.id !== state.clubId)
      .slice(0, 5);
  }

  const used = new Set<string>();
  const out: RivalRumour[] = [];
  for (const rival of rivals.slice(0, 5)) {
    const weakPos = weaknessPos(rival.squad);
    const wantedLine = lineOf(weakPos);
    const rivalAvg = avgOvr(rival.squad);
    const candidates: { player: Player; club: Team }[] = [];
    for (const t of state.league.teams) {
      if (t.id === state.clubId || t.id === rival.id) continue;
      for (const p of t.squad) {
        if (used.has(p.id) || lineOf(p.pos) !== wantedLine) continue;
        if (movedThisWindow(state, p.id) || p.suspendedUntilSeasonEnd) continue;
        if (!(p.listed || p.ovr >= rivalAvg - 6)) continue;
        candidates.push({ player: p, club: t });
      }
    }
    if (candidates.length === 0) continue;
    candidates.sort(
      (a, b) => Number(b.player.listed) - Number(a.player.listed) || b.player.ovr - a.player.ovr || a.player.id.localeCompare(b.player.id),
    );
    const pick = rng.pick(candidates.slice(0, 8));
    used.add(pick.player.id);
    const bid = open ? Math.max(50, Math.round((pick.player.value * rng.range(0.8, 1.2)) / 10) * 10) : null;
    out.push({
      player: pick.player,
      clubId: pick.club.id,
      clubName: pick.club.name,
      rivalId: rival.id,
      rivalName: rival.name,
      listed: pick.player.listed,
      bid,
      offer: open,
    });
  }
  return out;
}

/**
 * AI clubs do business among themselves while the window is open. Every move is appended to the
 * transfer log (which is never trimmed) and locks the player for the rest of the window.
 */
export function rollAiTransfers(state: SaveState, rng: RNG): void {
  if (!windowOpen(state)) return;
  const moves = rng.int(1, 2);
  for (let i = 0; i < moves; i++) {
    const pool = state.league.teams.filter((t) => t.id !== state.clubId);
    if (pool.length < 2) return;
    const buyers = pool.filter((t) => t.squad.length < 28);
    if (buyers.length === 0) return;
    const buyer = rng.pick(buyers);
    const sellers = pool.filter((t) => t.id !== buyer.id && t.squad.length > 18);
    if (sellers.length === 0) continue;
    const seller = rng.pick(sellers);
    const candidates = seller.squad.filter(
      (p) => p.injuredWeeks === 0 && !p.transferable && !p.suspendedUntilSeasonEnd && !movedThisWindow(state, p.id),
    );
    if (candidates.length === 0) continue;
    const listed = candidates.filter((p) => p.listed);
    const player = rng.pick(listed.length > 0 && rng.chance(0.7) ? listed : candidates);
    const fee = Math.max(50, Math.round((player.value * rng.range(0.8, 1.25)) / 10) * 10);
    seller.squad = seller.squad.filter((p) => p.id !== player.id);
    player.listed = false;
    player.transferable = false;
    player.freeAgent = false;
    buyer.squad.push(player);
    pushTransferLog(state, {
      date: formatDate(state.date),
      playerId: player.id,
      name: player.name,
      pos: player.pos,
      fromClubId: seller.id,
      fromClub: seller.name,
      toClubId: buyer.id,
      toClub: buyer.name,
      fee,
      mine: false,
    });
    log(
      state,
      `TRANSFER: ${player.name} (${player.pos}, ${player.ovr}) joins ${buyer.name} from ${seller.name} for ${money(fee)}.`,
    );
  }
}


