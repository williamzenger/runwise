import { live, loadDay, online, setupComplete } from "./workspace.js";
import { guide } from "./setup.js";
import bytes from "../assets/brisbane.json.gz";
import "./style.css";
import { initialise, db, regionalData } from "./model.js";
import { fit, initMap } from "./map.js";
import { bindActions } from "./actions.js";
import { render } from "./app.js";

import { edit } from "./freight.js";
import { apiFetch } from "./request.js";
import { say } from "./dom.js";
import { date } from "./workspace.js";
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
    const loading = document.querySelector(".splash");
    if (loading) loading.textContent = "Loading local roads near " + saved.depot.sub + "…";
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
  const params = new URLSearchParams(location.search);
  const from = params.get("from"),
    id = params.get("retry");
  if (id && /^\d{4}-\d{2}-\d{2}$/.test(from) && from < date) {
    try {
      const response = await apiFetch("/api/days/" + from);
      const job = (await response.json()).data.orders.find((o) => o.id === id && o.failure);
      if (!job) throw Error();
      edit({ ...job, start: "", end: "" }, null, { type: "Rebook", id, day: from });
      history.replaceState(null, "", "?date=" + date);
    } catch {
      say("Could not retrieve the failed booking. Reopen the original day to retry.");
    }
  }
  if (live && !db.depot && !setupComplete) guide();
}

start().catch((error) => {
  document.getElementById("root").textContent = "Runwise could not start. " + error.message;
  console.error(error);
});
