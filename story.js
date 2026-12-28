/* The story: a list of beats. Each beat says what the board looks like (set), what the card says (card),
   and what then happens (play). Space, the arrow keys or a clicker move through it. */
{
  const { ROBOTS, byId, plan, alone, shortestRoutes, flexibility, fpiOrder, stats, lowerBound } = Town;
  const S = Stage, $ = id => document.getElementById(id), root = document.documentElement;
  const names = ROBOTS.map(r => r.id), PAIR = ['purple', 'blue'], TRIO = ['green', 'yellow', 'rose'], UNLUCKY = ['blue', 'green', 'purple', 'yellow', 'rose', 'cocoa'];
  const good = plan(fpiOrder), bad = plan(UNLUCKY), extra = (p, id) => p.paths[id].length - alone[id].length;
  let at = 0, playing = Promise.resolve(), turn = 0;

  const phi = r => flexibility(r).toFixed(2).replace(/^-?0\.00$/, '0');
  // Where the camera looks: the whole town, the tunnel on the left, the crossroads in the middle
  const BOARD = { x: 0, y: .1, z: .1, az: 0, el: 52, w: 12.7, h: 7.1 }, TUNNEL = { x: -3.6, y: .1, z: .05, az: 0, el: 52, w: 5.6, h: 6.5 }, CROSS = { x: 1.05, y: .1, z: .05, az: 0, el: 52, w: 7, h: 6.5 };
  const score = (n, name = 'Total steps') => { $('score').hidden = n == null; if (n != null) { $('scoreNum').textContent = typeof n === 'number' ? n.toLocaleString('en-US') : n; $('scoreName').textContent = name; } };

  // The two crowded spots: three robots at the crossroads, two in the tunnel
  const crowds = Town.crowd(), jam = crowds.find(c => c.ids.length === 3), duo = crowds.find(c => c.ids.length === 2);
  const span = (p, ids = names) => Math.max(...ids.map(id => p[id].length - 1));
  function putAll(paths, t, ids = names) { let steps = 0; for (const id of ids) { S.place(id, paths[id], t); steps += Math.min(Math.floor(t + 1e-6), paths[id].length - 1); } return steps; }
  async function run(paths, per = .62, ids = names, name) {
    const T = span(paths, ids); let k = 0;
    await S.tween(T * per, x => {
      const t = x * T, n = putAll(paths, t, ids); if (name !== null) score(n, name);
      for (const id of ids) { const p = paths[id], i = Math.floor(t), stuck = t < p.length - 1 && i < p.length - 1 && p[i][0] === p[i + 1][0] && p[i][1] === p[i + 1][1]; S.setFace(id, stuck ? 'stuck' : t >= p.length - 1 ? 'happy' : 'idle'); if (stuck) S.label('wait', 'Waiting', S.above(id), 'bad'); }
      if (Math.floor(t) > k) { k = Math.floor(t); S.sound('step'); S.unlabel('wait'); }
    }, 'lin');
    S.unlabel('wait'); ids.forEach(S.face0);
  }
  // Robots bump into each other at a crowded cell and hop back a step
  async function bump(c, k, hot, more = () => {}) {
    S.sound('crash'); c.ids.forEach(id => { S.setFace(id, 'dizzy'); S.boing(id, -7); }); S.setHot(hot);
    await Promise.all([S.crash(c.cell, k), S.tween(.7, x => { more(x); for (const id of c.ids) { S.place(id, alone[id], c.t - .4 - .6 * x); S.robots[id].hop = 0; S.robots[id].lift = .4 * Math.sin(Math.PI * x); } }, 'out')]);
    c.ids.forEach(id => { S.robots[id].lift = 0; S.face0(id); S.boing(id, -5); });
  }
  const routes = p => { for (const id of names) S.ribbon(id, p[id]); };
  // The recipe, in the order of Algorithm 1. Every scene that does one of the steps says which one it is.
  const STEPS = ['Count every robot’s routes', 'Plan one by one, fewest routes first', 'Count heads, set tolls, plan again', 'Tie robots that can collide', 'Split, and solve each island'];
  const html = (h, more = '', n = 0) => `${n ? `<p class="step"><b>ERLCG step ${n}</b> ${STEPS[n - 1]}</p>` : ''}<h2>${h}</h2>${more}`;

  /* ---------- the toll at the crossroads, and the gap between floor and best plan ---------- */
  const C = Town, JAM = jam.cell, WHEN = jam.t, heads = jam.ids.length, LOG = Math.log(heads), LOG2 = Math.log(duo.ids.length), away = (p, id) => p.paths[id].join() !== alone[id].join();
  const tollAt = price => [{ cell: JAM, t: WHEN, price }], floorAt = price => C.floor(tollAt(price)), two = x => x.toFixed(2);
  const FORECAST = crowds.map(c => ({ cell: c.cell, t: c.t, price: Math.log(c.ids.length) })), forecastFloor = C.floor(FORECAST);
  const best = plan(fpiOrder, FORECAST); // the same robots in the same order, but now they know where it will be busy
  // One running account of the gap: total = ordering + information + solving
  const top = floorAt(1), neat = x => Math.abs(x) < .005 ? '0' : two(x).replace(/\.00$/, ''), account = (label, cost, floor) => ({ label, all: cost - floor, init: cost - stats.best, dual: top - floor, solve: stats.best - top });
  const GAPS = [account('Unlucky order', bad.cost, lowerBound), account('Fewest routes first', good.cost, lowerBound), account('And with tolls', best.cost, forecastFloor)];
  const ledger = (n, keys) => `<div class="sheet"><div class="ledger"><span></span><span class="eq"><i>δ</i><sup>(0)</sup></span><span class="eq">Δ<sub>init</sub></span><span class="eq">Δ<sub>dual</sub></span><span class="eq">Δ<sub>solve</sub></span>${GAPS.slice(0, n).map((g, i) => `<span class="l">${g.label}</span><b>${neat(g.all)}</b>${['init', 'dual', 'solve'].map(k => `<b class="${keys.includes(k) && i === n - 1 ? 'ok' : keys.includes(k) && i === n - 2 ? 'hit' : ''}">${neat(g[k])}</b>`).join('')}`).join('')}</div></div>`;
  // Two plans as rows of blocks: one block per step, coral for every step that better planning would save
  const line = (label, p) => `<div><p>${label}</p><b>${p.cost}</b><span>${p.order.map(id => { const n = p.paths[id].length - 1, x = extra(p, id); return Array.from({ length: n }, (_, i) => `<i style="--c:${i >= n - x ? '#ff8f7a' : byId[id].color}"></i>`).join(''); }).join('')}</span></div>`;
  const compare = (...rows) => `<div class="blocks" style="--n:${Math.max(...rows.map(r => r[1].cost))}">${rows.map(r => line(...r)).join('')}</div>`;
  const LOW = S.spot([JAM[0], JAM[1] - 1], .55, .35); // the wide street behind the crossroads has room for its label
  let toll = 0;
  // Floor and plan on one track: the gap can close from both sides
  const LO = lowerBound - 2, HI = good.cost + .5, pc = x => (Math.max(0, (x - LO) / (HI - LO)) * 100).toFixed(2) + '%';
  const meter = (f, p) => `<div class="meter"><p><span>Floor <b data-floor>${two(f)}</b></span><span>Plan <b data-plan>${p}</b></span></p><div class="track"><i class="fill" style="width:${pc(f)}"></i><i class="space" style="left:${pc(f)};width:${pc(LO + p - f)}"></i><i class="cap" style="left:${pc(p)}"></i></div></div>`;
  function setMeter(f, p) { document.querySelectorAll('.meter').forEach(m => { m.querySelector('[data-floor]').textContent = two(f); m.querySelector('[data-plan]').textContent = Math.round(p); m.querySelector('.fill').style.width = m.querySelector('.space').style.left = pc(f); m.querySelector('.space').style.width = pc(LO + p - f); m.querySelector('.cap').style.left = pc(p); m.classList.toggle('met', f > p - .005); }); }
  const squeeze = { green: [-.29, -.06], yellow: [.29, -.06], rose: [0, .24], purple: [-.24, 0], blue: [.24, .04] };
  const huddle = (k, ids = jam.ids) => { for (const id of ids) { const R = S.robots[id]; R.ox = squeeze[id][0] * k; R.oz = squeeze[id][1] * k; R.size = 1 - .24 * k; } };
  // Plan and floor for every toll from 0 to 3, drawn from the same functions the robots use
  function curve() {
    const x = t => 40 + t / 3 * 330, y = f => 18 + (good.cost - f) / (good.cost - lo2 + 1) * 118, F = [], P = []; for (let t = 0; t <= 3.001; t += .05) { F.push(`${x(t).toFixed(1)},${y(floorAt(t)).toFixed(1)}`); const c = t ? plan(fpiOrder, tollAt(t)).cost : good.cost; if (P.length && c !== P[P.length - 1][1]) P.push([t - .05, c]); P.push([t, c]); }
    const dot = (t, f, c, r = 8) => `<circle cx="${x(t)}" cy="${y(f)}" r="${r}" fill="${c}" stroke="#fffdf9" stroke-width="3"/>`;
    return `<svg class="curve" viewBox="0 0 384 178" role="img" aria-label="Any toll drops the plan from ${good.cost} to ${best.cost} steps. The floor rises from ${lo2} to ${best.cost} at a toll of 1, then falls">
      ${[lo2 - 1, lo2 + 1, lo2 + 3, lo2 + 5].map(f => `<line x1="40" x2="370" y1="${y(f)}" y2="${y(f)}" stroke="#eadff3" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 7"/><text x="30" y="${y(f) + 5}" text-anchor="end">${f}</text>`).join('')}
      ${[0, 1, 2, 3].map(t => `<text x="${x(t)}" y="158" text-anchor="middle">${t}</text>`).join('')}<text x="205" y="175" text-anchor="middle">Toll</text>
      <polyline points="${P.map(([t, c]) => `${x(t).toFixed(1)},${y(c).toFixed(1)}`).join(' ')}" fill="none" stroke="#5b4a5e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${F.join(' ')}" fill="none" stroke="#7fd3a8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      ${dot(0, good.cost, '#ff8f7a')}${dot(LOG, floorAt(LOG), '#ffd972', 10)}
      <text x="${x(0) + 14}" y="${y(good.cost) + 6}" class="big">No toll: ${good.cost} steps</text><text x="${x(3)}" y="${y(best.cost) - 10}" text-anchor="end" class="big">Plan: ${best.cost}</text><text x="${x(1.75)}" y="${y(floorAt(1.75)) + 24}" text-anchor="end" class="big">Floor</text><text x="${x(LOG)}" y="${y(best.cost) - 14}" text-anchor="middle" class="big">log ${heads} = ${two(LOG)}</text></svg>`;
  }
  const lo2 = C.lowerBound;

  /* ---------- Chapter 3 tools: who is tied to whom, and how many combinations are left to try ---------- */
  const I = Islands, SIX = names, LATE = ['snow', 'dusk'], EIGHT = [...SIX, ...LATE];
  const BOARD3 = { ...BOARD, h: 7.4 }, OPEN = 1.15;
  const nf = n => n.toLocaleString('en-US'), WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'], cap = x => x[0].toUpperCase() + x.slice(1);
  const groups = ids => I.islands(ids), left = ids => groups(ids).reduce((n, g) => n + I.combos(g), 0);
  // Two parts of the board stay joined while anybody's routes cross from one to the other
  const crosses = (ids, edge) => ids.some(id => { const xs = I.pool(id).flat().map(c => c[0]); return Math.min(...xs) < edge && Math.max(...xs) >= edge; });
  const gapsFor = ids => I.regions.map(e => crosses(ids, e) ? 0 : OPEN);
  const home = ids => ids.forEach(id => S.place(id, [I.byId[id].start], 0));
  const setGaps = (g, ids) => { S.setGap(g); home(ids); };
  const ropesOn = ids => { S.clearRopes(); I.links(ids).forEach(([a, b]) => S.rope(a, b)); };
  const fan = (id, dur) => Promise.all(I.pool(id).map((r, k) => S.drawRoute(id, r, dur, id + k, k * .0016)));

  /* ---------- the troubles, and the numbers from Table 1 ---------- */
  const MAZE = 'maze-32-32-4', NEAR = { x: 2.6, y: -.62, z: 4.55, s: 1.5, turn: -.15 }, BY = { x: -1.35, y: -.62, z: 4.65, s: 1.35, turn: .1 };
  const part = name => `<span class="eq in">Δ<sub>${name}</sub></span>`;
  const TROUBLES = [
    { id: 'muddle', name: 'Muddle', top: 1.98, c: '#ffb5a4', part: 'init', done: 'Muddle is sorted', bad: 'A poor first plan, because robots plan in a random order.' },
    { id: 'fog', name: 'Fog', top: 1.42, c: '#bfd0f3', part: 'dual', done: 'Fog can see', bad: 'No forecast. The solver learns about a crowd only after robots collide.' },
    { id: 'tangle', name: 'Tangle', top: 1.62, c: '#cdbcf0', part: 'solve', done: 'Tangle is untied', bad: 'One big puzzle, where every choice is tied to every other.' }];
  const row = (map, name) => BENCH[map].rows.find(r => r[0] === name), KIND = { 'LaCAM*': 'Quick', 'QP-ILP': 'Careful', ERLCG: 'Our algorithm' };
  const bars = who => { const R = who.map(n => row(MAZE, n)), top = Math.max(...BENCH[MAZE].rows.filter(r => KIND[r[0]]).map(r => r[1])); return `<div class="bars">${R.map(([n, m, sd]) => `<div class="${n === 'ERLCG' ? 'ours' : ''}"><p><b>${n}</b> ${KIND[n]}</p><p class="val"><b>${m.toFixed(1)}</b> ± ${sd.toFixed(1)}</p><span class="track"><i style="width:${(m / top * 100).toFixed(1)}%"></i></span></div>`).join('')}</div>`; };
  // At the end of a chapter its trouble hops next to the board and cheers up
  const cheer = async (id, spot) => { S.trouble(id, spot); S.label('sad', TROUBLES.find(t => t.id === id).name, S.troubleTop(id, .42, 1.55), 'bad'); await S.wait(.7); S.sound('win'); await S.mend(id); S.unlabel('sad'); S.label('glad', TROUBLES.find(t => t.id === id).done, S.troubleTop(id, .42, 1.55), 'good'); fixes(TROUBLES.findIndex(t => t.id === id) + 1); };
  const fixes = n => { $('fixes').innerHTML = TROUBLES.map((t, i) => `<i class="${i < n ? 'done' : ''}" style="--c:${t.c}"></i>`).join(''); $('fixes').setAttribute('aria-label', `${n} of 3 parts of the gap closed`); };

  // Formal name from the paper, then the name we use in the story
  const CHAPTERS = [['', 'The problem'], ['Flexibility-Prioritized Initialization', 'Who goes first?'], ['Entropy-Guided Dual Warm-Start', 'The toll booth'], ['Conflict-Component Decomposition', 'Little islands'], ['Results', 'Back to the maze']];
  const opening = n => `<h1><span class="formal">${CHAPTERS[n][0]}:</span> ${CHAPTERS[n][1]}</h1>`;

  /* ---------- the closing slide: Algorithm 1 from start to finish, acted out in the town ---------- */
  // After the islands are solved, the best tolls for the town are 1 at the crossroads and nothing in the tunnel
  const SETTLED = tollAt(1), priced = p => p.length - 1 + SETTLED.reduce((n, x) => n + (p[x.t]?.join() === x.cell.join() ? x.price : 0), 0);
  const finds = SIX.filter(id => C.tolled(byId[id], SETTLED).total < Math.min(...I.pool(id).map(priced)) - 1e-9); // who would add a route and send us round again
  const pairs = SIX.length * (SIX.length - 1) / 2, ONE = I.choose(SIX), TAG = ['Flexibility-Prioritized Initialization', 'Entropy-Guided Dual Warm-Start', 'Conflict-Component Decomposition', 'Dual update', 'Pricing'];
  const sq = x => `<i>${x}</i>`, ALGO = [
    [0, TAG[0], `${sq('ϕ')}(${sq('a')}) = log #SP(<i>s<sub>a</sub></i>, <i>g<sub>a</sub></i>)`, STEPS[0], `Purple has ${shortestRoutes(byId.purple).length} shortest way home, Cocoa has ${shortestRoutes(byId.cocoa).length}.`],
    [0, TAG[0], '', STEPS[1], `Robots with the least choice claim their way first. The first plan takes ${good.cost} steps, not ${bad.cost}.`],
    [1, TAG[1], `${sq('ω')}(${sq('v')}, ${sq('t')}) = log ${sq('ρ')}(${sq('v')}, ${sq('t')})`, STEPS[2], `The tolls warn the early robots, so the plan drops to ${best.cost} steps. The new routes join the pool.`],
    [2, TAG[2], `${sq('G<sub>c</sub>')} = (${sq('A')}, ${sq('E<sub>c</sub>')})`, STEPS[3], `Only ${I.links(SIX).length} of ${pairs} pairs can collide, which leaves ${groups(SIX).length} islands that never meet.`],
    [2, TAG[2], `min <b>c</b><sup>⊤</sup><b>z</b> + ${sq('ω<sub>c</sub>')} <b>z</b><sup>⊤</sup><b>Cz</b>`, STEPS[4], `An exact solver takes each one, or later a quantum chip. ${left(SIX)} combinations, not ${nf(I.combos(SIX))}.`],
    [3, TAG[3], `max ${sq('L')}(<b>${sq('ω')}</b>)`, 'Adjust the tolls to the new plan', `The crossroads toll settles from ${two(LOG)} to ${two(1)}, and the floor rises from ${two(forecastFloor)} to ${neat(top)}.`],
    [3, TAG[4], `${sq('c')}<sub>${sq('p')}</sub> + ∑ ${sq('ω<sub>i</sub>D<sub>ip</sub>')}`, 'Look for a cheaper route for each robot', finds.length ? `${finds.length} robots find one, so we go round again.` : `Nobody finds one. Floor and plan meet at ${ONE.cost} steps, so we are done.`]];
  const algoRow = ([c, tag, eq, title, say], i) => `<li data-do="${i + 1}" style="--c:${TROUBLES[c]?.c ?? '#ffe7a6'}"><button type="button"><i>${i + 1}</i><b>${title}</b></button><div class="more"><p class="which"><span>${tag}</span>${eq ? `<span class="eq in">${eq}</span>` : ''}</p><p>${say}</p></div></li>`;
  const wash = () => { S.reset(I); S.show(SIX); score(null); };
  const ACTS = [
    async () => { S.shot(BOARD3, .8); for (const id of fpiOrder) { const w = shortestRoutes(byId[id]); S.boing(id, 6); S.sound('pick'); S.label('w' + id, `${w.length} way${w.length > 1 ? 's' : ''} home`, S.above(id)); await Promise.all(w.map((r, k) => S.drawRoute(id, r, .4, id + k))); await S.wait(.2); } },
    async () => { S.shot(BOARD3, .8); let n = 0; score(0, 'Planned steps'); for (const [i, id] of fpiOrder.entries()) { S.boing(id, 5); S.sound('pick'); S.label('o' + id, i + 1, S.above(id), 'order'); await S.drawRoute(id, good.paths[id], .5); n += good.paths[id].length - 1; score(n, 'Planned steps'); await S.wait(.15); } },
    async () => {
      S.shot(BOARD3, .8); for (const id of SIX) S.ghost(id, good.paths[id]); score(good.cost, 'Planned steps'); S.setHot([JAM, duo.cell], .8); S.label('jam', `${heads} heads`, S.over(JAM, .5), 'bad'); S.label('duo', `${duo.ids.length} heads`, S.over(duo.cell, .5), 'bad'); await S.wait(.8);
      S.sound('pick'); await S.tween(.8, k => { S.setToll(LOG * k); S.label('toll', `Toll ${two(LOG * k)}`, S.tollTop, 'order'); S.label('toll2', `Toll ${two(LOG2 * k)}`, S.spot(duo.cell, -1.5, .5), 'order'); }, 'out'); await S.wait(.5); S.unlabel('jam'); S.unlabel('duo'); S.clearRibbons();
      let n = 0; for (const id of best.order) { S.boing(id, 5); S.sound('pick'); await S.drawRoute(id, best.paths[id], .45); n += best.paths[id].length - 1; score(n, 'Planned steps'); } S.sound('win');
    },
    async () => { S.shot(BOARD3, .8); SIX.forEach(id => I.pool(id).forEach((r, k) => S.ribbon(id, r, 1, id + k, k * .0016))); await S.wait(.4); for (const [a, b] of I.links(SIX)) { S.boing(a, 5); S.boing(b, 5); S.sound('pick'); await S.tie(a, b, .6); await S.wait(.1); } },
    async () => {
      S.shot({ ...BOARD3, w: 15.2, h: 7.6 }, .8); const from = I.combos(SIX), to = left(SIX); score(from, 'Combinations'); ropesOn(SIX); await S.wait(.4); S.sound('thunk');
      await S.tween(1.3, k => { setGaps([OPEN * k, OPEN * k], SIX); score(Math.round(from * (to / from) ** Math.min(1, Math.max(0, k))), 'Combinations'); }, 'back'); score(to, 'Combinations'); S.clearRopes();
      for (const g of groups(SIX)) { const pick = I.choose(g).paths; g.forEach(id => S.boing(id, 5)); S.sound('pick'); await Promise.all(g.map(id => S.drawRoute(id, pick[id], .5))); g.forEach(id => S.setFace(id, 'happy')); }
    },
    async () => {
      S.shot(BOARD3, 1); setGaps([OPEN, OPEN], SIX); S.setToll(LOG); score(two(forecastFloor), 'Floor'); await S.tween(.8, k => setGaps([OPEN * (1 - k), OPEN * (1 - k)], SIX)); S.sound('thunk'); routes(ONE.paths); S.setHot([JAM], .7);
      const show = k => { const t = LOG + (1 - LOG) * k, t2 = LOG2 * (1 - k); S.setToll(t); S.label('toll', `Toll ${two(t)}`, S.tollTop, 'order'); S.label('toll2', t2 > .005 ? `Toll ${two(t2)}` : 'No toll', S.spot(duo.cell, -1.5, .5), t2 > .005 ? 'order' : ''); score(two(forecastFloor + (top - forecastFloor) * k), 'Floor'); };
      show(0); await S.wait(.7); S.sound('pick'); await S.tween(1.6, show);
    },
    async () => {
      S.shot(BOARD3, .8); routes(ONE.paths); S.setToll(1); S.setHot([JAM], .7); score(ONE.cost, 'Planned steps'); S.label('toll', `Toll ${two(1)}`, S.tollTop, 'order'); await S.wait(.3);
      for (const id of SIX) { S.boing(id, 5); S.sound('step'); S.label('f' + id, finds.includes(id) ? 'Found one' : 'Nothing cheaper', S.above(id), finds.includes(id) ? 'bad' : 'good'); await S.wait(.32); } await S.wait(.7);
      S.clearLabels(); S.setHot([]); await run(ONE.paths, .45, SIX); S.sound('win'); SIX.forEach(id => { S.setFace(id, 'happy'); S.robots[id].joy = 1; }); S.label('done', `Proven best: ${ONE.cost} steps`, S.spot([5, 0], 0, 1.1), 'good'); await S.party(); SIX.forEach(id => { S.robots[id].joy = 0; });
    }];

  const beats = [
    { id: 'title', look: 'title', ch: 0, next: 'Show me the problem',
      card: () => `<h1 class="official">Reducing Lagrangian Suboptimality in Multi-Agent Path Finding via Entropy and Graph Decomposition</h1><p class="paper">Ujjwal Mishra, Behzad Bozorgtabar, Murari Mandal, Sudipta Roy</p><p>A hundred robots share one maze, and a careful solver takes over a thousand steps too many there. We found out why, and built a new algorithm around the answer: ERLCG.</p>`,
      set() { S.shot({ ...BOARD, az: -22, el: 36, w: 14.6, h: 8.4 }, 1.6); S.toys.visible = false; score(null); },
      async play() { for (const id of names) { S.boing(id, 5); S.setFace(id, 'happy'); await S.wait(.16); } await S.wait(1.2); names.forEach(id => S.setFace(id, 'idle')); } },

    /* ================= The problem: why anybody should care ================= */
    { id: 'maze', look: 'strip', ch: 0, next: 'Who can solve this?',
      card: () => html('A hundred robots, one maze', '<p>Everyone has somewhere to be. Two robots can never share a cell or swap places. The fewer steps in total, the better.</p>'),
      set() { S.shot({ x: 0, y: 0, z: .5, az: -14, el: 52, w: 10.6, h: 9.2 }, 1.6); score(null); S.arena(MAZE, 0); S.walk(0); },
      async play() { await S.tween(1.3, k => S.arena(MAZE, k), 'lin'); await S.wait(.3); await S.tween(17, k => S.walk(k * S.walk.steps), 'lin'); S.sound('win'); } },

    { id: 'lost', look: 'tall', ch: 0, next: 'Why does that happen?',
      card: () => html('The careful solver gets lost in the maze', `${bars(['LaCAM*', 'QP-ILP'])}<p>QP-ILP is built to prove that its plan is the best. On the empty, random and room maps it beats LaCAM*, the quick solver. In the maze it falls far behind.</p><p>Its authors blame the first plan: robots plan in a random order, and narrow corridors punish that.</p><p class="note">Total steps for 100 robots, mean ± SD over 25 scenarios. Table 1 of our paper, both rows as reported in prior work.</p>`),
      set() { S.shot({ x: 0, y: 0, z: .1, az: -14, el: 50, w: 9.8, h: 8.8 }); score(null); S.arena(MAZE, 1); S.walk(0); },
      async play() { S.sound('meh'); await S.wait(.8); } },

    { id: 'three', look: 'tall', ch: 0, next: 'So what did we build?',
      card: () => html('The starting gap has exactly three parts', `<div class="sheet"><p class="eq whole"><i>δ</i><sup>(0)</sup> = Δ<sub>init</sub> + Δ<sub>dual</sub> + Δ<sub>solve</sub></p></div><p>The gap is how far a solver starts from a plan that is proven best. We show that it splits exactly:</p><ol class="stops">${TROUBLES.map(t => `<li class="wide-i"><i style="--c:${t.c}">${part(t.part)}</i><span><b>${t.name}</b><br>${t.bad}</span></li>`).join('')}</ol>`),
      set() { S.shot({ x: -.02, y: .75, z: 1, az: -6, el: 24, w: 7.5, h: 4.8 }, 1.8); score(null); S.arena(MAZE, 1); S.walk(0); },
      async play() {
        for (const [i, t] of TROUBLES.entries()) { const x = (i - 1) * 2.3; S.trouble(t.id, { x, y: 5, z: 1.2, s: 1.05 }); await S.tween(.5, k => S.trouble(t.id, { x, y: .3 + 4.7 * (1 - k), z: 1.2, s: 1.05 }), 'bounce'); S.troubleBoing(t.id, -6); S.sound('thunk'); S.label(t.id, t.name, S.troubleTop(t.id, t.top), 'bad'); await S.wait(.45); }
      } },

    { id: 'erlcg', look: 'tall', ch: 0, pill: 'Our algorithm: ERLCG', next: 'See it work, step by step',
      card: () => html('We propose a new algorithm: ERLCG', `<p>Entropy-Regularized Lagrangian Column Generation is designed around that equation. Every stage goes after one part of the gap.</p><ol class="stops">${[['Order', 'The robots with the least choice plan first.'], ['Predict', 'A forecast of the crowds puts a price on busy cells, before anyone moves.'], ['Split', 'Robots that can never meet are solved apart.']].map(([t, d], i) => `<li class="wide-i"><i style="--c:${TROUBLES[i].c}">${part(TROUBLES[i].part)}</i><span><b>${t}</b><br>${d}</span></li>`).join('')}</ol><p>It goes round until the plan is <b>proven</b> to be the best.</p>`),
      set() { S.shot({ x: 0, y: .35, z: .1, az: -12, el: 37, w: 10.9, h: 7.6 }, 1.6); score(null); S.showTrain(); },
      async play() { S.sound('pick'); await S.wait(.7); for (const [i, t] of ['ERLCG', 'Order', 'Predict', 'Split'].entries()) { S.label('car' + i, t, S.trainTop(i), i ? '' : 'order'); S.sound('step'); await S.wait(.5); } S.label('gate', 'Proven best? Then stop', S.trainTop(4), 'good'); S.sound('win'); await S.wait(.4); } },

    /* ================= Chapter 1: one town, ordering ================= */
    { id: 'muddle', look: 'title', next: 'Meet the robots',
      card: () => `${opening(1)}<p>ERLCG begins by deciding who plans first. Muddle would pick at random. To see the difference we visit one small town, and follow the whole algorithm there.</p>`,
      set() { S.shot({ ...BOARD, z: .5, az: -20, el: 38, w: 14.3, h: 9.6 }, 1.6); S.toys.visible = false; score(null); S.trouble('muddle', NEAR); },
      async play() { S.troubleBoing('muddle', 5); S.sound('pick'); for (const id of names) { S.boing(id, 5); await S.wait(.12); } } },

    { id: 'town', look: 'strip', next: 'Let them all go',
      card: () => html(`Six robots want to get home. Alone, they need ${lowerBound} steps.`, '<p>Each one walks to the ring in its own colour, one cell per step. Two robots can never share a cell or swap places. Fewer steps in total is better.</p>'),
      set() { S.shot(BOARD); score(0, 'With no traffic'); },
      async play() { let n = 0; for (const id of names) { S.boing(id, 5); S.sound('pick'); await S.drawRoute(id, alone[id], .55); n += alone[id].length - 1; score(n, 'With no traffic'); S.label('n' + id, `${alone[id].length - 1} steps`, S.above(id)); await S.wait(.2); } } },

    { id: 'crash', look: 'strip', next: 'Look at the tunnel first',
      card: () => html('But everyone goes at once, and two spots jam', '<p>Purple and Blue meet head-on in the tunnel. Three robots reach the crossroads together. Cocoa meets nobody. Finding the best plan for all of them is called Multi-Agent Path Finding, and it is <span class="keep">NP-hard</span>.</p>'),
      set() { S.shot(BOARD); routes(alone); score(null); },
      async play() {
        const rest = ['cocoa']; await S.wait(.4);
        await S.tween(1, k => putAll(alone, (jam.t - .4) * k), 'lin'); const both = [jam.cell, duo.cell];
        await Promise.all([bump(jam, 0, both), bump(duo, 1, both, k => putAll(alone, duo.t - .4 + .4 * k, rest))]); S.label('jam', `${jam.ids.length} robots crash`, LOW, 'bad'); S.label('duo', `${duo.ids.length} robots crash`, S.spot(duo.cell, -1.75, .2), 'bad');
        await S.tween(1.3, k => putAll(alone, duo.t + (alone.cocoa.length - 1 - duo.t) * k, ['cocoa']), 'lin'); S.face0('cocoa'); S.setFace('cocoa', 'happy'); S.sound('pick');
      } },

    { id: 'duel', look: 'strip', next: 'Try Blue first',
      card: () => html('Only one robot fits in the tunnel. Who plans first?', `<p id="duelP">The first robot gets its favourite route. The second one has to plan around it.</p><div class="picks">${['blue', 'purple'].map(id => `<button type="button" data-first="${id}" style="--c:${byId[id].color}"><i>${byId[id].letter}</i>${byId[id].name} first<b></b></button>`).join('')}</div>`),
      set() {
        S.show(PAIR); S.shot(TUNNEL); score(null); const seen = {}; this.seen = seen;
        const act = async first => {
          const second = PAIR.find(id => id !== first), p = plan([first, second]), more = extra(p, second), n = p.cost, A = byId[first].name, B = byId[second].name;
          document.querySelectorAll('[data-first]').forEach(b => b.setAttribute('aria-pressed', b.dataset.first === first)); S.clearRibbons(); S.clearLabels(); PAIR.forEach(id => { S.place(id, [byId[id].start], 0); S.face0(id); S.setFace(id, 'idle'); }); score(0, 'Steps together');
          $('duelP').textContent = `${A} plans first and takes the tunnel.`; S.boing(first, 6); S.sound('pick'); S.label('a', 1, S.above(first), 'order'); await S.drawRoute(first, p.paths[first], .7); await S.wait(.35);
          $('duelP').textContent = more ? `${A} plans first and takes the tunnel. ${B} has to back out and walk all the way around: ${p.paths[second].length - 1} steps instead of ${alone[second].length - 1}.` : `${A} plans first and takes the tunnel. ${B} uses the side lane, which is just as short.`;
          S.boing(second, 6); S.sound(more ? 'meh' : 'pick'); S.label('b', 2, S.above(second), 'order'); if (more) S.setFace(second, 'stuck'); await S.drawRoute(second, p.paths[second], .8); await S.wait(.4); S.clearLabels();
          await run(p.paths, .42, PAIR, 'Steps together'); S.label('sum', more ? `${more} extra steps` : 'No extra steps', S.above(second), more ? 'bad' : 'good'); if (more) S.setFace(second, 'stuck'); else S.sound('win');
          seen[first] = n; document.querySelector(`[data-first="${first}"] b`).textContent = `${n} steps`; $('next').textContent = !seen.blue ? 'Try Blue first' : !seen.purple ? 'Try Purple first' : 'Why does that matter?';
        };
        this.pick = async first => { const mine = this.now = {}; if (S.busy) { S.skip(); await playing; S.resume(); } if (this.now === mine && beats[at] === this) playing = act(first).catch(e => console.error(e)); };
        document.querySelectorAll('[data-first]').forEach(b => { b.onclick = () => this.pick(b.dataset.first); }); S.pickWith(id => PAIR.includes(id) && this.pick(id));
      },
      step() { const todo = ['blue', 'purple'].find(id => !this.seen[id]); if (todo) this.pick(todo); return !!todo; },
      async play() { for (const id of PAIR) { S.boing(id, 5); await S.wait(.15); } } },

    { id: 'stop', look: 'tall', next: 'Turn it into a rule',
      card: () => { const line = id => `<li style="--c:${byId[id].color}"><i>${byId[id].letter}</i><span>${byId[id].name}</span><b>${shortestRoutes(byId[id]).length} way${shortestRoutes(byId[id]).length > 1 ? 's' : ''} home</b></li>`, p = plan(['blue', 'purple']);
        return html('Purple has one way home. Blue has two.', `<ul class="ways">${PAIR.map(line).join('')}</ul><p>If <b>Blue</b> goes first, it gains nothing, and Purple loses ${extra(p, 'purple')} steps.</p><p>If <b>Purple</b> goes first, Blue takes the side lane and nobody loses anything.</p><p>So the robot with less choice should go first. Only shortest routes count here.</p>`, 1); },
      set() { S.show(PAIR); S.shot({ ...TUNNEL, w: 5.4, h: 6.7 }, 1.5); score(null); },
      async play() {
        const B = shortestRoutes(byId.blue), [near, far] = [B.find(r => r.join() === alone.blue.join()), B.find(r => r.join() !== alone.blue.join())];
        S.dim(1); await S.plantStop([3, 2], .08); S.boing('purple', 5); S.sound('pick'); await S.drawRoute('purple', alone.purple, .7); S.label('p', 'Purple’s only way', S.over([2, 4], .55)); await S.wait(.7);
        S.boing('blue', 5); S.sound('pick'); await S.drawRoute('blue', near, .8); S.label('b1', 'Blue: way 1', S.over([2, 0], .5)); await S.wait(.6); S.boing('blue', 5); S.sound('pick'); await S.drawRoute('blue', far, .8, 'blue2'); S.label('b2', 'Blue: way 2', S.over([0, 3], .55), 'good'); S.setFace('blue', 'happy'); await S.dim(0);
      } },

    { id: 'rule', look: 'tall', next: 'Plan in that order',
      card: () => html('Fewest routes plans first', `<div class="sheet"><p class="eq"><i>ϕ</i>(<i>a</i>) = log #SP(<i>s<sub>a</sub></i>, <i>g<sub>a</sub></i>)</p></div><table><tr><th>Planning order</th><th>Shortest routes</th><th>Flexibility <span class="eq" style="font-size:1em"><i>ϕ</i></span></th></tr>${good.order.map((id, i) => `<tr><td><span class="dot" style="--c:${byId[id].color}"></span>${i + 1}. ${byId[id].name}</td><td>${shortestRoutes(byId[id]).length}</td><td>${phi(byId[id])}</td></tr>`).join('')}</table><p>Robots with no choice claim their route. Robots with choice step aside. We call this Flexibility-Prioritized Initialization, and it takes one breadth-first search per robot.</p>`, 1),
      set() { S.shot(BOARD); score(null); },
      async play() { for (const [i, id] of good.order.entries()) { S.boing(id, 6.5); S.sound('pick'); S.label('o' + id, i + 1, S.above(id), 'order'); await Promise.all(shortestRoutes(byId[id]).map((r, k) => S.drawRoute(id, r, .4, id + k))); await S.wait(.15); } } },

    { id: 'plan', look: 'strip', next: 'What did that save?',
      card: () => html(`One robot at a time, and the plan drops from ${bad.cost} to ${good.cost} steps`, `<p>Each robot takes its best route around the ones before it. Blue steps aside for free, so Purple walks straight home. But look at the crossroads: Rose still has to walk all the way around the block.</p>`, 2),
      set() { S.shot(BOARD); score(0, 'Planned steps'); },
      async play() { let n = 0; for (const [i, id] of good.order.entries()) { S.boing(id, 5); S.sound('pick'); S.label('o' + id, i + 1, S.above(id), 'order'); await S.drawRoute(id, good.paths[id], .6); n += good.paths[id].length - 1; score(n, 'Planned steps'); if (extra(good, id)) { S.setFace(id, 'stuck'); S.label('w' + id, `+${extra(good, id)}`, S.beside(id, id === 'rose' ? -.85 : .85, .55), 'bad'); } await S.wait(.25); } await S.wait(.5); S.clearLabels(); await run(good.paths, .5); S.sound('meh'); for (const id of names) if (extra(good, id)) { S.setFace(id, 'stuck'); S.label('w' + id, `${extra(good, id)} extra step${extra(good, id) > 1 ? 's' : ''}`, S.above(id), 'bad'); } } },

    { id: 'gap', look: 'tall', next: 'On to the crossroads',
      card: () => html(`The first plan starts ${bad.cost - good.cost} steps closer to perfect`, `${compare(['Unlucky order', bad], ['Fewest routes first', good])}<p>Coral blocks are extra steps. A random order needs ${stats.mean.toFixed(1)} on average here. No plan can beat ${lowerBound}, so whatever is above that is the gap. Our paper splits it into three parts:</p>${ledger(2, ['init'])}<p>The tunnel runs smoothly now. The gap that is left sits at the crossroads.</p>`),
      set() { S.shot({ ...BOARD, z: .8, w: 12.9, h: 9 }); routes(good.paths); putAll(good.paths, 20); names.forEach(id => { S.face0(id); S.setFace(id, 'happy'); }); score(null); },
      async play() { await cheer('muddle', BY); } },

    /* ================= Chapter 2: same town, second trouble ================= */
    { id: 'tolls', look: 'title', ch: 2, next: 'Look at the crossroads',
      card: () => `${opening(2)}<p>The tunnel runs smoothly now, but the crossroads still costs ${good.cost - lowerBound} extra steps. Fog is why: a robot that plans early can’t see who comes later. So ERLCG makes a forecast.</p>`,
      set() { S.shot({ ...BOARD, z: .5, az: -20, el: 38, w: 14.3, h: 9.6 }, 1.6); S.toys.visible = false; score(null); S.trouble('fog', NEAR); },
      async play() { S.sound('pick'); await S.tween(1.3, k => S.setToll(1.5 * k), 'out'); for (const id of jam.ids) { S.boing(id, 5); await S.wait(.14); } } },

    { id: 'trial', look: 'strip', ch: 2, next: 'Try it without a toll',
      card: () => html('Three robots need the crossroads. Does a toll help?', `<p id="trialP">Green has the fewest routes here, so it plans first. Then Yellow, then Rose. We try the same order twice.</p><div class="picks">${[['no', 'No toll'], ['toll', 'With a toll']].map(([k, t]) => `<button type="button" class="try" data-try="${k}">${t}<b></b></button>`).join('')}</div>`),
      set() {
        S.show(TRIO); S.shot({ ...CROSS, x: 1.35, w: 8 }); score(null); const seen = this.seen = {};
        const act = async key => {
          const on = key === 'toll', p = plan(TRIO, on ? tollAt(LOG) : []), say = t => { $('trialP').textContent = t; };
          document.querySelectorAll('[data-try]').forEach(b => b.setAttribute('aria-pressed', b.dataset.try === key)); S.clearRibbons(); S.clearLabels(); S.setHot([]); TRIO.forEach(id => { S.place(id, [byId[id].start], 0); S.face0(id); S.setFace(id, 'idle'); }); score(0, 'Steps together'); const before = plan(TRIO), saved = before.cost - p.cost; if (on && 'no' in seen) ['green', 'rose'].forEach(id => S.ghost(id, before.paths[id]));
          if (on) { say('A toll goes up on the busy cell, before anybody plans.'); S.sound('pick'); await S.tween(.8, k => { S.setToll(LOG * k); S.setHot([JAM], k * .7); }, 'out'); S.label('toll', `Toll ${two(LOG)}`, S.tollTop, 'order'); await S.wait(.5); } else S.setToll(0);
          say(on ? 'Green sees the toll and turns one cell earlier. That is just as short.' : 'Green drives straight through. It can’t know that two more robots are coming.'); S.boing('green', 6); S.sound('pick'); S.label('g', 1, S.above('green'), 'order'); await S.drawRoute('green', p.paths.green, .7); if (on) S.label('gx', 'Turns earlier', S.beside('green', .1, 1.75), 'good'); await S.wait(1);
          S.unlabel('gx'); S.boing('yellow', 6); S.sound('pick'); S.label('y', 2, S.above('yellow'), 'order'); await S.drawRoute('yellow', p.paths.yellow, .7); await S.wait(.4);
          say(on ? 'Now the way is free. Yellow waits one step, and Rose walks straight home.' : `Yellow waits one step. Rose finds its way blocked and walks around the whole block: ${p.paths.rose.length - 1} steps instead of ${alone.rose.length - 1}.`); S.boing('rose', 6); S.sound(on ? 'pick' : 'meh'); S.label('r', 3, S.above('rose'), 'order'); if (!on) S.setFace('rose', 'stuck'); await S.drawRoute('rose', p.paths.rose, on ? .7 : 1.1); await S.wait(.6);
          S.clearLabels(); await run(p.paths, .42, TRIO, 'Steps together'); S.setFace('rose', on ? 'happy' : 'stuck'); S.label('sum', on ? `Saves ${saved} steps` : `${extra(p, 'rose')} extra steps`, S.above('rose'), on ? 'good' : 'bad'); if (on) { say(`${p.cost} steps instead of ${before.cost}. Green lost nothing by turning earlier, and Rose no longer walks around the block.`); S.sound('win'); S.party(); } else S.sound('meh');
          seen[key] = p.cost; document.querySelector(`[data-try="${key}"] b`).textContent = `${p.cost} steps`; $('next').textContent = !('no' in seen) ? 'Try it without a toll' : !('toll' in seen) ? 'Now add the toll' : 'Who sets the toll?';
        };
        this.pick = async key => { const mine = this.now = {}; if (S.busy) { S.skip(); await playing; S.resume(); } if (this.now === mine && beats[at] === this) playing = act(key).catch(e => console.error(e)); };
        document.querySelectorAll('[data-try]').forEach(b => { b.onclick = () => this.pick(b.dataset.try); });
      },
      step() { const todo = ['no', 'toll'].find(k => !(k in this.seen)); if (todo) this.pick(todo); return !!todo; },
      async play() { for (const id of TRIO) { S.boing(id, 5); await S.wait(.15); } } },

    { id: 'forecast', look: 'tall', ch: 2, next: 'What else do tolls do?',
      card: () => html('Count heads first, then set the tolls', `<div class="sheet"><p class="eq"><i>ω</i>(<i>v</i>, <i>t</i>) = log <i>ρ</i>(<i>v</i>, <i>t</i>)</p></div><p><span class="eq in"><i>ρ</i></span> is how many robots would stand on a cell at one step if each ignored the others. The crossroads gets ${heads}, so its toll is log ${heads} = <b>${two(LOG)}</b>. The tunnel gets ${duo.ids.length}, so its toll is log ${duo.ids.length} = <b>${two(LOG2)}</b>.</p><p>Then everyone plans again in the same order, and the tolls tell the early robots what is coming.</p>${compare(['Without tolls', good], ['With tolls', best])}<p>The whole town saves ${good.cost - best.cost} steps.</p>`, 3),
      set() { S.shot({ ...BOARD, w: 12.4 }); routes(alone); score(null); },
      async play() {
        for (let k = 1; k <= WHEN; k++) { await S.tween(.55, x => { putAll(alone, k - 1 + x); if (k === WHEN) { huddle(x); huddle(x, duo.ids); } }, 'lin'); S.sound('step'); await S.wait(.12); }
        [...jam.ids, ...duo.ids].forEach(id => { S.face0(id); S.setFace(id, 'stuck'); }); S.setHot([JAM, duo.cell]); S.label('jam', `${heads} heads`, S.over(JAM, 1.35), 'bad'); S.label('duo', `${duo.ids.length} heads`, S.over(duo.cell, 1.35), 'bad'); await S.wait(.8);
        S.sound('pick'); await S.tween(.9, k => { S.setToll(LOG * k); S.label('toll', `Toll ${two(LOG * k)}`, S.tollTop, 'order'); S.label('toll2', `Toll ${two(LOG2 * k)}`, S.spot(duo.cell, -1.5, .5), 'order'); }, 'out'); await S.wait(.8);
        S.unlabel('jam'); S.unlabel('duo'); S.clearRibbons(); await S.tween(.6, k => { for (const id of names) { const R = S.robots[id]; R.size = 1; R.ox = R.oz = 0; S.place(id, alone[id], WHEN * (1 - k)); } }, 'io'); names.forEach(id => { S.robots[id].step = 0; S.face0(id); S.setFace(id, 'idle'); });
        const SAY = { blue: 'Steps aside', green: 'Turns earlier', yellow: 'Waits a step', rose: 'Straight home' };
        for (const id of best.order) { S.boing(id, 6); S.sound('pick'); await S.drawRoute(id, best.paths[id], .5); S.setFace(id, extra(best, id) ? 'stuck' : 'happy'); if (SAY[id]) S.label('q' + id, SAY[id], S.above(id), extra(best, id) ? '' : 'good'); } S.sound('win');
      } },

    { id: 'floor', look: 'tall', ch: 2, next: 'Let me set the toll',
      card: () => html(`Tolls also prove that ${best.cost} is the best`, `<p><b>Our plan takes ${best.cost} steps.</b> With no traffic the robots need ${lo2}, and no plan can go lower. That is the floor. So could there still be a plan with ${lo2}?</p>${meter(lo2, best.cost)}<p>Now charge the tolls. Yellow and Rose can’t get past the crowd for free: they pay or they wait. So even the cheapest routes cost more, and the floor rises to <b>${two(forecastFloor)}</b>.</p><p>Steps are whole numbers, so <b>${lo2} is ruled out and ${best.cost} is proven to be the best.</b> The solver can stop searching.</p>`),
      set() { S.shot(BOARD); routes(best.paths); score(null); S.setToll(LOG); S.setHot([JAM], .7); S.label('toll', `Toll ${two(LOG)}`, S.tollTop, 'order'); },
      async play() { await S.wait(.9); for (const id of ['yellow', 'rose']) { S.boing(id, 5); S.sound('pick'); S.label('p' + id, 'Pays or waits', S.above(id)); await S.wait(.35); } await S.tween(1.2, k => setMeter(lo2 + (forecastFloor - lo2) * k, best.cost), 'out'); S.sound('win'); } },

    { id: 'keeper', look: 'strip', ch: 2, next: 'Why the log?',
      card: () => html('You set the toll. Close the gap from both sides.', `<div class="keeper"><label for="toll">Toll <b id="tollNum">0.00</b></label><input id="toll" type="range" min="0" max="3" step="0.05" value="0"></div>${meter(lo2, good.cost)}<p id="say"></p>`),
      set() {
        S.shot({ ...CROSS, x: 1.35, w: 8 }); score(null); let was = '', cheered = false;
        this.setToll = v => {
          toll = v; const p = v ? plan(fpiOrder, tollAt(v)) : good, sig = TRIO.map(id => p.paths[id].join()).join('|'), f = floorAt(v);
          $('tollNum').textContent = two(v); S.setToll(v); setMeter(f, p.cost); S.setHot([JAM], v ? .7 : 0);
          if (sig !== was) { const moved = TRIO.filter(id => !was || !was.split('|').includes(p.paths[id].join())); for (const id of TRIO) S.ribbon(id, p.paths[id]); if (was) moved.forEach(id => S.boing(id, 6)); was = sig; }
          S.clearLabels(); for (const id of TRIO) { const x = extra(p, id), r = p.paths[id], pays = v && r[WHEN] && r[WHEN].join() === JAM.join(); S.setFace(id, x > 1 ? 'stuck' : 'happy'); S.label('p' + id, x > 1 ? `${x} extra steps` : x ? 'Waits a step' : pays ? `Pays ${two(v)}` : away(p, id) ? 'Turns earlier' : 'Straight through', S.above(id, 1.16), x > 1 ? 'bad' : x || pays || !v ? '' : 'good'); }
          if (v) S.label('toll', `Toll ${two(v)}`, S.tollTop, 'order');
          $('say').textContent = !v ? `No toll: Green drives straight through and Rose walks around the block. The plan takes ${p.cost} steps.` : v < .999 ? `Green turns earlier, so Rose can go straight home. The plan drops to ${p.cost}, and the floor climbs.` : v < 1.001 ? `Floor and plan meet, so ${p.cost} steps is perfect.` : 'The plan stays short, but robots would rather wait than pay this much. The floor sinks again.';
          if (Math.abs(v - 1) < .001 && !cheered) { cheered = true; S.sound('win'); S.party(); } else S.sound('step');
        };
        const range = $('toll'); range.oninput = () => { range.style.setProperty('--at', range.value / 3 * 100 + '%'); this.setToll(+range.value); }; this.setToll(0);
      },
      async play() { await S.wait(.2); } },

    { id: 'sweet', look: 'tall', ch: 2, next: 'What did that change?',
      card: () => html('The headcount lands close to the best toll', `${curve()}<p>Any toll gets Green to turn, so the plan drops to ${best.cost} at once. The floor is pickier. Set the toll too high and robots dodge it, so the floor sinks.</p><p>The log keeps tolls gentle: 2 robots cost ${two(Math.log(2))}, 3 cost ${two(LOG)}, 6 cost ${two(Math.log(6))}. It works here because Yellow and Rose can’t dodge for free.</p>`),
      set() { S.shot({ ...CROSS, x: 1.35, w: 7.6 }); score(null); for (const id of TRIO) S.ribbon(id, best.paths[id]); S.setHot([JAM], .7); S.setToll(LOG); S.label('toll', `Toll ${two(LOG)}`, S.tollTop, 'order'); },
      async play() { await S.wait(.5); await S.tween(1.3, k => { const t = LOG + (3 - LOG) * k; S.setToll(t); S.label('toll', `Toll ${two(t)}`, S.tollTop, 'order'); }); ['yellow', 'rose'].forEach(id => { S.setFace(id, 'stuck'); S.boing(id, -5); }); await S.wait(.5); await S.tween(1, k => { const t = 3 - (3 - LOG) * k; S.setToll(t); S.label('toll', `Toll ${two(t)}`, S.tollTop, 'order'); }); jam.ids.forEach(id => S.setFace(id, 'idle')); } },

    { id: 'gap2', look: 'tall', ch: 2, next: 'On to the islands',
      card: () => html(`The gap was ${neat(GAPS[0].all)}, then ${neat(GAPS[1].all)}. Now it is ${neat(GAPS[2].all)}.`, `${ledger(3, ['init', 'dual'])}<p>Tolls helped twice. They showed Green a better route, so the plan got shorter. And they raised the floor, so the solver knows it is done.</p><p>Setting tolls from the headcount before the search starts is called Entropy-Guided Dual Warm-Start.</p>`),
      set() { S.shot({ ...BOARD, z: .8, w: 12.9, h: 9 }); routes(best.paths); S.setToll(LOG); putAll(best.paths, 20); names.forEach(id => { S.face0(id); S.setFace(id, 'happy'); }); score(null); },
      async play() { names.forEach(id => { S.robots[id].joy = 1; }); await cheer('fog', BY); await S.wait(.5); names.forEach(id => { S.robots[id].joy = 0; }); } },

    /* ================= Chapter 3: same town, third trouble ================= */
    { id: 'islands', w: I, look: 'title', ch: 3, next: 'See the choices',
      card: () => `${opening(3)}<p>By now every robot has a few good routes to choose from, and Tangle throws them all into one big puzzle. So ERLCG takes the puzzle apart first.</p>`,
      set() { S.show(SIX); S.toys.visible = false; S.shot({ ...BOARD3, z: .5, az: -20, el: 40, w: 14.6, h: 10 }, 1.6); score(null); S.trouble('tangle', { ...NEAR, s: 1.6 }); },
      async play() { S.sound('pick'); for (const id of SIX) { S.boing(id, 5); await S.wait(.13); } } },

    { id: 'choices', w: I, look: 'strip', ch: 3, next: 'Who can collide?',
      card: () => html(`Six robots with four routes each make ${nf(I.combos(SIX))} combinations`, '<p>Each robot keeps its four best routes. A route can go another way, or wait a step first. The solver needs one per robot, so that nobody collides.</p>'),
      set() { S.show(SIX); S.shot(BOARD3); score(1, 'Combinations'); },
      async play() { for (const [i, id] of SIX.entries()) { S.boing(id, 6); S.sound('pick'); await fan(id, .45); S.label('k' + id, `${I.pool(id).length} routes`, S.above(id)); score(I.combos(SIX.slice(0, i + 1)), 'Combinations'); await S.wait(.15); } } },

    { id: 'ropes', w: I, look: 'strip', ch: 3, next: 'Cut the town',
      card: () => { const alone1 = groups(SIX).filter(g => g.length === 1).map(g => I.byId[g[0]].name); return html('Tie two robots together if their routes can collide', `<p>Out of ${SIX.length * (SIX.length - 1) / 2} possible pairs, only ${I.links(SIX).length} need a rope. ${alone1[0]} needs none at all. What one group chooses can never affect another group.</p>`, 4); },
      set() { S.show(SIX); S.shot(BOARD3); score(I.combos(SIX), 'Combinations'); SIX.forEach(id => I.pool(id).forEach((r, k) => S.ribbon(id, r, 1, id + k, k * .0016))); },
      async play() { await S.wait(.2); for (const [a, b] of I.links(SIX)) { S.boing(a, 5); S.boing(b, 5); S.sound('pick'); await S.tie(a, b, .6); await S.wait(.15); } } },

    { id: 'split', w: I, look: 'strip', ch: 3, next: 'Add more robots',
      card: () => { const g = groups(SIX), apart = g.reduce((n, x) => n + I.choose(x).cost, 0), whole = I.choose(SIX).cost;
        return html(`${nf(I.combos(SIX))} combinations become ${left(SIX)}`, `<p>Each island is solved alone: ${g.map(x => I.combos(x)).join(' + ')}. ${apart === whole ? `The best total is ${apart} steps either way, so nothing is lost.` : ''}</p>`, 5); },
      set() { S.show(SIX); S.shot({ ...BOARD3, w: 15.2, h: 7.6 }); score(I.combos(SIX), 'Combinations'); ropesOn(SIX); },
      async play() {
        const g = groups(SIX), from = I.combos(SIX), to = left(SIX); await S.wait(.35); S.sound('thunk');
        await S.tween(1.5, k => { setGaps([OPEN * k, OPEN * k], SIX); score(Math.round(from * (to / from) ** Math.min(1, Math.max(0, k))), 'Combinations'); }, 'back');
        score(to, 'Combinations'); SIX.forEach(id => S.boing(id, -5)); await S.wait(.4);
        S.clearRopes();
        for (const x of g) { const pick = I.choose(x).paths; x.forEach(id => S.boing(id, 4)); S.sound('pick'); await Promise.all(x.map(id => S.drawRoute(id, pick[id], .4))); await S.tween(span(pick, x) * .3, k => putAll(pick, k * span(pick, x), x), 'lin'); x.forEach(id => { S.face0(id); S.setFace(id, 'happy'); S.robots[id].joy = 1; }); S.sound('step'); }
        S.sound('win'); await S.party(); SIX.forEach(id => { S.robots[id].joy = 0; });
      } },

    { id: 'merge', w: I, look: 'strip', ch: 3, next: 'So when does it help?',
      card: () => html('<span id="mergeH"></span>', `<p id="mergeP"></p><div class="picks"><button type="button" id="more">Add a robot</button><button type="button" class="plain" id="fewer">Take one away</button></div>`),
      set() {
        S.show(SIX); S.shot({ ...BOARD3, w: 15.2, h: 7.8 }); let n = SIX.length, gap = gapsFor(SIX), move = Promise.resolve();
        const say = ids => {
          const g = groups(ids), k = g.length, late = ids.slice(SIX.length).map(id => I.byId[id].name);
          $('mergeH').textContent = `${cap(WORD[ids.length])} robots, ${WORD[k]} island${k > 1 ? 's' : ''}`;
          $('mergeP').textContent = !late.length ? 'Each island is still solved alone. What happens when more robots arrive?' : k > 1 ? `${late[0]}’s routes reach across, so two islands have to be solved as one.` : `${late[late.length - 1]} walks right through and ties the rest together. With one big island, splitting saves nothing.`;
          $('more').disabled = ids.length === EIGHT.length; $('fewer').disabled = ids.length === SIX.length; score(left(ids), 'Combinations');
        };
        const to = async m => {
          if (m < SIX.length || m > EIGHT.length || m === n) return; const grew = m > n; n = m; const ids = EIGHT.slice(0, n), from = [...gap], goal = gapsFor(ids), fresh = ids[n - 1];
          say(ids); S.clearRopes(); if (!grew) S.show(ids); S.sound(grew ? 'pick' : 'step');
          await S.tween(.8, k => { gap = from.map((x, i) => x + (goal[i] - x) * k); setGaps(gap, ids.filter(id => S.robots[id].g.visible)); }, 'io'); gap = goal; setGaps(gap, ids);
          if (grew) { S.show(ids); S.sound('thunk'); await S.tween(.45, k => { S.robots[fresh].lift = 3 * (1 - k); }, 'bounce'); S.robots[fresh].lift = 0; S.boing(fresh, -7); }
          const L = I.links(ids); await Promise.all(L.map(([a, b]) => S.tie(a, b, .4)));
          if (groups(ids).length === 1) { ids.forEach(id => S.setFace(id, 'stuck')); S.sound('meh'); } else ids.forEach(id => S.setFace(id, 'idle'));
        };
        this.change = d => { const here = this; playing = move = move.then(() => beats[at] === here && to(n + d)).catch(e => console.error(e)); return move; };
        $('more').onclick = () => this.change(1); $('fewer').onclick = () => this.change(-1);
        setGaps(gap, SIX); ropesOn(SIX); say(SIX);
      },
      async play() { await S.wait(.2); } },

    { id: 'sparse', w: I, look: 'tall', ch: 3, next: 'Add it all up',
      card: () => html('Splitting works while the crowd is thin', `<table><tr><th>Robots</th><th>Islands</th><th>All together</th><th>Split up</th></tr>${[6, 7, 8].map(n => { const ids = EIGHT.slice(0, n); return `<tr><td>${n}</td><td>${groups(ids).length}</td><td>${nf(I.combos(ids))}</td><td><b>${nf(left(ids))}</b></td></tr>`; }).join('')}</table><p>These are the combinations to try in our town. The fewer routes cross the whole town, the more ERLCG can split.</p><div class="sheet"><p><span class="eq in"><i>ϵ</i></span> = plan found − best plan in the pool</p></div><p>Splitting trims <span class="eq in"><i>ϵ</i></span>, the steps left on the table when a solver runs out of time.</p>`),
      set() { S.show(SIX); S.shot({ ...BOARD3, z: .8, w: 15, h: 9 }); score(null); setGaps(gapsFor(SIX), SIX); ropesOn(SIX); SIX.forEach(id => S.setFace(id, 'happy')); },
      async play() { await cheer('tangle', BY); } },

    { id: 'recipe', look: 'tall', ch: 3, next: 'Back to the maze',
      card: () => { const got = [`Purple has ${shortestRoutes(byId.purple).length}, Cocoa has ${shortestRoutes(byId.cocoa).length}`, `${good.cost} steps instead of ${bad.cost}`, `${best.cost} steps, and the floor rises to ${two(forecastFloor)}`, `${groups(SIX).length} groups that never meet`, `${left(SIX)} combinations instead of ${nf(I.combos(SIX))}`];
        return html('What each step did for our town', `<ol class="stops">${STEPS.map((t, i) => `<li><i style="--c:${[TROUBLES[0].c, TROUBLES[0].c, TROUBLES[1].c, TROUBLES[2].c, TROUBLES[2].c][i]}">${i + 1}</i><span><b>${t}</b><br>${got[i]}</span></li>`).join('')}</ol><p>If a gap is still left, the solver adjusts the tolls, looks for new routes and splits again.</p>`); },
      set() { fixes(3); S.shot(BOARD); routes(best.paths); S.setToll(LOG); score(null); },
      async play() { await S.wait(.5); await run(best.paths, .6, names, null); S.sound('win'); names.forEach(id => { S.robots[id].joy = 1; }); await S.party(); names.forEach(id => { S.robots[id].joy = 0; }); } },

    /* ================= Chapter 4: the results ================= */
    { id: 'back', look: 'tall', ch: 4, next: 'And the other maps?',
      card: () => html('Back in the maze, now with ERLCG', `${bars(['QP-ILP', 'LaCAM*', 'ERLCG'])}<p>ERLCG orders, predicts and splits before it solves. On the map where QP-ILP got lost, it takes the fewest steps of all five solvers.</p><p class="note">Total steps for 100 robots, mean ± SD over 25 scenarios. Table 1 of our paper.</p>`),
      set() { S.shot({ x: 0, y: 0, z: .1, az: -14, el: 50, w: 9.8, h: 8.8 }, 1.6); score(null); S.arena(MAZE, 0); S.walk(0); },
      async play() { await S.tween(1.3, k => S.arena(MAZE, k), 'lin'); S.sound('win'); await S.tween(17, k => S.walk(k * S.walk.steps), 'lin'); } },

    { id: 'table', look: 'tall wide', ch: 4, next: 'Is it ready for quantum?',
      card: () => { const maps = Object.keys(BENCH), who = BENCH[maps[0]].rows.map(r => r[0]);
        return html('Seven maps, a hundred robots', `<table class="results"><tr><th>Map</th>${who.map(n => `<th${n === 'ERLCG' ? ' class="ours"' : ''}>${n}</th>`).join('')}</tr>${maps.map(m => { const R = BENCH[m].rows, low = Math.min(...R.map(r => r[1])); return `<tr data-map="${m}"><td><button type="button" aria-label="${m}"><span class="long">${m}</span><span class="short">${m.split('-')[0]}</span></button></td>${R.map(([n, x, sd]) => `<td class="${n === 'ERLCG' ? 'ours' : ''}${x === low ? ' low' : ''}">${x.toFixed(1)}<small>± ${sd.toFixed(1)}</small></td>`).join('')}</tr>`; }).join('')}</table><p class="note">Table 1: total steps, mean ± SD over 25 scenarios. Bold is lowest. Baselines are as reported in prior work.</p>`); },
      set() {
        score(null); const all = Object.keys(BENCH); let i = -1;
        this.open = m => {
          const first = i < 0; i = all.indexOf(m); document.querySelectorAll('[data-map]').forEach(r => r.classList.toggle('on', r.dataset.map === m));
          S.shot({ x: 0, y: 0, z: .1, az: -10, el: 54, w: 9.8, h: 9.4 }, first ? 1.4 : .8); S.arena(m, 0); S.walk(0); return S.tween(1.1, k => { if (all[i] === m) S.arena(m, k); }, 'lin');
        };
        this.move = d => { const n = i + d; if (all[n]) { S.sound('step'); this.open(all[n]); } };
        document.querySelectorAll('[data-map]').forEach(r => { r.onclick = () => { S.sound('pick'); this.open(r.dataset.map); }; });
        this.open(all[0]);
      },
      async play() { await S.wait(.1); } },

    { id: 'quantum', look: 'tall', ch: 4, pill: 'Quantum-ready: Islands on a chip', next: 'See the whole algorithm',
      card: () => { const last = CHIP[CHIP.length - 1], x = n => 44 + (n - 20) / 80 * 178, y = v => 134 - v / 560 * 118, path = k => CHIP.map(r => `${x(r[0])},${y(r[k]).toFixed(1)}`).join(' '), dots = (k, ok) => CHIP.map(r => `<circle cx="${x(r[0])}" cy="${y(r[k]).toFixed(1)}" r="7.5" fill="${ok(r) ? '#7fd3a8' : '#ff8f7a'}" stroke="#fffdf9" stroke-width="3"/>`).join('');
        return html('The pieces fit on a quantum chip', `<svg class="curve" viewBox="0 0 384 176" role="img" aria-label="At ${last[0]} robots the whole puzzle needs ${last[1]} variables and does not fit. The largest island needs ${last[3]} and fits at every size tested.">
          <line x1="44" x2="232" y1="${y(150)}" y2="${y(150)}" stroke="#5b4a5e" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 7"/>
          ${[0, 250, 500].map(v => `<text x="32" y="${y(v) + 5}" text-anchor="end">${v}</text>`).join('')}${CHIP.map(r => `<text x="${x(r[0])}" y="156" text-anchor="middle">${r[0]}</text>`).join('')}<text x="133" y="173" text-anchor="middle">Robots</text>
          <polyline points="${path(1)}" fill="none" stroke="#ffb5a4" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${path(3)}" fill="none" stroke="#cdbcf0" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>${dots(1, r => r[2])}${dots(3, () => true)}
          <text x="243" y="${y(last[1]) + 5}" class="big">Whole puzzle: ${last[1]}</text><text x="243" y="${y(150) - 3}" class="big">Chip limit: about 150</text><text x="243" y="${y(last[3]) + 13}" class="big">Largest island: ${last[3]}</text></svg>
          <p>ERLCG can write each puzzle as a QUBO, the form a quantum annealer takes. A D-Wave Pegasus chip has room for about 150 variables that are tightly linked.</p><p>The whole puzzle fits only at ${CHIP[0][0]} robots. <b>The largest island fits at every size we tested, up to ${last[0]} robots.</b></p>
          <p class="note">Variables on empty-32-32. Green fits, coral does not. Checked offline on the chip’s wiring layout, with no quantum hardware used yet.</p>`); },
      set() { S.shot({ x: 0, y: .75, z: -.1, az: -10, el: 36, w: 9.7, h: 7.8 }, 1.6); score(null); S.beads.show('high'); S.beads.light(0); },
      async play() {
        const last = CHIP[CHIP.length - 1]; await S.wait(.3); S.label('b', `Whole puzzle: ${last[1]} variables`, S.point(0, 4.5, 0)); await S.beads.go('sit', .7, 'lin'); S.sound('thunk'); await S.beads.wobble(.9); S.sound('meh'); S.label('b', 'Too tangled to fit', S.point(0, 4.5, 0), 'bad'); await S.beads.go('ball', .8, 'back'); await S.wait(.9);
        S.unlabel('b'); S.sound('pick'); await S.beads.go('split', 1.3, 'back'); S.label('b', 'ERLCG splits it into islands', S.point(0, 4.15, -1.4), 'good'); await S.wait(1.1);
        S.unlabel('b'); await S.beads.go('fit', 1, 'io'); S.sound('thunk'); await S.tween(.5, k => S.beads.light(k)); S.label('b', `Largest island: ${last[3]} variables, fits`, S.point(0, .1, 2.25), 'good'); S.sound('win'); await S.wait(.4);
      } },

    { id: 'end', w: I, look: 'tall algo', ch: 4, pill: 'ERLCG from start to finish', next: 'Next step',
      card: () => html('How ERLCG works, step by step', `<ol class="steps">${ALGO.slice(0, 3).map(algoRow).join('')}<li class="loop"><ol>${ALGO.slice(3).map((r, i) => algoRow(r, i + 3)).join('')}</ol><p>Found a cheaper route? Back to step 4. If nobody does, the plan is <b>proven best</b>.</p></li></ol>`),
      set() {
        S.show(SIX); S.shot(BOARD3); score(null); this.now = 0; this.turn = null;
        const act = n => {
          this.now = n; document.querySelectorAll('[data-do]').forEach(r => { const k = +r.dataset.do; r.classList.toggle('on', k === n); r.classList.toggle('done', k < n); r.firstElementChild.setAttribute('aria-expanded', k === n); });
          $('next').textContent = n < ALGO.length ? 'Next step' : 'Play again'; const c = $('card'), r = document.querySelector('[data-do].on').getBoundingClientRect(), box = c.getBoundingClientRect(), foot = $('nav').offsetHeight + 24; // on small screens the list scrolls along
          if (r.bottom > box.bottom - foot) c.scrollTop += r.bottom - box.bottom + foot; else if (r.top < box.top + 12) c.scrollTop -= box.top + 12 - r.top; wash(); return ACTS[n - 1]();
        };
        this.act = act; this.pick = async n => { const mine = this.turn = {}; if (S.busy) { S.skip(); await playing; S.resume(); } if (this.turn === mine && beats[at] === this) playing = act(+n).catch(e => console.error(e)); };
        this.move = d => { const n = this.now + d; if (n >= 1 && n <= ALGO.length) this.pick(n); };
        document.querySelectorAll('[data-do] button').forEach(b => { b.onclick = e => { if (e.detail) b.blur(); this.pick(+b.parentElement.dataset.do); }; });
      },
      step() { if (this.now >= ALGO.length) return false; this.pick(this.now + 1); return true; },
      async play() { await this.act(1); } },
  ];

  /* ---------- moving through the story ---------- */
  S.setFree(() => { // the part of the screen the card leaves for the board
    const c = $('card'), W = innerWidth, H = innerHeight, top = $('hud').offsetHeight + 22, tallScreen = matchMedia('(max-aspect-ratio:1/1)').matches, r = c.getBoundingClientRect();
    if (tallScreen || root.className.includes('strip')) return { x: 0, y: top, w: W, h: Math.max(140, r.top - top) };
    if (root.className.includes('title')) return { x: r.right, y: 0, w: W - r.right, h: H };
    return { x: 0, y: top * .6, w: r.left, h: H - top * .6 };
  });
  async function go(i) {
    const mine = ++turn; S.skip(); await playing; if (mine !== turn) return; S.resume();
    at = (i + beats.length) % beats.length; const b = beats[at];
    root.className = b.look + ' pop' + (at === 0 ? ' first' : ''); $('content').innerHTML = b.card(); $('next').textContent = b.next; $('back').disabled = at === 0; $('chapterName').textContent = b.pill ?? CHAPTERS[b.ch ?? 1].filter(Boolean).join(': '); fixes(Math.min(3, Math.max(0, (b.ch ?? 1) - 1))); $('fixes').hidden = ['title', 'maze', 'lost', 'erlcg', 'quantum', 'end'].includes(b.id);
    void $('content').offsetWidth; S.reset(b.w); b.set(); try { history.replaceState(null, '', '#' + b.id); } catch {}
    setTimeout(() => root.classList.remove('pop'), 600);
    playing = Promise.resolve(b.play()).catch(e => console.error(e));
  }
  async function next() {
    if (S.busy) { S.skip(); await playing; S.resume(); return; } // first press finishes the animation, second moves on
    if (beats[at].step?.()) return; // some scenes have more to show before moving on
    go(at + 1);
  }
  const b3 = () => beats[at].id === 'merge';
  const back = () => { if (at) go(at - 1); };
  $('next').onclick = next;
  $('back').onclick = back;
  $('mute').onclick = e => { S.muted = !S.muted; e.currentTarget.textContent = S.muted ? 'Sound off' : 'Sound on'; e.currentTarget.setAttribute('aria-pressed', S.muted); };
  $('full').onclick = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()?.catch?.(() => {}); } catch {} };
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(), onButton = e.target.closest?.('button'), dial = $('toll');
    if (['table', 'end'].includes(beats[at].id) && ['arrowup', 'arrowdown'].includes(k)) { e.preventDefault(); beats[at].move(k === 'arrowdown' ? 1 : -1); return; }
    if (b3() && ['arrowup', 'arrowdown'].includes(k)) { e.preventDefault(); beats[at].change(k === 'arrowup' ? 1 : -1); return; }
    if (dial && ['arrowup', 'arrowdown'].includes(k)) { e.preventDefault(); dial.value = +dial.value + (k === 'arrowup' ? .05 : -.05); dial.oninput(); return; }
    if ((k === ' ' || k === 'enter') && onButton) return;
    if ([' ', 'arrowright', 'pagedown', 'enter'].includes(k)) { e.preventDefault(); next(); }
    else if (['arrowleft', 'pageup'].includes(k)) { e.preventDefault(); back(); }
    else if (k === 'r') go(at); else if (k === 'm') $('mute').click(); else if (k === 'f') $('full').click();
    else if (beats[at].id === 'duel') { const id = PAIR.find(id => byId[id].letter.toLowerCase() === k); if (id) beats[at].pick(id); }
  });
  addEventListener('hashchange', () => { const i = beats.findIndex(b => '#' + b.id === location.hash); if (i >= 0 && i !== at) go(i); });

  const boot = () => { S.start(); const i = beats.findIndex(b => '#' + b.id === location.hash); go(Math.max(0, i)); };
  Promise.all(['600 20px Fredoka', '500 20px Fredoka', '600 16px Nunito', '800 16px Nunito', '16px TexMain', '16px TexMath'].map(f => document.fonts.load(f))).catch(() => {}).then(boot);
}
