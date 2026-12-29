import { RNG } from './rng';
import type { Fixture, League, Player, Team, TeamStats } from './types';

/** Double round-robin (38 matchdays for 20 clubs) via the circle method. */
export function generateFixtures(teams: Team[], rng: RNG): Fixture[] {
  const ids = rng.shuffle(teams.map((t) => t.id));
  const n = ids.length;
  if (n % 2 !== 0) throw new Error('Fixture generator needs an even number of clubs');
  const arr = ids.slice();
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i];
      const b = arr[n - 1 - i];
      const homeFirst = (i === 0 && r % 2 === 0) || (i > 0 && r % 2 === 1);
      pairs.push(homeFirst ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    const fixed = arr[0];
    const rest = arr.slice(1);
    rest.unshift(rest.pop() as string);
    arr.length = 0;
    arr.push(fixed, ...rest);
  }
  const fixtures: Fixture[] = [];
  for (let r = 0; r < rounds.length; r++) {
    for (const [h, a] of rounds[r]) {
      fixtures.push({ matchday: r + 1, homeId: h, awayId: a, played: false, hg: 0, ag: 0 });
    }
  }
  for (let r = 0; r < rounds.length; r++) {
    for (const [h, a] of rounds[r]) {
      fixtures.push({ matchday: r + n, homeId: a, awayId: h, played: false, hg: 0, ag: 0 });
    }
  }
  return fixtures;
}

export function createTable(teams: Team[]): TeamStats[] {
  return teams.map((t) => ({ teamId: t.id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 }));
}

/** Pts -> GD -> GF -> club id (stable tiebreak). Returns a new array. */
export function sortTable(table: TeamStats[]): TeamStats[] {
  return table.slice().sort((a, b) => {
    if (b.pts !== a.pts) return b.pts - a.pts;
    const gda = a.gf - a.ga;
    const gdb = b.gf - b.ga;
    if (gdb !== gda) return gdb - gda;
    if (b.gf !== a.gf) return b.gf - a.gf;
    return a.teamId.localeCompare(b.teamId);
  });
}

export function applyResult(table: TeamStats[], homeId: string, awayId: string, hg: number, ag: number): void {
  const home = table.find((r) => r.teamId === homeId);
  const away = table.find((r) => r.teamId === awayId);
  if (!home || !away) throw new Error('applyResult: unknown club in table');
  home.played++;
  away.played++;
  home.gf += hg;
  home.ga += ag;
  away.gf += ag;
  away.ga += hg;
  if (hg > ag) {
    home.won++;
    home.pts += 3;
    away.lost++;
  } else if (hg < ag) {
    away.won++;
    away.pts += 3;
    home.lost++;
  } else {
    home.drawn++;
    away.drawn++;
    home.pts++;
    away.pts++;
  }
}

export function recordFixture(league: League, fixture: Fixture, hg: number, ag: number): void {
  fixture.played = true;
  fixture.hg = hg;
  fixture.ag = ag;
  applyResult(league.table, fixture.homeId, fixture.awayId, hg, ag);
}

/** Points above the relegation line (17th place); negative if in the bottom three. */
export function safetyMargin(table: TeamStats[], teamId: string): number {
  const sorted = sortTable(table);
  const me = sorted.findIndex((r) => r.teamId === teamId);
  if (me < 0) throw new Error(`safetyMargin: unknown club ${teamId}`);
  const safeRow = sorted[16];
  return sorted[me].pts - safeRow.pts;
}

export function positionOf(table: TeamStats[], teamId: string): number {
  const sorted = sortTable(table);
  const idx = sorted.findIndex((r) => r.teamId === teamId);
  if (idx < 0) throw new Error(`positionOf: unknown club ${teamId}`);
  return idx + 1;
}

export function rowOf(table: TeamStats[], teamId: string): TeamStats {
  const row = table.find((r) => r.teamId === teamId);
  if (!row) throw new Error(`rowOf: unknown club ${teamId}`);
  return row;
}

export function teamById(league: League, teamId: string): Team {
  const t = league.teams.find((x) => x.id === teamId);
  if (!t) throw new Error(`teamById: unknown club ${teamId}`);
  return t;
}

export function fixturesForMatchday(league: League, matchday: number): Fixture[] {
  return league.fixtures.filter((f) => f.matchday === matchday);
}

/** Matchdays whose fixtures have all been recorded, ascending (e.g. [1..17] before your first match). */
export function completedMatchdays(league: League): number[] {
  const byMd = new Map<number, { total: number; played: number }>();
  for (const f of league.fixtures) {
    const entry = byMd.get(f.matchday) ?? { total: 0, played: 0 };
    entry.total++;
    if (f.played) entry.played++;
    byMd.set(f.matchday, entry);
  }
  return Array.from(byMd.entries())
    .filter(([, e]) => e.total > 0 && e.played === e.total)
    .map(([md]) => md)
    .sort((a, b) => a - b);
}

/** Fixtures still to come for a club from `fromMatchday` onward. */
export function remainingFixtures(league: League, clubId: string, fromMatchday: number): Fixture[] {
  return league.fixtures.filter(
    (f) => f.matchday >= fromMatchday && (f.homeId === clubId || f.awayId === clubId),
  );
}

export function playerFixture(league: League, matchday: number, clubId: string): Fixture {
  const f = league.fixtures.find((x) => x.matchday === matchday && (x.homeId === clubId || x.awayId === clubId));
  if (!f) throw new Error(`No fixture for ${clubId} on matchday ${matchday}`);
  return f;
}

/** Width of the Overview fixture strip: 5 played · current next match (slot 6) · 2 upcoming. */
export const MATCH_STRIP_SIZE = 7;

/** Played matches shown to the left of the current next match inside the strip. */
const STRIP_PAST = 5;

/**
 * Seven-box Overview fixture strip window centred on the club's next match (slot 6 of 7).
 * Falls back to the first seven fixtures when fewer than 5 matches are already played, and clamps
 * to the last seven fixtures when fewer than 2 remain after the next match (or the season is over).
 */
export function matchStripWindow(
  league: League,
  clubId: string,
  matchday: number,
): { slots: Fixture[]; current: Fixture | null } {
  const mine = league.fixtures
    .filter((f) => f.homeId === clubId || f.awayId === clubId)
    .sort((a, b) => a.matchday - b.matchday);
  const current = mine.find((f) => f.matchday === matchday && !f.played) ?? null;
  if (mine.length <= MATCH_STRIP_SIZE) return { slots: mine, current };
  const idx = current ? mine.indexOf(current) : mine.length;
  let start = idx - STRIP_PAST;
  if (start < 0) start = 0;
  if (start + MATCH_STRIP_SIZE > mine.length) start = mine.length - MATCH_STRIP_SIZE;
  return { slots: mine.slice(start, start + MATCH_STRIP_SIZE), current };
}

/** One player plus his club, used by the league leaders tables. */
export interface StatLeader {
  player: Player;
  team: Team;
}

/** Top scorers across every league squad, counting goals from all league matches played so far. */
export function leagueTopScorers(league: League, limit = 8): StatLeader[] {
  const out: StatLeader[] = [];
  for (const team of league.teams) {
    for (const player of team.squad) {
      if (player.goals > 0) out.push({ player, team });
    }
  }
  out.sort(
    (a, b) =>
      b.player.goals - a.player.goals ||
      b.player.assists - a.player.assists ||
      a.player.name.localeCompare(b.player.name),
  );
  return out.slice(0, limit);
}

/** Top assist providers across every league squad, counting assists from all league matches played so far. */
export function leagueTopAssists(league: League, limit = 8): StatLeader[] {
  const out: StatLeader[] = [];
  for (const team of league.teams) {
    for (const player of team.squad) {
      if (player.assists > 0) out.push({ player, team });
    }
  }
  out.sort(
    (a, b) =>
      b.player.assists - a.player.assists ||
      b.player.goals - a.player.goals ||
      a.player.name.localeCompare(b.player.name),
  );
  return out.slice(0, limit);
}

/** £k -> "£1.2M" / "£2.16M" / "£450k" (two decimals kept when the hundreds-of-k are non-zero) */
export function money(k: number): string {
  if (Math.abs(k) >= 1000) {
    const m = (k / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return `£${m}M`;
  }
  return `£${Math.round(k)}k`;
}
