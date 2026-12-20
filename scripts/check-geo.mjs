import { verifyIndexes } from "../apps/api/hosting.ts";
import { Graphs } from "../apps/api/graphs.ts";
import { localData, search } from "./addresses.js";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
verifyIndexes(localData);
assert.ok(
  search({ q: "16 Dawson Street", sub: "East Arm", state: "NT" }).length ||
    search({ q: "56 Goburra Street", sub: "Rocklea", state: "QLD" }).length,
);
const graphs = new Graphs();
try {
  for (const [city, lat, lon] of [
    ["Darwin", -12.46, 130.84],
    ["Brisbane", -27.55, 153],
  ]) {
    const request = graphs.get(lat, lon);
    assert.equal(request, graphs.get(lat, lon));
    const body = await request;
    assert.equal(await graphs.get(lat, lon), body);
    const data = JSON.parse(gunzipSync(body));
    assert.equal(data.origin.lat, lat);
    assert.ok(data.edges.length > 100);
    console.log(city, data.edges.length, "edges,", body.length, "compressed bytes");
  }
} finally {
  graphs.close();
}
