import { live, loadDay, online, setupComplete } from "./workspace.js";
import { guide } from "./setup.js";
import bytes from "../assets/brisbane.json.gz";
import "./style.css";
import { initialise, db, regionalData } from "./model.js";
import { fit, initMap } from "./map.js";
import { bindActions } from "./actions.js";
import { render } from "./app.js";

async function start() {
  if (!online || (live && new URLSearchParams(location.search).has("demo"))) {
    const url = online ? "/Runwise.html" : "http://127.0.0.1:8765/Runwise.html";
    document.getElementById("root").innerHTML =
      `<p>Runwise requires the local database. <a href="${url}">Open local workspace</a></p>`;
    return;
  }
  const saved = await loadDay();
  const origin = saved?.depot?.origin;
  let networkData;
  if (origin) {
    document.getElementById("root").textContent =
      "Loading local roads near " + saved.depot.sub + "…";
    networkData = await regionalData(origin);
  } else {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    networkData = await new Response(stream).json();
  }
  initialise(networkData, saved);
  initMap();
  bindActions();
  fit();
  render();
  if (live && !db.depot && !setupComplete) guide();

  // Development reload is optional and must never block the initial render.
  if (online && typeof EventSource !== "undefined") {
    const changes = new EventSource("/esbuild");
    changes.addEventListener("change", () => location.reload());
  }
}

start().catch((error) => {
  document.getElementById("root").textContent = "Runwise could not start. " + error.message;
  console.error(error);
});
