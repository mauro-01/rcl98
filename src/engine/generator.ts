import { RNG } from './rng';
import type { AttrKey, Attrs, FansMood, FormArrow, Formation, Mentality, Player, Pos, PosLine, Team, Tier, Traits } from './types';

export const POS_ORDER: Pos[] = ['GK', 'LB', 'CB', 'RB', 'LM', 'CM', 'CAM', 'RM', 'LW', 'ST', 'RW'];

/** Which line a specific role belongs to. */
export const POS_LINE: Record<Pos, PosLine> = {
  GK: 'GK',
  LB: 'DEF',
  CB: 'DEF',
  RB: 'DEF',
  LM: 'MID',
  CM: 'MID',
  CAM: 'MID',
  RM: 'MID',
  LW: 'ATT',
  ST: 'ATT',
  RW: 'ATT',
};

export function lineOf(pos: Pos): PosLine {
  return POS_LINE[pos];
}

export const POS_LABEL: Record<PosLine, string> = { GK: 'GOALKEEPER', DEF: 'DEFENCE', MID: 'MIDFIELD', ATT: 'ATTACK' };

/** Outfield training/attribute keys shown to non-goalkeepers. */
export const OUTFIELD_ATTR_KEYS: AttrKey[] = ['pace', 'shooting', 'passing', 'defending', 'stamina', 'penalties'];
/** Goalkeeper-specific keys: reflexes, handling, positioning plus distribution and penalties. */
export const GK_ATTR_KEYS: AttrKey[] = ['reflexes', 'handling', 'positioning', 'passing', 'penalties'];
/** Every attribute stored on a player (outfield + goalkeeper). */
export const ATTR_KEYS: AttrKey[] = [...OUTFIELD_ATTR_KEYS, 'reflexes', 'handling', 'positioning'];

const ATTR_WEIGHTS: Record<PosLine, Attrs> = {
  GK: { pace: 0.02, shooting: 0.01, passing: 0.1, defending: 0.05, stamina: 0.05, penalties: 0.07, reflexes: 0.35, handling: 0.25, positioning: 0.1 },
  DEF: { pace: 0.16, shooting: 0.05, passing: 0.12, defending: 0.47, stamina: 0.15, penalties: 0.05, reflexes: 0, handling: 0, positioning: 0 },
  MID: { pace: 0.14, shooting: 0.12, passing: 0.32, defending: 0.14, stamina: 0.23, penalties: 0.05, reflexes: 0, handling: 0, positioning: 0 },
  ATT: { pace: 0.22, shooting: 0.38, passing: 0.13, defending: 0.03, stamina: 0.14, penalties: 0.1, reflexes: 0, handling: 0, positioning: 0 },
};

const ATTR_BIAS: Record<PosLine, Attrs> = {
  GK: { pace: -14, shooting: -26, passing: -4, defending: 10, stamina: -6, penalties: -14, reflexes: 8, handling: 4, positioning: 4 },
  DEF: { pace: 0, shooting: -12, passing: -5, defending: 8, stamina: 2, penalties: -2, reflexes: -30, handling: -30, positioning: -30 },
  MID: { pace: 0, shooting: -2, passing: 6, defending: -3, stamina: 5, penalties: 0, reflexes: -30, handling: -30, positioning: -30 },
  ATT: { pace: 4, shooting: 8, passing: -3, defending: -15, stamina: 0, penalties: 4, reflexes: -30, handling: -30, positioning: -30 },
};

/** Small role-specific nudge on top of the line bias. */
const ROLE_BIAS: Partial<Record<Pos, Partial<Attrs>>> = {
  LB: { defending: 3, pace: 2, passing: -3 },
  RB: { defending: 3, pace: 2, passing: -3 },
  CB: { defending: 5, passing: -6, pace: -3 },
  LM: { pace: 4, passing: 2 },
  RM: { pace: 4, passing: 2 },
  CM: { passing: 4, defending: 2 },
  // Classic #10: the creator. High passing/vision, moderate shooting and pace, little defending.
  CAM: { passing: 5, shooting: 2, defending: -6, pace: -1 },
  LW: { pace: 5, shooting: 2 },
  RW: { pace: 5, shooting: 2 },
  ST: { shooting: 6, defending: -3 },
};

/** Role-specific OVR weights that override the line weights (CAM is the only such role). */
const POS_WEIGHTS: Partial<Record<Pos, Attrs>> = {
  CAM: { pace: 0.12, shooting: 0.16, passing: 0.34, defending: 0.04, stamina: 0.24, penalties: 0.1, reflexes: 0, handling: 0, positioning: 0 },
};

function attrWeights(pos: Pos): Attrs {
  return POS_WEIGHTS[pos] ?? ATTR_WEIGHTS[lineOf(pos)];
}

interface NameRegion {
  first: string[];
  last: string[];
}

/** Balanced international name pools: English/European, Latin American, Japanese/Korean, African. */
const NAME_REGIONS: NameRegion[] = [
  {
    first: [
      'Danny', 'Gary', 'Kevin', 'Trevor', 'Neil', 'Craig', 'Stuart', 'Alan', 'Micky', 'Tosh',
      'Rob', 'Shaun', 'Deano', 'Baz', 'Wes', 'Kev', 'Nobby', 'Ginge', 'Sid', 'Colin',
      'Barry', 'Terry', 'Graham', 'Lee', 'Warren', 'Jody', 'Karl', 'Dwayne',
      'Ole', 'Jan', 'Sven', 'Marco', 'Ivan', 'Dmitri', 'Pierre', 'Paolo', 'Lars', 'Nils',
      'Matteo', 'Luca', 'Tomas', 'Stefan', 'Karol', 'Erik', 'Henrik', 'Zoltan', 'Yuri', 'Vince',
      'Hans', 'Andres', 'Miguel', 'Joao', 'Igor',
    ],
    last: [
      'Fletcher', 'Hollins', 'Baxter', 'Marlow', 'Cromwell', 'Dunbar', 'Eastwood', 'Fairclough', 'Grimshaw', 'Haversham',
      'Ingram', 'Jarvis', 'Kettle', 'Lomax', 'Mercer', 'Newbold', 'Oakes', 'Prentice', 'Quill', 'Renshaw',
      'Sharpe', 'Tilbrook', 'Upton', 'Vane', 'Wexley', 'Yardley', 'Ashby', 'Bramley', 'Cobb', 'Dexter',
      'Ellery', 'Fenwick', 'Goddard', 'Hobbs', 'Ives', 'Jupp', 'Kemp', 'Lacey', 'Mott', 'Naylor',
      'Odell', 'Pym', 'Quigley', 'Rudge', 'Sowerby', 'Tremayne', 'Vickers', 'Wint', 'Yates',
      'Bergstrom', 'Lindqvist', 'Novak', 'Kowalski', 'Petrov', 'Volkov', 'Dubois', 'Marchand', 'Zola', 'Rossi',
      'Moretti', 'Bianchi', 'Conti', 'Schmidt', 'Weber', 'Fischer', 'Jansen', 'De Vries', 'Bakker', 'Carvalho',
    ],
  },
  {
    first: [
      'Diego', 'Jorge', 'Carlos', 'Luis', 'Ramon', 'Mateo', 'Thiago', 'Alejandro', 'Cesar', 'Rodrigo',
      'Emilio', 'Fernando', 'Hector', 'Javier', 'Nicolas', 'Pablo', 'Sergio', 'Gonzalo', 'Ricardo', 'Esteban',
      'Rafael', 'Julio', 'Marcos', 'Oscar',
    ],
    last: [
      'Alvarez', 'Castillo', 'Morales', 'Vargas', 'Rojas', 'Herrera', 'Mendoza', 'Ortega', 'Delgado', 'Navarro',
      'Fuentes', 'Paredes', 'Cabrera', 'Ibarra', 'Quintero', 'Salazar', 'Tapia', 'Villalba', 'Acosta', 'Benitez',
      'Ferreira', 'Almeida', 'Cordero', 'Montoya',
    ],
  },
  {
    first: [
      'Hiroshi', 'Kenji', 'Tatsuya', 'Daiki', 'Yuki', 'Takumi', 'Riku', 'Daisuke', 'Koji', 'Kazuo',
      'Min-jun', 'Ji-hoon', 'Seung-woo', 'Hyun-woo', 'Sung-min', 'Jae-hyun',
    ],
    last: [
      'Tanaka', 'Sato', 'Suzuki', 'Takahashi', 'Watanabe', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Fujita', 'Hayashi',
      'Mori', 'Shimizu', 'Kato', 'Kim', 'Park', 'Lee', 'Choi', 'Jung', 'Kang', 'Cho',
      'Yoon', 'Lim',
    ],
  },
  {
    first: [
      'Kwame', 'Kofi', 'Yaw', 'Chidi', 'Emeka', 'Uche', 'Tunde', 'Femi', 'Segun', 'Musa',
      'Amadou', 'Ousmane', 'Cheikh', 'Moussa', 'Thabo', 'Sipho', 'Themba', 'Bongani', 'Rashid', 'Juma',
      'Ayo', 'Tafadzwa', 'Kabelo', 'Nnamdi',
    ],
    last: [
      'Mensah', 'Boateng', 'Owusu', 'Appiah', 'Okafor', 'Eze', 'Adeyemi', 'Balogun', 'Okonkwo', 'Nwosu',
      'Diallo', 'Traore', 'Diop', 'Sow', 'Camara', 'Ndiaye', 'Mokoena', 'Ndlovu', 'Dlamini', 'Banda',
      'Phiri', 'Mwangi', 'Otieno', 'Kamau',
    ],
  },
];

/**
 * Rolls a full player name. With a `used` set the name is guaranteed unique across every previously
 * registered player, falling back to a deterministic sweep of every region's combinations.
 */
function rollName(rng: RNG, used?: Set<string>): string {
  const draw = (): string => {
    const region = rng.pick(NAME_REGIONS);
    return `${rng.pick(region.first)} ${rng.pick(region.last)}`;
  };
  if (!used) return draw();
  for (let i = 0; i < 80; i++) {
    const name = draw();
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  for (const region of NAME_REGIONS) {
    for (const first of region.first) {
      for (const last of region.last) {
        const name = `${first} ${last}`;
        if (!used.has(name)) {
          used.add(name);
          return name;
        }
      }
    }
  }
  // Pool exhausted (never in practice): deterministic numbered suffix.
  const base = `${NAME_REGIONS[0].first[0]} ${NAME_REGIONS[0].last[0]}`;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  const name = `${base} ${n}`;
  used.add(name);
  return name;
}

interface ClubSeed {
  name: string;
  short: string;
  tier: Tier;
  shirt: string;
  trim: string;
  avg: number;
}

function clubSeeds(rng: RNG): ClubSeed[] {
  const mk = (name: string, short: string, tier: Tier, shirt: string, trim: string, avg: number): ClubSeed => ({ name, short, tier, shirt, trim, avg });
  return [
    mk('Northgate United', 'NGU', 'CONTENDER', '#c00000', '#ffffff', rng.int(82, 84)),
    mk('Kingsbridge City', 'KBC', 'CONTENDER', '#000080', '#ffff00', rng.int(80, 83)),
    mk('Thornbury Rovers', 'THR', 'CONTENDER', '#ffffff', '#000080', rng.int(79, 82)),
    mk('Silverpark Athletic', 'SPA', 'CONTENDER', '#800080', '#ffffff', rng.int(78, 81)),
    mk('Ashford Town', 'ASH', 'MID', '#c00000', '#ffffff', rng.int(74, 76)),
    mk('Brackley Wanderers', 'BRW', 'MID', '#008000', '#ffffff', rng.int(72, 76)),
    mk('Carrow Hill', 'CAH', 'MID', '#ff8000', '#000000', rng.int(71, 75)),
    mk('Dunmore Albion', 'DNA', 'MID', '#000080', '#ffffff', rng.int(72, 75)),
    mk('Eastvale United', 'EVU', 'MID', '#008080', '#ffffff', rng.int(70, 74)),
    mk('Fairhaven FC', 'FHV', 'MID', '#800080', '#ffff00', rng.int(71, 74)),
    mk('Galeford Town', 'GAT', 'MID', '#c000c0', '#ffffff', rng.int(70, 74)),
    mk('Harrowfield', 'HRF', 'MID', '#404040', '#ffff00', rng.int(70, 73)),
    mk('Ingleby Athletic', 'INA', 'MID', '#804000', '#ffffff', rng.int(70, 73)),
    mk('Jarrow Rovers', 'JAR', 'MID', '#004080', '#ffffff', rng.int(70, 72)),
    mk('Kestrel Park', 'KSP', 'SCRAPPER', '#808000', '#ffffff', rng.int(65, 68)),
    mk('Larkhill City', 'LKC', 'SCRAPPER', '#a05000', '#ffffff', rng.int(64, 67)),
    mk('Moorland United', 'MRU', 'SCRAPPER', '#606060', '#ffffff', rng.int(64, 66)),
    mk('Netherby Town', 'NEB', 'SCRAPPER', '#604080', '#ffffff', rng.int(64, 66)),
    mk('Port Hallam', 'POH', 'SCRAPPER', '#806040', '#ffffff', rng.int(63, 65)),
    mk('Redmarsh Town', 'RMT', 'SCRAPPER', '#802020', '#ffffff', rng.int(63, 65)),
  ];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function calcOvr(pos: Pos, attrs: Attrs): number {
  const w = attrWeights(pos);
  let sum = 0;
  for (const k of ATTR_KEYS) sum += attrs[k] * w[k];
  return Math.round(clamp(sum, 30, 99));
}

function buildAttrs(pos: Pos, ovr: number, rng: RNG): Attrs {
  const bias = ATTR_BIAS[lineOf(pos)];
  const extra = ROLE_BIAS[pos] ?? {};
  const out = {} as Attrs;
  for (const k of ATTR_KEYS) out[k] = clamp(ovr + bias[k] + (extra[k] ?? 0) + rng.int(-7, 7), 20, 99);
  return out;
}

/** Builds a consistent attribute set whose weighted average equals the target OVR. */
export function attrsFromOvr(pos: Pos, ovr: number, rng: RNG): Attrs {
  const a = buildAttrs(pos, ovr, rng);
  const weights = attrWeights(pos);
  const weightedKeys = ATTR_KEYS.filter((k) => weights[k] > 0);
  for (let i = 0; i < 4; i++) {
    const diff = ovr - calcOvr(pos, a);
    if (diff === 0) break;
    for (const k of weightedKeys) a[k] = clamp(a[k] + diff, 20, 99);
  }
  return a;
}

/**
 * Retraining rebalance: blends a player's attributes toward the natural profile of `pos`
 * (line bias + role bias) and then calibrates the position's weighted attributes so the
 * resulting OVR lands on `targetOvr` (clamped attributes may leave it within ±1).
 */
export function rebalanceAttrsForPosition(pos: Pos, attrs: Attrs, targetOvr: number): Attrs {
  const bias = ATTR_BIAS[lineOf(pos)];
  const extra = ROLE_BIAS[pos] ?? {};
  const out = {} as Attrs;
  for (const k of ATTR_KEYS) {
    const profile = clamp(targetOvr + bias[k] + (extra[k] ?? 0), 20, 99);
    out[k] = clamp(Math.round(attrs[k] * 0.4 + profile * 0.6), 20, 99);
  }
  const weights = attrWeights(pos);
  const weightedKeys = ATTR_KEYS.filter((k) => weights[k] > 0);
  for (let i = 0; i < 6; i++) {
    const diff = targetOvr - calcOvr(pos, out);
    if (diff === 0) break;
    for (const k of weightedKeys) out[k] = clamp(out[k] + diff, 20, 99);
  }
  return out;
}

export function calcValue(ovr: number, age: number): number {
  const ageFactor = age <= 22 ? 1.5 : age <= 26 ? 1.3 : age <= 29 ? 1.05 : age <= 32 ? 0.7 : 0.35;
  const base = Math.pow(Math.max(1, ovr - 40), 2.05) * 0.9 * ageFactor;
  return Math.max(50, Math.round(base / 10) * 10);
}

export function calcWage(value: number): number {
  return Math.max(400, Math.round(value / 320 / 50) * 50);
}

export function arrowFor(rating: number, morale: number, noise: number): FormArrow {
  const score = (rating - 6.2) * 3 + (morale - 50) / 12 + noise;
  if (score > 3) return '↑';
  if (score > 1) return '↗';
  if (score > -1) return '→';
  if (score > -2.5) return '↘';
  return '↓';
}

export function refreshArrow(p: Player, rng: RNG): void {
  const rating = p.ratingCount > 0 ? p.ratingSum / p.ratingCount : 6.4;
  p.formArrow = arrowFor(rating, p.morale, rng.range(-0.6, 0.6));
}

export function makePlayer(rng: RNG, id: string, pos: Pos, ovr: number, usedNames?: Set<string>): Player {
  const name = rollName(rng, usedNames);
  const age = lineOf(pos) === 'GK' ? rng.int(22, 36) : rng.int(18, 35);
  const o = clamp(ovr, 40, 95);
  const attrs = attrsFromOvr(pos, o, rng);
  const value = calcValue(o, age);
  const traits: Traits = { ambition: rng.int(25, 90), loyalty: rng.int(20, 90), nerves: rng.int(25, 95) };
  return {
    id,
    name,
    pos,
    age,
    ovr: calcOvr(pos, attrs),
    attrs,
    fitness: rng.int(80, 100),
    morale: rng.int(45, 70),
    formArrow: '→',
    value,
    wage: calcWage(value),
    injuredWeeks: 0,
    suspendedMatches: 0,
    suspendedUntilSeasonEnd: false,
    yellows: 0,
    traits,
    apps: 0,
    goals: 0,
    assists: 0,
    ratingSum: 0,
    ratingCount: 0,
    lastRating: 6.4,
    listed: false,
    transferable: false,
    freeAgent: false,
    fromAcademy: false,
  };
}

/** 23-man squad: three keepers, eight defenders, eight midfielders (including two #10s), four forwards. */
const SQUAD_PLAN: Record<Pos, number[]> = {
  GK: [0, -9, -14],
  LB: [0, -5],
  CB: [2, 0, -3, -7],
  RB: [0, -6],
  LM: [0, -5],
  CM: [2, 0, -2],
  CAM: [1, -4],
  RM: [0],
  LW: [1],
  ST: [4, -2],
  RW: [-1],
};

function buildSquad(rng: RNG, teamIndex: number, seed: ClubSeed, usedNames: Set<string>): Player[] {
  const squad: Player[] = [];
  const base = seed.avg + 4;
  let n = 0;
  for (const pos of POS_ORDER) {
    const offsets = SQUAD_PLAN[pos];
    for (let i = 0; i < offsets.length; i++) {
      squad.push(makePlayer(rng, `p${teamIndex}_${n++}`, pos, base + offsets[i] + rng.int(-2, 2), usedNames));
    }
  }
  // Scrappers get realistic flaws before the squad average is normalised.
  if (seed.tier === 'SCRAPPER') applyScrapperFlaws(squad, rng);
  // Correction pass: force the squad average onto the tier target.
  const avg = squad.reduce((s, p) => s + p.ovr, 0) / squad.length;
  const delta = Math.round(seed.avg - avg);
  if (delta !== 0) {
    for (const p of squad) {
      p.ovr = clamp(p.ovr + delta, 42, 96);
      p.attrs = attrsFromOvr(p.pos, p.ovr, rng);
      p.value = calcValue(p.ovr, p.age);
      p.wage = calcWage(p.value);
    }
  }
  return squad;
}

function applyScrapperFlaws(squad: Player[], rng: RNG): void {
  const atts = squad.filter((p) => p.pos === 'ST').sort((a, b) => b.ovr - a.ovr);
  if (atts.length > 0) {
    // Ageing striker on big money: still knows where the net is, legs have gone.
    const striker = atts[0];
    striker.age = rng.int(33, 36);
    striker.attrs.pace = clamp(striker.attrs.pace - 16, 20, 99);
    striker.attrs.stamina = clamp(striker.attrs.stamina - 10, 20, 99);
    striker.ovr = calcOvr('ST', striker.attrs);
    striker.value = calcValue(striker.ovr, striker.age);
    striker.wage = calcWage(striker.value);
  }
  const rbs = squad.filter((p) => p.pos === 'RB').sort((a, b) => b.ovr - a.ovr);
  if (rbs.length >= 2) {
    // Weak right-back: the backup right-back is the hole in the back four.
    const rb = rbs[1];
    rb.ovr = clamp(rb.ovr - 8, 40, 96);
    rb.attrs = attrsFromOvr('RB', rb.ovr, rng);
    rb.value = calcValue(rb.ovr, rb.age);
    rb.wage = calcWage(rb.value);
  }
  const cms = squad.filter((p) => p.pos === 'CM').sort((a, b) => a.ovr - b.ovr);
  if (cms.length >= 2) {
    // Thin bench: the second-choice central midfielder is a youth-team stopgap.
    const kid = cms[1];
    kid.age = rng.int(17, 19);
    kid.ovr = clamp(kid.ovr - 12, 38, 96);
    kid.attrs = attrsFromOvr('CM', kid.ovr, rng);
    kid.value = calcValue(kid.ovr, kid.age);
    kid.wage = calcWage(kid.value);
  }
}

function flagListings(squad: Player[], rng: RNG): void {
  const avg = squad.reduce((s, p) => s + p.ovr, 0) / squad.length;
  for (const p of squad) {
    p.listed = (p.ovr <= avg - 5 && rng.chance(0.4)) || (p.age >= 33 && rng.chance(0.35));
  }
}

function pickTactics(rng: RNG, tier: Tier, squad: Player[]): { formation: Formation; mentality: Mentality } {
  // AI clubs only roll the classic 4-3-1-2 when they have a #10 good enough to start it.
  const avg = squad.reduce((sum, p) => sum + p.ovr, 0) / Math.max(1, squad.length);
  const hasCam = squad.some((p) => p.pos === 'CAM' && p.ovr >= avg - 2);
  if (tier === 'CONTENDER') {
    const pool: Formation[] = hasCam ? ['4-3-3', '4-4-2', '4-3-1-2'] : ['4-3-3', '4-4-2'];
    return { formation: rng.pick<Formation>(pool), mentality: rng.pick<Mentality>(['ATTACK', 'ATTACK', 'BALANCED']) };
  }
  if (tier === 'MID') {
    const pool: Formation[] = hasCam ? ['4-4-2', '4-5-1', '4-3-3', '4-3-1-2'] : ['4-4-2', '4-5-1', '4-3-3'];
    return { formation: rng.pick<Formation>(pool), mentality: rng.pick<Mentality>(['BALANCED', 'BALANCED', 'ATTACK']) };
  }
  return { formation: rng.pick<Formation>(['4-4-2', '4-5-1', '5-3-2']), mentality: rng.pick<Mentality>(['DEFEND', 'BALANCED']) };
}

export function generateTeams(rng: RNG): Team[] {
  const seeds = clubSeeds(rng);
  const teams: Team[] = [];
  // One name book across all 20 squads so no two league players ever share a full name.
  const usedNames = new Set<string>();
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const squad = buildSquad(rng, i, s, usedNames);
    flagListings(squad, rng);
    const tactics = pickTactics(rng, s.tier, squad);
    const budget = s.tier === 'CONTENDER' ? rng.int(8000, 15000) : s.tier === 'MID' ? rng.int(3500, 6500) : rng.int(1200, 2600);
    teams.push({
      id: `t${i}`,
      name: s.name,
      short: s.short,
      tier: s.tier,
      shirt: s.shirt,
      trim: s.trim,
      formation: tactics.formation,
      mentality: tactics.mentality,
      squad,
      budget,
    });
  }
  return teams;
}

/** Prefix for academy call-ups so the engine and UI can tell a youth promotion from a bench swap. */
export const YOUTH_ID_PREFIX = 'youth_';

function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Summons an academy player for a role when a season-long suspension leaves the squad with no cover
 * there. Uses the exact Training Camp academy prospect roll (weighted OVR with wonderkid odds,
 * aged 16-18) rather than the weakest squad player's rating. Added straight into `team.squad`;
 * deterministic when no RNG is supplied.
 */
export function promoteYouthPlayer(team: Team, pos: Pos, rng?: RNG): Player {
  const teamRng = rng ?? new RNG(hashText(`${team.id}:${pos}:${team.squad.length}`));
  let n = team.squad.length;
  let id = `${YOUTH_ID_PREFIX}${team.id}_${n}`;
  while (team.squad.some((p) => p.id === id)) id = `${YOUTH_ID_PREFIX}${team.id}_${++n}`;
  const kid = rollYouthProspect(teamRng, id, pos, new Set(team.squad.map((p) => p.name)));
  kid.fromAcademy = true;
  kid.emergencyCallUp = true;
  team.squad.push(kid);
  return kid;
}

/** One academy call-up made because a player was banned for the rest of the season. */
export interface AcademyCallUp {
  player: Player;
  pos: Pos;
  bannedName: string;
}

/**
 * Season-long bans ALWAYS bring a youth academy player into the squad in the banned player's
 * exact position, whether or not the squad already has cover. Idempotent: a position that already
 * fields an eligible academy call-up for every banned player there is left alone, so repeated
 * calls (every render, every matchday) never stack extra kids.
 */
export function ensureAcademyCoverForBans(team: Team): AcademyCallUp[] {
  const calls: AcademyCallUp[] = [];
  const banned = team.squad.filter((p) => p.suspendedUntilSeasonEnd);
  if (banned.length === 0) return calls;
  const byPos = new Map<Pos, Player[]>();
  for (const p of banned) {
    const list = byPos.get(p.pos);
    if (list) list.push(p);
    else byPos.set(p.pos, [p]);
  }
  for (const [pos, list] of byPos) {
    const have = team.squad.filter((p) => p.fromAcademy && p.pos === pos && !p.suspendedUntilSeasonEnd).length;
    for (let i = have; i < list.length; i++) {
      calls.push({ player: promoteYouthPlayer(team, pos), pos, bannedName: list[i].name });
    }
  }
  return calls;
}

export function generateFreeAgents(rng: RNG, usedNames?: Set<string>): Player[] {
  const out: Player[] = [];
  const pool: Pos[] = ['GK', 'LB', 'CB', 'RB', 'LM', 'CM', 'CAM', 'RM', 'LW', 'ST', 'RW', 'CB', 'CM', 'CAM', 'ST', 'LB', 'RM'];
  for (let i = 0; i < 12; i++) {
    const pos = rng.pick<Pos>(pool);
    const field = rng.chance(0.55);
    const age = field ? rng.int(19, 25) : rng.int(30, 36);
    const ovr = field ? rng.int(60, 72) : rng.int(63, 74);
    const p = makePlayer(rng, `fa_${i}`, pos, ovr, usedNames);
    p.age = age;
    p.value = Math.round(calcValue(p.ovr, p.age) * (field ? 0.9 : 0.6));
    p.wage = calcWage(p.value);
    p.freeAgent = true;
    p.morale = 60;
    out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- academy pool

/** Number of youth prospects in the club academy pool each season. */
export const ACADEMY_POOL_SIZE = 10;

/**
 * Weighted OVR roll for a youth prospect: most sit in the realistic youth band (52-68) with a
 * rare wonderkid roll (75-86).
 */
function rollAcademyOvr(rng: RNG): number {
  const roll = rng.next();
  if (roll < 0.03) return rng.int(75, 86);
  if (roll < 0.15) return rng.int(66, 71);
  if (roll < 0.55) return rng.int(58, 64);
  return rng.int(52, 57);
}

/** First pro contract / signing fee in £k for an academy prospect, scaled by OVR (15-120). */
export function academySigningFee(ovr: number): number {
  const raw = 15 + Math.max(0, ovr - 50) * 3.5;
  return Math.max(15, Math.min(120, Math.round(raw / 5) * 5));
}

/** Weekly youth wage in £k for an academy prospect, scaled by OVR (low for 50-65, high for 75+). */
export function academyWage(ovr: number): number {
  const raw =
    ovr < 65 ? 4 + Math.max(0, ovr - 50) * 0.4 : ovr < 75 ? 10 + (ovr - 65) * 1.2 : 22 + (ovr - 75) * 4;
  return Math.max(4, Math.round(raw / 5) * 5);
}

/** Age band for every youth prospect: academy pool and suspension call-ups alike. */
export const YOUTH_AGE_MIN = 16;
export const YOUTH_AGE_MAX = 18;

/** Weighted academy nationality pool: mostly English with a healthy MEX contingent. */
const ACADEMY_NATIONS: { code: string; weight: number }[] = [
  { code: 'ENG', weight: 42 },
  { code: 'MEX', weight: 14 },
  { code: 'SCO', weight: 7 },
  { code: 'WAL', weight: 6 },
  { code: 'IRL', weight: 6 },
  { code: 'FRA', weight: 5 },
  { code: 'ESP', weight: 4 },
  { code: 'BRA', weight: 4 },
  { code: 'ARG', weight: 3 },
  { code: 'NED', weight: 3 },
  { code: 'ITA', weight: 3 },
  { code: 'GER', weight: 3 },
];

/** Weighted nationality roll for an academy prospect (MEX carries a double-digit share). */
export function rollAcademyNationality(rng: RNG): string {
  const total = ACADEMY_NATIONS.reduce((sum, n) => sum + n.weight, 0);
  let roll = rng.next() * total;
  for (const n of ACADEMY_NATIONS) {
    roll -= n.weight;
    if (roll < 0) return n.code;
  }
  return ACADEMY_NATIONS[0].code;
}

/**
 * Shared youth prospect roll: weighted OVR (wonderkid odds included), aged 16-18, academy wage
 * and clean transfer flags. Used by the Training Camp academy pool AND by suspension call-ups, so
 * both draw from the exact same formula.
 */
export function rollYouthProspect(rng: RNG, id: string, pos: Pos, usedNames?: Set<string>): Player {
  const ovr = rollAcademyOvr(rng);
  const p = makePlayer(rng, id, pos, ovr, usedNames);
  p.age = rng.int(YOUTH_AGE_MIN, YOUTH_AGE_MAX);
  p.nationality = rollAcademyNationality(rng);
  p.ovr = ovr;
  p.attrs = attrsFromOvr(pos, ovr, rng);
  p.value = calcValue(p.ovr, p.age);
  p.wage = academyWage(p.ovr);
  p.fitness = rng.int(80, 100);
  p.morale = rng.int(55, 80);
  p.listed = false;
  p.transferable = false;
  p.freeAgent = false;
  p.fromAcademy = false;
  return p;
}

/** Balanced line-out plan for the 10-man academy pool: 2 GK, 3 DEF, 3 MID, 2 ATT. */
const ACADEMY_LINE_PLAN: PosLine[] = ['GK', 'DEF', 'MID', 'ATT', 'GK', 'DEF', 'MID', 'ATT', 'DEF', 'MID'];

/** Specific positions available within each line for academy prospect rolls. */
const ACADEMY_LINE_POSITIONS: Record<PosLine, Pos[]> = {
  GK: ['GK'],
  DEF: ['LB', 'CB', 'RB'],
  MID: ['LM', 'CM', 'CAM', 'RM'],
  ATT: ['LW', 'ST', 'RW'],
};

/**
 * Builds the season's academy pool: 10 randomized prospects aged 16-18 with weighted OVR,
 * balanced across GK / DEF / MID / ATT so every line gets representation before anyone doubles up.
 */
export function generateAcademyPool(rng: RNG, tag = 'acad', usedNames?: Set<string>): Player[] {
  const pool: Player[] = [];
  for (let i = 0; i < ACADEMY_POOL_SIZE; i++) {
    const line = ACADEMY_LINE_PLAN[i % ACADEMY_LINE_PLAN.length];
    const pos = rng.pick<Pos>(ACADEMY_LINE_POSITIONS[line]);
    pool.push(rollYouthProspect(rng, `${YOUTH_ID_PREFIX}${tag}_${i}`, pos, usedNames));
  }
  return pool;
}

// ---------------------------------------------------------------- president

export interface BriefingInput {
  clubName: string;
  position: number;
  points: number;
  /** Points behind 17th place. Positive = already safe. */
  fromSafety: number;
  budget: number;
  mood: FansMood;
  trust: number;
  matchesLeft: number;
}

export interface Briefing {
  greeting: string;
  paragraphs: string[];
  sackedManager: string;
  oddsPct: number;
}

const SACKED_REASONS = [
  'He lost the dressing room after banning the tea lady from the training ground.',
  'He insisted on a back three. We do not have three defenders.',
  'He was caught eating the chairman\u2019s packed lunch on the team coach.',
  'He gave a team talk so long that four players missed the coach.',
  'He told the local paper the squad was \u201cfundamentally useless\u201d. He was right, but still.',
  'He spent the summer budget on a goalkeeper who cannot catch.',
  'He changed formation at half-time by shouting louder.',
  'His final act was to sub off the only player who could kick the ball.',
  'He lost nine in a row and blamed the weather.',
  'He put a centre-half up front and a striker at centre-half. On purpose.',
];

const MOOD_QUOTES: Record<FansMood, string> = {
  CALM: 'The city is calm, which in this town just means nobody has found the pitchforks yet.',
  RESTLESS: 'The city is restless. The pub landlords have stopped asking how we got on.',
  TENSE: 'The city is tense. The local phone-in has been extended by an hour.',
  HOSTILE: 'The city is hostile. Somebody painted a very rude word on the main stand.',
  BOILING: 'The city is boiling. There is a bonfire in the car park and it is not Guy Fawkes.',
};

const TRUST_QUOTES = [
  'The board still trusts you. For now.',
  'The board is watching. We are not a patient bunch.',
  'The board is one bad month from ringing your number.',
  'The board has already drafted the statement.',
  'The board is not on speaking terms with the manager anymore.',
];

function trustBand(trust: number): number {
  if (trust >= 70) return 0;
  if (trust >= 50) return 1;
  if (trust >= 30) return 2;
  if (trust >= 15) return 3;
  return 4;
}

/** Survival odds as a whole percentage, 5-90. */
export function survivalOdds(fromSafety: number, trust: number, matchesLeft: number): number {
  const base = 40 + fromSafety * 5 + (trust - 50) * 0.15 + (matchesLeft - 21) * 0.4;
  return Math.round(clamp(base, 5, 90));
}

function oddsLine(pct: number): string {
  if (pct < 20) return 'The bookmakers have already printed the relegation commemorative mugs.';
  if (pct < 40) return 'The bookies make us outsiders. The bookies also thought we would lose at Wembley in \u201987.';
  if (pct < 60) return 'The bookies are lukewarm. In this city that passes for a parade.';
  if (pct < 80) return 'The bookies fancy us. The bookies have clearly never met our right-back.';
  return 'The bookies make us favourites. Do not tell the players.';
}

/** Dry, seeded note from the fictional club president. */
export function presidentBriefing(rng: RNG, input: BriefingInput): Briefing {
  const sackedManager = rollName(rng);
  const oddsPct = survivalOdds(input.fromSafety, input.trust, input.matchesLeft);
  const greeting = `Dear Candidate,`;
  const paragraphs: string[] = [];
  paragraphs.push(
    `Thank you for taking my call. Not many managers answer the phone after dark, and fewer still with ${input.matchesLeft} matches of the season left.`,
  );
  paragraphs.push(
    `You inherit ${input.clubName} in ${input.position}${input.position === 1 ? 'st' : input.position === 2 ? 'nd' : input.position === 3 ? 'rd' : 'th'} ` +
      `on ${input.points} points. ${input.fromSafety >= 0 ? `${input.fromSafety} point${input.fromSafety === 1 ? '' : 's'} clear of the drop.` : `${Math.abs(input.fromSafety)} point${input.fromSafety === -1 ? '' : 's'} from safety.`}`,
  );
  paragraphs.push(
    `We dismissed ${sackedManager} this morning. ${rng.pick(SACKED_REASONS)} The paperwork took longer than the decision.`,
  );
  paragraphs.push(
    `${MOOD_QUOTES[input.mood]} ${TRUST_QUOTES[trustBand(input.trust)]}`,
  );
  paragraphs.push('Below you can find information about the current budget.');
  paragraphs.push(`${oddsLine(oddsPct)} Our survival odds: ${oddsPct}%.`);
  paragraphs.push('We expect eleven men who run. Or at least eleven men who sweat convincingly. Sign below.');
  return { greeting, paragraphs, sackedManager, oddsPct };
}

