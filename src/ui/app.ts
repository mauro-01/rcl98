import type {
  AttrKey,
  CityMood,
  Formation,
  LiveMatch,
  LiveSide,
  MatchSide,
  MatchdaySession,
  Mentality,
  Player,
  Pos,
  SaveState,
  Team,
  TeamFocus,
} from '../engine/types';
import { formatDate } from '../engine/dates';
import {
  DOCTOR_COST,
  beginMatchday,
  cityMoodOf,
  clearSave,
  createGame,
  currentClub,
  finishMatchday,
  isWindowOpen,
  loadGame,
  ordinal,
  permanenceChance,
  playerFixtureOf,
  pointsToSafety,
  saveGame,
  sendToDoctor,
  simulateToSeasonEnd,
  tickSession,
  TOTAL_MATCHDAYS,
} from '../engine/game';
import { completedMatchdays, fixturesForMatchday, money, positionOf, rowOf, sortTable, teamById } from '../engine/league';
import {
  FORMATIONS,
  FORMATION_BLURB,
  FORMATION_LAYOUT,
  MENTALITIES,
  MENTALITY_BLURB,
  assistantSwaps,
  fitPenalty,
  posFit,
  remapStartingXI,
  resolveXI,
  setLiveMentality,
  slotOvr,
  xiSummary,
} from '../engine/matchSim';
import {
  FREE_AGENT_WINDOW_CAP,
  acceptOffer,
  askingPrice,
  bidForPlayer,
  completeTerms,
  counterIncomingOffer,
  freeAgentCapReached,
  freeAgentSigningsUsed,
  isBlocked,
  listRivalRumours,
  listTargets,
  makeOffer,
  marketTotal,
  negotiateWage,
  refusesToJoin,
  rejectOffer,
  releasePlayer,
  signFreeAgent,
  targetInfo,
  toggleTransferable,
  transferSalary,
  type TargetMode,
  type TargetSort,
  type TransferFilter,
} from '../engine/transfers';
import {
  ATTR_LABELS,
  TEAM_FOCUSES,
  TEAM_TRAINING_POINTS,
  allocateTeamPoints,
  pointsCommitted,
  setIndividualAttr,
  setIndividualPlayer,
  trainingKeysFor,
} from '../engine/training';
import { POS_ORDER, presidentBriefing } from '../engine/generator';
import { RNG, mixSeed } from '../engine/rng';
import { currentDrama, resolveDrama } from '../engine/drama';
import { renderMatchView } from './matchView';
import { boothLines, routineBoothLine, type BoothLine } from './cams';

type TabKey = 'overview' | 'squad' | 'league' | 'transfers' | 'training';
type IconKind = 'info' | 'warn' | 'error';

interface DialogButton {
  label: string;
  action: string;
}

type DialogState =
  | { kind: 'msg'; title: string; icon: IconKind; body: string; buttons: DialogButton[] }
  | { kind: 'deadline' }
  | { kind: 'drama' }
  | { kind: 'verdict' }
  | { kind: 'newrun' }
  | { kind: 'offer' }
  | { kind: 'makeoffer'; playerId: string; name: string; value: number }
  | { kind: 'counteroffer'; offerId: string; playerId: string; name: string; value: number; currentFee: number }
  | {
      kind: 'terms';
      playerId: string;
      name: string;
      fee: number;
      /** Salary the agent originally demanded on this step. */
      baseSalary: number;
      /** Agent's current demand (moves if he counters a wage offer). */
      salary: number;
      /** Agent response line after a wage counter, or empty. */
      note: string;
    };

type AssistStatus = 'ACCEPTED' | 'REJECTED' | 'APPLIED';

interface AssistEntry {
  key: string;
  text: string;
  status: AssistStatus;
  slot: number;
  outId: string;
  inId: string;
}

interface AssistShown {
  key: string;
  text: string;
  slot: number;
  outId: string;
  inId: string;
}

interface Ui {
  tab: TabKey;
  session: MatchdaySession | null;
  paused: boolean;
  speed: 1 | 3;
  dialog: DialogState | null;
  filter: TransferFilter;
  /** Wanted-list row highlighted after jumping from a rival rumour. */
  targetId: string | null;
  /** Tactics pitch slot the manager is currently editing, or null. */
  selSlot: number | null;
  /** Bench player staged for a swap; the highlighted slot completes it when clicked. */
  benchSel: string | null;
  /** Assistant suggestions resolved this matchweek, kept visible with a status badge. */
  assistLog: AssistEntry[];
  /** Assistant tips rendered as pending last time, so vanished ones can show APPLIED. */
  assistShown: AssistShown[];
  /** End-of-season verdict dismissed so the manager can keep browsing. */
  verdictSeen: boolean;
  /** Held commentary-booth line plus pacing timestamps. */
  booth: BoothLine | null;
  boothAt: number;
  boothBucket: number;
  flash: string;
  muted: boolean;
  crt: boolean;
  timer: number | null;
  deadlineSeen: boolean;
  /** Scandal ruling banner on the Overview tab acknowledged this session. */
  scandalSeen: boolean;
  /** Starting transfer budget unmasked on the welcome letter for this roll. */
  budgetRevealed: boolean;
  /** Manager has opened the Training tab this run. */
  trainingVisited: boolean;
  /** Assistant Manager training reminder dismissed this run. */
  trainingReminderIgnored: boolean;
  /** Signature of the LINE-UP NOTES the manager closed this session (new notes reopen it). */
  lineupNotesClosed: string;
  /** Signature of the FREE-AGENT LIMIT alert the manager closed (count or window change reopens it). */
  freeCapAlertClosed: string;
}

let state: SaveState;
let ui: Ui;
let rootEl: HTMLElement;

function freshUi(): Ui {
  return {
    tab: 'overview',
    session: null,
    paused: false,
    speed: 1,
    dialog: null,
    filter: { pos: 'ALL', mode: 'ALL', maxFee: null, hideOverBudget: false, sort: 'value', dir: 'desc', tacticOnly: false, listedOnly: false },
    targetId: null,
    selSlot: null,
    benchSel: null,
    assistLog: [],
    assistShown: [],
    verdictSeen: false,
    booth: null,
    boothAt: 0,
    boothBucket: 0,
    flash: '',
    muted: false,
    crt: false,
    timer: null,
    deadlineSeen: false,
    scandalSeen: false,
    budgetRevealed: false,
    trainingVisited: false,
    trainingReminderIgnored: false,
    lineupNotesClosed: '',
    freeCapAlertClosed: '',
  };
}

function defaultSeed(): number {
  return Math.floor(Math.random() * 900000) + 100000;
}

function persist(): void {
  saveGame(state);
}

export function boot(el: HTMLElement): void {
  rootEl = el;
  const loaded = loadGame();
  state = loaded ?? createGame(defaultSeed());
  ui = freshUi();
  rootEl.addEventListener('click', onClick);
  rootEl.addEventListener('change', onChange);
  rootEl.addEventListener('input', onInput);
  if (!loaded) saveGame(state);
  if (!loaded) ui.dialog = { kind: 'offer' };
  else nextDialog();
  render();
}

// ------------------------------------------------------------------ render

function render(): void {
  const dlg = ui.dialog ? dialogHtml() : '';
  rootEl.innerHTML = `<div class="window">
      <div class="titlebar">
        <span class="titlebar-text">RCL98 - ${currentClub(state).name}</span>
        <span class="titlebar-seed">SEED ${state.seed}</span>
        <button class="${ui.crt ? 'active' : ''}" data-action="crt">CRT</button>
        <button data-action="mute">${ui.muted ? 'UNMUTE' : 'MUTE'}</button>
        <button data-action="new-run-dialog">NEW RUN</button>
      </div>
      <div class="tabs">${tabsHtml()}</div>
      <div class="content" id="content">${contentHtml()}</div>
      <div class="statusbar">${statusBarHtml()}</div>
    </div>${dlg}${ui.crt ? crtOverlayHtml() : ''}`;
  scrollCommentary();
}

/** Non-blocking CRT filter: scanlines, phosphor vignette, faint flicker. */
function crtOverlayHtml(): string {
  return `<div class="crt-overlay" aria-hidden="true">
    <svg class="crt-scan" width="100%" height="100%">
      <defs>
        <pattern id="crt-lines" width="4" height="3" patternUnits="userSpaceOnUse">
          <rect width="4" height="1" fill="#000000" opacity="0.14"/>
          <rect y="1" width="4" height="2" fill="#ffffff" opacity="0.02"/>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#crt-lines)"/>
    </svg>
  </div>`;
}

function renderContentOnly(): void {
  const el = document.getElementById('content');
  if (!el) return;
  el.innerHTML = contentHtml();
  scrollCommentary();
}

function scrollCommentary(): void {
  const el = document.getElementById('commentary');
  if (el) el.scrollTop = el.scrollHeight;
}

function tabsHtml(): string {
  const tabs: { key: TabKey; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'squad', label: 'Squad & Tactics' },
    { key: 'league', label: 'League' },
    { key: 'transfers', label: 'Transfers' },
    { key: 'training', label: 'Training' },
  ];
  const locked = ui.session !== null ? 'disabled' : '';
  return tabs
    .map((t) => {
      const badge = t.key === 'transfers' && state.offers.length > 0 ? ` <span class="tab-badge">(${state.offers.length})</span>` : '';
      const active = ui.tab === t.key && !ui.session ? ' active' : '';
      return `<button class="tab${active}" data-action="tab:${t.key}" ${locked}>${t.label}${badge}</button>`;
    })
    .join('');
}

function statusBarHtml(): string {
  const pts = pointsToSafety(state);
  const ptsText = `${pts > 0 ? '+' : ''}${pts} PTS`;
  const md = state.matchday > 38 ? 'MD 38/38' : `MD ${state.matchday}/38`;
  return [
    `<span class="status-cell">${formatDate(state.date)}</span>`,
    `<span class="status-cell">${md}</span>`,
    `<span class="status-cell">${ptsText}</span>`,
    `<span class="status-cell">${money(state.budget)}</span>`,
    `<span class="status-cell">CITY MOOD: ${cityMoodOf(state.moodValue)}</span>`,
    `<span class="status-cell">BOARD TRUST: ${state.boardTrust}%</span>`,
  ].join('');
}

function contentHtml(): string {
  if (ui.session) {
    return renderMatchView(state, ui.session, {
      paused: ui.paused,
      speed: ui.speed,
      flash: ui.flash,
      booth: ui.booth ?? undefined,
    });
  }
  switch (ui.tab) {
    case 'overview':
      return overviewHtml();
    case 'squad':
      return squadHtml();
    case 'league':
      return leagueHtml();
    case 'transfers':
      return transfersHtml();
    case 'training':
      return trainingHtml();
    default:
      return '';
  }
}

function meterHtml(label: string, value: number, color: string, text: string): string {
  const pct = Math.max(0, Math.min(100, value));
  return `<div class="bar-label"><span>${label}</span><span class="mono">${text}</span></div>
    <div class="meter"><div class="meter-fill" style="width:${pct}%;background:${color}"></div></div>`;
}

function moodColor(mood: CityMood): string {
  if (mood === 'CALM') return '#008000';
  if (mood === 'RESTLESS') return '#808000';
  if (mood === 'TENSE') return '#c08000';
  if (mood === 'HOSTILE') return '#c00000';
  return '#ff0000';
}

function trustColor(v: number): string {
  return v < 25 ? '#c00000' : v < 50 ? '#c08000' : '#000080';
}

function signedMoney(k: number): string {
  if (k === 0) return money(0);
  return `${k > 0 ? '+' : '-'}${money(Math.abs(k))}`;
}

/** Cumulative budget movements since the takeover, reconciled against the live budget. */
function ledgerHtml(): string {
  const l = state.ledger;
  const net = l.transferIn + l.fines + l.extraBudget - l.transferOut - l.wages - l.doctor;
  const section = (label: string): string =>
    `<tr class="ledger-section"><td colspan="2">${label}</td></tr>`;
  const row = (label: string, amount: number, cls = ''): string =>
    `<tr class="${cls}"><td>${label}</td><td class="num">${signedMoney(amount)}</td></tr>`;
  return `<table class="grid ledger-table"><thead><tr><th>ITEM</th><th class="num">AMOUNT</th></tr></thead><tbody>
    ${section('MONEY IN')}
    ${row('Sales', l.transferIn)}
    ${row('Fines', l.fines)}
    ${row('Extra budget', l.extraBudget)}
    ${section('MONEY OUT')}
    ${row('Transfer fees', -l.transferOut)}
    ${row('Salaries', -l.wages)}
    ${row('Specialist/Doctor', -l.doctor)}
    ${row('NET BALANCE', net, 'ledger-net')}
    <tr><td>BUDGET — STARTED ${money(state.startBudget)}</td><td class="num"><b>${money(state.budget)}</b></td></tr>
  </tbody></table>`;
}

// ------------------------------------------------------------------ tabs

function formChipsHtml(): string {
  if (state.form.length === 0) return '<span class="muted">—</span>';
  return state.form.map((r) => `<span class="form-chip form-${r.toLowerCase()}">${r}</span>`).join('');
}

/** Prominent Win98 alert framing an FA doping / betting ruling, dismissed on the Overview tab. */
function scandalAlertHtml(): string {
  const alert = state.scandalAlert;
  if (!alert || ui.scandalSeen) return '';
  const club = currentClub(state);
  const banned = alert.playerIds
    .map((id) => club.squad.find((p) => p.id === id))
    .filter((p): p is Player => !!p)
    .map((p) => `${p.name} (${p.pos})`);
  const names = banned.length > 0 ? banned.join(', ') : alert.text;
  return `<div class="scandal-alert">
      <div class="scandal-alert-bar"><span>! FA RULING — ${esc(alert.title)}</span><span>SEASON BAN</span></div>
      <div class="scandal-alert-inner">
        <div class="scandal-alert-text">${esc(alert.text)}</div>
        <div class="scandal-alert-note">BANNED UNTIL THE END OF THE SEASON: ${esc(names)}</div>
        <div class="scandal-alert-actions">
          <button class="scandal-alert-btn" data-action="dismiss-scandal">ACKNOWLEDGE</button>
        </div>
        <div class="muted small">Suspended players cannot be selected, transfer-listed, sold or released for the rest of the season.</div>
      </div>
    </div>`;
}

function overviewHtml(): string {
  const club = currentClub(state);
  const table = sortTable(state.league.table);
  const pos = positionOf(state.league.table, state.clubId);
  const row = rowOf(state.league.table, state.clubId);
  const mood = cityMoodOf(state.moodValue);
  const fixture = state.matchday <= 38 ? playerFixtureOf(state) : null;
  const opp = fixture ? teamById(state.league, fixture.homeId === state.clubId ? fixture.awayId : fixture.homeId) : null;
  const isHome = fixture ? fixture.homeId === state.clubId : false;

  const actions = state.verdict
    ? '<span class="big-btn">SEASON OVER</span> <button class="big-btn" data-action="view-verdict">VIEW VERDICT</button>'
    : `<button class="big-btn" data-action="start-full">FULL SIM</button> <button class="big-btn" data-action="start-watch">WATCH MATCH</button>${
        permanenceChance(state) === 100
          ? ' <button class="big-btn" data-action="sim-season" title="Mathematically safe — sim every remaining fixture to the end of the season">FULL SIM UNTIL END OF SEASON</button>'
          : ''
      }`;

  const nextFixture =
    fixture && opp
      ? `<div><b>NEXT MATCH — MATCHDAY ${state.matchday}</b><br>
        ${formatDate(state.date)} · ${isHome ? 'HOME vs' : 'AWAY at'} ${opp.name} (${ordinal(positionOf(state.league.table, opp.id))} in the table)<br>
        <span class="muted">They line up ${opp.formation} / ${opp.mentality}. You: ${state.formation} / ${state.mentality}.</span></div>`
      : '<div>The season is over. Read the verdict.</div>';

  const mini = table
    .slice(13)
    .map((r, i) => {
      const t = teamById(state.league, r.teamId);
      const place = i + 14;
      const cls = r.teamId === state.clubId ? 'row-me' : place >= 18 ? 'row-releg' : '';
      return `<tr class="${cls}"><td class="num">${place}</td><td>${t.name}</td><td class="num">${r.played}</td><td class="num">${r.gf - r.ga}</td><td class="num"><b>${r.pts}</b></td></tr>`;
    })
    .join('');

  const news =
    state.log
      .slice(0, 30)
      .map((l) => `<div class="news-row"><span class="news-date">${l.date}</span>${l.text}</div>`)
      .join('') || '<div class="muted">No news.</div>';

  const permPct = permanenceChance(state);
  const permSafe = permPct === 100;
  const permColor = permSafe ? '#008080' : permPct >= 60 ? '#008000' : permPct >= 35 ? '#808000' : '#c00000';
  const injured = club.squad
    .filter((p) => p.injuredWeeks > 0)
    .slice()
    .sort((a, b) => b.injuredWeeks - a.injuredWeeks);
  const canDoctor = state.budget >= DOCTOR_COST;
  const medicalHtml =
    injured.length === 0
      ? '<div class="muted small">Nobody in the treatment room.</div>'
      : `<table class="grid medical-table"><thead><tr><th>PLAYER</th><th>POS</th><th class="num">OUT</th><th>DOCTOR</th></tr></thead><tbody>${injured
          .map(
            (p) =>
              `<tr><td>${p.name}</td><td>${p.pos}</td><td class="num">${p.injuredWeeks}w</td>
              <td><button class="mini" data-action="doctor:${p.id}" ${canDoctor ? '' : 'disabled'} title="${
                canDoctor
                  ? `Specialist costs ${money(DOCTOR_COST)} and cuts up to 2 weeks out`
                  : `Specialist costs ${money(DOCTOR_COST)} — budget too low`
              }">SPECIALIST ${money(DOCTOR_COST)}</button></td></tr>`,
          )
          .join('')}</tbody></table>`;

  return `${scandalAlertHtml()}<div class="row">
    <div class="col" style="flex:2;min-width:420px">
      <div class="panel">
        <h2>${club.name} — ${club.tier} — ${ordinal(pos)} · ${row.pts} PTS</h2>
        <div>FORM: ${formChipsHtml()} &nbsp; P${row.played} ${row.won}W ${row.drawn}D ${row.lost}L &nbsp; GF ${row.gf} GA ${row.ga} &nbsp; GD ${row.gf - row.ga}</div>
        <div style="margin-top:10px">${nextFixture}</div>
        <div style="margin-top:12px">${actions}</div>
      </div>
      <div class="panel">
        <h2>RELEGATION ZONE — 18TH TO 20TH GO DOWN</h2>
        <table class="grid"><thead><tr><th class="num">#</th><th>CLUB</th><th class="num">P</th><th class="num">GD</th><th class="num">PTS</th></tr></thead><tbody>${mini}</tbody></table>
      </div>
    </div>
    <div class="col">
      <div class="panel">
        <h2>BOARD &amp; CITY</h2>
        ${meterHtml('BOARD TRUST', state.boardTrust, trustColor(state.boardTrust), `${state.boardTrust}%`)}
        ${meterHtml('CITY MOOD', state.moodValue, moodColor(mood), mood)}
        <div class="muted" style="margin-top:8px">Board Trust at 0% and you are sacked. The Supporters Cam blends City Mood with the live scoreline: a calm city stays patient at 0-0, a boiling one brings torches.</div>
      </div>
      <div class="panel${permSafe ? ' perm-safe' : ''}">
        <h2>PERMANENCE CHANCE${permSafe ? ' <span class="perm-safe-badge" title="Mathematically safe from relegation">SAFE!</span>' : ''}</h2>
        ${meterHtml('AVOID RELEGATION', permPct, permColor, permSafe ? '100% — SAFE!' : `${permPct}%`)}
        ${
          permSafe
            ? '<div class="perm-safe-note">MATHEMATICALLY SAFE — the bottom three can no longer catch you. Relegation is impossible.</div>'
            : '<div class="muted small">Squad quality, points cushion, remaining fixtures and recent form. Winning runs and stronger signings push it up; it recalculates after every match and transfer.</div>'
        }
      </div>
      <div class="panel">
        <h2>MEDICAL BAY</h2>
        ${medicalHtml}
        <div class="muted small">A specialist costs ${money(DOCTOR_COST)} from the transfer budget and cuts up to 2 weeks off an injury. No budget, no specialist.</div>
      </div>
      <div class="panel">
        <h2>MONEY MOVEMENTS</h2>
        ${ledgerHtml()}
        <div class="muted small">Every budget movement since you took over: transfer fees in, disciplinary fines recovered, transfer fees out, signing salaries and specialist bills.</div>
      </div>
      <div class="panel">
        <h2>CLUB NEWS</h2>
        <div class="news">${news}</div>
      </div>
    </div>
  </div>`;
}

function statusOf(p: { injuredWeeks: number; suspendedMatches: number; suspendedUntilSeasonEnd: boolean; fitness: number }): string {
  if (p.suspendedUntilSeasonEnd) return 'SUSPENDED';
  const notes: string[] = [];
  if (p.suspendedMatches > 0) notes.push(`SUSP ${p.suspendedMatches}`);
  if (p.injuredWeeks > 0) notes.push(`INJ ${p.injuredWeeks}w`);
  if (notes.length > 0) return notes.join(' ');
  if (p.fitness < 60) return 'TIRED';
  return '';
}

function shortName(name: string): string {
  const parts = name.split(' ');
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : name;
}

function fitClass(p: Player, slotPos: Player['pos']): string {
  const fit = posFit(p.pos, slotPos);
  return fit === 'NATURAL' ? 'fit-nat' : fit === 'ADJACENT' ? 'fit-adj' : 'fit-wrong';
}

/** Plain-English breakdown of the position/form-adjusted context rating. */
function contextTitle(p: Player, slotPos: Player['pos']): string {
  const fit = posFit(p.pos, slotPos);
  const role =
    fit === 'NATURAL'
      ? 'natural role 0'
      : `${fit === 'ADJACENT' ? 'out of role' : 'wrong line'} ${fitPenalty(p.pos, slotPos)}`;
  return `OVR ${p.ovr} · form ${p.formArrow} · ${role} = context rating ${slotOvr(p, slotPos)}`;
}

/** OVR cell: true base OVR in bold, position/form-adjusted context rating bracketed. */
function ovrCellHtml(p: Player, slotPos: Player['pos']): string {
  return `<b>${p.ovr}</b> <span class="muted" title="${contextTitle(p, slotPos)}">(${slotOvr(p, slotPos)})</span>`;
}

/** Flat green tactics pitch: white markings only, slots are buttons on top. */
const PITCH_BG = `<svg class="pitch-bg" viewBox="0 0 100 100" preserveAspectRatio="none">
    <rect width="100" height="100" fill="#2e8b2e"/>
    <rect x="2" y="2" width="96" height="96" fill="none" stroke="#ffffff" stroke-width="0.7"/>
    <line x1="2" y1="50" x2="98" y2="50" stroke="#ffffff" stroke-width="0.7"/>
    <ellipse cx="50" cy="50" rx="14" ry="9" fill="none" stroke="#ffffff" stroke-width="0.7"/>
    <rect x="26" y="70" width="48" height="28" fill="none" stroke="#ffffff" stroke-width="0.7"/>
    <rect x="38" y="90" width="24" height="8" fill="none" stroke="#ffffff" stroke-width="0.7"/>
    <rect x="26" y="2" width="48" height="28" fill="none" stroke="#ffffff" stroke-width="0.7"/>
    <rect x="38" y="2" width="24" height="8" fill="none" stroke="#ffffff" stroke-width="0.7"/>
  </svg>`;

function slotChipHtml(
  slotPos: Player['pos'],
  p: Player | null,
  index: number,
  selected: boolean,
  suggested = false,
): string {
  const slot = FORMATION_LAYOUT[state.formation][index];
  const style = `left:${slot.x}%;top:${slot.y}%`;
  const sel = selected ? ' selected' : '';
  const sug = suggested ? ' suggested' : '';
  if (!p) {
    return `<button class="pitch-slot slot-empty${sel}${sug}" style="${style}" data-action="slot:${index}">
      <span class="slot-pos">${slotPos}</span>
      <span class="slot-name">EMPTY</span>
      <span class="slot-meta">CLICK</span>
    </button>`;
  }
  const fit = posFit(p.pos, slotPos);
  const badge =
    fit === 'NATURAL'
      ? ''
      : `<span class="slot-badge badge-${fit === 'ADJACENT' ? 'adj' : 'wrong'}">${fit === 'ADJACENT' ? 'OUT OF ROLE' : 'WRONG LINE'} ${fitPenalty(p.pos, slotPos)}</span>`;
  return `<button class="pitch-slot ${fitClass(p, slotPos)}${sel}${sug}" style="${style}" data-action="slot:${index}" title="${contextTitle(p, slotPos)}">
    <span class="slot-pos">${slotPos}${p.pos !== slotPos ? ` <i>(${p.pos})</i>` : ''}</span>
    <span class="slot-name">${shortName(p.name)}</span>
    <span class="slot-meta">${p.ovr} (${slotOvr(p, slotPos)})</span>
    <span class="slot-meta">${p.formArrow} · ${Math.round(p.fitness)}%</span>
    ${badge}
  </button>`;
}

function rowFitClass(fit: 'NATURAL' | 'ADJACENT' | 'WRONG'): string {
  return fit === 'NATURAL' ? ' row-fit-nat' : fit === 'ADJACENT' ? ' row-fit-adj' : '';
}

/** Red badge marking a player banned until the end of the season after an FA scandal. */
function suspendedBadge(title = 'Banned until the end of the season — cannot play, be listed or be transferred'): string {
  return `<span class="badge-suspended" title="${title}">SUSPENDED</span>`;
}

/** Petroleum-green badge marking a youth academy call-up promoted after a season-long ban. */
function academyBadge(): string {
  return `<span class="badge-academy" title="Promoted from the youth academy after a season-long ban">ACADEMY</span>`;
}

/** Blue badge marking a recent signing for the next few matchdays (never on academy call-ups). */
function newSigningBadge(): string {
  return `<span class="badge-new" title="Recent signing — signed in the last transfer window">NEW</span>`;
}

/** Name cell shared by both squad tables, with status badges and an optional NEW signing badge. */
function playerNameCell(p: Player, showNew = false): string {
  const fresh = showNew && !p.fromAcademy && (p.newSigningMatches ?? 0) > 0 ? ` ${newSigningBadge()}` : '';
  const academy = p.fromAcademy ? ` ${academyBadge()}` : '';
  const banned = p.suspendedUntilSeasonEnd ? ` ${suspendedBadge()}` : '';
  const listed = p.transferable ? ' <span class="badge-listed" title="On your transfer list">LISTED</span>' : '';
  const injured =
    p.injuredWeeks > 0
      ? ` <span class="badge-injured" title="Injured — out for ${p.injuredWeeks} week${p.injuredWeeks === 1 ? '' : 's'}">INJURED</span>`
      : '';
  const sentOff =
    p.suspendedMatches > 0
      ? ` <span class="badge-sent-off" title="Suspended for ${p.suspendedMatches} match${p.suspendedMatches === 1 ? '' : 'es'}">SENT OFF</span>`
      : '';
  return `${p.name}${fresh}${academy}${banned}${listed}${injured}${sentOff}`;
}

/** Stat cells shared by both squad tables (AGE through STATUS; POS/NAME/TRANSFERABLE are separate). */
function playerCellsHtml(p: Player, ovrCell: string): string {
  return `<td class="num">${p.age}</td>
    <td class="num">${ovrCell}</td>
    <td class="num">${Math.round(p.fitness)}</td>
    <td class="num">${Math.round(p.morale)}</td>
    <td class="num">${p.formArrow}</td>
    <td class="num">${money(p.value)}</td>
    <td class="num">${money(transferSalary(p))}</td>
    <td class="num">${p.apps}</td>
    <td class="num">${p.goals}</td>
    <td>${statusOf(p)}</td>`;
}

const SQUAD_COL_WIDTHS = ['45px', '132px', '26px', '40px', '26px', '26px', '28px', '48px', '48px', '26px', '26px', '46px', '116px'];

/** Identical colgroup for both squad tables so the columns line up. */
function squadColsHtml(): string {
  return `<colgroup>${SQUAD_COL_WIDTHS.map((w) => `<col style="width:${w}">`).join('')}</colgroup>`;
}

/** Identical header row for both squad tables — single POS column, no duplicate SLOT column. */
function squadHeadHtml(activeSlotPos: Player['pos'] | null): string {
  const ovrTitle = `Bold = true OVR (base skill, never altered by form or fitness). Brackets = position + form adjusted context rating${
    activeSlotPos ? ` for the selected ${activeSlotPos} slot` : ''
  }.`;
  return `<thead><tr>
    <th>POS</th><th>NAME</th><th class="num">AGE</th><th class="num" title="${ovrTitle}">OVR</th>
    <th class="num">FIT</th><th class="num">MOR</th><th class="num">FORM</th><th class="num">VALUE</th><th class="num">WAGE</th>
    <th class="num">APP</th><th class="num">GLS</th><th>STATUS</th><th>LIST / RELEASE</th>
  </tr></thead>`;
}

/** Transfer-list toggle plus a RELEASE button; both frozen for season-banned players. */
function transferCell(p: Player): string {
  const frozenTip = 'Banned until the end of the season — cannot be listed, transferred or released';
  const frozen = p.suspendedUntilSeasonEnd;
  const toggleTitle = frozen
    ? frozenTip
    : p.transferable
      ? 'Take off the transfer list'
      : 'Offer to other clubs — only transferable players attract bids';
  const releaseTitle = frozen ? frozenTip : `Release ${p.name} to the free agents pool — frees a squad slot`;
  return `<td class="squad-actions"><button class="mini${p.transferable ? ' active' : ''}" data-action="transferable:${
    p.id
  }" ${frozen ? 'disabled' : ''} title="${toggleTitle}">${p.transferable ? 'ON' : 'OFF'}</button> <button class="mini" data-action="release:${
    p.id
  }" ${frozen ? 'disabled' : ''} title="${releaseTitle}">RELEASE</button></td>`;
}

/** Best pitch slot for a bench player: largest net OVR gain over the current occupant. */
function suggestSlotFor(p: Player): number | null {
  const slots = FORMATION_LAYOUT[state.formation];
  const resolved = resolveXI(currentClub(state), state.startingXI, state.formation);
  const candidates = slots
    .map((slot, i) => {
      const fit = posFit(p.pos, slot.pos);
      if (fit === 'WRONG') return null;
      const occ = resolved.assigned[i];
      const value = slotOvr(p, slot.pos);
      const gain = occ ? value - slotOvr(occ, slot.pos) : 999;
      return { i, rank: fit === 'NATURAL' ? 0 : 1, gain, value };
    })
    .filter((c): c is { i: number; rank: number; gain: number; value: number } => c !== null);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.gain - a.gain || a.rank - b.rank || b.value - a.value || a.i - b.i);
  return candidates[0].i;
}

/** Batched assistant manager tips: pending ones have buttons, resolved ones keep a status badge. */
function assistPanelHtml(club: Team): string {
  const current = assistantSwaps(club, state.startingXI, state.formation);
  const resolved = new Map<string, AssistEntry>();
  for (const e of ui.assistLog) resolved.set(e.key, e);

  // Roll back any accepted/applied tip when the current XI no longer has that swap.
  for (const [key, e] of resolved) {
    if (e.status === 'REJECTED') continue;
    const inSlot = (state.startingXI[e.slot] ?? null) === e.inId;
    const starterBack = state.startingXI.includes(e.outId);
    if (!inSlot || starterBack) resolved.delete(key);
  }

  // Tips that vanished because the manager made the change himself now show as APPLIED.
  for (const seen of ui.assistShown) {
    if (resolved.has(seen.key) || current.some((s) => s.key === seen.key)) continue;
    if ((state.startingXI[seen.slot] ?? null) === seen.inId) {
      resolved.set(seen.key, {
        key: seen.key,
        text: seen.text,
        status: 'APPLIED',
        slot: seen.slot,
        outId: seen.outId,
        inId: seen.inId,
      });
    }
  }
  ui.assistLog = Array.from(resolved.values());
  ui.assistShown = current.map((s) => ({ key: s.key, text: s.text, slot: s.slot, outId: s.outId, inId: s.inId }));

  const pending = current.filter((s) => !resolved.has(s.key));
  const pendingRows = pending
    .map(
      (s) => `<div class="assist-row${s.urgent ? ' assist-urgent' : ''}"><span>${esc(s.text)}</span>
        <span class="assist-btns"><button data-action="assist-accept:${s.slot}:${s.inId}">ACCEPT</button> <button data-action="assist-reject:${s.slot}:${s.inId}">REJECT</button></span></div>`,
    )
    .join('');
  const logRows = ui.assistLog
    .map(
      (e) => `<div class="assist-row assist-resolved"><span>${esc(e.text)}</span>
        <span class="assist-badge assist-${e.status.toLowerCase()}">${e.status}</span></div>`,
    )
    .join('');
  const assignedTraining = pointsCommitted(state.training);
  const freeTraining = TEAM_TRAINING_POINTS - assignedTraining;
  const trainingNeeded = freeTraining > 0 || (!ui.trainingVisited && assignedTraining === 0);
  const trainingText =
    !ui.trainingVisited && assignedTraining === 0
      ? `TRAINING NOT SET — all ${TEAM_TRAINING_POINTS} team training points are unassigned. Set your weekly programme on the Training tab.`
      : `TRAINING — ${freeTraining} of ${TEAM_TRAINING_POINTS} team training points are still unassigned.`;
  const trainingRow =
    trainingNeeded && !ui.trainingReminderIgnored
      ? `<div class="assist-row assist-urgent assist-training"><span>${esc(trainingText)}</span>
        <span class="assist-btns"><button data-action="train-open" title="Switch to the Training tab and assign your points">TO TRAINING</button> <button data-action="train-ignore" title="Dismiss this training reminder">IGNORE</button></span></div>`
      : '';
  const trainingIgnoredRow =
    trainingNeeded && ui.trainingReminderIgnored
      ? `<div class="assist-row assist-resolved"><span>TRAINING — reminder dismissed</span><span class="assist-badge assist-ignored">IGNORED</span></div>`
      : '';
  if (!pendingRows && !logRows && !trainingRow && !trainingIgnoredRow) {
    return '<div class="muted small">No changes recommended — the XI picks itself.</div>';
  }
  const batchRow =
    pending.length === 0
      ? ''
      : `<div class="assist-row assist-batch"><span>${pending.length} PENDING RECOMMENDATION${pending.length === 1 ? '' : 'S'}</span>
        <span class="assist-btns"><button data-action="assist-accept-all" title="Apply every pending recommendation">ACCEPT ALL</button> <button data-action="assist-reject-all" title="Dismiss every pending recommendation">REJECT ALL</button></span></div>`;
  return `${trainingRow}${trainingIgnoredRow}${batchRow}${pendingRows}${logRows}`;
}

/** Line-rating colour: green 70+, amber 60-69, red below 60. */
function xiStrengthColor(v: number): string {
  if (v >= 70) return '#008000';
  if (v >= 60) return '#d4a017';
  return '#c00000';
}

function xiFitnessColor(v: number): string {
  return v >= 85 ? '#008000' : v >= 70 ? '#c08000' : '#c00000';
}

function xiTrackHtml(value: number, color: string): string {
  const pct = Math.max(0, Math.min(100, value));
  return `<div class="xi-track"><div class="xi-fill" style="width:${pct}%;background:${color}"></div></div>`;
}

/** Compact Win98 panel under the pitch: live line ratings, XI OVR, fitness and injury risk. */
function xiSummaryHtml(team: Team): string {
  const s = xiSummary(team, state.startingXI, state.formation);
  const lineRow = (key: 'DEF' | 'MID' | 'ATT', value: number): string => `<div class="xi-row">
      <span class="xi-key">${key}</span>
      ${xiTrackHtml(value, xiStrengthColor(value))}
      <span class="xi-val mono">${value}</span>
    </div>`;
  const riskText = s.injuryRisk === 'MODERATE' ? 'MOD' : s.injuryRisk;
  return `<div class="panel xi-panel">
    <div class="xi-head">
      <h2>STARTING XI STRENGTH</h2>
      <span class="xi-risk-label">INJURY RISK</span>
      <span class="xi-pill xi-risk-${s.injuryRisk.toLowerCase()}">${riskText}</span>
    </div>
    <div class="xi-row xi-gk">
      <span class="xi-key xi-gk-badge">GK</span>
      ${xiTrackHtml(s.gk, xiStrengthColor(s.gk))}
      <span class="xi-val mono">${s.gk}</span>
    </div>
    ${lineRow('DEF', s.def)}
    ${lineRow('MID', s.mid)}
    ${lineRow('ATT', s.att)}
    <div class="xi-foot">
      <div class="xi-mini">
        <div class="xi-mini-head"><span title="Average position + form adjusted context rating across the starting XI">XI OVR</span><span class="mono">${s.overall}</span></div>
        ${xiTrackHtml(s.overall, xiStrengthColor(s.overall))}
      </div>
      <div class="xi-mini">
        <div class="xi-mini-head"><span>FITNESS %</span><span class="mono">${s.fitness}%</span></div>
        ${xiTrackHtml(s.fitness, xiFitnessColor(s.fitness))}
      </div>
    </div>
  </div>`;
}

function squadHtml(): string {
  const club = currentClub(state);
  const slots = FORMATION_LAYOUT[state.formation];
  const resolved = resolveXI(club, state.startingXI, state.formation);
  const xi = new Set(resolved.xi.map((p) => p.id));
  const sel = ui.selSlot !== null && slots[ui.selSlot] ? ui.selSlot : null;
  const activeSlot = sel !== null ? slots[sel] : null;
  const squad = club.squad.slice().sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr);
  const bench = squad.filter((p) => !xi.has(p.id));

  const xiRows = slots
    .map((slot, i) => {
      const p = resolved.assigned[i];
      const rowCls = [sel === i ? 'row-selected' : '', ui.benchSel && sel === i ? 'row-suggested' : '']
        .filter(Boolean)
        .join(' ');
      if (!p) {
        return `<tr class="${rowCls}">
          <td><b>${slot.pos}</b></td>
          <td class="muted">EMPTY — assistant picks</td>
          <td colspan="11"></td>
        </tr>`;
      }
      const ovrCell = ovrCellHtml(p, slot.pos);
      return `<tr class="${rowCls}">
        <td><b>${slot.pos}</b>${p.pos !== slot.pos ? ` <span class="muted">(${p.pos})</span>` : ''}</td>
        <td>${playerNameCell(p, true)}</td>
        ${playerCellsHtml(p, ovrCell)}
        ${transferCell(p)}
      </tr>`;
    })
    .join('');

  const benchRows =
    bench
      .map((p) => {
        const unavailable = p.injuredWeeks > 0 || p.suspendedMatches > 0 || p.suspendedUntilSeasonEnd;
        const fit = activeSlot ? posFit(p.pos, activeSlot.pos) : null;
        const cls = activeSlot && !unavailable && fit ? rowFitClass(fit) : '';
        const staged = ui.benchSel === p.id ? ' row-picked' : '';
        const pickable = !unavailable ? ' pickable' : '';
        const action = !unavailable ? ` data-action="bench:${p.id}"` : '';
        const ovrCell = ovrCellHtml(p, activeSlot && !unavailable ? activeSlot.pos : p.pos);
        return `<tr class="${cls}${staged}${pickable}"${action}>
          <td>${p.pos}</td>
          <td>${playerNameCell(p, true)}</td>
          ${playerCellsHtml(p, ovrCell)}
          ${transferCell(p)}
        </tr>`;
      })
      .join('') || '<tr><td colspan="13" class="muted">No reserves.</td></tr>';

  const chips = slots
    .map((slot, i) => slotChipHtml(slot.pos, resolved.assigned[i], i, sel === i, !!ui.benchSel && sel === i))
    .join('');
  const warningsKey = resolved.warnings.join('|');
  const notesClosed = ui.lineupNotesClosed === warningsKey;
  const warnings =
    resolved.warnings.length > 0 && !notesClosed
      ? `<div class="warn-box"><div class="warn-head"><b>LINE-UP NOTES</b><button class="mini warn-close" data-action="close-lineup-notes" title="Close line-up notes">× CLOSE</button></div>${resolved.warnings
          .map((w) => `<div>• ${esc(w)}</div>`)
          .join('')}</div>`
      : '';
  const benchStaged = ui.benchSel ? club.squad.find((p) => p.id === ui.benchSel) ?? null : null;
  const slotHint =
    benchStaged && activeSlot
      ? `<span class="slot-pick-hint">SWAP IN ${esc(benchStaged.name.toUpperCase())} — CLICK THE HIGHLIGHTED ${activeSlot.pos} SLOT <button data-action="clear-slot">CANCEL</button></span>`
      : activeSlot
        ? `<span class="slot-pick-hint">PICKING FOR ${activeSlot.pos} — <button data-action="clear-slot">CLEAR SLOT</button></span>`
        : '';
  const legend = benchStaged
    ? 'The sub is staged and his best slot is highlighted on the pitch. Click the highlighted slot to complete the swap, or click another sub.'
    : activeSlot
      ? '<span class="legend-nat">NATURAL ROLE</span> <span class="legend-adj">OUT OF ROLE (−5)</span>'
      : 'Click a sub to highlight his best pitch slot, then click the highlighted slot to complete the swap. Or click a pitch slot first and pick from the bench.';

  const assistHtml = assistPanelHtml(club);
  const strengthHtml = xiSummaryHtml(club);

  return `<div class="squad-layout">
      <div class="panel squad-pitch-panel">
        <h2>STARTING XI — ${club.name.toUpperCase()}</h2>
        <div class="tactics-row">
          <label>FORMATION
            <select data-change="form">${FORMATIONS.map((f) => `<option value="${f}" ${state.formation === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
          </label>
          <label>MENTALITY
            <select data-change="mental">${MENTALITIES.map((m) => `<option value="${m}" ${state.mentality === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
          </label>
        </div>
        <div class="muted small">${FORMATION_BLURB[state.formation]} — ${MENTALITY_BLURB[state.mentality]}</div>
        <div class="pitch-board">${PITCH_BG}${chips}</div>
        ${strengthHtml}
        <div class="muted small">${legend}</div>
        ${warnings}
      </div>
      <div class="squad-list-panel">
        <div class="panel">
          <h2>STARTING XI (${resolved.xi.length}) — BUDGET ${money(state.budget)} ${slotHint}</h2>
          <div class="table-scroll xi-scroll">
            <table class="grid squad-table">${squadColsHtml()}${squadHeadHtml(activeSlot ? activeSlot.pos : null)}<tbody>${xiRows}</tbody></table>
          </div>
        </div>
        <div class="panel">
          <h2>BENCH / RESERVES (${bench.length})</h2>
          <div class="table-scroll bench-scroll">
            <table class="grid squad-table">${squadColsHtml()}${squadHeadHtml(activeSlot ? activeSlot.pos : null)}<tbody>${benchRows}</tbody></table>
          </div>
        </div>
        <div class="panel assist-panel">
          <h2>ASSISTANT MANAGER</h2>
          ${assistHtml}
        </div>
      </div>
    </div>`;
}

function leagueHtml(): string {
  const table = sortTable(state.league.table);
  const rows = table
    .map((r, i) => {
      const t = teamById(state.league, r.teamId);
      const zone = i < 4 ? 'row-cl' : i === 4 ? 'row-uel' : i >= 17 ? 'row-releg' : '';
      const cls = [r.teamId === state.clubId ? 'row-me' : '', zone].filter(Boolean).join(' ');
      return `<tr class="${cls}">
        <td class="num">${i + 1}</td><td>${t.name}</td>
        <td class="num">${r.played}</td><td class="num">${r.won}</td><td class="num">${r.drawn}</td><td class="num">${r.lost}</td>
        <td class="num">${r.gf}</td><td class="num">${r.ga}</td><td class="num">${r.gf - r.ga}</td><td class="num"><b>${r.pts}</b></td>
      </tr>`;
    })
    .join('');

  // Last three fully played rounds, newest first — derived from live fixtures so a new run resets cleanly.
  const recentMds = completedMatchdays(state.league).slice(-3).reverse();
  const resultRows = recentMds
    .map((md) => {
      const lines = fixturesForMatchday(state.league, md)
        .map((f) => {
          const h = teamById(state.league, f.homeId);
          const a = teamById(state.league, f.awayId);
          const mine = f.homeId === state.clubId || f.awayId === state.clubId ? ' class="row-me"' : '';
          return `<tr${mine}><td class="results-team" title="${esc(h.name)}">${esc(h.name)}</td><td class="results-score"><b>${f.hg}-${f.ag}</b></td><td class="results-team" title="${esc(a.name)}">${esc(a.name)}</td></tr>`;
        })
        .join('');
      return `<tr class="results-md-row"><td colspan="3">MATCHDAY ${md}</td></tr>${lines}`;
    })
    .join('');
  const resultsHtml =
    resultRows.length > 0
      ? `<table class="grid results-table">
          <colgroup><col style="width:39%"><col style="width:22%"><col style="width:39%"></colgroup>
          <thead><tr><th>HOME</th><th class="results-score">SCORE</th><th>AWAY</th></tr></thead>
          <tbody>${resultRows}</tbody>
        </table>`
      : '<div class="muted">No matches played yet.</div>';

  return `<div class="row">
    <div class="col" style="flex:2;min-width:520px">
      <div class="panel">
        <h2>RCL PREMIER LEAGUE — ${state.season}</h2>
        <table class="grid"><thead><tr>
          <th class="num">#</th><th>CLUB</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th>
          <th class="num">GF</th><th class="num">GA</th><th class="num">GD</th><th class="num">PTS</th>
        </tr></thead><tbody>${rows}</tbody></table>
        <div class="muted small" style="margin-top:4px">Blue 1st–4th: Champions League · Orange 5th: Europa League · Red 18th–20th: Relegation</div>
      </div>
    </div>
    <div class="col" style="min-width:320px">
      <div class="panel results-panel">
        <h2>LAST 3 MATCHDAYS — RESULTS</h2>
        ${resultsHtml}
      </div>
    </div>
  </div>`;
}

/** Small badge marking whether a squad player is in the manager's starting XI. */
function xiTag(p: Player, xiIds: Set<string>): string {
  return xiIds.has(p.id)
    ? '<span class="badge-xi" title="In your Starting XI">[XI]</span>'
    : '<span class="badge-sub" title="Bench or reserve">[SUB]</span>';
}

function transfersHtml(): string {
  const open = isWindowOpen(state);
  const freeUsed = freeAgentSigningsUsed(state);
  const freeCapReached = freeAgentCapReached(state);
  const freeCapTip = `Free-agent cap reached: ${freeUsed}/${FREE_AGENT_WINDOW_CAP} signed this transfer window. Pay a transfer fee to add more players.`;
  const freeCapAlertSig = `${state.season}|${open}|${freeUsed}`;
  const freeCapAlertHtml =
    ui.freeCapAlertClosed === freeCapAlertSig
      ? ''
      : `<div class="warn-box transfer-alert"><div class="warn-head"><b>${
          freeCapReached
            ? `FREE-AGENT CAP REACHED (${freeUsed}/${FREE_AGENT_WINDOW_CAP})`
            : `FREE-AGENT LIMIT (${freeUsed}/${FREE_AGENT_WINDOW_CAP})`
        }</b><button class="mini warn-close" data-action="close-free-cap-alert" title="Close free-agent limit alert">× CLOSE</button></div>${esc(
          freeCapReached
            ? freeCapTip
            : `Max ${FREE_AGENT_WINDOW_CAP} free-agent signings per transfer window (${freeUsed}/${FREE_AGENT_WINDOW_CAP} used). Further additions need a transfer fee.`,
        )}</div>`;
  const rows = listTargets(state, ui.filter);
  const total = marketTotal(state, ui.filter.mode);
  const club = currentClub(state);
  const resolved = resolveXI(club, state.startingXI, state.formation);
  const xiIds = new Set(resolved.xi.map((p) => p.id));
  const rumours = listRivalRumours(state);
  const rumourByPlayer = new Map(rumours.map((r) => [r.player.id, r]));

  const offersHtml =
    state.offers.length === 0
      ? '<div class="muted">No bids on your players.</div>'
      : `<table class="grid"><thead><tr><th>PLAYER</th><th>POS</th><th class="num">OVR</th><th>FROM</th><th class="num">FEE</th><th></th></tr></thead><tbody>${state.offers
          .map((o) => {
            const p = club.squad.find((x) => x.id === o.playerId);
            if (!p) return '';
            const buyer = teamById(state.league, o.fromClubId);
            return `<tr><td>${p.name} ${xiTag(p, xiIds)}${p.transferable || p.listed ? ' <span class="badge-listed" title="On your transfer list">LISTED</span>' : ''}${p.suspendedUntilSeasonEnd ? ` ${suspendedBadge()}` : ''}</td><td>${p.pos}</td><td class="num">${p.ovr}</td><td>${buyer.name}</td><td class="num">${money(o.fee)}</td>
              <td><button data-action="offer-accept:${o.id}">ACCEPT</button> <button data-action="offer-counter:${o.id}" title="Demand a higher fee">COUNTER</button> <button data-action="offer-reject:${o.id}">REJECT</button></td></tr>`;
          })
          .join('')}</tbody></table>`;

  const targetRows = rows
    .map((r) => {
      const p = r.player;
      const fee = r.counter ?? r.asking;
      const refuses = open && r.refuses;
      const rumour = rumourByPlayer.get(p.id);
      const blockedTip = 'This club has blacklisted you for the rest of the season';
      const refusesTip = 'Refuses to drop into a relegation battle — he will not discuss terms';
      const lockedTip = "Joined in last transfer window. Won't move again";
      const suspendedTip = 'Banned until the end of the season after an FA scandal — cannot be transferred';
      const ownTip = 'Already in your squad — not available to buy';
      const rumourTip = rumour ? (rumour.bid !== null ? `Rival bid ${money(rumour.bid)}` : 'Passive interest — window closed') : '';
      const status = r.mine
        ? `<span class="badge-own" title="${ownTip}">P1 SQUAD</span>`
        : r.suspended
          ? suspendedBadge(suspendedTip)
          : r.free
            ? 'Free Agent'
            : r.locked
              ? 'LOCKED'
              : rumour
                ? `${rumour.rivalName} ${rumour.offer ? 'made an offer' : 'shows interest'}`
                : r.listed
                  ? 'Listed'
                  : '';
      const action = r.mine
        ? '<span class="muted">—</span>'
        : r.suspended
          ? suspendedBadge(suspendedTip)
          : !open
            ? '<span class="muted">CLOSED</span>'
            : refuses
              ? `<span class="badge-refuses" title="${refusesTip}">REFUSES</span>`
              : r.blocked
                ? `<span class="badge-refuses" title="${blockedTip}">BLACKLISTED</span>`
                : r.locked
                  ? `<span class="badge-locked" title="${lockedTip}">LOCKED</span>`
                  : r.free
                    ? freeCapReached
                      ? `<button disabled title="${freeCapTip}">SIGN FREE</button> <span class="badge-locked" title="${freeCapTip}">CAP ${freeUsed}/${FREE_AGENT_WINDOW_CAP}</span>`
                      : `<button data-action="sign:${p.id}" title="Salary ${money(r.salary)} is deducted from your budget">SIGN FREE</button>`
                    : `<button data-action="bid:${p.id}" title="Pay ${money(fee)} + ${money(r.salary)} salary">PAY TRANSFER FEE</button> <button data-action="makeoffer:${p.id}" title="Offer a custom fee (plus ${money(r.salary)} salary)">MAKE AN OFFER</button>`;
      const rowCls = [
        ui.targetId === p.id ? 'row-target' : '',
        r.mine ? 'row-own' : r.blocked || refuses ? 'row-refuses' : r.locked || r.suspended ? 'row-locked' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<tr class="${rowCls}">
        <td>${p.name}${r.listed ? ' <span class="badge-listed" title="Transfer-listed by their club">LISTED</span>' : ''}${r.mine && r.suspended ? ` ${suspendedBadge(suspendedTip)}` : ''}</td>
        <td>${p.pos}</td><td class="num">${p.age}</td><td class="num"><b>${p.ovr}</b></td>
        <td>${r.clubName}</td>
        <td class="num">${r.mine ? '—' : money(fee)}</td>
        <td class="num">${money(r.salary)}</td>
        <td${status ? (rumour ? ` title="${rumourTip}"` : r.locked ? ` title="${lockedTip}"` : r.suspended ? ` title="${suspendedTip}"` : '') : ' class="muted"'}>${status || '—'}</td>
        <td>${action}</td>
      </tr>`;
    })
    .join('');

  const rumourRows = rumours
    .map((r) => {
      const p = r.player;
      const blocked = isBlocked(state, r.clubId);
      const asking = askingPrice(p);
      const refuses = open && refusesToJoin(state, teamById(state.league, r.clubId), p);
      const action = !open
        ? '<span class="muted">CLOSED</span>'
        : `<button data-action="rumour-find:${p.id}" title="Highlight this target in the wanted list">VIEW</button> ${
            refuses
              ? '<span class="badge-refuses" title="Refuses to join a relegation battle">REFUSES</span>'
              : blocked
                ? '<span class="badge-refuses" title="That club has blacklisted you for the rest of the season">BLACKLISTED</span>'
                : `<button data-action="rumour-bid:${p.id}" title="Pay ${money(asking)} to gazump the rival">PAY TRANSFER FEE</button>`
          }`;
      const rivalSub = r.offer ? (r.listed ? 'LISTED TARGET' : 'TARGET') : 'PASSIVE INTEREST';
      return `<tr class="${blocked || refuses ? 'row-refuses' : ''}">
        <td>${p.name}<br><span class="muted">${p.pos} · ${r.clubName}</span></td>
        <td>${r.rivalName}<br><span class="muted">${rivalSub}</span></td>
        <td class="num">${r.bid !== null ? money(r.bid) : '—'}</td>
        <td>${action}</td>
      </tr>`;
    })
    .join('');
  const rumourHtml =
    rumours.length === 0
      ? '<div class="muted">No rival activity in the market right now.</div>'
      : `<table class="grid rumour-table"><thead><tr><th>TARGET</th><th>RIVAL</th><th class="num">${open ? 'RIVAL BID' : 'INTEREST'}</th><th></th></tr></thead><tbody>${rumourRows}</tbody></table>`;

  const transferLogRows = state.transferLog
    .slice()
    .reverse()
    .map(
      (r) => `<tr>
        <td>${esc(r.name)} <span class="badge-locked" title="Joined in last transfer window. Won't move again">LOCKED</span><br><span class="muted">${r.pos} · ${r.date}</span></td>
        <td>${esc(r.fromClub)} → ${esc(r.toClub)}</td>
        <td class="num">${r.fee > 0 ? money(r.fee) : 'FREE'}</td>
      </tr>`,
    )
    .join('');
  const transferLogHtml =
    state.transferLog.length === 0
      ? '<div class="muted">No completed transfers yet.</div>'
      : `<table class="grid rumour-table latest-transfers"><thead><tr><th>PLAYER</th><th>MOVE</th><th class="num">FEE</th></tr></thead><tbody>${transferLogRows}</tbody></table>`;

  const sortArrow = (key: TargetSort): string => (ui.filter.sort === key ? (ui.filter.dir === 'asc' ? ' ▲' : ' ▼') : '');
  const roleOptions: (Pos | 'ALL')[] = ['ALL', 'GK', 'LB', 'CB', 'RB', 'LM', 'CM', 'RM', 'LW', 'ST', 'RW'];

  return `<div class="row">
    <div class="col" style="flex:2;min-width:520px">
      <div class="panel">
        <h2>TRANSFER WINDOW — ${open ? 'OPEN UNTIL 31 JAN' : 'CLOSED'} — BUDGET ${money(state.budget)} — SQUAD ${club.squad.length}</h2>
        <div class="muted">${open ? 'PAY TRANSFER FEE pays the Transfer fee shown. MAKE AN OFFER opens a fee slider — clubs may accept, counter, reject, or BLACKLIST you after a lowball. Every signing pays the fee plus the player\'s salary out of your budget.' : 'The window is shut. No deals can be done until next season.'}</div>
      </div>
      <div class="panel">
        <h2>BIDS FOR YOUR PLAYERS</h2>
        ${offersHtml}
      </div>
      <div class="panel">
        <h2>WANTED LIST — SHOWING ${rows.length} OF ${total} PLAYERS</h2>
        <div class="row filter-row">
          <label>ROLE <select data-change="f-pos">${roleOptions
            .map((v) => `<option value="${v}" ${ui.filter.pos === v ? 'selected' : ''}>${v}</option>`)
            .join('')}</select></label>
          <label>MARKET <select data-change="f-mode">${(['ALL', 'BUY', 'FREE'] as TargetMode[])
            .map(
              (v) =>
                `<option value="${v}" ${ui.filter.mode === v ? 'selected' : ''}>${v === 'BUY' ? 'CLUB PLAYERS' : v === 'FREE' ? 'FREE AGENTS' : 'ALL'}</option>`,
            )
            .join('')}</select></label>
          <label>MAX VALUE £k <input type="number" data-change="f-max" value="${ui.filter.maxFee ?? ''}" min="0" step="50"></label>
          <button class="${ui.filter.hideOverBudget ? 'active' : ''}" data-action="toggle-funds" title="Hide players whose transfer fee plus salary exceeds your ${money(state.budget)} budget">FUNDS AVAILABLE</button>
          <button class="${ui.filter.tacticOnly ? 'active' : ''}" data-action="toggle-tactic" title="Only show roles that exist in your ${state.formation} formation">FORMATION FIT</button>
          <button class="${ui.filter.listedOnly ? 'active' : ''}" data-action="toggle-listed" title="Only show transfer-listed players — they accept lower fees and softer wages">LISTED</button>
          <button data-action="clear-filters" title="Reset role, market, max value, budget, tactic, listed filter and sorting">CLEAR FILTERS</button>
        </div>
        ${freeCapAlertHtml}
        <table class="grid"><thead><tr>
          <th>NAME</th><th>POS</th><th class="num">AGE</th>
          <th class="num sortable" data-action="sort:ovr" title="Sort by OVR">OVR${sortArrow('ovr')}</th>
          <th>CLUB</th>
          <th class="num sortable" data-action="sort:value" title="Sort by transfer fee">TRANSFER FEE${sortArrow('value')}</th>
          <th class="num">SALARY</th>
          <th>STATUS</th>
          <th>ACTION</th>
        </tr></thead><tbody>${targetRows || '<tr><td colspan="9" class="muted">No players match those filters.</td></tr>'}</tbody></table>
      </div>
    </div>
    <div class="col" style="min-width:320px;max-width:460px">
      <div class="panel">
        <h2>STATUS LEGEND</h2>
        <div class="status-legend">
          <div class="status-legend-item"><span class="legend-term"><span class="badge-listed">LISTED</span></span><span>Transfer-listed by their club — cheaper fees, softer wages.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-own">P1 SQUAD</span></span><span>Your own squad, not for sale.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-suspended">SUSPENDED</span></span><span>Banned until the end of the season after an FA scandal — no transfer.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-refuses">BLACKLISTED</span></span><span>Club has blacklisted you for the rest of the season — bottom-five relegation rivals may do this the moment you bid.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-refuses">REFUSES</span></span><span>Will not join a relegation battle.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-locked">LOCKED</span></span><span>Already moved this window — won't move again.</span></div>
        </div>
      </div>
      <div class="panel">
        <h2>RIVAL TRANSFERS / RUMOURS</h2>
        <div class="muted small" style="margin-bottom:4px">Relegation rivals circling the same targets. VIEW jumps to the player; PAY TRANSFER FEE gazumps them at the asking price. Rival offers only appear while the window is open.</div>
        ${rumourHtml}
      </div>
      <div class="panel">
        <h2>LATEST TRANSFERS</h2>
        <div class="muted small" style="margin-bottom:4px">Append-only ledger of completed moves. Moved players are locked for the rest of the window — joined in last transfer window, won't move again.</div>
        ${transferLogHtml}
      </div>
    </div>
  </div>`;
}

function trainingHtml(): string {
  const club = currentClub(state);
  const tr = state.training;
  const used = pointsCommitted(tr);
  const free = TEAM_TRAINING_POINTS - used;

  const teamRows = TEAM_FOCUSES.map((f) => {
    const pts = tr.teamPoints[f.key] ?? 0;
    const prog = tr.teamProgress[f.key] ?? 0;
    return `<div class="train-row">
      <div class="train-label"><b>${f.label.toUpperCase()}</b><br><span class="muted">${f.desc}</span></div>
      <div class="train-controls">
        <button data-action="train-dec:${f.key}" ${pts <= 0 ? 'disabled' : ''} title="Take one point out">-</button>
        <span class="train-pts mono">${pts}</span>
        <button data-action="train-inc:${f.key}" ${free <= 0 ? 'disabled' : ''} title="Put one point in">+</button>
      </div>
      <div class="train-progress">
        <div class="meter"><div class="meter-fill" style="width:${prog}%"></div></div>
        <span class="mono">${Math.round(prog)}%</span>
      </div>
    </div>`;
  }).join('');

  const xiIds = new Set(resolveXI(club, state.startingXI, state.formation).xi.map((p) => p.id));
  const sorted = club.squad
    .slice()
    .sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr);
  const xiSorted = sorted.filter((p) => xiIds.has(p.id));
  const benchSorted = sorted.filter((p) => !xiIds.has(p.id));
  const takenIds = new Set(tr.individuals.map((x) => x.playerId).filter((id): id is string => id !== null));
  const individualRows = tr.individuals
    .map((prog, i) => {
      const player = prog.playerId ? club.squad.find((p) => p.id === prog.playerId) ?? null : null;
      const optFor = (p: Player): string => {
        const taken = takenIds.has(p.id) && prog.playerId !== p.id;
        return `<option value="${p.id}" ${prog.playerId === p.id ? 'selected' : ''} ${taken ? 'disabled' : ''}>${p.pos} ${p.name} (OVR ${p.ovr}, age ${p.age})</option>`;
      };
      const playerOpts =
        `<optgroup label="Starting XI">${xiSorted.map(optFor).join('')}</optgroup>` +
        `<optgroup label="Bench / Reserves">${benchSorted.map(optFor).join('')}</optgroup>`;
      const keys = trainingKeysFor(player !== null && player.pos === 'GK');
      const attrOpts = (key: AttrKey): string => {
        const current = keys.includes(key) ? key : keys[0];
        return keys
          .map(
            (k) =>
              `<option value="${k}" ${current === k ? 'selected' : ''}>${ATTR_LABELS[k]}${player ? ` (${player.attrs[k]})` : ''}</option>`,
          )
          .join('');
      };
      const bar = player
        ? `<div class="train-progress">
            <div class="meter"><div class="meter-fill" style="width:${prog.progress}%"></div></div>
            <span class="mono">${prog.progress}%</span>
          </div>`
        : '<div class="muted small">Pick a player to start this programme.</div>';
      return `<div class="train-ind">
        <div class="train-ind-head">PROGRAMME ${i + 1}${player ? ` — ${player.name.toUpperCase()}` : ''}</div>
        <div class="row">
          <label>PLAYER <select data-change="train-player:${i}"><option value="">— nobody —</option>${playerOpts}</select></label>
          <label>A <select data-change="train-attrA:${i}">${attrOpts(prog.attrA)}</select></label>
          <label>B <select data-change="train-attrB:${i}">${attrOpts(prog.attrB)}</select></label>
        </div>
        ${bar}
      </div>`;
    })
    .join('');

  return `<div class="row">
    <div class="col">
      <div class="panel">
        <h2>TEAM TRAINING POINTS — ${used} / ${TEAM_TRAINING_POINTS} ASSIGNED</h2>
        <div class="muted small" style="margin-bottom:6px">Set it once — points apply every week until you change them. ${free} point(s) still free.</div>
        ${teamRows}
        <div class="muted small">At 100% every fit player in the squad gains the category's attribute.</div>
      </div>
    </div>
    <div class="col">
      <div class="panel">
        <h2>INDIVIDUAL FOCUS — UP TO 3 PLAYERS, 2 ATTRIBUTES EACH</h2>
        ${individualRows}
        <div class="muted small">Runs every week automatically. Young players can jump +2. Goalkeepers train Reflexes, Handling and Positioning instead of outfield drills. Pushing a player under 55 fitness risks a training-ground injury.</div>
      </div>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ dialogs

function iconSymbol(icon: IconKind): string {
  return icon === 'warn' ? '!' : icon === 'error' ? 'X' : 'i';
}

function msgDialog(title: string, icon: IconKind, body: string, buttons: DialogButton[]): DialogState {
  return { kind: 'msg', title, icon, body, buttons };
}

function okDialog(title: string, icon: IconKind, body: string): DialogState {
  return msgDialog(title, icon, body, [{ label: 'OK', action: 'dialog-close' }]);
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function isDeadlineMoment(): boolean {
  return state.date.day === 31 && state.date.month === 1 && state.date.year === 1999 && isWindowOpen(state);
}

function nextDialog(): void {
  if (ui.dialog) return;
  if (state.verdict && !ui.verdictSeen) {
    ui.dialog = { kind: 'verdict' };
    return;
  }
  if (!ui.deadlineSeen && isDeadlineMoment()) {
    ui.dialog = { kind: 'deadline' };
    return;
  }
  if (state.pendingDrama) {
    if (currentDrama(state)) ui.dialog = { kind: 'drama' };
    else state.pendingDrama = null;
  }
}

function dialogHtml(): string {
  const dlg = ui.dialog;
  if (!dlg) return '';
  let title = '';
  let icon: IconKind = 'info';
  let body = '';
  let buttons = '';
  if (dlg.kind === 'msg') {
    title = dlg.title;
    icon = dlg.icon;
    body = dlg.body;
    buttons = dlg.buttons.map((b) => `<button data-action="${b.action}">${b.label}</button>`).join('');
  } else if (dlg.kind === 'newrun') {
    title = 'NEW RUN';
    body = `Start a fresh career. The same seed always produces the same league.<br><br>
      <label>SEED <input id="seed-input" type="number" value="${defaultSeed()}"></label>`;
    buttons = '<button data-action="newrun-start">START</button><button data-action="dialog-close">CANCEL</button>';
  } else if (dlg.kind === 'drama') {
    const cur = currentDrama(state);
    if (!cur) return '';
    title = `DRESSING ROOM — ${cur.def.title}`;
    icon = cur.def.icon;
    body = cur.def.text(cur.ctx);
    buttons = cur.def.choices.map((c, i) => `<button data-action="drama:${i}">${c.label}</button>`).join('');
  } else if (dlg.kind === 'deadline') {
    title = 'DEADLINE DAY — 31 JANUARY 1999';
    icon = 'warn';
    body = deadlineBody();
    buttons = '<button data-action="deadline-close">CLOSE THE WINDOW</button>';
  } else if (dlg.kind === 'verdict') {
    const v = state.verdict;
    if (!v) return '';
    title = v.title;
    icon = v.outcome === 'WIN' ? 'info' : 'error';
    body = v.lines.map((l) => esc(l)).join('<br>');
    buttons =
      '<button data-action="new-run-dialog">NEW RUN</button><button data-action="verdict-close">KEEP BROWSING</button>';
  } else if (dlg.kind === 'offer') {
    title = 'Incoming Offer \u2014 Club President';
    icon = 'info';
    body = offerBodyHtml();
    buttons =
      '<button class="big-btn" data-action="accept-contract">ACCEPT CONTRACT</button>' +
      '<button data-action="new-offer">NEW OFFER</button>';
  } else if (dlg.kind === 'makeoffer') {
    title = `MAKE OFFER \u2014 ${dlg.name}`;
    icon = 'info';
    const info = targetInfo(state, dlg.playerId);
    const salary = info ? info.salary : 0;
    const value = dlg.value;
    // Default to the exact Transfer fee the wanted list shows (counter ?? asking), same as PAY TRANSFER FEE.
    const fee = info ? info.counter ?? info.asking : value;
    const lo = Math.max(10, Math.round((value * 0.4) / 10) * 10);
    const affordable = Math.max(lo + 10, state.budget - salary);
    const hi = Math.max(lo + 10, Math.round(Math.min(Math.max(value * 2.2, lo + 10), affordable) / 10) * 10);
    const initial = clampNum(fee, lo, hi);
    body = `<div>Transfer fee <b>${money(initial)}</b>${initial !== value ? ` <span class="muted">(market value ${money(value)})</span>` : ''} · Salary <b>${money(salary)}</b> · Budget <b>${money(state.budget)}</b></div>
      <div class="slider-row">
        <input id="offer-fee-slider" type="range" min="${lo}" max="${hi}" step="10" value="${initial}">
        <div class="mono offer-readout" id="offer-fee-live">FEE ${money(initial)} + SALARY ${money(salary)} = ${money(initial + salary)} — REMAINING ${money(state.budget - initial - salary)}</div>
      </div>
      <div class="muted" style="margin-top:8px">Drag to set your fee. A lowball gets laughed off — and may get you blacklisted for the season. If the club accepts, the player's agent still haggles over salary.</div>`;
    buttons = '<button data-action="offer-submit">SUBMIT OFFER</button><button data-action="dialog-close">CANCEL</button>';
  } else if (dlg.kind === 'counteroffer') {
    const offer = state.offers.find((o) => o.id === dlg.offerId);
    if (!offer) return '';
    const lo = offer.fee;
    const hi = Math.max(lo + 10, Math.round((dlg.value * 2.5) / 10) * 10);
    const initial = clampNum(Math.round((dlg.value * 1.4) / 10) * 10, lo + 10, hi);
    title = `COUNTER OFFER — ${dlg.name}`;
    icon = 'warn';
    body = `<div>Current bid <b>${money(offer.fee)}</b> · Player value <b>${money(dlg.value)}</b></div>
      <div class="slider-row">
        <input id="offer-fee-slider" type="range" min="${lo}" max="${hi}" step="10" value="${initial}">
        <div class="mono offer-readout" id="offer-fee-live">DEMAND ${money(initial)} (was ${money(offer.fee)})</div>
      </div>
      <div class="muted" style="margin-top:8px">Ask for too much and the buyer walks away. They may also come back with one final number.</div>`;
    buttons = '<button data-action="counter-submit">SEND COUNTER</button><button data-action="dialog-close">CANCEL</button>';
  } else if (dlg.kind === 'terms') {
    title = `PERSONAL TERMS — ${dlg.name}`;
    icon = 'warn';
    const feeLine =
      dlg.fee > 0
        ? `The club accepted your <b>${money(dlg.fee)}</b> fee.`
        : `<b>${esc(dlg.name)}</b> is a free agent — no transfer fee.`;
    const minWage = Math.max(10, Math.round((dlg.salary * 0.55) / 5) * 5);
    const affordable = Math.max(minWage, Math.round(Math.max(0, state.budget - dlg.fee) / 5) * 5);
    const hi = Math.max(minWage, Math.min(dlg.salary, affordable));
    const lo = Math.min(minWage, hi);
    const initial = clampNum(Math.round(dlg.baseSalary / 5) * 5, lo, hi);
    const noteHtml = dlg.note ? `<div class="warn-box"><b>AGENT:</b> ${esc(dlg.note)}</div>` : '';
    body = `<div>${feeLine} Original salary was <b>${money(dlg.baseSalary)}</b>; ${esc(dlg.name)}'s agent now wants <b>${money(dlg.salary)}</b>.</div>
      <div style="margin-top:8px">Total outlay <b>${money(dlg.fee + dlg.salary)}</b> from a ${money(state.budget)} budget → <b>${money(state.budget - dlg.fee - dlg.salary)}</b> remaining.</div>
      ${noteHtml}
      <div class="slider-row">
        <input id="wage-slider" type="range" min="${lo}" max="${hi}" step="5" value="${initial}">
        <div class="mono offer-readout" id="wage-live">OFFER ${money(initial)} SALARY — TOTAL ${money(dlg.fee + initial)} — REMAINING ${money(state.budget - dlg.fee - initial)}</div>
      </div>
      <div class="muted" style="margin-top:8px">ACCEPT TERMS pays the agent's demand. Or slide a lower wage and OFFER WAGE: close and he accepts, middling and he counters, too low and his agent walks away. No fee is paid if the deal collapses.</div>`;
    buttons =
      '<button data-action="terms-accept">ACCEPT TERMS</button><button data-action="terms-wage">OFFER WAGE</button><button data-action="terms-walk">WALK AWAY</button>';
  }
  const wide = dlg.kind === 'offer' ? ' dialog-offer' : '';
  return `<div class="modal-backdrop"><div class="dialog${wide}">
      <div class="titlebar"><span class="titlebar-text">${title}</span></div>
      <div class="dialog-body"><div class="dlg-icon ${icon}">${iconSymbol(icon)}</div><div class="dialog-content">${body}</div></div>
      <div class="dialog-buttons">${buttons}</div>
    </div></div>`;
}

/** The president's welcome note, shown before the manager reaches the dashboard. */
function offerBodyHtml(): string {
  const club = currentClub(state);
  const pos = positionOf(state.league.table, state.clubId);
  const row = rowOf(state.league.table, state.clubId);
  const fromSafety = pointsToSafety(state);
  const mood = cityMoodOf(state.moodValue);
  const rng = new RNG(mixSeed(state.seed, 4242, 17));
  const brief = presidentBriefing(rng, {
    clubName: club.name,
    position: pos,
    points: row.pts,
    fromSafety,
    budget: state.budget,
    mood,
    trust: state.boardTrust,
    matchesLeft: TOTAL_MATCHDAYS + 1 - state.matchday,
  });
  const fact = (k: string, v: string): string => `<tr><th>${k}</th><td class="mono">${v}</td></tr>`;
  const budgetCell = ui.budgetRevealed
    ? `<span class="budget-cell"><b class="mono">${money(state.budget)}</b> <button class="mini budget-toggle" data-action="toggle-budget" title="Mask the starting transfer budget again">HIDE</button></span>`
    : `<span class="budget-cell"><span class="budget-mask" aria-label="Transfer budget hidden">£?,???</span> <button class="mini budget-toggle" data-action="toggle-budget" title="Reveal the starting transfer budget for this roll">SHOW</button></span>`;
  return `<div class="offer">
    <div class="offer-letter">
      <div class="offer-greeting">${esc(brief.greeting)}</div>
      ${brief.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
      <div class="offer-sign">— The President, ${esc(club.name)}</div>
    </div>
    <table class="grid offer-facts">
      ${fact('LEAGUE POSITION', `${ordinal(pos)} of 20`)}
      ${fact('POINTS FROM SAFETY', `${fromSafety > 0 ? '+' : ''}${fromSafety}`)}
      <tr><th>TRANSFER BUDGET</th><td class="mono">${budgetCell}</td></tr>
      ${fact('CITY MOOD', mood)}
      ${fact('BOARD TRUST', `${state.boardTrust}%`)}
      ${fact('REALISTIC SURVIVAL ODDS', `${brief.oddsPct}%`)}
    </table>
  </div>`;
}

function deadlineBody(): string {
  const club = currentClub(state);
  const resolved = resolveXI(club, state.startingXI, state.formation);
  const xiIds = new Set(resolved.xi.map((p) => p.id));
  const specials = state.freeAgents.filter((p) => state.deadlineSpecials.includes(p.id));
  let html = '<div><b>The window slams shut at midnight. Decide now.</b></div>';
  if (state.offers.length === 0) {
    html += '<div>No outstanding bids on your players.</div>';
  } else {
    html +=
      '<table class="grid dialog-list"><thead><tr><th>PLAYER</th><th>POS</th><th class="num">OVR</th><th>CLUB</th><th class="num">FEE</th><th></th></tr></thead><tbody>';
    for (const o of state.offers) {
      const p = club.squad.find((x) => x.id === o.playerId);
      if (!p) continue;
      const buyer = teamById(state.league, o.fromClubId);
      html += `<tr><td>${p.name} ${xiTag(p, xiIds)}</td><td>${p.pos}</td><td class="num">${p.ovr}</td><td>${buyer.name}</td><td class="num">${money(o.fee)}</td>
        <td><button data-action="offer-accept:${o.id}">ACCEPT</button> <button data-action="offer-counter:${o.id}">COUNTER</button> <button data-action="offer-reject:${o.id}">REJECT</button></td></tr>`;
    }
    html += '</tbody></table>';
  }
  if (specials.length > 0) {
    html +=
      '<table class="grid dialog-list"><thead><tr><th>VETERAN</th><th>POS</th><th class="num">AGE</th><th class="num">OVR</th><th class="num">WAGE</th><th></th></tr></thead><tbody>';
    for (const p of specials) {
      html += `<tr><td>${p.name}</td><td>${p.pos}</td><td class="num">${p.age}</td><td class="num">${p.ovr}</td><td class="num">${money(transferSalary(p))}/wk</td>
        <td><button data-action="sign:${p.id}">SIGN</button></td></tr>`;
    }
    html += '</tbody></table>';
  }
  return html;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ------------------------------------------------------------------ events

function onClick(e: MouseEvent): void {
  const el = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
  if (!el) return;
  handleAction(el.getAttribute('data-action') ?? '');
}

function onChange(e: Event): void {
  const el = e.target as HTMLElement;
  const key = el.getAttribute('data-change');
  if (!key) return;
  handleChange(key, (el as HTMLInputElement).value);
}

/** Live readout for the offer / counter-offer fee sliders. */
function onInput(e: Event): void {
  const el = e.target as HTMLElement;
  if (el.id === 'wage-slider') {
    const dlg = ui.dialog;
    const box = document.getElementById('wage-live');
    if (!dlg || dlg.kind !== 'terms' || !box) return;
    const wage = parseInt((el as HTMLInputElement).value, 10);
    if (!Number.isFinite(wage)) return;
    box.textContent = `OFFER ${money(wage)} SALARY — TOTAL ${money(dlg.fee + wage)} — REMAINING ${money(state.budget - dlg.fee - wage)}`;
    return;
  }
  if (el.id !== 'offer-fee-slider') return;
  const dlg = ui.dialog;
  const box = document.getElementById('offer-fee-live');
  if (!dlg || !box) return;
  const fee = parseInt((el as HTMLInputElement).value, 10);
  if (!Number.isFinite(fee)) return;
  if (dlg.kind === 'makeoffer') {
    const info = targetInfo(state, dlg.playerId);
    const salary = info ? info.salary : 0;
    box.textContent = `FEE ${money(fee)} + SALARY ${money(salary)} = ${money(fee + salary)} — REMAINING ${money(state.budget - fee - salary)}`;
  } else if (dlg.kind === 'counteroffer') {
    box.textContent = `DEMAND ${money(fee)} (was ${money(dlg.currentFee)})`;
  }
}

function handleChange(rawKey: string, value: string): void {
  const colon = rawKey.indexOf(':');
  const key = colon < 0 ? rawKey : rawKey.slice(0, colon);
  const idx = colon < 0 ? -1 : parseInt(rawKey.slice(colon + 1), 10);
  switch (key) {
    case 'form': {
      const next = value as Formation;
      const club = currentClub(state);
      state.startingXI = remapStartingXI(club, state.startingXI, state.formation, next);
      state.formation = next;
      ui.selSlot = null;
      ui.benchSel = null;
      ui.assistLog = [];
      ui.assistShown = [];
      persist();
      render();
      return;
    }
    case 'mental':
      state.mentality = value as Mentality;
      persist();
      render();
      return;
    case 'f-pos':
      ui.filter.pos = value as Pos | 'ALL';
      render();
      return;
    case 'f-mode':
      ui.filter.mode = value as TargetMode;
      render();
      return;
    case 'f-max': {
      const n = parseInt(value, 10);
      ui.filter.maxFee = Number.isFinite(n) ? n : null;
      render();
      return;
    }
    case 'train-player':
      setIndividualPlayer(state, idx, value === '' ? null : value);
      persist();
      render();
      return;
    case 'train-attrA':
      setIndividualAttr(state, idx, 'a', value as AttrKey);
      persist();
      render();
      return;
    case 'train-attrB':
      setIndividualAttr(state, idx, 'b', value as AttrKey);
      persist();
      render();
      return;
    default:
      return;
  }
}

function handleAction(action: string): void {
  const sep = action.indexOf(':');
  const head = sep < 0 ? action : action.slice(0, sep);
  const arg = sep < 0 ? '' : action.slice(sep + 1);

  switch (head) {
    case 'tab':
      if (ui.session) return;
      ui.tab = arg as TabKey;
      if (ui.tab === 'training') ui.trainingVisited = true;
      ui.selSlot = null;
      ui.benchSel = null;
      ui.targetId = null;
      render();
      return;
    case 'toggle-budget':
      ui.budgetRevealed = !ui.budgetRevealed;
      render();
      return;
    case 'train-open':
      if (ui.session) return;
      ui.tab = 'training';
      ui.trainingVisited = true;
      ui.selSlot = null;
      ui.benchSel = null;
      ui.targetId = null;
      render();
      return;
    case 'train-ignore':
      ui.trainingReminderIgnored = true;
      render();
      return;
    case 'dismiss-scandal':
      ui.scandalSeen = true;
      render();
      return;
    case 'close-lineup-notes': {
      const club = currentClub(state);
      ui.lineupNotesClosed = resolveXI(club, state.startingXI, state.formation).warnings.join('|');
      render();
      return;
    }
    case 'close-free-cap-alert':
      ui.freeCapAlertClosed = `${state.season}|${isWindowOpen(state)}|${freeAgentSigningsUsed(state)}`;
      render();
      return;
    case 'crt':
      ui.crt = !ui.crt;
      render();
      return;
    case 'slot': {
      const idx = parseInt(arg, 10);
      if (ui.benchSel !== null) {
        // A sub is staged: clicking a slot completes the swap into it.
        pickPlayer(ui.benchSel, idx);
        return;
      }
      ui.selSlot = ui.selSlot === idx ? null : idx;
      render();
      return;
    }
    case 'bench':
      selectBench(arg);
      return;
    case 'pick':
      pickPlayer(arg);
      return;
    case 'clear-slot':
      clearSlot();
      return;
    case 'transferable':
      toggleTransferable(state, arg);
      persist();
      render();
      return;
    case 'release': {
      const text = releasePlayer(state, arg);
      persist();
      ui.selSlot = null;
      ui.benchSel = null;
      ui.assistLog = ui.assistLog.filter((e) => e.outId !== arg && e.inId !== arg);
      ui.assistShown = ui.assistShown.filter((e) => e.outId !== arg && e.inId !== arg);
      ui.dialog = okDialog('RELEASE PLAYER', text.startsWith('RELEASED:') ? 'warn' : 'info', esc(text));
      render();
      return;
    }
    case 'assist-accept':
      acceptSuggestion(arg);
      return;
    case 'assist-reject':
      rejectSuggestion(arg);
      return;
    case 'assist-accept-all':
      resolveAllSuggestions(true);
      return;
    case 'assist-reject-all':
      resolveAllSuggestions(false);
      return;
    case 'doctor': {
      const text = sendToDoctor(state, arg);
      persist();
      ui.dialog = okDialog('SPECIALIST DOCTOR', 'info', esc(text));
      render();
      return;
    }
    case 'sort': {
      const key: TargetSort = arg === 'ovr' ? 'ovr' : 'value';
      if (ui.filter.sort === key) ui.filter.dir = ui.filter.dir === 'asc' ? 'desc' : 'asc';
      else {
        ui.filter.sort = key;
        ui.filter.dir = 'desc';
      }
      render();
      return;
    }
    case 'accept-contract':
      ui.dialog = null;
      nextDialog();
      render();
      return;
    case 'new-offer':
      startNewRun(defaultSeed());
      return;
    case 'mute':
      ui.muted = !ui.muted;
      render();
      return;
    case 'new-run-dialog':
      ui.dialog = { kind: 'newrun' };
      render();
      return;
    case 'newrun-start': {
      const input = document.getElementById('seed-input') as HTMLInputElement | null;
      const seed = input ? parseInt(input.value, 10) : NaN;
      if (!Number.isFinite(seed) || seed <= 0) {
        ui.dialog = okDialog('INVALID SEED', 'warn', 'The seed must be a positive whole number.');
        render();
        return;
      }
      startNewRun(seed >>> 0);
      return;
    }
    case 'dialog-close':
      ui.dialog = null;
      nextDialog();
      render();
      return;
    case 'deadline-close':
      ui.dialog = null;
      ui.deadlineSeen = true;
      nextDialog();
      render();
      return;
    case 'start-full':
      startFullSim();
      return;
    case 'start-watch':
      startWatch();
      return;
    case 'sim-season':
      simulateSeasonEnd();
      return;
    case 'm-pause':
      ui.paused = !ui.paused;
      ui.flash = '';
      render();
      scheduleTick();
      return;
    case 'm-speed':
      ui.speed = arg === '3' ? 3 : 1;
      ui.paused = false;
      render();
      scheduleTick();
      return;
    case 'm-skip':
      if (ui.session) {
        clearTick();
        tickSession(ui.session, 200);
        ui.flash = '';
        refreshBoothNow();
        renderContentOnly();
      }
      return;
    case 'm-mental':
      if (ui.session) {
        const live = playerLive();
        setLiveMentality(live, playerSideKey(live), arg as Mentality);
        renderContentOnly();
      }
      return;
    case 'm-continue':
      continueAfterMatch();
      return;
    case 'train-inc':
      allocateTeamPoints(state, arg as TeamFocus, 1);
      persist();
      render();
      return;
    case 'train-dec':
      allocateTeamPoints(state, arg as TeamFocus, -1);
      persist();
      render();
      return;
    case 'toggle-funds':
      ui.filter.hideOverBudget = !ui.filter.hideOverBudget;
      render();
      return;
    case 'toggle-tactic':
      ui.filter.tacticOnly = !ui.filter.tacticOnly;
      render();
      return;
    case 'toggle-listed':
      ui.filter.listedOnly = !ui.filter.listedOnly;
      render();
      return;
    case 'clear-filters':
      ui.filter = { pos: 'ALL', mode: 'ALL', maxFee: null, hideOverBudget: false, sort: 'value', dir: 'desc', tacticOnly: false, listedOnly: false };
      render();
      return;
    case 'makeoffer': {
      const info = targetInfo(state, arg);
      if (!info || info.free) return;
      if (info.blocked) {
        ui.dialog = okDialog('BLACKLISTED', 'error', `${esc(info.clubName)} have blacklisted you for the rest of the season. No offers will be considered.`);
        render();
        return;
      }
      ui.dialog = { kind: 'makeoffer', playerId: arg, name: info.player.name, value: info.player.value };
      render();
      return;
    }
    case 'offer-submit': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'makeoffer') return;
      const input = document.getElementById('offer-fee-slider') as HTMLInputElement | null;
      const fee = input ? parseInt(input.value, 10) : NaN;
      if (!Number.isFinite(fee) || fee <= 0) {
        ui.dialog = okDialog('INVALID OFFER', 'warn', 'Set a positive fee with the slider.');
        render();
        return;
      }
      const outcome = makeOffer(state, dlg.playerId, fee);
      persist();
      if (outcome.status === 'PLAYER_TERMS') {
        ui.dialog = {
          kind: 'terms',
          playerId: dlg.playerId,
          name: dlg.name,
          fee: outcome.fee,
          baseSalary: outcome.baseSalary,
          salary: outcome.salary,
          note: '',
        };
      } else if (outcome.status === 'COUNTER') {
        ui.dialog = msgDialog('COUNTER OFFER', 'warn', esc(outcome.text), [
          { label: `MATCH ${money(outcome.fee)}`, action: `bid:${dlg.playerId}` },
          { label: 'WALK AWAY', action: 'dialog-close' },
        ]);
      } else {
        ui.dialog = okDialog(
          outcome.status === 'ACCEPTED' ? 'DEAL DONE' : 'OFFER REJECTED',
          outcome.status === 'ACCEPTED' ? 'info' : 'warn',
          esc(outcome.text),
        );
      }
      render();
      return;
    }
    case 'offer-counter': {
      const offer = state.offers.find((o) => o.id === arg);
      if (!offer) return;
      const club = currentClub(state);
      const p = club.squad.find((x) => x.id === offer.playerId);
      if (!p) return;
      ui.dialog = { kind: 'counteroffer', offerId: offer.id, playerId: p.id, name: p.name, value: p.value, currentFee: offer.fee };
      render();
      return;
    }
    case 'counter-submit': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'counteroffer') return;
      const input = document.getElementById('offer-fee-slider') as HTMLInputElement | null;
      const fee = input ? parseInt(input.value, 10) : NaN;
      if (!Number.isFinite(fee) || fee <= 0) {
        ui.dialog = okDialog('INVALID COUNTER', 'warn', 'Set a positive demand with the slider.');
        render();
        return;
      }
      const text = counterIncomingOffer(state, dlg.offerId, fee);
      persist();
      ui.dialog = okDialog('COUNTER OFFER', 'info', esc(text));
      render();
      return;
    }
    case 'terms-accept': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'terms') return;
      const outcome = completeTerms(state, dlg.playerId, dlg.fee, dlg.salary);
      persist();
      ui.dialog = okDialog(
        outcome.status === 'ACCEPTED' ? 'DEAL DONE' : 'DEAL FAILED',
        outcome.status === 'ACCEPTED' ? 'info' : 'warn',
        esc(outcome.text),
      );
      render();
      return;
    }
    case 'terms-walk': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'terms') return;
      ui.dialog = okDialog('DEAL OFF', 'warn', `You walk away from the table. ${esc(dlg.name)} stays where he is and no fee is paid.`);
      render();
      return;
    }
    case 'terms-wage': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'terms') return;
      const input = document.getElementById('wage-slider') as HTMLInputElement | null;
      const offer = input ? parseInt(input.value, 10) : NaN;
      if (!Number.isFinite(offer) || offer <= 0) {
        ui.dialog = okDialog('INVALID WAGE', 'warn', 'Set a positive wage offer with the slider.');
        render();
        return;
      }
      const outcome = negotiateWage(state, dlg.playerId, dlg.fee, dlg.salary, offer);
      persist();
      if (outcome.status === 'COUNTER') {
        ui.dialog = { ...dlg, salary: outcome.salary, note: outcome.text };
      } else {
        ui.dialog = okDialog(
          outcome.status === 'ACCEPTED' ? 'DEAL DONE' : 'DEAL OFF',
          outcome.status === 'ACCEPTED' ? 'info' : 'warn',
          esc(outcome.text),
        );
      }
      render();
      return;
    }
    case 'verdict-close':
      ui.verdictSeen = true;
      ui.dialog = null;
      render();
      return;
    case 'view-verdict':
      ui.dialog = { kind: 'verdict' };
      render();
      return;
    case 'bid':
    case 'rumour-bid':
      runBid(arg);
      return;
    case 'rumour-find':
      jumpToTarget(arg);
      return;
    case 'sign': {
      const info = targetInfo(state, arg);
      const outcome = signFreeAgent(state, arg);
      persist();
      if (outcome.status === 'PLAYER_TERMS') {
        ui.dialog = {
          kind: 'terms',
          playerId: arg,
          name: info ? info.player.name : arg,
          fee: outcome.fee,
          baseSalary: outcome.baseSalary,
          salary: outcome.salary,
          note: '',
        };
      } else {
        ui.dialog = okDialog(
          outcome.status === 'ACCEPTED' ? 'SIGNED' : 'DEAL FAILED',
          outcome.status === 'ACCEPTED' ? 'info' : 'warn',
          esc(outcome.text),
        );
      }
      render();
      return;
    }
    case 'offer-accept': {
      const text = acceptOffer(state, arg);
      persist();
      ui.dialog = okDialog('TRANSFER', 'info', esc(text));
      render();
      return;
    }
    case 'offer-reject': {
      const text = rejectOffer(state, arg);
      persist();
      ui.dialog = okDialog('BID REJECTED', 'warn', esc(text));
      render();
      return;
    }
    case 'drama': {
      const outcome = resolveDrama(state, parseInt(arg, 10));
      persist();
      ui.dialog = okDialog('RESULT', 'info', esc(outcome ? outcome.text : 'The moment passes.'));
      render();
      return;
    }
    default:
      return;
  }
}

/** One-click asking-price bid, shared by the wanted list and the rival rumour panel. */
function runBid(playerId: string): void {
  const info = targetInfo(state, playerId);
  const outcome = bidForPlayer(state, playerId);
  persist();
  if (outcome.status === 'PLAYER_TERMS') {
    ui.dialog = {
      kind: 'terms',
      playerId,
      name: info ? info.player.name : playerId,
      fee: outcome.fee,
      baseSalary: outcome.baseSalary,
      salary: outcome.salary,
      note: '',
    };
  } else if (outcome.status === 'COUNTER') {
    ui.dialog = msgDialog('COUNTER OFFER', 'warn', esc(outcome.text), [
      { label: `MATCH ${money(outcome.fee)}`, action: `bid:${playerId}` },
      { label: 'WALK AWAY', action: 'dialog-close' },
    ]);
  } else {
    ui.dialog = okDialog(
      outcome.status === 'ACCEPTED' ? 'DEAL DONE' : 'BID REJECTED',
      outcome.status === 'ACCEPTED' ? 'info' : 'warn',
      esc(outcome.text),
    );
  }
  render();
}

/** Jumps from a rival rumour to the matching row in the wanted list and highlights it. */
function jumpToTarget(playerId: string): void {
  const info = targetInfo(state, playerId);
  if (!info) return;
  ui.tab = 'transfers';
  // Clear conflicting filters and narrow to the player's position so his row is always rendered.
  ui.filter = {
    pos: info.player.pos,
    mode: 'ALL',
    maxFee: null,
    hideOverBudget: false,
    sort: 'value',
    dir: 'desc',
    tacticOnly: false,
    listedOnly: false,
  };
  ui.targetId = playerId;
  render();
  const row = rootEl.querySelector('.row-target') as HTMLElement | null;
  if (row) {
    row.scrollIntoView({ block: 'center' });
    row.focus?.();
  }
}

// ------------------------------------------------------------------ flow

function startNewRun(seed: number): void {
  clearTick();
  clearSave();
  state = createGame(seed);
  ui = freshUi();
  saveGame(state);
  ui.dialog = { kind: 'offer' };
  render();
}

/** Picks a player into a tactics slot (defaults to the selected slot), swapping if already in the XI. */
function pickPlayer(playerId: string, slotArg?: number): void {
  const slot = slotArg ?? ui.selSlot;
  if (slot === null || slot < 0) return;
  const club = currentClub(state);
  if (state.startingXI.length !== FORMATION_LAYOUT[state.formation].length) {
    state.startingXI = Array(FORMATION_LAYOUT[state.formation].length).fill(null);
  }
  const other = state.startingXI.indexOf(playerId);
  if (other === slot) {
    ui.selSlot = null;
    ui.benchSel = null;
    render();
    return;
  }
  if (other >= 0) {
    const tmp = state.startingXI[slot];
    state.startingXI[slot] = playerId;
    state.startingXI[other] = tmp;
  } else {
    state.startingXI[slot] = playerId;
  }
  const p = club.squad.find((x) => x.id === playerId);
  if (p) state.log.unshift({ date: formatDate(state.date), text: `TEAM SHEET: ${p.name} (${p.pos}) comes into the XI for the ${FORMATION_LAYOUT[state.formation][slot].pos} slot.` });
  ui.selSlot = null;
  ui.benchSel = null;
  persist();
  render();
}

/**
 * Bench row click. With a pitch slot already selected this is the classic Starter -> Bench swap.
 * With nothing selected, the sub is staged and his best matching pitch slot is highlighted; clicking
 * that slot completes the swap.
 */
function selectBench(playerId: string): void {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === playerId);
  if (!p || p.injuredWeeks > 0 || p.suspendedMatches > 0 || p.suspendedUntilSeasonEnd) return;
  if (ui.benchSel !== null) {
    // Already staging a sub: clicking another sub re-stages with that player's best slot.
    const newSlot = suggestSlotFor(p);
    if (newSlot === null) return;
    ui.benchSel = playerId;
    ui.selSlot = newSlot;
    render();
    return;
  }
  if (ui.selSlot !== null) {
    pickPlayer(playerId, ui.selSlot);
    return;
  }
  const slot = suggestSlotFor(p);
  if (slot === null) return;
  ui.benchSel = playerId;
  ui.selSlot = slot;
  render();
}

/** Parses an assistant action argument (`slot:playerId`) back into its parts. */
function suggestionTarget(arg: string): { slot: number; inId: string } | null {
  const sep = arg.indexOf(':');
  if (sep < 0) return null;
  const slot = parseInt(arg.slice(0, sep), 10);
  const inId = arg.slice(sep + 1);
  if (!Number.isFinite(slot) || !inId) return null;
  return { slot, inId };
}

/** Applies one assistant manager recommendation from the current batch. */
function acceptSuggestion(arg: string): void {
  const pick = suggestionTarget(arg);
  if (!pick) return;
  const club = currentClub(state);
  const current = assistantSwaps(club, state.startingXI, state.formation);
  const s = current.find((x) => x.slot === pick.slot && x.inId === pick.inId) ?? null;
  if (!s) return;
  if (state.startingXI.length !== FORMATION_LAYOUT[state.formation].length) {
    state.startingXI = Array(FORMATION_LAYOUT[state.formation].length).fill(null);
  }
  const other = state.startingXI.indexOf(s.inId);
  if (other >= 0) {
    const tmp = state.startingXI[s.slot];
    state.startingXI[s.slot] = s.inId;
    state.startingXI[other] = tmp;
  } else {
    state.startingXI[s.slot] = s.inId;
  }
  const inn = club.squad.find((p) => p.id === s.inId);
  state.log.unshift({
    date: formatDate(state.date),
    text: `TEAM SHEET: ${inn ? `${inn.name} (${inn.pos})` : 'A substitute'} comes into the XI for the ${FORMATION_LAYOUT[state.formation][s.slot].pos} slot.`,
  });
  ui.selSlot = null;
  ui.benchSel = null;
  ui.assistLog = [
    ...ui.assistLog.filter((e) => e.key !== s.key),
    { key: s.key, text: s.text, status: 'ACCEPTED', slot: s.slot, outId: s.outId, inId: s.inId },
  ];
  persist();
  render();
}

/** Dismisses one assistant recommendation, keeping it visible with a REJECTED badge. */
function rejectSuggestion(arg: string): void {
  const pick = suggestionTarget(arg);
  if (!pick) return;
  const club = currentClub(state);
  const current = assistantSwaps(club, state.startingXI, state.formation);
  const s = current.find((x) => x.slot === pick.slot && x.inId === pick.inId) ?? null;
  if (!s) return;
  ui.assistLog = [
    ...ui.assistLog.filter((e) => e.key !== s.key),
    { key: s.key, text: s.text, status: 'REJECTED', slot: s.slot, outId: s.outId, inId: s.inId },
  ];
  render();
}

/** ACCEPT ALL / REJECT ALL: resolves every pending recommendation in one click. */
function resolveAllSuggestions(accept: boolean): void {
  const club = currentClub(state);
  const current = assistantSwaps(club, state.startingXI, state.formation);
  const done = new Set(ui.assistLog.map((e) => e.key));
  const pending = current.filter((s) => !done.has(s.key));
  if (pending.length === 0) return;
  if (accept) {
    if (state.startingXI.length !== FORMATION_LAYOUT[state.formation].length) {
      state.startingXI = Array(FORMATION_LAYOUT[state.formation].length).fill(null);
    }
    for (const s of pending) {
      const other = state.startingXI.indexOf(s.inId);
      if (other >= 0) {
        const tmp = state.startingXI[s.slot];
        state.startingXI[s.slot] = s.inId;
        state.startingXI[other] = tmp;
      } else {
        state.startingXI[s.slot] = s.inId;
      }
      const inn = club.squad.find((p) => p.id === s.inId);
      state.log.unshift({
        date: formatDate(state.date),
        text: `TEAM SHEET: ${inn ? `${inn.name} (${inn.pos})` : 'A substitute'} comes into the XI for the ${FORMATION_LAYOUT[state.formation][s.slot].pos} slot.`,
      });
    }
    ui.selSlot = null;
    ui.benchSel = null;
    persist();
  }
  for (const s of pending) {
    ui.assistLog = [
      ...ui.assistLog.filter((e) => e.key !== s.key),
      {
        key: s.key,
        text: s.text,
        status: accept ? 'ACCEPTED' : 'REJECTED',
        slot: s.slot,
        outId: s.outId,
        inId: s.inId,
      },
    ];
  }
  render();
}

function clearSlot(): void {
  const slot = ui.selSlot;
  if (slot === null) return;
  if (ui.benchSel !== null) {
    ui.benchSel = null;
    ui.selSlot = null;
    render();
    return;
  }
  state.startingXI[slot] = null;
  ui.selSlot = null;
  persist();
  render();
}

function startFullSim(): void {
  if (state.verdict) return;
  const session = beginMatchday(state, true);
  tickSession(session, 200);
  const live = session.live[session.playerIndex];
  const headline = esc(`${live.venue} — ${live.home.short} ${live.home.score}-${live.away.score} ${live.away.short}`);
  const others = session.live
    .filter((_, i) => i !== session.playerIndex)
    .map((m) => esc(`${m.home.short} ${m.home.score}-${m.away.score} ${m.away.short}`))
    .join('<br>');
  finishMatchday(state, session);
  ui.assistLog = [];
  ui.assistShown = [];
  ui.selSlot = null;
  ui.benchSel = null;
  persist();
  ui.dialog = okDialog('FULL TIME', 'info', `<b>${headline}</b><br><br><b>ELSEWHERE</b><br>${others}`);
  render();
}

/** Fast-forwards every remaining fixture of the season once relegation is mathematically impossible. */
function simulateSeasonEnd(): void {
  if (state.verdict) return;
  simulateToSeasonEnd(state);
  ui.assistLog = [];
  ui.assistShown = [];
  ui.selSlot = null;
  ui.benchSel = null;
  persist();
  nextDialog();
  render();
}

function startWatch(): void {
  if (state.verdict) return;
  ui.session = beginMatchday(state, false);
  ui.paused = false;
  ui.speed = 1;
  ui.selSlot = null;
  ui.flash = '';
  ui.booth = null;
  ui.boothAt = 0;
  ui.boothBucket = 0;
  const live = ui.session.live[ui.session.playerIndex];
  const sides = sidesOf(live);
  ui.booth = boothLines(live, sides.player, sides.opp);
  ui.boothAt = Date.now();
  render();
  scheduleTick();
}

function playerLive(): LiveMatch {
  if (!ui.session) throw new Error('No match in progress');
  return ui.session.live[ui.session.playerIndex];
}

function sidesOf(live: LiveMatch): { player: LiveSide; opp: LiveSide; key: MatchSide } {
  if (live.home.isPlayer) return { player: live.home, opp: live.away, key: 'home' };
  return { player: live.away, opp: live.home, key: 'away' };
}

function playerSideKey(live: LiveMatch): MatchSide {
  return sidesOf(live).key;
}

/** Fully read the match state (used after instant-skip / final whistle). */
function refreshBoothNow(): void {
  if (!ui.session) return;
  const live = playerLive();
  const sides = sidesOf(live);
  ui.booth = boothLines(live, sides.player, sides.opp);
  ui.boothAt = Date.now();
  ui.boothBucket = Math.floor(live.minute / 10);
}

const BOOTH_HOLD_MS_1X = 2200;
const MAJOR_EVENT_KINDS = new Set(['goal', 'red', 'injury', 'pen', 'whistle']);

function continueAfterMatch(): void {
  if (!ui.session) return;
  clearTick();
  finishMatchday(state, ui.session);
  ui.session = null;
  ui.booth = null;
  ui.flash = '';
  ui.assistLog = [];
  ui.assistShown = [];
  ui.selSlot = null;
  ui.benchSel = null;
  persist();
  nextDialog();
  render();
}

function clearTick(): void {
  if (ui.timer !== null) {
    window.clearTimeout(ui.timer);
    ui.timer = null;
  }
}

let audioCtx: AudioContext | null = null;

/** Tiny square-wave blip for goals — synthesised, so zero audio assets. */
function beep(freq: number, dur: number): void {
  if (ui.muted) return;
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (err) {
    console.error('RCL98 audio failed', err);
  }
}

function scheduleTick(): void {
  clearTick();
  if (!ui.session || ui.paused) return;
  const live = ui.session.live[ui.session.playerIndex];
  if (live.finished) return;
  const delay = ui.speed === 3 ? 70 : 280;
  ui.timer = window.setTimeout(() => {
    ui.timer = null;
    if (!ui.session) return;
    const before = playerLive().events.length;
    tickSession(ui.session, 1);
    const now = playerLive();
    const fresh = now.events.slice(before);
    const scored = fresh.some((e) => e.kind === 'goal');
    if (scored) beep(880, 0.18);
    const sides = sidesOf(now);
    const major = fresh.some((e) => MAJOR_EVENT_KINDS.has(e.kind));
    const holdMs = ui.speed === 3 ? BOOTH_HOLD_MS_1X / 3 : BOOTH_HOLD_MS_1X;
    const held = Date.now() - ui.boothAt >= holdMs;
    const bucket = Math.floor(now.minute / 10);
    if (major || now.finished) {
      // Goals, reds, injuries, penalties and the whistle interrupt immediately.
      ui.booth = boothLines(now, sides.player, sides.opp);
      ui.boothAt = Date.now();
      ui.boothBucket = bucket;
    } else if (bucket > ui.boothBucket && held) {
      // Routine banter lands roughly once every 10 game minutes.
      ui.booth = routineBoothLine(now, sides.player, sides.opp, bucket);
      ui.boothAt = Date.now();
      ui.boothBucket = bucket;
    }
    renderContentOnly();
    if (!now.finished) scheduleTick();
  }, delay);
}








