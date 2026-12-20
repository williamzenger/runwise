import { Graphs } from "./graphs.ts";
import { verifyPilot } from "./hosting.ts";
import { applyCommand, Command, driverView, guardEvents } from "./pilot.ts";
import { team } from "./team.ts";
import { visibleDay } from "./access.ts";
import { createWorkspace } from "./onboarding.ts";
import { validatePublication } from "../../packages/validation/publish.ts";
import Fastify from "fastify";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { openStore } from "../../scripts/database.js";
import { search, localData } from "../../scripts/addresses.js";
import { networkAt } from "../../scripts/network.js";
import { Change, requireContacts } from "../../packages/validation/day.ts";
import { connect } from "./connection.ts";
import { scoped, read, save, denied, type Identity } from "./postgres.ts";
export function server(
  origin: string,
  file: string,
  mode = process.env.RUNWISE_MODE || "sqlite",
  pilotOrg?: string,
) {
  if (!["sqlite", "supabase"].includes(mode)) throw Error("Invalid RUNWISE_MODE");
  if (pilotOrg && mode !== "supabase") throw Error("Pilot requires Supabase");
  const app = Fastify({ bodyLimit: 16000000 });
  const cloud = mode === "supabase";
  const auth = cloud
    ? createClient(
        z.url().parse(process.env.SUPABASE_URL),
        z.string().startsWith("sb_publishable_").parse(process.env.SUPABASE_PUBLISHABLE_KEY),
        { auth: { persistSession: false, autoRefreshToken: false } },
      )
    : null;
  const pg = cloud ? connect(process.env.DATABASE_URL || "") : null;
  const db = cloud ? null : openStore(file);
  const graphs = pilotOrg ? new Graphs() : null;
  let tiles: DatabaseSync | undefined;
  app.addHook("onClose", async () => {
    db?.close();
    graphs?.close();
    tiles?.close();
    await pg?.close();
  });
  app.setErrorHandler((e: any, _req, reply) => {
    const code = e instanceof z.ZodError ? 422 : e.statusCode || 500;
    if (code >= 500)
      console.error(
        JSON.stringify({
          event: "http_error",
          status: code,
          route: _req.routeOptions.url,
          method: _req.method,
          time: new Date().toISOString(),
        }),
      );
    reply.code(code).send({ error: code === 409 ? "Conflict" : "Request failed" });
  });
  app.get("/healthz", async () => ({
    ok: true,
    release: process.env.RUNWISE_RELEASE || "local",
  }));
  let lastReady = 0;
  app.get("/readyz", async (_req, reply) => {
    if (pilotOrg && pg && Date.now() - lastReady > 15000) {
      try {
        await verifyPilot(pg, pilotOrg);
        lastReady = Date.now();
      } catch {
        console.error(
          JSON.stringify({
            event: "readiness_failed",
            time: new Date().toISOString(),
          }),
        );
        return reply.code(503).send({ ok: false });
      }
    }
    return { ok: true };
  });
  const founders = new WeakMap<object, string>();
  const scope = new WeakMap<object, Identity>();
  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
    if (pilotOrg)
      reply.headers({
        "referrer-policy": "no-referrer",
        "strict-transport-security": "max-age=86400",
        "permissions-policy": "microphone=(), fullscreen=(self)",
        "content-security-policy":
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' " +
          process.env.SUPABASE_URL +
          "; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      });
    if (
      req.headers.host !== new URL(origin).host ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      throw denied();
    if (!req.url.startsWith("/api/") || req.url === "/api/status") return;
    if (req.method !== "GET" && req.headers.origin !== origin) throw denied();
    if (!auth || !pg) return;
    if (pilotOrg && req.url.split("?")[0] === "/api/organisations") throw denied();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw denied();
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) throw denied();
    const user = data.user.id;
    if (req.url === "/api/organisations" && req.method === "POST") {
      if (!data.user.email_confirmed_at) throw denied();
      founders.set(req, user);
      return;
    }
    if (pilotOrg && !data.user.email_confirmed_at) throw denied();
    const memberships = await pg.transaction(
      async (q) =>
        (
          await q(
            "select m.org,m.role,o.name from runwise.memberships m join runwise.organisations o on m.org=o.id where user_id=$1 and ($2::uuid is null or m.org=$2)",
            [user, pilotOrg ?? null],
          )
        ).rows,
    );
    if (req.url === "/api/memberships") return reply.send(memberships);
    const entry = memberships.find((m) => m.org === req.headers["x-organisation"]);
    if (!entry) throw denied();
    if (entry.role === "driver" && !req.url.startsWith("/api/driver/")) throw denied();
    scope.set(req, { user, org: entry.org });
  });
  app.route({
    method: ["GET", "POST"],
    url: "/api/team",
    handler: async (req) => {
      const who = scope.get(req);
      if (!pg || !who) throw denied();
      return pg.transaction((q) =>
        team(q, who, req.method === "GET" ? undefined : (req.body ?? null)),
      );
    },
  });
  app.post("/api/organisations", async (req, reply) => {
    const user = founders.get(req);
    if (pilotOrg || !pg || !user) throw denied();
    return reply.code(201).send(await pg.transaction((q) => createWorkspace(q, user, req.body)));
  });
  app.get("/api/status", async () => ({
    service: "runwise",
    inviteOnly: !!pilotOrg,
    mode,
    ...(cloud
      ? {
          url: process.env.SUPABASE_URL,
          key: process.env.SUPABASE_PUBLISHABLE_KEY,
        }
      : {}),
  }));
  app.route({
    method: ["GET", "POST"],
    url: "/api/driver/:day",
    handler: async (req) => {
      const date = z.iso.date().parse((req.params as any).day);
      const command = req.method === "POST" ? Command.parse(req.body) : null;
      if (!pg) {
        const { data, revision } = db!.read(date);
        if (command) {
          const evidence = applyCommand(data, date, command);
          if (!db!.save(date, revision, data, 1, evidence as any))
            throw Object.assign(Error(), { statusCode: 409 });
        }
        return driverView(data);
      }
      const who = scope.get(req)!;
      return pg.transaction((q) =>
        scoped(
          q,
          who,
          !!command,
          async (role) => {
            if (role !== "driver") throw denied();
            await q(
              "select id from runwise.organisations where id=$1 " +
                (command ? "for update" : "for share"),
              [who.org],
            );
            const { data, revision } = await read(q, who.org, date);
            if (command) {
              const evidence = applyCommand(data, date, command, who.user);
              if (!(await save(q, who, date, revision, data)))
                throw Object.assign(Error(), { statusCode: 409 });
              if (evidence)
                await q(
                  "insert into runwise.delivery_proofs(org,day,connote,evidence) values($1,$2,$3,$4)",
                  [who.org, date, evidence.id, evidence],
                );
            }
            return driverView(data, who.user);
          },
          true,
        ),
      );
    },
  });
  app.get("/api/proofs/:day/:id", async (req, reply) => {
    const { day, id } = z
      .object({ day: z.iso.date(), id: z.string().min(1).max(160) })
      .parse(req.params);
    const who = scope.get(req)!;
    const proof = pg
      ? await pg.transaction((q) =>
          scoped(q, who, false, async (role) => {
            if (role === "viewer") throw denied();
            return (
              await q(
                "select evidence from runwise.delivery_proofs where org=$1 and day=$2 and connote=$3",
                [who.org, day, id],
              )
            ).rows[0]?.evidence;
          }),
        )
      : db!.proof(day, id);
    return proof || reply.code(404).send({});
  });
  app.get("/api/revisions/:day", async (req) => {
    const date = z.iso.date().parse((req.params as any).day);
    const who = scope.get(req)!;
    return {
      revision: pg
        ? await pg.transaction((q) =>
            scoped(
              q,
              who,
              false,
              async () =>
                (
                  await q("select revision from runwise.days where org=$1 and day=$2", [
                    who.org,
                    date,
                  ])
                ).rows[0]?.revision || 0,
            ),
          )
        : db!.read(date).revision,
    };
  });
  app.get("/api/addresses", async (req) => search(req.query));
  app.get("/api/network", async (req, reply) => {
    const { lat, lon } = z
      .object({
        lat: z.coerce.number().min(-45).max(-9),
        lon: z.coerce.number().min(95).max(169),
      })
      .parse(req.query);
    if (!graphs) return networkAt(lat, lon);
    const body = await graphs.get(lat, lon);
    return reply.type("application/json").header("Content-Encoding", "gzip").send(body);
  });
  app.get("/api/map/:level/:x/:y", async (req, reply) => {
    const key = req.url.slice(9);
    if (!/^[0-4]\/\d+\/-\d+$/.test(key)) return reply.code(400).send({});
    tiles ??= new DatabaseSync(join(localData, "map.sqlite"), {
      readOnly: true,
    });
    const tile = tiles.prepare("select body from tiles where id=?").get(key);
    if (!tile) return [];
    return reply
      .type("application/json")
      .header("Content-Encoding", "gzip")
      .header("Cache-Control", "private, max-age=86400")
      .send(Buffer.from(tile.body as Uint8Array));
  });
  app.route({
    method: ["GET", "PUT"],
    url: "/api/days/:day",
    handler: async (req, reply) => {
      const day = z.iso.date().parse((req.params as any).day);
      if ((req.query as any).depot && (req.query as any).depot !== "1") throw denied();
      const who = scope.get(req)!;
      if (req.method === "GET")
        return pg
          ? pg.transaction((q) =>
              scoped(q, who, false, async (role) => {
                await q("select id from runwise.organisations where id=$1 for share", [who.org]);
                const result = await read(q, who.org, day);
                return { ...result, data: visibleDay(result.data, role) };
              }),
            )
          : db!.read(day);
      const { revision, data } = Change.parse(req.body);
      let version;
      if (pg)
        version = await pg.transaction((q) =>
          scoped(q, who, true, (role) => save(q, who, day, revision, data, undefined, role)),
        );
      else {
        const prev = db!.read(day);
        if (prev.revision !== revision) return reply.code(409).send({});
        guardEvents(prev.data, data);
        try {
          requireContacts(data, prev.data);
          validatePublication(data, prev.data);
        } catch {
          return reply.code(422).send({});
        }
        version = db!.save(day, revision, data);
      }
      if (version === null) return reply.code(409).send({});
      return { revision: version };
    },
  });
  return app;
}
