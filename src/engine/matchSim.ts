import { RNG, mixSeed } from './rng';
import { arrowFor, lineOf } from './generator';
import type { FansMood, Formation, FormArrow, LiveMatch, LiveSide, MatchEventKind, MatchSide, Mentality, Player, Pos, PosLine, PostMatchInjury, Team } from './types';

export const FORMATIONS: Formation[] = ['4-4-2', '4-3-3', '4-3-1-2', '4-5-1', '5-3-2'];
export const MENTALITIES: Mentality[] = ['DEFEND', 'BALANCED', 'ATTACK'];

/** Severity band for a layoff length, shared by every MEDICAL REPORT source. */
export function injurySeverity(weeks: number): PostMatchInjury['severity'] {
  return weeks >= 6 ? 'SEVERE' : weeks >= 3 ? 'MODERATE' : 'MINOR';
}

/** Consolidated MEDICAL REPORT row for a player who is out injured. */
export function medicalReportEntry(p: Player, weeks: number = p.injuredWeeks): PostMatchInjury {
  return { id: p.id, name: p.name, pos: p.pos, ovr: p.ovr, weeks, severity: injurySeverity(weeks) };
}

/** A formation slot: the role it asks for and where it sits on the tactics pitch (0-100, own goal at the bottom). */
export interface Slot {
  pos: Pos;
  x: number;
  y: number;
}

export const FORMATION_LAYOUT: Record<Formation, Slot[]> = {
  '4-4-2': [
    { pos: 'GK', x: 50, y: 92 },
    { pos: 'LB', x: 15, y: 74 },
    { pos: 'CB', x: 38, y: 78 },
    { pos: 'CB', x: 62, y: 78 },
    { pos: 'RB', x: 85, y: 74 },
    { pos: 'LM', x: 15, y: 50 },
    { pos: 'CM', x: 38, y: 56 },
    { pos: 'CM', x: 62, y: 56 },
    { pos: 'RM', x: 85, y: 50 },
    { pos: 'ST', x: 38, y: 22 },
    { pos: 'ST', x: 62, y: 22 },
  ],
  '4-3-3': [
    { pos: 'GK', x: 50, y: 92 },
    { pos: 'LB', x: 15, y: 74 },
    { pos: 'CB', x: 38, y: 78 },
    { pos: 'CB', x: 62, y: 78 },
    { pos: 'RB', x: 85, y: 74 },
    { pos: 'CM', x: 28, y: 56 },
    { pos: 'CM', x: 50, y: 60 },
    { pos: 'CM', x: 72, y: 56 },
    { pos: 'LW', x: 15, y: 24 },
    { pos: 'ST', x: 50, y: 18 },
    { pos: 'RW', x: 85, y: 24 },
  ],
  '4-3-1-2': [
    { pos: 'GK', x: 50, y: 92 },
    { pos: 'LB', x: 15, y: 74 },
    { pos: 'CB', x: 38, y: 78 },
    { pos: 'CB', x: 62, y: 78 },
    { pos: 'RB', x: 85, y: 74 },
    { pos: 'CM', x: 28, y: 56 },
    { pos: 'CM', x: 50, y: 60 },
    { pos: 'CM', x: 72, y: 56 },
    { pos: 'CAM', x: 50, y: 38 },
    { pos: 'ST', x: 38, y: 18 },
    { pos: 'ST', x: 62, y: 18 },
  ],
  '4-5-1': [
    { pos: 'GK', x: 50, y: 92 },
    { pos: 'LB', x: 15, y: 74 },
    { pos: 'CB', x: 38, y: 78 },
    { pos: 'CB', x: 62, y: 78 },
    { pos: 'RB', x: 85, y: 74 },
    { pos: 'LM', x: 11, y: 52 },
    { pos: 'CM', x: 32, y: 58 },
    { pos: 'CM', x: 50, y: 62 },
    { pos: 'CM', x: 68, y: 58 },
    { pos: 'RM', x: 89, y: 52 },
    { pos: 'ST', x: 50, y: 20 },
  ],
  '5-3-2': [
    { pos: 'GK', x: 50, y: 92 },
    { pos: 'LB', x: 10, y: 70 },
    { pos: 'CB', x: 30, y: 78 },
    { pos: 'CB', x: 50, y: 80 },
    { pos: 'CB', x: 70, y: 78 },
    { pos: 'RB', x: 90, y: 70 },
    { pos: 'CM', x: 28, y: 54 },
    { pos: 'CM', x: 50, y: 58 },
    { pos: 'CM', x: 72, y: 54 },
    { pos: 'ST', x: 38, y: 22 },
    { pos: 'ST', x: 62, y: 22 },
  ],
};

export function formationSlots(formation: Formation): Slot[] {
  return FORMATION_LAYOUT[formation];
}

export const FORMATION_BLURB: Record<Formation, string> = {
  '4-4-2': 'Balanced. Two up top, nothing fancy.',
  '4-3-3': 'Attacking wide. Counters weak full-backs.',
  '4-3-1-2': 'Classic #10. Three in midfield, a creator behind two strikers.',
  '4-5-1': 'Crowds midfield. Strong defensively.',
  '5-3-2': 'Compact block. Ideal for nicking a draw away.',
};

export const MENTALITY_BLURB: Record<Mentality, string> = {
  DEFEND: 'Low risk, lower attack.',
  BALANCED: 'Neither here nor there.',
  ATTACK: 'High risk, higher attack.',
};

// ------------------------------------------------------------ position fit

export type SlotFit = 'NATURAL' | 'ADJACENT' | 'WRONG';

/** Out-of-position roles that only cost a little (player's natural role -> roles they can cover). */
const ADJACENT: Record<Pos, Pos[]> = {
  GK: [],
  LB: ['CB', 'LM'],
  CB: ['LB', 'RB'],
  RB: ['CB', 'RM'],
  LM: ['LW', 'CM', 'LB'],
  CM: ['LM', 'RM', 'CAM'],
  CAM: ['CM', 'ST'],
  RM: ['RW', 'CM', 'RB'],
  LW: ['LM', 'ST'],
  ST: ['LW', 'RW', 'CAM'],
  RW: ['RM', 'ST'],
};

/** OVR penalties. Adjacent role -5, wrong line -16, and anyone in/out of goal -28. */
export const FIT_PENALTY: Record<SlotFit, number> = { NATURAL: 0, ADJACENT: -5, WRONG: -16 };
export const GK_PENALTY = -28;

export function posFit(playerPos: Pos, slotPos: Pos): SlotFit {
  if (playerPos === slotPos) return 'NATURAL';
  if (ADJACENT[playerPos].includes(slotPos)) return 'ADJACENT';
  return 'WRONG';
}

export function fitPenalty(playerPos: Pos, slotPos: Pos): number {
  const fit = posFit(playerPos, slotPos);
  if (fit === 'NATURAL') return 0;
  if (playerPos === 'GK' || slotPos === 'GK') return GK_PENALTY;
  return FIT_PENALTY[fit];
}

const ARROW_MOD: Record<FormArrow, number> = { '↑': 4, '↗': 2, '→': 0, '↘': -2, '↓': -4 };

const MENTALITY_MOD: Record<Mentality, { atk: number; def: number }> = {
  DEFEND: { atk: 0.86, def: 1.1 },
  BALANCED: { atk: 1, def: 1 },
  ATTACK: { atk: 1.12, def: 0.88 },
};

const BASE_STYLE: Record<Formation, { atk: number; mid: number; def: number }> = {
  '4-4-2': { atk: 0, mid: 0, def: 0 },
  '4-3-3': { atk: 0.07, mid: -0.02, def: -0.05 },
  '4-3-1-2': { atk: 0.05, mid: 0.02, def: -0.04 },
  '4-5-1': { atk: -0.06, mid: 0.08, def: 0.03 },
  '5-3-2': { atk: -0.03, mid: -0.04, def: 0.08 },
};

const COUNTER: Record<string, Partial<{ atk: number; mid: number; def: number }>> = {
  '4-3-3>4-4-2': { atk: 0.04 },
  '4-4-2>4-3-3': { def: 0.05 },
  '4-5-1>4-4-2': { mid: 0.06 },
  '4-4-2>4-5-1': { atk: 0.04 },
  '5-3-2>4-3-3': { def: 0.04 },
  '4-3-3>5-3-2': { atk: 0.05 },
  '5-3-2>4-4-2': { mid: 0.03 },
  '4-4-2>5-3-2': { atk: 0.03 },
  '4-3-3>4-5-1': { atk: -0.05 },
  '4-5-1>4-3-3': { mid: 0.05 },
  '5-3-2>4-5-1': { def: 0.03 },
  '4-5-1>5-3-2': { mid: 0.04 },
  '4-3-1-2>4-4-2': { mid: 0.04 },
  '4-4-2>4-3-1-2': { def: 0.03 },
  '4-3-1-2>4-5-1': { atk: 0.03 },
  '4-5-1>4-3-1-2': { mid: 0.04 },
  '4-3-1-2>5-3-2': { atk: 0.04 },
  '5-3-2>4-3-1-2': { def: 0.03 },
  '4-3-1-2>4-3-3': { mid: 0.03 },
  '4-3-3>4-3-1-2': { def: 0.02 },
};

export function formationMods(my: Formation, opp: Formation): { atk: number; mid: number; def: number } {
  const b = BASE_STYLE[my];
  const c = COUNTER[`${my}>${opp}`] ?? {};
  return { atk: b.atk + (c.atk ?? 0), mid: b.mid + (c.mid ?? 0), def: b.def + (c.def ?? 0) };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Bounded morale modifier on effective match OVR: low morale costs a little composure,
 * high morale gives a modest lift. Never overrides OVR, form or fitness.
 */
export function moraleMod(morale: number): number {
  if (morale < 45) return -Math.min(2.5, ((45 - morale) / 45) * 2.5);
  if (morale > 70) return Math.min(1.5, ((morale - 70) / 30) * 1.5);
  return 0;
}

/**
 * Effective OVR for a match: base + form arrow - out-of-position - fatigue - fans-mood nerves + morale.
 * Engine-only: `player.ovr` stays the immutable base skill; this is never rendered in the UI.
 */
export function effOvr(p: Player, pressure: number, slotPos?: Pos): number {
  let v = p.ovr + ARROW_MOD[p.formArrow];
  if (slotPos) v += fitPenalty(p.pos, slotPos);
  if (p.fitness < 65) v -= (65 - p.fitness) * 0.35;
  if (pressure > 0) v -= pressure * ((100 - p.traits.nerves) / 100);
  v += moraleMod(p.morale);
  return v;
}

/**
 * Context rating for a slot: true base `player.ovr` + form arrow - out-of-position penalty.
 * This is the single adjusted rating the UI shares: pitch chips, the bracketed value in the OVR
 * column and the XI summary. `player.ovr` itself is never touched by form,
 * fitness or mood — OVR is base skill, `(slotOvr)` is the position/form-adjusted context rating.
 */
export function slotOvr(p: Player, slotPos: Pos): number {
  return Math.round(p.ovr + ARROW_MOD[p.formArrow] + fitPenalty(p.pos, slotPos));
}

function fitScore(p: Player): number {
  return p.ovr + (p.fitness >= 70 ? 1.5 : 0) + (p.morale >= 65 ? 0.5 : 0);
}

/**
 * Selection score for one slot: slot OVR plus a small fitness/morale nudge.
 * Auto-pick only — never displayed, so it cannot disagree with a shown rating.
 */
function slotScore(p: Player, slotPos: Pos): number {
  return slotOvr(p, slotPos) + (p.fitness >= 70 ? 1.5 : 0) + (p.morale >= 65 ? 0.5 : 0);
}

function available(p: Player): boolean {
  return p.injuredWeeks === 0 && p.suspendedMatches === 0 && !p.suspendedUntilSeasonEnd;
}

/** Maximum size of the matchday substitutes' bench. Everyone else in the squad is a reserve. */
export const BENCH_SIZE = 9;

/**
 * Keeps the stored bench legal: club squad members only, never a picked starter, no duplicates,
 * at most BENCH_SIZE ids. Returns a fresh array (never mutates the input).
 */
export function sanitiseBench(
  squad: Player[],
  startingXI: (string | null)[],
  bench: readonly unknown[] | null | undefined,
): string[] {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const xi = new Set(startingXI.filter((id): id is string => typeof id === 'string' && id.length > 0));
  const out: string[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(bench)) return out;
  for (const id of bench) {
    if (typeof id !== 'string' || id.length === 0) continue;
    if (!byId.has(id) || xi.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= BENCH_SIZE) break;
  }
  return out;
}

/**
 * Legal bench plus automatic top-up: after a sale, release or load-time sanitise, eligible
 * (available) non-XI squad members from the reserves fill any open bench seats up to BENCH_SIZE.
 * Respects squad size and never overlaps the starting XI. Returns a fresh array.
 */
export function refillBench(
  squad: Player[],
  startingXI: (string | null)[],
  bench: readonly unknown[] | null | undefined,
): string[] {
  const out = sanitiseBench(squad, startingXI, bench);
  if (out.length >= BENCH_SIZE) return out;
  const xi = new Set(startingXI.filter((id): id is string => typeof id === 'string' && id.length > 0));
  const taken = new Set(out);
  const reserves = squad
    .filter((p) => !xi.has(p.id) && !taken.has(p.id) && available(p))
    .sort((a, b) => fitScore(b) - fitScore(a) || b.ovr - a.ovr || a.name.localeCompare(b.name));
  for (const p of reserves) {
    if (out.length >= BENCH_SIZE) break;
    out.push(p.id);
  }
  return out;
}

/**
 * Places `inId` into the bench seat held by `outId` — used when a substitute swaps into the XI
 * (the displaced starter takes his seat) or a reserve swaps with a bench player. Returns a fresh
 * array; callers re-run `sanitiseBench()` only after the displaced player is seated so the 9-man
 * bench never loses a slot and nobody is silently dumped into the reserves.
 */
export function replaceBenchSeat(bench: readonly string[], outId: string, inId: string): string[] {
  return bench.map((id) => (id === outId ? inId : id));
}

export interface ResolvedXI {
  /** The players who will start, in slot order (empty slots dropped). */
  xi: Player[];
  /** Per-slot occupant, in formation-layout order. */
  assigned: (Player | null)[];
  /** Player id -> the slot role they were picked for. */
  roles: Record<string, Pos>;
  bench: Player[];
  /** Plain-English notes about injured/suspended/missing picks and slots the assistant filled. */
  warnings: string[];
  /** Academy call-ups made for season-banned players (`slotIndex` is -1 for squad-level calls). */
  promotions: { player: Player; slot: Pos; slotIndex: number; bannedName: string }[];
}

/**
 * Honours the manager's picks and auto-fills only empty slots. In `strict` mode (the manager's own
 * XI) an unavailable pick stays in his slot and is reported — nothing is auto-swapped or auto-picked.
 * When `benchIds` is supplied the substitutes' bench is exactly those available players (max 9) and
 * reserves never come on; auto-fill also prefers bench members over reserves.
 */
export function resolveXI(
  team: Team,
  startingXI: (string | null)[],
  formation: Formation,
  strict = false,
  benchIds?: readonly string[] | null,
): ResolvedXI {
  const slots = FORMATION_LAYOUT[formation];
  const ids = slots.map((_, i) => startingXI[i] ?? null);
  const wants = ids.map((id) => (id ? team.squad.find((p) => p.id === id) ?? null : null));
  const benchOrder = benchIds ? sanitiseBench(team.squad, ids, benchIds) : null;
  const benchRank = benchOrder ? new Map(benchOrder.map((id, i) => [id, i])) : null;
  // Draft bench members ahead of reserves whenever an empty slot is filled automatically.
  const draftScore = (p: Player, slotPos: Pos): number => slotScore(p, slotPos) + (benchRank && benchRank.has(p.id) ? 1000 : 0);
  const assigned: (Player | null)[] = slots.map(() => null);
  const roles: Record<string, Pos> = {};
  const used = new Set<string>();
  const warnings: string[] = [];
  const promotions: ResolvedXI['promotions'] = [];
  // Season-long bans no longer auto-add academy prospects: the club gets emergency fee-free
  // academy signings instead (see concludeMatchday). Only automatic/emergency suspension call-ups
  // already in the squad raise the ACADEMY CALL-UP note — manual academy promotions never do.
  const bannedByPos = new Map<Pos, Player[]>();
  for (const p of team.squad) {
    if (!p.suspendedUntilSeasonEnd) continue;
    const list = bannedByPos.get(p.pos);
    if (list) list.push(p);
    else bannedByPos.set(p.pos, [p]);
  }
  const matchedBans = new Set<string>();
  for (const kid of team.squad.filter((p) => p.fromAcademy && p.emergencyCallUp === true && !p.suspendedUntilSeasonEnd)) {
    const banned = (bannedByPos.get(kid.pos) ?? []).find((b) => !matchedBans.has(b.id)) ?? null;
    if (banned) matchedBans.add(banned.id);
    const bannedName = banned ? banned.name : '';
    promotions.push({ player: kid, slot: kid.pos, slotIndex: -1, bannedName });
    warnings.push(
      `${kid.name} was promoted from the youth academy (${kid.age}yo, ${kid.pos})${
        bannedName ? ` after ${bannedName}'s season ban` : ''
      }.`,
    );
  }
  // Pass 1: honour every legal pick so auto-fills never steal a chosen player.
  for (let i = 0; i < slots.length; i++) {
    const p = wants[i];
    if (!p || used.has(p.id)) continue;
    if (!available(p)) {
      // Strict (manager's XI): keep the unavailable pick in his slot so nothing auto-swaps.
      if (!strict) continue;
      assigned[i] = p;
      roles[p.id] = slots[i].pos;
      used.add(p.id);
      warnings.push(
        p.suspendedUntilSeasonEnd
          ? `${slots[i].pos}: ${p.name} is BANNED FOR THE SEASON — replace him in the XI.`
          : p.suspendedMatches > 0
            ? `${slots[i].pos}: ${p.name} is SUSPENDED — replace him in the XI.`
            : `${slots[i].pos}: ${p.name} is INJURED (${p.injuredWeeks}w) — replace him in the XI.`,
      );
      continue;
    }
    assigned[i] = p;
    roles[p.id] = slots[i].pos;
    used.add(p.id);
  }
  // Pass 2: fill the gaps from the rest of the squad and report why.
  for (let i = 0; i < slots.length; i++) {
    if (assigned[i]) continue;
    const slot = slots[i];
    const want = wants[i];
    if (want && want.suspendedUntilSeasonEnd && !strict) {
      // Season ban: fill the slot with like-for-like cover — natural role first, then adjacent.
      const pool = team.squad.filter((p) => !used.has(p.id) && available(p));
      const byScore = (list: Player[]): Player[] => list.sort((a, b) => draftScore(b, slot.pos) - draftScore(a, slot.pos));
      const natural = byScore(pool.filter((p) => p.pos === slot.pos));
      const adjacent = byScore(pool.filter((p) => posFit(p.pos, slot.pos) === 'ADJACENT'));
      const pick: Player | null = natural[0] ?? adjacent[0] ?? null;
      if (!pick) {
        warnings.push(`${slot.pos}: ${want.name} is BANNED FOR THE SEASON — NOBODY available.`);
        continue;
      }
      assigned[i] = pick;
      roles[pick.id] = slot.pos;
      used.add(pick.id);
      warnings.push(
        pick.emergencyCallUp === true
          ? `${slot.pos}: ${want.name} is BANNED FOR THE SEASON — youth academy call-up ${pick.name} (${pick.age}yo) is in the squad.`
          : `${slot.pos}: ${want.name} is BANNED FOR THE SEASON — ${pick.name} drafted in from the bench.`,
      );
      continue;
    }
    const pick =
      team.squad
        .filter((p) => !used.has(p.id) && available(p))
        .sort((a, b) => draftScore(b, slot.pos) - draftScore(a, slot.pos))[0] ?? null;
    if (pick) {
      assigned[i] = pick;
      roles[pick.id] = slot.pos;
      used.add(pick.id);
    }
    const who = pick ? `${pick.name} drafted in` : 'NOBODY available';
    if (ids[i] && !want) warnings.push(`${slot.pos}: picked player has left the club — ${who}.`);
    else if (want && used.has(want.id) && available(want)) warnings.push(`${slot.pos}: ${want.name} is already picked in another slot.`);
    else if (want && want.injuredWeeks > 0) warnings.push(`${slot.pos}: ${want.name} is INJURED (${want.injuredWeeks}w) — ${who}.`);
    else if (want && want.suspendedMatches > 0) warnings.push(`${slot.pos}: ${want.name} is SUSPENDED — ${who}.`);
    else warnings.push(`${slot.pos} slot empty — ${who}.`);
  }
  // Pass 3: emergency fallback — never soft-lock a matchday with an unfilled XI.
  for (let i = 0; i < slots.length; i++) {
    if (assigned[i]) continue;
    const slot = slots[i];
    const pick =
      team.squad
        .filter((p) => !used.has(p.id))
        .sort((a, b) => draftScore(b, slot.pos) - draftScore(a, slot.pos))[0] ?? null;
    if (!pick) break;
    assigned[i] = pick;
    roles[pick.id] = slot.pos;
    used.add(pick.id);
    warnings.push(`${slot.pos}: EMERGENCY — ${pick.name} is ineligible but must play.`);
  }
  const xi = assigned.filter((p): p is Player => p !== null);
  const bench = benchOrder
    ? benchOrder
        .map((id) => team.squad.find((p) => p.id === id) ?? null)
        .filter((p): p is Player => p !== null && available(p) && !used.has(p.id))
        .slice(0, BENCH_SIZE)
    : team.squad
        .filter((p) => !used.has(p.id) && available(p))
        .sort((a, b) => fitScore(b) - fitScore(a))
        .slice(0, BENCH_SIZE);
  return { xi, assigned, roles, bench, warnings, promotions };
}

export type InjuryRisk = 'LOW' | 'MODERATE' | 'HIGH';

export interface XISummary {
  gk: number;
  def: number;
  mid: number;
  att: number;
  /** Average slot-adjusted OVR across the 11 starters. */
  overall: number;
  /** Average fitness percentage across the 11 starters. */
  fitness: number;
  injuryRisk: InjuryRisk;
  /** Lowest-rated outfield line, or null when the XI has no outfielders. */
  weakestLine: 'DEF' | 'MID' | 'ATT' | null;
}

/**
 * Live Starting XI strength: line ratings use slot-adjusted OVR (form arrow + out-of-position
 * penalty), so the summary matches the pitch chips. Empty lines read 0, never NaN.
 */
export function xiSummary(team: Team, startingXI: (string | null)[], formation: Formation): XISummary {
  const slots = FORMATION_LAYOUT[formation];
  const resolved = resolveXI(team, startingXI, formation, true);
  const lines: Record<PosLine, number[]> = { GK: [], DEF: [], MID: [], ATT: [] };
  const starters: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    const p = resolved.assigned[i];
    if (!p) continue;
    const ovr = slotOvr(p, slots[i].pos);
    lines[lineOf(slots[i].pos)].push(ovr);
    starters.push(ovr);
  }
  const avg = (vals: number[]): number =>
    vals.length === 0 ? 0 : Math.round(vals.reduce((sum, v) => sum + v, 0) / vals.length);
  const def = avg(lines.DEF);
  const mid = avg(lines.MID);
  const att = avg(lines.ATT);
  const outfield: { key: 'DEF' | 'MID' | 'ATT'; val: number }[] = [
    { key: 'DEF', val: def },
    { key: 'MID', val: mid },
    { key: 'ATT', val: att },
  ];
  const weakest = outfield.slice().sort((a, b) => a.val - b.val)[0];
  const weakestLine = outfield.every((l) => l.val === 0) ? null : weakest.key;

  const xi = resolved.xi;
  const fitness = xi.length === 0 ? 0 : Math.round(xi.reduce((sum, p) => sum + p.fitness, 0) / xi.length);
  // Same fatigue cut-offs the assistant manager and effOvr use (<62 tired, <65 OVR penalty).
  const tired = xi.filter((p) => p.fitness < 62).length;
  const unavailable = xi.filter((p) => p.injuredWeeks > 0).length;
  const injuryRisk: InjuryRisk =
    unavailable > 0 || xi.length === 0 || fitness < 70 || tired >= 3
      ? 'HIGH'
      : fitness < 85 || tired > 0
        ? 'MODERATE'
        : 'LOW';

  return {
    gk: avg(lines.GK),
    def,
    mid,
    att,
    overall: avg(starters),
    fitness,
    injuryRisk,
    weakestLine,
  };
}

/** Picks the best available XI for the club's formation, plus a 9-man bench. */
export function pickEleven(team: Team): ResolvedXI {
  const formation = team.formation;
  return resolveXI(team, FORMATION_LAYOUT[formation].map(() => null), formation);
}

/** Best-fit XI for a formation, as a startingXI array. */
export function autoStartingXI(team: Team, formation: Formation): (string | null)[] {
  const picked = resolveXI(team, FORMATION_LAYOUT[formation].map(() => null), formation);
  return picked.assigned.map((p) => (p ? p.id : null));
}

/** Keeps as many picks as possible when the manager switches formation. */
export function remapStartingXI(team: Team, startingXI: (string | null)[], from: Formation, to: Formation): (string | null)[] {
  const prev = FORMATION_LAYOUT[from];
  const next = FORMATION_LAYOUT[to];
  const out: (string | null)[] = next.map(() => null);
  const kept = new Set<string>();
  for (let i = 0; i < prev.length; i++) {
    const id = startingXI[i] ?? null;
    if (!id || kept.has(id)) continue;
    const p = team.squad.find((x) => x.id === id);
    if (!p) continue;
    let idx = next.findIndex((s, j) => out[j] === null && s.pos === p.pos);
    if (idx < 0) idx = next.findIndex((s, j) => out[j] === null && posFit(p.pos, s.pos) === 'ADJACENT');
    if (idx < 0) continue;
    out[idx] = id;
    kept.add(id);
  }
  const resolved = resolveXI(team, out, to, true);
  return resolved.assigned.map((p) => (p ? p.id : null));
}

export interface Strength {
  atk: number;
  mid: number;
  def: number;
}

export function sideStrength(side: LiveSide, oppFormation: Formation): Strength {
  const roleOf = (p: Player): Pos => side.roles[p.id] ?? p.pos;
  const ovrOf = (p: Player): number => effOvr(p, side.pressure, roleOf(p));
  const avg = (list: Player[]): number => (list.length === 0 ? 55 : list.reduce((s, p) => s + ovrOf(p), 0) / list.length);
  const gk = side.onPitch.find((p) => lineOf(roleOf(p)) === 'GK');
  const defs = side.onPitch.filter((p) => lineOf(roleOf(p)) === 'DEF');
  const mids = side.onPitch.filter((p) => lineOf(roleOf(p)) === 'MID');
  const atts = side.onPitch.filter((p) => lineOf(roleOf(p)) === 'ATT');
  const fallback = gk ? [gk] : side.onPitch;
  const defLine = defs.length > 0 ? defs : mids.length > 0 ? mids : atts.length > 0 ? atts : fallback;
  const midLine = mids.length > 0 ? mids : defs.length > 0 ? defs : atts.length > 0 ? atts : fallback;
  const attLine = atts.length > 0 ? atts : mids.length > 0 ? mids : defs.length > 0 ? defs : fallback;
  // Classic #10: the CAM counts in midfield control (MID line) and carries extra weight in attack.
  const cams = side.onPitch.filter((p) => roleOf(p) === 'CAM');
  const camLine = cams.length > 0 ? cams : midLine;
  const gkOvr = gk ? ovrOf(gk) : 55;
  const style = formationMods(side.formation, oppFormation);
  const ment = MENTALITY_MOD[side.mentality];
  return {
    def: (avg(defLine) * 0.78 + avg(midLine) * 0.17 + gkOvr * 0.05) * (1 + style.def) * ment.def,
    mid: avg(midLine) * (1 + style.mid),
    atk: (avg(attLine) * 0.7 + avg(midLine) * 0.22 + avg(camLine) * 0.08) * (1 + style.atk) * ment.atk,
  };
}

/** Baseline expected goals per team in an even match. Tuned for ~2.7 goals a game. */
const BASE_GOALS = 0.7;
const ATTACK_RATE = 0.13;
/** Probability a shot becomes a goal, independent of team strength (that is the shot rate's job). */
const CONVERSION = BASE_GOALS / (90 * ATTACK_RATE);

function expectedGoals(att: Strength, def: Strength, homeBoost: number): number {
  const edge = att.atk * 0.62 + att.mid * 0.38 - (def.def * 0.62 + def.mid * 0.38);
  return clamp(BASE_GOALS * Math.exp(edge / 18) * homeBoost, 0.12, 4.5);
}

/** Three realistic second-half substitution windows: one sub per window. */
const SUB_WINDOWS: readonly [number, number][] = [
  [55, 63],
  [65, 74],
  [75, 84],
];
/** Minimum gap between a side's substitution minutes. */
const SUB_GAP = 5;

/** Seeded staggered substitution minutes for one side, strictly increasing and >= SUB_GAP apart. */
export function rollSubPlan(rng: RNG): number[] {
  const plan: number[] = [];
  let prev = 0;
  for (const [lo, hi] of SUB_WINDOWS) {
    const from = Math.max(lo, prev + SUB_GAP);
    const m = rng.int(from, hi);
    plan.push(m);
    prev = m;
  }
  return plan;
}

export interface LiveMatchOpts {
  playerClubId: string | null;
  fansMood: number;
  preMood: FansMood;
  autoManage: boolean;
  venue: string;
  /** The manager's own XI for their club. Other clubs are picked automatically. */
  playerPick?: ResolvedXI;
}

/** Builds a live match. `seed` gives the match its own deterministic RNG stream. */
export function createLiveMatch(home: Team, away: Team, opts: LiveMatchOpts, seed: number): LiveMatch {
  const pickFor = (team: Team): ResolvedXI => (opts.playerPick && opts.playerClubId === team.id ? opts.playerPick : pickEleven(team));
  const homePick = pickFor(home);
  const awayPick = pickFor(away);
  const pressureFor = (teamId: string): number => (opts.playerClubId === teamId ? Math.max(0, (45 - opts.fansMood) / 4) : 0);
  const mkSide = (team: Team, picked: ResolvedXI, planSeed: number): LiveSide => ({
    teamId: team.id,
    short: team.short,
    formation: team.formation,
    mentality: team.mentality,
    onPitch: picked.xi,
    roles: { ...picked.roles },
    bench: picked.bench,
    subsUsed: 0,
    score: 0,
    isPlayer: opts.playerClubId === team.id,
    pressure: pressureFor(team.id),
    played: picked.xi.slice(),
    minutes: Object.fromEntries(picked.xi.map((p) => [p.id, 0])),
    subbedOff: [],
    onAsSub: [],
    subPlan: rollSubPlan(new RNG(planSeed)),
    subPlanIndex: 0,
  });
  for (const p of homePick.xi) p.lastRating = 6.0;
  for (const p of awayPick.xi) p.lastRating = 6.0;
  return {
    home: mkSide(home, homePick, mixSeed(seed, 64, 1)),
    away: mkSide(away, awayPick, mixSeed(seed, 64, 2)),
    minute: 0,
    events: [],
    finished: false,
    rng: new RNG(seed),
    possession: 'home',
    ballX: 50,
    ballY: 32,
    momentum: 0,
    preMood: opts.preMood,
    autoManage: opts.autoManage,
    venue: opts.venue,
    newInjuries: [],
  };
}

const GOAL_PHRASES = [
  'lashes it into the roof of the net',
  'side-foots it past the keeper',
  'rises highest and heads it home',
  'curls one into the far corner',
  'smashes it in off the post',
  'taps in from six yards',
  'buries it from the edge of the box',
];
const SAVE_RANGE = ['25 yards', 'the edge of the box', 'a tight angle', 'close range', 'a free kick'];
const CARD_REASONS = ['for a late challenge', 'for dissent', 'for a cynical trip', 'for persistent fouling', 'for handball'];
const RED_REASONS = ['goes over the top in the tackle', 'is shown a second yellow', 'pulls back the last man', 'lashes out off the ball'];
const MISSED_PEN = ['and the keeper guesses right!', 'and it is SAVED!'];

function addEvent(live: LiveMatch, kind: MatchEventKind, side: MatchSide | 'none', text: string): void {
  live.events.push({ minute: live.minute, kind, side, text });
}

function pushBall(live: LiveMatch, key: MatchSide): void {
  const rng = live.rng;
  const dir = key === 'home' ? 1 : -1;
  live.ballX = clamp(live.ballX + dir * rng.range(8, 20), 6, 94);
  live.ballY = clamp(live.ballY + rng.range(-16, 16), 6, 58);
  live.momentum = clamp(live.momentum + dir * 0.25, -1, 1);
  live.possession = key;
}

/**
 * Total FIT lost across a full 90 minutes: keeper ~4-8, outfielder ~12-22 before the weekly top-up.
 * Keepers cover far less ground than outfielders, so their match drain is much lighter.
 */
function fullMatchDrain(side: LiveSide, p: Player): number {
  const keeper = isKeeper(side, p);
  const base = keeper ? 0.045 : 0.13;
  const fatigue = (100 - p.attrs.stamina) * (keeper ? 0.0006 : 0.003);
  return (base + fatigue) * 90;
}

/**
 * One match minute on the pitch: accrue exact minutes played (0-90) and apply 1/90th of the
 * full-match FIT drain, so post-match fatigue is strictly proportional to minutes played.
 * Unused bench players and reserves never tick and lose zero FIT.
 */
function tickOnPitch(side: LiveSide): void {
  for (const p of side.onPitch) {
    side.minutes[p.id] = (side.minutes[p.id] ?? 0) + 1;
    p.fitness = Math.max(8, p.fitness - fullMatchDrain(side, p) / 90);
  }
}

/** Exact minutes played this match for one player (0-90). */
export function minutesOf(live: LiveMatch, key: MatchSide, playerId: string): number {
  return live[key].minutes[playerId] ?? 0;
}

function roleOf(side: LiveSide, p: Player): Pos {
  return side.roles[p.id] ?? p.pos;
}

function isKeeper(side: LiveSide, p: Player): boolean {
  return lineOf(roleOf(side, p)) === 'GK';
}

/**
 * Best bench option for the slot the outgoing player was filling. Prefers a natural role, then
 * the closest compatible role (ADJACENT/WRONG via the shared position-fit penalties), and ranks
 * within each band by slot-adjusted OVR. Reserves and already-used substitutes are never eligible.
 */
function bestReplacement(side: LiveSide, out: Player): Player | null {
  const avail = side.bench.filter((p) => available(p) && !side.subbedOff.includes(p.id) && !side.onAsSub.includes(p.id));
  if (avail.length === 0) return null;
  const outRole = roleOf(side, out);
  if (lineOf(outRole) === 'GK') return avail.filter((p) => lineOf(p.pos) === 'GK').sort((a, b) => b.ovr - a.ovr)[0] ?? null;
  const outfield = avail.filter((p) => lineOf(p.pos) !== 'GK');
  if (outfield.length === 0) return null;
  const fitRank = (p: Player): number => {
    const fit = posFit(p.pos, outRole);
    return fit === 'NATURAL' ? 0 : fit === 'ADJACENT' ? 1 : 2;
  };
  return (
    outfield
      .slice()
      .sort((a, b) => fitRank(a) - fitRank(b) || slotOvr(b, outRole) - slotOvr(a, outRole) || b.ovr - a.ovr)[0] ?? null
  );
}

function doSub(live: LiveMatch, key: MatchSide, out: Player, inn: Player, reason: string): void {
  const side = live[key];
  const outRole = roleOf(side, out);
  side.onPitch = side.onPitch.filter((p) => p.id !== out.id);
  side.onPitch.push(inn);
  side.roles[inn.id] = outRole;
  side.bench = side.bench.filter((p) => p.id !== inn.id);
  side.subsUsed++;
  if (!side.subbedOff.includes(out.id)) side.subbedOff.push(out.id);
  if (!side.onAsSub.includes(inn.id)) side.onAsSub.push(inn.id);
  if (side.minutes[inn.id] === undefined) side.minutes[inn.id] = 0;
  inn.lastRating = 6.0;
  if (!side.played.some((p) => p.id === inn.id)) side.played.push(inn);
  const label = reason === 'injury' ? 'INJURY SUB' : 'SUB';
  addEvent(live, 'sub', key, `${live.minute}' ${label}: OUT ${out.name} · IN ${inn.name} (${inn.pos}) — ${side.short}`);
}

/**
 * One tactical substitution: replace the most fatigued active outfield player (lowest FIT first,
 * then longest stint, then lowest OVR) with the best compatible bench player. A healthy keeper
 * is never subbed off, players already subbed off never return, and substitutes are not hooked.
 */
function autoSub(live: LiveMatch, key: MatchSide): void {
  const side = live[key];
  if (side.subsUsed >= 3) return;
  const minutes = side.minutes;
  const candidates = side.onPitch
    .filter((p) => !isKeeper(side, p) && available(p) && !side.subbedOff.includes(p.id) && !side.onAsSub.includes(p.id))
    .sort(
      (a, b) =>
        a.fitness - b.fitness ||
        (minutes[b.id] ?? 0) - (minutes[a.id] ?? 0) ||
        a.ovr - b.ovr ||
        a.name.localeCompare(b.name),
    );
  for (const out of candidates) {
    const rep = bestReplacement(side, out);
    if (!rep) continue;
    doSub(live, key, out, rep, 'tactical');
    return;
  }
}

/** Fires at most one substitution when a side reaches its next seeded window minute. */
function autoSubs(live: LiveMatch, key: MatchSide): void {
  const side = live[key];
  while (side.subPlanIndex < side.subPlan.length && live.minute >= side.subPlan[side.subPlanIndex]) {
    side.subPlanIndex++;
    if (side.subsUsed >= 3) break;
    autoSub(live, key);
  }
}

function maybeAutoManage(live: LiveMatch): void {
  for (const key of ['home', 'away'] as const) {
    const side = live[key];
    const opp = key === 'home' ? live.away : live.home;
    // Tactical mentality tweaks stay Auto-Manage only; substitutions run for both teams in every mode.
    if (!(side.isPlayer && !live.autoManage) && (live.minute === 60 || live.minute === 72)) {
      const diff = side.score - opp.score;
      if (diff <= -2) side.mentality = 'ATTACK';
      else if (diff >= 2) side.mentality = 'DEFEND';
      else if (live.minute === 72 && diff < 0) side.mentality = 'ATTACK';
    }
    autoSubs(live, key);
  }
}

/** Advances the match by one minute. */
export function simMinute(live: LiveMatch): void {
  if (live.finished) return;
  live.minute++;
  tickOnPitch(live.home);
  tickOnPitch(live.away);
  maybeAutoManage(live);
  const hs = sideStrength(live.home, live.away.formation);
  const as = sideStrength(live.away, live.home.formation);
  const expH = expectedGoals(hs, as, 1.12);
  const expA = expectedGoals(as, hs, 0.92);
  live.ballX += (50 - live.ballX) * 0.06;
  live.ballY += (32 - live.ballY) * 0.06;
  live.momentum *= 0.88;
  attemptAttack(live, 'home', expH);
  attemptAttack(live, 'away', expA);
  rollCards(live, 'home');
  rollCards(live, 'away');
  rollInjury(live, 'home');
  rollInjury(live, 'away');
  if (live.minute >= 90) finishMatch(live);
}

/** Weighted pick: attackers shoot most, keepers almost never. Roles are the slots they were picked for. */
function pickAttacker(onPitch: Player[], roles: Record<string, Pos>, rng: RNG): Player | null {
  if (onPitch.length === 0) return null;
  const role = (p: Player) => roles[p.id] ?? p.pos;
  const line = (p: Player) => lineOf(role(p));
  const weight = (p: Player): number =>
    role(p) === 'CAM' ? 4 : line(p) === 'ATT' ? 6 : line(p) === 'MID' ? 2.4 : line(p) === 'DEF' ? 0.5 : 0.02;
  let total = 0;
  for (const p of onPitch) total += weight(p);
  let roll = rng.next() * total;
  for (const p of onPitch) {
    roll -= weight(p);
    if (roll <= 0) return p;
  }
  return onPitch[0];
}

function pickAssist(onPitch: Player[], roles: Record<string, Pos>, scorer: Player, rng: RNG): Player | null {
  const pool = onPitch.filter((p) => p.id !== scorer.id);
  if (pool.length === 0) return null;
  const role = (p: Player) => roles[p.id] ?? p.pos;
  const line = (p: Player) => lineOf(role(p));
  const weight = (p: Player): number =>
    role(p) === 'CAM' ? 4 : line(p) === 'MID' ? 3 : line(p) === 'ATT' ? 2 : line(p) === 'DEF' ? 1 : 0.1;
  let total = 0;
  for (const p of pool) total += weight(p);
  let roll = rng.next() * total;
  for (const p of pool) {
    roll -= weight(p);
    if (roll <= 0) return p;
  }
  return pool[0];
}

function scoreGoal(live: LiveMatch, key: MatchSide, scorer: Player, assist: Player | null, phrase: string): void {
  const side = live[key];
  side.score++;
  scorer.goals++;
  scorer.lastRating += 1.1;
  if (assist) {
    assist.lastRating += 0.4;
    assist.assists++;
  }
  live.ballX = key === 'home' ? 94 : 6;
  live.ballY = 32;
  live.momentum = clamp(live.momentum + (key === 'home' ? 0.6 : -0.6), -1, 1);
  live.possession = key;
  const assistText = assist ? ` — set up by ${assist.name}` : '';
  addEvent(
    live,
    'goal',
    key,
    `${live.minute}' GOAL! ${scorer.name} (${side.short}) ${phrase}${assistText}. ${live.home.short} ${live.home.score}-${live.away.score} ${live.away.short}`,
  );
}

function takePenalty(live: LiveMatch, key: MatchSide): void {
  const side = live[key];
  const opp = key === 'home' ? live.away : live.home;
  const gk = opp.onPitch.find((p) => isKeeper(opp, p));
  const taker = side.onPitch.slice().sort((a, b) => b.attrs.penalties - a.attrs.penalties)[0];
  if (!taker) return;
  addEvent(live, 'pen', key, `${live.minute}' PENALTY to ${side.short}! ${taker.name} steps up...`);
  const keeperSave = gk ? (gk.ovr - 70) * 0.003 + (gk.attrs.positioning - 70) * 0.0015 : 0;
  const conv = clamp(0.76 + (taker.attrs.penalties - 70) * 0.004 - keeperSave, 0.5, 0.92);
  if (live.rng.chance(conv)) {
    scoreGoal(live, key, taker, null, 'sends the keeper the wrong way from the spot');
  } else {
    if (gk) gk.lastRating += 0.5;
    addEvent(live, 'save', key, `${live.minute}' ...${gk ? gk.name : 'the keeper'} ${live.rng.pick(MISSED_PEN)}`);
  }
}

function attemptAttack(live: LiveMatch, key: MatchSide, expGoals: number): void {
  const rng = live.rng;
  const rate = clamp(ATTACK_RATE * (expGoals / BASE_GOALS), 0.04, 0.4);
  if (!rng.chance(rate)) return;
  const side = live[key];
  const opp = key === 'home' ? live.away : live.home;
  const shooter = pickAttacker(side.onPitch, side.roles, rng);
  if (!shooter) return;
  const gk = opp.onPitch.find((p) => isKeeper(opp, p));
  pushBall(live, key);
  if (rng.chance(0.025)) {
    takePenalty(live, key);
    return;
  }
  // Goalkeeper shot-stopping blends overall quality with reflexes and handling.
  const gkSkill = gk ? gk.ovr * 0.5 + (gk.attrs.reflexes * 0.6 + gk.attrs.handling * 0.4) * 0.5 : 70;
  const gkFactor = gk ? 1 - (gkSkill - 70) * 0.004 : 1;
  const pGoal = clamp(CONVERSION * (1 + (shooter.attrs.shooting - 70) * 0.005) * gkFactor, 0.03, 0.25);
  const roll = rng.next();
  if (roll < pGoal) {
    scoreGoal(live, key, shooter, pickAssist(side.onPitch, side.roles, shooter, rng), rng.pick(GOAL_PHRASES));
  } else if (roll < pGoal + 0.45) {
    if (gk) gk.lastRating += 0.12;
    addEvent(live, 'save', key, `${live.minute}' SAVED! ${shooter.name} (${side.short}) tests ${gk ? gk.name : 'the keeper'} from ${rng.pick(SAVE_RANGE)}.`);
  } else if (roll < pGoal + 0.75) {
    addEvent(live, 'chance', key, `${live.minute}' ${shooter.name} (${side.short}) sees his shot blocked by a desperate lunge.`);
  } else {
    addEvent(live, 'chance', key, `${live.minute}' ${shooter.name} (${side.short}) drags it ${rng.pick(['wide', 'over the bar', 'inches past the post'])}.`);
  }
}

function rollCards(live: LiveMatch, key: MatchSide): void {
  const rng = live.rng;
  const side = live[key];
  const outfield = side.onPitch.filter((p) => !isKeeper(side, p));
  if (outfield.length === 0) return;
  if (rng.chance(0.011)) {
    const p = rng.pick(outfield);
    p.yellows++;
    p.lastRating -= 0.3;
    addEvent(live, 'card', key, `${live.minute}' YELLOW CARD: ${p.name} (${side.short}) ${rng.pick(CARD_REASONS)}.`);
    if (p.yellows % 5 === 0) {
      p.suspendedMatches = 1;
      addEvent(live, 'info', key, `${live.minute}' ${p.name} picks up a one-match ban for five bookings.`);
    }
  }
  if (rng.chance(0.0007)) {
    const p = rng.pick(outfield);
    p.suspendedMatches = rng.int(1, 3);
    p.lastRating -= 1.5;
    side.onPitch = side.onPitch.filter((x) => x.id !== p.id);
    addEvent(
      live,
      'red',
      key,
      `${live.minute}' RED CARD! ${p.name} (${side.short}) ${rng.pick(RED_REASONS)} — ${side.short} are down to ${side.onPitch.length} men!`,
    );
  }
}

function rollInjury(live: LiveMatch, key: MatchSide): void {
  const rng = live.rng;
  const side = live[key];
  if (side.onPitch.length <= 1) return;
  if (!rng.chance(0.0006)) return;
  const p = rng.pick(side.onPitch);
  // Roughly 4% of match injuries are a serious 8-week layoff.
  p.injuredWeeks = rng.chance(0.04) ? 8 : rng.int(1, 5);
  if (side.isPlayer) live.newInjuries.push({ playerId: p.id, weeks: p.injuredWeeks });
  p.lastRating -= 0.4;
  addEvent(live, 'injury', key, `${live.minute}' INJURY: ${p.name} (${side.short}) is down and cannot continue.`);
  if (side.subsUsed < 3) {
    const rep = bestReplacement(side, p);
    if (rep) {
      doSub(live, key, p, rep, 'injury');
      return;
    }
  }
  side.onPitch = side.onPitch.filter((x) => x.id !== p.id);
}

function finishMatch(live: LiveMatch): void {
  if (live.finished) return;
  live.finished = true;
  for (const key of ['home', 'away'] as const) {
    const side = live[key];
    const opp = key === 'home' ? live.away : live.home;
    const bonus = side.score > opp.score ? 0.3 : side.score < opp.score ? -0.15 : 0.05;
    for (const p of side.played) {
      const r = clamp(p.lastRating + bonus, 3, 10);
      p.lastRating = Math.round(r * 10) / 10;
      p.ratingSum += p.lastRating;
      p.ratingCount++;
      p.apps++;
      p.formArrow = arrowFor(p.lastRating, p.morale, live.rng.range(-0.6, 0.6));
    }
    for (const p of side.bench) {
      if (p.formArrow === '↑' || p.formArrow === '↓') p.formArrow = '→';
    }
  }
  addEvent(live, 'whistle', 'none', `FULL TIME: ${live.home.short} ${live.home.score}-${live.away.score} ${live.away.short}`);
}

/** Runs the match to the final whistle (instant sim). */
export function simToEnd(live: LiveMatch): void {
  while (!live.finished) simMinute(live);
}

/** Max 3 substitutions. Returns an error message, or null on success. */
export function substitute(live: LiveMatch, key: MatchSide, outId: string, inId: string): string | null {
  if (live.finished) return 'The match is over.';
  const side = live[key];
  if (side.subsUsed >= 3) return 'No substitutions remaining.';
  const out = side.onPitch.find((p) => p.id === outId);
  const inn = side.bench.find((p) => p.id === inId);
  if (!out || !inn) return 'Invalid substitution.';
  if (isKeeper(side, out) && lineOf(inn.pos) !== 'GK') return 'Only a goalkeeper can replace a goalkeeper.';
  doSub(live, key, out, inn, 'tactical');
  return null;
}

export function setLiveMentality(live: LiveMatch, key: MatchSide, mentality: Mentality): void {
  const side = live[key];
  if (side.mentality === mentality) return;
  side.mentality = mentality;
  addEvent(live, 'info', key, `${live.minute}' ${side.short} switch to a ${mentality} approach from the bench.`);
}

export { fitScore };

export type XIProblemReason = 'INJURED' | 'SUSPENDED' | 'BANNED' | 'LEFT CLUB';

/** One selected matchday-squad player the manager cannot field as things stand. */
export interface XIProblem {
  /** Slot index in the formation, or -1 for a bench/reserve entry. */
  slot: number;
  /** Where the player was picked: the Starting XI or the substitutes' bench. */
  area: 'XI' | 'BENCH';
  slotPos: Pos;
  playerId: string;
  name: string;
  reason: XIProblemReason;
  /** Extra context, e.g. `out 3 more week(s)` — empty when there is nothing to add. */
  detail: string;
}

/** Why a selected player cannot play, or null when he is available. */
function ineligibleReason(p: Player): { reason: XIProblemReason; detail: string } | null {
  if (p.suspendedUntilSeasonEnd) return { reason: 'BANNED', detail: 'banned until the end of the season' };
  if (p.suspendedMatches > 0) {
    return { reason: 'SUSPENDED', detail: `${p.suspendedMatches} match${p.suspendedMatches === 1 ? '' : 'es'} ban` };
  }
  if (p.injuredWeeks > 0) {
    return { reason: 'INJURED', detail: `out ${p.injuredWeeks} more week${p.injuredWeeks === 1 ? '' : 's'}` };
  }
  return null;
}

/**
 * The manager's own Starting XI check: every picked starter who is injured, suspended, banned for
 * the season or no longer at the club. Empty slots are not flagged — they are filled on matchday.
 */
export function startingXIProblems(team: Team, startingXI: (string | null)[], formation: Formation): XIProblem[] {
  const slots = FORMATION_LAYOUT[formation];
  const problems: XIProblem[] = [];
  for (let i = 0; i < slots.length; i++) {
    const id = startingXI[i] ?? null;
    if (!id) continue;
    const p = team.squad.find((x) => x.id === id) ?? null;
    if (!p) {
      problems.push({
        slot: i,
        area: 'XI',
        slotPos: slots[i].pos,
        playerId: id,
        name: 'Unknown player',
        reason: 'LEFT CLUB',
        detail: 'no longer at the club',
      });
      continue;
    }
    const why = ineligibleReason(p);
    if (why) {
      problems.push({ slot: i, area: 'XI', slotPos: slots[i].pos, playerId: p.id, name: p.name, ...why });
    }
  }
  return problems;
}

/**
 * Substitutes' bench check: every named sub who is injured, suspended or banned for the season.
 * The bench is read through `sanitiseBench` so stale or duplicated ids are ignored.
 */
export function benchProblems(
  team: Team,
  startingXI: (string | null)[],
  bench: readonly unknown[] | null | undefined,
): XIProblem[] {
  const problems: XIProblem[] = [];
  for (const id of sanitiseBench(team.squad, startingXI, bench)) {
    const p = team.squad.find((x) => x.id === id) ?? null;
    if (!p) continue;
    const why = ineligibleReason(p);
    if (why) {
      problems.push({ slot: -1, area: 'BENCH', slotPos: p.pos, playerId: p.id, name: p.name, ...why });
    }
  }
  return problems;
}

/** Full matchday-squad eligibility check: Starting XI picks plus the 9-man bench. */
export function matchdayProblems(
  team: Team,
  startingXI: (string | null)[],
  formation: Formation,
  bench: readonly unknown[] | null | undefined,
): XIProblem[] {
  return [...startingXIProblems(team, startingXI, formation), ...benchProblems(team, startingXI, bench)];
}

export interface AssistantSuggestion {
  /** Stable key so a resolved tip stays tied to the same recommendation. */
  key: string;
  text: string;
  slot: number;
  outId: string;
  inId: string;
}

/**
 * Advisory assistant manager batch for the upcoming match: fatigue and form tips only, drawn from
 * available bench players. Injury/suspension picks are never patched here — they block the match.
 * Nothing is ever auto-applied: the manager decides via ACCEPT / REJECT.
 */
export function assistantSwaps(team: Team, startingXI: (string | null)[], formation: Formation): AssistantSuggestion[] {
  const slots = FORMATION_LAYOUT[formation];
  const resolved = resolveXI(team, startingXI, formation, true);
  const xiIds = new Set(resolved.assigned.filter((p): p is Player => p !== null).map((p) => p.id));
  const benchPool = team.squad.filter((p) => !xiIds.has(p.id) && available(p));
  if (benchPool.length === 0) return [];

  const usedIn = new Set<string>();
  const usedSlots = new Set<number>();
  const out: AssistantSuggestion[] = [];

  const bestFor = (slotPos: Pos, excludeId: string): Player | null => {
    const sameLine = (p: Player): boolean => (lineOf(p.pos) === 'GK') === (lineOf(slotPos) === 'GK');
    const pool = benchPool.filter((p) => p.id !== excludeId && !usedIn.has(p.id) && sameLine(p));
    const natural = pool.filter((p) => posFit(p.pos, slotPos) === 'NATURAL');
    const candidates = natural.length > 0 ? natural : pool.filter((p) => posFit(p.pos, slotPos) === 'ADJACENT');
    return candidates.slice().sort((a, b) => slotOvr(b, slotPos) - slotOvr(a, slotPos) || b.ovr - a.ovr)[0] ?? null;
  };

  // Tired or out-of-form available starters with a fit bench alternative, strongest tips first.
  const tips: { suggestion: AssistantSuggestion; score: number }[] = [];
  for (let i = 0; i < slots.length; i++) {
    const starter = resolved.assigned[i];
    if (!starter || !available(starter)) continue;
    const rep = bestFor(slots[i].pos, starter.id);
    if (!rep) continue;
    const gain = slotOvr(rep, slots[i].pos) - slotOvr(starter, slots[i].pos);
    const tired = starter.fitness < 62 && gain >= -3 && rep.fitness >= 70;
    const upgrade = gain >= 4 && rep.fitness >= 60 && starter.fitness >= 40;
    if (!tired && !upgrade) continue;
    const text =
      starter.fitness < 62
        ? `${starter.name} (${slots[i].pos}) is tired — ${rep.name} could start instead.`
        : `${starter.name} (${slots[i].pos}) is off form — ${rep.name} could start instead.`;
    const score = (tired ? 10 : 0) + gain + (68 - starter.fitness) * 0.2;
    tips.push({
      suggestion: {
        key: `${starter.id}>${rep.id}@${i}`,
        text,
        slot: i,
        outId: starter.id,
        inId: rep.id,
      },
      score,
    });
  }
  tips.sort((a, b) => b.score - a.score || a.suggestion.slot - b.suggestion.slot);
  for (const tip of tips) {
    const s = tip.suggestion;
    if (usedIn.has(s.inId) || usedSlots.has(s.slot)) continue;
    usedIn.add(s.inId);
    usedSlots.add(s.slot);
    out.push(s);
    if (out.length >= 5) break;
  }
  return out;
}

/** First advisory tip from the batch (kept for single-suggestion callers). */
export function assistantSwap(team: Team, startingXI: (string | null)[], formation: Formation): AssistantSuggestion | null {
  return assistantSwaps(team, startingXI, formation)[0] ?? null;
}




