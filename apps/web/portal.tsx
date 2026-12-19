import { Team, roles } from "./access";
import { portalRole } from "../../src/request.js";
import { Booking, Depot, type FormData } from "./forms";
import { Management } from "./management";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CalendarDays,
  ClipboardList,
  ListOrdered,
  Package,
  Route,
  Truck,
  Users,
  UserRound,
  Warehouse,
  Pencil,
  Plus,
  Upload,
  Undo2,
  Sparkles,
  Send,
  X,
  LogOut,
} from "lucide-react";
import DOMPurify from "dompurify";
import { ui } from "../../src/state.js";
import * as model from "../../src/model.js";
import { planningDay } from "../../src/utils.js";
import { due } from "../../src/staff.js";
import { date, status, setupComplete, useCloud } from "../../src/workspace.js";
import { nextStep } from "../../src/setup.js";
import { installView } from "../../src/view.js";
import { Dispatch } from "./dispatch";
import { Button } from "../../packages/ui/button";
import { Freight } from "./freight";
const links = [
  ["freight", "Freight", Package],
  ["dispatch", "Dispatch", Route],
  ["vehicles", "Vehicles", Truck],
  ["drivers", "Drivers", Users],
  ["customers", "Customers", Users],
  ["pda", "Driver PDA", ClipboardList],
  ["calendar", "Planning days", CalendarDays],
] as const;
function Sidebar({ client }: { client?: SupabaseClient }) {
  const {
    db,
    depot,
  }: {
    db: {
      company?: string;
      dispatcher?: string;
      depot?: unknown;
      vehicles?: { expiry?: string; service?: string; defect?: boolean }[];
      trailers?: { expiry?: string; service?: string; defect?: boolean }[];
      staff?: { expiry?: string }[];
      customers?: { reports: { confirmed: boolean }[] }[];
    };
    depot: { sub: string; state?: string; postcode?: string };
  } = model;
  const guide = nextStep();
  const fleetDue = [...(db.vehicles || []), ...(db.trailers || [])].filter(
    (x) => x.defect || due(x.expiry, date, "Rego") || due(x.service, date, "Service"),
  ).length;
  const driverDue = (db.staff || []).filter((x) => due(x.expiry, date, "Licence")).length;
  const pending = db.customers?.filter(
    (c: { reports: { confirmed: boolean }[] }) => c.reports.at(-1) && !c.reports.at(-1)?.confirmed,
  ).length;
  return (
    <aside className="column">
      <div className="row logo">
        <svg width="36" height="35" viewBox="0 0 38 36">
          <path d="M1 4h23c14 0 16 18 3 21l7 8H22L10 18h13c4 0 4-6 0-6H7Z" fill="#205ff2" />
          <path d="M2 15h7l6 8-7 10H0l7-10z" fill="#49a3ff" />
        </svg>
        <span>Runwise</span>
      </div>
      <button className="depot" data-go="depot" title="Edit Depot">
        <span>
          <Warehouse size={18} />
        </span>
        <span className="grow ell">
          {db.depot ? depot.sub : "Set up"} Depot
          <small>
            {db.depot
              ? [db.company, depot.state || "QLD", depot.postcode].filter(Boolean).join(" · ")
              : "Australia"}
          </small>
        </span>
        <Pencil size={15} />
      </button>
      <h4>Workspace</h4>
      {links.flatMap(([id, name, Icon]) => [
        id === "vehicles" ? (
          <div key="divider">
            <div className="navDivider" />
            <h4>Management</h4>
          </div>
        ) : null,
        <button
          key={id}
          className={"nav " + (ui.page === id ? "active" : "")}
          title={name}
          data-go="nav"
          data-id={id}
        >
          <Icon className="ic" size={19} />
          <span>{name}</span>
          {id === "vehicles" && fleetDue > 0 && (
            <span className="count" title="Maintenance, rego or defect">
              {fleetDue}
            </span>
          )}
          {id === "drivers" && driverDue > 0 && (
            <span className="count" title="Licence expiry">
              {driverDue}
            </span>
          )}
          {id === "customers" && !!pending && <span className="count">{pending}</span>}
        </button>,
      ])}
      <Team />
      <div className="grow" />
      <div className="navDivider" />
      {!setupComplete && guide.n >= 0 && (
        <button className="nav guideLink" data-go="guide" title="First dispatch">
          <ListOrdered size={18} />
          <span>{guide.label}</span>
        </button>
      )}
      <div className="user row">
        <span className="avatar">
          <UserRound size={18} />
        </span>
        <div className="grow ell">
          <b>{roles[portalRole] || db.dispatcher || "Dispatcher"}</b>
          <small className="ell" style={{ display: "block" }}>
            {db.company || "Local workspace"}
          </small>
        </div>
        {client && (
          <button
            title="Sign out"
            onClick={async () => {
              await client.auth.signOut();
              sessionStorage.removeItem("runwise.org");
              location.reload();
            }}
          >
            <LogOut size={16} />
          </button>
        )}
      </div>
    </aside>
  );
}
function Header() {
  const dispatch = ui.page === "dispatch";
  return (
    <header className="top between">
      <div className="row">
        <h1>{dispatch ? "Dispatch" : "Freight"}</h1>
        <span className="sep" />
        <div className="date row">
          <CalendarDays size={16} />
          {planningDay}
        </div>
        <span id="saveStatus" className="demo tag blue">
          {status()}
        </span>
      </div>
      <div className="row">
        {!!ui.hist.length && (
          <button className="sq plain" title="Undo last change" data-go="undo">
            <Undo2 size={17} />
          </button>
        )}
        {dispatch ? (
          <>
            <Button
              data-go="review"
              variant="outline"
              disabled={
                !model.db.runs.some((r: { ids: string[]; pub?: boolean }) => r.ids.length && !r.pub)
              }
            >
              <Send size={16} />
              Review &amp; publish
            </Button>
            <Button data-go="optimise">
              <Sparkles size={16} />
              Optimise
            </Button>
          </>
        ) : (
          <>
            <Button data-go="import" variant="outline">
              <Upload size={16} />
              Import
            </Button>
            <Button data-go="new">
              <Plus size={16} />
              Add freight
            </Button>
          </>
        )}
      </div>
    </header>
  );
}
const markup = (s: string) => ({
  __html: DOMPurify.sanitize(
    s.replace(
      / (id|for)="(name|body|title|action|method|length|target|submit|reset|dir|location|status|hidden|start|end)"/g,
      ' $1="rw-$2"',
    ),
    { ADD_ATTR: ["target"] },
  ),
});
type DialogProps = {
  title: string;
  body: string;
  foot: string;
  cls: string;
  sub: string;
  screen?: string;
  value: FormData;
};
function Dialog({ title, body, foot, cls, sub, screen, value }: DialogProps) {
  return (
    <div className="shade">
      <div role="dialog" aria-modal="true" className={"dialog column " + cls}>
        <div className="between modalhead">
          <div>
            <h2 dangerouslySetInnerHTML={markup(title)} />
            {sub && <div className="muted small" dangerouslySetInnerHTML={markup(sub)} />}
          </div>
          <button className="sq plain" title="Close" aria-label="Close" data-go="close">
            <X size={17} />
          </button>
        </div>
        {screen ? (
          <div className="modalbody scroll">
            {screen === "booking" ? (
              <Booking value={value} />
            ) : screen === "depot" ? (
              <Depot value={value} />
            ) : (
              <Management screen={screen} />
            )}
            <div id="err" role="alert" />
          </div>
        ) : (
          <div
            className="modalbody scroll"
            dangerouslySetInnerHTML={markup(body + '<div id="err" role="alert"></div>')}
          />
        )}
        {foot && <div className="row footer wrap" dangerouslySetInnerHTML={markup(foot)} />}
      </div>
    </div>
  );
}
export function mount(root: Root, client?: SupabaseClient) {
  if (client) useCloud();
  const overlay = createRoot(document.getElementById("overlay")!);
  let version = 0;
  installView({
    render: () =>
      flushSync(() =>
        root.render(
          <>
            <Sidebar client={client} />
            <main className="column">
              <Header />
              {ui.page === "dispatch" ? <Dispatch key={++version} /> : <Freight key={++version} />}
            </main>
          </>,
        ),
      ),
    modal: (props: DialogProps) =>
      flushSync(() => overlay.render(<Dialog key={++version} {...props} />)),
    close: () => flushSync(() => overlay.render(null)),
  });
}
