# Alpine Loop

Find loops and lollipops from prepared mountain trail data, with distance,
elevation and optional approach, road, high-point and grade limits.

Use [alpineloop.org](https://alpineloop.org), or run the app locally below.

## Install and start

1. Install and open [OrbStack](https://docs.orbstack.dev/install) (recommended for Mac) or [Docker Desktop](https://docs.docker.com/get-started/get-docker/) (Mac, Windows or Linux).
2. [Download the ZIP](https://github.com/heddayam/alpine-loop/archive/refs/heads/main.zip), unzip it, and open a terminal in the extracted folder. Or, if you have Git installed:

   ```sh
   git clone https://github.com/heddayam/alpine-loop.git
   cd alpine-loop
   ```

3. Run:

   ```sh
   docker compose up --build -d --wait
   ```

4. Open [Alpine Loop](http://127.0.0.1:3000) in your browser.

## Find a hike

Choose regions, set your distance and elevation limits, then click **Download and search**.
Only your selected regions download. Follow progress in **Jobs**, then open the completed search to view hikes.

Downloaded regions and saved searches stay on your computer.
Stop the app with `docker compose down`; run the startup command again to reopen it.

## Compare snow conditions

Turn on **Show snow depth** to see the daily estimate. In completed results,
**Prefer snow** favors the longest continuous snowy stretch as a share of the
walk, then greater total coverage and deeper snow. **Avoid snow** favors less
coverage, then shallower snow. **Any snow depth** restores normal sorting.
These preferences reorder saved hikes without changing your search limits.

Coverage counts distance in cells with modeled depth above zero. Average depth
includes bare ground and all return legs. Incomplete estimates rank last under
either preference. Each time you reopen results, the app checks for recent
data. Estimates older than 48 hours are flagged. If no grid is available for
today or the previous two UTC dates, hikes remain available without estimates.

The roughly 1 km grid can miss local conditions. Check winter access, trail
closures and avalanche conditions separately.

Snow data from the National Operational Hydrologic Remote Sensing Center (2004),
[Snow Data Assimilation System (SNODAS) Data Products at NSIDC, Version 1](https://doi.org/10.7265/N5TB14TC),
G02158, National Snow and Ice Data Center, Boulder, Colorado. Western subset of
the masked daily snow depth grid, accessed December 28, 2026 for verification.

[App details and development](docs/app-reference.md)

[Cloudflare + Azure hosting](docs/hosting.md)

Development runs locally by default. Pushing to GitHub does not deploy the public
site; a live update is a separate release. See the hosting guide for the current
production branch and release, and `AGENTS.md` for new-session instructions.
