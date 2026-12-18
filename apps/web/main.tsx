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
          <h2>Choose your organisation</h2>
          {!data.members.length && <p>Ask your administrator for dispatcher access.</p>}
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
            const { error } = await client!.auth.signInWithPassword({
              email: String(form.get("email")),
              password: String(form.get("password")),
            });
            if (error) setMessage("Unable to sign in. Check your email and password.");
            else location.reload();
          }}
        >
          <h2>Sign in to dispatch</h2>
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
              autoComplete="current-password"
            />
          </label>
          <Button type="submit">Sign in</Button>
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
