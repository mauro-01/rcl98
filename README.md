# RCL98

A retro, non-commercial parody tribute to classic relegation-battle football management. You are hired in December (Matchday 18 of 38) by one of the bottom three clubs and have 21 matches and one January transfer window to finish above the drop zone. Strict Windows 98 chrome, zero external image/audio/font assets, and a fully seeded headless simulation — the same seed always replays the same league.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc --noEmit + production bundle in dist/
npm run preview    # serve the built dist/
```

## Layout

```
index.html
vite.config.ts                 base: './' so dist/ works from any path
src/
  engine/                      headless simulation (no DOM)
    types.ts                   Team, Player, Match, League, Transfer, Event, Training, SaveState
    rng.ts                     seeded mulberry32 PRNG + stream mixing
    generator.ts               20 fictional clubs (title contenders / mid-table / relegation scrappers)
    league.ts                  38-matchday double round-robin, table sort (Pts > GD > GF)
    matchSim.ts                shared minute-by-minute engine: instant sim + watch match
    transfers.ts               January window: permanent bids, free agents, AI bids, deadline day
    training.ts                weekly team focus + individual focus
    drama.ts                   probabilistic dressing-room and board events
    dates.ts                   matchday calendar and window dates
    game.ts                    run creation, matchday pipeline, Training Camp sessions, verdicts, localStorage save
  ui/
    app.ts                     Win98 shell, tabs, dialogs, tactics pitch, status bar, input handling
    matchView.ts               3-panel Match Overview: cams, commentary booth, commentary, ticker
    cams.ts                    Supporters Cam + Manager Cam + booth talking heads (inline SVG)
    style.css                  Win98 bevels, palette, 0px corners, system fonts, CRT overlay
  main.ts                      bootstrap
.github/workflows/deploy.yml   GitHub Pages deploy on push to main / workflow_dispatch
```

## Deploy

Push to `main` (or run the workflow manually from the Actions tab). In the repository settings set **Pages → Build and deployment → Source** to **GitHub Actions**. The workflow runs `npm ci`, `npm run build`, then `upload-pages-artifact@v3` and `deploy-pages@v4` on Node 22.
