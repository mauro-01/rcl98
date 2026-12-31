import type { FansMood, LiveMatch, LiveSide } from '../engine/types';

/** Match context that softens or overrides the live-scoreline cam tiers. */
export interface CamContext {
  /** Full time has been blown — reactions switch from touchline panic to verdict mood. */
  finished?: boolean;
  /** Club is already mathematically safe from relegation. */
  safe?: boolean;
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

export const MANAGER_CAPTIONS = [
  'PURE MASTERCLASS',
  'BLOW THE WHISTLE',
  'OH GOD NO',
  'WHO TAUGHT YOU TO MARK?',
  'CALL AN AMBULANCE',
  'AURA',
  'DISAPPOINTED, NOT SCARED',
];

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

export function managerCamSvg(tier: number): string {
  let inner = '';
  if (tier <= 1) {
    inner =
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<rect x="67" y="37" width="11" height="8" fill="#000"/><rect x="82" y="37" width="11" height="8" fill="#000"/><rect x="78" y="39" width="4" height="2" fill="#000"/>' +
      '<path d="M68 49 Q80 62 92 49" stroke="#000" stroke-width="2.5" fill="none"/>' +
      '<path d="M102 66 L124 44" stroke="#2a2a3c" stroke-width="10"/>' +
      '<circle cx="127" cy="40" r="7" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' +
      '<line x1="136" y1="28" x2="144" y2="20" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="130" y1="22" x2="132" y2="12" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="146" y1="36" x2="156" y2="34" stroke="#ffff00" stroke-width="2"/>';
  } else if (tier === 2) {
    inner =
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<rect x="72" y="38" width="3" height="3" fill="#000"/><rect x="85" y="38" width="3" height="3" fill="#000"/>' +
      '<path d="M72 50 Q76 54 80 50 Q84 46 88 50" stroke="#000" stroke-width="2" fill="none"/>' +
      '<path d="M60 68 L74 56" stroke="#2a2a3c" stroke-width="8"/><path d="M100 68 L86 56" stroke="#2a2a3c" stroke-width="8"/>' +
      '<circle cx="80" cy="53" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
      '<circle cx="36" cy="26" r="9" fill="#e8e8e8" stroke="#000" stroke-width="1"/>' +
      '<line x1="36" y1="26" x2="36" y2="19" stroke="#000" stroke-width="1.5"/><line x1="36" y1="26" x2="42" y2="29" stroke="#000" stroke-width="1.5"/>';
  } else if (tier === 3) {
    inner =
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<circle cx="73" cy="38" r="2.6" fill="#000"/><circle cx="87" cy="38" r="2.6" fill="#000"/>' +
      '<ellipse cx="80" cy="52" rx="4" ry="3" fill="#000"/>' +
      '<path d="M60 66 L54 36" stroke="#2a2a3c" stroke-width="8"/><circle cx="56" cy="32" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
      '<path d="M100 66 L106 36" stroke="#2a2a3c" stroke-width="8"/><circle cx="104" cy="32" r="6" fill="#f0c090" stroke="#000" stroke-width="1"/>' +
      '<path d="M64 26 q4 9 0 12 q-5 -3 0 -12" fill="#60c0ff"/>' +
      '<path d="M96 26 q4 9 0 12 q-5 -3 0 -12" fill="#60c0ff"/>' +
      '<path d="M80 18 q4 9 0 12 q-5 -3 0 -12" fill="#60c0ff"/>';
  } else if (tier === 4) {
    inner =
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#ff5a4a" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<circle cx="73" cy="40" r="2.4" fill="#000"/><circle cx="87" cy="40" r="2.4" fill="#000"/>' +
      '<path d="M66 34 L77 38" stroke="#000" stroke-width="2.4"/><path d="M94 34 L83 38" stroke="#000" stroke-width="2.4"/>' +
      '<ellipse cx="80" cy="53" rx="8" ry="5.5" fill="#000"/><rect x="74" y="48" width="12" height="3" fill="#ffffff"/>' +
      '<path d="M58 64 L32 52" stroke="#2a2a3c" stroke-width="9"/><path d="M102 64 L128 52" stroke="#2a2a3c" stroke-width="9"/>' +
      '<circle cx="30" cy="51" r="5" fill="#ff5a4a" stroke="#000" stroke-width="1"/><circle cx="130" cy="51" r="5" fill="#ff5a4a" stroke="#000" stroke-width="1"/>' +
      '<line x1="22" y1="40" x2="10" y2="36" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="24" y1="34" x2="12" y2="26" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="138" y1="40" x2="150" y2="36" stroke="#ffffff" stroke-width="2"/>' +
      '<line x1="136" y1="34" x2="148" y2="26" stroke="#ffffff" stroke-width="2"/>';
  } else if (tier === 6) {
    // Full-time win: relaxed, smiling, aura radiating.
    inner =
      '<circle cx="80" cy="42" r="26" fill="#ffff00" opacity="0.16"/>' +
      '<line x1="56" y1="22" x2="48" y2="14" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="104" y1="22" x2="112" y2="14" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="56" y1="62" x2="46" y2="66" stroke="#ffff00" stroke-width="2"/>' +
      '<line x1="104" y1="62" x2="114" y2="66" stroke="#ffff00" stroke-width="2"/>' +
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<path d="M70 39 Q73 35 76 39" stroke="#000" stroke-width="2.2" fill="none"/>' +
      '<path d="M84 39 Q87 35 90 39" stroke="#000" stroke-width="2.2" fill="none"/>' +
      '<path d="M69 49 Q80 60 91 49" stroke="#000" stroke-width="2.5" fill="none"/>' +
      '<path d="M60 70 L64 88" stroke="#2a2a3c" stroke-width="8"/>' +
      '<path d="M100 70 L96 88" stroke="#2a2a3c" stroke-width="8"/>';
  } else if (tier === 7) {
    // Trailing but mathematically safe: worried and disappointed, not screaming.
    inner =
      SUIT +
      '<circle cx="80" cy="42" r="17" fill="#f0c090" stroke="#000" stroke-width="1.5"/>' + HAIR +
      '<circle cx="73" cy="40" r="2.4" fill="#000"/><circle cx="87" cy="40" r="2.4" fill="#000"/>' +
      '<path d="M66 35 L77 31" stroke="#000" stroke-width="2.2"/>' +
      '<path d="M94 35 L83 31" stroke="#000" stroke-width="2.2"/>' +
      '<path d="M70 55 Q80 49 90 55" stroke="#000" stroke-width="2.4" fill="none"/>' +
      '<path d="M58 62 L61 86" stroke="#2a2a3c" stroke-width="8"/>' +
      '<path d="M102 62 L99 86" stroke="#2a2a3c" stroke-width="8"/>' +
      '<path d="M104 28 q3 4 0 8 q-3 -4 0 -8" fill="#60c0ff"/>';
  } else {
    inner =
      '<rect width="160" height="100" fill="#000000" opacity="0.3"/>' +
      '<rect x="54" y="62" width="52" height="38" fill="#2a2a3c" stroke="#000" stroke-width="1"/>' +
      '<circle cx="76" cy="50" r="16" fill="#c8e090" stroke="#000" stroke-width="1.5"/>' +
      '<path d="M60 44 Q76 26 92 44 L92 38 Q76 20 60 38 Z" fill="#3a2a1a"/>' +
      '<path d="M68 50 L74 53 L68 56" stroke="#000" stroke-width="2" fill="none"/>' +
      '<path d="M84 50 L78 53 L84 56" stroke="#000" stroke-width="2" fill="none"/>' +
      '<path d="M62 58 L70 74" stroke="#2a2a3c" stroke-width="8"/>' +
      '<path d="M90 58 L82 74" stroke="#2a2a3c" stroke-width="8"/>' +
      '<path d="M79 62 Q70 70 79 78" stroke="#a8e060" stroke-width="3.5" fill="none"/>' +
      '<circle cx="75" cy="80" r="2" fill="#a8e060"/><circle cx="83" cy="84" r="1.6" fill="#a8e060"/>' +
      '<polygon points="52,100 66,72 94,72 108,100" fill="#a8b0b8" stroke="#000" stroke-width="1.5"/>' +
      '<rect x="62" y="68" width="36" height="6" fill="#c8d0d8" stroke="#000" stroke-width="1"/>';
  }
  return `<svg class="cam-svg" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">${DUGOUT_BG}${inner}</svg>`;
}

// ---------------------------------------------------------------- mascot cam

export type MascotPose = 'dance' | 'cheer' | 'nervous' | 'facepalm';

/** Score differential (player - opponent) picks the Dino mascot pose. */
export function mascotPose(diff: number): MascotPose {
  if (diff > 0) return 'dance';
  if (diff === 0) return 'cheer';
  if (diff === -1) return 'nervous';
  return 'facepalm';
}

export const MASCOT_CAPTIONS: Record<MascotPose, string> = {
  dance: 'DINO IS DANCING',
  cheer: 'RALLY THE CROWD',
  nervous: 'NERVOUS PACE',
  facepalm: 'DINO FACEPALM',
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
  if (pose === 'dance') {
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

