import type { LiveMatch, MatchEvent, MatchdaySession, SaveState, TeamStats } from '../engine/types';
import { mathematicallySafe } from '../engine/game';
import { applyResult, sortTable, teamById } from '../engine/league';
import {
  MANAGER_CAPTIONS,
  MASCOT_CAPTIONS,
  SUPPORTER_CAPTIONS,
  analystHeadSvg,
  avatarBackdropSvg,
  boothLines,
  colorHeadSvg,
  managerCamState,
  managerCamSvg,
  mascotCamSvg,
  mascotPose,
  narratorHeadSvg,
  pickCamLine,
  pickManagerPose,
  pickMascotPose,
  supporterTier,
  supportersCamSvg,
  type BoothLine,
  type ManagerCamState,
  type ManagerPose,
  type MascotPose,
} from './cams';

export interface MatchUiState {
  flash: string;
  /** Held booth line so speech bubbles stay readable between updates. */
  booth?: BoothLine;
  /** session.live index -> ms elapsed since its rival score changed (single-pulse Teletext flash). */
  tickerFlash?: Record<number, number>;
  /** Club id -> live rank movement in the 14-20 table since the previous tick. */
  relegMoves?: Record<string, 'up' | 'down'>;
  /** Manager Cam caption held for the current moment (deterministic, anti-repeat). */
  managerCaption?: string;
  /** Dino Mascot Cam caption held for the current moment (deterministic, anti-repeat). */
  mascotCaption?: string;
  /** Manager pose (expression + accessory) held for the current moment. */
  managerPose?: ManagerPose;
  /** Dino Mascot pose held for the current moment. */
  mascotPose?: MascotPose;
}

/** Cooldown before a cam may swap again inside the same moment (match minutes / wall clock). */
export const CAM_HOLD_MINUTES = 12;
export const CAM_HOLD_MS = 3500;

/**
 * Held cam scene. The moment is the stable "scene" (winning by one, drawing, stoppage time, FT…);
 * the caption and Dino pose stay put across normal ticks and only re-roll when the moment changes,
 * a major event fires, or the cooldown expires.
 */
export interface CamHold {
  moment: ManagerCamState | null;
  managerLine: string | null;
  managerPose: ManagerPose | null;
  mascotPose: MascotPose | null;
  mascotLine: string | null;
  /** Match minute and wall-clock time of the last swap. */
  minute: number;
  at: number;
}

export function freshCamHold(): CamHold {
  return { moment: null, managerLine: null, managerPose: null, mascotPose: null, mascotLine: null, minute: -1, at: 0 };
}

export interface MatchCamCaptions {
  managerState: ManagerCamState;
  manager: string;
  managerPose: ManagerPose;
  mascotPose: MascotPose;
  mascot: string;
  hold: CamHold;
}

/**
 * Moment-locked Manager Cam / Mascot Cam pick. The line is drawn from the active moment pool when
 * the scene is entered (keyed on seed/matchday/minute/scoreline, dodging the previous line) and is
 * then held: non-moment swaps only happen after CAM_HOLD_MINUTES match minutes (or CAM_HOLD_MS
 * real time) or on a major event (goal / red / pen / whistle).
 */
export function camCaptionsFor(
  state: SaveState,
  session: MatchdaySession,
  hold: CamHold,
  opts: { majorEvent?: boolean; now?: number } = {},
): MatchCamCaptions {
  const live = session.live[session.playerIndex];
  const playerSide = live.home.isPlayer ? live.home : live.away;
  const oppSide = live.home.isPlayer ? live.away : live.home;
  const diff = playerSide.score - oppSide.score;
  const safe = mathematicallySafe(state);
  const minute = live.finished ? 90 : live.minute;
  const halfTime = !live.finished && live.minute === 45;
  const ctx = { finished: live.finished, safe, minute, halfTime };
  const moment = managerCamState(diff, ctx);
  const now = opts.now ?? Date.now();
  const hasScene =
    hold.moment === moment &&
    hold.managerLine !== null &&
    hold.managerPose !== null &&
    hold.mascotPose !== null &&
    hold.mascotLine !== null;
  const cooled = minute - hold.minute >= CAM_HOLD_MINUTES || now - hold.at >= CAM_HOLD_MS;
  const swap = !hasScene || opts.majorEvent === true || cooled;
  if (swap) {
    const key = `${state.seed}|${state.matchday}|${minute}|${live.home.score}-${live.away.score}|${moment}`;
    const manager = pickCamLine(MANAGER_CAPTIONS[moment], `${key}|MGR`, hold.managerLine);
    const gaffer = pickManagerPose(moment, `${key}|MGRPOSE`, hold.managerPose);
    const pose = pickMascotPose(moment, `${key}|DINO`, hold.mascotPose);
    const mascot = pickCamLine(MASCOT_CAPTIONS[pose], `${key}|CAP|${pose}`, hold.mascotLine);
    return {
      managerState: moment,
      manager,
      managerPose: gaffer,
      mascotPose: pose,
      mascot,
      hold: {
        moment,
        managerLine: manager,
        managerPose: gaffer,
        mascotPose: pose,
        mascotLine: mascot,
        minute,
        at: now,
      },
    };
  }
  return {
    managerState: moment,
    manager: hold.managerLine as string,
    managerPose: hold.managerPose as ManagerPose,
    mascotPose: hold.mascotPose as MascotPose,
    mascot: hold.mascotLine as string,
    hold,
  };
}

function eventHtml(e: MatchEvent): string {
  return `<div class="cmt cmt-${e.kind}"><span class="cmt-min">${e.minute}'</span> ${e.text}</div>`;
}

/** Teletext/Vidiprinter row: LIVE / HT / FT cue, then the scoreline. */
function tickerRow(m: LiveMatch, flashElapsed?: number): string {
  const status = m.finished ? 'FT' : m.minute === 45 ? 'HT' : 'LIVE';
  const statusCls = status === 'FT' ? 'tick-ft' : status === 'HT' ? 'tick-ht' : 'tick-live';
  const minute = Math.max(0, Math.min(90, m.minute));
  // Negative animation-delay keeps the one-shot blink continuous across per-tick re-renders.
  const flashCls = flashElapsed === undefined ? '' : ' tick-flash';
  const flashStyle =
    flashElapsed === undefined ? '' : ` style="animation-delay:-${Math.max(0, Math.round(flashElapsed))}ms"`;
  return `<div class="tick-row${flashCls}"${flashStyle}>
      <span class="tick-status ${statusCls}">${status}</span>
      <span class="tick-team">${m.home.short}</span>
      <span class="tick-score">${m.home.score}-${m.away.score}</span>
      <span class="tick-team">${m.away.short}</span>
      <span class="tick-min">${minute}'</span>
    </div>`;
}

/** Live 14th-20th standings: saved table overlaid with the in-progress matchday scores. */
function liveRelegationRows(state: SaveState, session: MatchdaySession): TeamStats[] {
  const table = state.league.table.map((r) => ({ ...r }));
  for (let i = 0; i < session.live.length; i++) {
    const m = session.live[i];
    const f = session.fixtures[i];
    if (!f || f.played) continue;
    applyResult(table, f.homeId, f.awayId, m.home.score, m.away.score);
  }
  return sortTable(table).slice(13, 20);
}

/** Current 14th-20th live ranks keyed by club id (used to detect climbs/drops between ticks). */
export function relegationRanks(state: SaveState, session: MatchdaySession): Record<string, number> {
  const ranks: Record<string, number> = {};
  liveRelegationRows(state, session).forEach((r, i) => {
    ranks[r.teamId] = i + 14;
  });
  return ranks;
}

/** Compact 14th-20th Teletext table: Club, PTS, GD only, with climb/drop cues. */
function relegationTableHtml(state: SaveState, rows: TeamStats[], moves: Record<string, 'up' | 'down'>): string {
  const head = `<div class="releg-row releg-head">
        <span class="releg-pos">#</span>
        <span class="releg-club">CLUB</span>
        <span class="releg-pts num">PTS</span>
        <span class="releg-gd num">GD</span>
      </div>`;
  const body = rows
    .map((r, i) => {
      const place = i + 14;
      const t = teamById(state.league, r.teamId);
      const cls: string[] = ['releg-row'];
      if (place >= 18) cls.push('releg-zone');
      if (moves[r.teamId] === 'up') cls.push('releg-up');
      if (moves[r.teamId] === 'down') cls.push('releg-down');
      if (r.teamId === state.clubId) cls.push('releg-me');
      return `<div class="${cls.join(' ')}">
        <span class="releg-pos">${place}</span>
        <span class="releg-club">${t.name}</span>
        <span class="releg-pts num">${r.pts}</span>
        <span class="releg-gd num">${r.gf - r.ga}</span>
      </div>`;
    })
    .join('');
  return `<div class="releg-panel teletext-panel">
      <div class="releg-bar"><span class="releg-title">RELEGATION WATCH</span><span class="releg-tag">14–20</span></div>
      <div class="releg-sub">AS IT STANDS — LIVE</div>
      <div class="teletext-body releg-body">
        ${head}
        ${body}
      </div>
    </div>`;
}

/** Single booth container: narrow 4-row speaker stack on the left, minute-by-minute feed on the right. */
function boothHtml(live: LiveMatch, lines: BoothLine, commentary: string): string {
  return `<div class="booth-split">
    <div class="booth-bar"><span class="booth-live">${live.finished ? 'FT' : 'LIVE'}</span> COMMENTARY BOOTH — ${live.venue.toUpperCase()}</div>
    <div class="cabin">
      <div class="cabin-stack">
        <div class="bubble"><span class="bubble-tag">NARRATOR</span>${lines.narrator}</div>
        <div class="avatar-row">${avatarBackdropSvg('narrator-backdrop')}<div class="head-frame">${narratorHeadSvg()}</div></div>
        <div class="bubble bubble-color"><span class="bubble-tag">COMMENTATOR</span>${lines.color}</div>
        <div class="avatar-row">${avatarBackdropSvg('color-backdrop')}<div class="head-frame">${colorHeadSvg()}</div></div>
        <div class="bubble bubble-analyst"><span class="bubble-tag">CO-ANALYST</span>${lines.analyst}</div>
        <div class="avatar-row">${avatarBackdropSvg('analyst-backdrop')}<div class="head-frame">${analystHeadSvg()}</div></div>
      </div>
    </div>
    <div class="commentary" id="commentary">${commentary}</div>
  </div>`;
}

export function renderMatchView(state: SaveState, session: MatchdaySession, ui: MatchUiState): string {
  const live = session.live[session.playerIndex];
  const home = teamById(state.league, live.home.teamId);
  const away = teamById(state.league, live.away.teamId);
  const playerSide = live.home.isPlayer ? live.home : live.away;
  const oppSide = live.home.isPlayer ? live.away : live.home;
  const diff = playerSide.score - oppSide.score;
  const safe = mathematicallySafe(state);
  const minute = live.finished ? 90 : live.minute;
  const camCtx = { finished: live.finished, safe, minute, halfTime: !live.finished && live.minute === 45 };
  const fanTier = supporterTier(diff, live.preMood, safe);
  const managerState = managerCamState(diff, camCtx);
  const managerPose =
    ui.managerPose ?? pickManagerPose(managerState, `${state.seed}|${state.matchday}|${minute}|MGRPOSE|${managerState}`);
  const dinoPose = ui.mascotPose ?? mascotPose(diff, camCtx);
  const managerCaption =
    ui.managerCaption ??
    pickCamLine(MANAGER_CAPTIONS[managerState], `${state.seed}|${state.matchday}|${minute}|MGR|${managerState}`);
  const mascotCaption =
    ui.mascotCaption ?? pickCamLine(MASCOT_CAPTIONS[dinoPose], `${state.seed}|${state.matchday}|${minute}|DINO|${dinoPose}`);
  const booth = ui.booth ?? boothLines(live, playerSide, oppSide);

  const commentary =
    live.events.slice(-50).map(eventHtml).join('') ||
    '<div class="cmt cmt-info">The teams are in the tunnel. Kick-off is moments away.</div>';

  // No flash or rank-movement state survives the final whistle: FT rows stay steady.
  const flashMap = live.finished ? {} : (ui.tickerFlash ?? {});
  const moves = live.finished ? {} : (ui.relegMoves ?? {});
  const ticker = session.live
    .map((m, i) => (i === session.playerIndex ? '' : tickerRow(m, flashMap[i])))
    .join('');
  const relegRows = liveRelegationRows(state, session);

  return `<div class="matchview">
    <div class="match-head">
      <div class="match-title">MATCHDAY ${state.matchday} — ${live.venue.toUpperCase()}</div>
      <div class="scoreboard">
        <span class="sb-chip" style="background:${home.shirt};border-color:${home.trim}"></span>
        <span class="sb-name">${home.name.toUpperCase()}</span>
        <span class="sb-score mono">${live.home.score}</span>
        <span class="sb-dash mono">-</span>
        <span class="sb-score mono">${live.away.score}</span>
        <span class="sb-name">${away.name.toUpperCase()}</span>
        <span class="sb-chip" style="background:${away.shirt};border-color:${away.trim}"></span>
      </div>
      <div class="match-clock mono">${live.finished ? 'FT' : `${String(minute).padStart(2, '0')}'`}</div>
    </div>
    <div class="match-grid">
      <div class="cam-col">
        <div class="cam-label">MANAGER CAM</div>
        <div class="cam-frame">${managerCamSvg(managerPose)}</div>
        <div class="cam-caption mono">"${managerCaption}"</div>
      </div>
      <div class="center-col">
        ${boothHtml(live, booth, commentary)}
        <div class="teletext-row">
          <div class="ticker teletext-panel">
            <div class="ticker-head"><span class="ticker-title">AROUND THE GROUNDS</span><span class="ticker-page">P302</span></div>
            <div class="ticker-sub">VIDIPRINTER — GOALS AS THEY GO IN</div>
            <div class="ticker-list teletext-body">${ticker}</div>
          </div>
          ${relegationTableHtml(state, relegRows, moves)}
        </div>
      </div>
      <div class="cam-col">
        <div class="cam-label">SUPPORTERS CAM</div>
        <div class="cam-frame">${supportersCamSvg(fanTier)}</div>
        <div class="cam-caption mono">"${SUPPORTER_CAPTIONS[fanTier - 1]}"</div>
        <div class="cam-label">MASCOT CAM</div>
        <div class="cam-frame">${mascotCamSvg(dinoPose)}</div>
        <div class="cam-caption mono">"${mascotCaption}"</div>
      </div>
    </div>
  </div>`;
}
