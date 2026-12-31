import type { FansMood, LiveMatch, LiveSide } from '../engine/types';

/** Match context that softens or overrides the live-scoreline cam tiers. */
export interface CamContext {
  /** Full time has been blown — reactions switch from touchline panic to verdict mood. */
  finished?: boolean;
  /** Club is already mathematically safe from relegation. */
  safe?: boolean;
  /** Live match minute (0-90); 85+ switches the cams to stoppage-time drama. */
  minute?: number;
  /** Half-time whistle (minute 45, not finished) — a distinct short-break moment. */
  halfTime?: boolean;
}

/** Stoppage-time window where every close scoreline reads as late drama. */
export const LATE_DRAMA_MINUTE = 85;

/** Deterministic FNV-1a hash so caption picks never touch Math.random or the sim RNG. */
function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic pick from a caption pool. The key (seed/matchday/minute/state) chooses the line,
 * and an optional `last` index nudges the pick forward so the same caption never repeats twice.
 */
export function pickCamLine(pool: string[], key: string, last?: string | null): string {
  if (pool.length === 0) return '';
  let i = hashKey(key) % pool.length;
  if (pool.length > 1) {
    let guard = 0;
    while (pool[i] === last && guard < pool.length) {
      i = (i + 1) % pool.length;
      guard++;
    }
  }
  return pool[i];
}

/**
 * Manager cam: 1 = winning big (ecstatic) ... 5 = losing 4+ (apocalyptic).
 * 6 = relaxed FT win smile, 7 = worried-but-safe loss (no touchline panic).
 */
export function camTier(diff: number, isHome: boolean, preMood: FansMood, ctx: CamContext = {}): number {
  if (ctx.finished && diff > 0) return 6;
  if (ctx.safe && diff < 0) return 7;
  let tier: number;
  if (diff >= 2) tier = 1;
  else if (diff === 1) tier = 2;
  else if (diff >= -1) tier = 3;
  else if (diff >= -3) tier = 4;
  else tier = 5;
  if ((preMood === 'HOSTILE' || preMood === 'BOILING') && diff <= 0 && isHome) tier = Math.min(5, tier + 1);
  return tier;
}

/**
 * Supporter cam blends Fans Mood with the live scoreline:
 * 1 = limbs everywhere, 2 = hopeful and loud, 3 = murmurs, 4 = boos, 5 = torches out,
 * 6 = sad but supportive (trailing while already mathematically safe).
 */
export function supporterTier(diff: number, preMood: FansMood, safe = false): number {
  if (safe && diff < 0) return 6;
  let base: number;
  if (diff >= 2) base = 1;
  else if (diff === 1) base = 2;
  else if (diff === 0) base = 3;
  else if (diff === -1) base = 4;
  else base = 5;
  let offset: number;
  switch (preMood) {
    case 'CALM':
    case 'RESTLESS':
      offset = -1;
      break;
    case 'TENSE':
      offset = 0;
      break;
    case 'HOSTILE':
      offset = diff >= 2 ? -1 : diff === 1 ? 0 : 1;
      break;
    case 'BOILING':
      offset = diff >= 2 ? 0 : diff === 1 ? 1 : 2;
      break;
  }
  return Math.max(1, Math.min(5, base + offset));
}

export const SUPPORTER_CAPTIONS = [
  'LIMBS EVERYWHERE',
  'HOPEFUL AND LOUD',
  'MURMURS AND FOLDED ARMS',
  'BOOS ECHOING',
  'TORCHES OUT — SACK THE BOARD!',
  'SAD BUT SUPPORTIVE',
];

/**
 * Manager Cam moment states: the reaction pools keyed by scoreline band, half-time, stoppage
 * time and FT verdict. A moment is a stable "scene" the cam holds until the scoreline, clock
 * phase or match status actually changes.
 */
export type ManagerCamState =
  | 'WIN_BIG'
  | 'WIN_ONE'
  | 'DRAW'
  | 'LOSE_ONE'
  | 'LOSE_BIG'
  | 'LOSE_ONE_SAFE'
  | 'LOSE_BIG_SAFE'
  | 'LATE_WIN'
  | 'LATE_DRAW'
  | 'LATE_LOSE'
  | 'HT_WIN'
  | 'HT_DRAW'
  | 'HT_LOSE'
  | 'HT_LOSE_SAFE'
  | 'FT_WIN'
  | 'FT_DRAW'
  | 'FT_LOSE_SAFE'
  | 'FT_LOSE';

/** Picks the Manager Cam moment from the live scoreline, clock phase and safety. */
export function managerCamState(diff: number, ctx: CamContext = {}): ManagerCamState {
  const late = !ctx.finished && (ctx.minute ?? 0) >= LATE_DRAMA_MINUTE;
  if (ctx.finished) {
    if (diff > 0) return 'FT_WIN';
    if (diff === 0) return 'FT_DRAW';
    return ctx.safe ? 'FT_LOSE_SAFE' : 'FT_LOSE';
  }
  if (ctx.halfTime) {
    if (diff > 0) return 'HT_WIN';
    if (diff === 0) return 'HT_DRAW';
    return ctx.safe ? 'HT_LOSE_SAFE' : 'HT_LOSE';
  }
  if (diff >= 2) return 'WIN_BIG';
  if (diff === 1) return late ? 'LATE_WIN' : 'WIN_ONE';
  if (diff === 0) return late ? 'LATE_DRAW' : 'DRAW';
  if (diff === -1) return ctx.safe ? 'LOSE_ONE_SAFE' : late ? 'LATE_LOSE' : 'LOSE_ONE';
  if (ctx.safe) return 'LOSE_BIG_SAFE';
  return late ? 'LATE_LOSE' : 'LOSE_BIG';
}

export const MANAGER_CAPTIONS: Record<ManagerCamState, string[]> = {
  WIN_BIG: [
    'PURE MASTERCLASS',
    'AURA',
    'TOTAL DOMINANCE',
    'THIS IS FOOTBALL HERITAGE',
    'LIKE MEN POSSESSED',
    'THE BOARD CAN RELAX',
  ],
  WIN_ONE: [
    'HOLD THAT LINE',
    'AURA',
    'ONE GOAL IS ENOUGH',
    'DISCIPLINE AND DESIRE',
    'KEEP IT TIGHT',
    'WE HAVE THE EDGE',
  ],
  DRAW: [
    'STILL ALL TO PLAY FOR',
    'WHO TAUGHT YOU TO MARK?',
    'SOMETHING HAS TO CHANGE',
    'LEVEL — FOR NOW',
    'GET THE NEXT GOAL',
    'SHARPEN UP',
  ],
  LOSE_ONE: [
    'OH GOD NO',
    "DON'T PANIC. YET.",
    'WE CAN TURN THIS',
    'FIND ME A DEFENDER',
    'WAKE UP BACK THERE',
    'ONE GOAL AND WE ARE BACK IN IT',
  ],
  LOSE_BIG: [
    'CALL AN AMBULANCE',
    'WHO TAUGHT YOU TO MARK?',
    'THIS IS UNACCEPTABLE',
    'I HAVE SEEN ENOUGH',
    'OH GOD NO',
    'GET ME A DEFENDER NOW',
  ],
  LOSE_ONE_SAFE: [
    'DISAPPOINTED, NOT SCARED',
    "PRIDE HURTS, SURVIVAL DOESN'T",
    'NOTHING RIDING ON THIS',
    'SAFE AND STILL LOSING',
    'CALM DOWN AND PLAY',
  ],
  LOSE_BIG_SAFE: [
    'DISAPPOINTED, NOT SCARED',
    'SAFE BUT SHAMEFUL',
    'WE WILL TALK ON MONDAY',
    'PRIDE TAKES A HIT',
    'SURVIVAL IS WHAT MATTERS',
  ],
  LATE_WIN: [
    'BLOW THE WHISTLE',
    'FOUR MORE MINUTES',
    'HOLD ON TO IT',
    'CONCENTRATE. CONCENTRATE.',
    'AURA',
    'DONT GIVE IT AWAY NOW',
  ],
  LATE_DRAW: [
    'SOMEBODY SHOOT',
    'WE NEED A GOAL NOW',
    'BLOW THE WHISTLE',
    'GET IT FORWARD',
    'ONE LAST ATTACK',
    'KEEP IT ALIVE',
  ],
  LATE_LOSE: [
    'WHERE IS THE TIME GOING',
    'BLOW THE WHISTLE',
    'GET IT FORWARD',
    'WE NEED A MIRACLE',
    'CALL AN AMBULANCE',
    'PUSH UP. EVERYONE UP.',
  ],
  HT_WIN: [
    'GOOD HALF. NOW DO IT AGAIN.',
    'TEA AND COMPLIMENTS',
    'ONE HALF FROM PERFECTION',
    'KEEP IT TIGHT AFTER THE BREAK',
    'THEY CAN HEAR ME FROM HERE',
  ],
  HT_DRAW: [
    'TALKING POINTS. LOTS OF THEM.',
    'LEVEL. NOW WIN THE SECOND HALF.',
    'CUP OF TEA AND A ROLLOCKING',
    'WHO TAUGHT YOU TO MARK?',
    'RESET AND GO AGAIN',
  ],
  HT_LOSE: [
    'I WILL KEEP IT SHORT.',
    'NOT GOOD ENOUGH. NOT CLOSE.',
    'SOMETHING HAS TO CHANGE AT THE BREAK',
    'THIS IS UNACCEPTABLE',
    'FIND ME A DEFENDER AT HALF TIME',
  ],
  HT_LOSE_SAFE: [
    'DISAPPOINTED, NOT SCARED',
    'NO PANIC. WE ARE SAFE.',
    'FIX IT QUIETLY AT THE BREAK',
    'PRIDE HURTS AT HALF TIME',
  ],
  FT_WIN: [
    'AURA',
    'PURE MASTERCLASS',
    'THREE POINTS IN THE BAG',
    'DRINK IT IN',
    'THAT IS A PROPER SHIFT',
    'HIDE THE BOARD REPORT',
  ],
  FT_DRAW: [
    'A POINT. JUST ONE.',
    'TWO POINTS DROPPED',
    'LEVEL AT THE FINAL WHISTLE',
    'NOT A LOT, BUT IT IS A POINT',
    'WE WILL TAKE THAT. PROBABLY.',
  ],
  FT_LOSE_SAFE: [
    'DISAPPOINTED, NOT SCARED',
    'CHIN UP — WE ARE SAFE',
    'SURVIVAL IS WHAT MATTERS',
    'A BAD DAY, NOT A FATAL ONE',
    'SHAKE HANDS AND MOVE ON',
  ],
  FT_LOSE: [
    'OH GOD NO',
    'CALL AN AMBULANCE',
    'THAT COULD COST US EVERYTHING',
    'NOBODY SPEAK. JUST GET ON THE COACH.',
    'THIS IS GRAVE',
    'SOMETHING MUST CHANGE',
  ],
};

/** Manager Cam visual poses: expression + accessory variant inside each moment. */
export type ManagerPose =
  // winning
  | 'shades'
  | 'fistpump'
  | 'crossed'
  | 'point'
  // drawing / general play
  | 'clipboard'
  | 'hips'
  | 'shout'
  // losing
  | 'temples'
  | 'rant'
  | 'headclutch'
  // relegation-safe toned down
  | 'calm'
  | 'quietclap'
  // full time
  | 'ft-grin'
  | 'relief'
  | 'salute'
  | 'ft-shrug'
  | 'ft-calm'
  | 'ft-grimace';

/**
 * Manager poses allowed inside each moment. The moment sets the mood (winning, drawing, losing,
 * safe, stoppage, HT, FT) and the pose rotates inside it so one expression never repeats.
 */
export const MANAGER_MOMENT_POSES: Record<ManagerCamState, ManagerPose[]> = {
  WIN_BIG: ['shades', 'fistpump', 'crossed'],
  WIN_ONE: ['point', 'fistpump', 'shades'],
  DRAW: ['clipboard', 'hips', 'shout'],
  LOSE_ONE: ['temples', 'rant', 'headclutch'],
  LOSE_BIG: ['headclutch', 'rant', 'temples'],
  LOSE_ONE_SAFE: ['calm', 'quietclap', 'hips'],
  LOSE_BIG_SAFE: ['calm', 'quietclap', 'clipboard'],
  LATE_WIN: ['point', 'shades', 'fistpump'],
  LATE_DRAW: ['shout', 'clipboard', 'hips'],
  LATE_LOSE: ['temples', 'rant', 'headclutch'],
  HT_WIN: ['crossed', 'shades', 'quietclap'],
  HT_DRAW: ['clipboard', 'hips', 'shout'],
  HT_LOSE: ['temples', 'rant', 'headclutch'],
  HT_LOSE_SAFE: ['calm', 'quietclap', 'clipboard'],
  FT_WIN: ['ft-grin', 'relief', 'salute'],
  FT_DRAW: ['ft-shrug', 'quietclap', 'calm'],
  FT_LOSE_SAFE: ['ft-calm', 'relief', 'calm'],
  FT_LOSE: ['ft-grimace', 'temples', 'headclutch'],
};

/** Deterministic Manager pose pick inside a moment pool, dodging the previous pose. */
export function pickManagerPose(moment: ManagerCamState, key: string, last?: ManagerPose | null): ManagerPose {
  const pool = MANAGER_MOMENT_POSES[moment];
  let i = hashKey(key) % pool.length;
  if (pool.length > 1) {
    let guard = 0;
    while (pool[i] === last && guard < pool.length) {
      i = (i + 1) % pool.length;
      guard++;
    }
  }
  return pool[i];
}

type FanPose = 'up' | 'clap' | 'fold' | 'back' | 'torch' | 'fork';
type FanMotion = 'bounce' | 'sway' | null;

const CROWD_SHIRTS = ['#c00000', '#ffffff', '#000080', '#c00000', '#2e6b2e', '#c08000', '#c00000', '#e0e0e0'];
const CROWD_SKINS = ['#f0c090', '#c08050', '#8d5524', '#e8b384', '#5a3a20'];

/** One blocky silhouette in a packed terrace row. `base` is the bottom of the torso. */
function terraceFan(x: number, base: number, i: number, pose: FanPose, motion: FanMotion): string {
  const shirt = pose === 'torch' || pose === 'fork' ? '#5a0000' : CROWD_SHIRTS[i % CROWD_SHIRTS.length];
  const skin = CROWD_SKINS[(i * 3) % CROWD_SKINS.length];
  const p: string[] = [];
  p.push(`<rect x="${x - 5}" y="${base - 12}" width="10" height="12" fill="${shirt}" stroke="#000" stroke-width="0.6"/>`);
  const back = pose === 'back';
  p.push(`<circle cx="${x}" cy="${base - 16.5}" r="4" fill="${back ? '#1b1b28' : skin}" stroke="#000" stroke-width="0.6"/>`);
  if (!back) {
    p.push(`<rect x="${x - 2.2}" y="${base - 17.6}" width="1.4" height="1.4" fill="#000"/>`);
    p.push(`<rect x="${x + 0.8}" y="${base - 17.6}" width="1.4" height="1.4" fill="#000"/>`);
  }
  if (pose === 'up') {
    p.push(`<path d="M${x - 5} ${base - 9} L${x - 9} ${base - 20}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<path d="M${x + 5} ${base - 9} L${x + 9} ${base - 20}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<circle cx="${x - 9}" cy="${base - 21}" r="2" fill="${skin}"/>`);
    p.push(`<circle cx="${x + 9}" cy="${base - 21}" r="2" fill="${skin}"/>`);
    p.push(`<rect x="${x - 7}" y="${base - 23}" width="14" height="3" fill="#ffffff" stroke="#000" stroke-width="0.5"/>`);
    p.push(`<rect x="${x - 7}" y="${base - 23}" width="3.5" height="3" fill="${shirt}" stroke="#000" stroke-width="0.5"/>`);
  } else if (pose === 'clap') {
    p.push(`<path d="M${x - 5} ${base - 9} L${x - 2.5} ${base - 15}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<path d="M${x + 5} ${base - 9} L${x + 2.5} ${base - 15}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<path d="M${x - 6} ${base - 9} Q${x} ${base - 6.5} ${x + 6} ${base - 9}" stroke="#ffffff" stroke-width="2.2" fill="none"/>`);
  } else if (pose === 'fold') {
    p.push(`<path d="M${x - 5} ${base - 10} L${x + 4} ${base - 5}" stroke="${shirt}" stroke-width="2.6"/>`);
    p.push(`<path d="M${x + 5} ${base - 10} L${x - 4} ${base - 5}" stroke="${shirt}" stroke-width="2.6"/>`);
    p.push(`<rect x="${x - 5}" y="${base - 11}" width="10" height="2" fill="#ffffff" opacity="0.7"/>`);
  } else if (pose === 'back') {
    p.push(`<rect x="${x - 5}" y="${base - 9}" width="10" height="2" fill="#ffffff" opacity="0.7"/>`);
    p.push(`<text x="${x}" y="${base - 2.5}" font-size="5" text-anchor="middle" fill="#ffffff" font-family="Courier New, monospace">7</text>`);
  } else if (pose === 'torch') {
    p.push(`<path d="M${x - 5} ${base - 9} L${x - 8} ${base - 19}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<circle cx="${x - 8}" cy="${base - 20}" r="2" fill="${skin}"/>`);
    p.push(`<path d="M${x + 4} ${base - 9} L${x + 8} ${base - 17}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<line x1="${x + 8}" y1="${base - 17}" x2="${x + 9}" y2="${base - 27}" stroke="#804000" stroke-width="1.8"/>`);
    p.push(`<polygon class="flame" points="${x + 5},${base - 27} ${x + 9},${base - 35} ${x + 13},${base - 27}" fill="#ff8000"/>`);
    p.push(`<polygon class="flame" points="${x + 7},${base - 27} ${x + 9},${base - 32} ${x + 11},${base - 27}" fill="#ffff00"/>`);
  } else {
    p.push(`<path d="M${x - 5} ${base - 9} L${x - 2} ${base - 15}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<path d="M${x + 4} ${base - 9} L${x + 8} ${base - 17}" stroke="${shirt}" stroke-width="3"/>`);
    p.push(`<line x1="${x + 8}" y1="${base - 17}" x2="${x + 11}" y2="${base - 33}" stroke="#a06020" stroke-width="1.5"/>`);
    p.push(`<path d="M${x + 8.4} ${base - 33} L${x + 9.4} ${base - 37} L${x + 11} ${base - 33} L${x + 12.6} ${base - 37} L${x + 13.6} ${base - 33}" stroke="#c0c0c0" stroke-width="1.2" fill="none"/>`);
  }
  const cls = motion === 'bounce' ? ' class="fan-bounce"' : motion === 'sway' ? ' class="fan-sway"' : '';
  const delay = motion ? ` style="animation-delay:-${((i % 7) * 0.11).toFixed(2)}s"` : '';
  return `<g${cls}${delay}>${p.join('')}</g>`;
}

/** A full row of fans across the 160-wide stand. */
function terraceRow(base: number, count: number, pose: (i: number) => FanPose, motion: FanMotion): string {
  const step = 160 / count;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = Math.round(step * (i + 0.5) * 10) / 10;
    out.push(terraceFan(x, base, i + base, pose(i), motion));
  }
  return out.join('');
}

const STAND_BG =
  '<rect width="160" height="100" fill="#0b1d3a"/>' +
  '<rect y="30" width="160" height="70" fill="#12305e"/>' +
  '<circle cx="10" cy="12" r="4" fill="#fff6b0" opacity="0.8"/>' +
  '<circle cx="150" cy="12" r="4" fill="#fff6b0" opacity="0.8"/>' +
  '<rect y="30" width="160" height="2" fill="#2a5a9e"/>' +
  '<rect y="46" width="160" height="1" fill="#1c3d6e"/>' +
  '<rect y="62" width="160" height="1" fill="#1c3d6e"/>' +
  '<rect y="79" width="160" height="21" fill="#0e2444"/>' +
  '<rect y="79" width="160" height="2" fill="#2a5a9e"/>';

function confetti(x: number, y: number, color: string, rot: number): string {
  return `<rect x="${x}" y="${y}" width="4" height="4" fill="${color}" transform="rotate(${rot} ${x} ${y})"/>`;
}

function flagSvg(x: number, base: number, color: string): string {
  return `<line x1="${x}" y1="${base}" x2="${x}" y2="${base - 32}" stroke="#c0c0c0" stroke-width="1.5"/>` +
    `<polygon points="${x},${base - 32} ${x + 16},${base - 27} ${x},${base - 22}" fill="${color}" stroke="#000" stroke-width="0.6"/>`;
}

function bannerSvg(x: number, y: number, w: number, text: string, fill: string, color: string, size: number): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${size + 6}" fill="${fill}" stroke="#000" stroke-width="0.8"/>` +
    `<text x="${x + w / 2}" y="${y + size + 0.5}" font-size="${size}" text-anchor="middle" font-weight="bold" fill="${color}" font-family="Arial, sans-serif">${text}</text>`;
}

export function supportersCamSvg(tier: number): string {
  let inner = '';
  if (tier <= 1) {
    inner =
      confetti(16, 8, '#ffff00', 20) + confetti(34, 16, '#ff4040', 40) + confetti(58, 6, '#00e0ff', 10) +
      confetti(80, 18, '#ffffff', 30) + confetti(104, 8, '#ffff00', 50) + confetti(126, 16, '#ff4040', 15) +
      confetti(142, 8, '#00e0ff', 35) + confetti(24, 24, '#ffffff', 25) + confetti(134, 24, '#ffff00', 45) +
      flagSvg(4, 46, '#ff4040') + flagSvg(138, 48, '#ffff00') +
      bannerSvg(46, 5, 68, 'LIMBS!', '#ffffff', '#c00000', 10) +
      terraceRow(52, 9, () => 'up', 'bounce') +
      terraceRow(68, 10, (i) => (i % 2 === 0 ? 'up' : 'clap'), 'bounce') +
      terraceRow(84, 9, () => 'up', 'bounce');
  } else if (tier === 2) {
    inner =
      flagSvg(4, 48, '#c00000') + flagSvg(138, 46, '#ffffff') +
      bannerSvg(38, 5, 84, 'KEEP THE FAITH', '#ffffff', '#000080', 8) +
      terraceRow(52, 9, (i) => (i % 3 === 0 ? 'up' : 'clap'), 'sway') +
      terraceRow(68, 10, (i) => (i % 4 === 0 ? 'up' : 'clap'), 'sway') +
      terraceRow(84, 9, () => 'clap', 'sway');
  } else if (tier === 3) {
    inner =
      bannerSvg(42, 6, 76, 'SORT IT OUT', '#dfdfdf', '#000000', 8) +
      terraceRow(52, 9, () => 'fold', null) +
      terraceRow(68, 10, () => 'fold', null) +
      terraceRow(84, 9, () => 'fold', null) +
      '<text x="26" y="40" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">hmm</text>' +
      '<text x="112" y="42" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">hmm</text>';
  } else if (tier === 4) {
    inner =
      bannerSvg(28, 4, 104, 'OUT! OUT!', '#ffffff', '#c00000', 14) +
      terraceRow(52, 9, () => 'back', 'sway') +
      terraceRow(68, 10, () => 'back', 'sway') +
      terraceRow(84, 9, () => 'back', 'sway') +
      '<text x="22" y="42" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">boo</text>' +
      '<text x="118" y="42" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">boo</text>';
  } else if (tier === 5) {
    inner =
      '<rect class="torch-glow" x="0" y="22" width="160" height="78" fill="#ff6000" opacity="0.24"/>' +
      bannerSvg(22, 2, 116, 'SACK THE BOARD!', '#000000', '#ffd000', 10) +
      terraceRow(52, 9, (i) => (i % 2 === 0 ? 'torch' : 'fork'), 'sway') +
      terraceRow(68, 10, (i) => (i % 3 === 0 ? 'fork' : 'torch'), 'sway') +
      terraceRow(84, 9, (i) => (i % 2 === 0 ? 'torch' : 'fork'), 'sway');
  } else {
    // Sad but supportive: already safe, so no torches — just quiet faith.
    inner =
      bannerSvg(30, 6, 100, 'STILL WITH YOU', '#dfdfdf', '#000080', 8) +
      terraceRow(52, 9, (i) => (i % 3 === 0 ? 'clap' : 'fold'), null) +
      terraceRow(68, 10, (i) => (i % 4 === 0 ? 'clap' : 'fold'), null) +
      terraceRow(84, 9, () => 'fold', null) +
      '<text x="18" y="42" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">safe now</text>' +
      '<text x="118" y="42" fill="#ffd0d0" font-size="8" font-family="Courier New, monospace">chin up</text>';
  }
  return `<svg class="cam-svg" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${STAND_BG}${inner}</svg>`;
}

/** Bench seat in the dugout: backrest, cushion, two legs. */
function dugoutSeat(x: number, y: number): string {
  return (
    `<rect x="${x}" y="${y}" width="24" height="6" fill="#0a3a6a" stroke="#000" stroke-width="0.8"/>` +
    `<rect x="${x}" y="${y + 7}" width="24" height="4" fill="#0d4a82" stroke="#000" stroke-width="0.8"/>` +
    `<rect x="${x + 2}" y="${y + 11}" width="2" height="8" fill="#6a6a6a"/>` +
    `<rect x="${x + 20}" y="${y + 11}" width="2" height="8" fill="#6a6a6a"/>`
  );
}

/** Dugout backdrop: floodlit stadium horizon, mown pitch, then bench seats behind the gaffer. */
const DUGOUT_BG =
  '<rect width="160" height="100" fill="#101c30"/>' +
  // floodlights over the far stand
  '<rect x="22" y="2" width="2" height="8" fill="#808080"/><circle cx="23" cy="2" r="2.6" fill="#fff6b0"/>' +
  '<rect x="136" y="2" width="2" height="8" fill="#808080"/><circle cx="137" cy="2" r="2.6" fill="#fff6b0"/>' +
  // distant stand silhouette with tiny crowd speckle
  '<rect x="0" y="10" width="160" height="16" fill="#1c2b47"/>' +
  '<rect x="0" y="10" width="160" height="2" fill="#2c4166"/>' +
  '<rect x="6" y="14" width="4" height="2" fill="#3a4f76"/><rect x="18" y="15" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="30" y="13" width="4" height="2" fill="#3a4f76"/><rect x="44" y="16" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="112" y="14" width="4" height="2" fill="#3a4f76"/><rect x="126" y="16" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="138" y="13" width="4" height="2" fill="#3a4f76"/><rect x="150" y="15" width="4" height="2" fill="#3a4f76"/>' +
  // advertising hoardings
  '<rect x="0" y="26" width="160" height="5" fill="#c0c0c0"/>' +
  '<rect x="10" y="27" width="22" height="3" fill="#000080"/><rect x="66" y="27" width="26" height="3" fill="#c00000"/>' +
  '<rect x="126" y="27" width="22" height="3" fill="#006000"/>' +
  // pitch with mowing stripes and the touchline
  '<rect x="0" y="31" width="160" height="37" fill="#1e5a1e"/>' +
  '<rect x="0" y="37" width="160" height="6" fill="#226322"/>' +
  '<rect x="0" y="49" width="160" height="6" fill="#226322"/>' +
  '<rect x="0" y="61" width="160" height="7" fill="#226322"/>' +
  '<rect x="0" y="31" width="160" height="1.5" fill="#e8f0e8" opacity="0.75"/>' +
  '<rect x="40" y="31" width="1" height="37" fill="#e8f0e8" opacity="0.4"/>' +
  // dugout roof beam, back wall, floor
  '<rect x="0" y="66" width="160" height="4" fill="#9a9a9a"/>' +
  '<rect x="0" y="70" width="160" height="2" fill="#5a5a5a"/>' +
  '<rect x="0" y="72" width="160" height="28" fill="#1d1d26"/>' +
  '<rect x="0" y="96" width="160" height="4" fill="#14141a"/>' +
  // bench seats either side of the manager
  dugoutSeat(2, 76) +
  dugoutSeat(28, 76) +
  dugoutSeat(108, 76) +
  dugoutSeat(134, 76) +
  '<rect x="0" y="72" width="3" height="28" fill="#6a6a6a"/>' +
  '<rect x="157" y="72" width="3" height="28" fill="#6a6a6a"/>';
const SUIT = '<rect x="58" y="60" width="44" height="40" fill="#2a2a3c" stroke="#000" stroke-width="1"/><rect x="73" y="60" width="14" height="40" fill="#e8e8e8" stroke="#000" stroke-width="1"/>';
const HAIR = '<path d="M63 36 Q80 16 97 36 L97 30 Q80 10 63 30 Z" fill="#3a2a1a"/>';

export const MGR_FACE = '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR;
const MGR_FACE_RED = '<circle cx="80" cy="42" r="17" fill="#ff5a4a" stroke="#000" stroke-width="1.5"/>' + HAIR;
const MGR_SHADES = '<rect x="67" y="37" width="11" height="8" fill="#000"/><rect x="82" y="37" width="11" height="8" fill="#000"/><rect x="78" y="39" width="4" height="2" fill="#000"/>';
const MGR_EYES = '<rect x="72" y="38" width="3" height="3" fill="#000"/><rect x="85" y="38" width="3" height="3" fill="#000"/>';
const MGR_EYES_HAPPY = '<path d="M70 39 Q73 35 76 39" stroke="#000" stroke-width="2.2" fill="none"/><path d="M84 39 Q87 35 90 39" stroke="#000" stroke-width="2.2" fill="none"/>';
const MGR_BROWS_ANGRY = '<path d="M66 34 L77 38" stroke="#000" stroke-width="2.4"/><path d="M94 34 L83 38" stroke="#000" stroke-width="2.4"/>';
const MGR_BROWS_WORRIED = '<path d="M66 35 L77 31" stroke="#000" stroke-width="2.2"/><path d="M94 35 L83 31" stroke="#000" stroke-width="2.2"/>';
const MGR_SMILE = '<path d="M68 49 Q80 62 92 49" stroke="#000" stroke-width="2.5" fill="none"/>';
const MGR_SMIRK = '<path d="M71 50 Q82 57 91 48" stroke="#000" stroke-width="2.2" fill="none"/>';
const MGR_FROWN = '<path d="M70 55 Q80 49 90 55" stroke="#000" stroke-width="2.4" fill="none"/>';
const MGR_OPEN = '<ellipse cx="80" cy="52" rx="6" ry="4.5" fill="#000"/><rect x="74" y="48" width="12" height="3" fill="#ffffff"/>';
const MGR_FLAT = '<path d="M71 51 L89 51" stroke="#000" stroke-width="2.2"/>';
const MGR_SWEAT = '<path d="M104 28 q3 4 0 8 q-3 -4 0 -8" fill="#60c0ff"/>';

export function managerCamSvg(pose: ManagerPose): string {
  return `<svg class="cam-svg" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${DUGOUT_BG}${managerPoseArt(pose)}</svg>`;
}

function managerPoseArt(pose: ManagerPose): string {
  switch (pose) {
    case 'shades':
      // Smug deal-with-it shades and a raised fist, aura radiating.
      return (
        '<circle cx="80" cy="42" r="26" fill="#ffff00" opacity="0.16"/>' +
        '<line x1="136" y1="28" x2="144" y2="20" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="130" y1="22" x2="132" y2="12" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="146" y1="36" x2="156" y2="34" stroke="#ffff00" stroke-width="2"/>' +
        SUIT + MGR_FACE + MGR_SHADES + MGR_SMIRK +
        '<path d="M102 66 L124 44" stroke="#2a2a3c" stroke-width="10"/>' +
        '<circle cx="127" cy="40" r="7" fill="#f0c090" stroke="#000" stroke-width="1.5"/>'
      );
    case 'fistpump':
      // Double fist pump.
      return (
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMILE +
        '<path d="M60 66 L48 50" stroke="#2a2a3c" stroke-width="9"/>' +
        '<circle cx="46" cy="46" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<path d="M100 66 L112 50" stroke="#2a2a3c" stroke-width="9"/>' +
        '<circle cx="114" cy="46" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<line x1="36" y1="34" x2="30" y2="28" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="126" y1="34" x2="132" y2="28" stroke="#ffff00" stroke-width="2"/>'
      );
    case 'crossed':
      // Arms crossed, quiet satisfaction.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_SMIRK +
        '<path d="M58 74 L102 78" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M102 74 L58 78" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="58" cy="74" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>'
      );
    case 'point':
      // Jabbing a finger at the pitch.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_FLAT +
        '<path d="M102 64 L124 74" stroke="#2a2a3c" stroke-width="9"/>' +
        '<circle cx="128" cy="76" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<line x1="132" y1="78" x2="142" y2="82" stroke="#f0c090" stroke-width="3"/>'
      );
    case 'clipboard':
      // Tactics clipboard glare.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_BROWS_ANGRY + MGR_FLAT +
        '<rect x="104" y="62" width="26" height="30" fill="#c8a060" stroke="#000" stroke-width="1"/>' +
        '<rect x="108" y="68" width="18" height="20" fill="#ffffff" stroke="#000" stroke-width="0.8"/>' +
        '<path d="M110 72 H124 M110 77 H122 M110 82 H126" stroke="#607080" stroke-width="1"/>' +
        '<path d="M100 68 L112 66" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M60 66 L48 74" stroke="#2a2a3c" stroke-width="8"/>'
      );
    case 'hips':
      // Hands on hips, watching.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_FLAT +
        '<path d="M58 64 L46 76 L58 82" stroke="#2a2a3c" stroke-width="8" fill="none"/>' +
        '<path d="M102 64 L114 76 L102 82" stroke="#2a2a3c" stroke-width="8" fill="none"/>' +
        '<circle cx="59" cy="82" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<circle cx="101" cy="82" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>'
      );
    case 'shout':
      // Cupped hands, bellowing instructions.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_BROWS_ANGRY + MGR_OPEN +
        '<path d="M60 68 L70 56" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M100 68 L90 56" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M64 52 q6 -4 12 0" stroke="#f0c090" stroke-width="4" fill="none"/>' +
        '<path d="M96 52 q-6 -4 -12 0" stroke="#f0c090" stroke-width="4" fill="none"/>'
      );
    case 'temples':
      // Rubbing his temples, sweat on the brow.
      return (
        SUIT + MGR_FACE + MGR_BROWS_WORRIED + MGR_FROWN +
        '<circle cx="73" cy="41" r="2.2" fill="#000"/><circle cx="87" cy="41" r="2.2" fill="#000"/>' +
        '<path d="M60 62 L68 40" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="70" cy="38" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<path d="M100 62 L92 40" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="90" cy="38" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        MGR_SWEAT
      );
    case 'rant':
      // Arms wide, red-faced touchline rant.
      return (
        SUIT + MGR_FACE_RED + MGR_BROWS_ANGRY + MGR_OPEN +
        '<path d="M58 64 L32 52" stroke="#2a2a3c" stroke-width="9"/>' +
        '<path d="M102 64 L128 52" stroke="#2a2a3c" stroke-width="9"/>' +
        '<circle cx="30" cy="51" r="5" fill="#ff5a4a" stroke="#000" stroke-width="1"/>' +
        '<circle cx="130" cy="51" r="5" fill="#ff5a4a" stroke="#000" stroke-width="1"/>' +
        '<line x1="22" y1="40" x2="10" y2="36" stroke="#ffffff" stroke-width="2"/>' +
        '<line x1="24" y1="34" x2="12" y2="26" stroke="#ffffff" stroke-width="2"/>' +
        '<line x1="138" y1="40" x2="150" y2="36" stroke="#ffffff" stroke-width="2"/>' +
        '<line x1="136" y1="34" x2="148" y2="26" stroke="#ffffff" stroke-width="2"/>'
      );
    case 'headclutch':
      // Both hands on his head, staring at the turf.
      return (
        SUIT + MGR_FACE + MGR_BROWS_WORRIED + MGR_FROWN +
        '<circle cx="73" cy="41" r="2.2" fill="#000"/><circle cx="87" cy="41" r="2.2" fill="#000"/>' +
        '<path d="M58 64 L62 34 L78 26" stroke="#2a2a3c" stroke-width="8" fill="none"/>' +
        '<path d="M102 64 L98 34 L82 26" stroke="#2a2a3c" stroke-width="8" fill="none"/>' +
        '<circle cx="78" cy="25" r="5.5" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<circle cx="82" cy="25" r="5.5" fill="#f0c090" stroke="#000" stroke-width="1"/>'
      );
    case 'calm':
      // Relegation-safe: arms crossed, unbothered.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_SMIRK +
        '<path d="M58 74 L102 78" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M102 74 L58 78" stroke="#2a2a3c" stroke-width="8"/>'
      );
    case 'quietclap':
      // Quiet, polite applause.
      return (
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMILE +
        '<path d="M60 68 L74 56" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M100 68 L86 56" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="80" cy="53" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>'
      );
    case 'ft-grin':
      // Full-time win: relaxed, smiling, aura radiating.
      return (
        '<circle cx="80" cy="42" r="26" fill="#ffff00" opacity="0.16"/>' +
        '<line x1="56" y1="22" x2="48" y2="14" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="104" y1="22" x2="112" y2="14" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="56" y1="62" x2="46" y2="66" stroke="#ffff00" stroke-width="2"/>' +
        '<line x1="104" y1="62" x2="114" y2="66" stroke="#ffff00" stroke-width="2"/>' +
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMILE +
        '<path d="M60 70 L64 88" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M100 70 L96 88" stroke="#2a2a3c" stroke-width="8"/>'
      );
    case 'relief':
      // Full-time relief: wiping the brow.
      return (
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMIRK +
        '<path d="M100 64 L108 40" stroke="#2a2a3c" stroke-width="8"/>' +
        '<rect x="100" y="28" width="14" height="8" fill="#ffffff" stroke="#000" stroke-width="1"/>' +
        '<path d="M60 70 L64 88" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M122 22 q3 6 0 9 q-3 -3 0 -9" fill="#60c0ff"/>'
      );
    case 'salute':
      // Full-time salute to the travelling end.
      return (
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMILE +
        '<path d="M100 64 L110 38" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="111" cy="34" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<path d="M60 70 L64 88" stroke="#2a2a3c" stroke-width="8"/>'
      );
    case 'ft-shrug':
      // Full-time draw: palms out, a point is a point.
      return (
        SUIT + MGR_FACE + MGR_EYES + MGR_FLAT +
        '<path d="M58 64 L44 70" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="42" cy="70" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
        '<path d="M102 64 L116 70" stroke="#2a2a3c" stroke-width="8"/>' +
        '<circle cx="118" cy="70" r="5" fill="#f0c090" stroke="#000" stroke-width="1"/>'
      );
    case 'ft-calm':
      // Full-time, safe: quiet smile, job done.
      return (
        SUIT + MGR_FACE + MGR_EYES_HAPPY + MGR_SMIRK +
        '<path d="M58 62 L61 86" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M102 62 L99 86" stroke="#2a2a3c" stroke-width="8"/>'
      );
    default:
      // Full-time defeat: worried and disappointed, not screaming.
      return (
        SUIT + MGR_FACE + MGR_BROWS_WORRIED + MGR_FROWN +
        '<circle cx="73" cy="40" r="2.4" fill="#000"/><circle cx="87" cy="40" r="2.4" fill="#000"/>' +
        '<path d="M58 62 L61 86" stroke="#2a2a3c" stroke-width="8"/>' +
        '<path d="M102 62 L99 86" stroke="#2a2a3c" stroke-width="8"/>' +
        MGR_SWEAT
      );
  }
}

// ---------------------------------------------------------------- mascot cam

export type MascotPose =
  // winning
  | 'shades'
  | 'scarf'
  | 'surge'
  | 'dance'
  | 'strut'
  | 'taunt'
  // drawing
  | 'megaphone'
  | 'cheer'
  | 'drum'
  | 'thumbs'
  // losing by one
  | 'shocked'
  | 'nervous'
  | 'clawbite'
  | 'stare'
  // losing by two or more
  | 'benchsit'
  | 'facepalm'
  | 'melt'
  | 'headhands'
  | 'sigh'
  // clock + full time
  | 'stoppage'
  | 'ft-win'
  | 'ft-draw'
  | 'ft-safe'
  | 'ft-loss';

/**
 * Dino poses allowed inside each Manager Cam moment. The moment decides the mood; the pose inside
 * it rotates deterministically so the mascot never repeats the same gag in the same scene.
 */
export const MASCOT_MOMENT_POSES: Record<ManagerCamState, MascotPose[]> = {
  WIN_BIG: ['surge', 'shades', 'taunt', 'scarf'],
  WIN_ONE: ['dance', 'strut', 'scarf', 'taunt'],
  DRAW: ['cheer', 'drum', 'megaphone', 'thumbs'],
  LOSE_ONE: ['nervous', 'clawbite', 'shocked', 'stare'],
  LOSE_BIG: ['facepalm', 'melt', 'headhands', 'benchsit', 'sigh'],
  LOSE_ONE_SAFE: ['nervous', 'shocked', 'thumbs', 'stare'],
  LOSE_BIG_SAFE: ['sigh', 'benchsit', 'thumbs', 'headhands'],
  LATE_WIN: ['surge', 'stoppage', 'shades', 'scarf'],
  LATE_DRAW: ['stoppage', 'megaphone', 'cheer', 'thumbs'],
  LATE_LOSE: ['stoppage', 'shocked', 'clawbite', 'facepalm'],
  HT_WIN: ['dance', 'strut', 'shades', 'thumbs'],
  HT_DRAW: ['drum', 'megaphone', 'cheer', 'thumbs'],
  HT_LOSE: ['nervous', 'stare', 'shocked', 'clawbite'],
  HT_LOSE_SAFE: ['thumbs', 'benchsit', 'sigh', 'stare'],
  FT_WIN: ['ft-win', 'shades', 'scarf', 'surge'],
  FT_DRAW: ['ft-draw', 'thumbs', 'megaphone', 'cheer'],
  FT_LOSE_SAFE: ['ft-safe', 'thumbs', 'benchsit', 'sigh'],
  FT_LOSE: ['ft-loss', 'benchsit', 'sigh', 'headhands'],
};

/** Deterministic Dino pose pick inside a moment pool, nudged forward to dodge the previous pose. */
export function pickMascotPose(moment: ManagerCamState, key: string, last?: MascotPose | null): MascotPose {
  const pool = MASCOT_MOMENT_POSES[moment];
  let i = hashKey(key) % pool.length;
  if (pool.length > 1) {
    let guard = 0;
    while (pool[i] === last && guard < pool.length) {
      i = (i + 1) % pool.length;
      guard++;
    }
  }
  return pool[i];
}

/** Default Dino pose for a scoreline/clock context (first pose of the active moment pool). */
export function mascotPose(diff: number, ctx: CamContext = {}): MascotPose {
  return MASCOT_MOMENT_POSES[managerCamState(diff, ctx)][0];
}

export const MASCOT_CAPTIONS: Record<MascotPose, string[]> = {
  shades: ['DEAL WITH IT, SAYS DINO', 'DINO PUTS HIS SHADES ON', 'SUNGLASSES AT DUSK', 'TOO COOL FOR THE AWAY END'],
  scarf: ['DINO WAVES THE SCARF', 'SCARF ALOFT IN THE PADDOCK', 'DINO WINDS UP THE FLAG', 'TWIRL IT, DINO'],
  megaphone: ['MEGAPHONE OUT, DINOSAUR LOUD', 'DINO LEADS THE CHANT', 'ONE MORE GOAL, BELLOWS DINO', 'DINO ON THE MEGAPHONE'],
  shocked: ['SHOCKED DINO EYES', 'DINO CANNOT BELIEVE THAT', 'EYES LIKE SAUCERS', 'DINO IN DISBELIEF'],
  benchsit: ['DINO SLUMPS ON THE BENCH', 'DINO SITS DOWN IN A HUFF', 'BENCH-SITTING DINOSAUR', 'DINO STEWS IN THE SEAT'],
  surge: ['DINO IS ON THE ROOF', 'DINO CANNOT BELIEVE IT', 'FULL DINO JUBILATION', 'DINO IS BOUNCING THE STAND'],
  dance: ['DINO IS DANCING', "DINO'S GOT MOVES", 'MASCOT MAMBO', 'DINO DOES THE DINOSAUR'],
  strut: ['DINO VICTORY STRUT', 'DINO OWNS THIS TOUCHLINE', 'STRUTTING SEASON', 'DINO PARADES PAST THE AWAY END'],
  taunt: ['DINO AIR GUITAR', 'DINO TAUNTS THE AWAY END', 'DINO PLAYS THE INVISIBLE SOLO', 'DINO POINTS AT THE SCOREBOARD'],
  cheer: ['RALLY THE CROWD', 'DINO WANTS A GOAL', 'ARMS UP, EVERYONE', 'DINO MILKS THE APPLAUSE'],
  drum: ['DINO BANGS THE DRUM', 'THUMP THUMP THUMP', 'DINO STARTS THE CHANT', 'DRUM SOLO ON THE CONCOURSE'],
  thumbs: ['NERVOUS THUMBS UP', 'DINO GIVES THE THUMBS UP', 'DINO SAYS: WE ARE FINE', 'KEEP THE FAITH, SAYS DINO'],
  nervous: ['NERVOUS PACE', 'DINO PACES THE TOUCHLINE', 'DINO IS SWEATING', 'PACE, PACE, PACE'],
  clawbite: ['DINO BITES HIS CLAWS', 'CLAWS IN THE MOUTH', 'DINO CHEWS A NAIL', 'DINO CAN BARELY WATCH'],
  stare: ['DINO STARES AT THE PITCH', 'DINO WILLS IT IN', 'NOT BLINKING, SAYS DINO', 'DINO LOCKED ON'],
  facepalm: ['DINO FACEPALM', 'DINO HAS SEEN ENOUGH', 'CLAW ON FACE, AGAIN', 'DINO COVERS HIS EYES'],
  melt: ['DINO MELTS INTO THE SEAT', 'DINO IS A PUDDLE OF COSTUME', 'SLIDING OFF THE SEAT', 'DINO DEFLATES'],
  headhands: ['DINO HEAD IN HANDS', 'DINO CANNOT LOOK', 'HANDS ON HEAD, TAIL ON FLOOR', 'DINO QUESTIONS EVERYTHING'],
  sigh: ['DINO LETS OUT A SIGH', 'BIG DINO BREATH', 'DINO RUBS HIS SNOUT', 'DINO SHRUGS AND SIGHS'],
  stoppage: ['DINO CHECKS THE CLOCK', 'STOPPAGE TIME NERVES', 'DINO POINTS AT HIS WATCH', 'DINO HIDES BEHIND HIS TAIL'],
  'ft-win': ['DINO DANCES HOME', 'DINO SALUTES THE FANS', 'DINO TAKES A BOW', 'DINO RINGS THE BELL'],
  'ft-draw': ['DINO SHRUGS IT OFF', 'DINO WANTED MORE', 'A POINT FOR THE DINO', 'DINO TAPS THE WATCH'],
  'ft-safe': ['JOB DONE, SAYS DINO', 'DINO SALUTES THE SURVIVAL', 'DINO WIPES HIS BROW', 'SAFE AND SMILING'],
  'ft-loss': ['DINO TRUDGES OFF', 'DINO HIDES THE COSTUME', 'SAD DINO, QUIET DINOSAUR', 'DINO HEADS FOR THE TEAM BUS'],
};

const DINO_BG =
  '<rect width="160" height="100" fill="#12203a"/>' +
  '<circle cx="24" cy="6" r="2.6" fill="#fff6b0"/><circle cx="136" cy="6" r="2.6" fill="#fff6b0"/>' +
  '<rect x="0" y="10" width="160" height="16" fill="#1c2b47"/>' +
  '<rect x="6" y="14" width="4" height="2" fill="#3a4f76"/><rect x="22" y="16" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="40" y="14" width="4" height="2" fill="#3a4f76"/><rect x="112" y="15" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="132" y="14" width="4" height="2" fill="#3a4f76"/><rect x="148" y="16" width="4" height="2" fill="#3a4f76"/>' +
  '<rect x="0" y="26" width="160" height="5" fill="#c0c0c0"/>' +
  '<rect x="8" y="27" width="24" height="3" fill="#000080"/><rect x="62" y="27" width="30" height="3" fill="#c00000"/>' +
  '<rect x="124" y="27" width="24" height="3" fill="#006000"/>' +
  '<rect x="0" y="31" width="160" height="69" fill="#1e5a1e"/>' +
  '<rect x="0" y="45" width="160" height="10" fill="#226322"/>' +
  '<rect x="0" y="70" width="160" height="10" fill="#226322"/>' +
  '<rect x="0" y="31" width="160" height="1.5" fill="#e8f0e8" opacity="0.75"/>';

const DINO_GREEN = '#3fa34a';
const DINO_DARK = '#2c7434';
const DINO_BELLY = '#cfe8a0';
const DINO_SHADOW = '<ellipse cx="80" cy="95" rx="26" ry="3.5" fill="#000000" opacity="0.28"/>';

/** Blocky Dino torso, belly, tail and dorsal spikes. */
function dinoTorso(): string {
  return (
    `<path d="M66 64 Q46 60 36 74 Q48 76 54 82 Q62 78 68 80 Z" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
    '<path d="M70 50 L66 42 L74 48 Z" fill="#f0c000" stroke="#000" stroke-width="0.7"/>' +
    '<path d="M87 48 L93 40 L96 49 Z" fill="#f0c000" stroke="#000" stroke-width="0.7"/>' +
    `<rect x="64" y="46" width="32" height="38" fill="${DINO_GREEN}" stroke="#000" stroke-width="1.2"/>` +
    `<rect x="73" y="56" width="14" height="26" fill="${DINO_BELLY}"/>`
  );
}

/** Blocky Dino head with a pose-specific mouth and eye. */
function dinoHead(mouth: string, eye: string): string {
  return (
    `<rect x="70" y="22" width="24" height="24" fill="${DINO_GREEN}" stroke="#000" stroke-width="1.2"/>` +
    `<rect x="86" y="32" width="18" height="12" fill="${DINO_GREEN}" stroke="#000" stroke-width="1.2"/>` +
    '<rect x="93" y="35" width="2" height="2" fill="#000"/>' +
    eye +
    mouth
  );
}

const DINO_EYE =
  '<rect x="77" y="26" width="7" height="7" fill="#ffffff" stroke="#000" stroke-width="0.8"/><rect x="79" y="28" width="3" height="3" fill="#000"/>';
const DINO_SMILE = '<rect x="88" y="41" width="14" height="2" fill="#000"/>';
const DINO_OPEN =
  '<rect x="88" y="39" width="14" height="6" fill="#300000" stroke="#000" stroke-width="1"/><rect x="88" y="39" width="14" height="2" fill="#ffffff"/>';
const DINO_WAVY = '<path d="M88 42 q3 -3 6 0 q3 3 6 0" stroke="#000" stroke-width="1.6" fill="none"/>';
const DINO_SHADES_EYE = '<rect x="74" y="25" width="16" height="8" fill="#000"/><rect x="90" y="28" width="3" height="2" fill="#000"/>';
const DINO_SMIRK = '<path d="M88 42 q6 2 14 -2" stroke="#000" stroke-width="1.8" fill="none"/>';
const DINO_SMALL_O = '<circle cx="95" cy="42" r="3" fill="#300000" stroke="#000" stroke-width="1"/>';
const DINO_EYES_WIDE = '<circle cx="80.5" cy="29.5" r="5" fill="#ffffff" stroke="#000" stroke-width="0.8"/><circle cx="80.5" cy="29.5" r="2" fill="#000"/>';

function dinoLegs(): string {
  return (
    `<rect x="67" y="84" width="9" height="10" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
    `<rect x="84" y="84" width="9" height="10" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
    `<rect x="64" y="92" width="14" height="4" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
    `<rect x="82" y="92" width="14" height="4" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>`
  );
}


export function mascotCamSvg(pose: MascotPose): string {
  let inner = '';
  if (pose === 'shades') {
    // Deal-with-it shades, arms folded, far too cool.
    inner =
      DINO_SHADOW +
      '<g class="mascot-shrug">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 60 L80 64" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 60 L80 64" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_SMIRK, DINO_SHADES_EYE) +
      '</g>' +
      '<line x1="30" y1="14" x2="44" y2="18" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="130" y1="14" x2="116" y2="18" stroke="#ffffff" stroke-width="2"/>';
  } else if (pose === 'scarf') {
    // Scarf/flag wave: long red scarf whirling overhead.
    inner =
      DINO_SHADOW +
      '<g class="mascot-hop">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M67 62 L60 42" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M93 62 L100 42" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      '<path class="mascot-wave" d="M60 42 Q44 34 30 40 Q44 44 52 36" stroke="#c00000" stroke-width="6" fill="none"/>' +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<path d="M100 42 Q116 34 130 40 Q116 44 108 36" stroke="#c00000" stroke-width="5" fill="none"/>' +
      '<text x="124" y="58" fill="#ffffff" font-size="8" font-family="Courier New, monospace">COYS</text>';
  } else if (pose === 'megaphone') {
    // Megaphone: bellowing the chant at the stand.
    inner =
      DINO_SHADOW +
      '<g class="mascot-drum">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 58 L86 46" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      '<polygon points="86,44 116,30 118,52 88,58" fill="#e8e8e8" stroke="#000" stroke-width="1.2"/>' +
      '<rect x="84" y="46" width="8" height="10" fill="#c00000" stroke="#000" stroke-width="1"/>' +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<text class="mascot-note" x="124" y="24" font-size="11" fill="#ffff00" font-family="Courier New, monospace">HEY!</text>';
  } else if (pose === 'shocked') {
    // Wide shocked eyes, claws up by the cheeks.
    inner =
      DINO_SHADOW +
      '<g class="mascot-hop">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 54 L56 38" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="50" y="30" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 54 L104 38" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="100" y="30" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_SMALL_O, DINO_EYES_WIDE) +
      '</g>' +
      '<line x1="118" y1="18" x2="128" y2="12" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="120" y1="24" x2="132" y2="26" stroke="#ffffff" stroke-width="2"/>';
  } else if (pose === 'benchsit') {
    // Slumped bench sit: tail curled over the seat, head down.
    inner =
      DINO_SHADOW +
      '<rect x="34" y="74" width="92" height="10" fill="#0a3a6a" stroke="#000" stroke-width="1"/>' +
      '<rect x="34" y="64" width="92" height="6" fill="#0d4a82" stroke="#000" stroke-width="1"/>' +
      '<g class="mascot-slump">' +
      dinoTorso() +
      `<path d="M66 80 L58 90" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M94 80 L102 90" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="66" y="86" width="12" height="6" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
      `<rect x="86" y="86" width="12" height="6" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<text x="18" y="26" fill="#ffffff" font-size="9" font-family="Courier New, monospace">hmph</text>';
  } else if (pose === 'surge') {
    // Winning by two or more: airborne celebration with a pair of flags.
    inner =
      DINO_SHADOW +
      '<g class="mascot-hop">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 54 L48 36" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="42" y="28" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 54 L112 36" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="108" y="28" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<line x1="30" y1="22" x2="18" y2="14" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="36" y1="12" x2="30" y2="2" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="130" y1="22" x2="142" y2="14" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="124" y1="12" x2="130" y2="2" stroke="#ffffff" stroke-width="2"/>' +
      '<rect x="48" y="8" width="4" height="4" fill="#ff4040"/><rect x="112" y="10" width="4" height="4" fill="#00e0ff"/>' +
      '<text class="mascot-note" x="12" y="40" font-size="11" fill="#ffff00" font-family="Courier New, monospace">&#9835;</text>';
  } else if (pose === 'dance') {
    // Winning: full dance routine, arms up and music in the air.
    inner =
      DINO_SHADOW +
      '<g class="mascot-dance">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 54 L50 40" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="44" y="32" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 54 L110 40" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="106" y="32" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<text class="mascot-note" x="16" y="34" font-size="12" fill="#ffff00" font-family="Courier New, monospace">&#9835;</text>' +
      '<text class="mascot-note" x="130" y="28" font-size="12" fill="#00ffff" font-family="Courier New, monospace">&#9834;</text>';
  } else if (pose === 'cheer') {
    // Drawing: rallying the crowd, both arms up.
    inner =
      DINO_SHADOW +
      '<g class="mascot-cheer">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 52 L48 46" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="40" y="38" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 52 L112 46" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="111" y="38" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<line x1="30" y1="30" x2="22" y2="24" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="130" y1="30" x2="138" y2="24" stroke="#ffff00" stroke-width="2"/>';
  } else if (pose === 'nervous') {
    // Losing by one: pacing the touchline, hands wrung, sweat on the brow.
    inner =
      DINO_SHADOW +
      '<g class="mascot-pace">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 60 L74 70" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 60 L86 70" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="71" y="68" width="18" height="8" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<path class="mascot-sweat" d="M104 22 q4 6 0 9 q-4 -3 0 -9" fill="#60c0ff"/>';
  } else if (pose === 'stoppage') {
    // Stoppage time: leaning out of the dugout, jabbing a claw at the watch.
    inner =
      DINO_SHADOW +
      '<g class="mascot-point">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 56 L54 40 L64 34" stroke="${DINO_GREEN}" stroke-width="6" fill="none"/>` +
      `<rect x="60" y="28" width="10" height="14" fill="#c0c0c0" stroke="#000" stroke-width="1"/>` +
      '<line x1="65" y1="35" x2="65" y2="30" stroke="#000" stroke-width="1.4"/>' +
      '<line x1="65" y1="35" x2="69" y2="37" stroke="#000" stroke-width="1.4"/>' +
      `<path d="M96 58 L108 66" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<text x="128" y="26" fill="#ffff00" font-size="11" font-family="Courier New, monospace">90&#39;+</text>' +
      '<path class="mascot-sweat" d="M62 18 q4 6 0 9 q-4 -3 0 -9" fill="#60c0ff"/>';
  } else if (pose === 'ft-win') {
    // Full-time win: both arms aloft, scarf waving, confetti over the pitch.
    inner =
      DINO_SHADOW +
      '<g class="mascot-hop">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 52 L48 38" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="42" y="30" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 52 L112 38" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="108" y="30" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<line x1="20" y1="16" x2="42" y2="20" stroke="#c00000" stroke-width="3"/>' +
      '<rect x="24" y="10" width="4" height="4" fill="#ffff00"/><rect x="52" y="6" width="4" height="4" fill="#00e0ff"/>' +
      '<rect x="96" y="8" width="4" height="4" fill="#ff4040"/><rect x="126" y="14" width="4" height="4" fill="#ffff00"/>' +
      '<text x="118" y="26" fill="#ffffff" font-size="9" font-weight="bold" font-family="Courier New, monospace">FT</text>';
  } else if (pose === 'ft-draw') {
    // Full-time draw: arms out, palms up — a point, not a lot.
    inner =
      DINO_SHADOW +
      '<g class="mascot-shrug">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 58 L46 62" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="38" y="58" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 58 L114 62" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="113" y="58" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<text x="118" y="26" fill="#ffffff" font-size="9" font-weight="bold" font-family="Courier New, monospace">FT</text>';
  } else if (pose === 'ft-loss') {
    // Full-time defeat: slumped shoulders, head down, rain cloud overhead.
    inner =
      DINO_SHADOW +
      '<g class="mascot-slump">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 62 L66 80" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 62 L94 80" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<rect x="98" y="8" width="26" height="10" fill="#808080" stroke="#000" stroke-width="1"/>' +
      '<line x1="102" y1="18" x2="100" y2="26" stroke="#60c0ff" stroke-width="1.5"/>' +
      '<line x1="110" y1="18" x2="108" y2="28" stroke="#60c0ff" stroke-width="1.5"/>' +
      '<line x1="118" y1="18" x2="116" y2="26" stroke="#60c0ff" stroke-width="1.5"/>' +
      '<text x="16" y="26" fill="#ffffff" font-size="9" font-weight="bold" font-family="Courier New, monospace">FT</text>';
  } else if (pose === 'strut') {
    // Victory strut: shoulder-first swagger along the touchline.
    inner =
      DINO_SHADOW +
      '<g class="mascot-strut">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 58 L50 66 L58 74" stroke="${DINO_GREEN}" stroke-width="6" fill="none"/>` +
      `<path d="M96 54 L112 46" stroke="${DINO_GREEN}" stroke-width="7"/>` +
      `<rect x="110" y="38" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<text class="mascot-note" x="16" y="30" font-size="11" fill="#ffff00" font-family="Courier New, monospace">&#9834;</text>' +
      '<rect x="128" y="16" width="4" height="4" fill="#00e0ff"/>';
  } else if (pose === 'taunt') {
    // Air guitar: head back, invisible solo aimed at the away end.
    inner =
      DINO_SHADOW +
      '<g class="mascot-hop">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 60 L46 52" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 60 L112 54" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      '<line x1="46" y1="52" x2="66" y2="62" stroke="#c00000" stroke-width="6"/>' +
      '<line x1="96" y1="60" x2="124" y2="44" stroke="#c00000" stroke-width="6"/>' +
      '<rect x="122" y="38" width="10" height="8" fill="#f0c000" stroke="#000" stroke-width="0.8"/>' +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<text class="mascot-note" x="14" y="36" font-size="12" fill="#ffff00" font-family="Courier New, monospace">&#9835;</text>' +
      '<text class="mascot-note" x="132" y="24" font-size="12" fill="#00ffff" font-family="Courier New, monospace">&#9834;</text>';
  } else if (pose === 'drum') {
    // Drum-banging: rallying the stand with a big bass drum.
    inner =
      DINO_SHADOW +
      '<g class="mascot-drum">' +
      dinoTorso() +
      dinoLegs() +
      '<rect x="60" y="62" width="40" height="18" fill="#c00000" stroke="#000" stroke-width="1.2"/>' +
      '<rect x="60" y="62" width="40" height="4" fill="#ffffff" stroke="#000" stroke-width="0.8"/>' +
      `<path d="M64 52 L54 66" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 52 L106 66" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      '<line x1="54" y1="66" x2="62" y2="74" stroke="#a06020" stroke-width="3"/>' +
      '<line x1="106" y1="66" x2="98" y2="74" stroke="#a06020" stroke-width="3"/>' +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<text class="mascot-note" x="18" y="32" font-size="10" fill="#ffff00" font-family="Courier New, monospace">BOOM</text>';
  } else if (pose === 'thumbs') {
    // Nervous thumbs-up: trying to look calm, not quite managing it.
    inner =
      DINO_SHADOW +
      '<g class="mascot-shrug">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M96 58 L112 46" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="108" y="34" width="10" height="10" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<rect x="111" y="27" width="5" height="8" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M64 58 L56 68" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<path class="mascot-sweat" d="M60 18 q4 6 0 9 q-4 -3 0 -9" fill="#60c0ff"/>';
  } else if (pose === 'clawbite') {
    // Losing by one: claws up at the mouth, chewing a nail.
    inner =
      DINO_SHADOW +
      '<g class="mascot-pace">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 56 L74 44" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 56 L86 44" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="72" y="36" width="16" height="8" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<text x="112" y="24" fill="#ffffff" font-size="9" font-family="Courier New, monospace">eek</text>';
  } else if (pose === 'stare') {
    // Losing by one: leaning out of the seat, staring a hole through the pitch.
    inner =
      DINO_SHADOW +
      '<g class="mascot-shrug">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 62 L58 74" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 62 L102 74" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<line x1="100" y1="34" x2="126" y2="30" stroke="#ffff00" stroke-width="1.5"/>' +
      '<line x1="100" y1="38" x2="124" y2="40" stroke="#ffff00" stroke-width="1.5"/>';
  } else if (pose === 'melt') {
    // Losing big: sliding out of the seat into a puddle of costume.
    inner =
      DINO_SHADOW +
      '<g class="mascot-melt" transform="translate(0,16)">' +
      dinoTorso() +
      `<path d="M64 62 L58 78" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 62 L102 78" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      `<ellipse cx="80" cy="90" rx="34" ry="6" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      '<text x="110" y="22" fill="#ffffff" font-size="9" font-family="Courier New, monospace">splat</text>';
  } else if (pose === 'headhands') {
    // Losing big: both claws clamped on the head.
    inner =
      DINO_SHADOW +
      '<g class="mascot-slump">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 54 L68 36 L80 30" stroke="${DINO_GREEN}" stroke-width="6" fill="none"/>` +
      `<path d="M96 54 L92 36 L80 30" stroke="${DINO_GREEN}" stroke-width="6" fill="none"/>` +
      dinoHead(DINO_WAVY, DINO_EYE) +
      '</g>' +
      '<text x="104" y="28" fill="#ffffff" font-size="10" font-family="Courier New, monospace">oh no</text>';
  } else if (pose === 'sigh') {
    // Losing big: head drops, a long breath out.
    inner =
      DINO_SHADOW +
      '<g class="mascot-slump">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 60 L60 74" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<path d="M96 60 L100 74" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      dinoHead(DINO_OPEN, DINO_EYE) +
      '</g>' +
      '<path class="mascot-sweat" d="M108 40 q8 2 12 -2" stroke="#dfe8ff" stroke-width="2" fill="none"/>' +
      '<path class="mascot-sweat" d="M110 46 q8 2 14 0" stroke="#dfe8ff" stroke-width="2" fill="none"/>';
  } else if (pose === 'ft-safe') {
    // Full time, safe: job done, brow wiped, quiet salute.
    inner =
      DINO_SHADOW +
      '<g class="mascot-cheer">' +
      dinoTorso() +
      dinoLegs() +
      `<path d="M64 56 L50 42" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="44" y="34" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      `<path d="M96 58 L108 50" stroke="${DINO_GREEN}" stroke-width="6"/>` +
      `<rect x="106" y="42" width="9" height="9" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      '</g>' +
      '<path class="mascot-sweat" d="M104 20 q4 6 0 9 q-4 -3 0 -9" fill="#60c0ff"/>' +
      '<text x="120" y="26" fill="#ffffff" font-size="9" font-weight="bold" font-family="Courier New, monospace">FT</text>';
  } else {
    // Losing by two or more: sat on the turf, face in hand.
    inner =
      DINO_SHADOW +
      `<rect x="84" y="84" width="20" height="9" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
      `<rect x="102" y="80" width="10" height="13" fill="${DINO_DARK}" stroke="#000" stroke-width="1"/>` +
      '<g class="mascot-facepalm" transform="translate(0,10)">' +
      dinoTorso() +
      `<path d="M64 58 L56 42 L72 34" stroke="${DINO_GREEN}" stroke-width="7" fill="none"/>` +
      dinoHead(DINO_SMILE, DINO_EYE) +
      `<rect x="74" y="24" width="15" height="13" fill="${DINO_GREEN}" stroke="#000" stroke-width="1"/>` +
      '</g>' +
      '<text x="102" y="24" fill="#ffffff" font-size="10" font-family="Courier New, monospace">...</text>';
  }
  return `<svg class="cam-svg" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${DINO_BG}${inner}</svg>`;
}


// ---------------------------------------------------------------- commentary booth

/** Dark CRT studio fill for the space flanking a booth avatar (scanlines + grid, no gradients). */
export function avatarBackdropSvg(id: string): string {
  return `<svg class="avatar-backdrop" viewBox="0 0 180 116" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <pattern id="${id}" width="18" height="18" patternUnits="userSpaceOnUse">
        <rect width="18" height="18" fill="#0a1526"/>
        <rect x="0" y="0" width="18" height="1" fill="#16263f"/>
        <rect x="0" y="9" width="18" height="1" fill="#101d31"/>
        <rect x="0" y="0" width="1" height="18" fill="#16263f"/>
      </pattern>
    </defs>
    <rect width="180" height="116" fill="url(#${id})"/>
    <rect x="0" y="0" width="180" height="8" fill="#04080f" opacity="0.6"/>
    <rect x="0" y="108" width="180" height="8" fill="#04080f" opacity="0.6"/>
    <rect x="0" y="0" width="180" height="116" fill="none" stroke="#1c3355" stroke-width="2"/>
  </svg>`;
}

/** Narrator (play-by-play): clean shirt, tie, specs, microphone. */
export function narratorHeadSvg(): string {
  return `<svg class="head-svg" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid meet">
    <rect width="120" height="120" fill="#0a1830"/>
    <rect y="98" width="120" height="22" fill="#132b52"/>
    <path d="M16 120 L26 92 Q60 78 94 92 L104 120 Z" fill="#22345c" stroke="#000" stroke-width="1.5"/>
    <path d="M50 84 L60 106 L70 84 Z" fill="#ffffff" stroke="#000" stroke-width="1"/>
    <rect x="57" y="86" width="6" height="26" fill="#c00000" stroke="#000" stroke-width="1"/>
    <rect x="52" y="72" width="16" height="14" fill="#e8b384" stroke="#000" stroke-width="1"/>
    <ellipse cx="60" cy="52" rx="26" ry="28" fill="#f0c090" stroke="#000" stroke-width="1.5"/>
    <path d="M34 44 Q60 12 86 44 L86 30 Q60 4 34 30 Z" fill="#3a2a1a" stroke="#000" stroke-width="1"/>
    <circle cx="48" cy="50" r="8" fill="#e8f0ff" stroke="#000" stroke-width="2"/>
    <circle cx="72" cy="50" r="8" fill="#e8f0ff" stroke="#000" stroke-width="2"/>
    <line x1="56" y1="50" x2="64" y2="50" stroke="#000" stroke-width="2"/>
    <circle cx="48" cy="51" r="2.6" fill="#000"/>
    <circle cx="72" cy="51" r="2.6" fill="#000"/>
    <path d="M39 40 L56 43" stroke="#000" stroke-width="2"/>
    <path d="M81 40 L64 43" stroke="#000" stroke-width="2"/>
    <path d="M60 52 L58 61 L63 61" stroke="#000" stroke-width="1.4" fill="none"/>
    <ellipse class="tv-mouth" cx="60" cy="69" rx="9" ry="5" fill="#400000" stroke="#000" stroke-width="1.5"/>
    <path d="M34 44 Q60 6 86 44" stroke="#101010" stroke-width="3" fill="none"/>
    <rect x="29" y="42" width="6" height="15" fill="#101010"/>
    <rect x="85" y="42" width="6" height="15" fill="#101010"/>
    <rect x="96" y="72" width="4" height="28" fill="#202020" transform="rotate(16 98 86)"/>
    <ellipse cx="103" cy="70" rx="5" ry="6.5" fill="#404040" stroke="#000" stroke-width="1"/>
  </svg>`;
}

/** Colour commentator: bald, moustache, loud jacket, mug of tea. */
export function colorHeadSvg(): string {
  return `<svg class="head-svg" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid meet">
    <rect width="120" height="120" fill="#1a1020"/>
    <rect y="98" width="120" height="22" fill="#2a1a30"/>
    <path d="M14 120 L25 92 Q60 78 95 92 L106 120 Z" fill="#b06010" stroke="#000" stroke-width="1.5"/>
    <path d="M30 96 L50 120 M42 90 L66 120 M58 88 L80 118 M74 90 L92 116" stroke="#7a3c06" stroke-width="3"/>
    <path d="M48 86 L60 99 L72 86 L66 82 L60 92 L54 82 Z" fill="#f0e0b0" stroke="#000" stroke-width="1"/>
    <rect x="52" y="72" width="16" height="16" fill="#d99a70" stroke="#000" stroke-width="1"/>
    <ellipse cx="60" cy="50" rx="25" ry="27" fill="#e8a878" stroke="#000" stroke-width="1.5"/>
    <path d="M40 34 Q60 24 80 34" stroke="#d99a70" stroke-width="2" fill="none" opacity="0.5"/>
    <circle cx="49" cy="46" r="3" fill="#000"/>
    <circle cx="71" cy="46" r="3" fill="#000"/>
    <path d="M40 38 L56 42" stroke="#000" stroke-width="2.4"/>
    <path d="M80 38 L64 42" stroke="#000" stroke-width="2.4"/>
    <path d="M59 52 L56 62 L63 62" stroke="#000" stroke-width="1.4" fill="none"/>
    <path d="M42 60 Q51 53 60 60 Q69 53 78 60 Q69 68 60 63 Q51 68 42 60 Z" fill="#5a4030" stroke="#000" stroke-width="1"/>
    <ellipse class="tv-mouth" cx="60" cy="70" rx="6" ry="4" fill="#400000" stroke="#000" stroke-width="1.2"/>
    <rect x="88" y="84" width="22" height="20" fill="#e8e8e8" stroke="#000" stroke-width="1.5"/>
    <rect x="88" y="84" width="22" height="5" fill="#703010"/>
    <path d="M88 90 Q79 92 79 98 Q79 104 88 104" stroke="#e8e8e8" stroke-width="3" fill="none"/>
  </svg>`;
}



/** Co-analyst: grey side-parted hair, square glasses, green blazer, headset and notebook. */
export function analystHeadSvg(): string {
  return `<svg class="head-svg" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid meet">
    <rect width="120" height="120" fill="#0c1c14"/>
    <rect y="98" width="120" height="22" fill="#16301f"/>
    <path d="M16 120 L26 92 Q60 78 94 92 L104 120 Z" fill="#1f4a2c" stroke="#000" stroke-width="1.5"/>
    <path d="M50 84 L60 106 L70 84 Z" fill="#f0ecd8" stroke="#000" stroke-width="1"/>
    <rect x="57" y="86" width="6" height="26" fill="#c8a000" stroke="#000" stroke-width="1"/>
    <rect x="52" y="72" width="16" height="14" fill="#c98f68" stroke="#000" stroke-width="1"/>
    <ellipse cx="60" cy="52" rx="25" ry="27" fill="#d9a07a" stroke="#000" stroke-width="1.5"/>
    <path d="M35 46 Q34 26 58 22 Q84 20 86 44 Q74 32 58 34 Q44 36 35 46 Z" fill="#b8b8b8" stroke="#000" stroke-width="1"/>
    <path d="M58 22 Q62 30 56 34" stroke="#8e8e8e" stroke-width="1.4" fill="none"/>
    <rect x="39" y="43" width="18" height="13" fill="#e8f0ff" stroke="#000" stroke-width="2"/>
    <rect x="63" y="43" width="18" height="13" fill="#e8f0ff" stroke="#000" stroke-width="2"/>
    <line x1="57" y1="48" x2="63" y2="48" stroke="#000" stroke-width="2"/>
    <rect x="46" y="48" width="4" height="3" fill="#000"/>
    <rect x="70" y="48" width="4" height="3" fill="#000"/>
    <path d="M41 40 L57 42" stroke="#000" stroke-width="2"/>
    <path d="M79 40 L63 42" stroke="#000" stroke-width="2"/>
    <path d="M60 54 L58 63 L63 63" stroke="#000" stroke-width="1.4" fill="none"/>
    <ellipse class="tv-mouth" cx="60" cy="72" rx="7" ry="4.5" fill="#400000" stroke="#000" stroke-width="1.4"/>
    <path d="M35 42 Q60 8 85 42" stroke="#101010" stroke-width="3" fill="none"/>
    <rect x="30" y="42" width="6" height="14" fill="#101010"/>
    <path d="M36 62 Q46 74 56 74" stroke="#101010" stroke-width="2" fill="none"/>
    <circle cx="57" cy="74" r="2.5" fill="#303030"/>
    <rect x="90" y="82" width="20" height="22" fill="#f4f0d8" stroke="#000" stroke-width="1.5"/>
    <path d="M93 88 H107 M93 93 H107 M93 98 H103" stroke="#607080" stroke-width="1.2"/>
  </svg>`;
}

export interface BoothLine {
  narrator: string;
  color: string;
  analyst: string;
}

function nth<T>(arr: T[], n: number): T {
  const i = ((n % arr.length) + arr.length) % arr.length;
  return arr[i];
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}\u2026`;
}

const NARRATOR_IDLE = [
  'Kick-off is moments away and the ground is filling up.',
  'Two sides desperate for points. One of them will be disappointed.',
  'The teams are lined up and the referee checks his watch.',
  'Ninety minutes of football, and a great deal of shouting.',
  'The ball is being knocked about in midfield. Not a lot of poetry.',
  'The full-backs are pushing on and the crowd likes what it sees.',
  'The referee waves play on and the tempo drops a notch.',
  'A scrappy spell. Lots of effort, very little craft.',
  'The manager is barking instructions at the edge of his box.',
  'The clock ticks towards the closing stages at this end.',
  'Both benches are up and shouting. It is that kind of afternoon.',
  'The ball is spending a worrying amount of time in the sky.',
];

const COLOR_IDLE = [
  'I have seen better sides in the car park.',
  'Long balls, cold hands, no ideas. Perfect.',
  'Somebody tell the midfield this is a relegation battle.',
  'They are playing like men who have never met the ball.',
  'You could knit a jumper in the time he took on that touch.',
  'Plenty of huff, not much puff. Story of their season.',
  'The midfield is a rumour at the moment.',
  'They need to put a foot on it before this gets away from them.',
  'He wants a foul. The referee wants his tea.',
  'That was a hopeful ball into a hopeless area.',
  'The crowd are getting twitchy. I can hear the seats folding.',
  'One good pass here and the whole mood changes.',
];

const COLOR_GOAL_FOR = [
  'Get in! The gaffer just lost ten years of stress.',
  'Now THAT is how you fight a relegation battle.',
  'The chairman smiled. First time since October.',
  'Write that down before he forgets how he did it.',
];

const COLOR_GOAL_AGAINST = [
  'What dreadful defending!',
  'Call an ambulance for the gaffer!',
  'You could drive a coach through that back line.',
  'He stood there like a disappointed bus stop.',
];

const COLOR_SAVE = [
  'He will be having nightmares about that one.',
  'The keeper read it. The keeper is not laughing.',
  'Two hands on it and he still made it look difficult.',
];

const COLOR_CHANCE = [
  'He is crazy trying to score from there!',
  'What dreadful defending!',
  'Row Z. That is where the ball lives now.',
  'The fans are getting angry!',
];

const COLOR_CARD = ['That is a booking and a half.', 'He gave the referee no choice at all.'];
const COLOR_RED = [
  'He is off. And the gaffer\u2019s job may have gone with him.',
  'Down to ten men. Call an ambulance for the gaffer!',
];
const COLOR_INJURY = ['Call an ambulance for the gaffer!', 'He went down like a man late for his tea.'];
const COLOR_PEN = ['They have given it! The referee has lost the plot.', 'A penalty for that? Even the sponsors are laughing.'];
const COLOR_WIN = ['That is a proper shift. Drink it in.', 'Three points. Hide the board report.'];
const COLOR_DRAW = ['A point. Not a lot, but it is a point.', 'Two points dropped, say the fans.'];
const COLOR_LOSS = ['Well. That was grim.', 'Nobody speak. Just get on the coach.'];

const ANALYST_IDLE = [
  'Watch the holding midfielder — he is dropping far too deep.',
  'Both full-backs are high, so the space is in behind them.',
  'They are pressing in twos and it is working for now.',
  'Set-piece routine looks well drilled, keep an eye on the back post.',
  'The back four is too flat — one ball over the top and they are gone.',
  'Legs are getting heavy in the middle of the park.',
  'Two banks of four now. They are settling for what they have.',
  'Every clearance is coming straight back. No out ball at all.',
];

const ANALYST_TACTICS = [
  'Tactically they are matching up in midfield, man for man.',
  'Watch the second phase — every knock-down is being fought for.',
  'A substitution would change the tempo of this half.',
  'Set-piece delivery has been the best part of this display.',
  'They need a foothold before this turns into a long afternoon.',
  'Compact shape, quick break. That is the plan from the bench.',
];

const ANALYST_GOAL_FOR = [
  'Textbook: the press won it high and they punished the mistake.',
  'That was worked on the training ground all week. Lovely stuff.',
  'Second phase from the corner — nobody picked up the runner.',
];

const ANALYST_GOAL_AGAINST = [
  'The line dropped too early and invited the cross.',
  'Lost the first header and never recovered the second ball.',
  'Fell asleep at the back post. Schoolboy stuff.',
];

const ANALYST_SAVE = [
  'Good positioning before the shot. He made it look simple.',
  'The wall did its job and the keeper did the rest.',
];

const ANALYST_CHANCE = [
  'One more touch and he is in there. He knew it too.',
  'Took it early — a yard closer and it is on target.',
  'Wasteful. The overlap was unmarked on the far side.',
];

const ANALYST_SETPIECE = [
  'He has to be careful now — one more and he walks.',
  'That is a free kick in a dangerous area. Everyone up for it.',
  'Referee had a clear view of that one, no complaints.',
];

const ANALYST_INJURY = [
  'He has been carrying that knock for ten minutes already.',
  'A forced change. That limits the options from the bench.',
];

const ANALYST_WIN = [
  'Full-time: three points, and the shape held up under pressure.',
  'Full-time: the press dropped off late, but the win is what counts.',
];

const ANALYST_DRAW = [
  'Full-time: two points dropped, and the midfield was overrun late.',
  'Full-time: a fair point on the balance of chances.',
];

const ANALYST_LOSS = [
  'Full-time: too many gaps between the lines all afternoon.',
  'Full-time: the set-pieces cost them, and the chase left holes.',
];

const MOOD_LINES: Record<FansMood, string[]> = {
  CALM: ['The mood is almost pleasant. Suspiciously so.'],
  RESTLESS: ['You can hear the murmuring. They have seen this before.'],
  TENSE: ['The crowd are waiting for the first mistake.'],
  HOSTILE: ['The fans are getting angry!', 'You can hear the boos from the boardroom.'],
  BOILING: ['They are burning an effigy of the formation.', 'The fans are getting angry! And then some!'],
};

/** Live speech-bubble script: what the booth is saying right now. */
export function boothLines(live: LiveMatch, playerSide: LiveSide, oppSide: LiveSide): BoothLine {
  const events = live.events;
  const n = events.length;
  const diff = playerSide.score - oppSide.score;
  const sideKey = playerSide === live.home ? 'home' : 'away';
  const last = [...events].reverse().find((e) => e.kind !== 'info' && e.kind !== 'sub');
  if (!last) {
    return { narrator: nth(NARRATOR_IDLE, n), color: nth(COLOR_IDLE, n), analyst: nth(ANALYST_IDLE, n) };
  }
  const clean = last.text.replace(/^\d+' /, '');
  const sentence = clean.split(/\.\s/)[0].replace(/\.$/, '');
  const narrator = `${sentence}${/[!?]$/.test(sentence) ? '' : '!'}`;
  let color: string;
  switch (last.kind) {
    case 'goal':
      color = nth(last.side === sideKey ? COLOR_GOAL_FOR : COLOR_GOAL_AGAINST, n);
      break;
    case 'save':
      color = nth(COLOR_SAVE, n);
      break;
    case 'chance':
      color = nth(COLOR_CHANCE, n);
      break;
    case 'card':
      color = nth(COLOR_CARD, n);
      break;
    case 'red':
      color = nth(COLOR_RED, n);
      break;
    case 'injury':
      color = nth(COLOR_INJURY, n);
      break;
    case 'pen':
      color = nth(COLOR_PEN, n);
      break;
    case 'whistle':
      color = diff > 0 ? nth(COLOR_WIN, n) : diff === 0 ? nth(COLOR_DRAW, n) : nth(COLOR_LOSS, n);
      break;
    default:
      color = nth(COLOR_IDLE, n);
  }
  let analyst: string;
  switch (last.kind) {
    case 'goal':
      analyst = nth(last.side === sideKey ? ANALYST_GOAL_FOR : ANALYST_GOAL_AGAINST, n);
      break;
    case 'save':
      analyst = nth(ANALYST_SAVE, n);
      break;
    case 'chance':
      analyst = nth(ANALYST_CHANCE, n);
      break;
    case 'card':
    case 'red':
    case 'pen':
      analyst = nth(ANALYST_SETPIECE, n);
      break;
    case 'injury':
      analyst = nth(ANALYST_INJURY, n);
      break;
    case 'whistle':
      analyst = diff > 0 ? nth(ANALYST_WIN, n) : diff === 0 ? nth(ANALYST_DRAW, n) : nth(ANALYST_LOSS, n);
      break;
    default:
      analyst = nth(ANALYST_IDLE, n);
  }
  const angry = (live.preMood === 'HOSTILE' || live.preMood === 'BOILING') && diff <= 0;
  if (angry && live.minute % 3 === 0) color = nth(MOOD_LINES[live.preMood], n);
  else if (!angry && live.minute % 11 === 0) color = nth(MOOD_LINES[live.preMood], n);
  return { narrator: clip(narrator, 130), color: clip(color, 110), analyst: clip(analyst, 110) };
}

/** Routine banter for the every-10-minutes booth update (`bucket` = Math.floor(minute / 10)). */
export function routineBoothLine(live: LiveMatch, playerSide: LiveSide, oppSide: LiveSide, bucket: number): BoothLine {
  const diff = playerSide.score - oppSide.score;
  const mood = live.preMood;
  let color = nth(COLOR_IDLE, bucket * 2 + 1);
  if (mood === 'HOSTILE' || mood === 'BOILING') {
    color = diff > 0 ? nth(COLOR_IDLE, bucket) : nth(MOOD_LINES[mood], bucket);
  } else if (mood === 'CALM' || mood === 'RESTLESS') {
    color = diff >= 0 ? nth(COLOR_IDLE, bucket + 1) : nth(COLOR_CHANCE, bucket);
  } else if (diff === 0 && bucket % 3 === 0) {
    color = nth(MOOD_LINES[mood], bucket);
  }
  return {
    narrator: clip(nth(NARRATOR_IDLE, bucket + 3), 130),
    color: clip(color, 110),
    analyst: clip(nth(ANALYST_TACTICS, bucket), 110),
  };
}

