<div align="center">
  <img src="docs/icon.png" alt="Screen Time icon" width="84" />
  <h1>Screen Time</h1>
  <p>A calm, local-first Windows 10/11 screen-time tracker with hourly activity bars, daily goals, streaks, and a friendly clock companion.</p>

  <p>
    <a href="https://getscreentime.vercel.app/"><strong>Website &amp; Live Demo</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/abhijeetmhaske295-blip/screentime-app/releases/latest"><strong>Download Latest (.exe)</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/abhijeetmhaske295-blip/screentime-app/issues"><strong>Report an Issue</strong></a>
  </p>
</div>

---

[docs/screenshot-1.png]

## Features

- **Hourly stacked bar chart (`06`–`23`):** Hover, click, or scrub active hours to see which Windows apps led each block.
- **Category tracking & live reclassification:** Group apps into *Focus*, *Browsing*, *Entertainment*, and *Other* and click any pill to switch categories on the fly.
- **Daily goals & 30-day streaks:** Set a daily limit from 15 minutes to 24 hours and track consistency across a 30-day heatmap or 7-day bar chart.
- **Clock companion:** A minimal cat-ear desk buddy whose mood shifts with your daily progress (*Fresh start*, *Cozy focus*, *Almost there*, *Rest eyes*).
- **Warm ceramic themes:** Toggle smoothly between dark charcoal (`#1b1a18`) and soft linen light (`#e6e0d6`).
- **Local-first storage:** Usage logs and settings live in a local SQLite database (`app_usage`, `hourly_usage`, `settings`) on your PC.

## Screenshots

| Today | Timeline & Apps | Settings |
| :---: | :---: | :---: |
| [docs/screenshot-1.png] | [docs/screenshot-2.png] | [docs/screenshot-3.png] |

## Download & Install

1. Visit **[getscreentime.vercel.app](https://getscreentime.vercel.app/)** or the **[Latest Release](https://github.com/abhijeetmhaske295-blip/screentime-app/releases/latest)** page.
2. Download the Windows `.exe` installer (64-bit Windows 10 / 11).
3. Run the installer—no account or cloud sign-in required.

> **Windows SmartScreen notice:** Because this open-source build is not yet signed with a commercial code-signing certificate, Windows may show *Windows protected your PC*. You can inspect the source code here anytime, then choose **More info → Run anyway** if you trust the build.

## Privacy & Architecture

- **Frontend:** Electron + React + TypeScript
- **Backend:** FastAPI running locally at `http://127.0.0.1:8000`
- **Database:** Local SQLite (`screentime.db`) with parameterized queries
- **Update checks:** The packaged app includes an update check against GitHub Releases so it can notify you when a new version is published. No account, ads, or analytics telemetry are included.

## Links

- **Website:** https://getscreentime.vercel.app/
- **Releases:** https://github.com/abhijeetmhaske295-blip/screentime-app/releases
- **Issues:** https://github.com/abhijeetmhaske295-blip/screentime-app/issues
