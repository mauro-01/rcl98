import type {
  AttrKey,
  Fixture,
  Formation,
  LiveMatch,
  LiveSide,
  MatchSide,
  MatchdaySession,
  Player,
  Pos,
  PostMatchInjury,
  SaveState,
  Team,
  TeamFocus,
} from '../engine/types';
import { DEADLINE_DATE, dateForMatchday, formatDate } from '../engine/dates';
import {
  ATTR_POINT_COST,
  CAMP_SESSIONS,
  PHYSIO_ONE_COST,
  applyAttributeTraining,
  beginMatchday,
  bookCampSession,
  expressTreatmentCost,
  fansMoodOf,
  clearSave,
  createGame,
  currentClub,
  finishMatchday,
  isWindowOpen,
  loadGame,
  mathematicallyRelegated,
  ordinal,
  permanenceChance,
  physioOne,
  pointsToSafety,
  promoteAcademyProspect,
  saveGame,
  sendToDoctor,
  simulateToSeasonEnd,
  topUpSquadMorale,
  tickSession,
  TOTAL_MATCHDAYS,
} from '../engine/game';
import { completedMatchdays, fixturesForMatchday, leagueTopAssists, leagueTopScorers, matchStripWindow, money, positionOf, rowOf, sortTable, teamById } from '../engine/league';
import {
  BENCH_SIZE,
  FORMATIONS,
  FORMATION_LAYOUT,
  assistantSwaps,
  fitPenalty,
  posFit,
  refillBench,
  remapStartingXI,
  replaceBenchSeat,
  resolveXI,
  slotOvr,
  matchdayProblems,
  xiSummary,
} from '../engine/matchSim';
import type { XIProblem } from '../engine/matchSim';
import {
  EMERGENCY_ACADEMY_WAIVER_NOTICE,
  FREE_AGENT_WINDOW_CAP,
  RELEASE_PENALTY_RATE,
  SQUAD_LIMIT,
  acceptOffer,
  academyWaiversRemaining,
  askingPrice,
  bidForPlayer,
  completeTerms,
  counterIncomingOffer,
  ffpEmbargoActive,
  ffpEmbargoText,
  ffpPointsDeducted,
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
  releasePenalty,
  releasePlayer,
  releasedBlacklistText,
  signFreeAgent,
  squadFullText,
  targetInfo,
  toggleTransferable,
  transferSalary,
  type TargetMode,
  type TargetSort,
  type TransferFilter,
} from '../engine/transfers';
import {
  ATTR_LABELS,
  EXTRA_TRAINING_POINT_COST,
  TEAM_FOCUSES,
  allocateTeamPoints,
  buyExtraTrainingPoint,
  individualCandidatePool,
  pointsCommitted,
  setIndividualAttr,
  setIndividualPlayer,
  setTeamPoints,
  teamTrainingCap,
  trainingKeysFor,
} from '../engine/training';
import { RETRAIN_COST, retrainTargets, startRetraining } from '../engine/retraining';
import { POS_ORDER, academySigningFee, academyWage, calcOvr, presidentBriefing } from '../engine/generator';
import { RNG, mixSeed } from '../engine/rng';
import { autoResolvePendingTrainingInjury, currentDrama, resolveDrama } from '../engine/drama';
import { relegationRanks, renderMatchView } from './matchView';
import { boothLines, routineBoothLine, type BoothLine } from './cams';

type TabKey = 'overview' | 'squad' | 'league' | 'transfers' | 'training';
type IconKind = 'info' | 'warn' | 'error';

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
  | { kind: 'debugseed'; seed: string }
  | { kind: 'offer' }
  | { kind: 'makeoffer'; playerId: string; name: string; value: number }
  | { kind: 'release'; playerId: string; name: string; value: number }
  | { kind: 'medical'; injuries: PostMatchInjury[]; note?: string }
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

interface Ui {
  tab: TabKey;
  session: MatchdaySession | null;
  dialog: DialogState | null;
  filter: TransferFilter;
  /** Wanted-list row highlighted after jumping from a rival rumour. */
  targetId: string | null;
  /** Tactics pitch slot the manager is currently editing, or null. */
  selSlot: number | null;
  /** Bench player staged for a swap; the highlighted slot completes it when clicked. */
  benchSel: string | null;
  /** Advisory suggestions resolved this matchweek, kept visible with a status badge. */
  assistLog: AssistEntry[];
  /** Advisory tips rendered as pending last time, so vanished ones can show APPLIED. */
  assistShown: AssistShown[];
  /** End-of-season verdict dismissed so the manager can keep browsing. */
  verdictSeen: boolean;
  /** Held commentary-booth line plus pacing timestamps. */
  booth: BoothLine | null;
  boothAt: number;
  boothBucket: number;
  /** Rival scoreline signatures from the last tick, keyed by session.live index. */
  tickerLast: string[];
  /** Timestamp (ms) of the latest rival score change per session.live index (Teletext flash). */
  tickerFlashAt: Record<number, number>;
  /** Live 14-20 ranks from the previous tick, keyed by club id (climb/drop detection). */
  relegRanks: Record<string, number>;
  /** Clubs that climbed or dropped in the 14-20 table on the latest tick. */
  relegMoves: Record<string, 'up' | 'down'>;
  flash: string;
  muted: boolean;
  crt: boolean;
  /** Transient CRT toggle timestamps for the hidden seed dialog (never persisted). Only MD 20 counts, 5s sliding window. */
  crtToggleAt: number[];
  timer: number | null;
  deadlineSeen: boolean;
  /** Starting team budget unmasked on the welcome letter for this roll. */
  budgetRevealed: boolean;
  /** Contract signed: the footer budget readout stays masked until the offer is accepted. */
  offerAccepted: boolean;
  /** Manager has opened the Training tab this run. */
  trainingVisited: boolean;
  /** Post-it alert keys the manager dismissed, scoped `${season}|${matchday}|${id}` so a new matchday re-arms them. */
  postItDismissed: string[];
  /** Signature of the FREE-AGENT LIMIT alert the manager closed (count or window change reopens it). */
  freeCapAlertClosed: string;
  /** Signature of the SQUAD FULL alert the manager closed (squad size or window change reopens it). */
  squadFullAlertClosed: string;
  /** Player picked in the single-player physio dropdown (id or empty). */
  physioSel: string;
  /** Player picked in the staged attribute-training bench (id or null). */
  attrPlayerId: string | null;
  /** Player picked in the position-retraining panel (id or empty). */
  retrainSel: string;
  /** Staged attribute purchases awaiting APPLY (never written to the save until committed). */
  attrStaged: Partial<Record<AttrKey, number>>;
  /** Staged extra team training points awaiting CONFIRM (UI only until committed). */
  tpStaged: number;
  /** Transient queue: post-match injury reports waiting to be shown as one MEDICAL REPORT. */
  pendingMedical: PostMatchInjury[];
}

let state: SaveState;
let ui: Ui;
let rootEl: HTMLElement;

function freshUi(): Ui {
  return {
    tab: 'overview',
    session: null,
    dialog: null,
    filter: { pos: 'ALL', mode: 'ALL', maxFee: null, hideOverBudget: false, sort: 'ovr', dir: 'desc', tacticOnly: false, listedOnly: false },
    targetId: null,
    selSlot: null,
    benchSel: null,
    assistLog: [],
    assistShown: [],
    verdictSeen: false,
    booth: null,
    boothAt: 0,
    boothBucket: 0,
    tickerLast: [],
    tickerFlashAt: {},
    relegRanks: {},
    relegMoves: {},
    flash: '',
    muted: false,
    crt: loadCrtPref(),
    crtToggleAt: [],
    timer: null,
    deadlineSeen: false,
    budgetRevealed: false,
    offerAccepted: false,
    trainingVisited: false,
    postItDismissed: [],
    freeCapAlertClosed: '',
    squadFullAlertClosed: '',
    physioSel: '',
    attrPlayerId: null,
    retrainSel: '',
    attrStaged: {},
    tpStaged: 0,
    pendingMedical: [],
  };
}

function defaultSeed(): number {
  return Math.floor(Math.random() * 900000) + 100000;
}

/** UI-only CRT preference; kept outside SaveState so saves and SAVE_VERSION stay untouched. */
const CRT_PREF_KEY = 'rcl98_crt_enabled';

function loadCrtPref(): boolean {
  try {
    return localStorage.getItem(CRT_PREF_KEY) === '1';
  } catch (err) {
    console.error('RCL98 CRT preference could not be read', err);
    return false;
  }
}

function saveCrtPref(on: boolean): void {
  try {
    localStorage.setItem(CRT_PREF_KEY, on ? '1' : '0');
  } catch (err) {
    console.error('RCL98 CRT preference could not be saved', err);
  }
}

function persist(): void {
  saveGame(state);
}

export function boot(el: HTMLElement): void {
  rootEl = el;
  const loaded = loadGame();
  state = loaded ?? createGame(defaultSeed());
  ui = freshUi();
  ui.offerAccepted = loaded !== null;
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
  // Stale debug-combo clicks never survive a matchday change.
  if (state.matchday !== 20) ui.crtToggleAt = [];
  const dlg = ui.dialog ? dialogHtml() : '';
  rootEl.innerHTML = `<div class="window">
      <div class="titlebar">
        <span class="titlebar-text">RCL98 - ${currentClub(state).name}</span>
        <button class="${ui.crt ? 'active' : ''}" data-action="crt">CRT</button>
        <button data-action="mute">${ui.muted ? 'UNMUTE' : 'MUTE'}</button>
        <button data-action="new-run-dialog">NEW RUN</button>
      </div>
      <div class="tabs" id="tabs">${tabsHtml()}</div>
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
  if (el) el.innerHTML = contentHtml();
  // Refresh the tab strip too so the Overview tab unlocks the moment the match hits FT.
  const tabsEl = document.getElementById('tabs');
  if (tabsEl) tabsEl.innerHTML = tabsHtml();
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
    { key: 'training', label: 'Training Camp' },
  ];
  // Mid-match every tab is locked; at FT only Overview unlocks so the manager can leave the broadcast.
  const sessionFinished = ui.session !== null && ui.session.live[ui.session.playerIndex].finished;
  return tabs
    .map((t) => {
      const badge = t.key === 'transfers' && state.offers.length > 0 ? ` <span class="tab-badge">(${state.offers.length})</span>` : '';
      const locked = ui.session !== null && !(sessionFinished && t.key === 'overview') ? 'disabled' : '';
      const active = ui.tab === t.key && !ui.session ? ' active' : '';
      return `<button class="tab${active}" data-action="tab:${t.key}" ${locked}>${t.label}${badge}</button>`;
    })
    .join('');
}

function statusBarHtml(): string {
  const pts = pointsToSafety(state);
  const ptsText = `${pts > 0 ? '+' : ''}${pts} PTS`;
  const md = state.matchday > 38 ? 'MD 38/38' : `MD ${state.matchday}/38`;
  const squad = currentClub(state).squad;
  const avgAge = squad.length > 0 ? (squad.reduce((sum, p) => sum + p.age, 0) / squad.length).toFixed(1) : '—';
  return [
    `<span class="status-cell">Date: ${formatDate(state.date)}</span>`,
    `<span class="status-cell">${md}</span>`,
    `<span class="status-cell" title="Points to 17th place">Safety gap: ${ptsText}</span>`,
    `<span class="status-cell" title="Average age of your current squad">Squad avg age: ${avgAge}</span>`,
    `<span class="status-cell">Available budget: ${ui.offerAccepted ? money(state.budget) : '?'}</span>`,
    `<span class="status-cell">Fans mood: ${fansMoodOf(state.fansMood)}</span>`,
    `<span class="status-cell">Board trust: ${state.boardTrust}%</span>`,
  ].join('');
}

/** Duration of the single Teletext blink after a rival score change. */
const TICKER_FLASH_MS = 900;

function contentHtml(): string {
  if (ui.session) {
    const now = Date.now();
    const tickerFlash: Record<number, number> = {};
    for (const key of Object.keys(ui.tickerFlashAt)) {
      const idx = Number(key);
      const elapsed = now - ui.tickerFlashAt[idx];
      if (elapsed < TICKER_FLASH_MS) tickerFlash[idx] = elapsed;
    }
    return renderMatchView(state, ui.session, {
      flash: ui.flash,
      booth: ui.booth ?? undefined,
      tickerFlash,
      relegMoves: ui.relegMoves,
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

type MeterTone = 'meter-good' | 'meter-warn' | 'meter-bad';

/** Shared colour semantics for every Overview meter: left-to-right low/bad -> high/good. */
function meterTone(pct: number): MeterTone {
  return pct >= 60 ? 'meter-good' : pct >= 35 ? 'meter-warn' : 'meter-bad';
}

function meterHtml(label: string, value: number, text: string): string {
  const pct = Math.max(0, Math.min(100, value));
  return `<div class="bar-label"><span>${label}</span><span class="mono">${text}</span></div>
    <div class="meter"><div class="meter-fill ${meterTone(pct)}" style="width:${pct}%"></div></div>`;
}

function signedMoney(k: number): string {
  if (k === 0) return money(0);
  return `${k > 0 ? '+' : '-'}${money(Math.abs(k))}`;
}

/** Cumulative budget movements since the takeover, reconciled against the live budget. */
function ledgerHtml(): string {
  const l = state.ledger;
  // Display grouping only: all training spend (attribute bench + extra team points) reads as one row.
  const trainingSpend = l.training + l.trainingPoints;
  const net =
    state.initialBudget +
    l.transferIn +
    l.fines +
    l.extraBudget -
    l.transferOut -
    l.wages -
    l.doctor -
    l.recovery -
    trainingSpend -
    l.releasePenalty;
  const section = (label: string): string =>
    `<tr class="ledger-section"><td colspan="2">${label}</td></tr>`;
  const row = (label: string, amount: number, cls = ''): string =>
    `<tr class="${cls}"><td>${label}</td><td class="num">${signedMoney(amount)}</td></tr>`;
  return `<table class="grid ledger-table"><thead><tr><th>ITEM</th><th class="num">AMOUNT</th></tr></thead><tbody>
    ${section('MONEY IN')}
    ${row('Starting budget', state.initialBudget)}
    ${row('Sales', l.transferIn)}
    ${row('Fines', l.fines)}
    ${row('Extra team budget', l.extraBudget)}
    ${section('MONEY OUT')}
    ${row('Transfer fees', -l.transferOut)}
    ${row('Salaries', -l.wages)}
    ${row('Medical bills', -l.doctor)}
    ${row('Recovery & Morale', -l.recovery)}
    ${row('Training', -trainingSpend)}
    ${row('Release penalties', -l.releasePenalty)}
    ${row('NET BALANCE', net, 'ledger-net')}
  </tbody></table>`;
}

// ------------------------------------------------------------------ tabs

/** Permanent Win98 alert framing an FA doping / betting / FFP ruling on the Overview tab. */
function scandalAlertHtml(): string {
  const alert = state.scandalAlert;
  if (!alert) return '';
  const club = currentClub(state);
  if (alert.id === 'ffp') {
    const pts = alert.pointsDeducted ?? ffpPointsDeducted(state);
    return `<div class="scandal-alert">
      <div class="scandal-alert-bar"><span>! FA RULING — ${esc(alert.title)}</span><span>POINTS DEDUCTION</span></div>
      <div class="scandal-alert-inner">
        <div class="scandal-alert-text">${esc(alert.text)}</div>
        <div class="scandal-alert-note">-${pts} pts · Transfer embargo</div>
        <div class="muted small">Outgoing transfers and sales are still allowed, but no player can be signed, bid for or promoted from the academy until the season ends.</div>
      </div>
    </div>`;
  }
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
        <div class="muted small">Suspended players cannot be selected, transfer-listed, sold or released for the rest of the season.</div>
      </div>
    </div>`;
}

function overviewHtml(): string {
  const club = currentClub(state);
  const table = sortTable(state.league.table);
  const mood = fansMoodOf(state.fansMood);
  const strip = matchStripWindow(state.league, state.clubId, state.matchday);

  // Match controls live inside the current next-match box only.
  const matchButtons = `<button class="big-btn strip-btn" data-action="start-full">FULL SIM</button><button class="big-btn strip-btn" data-action="start-watch">WATCH MATCH</button>`;

  const actions = state.verdict
    ? '<span class="big-btn">SEASON OVER</span> <button class="big-btn" data-action="view-verdict">VIEW VERDICT</button>'
    : permanenceChance(state) === 100
      ? '<button class="big-btn" data-action="sim-season" title="Mathematically safe — sim every remaining fixture to the end of the season">FULL SIM UNTIL END OF SEASON</button>'
      : '';

  const stripBoxHtml = (f: Fixture): string => {
    const home = f.homeId === state.clubId;
    const rival = teamById(state.league, home ? f.awayId : f.homeId);
    const isCurrent = f === strip.current;
    const outcome = !f.played ? null : f.hg === f.ag ? 'D' : (home ? f.hg : f.ag) > (home ? f.ag : f.hg) ? 'W' : 'L';
    const cls = [
      'strip-box',
      outcome === 'W' ? 'strip-box-win' : outcome === 'D' ? 'strip-box-draw' : outcome === 'L' ? 'strip-box-loss' : '',
      isCurrent ? 'strip-box-next' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const score = f.played ? `<div class="strip-score"><b>${outcome} ${f.hg}-${f.ag}</b></div>` : '';
    const position = '';
    const controls = isCurrent && !state.verdict ? `<div class="strip-actions">${matchButtons}</div>` : '';
    return `<div class="${cls}">
      <div class="strip-head${isCurrent ? ' strip-head-tag' : ''}">MD ${f.matchday} · ${home ? 'HOME' : 'AWAY'}</div>
      <div class="strip-opp" title="${esc(rival.name)}">${home ? 'vs' : 'at'} ${esc(rival.name)}</div>
      <div class="strip-date">${formatDate(dateForMatchday(f.matchday))}</div>
      ${score}${position}${controls}
    </div>`;
  };
  const matchStripHtml = `<div class="match-strip">${strip.slots.map(stripBoxHtml).join('')}</div>`;

  const miniFfpPts = ffpPointsDeducted(state);
  const mini = table
    .slice(13)
    .map((r, i) => {
      const t = teamById(state.league, r.teamId);
      const place = i + 14;
      const cls = r.teamId === state.clubId ? 'row-me' : place >= 18 ? 'row-releg' : '';
      const note =
        miniFfpPts > 0 && r.teamId === state.clubId
          ? `<span class="badge-refuses ffp-tag" title="Financial Fair Play breach">-${miniFfpPts} pts · Transfer embargo</span>`
          : '';
      return `<tr class="${cls}"><td class="num">${place}</td><td>${t.name}${note}</td><td class="num">${r.played}</td><td class="num">${r.gf - r.ga}</td><td class="num"><b>${r.pts}</b></td></tr>`;
    })
    .join('');

  const news =
    state.log
      .slice(0, 30)
      .map((l) => `<div class="news-row"><span class="news-date">${l.date}</span>${l.text}</div>`)
      .join('') || '<div class="muted">No news.</div>';

  const permPct = permanenceChance(state);
  const permSafe = permPct === 100;
  const permRelegated = mathematicallyRelegated(state) && state.matchday <= 38;
  const injured = club.squad
    .filter((p) => p.injuredWeeks > 0)
    .slice()
    .sort((a, b) => b.injuredWeeks - a.injuredWeeks);
  const medicalHtml =
    injured.length === 0
      ? '<div class="muted small">Nobody in the treatment room.</div>'
      : `<table class="grid medical-table"><thead><tr><th>PLAYER</th><th>POS</th><th class="num">OVR</th><th class="num">OUT</th><th>DOCTOR</th></tr></thead><tbody>${injured
          .map((p) => {
            const cost = expressTreatmentCost(p.injuredWeeks);
            const canTreat = state.budget >= cost;
            const weekWord = p.injuredWeeks === 1 ? 'week' : 'weeks';
            return `<tr><td>${p.name}</td><td>${p.pos}</td><td class="num">${p.ovr}</td><td class="num">${p.injuredWeeks}w</td>
              <td><button class="mini" data-action="doctor:${p.id}" ${canTreat ? '' : 'disabled'} title="${
                canTreat
                  ? `Express treatment costs ${money(cost)} from the team budget and clears the remaining ${p.injuredWeeks} ${weekWord} out`
                  : `Express treatment costs ${money(cost)} — team budget too low`
              }">Express treatment (${money(cost)})</button></td></tr>`;
          })
          .join('')}</tbody></table>`;

  return `${scandalAlertHtml()}<div class="row">
    <div class="col" style="flex:2;min-width:420px">
      <div class="panel">
        <h2>FIXTURE RUN — 5 PAST GAMES · NEXT · 1 AHEAD</h2>
        ${matchStripHtml}
        ${actions ? `<div style="margin-top:12px">${actions}</div>` : ''}
      </div>
      <div class="panel">
        <h2>RELEGATION ZONE — 18TH TO 20TH GO DOWN</h2>
        <table class="grid"><thead><tr><th class="num">#</th><th>CLUB</th><th class="num">P</th><th class="num">GD</th><th class="num">PTS</th></tr></thead><tbody>${mini}</tbody></table>
      </div>
      <div class="panel">
        <h2>CLUB NEWS</h2>
        <div class="news">${news}</div>
      </div>
    </div>
    <div class="col">
      <div class="panel">
        <h2>BOARD &amp; FANS</h2>
        ${meterHtml('BOARD TRUST', state.boardTrust, `${state.boardTrust}%`)}
        ${meterHtml('FANS MOOD', state.fansMood, mood)}
        <div class="muted small" style="margin-top:8px">If either of these reaches 0%, you are sacked.</div>
      </div>
      <div class="panel${permSafe ? ' perm-safe' : permRelegated ? ' perm-releg' : ''}">
        <h2>PERMANENCE CHANCE${permSafe ? ' <span class="perm-safe-badge" title="Mathematically safe from relegation">SAFE!</span>' : ''}${
          permRelegated ? ' <span class="perm-releg-badge" title="Mathematically relegated">MATHEMATICALLY RELEGATED</span>' : ''
        }</h2>
        ${meterHtml('AVOID RELEGATION', permPct, permSafe ? '100% — SAFE!' : permRelegated ? '0% — RELEGATED!' : `${permPct}%`)}
        ${
          permSafe
            ? '<div class="perm-safe-note">MATHEMATICALLY SAFE — the bottom three can no longer catch you. Relegation is impossible.</div>'
            : permRelegated
              ? '<div class="perm-releg-note">MATHEMATICALLY RELEGATED — even winning every remaining match cannot lift you out of the bottom three.</div>'
              : '<div class="muted small">Projected odds of staying up based on your squad, points gap, fixtures and form. Updates after every match and transfer.</div>'
        }
      </div>
      <div class="panel">
        <h2>MEDICAL BAY</h2>
        ${medicalHtml}
      </div>
      <div class="panel">
        <h2>MONEY MOVEMENTS</h2>
        ${ledgerHtml()}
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
  const unavailable = p.injuredWeeks > 0 || p.suspendedMatches > 0 || p.suspendedUntilSeasonEnd;
  const offLabel = p.suspendedUntilSeasonEnd ? 'BANNED' : p.suspendedMatches > 0 ? 'SUSPENDED' : 'INJURED';
  const badge = unavailable
    ? `<span class="slot-badge badge-off">${offLabel}</span>`
    : fit === 'NATURAL'
      ? ''
      : `<span class="slot-badge badge-${fit === 'ADJACENT' ? 'adj' : 'wrong'}">${fit === 'ADJACENT' ? 'OUT OF ROLE' : 'WRONG LINE'} ${fitPenalty(p.pos, slotPos)}</span>`;
  const offCls = unavailable ? ' slot-unavailable' : '';
  const fitPct = Math.max(0, Math.min(100, Math.round(p.fitness)));
  const fitBar = `<span class="slot-fit" title="Fitness ${fitPct}%"><span class="slot-fit-fill" style="width:${fitPct}%;background:${xiFitnessColor(p.fitness)}"></span></span>`;
  return `<button class="pitch-slot ${fitClass(p, slotPos)}${offCls}${sel}${sug}" style="${style}" data-action="slot:${index}" title="${contextTitle(p, slotPos)}">
    <span class="slot-pos">${slotPos}${p.pos !== slotPos ? ` <i>(${p.pos})</i>` : ''}</span>
    <span class="slot-name">${shortName(p.name)}</span>
    <span class="slot-meta">${p.ovr} (${slotOvr(p, slotPos)})</span>
    <span class="slot-meta">${p.formArrow} · ${fitPct}%</span>
    ${badge}
    ${fitBar}
  </button>`;
}

function rowFitClass(fit: 'NATURAL' | 'ADJACENT' | 'WRONG'): string {
  return fit === 'NATURAL' ? ' row-fit-nat' : fit === 'ADJACENT' ? ' row-fit-adj' : '';
}

/** Red badge marking a player banned until the end of the season after an FA scandal. */
function suspendedBadge(title = 'Banned until the end of the season — cannot play, be listed or be transferred'): string {
  return `<span class="badge-suspended" title="${title}">SUSPENDED</span>`;
}

/** Petroleum-green badge marking a youth academy graduate promoted into the senior squad. */
function academyBadge(): string {
  return `<span class="badge-academy" title="Promoted from the youth academy">ACADEMY</span>`;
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
    <th class="num">FIT</th><th class="num">MOR</th><th class="num">FORM</th><th class="num">VALUE</th><th class="num">SALARY</th>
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
  const releaseTitle = frozen
    ? frozenTip
    : `Value ${money(p.value)} · ${Math.round(RELEASE_PENALTY_RATE * 100)}% release penalty ${money(releasePenalty(p))} out of your ${money(state.budget)} team budget → ${money(state.budget - releasePenalty(p))} remaining — frees a squad slot`;
  return `<td class="squad-actions"><button class="mini${p.transferable ? ' active' : ''}" data-action="transferable:${
    p.id
  }" ${frozen ? 'disabled' : ''} title="${toggleTitle}">${p.transferable ? 'ON' : 'OFF'}</button> <button class="mini" data-action="release:${
    p.id
  }" ${frozen ? 'disabled' : ''} title="${releaseTitle}">RELEASE</button></td>`;
}

/**
 * Best pitch slot for a bench player: the same-position slot first (lowest-rated starter in that
 * role, unavailable starters before anyone), falling back to adjacent roles only when the
 * formation has no slot in the player's own position.
 */
function suggestSlotFor(p: Player): number | null {
  const slots = FORMATION_LAYOUT[state.formation];
  const resolved = resolveXI(currentClub(state), state.startingXI, state.formation, true);
  const brokenOf = (occ: Player | null): boolean =>
    occ !== null && (occ.injuredWeeks > 0 || occ.suspendedMatches > 0 || occ.suspendedUntilSeasonEnd);
  const exact = slots
    .map((slot, i) => {
      if (slot.pos !== p.pos) return null;
      const occ = resolved.assigned[i];
      const occOvr = occ ? slotOvr(occ, slot.pos) : -1;
      return { i, broken: brokenOf(occ) ? 0 : 1, occOvr };
    })
    .filter((c): c is { i: number; broken: number; occOvr: number } => c !== null);
  if (exact.length > 0) {
    exact.sort((a, b) => a.broken - b.broken || a.occOvr - b.occOvr || a.i - b.i);
    return exact[0].i;
  }
  const adjacent = slots
    .map((slot, i) => {
      if (posFit(p.pos, slot.pos) !== 'ADJACENT') return null;
      const occ = resolved.assigned[i];
      const occOvr = occ ? slotOvr(occ, slot.pos) : -1;
      return { i, broken: brokenOf(occ) ? 0 : 1, occOvr };
    })
    .filter((c): c is { i: number; broken: number; occOvr: number } => c !== null);
  if (adjacent.length === 0) return null;
  adjacent.sort((a, b) => a.broken - b.broken || a.occOvr - b.occOvr || a.i - b.i);
  return adjacent[0].i;
}

/** One dismissible yellow Win98 post-it alert shown in the STARTING XI STRENGTH notes area. */
interface PostIt {
  /** Stable identity; combined with the season + matchday scope when dismissed. */
  id: string;
  /** Short uppercase strap line naming the alert kind. */
  label: string;
  text: string;
  /** Optional inline action row (e.g. jump to the Training Camp tab). */
  action?: string;
}

/** Short alert-kind strap derived from the line-up note wording. */
function postItLabel(text: string): string {
  if (/BANNED FOR THE SEASON/.test(text)) return 'SEASON BAN';
  if (/SUSPENDED/.test(text)) return 'SUSPENSION';
  if (/INJURED/.test(text)) return 'INJURY';
  if (/youth academy/i.test(text)) return 'ACADEMY CALL-UP';
  if (/EMERGENCY/.test(text)) return 'EMERGENCY';
  return 'LINE-UP NOTE';
}

/** Current dismissal scope: a new season or matchday re-arms every dismissed post-it. */
function postItScope(): string {
  return `${state.season}|${state.matchday}|`;
}

/** Every active alert for the notes area, minus the ones already dismissed this matchday. */
function postItAlerts(warnings: string[]): PostIt[] {
  const scope = postItScope();
  const dismissed = new Set(ui.postItDismissed);
  const alerts: PostIt[] = [];
  for (const w of warnings) {
    const id = `note:${w}`;
    if (dismissed.has(`${scope}${id}`)) continue;
    alerts.push({ id, label: postItLabel(w), text: w });
  }
  const assignedTraining = pointsCommitted(state.training);
  const trainingCap = teamTrainingCap(state);
  const freeTraining = trainingCap - assignedTraining;
  const trainingNeeded = freeTraining > 0 || (!ui.trainingVisited && assignedTraining === 0);
  const trainingId = 'training';
  if (trainingNeeded && !dismissed.has(`${scope}${trainingId}`)) {
    alerts.push({
      id: trainingId,
      label: 'TRAINING CAMP',
      text:
        !ui.trainingVisited && assignedTraining === 0
          ? `TRAINING NOT SET — all ${trainingCap} team training points are unassigned. Set your weekly programme on the Training Camp tab.`
          : `TRAINING — ${freeTraining} of ${trainingCap} team training points are still unassigned.`,
      action:
        '<div class="postit-actions"><button class="mini" data-action="train-open" title="Switch to the Training Camp tab and assign your points">TO TRAINING CAMP</button></div>',
    });
  }
  const waivers = academyWaiversRemaining(state);
  const waiverId = 'academy-waiver';
  if (waivers > 0 && !dismissed.has(`${scope}${waiverId}`)) {
    alerts.push({
      id: waiverId,
      label: 'ACADEMY WAIVER',
      text: `${EMERGENCY_ACADEMY_WAIVER_NOTICE} (${waivers} fee-free academy signing${waivers === 1 ? '' : 's'} left.)`,
      action:
        '<div class="postit-actions"><button class="mini" data-action="train-open" title="Open the Training Camp academy pool and sign a prospect">TO ACADEMY</button></div>',
    });
  }
  return alerts;
}

/** Yellow Win98 post-it card with its own dismiss (×) button. */
function postItCardHtml(alert: PostIt): string {
  return `<div class="postit">
    <button class="postit-close" data-action="postit-dismiss:${encodeURIComponent(alert.id)}" title="Dismiss this alert">×</button>
    <div class="postit-label">${alert.label}</div>
    <div class="postit-text">${esc(alert.text)}</div>
    ${alert.action ?? ''}
  </div>`;
}

/** Notes area under STARTING XI STRENGTH: one post-it per active alert, nothing when all are dismissed. */
function postItNotesHtml(warnings: string[]): string {
  const alerts = postItAlerts(warnings);
  if (alerts.length === 0) return '';
  return `<div class="xi-sheet"><div class="postit-list">${alerts.map(postItCardHtml).join('')}</div></div>`;
}

/**
 * Advisory assistant manager: neutral, optional fatigue/form tips the manager accepts or rejects.
 * Nothing here is auto-applied and nothing blocks the match — blockers live in the team-sheet check.
 */
function advisoryPanelHtml(club: Team): string {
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
      (s) => `<div class="assist-row assist-suggestion"><span>${esc(s.text)}</span>
        <span class="assist-btns"><button data-action="assist-accept:${s.slot}:${s.inId}">ACCEPT</button> <button data-action="assist-reject:${s.slot}:${s.inId}">REJECT</button></span></div>`,
    )
    .join('');
  const logRows = ui.assistLog
    .map(
      (e) => `<div class="assist-row assist-resolved"><span>${esc(e.text)}</span>
        <span class="assist-badge assist-${e.status.toLowerCase()}">${e.status}</span></div>`,
    )
    .join('');
  if (!pendingRows && !logRows) {
    return '<div class="muted small">No advisory changes — your Starting XI stands.</div>';
  }
  const batchRow =
    pending.length === 0
      ? ''
      : `<div class="assist-row assist-suggestion assist-batch"><span>${pending.length} ADVISORY TIP${pending.length === 1 ? '' : 'S'}</span>
        <span class="assist-btns"><button data-action="assist-accept-all" title="Apply every advisory tip to the team sheet">ACCEPT ALL</button> <button data-action="assist-reject-all" title="Dismiss every advisory tip">REJECT ALL</button></span></div>`;
  return `${batchRow}${pendingRows}${logRows}`;
}

/** Win98 alert listing the unavailable starters/bench players and pointing at Squad & Tactics. */
function xiProblemDialog(club: Team): DialogState {
  const problems = matchdayProblems(club, state.startingXI, state.formation, state.bench);
  const reasonLabel = (r: XIProblem['reason']): string =>
    r === 'INJURED' ? 'Injured' : r === 'SUSPENDED' ? 'Suspended' : r === 'BANNED' ? 'Banned' : r;
  const line = (p: XIProblem): string =>
    `• ${esc(p.name)} (${p.slotPos}) — ${reasonLabel(p.reason)}${p.detail ? ` (${esc(p.detail)})` : ''}`;
  const xiLines = problems.filter((p) => p.area === 'XI').map(line);
  const benchLines = problems.filter((p) => p.area === 'BENCH').map(line);
  const groups: string[] = [];
  if (xiLines.length > 0) groups.push(`<b>Starting XI:</b><br>${xiLines.join('<br>')}`);
  if (benchLines.length > 0) groups.push(`<b>Bench:</b><br>${benchLines.join('<br>')}`);
  return msgDialog(
    'INVALID TEAM SHEET',
    'warn',
    `<b>Move these unavailable players to the reserve before playing:</b><br><br>${groups.join('<br><br>')}<br><br>Open the <b>Squad &amp; Tactics</b> tab, swap them out for available players, then start the match again.`,
    [
      { label: 'SQUAD & TACTICS', action: 'fix-xi' },
      { label: 'CLOSE', action: 'dialog-close' },
    ],
  );
}

/** Line-rating colour: green 70+, amber 60-69, red below 60. */
function xiStrengthColor(v: number): string {
  if (v >= 70) return '#008000';
  if (v >= 60) return '#d4a017';
  return '#c00000';
}

/** Fitness bar thresholds: above 80 green, 60-80 amber, below 60 red. */
function xiFitnessColor(v: number): string {
  return v > 80 ? '#008000' : v >= 60 ? '#c08000' : '#c00000';
}

function xiTrackHtml(value: number, color: string): string {
  const pct = Math.max(0, Math.min(100, value));
  return `<div class="xi-track"><div class="xi-fill" style="width:${pct}%;background:${color}"></div></div>`;
}

/** Compact Win98 panel under the pitch: live line ratings, XI OVR, fitness, injury risk and team-sheet notes. */
function xiSummaryHtml(team: Team, notesHtml: string): string {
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
    <div class="xi-row">
      <span class="xi-key">GK</span>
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
    ${notesHtml}
  </div>`;
}

/**
 * Shared squad-table sort for the bench and reserves: position hierarchy GK → DEF → MID → ATT
 * (POS_ORDER, matching the Starting XI order), then OVR descending, then name.
 */
function squadOrder(a: Player, b: Player): number {
  return POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr || a.name.localeCompare(b.name);
}

function squadHtml(): string {
  const club = currentClub(state);
  const slots = FORMATION_LAYOUT[state.formation];
  const resolved = resolveXI(club, state.startingXI, state.formation, true, state.bench);
  const xi = new Set(resolved.xi.map((p) => p.id));
  const sel = ui.selSlot !== null && slots[ui.selSlot] ? ui.selSlot : null;
  const activeSlot = sel !== null ? slots[sel] : null;
  const squad = club.squad.slice().sort(squadOrder);
  // 11 starters / up to 9 substitutes / everyone else in the reserves (guaranteed 0 match minutes).
  const benchIds = refillBench(club.squad, state.startingXI, state.bench).filter((id) => !xi.has(id));
  const benchSet = new Set(benchIds);
  const bench = benchIds
    .map((id) => club.squad.find((p) => p.id === id) ?? null)
    .filter((p): p is Player => p !== null)
    .sort(squadOrder);
  const reserves = squad.filter((p) => !xi.has(p.id) && !benchSet.has(p.id)).sort(squadOrder);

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

  /**
   * Bench and reserve rows share the same click-to-stage flow: click the row, then the highlighted
   * slot. Injured, suspended and sent-off players stay clickable too — their status badges carry
   * the availability warning, but selection and swaps (including bench <-> reserves) still work.
   */
  const squadRowHtml = (p: Player): string => {
    const unavailable = p.injuredWeeks > 0 || p.suspendedMatches > 0 || p.suspendedUntilSeasonEnd;
    const fit = activeSlot ? posFit(p.pos, activeSlot.pos) : null;
    const cls = activeSlot && fit ? rowFitClass(fit) : '';
    const staged = ui.benchSel === p.id ? ' row-picked' : '';
    const off = unavailable ? ' row-unavailable' : '';
    const pickable = ' pickable';
    const action = ` data-action="bench:${p.id}"`;
    const ovrCell = ovrCellHtml(p, activeSlot ? activeSlot.pos : p.pos);
    return `<tr class="${cls}${staged}${off}${pickable}"${action}>
          <td>${p.pos}</td>
          <td>${playerNameCell(p, true)}</td>
          ${playerCellsHtml(p, ovrCell)}
          ${transferCell(p)}
        </tr>`;
  };
  const benchRows =
    bench.map((p) => squadRowHtml(p)).join('') ||
    '<tr><td colspan="13" class="muted">No substitutes named.</td></tr>';
  const reserveRows =
    reserves.map((p) => squadRowHtml(p)).join('') ||
    '<tr><td colspan="13" class="muted">No reserves.</td></tr>';

  const chips = slots
    .map((slot, i) => slotChipHtml(slot.pos, resolved.assigned[i], i, sel === i, !!ui.benchSel && sel === i))
    .join('');
  const benchStaged = ui.benchSel ? club.squad.find((p) => p.id === ui.benchSel) ?? null : null;
  const slotHint =
    benchStaged && activeSlot
      ? `<span class="slot-pick-hint">SWAP IN ${esc(benchStaged.name.toUpperCase())} — CLICK THE HIGHLIGHTED ${activeSlot.pos} SLOT <button data-action="clear-slot">CANCEL</button></span>`
      : activeSlot
        ? `<span class="slot-pick-hint">PICKING FOR ${activeSlot.pos} — <button data-action="clear-slot">CLEAR SLOT</button></span>`
        : '';
  const legend = benchStaged
    ? 'The player is staged and his best slot is highlighted on the pitch. Click the highlighted slot to complete the swap, or click a player in the other list to swap bench and reserves.'
    : activeSlot
      ? '<span class="legend-nat">NATURAL ROLE</span> <span class="legend-adj">OUT OF ROLE (−5)</span>'
      : '';

  // Every active alert sits under the STARTING XI STRENGTH box as its own dismissible yellow post-it.
  const notesHtml = postItNotesHtml(resolved.warnings);
  const advisoryHtml = advisoryPanelHtml(club);
  const strengthHtml = xiSummaryHtml(club, notesHtml);
  const reserveCap = SQUAD_LIMIT - 11 - BENCH_SIZE;

  return `<div class="squad-layout">
      <div class="panel squad-pitch-panel">
        <h2>STARTING XI — ${club.name.toUpperCase()}</h2>
        <div class="tactics-row">
          <label>FORMATION
            <select data-change="form">${FORMATIONS.map((f) => `<option value="${f}" ${state.formation === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
          </label>
        </div>
        <div class="pitch-board">${PITCH_BG}${chips}</div>
        ${strengthHtml}
        ${legend ? `<div class="muted small">${legend}</div>` : ''}
      </div>
      <div class="squad-list-panel">
        <div class="panel">
          <h2>STARTING XI ${slotHint}</h2>
          <div class="table-scroll xi-scroll">
            <table class="grid squad-table">${squadColsHtml()}${squadHeadHtml(activeSlot ? activeSlot.pos : null)}<tbody>${xiRows}</tbody></table>
          </div>
        </div>
        <div class="panel">
          <h2>SUBSTITUTES / BENCH (${bench.length}/${BENCH_SIZE})</h2>
          <div class="table-scroll bench-scroll">
            <table class="grid squad-table">${squadColsHtml()}${squadHeadHtml(activeSlot ? activeSlot.pos : null)}<tbody>${benchRows}</tbody></table>
          </div>
        </div>
        <div class="panel">
          <h2>RESERVES (${reserves.length}/${reserveCap})</h2>
          <div class="table-scroll reserve-scroll">
            <table class="grid squad-table">${squadColsHtml()}${squadHeadHtml(activeSlot ? activeSlot.pos : null)}<tbody>${reserveRows}</tbody></table>
          </div>
        </div>
        <div class="panel assist-panel">
          <h2>ASSISTANT MANAGER SUGGESTIONS</h2>
          ${advisoryHtml}
        </div>
      </div>
    </div>`;
}

function leagueHtml(): string {
  const table = sortTable(state.league.table);
  const ffpPts = ffpPointsDeducted(state);
  const ffpNote = (teamId: string): string =>
    ffpPts > 0 && teamId === state.clubId
      ? `<span class="badge-refuses ffp-tag" title="Financial Fair Play breach — ${ffpPts} points deducted and a transfer embargo for the rest of the season">-${ffpPts} pts · Transfer embargo</span>`
      : '';
  const rows = table
    .map((r, i) => {
      const t = teamById(state.league, r.teamId);
      const zone = i < 4 ? 'row-cl' : i === 4 ? 'row-uel' : i >= 17 ? 'row-releg' : '';
      const cls = [r.teamId === state.clubId ? 'row-me row-mine' : '', zone].filter(Boolean).join(' ');
      return `<tr class="${cls}">
        <td class="num">${i + 1}</td><td>${t.name}${ffpNote(r.teamId)}</td>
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
          const mine = f.homeId === state.clubId || f.awayId === state.clubId ? ' class="row-me row-mine"' : '';
          // Bold only the manager's club name so his result pops when scanning the feed.
          const homeName = f.homeId === state.clubId ? `<b>${esc(h.name)}</b>` : esc(h.name);
          const awayName = f.awayId === state.clubId ? `<b>${esc(a.name)}</b>` : esc(a.name);
          return `<tr${mine}><td class="results-team" title="${esc(h.name)}">${homeName}</td><td class="results-score"><b>${f.hg}-${f.ag}</b></td><td class="results-team" title="${esc(a.name)}">${awayName}</td></tr>`;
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

  // Compact league leaders: goals and assists aggregated across every league match played so far.
  const leaderTable = (
    rows: { player: Player; team: Team }[],
    value: (p: Player) => number,
    statLabel: string,
  ): string => {
    if (rows.length === 0) return '<div class="muted">Nothing registered yet.</div>';
    const body = rows
      .map((r, i) => {
        const mine = r.team.id === state.clubId ? ' class="row-mine"' : '';
        return `<tr${mine}><td class="num">${i + 1}</td><td>${esc(r.player.name)} <span class="muted">${r.team.short}</span></td><td class="num"><b>${value(
          r.player,
        )}</b></td></tr>`;
      })
      .join('');
    return `<table class="grid leaders-table">
        <thead><tr><th class="num">#</th><th>PLAYER</th><th class="num">${statLabel}</th></tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  };
  const scorersHtml = leaderTable(leagueTopScorers(state.league, 8), (p) => p.goals, 'GLS');
  const assistsHtml = leaderTable(leagueTopAssists(state.league, 8), (p) => p.assists, 'ASS');

  return `<div class="row">
    <div class="col" style="flex:2;min-width:520px">
      <div class="panel">
        <h2>RCL PREMIER LEAGUE — ${state.season}</h2>
        <table class="grid"><thead><tr>
          <th class="num">#</th><th>CLUB</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th>
          <th class="num">GF</th><th class="num">GA</th><th class="num">GD</th><th class="num">PTS</th>
        </tr></thead><tbody>${rows}</tbody></table>
        <div class="muted small" style="margin-top:4px">Blue 1st–4th: Continental Cup · Orange 5th: Inter-League Cup · Red 18th–20th: Relegation</div>
      </div>
      <div class="leaders-row">
        <div class="panel">
          <h2>TOP SCORERS — ${state.season}</h2>
          ${scorersHtml}
        </div>
        <div class="panel">
          <h2>TOP ASSISTS — ${state.season}</h2>
          ${assistsHtml}
        </div>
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

/** Small badge marking whether a squad player is a starter, a substitute or in the reserves. */
function xiTag(p: Player, xiIds: Set<string>, benchIds: Set<string>): string {
  if (xiIds.has(p.id)) return '<span class="badge-xi" title="In your Starting XI">[XI]</span>';
  return benchIds.has(p.id)
    ? '<span class="badge-sub" title="On the substitutes’ bench">[SUB]</span>'
    : '<span class="badge-sub" title="In the reserves — no match minutes">[RES]</span>';
}

function transfersHtml(): string {
  const open = isWindowOpen(state);
  const club = currentClub(state);
  const embargo = ffpEmbargoActive(state);
  const embargoTip = ffpEmbargoText();
  const embargoPts = ffpPointsDeducted(state);
  const embargoHtml = embargo
    ? `<div class="warn-box transfer-alert"><div class="warn-head"><b>FFP TRANSFER EMBARGO${
        embargoPts > 0 ? ` (-${embargoPts} PTS)` : ''
      }</b></div>${esc(embargoTip)}</div>`
    : '';
  const freeUsed = freeAgentSigningsUsed(state);
  const freeCapReached = freeAgentCapReached(state);
  const freeCapTip = `Free-agent cap reached: ${freeUsed}/${FREE_AGENT_WINDOW_CAP} signed this transfer window.`;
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
            : `Max ${FREE_AGENT_WINDOW_CAP} free-agent signings per transfer window (${freeUsed}/${FREE_AGENT_WINDOW_CAP} used).`,
        )}</div>`;
  const squadFull = club.squad.length >= SQUAD_LIMIT;
  const squadFullAlertSig = `${state.season}|${open}|${club.squad.length}`;
  const squadFullAlertHtml =
    !squadFull || ui.squadFullAlertClosed === squadFullAlertSig
      ? ''
      : `<div class="warn-box transfer-alert"><div class="warn-head"><b>SQUAD FULL (${club.squad.length}/${SQUAD_LIMIT})</b><button class="mini warn-close" data-action="close-squad-full-alert" title="Close squad full alert">× CLOSE</button></div>${esc(
          squadFullText(),
        )}</div>`;
  const rows = listTargets(state, ui.filter);
  const total = marketTotal(state, ui.filter.mode);
  const resolved = resolveXI(club, state.startingXI, state.formation, true);
  const xiIds = new Set(resolved.xi.map((p) => p.id));
  const benchIds = new Set(refillBench(club.squad, state.startingXI, state.bench));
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
            return `<tr><td>${p.name} ${xiTag(p, xiIds, benchIds)}${p.transferable || p.listed ? ' <span class="badge-listed" title="On your transfer list">LISTED</span>' : ''}${p.suspendedUntilSeasonEnd ? ` ${suspendedBadge()}` : ''}</td><td>${p.pos}</td><td class="num">${p.ovr}</td><td>${buyer.name}</td><td class="num">${money(o.fee)}</td>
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
      // Released by this club: permanently blacklisted from re-signing as a free agent.
      const releasedBlacklisted = r.free && p.blacklisted === true;
      const blacklistTip = releasedBlacklistText();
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
      const embargoAction = r.free
        ? `<button disabled title="${embargoTip}">SIGN FREE</button> <span class="badge-refuses" title="${embargoTip}">FFP EMBARGO</span>`
        : `<button disabled title="${embargoTip}">PAY TRANSFER FEE</button> <button disabled title="${embargoTip}">MAKE AN OFFER</button> <span class="badge-refuses" title="${embargoTip}">FFP EMBARGO</span>`;
      const action = r.mine
        ? '<span class="muted">—</span>'
        : r.suspended
          ? suspendedBadge(suspendedTip)
          : !open
            ? '<span class="muted">CLOSED</span>'
            : embargo && !r.blocked && !r.locked
              ? embargoAction
              : refuses
              ? `<span class="badge-refuses" title="${refusesTip}">REFUSES</span>`
              : r.blocked
                ? `<span class="badge-refuses" title="${blockedTip}">BLACKLISTED</span>`
                : r.locked
                  ? `<span class="badge-locked" title="${lockedTip}">LOCKED</span>`
                  : r.free
                    ? releasedBlacklisted
                      ? `<button disabled title="${blacklistTip}">SIGN FREE</button> <span class="badge-refuses" title="${blacklistTip}">BLACKLISTED</span>`
                      : freeCapReached
                        ? `<button disabled title="${freeCapTip}">SIGN FREE</button> <span class="badge-locked" title="${freeCapTip}">CAP ${freeUsed}/${FREE_AGENT_WINDOW_CAP}</span>`
                        : `<button data-action="sign:${p.id}" title="Salary ${money(r.salary)} is deducted from your team budget">SIGN FREE</button>`
                    : `<button data-action="bid:${p.id}" title="Pay ${money(fee)} + ${money(r.salary)} salary">PAY TRANSFER FEE</button> <button data-action="makeoffer:${p.id}" title="Offer a custom fee (plus ${money(r.salary)} salary)">MAKE AN OFFER</button>`;
      const rowCls = [
        ui.targetId === p.id ? 'row-target' : '',
        r.mine ? 'row-own' : r.blocked || refuses ? 'row-refuses' : r.locked || r.suspended || releasedBlacklisted || embargo ? 'row-locked' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<tr class="${rowCls}">
        <td>${p.name}${releasedBlacklisted ? ` <span class="badge-refuses" title="${blacklistTip}">BLACKLISTED</span>` : ''}${r.listed ? ' <span class="badge-listed" title="Transfer-listed by their club">LISTED</span>' : ''}${r.mine && r.suspended ? ` ${suspendedBadge(suspendedTip)}` : ''}</td>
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
            embargo
              ? `<button disabled title="${embargoTip}">PAY TRANSFER FEE</button> <span class="badge-refuses" title="${embargoTip}">FFP EMBARGO</span>`
              : refuses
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
  const roleOptions: (Pos | 'ALL')[] = ['ALL', ...POS_ORDER];

  return `<div class="row">
    <div class="col" style="flex:2;min-width:520px">
      <div class="panel">
        <h2>TRANSFER WINDOW — ${open ? 'OPEN' : 'CLOSED'} — TEAM BUDGET ${money(state.budget)} — SQUAD SIZE: ${club.squad.length}/${SQUAD_LIMIT}</h2>
        <div class="muted">${
          open
            ? `Transfer window closes ${formatDate(DEADLINE_DATE)}.`
            : 'No deals can be done until transfer window opens.'
        }</div>
      </div>
      <div class="panel">
        <h2>BIDS FOR YOUR PLAYERS</h2>
        ${offersHtml}
      </div>
      <div class="panel">
        <h2>PLAYER LIST — SHOWING ${rows.length} OF ${total} PLAYERS</h2>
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
          <button class="${ui.filter.hideOverBudget ? 'active' : ''}" data-action="toggle-funds" title="Hide players whose transfer fee plus salary exceeds your ${money(state.budget)} team budget">FUNDS AVAILABLE</button>
          <button class="${ui.filter.tacticOnly ? 'active' : ''}" data-action="toggle-tactic" title="Only show roles that fit your ${state.formation} formation">FORMATION FIT</button>
          <button class="${ui.filter.listedOnly ? 'active' : ''}" data-action="toggle-listed" title="Only show transfer-listed players — they accept lower fees and softer salaries">LISTED</button>
          <button data-action="clear-filters" title="Reset role, market, max value, team budget, tactic, listed filter and sorting">CLEAR FILTERS</button>
        </div>
        ${embargoHtml}
        ${freeCapAlertHtml}
        ${squadFullAlertHtml}
        <table class="grid"><thead><tr>
          <th>NAME</th><th>POS</th>
          <th class="num sortable" data-action="sort:age" title="Sort by age">AGE${sortArrow('age')}</th>
          <th class="num sortable" data-action="sort:ovr" title="Sort by OVR">OVR${sortArrow('ovr')}</th>
          <th>CLUB</th>
          <th class="num sortable" data-action="sort:value" title="Sort by transfer fee">TRANSFER FEE${sortArrow('value')}</th>
          <th class="num sortable" data-action="sort:salary" title="Sort by salary">SALARY${sortArrow('salary')}</th>
          <th>STATUS</th>
          <th>ACTION</th>
        </tr></thead><tbody>${targetRows || '<tr><td colspan="9" class="muted">No players match those filters.</td></tr>'}</tbody></table>
      </div>
    </div>
    <div class="col" style="min-width:320px;max-width:460px">
      <div class="panel">
        <h2>STATUS LEGEND</h2>
        <div class="status-legend">
          <div class="status-legend-item"><span class="legend-term"><span class="badge-listed">LISTED</span></span><span>Transfer-listed by their club.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-own">P1 SQUAD</span></span><span>Your own squad.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-suspended">SUSPENDED</span></span><span>Banned until the end of the season after an FA scandal.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-refuses">BLACKLISTED</span></span><span>Club has blacklisted you for the rest of the season — bottom-five relegation rivals may do this the moment you bid.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-refuses">REFUSES</span></span><span>Will not join a relegation battle.</span></div>
          <div class="status-legend-item"><span class="legend-term"><span class="badge-locked">LOCKED</span></span><span>Already moved this window — won't move again.</span></div>
        </div>
      </div>
      <div class="panel">
        <h2>RIVAL TRANSFERS / RUMOURS</h2>
        <div class="muted small" style="margin-bottom:4px">Players our relegation rivals are interested in. Signing them could weaken their chances.</div>
        ${rumourHtml}
      </div>
      <div class="panel">
        <h2>LATEST TRANSFERS</h2>
        ${transferLogHtml}
      </div>
    </div>
  </div>`;
}

function trainingHtml(): string {
  const club = currentClub(state);
  const tr = state.training;
  const used = pointsCommitted(tr);
  const cap = teamTrainingCap(state);
  const free = cap - used;
  // Staged extra training points: clamped to what the team budget can actually cover.
  const maxTp = Math.floor(state.budget / EXTRA_TRAINING_POINT_COST);
  const stagedTp = Math.min(Math.max(0, Math.trunc(ui.tpStaged)), maxTp);
  const tpCost = stagedTp * EXTRA_TRAINING_POINT_COST;
  const tpAfford = stagedTp > 0 && tpCost <= state.budget;

  const teamCell = (f: (typeof TEAM_FOCUSES)[number]): string => {
    const pts = tr.teamPoints[f.key] ?? 0;
    const prog = Math.max(0, Math.min(100, tr.teamProgress[f.key] ?? 0));
    const cellMax = pts + free;
    return `<div class="tp-cell" title="${esc(f.desc)}">
      <div class="tp-cell-head"><b>${f.label.toUpperCase()}${f.key === 'reflexes' || f.key === 'handling' || f.key === 'positioning' ? ' (GK only)' : ''}</b></div>
      <div class="tp-cell-meter">
        <div class="meter"><div class="meter-fill" style="width:${prog}%"></div></div>
        <span class="mono tp-cell-pct">${Math.round(prog)}%</span>
        <span class="tp-cell-ctl">
          <button class="mini" data-action="train-dec:${f.key}" ${pts <= 0 ? 'disabled' : ''} title="Take one point out of ${f.label}">-</button>
          <input class="tp-points mono" type="number" inputmode="numeric" min="0" max="${cellMax}" step="1" value="${pts}" data-change="train-set:${f.key}" title="${pts} point(s) assigned to ${f.label} — 0-${cellMax} available">
          <button class="mini" data-action="train-inc:${f.key}" ${free <= 0 ? 'disabled' : ''} title="Put one point into ${f.label}">+</button>
        </span>
      </div>
    </div>`;
  };
  // 10th tile: buy extra training points — stage with - / +, then CANCEL or CONFIRM in place.
  const buyCell = `<div class="tp-cell tp-buy-cell" title="Stage extra training points (${money(EXTRA_TRAINING_POINT_COST)} each), then CONFIRM to buy them in one debit.">
      <div class="tp-cell-head"><b>BUY EXTRA POINTS</b><span class="tp-buy-price">${money(EXTRA_TRAINING_POINT_COST)} each</span></div>
      <div class="tp-cell-ctl tp-buy-ctl">
        <button class="mini" data-action="tp-sub" ${stagedTp <= 0 ? 'disabled' : ''} title="Remove one staged point">-</button>
        <span class="mono tp-buy-count" title="${stagedTp} point(s) staged at ${money(EXTRA_TRAINING_POINT_COST)} each">${stagedTp}</span>
        <button class="mini" data-action="tp-add" ${stagedTp >= maxTp ? 'disabled' : ''} title="${
          stagedTp >= maxTp
            ? `Team budget (${money(state.budget)}) cannot cover another ${money(EXTRA_TRAINING_POINT_COST)} point`
            : `Stage +1 extra training point (${money(EXTRA_TRAINING_POINT_COST)})`
        }">+</button>
        <span class="mono tp-buy-cost" title="Total cost of the staged points">${money(tpCost)}</span>
        <button class="mini" data-action="tp-confirm" ${tpAfford ? '' : 'disabled'} title="Buy the staged extra training points in one debit">CONFIRM</button>
        <button class="mini" data-action="tp-cancel" ${stagedTp <= 0 ? 'disabled' : ''} title="Discard the staged points — no budget change">CANCEL</button>
      </div>
    </div>`;
  // Explicit 5x2 column-major pairing (left column rows 1-5, right column rows 1-5).
  const focusByKey = new Map<string, (typeof TEAM_FOCUSES)[number]>(TEAM_FOCUSES.map((f) => [f.key, f]));
  const focusCell = (key: string): string => {
    const f = focusByKey.get(key);
    if (!f) throw new Error(`Unknown team focus: ${key}`);
    return teamCell(f);
  };
  const teamRows: [string, string][] = [
    ['pace', 'penalties'],
    ['shooting', 'reflexes'],
    ['passing', 'handling'],
    ['defending', 'positioning'],
    ['stamina', '__buy__'],
  ];
  const teamCells = teamRows
    .map(([left, right]) => {
      const leftHtml = left === '__buy__' ? buyCell : focusCell(left);
      const rightHtml = right === '__buy__' ? buyCell : focusCell(right);
      return `<div class="tp-row">${leftHtml}${rightHtml}</div>`;
    })
    .join('');
  const resolved = resolveXI(club, state.startingXI, state.formation);
  const xiIds = new Set(resolved.xi.map((p) => p.id));
  const benchIds = new Set(refillBench(club.squad, resolved.xi.map((p) => p.id), state.bench));
  const sorted = club.squad
    .slice()
    .sort(
      (a, b) =>
        POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr || a.name.localeCompare(b.name),
    );
  const xiSorted = sorted.filter((p) => xiIds.has(p.id));
  const benchSorted = sorted.filter((p) => !xiIds.has(p.id) && benchIds.has(p.id));
  const reserveSorted = sorted.filter((p) => !xiIds.has(p.id) && !benchIds.has(p.id));
  const placementBuckets: { label: string; players: Player[] }[] = [
    { label: 'STARTING XI', players: xiSorted },
    { label: 'BENCH', players: benchSorted },
    { label: 'RESERVES', players: reserveSorted },
  ];
  const placementOptions = (render: (p: Player) => string, eligible?: ReadonlySet<string>): string =>
    placementBuckets
      .map(({ label, players }) => {
        const list = eligible ? players.filter((p) => eligible.has(p.id)) : players;
        return list.length > 0 ? `<optgroup label="${label}">${list.map(render).join('')}</optgroup>` : '';
      })
      .join('');
  const takenIds = new Set(tr.individuals.map((x) => x.playerId).filter((id): id is string => id !== null));
  const individualRows = tr.individuals
    .map((prog, i) => {
      const player = prog.playerId ? club.squad.find((p) => p.id === prog.playerId) ?? null : null;
      const optFor = (p: Player): string =>
        `<option value="${p.id}" ${prog.playerId === p.id ? 'selected' : ''}>${p.pos} ${p.name} (${p.ovr})</option>`;
      // Full-squad candidates (every squad member except players already on another programme,
      // keeping the current pick), grouped and labelled by squad placement.
      const otherTaken = new Set<string>();
      for (const id of takenIds) if (id !== prog.playerId) otherTaken.add(id);
      const eligible = new Set(individualCandidatePool(club.squad, otherTaken, prog.playerId).map((p) => p.id));
      const playerOpts = placementOptions(optFor, eligible);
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
      // Inline progress slot: empty (unassigned) state keeps the programme row height constant.
      const bar = player
        ? `<div class="train-progress">
            <div class="meter"><div class="meter-fill" style="width:${prog.progress}%"></div></div>
            <span class="mono">${prog.progress}%</span>
          </div>`
        : `<div class="train-progress train-progress-empty" title="Pick a player to start this programme">
            <div class="meter"><div class="meter-fill" style="width:0%"></div></div>
            <span class="mono">—</span>
          </div>`;
      return `<div class="train-ind">
        <div class="row train-prog-row">
          <label>PLAYER <select data-change="train-player:${i}"><option value="">— pick a player —</option>${playerOpts}</select></label>
          <label>A <select data-change="train-attrA:${i}">${attrOpts(prog.attrA)}</select></label>
          <label>B <select data-change="train-attrB:${i}">${attrOpts(prog.attrB)}</select></label>
          ${bar}
        </div>
      </div>`;
    })
    .join('');

  const campRows = CAMP_SESSIONS.map((s) => {
    const afford = state.budget >= s.cost;
    return `<div class="camp-row">
      <div class="camp-label"><b>${s.label.toUpperCase()}</b><br><span class="muted">${s.desc}</span></div>
      <button class="mini" data-action="camp:${s.id}" ${afford ? '' : 'disabled'} title="${
        afford
          ? `Costs ${money(s.cost)} from the team budget`
          : `Costs ${money(s.cost)} — team budget too low`
      }">BOOK ${money(s.cost)}</button>
    </div>`;
  }).join('');

  const physioAfford = state.budget >= PHYSIO_ONE_COST;
  const physioPick = club.squad.find((p) => p.id === ui.physioSel) ?? null;
  const physioOptFor = (p: Player): string =>
    `<option value="${p.id}" ${ui.physioSel === p.id ? 'selected' : ''}>${p.pos} ${p.name} (FIT ${Math.round(p.fitness)})</option>`;
  const physioOpts = '<option value="">— pick a player —</option>' + placementOptions(physioOptFor);
  const physioTitle = !physioAfford
    ? `Costs ${money(PHYSIO_ONE_COST)} — team budget too low`
    : physioPick
      ? `One-to-one physio for ${physioPick.name}: ${money(PHYSIO_ONE_COST)} from the team budget, +10 FIT`
      : `Pick a player, then PHYSIO ${money(PHYSIO_ONE_COST)} from the team budget, +10 FIT`;
  const physioHtml = `<div class="physio-row physio-pick-row">
      <label>PLAYER <select data-change="physio-pick">${physioOpts}</select></label>
      <button class="mini" data-action="physio-do" ${physioAfford && physioPick ? '' : 'disabled'} title="${physioTitle}">PHYSIO ${money(PHYSIO_ONE_COST)}</button>
    </div>`;

  // Staged paid attribute training — preview OVR lives in UI state only until APPLY.
  const attrPlayer = club.squad.find((p) => p.id === ui.attrPlayerId) ?? null;
  const attrOptFor = (p: Player): string =>
    `<option value="${p.id}" ${ui.attrPlayerId === p.id ? 'selected' : ''}>${p.pos} ${p.name} (OVR ${p.ovr})</option>`;
  const attrPlayerOpts = '<option value="">— pick a player —</option>' + placementOptions(attrOptFor);
  const attrKeys = trainingKeysFor(attrPlayer !== null && attrPlayer.pos === 'GK');
  const stagedPoints = attrKeys.reduce((sum, k) => sum + Math.max(0, ui.attrStaged[k] ?? 0), 0);
  const stagedCost = stagedPoints * ATTR_POINT_COST;
  const previewAttrs = attrPlayer ? { ...attrPlayer.attrs } : null;
  if (previewAttrs) {
    for (const k of attrKeys) previewAttrs[k] = Math.min(99, previewAttrs[k] + Math.max(0, ui.attrStaged[k] ?? 0));
  }
  const previewOvr = attrPlayer && previewAttrs ? calcOvr(attrPlayer.pos, previewAttrs) : 0;
  const attrAfford = stagedCost <= state.budget;
  const attrRows = attrPlayer
    ? attrKeys
        .map((k) => {
          const n = Math.max(0, ui.attrStaged[k] ?? 0);
          const cur = attrPlayer.attrs[k];
          const next = previewAttrs ? previewAttrs[k] : cur;
          const room = 99 - cur;
          return `<div class="attr-row">
            <span class="attr-name">${ATTR_LABELS[k]}</span>
            <span class="mono attr-val">${cur}</span>
            <span class="mono attr-stage">${n > 0 ? `+${n} → ${next}` : '—'}</span>
            <span class="attr-btns">
              <button class="mini" data-action="attr-add:${k}" ${n >= room ? 'disabled' : ''} title="Stage +1 ${ATTR_LABELS[k]} (${money(ATTR_POINT_COST)})">+1</button>
              <button class="mini" data-action="attr-add2:${k}" ${n + 2 > room ? 'disabled' : ''} title="Stage +2 ${ATTR_LABELS[k]} (${money(ATTR_POINT_COST * 2)})">+2</button>
              <button class="mini" data-action="attr-sub:${k}" ${n <= 0 ? 'disabled' : ''} title="Remove one staged point">-1</button>
            </span>
          </div>`;
        })
        .join('')
    : '<div class="muted small">Pick a player to inspect his attributes and stage points.</div>';
  const attrOvrPreview = attrPlayer
    ? previewOvr > attrPlayer.ovr
      ? `<b class="mono">${attrPlayer.ovr} → ${previewOvr} (+${previewOvr - attrPlayer.ovr})</b>`
      : `<b class="mono">${attrPlayer.ovr}</b>`
    : '<span class="muted">—</span>';
  const attrCostLine = attrPlayer
    ? `<div class="attr-cost mono">${stagedPoints} POINT(S) STAGED · COST ${money(stagedCost)} FROM THE TEAM BUDGET · REMAINING ${money(state.budget - stagedCost)}</div>`
    : '';
  const attrApplyDisabled = !attrPlayer || stagedPoints === 0 || !attrAfford;

  // Position retraining: allowed neighbouring roles, cost/duration per target, active jobs.
  // Players with an active retraining are excluded from the dropdown until the job finishes.
  const retrainEligible = placementBuckets.flatMap(({ players }) => players.filter((p) => !p.retraining));
  const retrainEligibleIds = new Set(retrainEligible.map((p) => p.id));
  // Default to the placeholder option (value "") — never auto-select a player.
  const retrainPick = retrainEligible.find((p) => p.id === ui.retrainSel) ?? null;
  const retrainAfford = state.budget >= RETRAIN_COST;
  const retrainOptFor = (p: Player): string =>
    `<option value="${p.id}" ${retrainPick?.id === p.id ? 'selected' : ''}>${p.pos} ${p.name} (OVR ${p.ovr})</option>`;
  const retrainPlayerOpts = retrainEligible.length > 0
    ? `<option value="" ${retrainPick ? '' : 'selected'}>— pick a player —</option>` +
      placementOptions(retrainOptFor, retrainEligibleIds)
    : '<option value="" selected>— everyone is retraining —</option>';
  const retrainActiveRows = club.squad
    .filter((p) => p.retraining)
    .map((p) => {
      const job = p.retraining!;
      return `<div class="retrain-active mono">${p.name}: ${p.pos} -&gt; ${job.targetPosition} (${
        job.weeksRemaining
      } wk${job.weeksRemaining === 1 ? '' : 's'} left)</div>`;
    })
    .join('');
  let retrainTargetsHtml = '';
  if (retrainPick) {
    const targets = retrainTargets(retrainPick);
    retrainTargetsHtml =
      targets.length === 0
        ? `<span class="muted small retrain-note">GOALKEEPERS cannot be retrained to any outfield position.</span>`
        : `<div class="retrain-targets">${targets
            .map((t) => {
              const duration = t.durationWeeks === 0 ? 'Instant' : `${t.durationWeeks} wks`;
              const label = `${t.pos} · ${money(t.cost)} · ${duration}`;
              const tip = !retrainAfford
                ? `Costs ${money(t.cost)} — team budget too low`
                : t.durationWeeks === 0
                  ? `Roll ${retrainPick.name} back to ${t.pos} instantly for ${money(t.cost)}`
                  : `Retrain ${retrainPick.name} from ${retrainPick.pos} to ${t.pos} (${t.durationWeeks} weeks) for ${money(t.cost)}`;
              return `<button class="mini" data-action="retrain-do:${t.pos}" ${
                retrainAfford ? '' : 'disabled'
              } title="${tip}">${label}</button>`;
            })
            .join('')}</div>${
            retrainAfford ? '' : `<div class="attr-warn">TEAM BUDGET TOO LOW — RETRAINING COSTS ${money(RETRAIN_COST)}</div>`
          }`;
  }
  const retrainHtml = `<div class="panel retrain-panel">
      <h2>POSITION RETRAINING</h2>
      <div class="muted small" style="margin-bottom:4px">Retrain a player into a neighbouring role for ${money(RETRAIN_COST)}: new positions take 2 weeks, previously learned positions are instant. OVR is preserved.</div>
      <div class="row retrain-pick-row">
        <label>PLAYER <select data-change="retrain-pick" ${retrainEligible.length > 0 ? '' : 'disabled'}>${retrainPlayerOpts}</select></label>
        ${retrainTargetsHtml}
      </div>
      ${retrainActiveRows ? `<div class="retrain-active-list"><b>ACTIVE RETRAINING</b>${retrainActiveRows}</div>` : ''}
    </div>`;

  // Squad progress / OVR delta tracker: baseline OVR vs current OVR.
  const progressList = sorted
    .slice()
    .sort((a, b) => b.ovr - (b.ovrBaseline ?? b.ovr) - (a.ovr - (a.ovrBaseline ?? a.ovr)) || b.ovr - a.ovr);
  const squadDelta = progressList.reduce((sum, p) => sum + (p.ovr - (p.ovrBaseline ?? p.ovr)), 0);
  const progressRows = progressList
    .map((p) => {
      const base = p.ovrBaseline ?? p.ovr;
      const delta = p.ovr - base;
      const climb = delta > 0;
      return `<tr class="${climb ? 'row-climb' : ''}">
        <td>${p.pos}</td>
        <td>${p.name}</td>
        <td class="num mono">${delta === 0 ? `${p.ovr}` : `${base} → ${p.ovr}`}</td>
        <td class="num mono">${delta === 0 ? '±0' : delta > 0 ? `+${delta}` : `${delta}`}</td>
      </tr>`;
    })
    .join('');

  // Season academy pool: youth prospects, formal youth-contract promotion costs. While emergency
  // academy waivers remain the signing fee is waived (£0) and only the salary is charged.
  const academy = (Array.isArray(state.academy) ? state.academy : []).slice().sort(squadOrder);
  const waivers = academyWaiversRemaining(state);
  const waiverBanner =
    waivers > 0
      ? `<div class="academy-waiver">
          <b>EMERGENCY ACADEMY WAIVER — ${waivers} FEE-FREE SIGNING${waivers === 1 ? '' : 'S'} LEFT</b><br>
          ${esc(EMERGENCY_ACADEMY_WAIVER_NOTICE)} Signing fee is ${money(0)} on your next ${waivers} academy signing${waivers === 1 ? '' : 's'} — the weekly salary still applies as normal.
        </div>`
      : '';
  const academyRows =
    academy
      .map((p) => {
        const waived = waivers > 0;
        const fee = waived ? 0 : academySigningFee(p.ovr);
        const wage = academyWage(p.ovr);
        const cost = fee + wage;
        const afford = state.budget >= cost;
        const squadFull = club.squad.length >= 28;
        const embargoed = ffpEmbargoActive(state);
        const disabled = !afford || squadFull || embargoed;
        const tip = embargoed
          ? ffpEmbargoText()
          : squadFull
          ? squadFullText()
          : afford
            ? waived
              ? `Emergency waiver: signing fee waived (${money(0)}), ${money(wage)} salary still applies`
              : `Formal youth contract: ${money(fee)} signing fee plus ${money(wage)} salary`
            : `Costs ${money(cost)} — team budget too low`;
        const feeCell = waived
          ? `${money(0)} <span class="badge-academy" title="Emergency academy waiver — signing fee waived">WAIVED</span>`
          : money(fee);
        return `<tr>
          <td>${p.pos}</td>
          <td>${p.name}</td>
          <td>${esc(p.nationality ?? '—')}</td>
          <td class="num">${p.age}</td>
          <td class="num"><b>${p.ovr}</b></td>
          <td class="num">${feeCell}</td>
          <td class="num">${money(wage)}</td>
          <td><button class="mini" data-action="promote:${p.id}" ${disabled ? 'disabled' : ''} title="${tip}">PROMOTE</button></td>
        </tr>`;
      })
      .join('') || '<tr><td colspan="8" class="muted">No academy prospects left this season.</td></tr>';

  return `<div class="camp-layout">
    <div class="camp-col">
      <div class="panel">
        <h2>TEAM TRAINING — ${used} / ${cap} POINTS ASSIGNED</h2>
        <div class="muted small">At 100% every fit player in the category gains +1; leftover progress pays out proportionally every week so no point is wasted.</div>
        <div class="tp-grid">${teamCells}</div>
      </div>
      <div class="panel">
        <h2>PERSONALIZED TRAINING</h2>
        <div class="muted small">At 100% every fit player in the category gains +2; leftover progress pays out proportionally every week so no point is wasted.</div>
        ${individualRows}
      </div>
      ${retrainHtml}
      <div class="panel attr-panel">
        <h2>ATTRIBUTE TRAINING (STAGED)</h2>
        <div class="muted small" style="margin-bottom:6px">Buy permanent attribute points for a specific player.</div>
        <div class="row attr-pick-row">
          <label>PLAYER <select data-change="attr-player">${attrPlayerOpts}</select></label>
          <span class="attr-ovr">CURRENT / PREVIEW OVR: ${attrOvrPreview}</span>
        </div>
        <div class="attr-grid">${attrRows}</div>
        ${attrCostLine}
        <div class="attr-actions">
          <button data-action="attr-apply" ${attrApplyDisabled ? 'disabled' : ''} title="Commit the staged points, debit the team budget and update the player">APPLY</button>
          <button data-action="attr-reset" ${stagedPoints === 0 ? 'disabled' : ''} title="Discard every staged point — zero charge">RESET / CANCEL</button>
          ${!attrAfford ? '<span class="attr-warn">TEAM BUDGET TOO LOW FOR THIS STAGE</span>' : ''}
        </div>
      </div>
    </div>
    <div class="camp-col">
      <div class="panel">
        <h2>TEAM RECOVERY &amp; MORALE</h2>
        <div class="muted small" style="margin-bottom:6px">Buy activities for the team to improve their recovery and morale. FIT only applies to non injured players</div>
        <div class="camp-grid">${campRows}</div>
      </div>
      <div class="panel">
        <h2>SINGLE-PLAYER RECOVERY</h2>
        <div class="muted small" style="margin-bottom:4px">Targeted physio table for one. Adds +10 FIT. Great for players coming out of an injury.</div>
        ${physioHtml}
      </div>
      <div class="panel progress-panel">
        <h2>SQUAD PROGRESS — OVR DELTA (${squadDelta > 0 ? `+${squadDelta}` : squadDelta})</h2>
        <div class="muted small" style="margin-bottom:4px">Baseline OVR when you took over vs current OVR. Climbers are highlighted.</div>
        <div class="table-scroll progress-scroll">
          <table class="grid progress-table">
            <thead><tr><th>POS</th><th>PLAYER</th><th class="num">BASELINE → NOW</th><th class="num">DELTA</th></tr></thead>
            <tbody>${progressRows}</tbody>
          </table>
        </div>
      </div>
      <div class="panel academy-panel">
        <h2>ACADEMY — YOUTH PROSPECTS (${academy.length})</h2>
        <div class="muted small" style="margin-bottom:4px">10 prospects across all positions. Rare wonderkids may appear.</div>
        ${ffpEmbargoActive(state) ? `<div class="warn-box transfer-alert">${esc(ffpEmbargoText())}</div>` : ''}
        ${waiverBanner}
        <table class="grid academy-table">
          <thead><tr><th>POS</th><th>PLAYER</th><th>NAT</th><th class="num">AGE</th><th class="num">OVR</th><th class="num">SIGNING FEE</th><th class="num">SALARY</th><th></th></tr></thead>
          <tbody>${academyRows}</tbody>
        </table>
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

/** Adds injuries to the pending consolidated MEDICAL REPORT queue, deduping by player id. */
function queueMedicalReport(injuries: PostMatchInjury[]): void {
  for (const inj of injuries) {
    const i = ui.pendingMedical.findIndex((x) => x.id === inj.id);
    if (i >= 0) ui.pendingMedical[i] = inj;
    else ui.pendingMedical.push(inj);
  }
}

/** Opens the consolidated MEDICAL REPORT from the pending queue (no-op when empty). */
function openMedicalReport(note = ''): void {
  const injuries = ui.pendingMedical;
  ui.pendingMedical = [];
  if (injuries.length === 0) return;
  ui.dialog = { kind: 'medical', injuries, note };
}

function nextDialog(): void {
  if (ui.dialog) return;
  // Legacy saves may hold a pending training-ground scare: auto-rest him, never open the popup.
  const autoInjury = autoResolvePendingTrainingInjury(state);
  if (autoInjury) {
    queueMedicalReport([autoInjury]);
    persist();
  }
  if (state.verdict && !ui.verdictSeen) {
    ui.dialog = { kind: 'verdict' };
    return;
  }
  if (!ui.deadlineSeen && isDeadlineMoment()) {
    ui.dialog = { kind: 'deadline' };
    return;
  }
  if (ui.pendingMedical.length > 0) {
    openMedicalReport();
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
    title = 'START A NEW RUN?';
    icon = 'warn';
    body = 'This will overwrite and delete your current saved career.';
    buttons = '<button data-action="newrun-start">NEW RUN</button><button data-action="dialog-close">CANCEL</button>';
  } else if (dlg.kind === 'debugseed') {
    title = 'DEBUG — NEW RUN (SEED)';
    icon = 'info';
    body = `<div>Enter the deterministic seed for the new career.</div>
      <div class="slider-row">
        <input id="seed-input" type="text" inputmode="numeric" autocomplete="off" value="${esc(dlg.seed)}" placeholder="e.g. 123456">
      </div>
      <div class="muted" style="margin-top:8px">Starting a run overwrites the current saved career. CANCEL changes nothing.</div>`;
    buttons = '<button data-action="debugseed-start">START RUN</button><button data-action="debugseed-cancel">CANCEL</button>';
  } else if (dlg.kind === 'drama') {
    const cur = currentDrama(state);
    if (!cur) return '';
    title = `DRESSING ROOM — ${cur.def.title}`;
    icon = cur.def.icon;
    body = cur.def.text(cur.ctx);
    buttons = cur.def.choices
      .map((c, i) => {
        const label = typeof c.label === 'function' ? c.label(cur.ctx) : c.label;
        return `<button data-action="drama:${i}">${label}</button>`;
      })
      .join('');
  } else if (dlg.kind === 'deadline') {
    title = 'DEADLINE DAY — 31 JANUARY 1999';
    icon = 'warn';
    body = 'The transfer window ends today at midnight. Last chance to make transfers.';
    buttons =
      '<button data-action="deadline-transfers">Go to Transfers</button><button data-action="deadline-close">Close</button>';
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
  } else if (dlg.kind === 'medical') {
    const count = dlg.injuries.length;
    const rows = dlg.injuries
      .map(
        (inj) =>
          `<tr><td>${esc(inj.name)}</td><td>${inj.pos}</td><td class="num">${inj.ovr}</td><td>${inj.severity}</td><td class="num">${inj.weeks}w</td></tr>`,
      )
      .join('');
    const noteHtml = dlg.note ? `<div class="warn-box" style="margin-bottom:8px">${esc(dlg.note)}</div>` : '';
    title = 'MEDICAL REPORT';
    icon = 'warn';
    body = `${noteHtml}<div><b>${count} player${count === 1 ? '' : 's'} picked up an injury:</b></div>
      <table class="grid medical-table" style="margin-top:8px"><thead><tr><th>PLAYER</th><th>POS</th><th class="num">OVR</th><th>INJURY</th><th class="num">OUT</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="muted small" style="margin-top:6px">All injured players are in the Medical Bay box on the Overview page.</div>`;
    buttons = '<button data-action="medical-close">OK</button>';
  } else if (dlg.kind === 'release') {
    title = `RELEASE PLAYER — ${dlg.name}`;
    icon = 'warn';
    const player = currentClub(state).squad.find((x) => x.id === dlg.playerId);
    const penalty = player ? releasePenalty(player) : Math.round(dlg.value * RELEASE_PENALTY_RATE);
    const remaining = state.budget - penalty;
    body = `<div><b>${esc(dlg.name)}</b> will be released to the free agents pool and his squad slot is freed.</div>
      <div style="margin-top:8px">Value <b>${money(dlg.value)}</b> · ${Math.round(RELEASE_PENALTY_RATE * 100)}% release penalty <b>${money(penalty)}</b> out of your ${money(state.budget)} team budget → <b>${money(remaining)}</b> remaining.</div>
      <div class="muted" style="margin-top:8px">The penalty is logged under <b>Release penalties</b> in the Overview Money Movements ledger.</div>`;
    buttons = '<button data-action="release-confirm">RELEASE</button><button data-action="dialog-close">CANCEL</button>';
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
    body = `<div>Transfer fee <b>${money(initial)}</b> · Salary <b>${money(salary)}</b> · Team budget <b>${money(state.budget)}</b></div>
      <div class="slider-row">
        <input id="offer-fee-slider" type="range" min="${lo}" max="${hi}" step="10" value="${initial}">
        <div class="mono offer-readout" id="offer-fee-live">FEE ${money(initial)} + SALARY ${money(salary)} = ${money(initial + salary)} — REMAINING ${money(state.budget - initial - salary)}</div>
      </div>
      <div class="muted" style="margin-top:8px">Drag to set your fee. A lowball gets laughed off and may get you blacklisted for the season. Even if the club accepts, the player's agent could haggle over salary.</div>`;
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
        ? `The club accepted your <b>${money(dlg.fee)}</b> transfer fee.`
        : `<b>${esc(dlg.name)}</b> is a free agent — no transfer fee.`;
    const minWage = Math.max(10, Math.round((dlg.salary * 0.55) / 5) * 5);
    const affordable = Math.max(minWage, Math.round(Math.max(0, state.budget - dlg.fee) / 5) * 5);
    const hi = Math.max(minWage, Math.min(dlg.salary, affordable));
    const lo = Math.min(minWage, hi);
    const initial = clampNum(Math.round(dlg.baseSalary / 5) * 5, lo, hi);
    const noteHtml = dlg.note ? `<div class="warn-box"><b>AGENT:</b> ${esc(dlg.note)}</div>` : '';
    body = `<div>${feeLine} Salary was <b>${money(dlg.baseSalary)}</b> but ${esc(dlg.name)}'s agent now wants <b>${money(dlg.salary)}</b>.</div>
      <div style="margin-top:8px">Total outlay <b>${money(dlg.fee + dlg.salary)}</b> from a ${money(state.budget)} team budget → <b>${money(state.budget - dlg.fee - dlg.salary)}</b> remaining.</div>
      ${noteHtml}
      <div class="slider-row">
        <input id="wage-slider" type="range" min="${lo}" max="${hi}" step="5" value="${initial}">
        <div class="mono offer-readout" id="wage-live">OFFER ${money(initial)} SALARY — TOTAL ${money(dlg.fee + initial)} — REMAINING ${money(state.budget - dlg.fee - initial)}</div>
      </div>`;
    buttons =
      '<button data-action="terms-accept">ACCEPT NEW TERMS</button><button data-action="terms-wage">SEND NEW SALARY OFFER</button><button data-action="terms-walk">WALK AWAY</button>';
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
  const mood = fansMoodOf(state.fansMood);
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
    ? `<span class="budget-cell"><b class="mono">${money(state.budget)}</b> <button class="mini budget-toggle" data-action="toggle-budget" title="Mask the starting team budget again">HIDE</button></span>`
    : `<span class="budget-cell"><span class="budget-mask" aria-label="Team budget hidden">£?,???</span> <button class="mini budget-toggle" data-action="toggle-budget" title="Reveal the starting team budget for this roll">SHOW</button></span>`;
  return `<div class="offer">
    <div class="offer-letter">
      <div class="offer-greeting">${esc(brief.greeting)}</div>
      ${brief.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
      <div class="offer-sign">— The President, ${esc(club.name)}</div>
    </div>
    <table class="grid offer-facts">
      ${fact('LEAGUE POSITION', `${ordinal(pos)} of 20`)}
      ${fact('POINTS FROM SAFETY', `${fromSafety > 0 ? '+' : ''}${fromSafety}`)}
      <tr><th>TEAM BUDGET</th><td class="mono">${budgetCell}</td></tr>
      ${fact('FANS MOOD', mood)}
      ${fact('BOARD TRUST', `${state.boardTrust}%`)}
      ${fact('REALISTIC SURVIVAL ODDS', `${brief.oddsPct}%`)}
    </table>
  </div>`;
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
  const arg = colon < 0 ? '' : rawKey.slice(colon + 1);
  const idx = colon < 0 ? -1 : parseInt(arg, 10);
  switch (key) {
    case 'form': {
      const next = value as Formation;
      const club = currentClub(state);
      state.startingXI = remapStartingXI(club, state.startingXI, state.formation, next);
      state.formation = next;
      state.bench = refillBench(club.squad, state.startingXI, state.bench);
      ui.selSlot = null;
      ui.benchSel = null;
      ui.assistLog = [];
      ui.assistShown = [];
      persist();
      render();
      return;
    }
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
    case 'train-set': {
      const parsed = parseInt(value, 10);
      const want = Number.isFinite(parsed) ? parsed : 0;
      setTeamPoints(state, arg as TeamFocus, want);
      persist();
      render();
      return;
    }
    case 'physio-pick':
      ui.physioSel = value;
      render();
      return;
    case 'attr-player':
      ui.attrPlayerId = value === '' ? null : value;
      ui.attrStaged = {};
      render();
      return;
    case 'retrain-pick':
      ui.retrainSel = value;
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
      if (ui.session) {
        // At FT the Overview tab is unlocked and advances the matchday through the normal flow.
        if (arg !== 'overview' || !ui.session.live[ui.session.playerIndex].finished) return;
        ui.tab = 'overview';
        continueAfterMatch();
        return;
      }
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
    case 'postit-dismiss': {
      const id = decodeURIComponent(arg);
      const scope = postItScope();
      // Keep only the current season/matchday scope so dismissed cards stay closed until the next matchday.
      ui.postItDismissed = ui.postItDismissed.filter((k) => k.startsWith(scope));
      const key = `${scope}${id}`;
      if (!ui.postItDismissed.includes(key)) ui.postItDismissed.push(key);
      render();
      return;
    }
    case 'close-free-cap-alert':
      ui.freeCapAlertClosed = `${state.season}|${isWindowOpen(state)}|${freeAgentSigningsUsed(state)}`;
      render();
      return;
    case 'close-squad-full-alert':
      ui.squadFullAlertClosed = `${state.season}|${isWindowOpen(state)}|${currentClub(state).squad.length}`;
      render();
      return;
    case 'crt': {
      ui.crt = !ui.crt;
      saveCrtPref(ui.crt);
      if (state.matchday === 20) {
        const now = Date.now();
        ui.crtToggleAt = ui.crtToggleAt.filter((ts) => now - ts <= 5000);
        ui.crtToggleAt.push(now);
        if (ui.crtToggleAt.length >= 10) {
          ui.crtToggleAt = [];
          ui.dialog = { kind: 'debugseed', seed: String(state.seed) };
        }
      } else {
        ui.crtToggleAt = [];
      }
      render();
      return;
    }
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
    case 'to-sub':
      if (state.startingXI.includes(arg)) swapStarterWithSub(arg);
      else moveReserveToBench(arg);
      return;
    case 'to-res':
      if (state.startingXI.includes(arg)) swapStarterWithReserve(arg);
      else dropSubToReserve(arg);
      return;
    case 'to-xi':
      promoteToXI(arg);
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
      const p = currentClub(state).squad.find((x) => x.id === arg);
      if (!p) return;
      ui.dialog = { kind: 'release', playerId: p.id, name: p.name, value: p.value };
      render();
      return;
    }
    case 'release-confirm': {
      const dlg = ui.dialog;
      if (!dlg || dlg.kind !== 'release') return;
      const arg = dlg.playerId;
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
    case 'fix-xi':
      ui.dialog = null;
      ui.tab = 'squad';
      ui.selSlot = null;
      ui.benchSel = null;
      ui.targetId = null;
      render();
      return;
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
      ui.dialog = okDialog('EXPRESS TREATMENT', 'info', esc(text));
      render();
      return;
    }
    case 'camp': {
      const text = bookCampSession(state, arg);
      persist();
      ui.dialog = okDialog('TRAINING CAMP', 'info', esc(text));
      render();
      return;
    }
    case 'morale-squad': {
      const text = topUpSquadMorale(state);
      persist();
      ui.dialog = okDialog('TRAINING CAMP', 'info', esc(text));
      render();
      return;
    }
    case 'physio-do': {
      if (!ui.physioSel) {
        ui.dialog = okDialog('PLAYER PHYSIO', 'warn', 'Pick a player from the dropdown first.');
        render();
        return;
      }
      const text = physioOne(state, ui.physioSel);
      persist();
      ui.dialog = okDialog('PLAYER PHYSIO', 'info', esc(text));
      render();
      return;
    }
    case 'promote': {
      const text = promoteAcademyProspect(state, arg);
      persist();
      ui.dialog = okDialog('ACADEMY PROMOTION', text.startsWith('ACADEMY PROMOTION:') ? 'info' : 'warn', esc(text));
      render();
      return;
    }
    case 'attr-add':
    case 'attr-add2': {
      if (!ui.attrPlayerId) return;
      const club = currentClub(state);
      const p = club.squad.find((x) => x.id === ui.attrPlayerId);
      if (!p) return;
      const key = arg as AttrKey;
      if (!trainingKeysFor(p.pos === 'GK').includes(key)) return;
      const cur = Math.max(0, ui.attrStaged[key] ?? 0);
      const room = 99 - p.attrs[key];
      const add = head === 'attr-add2' ? 2 : 1;
      ui.attrStaged[key] = Math.min(room, cur + add);
      render();
      return;
    }
    case 'attr-sub': {
      const key = arg as AttrKey;
      const cur = Math.max(0, ui.attrStaged[key] ?? 0);
      if (cur <= 1) delete ui.attrStaged[key];
      else ui.attrStaged[key] = cur - 1;
      render();
      return;
    }
    case 'attr-reset':
      ui.attrStaged = {};
      render();
      return;
    case 'attr-apply': {
      if (!ui.attrPlayerId) return;
      const text = applyAttributeTraining(state, ui.attrPlayerId, ui.attrStaged);
      persist();
      ui.attrStaged = {};
      ui.dialog = okDialog('ATTRIBUTE TRAINING', text.startsWith('ATTRIBUTE TRAINING:') ? 'info' : 'warn', esc(text));
      render();
      return;
    }
    case 'retrain-do': {
      if (!ui.retrainSel) return;
      const text = startRetraining(state, ui.retrainSel, arg as Pos);
      // A started retraining removes the player from the dropdown: reset to the placeholder option.
      if (text.startsWith('RETRAINING:')) ui.retrainSel = '';
      persist();
      ui.dialog = okDialog('POSITION RETRAINING', text.startsWith('RETRAINING:') ? 'info' : 'warn', esc(text));
      render();
      return;
    }
    case 'sort': {
      const key: TargetSort = arg === 'ovr' ? 'ovr' : arg === 'salary' ? 'salary' : arg === 'age' ? 'age' : 'value';
      if (ui.filter.sort === key) ui.filter.dir = ui.filter.dir === 'asc' ? 'desc' : 'asc';
      else {
        ui.filter.sort = key;
        ui.filter.dir = 'desc';
      }
      render();
      return;
    }
    case 'accept-contract':
      ui.offerAccepted = true;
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
    case 'newrun-start':
      startNewRun(defaultSeed());
      return;
    case 'debugseed-start': {
      const el = document.getElementById('seed-input') as HTMLInputElement | null;
      const raw = el ? el.value.trim() : '';
      const seed = Number(raw);
      if (raw === '' || !Number.isFinite(seed) || Math.trunc(seed) !== seed) {
        ui.dialog = okDialog('DEBUG — NEW RUN (SEED)', 'warn', 'Enter a whole numeric seed.');
        render();
        return;
      }
      startNewRun(seed);
      return;
    }
    case 'debugseed-cancel':
      ui.dialog = null;
      render();
      return;
    case 'dialog-close':
      ui.dialog = null;
      nextDialog();
      render();
      return;
    case 'medical-close':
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
    case 'deadline-transfers':
      ui.dialog = null;
      ui.deadlineSeen = true;
      ui.tab = 'transfers';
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
    case 'tp-add':
    case 'tp-add5': {
      const maxTp = Math.floor(state.budget / EXTRA_TRAINING_POINT_COST);
      const cur = Math.min(Math.max(0, Math.trunc(ui.tpStaged)), maxTp);
      const add = head === 'tp-add5' ? 5 : 1;
      ui.tpStaged = Math.min(maxTp, cur + add);
      render();
      return;
    }
    case 'tp-sub': {
      const maxTp = Math.floor(state.budget / EXTRA_TRAINING_POINT_COST);
      const cur = Math.min(Math.max(0, Math.trunc(ui.tpStaged)), maxTp);
      ui.tpStaged = Math.max(0, cur - 1);
      render();
      return;
    }
    case 'tp-cancel':
      ui.tpStaged = 0;
      render();
      return;
    case 'tp-confirm': {
      const maxTp = Math.floor(state.budget / EXTRA_TRAINING_POINT_COST);
      const count = Math.min(Math.max(0, Math.trunc(ui.tpStaged)), maxTp);
      if (count <= 0) {
        ui.tpStaged = 0;
        render();
        return;
      }
      const text = buyExtraTrainingPoint(state, count);
      if (text.startsWith('TRAINING CAMP:')) {
        persist();
        ui.tpStaged = 0;
        render();
        return;
      }
      // Budget changed under the staged batch: refuse the debit and surface why.
      ui.dialog = okDialog('TEAM TRAINING POINTS', 'warn', esc(text));
      render();
      return;
    }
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
      ui.filter = { pos: 'ALL', mode: 'ALL', maxFee: null, hideOverBudget: false, sort: 'ovr', dir: 'desc', tacticOnly: false, listedOnly: false };
      render();
      return;
    case 'makeoffer': {
      const info = targetInfo(state, arg);
      if (!info || info.free) return;
      if (ffpEmbargoActive(state)) {
        ui.dialog = okDialog('FFP TRANSFER EMBARGO', 'warn', esc(ffpEmbargoText()));
        render();
        return;
      }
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
        ui.dialog = okDialog('INVALID SALARY', 'warn', 'Set a positive salary offer with the slider.');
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
      if (ffpEmbargoActive(state)) {
        ui.dialog = okDialog('FFP TRANSFER EMBARGO', 'warn', esc(ffpEmbargoText()));
        render();
        return;
      }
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
      // The choice modal is still open here: clear it so the follow-up reply/medical dialog always shows.
      ui.dialog = null;
      if (outcome?.injury) {
        // Confirmed training-ground layoff: merge into the same MEDICAL REPORT queue as match injuries.
        queueMedicalReport([outcome.injury]);
        openMedicalReport(outcome.text);
      }
      if (!ui.dialog) {
        ui.dialog = okDialog('RESULT', 'info', esc(outcome ? outcome.text : 'The moment passes.'));
      }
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
    sort: 'ovr',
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

/** Keeps the stored 9-man bench legal after any team-sheet edit (squad members only, never a starter). */
function syncBench(): void {
  const club = currentClub(state);
  state.bench = refillBench(club.squad, state.startingXI, state.bench);
}

/** Where a player currently sits in the 11/9/reserves split. */
function squadSideOf(id: string): 'xi' | 'bench' | 'reserve' {
  if (state.startingXI.includes(id)) return 'xi';
  if (state.bench.includes(id)) return 'bench';
  return 'reserve';
}

/** Logs a one-click team-sheet move, repairs the bench invariant and repaints. */
function commitTeamSheet(text: string): void {
  state.log.unshift({ date: formatDate(state.date), text });
  ui.selSlot = null;
  ui.benchSel = null;
  syncBench();
  persist();
  render();
}

/** STARTING XI -> SUBSTITUTES: swaps the starter with the best available sub for his slot. */
function swapStarterWithSub(id: string): void {
  const club = currentClub(state);
  const slots = FORMATION_LAYOUT[state.formation];
  if (state.startingXI.length !== slots.length) return;
  syncBench();
  const slot = state.startingXI.indexOf(id);
  const out = club.squad.find((p) => p.id === id);
  if (slot < 0 || !out) return;
  const slotPos = slots[slot].pos;
  const gkSlot = slotPos === 'GK';
  // Prefer an available sub, but fall back to any bench player so injured/suspended/sent-off legs
  // (including a back-up keeper) can still be moved and the bench seat never gets stranded.
  const pool = state.bench
    .map((bid) => club.squad.find((p) => p.id === bid) ?? null)
    .filter((p): p is Player => p !== null)
    .filter((p) => (gkSlot ? p.pos === 'GK' : p.pos !== 'GK'))
    .sort((a, b) => slotOvr(b, slotPos) - slotOvr(a, slotPos));
  const fitPool = pool.filter((p) => p.injuredWeeks === 0 && p.suspendedMatches === 0 && !p.suspendedUntilSeasonEnd);
  const incoming = fitPool[0] ?? pool[0] ?? null;
  if (!incoming) return;
  state.startingXI[slot] = incoming.id;
  state.bench = state.bench.map((bid) => (bid === incoming.id ? id : bid));
  commitTeamSheet(
    `TEAM SHEET: ${incoming.name} (${incoming.pos}) swaps in for ${out.name} (${slotPos}); ${out.name} drops to the substitutes’ bench.`,
  );
}

/** STARTING XI -> RESERVES: swaps the starter with the best available reserve for his slot. */
function swapStarterWithReserve(id: string): void {
  const club = currentClub(state);
  const slots = FORMATION_LAYOUT[state.formation];
  if (state.startingXI.length !== slots.length) return;
  syncBench();
  const slot = state.startingXI.indexOf(id);
  const out = club.squad.find((p) => p.id === id);
  if (slot < 0 || !out) return;
  const slotPos = slots[slot].pos;
  const gkSlot = slotPos === 'GK';
  const xiIds = new Set(state.startingXI.filter((x): x is string => typeof x === 'string' && x.length > 0));
  const benchSet = new Set(state.bench);
  // Prefer an available reserve, but fall back to any reserve so nobody is stranded by status.
  const pool = club.squad
    .filter((p) => !xiIds.has(p.id) && !benchSet.has(p.id))
    .filter((p) => (gkSlot ? p.pos === 'GK' : p.pos !== 'GK'))
    .sort((a, b) => slotOvr(b, slotPos) - slotOvr(a, slotPos));
  const fitPool = pool.filter((p) => p.injuredWeeks === 0 && p.suspendedMatches === 0 && !p.suspendedUntilSeasonEnd);
  const incoming = fitPool[0] ?? pool[0] ?? null;
  if (!incoming) return;
  state.startingXI[slot] = incoming.id;
  commitTeamSheet(
    `TEAM SHEET: reserve ${incoming.name} (${incoming.pos}) swaps in for ${out.name} (${slotPos}); ${out.name} drops to the reserves.`,
  );
}

/** RESERVES -> SUBSTITUTES: adds to the bench, or swaps with the weakest sub when the bench is full. */
function moveReserveToBench(id: string): void {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === id);
  if (!p) return;
  syncBench();
  if (squadSideOf(id) !== 'reserve') return;
  if (state.bench.length < BENCH_SIZE) {
    state.bench.push(id);
    commitTeamSheet(`TEAM SHEET: ${p.name} (${p.pos}) moves from the reserves onto the substitutes’ bench.`);
    return;
  }
  const weakest =
    state.bench
      .map((bid) => club.squad.find((x) => x.id === bid) ?? null)
      .filter((x): x is Player => x !== null)
      .sort((a, b) => a.ovr - b.ovr)[0] ?? null;
  if (!weakest) return;
  state.bench = state.bench.map((bid) => (bid === weakest.id ? id : bid));
  commitTeamSheet(
    `TEAM SHEET: ${p.name} (${p.pos}) takes the last bench place from ${weakest.name}, who drops to the reserves.`,
  );
}

/** SUBSTITUTES -> RESERVES: drops the sub off the bench so he gets no match minutes. */
function dropSubToReserve(id: string): void {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === id);
  if (!p) return;
  syncBench();
  if (!state.bench.includes(id)) return;
  state.bench = state.bench.filter((bid) => bid !== id);
  commitTeamSheet(`TEAM SHEET: ${p.name} (${p.pos}) drops to the reserves — guaranteed 0 match minutes.`);
}

/** BENCH <-> RESERVES: swaps the bench player and the reserve directly, keeping the bench seat filled. */
function swapBenchWithReserve(benchId: string, reserveId: string): void {
  const club = currentClub(state);
  const benchPlayer = club.squad.find((x) => x.id === benchId);
  const reserve = club.squad.find((x) => x.id === reserveId);
  if (!benchPlayer || !reserve) return;
  syncBench();
  if (!state.bench.includes(benchId) || squadSideOf(reserveId) !== 'reserve') return;
  state.bench = replaceBenchSeat(state.bench, benchId, reserveId);
  commitTeamSheet(
    `TEAM SHEET: ${reserve.name} (${reserve.pos}) swaps places with ${benchPlayer.name} (${benchPlayer.pos}) — ${reserve.name} joins the substitutes’ bench and ${benchPlayer.name} drops to the reserves.`,
  );
}

/** SUBSTITUTES / RESERVES -> STARTING XI: one-click swap into his best starting slot. */
function promoteToXI(id: string): void {
  const club = currentClub(state);
  const p = club.squad.find((x) => x.id === id);
  if (!p) return;
  const slots = FORMATION_LAYOUT[state.formation];
  if (state.startingXI.length !== slots.length) {
    state.startingXI = Array(slots.length).fill(null);
  }
  if (state.startingXI.includes(id)) return;
  syncBench();
  const slot = suggestSlotFor(p);
  if (slot === null) return;
  const outId = state.startingXI[slot] ?? null;
  const out = outId ? club.squad.find((x) => x.id === outId) ?? null : null;
  const benchIdx = state.bench.indexOf(id);
  const slotPos = slots[slot].pos;
  state.startingXI[slot] = id;
  if (benchIdx >= 0 && outId) {
    // Bench swap: the displaced starter takes the promoted substitute's bench seat.
    state.bench[benchIdx] = outId;
    commitTeamSheet(
      `TEAM SHEET: ${p.name} (${p.pos}) swaps into the XI for ${out ? out.name : 'the starter'} (${slotPos}); ${
        out ? out.name : 'the starter'
      } drops to the substitutes’ bench.`,
    );
    return;
  }
  commitTeamSheet(
    `TEAM SHEET: ${p.name} (${p.pos}) comes into the XI for the ${slotPos} slot${out ? `; ${out.name} drops to the reserves` : ''}.`,
  );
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
  const displaced = state.startingXI[slot] ?? null;
  if (other >= 0) {
    state.startingXI[slot] = playerId;
    state.startingXI[other] = displaced;
  } else {
    state.startingXI[slot] = playerId;
    // Bench player into the XI (e.g. replacing an injured starter): the displaced starter takes
    // his bench seat before sanitiseBench() runs, so the 9-man bench never loses a slot and
    // nobody is silently dumped into the reserves.
    if (displaced !== null && state.bench.includes(playerId)) {
      state.bench = replaceBenchSeat(state.bench, playerId, displaced);
    }
  }
  const p = club.squad.find((x) => x.id === playerId);
  if (p) state.log.unshift({ date: formatDate(state.date), text: `TEAM SHEET: ${p.name} (${p.pos}) comes into the XI for the ${FORMATION_LAYOUT[state.formation][slot].pos} slot.` });
  ui.selSlot = null;
  ui.benchSel = null;
  syncBench();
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
  if (!p) return;
  if (ui.benchSel !== null) {
    // Staged player: clicking the opposite list swaps bench and reserve directly; clicking the
    // same list re-stages with that player's best pitch slot.
    const stagedSide = squadSideOf(ui.benchSel);
    const clickedSide = squadSideOf(playerId);
    if (
      (stagedSide === 'bench' && clickedSide === 'reserve') ||
      (stagedSide === 'reserve' && clickedSide === 'bench')
    ) {
      const benchId = stagedSide === 'bench' ? ui.benchSel : playerId;
      const reserveId = stagedSide === 'bench' ? playerId : ui.benchSel;
      swapBenchWithReserve(benchId, reserveId);
      return;
    }
    // No pitch slot fits (e.g. a role the formation does not use): still stage the player so
    // bench <-> reserves swaps remain possible instead of stranding him.
    ui.benchSel = playerId;
    ui.selSlot = suggestSlotFor(p);
    render();
    return;
  }
  if (ui.selSlot !== null) {
    pickPlayer(playerId, ui.selSlot);
    return;
  }
  ui.benchSel = playerId;
  ui.selSlot = suggestSlotFor(p);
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

/** Applies one advisory tip to the team sheet — the manager's explicit choice, never automatic. */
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
  syncBench();
  persist();
  render();
}

/** Dismisses one advisory tip, keeping it visible with a REJECTED badge. */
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

/** ACCEPT ALL / REJECT ALL: resolves every pending advisory tip in one click. */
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
    syncBench();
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
  syncBench();
  persist();
  render();
}

/** Stops the next match while any picked starter is injured, suspended or banned. */
function xiBlocked(club: Team): boolean {
  if (matchdayProblems(club, state.startingXI, state.formation, state.bench).length === 0) return false;
  ui.dialog = xiProblemDialog(club);
  render();
  return true;
}

function startFullSim(): void {
  if (state.verdict) return;
  if (xiBlocked(currentClub(state))) return;
  const session = beginMatchday(state, true);
  tickSession(session, 200);
  const injuries = finishMatchday(state, session);
  ui.selSlot = null;
  ui.benchSel = null;
  ui.assistLog = [];
  ui.assistShown = [];
  persist();
  // No FULL TIME popup: the fixture strip shows the result, and only a MEDICAL REPORT interrupts.
  queueMedicalReport(injuries);
  openMedicalReport();
  if (!ui.dialog) nextDialog();
  render();
}

/** Fast-forwards every remaining fixture of the season once relegation is mathematically impossible. */
function simulateSeasonEnd(): void {
  if (state.verdict) return;
  const club = currentClub(state);
  if (xiBlocked(club)) return;
  simulateToSeasonEnd(state);
  ui.selSlot = null;
  ui.benchSel = null;
  ui.assistLog = [];
  ui.assistShown = [];
  persist();
  // A new injury, suspension or ban stops the run early: the XI needs manual repair.
  if (!state.verdict && matchdayProblems(club, state.startingXI, state.formation, state.bench).length > 0) {
    ui.dialog = xiProblemDialog(club);
  } else {
    nextDialog();
  }
  render();
}

function startWatch(): void {
  if (state.verdict) return;
  if (xiBlocked(currentClub(state))) return;
  ui.session = beginMatchday(state, false);
  ui.selSlot = null;
  ui.flash = '';
  ui.booth = null;
  ui.boothAt = 0;
  ui.boothBucket = 0;
  ui.tickerLast = ui.session.live.map((m) => `${m.home.score}-${m.away.score}`);
  ui.tickerFlashAt = {};
  ui.relegRanks = relegationRanks(state, ui.session);
  ui.relegMoves = {};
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

const BOOTH_HOLD_MS_1X = 2200;
const MAJOR_EVENT_KINDS = new Set(['goal', 'red', 'injury', 'pen', 'whistle']);

function continueAfterMatch(): void {
  if (!ui.session) return;
  clearTick();
  const injuries = finishMatchday(state, ui.session);
  ui.session = null;
  ui.booth = null;
  ui.flash = '';
  ui.relegRanks = {};
  ui.relegMoves = {};
  ui.selSlot = null;
  ui.benchSel = null;
  ui.assistLog = [];
  ui.assistShown = [];
  persist();
  queueMedicalReport(injuries);
  openMedicalReport();
  if (!ui.dialog) nextDialog();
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
  if (!ui.session) return;
  const live = ui.session.live[ui.session.playerIndex];
  if (live.finished) return;
  ui.timer = window.setTimeout(() => {
    ui.timer = null;
    if (!ui.session) return;
    const before = playerLive().events.length;
    tickSession(ui.session, 1);
    const now = playerLive();
    const fresh = now.events.slice(before);
    const scored = fresh.some((e) => e.kind === 'goal');
    if (scored) beep(880, 0.18);
    // Rival score changes trigger a single Teletext pulse; the final whistle clears all flashes.
    ui.session.live.forEach((m, i) => {
      const sig = `${m.home.score}-${m.away.score}`;
      if (ui.tickerLast[i] !== undefined && ui.tickerLast[i] !== sig) ui.tickerFlashAt[i] = Date.now();
      ui.tickerLast[i] = sig;
    });
    if (now.finished) {
      ui.tickerFlashAt = {};
      ui.relegMoves = {};
    } else {
      // Track 14-20 table climbs/drops between ticks for the Teletext movement cues.
      const ranks = relegationRanks(state, ui.session);
      const moves: Record<string, 'up' | 'down'> = {};
      for (const [id, place] of Object.entries(ranks)) {
        const prev = ui.relegRanks[id];
        if (prev === undefined) continue;
        if (place < prev) moves[id] = 'up';
        else if (place > prev) moves[id] = 'down';
      }
      ui.relegRanks = ranks;
      ui.relegMoves = moves;
    }
    const sides = sidesOf(now);
    const major = fresh.some((e) => MAJOR_EVENT_KINDS.has(e.kind));
    const held = Date.now() - ui.boothAt >= BOOTH_HOLD_MS_1X;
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
  }, 280);
}








