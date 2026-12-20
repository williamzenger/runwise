import { useReactTable, getCoreRowModel, flexRender, type ColumnDef } from "@tanstack/react-table";
import {
  Search,
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Truck,
  Download,
  Inbox,
} from "lucide-react";
import { ui } from "../../src/state.js";
import { assigned, freightSummary } from "../../src/model.js";
import { flags, windowLabel } from "../../src/dom.js";
import { assignmentStatus } from "../../src/runs.js";
import { filtered, selectable } from "../../src/filters.js";
import { freightRows } from "../../src/freight.js";
import { formatNumber } from "../../src/utils.js";
import { Button } from "../../packages/ui/button";
import type { Plan } from "../../packages/validation/day";
import DOMPurify from "dompurify";
type Job = Plan["orders"][number];
const html = (value: string) => ({ __html: DOMPurify.sanitize(value) });
function Pick({ job }: { job?: Job }) {
  return (
    <input
      type="checkbox"
      aria-label={"Select " + (job?.id || "all visible")}
      data-pick={job?.id || ""}
      id={job ? undefined : "allPick"}
      defaultChecked={job ? ui.picked.has(job.id) : false}
      disabled={job ? !selectable(job) : false}
    />
  );
}
const columns: ColumnDef<Job>[] = [
  { id: "select", header: () => <Pick />, cell: (c) => <Pick job={c.row.original} /> },
  { id: "id", header: "Connote", cell: (c) => <b className="blue">{c.row.original.id}</b> },
  {
    id: "name",
    header: "Consignee",
    cell: ({ row: { original: o } }) => (
      <>
        <b className="ell" style={{ display: "block", maxWidth: 190 }}>
          {o.name}
        </b>
        <small>{o.addr}</small>
      </>
    ),
  },
  {
    id: "sub",
    header: "Suburb",
    cell: ({ row: { original: o } }) => (
      <>
        {o.sub}
        {!!o.state && <small>{[o.state, o.postcode].filter(Boolean).join(" ")}</small>}
      </>
    ),
  },
  {
    id: "freight",
    header: "Freight",
    cell: ({ row: { original: o } }) => (
      <>
        <b>{freightSummary(o)}</b>
        <div
          className="row g4"
          dangerouslySetInnerHTML={html(
            (o.kind === "Delivery" ? '<span class="tag blue">Delivery</span>' : "") + flags(o),
          )}
        />
      </>
    ),
  },
  { id: "kg", header: "Weight", cell: (c) => formatNumber(c.row.original.kg) + " kg" },
  { id: "start", header: "Window", cell: (c) => windowLabel(c.row.original) },
  {
    id: "run",
    header: "Run",
    cell: (c) => {
      const r = assigned(c.row.original.id);
      return r ? (
        <button className="row g4" data-go="showrun" data-id={r.id}>
          <span className="dot" style={{ color: r.color }} />
          {r.v}
        </button>
      ) : (
        "—"
      );
    },
  },
  {
    id: "status",
    header: "Status",
    cell: (c) => {
      const status = assignmentStatus(c.row.original);
      return (
        <span
          className={
            "tag " +
            (["Failed", "Cancelled"].includes(status)
              ? "red"
              : ["Published", "Completed"].includes(status)
                ? "green"
                : status === "Assigned"
                  ? "blue"
                  : "")
          }
        >
          {status === "Published" && c.row.original.arrived ? "Arrived" : status}
        </span>
      );
    },
  },
  { id: "detail", header: () => null, cell: () => <ChevronRight size={15} /> },
];
export function Freight() {
  const all: Job[] = filtered(),
    list: Job[] = freightRows(all);
  const pages = Math.ceil(list.length / 20) || 1;
  ui.pg = Math.max(0, Math.min(ui.pg, pages - 1));
  const table = useReactTable({
    columns,
    data: list.slice(ui.pg * 20, ui.pg * 20 + 20),
    getCoreRowModel: getCoreRowModel(),
  });
  const filters = Object.keys(ui.filter).length;
  const kind = (ui.filter as { kind?: string }).kind || "Both";
  return (
    <div className="freight column grow">
      <div className="freightHead between wrap">
        <div className="tabs scroll">
          {["All", "Unassigned", "Assigned", "Published", "Failed", "Completed", "Cancelled"].map(
            (t) => (
              <button
                key={t}
                className={"tab " + (ui.tab === t ? "on" : "")}
                data-go="tab"
                data-id={t}
              >
                {t}
                <span className="count">
                  {all.filter((o) => t === "All" || assignmentStatus(o) === t).length}
                </span>
              </button>
            ),
          )}
        </div>
        <div className="taskTypes" role="group" aria-label="Task type">
          {["Both", "Pickup", "Delivery"].map((t) => (
            <Button
              key={t}
              data-go="taskType"
              data-id={t}
              variant="outline"
              size="sm"
              aria-pressed={kind === t}
            >
              {t}
            </Button>
          ))}
        </div>
      </div>
      <div className="tablebox column grow">
        <div className="between tools wrap">
          <div className="row grow">
            <label className="ctrl grow">
              <Search size={17} />
              <input
                id="search"
                type="search"
                autoComplete="off"
                placeholder="Search connote, customer, suburb…"
                defaultValue={ui.q}
              />
            </label>
            <Button data-go="filters" variant={filters ? "default" : "outline"}>
              <SlidersHorizontal size={16} />
              Filters{filters ? " (" + filters + ")" : ""}
            </Button>
            {!!filters && (
              <Button data-go="clear" variant="ghost">
                Clear
              </Button>
            )}
          </div>
          <div className="row">
            {ui.picked.size ? (
              <>
                <b className="small blue">{ui.picked.size} selected</b>
                <Button data-go="assign">
                  <Truck size={16} />
                  Assign to run
                </Button>
              </>
            ) : (
              <Button variant="outline" data-go="export">
                <Download size={16} />
                Export
              </Button>
            )}
          </div>
        </div>
        <div className="scroll grow" data-scroll="table">
          <table>
            <thead>
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>
                  {g.headers.map((h) => {
                    const active = h.id === ui.sort,
                      Icon = active ? (ui.dir > 0 ? ArrowUp : ArrowDown) : ChevronsUpDown,
                      label = h.column.columnDef.header;
                    return (
                      <th
                        key={h.id}
                        aria-sort={active ? (ui.dir > 0 ? "ascending" : "descending") : undefined}
                      >
                        {typeof label === "string" ? (
                          <button className="row g4" data-go="sort" data-id={h.id}>
                            {label}
                            <Icon size={13} />
                          </button>
                        ) : (
                          flexRender(label, h.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <tr
                  key={r.original.id}
                  data-go="detail"
                  data-id={r.original.id}
                  className={ui.picked.has(r.original.id) ? "chosen" : ""}
                >
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && (
            <div className="empty">
              <Inbox size={33} />
              <h3>No matching consignments</h3>
              <p>
                <Button data-go="clear" variant="outline" size="sm">
                  Clear filters
                </Button>
              </p>
            </div>
          )}
        </div>
        <div className="between panelfoot muted">
          <span>
            {list.length ? ui.pg * 20 + 1 : 0}–{Math.min(ui.pg * 20 + 20, list.length)} of{" "}
            {list.length} consignments
          </span>
          <div className="row">
            Page {ui.pg + 1} of {pages}
            <button className="sq plain" data-go="prev" title="Previous page">
              <ChevronLeft size={17} />
            </button>
            <button className="sq plain" data-go="next" title="Next page">
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
