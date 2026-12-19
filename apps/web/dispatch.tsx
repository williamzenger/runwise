import { Fragment } from "react";
import {
  Plus,
  Search,
  SlidersHorizontal,
  Layers,
  ChevronDown,
  Info,
  Maximize2,
  Warehouse,
  Package,
  LocateFixed,
  Minus,
  Truck,
} from "lucide-react";
import DOMPurify from "dompurify";
import { Button } from "../../packages/ui/button";
import { ui } from "../../src/state.js";
import { assigned, runById, runTitle } from "../../src/model.js";
import * as model from "../../src/model.js";
import { unavailable } from "../../src/roster.js";
import { calc } from "../../src/runs.js";
import { fleet } from "../../src/fleet.js";
import { card, loose } from "../../src/dispatch.js";
import type { Plan } from "../../packages/validation/day";
function MapPanel() {
  return (
    <div className="map">
      <div id="canvas" />
      <div id="tileStatus" />
      {["left", "right"].map((side) => (
        <div
          key={side}
          className="split"
          data-resize={side}
          title="Drag to resize · double-click to reset"
        />
      ))}
      <div className="maptools between">
        <Button variant="outline" data-go="layers">
          <Layers size={16} />
          {ui.focusRun ? runTitle(runById(ui.focusRun)) : "All runs"}
          <ChevronDown size={14} />
        </Button>
        <div className="row">
          <button className="sq map-expand" data-go="dataInfo" title="Road data & ETA assumptions">
            <Info size={17} />
          </button>
          <button data-go="big" className="sq map-expand" title="Expand map">
            <Maximize2 size={17} />
          </button>
        </div>
      </div>
      <div className="legend row">
        <span className="row">
          <Warehouse size={14} />
          Depot
        </span>
        <span className="row">
          <Package size={13} />
          Unassigned
        </span>
      </div>
      <div className="column zoom">
        {(
          [
            ["fit", "Fit map", LocateFixed],
            ["in", "Zoom in", Plus],
            ["out", "Zoom out", Minus],
          ] as const
        ).map(([a, t, I]) => (
          <button key={a} className="sq plain" title={t} aria-label={t} data-go={a}>
            <I size={17} />
          </button>
        ))}
      </div>
      <div className="mapnote">
        <button data-go="dataInfo">Road estimates</button> · ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          OpenStreetMap contributors
        </a>
      </div>
      <div id="scale" />
    </div>
  );
}
function Unassigned({ count }: { count: number }) {
  return (
    <div className="left column">
      <div className="panelhead column">
        <div className="between">
          <div className="row">
            <h2>Unassigned</h2>
            <span className="count">{count}</span>
          </div>
          <button data-go="new" className="sq plain" title="Add freight">
            <Plus size={17} />
          </button>
        </div>
        <div className="row">
          <label className="ctrl grow">
            <Search size={17} />
            <input
              id="search"
              type="search"
              autoComplete="off"
              placeholder="Search freight…"
              defaultValue={ui.q}
            />
          </label>
          <button
            data-go="filters"
            title="Filter freight"
            className={"sq " + (Object.keys(ui.filter).length ? "primary" : "")}
          >
            <SlidersHorizontal size={17} />
          </button>
        </div>
      </div>
      <div
        className="scroll grow"
        data-scroll="left"
        dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(loose()) }}
      />
      <div className="panelfoot between">
        <label className="check">
          <input type="checkbox" data-pick="" id="allPick" />
          {ui.picked.size ? ui.picked.size + " selected" : "Select all"}
        </label>
        <Button
          data-go="assign"
          disabled={!ui.picked.size}
          variant={ui.picked.size ? "default" : "outline"}
          size="sm"
        >
          {ui.picked.size ? "Assign selected" : "Assign"}
        </Button>
      </div>
    </div>
  );
}
function Runs({ day }: { day: Plan }) {
  const published = ui.runTab === "Published";
  const runs = day.runs.filter((r) => !!r.pub === published);
  const results = runs.map((r) => calc(r));
  const metrics = [
    [results.reduce((a, c) => a + c.stops.length, 0), "Stops"],
    [(results.reduce((a, c) => a + c.metres, 0) / 1000).toFixed(1), "Total km"],
    [
      new Set(runs.map((r) => r.v)).size +
        "/" +
        fleet.filter((v) => !day.off.includes(v.id) && !unavailable(day, v)).length,
      "Vehicles",
    ],
  ];
  return (
    <div className="right column">
      <div className="panelhead column">
        <div className="between">
          <div className="row">
            <h2>Runs</h2>
            <span className="count">{day.runs.length}</span>
          </div>
          <Button data-go="newrun" variant="outline" size="sm">
            <Plus size={16} />
            New run
          </Button>
        </div>
        <div className="tabs">
          {["Draft", "Published"].map((t) => (
            <button
              key={t}
              className={"tab " + (t === ui.runTab ? "on" : "")}
              data-go="tab"
              data-id={t}
            >
              {t}
              <span className="count">
                {day.runs.filter((r) => !!r.pub === (t === "Published")).length}
              </span>
            </button>
          ))}
        </div>
      </div>
      {published && runs.length > 0 && (
        <div className="dropHint">
          Drop jobs here on a run. Check freight is on board and share the revised sheet.
        </div>
      )}
      {runs.length ? (
        <div
          className="cards grow scroll"
          data-scroll="cards"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(runs.map(card).join("")) }}
        />
      ) : (
        <div className="cards grow scroll" data-scroll="cards">
          <div className="empty">
            <Truck size={33} />
            <h3>No {ui.runTab.toLowerCase()} runs</h3>
            <p>
              {published ? (
                "Published run sheets will appear here."
              ) : (
                <Button data-go="newrun" variant="outline" size="sm">
                  <Plus size={16} />
                  New run
                </Button>
              )}
            </p>
          </div>
        </div>
      )}
      <div className="panelfoot row">
        {metrics.map(([value, label], i) => (
          <Fragment key={label}>
            {i > 0 && <span className="sep" />}
            <div className="metric">
              {value}
              <small>{label}</small>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
export function Dispatch() {
  const day: Plan = model.db;
  return (
    <>
      <div className="mobileOnly tabs">
        {["freight", "map", "runs"].map((t) => (
          <Button
            size="sm"
            key={t}
            variant={ui.mobile === t ? "default" : "ghost"}
            data-go="mobile"
            data-id={t}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </Button>
        ))}
      </div>
      <div className={"board show-" + ui.mobile}>
        <Unassigned count={day.orders.filter((o) => !o.cancelled && !assigned(o.id)).length} />
        <MapPanel />
        <Runs day={day} />
      </div>
    </>
  );
}
