import { AccountField } from "./account-field";
import { useState, useEffect } from "react";
import { ShieldCheck, X } from "lucide-react";
import { Button } from "../../packages/ui/button";
import { apiFetch, portalRole } from "../../src/request.js";
import type { SupabaseClient } from "@supabase/supabase-js";
export const roles: Record<string, string> = {
  owner: "Owner",
  manager: "Operations manager",
  dispatcher: "Dispatcher",
  viewer: "Operations supervisor · read only",
  driver: "Driver · assigned runs",
};
type Member = { id: string; email: string; role: string; self: boolean };
export function Team() {
  const [open, setOpen] = useState(false),
    [members, setMembers] = useState<Member[]>([]),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!["owner", "manager"].includes(portalRole)) return null;
  const options = Object.keys(roles)
    .filter((r) => r !== "owner" && (portalRole === "owner" || r !== "manager"))
    .map((r) => (
      <option key={r} value={r}>
        {roles[r]}
      </option>
    ));
  async function load(change?: object) {
    setBusy(true);
    setMessage("");
    try {
      const res = await apiFetch(
        "/api/team",
        change
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(change),
            }
          : undefined,
      );
      if (!res.ok) {
        setMessage(
          res.status === 404
            ? "Ask this user to register and verify their email first."
            : res.status === 409
              ? "Already a member."
              : "Access unavailable. Refresh and check your permissions.",
        );
        return;
      }
      setMembers(await res.json());
      if (change) setMessage("Membership updated.");
    } catch {
      setMessage("Connection failed. Reopen to check membership.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="nav"
        onClick={() => {
          setOpen(true);
          setMembers([]);
          void load();
        }}
      >
        <ShieldCheck size={19} />
        <span>Users & permissions</span>
      </button>
      {open && (
        <div className="shade">
          <section className="dialog wide column" role="dialog" aria-label="Users and permissions">
            <div className="between modalhead">
              <h2>Users & permissions</h2>
              <button aria-label="Close" disabled={busy} onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modalbody scroll">
              <p>
                Use the verified email of an existing Runwise account. Adding a member grants access
                immediately.
              </p>
              <form
                className="row wrap my-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (!busy)
                    void load({
                      action: "add",
                      email: String(f.get("email")).trim(),
                      role: f.get("role"),
                    });
                }}
              >
                <AccountField
                  type="email"
                  name="email"
                  placeholder="Work email"
                  required
                  aria-label="Work email"
                />
                <select
                  className="inp"
                  name="role"
                  aria-label="New member role"
                  defaultValue="viewer"
                >
                  {options}
                </select>
                <Button disabled={busy}>Add member</Button>
              </form>
              <p role="status">{busy ? "Updating…" : message}</p>
              {members.map((m) => (
                <div className="step wrap" key={m.id}>
                  <b className="grow">
                    {m.email}
                    {m.self ? " (you)" : ""}
                  </b>
                  {m.self ||
                  m.role === "owner" ||
                  (portalRole === "manager" && m.role === "manager") ? (
                    <span>{roles[m.role]}</span>
                  ) : (
                    <>
                      <select
                        className="inp"
                        aria-label={"Role for " + m.email}
                        value={m.role}
                        disabled={busy}
                        onChange={(e) => {
                          const role = e.target.value;
                          if (confirm("Change " + m.email + " to " + roles[role] + "?"))
                            void load({ action: "update", id: m.id, role });
                        }}
                      >
                        {options}
                      </select>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          if (confirm("Remove " + m.email + " from this organisation?"))
                            void load({ action: "remove", id: m.id });
                        }}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                </div>
              ))}
              <div className="block">
                <h3>Access levels</h3>
                <p>
                  Owners manage all roles. Managers manage dispatchers and supervisors. Both can
                  view driver profiles.
                </p>
                <p>
                  Dispatchers can edit operations without private driver profiles. Drivers only see
                  linked published runs. Supervisors see a read-only run and freight overview.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
type Summary = {
  runs: { id: number; v: string; start: number; ids: string[]; pub: boolean }[];
  orders: { id: string; kind: string; status: string; sub: string }[];
};
export function Overview({ name, client }: { name: string; client: SupabaseClient }) {
  const [date, setDate] = useState(new Date().toLocaleDateString("sv-SE")),
    [data, setData] = useState<Summary>(),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setFailed(false);
    if (date)
      void apiFetch("/api/days/" + date)
        .then(async (r) => {
          if (!r.ok) throw Error();
          const value = await r.json();
          if (active) setData(value.data);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    return () => {
      active = false;
    };
  }, [date]);
  return (
    <main className="scroll p-6" style={{ gridColumn: "1/-1", overflow: "auto" }}>
      <div className="between wrap">
        <h1>{name} · Operations overview</h1>
        <input
          type="date"
          className="inp"
          value={date}
          aria-label="Planning day"
          onChange={(e) => setDate(e.target.value)}
        />
        <Button
          onClick={async () => {
            await client.auth.signOut();
            location.reload();
          }}
        >
          Sign out
        </Button>
      </div>
      <p className="my-4">Operations supervisor · Read only</p>
      {failed ? (
        "Access unavailable. Reload or contact your manager."
      ) : !data ? (
        "Select a day or wait for records…"
      ) : (
        <>
          <h2>Runs · {data.runs.length}</h2>
          {data.runs.map((r) => (
            <div key={r.id} className="step">
              Run {r.id} · {r.v} · {String(Math.floor(r.start / 60)).padStart(2, "0")}:
              {String(r.start % 60).padStart(2, "0")} · {r.pub ? "Published" : "Draft"} ·{" "}
              {r.ids.length} jobs
            </div>
          ))}
          <h2 className="my-4">Freight · {data.orders.length}</h2>
          <table>
            <thead>
              <tr>
                <th>Connote</th>
                <th>Task</th>
                <th>Suburb</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{o.kind}</td>
                  <td>{o.sub}</td>
                  <td>{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
