import { RNG } from './rng';
import { calcOvr, calcValue, calcWage, GK_ATTR_KEYS, OUTFIELD_ATTR_KEYS } from './generator';
import { teamById } from './league';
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

export const TEAM_FOCUSES: { key: TeamFocus; label: string; desc: string; attrs: AttrKey[] }[] = [
  { key: 'STAMINA', label: 'Stamina', desc: 'Legs for the run-in. +Stamina.', attrs: ['stamina'] },
  { key: 'SET_PIECES', label: 'Set Pieces', desc: 'Dead-ball drills. +Shooting, +Penalties.', attrs: ['shooting', 'penalties'] },
  { key: 'PRESSING', label: 'Pressing', desc: 'High-tempo work. +Stamina, +Defending.', attrs: ['stamina', 'defending'] },
  { key: 'FINISHING', label: 'Finishing', desc: 'Repetition in front of goal. +Shooting.', attrs: ['shooting'] },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function applyAttrGain(p: Player, attr: AttrKey, amount: number): void {
  p.attrs[attr] = clamp(p.attrs[attr] + amount, 20, 99);
  p.ovr = calcOvr(p.pos, p.attrs);
  p.value = calcValue(p.ovr, p.age);
  p.wage = calcWage(p.value);
}

/** Size of the fixed weekly team training point pool. */
export const TEAM_TRAINING_POINTS = 10;
/** Maximum number of persistent individual programmes. */
export const MAX_INDIVIDUAL_PROGRAMS = 3;

export function emptyTraining(): TrainingState {
  const individuals = Array.from({ length: MAX_INDIVIDUAL_PROGRAMS }, () => ({
    playerId: null,
    attrA: 'shooting' as AttrKey,
    attrB: 'passing' as AttrKey,
    progress: 0,
  }));
  return {
    teamPoints: { STAMINA: 0, SET_PIECES: 0, PRESSING: 0, FINISHING: 0 },
    teamProgress: {},
    individuals,
  };
}

export function pointsCommitted(tr: TrainingState): number {
  return TEAM_FOCUSES.reduce((sum, f) => sum + (tr.teamPoints[f.key] ?? 0), 0);
}

/** Moves one point into (delta +1) or out of (delta -1) a team focus category. */
export function allocateTeamPoints(state: SaveState, focus: TeamFocus, delta: number): void {
  const tr = state.training;
  const current = tr.teamPoints[focus] ?? 0;
  if (delta > 0) {
    if (pointsCommitted(tr) >= TEAM_TRAINING_POINTS) return;
    tr.teamPoints[focus] = current + 1;
  } else if (delta < 0) {
    if (current <= 0) return;
    tr.teamPoints[focus] = current - 1;
  }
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
    const pts = tr.teamPoints[focus.key] ?? 0;
    if (pts <= 0) continue;
    let gain = 0;
    for (let i = 0; i < pts; i++) gain += rng.int(2, 4);
    const next = (tr.teamProgress[focus.key] ?? 0) + gain;
    if (next < 100) {
      tr.teamProgress[focus.key] = next;
      continue;
    }
    tr.teamProgress[focus.key] = next - 100;
    let improved = 0;
    for (const p of club.squad) {
      if (p.injuredWeeks > 0 || p.fitness < 30) continue;
      applyAttrGain(p, attrForPlayer(p, focus.attrs[0]), 1);
      improved++;
      for (const extra of focus.attrs.slice(1)) {
        if (rng.chance(0.45)) applyAttrGain(p, attrForPlayer(p, extra), 1);
      }
    }
    lines.push(`TRAINING: ${focus.label} block completed — ${improved} players in the squad improved.`);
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
        p.injuredWeeks = Math.max(p.injuredWeeks, rng.int(1, 2));
        p.morale = clamp(p.morale - 8, 0, 100);
        lines.push(`INJURY: ${p.name} broke down in an extra session — out for ${p.injuredWeeks} week(s).`);
      }
    }
  }

  return lines;
}
