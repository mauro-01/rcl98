import { RNG, mixSeed, useRng } from './rng';
import { calcOvr, calcValue, calcWage, lineOf, makePlayer } from './generator';
import { formatDate } from './dates';
import { money, sortTable, teamById } from './league';
import { FORMATION_LAYOUT } from './matchSim';
import type { IncomingOffer, Player, Pos, PosLine, SaveState, Team } from './types';

export type TargetMode = 'ALL' | 'BUY' | 'FREE';
export type TargetSort = 'ovr' | 'value';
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
  /** Player flatly refuses to drop into a relegation battle — never worth a bid. */
  refuses: boolean;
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

/** Every signing costs a salary too, drawn from the same budget as the fee. */
export function transferSalary(p: Player): number {
  return Math.max(20, Math.round(p.wage / 8 / 10) * 10);
}

export function isBlocked(state: SaveState, clubId: string | null): boolean {
  return clubId !== null && state.blockedClubs.includes(clubId);
}

/** Shared market eligibility so the wanted list and rival rumours always cover the same players. */
function isTargetEligible(state: SaveState, p: Player): boolean {
  return p.listed || p.value <= state.budget * 1.4;
}

export function askingPrice(p: Player): number {
  const raw = p.listed ? p.value * 0.85 : p.value * 1.15;
  return Math.max(50, Math.round(raw / 10) * 10);
}

/**
 * Hidden reserve price, anchored on the player's value (listed players haggle cheaper, unlisted
 * ones want a premium) and never above the public asking price. No salary is ever mixed in.
 */
export function reservePrice(p: Player, rng: RNG): number {
  const raw = p.listed ? p.value * rng.range(0.72, 0.92) : p.value * rng.range(1.0, 1.25);
  const capped = Math.min(raw, askingPrice(p));
  return Math.max(50, Math.round(capped / 10) * 10);
}

/** Contender-club stars with ambition refuse to drop into a relegation scrap. */
export function refusesToJoin(state: SaveState, club: Team | null, player: Player): boolean {
  if (!club) return false;
  const mine = clubOf(state, state.clubId);
  return club.tier === 'CONTENDER' && mine.tier === 'SCRAPPER' && player.traits.ambition > 60;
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
      });
    }
  }
  if (filter.mode !== 'FREE') {
    for (const t of state.league.teams) {
      if (t.id === state.clubId) continue;
      const blocked = isBlocked(state, t.id);
      for (const p of t.squad) {
        if (!isTargetEligible(state, p)) continue;
        rows.push({
          player: p,
          clubId: t.id,
          clubName: t.name,
          asking: askingPrice(p),
          free: false,
          listed: p.listed,
          counter: state.counterOffers[p.id] ?? null,
          salary: transferSalary(p),
          blocked,
          refuses: refusesToJoin(state, t, p),
        });
      }
    }
  }
  let out = rows.filter((r) => filter.pos === 'ALL' || r.player.pos === filter.pos);
  if (filter.tacticOnly) {
    const roles = new Set<Pos>(FORMATION_LAYOUT[state.formation].map((s) => s.pos));
    out = out.filter((r) => roles.has(r.player.pos));
  }
  const maxFee = filter.maxFee;
  if (maxFee !== null) out = out.filter((r) => r.free || r.player.value <= maxFee);
  if (filter.hideOverBudget) out = out.filter((r) => r.player.value <= state.budget);
  const dir = filter.dir === 'asc' ? 1 : -1;
  const metric = (r: TargetRow): number => (filter.sort === 'ovr' ? r.player.ovr : r.player.value);
  out.sort(
    (a, b) =>
      dir * (metric(a) - metric(b)) ||
      b.player.ovr - a.player.ovr ||
      a.asking - b.asking ||
      a.player.name.localeCompare(b.player.name),
  );
  return out.slice(0, 120);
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
      refuses: refusesToJoin(state, club, player),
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
    };
  }
  return null;
}

function completeSigning(state: SaveState, player: Player, from: Team | null, fee: number, salary: number): void {
  const mine = clubOf(state, state.clubId);
  if (from) from.squad = from.squad.filter((p) => p.id !== player.id);
  else state.freeAgents = state.freeAgents.filter((p) => p.id !== player.id);
  player.freeAgent = false;
  player.listed = false;
  player.transferable = false;
  player.morale = 70;
  player.fitness = Math.max(player.fitness, 85);
  mine.squad.push(player);
  state.budget -= fee + salary;
  state.ledger.transferOut += fee;
  state.ledger.wages += salary;
  delete state.counterOffers[player.id];
  state.signings.push({ playerId: player.id, name: player.name, fee, salary });
  state.moodValue = clamp(state.moodValue - 4, 0, 100);
  const fromText = from ? from.name : 'free agency';
  log(
    state,
    `SIGNED: ${player.name} (${player.pos}, ${player.ovr}) from ${fromText}${fee > 0 ? ` for ${money(fee)}` : ' on a free'} plus ${money(salary)} salary.`,
  );
}

/** Stage two: the club accepted the fee, now the player's agent haggles over salary. */
function playerTerms(state: SaveState, player: Player, fee: number, baseSalary: number, lead: string): BidOutcome {
  const salary = useRng(state, (rng) => {
    const greed = clamp((player.traits.ambition - 40) / 100, 0, 0.5) + (player.ovr >= 75 ? 0.15 : 0);
    const mult = 1 + rng.range(0.05, 0.25 + greed);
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

/** Accepts the player's personal terms after the club agreed a fee. Deducts fee + salary. */
export function completeTerms(state: SaveState, playerId: string, feeInput: number, salaryInput: number): BidOutcome {
  const fee = Math.round(feeInput);
  const salary = Math.round(salaryInput);
  const found = findMarketPlayer(state, playerId);
  const player = found ? found.player : state.freeAgents.find((p) => p.id === playerId) ?? null;
  if (!player) return { status: 'REJECTED', text: 'That player is no longer available.' };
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
  if (mine.squad.length >= 28) return { status: 'REJECTED', text: 'Your squad is full (28). Sell someone first.' };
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
  if (!Number.isFinite(fee) || fee < 0 || !Number.isFinite(demand) || demand <= 0) {
    return { status: 'WALKED', text: 'Invalid contract terms.' };
  }
  if (!Number.isFinite(offer) || offer <= 0) {
    return { status: 'WALKED', text: 'Enter a positive wage offer.' };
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
  if (mine.squad.length >= 28) return { status: 'WALKED', text: 'Your squad is full (28). Sell someone first.' };

  const ratio = offer / demand;
  const rolled = useRng(state, (rng) => ({
    soft: rng.range(0.86, 0.94),
    floor: rng.range(0.6, 0.7),
    split: rng.range(0.45, 0.65),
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
  const { player, club } = target;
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
  if (mine.squad.length >= 28) return { status: 'REJECTED', text: 'Your squad is full (28). Sell someone first.' };
  if (refusesToJoin(state, club, player)) {
    return {
      status: 'REJECTED',
      text: `${player.name} refuses to drop into a relegation battle. He will not discuss terms.`,
    };
  }
  return playerTerms(state, player, fee, salary, `${club.name} accept ${money(fee)}.`);
}

/**
 * Custom-fee bid. The selling club rolls a hidden reserve price anchored on the player's value —
 * transfer-listed players haggle cheaply, unlisted ones want a premium. Close offers get a counter,
 * lowballs get laughed off.
 */
export function makeOffer(state: SaveState, playerId: string, feeInput: number): BidOutcome {
  const target = findMarketPlayer(state, playerId);
  if (!target) return { status: 'REJECTED', text: 'That player is no longer available.' };
  const { player, club } = target;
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
      text: `Fee plus salary comes to ${money(fee + salary)} — beyond your ${money(state.budget)} budget.`,
    };
  }
  if (mine.squad.length >= 28) return { status: 'REJECTED', text: 'Your squad is full (28). Sell someone first.' };
  const pending = state.counterOffers[playerId];
  if (pending !== undefined && fee >= pending) {
    return playerTerms(state, player, fee, salary, `${club.name} accept ${money(fee)}.`);
  }

  const rolled = useRng(state, (rng) => {
    const threshold = reservePrice(player, rng);
    const hardball = rng.chance(player.listed ? 0.08 : 0.35);
    return { threshold, hardball };
  });

  if (refusesToJoin(state, club, player)) {
    return { status: 'REJECTED', text: `${player.name} refuses to drop into a relegation battle. He will not discuss terms.` };
  }
  if (fee >= rolled.threshold) {
    return playerTerms(state, player, fee, salary, `${club.name} accept ${money(fee)}.`);
  }

  const gap = fee / rolled.threshold;
  // Way-too-low offers can burn the bridge for the rest of the season.
  if (gap < 0.5) {
    const blacklisted = useRng(state, (rng) => rng.chance(player.listed ? 0.12 : gap < 0.35 ? 0.65 : 0.35));
    if (blacklisted) {
      if (!state.blockedClubs.includes(club.id)) state.blockedClubs.push(club.id);
      const text = `${club.name} are furious at your ${money(fee)} offer for ${player.name} — they have BLACKLISTED you for the rest of the season.`;
      log(state, text);
      return { status: 'REJECTED', text };
    }
  }
  const counterAt = gap >= 0.82 || (player.listed && gap >= 0.62);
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
  const mine = clubOf(state, state.clubId);
  if (mine.squad.length >= 28) return { status: 'REJECTED', text: 'Your squad is full (28).' };
  const salary = transferSalary(player);
  if (salary > state.budget) {
    return { status: 'REJECTED', text: `${player.name} wants ${money(salary)} salary — you only have ${money(state.budget)}.` };
  }
  return playerTerms(state, player, 0, salary, 'He is a free agent, so there is no fee.');
}

/** Manager opt-in / opt-out for the transfer list; only transferable players attract bids. */
export function toggleTransferable(state: SaveState, playerId: string): void {
  const mine = clubOf(state, state.clubId);
  const p = mine.squad.find((x) => x.id === playerId);
  if (!p) return;
  p.transferable = !p.transferable;
  p.listed = p.transferable;
  log(
    state,
    p.transferable
      ? `${p.name} has been made available for transfer.`
      : `${p.name} has been taken off the transfer list.`,
  );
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

/** AI clubs occasionally come in for your players during the window. */
export function rollIncomingOffers(state: SaveState, rng: RNG): void {
  const mine = clubOf(state, state.clubId);
  if (state.offers.length >= 3) return;
  if (!rng.chance(0.55)) return;
  // Only players the manager has marked TRANSFERABLE attract bids.
  const candidates = mine.squad.filter(
    (p) => p.transferable && p.injuredWeeks === 0 && !state.offers.some((o) => o.playerId === p.id),
  );
  if (candidates.length === 0) return;
  const ambitious = candidates.filter((p) => p.traits.ambition >= 60);
  const pool = ambitious.length > 0 && rng.chance(0.7) ? ambitious : candidates;
  const player = rng.pick(pool);
  const buyers = state.league.teams.filter((t) => t.id !== state.clubId && t.tier !== 'SCRAPPER');
  if (buyers.length === 0) return;
  const buyer = rng.pick(buyers);
  const fee = Math.round((player.value * rng.range(0.8, 1.3)) / 10) * 10;
  pushOffer(state, player, buyer, fee, `${buyer.name} have lodged a cash offer of ${money(fee)} for ${player.name}.`);
}

function completeSale(state: SaveState, offer: IncomingOffer, player: Player, fee: number): string {
  const mine = clubOf(state, state.clubId);
  const buyer = clubOf(state, offer.fromClubId);
  state.offers = state.offers.filter((o) => o.playerId !== offer.playerId);
  mine.squad = mine.squad.filter((p) => p.id !== player.id);
  player.listed = false;
  player.transferable = false;
  delete state.counterOffers[player.id];
  buyer.squad.push(player);
  state.budget += fee;
  state.ledger.transferIn += fee;
  state.moodValue = clamp(state.moodValue + 6, 0, 100);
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
    .filter((p) => p.transferable && p.injuredWeeks === 0)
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
  vet.wage = Math.max(350, Math.round((calcWage(calcValue(vet.ovr, vet.age)) * 0.5) / 50) * 50);
  vet.attrs.pace = clamp(vet.attrs.pace - 6, 20, 99);
  vet.ovr = calcOvr(vet.pos, vet.attrs);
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
  bid: number;
}

/**
 * Relegation rivals circling the same targets. Derived deterministically from live squads on each
 * render (no save field), so a gazumped signing drops out of the list immediately.
 */
export function listRivalRumours(state: SaveState): RivalRumour[] {
  const rng = new RNG(mixSeed(state.seed, state.matchday, 811));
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
        // Same eligibility as the wanted list: every rumour target must be findable there.
        if (!isTargetEligible(state, p)) continue;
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
    const bid = Math.max(50, Math.round((pick.player.value * rng.range(0.8, 1.2)) / 10) * 10);
    out.push({
      player: pick.player,
      clubId: pick.club.id,
      clubName: pick.club.name,
      rivalId: rival.id,
      rivalName: rival.name,
      listed: pick.player.listed,
      bid,
    });
  }
  return out;
}


