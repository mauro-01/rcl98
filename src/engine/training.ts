import { RNG } from './rng';
import { formatDate } from './dates';
import { calcOvr, calcValue, calcWage, GK_ATTR_KEYS, OUTFIELD_ATTR_KEYS, POS_ORDER } from './generator';
import { money, teamById } from './league';
import type { AttrKey, Player, SaveState, TeamFocus, TrainingState } from './types';

export const ATTR_LABELS: Record<AttrKey, string> = {
  pace: 'Pace',
  shooting: 'Shooting',
  passing: 'Passing',
  defending: 'Defending',
  stamina: 'Stamina',
  penalties: 'Penalties',
  reflexes: 'Reflexes',
  handling: 'Handling',
  positioning: 'Positioning',
};

/** Training attributes available to a player: keepers get keeper drills, outfielders get outfield drills. */
export function trainingKeysFor(isGk: boolean): AttrKey[] {
  return isGk ? GK_ATTR_KEYS : OUTFIELD_ATTR_KEYS;
}

/** Maps an outfield drill to the goalkeeper equivalent (and back) so no keeper trains "shooting". */
export function attrForPlayer(p: Player, key: AttrKey): AttrKey {
  if (p.pos === 'GK') {
    if (OUTFIELD_ATTR_KEYS.includes(key)) {
      if (key === 'shooting') return 'reflexes';
      if (key === 'defending') return 'positioning';
      if (key === 'pace') return 'handling';
    }
    return key;
  }
  if (key === 'reflexes') return 'shooting';
  if (key === 'handling') return 'shooting';
  if (key === 'positioning') return 'defending';
  return key;
}

/**
 * Team training categories, in 2x5 grid order: outfield focus (Pace, Shooting, Passing,
 * Defending, Stamina), GK focus (Reflexes, Handling, Positioning), with Passing and Penalties
 * shared by both groups. `effect` is the concise per-category tag shown in the UI.
 */
export const TEAM_FOCUSES: { key: TeamFocus; label: string; desc: string; effect: string }[] = [
  { key: 'pace', label: 'Pace', desc: 'Outfield speed work.', effect: 'OUTFIELD +PACE' },
  { key: 'shooting', label: 'Shooting', desc: 'Repetition in front of goal.', effect: 'OUTFIELD +SHOOTING' },
  { key: 'passing', label: 'Passing', desc: 'Distribution drills for the whole squad.', effect: 'ALL +PASSING' },
  { key: 'defending', label: 'Defending', desc: 'Shape and tackling.', effect: 'OUTFIELD +DEFENDING' },
  { key: 'stamina', label: 'Stamina', desc: 'Legs for the run-in.', effect: 'OUTFIELD +STAMINA' },
  { key: 'penalties', label: 'Penalties', desc: 'Dead-ball nerve for the whole squad.', effect: 'ALL +PENALTIES' },
  { key: 'reflexes', label: 'Reflexes', desc: 'Keeper shot-stopping.', effect: 'GK +REFLEXES' },
  { key: 'handling', label: 'Handling', desc: 'Keeper grip and crosses.', effect: 'GK +HANDLING' },
  { key: 'positioning', label: 'Positioning', desc: 'Keeper angles and starting position.', effect: 'GK +POSITIONING' },
];

const GK_ONLY_ATTRS: ReadonlySet<AttrKey> = new Set<AttrKey>(['reflexes', 'handling', 'positioning']);
const OUTFIELD_ONLY_ATTRS: ReadonlySet<AttrKey> = new Set<AttrKey>(['pace', 'shooting', 'defending', 'stamina']);

/** True when a player trains this category: keepers take keeper drills, outfielders take outfield drills, everyone takes passing and penalties. */
export function trainsTeamFocus(p: Player, key: TeamFocus): boolean {
  if (GK_ONLY_ATTRS.has(key)) return p.pos === 'GK';
  if (OUTFIELD_ONLY_ATTRS.has(key)) return p.pos !== 'GK';
  return true;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function applyAttrGain(p: Player, attr: AttrKey, amount: number): void {
  // First training gain locks in the player's baseline OVR for the OVR delta tracker.
  if (p.ovrBaseline === undefined) p.ovrBaseline = p.ovr;
  p.attrs[attr] = clamp(p.attrs[attr] + amount, 20, 99);
  p.ovr = calcOvr(p.pos, p.attrs);
  p.value = calcValue(p.ovr, p.age);
  p.wage = calcWage(p.value);
}

/** Size of the fixed weekly team training point pool. */
export const TEAM_TRAINING_POINTS = 10;
/** Cost in £k of one extra team training point, paid from the team budget. */
export const EXTRA_TRAINING_POINT_COST = 50;
/**
 * Share of each rolled progress point paid as immediate proportional credit; the rest builds the
 * 100% milestone meter. Splitting the roll keeps the original long-run progression rate while every
 * allocated (and bought) point shows concrete weekly impact.
 */
export const TEAM_PROPORTIONAL_SHARE = 0.5;
/** Maximum number of persistent individual programmes (one player each). */
export const MAX_INDIVIDUAL_PROGRAMS = 3;

/**
 * Full-squad individual focus candidates: every squad member not already on another programme,
 * plus the currently selected player. Uncapped and deterministic (formation position order,
 * strongest OVR first, then name); the UI groups the result by squad placement.
 */
export function individualCandidatePool(
  squad: Player[],
  takenIds: ReadonlySet<string>,
  currentId: string | null = null,
): Player[] {
  return squad
    .filter((p) => !takenIds.has(p.id) || p.id === currentId)
    .sort(
      (a, b) =>
        POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr || a.name.localeCompare(b.name),
    );
}

/** Weekly team training point pool: base pool plus every point bought at the Training Camp. */
export function teamTrainingCap(state: SaveState): number {
  const extra = state.extraTrainingPointsBought;
  const bought = typeof extra === 'number' && Number.isFinite(extra) ? Math.max(0, Math.trunc(extra)) : 0;
  return TEAM_TRAINING_POINTS + bought;
}

/**
 * Buys extra permanent team training points for the rest of the run in one transaction: debits the
 * team budget once, logs the total under the extra-training-points ledger line, bumps the weekly
 * point pool and writes a single news line. Nothing is charged when the request is invalid or the
 * budget cannot cover the whole batch.
 */
export function buyExtraTrainingPoint(state: SaveState, points = 1): string {
  const count = Math.trunc(points);
  if (!Number.isFinite(count) || count < 1) {
    return 'Buy at least one extra training point.';
  }
  const cost = count * EXTRA_TRAINING_POINT_COST;
  if (state.budget < cost) {
    return `${count} extra training point${count === 1 ? '' : 's'} cost ${money(cost)} — you only have ${money(state.budget)}.`;
  }
  state.budget -= cost;
  state.ledger.trainingPoints += cost;
  const extra = state.extraTrainingPointsBought;
  const bought = typeof extra === 'number' && Number.isFinite(extra) ? Math.max(0, Math.trunc(extra)) : 0;
  state.extraTrainingPointsBought = bought + count;
  const text = `TRAINING CAMP: bought +${count} team training point${count === 1 ? '' : 's'} — ${money(cost)} from the team budget. Weekly pool now ${teamTrainingCap(state)} points.`;
  state.log.unshift({ date: formatDate(state.date), text });
  return text;
}

export function emptyTraining(): TrainingState {
  const individuals = Array.from({ length: MAX_INDIVIDUAL_PROGRAMS }, () => ({
    playerId: null,
    attrA: 'shooting' as AttrKey,
    attrB: 'passing' as AttrKey,
    progress: 0,
  }));
  const teamPoints = {} as Record<TeamFocus, number>;
  for (const focus of TEAM_FOCUSES) teamPoints[focus.key] = 0;
  return {
    teamPoints,
    teamProgress: {},
    teamCredit: {},
    teamRotation: {},
    individuals,
  };
}

export function pointsCommitted(tr: TrainingState): number {
  return TEAM_FOCUSES.reduce((sum, f) => sum + (tr.teamPoints[f.key] ?? 0), 0);
}

/** Moves one point into (delta +1) or out of (delta -1) a team focus category. */
export function allocateTeamPoints(state: SaveState, focus: TeamFocus, delta: number): void {
  const tr = state.training;
  if (!TEAM_FOCUSES.some((f) => f.key === focus)) return;
  const current = tr.teamPoints[focus] ?? 0;
  if (delta > 0) {
    if (pointsCommitted(tr) >= teamTrainingCap(state)) return;
    tr.teamPoints[focus] = current + 1;
  } else if (delta < 0) {
    if (current <= 0) return;
    tr.teamPoints[focus] = current - 1;
  }
}

/** Sets a category's allocation directly (slider commit), clamped to the free point pool. */
export function setTeamPoints(state: SaveState, focus: TeamFocus, points: number): void {
  const tr = state.training;
  if (!TEAM_FOCUSES.some((f) => f.key === focus)) return;
  const current = tr.teamPoints[focus] ?? 0;
  const others = pointsCommitted(tr) - current;
  const cap = teamTrainingCap(state);
  const max = Math.max(0, cap - others);
  tr.teamPoints[focus] = Math.min(Math.max(0, Math.trunc(points)), max);
}

/** Sets (or clears) the player on one individual programme. Duplicate players are cleared from other slots. */
export function setIndividualPlayer(state: SaveState, index: number, playerId: string | null): void {
  const prog = state.training.individuals[index];
  if (!prog) return;
  if (playerId) {
    state.training.individuals.forEach((other, i) => {
      if (i !== index && other.playerId === playerId) {
        other.playerId = null;
        other.progress = 0;
      }
    });
  }
  const club = teamById(state.league, state.clubId);
  const player = playerId ? club.squad.find((p) => p.id === playerId) ?? null : null;
  if (player) {
    const keys = trainingKeysFor(player.pos === 'GK');
    const aOk = keys.includes(prog.attrA);
    const bOk = keys.includes(prog.attrB);
    if (!aOk) prog.attrA = keys[0];
    if (!bOk) prog.attrB = keys[1];
    if (!aOk || !bOk) prog.progress = 0;
  }
  if (prog.playerId !== playerId) {
    prog.playerId = playerId;
    prog.progress = 0;
  }
}

/** Sets one of the two attributes on an individual programme (progress restarts for the new drill). */
export function setIndividualAttr(state: SaveState, index: number, which: 'a' | 'b', attr: AttrKey): void {
  const prog = state.training.individuals[index];
  if (!prog) return;
  const club = teamById(state.league, state.clubId);
  const player = prog.playerId ? club.squad.find((p) => p.id === prog.playerId) ?? null : null;
  const allowed = player ? trainingKeysFor(player.pos === 'GK') : OUTFIELD_ATTR_KEYS;
  if (!allowed.includes(attr)) return;
  if (which === 'a') {
    if (prog.attrA === attr) return;
    prog.attrA = attr;
  } else {
    if (prog.attrB === attr) return;
    prog.attrB = attr;
  }
  prog.progress = 0;
}

/** Applies this week's training. Progress bars fill up; at 100% permanent attribute points land. */
export function applyWeeklyTraining(state: SaveState, rng: RNG): string[] {
  const lines: string[] = [];
  const club = teamById(state.league, state.clubId);
  const tr = state.training;

  for (const focus of TEAM_FOCUSES) {
    const pts = Math.max(0, Math.trunc(tr.teamPoints[focus.key] ?? 0));
    if (pts <= 0) continue;
    // Every assigned point rolls 2-4 weekly progress (same roll as the original block system).
    let gain = 0;
    for (let i = 0; i < pts; i++) gain += rng.int(2, 4);
    const fit = club.squad.filter(
      (p) => p.injuredWeeks === 0 && p.fitness >= 30 && trainsTeamFocus(p, focus.key),
    );

    // Milestone meter: carries over week to week; every full 100 fires a squad-wide block proc.
    const next = (tr.teamProgress[focus.key] ?? 0) + gain * (1 - TEAM_PROPORTIONAL_SHARE);
    const blocks = Math.floor(next / 100);
    tr.teamProgress[focus.key] = next - blocks * 100;
    for (let b = 0; b < blocks; b++) {
      let improved = 0;
      for (const p of fit) {
        applyAttrGain(p, focus.key, 1);
        improved++;
      }
      if (improved > 0) {
        lines.push(
          `TRAINING: ${focus.label} block completed — ${improved} player${improved === 1 ? '' : 's'} improved.`,
        );
      }
    }

    // Proportional credit: the rest of the roll pays out smoothly as whole +1 points, rotating
    // through the fit squad, with the fractional remainder carried over so no point is dead weight.
    const credit = tr.teamCredit ?? {};
    tr.teamCredit = credit;
    const rotation = tr.teamRotation ?? {};
    tr.teamRotation = rotation;
    let banked = (credit[focus.key] ?? 0) + (fit.length * gain * TEAM_PROPORTIONAL_SHARE) / 100;
    const payouts = Math.floor(banked);
    banked -= payouts;
    credit[focus.key] = banked;
    if (payouts > 0 && fit.length > 0) {
      let cursor = Math.abs(Math.trunc(rotation[focus.key] ?? 0)) % fit.length;
      const touched = new Set<number>();
      for (let i = 0; i < payouts; i++) {
        applyAttrGain(fit[cursor], focus.key, 1);
        touched.add(cursor);
        cursor = (cursor + 1) % fit.length;
      }
      rotation[focus.key] = cursor;
      lines.push(
        `TRAINING: ${focus.label} sessions — ${touched.size} player${touched.size === 1 ? '' : 's'} gained +1 ${ATTR_LABELS[focus.key]}.`,
      );
    }
  }

  for (const prog of tr.individuals) {
    if (!prog.playerId) continue;
    const p = club.squad.find((x) => x.id === prog.playerId);
    if (!p) {
      prog.playerId = null;
      prog.progress = 0;
      continue;
    }
    const next = prog.progress + rng.int(16, 30);
    if (next >= 100) {
      prog.progress = next - 100;
      const gain = p.age <= 23 && rng.chance(0.35) ? 2 : 1;
      const attrA = attrForPlayer(p, prog.attrA);
      const attrB = attrForPlayer(p, prog.attrB);
      applyAttrGain(p, attrA, gain);
      applyAttrGain(p, attrB, gain);
      lines.push(
        `TRAINING: ${p.name} +${gain} ${ATTR_LABELS[attrA]} and +${gain} ${ATTR_LABELS[attrB]} in individual sessions.`,
      );
    } else {
      prog.progress = next;
      if (p.fitness < 55 && rng.chance(0.22)) {
        // Roughly 4% of training injuries are a serious 8-week layoff.
        p.injuredWeeks = Math.max(p.injuredWeeks, rng.chance(0.04) ? 8 : rng.int(1, 2));
        p.morale = clamp(p.morale - 8, 0, 100);
        lines.push(`INJURY: ${p.name} broke down in an extra session — out for ${p.injuredWeeks} week(s).`);
      }
    }
  }

  return lines;
}
