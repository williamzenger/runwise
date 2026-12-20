import { AccountField } from "./account-field";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Button } from "../../packages/ui/button";
import { configureApi } from "../../src/request.js";
import "../../src/style.css";
import "./theme.css";
import { Overview, roles } from "./access";
const fragment = new URLSearchParams(location.hash.slice(1));
const recovering =
  fragment.get("type") === "recovery" || new URLSearchParams(location.search).has("reset");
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
  if (recovering)
    return {
      local: false,
      recovery:
        session &&
        fragment.get("type") === "recovery" &&
        fragment.get("access_token") === session.access_token
          ? "valid"
          : "expired",
    };
  const inviteOnly = status.inviteOnly === true;
  if (!session) return { local: false, inviteOnly };
  const response = await fetch("/api/memberships", {
    headers: { Authorization: "Bearer " + session.access_token },
  });
  if (!response.ok) throw Error("Session unavailable");
  return {
    local: false,
    inviteOnly,
    members: (await response.json()) as { org: string; name: string; role: string }[],
  };
}
async function open(org?: string, role?: string, name?: string) {
  if (org && client) {
    const auth = client.auth;
    configureApi(async () => {
      const {
        data: { session },
      } = await auth.getSession();
      if (!session) throw Error("Sign in again");
      return { Authorization: "Bearer " + session.access_token, "X-Organisation": org };
    }, role);
    sessionStorage.setItem("runwise.org", org);
  }
  if (role === "driver" || (!client && new URLSearchParams(location.search).has("driver"))) {
    const { Driver } = await import("./driver");
    root.render(<Driver client={client} />);
    return;
  }
  if (role === "viewer" && client) {
    root.render(<Overview name={name || "Runwise"} client={client} />);
    return;
  }
  const { mount } = await import("./portal");
  mount(root, client);
  await import("../../src/main.js");
}
function Session() {
  const { data, error } = useQuery({ queryKey: ["session"], queryFn: bootstrap });
  const [mismatch, setMismatch] = useState(false);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [forgot, setForgot] = useState(false);
  const selected =
    data?.members?.length === 1
      ? data.members[0]
      : data?.members?.find((m) => m.org === sessionStorage.getItem("runwise.org"));
  useEffect(() => {
    if (data?.local || selected)
      void open(selected?.org, selected?.role, selected?.name).catch(() =>
        setMessage("Startup failed. Reload Runwise."),
      );
  }, [data?.local, selected]);
  if (data?.local || selected) {
    return <div className="splash">{message || "Opening Runwise…"}</div>;
  }
  if (!data && !error) return <div className="splash">Opening Runwise…</div>;
  return (
    <section className="account grid gap-5 shadow-sm">
      <h1 className="text-brand">Runwise</h1>
      {data?.recovery && !forgot ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || data.recovery !== "valid") return;
            const fields = new FormData(e.currentTarget),
              password = String(fields.get("password"));
            if (password !== fields.get("confirm")) return setMessage("Passwords do not match.");
            setBusy(true);
            try {
              const result = await client!.auth.updateUser({ password });
              if (result.error) throw Error();
              await client!.auth.signOut({ scope: "local" });
              sessionStorage.removeItem("runwise.org");
              location.replace("/Runwise.html?updated=1");
            } catch {
              setMessage(
                "Could not change password. Try a different password or request a new link.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>Reset password</h2>
          {data.recovery === "valid" ? (
            <>
              <AccountField
                label="New password"
                className="inp"
                type="password"
                required
                name="password"
                autoComplete="new-password"
                minLength={8}
              />
              <AccountField
                label="Confirm password"
                className="inp"
                type="password"
                required
                name="confirm"
                autoComplete="new-password"
                minLength={8}
              />
              <Button disabled={busy}>Update password</Button>
            </>
          ) : (
            <p>This link is invalid or has expired.</p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setForgot(true);
              setMessage("");
            }}
          >
            Request another link
          </Button>
          <span role="alert">{message}</span>
        </form>
      ) : forgot ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const email = String(new FormData(e.currentTarget).get("email")).trim();
            setBusy(true);
            setMessage("");
            try {
              const result = await client!.auth.resetPasswordForEmail(email, {
                redirectTo: location.origin + "/Runwise.html?reset=1",
              });
              if (result.error) throw Error();
              setMessage("If the account exists, check your inbox for a password reset link.");
            } catch {
              setMessage("Could not request a reset link. Please try again later.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>Forgot password?</h2>
          <p>Enter your work email to request a reset link.</p>
          <AccountField
            label="Email"
            className="inp"
            type="email"
            name="email"
            autoComplete="email"
            required
          />
          <Button disabled={busy}>Send reset link</Button>
          <Button
            type="button"
            disabled={busy}
            variant="outline"
            onClick={() => {
              if (recovering) location.replace("/Runwise.html");
              setForgot(false);
              setMessage("");
            }}
          >
            Back to sign in
          </Button>
          <span role="status">{message}</span>
        </form>
      ) : error ? (
        <p>Connection unavailable. Check the API and reload.</p>
      ) : data?.members ? (
        <>
          {data.members.length ? (
            <h2>Choose your organisation</h2>
          ) : data.inviteOnly ? (
            <p>
              This pilot is invitation only. Ask your dispatcher or manager to link your verified
              email to the pilot organisation.
            </p>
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
              <AccountField
                label="Company name"
                className="inp"
                name="organisation"
                required
                minLength={2}
                maxLength={100}
                autoComplete="organization"
              />
              <Button disabled={busy}>Create workspace</Button>
              <span role="alert">{message}</span>
            </form>
          )}
          {data.members.map((m) => (
            <Button key={m.org} onClick={() => open(m.org, m.role, m.name)}>
              {m.name} · {roles[m.role]}
            </Button>
          ))}
        </>
      ) : (
        <form
          onInput={(e) => {
            if (!register || !mismatch) return;
            const fields = new FormData(e.currentTarget);
            if (!fields.get("confirm") || fields.get("password") === fields.get("confirm"))
              setMismatch(false);
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            if (busy) return;
            if (register && form.get("password") !== form.get("confirm")) {
              setMessage("");
              setMismatch(true);
              e.currentTarget.querySelector<HTMLInputElement>('input[name="confirm"]')?.focus();
              return;
            }
            setMismatch(false);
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
          <AccountField
            label="Email"
            className="inp"
            name="email"
            type="email"
            required
            autoComplete="email"
          />
          <AccountField
            key={register ? "register" : "signIn"}
            label="Password"
            className="inp"
            type="password"
            name="password"
            required
            autoComplete={register ? "new-password" : "current-password"}
            minLength={register ? 8 : undefined}
            placeholder={register ? "At least 8 characters" : undefined}
          />
          {register && (
            <AccountField
              label="Confirm password"
              name="confirm"
              type="password"
              required
              autoComplete="new-password"
              placeholder="Re-enter your password"
              fieldError={mismatch ? "Passwords do not match." : ""}
            />
          )}
          {!register && (
            <button
              type="button"
              className="text-brand text-right"
              disabled={busy}
              onClick={() => {
                setForgot(true);
                setMessage("");
              }}
            >
              Forgot password?
            </button>
          )}
          {!register && location.search.includes("updated=1") && (
            <p>Password updated. Sign in with your new password.</p>
          )}
          <Button type="submit" disabled={busy}>
            {register ? "Register" : "Sign in"}
          </Button>
          {!data?.inviteOnly && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setMismatch(false);
                setRegister(!register);
                setMessage("");
              }}
            >
              {register ? "Back to sign in" : "Create an account"}
            </Button>
          )}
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
