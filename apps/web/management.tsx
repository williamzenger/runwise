import { portalRole } from "../../src/request.js";
import { Fragment, type ReactNode } from "react";
import { Info, Pencil, Check, Route } from "lucide-react";
import { Button } from "../../packages/ui/button";
import type { Plan } from "../../packages/validation/day";
import * as model from "../../src/model.js";
import { nextStep } from "../../src/setup.js";
import { due, driverInfo } from "../../src/staff.js";
import { cloud, date } from "../../src/workspace.js";
import { equipment } from "../../src/roster.js";
import { limits } from "../../src/fleet-import.js";
interface Vehicle {
  id: string;
  driver: string;
  prestart?: { condition?: string; notes?: string };
  defect?: boolean;
  rego?: string;
  trailer?: string;
  cap?: number;
  service?: string;
  expiry?: string;
  repairNotes?: string;
  odometer?: number;
  type: string;
  kg?: number;
  cube?: number;
  tl?: boolean;
  regular?: unknown;
}
interface Day extends Omit<Plan, "vehicles" | "customers" | "trailers"> {
  vehicles: Vehicle[];
  drivers: string[];
  leave: string[];
  orders: Plan["orders"];
  runs: Plan["runs"];
  off: string[];
  trailers: {
    id: string;
    body: string;
    rego: string;
    cap: number;
    off: boolean;
    service?: string;
    expiry?: string;
    repairNotes?: string;
  }[];
  customers?: {
    key: string;
    name: string;
    addr: string;
    sub: string;
    preference: string;
    person?: string;
    phone?: string;
    closed?: string[];
    closing: Record<string, string>;
    reports: { comment: string }[];
  }[];
}
function Row({ name, desc, children }: { name: string; desc: ReactNode; children: ReactNode }) {
  return (
    <div className="step wrap">
      <div className="grow">
        <b>{name}</b>
        <p>{desc}</p>
      </div>
      {children}
    </div>
  );
}
function Hint({ children }: { children: ReactNode }) {
  return (
    <div className="info row">
      <Info size={17} />
      <div>{children}</div>
    </div>
  );
}
function Action({ go, id, children }: { go: string; id: string | number; children: ReactNode }) {
  return (
    <Button size="sm" variant="outline" data-go={go} data-id={id}>
      {children}
    </Button>
  );
}
function Vehicles({ day }: { day: Day }) {
  return (
    <>
      <Hint>Use Assign to select a driver and, for prime movers, a trailer.</Hint>
      {!day.vehicles.length && (
        <div className="empty">
          <h3>Build your fleet</h3>
          <p>Start with one vehicle and driver. You can add more any time.</p>
        </div>
      )}
      {day.vehicles.map((vehicle) => {
        const v: Vehicle = equipment(day, vehicle);
        const runs = day.runs.filter((r) => r.v === v.id);
        const alerts = [due(v.expiry, date, "Rego"), due(v.service, date, "Service")].filter(
          Boolean,
        );
        const details = [
          v.repairNotes,
          v.rego,
          v.service && "Service " + v.service,
          v.odometer != null && v.odometer + " km",
          v.trailer,
          v.prestart?.condition || (v.defect ? "Defect • offline" : "Pre-start pending"),
          v.prestart?.notes,
          v.cap && v.cap + " PLT",
          v.tl && "Tail lift",
          v.kg && v.kg + " kg",
          v.cube && v.cube + " m³",
          limits.some((k) => !v[k as keyof Vehicle]) && "Some limits unset",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Row
            key={v.id}
            name={v.id}
            desc={
              <>
                {v.driver || "Unassigned"} · {v.type}
                <br />
                {details}
                {alerts.length > 0 && (
                  <>
                    <br />
                    <span className="tag red">{alerts.join(" · ")}</span>
                  </>
                )}
              </>
            }
          >
            {!runs.some((r) => r.lock || r.pub) && (
              <Action go="pair" id={v.id}>
                Assign
              </Action>
            )}
            <Action go="profile" id={v.id}>
              Profile
            </Action>
            {v.defect ? (
              <span className="tag red">Offline</span>
            ) : runs.length ? (
              <span className="tag blue">Allocated</span>
            ) : (
              <>
                <Action go="off" id={v.id}>
                  {day.off.includes(v.id) ? "Offline" : "Available"}
                </Action>
                <Action go="vehicleForm" id={v.id}>
                  <Pencil size={16} />
                  Edit
                </Action>
              </>
            )}
          </Row>
        );
      })}
    </>
  );
}
function Setup() {
  const { n, list } = nextStep();
  return (
    <>
      <div className="welcome">
        <div className="row">
          <Route size={24} />
          <strong>{n < 0 ? "Run sheet ready" : "Welcome to Runwise"}</strong>
        </div>
        <p>
          {n < 0
            ? "Print your published run sheet or export it to share with the driver."
            : cloud
              ? "Set up dispatch for your organisation."
              : "Start with your own data. Your work stays on this computer."}
        </p>
      </div>
      {(list as [boolean, string, string, string][]).map(([done, title, desc], i) => (
        <div key={title} className={"step " + (done ? "done" : n === i ? "current" : "")}>
          <span>{done ? <Check size={16} /> : i + 1}</span>
          <div>
            <b>{title}</b>
            <p>{desc}</p>
          </div>
        </div>
      ))}
    </>
  );
}
export function Management({ screen }: { screen: string }) {
  const d: Day = model.db;
  switch (screen) {
    case "guide":
      return <Setup />;
    case "vehicles":
      return <Vehicles day={d} />;
    case "drivers":
      return (
        <>
          <Action go="nav" id="vehicles">
            Vehicles
          </Action>
          {d.drivers.map((driver, i) => {
            const leave = d.leave.includes(driver);
            const { profile: p } = driverInfo(d, driver);
            const alert = due(p.expiry, date, "Licence");
            return (
              <Row
                key={driver}
                name={driver}
                desc={
                  <>
                    {[
                      leave
                        ? "On leave"
                        : d.vehicles.find((v) => v.driver === driver)?.id || "Available",
                      p.licence,
                      p.area,
                      p.phone,
                    ]
                      .filter(Boolean)
                      .join(" · ")}{" "}
                    {alert && <span className="tag red">{alert}</span>}
                  </>
                }
              >
                {portalRole !== "dispatcher" && (
                  <Action go="staffProfile" id={i}>
                    Profile
                  </Action>
                )}
                <Action go="leave" id={i}>
                  {leave ? "Return" : "On leave"}
                </Action>
              </Row>
            );
          })}
        </>
      );
    case "trailers":
      return (
        <>
          <Action go="nav" id="vehicles">
            Back to vehicles
          </Action>
          {d.trailers.map((t) => (
            <Row
              key={t.id}
              name={t.id + " · " + t.body}
              desc={[
                t.rego,
                t.expiry && "Rego " + t.expiry,
                t.service && "Service " + t.service,
                due(t.expiry, date, "Rego"),
                due(t.service, date, "Service"),
                t.repairNotes,
                t.cap + " PLT",
                d.vehicles.find((v) => v.trailer === t.id)?.id || "Unassigned",
                t.off ? "Offline" : "Available",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Action go="trailerEdit" id={t.id}>
                Edit
              </Action>
              <Action go="trailerStatus" id={t.id}>
                {t.off ? "Restore" : "Offline"}
              </Action>
            </Row>
          ))}
        </>
      );
    case "customers":
      return (
        <>
          <Hint>
            Closing times apply to this business and address every week. Review driver notes before
            setting a rule.
          </Hint>
          {d.customers?.map((c) => (
            <Row
              key={c.key}
              name={c.name}
              desc={[
                c.addr + ", " + c.sub,
                c.person,
                c.phone,
                c.preference,
                c.closed?.length && "Closed " + c.closed.join(", "),
                ...Object.entries(c.closing).map(([day, t]) => day + " before " + t),
                c.reports.at(-1)?.comment,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Action go="addSite" id={c.key}>
                Add address
              </Action>
              <Action go="client" id={c.key}>
                Preferences
              </Action>
            </Row>
          ))}
        </>
      );
    case "pda":
      return (
        <>
          <Hint>
            {cloud ? (
              "Link a Driver account in Drivers → Profile. Drivers sign in separately to record proof."
            ) : (
              <a className="blue" target="_blank" rel="noreferrer" href={"?driver=1&date=" + date}>
                Open driver view ↗
              </a>
            )}
          </Hint>
          {d.vehicles
            .filter((v) => v.driver)
            .map((v) => (
              <Fragment key={v.id}>
                <Row
                  name={v.driver}
                  desc={
                    v.id +
                    " · " +
                    (v.prestart?.condition || (v.defect ? "Defect • offline" : "Pre-start pending"))
                  }
                >
                  <Action go="pre" id={v.id}>
                    Pre-start
                  </Action>
                </Row>
                {d.runs
                  .filter((r) => r.pub && r.v === v.id)
                  .flatMap((r) =>
                    r.ids.map((id) => (
                      <Row
                        key={id}
                        name={id}
                        desc={model.orderById(id).name + " · " + model.runTitle(r)}
                      >
                        {model.orderById(id).completedAt ? (
                          <span className="tag green">Completed</span>
                        ) : model.orderById(id).failure ? (
                          <span className="tag red">Failed</span>
                        ) : (
                          <>
                            {cloud || model.orderById(id).arrived ? (
                              <span>Awaiting driver</span>
                            ) : (
                              <>
                                {" "}
                                <Action go="completeJob" id={id}>
                                  Complete
                                </Action>
                                <Action go="fail" id={id}>
                                  Report failure
                                </Action>
                              </>
                            )}
                          </>
                        )}
                      </Row>
                    )),
                  )}
              </Fragment>
            ))}
        </>
      );
    default:
      throw Error("Unknown management panel");
  }
}
