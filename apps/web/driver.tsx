import { useState, useRef, useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { driverView, Command } from "../api/pilot";
import { apiFetch } from "../../src/request.js";
import { date } from "../../src/workspace.js";
import { formatTime } from "../../src/utils.js";
type Runs = ReturnType<typeof driverView>;
type Action = Omit<typeof Command._output, "run" | "version" | "driver" | "vehicle">;
function Evidence({ send, busy }: { send: (a: Action) => void; busy: boolean }) {
  const pad = useRef<HTMLCanvasElement>(null);
  const [signed, sign] = useState(false),
    [photo, setPhoto] = useState<string>(),
    [reading, setReading] = useState(false),
    [error, warn] = useState("");
  return (
    <fieldset disabled={busy || reading}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send({
            action: "complete",
            receiver: String(new FormData(e.currentTarget).get("receiver")).trim(),
            signature: signed ? pad.current!.toDataURL() : undefined,
            photo,
          });
        }}
      >
        <label>
          Received by
          <input className="inp" name="receiver" required pattern=".*\S.*" maxLength={100} />
        </label>
        <p>Sign below or attach a photo</p>
        <canvas
          ref={pad}
          width={540}
          height={180}
          onPointerDown={(e) => {
            const c = e.currentTarget;
            c.setPointerCapture(e.pointerId);
            const ctx = c.getContext("2d")!;
            ctx.beginPath();
            ctx.lineWidth = 3;
            ctx.moveTo(
              (e.nativeEvent.offsetX * 540) / c.clientWidth,
              (e.nativeEvent.offsetY * 180) / c.clientHeight,
            );
          }}
          onPointerMove={(e) => {
            const c = e.currentTarget;
            if (!c.hasPointerCapture(e.pointerId)) return;
            const ctx = c.getContext("2d")!;
            ctx.lineTo(
              (e.nativeEvent.offsetX * 540) / c.clientWidth,
              (e.nativeEvent.offsetY * 180) / c.clientHeight,
            );
            ctx.stroke();
            sign(true);
          }}
        />
        <button
          type="button"
          onClick={() => {
            pad.current!.getContext("2d")!.clearRect(0, 0, 540, 180);
            sign(false);
          }}
        >
          Clear signature
        </button>
        <input
          aria-label="Proof photo"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            setPhoto(undefined);
            warn("");
            if (!f) return;
            setReading(true);
            try {
              if (f.size > 15000000) throw Error();
              const bitmap = await createImageBitmap(f),
                canvas = document.createElement("canvas"),
                factor = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
              canvas.width = Math.round(bitmap.width * factor);
              canvas.height = Math.round(bitmap.height * factor);
              canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              bitmap.close();
              const image = canvas.toDataURL("image/jpeg", 0.72);
              if (image.length > 400000) throw Error();
              setPhoto(image);
            } catch {
              warn("Select a smaller JPEG or PNG.");
            } finally {
              setReading(false);
            }
          }}
        />
        {photo && <img width="150" src={photo} alt="Proof preview" />}
        {error}
        <button className="primary" disabled={!signed && !photo}>
          Complete stop
        </button>
      </form>
      <details>
        <summary>Report failed stop</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            send({
              action: "fail",
              reason: form.get("reason") as Action["reason"],
              comment: String(form.get("comment")),
            });
          }}
        >
          <select aria-label="Reason" className="inp" name="reason">
            {["Site closed", "No answer", "No access", "Damaged freight", "Other"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <textarea
            className="inp"
            name="comment"
            placeholder="What happened?"
            required
            maxLength={600}
          />
          <button>Submit failure</button>
        </form>
      </details>
    </fieldset>
  );
}
const clock = new Intl.DateTimeFormat("en-AU", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const stamp = (at: string) => clock.format(new Date(at));
function Timeline({ run: r }: { run: Runs[number] }) {
  const events: { at: string; label: string }[] = [];
  const add = (at: string | undefined, label: string) => {
    if (at && Number.isFinite(Date.parse(at))) events.push({ at, label });
  };
  add(r.started, "Departed depot");
  for (const j of r.jobs) {
    const site = "Stop " + j.stop + " · " + j.name + " · " + j.id;
    add(j.arrived, "Arrived · " + site);
    add(j.completedAt, (j.kind === "Pickup" ? "Collected" : "Delivered") + " · " + site);
    add(j.failedAt, "Failed · " + site);
  }
  for (const p of r.pauses) {
    add(p.from, p.kind + " started");
    if (p.until)
      add(
        p.until,
        p.kind +
          " ended · " +
          Math.floor((Date.parse(p.until) - Date.parse(p.from)) / 60000) +
          " min",
      );
  }
  add(r.returned, "Returned to depot");
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const elapsed =
    r.started && r.returned
      ? Math.round((Date.parse(r.returned) - Date.parse(r.started)) / 60000)
      : null;
  return (
    <article className="runTimeline">
      <h2>
        Run timeline{" "}
        {elapsed !== null && (
          <strong>
            {" "}
            · {Math.floor(elapsed / 60)}h {elapsed % 60}m
          </strong>
        )}
      </h2>
      {r.schedule && (
        <div className="planned">
          <b>Plan · Depot time</b>
          {r.schedule.breaks.map((b) => (
            <div key={b.kind}>
              {formatTime(b.at)} – {formatTime(b.at + b.minutes)} · {b.kind} ({b.minutes} min)
            </div>
          ))}
          <div>{formatTime(r.schedule.back)} · Depot ETA</div>
        </div>
      )}
      {events.length > 0 && (
        <>
          <small>Actual · {clock.resolvedOptions().timeZone}</small>
          <details open={!!r.returned || events.length <= 4}>
            <summary>
              {events.length} events · {events.at(-1)?.label}
            </summary>
            <ol>
              {events.map(({ at, label }, i) => (
                <li key={at + label}>
                  <time dateTime={at}>
                    {stamp(at)}
                    {(!i ||
                      new Date(events[i - 1].at).toDateString() !==
                        new Date(at).toDateString()) && (
                      <small>
                        {new Date(at).toLocaleDateString("en-AU", {
                          day: "numeric",
                          month: "short",
                        })}
                      </small>
                    )}
                  </time>
                  <span>{label}</span>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
    </article>
  );
}
export function Driver({ client }: { client?: SupabaseClient }) {
  const [runs, setRuns] = useState<Runs>(),
    [error, warn] = useState(""),
    [busy, setBusy] = useState(false);
  const active = useRef(0),
    sequence = useRef(0);
  async function sync(run?: Runs[number], action?: Action) {
    if (active.current && !action) return;
    const request = ++sequence.current;
    active.current = request;
    if (action) setBusy(true);
    try {
      const res = await apiFetch("/api/driver/" + date, {
        signal: AbortSignal.timeout(15000),
        ...(action && run
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                run: run.run,
                vehicle: run.vehicle,
                driver: run.driver,
                version: run.version,
                ...action,
              }),
            }
          : {}),
      });
      if (!res.ok) {
        if (request === active.current && [401, 403].includes(res.status)) setRuns([]);
        throw Error();
      }
      const result = await res.json();
      if (request !== active.current) return;
      setRuns(result);
      if (action) warn("");
    } catch {
      if (request !== active.current) return;
      warn(
        action
          ? "Update unconfirmed. Refresh and check stop status before retrying."
          : "Unable to sync. Check your connection and refresh.",
      );
    } finally {
      if (request === active.current) {
        active.current = 0;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    void sync();
    const timer = setInterval(() => {
      if (!document.hidden) void sync();
    }, 10000);
    return () => clearInterval(timer);
  }, []);
  return (
    <main className="driverShell">
      <div>
        <header>
          <strong>Runwise / Driver</strong>
          {client ? (
            <button
              onClick={async () => {
                await client.auth.signOut({ scope: "local" });
                location.replace("/Runwise.html");
              }}
            >
              Sign out
            </button>
          ) : (
            <a href={"?date=" + date}>Dispatcher</a>
          )}
        </header>
        <input
          type="date"
          value={date}
          disabled={busy}
          onChange={(e) => {
            if (e.target.value) location.assign("?driver=1&date=" + e.target.value);
          }}
        />
        <button
          disabled={busy}
          onClick={() => {
            warn("");
            void sync();
          }}
        >
          Refresh
        </button>
        {error && <p role="alert">{error}</p>}
        {!runs ? (
          <p>Checking runs…</p>
        ) : !runs.length ? (
          <article>No published runs assigned for this date.</article>
        ) : (
          runs.map((r) => {
            const last = r.pauses.at(-1),
              paused = !!last && !last.until;
            const send = (a: Action) => void sync(r, a);
            return (
              <section key={r.run}>
                <header>
                  <h2>
                    Run {r.run} · {r.vehicle}
                  </h2>
                  <span>{r.driver}</span>
                </header>
                <p>
                  {String(Math.floor(r.start / 60)).padStart(2, "0")}:
                  {String(r.start % 60).padStart(2, "0")} ·{" "}
                  {r.jobs.filter((j) => j.completedAt || j.failed).length} / {r.jobs.length} jobs ·{" "}
                  {r.returned ? "Returned" : r.started ? "In transit" : "Ready"}
                </p>
                {(r.started || r.schedule) && <Timeline run={r} />}
                {r.started && !r.returned && (
                  <div className="pauseControls">
                    {paused ? (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => send({ action: "resume" })}
                      >
                        End {last.kind.toLowerCase()} · started {stamp(last.from)}
                      </button>
                    ) : (
                      <>
                        <button disabled={busy} onClick={() => send({ action: "rest" })}>
                          Start rest · 15 min
                        </button>
                        <button disabled={busy} onClick={() => send({ action: "lunch" })}>
                          Start lunch · 30 min
                        </button>
                      </>
                    )}
                  </div>
                )}
                {!r.started && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => send({ action: "start" })}
                  >
                    Start run
                  </button>
                )}
                {!r.returned &&
                  r.jobs.map((j) => {
                    const address = [j.addr, j.sub, j.state, j.postcode].filter(Boolean).join(" ");
                    return (
                      <article key={j.id}>
                        <strong>
                          Stop {j.stop} · {j.kind} · {j.id}
                        </strong>
                        <h2>{j.name}</h2>
                        <a
                          href={
                            "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" +
                            encodeURIComponent(address + ", Australia")
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          Navigate · {address}
                        </a>
                        <p>
                          <a href={"tel:" + j.phone}>
                            {j.person} {j.phone}
                          </a>
                        </p>
                        <p>
                          {j.items
                            .map((x) => x.q + " × " + x.type + " (" + x.kg + " kg)")
                            .join(" · ")}
                        </p>
                        <b>
                          {[
                            j.pj && "Pallet jack",
                            j.forklift && "Forklift on site",
                            j.ov && "Oversize",
                            j.start && "From " + j.start,
                            j.end && "By " + j.end,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </b>
                        <p>
                          {j.preference} {j.note}
                        </p>
                        {j.arrived && <p>Arrived · {stamp(j.arrived)}</p>}
                        {j.completedAt ? (
                          "Completed · " + stamp(j.completedAt)
                        ) : j.failed ? (
                          "Failed" + (j.failedAt ? " · " + stamp(j.failedAt) : "")
                        ) : r.started && !r.returned ? (
                          j.arrived ? (
                            <Evidence
                              busy={busy || paused}
                              send={(a) => send({ ...a, id: j.id })}
                            />
                          ) : (
                            <button
                              disabled={busy || paused}
                              className="primary"
                              onClick={() => send({ action: "arrive", id: j.id })}
                            >
                              Arrive
                            </button>
                          )
                        ) : null}
                      </article>
                    );
                  })}
                {r.started && !r.returned && (
                  <button
                    className="primary"
                    disabled={busy || paused || r.jobs.some((j) => !j.completedAt && !j.failed)}
                    onClick={() => send({ action: "return" })}
                  >
                    Returned to depot
                  </button>
                )}
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}
