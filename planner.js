/* The real algorithm behind the game. Nothing on screen is scripted: every route, wait, toll and floor
   comes from here. World(definition) builds one board with these tools:
   - shortestRoutes: every shortest route between two cells (#SP in the paper)
   - flexibility:    phi(a) = log #SP(s_a, g_a)                (Eq. 14)
   - plan:           prioritized planning, one robot at a time against routes already fixed
   - fpiOrder:       ascending phi, fewest routes first (FPI)  (Section 4.1)
   - crowd:          rho(v, t), how many robots would stand on a cell at a step if each ignored the others
   - tolled:         each robot's cheapest route when some cells carry a price at some step
   - floor:          the Lagrangian lower bound L(w) = sum of those prices-included costs, minus the tolls (Eq. 6) */
const World = ({ id, W, H, walls = [], booth, regions, robots, keep = 4 }) => {
  const ROBOTS = robots, byId = Object.fromEntries(ROBOTS.map(r => [r.id, r]));
  const wall = new Set(walls.map(c => c.join())), open = (x, y) => x >= 0 && x < W && y >= 0 && y < H && !wall.has(x + ',' + y);
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  const at = (route, t) => route[Math.min(t, route.length - 1)];
  const MOVES = [[1, 0], [-1, 0], [0, -1], [0, 1]];

  // Breadth-first distance from every cell to the goal
  const maps = {};
  function toGoal(g) {
    const key = g.join(); if (maps[key]) return maps[key];
    const D = { [key]: 0 }, q = [g];
    for (const [x, y] of q) for (const [dx, dy] of MOVES) { const n = [x + dx, y + dy]; if (open(...n) && !(n.join() in D)) { D[n.join()] = D[x + ',' + y] + 1; q.push(n); } }
    return maps[key] = D;
  }
  const dist = (s, g) => toGoal(g)[s.join()];

  // Every route from s to g that takes exactly `len` steps. Waiting in place is a step.
  function routes(s, g, len) {
    const out = [], D = toGoal(g);
    (function go(path) {
      const here = path[path.length - 1], left = len - (path.length - 1);
      if (!(D[here.join()] <= left)) return;
      if (left === 0) { out.push(path); return; }
      for (const [dx, dy] of [...MOVES, [0, 0]]) { const n = [here[0] + dx, here[1] + dy]; if (open(...n)) go([...path, n]); }
    })([s]);
    return out;
  }
  // The n best routes: shortest first, then the tidiest. Waiting a step makes a different route.
  function bestRoutes(r, n) { const out = []; for (let len = dist(r.start, r.goal); out.length < n; len++) out.push(...routes(r.start, r.goal, len).sort((a, b) => taste(a) - taste(b))); return out.slice(0, n); }
  const shortestRoutes = r => routes(r.start, r.goal, dist(r.start, r.goal));
  const flexibility = r => Math.log(shortestRoutes(r).length);

  // Vertex conflict (same cell, same step) or swap conflict. Null if the two routes are compatible.
  function conflict(p, q) {
    for (let t = 0; t < Math.max(p.length, q.length); t++) {
      if (same(at(p, t), at(q, t))) return { t, cell: at(p, t) };
      if (t && same(at(p, t), at(q, t - 1)) && same(at(p, t - 1), at(q, t))) return { t, cell: at(p, t), swap: true };
    }
    return null;
  }
  // Among equally short routes: fewest turns, then sideways first, as drawn in Figure 1.
  function taste(p) {
    let turns = 0, dir = null, waits = 0;
    for (let t = 1; t < p.length; t++) {
      const d = p[t][0] - p[t - 1][0] + ',' + (p[t][1] - p[t - 1][1]);
      if (d === '0,0') { waits += t; continue; }
      if (dir && d !== dir) turns++;
      dir = d;
    }
    return turns * 100 + waits * 10 + (p.length > 1 && p[1][0] === p[0][0] ? 1 : 0);
  }
  // One robot against the routes already fixed: step by step, keep the best way to stand on each cell facing each
  // direction. Best means the fewest steps plus tolls paid, then the fewest steps, then the tidiest route.
  const known = {};
  function planOne(r, fixed, tolls = []) {
    const key = r.id + '|' + fixed.map(f => f.join(' ')).sort().join('|') + '|' + tolls.map(x => [x.cell, x.t, x.price].join()).join(' '); if (known[key]) return known[key];
    const ways = [...MOVES, [0, 0]], better = (a, b) => a.paid < b.paid - 1e-9 || (a.paid < b.paid + 1e-9 && (a.cost < b.cost || (a.cost === b.cost && a.moves < b.moves)));
    const heldBy = (c, t) => fixed.some(f => { for (let k = t; k < Math.max(f.length, t + 1); k++) if (same(at(f, k), c)) return true; return false; });
    const fee = (c, t) => tolls.reduce((n, x) => n + (x.t === t && same(x.cell, c) ? x.price : 0), 0);
    let layer = new Map([['', { path: [r.start], dir: 4, cost: 0, paid: fee(r.start, 0), moves: '' }]]), done = null;
    for (let t = 0; t < 60 && !(done && t > done.total); t++) {
      let best = null; for (const s of layer.values()) if (same(s.path[t], r.goal) && !heldBy(r.goal, t) && (!best || better(s, best))) best = s;
      if (best && (!done || t + best.paid < done.total - 1e-9)) done = { path: best.path, total: t + best.paid };
      const next = new Map();
      for (const s of layer.values()) ways.forEach(([dx, dy], w) => {
        const a = s.path[t], b = [a[0] + dx, a[1] + dy]; if (!open(...b) || fixed.some(f => same(b, at(f, t + 1)) || (w < 4 && same(b, at(f, t)) && same(a, at(f, t + 1))))) return;
        const n = { path: [...s.path, b], dir: w < 4 ? w : s.dir, moves: s.moves + w, paid: s.paid + fee(b, t + 1), cost: s.cost + (w === 4 ? (t + 1) * 10 : s.dir < 4 && s.dir !== w ? 100 : 0) + (t === 0 && w > 1 ? 1 : 0) }, k = b.join() + '|' + n.dir;
        if (!next.has(k) || better(n, next.get(k))) next.set(k, n);
      });
      layer = next;
    }
    if (!done) throw new Error('No route for ' + r.id);
    return known[key] = done.path;
  }
  function plan(order, tolls = []) {
    const paths = {}, fixed = [];
    for (const id of order) fixed.push(paths[id] = planOne(byId[id], fixed, tolls));
    const cost = order.reduce((n, id) => n + paths[id].length - 1, 0);
    return { order, paths, cost };
  }
  const alone = Object.fromEntries(ROBOTS.map(r => [r.id, planOne(r, [])]));
  const lowerBound = ROBOTS.reduce((n, r) => n + alone[r.id].length - 1, 0);
  const fpiOrder = ROBOTS.map(r => r.id).sort((a, b) => flexibility(byId[a]) - flexibility(byId[b]));

  const permute = a => a.length < 2 ? [a] : a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  // Every possible planning order, tried once and only when asked for (8 robots would mean 40,320 of them)
  let tried = null;
  const everyOrder = () => { if (tried) return tried; const all = permute(ROBOTS.map(r => r.id)).map(o => plan(o).cost), best = Math.min(...all); return tried = { orders: all.length, best, bestCount: all.filter(c => c === best).length, worst: Math.max(...all), mean: all.reduce((a, b) => a + b, 0) / all.length }; };

  // Where would robots pile up if everyone just took their own route? (Eq. 16)
  function crowd() {
    const n = {};
    for (const r of ROBOTS) alone[r.id].forEach((c, t) => { const k = c.join() + '@' + t; (n[k] ||= { cell: c, t, ids: [] }).ids.push(r.id); });
    return Object.values(n).filter(x => x.ids.length > 1);
  }
  // tolls: [{ cell, t, price }]
  function tolled(r, tolls) {
    let best = null; const d = dist(r.start, r.goal);
    for (let len = d; len <= d + 3; len++) for (const p of routes(r.start, r.goal, len)) {
      const paid = tolls.reduce((s, x) => s + (p[x.t] && same(p[x.t], x.cell) ? x.price : 0), 0), total = len + paid;
      if (!best || total < best.total - 1e-9 || (total < best.total + 1e-9 && len === best.len && taste(p) < taste(best.path))) best = { path: p, len, paid, total, extra: len - d };
    }
    return best;
  }
  const floor = tolls => ROBOTS.reduce((s, r) => s + tolled(r, tolls).total, 0) - tolls.reduce((s, x) => s + x.price, 0);

  /* Splitting (Gerlach et al. 2025). Each robot brings a small pool of routes. Two robots are linked if any of
     their routes can collide. Groups with no link between them can be solved apart, with nothing lost. */
  const pools = {}, pool = id => pools[id] ||= bestRoutes(byId[id], keep);
  const clashAt = {}; // clashAt[a|b][i][j]: does route i of a collide with route j of b?
  const table = (a, b) => clashAt[a + '|' + b] ||= pool(a).map(p => pool(b).map(q => !!conflict(p, q)));
  const linked = (a, b) => table(a, b).some(row => row.some(Boolean));
  const links = ids => ids.flatMap((a, i) => ids.slice(i + 1).filter(b => linked(a, b)).map(b => [a, b]));
  function islands(ids) {
    const left = new Set(ids), L = links(ids), out = [];
    for (const id of ids) { if (!left.has(id)) continue; const g = [id]; left.delete(id); for (const x of g) for (const [a, b] of L) { const y = a === x ? b : b === x ? a : null; if (y && left.has(y)) { left.delete(y); g.push(y); } } out.push(g); }
    return out;
  }
  const combos = ids => ids.reduce((n, id) => n * pool(id).length, 1);
  // Cheapest choice of one route per robot with no collision, by trying them all
  function choose(ids) {
    let best = null;
    (function go(i, picks, cost) {
      if (best && cost >= best.cost) return;
      if (i === ids.length) { best = { cost, paths: Object.fromEntries(ids.map((id, k) => [id, pool(id)[picks[k]]])) }; return; }
      pool(ids[i]).forEach((p, k) => { if (picks.every((q, j) => !table(ids[j], ids[i])[q][k])) go(i + 1, [...picks, k], cost + p.length - 1); });
    })(0, [], 0);
    return best;
  }

  return { id, W, H, walls, booth, regions, pool, linked, links, islands, combos, choose, get stats() { return everyOrder(); }, ROBOTS, byId, at, same, dist, shortestRoutes, flexibility, conflict, plan, alone, lowerBound, fpiOrder, crowd, tolled, floor };
};

const LOOKS = { purple: { name: 'Purple', letter: 'P', color: '#b092ec' }, yellow: { name: 'Yellow', letter: 'Y', color: '#ffcf5c' }, blue: { name: 'Blue', letter: 'B', color: '#7dbcf2' }, green: { name: 'Green', letter: 'G', color: '#7fd3a8' },
  rose: { name: 'Rose', letter: 'R', color: '#f59dbb' }, cocoa: { name: 'Cocoa', letter: 'C', color: '#cfa684' }, snow: { name: 'Snow', letter: 'S', color: '#f3ece2' }, dusk: { name: 'Dusk', letter: 'D', color: '#a698b8' } };
const cast = where => Object.entries(where).map(([id, [start, goal]]) => ({ id, ...LOOKS[id], start, goal }));

// One town for the whole story. Cells are [column, row], row 0 at the back.
// Left: a one-lane tunnel with a side lane. Middle: a crossroads. Right: a quiet street.
const MAP = ['...........', '.#.###..#..', '.#.###..#..', '.#.#.......', '.#.##..##..', '...........'];
const HOMES = { purple: [[2, 2], [2, 5]], blue: [[1, 5], [1, 0]], green: [[4, 3], [6, 4]], yellow: [[8, 3], [5, 5]], rose: [[6, 5], [7, 0]], cocoa: [[10, 0], [9, 5]] };
const LATER = { snow: [[9, 1], [5, 0]], dusk: [[0, 5], [7, 5]] };
const town = more => ({ W: 11, H: 6, booth: [5, 2], walls: MAP.flatMap((row, y) => [...row].flatMap((c, x) => c === '#' ? [[x, y]] : [])), ...more });
const Town = World(town({ id: 'town', robots: cast(HOMES) }));
// The same town in Chapter 3, where it can come apart. Snow and Dusk move in later.
const Islands = World(town({ id: 'islands', regions: [4, 9], robots: cast({ ...HOMES, ...LATER }) }));

if (typeof module !== 'undefined') module.exports = { World, LOOKS, cast, Town, Islands };
