# RCL98 — Technical & Design Specification

## 1. Concept & Hook
- **Title:** RCL98 (a retro, non-commercial parody tribute to classic relegation-battle football management).
- **Premise:** You are an unemployed manager hired in **December (Matchday 18 of 38)** to save a struggling club from relegation. You have **one transfer window (January)** and **6 months (21 matchdays)** to finish above the drop zone (18th–20th relegated in a 20-team league).
- **Design Philosophy:** 1% the complexity of Football Manager, 100% the fun. Fast decisions, real consequences, zero bloated menus.

## 2. Visual Aesthetic (Windows 98)
- **Single maximized Win98 application window** (no overlapping draggable desktop windows).
- **Palette:**
  - Desktop/outer frame: `#008080` (classic teal)
  - Window surface: `#C0C0C0` (battleship gray)
  - Active title bar: `#000080` with `#FFFFFF` bold text
  - Bevels: 2px outset (`#FFFFFF` top/left, `#808080`/`#000000` bottom/right) for buttons/panels; 2px inset for data tables, inputs, and cam feeds.
  - Fonts: `Tahoma, "MS Sans Serif", Arial, sans-serif` (UI) and `"Courier New", monospace` (tabular numbers, scores, clocks).
- **Chrome:**
  - **Top Bar:** `RCL98 - [Club Name]`, run **Seed**, `Mute` toggle, `New Run` button.
  - **Tabs:** `Overview`, `Squad & Tactics`, `League`, `Transfers`, `Training Camp`.
  - **Fixed Status Bar (Bottom):** Current Date | Matchday | Points to Safety (e.g. `-4 PTS`) | Transfer Budget | Fans Mood (`CALM` → `BOILING`) | Board Trust (`0–100%`).
  - **Modals:** Classic Win98 dialog boxes with yellow `!` / red `X` icons for Dressing Room Drama, Deadline Day bids, Sacking, and End-of-Season Verdict.

## 3. File Structure
- `vite.config.ts` (`base: './'`)
- `.github/workflows/deploy.yml` (GitHub Pages deploy on push to `main` and `workflow_dispatch`, Node 22, `npm ci`, `npm run build`, `upload-pages-artifact@v3`, `deploy-pages@v4`)
- `src/engine/types.ts` — All types (Team, Player, Match, League, Transfer, Event, Training, SaveState).
- `src/engine/rng.ts` — Seeded PRNG (mulberry32) so every run is deterministic from its Seed.
- `src/engine/generator.ts` — Generates 20 fictional tiered teams:
  - Title Contenders (4 teams): 78–84 avg OVR
  - Mid-Table (10 teams): 70–76 avg OVR
  - Relegation Scrappers (6 teams): 62–69 avg OVR (player takes over one of the bottom 3 clubs in December with realistic flaws—e.g. aged striker, weak RB, thin bench).
  - Players have: `id`, `name`, `pos` (`GK|DEF|MID|ATT`), `age`, `ovr`, `attrs` (`pace`, `shooting`, `passing`, `defending`, `stamina`, `penalties`), `fitness` (0–100), `morale` (0–100), `formArrow` (`↑`, `↗`, `→`, `↘`, `↓`), `value`, `wage`, `injuredWeeks`, `suspendedMatches`, and hidden traits (`ambition`, `loyalty`, `nerves`).
- `src/engine/league.ts` — Full 38-matchday double round-robin fixture generator (simulate Matchdays 1–17 at run creation so the December table is already realistic), table sorter (Pts → GD → GF), and live "Around the Grounds" scoring.
- `src/engine/matchSim.ts` — Shared realistic simulation engine used for ALL 10 matches every matchday:
  - Computes team attack/midfield/defense strengths from XI `ovr` + `formArrow` modifiers + `fitness` fatigue + `formation` matchup bonuses + `mentality` (`DEFEND`, `BALANCED`, `ATTACK`) + home advantage + `Fans Mood` penalty on low-`nerves` players.
  - Generates minute-by-minute events (chances, shots, goals, yellow/red cards, injuries, saves, penalties).
  - Supports **Instant Sim** (headless) and **Interactive Watch Match** (tick-based 90-minute auto-advancing stream; no transport/pause/speed controls, no mentality controls, manual subs disabled).
  - Both teams auto-sub in every mode: up to 3 substitutions on seeded, strictly increasing second-half windows (55–63, 65–74, 75–84, ≥5 minutes apart), replacing the lowest-FIT outfield player (never a healthy GK, never a subbed-off or subbed-on player) with the best compatible bench player (NATURAL → ADJACENT → WRONG position fit, then slot OVR). Sub events read `62' SUB: OUT Name · IN Name (POS) — SHORT`.
  - Every player who takes the pitch accrues exact `minutesPlayed` (0–90) and post-match FIT drain is strictly `minutesPlayed / 90` of the full 90-minute drain (keepers lighter than outfielders), so a 45' player loses half a full match and unused bench/reserves lose zero match FIT. Identical in Full Sim and Watch Match.
- `src/engine/transfers.ts` — Active **January Transfer Window only (Jan 1 – Jan 31)**:
  - Browse/filter realistic targets from other clubs and free agents by specific role (`ALL`, `GK`, `LB`, `CB`, `RB`, `LM`, `CM`, `CAM`, `RM`, `LW`, `ST`, `RW`), with sortable `OVR` (default, descending) / `Age` / `Transfer fee` / `Salary` columns, plus a `LISTED` filter toggle. A `SQUAD FULL (28/28)` alert sits above the wanted list whenever the squad is at the 28-player cap.
  - One-click permanent Bid / Sign (free agents) with immediate clear feedback (Accept / Reject / Counter). No loans.
  - **Own squad + live lifecycle:** your players also appear in the wanted list (blue `CURRENTLY WITH US` badge, greyed, non-purchasable). Rows are derived from live squads: selling a player moves his row to the buyer as greyed `LOCKED`; buying one moves his row into your squad as `CURRENTLY WITH US`.
  - **Listed discount:** `LISTED` players have lower asking/reserve prices, softer wage/counter resistance, more counter tolerance and lower hardball/blacklist odds.
  - **Relegation-battle rules:** ambitious players at title-contender clubs refuse to join a struggling/bottom-five manager once the window is open (hidden before it opens). Clubs in the bottom five may blacklist the manager on contact for poaching a relegation rival (rolled per bid/offer, never pre-greyed in the list).
  - AI clubs occasionally submit bids for your players; rejecting bids may upset high-`ambition` players (probabilistic, never guaranteed).
  - **Deadline Day (Jan 31):** Trigger 1–2 urgent surprise offers (incoming bid for a starter or a cut-wage veteran offering himself).
  - **Season bans are frozen:** players with `suspendedUntilSeasonEnd` cannot be listed, bid for, signed, sold, released or moved by AI clubs; they show a red `SUSPENDED` badge (greyed `row-locked` row, no purchasable action) in the Wanted list.
  - **Wages:** the Wanted list, Deadline Day table and the Squad & Tactics wage column all use the same OVR-tiered `transferSalary(player)`, so a player's wage matches on every screen.
  - **RELEASE:** squad rows carry a `RELEASE` button that opens a confirmation dialog showing the **10% penalty** of the player's value, then moves the player to the free agents pool (clears his XI slot, pending bids and counters) and frees a roster slot; the penalty is debited from the team budget and logged under `releasePenalty` (`Release penalties`) in the Overview Money Movements ledger. Blocked below 14 players and for season-banned players.
- **Academy prospect pool** (Training Camp tab): 10 youth prospects (aged 16–18) rolled once per season and persisted in the save (`academy` / `academySeason`), with weighted OVR — most in the realistic mid-50s to high-60s band, a rare wonderkid at 75–86+. `PROMOTE` moves a prospect into the senior squad with the `ACADEMY` flag and a formal youth contract: an OVR-scaled signing fee (£15k–£120k, logged under `Transfer fees`) plus an OVR-scaled weekly wage (logged under `Salaries`). The pool only re-rolls when the season changes, so promoted prospects cannot be re-rolled. Manual promotions never raise an `ACADEMY CALL-UP` alert. **Suspension emergencies** (season-long bans) grant 3 emergency fee-free academy signings (`freeAcademySigningsRemaining`, normalised in `loadGame`): while waivers remain the signing fee is £0 and the counter drops by one (salary still applies); the notice `Given the circumstances, you can sign 3 young players without paying signing fee.` is logged and surfaced as a post-it and a Training Camp banner. Legacy automatic suspension call-ups keep `emergencyCallUp = true` and remain the only source of the `ACADEMY CALL-UP` post-it.
- `src/engine/training.ts` — Weekly 2-click training:
  - Team Focus: 2×5 grid of 9 unified attribute categories (`Pace`, `Shooting`, `Passing`, `Defending`, `Stamina`, `Penalties`, `Reflexes`, `Handling`, `Positioning`), each with a compact slider/stepper, progress meter and concise effect tag (`OUTFIELD +PACE`, `GK +REFLEXES`, `ALL +PASSING`). Legacy v10 keys (`STAMINA`, `SET_PIECES`, `PRESSING`, `FINISHING`) migrate in `loadGame` without losing points.
  - Each assigned point rolls 2–4 weekly progress: half carries toward the 100% squad-wide block proc, half pays out immediately as proportional per-player credit (rotating squad cursor + fractional carryover), so bought/allocated points never sit idle. Long-run progression rate is unchanged.
  - Individual Focus: up to 3 players, 2 attributes each. The Training Camp player list covers the full squad (every eligible squad member), grouped and labelled by squad placement (`STARTING XI`, `BENCH`, `RESERVES`) in deterministic position/OVR/name order.
  - Small cumulative progress bars yielding `+1` to `+2` attribute gains over weeks, plus minor injury risk if pushing low-fitness players.
- `src/engine/retraining.ts` — Time-gated position retraining from the Training Ground (`POSITION RETRAINING` panel): a strict `ALLOWED_RETRAINS` neighbour map over the engine's real `Pos` union (`GK` never retrains; `CM ↔ CAM ↔ ST` are neighbours, `CM` targets `['CB', 'CAM']` and `ST` targets `['LW', 'RW', 'CAM']`), flat `£200k` fee debited from the club budget and booked under the Training ledger line (FFP embargo never blocks it). New positions take `2` weeks and complete on the weekly matchday tick; positions already in the player's `learnedPositions` roll back instantly (`0` weeks) for the same fee. Completion records the outgoing position in `learnedPositions` (deduplicated), switches `pos`, and rebalances attributes toward the target role's profile while calibrating the new-position OVR to the player's previous OVR. One active retraining per player; `retraining`/`learnedPositions` are optional fields normalised in `loadGame` (SAVE_VERSION stays 10).
- `src/engine/drama.ts` — Probabilistic dressing-room & city events (~1 every 2–3 weeks):
  - Examples: player demanding minutes, locker-room clash, bad training injury, press panic, rejected-transfer sulking, captain rallying the squad.
  - Each event has 2–3 concise choices resolved via player traits (`ambition`, `loyalty`, `nerves`) and affecting `morale`, `boardTrust`, and `fansMood`.
  - **Major scandals** (doping / illegal betting, at most one per season) ban 1–3 players until the end of the season and store a `scandalAlert` on the save; the Overview tab shows a prominent red Win98 FA-ruling banner naming the players, the reason and the ban length, with an `ACKNOWLEDGE` dismiss action.
  - **Financial Fair Play breach** is a third scandal variant in the same pool: it docks 3–6 league points (seeded RNG) and puts the club under a transfer embargo for the rest of the season (`ffpEmbargoSeason` / `ffpPointsDeducted`). Incoming signings, bids, free-agent deals and academy promotions are rejected in the engine and disabled in the Transfers / Academy UI; outgoing sales stay legal. The league table, Overview mini table, FA-ruling banner and news log show `-N pts · Transfer embargo`.
- `src/ui/matchView.ts` — The **Match Overview** broadcast (`height: 100%`, `min-height: 0`, flex/grid sizing, no page-level scrolling) on the pre-Round-69 3-column tracks `240px minmax(0, 1fr) 230px`:
  - **Left column:** **Manager Cam** at its natural 160:100 aspect (recessed CCTV frame with expressive retro SVG/pixel-block manager reacting live to scoreline + Fans Mood).
  - **Middle column:** one `.booth-split` container (full-width booth bar on top) split into two inner columns: a **narrow left column** holding the 4-row speaker stack in exact order — 1) Narrator text box, 2) Narrator avatar, 3) Commentator text box, 4) Commentator avatar (no `PLAY-BY-PLAY` / `SUM-UP MAN` label captions) — and the **minute-by-minute commentary feed as the right column** filling the remaining width/height (`min-height: 0; overflow-y: auto`, auto-scrolled to the latest event; routine banter every ~10 game minutes, immediate overrides for goals/reds/injuries/penalties/woodwork with a ~2.2s display hold).
  - **Middle-column footer row:** `.teletext-row` sits inside the center column (NOT stretched across the page footer) as a 2-column grid (`minmax(0,1fr) minmax(0,1fr)`, `grid-auto-rows: 1fr`, `align-items: stretch`) holding two `.teletext-panel` cards with identical box metrics (`box-sizing: border-box`, `height: 100%`, black CRT surface, 10px/14px Courier, same inset border, 17px navy/yellow header bar, 15px cyan sub-line, `.teletext-body { grid-auto-rows: 1fr }`), so both boxes always finish at the same length and row rhythm at any window width.
    - **AROUND THE GROUNDS:** navy header with `P302` page tag, cyan `VIDIPRINTER — GOALS AS THEY GO IN` sub-line, 9 compact rows with `LIVE` (yellow) / `HT` at 45' (cyan) / `FT` (green) cues, team shorts, scoreline and minute, no internal scrolling so every rival fixture is visible. A rival score change plays a **single** inverted yellow/black blink (one 0.9s `tick-flash` cycle, progress carried across re-renders by a negative `animation-delay`).
    - **RELEGATION WATCH 14–20:** `AS IT STANDS — LIVE` sub-line and a header + 7 club rows (div rows sharing the ticker's grid rhythm) showing positions 14–20 with only `Club`, `PTS` and `GD`. Rows are recomputed every tick from a clone of the saved table with the in-progress matchday live scores applied (`applyResult` → `sortTable`), so it re-sorts live as goals go in and freezes at the final scores on FT. Own club is yellow (`releg-me`), 18–20 carry red position markers (`releg-zone`), and clubs that moved rank since the previous tick highlight **green** when they climbed (`releg-up`) or **red** when they dropped (`releg-down`).
  - **Right column:** **Supporters Cam** at its natural 160:100 aspect (recessed CCTV frame with a packed terrace of retro SVG silhouettes, scarves, flags, banners, torches + caption). Reacts to the combination of Fans Mood and live scoreline: healthy moods (`CALM`/`RESTLESS`) stay hopeful at 0-0, while `HOSTILE`/`BOILING` start angrily and ease down if the team leads. Beneath it sits the **Mascot Cam**: `MASCOT CAM` panel showing a blocky Dino mascot driven by the score differential (`player - opponent`): winning = dancing with music notes, drawing = cheering/rallying with both arms up, `-1` = nervous touchline pacing with sweat and wringing hands, `-2` or worse = seated facepalm on the turf.
  - **Full time:** no blocking end-of-match modal and no CONTINUE gate. At FT the clock and booth chip flip to `FT`, all flash/rank-movement state clears (stoppage-time goals never leave a row blinking), and the **Overview** tab unlocks while every other tab stays disabled. The tab strip is re-rendered on every watch tick (`#tabs` refreshed by `renderContentOnly`), so the unlock is applied the moment FT is reached; clicking Overview runs the normal matchday advance (`finishMatchday` → medical/report dialogs) and lands back on Overview.
- `src/ui/app.ts` & `src/ui/style.css` — Win98 shell, tabs, tables, modals, status bar, `localStorage` autosave.
- `src/main.ts` — Bootstraps the app.

## 4. Match Overview Cams (5 Escalating Mood States)
Both cams use crisp, expressive retro inline SVG portraits/scenes inside inset `#000000`-bordered Win98 frames (NO realistic anatomy attempts):
1. **Supporters – limbs everywhere:** Bouncing packed terrace, scarves up, flags, confetti, `"LIMBS!"` banner (`"LIMBS EVERYWHERE"`).
2. **Supporters – hopeful and loud:** Clapping/swaying terrace, scarves and flags (`"HOPEFUL AND LOUD"`).
3. **Supporters – murmurs:** Packed terrace, folded arms, `"SORT IT OUT"` banner (`"MURMURS AND FOLDED ARMS"`).
4. **Supporters – boos:** Backs turned, `"OUT! OUT!"` banner (`"BOOS ECHOING"`).
5. **Supporters – torches out:** Flaming torches & pitchforks, flickering orange glow, `"SACK THE BOARD!"` banner (`"TORCHES OUT — SACK THE BOARD!"`).
- Manager cam tiers: 1 = sunglasses grin (`"PURE MASTERCLASS"`), 2 = nervous clap (`"BLOW THE WHISTLE"`), 3 = sweating (`"OH GOD NO"`), 4 = red-faced (`"WHO TAUGHT YOU TO MARK?"`), 5 = sick on the touchline (`"CALL AN AMBULANCE"`), 6 = relaxed full-time win smile with aura (`"AURA"`), 7 = worried/disappointed when losing but mathematically safe (`"DISAPPOINTED, NOT SCARED"`).
- **Context-aware overrides:** a full-time win always swaps to tier 6 (`AURA`), so `"BLOW THE WHISTLE"` never shows after the final whistle. When the club is already mathematically safe from relegation and trailing, the manager cam drops to tier 7 (no screaming) and the supporters cam drops to tier 6 (`"SAD BUT SUPPORTIVE"`, no torches/rioting); high-stress screaming/rioting is reserved for when relegation is still live.
- Manager cam backdrop is a drawn retro dugout: floodlit stadium horizon, advertising hoardings, mown pitch stripes and bench seats behind the manager.
- SUM-UP MAN (colour commentator) is bald with a moustache.
*Supporter tier logic:* blends Fans Mood with the live scoreline (`CALM`/`RESTLESS` soften one tier, `HOSTILE` raises anger when drawing or trailing, `BOILING` starts at torches and eases down as the team takes a lead). Manager cam still escalates one tier earlier for `HOSTILE`/`BOILING` at home when not winning.
*Fans Mood:* `CALM > 80`, `RESTLESS > 55`, `TENSE > 33`, `HOSTILE > 14`, `BOILING ≤ 14`. Being safely above the drop zone (4+ points clear) caps mood at `RESTLESS`, 10+ points clear caps it at `CALM`.

## 5. Tactics, Formations & Progression
- **Formations:** `4-4-2` (balanced), `4-3-3` (attacking wide, counters weak full-backs), `4-3-1-2` (classic #10 — three central midfielders, a CAM creator behind two strikers), `4-5-1` (crowds midfield, strong defensively), `5-3-2` (compact block, ideal for nicking an away draw at the league leaders).
- **Positions:** `GK`, `LB`, `CB`, `RB`, `LM`, `CM`, `CAM`, `RM`, `LW`, `ST`, `RW`. The `CAM` (#10) has its own attribute profile (high passing/stamina, moderate shooting/pace, low defending) and OVR weighting, is adjacent to `CM` and `ST` (−5 out-of-role), and counts as an attacking midfielder contributing to both midfield control and attack.
- **Mentalities:** `Defend` (low risk, lower attack), `Balanced`, `Attack` (high risk, higher attack).
- **PES 6 Form Arrows:** Applied before kickoff to every player based on recent rating + morale + RNG.
- **Win/Lose Conditions:**
  - **Win:** Finish 17th or higher after Matchday 38 → End-of-Season Verdict modal (points swing, MVP, best signing, worst flop, clutch match).
  - **Lose (Sacked):** `Board Trust` or `Fans Mood` hits `0%` mid-season OR finish 18th–20th after Matchday 38.

## 6. Verification & Launch
- Zero external runtime assets.
- `npm install` and `npm run build` must succeed with zero TypeScript errors.
