import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import serve from "@fastify/static";
import { server } from "./server.ts";
import { createServer } from "vite";
const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT || 8766),
  host = "127.0.0.1";
const origin = process.env.APP_ORIGIN || "http://" + host + ":" + port;
if (process.env.RUNWISE_MODE !== "supabase" && origin !== "http://" + host + ":" + port)
  throw Error("SQLite is localhost only");
mkdirSync(".local", { recursive: true, mode: 0o700 });
const api = server(origin, process.env.RUNWISE_DB || resolve(".local/dispatch.sqlite"));
if (dev) {
  const url = await api.listen({ host, port: 0 });
  const vite = await createServer({
    server: {
      host,
      port,
      strictPort: true,
      fs: {
        deny: [
          ".env",
          ".env.*",
          "**/.git/**",
          "**/.local/**",
          "**/*.sqlite*",
          "**/*.log",
          "**/.npm-cache/**",
        ],
      },
      proxy: { "/api": { target: url, changeOrigin: false } },
    },
    plugins: [
      {
        name: "portal-alias",
        configureServer(s) {
          s.middlewares.use((req, _res, next) => {
            if (req.url?.split("?")[0] === "/Runwise.html")
              req.url = req.url.replace("/Runwise.html", "/index.html");
            next();
          });
        },
      },
    ],
  });
  await vite.listen();
} else {
  await api.register(serve, { root: resolve("dist") });
  api.get("/Runwise.html", (_req, reply) => reply.sendFile("index.html"));
  await api.listen({ host, port });
}
console.log("Runwise → " + origin + "/Runwise.html");
