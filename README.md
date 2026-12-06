# OLS Analyzer v0.1.0-AFPD Unit – ICAO Annex 14

Developed by AFPD Unit-BIA 2026. Installation (Windows app and phone): see [docs/INSTALL.md](docs/INSTALL.md).

Web app (installable PWA, phone and PC) that builds the obstacle limitation surfaces of
**ICAO Annex 14 Vol I, 8th edition (2018), Chapter 4, Tables 4-1 and 4-2**, shows them in colour in 2D and 3D,
and checks obstacles or your current GPS position against them.

Built-in aerodromes (from the Sri Lanka eAIP, AIRAC 2026-11-26): **VCBI** (4E), **VCRI** (4F), **VCCC** (3C), **VCCJ** (code 3 assumed).

## What it does

| Tab | Use |
|---|---|
| **Surfaces** | Coloured surfaces (approach, inner approach, transitional, inner transitional, inner horizontal, conical, balked landing, take-off climb). 2D/3D toggle, vertical exaggeration, colours and visibility per surface. Tap the map or type coordinates to see the governing (lowest) surface, its elevation, ground elevation from the terrain model and the maximum allowable object height. |
| **Obstacles (PC)** | Upload a CSV/TXT/GeoJSON obstacle file (100 000 rows take a few seconds). Map columns, choose units and tolerances. Missing ground elevations come from the terrain model. Results table (penetrates / marginal / clear / outside) and CSV export. Also checks the AD 2.10 obstacles from the AIP. |
| **Field GPS (phone)** | Uses the phone GPS: inside/outside OLS, governing surface, ground elevation (phone GPS altitude converted with the AIP geoid undulation, or the terrain model, or manual), **maximum obstacle height not penetrating the OLS**, and a yes/no check for a proposed height. Points can be saved and exported. |
| **Data** | Edit aerodrome/runway inputs (classification, code, threshold data, strip width, clearway). Export/import a project file. |

## Method

* Geometry is computed in a local East-North-Up frame (WGS-84) centred on the ARP. Every surface is an exact
  height function, so drawing and calculation use the same formulas.
* Governing surface = lowest surface above the point. Clearance = surface elevation − object top elevation.
* Tolerance T = √(ground vertical error² + height error²) + horizontal error × surface slope + safety margin.
  Verdict: **penetrates** if clearance < −T, **marginal** if |clearance| ≤ T, **clear** if clearance > T.
* Max allowable height = surface elevation − ground elevation − T.
* Inner horizontal: 45 m above aerodrome elevation, racetrack of circles centred on the strip ends (or a circle about the ARP).
* Take-off climb starts 60 m beyond the runway end, or at the clearway end if longer; inner edge elevation = runway end elevation.
* Runway ends are taken as the opposite thresholds (no displaced thresholds published).
* Terrain model: AWS Terrain Tiles (Terrarium, mostly SRTM 30 m in Sri Lanka), assumed ±6 m vertical.

Not yet included: Amendment 18 OFS/OES (applicable 2030), multiple-runway merging, terrain-draped 3D.

**Decision-support tool only.** Official assessments need surveyed data and the appropriate authority.

## Develop

```bash
npm install
npm run dev        # local server
npm test           # engine unit tests
npm run build      # static site in dist/
npm run dist:win   # Windows portable .exe + zip in release/ (works from Linux too)
npm run dist:web   # ols-analyzer-web.zip for any static https host (Netlify, Cloudflare Pages, own server)
npm run desktop    # run the desktop app locally
```

GitHub Pages (optional): `.github/workflows/pages.yml` deploys on every push to `main`
once *Settings → Pages → Source: GitHub Actions* is enabled.

`ICAO Annex 14.pdf` is the reference document used for the surface dimensions.
