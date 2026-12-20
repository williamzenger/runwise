import { hosting, verifyIndexes } from "./hosting.ts";
import { resolve } from "node:path";
import serve from "@fastify/static";
import { server } from "./server.ts";
const dev = process.argv.includes("--dev");
const { port, host, origin, pilotOrg } = hosting(process.env, dev);
if (pilotOrg) verifyIndexes(process.env.RUNWISE_GEO_DIR!);
const api = server(
  origin,
  process.env.RUNWISE_DB || resolve(".local/dispatch.sqlite"),
  process.env.RUNWISE_MODE,
  pilotOrg,
);
if (dev) {
  const { createServer } = await import("vite");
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

if (!dev)
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, async () => {
      const timer = setTimeout(() => process.exit(1), 15000);
      timer.unref();
      await api.close();
    });
