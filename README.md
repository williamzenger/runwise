<p align="center">
  <img src="assets/runwise-truck.svg" width="184" alt="Blue Runwise freight truck">
</p>

<h1 align="center">Runwise</h1>

<p align="center"><strong>Plan the run. Dispatch the freight. Track every stop.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-2.0.0--beta.2-2563eb?labelColor=172033" alt="Version 2.0.0-beta.2"></a>
  <a href="#start-in-vs-code"><img src="https://img.shields.io/badge/Node.js-24-2563eb?labelColor=172033" alt="Node.js 24"></a>
  <a href="docs/architecture.md"><img src="https://img.shields.io/badge/frontend-React-2563eb?labelColor=172033" alt="Frontend React"></a>
  <a href="docs/supabase.md"><img src="https://img.shields.io/badge/database-Supabase-2563eb?labelColor=172033" alt="Hosted database Supabase"></a>
</p>

Runwise helps Australian freight teams turn the morning consignment list into delivery and pickup runs. Dispatchers can match loads to vehicles, check receiving hours and see when each driver is due back at the depot. Drivers can open directions, report failed stops and capture proof of delivery from their phones.

[Get started locally](#start-in-vs-code) · [Explore the architecture](docs/architecture.md) · [Run a pilot](docs/pilot.md)

## Phase 8 · Production releases

[Release operations](docs/production.md) covers rehearsal, manual deployment from main, automatic application rollback and monitoring. Merging does not publish. Local development defaults to SQLite and rejects the pilot Supabase project.

## Phase 7 · Hosted pilot

The [deployment guide](docs/hosting.md) covers the HTTPS portal, container, Australian indexes, invitation-only organisation access, verification and rollback. The hosted service runs independently of a development computer. The local steps below start a separate development service.

## Phase 6 · Pilot rehearsal

Follow the [pilot guide](docs/pilot.md) for customer CSV import, driver logins, signed and photographic receipts, failed stops, recovery and trial checks. This beta runs locally with SQLite or a Supabase-backed API. The driver view requires a connection. The local servers do not provide public phone access.

## Start in VS Code

Open this folder in VS Code with Node.js 22.16+ or 24 and npm. From the repository root run the following commands.

```sh
npm ci
npm run dev
```

Open [Runwise on port 8766](http://127.0.0.1:8766/Runwise.html). Change PORT in .env if needed. Use the 127.0.0.1 host. Stop with Ctrl+C. Restart after editing server code or .env. Node may print an experimental SQLite warning. The application starts with an empty database on a clean clone. This machine has a separate working copy of the v1.5 primary workspace. The two installations do not synchronise.

For a built frontend run `npm run build` followed by `npm start`. Use the server URL, since opening the HTML file directly bypasses the API. Run `npm test` for the domain, API and PostgreSQL checks. Run `npm run test:e2e` after building to exercise an isolated in-memory test server with Chrome. CI uses Playwright Chromium. Run `npm run db:verify` for a read-only database rehearsal.

## First dispatch

1. Open **Setup**. Enter your company, dispatcher and depot. Type a street number and name or paste a full Australian address. Select a suggestion with the mouse or arrow keys and Enter. Refine by suburb or postcode. Confirm unit and entrance against the booking.
2. Add vehicles and drivers separately. Manage trailers under **Vehicles → Trailers**. Choose **Assign** on a vehicle to assign a driver and, for a prime mover, a semi-trailer. Select **Today only** for relief cover or save the regular pairing for new planning days. Clear any previous assignment first. A standard Tautliner starts at 22 pallet spaces. Confirm the actual trailer capacity. The fleet CSV can still load regular pairs. Leave driver names blank for unpaired vehicles, and leave pallet spaces blank for vans and prime movers. Older combined prime movers receive a separate trailer profile.
3. Use **Freight** and select **Both**, **Pickup** or **Delivery**. Click **Freight** in the table to sort by task type and cargo summary. Click again to reverse the order. Enter a connote or leave it blank to generate one. For bulk entry, download the blank CSV template from **Import**. Import CSV or the first worksheet of an XLSX file, up to 500 item rows and 2 MB. Repeat the connote with identical contact and task fields to group different item types. Weights are per unit. Changing the item type resets suggested dimensions and weight while retaining quantity. Verify these estimates before saving.
4. Open **Dispatch → Optimise** and review before applying, or create a run manually. Inspect the stop sequence, timing and equipment warnings.
5. **Review & publish** protects existing stops. In **Published**, drop an unassigned job onto a run or use **Add jobs** to select or create a consignment. New stops go after the existing visits, before the return leg. Runwise rechecks the entire planned load, vehicle, pickup windows and turnaround. The version increases when jobs are added. Verify the driver has delivery freight on board and share the revised sheet. The online driver view records departure, arrival, stop outcomes and return. Open a published run sheet and choose **Print A4 PDF** for a compact checklist with up to 50 connotes per page. The full sheet and CSV include contacts and instructions. Distribute it manually. The portal does not send messages to driver devices.

Use the pencil on a run card to change its vehicle, departure, driving buffer and service allowance. The driver follows the vehicle assignment. On an unlocked draft, add unassigned freight or move and remove stops before saving. Removing a stop unassigns all its connotes. For a published run, confirm it has not departed before revising equipment or timing. Use **Add jobs** for additional stops. Share the new revision manually and withdraw the old sheet.

Runwise uses one depot. Select the depot name to edit it on a day without locked or published runs. The setup checklist disappears after first publication and stays hidden on new planning days. Existing secondary depot records are retained in SQLite and excluded from the portal.

Each time window field is optional. The picker advances by 15 minutes and retains imported times on edit. A deadline alone displays as **By**. Contact name and phone are required for bookings and manifests. Record pallet jack requirements and forklift availability separately. Legacy tail lift requirements are retained on existing jobs. Tail lift vehicles are assumed to carry a pallet jack. Optional columns include ForkliftOnSite and `PalletJack` (Yes/No). The paper sheet shows one row per connote with cargo and special requirements.

Use **Planning days** to select a date. The computer’s local time determines the default day. A new day inherits saved depot and fleet settings. Orders, runs and vehicle availability start fresh. Existing saved days retain their own settings.


## Dispatcher Portal · Phase 5

- **Freight** supports copying, editing unassigned freight, cancelling with a reason and reviewing activity. Unassign draft freight before editing. Published jobs stay on the original run. The activity list starts with changes made in this release. It follows workspace undo and identifies the configured dispatcher. It is an operational history, not an immutable audit log.
- **Labels PDF** creates one 100 × 150 mm page per piece, up to 500 pages. Code 128 carries the connote number. Piece numbers are printed separately. Print at actual size and test the output on your scanner.
- **Driver view → Arrive → Report failed stop** records an unsuccessful visit. Failed deliveries remain on board and failed pickups do not consume space. Review the remaining capacity after each stop on the digital run sheet. Use **Complete stop** with a receiver and signature or photo.
- **Freight → Failed → Rebook** opens a replacement job on the selected day. Review contacts and enter a new window. The original failed job remains visible. The system prevents a second active replacement for the same source on the same target date. Check other days before rebooking again.
- **Customers → Add site** creates a site without a booking. **Add address** creates another site for a business. Confirm contacts, forklift, pallet jack, instructions and weekly receiving hours per address. The planner accounts for waiting before opening and blocks closed days and arrivals at or after closing. Review published runs manually if hours change.
- **Vehicles → Profile → Maintenance** records registration expiry, next service and maintenance notes. Trailer fields are under **Vehicles → Trailers → Edit**. Reminders appear in the portal within 30 days of the selected planning date. These are advisory alerts.
- **Drivers → Import CSV** accepts a driver-only file. **Profile** lets you update the driver name, phone, preferred area and licence. Renaming updates current and default assignments. Existing saved days keep their original records. Select a date to review run history.

## Daily operations

The local **Driver PDA** panel simulates a handheld device within the dispatcher session. Submit a pre-start with rego, odometer and condition. A reported defect blocks dispatch until a ready inspection. View reports under **Vehicles → Profile**. Pending checks are visible and do not block planning. No physical device connection or background sync is configured.

Report failed published jobs in the driver view. Review notes in **Customers** and confirm weekday closing times. A confirmed time blocks arrival at or after closing at that business and street address. Verify suggested times manually. A failure report records feedback and leaves the published job in place.

Business lookup checks addressed OpenStreetMap records and selected [Northline branches](https://www.northline.com.au/locations/) against G-NAF. Customer history is depot-specific. Confirm the site, contact details and unit before dispatch. Public directory coverage is partial. Trailer names follow [Freighter](https://www.freighter.com.au/brands/freighter/) and [Southern Cross](https://scteg.com.au/trailers/aboutus.php).

## Local storage and backup

- The default database is `.local/dispatch.sqlite`, excluded from Git. It stores a JSON snapshot for each planning day and separate default settings. Query the `freight` and `runs` SQL views for analysis.
- Wait for **Saved locally**. Use one editing tab. A stale save is rejected. If saving fails, download the recovery JSON before reloading. Recovery JSON is for manual recovery and cannot be imported as a freight CSV.
- For a backup, stop all Runwise servers, then copy the SQLite file to a protected backup location. Keep the original safe before restoring. Protect the database, exports and backups as customer data. No application-level encryption, user accounts, cloud replication or automated backups are configured.
- Use a different path for development with `RUNWISE_DB=/path/to/test.sqlite PORT=8767 npm run dev`. Keep databases out of source control. The server listens only on 127.0.0.1. Do not expose it as a shared or public service.

## Australian address and road data

The local workspace uses four user files in `~/.runwise`. The files are outside Git and separate from dispatch records. To set up another computer, copy `addresses.sqlite`, `roads.sqlite` and `map.sqlite` plus `business.sqlite` from the same installation or build them from the following sources with the server stopped.

- The [November 2026 G-NAF GDA2020 PSV ZIP](https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf) supplies numbered streets, suburbs and postcodes. G-NAF © Geoscape Australia licensed by the Commonwealth of Australia under the [Open G-NAF EULA](https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf/resource/09f74802-08b1-4214-a6ea-3591b2753d30). The index groups units by street number and uses representative coordinates. Unit prefixes are retained as entered. Some lots, buildings and new addresses may be missing. Check the customer booking independently. For sending mail, verify deliverability using a secondary source.
- The [Geofabrik Australia PBF](https://download.geofabrik.de/australia-oceania/australia.html) supplies road tiles and place names. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The regional graph retains one-way rules and selected turn restrictions. Rebuilding with another snapshot may change distances and estimates.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install duckdb osmium
.venv/bin/python scripts/index-addresses.py /path/to/gnaf.zip
.venv/bin/python scripts/index-roads.py /path/to/australia.osm.pbf
 .venv/bin/python scripts/index-business.py /path/to/australia.osm.pbf
node --max-old-space-size=3000 scripts/index-map.js
```

## Developer guide

| Change | Files |
| --- | --- |
| First dispatch, workspace, date and saved status | `src/setup.js`, `src/workspace.js` |
| Local API, version checks and database | `apps/api/server.ts`, `scripts/database.js`, `apps/api/postgres.ts` |
| Dispatch board and runs | `src/dispatch.js`, `src/runs.js` |
| Freight, validation and import | `src/freight.js`, `src/manifest.js`, `src/import.js` |
| UI actions and styling | `src/app.js`, `src/actions.js`, `src/style.css` |
| Fleet, sample day and active state | `src/fleet.js`, `src/model.js`, `src/state.js` |
| Map, routing, optimisation and ETA | `src/map.js`, `src/router.js`, `src/planner.js`, `src/timing.js` |

Run `npm test` for database, routing, scheduling and simulated interface tests. Open the portal via `npm run dev` for access to local SQLite.

## Map and planning assumptions

Local dispatch uses an Australian road snapshot dated 16 December 2026. The local server provides an Australia-wide offline overview with road detail on zoom. Scroll over the map to zoom about the pointer, drag to pan or resize using the side handles. Double-click a handle to reset it. **Fit map** returns to the active jobs. For routing, new depots load roads within a square reaching 34 km in each direction. Off-map freight can be saved but stays unassigned. To move regions, start with an empty day. Existing Brisbane plans use the original 12 December 2026 road snapshot. Distances include the return leg. Arrival estimates use travel time, pickup waits and stop service allowances. Pickup windows are enforced and preferred delivery windows generate warnings. Planning currently uses a 06:00–18:00 day, a 20-minute turnaround and a maximum of three runs per vehicle. The optimiser uses a heuristic. Confirm loading, route suitability and heavy-vehicle access independently. No live GPS, traffic, closures or native driver app.

[Brisbane road database](assets/brisbane.json.gz) © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [BBBike](https://download.bbbike.org/osm/bbbike/Brisbane/). Derived database under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Download it from **Road estimates**. See the [Lucide and Feather licences](assets/LICENSE-lucide.txt).

## Versioning

Use `npm version <new-version> --no-git-tag-version` in the project root. The npm version hook updates this heading. Commit the README, package manifest and lockfile together. After the PR merges and CI passes, tag the merged commit. The version test checks all three files.
