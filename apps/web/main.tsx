import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Button } from "../../packages/ui/button";
import { configureApi } from "../../src/request.js";
import "../../src/style.css";
import "./theme.css";
const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } },
});
const root = createRoot(document.getElementById("root")!);
let client: SupabaseClient | undefined;
async function bootstrap() {
  const status = await (await fetch("/api/status")).json();
  if (status.mode === "sqlite") return { local: true };
  if (status.mode !== "supabase" || !status.key.startsWith("sb_publishable_"))
    throw Error("Invalid configuration");
  client ??= createClient(status.url, status.key);
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session) return { local: false };
  const response = await fetch("/api/memberships", {
    headers: { Authorization: "Bearer " + session.access_token },
  });
  if (!response.ok) throw Error("Session unavailable");
  return {
    local: false,
    members: (await response.json()) as { org: string; name: string; role: string }[],
  };
}
async function open(org?: string) {
  if (org && client) {
    const auth = client.auth;
    configureApi(async () => {
      const {
        data: { session },
      } = await auth.getSession();
      if (!session) throw Error("Sign in again");
      return { Authorization: "Bearer " + session.access_token, "X-Organisation": org };
    });
    sessionStorage.setItem("runwise.org", org);
  }
  const { mount } = await import("./portal");
  mount(root, client);
  await import("../../src/main.js");
}
function Session() {
  const { data, error } = useQuery({ queryKey: ["session"], queryFn: bootstrap });
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const selected = data?.members?.find((m) => m.org === sessionStorage.getItem("runwise.org"))?.org;
  useEffect(() => {
    if (data?.local || selected)
      void open(selected).catch(() => setMessage("Startup failed. Reload Runwise."));
  }, [data?.local, selected]);
  if (data?.local || selected) {
    return <div className="splash">{message || "Opening Runwise…"}</div>;
  }
  if (!data && !error) return <div className="splash">Opening Runwise…</div>;
  return (
    <section className="account grid gap-5 shadow-sm">
      <h1 className="text-brand">Runwise</h1>
      {error ? (
        <p>Connection unavailable. Check the API and reload.</p>
      ) : data?.members ? (
        <>
          {data.members.length ? (
            <h2>Choose your organisation</h2>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const name = String(new FormData(e.currentTarget).get("organisation")).trim();
                setBusy(true);
                try {
                  const {
                    data: { session },
                  } = await client!.auth.getSession();
                  if (!session) throw Error();
                  const res = await fetch("/api/organisations", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: "Bearer " + session.access_token,
                    },
                    body: JSON.stringify({ name }),
                  });
                  if (res.status === 409) {
                    setMessage(
                      "You already belong to an organisation. Ask your administrator for portal access.",
                    );
                    return;
                  }
                  if (!res.ok) throw Error();
                  const { org } = await res.json();
                  sessionStorage.setItem("runwise.org", org);
                  location.reload();
                } catch {
                  setMessage(
                    "Could not create the workspace. Confirm your email and check your connection.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <h2>Set up your organisation</h2>
              <p>
                Creating a new workspace makes you its owner. If your company already uses Runwise,
                ask your administrator for access.
              </p>
              <label>
                Company name
                <input
                  className="inp"
                  name="organisation"
                  required
                  minLength={2}
                  maxLength={100}
                  autoComplete="organization"
                />
              </label>
              <Button disabled={busy}>Create workspace</Button>
              <span role="alert">{message}</span>
            </form>
          )}
          {data.members.map((m) => (
            <Button key={m.org} onClick={() => open(m.org)}>
              {m.name} · {m.role}
            </Button>
          ))}
        </>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            if (busy) return;
            setBusy(true);
            setMessage("");
            try {
              const credentials = {
                email: String(form.get("email")).trim(),
                password: String(form.get("password")),
              };
              const result = register
                ? await client!.auth.signUp(credentials)
                : await client!.auth.signInWithPassword(credentials);
              if (result.error) throw Error();
              if (result.data.session) location.reload();
              else {
                setRegister(false);
                setMessage("Check your email for a confirmation link, then sign in.");
              }
            } catch {
              setMessage(
                register
                  ? "Could not register. Check your email and password or contact your administrator."
                  : "Unable to sign in. Check your email and password.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>{register ? "Create your account" : "Sign in to dispatch"}</h2>
          <label>
            Email
            <input className="inp" name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <input
              className="inp"
              type="password"
              name="password"
              required
              autoComplete={register ? "new-password" : "current-password"}
              minLength={register ? 8 : undefined}
            />
          </label>
          <Button type="submit" disabled={busy}>
            {register ? "Register" : "Sign in"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setMessage("");
            }}
          >
            {register ? "Back to sign in" : "Create an account"}
          </Button>
          <span role="alert">{message}</span>
        </form>
      )}
      {(error || data?.members) && (
        <Button
          variant="outline"
          onClick={async () => {
            await client?.auth.signOut();
            sessionStorage.removeItem("runwise.org");
            location.reload();
          }}
        >
          Sign out
        </Button>
      )}
    </section>
  );
}
root.render(
  <QueryClientProvider client={cache}>
    <Session />
  </QueryClientProvider>,
);
