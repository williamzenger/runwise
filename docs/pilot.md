# Runwise pilot guide

Use synthetic jobs first. Start with one depot, a dispatcher, two drivers and one observer. Keep the current dispatch process available until the field trial is signed off. The Mac servers listen on loopback. A phone cannot reach them directly. Use the [hosted pilot](hosting.md) for field checks. The pilot shares the Sydney database with local Supabase mode.

## Rehearse on this Mac

1. In SQLite mode, open **Freight**. Pick a test date. Set the depot and add a driver and vehicle. Assign them under **Vehicles**.
2. Open **Customers → Import CSV → CSV template**. Save as UTF-8, keeping phone numbers and postcodes as text. Provide company, address, suburb, state, postcode, contact and phone. Use Yes, No or blank for PalletJack and ForkliftOnSite. The last column holds standing instructions. Review up to 500 sites per batch. Fix any flagged row before confirming. The address index must return a unique exact match. Existing sites are protected. Use Preferences to set weekly hours.
3. Add two deliveries and one pickup. Review equipment, load and windows. Publish a run and print its sheet. Open **Driver PDA → Open driver view** in a second tab. Local mode shows every published run for the date. The legacy local simulation can record outcomes without evidence, so use the driver view for this exercise.
4. Select **Start run**, then **Arrive** on a consignment. Enter the receiver and sign or attach a photo. Select **Complete stop**. Wait for confirmation. Pickup receipts use the same flow. Each connote has its own outcome, even at a shared address.
5. Add a pickup to the active run in Dispatch. Verify the revised sequence before continuing. For a failed delivery, choose **Report failed stop**, a reason and a note such as “Friday 13:30 closing”. In Customers review the proposed time before saving. Rebook the failed job from Freight. After every outcome is recorded, choose **Returned to depot** at the depot.
6. In **Freight**, open the completed connote and choose **View proof**. Check receiver, timestamp, vehicle, driver and images. Failure notes appear on the job and customer site.

## Breaks and the run timeline

Runwise uses the original planned depot-to-depot duration for each run, including driving, service and waiting. A run over 330 minutes receives 15 minutes of rest. A run over 480 minutes also receives a 30-minute lunch. The first allowance cannot trigger lunch. Exactly 330 minutes receives no allowance and exactly 480 receives only the short break.

The planner prefers available waiting time or a completed visit within the preceding hour. Otherwise it reserves time in the long segment. Review the actual stopping location with dispatch. Overlap with waiting is counted once. The adjusted plan drives later ETAs, depot cutoff and vehicle turnaround checks. The digital and printed sheets list planned breaks. These are company planning preferences, with no assessment of fatigue compliance.

Publish or revise a run to send the schedule to the driver. Existing unmodified runs may lack a plan. Use **Start rest** or **Start lunch** when the break actually begins, then **End rest** or **End lunch** when work resumes. No action is recorded automatically as a completed break. The server timestamps each confirmed action. Record all outcomes before returning. Open **Run timeline** to review events, including failed jobs. Shared stops show individual connote outcomes. The timeline expands on return. Actual times use the displayed device time zone. The plan uses depot time.

## Rehearse with separate accounts

Apply the tracked migrations once. In Supabase mode, each driver registers and verifies their email without creating a company. An owner or manager adds them under **Users & permissions** with the Driver role. In **Drivers → Profile → Driver login**, link the correct email to the roster and save. Check the link on each pre-existing planning day. A new date inherits the saved defaults. Remove company membership promptly when access ends.

Use separate browser profiles. A single-company driver opens the driver view directly. Check that a second driver's run, unpublished jobs, other companies, team settings and stored images remain inaccessible. Only owners, managers and dispatchers can retrieve proofs in cloud mode. Pre-start entry still lives in the portal. There is no background location tracking, native app, offline submission queue or push notification.

## Recovery

- The visible driver page and idle dispatcher page check for changes about every ten seconds. Close dialogs, finish typing and clear selections to resume dispatcher refresh. Open the same date in both sessions. Coordinate edits to shared customer and fleet defaults across dates.
- For a failed dispatcher save, keep the tab open and download a recovery copy. Reconnect and try **Retry save** if offered. A conflict requires reloading and manually reconciling the changes against the latest record. Never overwrite a newer plan. The recovery JSON contains personal data and excludes proof images. It is not a database backup.
- For an unconfirmed driver action, refresh within the driver page and inspect the stop before submitting again. Keep unsent evidence on screen. Page reload or sign-out discards it. If the service stays unavailable, call dispatch and use the printed sheet. Reconcile every connote with the dispatcher before resuming.
- Before using real data, set retention and access rules for photos, signatures and customer records. Back up the full database including delivery_proofs. For SQLite stop writes and take a consistent database backup. Verify restoration to an isolated copy. For hosted PostgreSQL test a separate restore with roles, policies, memberships and proof counts. Do not roll an older writer onto an active pilot database.

## Go or pause

Run a supervised ten-day trial after HTTPS, restore testing and device checks. Track morning planning minutes, failed stops, duplicate visits, overtime, pickup completion and missing receipts against comparable prior days. Include a 50-stop van, unavailable vehicle, late pickup, driver change before departure, simultaneous edits and a network outage. Reconcile each day's totals against the existing process. Pause on any data exposure, missing confirmed outcome, unsafe assignment or double dispatch. Record device, time, run, connote and steps without copying personal data into issue reports. Obtain operations sign-off before wider rollout.
