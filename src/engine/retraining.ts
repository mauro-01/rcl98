import { formatDate } from './dates';
import { calcOvr, calcValue, calcWage, POS_ORDER, rebalanceAttrsForPosition } from './generator';
import { money, teamById } from './league';
import type { Player, Pos, SaveState } from './types';

/** Flat retraining fee in £k: £200,000, paid from the club budget when retraining starts. */
export const RETRAIN_COST = 200;
/** Weeks a new position takes; previously learned positions convert instantly (0 weeks). */
export const RETRAIN_WEEKS = 2;

/**
 * Strict retraining adjacency map over the engine's real position union (CAM included).
 * Goalkeepers cannot be retrained; every other move is a neighbouring role only.
 */
export const ALLOWED_RETRAINS: Record<Pos, Pos[]> = {
  GK: [],
  CB: ['LB', 'RB', 'CM'],
  LB: ['CB', 'LM'],
  RB: ['CB', 'RM'],
  CM: ['CB', 'CAM'],
  CAM: ['CM', 'ST'],
  LM: ['LB', 'LW'],
  RM: ['RB', 'RW'],
  LW: ['LM', 'ST'],
  RW: ['RM', 'ST'],
  ST: ['LW', 'RW', 'CAM'],
};

export interface RetrainTarget {
  pos: Pos;
  /** 0 = instant rollback to a previously learned position. */
  durationWeeks: number;
  /** £k */
  cost: number;
}

/** Learned positions plus the player's current primary position, deduplicated. */
export function learnedPositionsOf(p: Player): Pos[] {
  const out: Pos[] = [p.pos];
  if (Array.isArray(p.learnedPositions)) {
    for (const pos of p.learnedPositions) {
      if (POS_ORDER.includes(pos) && !out.includes(pos)) out.push(pos);
    }
  }
  return out;
}

export function isLearnedPosition(p: Player, target: Pos): boolean {
  return learnedPositionsOf(p).includes(target);
}

/** Valid retraining targets for a player, each labelled with its cost and duration. */
export function retrainTargets(p: Player): RetrainTarget[] {
  return ALLOWED_RETRAINS[p.pos]
    .filter((pos) => pos !== p.pos)
    .map((pos) => ({ pos, durationWeeks: isLearnedPosition(p, pos) ? 0 : RETRAIN_WEEKS, cost: RETRAIN_COST }));
}

/**
 * Completes a conversion: records the outgoing primary position as learned (deduplicated),
 * overwrites the primary position, rebalances attributes toward the target role while keeping
 * the player's OVR, refreshes value/wage and clears the job. Returns the log line.
 */
function completeRetraining(p: Player, target: Pos): string {
  const from = p.pos;
  const before = p.ovr;
  const learned = learnedPositionsOf(p);
  if (!learned.includes(from)) learned.push(from);
  if (!learned.includes(target)) learned.push(target);
  p.learnedPositions = learned;
  p.pos = target;
  p.attrs = rebalanceAttrsForPosition(target, p.attrs, before);
  p.ovr = calcOvr(p.pos, p.attrs);
  p.value = calcValue(p.ovr, p.age);
  p.wage = calcWage(p.value);
  delete p.retraining;
  return `RETRAINING: ${p.name} completes his conversion ${from} -> ${target}. OVR ${p.ovr} (was ${before}).`;
}

/**
 * Starts retraining a squad player for a legal neighbouring position. Charges the flat
 * £200,000 fee (booked under the Training ledger line; FFP embargo never blocks internal
 * coaching). Previously learned positions complete instantly; new positions take 2 weeks.
 */
export function startRetraining(state: SaveState, playerId: string, target: Pos): string {
  const club = teamById(state.league, state.clubId);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p) return 'Player not found.';
  if (!ALLOWED_RETRAINS[p.pos].includes(target)) {
    return `${p.name} (${p.pos}) cannot be retrained to ${target}.`;
  }
  if (p.retraining) {
    return `${p.name} is already retraining as ${p.retraining.targetPosition} (${p.retraining.weeksRemaining} wk left).`;
  }
  if (state.budget < RETRAIN_COST) {
    return `Position retraining costs ${money(RETRAIN_COST)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= RETRAIN_COST;
  state.ledger.training += RETRAIN_COST;
  if (isLearnedPosition(p, target)) {
    const text = `${completeRetraining(p, target)} Fee ${money(RETRAIN_COST)}.`;
    state.log.unshift({ date: formatDate(state.date), text });
    return text;
  }
  p.retraining = { targetPosition: target, weeksRemaining: RETRAIN_WEEKS };
  const text = `RETRAINING: ${p.name} starts converting ${p.pos} -> ${target} (${RETRAIN_WEEKS} weeks) for ${money(RETRAIN_COST)}.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

/**
 * Weekly retraining tick (called once per matchday). Decrements every active job and completes
 * it when the remaining weeks reach 0. Returns the completion log lines.
 */
export function advanceRetraining(state: SaveState): string[] {
  const lines: string[] = [];
  for (const team of state.league.teams) {
    for (const p of team.squad) {
      const job = p.retraining;
      if (!job) continue;
      if (!POS_ORDER.includes(job.targetPosition) || !ALLOWED_RETRAINS[p.pos].includes(job.targetPosition)) {
        delete p.retraining;
        continue;
      }
      const weeks = typeof job.weeksRemaining === 'number' && Number.isFinite(job.weeksRemaining) ? job.weeksRemaining : 0;
      job.weeksRemaining = Math.max(0, Math.trunc(weeks) - 1);
      if (job.weeksRemaining === 0) lines.push(completeRetraining(p, job.targetPosition));
    }
  }
  return lines;
}
