import { Plus, Info, X } from "lucide-react";
import { Button } from "../../packages/ui/button";
import { types } from "../../src/fleet.js";
import { formatTime, planningDay } from "../../src/utils.js";
import { ui } from "../../src/state.js";
type Address = { addr?: string; sub?: string; state?: string; postcode?: string };
type Item = { type: string; q: number; kg: number; l: number; w: number; h: number };
export type FormData = Address & {
  company?: string;
  dispatcher?: string;
  canChange: boolean;
  vehicles: number;
  count: number;
  kind: string;
  items: Item[];
  name?: string;
  phone?: string;
  person?: string;
  start?: string;
  end?: string;
  note?: string;
  forklift?: boolean;
  pj?: boolean;
  tl?: boolean;
  ov?: boolean;
};
function Combo({
  id,
  label,
  value,
  hint,
}: {
  id: string;
  label: string;
  value?: string;
  hint: string;
}) {
  return (
    <div className="lookup">
      <label className="field" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="inp"
        autoComplete="off"
        placeholder={hint}
        defaultValue={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="false"
        aria-controls={id + "List"}
      />
      <div role="listbox" hidden className="suggestions" id={id + "List"} />
    </div>
  );
}
function AddressFields({ value }: { value: Address }) {
  return (
    <div className="locationFields">
      <Combo
        id="addr"
        label="Street address"
        value={value.addr}
        hint="Start typing a number and street, or paste the full address"
      />
      <div className="locality">
        <Combo id="sub" label="Suburb" value={value.sub} hint="Suburb or postcode" />
        <label className="field">
          State
          <input
            id="state"
            className="inp"
            readOnly
            defaultValue={value.state}
            placeholder="State"
          />
        </label>
        <label className="field">
          Postcode
          <input
            id="postcode"
            className="inp"
            readOnly
            defaultValue={value.postcode}
            placeholder="Postcode"
          />
        </label>
      </div>
      <div className="small muted" role="status" id="locationStatus" />
    </div>
  );
}
export function Depot({ value: v }: { value: FormData }) {
  return (
    <>
      <p>Start and end point for every run · depot local time</p>
      <br />
      <div className="formgrid">
        <Combo id="company" label="Company" value={v.company} hint="Search business or depot" />
        <label className="field">
          Dispatcher
          <input
            className="inp"
            id="dispatcher"
            defaultValue={v.dispatcher}
            placeholder="Your name"
          />
        </label>
        <AddressFields value={v} />
      </div>
      <br />
      <div className="info row">
        <Info size={17} />
        <div>
          {v.canChange
            ? "Updating the depot recalculates driving distances and ETAs for all drafts. Choose a suggestion. Local routes cover up to 34 km in each direction around a new depot."
            : "The current location is fixed for locked or published runs. Edit the depot on a planning day without locked or published runs."}
        </div>
      </div>
      {Object.entries({
        "Planning day": planningDay,
        "Vehicles available": v.vehicles,
        Consignments: v.count,
      }).map(([k, n]) => (
        <div className="between detailrow" key={k}>
          <span className="muted">{k}</span>
          <b>{n}</b>
        </div>
      ))}
    </>
  );
}
function Time({ id, value }: { id: "start" | "end"; value?: string }) {
  const times = Array.from({ length: 96 }, (_, i) => formatTime(i * 15));
  if (value && !times.includes(value)) times.push(value);
  return (
    <label className="field">
      Window {id} · optional
      <select id={id} className="inp" defaultValue={value || ""}>
        <option value="">{id === "start" ? "No start time" : "No deadline"}</option>
        {times.sort().map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Booking({ value: v }: { value: FormData }) {
  return (
    <>
      <div className="formgrid">
        {!ui.formID && (
          <label className="field">
            Connote number
            <input id="connote" className="inp" placeholder="Auto-generate if blank" />
          </label>
        )}
        <label className="field">
          Task type
          <select id="kind" className="inp" defaultValue={v.kind}>
            <option>Delivery</option>
            <option>Pickup</option>
          </select>
        </label>
        <Combo
          id="name"
          label="Consignee / business"
          value={v.name}
          hint="Search nearby businesses"
        />
        <AddressFields value={v} />
        <label className="field">
          Contact person *
          <input
            id="person"
            className="inp"
            defaultValue={v.person}
            required
            placeholder="Required"
          />
        </label>
        <label className="field">
          Contact phone *
          <input
            id="phone"
            type="tel"
            className="inp"
            defaultValue={v.phone}
            required
            placeholder="Required"
          />
        </label>
        <div className="spanAll" id="siteNotes" />
        <Time id="start" value={v.start} />
        <Time id="end" value={v.end} />
        {(
          [
            ["forklift", "Forklift on site", v.forklift],
            ["pj", "Pallet jack required", v.pj || v.tl],
            ["ov", "Oversize · flatbed", v.ov],
          ] as const
        ).map(([id, label, checked]) => (
          <label className="check" key={id}>
            <input type="checkbox" id={id} defaultChecked={checked} />
            {label}
          </label>
        ))}
      </div>
      <div className="block">
        <div className="between">
          <h3>Freight items</h3>
          <Button variant="outline" size="sm" data-go="additem">
            <Plus size={16} />
            Add item
          </Button>
        </div>
        <div className="small muted">
          Changing type resets suggested kg and cm per item. Check and edit before saving.
        </div>
      </div>
      <div className="scroll">
        <div className="itemrow muted small">
          {["Type", "Qty", "kg", "L", "W", "H"].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div id="items">
          {v.items.map((item, i) => (
            <div key={i} className="itemrow">
              <select className="inp" defaultValue={item.type}>
                {Object.entries(types).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              {(["q", "kg", "l", "w", "h"] as const).map((k) => (
                <input
                  key={k}
                  aria-label={k}
                  className="inp"
                  type="number"
                  min="0.01"
                  step="any"
                  defaultValue={item[k]}
                />
              ))}
              <button className="sq plain" title="Remove item" data-go="delitem">
                <X size={17} />
              </button>
            </div>
          ))}
        </div>
      </div>
      <br />
      <label className="field">
        Instructions
        <input id="note" className="inp" defaultValue={v.note} placeholder="Optional" />
      </label>
    </>
  );
}
