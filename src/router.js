// Brisbane local projection, coordinates in metres. Data © OpenStreetMap contributors, ODbL 1.0.
const latLon = (x, y) => [(-27.55 - y / 110820).toFixed(6), (153 + x / 98760).toFixed(6)];
const normalise = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[.,]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(
      / (st|rd|ave|dr|ct|pl|cct|blvd|tce|pde|ln|hwy|cres|gr|wy|cl|sq|cr|bvd)$/,
      (m, a) =>
        " " +
        {
          st: "street",
          rd: "road",
          ave: "avenue",
          dr: "drive",
          ct: "court",
          pl: "place",
          cct: "circuit",
          blvd: "boulevard",
          tce: "terrace",
          pde: "parade",
          ln: "lane",
          hwy: "highway",
          cres: "crescent",
          gr: "grove",
          wy: "way",
          cl: "close",
          sq: "square",
          cr: "crescent",
          bvd: "boulevard",
        }[a],
    );
const tile = (a, b) => a * 500 + b;
function bbox(a) {
  let l = Infinity,
    r = -l,
    t = l,
    b = -l;
  for (let j = 0; j < a.length; j += 2) {
    l = Math.min(l, a[j]);
    r = Math.max(r, a[j]);
    t = Math.min(t, a[j + 1]);
    b = Math.max(b, a[j + 1]);
  }
  return [l, t, r, b];
}
function duration(leg, r) {
  return leg ? Math.ceil((leg.seconds * (r?.factor || 1)) / 60) : 0;
}

// Each edge has two directed approaches. One-way links disable one of them.
// Build the spatial and turn indexes once per loaded road database.
function createRouter(network, getOrders, getDepot) {
  const { edges, nodes, names, addresses, places } = network,
    zones = Object.fromEntries(network.suburbs.map((s) => [s, places[s]]));
  const N = edges.length * 2,
    rev = (i) => i ^ 1,
    src = (i) => edges[i >> 1][i & 1],
    dst = (i) => src(i ^ 1),
    sec = new Float64Array(N),
    headings = new Float32Array(N),
    adj = Array.from(nodes, () => []),
    grid = new Map(),
    turns = [],
    viaMap = new Map(),
    banned = new Map();
  function roadPath(e) {
    let a = nodes[e[0]],
      b = nodes[e[1]];
    return [a[0], a[1], ...e.slice(8), b[0], b[1]];
  }
  for (let j = 0; j < edges.length; j++) {
    const e = edges[j],
      p = roadPath(e),
      l = p.length;
    e.p = p;
    let [x, y, X, Y] = bbox(p);
    for (let a = Math.floor(x / 750); a <= Math.floor(X / 750); a++)
      for (let b = Math.floor(y / 750); b <= Math.floor(Y / 750); b++) {
        const k = tile(a, b);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(j);
      }
    headings[j * 2] = Math.atan2(p[3] - p[1], p[2] - p[0]);
    headings[j * 2 + 1] = Math.atan2(p[l - 3] - p[l - 1], p[l - 4] - p[l - 2]);
    for (let i = j * 2; i <= j * 2 + 1; i++)
      if (e[4 + (i & 1)]) {
        adj[src(i)].push(i);
        sec[i] = (e[6] * 3.6) / e[4 + (i & 1)];
      }
  }
  function nearby(x, y, r) {
    let ids = new Set();
    for (let a = Math.floor((x - r) / 750); a <= Math.floor((x + r) / 750); a++)
      for (let b = Math.floor((y - r) / 750); b <= Math.floor((y + r) / 750); b++)
        for (let i of grid.get(tile(a, b)) || []) ids.add(i);
    return ids;
  }
  for (let [a, b] of network.ban) {
    if (!banned.has(a)) banned.set(a, new Set());
    banned.get(a).add(b);
  }
  for (let [a, b, c] of network.via) {
    if (!viaMap.has(b)) viaMap.set(b, new Map());
    let m = viaMap.get(b);
    if (!m.has(a)) m.set(a, new Set());
    m.get(a).add(c);
  }
  function nextTurns(i, excluded) {
    let at = dst(i),
      meta = edges[i >> 1],
      arr = [];
    for (let j of adj[at]) {
      if (banned.get(i)?.has(j) || excluded?.has(j)) continue;
      let d = headings[j] - headings[i ^ 1] - Math.PI;
      const angle = Math.atan2(Math.sin(d), Math.cos(d));
      let delay = nodes[at][2] ? 13 : 0;
      if (j === (i ^ 1)) {
        if (meta[2] >= 4 && adj[at].length > 1) continue;
        delay += adj[at].length <= 1 ? 8 : 70;
      } else if (Math.abs(angle) > 0.65 && meta[3] !== edges[j >> 1][3]) delay += angle > 0 ? 7 : 3;
      arr.push(viaMap.get(j)?.get(i)?.state ?? j, delay + sec[j]);
    }
    return arr;
  }
  let arcCount = N,
    special = [];
  for (let [b, m] of viaMap)
    for (let [i, ban] of m) {
      ban.state = arcCount++;
      special.push([b, ban]);
    }
  for (let i = 0; i < N; i++) if (sec[i]) turns[i] = nextTurns(i);
  turns.length = N;
  for (let [b, ban] of special) turns.push(nextTurns(b, ban));
  const arcOf = (i) => (i < N ? i : special[i - N][0]);
  const addrCache = new Map();
  function lookup(sub, addr) {
    const key = sub + "|" + normalise(addr);
    if (addrCache.has(key)) return addrCache.get(key);
    let m = normalise(addr).match(/^(?:.*\/)?(\d+[a-z]?(?:-\d+)?) (.+)$/);
    if (!m) return null;
    for (let [street, entries] of Object.entries(addresses[sub] || {})) {
      if (normalise(street) !== m[2]) continue;
      for (let k = 0; k < entries.length; k += 3)
        if (entries[k].toLowerCase() === m[1]) {
          let result = { px: entries[k + 1], py: entries[k + 2], street };
          addrCache.set(key, result);
          return result;
        }
    }
    return null;
  }
  function snap(px, py, street) {
    let win = Infinity,
      pick;
    if (
      !Number.isFinite(px) ||
      !Number.isFinite(py) ||
      (network.origin
        ? Math.max(Math.abs(px), Math.abs(py)) > network.origin.limit
        : px < -28400 || px > 23700 || py < -24000 || py > 18400)
    )
      return null;
    for (let j of nearby(px, py, 350)) {
      let e = edges[j];
      if (e[2] >= 5 || (!e[4] && !e[5]) || e[7] & 4 || !e[3]) continue;
      let p = e.p,
        match = street && normalise(names[e[3]]) === normalise(street);
      let length = 0;
      for (let k = 2; k < p.length; k += 2)
        length += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
      if (!length) continue;
      let along = 0;
      for (let k = 2; k < p.length; k += 2) {
        let dx = p[k] - p[k - 2],
          dy = p[k + 1] - p[k - 1],
          d = Math.hypot(dx, dy);
        if (!d) continue;
        let f = Math.min(1, Math.max(0, ((px - p[k - 2]) * dx + (py - p[k - 1]) * dy) / (d * d))),
          x = p[k - 2] + f * dx,
          y = p[k - 1] + f * dy;
        let distance = Math.hypot(px - x, py - y),
          score = distance + (street && !match ? 55 : 0);
        if (distance < 300 && score < win) {
          win = score;
          pick = {
            px,
            py,
            x,
            y,
            edge: j,
            idx: k,
            frac: (along + d * f) / length,
            snapDist: Math.round(distance),
            road: names[e[3]],
            nodeKey: j + "@" + x.toFixed(2) + "," + y.toFixed(2),
          };
        }
        along += d;
      }
    }
    return pick;
  }
  function locate(o) {
    let lat = String(o.lat ?? "").trim(),
      lon = String(o.lon ?? "").trim();
    if (lat || lon) {
      if (!lat || !lon) return null;
      const { lat: y, lon: x, scale } = network.origin || { lat: -27.55, lon: 153, scale: 98760 };
      return snap(
        (+lon - x) * scale,
        (y - Number(lat)) * 110820,
        o.addr?.replace(/^(?:LOT )?\S+ /i, ""),
      );
    }
    let hit = lookup(o.sub, o.addr);
    return hit && snap(hit.px, hit.py, hit.street);
  }
  const routeCache = new Map(),
    costs = new Float64Array(arcCount),
    prev = new Int32Array(arcCount);
  const heapKeys = new Float64Array(arcCount * 3),
    heapIds = new Int32Array(arcCount * 3);
  let heapLen = 0;
  function pushArc(id, cost) {
    let i = ++heapLen;
    while (i > 1 && heapKeys[i >> 1] > cost) {
      heapKeys[i] = heapKeys[i >> 1];
      heapIds[i] = heapIds[i >> 1];
      i >>= 1;
    }
    heapKeys[i] = cost;
    heapIds[i] = id;
  }
  function popArc() {
    let value = heapKeys[heapLen],
      id = heapIds[heapLen--],
      i = 1;
    while (2 * i <= heapLen) {
      let k = i * 2;
      if (k < heapLen && heapKeys[k + 1] < heapKeys[k]) k++;
      if (value <= heapKeys[k]) break;
      heapKeys[i] = heapKeys[k];
      heapIds[i] = heapIds[k];
      i = k;
    }
    heapKeys[i] = value;
    heapIds[i] = id;
  }
  const fraction = (p, i) => (i & 1 ? 1 - p.frac : p.frac);
  function traceLeg(a, b, chain, seconds, expand = false) {
    if (!expand && getOrders().length > 60) {
      let d = 0,
        flags = 0;
      for (let j = 0; j < chain.length; j++) {
        let i = chain[j],
          e = edges[i >> 1];
        d +=
          e[6] *
          Math.max(
            0,
            (j === chain.length - 1 ? fraction(b, i) : 1) - (j === 0 ? fraction(a, i) : 0),
          );
        flags |= e[7];
      }
      let ids = Uint32Array.from(chain),
        full;
      const get = () => (full ??= traceLeg(a, b, ids, seconds, true));
      return {
        m: Math.round(d),
        seconds,
        flags,
        get points() {
          return get().points;
        },
        get via() {
          return get().via;
        },
        get segments() {
          return get().segments;
        },
      };
    }

    let d = 0,
      points = [a.x, a.y],
      flags = 0,
      segments = [],
      maxRoad = "",
      longest = 0;
    for (let j = 0; j < chain.length; j++) {
      let i = chain[j],
        e = edges[i >> 1],
        p = e.p,
        rev = i & 1,
        first = j === 0,
        last = j === chain.length - 1;
      let len = e[6] * Math.max(0, (last ? fraction(b, i) : 1) - (first ? fraction(a, i) : 0));
      if (len > 0) {
        let name = names[e[3]];
        if (name && segments.at(-1)?.name === name) segments.at(-1).len += len;
        else if (name) segments.push({ name, len });
        if (segments.length && segments.at(-1).len > longest) {
          maxRoad = segments.at(-1).name;
          longest = segments.at(-1).len;
        }
        flags |= e[7];
      }
      d += len;
      if (rev) {
        for (let k = first ? a.idx - 2 : p.length - 4; k >= (last ? b.idx : 0); k -= 2)
          points.push(p[k], p[k + 1]);
      } else {
        for (let k = first ? a.idx : 2; k < (last ? b.idx : p.length); k += 2)
          points.push(p[k], p[k + 1]);
      }
    }
    points.push(b.x, b.y);
    return {
      m: Math.round(d),
      seconds: Math.max(0, seconds),
      points,
      flags,
      via: maxRoad,
      segments,
    };
  }
  // Directed Dijkstra over road approaches, including turn restrictions and partial first/last links.
  function solve(a, targets) {
    const out = routeCache.get(a.nodeKey) || new Map();
    routeCache.set(a.nodeKey, out);
    let todo = new Map();
    for (let b of targets) if (!out.has(b.nodeKey)) todo.set(b.nodeKey, b);
    if (!todo.size) return;
    let watched = new Map(),
      solutions = new Map();
    for (let b of todo.values()) {
      if (b.nodeKey === a.nodeKey) {
        out.set(b.nodeKey, traceLeg(a, b, [], 0));
        continue;
      }
      if (!watched.has(b.edge)) watched.set(b.edge, []);
      watched.get(b.edge).push(b);
      if (a.edge === b.edge)
        for (let i of [2 * a.edge, 2 * a.edge + 1]) {
          if (sec[i] && fraction(b, i) >= fraction(a, i))
            solutions.set(
              b.nodeKey,
              traceLeg(a, b, [i], sec[i] * (fraction(b, i) - fraction(a, i))),
            );
        }
    }
    if (!watched.size) return;
    heapLen = 0;
    costs.fill(Infinity);
    for (let i of [2 * a.edge, 2 * a.edge + 1])
      if (sec[i]) {
        costs[i] = sec[i] * (1 - fraction(a, i));
        prev[i] = -1;
        pushArc(i, costs[i]);
      }
    let remaining = todo.size - (out.has(a.nodeKey) && todo.has(a.nodeKey) ? 1 : 0),
      end = Infinity;
    while (heapLen) {
      const s = heapIds[1],
        cost = heapKeys[1];
      popArc();
      if (cost > costs[s]) continue;
      if (cost > end) break;
      const list = turns[s];
      for (let k = 0; k < list.length; k += 2) {
        let n = list[k],
          v = list[k + 1] + cost,
          i = arcOf(n);
        if (watched.has(i >> 1))
          for (let b of watched.get(i >> 1)) {
            let time = v - sec[i] * (1 - fraction(b, i));
            if (time < (solutions.get(b.nodeKey)?.seconds ?? Infinity)) {
              let chain = [i];
              for (let z = s; z >= 0; z = prev[z]) chain.push(arcOf(z));
              solutions.set(b.nodeKey, traceLeg(a, b, chain.reverse(), time));
              if (solutions.size === remaining)
                end = Math.max(...Array.from(solutions.values(), (p) => p.seconds));
            }
          }
        if (v < costs[n]) {
          prev[n] = s;
          costs[n] = v;
          pushArc(n, v);
        }
      }
    }
    for (let b of todo.values())
      if (!out.has(b.nodeKey)) out.set(b.nodeKey, solutions.get(b.nodeKey) || null);
  }
  function roadLeg(a, b) {
    if (!a.nodeKey || !b.nodeKey) return null;
    if (!routeCache.get(a.nodeKey)?.has(b.nodeKey))
      solve(
        a,
        [getDepot(), ...getOrders(), b].filter((o) => o.nodeKey),
      );
    return routeCache.get(a.nodeKey).get(b.nodeKey);
  }
  return { network, edges, names, addresses, places, zones, grid, locate, roadLeg };
}

export { bbox, createRouter, duration, latLon, normalise, tile };
