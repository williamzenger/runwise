// A depot graph can take seconds to build. Keep this work off the API event loop.
import { parentPort } from "node:worker_threads";
import { gzipSync } from "node:zlib";
import { networkAt } from "./network.js";
parentPort.on("message", ({ lat, lon }) => {
  try {
    const graph = networkAt(lat, lon);
    const body = gzipSync(JSON.stringify(graph), { level: 2 });
    parentPort.postMessage(body, [body.buffer]);
  } catch {
    parentPort.postMessage(null);
  }
});
