import type { LiveMatch, LiveSide, MatchEvent, MatchdaySession, SaveState } from '../engine/types';
import { teamById } from '../engine/league';
import { MENTALITIES } from '../engine/matchSim';
import {
  MANAGER_CAPTIONS,
  SUPPORTER_CAPTIONS,
  boothLines,
  camTier,
  colorHeadSvg,
  managerCamSvg,
  narratorHeadSvg,
  supporterTier,
  supportersCamSvg,
  type BoothLine,
} from './cams';

export interface MatchUiState {
  paused: boolean;
  speed: 1 | 3;
  flash: string;
  /** Held booth line so speech bubbles stay readable between updates. */
  booth?: BoothLine;
}

function eventHtml(e: MatchEvent): string {
  return `<div class="cmt cmt-${e.kind}"><span class="cmt-min">${e.minute}'</span> ${e.text}</div>`;
}

function liveControlsHtml(side: LiveSide, ui: MatchUiState): string {
  const speedBtns =
    `<button data-action="m-pause">${ui.paused ? 'RESUME' : 'PAUSE'}</button>` +
    `<button class="${!ui.paused && ui.speed === 1 ? 'active' : ''}" data-action="m-speed:1">1x</button>` +
    `<button class="${!ui.paused && ui.speed === 3 ? 'active' : ''}" data-action="m-speed:3">3x</button>` +
    `<button data-action="m-skip">INSTANT</button>`;
  const mentalBtns = MENTALITIES.map(
    (m) => `<button class="${side.mentality === m ? 'active' : ''}" data-action="m-mental:${m}">${m}</button>`,
  ).join('');
  return `<div class="ctrl-row"><span class="ctrl-label">CLOCK</span>${speedBtns}
      <span class="ctrl-spacer"></span>
      <span class="ctrl-label">MENTALITY</span>${mentalBtns}
    </div>
    <div class="muted">No manual substitutions in this build — tired legs and injuries are covered from the bench automatically.</div>
    ${ui.flash ? `<div class="match-flash">${ui.flash}</div>` : ''}`;
}

function fullTimeHtml(live: LiveMatch, playerSide: LiveSide, oppSide: LiveSide): string {
  const diff = playerSide.score - oppSide.score;
  const label = diff > 0 ? 'WIN' : diff === 0 ? 'DRAW' : 'DEFEAT';
  const cls = diff > 0 ? 'res-win' : diff === 0 ? 'res-draw' : 'res-loss';
  return `<div class="fulltime ${cls}">
    <div class="fulltime-title">FULL TIME — ${label}</div>
    <div class="fulltime-score mono">${live.home.short} ${live.home.score} - ${live.away.score} ${live.away.short}</div>
    <button class="big-btn" data-action="m-continue">CONTINUE</button>
  </div>`;
}

/** TV commentary booth: two talking heads with live speech bubbles. */
function boothHtml(live: LiveMatch, lines: BoothLine): string {
  return `<div class="booth">
    <div class="booth-bar"><span class="booth-live">LIVE</span> COMMENTARY BOOTH — ${live.venue.toUpperCase()}</div>
    <div class="booth-grid">
      <div class="talking">
        <div class="bubble"><span class="bubble-tag">NARRATOR</span>${lines.narrator}</div>
        <div class="head-frame">${narratorHeadSvg()}</div>
        <div class="talking-name">PLAY-BY-PLAY</div>
      </div>
      <div class="talking">
        <div class="bubble bubble-color"><span class="bubble-tag">COLOR</span>${lines.color}</div>
        <div class="head-frame">${colorHeadSvg()}</div>
        <div class="talking-name">SUM-UP MAN</div>
      </div>
    </div>
  </div>`;
}

export function renderMatchView(state: SaveState, session: MatchdaySession, ui: MatchUiState): string {
  const live = session.live[session.playerIndex];
  const home = teamById(state.league, live.home.teamId);
  const away = teamById(state.league, live.away.teamId);
  const playerSide = live.home.isPlayer ? live.home : live.away;
  const oppSide = live.home.isPlayer ? live.away : live.home;
  const diff = playerSide.score - oppSide.score;
  const managerTier = camTier(diff, live.home.isPlayer, live.preMood);
  const fanTier = supporterTier(diff, live.preMood);
  const booth = ui.booth ?? boothLines(live, playerSide, oppSide);
  const minute = live.finished ? 90 : live.minute;

  const commentary =
    live.events.slice(-50).map(eventHtml).join('') ||
    '<div class="cmt cmt-info">The teams are in the tunnel. Kick-off is moments away.</div>';

  const ticker = session.live
    .filter((_, i) => i !== session.playerIndex)
    .map(
      (m) =>
        `<div class="tick-row"><span class="tick-team">${m.home.short}</span><span class="tick-score">${m.home.score}-${m.away.score}</span><span class="tick-team">${m.away.short}</span><span class="tick-min">${m.finished ? 'FT' : `${m.minute}'`}</span></div>`,
    )
    .join('');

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
      <div class="match-clock mono">${String(minute).padStart(2, '0')}'</div>
    </div>
    <div class="match-grid">
      <div class="cam-col">
        <div class="cam-label">SUPPORTERS CAM</div>
        <div class="cam-frame">${supportersCamSvg(fanTier)}</div>
        <div class="cam-caption mono">"${SUPPORTER_CAPTIONS[fanTier - 1]}"</div>
      </div>
      <div class="center-col">
        ${boothHtml(live, booth)}
        <div class="match-mid">
          <div class="commentary" id="commentary">${commentary}</div>
          <div class="ticker"><div class="ticker-title">AROUND THE GROUNDS</div>${ticker}</div>
        </div>
        ${live.finished ? fullTimeHtml(live, playerSide, oppSide) : liveControlsHtml(playerSide, ui)}
      </div>
      <div class="cam-col">
        <div class="cam-label">MANAGER CAM</div>
        <div class="cam-frame">${managerCamSvg(managerTier)}</div>
        <div class="cam-caption mono">"${MANAGER_CAPTIONS[managerTier - 1]}"</div>
      </div>
    </div>
  </div>`;
}
