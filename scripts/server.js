import { DatabaseSync } from "node:sqlite";
import { localData, search } from "./addresses.js";
import { networkAt } from "./network.js";
import { createServer } from "node:http";
import { join, basename } from "node:path";
import { homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { context } from "esbuild";
import { openStore } from "./database.js";

export async function preview(options, template) {
  const port = Number(process.env.PORT || 8765),
    host = "127.0.0.1",
    origin = "http://" + host + ":" + port;
  const files = new Map(),
    clients = new Set();
  let store, tiles;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    const send = (status, body, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    if (
      req.headers.host !== host + ":" + port ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return send(403, {});
    try {
      const { pathname: path, searchParams } = new URL(req.url, origin);
      if (req.method === "GET" && path === "/api/addresses")
        return send(200, search(Object.fromEntries(searchParams)));
      if (req.method === "GET" && path === "/api/network")
        return send(200, networkAt(+searchParams.get("lat"), +searchParams.get("lon")));
      if (path === "/api/status") return send(200, { service: "runwise-local" });
      if (req.method === "GET" && /^\/api\/map\/[0-4]\/\d+\/-\d+$/.test(path)) {
        tiles ??= new DatabaseSync(join(localData, "map.sqlite"), { readOnly: true });
        const row = tiles.prepare("SELECT body FROM tiles WHERE id=?").get(path.slice(9));
        if (!row) return send(200, []);
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
          "Cache-Control": "private, max-age=86400",
        });
        return res.end(row.body);
      }
      const day = path.match(/^\/api\/days\/(\d{4}-\d\d-\d\d)$/)?.[1];
      if (day) {
        if ((searchParams.get("depot") ?? "1") !== "1") return send(400, {});
        if (new Date(day).toISOString().slice(0, 10) !== day) return send(400, {});
        if (req.method === "GET") return send(200, store.read(day));
        if (
          req.method !== "PUT" ||
          req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json"
        )
          return send(403, {});
        const chunks = [];
        let length = 0;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > 16000000) return send(413, {});
          chunks.push(chunk);
        }
        const { revision, data } = JSON.parse(Buffer.concat(chunks).toString());
        const next = store.save(day, revision, data);
        return send(next === null ? 409 : 200, { revision: next });
      }
      if (path === "/esbuild") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(": ready\n\n");
        clients.add(res);
        res.on("close", () => clients.delete(res));
        return;
      }
      if (["/", "/Runwise.html", "/index.html"].includes(path))
        return send(200, await readFile(template), "text/html; charset=utf-8");
      if (files.has(path))
        return send(
          200,
          files.get(path),
          path.endsWith(".css")
            ? "text/css"
            : path.endsWith(".js")
              ? "text/javascript"
              : "application/octet-stream",
        );
      send(404, {});
    } catch (e) {
      console.error(e.message);
      send(400, { error: "Request failed" });
    }
  });
  const ctx = await context({
    ...options,
    sourcemap: true,
    plugins: [
      {
        name: "local",
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length) return;
            for (const file of result.outputFiles)
              files.set("/" + basename(file.path), file.contents);
            for (const client of clients) client.write("event: change\ndata: reload\n\n");
          });
        },
      },
    ],
  });
  try {
    await ctx.rebuild();
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    store = openStore(process.env.RUNWISE_DB || join(homedir(), ".runwise", "dispatch.sqlite"));
    await ctx.watch();
    console.log("Runwise → " + origin + "/Runwise.html");
  } catch (e) {
    server.close();
    await ctx.dispose();
    store?.close();
    if (e.code !== "EADDRINUSE") throw e;
    const status = await fetch(origin + "/api/status", {
      signal: AbortSignal.timeout(2000),
      redirect: "error",
    })
      .then((r) => r.json())
      .catch(() => null);
    if (status?.service === "runwise-local")
      console.log("Runwise is already running → " + origin + "/Runwise.html");
    else {
      console.error("Port busy. Try PORT=" + (port + 1) + " npm run dev");
      process.exitCode = 1;
    }
  }
}
