/* The 3D world: board, robots, routes, signs, camera, sound. It knows nothing about the story. */
const Stage = (() => {
  const ROBOTS = Object.entries(LOOKS).map(([id, look]) => ({ id, ...look })); // everyone who appears on any board
  let world = Town, W = world.W, H = world.H;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('world'), labelLayer = document.getElementById('labels');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;

  // Palette
  const PEACH = '#ffd9c7', MINT = '#bfe8d4', BABY = '#bfddf5', LAV = '#d9ccf2', BLUSH = '#f9c6d3', CORAL = '#ff8f7a', BUTTER = '#ffd972', PLUM = '#5b4a5e';
  const DAY = new THREE.Color('#ffe9d8'), PINK = new THREE.Color('#fbd3d6');
  const HOT = new THREE.Color(CORAL);
  const scene = new THREE.Scene();
  scene.background = DAY.clone();
  scene.fog = new THREE.Fog(DAY.clone(), 26, 60);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);

  // Warm sun plus a lavender fill: where the sun is blocked only the lavender is left, so shadows are tinted, never grey
  const fill = new THREE.AmbientLight('#dccdf6', 1.75), sky = new THREE.HemisphereLight('#fff6e9', '#ffd9c7', 0.55);
  const sun = new THREE.DirectionalLight('#fff0d2', 1.62);
  sun.position.set(-5, 10, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 9;
  scene.add(fill, sky, sun);

  // Soft vinyl: fully rough, no metal, a touch of its own colour so the shaded side stays creamy
  const mat = (color, more) => { const c = new THREE.Color(color); return new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, emissive: c.clone().multiplyScalar(.1), ...more }); };
  const box = (w, h, d, r, m, seg = 6) => {
    const o = new THREE.Mesh(new THREE.RoundedBoxGeometry(w, h, d, seg, r), m);
    o.castShadow = o.receiveShadow = true;
    return o;
  };
  const puff = (r, m, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), m); o.scale.set(sx, sy, sz); o.castShadow = o.receiveShadow = true; return o; };
  const pill = (r, h, m) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 10, 20), m); o.castShadow = o.receiveShadow = true; return o; };
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 6, 64, 64, 62); g.addColorStop(0, 'rgba(150,118,178,.62)'); g.addColorStop(.55, 'rgba(160,128,186,.26)'); g.addColorStop(1, 'rgba(170,140,190,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const blob = (w, d = w, y = .012) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); o.rotation.x = -Math.PI / 2; o.position.y = y; o.renderOrder = 1; return o; };
  const at = (o, x, y, z) => (o.position.set(x, y, z), o);
  // Boards with regions can come apart: gaps[k] is the extra water between region k and k + 1
  let gaps = [0, 0];
  const region = x => world.regions ? world.regions.filter(b => x >= b).length : 0;
  const drift = k => !world.regions ? 0 : k === 0 ? -gaps[0] : k === 2 ? gaps[1] : 0;
  const X = c => c[0] - (W - 1) / 2 + drift(region(c[0])), Z = c => c[1] - (H - 1) / 2;

  /* ---------- time: tweens the story can await, and skip ---------- */
  const jobs = new Set();
  let skipping = false, now = 0;
  const ease = {
    io: t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2,
    out: t => 1 - (1 - t) ** 3,
    lin: t => t,
    back: t => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
    bounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; },
  };
  const tween = (dur, fn, e = 'io') => new Promise(done => {
    if (skipping || dur <= 0) { fn(1); done(); return; }
    jobs.add({ t: 0, dur, fn, e: ease[e], done });
  });
  const wait = s => tween(s, () => {}, 'lin');
  const skip = () => { skipping = true; for (const j of [...jobs]) { jobs.delete(j); j.fn(1); j.done(); } };
  const resume = () => { skipping = false; };

  /* ---------- board ---------- */
  const small = new THREE.Group(); scene.add(small);
  const robots = {}, goals = {}, ribbons = {}, ropes = {};
  const FLOOR = -0.62;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64), mat('#ffe9d8'));
  ground.rotation.x = -Math.PI / 2; ground.position.y = FLOOR; ground.receiveShadow = true; scene.add(ground);
  const tileTone = ['#fffdf8', '#fdf1ea'].map(c => new THREE.Color(c)), boards = {};
  let tiles = {};
  // A clipped toy hedge: one soft block with a few puffs on top, and sometimes a flower
  function hedge(n) {
    const g = new THREE.Group(), l = mat(['#bfe8d4', '#c9ecdb', '#b6e3cd'][n % 3]);
    g.add(at(box(.94, .46, .94, .2, l, 7), 0, .12, 0));
    for (const [x, z, r] of [[-.2, -.17, .25], [.21, -.1, .23], [-.02, .2, .24]]) g.add(at(puff(r, l, 1, .72, 1), x + (n % 2 ? .03 : -.02), .34, z));
    if (n % 3 === 0) for (const [x, z, c] of [[.16, .2, BLUSH], [-.24, .04, '#fffaf2']]) { const f = at(puff(.055, mat(c), 1, .7, 1), x, .5, z); f.castShadow = false; g.add(f); }
    return g;
  }
  function buildBoard(w) {
    const g = new THREE.Group(), t = {}, x0 = (w.W - 1) / 2, z0 = (w.H - 1) / 2, wall = new Set(w.walls.map(c => c.join())); let n = 0;
    const chunks = [], slab = (wide, x) => at(box(wide, 0.5, w.H + 1.7, 0.24, mat('#e2daf3'), 10), x, -0.37, 0), whole = new THREE.Group(); g.add(whole);
    whole.add(at(blob(w.W + 5.4, w.H + 5.4, 0), 0, FLOOR + .01, .1), slab(w.W + 1.7, 0));
    if (w.regions) [0, ...w.regions].forEach((from, k, all) => { // the same board cut into pieces, shown once they drift apart
      const to = all[k + 1] ?? w.W, l = from - .5 - x0 - (k ? .15 : .85), r = to - .5 - x0 + (k < all.length - 1 ? .15 : .85), c = new THREE.Group(), base = new THREE.Group();
      base.add(at(blob(r - l + 2.2, w.H + 3.4, 0), (l + r) / 2, FLOOR + .03, .1), slab(r - l, (l + r) / 2)); base.visible = false; c.add(base); c.userData.base = base; g.add(c); chunks.push(c); });
    const part = c => chunks.length ? chunks[w.regions.filter(b => c >= b).length] : g;
    for (let r = 0; r < w.H; r++) for (let c = 0; c < w.W; c++) {
      const tone = tileTone[(r + c) % 2], o = at(box(0.96, 0.24, 0.96, 0.11, mat(tone)), c - x0, -0.12, r - z0);
      o.userData.tone = tone; part(c).add(o); t[c + ',' + r] = o;
      if (wall.has(c + ',' + r) && !(w.booth && w.booth.join() === c + ',' + r)) part(c).add(at(hedge(n++), c - x0, 0, r - z0));
    }
    small.add(g); return { g, tiles: t, chunks, whole };
  }
  const show = ids => { for (const id in robots) { const on = ids.includes(id); robots[id].g.visible = goals[id].g.visible = on; } };
  function setGap(g) {
    gaps = [...g]; const b = boards[world.id]; const cut = gaps.some(x => Math.abs(x) > .002); b.whole.visible = !cut; b.chunks.forEach((c, k) => { c.position.x = drift(k); c.userData.base.visible = cut; });
    for (const r of world.ROBOTS) goals[r.id].g.position.set(X(r.goal), 0, Z(r.goal));
    for (const k in ribbons) { const r = ribbons[k]; r.g.position.x = drift(r.region) - r.born; }
    for (const k in ropes) { const r = ropes[k]; r.m.position.x = drift(r.region) - r.born; }
  }
  // Water, foam and lily pads for the island chapter
  const pond = new THREE.Group(); small.add(pond); pond.visible = false; pond.scale.set(1.12, 1, 1.08);
  {
    const oval = (sx, sz, c, y) => { const o = new THREE.Mesh(new THREE.CircleGeometry(1, 96), mat(c)); o.scale.set(sx, sz, 1); o.rotation.x = -Math.PI / 2; o.position.y = FLOOR + y; o.receiveShadow = true; return o; };
    pond.add(oval(9.7, 5.5, '#f1fafe', .006), oval(9.35, 5.2, '#cde8f8', .012));
    for (const [x, z, r] of [[-7.6, 2.3, .34], [-7.05, 2.75, .22], [7.7, -2.2, .32], [7.2, 2.7, .28], [-7.3, -2.5, .26]]) { const l = at(puff(r, mat(MINT), 1, .16, 1), x, FLOOR + .04, z); pond.add(l); if (r > .3) pond.add(at(puff(.1, mat(BLUSH), 1, .7, 1), x + .06, FLOOR + .12, z)); }
  }
  function load(w) {
    world = w; W = w.W; H = w.H;
    const b = boards[w.id] ||= buildBoard(w); tiles = b.tiles;
    for (const k in boards) boards[k].g.visible = k === w.id;
    show(w.ROBOTS.map(r => r.id)); pond.visible = !!w.regions; setGap([0, 0]);
    const wide = w.W > 7 ? 11 : 8; if (sun.shadow.camera.right !== wide) { Object.assign(sun.shadow.camera, { left: -wide, right: wide }); sun.shadow.camera.updateProjectionMatrix(); }
    const push = w.regions ? 3.6 : 2.6; [toys, toysR].forEach((g, i) => { g.position.x = (i ? 1 : -1) * push * 1.15; });
    booth.visible = coins.visible = !!w.booth; if (w.booth) { booth.position.set(X(w.booth) - .13, 0, Z(w.booth) - .1); booth.scale.setScalar(1.22); coins.position.set(X(w.booth) + .36, 0, Z(w.booth) + .3); setToll(0); }
  }
  function setHot(cells, k = 1) {
    for (const key in tiles) {
      const on = cells.some(c => c.join() === key) ? k : 0, m = tiles[key].material, base = tiles[key].userData.tone;
      m.color.lerpColors(base, HOT, on); m.emissive.copy(m.color).multiplyScalar(.1 + .14 * on); tiles[key].position.y = -.12 - .035 * on;
    }
  }
  // Toys around the board
  const tree = (s, c) => { const g = new THREE.Group(), l = mat(c); g.add(blob(1.1), at(pill(.09, .22, mat('#eec3a6')), 0, .18, 0), at(puff(.34, l, 1, .9, 1), 0, .62, 0), at(puff(.22, l), .25, .5, .08), at(puff(.2, l), -.24, .48, .05), at(puff(.2, l), .03, .88, 0)); g.scale.setScalar(s); return g; };
  const shroom = (s, c) => { const g = new THREE.Group(), w = mat('#fffaf2'); g.add(blob(.7), at(pill(.1, .1, w), 0, .13, 0), at(puff(.26, mat(c), 1, .68, 1), 0, .3, 0)); for (const [a, e] of [[.3, .5], [2.2, .7], [4.2, .55], [1.2, 1.25]]) { const d = puff(.05, w, 1, .5, 1); d.position.set(Math.cos(a) * Math.cos(e) * .25, .3 + Math.sin(e) * .175, Math.sin(a) * Math.cos(e) * .25); d.castShadow = false; g.add(d); } g.scale.setScalar(s); return g; };
  const cloud = s => { const g = new THREE.Group(), w = mat('#ffffff', { emissive: new THREE.Color('#fff3ee').multiplyScalar(.3) }); for (const [x, y, z, r] of [[0, 0, 0, .5], [.52, -.08, .05, .36], [-.5, -.1, 0, .34], [.18, .22, -.05, .34], [-.95, -.2, 0, .2]]) g.add(at(puff(r, w, 1, .82, .9), x, y, z)); g.traverse(o => { o.castShadow = o.receiveShadow = false; }); g.scale.setScalar(s); return g; };
  const toys = new THREE.Group(), toysR = new THREE.Group(); small.add(toys, toysR);
  for (const [x, z, s, c] of [[-5.3, -1.7, 1.5, MINT], [-4.75, -3.1, 1.05, '#cfeedd'], [5.2, -2.3, 1.65, MINT], [6.1, -.9, 1.05, BLUSH], [-6.2, .5, 1, BLUSH]]) (x < 0 ? toys : toysR).add(at(tree(s, c), x, FLOOR + .01, z));
  for (const [x, z, s, c] of [[-4.75, 1.6, 1.15, CORAL], [-5.2, 2.15, .75, BUTTER], [4.85, 1.9, 1, BUTTER]]) (x < 0 ? toys : toysR).add(at(shroom(s, c), x, FLOOR + .01, z));
  const clouds = [[-4.6, 2.6, -5.4, 1.15], [3.9, 3.2, -6.4, 1.4], [8.2, 2.1, -4.6, .85]].map(([x, y, z, s]) => { const c = at(cloud(s), x, y, z); c.userData.x = x; small.add(c); return c; });

  /* ---------- the toll booth and its stack of coins ---------- */
  const booth = new THREE.Group(), coins = new THREE.Group(); small.add(booth, coins); booth.visible = coins.visible = false;
  {
    const cream = mat('#fffaf2'), roof = mat(CORAL), lav = mat(LAV);
    booth.add(at(blob(1.05), 0, .014, 0), at(box(.56, .5, .5, .13, cream), 0, .27, 0), at(box(.36, .24, .1, .05, lav), 0, .33, .22), at(box(.64, .09, .2, .045, mat(BUTTER)), 0, .2, .25));
    booth.add(at(puff(.4, roof, 1, .62, .92), 0, .55, 0)); for (const x of [-.22, 0, .22]) booth.add(at(puff(.1, mat('#fffaf2'), 1, .8, .7), x, .52, .27));
    booth.add(at(pill(.03, .14, cream), 0, .84, 0)); const sign = new THREE.Mesh(new THREE.SphereGeometry(.13, 28, 20), mat(BUTTER)); sign.scale.set(1, 1, .5); sign.castShadow = true; booth.add(at(sign, 0, 1.02, 0));
  }
  const COIN = .25, coinGeo = (() => { const p = []; for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + Math.PI * i / 12; p.push(new THREE.Vector2(.135 + .04 * Math.cos(a), .045 * Math.sin(a))); } return new THREE.LatheGeometry([new THREE.Vector2(0, -.045), ...p, new THREE.Vector2(0, .045)], 32); })();
  const coinList = Array.from({ length: 12 }, (_, i) => { const m = new THREE.Mesh(coinGeo, mat(i % 2 ? BUTTER : '#ffe08c')); m.castShadow = m.receiveShadow = true; m.position.set(((i * 37) % 7 - 3) * .006, .05 + i * .094, ((i * 53) % 7 - 3) * .006); coins.add(m); return m; });
  let tollNow = 0;
  function setToll(v) { tollNow = v; coinList.forEach((m, i) => { const k = Math.max(0, Math.min(1, v / COIN - i)); m.visible = k > .02; m.scale.setScalar(.4 + .6 * k); }); }
  const tollTop = () => v3.set(booth.position.x - .62, 1.2, booth.position.z);

  /* ---------- goals: puffy ring cushions ---------- */
  for (const r of ROBOTS) {
    const g = new THREE.Group(), pale = new THREE.Color(r.color).lerp(new THREE.Color('#ffffff'), .55);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.33, .075, 18, 56), mat(r.color)); ring.rotation.x = Math.PI / 2; ring.position.y = .045; ring.scale.z = .75; ring.castShadow = ring.receiveShadow = true;
    g.add(blob(1.05, 1.05, .008), at(puff(.32, mat(pale), 1, .1, 1), 0, .02, 0), ring);
    small.add(g); goals[r.id] = { g, ring };
  }

  /* ---------- robots: big soft heads, dot eyes, one silhouette each ---------- */
  const faceTex = {};
  function face(kind) {
    if (faceTex[kind]) return faceTex[kind];
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d'); x.lineCap = x.lineJoin = 'round';
    const dot = (px, py, rx, ry, f) => { x.fillStyle = f; x.beginPath(); x.ellipse(px, py, rx, ry, 0, 0, 7); x.fill(); };
    for (const s of [-1, 1]) { const g = x.createRadialGradient(256 + s * 128, 312, 4, 256 + s * 128, 312, 40); g.addColorStop(0, 'rgba(255,120,132,.62)'); g.addColorStop(1, 'rgba(255,120,132,0)'); x.fillStyle = g; x.fillRect(256 + s * 128 - 44, 268, 88, 88); }
    x.strokeStyle = PLUM; x.lineWidth = 13;
    for (const s of [-1, 1]) {
      const ex = 256 + s * 82; x.beginPath();
      if (kind === 'idle' || kind === 'stuck') { dot(ex, 256, 19, 24, PLUM); dot(ex - 6, 247, 6.5, 7.5, '#fff'); }
      if (kind === 'blink') { x.arc(ex, 248, 20, .35, Math.PI - .35); x.stroke(); }
      if (kind === 'happy') { x.arc(ex, 268, 22, Math.PI + .25, -.25); x.stroke(); }
      if (kind === 'dizzy') { for (let a = 0; a < 11; a += .3) x.lineTo(ex + Math.cos(a) * a * 2.4, 254 + Math.sin(a) * a * 2.4); x.lineWidth = 9; x.stroke(); x.lineWidth = 13; }
      if (kind === 'squint') { x.moveTo(ex - 24, 258); x.lineTo(ex + 24, 250 + (s > 0 ? 8 : 0)); x.stroke(); }
      if (kind === 'stuck') { x.beginPath(); x.moveTo(ex + s * 22, 214); x.lineTo(ex - s * 20, 197); x.stroke(); }
    }
    x.beginPath();
    if (kind === 'idle' || kind === 'blink') { x.arc(256, 296, 17, .3, Math.PI - .3); x.stroke(); }
    if (kind === 'happy') { x.fillStyle = PLUM; x.moveTo(226, 296); x.quadraticCurveTo(256, 300, 286, 296); x.quadraticCurveTo(280, 344, 256, 344); x.quadraticCurveTo(232, 344, 226, 296); x.fill(); dot(256, 332, 15, 9, '#ff9aa2'); }
    if (kind === 'dizzy') { x.moveTo(228, 322); x.quadraticCurveTo(242, 304, 256, 320); x.quadraticCurveTo(270, 336, 284, 318); x.stroke(); }
    if (kind === 'squint') { x.moveTo(236, 312); x.quadraticCurveTo(256, 302, 276, 312); x.stroke(); }
    if (kind === 'stuck') { x.arc(256, 334, 15, Math.PI + .3, -.3); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return faceTex[kind] = t;
  }
  // The face is printed on a thin skin that follows the curve of the head
  function skin(geo, w, h, m) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), p = g.attributes.position, n = g.attributes.normal, P = [], N = [], U = [];
    for (let i = 0; i < p.count; i += 3) { if ([0, 1, 2].some(k => n.getZ(i + k) < .12)) continue; for (let k = i; k < i + 3; k++) { P.push(p.getX(k) * 1.006, p.getY(k) * 1.006, p.getZ(k) * 1.012); N.push(n.getX(k), n.getY(k), n.getZ(k)); U.push(p.getX(k) / w + .5, p.getY(k) / h + .5); } }
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    return new THREE.Mesh(o, m);
  }
  function badge(letter) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = PLUM; x.font = "600 86px Fredoka, sans-serif"; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(letter, 64, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const toppers = {
    purple: m => { const g = new THREE.Group(); g.add(at(pill(.022, .12, mat('#fffaf2')), 0, .07, 0), at(puff(.085, mat(CORAL)), 0, .2, 0)); return g; },
    yellow: m => { const g = new THREE.Group(); for (const s of [-1, 1]) g.add(at(puff(.13, m, 1, 1, .7), s * .2, -.01, 0), at(puff(.07, mat('#ffe9b8'), 1, 1, .5), s * .2, -.01, .07)); return g; },
    blue: m => { const g = new THREE.Group(); for (const s of [-1, 1]) { const e = at(pill(.07, .2, m), s * .12, .12, -.02); e.rotation.z = -s * .22; const i = at(pill(.035, .15, mat('#dceefb')), s * .12, .12, .035); i.rotation.z = -s * .22; g.add(e, i); } return g; },
    rose: m => { const g = new THREE.Group(), b = mat('#ffd3e0'); for (const s of [-1, 1]) { const e = at(puff(.115, b, 1.2, .85, .7), s * .13, .06, .05); e.rotation.z = s * .45; g.add(e); } g.add(at(puff(.06, m), 0, .05, .1)); return g; },
    cocoa: m => { const g = new THREE.Group(), h = mat('#fff1dc'); for (const s of [-1, 1]) { const e = at(pill(.045, .1, h), s * .17, .05, 0); e.rotation.z = -s * .5; g.add(e); } return g; },
    snow: m => { const g = new THREE.Group(); g.add(at(puff(.25, mat(BABY), 1, .62, .95), 0, -.03, 0), at(puff(.085, mat('#ffffff')), 0, .17, 0)); return g; },
    dusk: m => { const g = new THREE.Group(); for (const [z, r] of [[.12, .075], [0, .1], [-.12, .08]]) g.add(at(puff(r, mat('#c4b8d4')), 0, .03, z)); return g; },
    green: m => { const g = new THREE.Group(), l = mat('#8fdcb2'); g.add(at(pill(.024, .07, l), 0, .03, 0)); for (const s of [-1, 1]) { const e = at(puff(.12, l, 1.25, .45, .72), s * .12, .12, 0); e.rotation.z = s * .5; g.add(e); } return g; },
  };
  const headGeo = new THREE.RoundedBoxGeometry(.62, .5, .54, 10, .215), bodyGeo = new THREE.SphereGeometry(.2, 32, 22);
  const pickables = [];
  function buildRobot(r, i) {
    const g = new THREE.Group(), b = new THREE.Group(); const shade = at(blob(.86), 0, .014, .02); g.add(shade, b);
    const main = mat(r.color), pale = mat(new THREE.Color(r.color).lerp(new THREE.Color('#fff'), .62)), cast = o => { o.castShadow = o.receiveShadow = true; return o; };
    const feet = [-1, 1].map(s => at(puff(.075, main, 1, .72, 1.25), s * .1, .055, .02)); b.add(...feet);
    const body = cast(at(new THREE.Mesh(bodyGeo, pale), 0, .21, 0)); body.scale.set(1.02, .92, .9); b.add(body);
    b.add(at(new THREE.Mesh(new THREE.PlaneGeometry(.2, .2), new THREE.MeshBasicMaterial({ map: badge(r.letter), transparent: true, depthWrite: false })), 0, .19, .187));
    const arms = [-1, 1].map(s => { const a = at(pill(.05, .06, main), s * .205, .23, .02); a.rotation.z = s * .55; return a; }); b.add(...arms);
    const head = new THREE.Group(); at(head, 0, .56, .01);
    const visor = skin(headGeo, .62, .62, new THREE.MeshStandardMaterial({ map: face('idle'), transparent: true, roughness: 1, emissive: '#fff', emissiveMap: face('idle'), emissiveIntensity: .1, depthWrite: false }));
    const antenna = at(toppers[r.id](main), 0, .235, 0);
    head.add(cast(new THREE.Mesh(headGeo, main)), visor, antenna);
    b.add(head);
    const hit = at(new THREE.Mesh(new THREE.CylinderGeometry(.46, .46, 1.1, 12), new THREE.MeshBasicMaterial({ visible: false })), 0, .5, 0); hit.userData.id = r.id; g.add(hit); pickables.push(hit);
    g.scale.setScalar(1.12);
    small.add(g);
    robots[r.id] = { r, i, g, b, shade, head, visor, antenna, feet, arms, mood: 'idle', yaw: 0, hop: 0, tap: 0, hover: 0, joy: 0, sq: 0, sv: 0, step: 0, lift: 0, ox: 0, oz: 0, size: 1 };
  }
  ROBOTS.forEach(buildRobot);
  const setFace = (id, kind) => { robots[id].mood = kind; };
  const boing = (id, v = 5) => { if (!calm) robots[id].sv += v; };

  // Put a robot at time t along a route. Every step is one bouncy hop.
  function place(id, route, t) {
    const R = robots[id], n = route.length - 1, k = Math.min(Math.floor(t), n), f = k >= n ? 0 : t - k;
    const a = route[k], b = route[Math.min(k + 1, n)], s = f * f * (3 - 2 * f), moving = a[0] !== b[0] || a[1] !== b[1];
    R.g.position.set(X(a) + (X(b) - X(a)) * s + R.ox, 0, Z(a) + (Z(b) - Z(a)) * s + R.oz);
    R.hop = moving ? Math.sin(Math.PI * f) : 0; R.tap = !moving && f > 0 ? 1 : 0;
    if (k > R.step && !skipping) { const p = route[k - 1]; if (p[0] !== route[k][0] || p[1] !== route[k][1]) { boing(id, -5.5); poof(X(route[k]), Z(route[k])); } }
    R.step = k;
    if (moving && f > 0) R.yaw = Math.atan2(X(b) - X(a), Z(b) - Z(a));
    return { waiting: !moving && k < n };
  }
  const face0 = id => { robots[id].yaw = 0; };

  /* ---------- routes painted on the floor ---------- */
  const LANE = { purple: [-.12, 0], blue: [.12, 0], yellow: [0, .12], green: [-.12, -.12], rose: [.12, 0], snow: [0, -.12], dusk: [0, .12] };
  function centreLine(route, [dx, dz] = [0, 0]) {
    const pts = route.filter((c, i) => !i || c.join() !== route[i - 1].join()).map(c => new THREE.Vector2(X(c) + dx, Z(c) + dz)), out = [], r = .3;
    const line = (a, b) => { const n = Math.max(2, Math.ceil(a.distanceTo(b) / .05)); for (let i = 0; i < n; i++) out.push(a.clone().lerp(b, i / n)); };
    let from = pts[0];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], u = p.clone().sub(pts[i - 1]).normalize(), v = pts[i + 1].clone().sub(p).normalize();
      if (u.dot(v) > .9) continue;
      const a = p.clone().addScaledVector(u, -r), b = p.clone().addScaledVector(v, r);
      line(from, a);
      for (let k = 0; k < 10; k++) { const t = k / 10; out.push(a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(p, 2 * t * (1 - t)).addScaledVector(b, t * t)); }
      from = b;
    }
    const last = pts[pts.length - 1].clone(), dir = last.clone().sub(from).normalize();
    const end = last.clone().addScaledVector(dir, -.2);
    line(from, end); out.push(end);
    return out;
  }
  function strip(line, w, y) {
    const pos = [], idx = [];
    line.forEach((p, i) => {
      const d = (line[i + 1] || p).clone().sub(line[i - 1] || p).normalize();
      pos.push(p.x - d.y * w, y, p.y + d.x * w, p.x + d.y * w, y, p.y - d.x * w);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
  }
  const arrowGeo = (() => { const s = new THREE.Shape(); s.moveTo(-.03, .19); s.quadraticCurveTo(0, .225, .03, .19); s.lineTo(.175, -.01); s.quadraticCurveTo(.2, -.07, .14, -.07); s.lineTo(-.14, -.07); s.quadraticCurveTo(-.2, -.07, -.175, -.01); return new THREE.ShapeGeometry(s); })();
  function ribbon(id, route, p = 1, key = id, lift = 0, pale = 0) {
    clearRibbon(key);
    const line = centreLine(route, LANE[id]), i = robots[id].i, y = .02 + i * .008 + lift, g = new THREE.Group();
    const c = new THREE.Color(robots[id].r.color).lerp(new THREE.Color('#ffffff'), pale), flat = (col, o = 1) => new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: o < 1, opacity: o });
    const under = new THREE.Mesh(strip(line, .115, y), flat('#fffaf4')), top = new THREE.Mesh(strip(line, .075, y + .003), flat(c));
    const tip = new THREE.Mesh(arrowGeo, flat(c)); tip.rotation.order = 'YXZ';
    const a0 = line[0], cap = (r, col, h) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 28), flat(col)); m.rotation.x = -Math.PI / 2; return at(m, a0.x, y + h, a0.y); };
    g.add(under, top, tip, cap(.115, '#fffaf4', .001), cap(.075, c, .004)); small.add(g);
    const reg = region(route[0][0]), R = ribbons[key] = { g, region: reg, born: drift(reg), set(p) {
      const n = Math.max(1, Math.round(p * (line.length - 1)));
      under.geometry.setDrawRange(0, n * 6); top.geometry.setDrawRange(0, n * 6);
      const a = line[n - 1], b = line[n]; tip.position.set(b.x, y + .005, b.y); tip.rotation.set(-Math.PI / 2, Math.atan2(b.x - a.x, b.y - a.y) + Math.PI, 0); g.visible = p > 0;
    } };
    R.set(p); return R;
  }
  // A faint copy of a route somebody no longer takes
  const ghost = (id, route) => ribbon(id, route, 1, 'ghost-' + id, -.013, .62);
  const clearRibbons = () => { for (const k of Object.keys(ribbons)) clearRibbon(k); };
  function clearRibbon(id) { const r = ribbons[id]; if (r) { r.g.traverse(o => o.geometry && o.geometry !== arrowGeo && o.geometry.dispose()); small.remove(r.g); delete ribbons[id]; } }
  const drawRoute = (id, route, dur = .7, key = id, lift = 0) => { const r = ribbon(id, route, 0, key, lift); return tween(dur, k => r.set(k), 'io'); };

  /* ---------- soft ropes between robots that could collide ---------- */
  function rope(a, b, p = 1) {
    const key = a + '|' + b; unrope(key);
    const A = robots[a].g.position, B = robots[b].g.position, y = .98, mid = new THREE.Vector3((A.x + B.x) / 2, y + .55 + A.distanceTo(B) * .16, (A.z + B.z) / 2);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(A.x, y, A.z), mid, new THREE.Vector3(B.x, y, B.z)), m = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .05, 12), mat(CORAL)), knot = mat('#ffb3a3'); tube.castShadow = true;
    const k1 = at(puff(.09, knot), A.x, y, A.z), k2 = at(puff(.09, knot), B.x, y, B.z); m.add(tube, k1, k2); small.add(m);
    const reg = region(world.byId[a].start[0]), R = ropes[key] = { m, region: reg, born: drift(reg), set(p) { tube.geometry.setDrawRange(0, Math.round(p * 40) * 72); k1.scale.setScalar(Math.max(.001, Math.min(1, p * 4))); k2.scale.setScalar(Math.max(.001, p * 4 - 3)); } };
    R.set(p); return R;
  }
  function unrope(key) { const r = ropes[key]; if (r) { r.m.traverse(o => o.geometry?.dispose()); small.remove(r.m); delete ropes[key]; } }
  const clearRopes = () => { for (const k of Object.keys(ropes)) unrope(k); };
  const tie = (a, b, dur = .5) => { const r = rope(a, b, 0); return tween(dur, k => r.set(k), 'out'); };

  /* ---------- stop sign: a puffy toy one ---------- */
  const stop = new THREE.Group(); small.add(stop); stop.visible = false;
  {
    const s = new THREE.Shape(), R = .47, q = i => { const a = Math.PI / 8 + i * Math.PI / 4; return new THREE.Vector2(R * Math.cos(a), R * Math.sin(a)); };
    for (let i = 0; i < 8; i++) { const p = q(i), a = p.clone().lerp(q(i + 7), .3), b = p.clone().lerp(q(i + 1), .3); i ? s.lineTo(a.x, a.y) : s.moveTo(a.x, a.y); s.quadraticCurveTo(p.x, p.y, b.x, b.y); } s.closePath();
    const oct = (d, bev, m) => { const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * .8, bevelSegments: 8, curveSegments: 10 }); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#fffaf2'; x.font = "600 176px Fredoka, sans-serif"; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('STOP', 256, 138);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const back = oct(.05, .07, mat('#fffaf2')); back.scale.set(1.13, 1.13, .8); const front = oct(.05, .07, mat(CORAL));
    stop.add(at(blob(.6), 0, .014, 0), at(pill(.06, 1.05, mat('#fffaf2')), 0, .6, -.02), at(back, 0, 1.45, -.06), at(front, 0, 1.45, .02), at(new THREE.Mesh(new THREE.PlaneGeometry(.92, .46), new THREE.MeshBasicMaterial({ map: t, transparent: true })), 0, 1.45, .147));
  }
  const starGeo = (() => { const s = new THREE.Shape(), q = i => { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .055 : .11; return new THREE.Vector2(r * Math.cos(a), r * Math.sin(a)); }; for (let i = 0; i < 10; i++) { const p = q(i), a = p.clone().lerp(q(i + 9), .35), b = p.clone().lerp(q(i + 1), .35); i ? s.lineTo(a.x, a.y) : s.moveTo(a.x, a.y); s.quadraticCurveTo(p.x, p.y, b.x, b.y); } const g = new THREE.ExtrudeGeometry(s, { depth: .03, bevelEnabled: true, bevelThickness: .03, bevelSize: .025, bevelSegments: 5 }); g.center(); return g; })();
  const pool = (n, make) => Array.from({ length: n }, (_, i) => { const d = make(i); d.visible = false; small.add(d); return d; });
  const dust = pool(14, () => puff(.11, mat('#ffffff'))), stars = pool(12, i => new THREE.Mesh(starGeo, mat(i % 3 ? BUTTER : BLUSH)));
  const poofs = pool(24, () => { const p = puff(.06, mat('#ffffff')); p.castShadow = false; return p; }); let poofAt = 0; const live = [];
  const poof = (x, z) => { for (let i = 0; i < 4; i++) { const m = poofs[poofAt++ % poofs.length]; m.visible = true; live.push({ m, x, z, a: i * 1.571 + .8, t: 0 }); } };
  const confetti = pool(26, i => i % 2 ? new THREE.Mesh(starGeo, mat([BUTTER, BLUSH, MINT][i % 3])) : puff(.06, mat([LAV, CORAL, BABY][i % 3])));
  const party = () => tween(1.7, k => confetti.forEach((d, i) => { const a = i * 2.4, r = (1.2 + (i % 5) * .55) * Math.min(1, k * 1.7); d.visible = k < 1; d.position.set(Math.cos(a) * r * 1.25, .3 + 3.1 * Math.sin(Math.min(1, k * 1.15) * Math.PI) * (.6 + (i % 4) * .14), Math.sin(a) * r * .8); d.scale.setScalar(Math.max(.001, 1.3 * Math.sin(Math.PI * Math.min(1, k * 1.02 + .02)))); d.rotation.set(k * 7 + i, k * 5, i); }), 'lin');
  let shake = 0;
  function burst(pool, from, n, x, y, z, spread, up) {
    const mine = pool.slice(from, from + n); mine.forEach(d => { d.visible = true; });
    return tween(.7, k => mine.forEach((d, i) => { const a = i / n * 6.283 + from; d.position.set(x + Math.cos(a) * spread * k, y + up * k * (1 - .75 * k), z + Math.sin(a) * spread * k); d.scale.setScalar(Math.max(.001, 1.3 * (1 - k))); d.rotation.set(k * 5 + i, k * 4, 0); if (k >= 1) d.visible = false; }), 'out');
  }
  function plantStop(cell, side) {
    const x = X(cell) + side * 1.02, z = Z(cell) - .5;
    stop.visible = true; at(stop, x, 4, z); stop.scale.set(1, 1, 1);
    return tween(.42, k => { stop.position.y = 4 * (1 - k * k); stop.scale.set(1 - .1 * k, 1 + .2 * k, 1 - .1 * k); }, 'lin').then(() => {
      stop.position.y = 0; if (!skipping) { shake = calm ? 0 : .07; sound('thunk'); } burst(dust, 0, 14, x, .08, z, .85, .35);
      return tween(.7, k => { const w = (1 - k) ** 2 * Math.cos(k * 20); stop.scale.set(1 + .22 * w, 1 - .3 * w, 1 + .22 * w); stop.rotation.z = .07 * w; }, 'lin');
    });
  }
  const showStop = (cell, side) => { stop.visible = !!cell; if (cell) { at(stop, X(cell) + side * 1.02, 0, Z(cell) - .5); stop.rotation.z = 0; } };
  const crash = (cell, k) => { if (!skipping) { shake = calm ? 0 : .1; } return burst(stars, k * 6, 6, X(cell), .75, Z(cell), .8, .7); };

  /* ---------- the seven real benchmark maps, with a hundred little robots on their real starting cells ---------- */
  const arenas = {}; let arenaNow = null;
  function buildArena(id) {
    const B = BENCH[id], g = new THREE.Group(), rise = new THREE.Group(), cell = 7.6 / Math.max(B.w, B.h), sx = B.w * cell, sz = B.h * cell, high = B.land ? .2 : Math.min(.3, Math.max(.16, cell * 1.15));
    g.add(at(blob(sx + 3.4, sz + 3.4, 0), 0, FLOOR + .01, .1), at(box(sx + .8, .5, sz + .8, .24, mat('#e2daf3'), 8), 0, -.37, 0), at(box(sx + .12, .2, sz + .12, .08, mat(B.land ? '#cde8f8' : '#fffaf2')), 0, -.1, 0), rise);
    const n = B.rects.length / 4, m4 = new THREE.Matrix4(), tones = (B.land ? ['#fffaf2', '#fff5e8', '#fdf1ea'] : [MINT, '#cdeedd', '#b4e2cb']).map(c => new THREE.Color(c));
    if (n) {
      const blocks = new THREE.InstancedMesh(new THREE.RoundedBoxGeometry(1, 1, 1, 2, B.land ? .02 : .12), mat('#ffffff'), n);
      for (let i = 0; i < n; i++) { const [x, y, a, b] = B.rects.slice(i * 4, i * 4 + 4); m4.makeScale(a * cell, high, b * cell).setPosition((x + a / 2) * cell - sx / 2, high / 2, (y + b / 2) * cell - sz / 2); blocks.setMatrixAt(i, m4); blocks.setColorAt(i, tones[(i * 7) % 3]); }
      blocks.castShadow = blocks.receiveShadow = true; blocks.frustumCulled = false; rise.add(blocks);
    }
    const r = Math.max(.062, cell * .36), count = B.starts.length / 2, looks = ROBOTS.map(q => new THREE.Color(q.color));
    const beans = new THREE.InstancedMesh(new THREE.CapsuleGeometry(r, r * .7, 6, 14), mat('#ffffff'), count), eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(r * .17, 8, 6), mat(PLUM), count * 2);
    for (let i = 0; i < count; i++) beans.setColorAt(i, looks[i % looks.length]); beans.castShadow = true; beans.frustumCulled = eyes.frustumCulled = false; g.add(beans, eyes); scene.add(g);
    const spots = Array.from({ length: count }, (_, i) => [(B.starts[i * 2] + .5) * cell - sx / 2, (B.starts[i * 2 + 1] + .5) * cell - sz / 2]);
    // The maze also knows one full plan, so its robots can really walk it
    const step = { r: [1, 0], l: [-1, 0], d: [0, 1], u: [0, -1], '.': [0, 0] }, routes = id.startsWith('maze') && MAZE_WALK.split(' ').map((word, i) => { let [x, z] = spots[i]; const out = [[x, z]]; for (const [, c, n] of word.matchAll(/([rldu.])(\d*)/g)) for (let j = 0; j < (+n || 1); j++) out.push([x += step[c][0] * cell, z += step[c][1] * cell]); return out; });
    return { g, rise, routes, t: 0, tickle(t, k) { const T = this.t, f = T % 1, e = f * f * (3 - 2 * f); spots.forEach((home, i) => { let [x, z] = home, go = 0; if (routes && T) { const R = routes[i], n = R.length - 1, a = R[Math.min(n, Math.floor(T))], b = R[Math.min(n, Math.floor(T) + 1)]; x = a[0] + (b[0] - a[0]) * e; z = a[1] + (b[1] - a[1]) * e; go = a === b || (a[0] === b[0] && a[1] === b[1]) ? 0 : Math.sin(Math.PI * f) * r * .9; } const y = go + (B.land ? high * k : 0) + r * 1.35 + (calm || (T && T < 1e3) ? 0 : Math.max(0, Math.sin(t * 3 + x * 1.4 + z)) ** 6 * r * 1.6), s = Math.max(.001, Math.min(1, k * 2 - 1)); m4.makeScale(s, s, s).setPosition(x, y, z); beans.setMatrixAt(i, m4); for (const e of [0, 1]) { m4.makeScale(s, s * 1.3, s).setPosition(x + (e ? 1 : -1) * r * .38, y + r * .42, z + r * .9); eyes.setMatrixAt(i * 2 + e, m4); } }); beans.instanceMatrix.needsUpdate = eyes.instanceMatrix.needsUpdate = true; } };
  }
  function arena(id, k = 1) {
    for (const q in arenas) arenas[q].g.visible = q === id; if (!id) { arenaNow = null; return; }
    const A = arenas[id] ||= buildArena(id); A.g.visible = true; small.visible = false; A.rise.scale.y = Math.max(.01, k >= 1 ? 1 : ease.back(k)); arenaNow = { A, k };
  }
  const walk = t => { if (arenaNow?.A.routes) arenaNow.A.t = t; };
  walk.steps = MAZE_WALK.split(' ').reduce((m, w) => Math.max(m, [...w.matchAll(/([rldu.])(\d*)/g)].reduce((n, x) => n + (+x[2] || 1), 0)), 0);

  /* ---------- the three troubles: Muddle shuffles the order, Fog can't see, Tangle ties everyone together ---------- */
  const troubles = {};
  {
    const skinOf = (geo, w) => skin(geo, w, w, new THREE.MeshStandardMaterial({ map: face('idle'), transparent: true, roughness: 1, emissive: '#fff', emissiveMap: face('idle'), emissiveIntensity: .1, depthWrite: false }));
    const solid = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; return o; };
    const make = (id, sad, build) => {
      const g = new THREE.Group(), b = new THREE.Group(), shade = at(blob(1.7), 0, .014, .03); g.add(shade, b); g.visible = false; scene.add(g);
      const T = troubles[id] = { g, b, sad, sq: 0, sv: 0, good: 0, lift: 0, phase: Object.keys(troubles).length * 1.9 }; build(b, T);
    };
    const feet = (b, m, dx = .2) => [-1, 1].forEach(s => b.add(at(puff(.13, m, 1.05, .7, 1.25), s * dx, .09, .06)));
    make('muddle', 'dizzy', (b, T) => {
      const body = new THREE.RoundedBoxGeometry(1, .86, .8, 10, .36), m = mat('#ffb5a4'), swirl = mat('#ff9d8a'); feet(b, m, .22);
      const head = new THREE.Group(); at(head, 0, .56, 0); T.visor = skinOf(body, .98); head.add(solid(body, m), T.visor);
      [[.2, .07, .43], [.13, .06, .52], [.065, .05, .6]].forEach(([r, t, y], i) => { const o = solid(new THREE.TorusGeometry(r, t, 14, 36), swirl); o.rotation.x = Math.PI / 2 + .12 * (i % 2 ? 1 : -1); head.add(at(o, .015 * i, y, 0)); });
      for (const s of [-1, 1]) { const a = at(pill(.075, .12, m), s * .53, -.08, .06); a.rotation.z = s * .9; head.add(a); } b.add(head);
      T.cards = [3, 1, 2].map((n, i) => { const c = new THREE.Group(), num = new THREE.Mesh(new THREE.PlaneGeometry(.3, .3), new THREE.MeshBasicMaterial({ map: badge(n), transparent: true, depthWrite: false })); c.add(box(.36, .44, .11, .052, mat(BUTTER)), at(num, 0, 0, .06)); b.add(c); return { c, n, i }; });
      T.move = (t, k) => T.cards.forEach(({ c, n, i }) => { const x = [-.62, .02, .66][i], X1 = (n - 2) * .46, w = calm ? 0 : Math.sin(t * 2.3 + i * 2.1); c.position.set(x + (X1 - x) * k, [1.3, 1.62, 1.22][i] * (1 - k) + 1.66 * k + w * .07 * (1 - .6 * k), .16 + .12 * k); c.rotation.set(0, w * .3 * (1 - k), ([.5, -.28, -.55][i] + w * .16) * (1 - k)); });
    });
    make('fog', 'squint', (b, T) => {
      const m = mat('#ccd9f5'), body = new THREE.SphereGeometry(.47, 40, 28); body.scale(1.12, .92, .95); feet(b, m, .2);
      const head = new THREE.Group(); at(head, 0, .56, 0); T.visor = skinOf(body, .98); head.add(solid(body, m), T.visor);
      for (const [x, y, z, r] of [[-.5, -.08, -.04, .3], [.52, -.1, -.04, .28], [-.25, .33, -.08, .27], [.2, .37, -.1, .3], [.45, .2, -.12, .22]]) head.add(at(puff(r, m, 1, .88, .92), x, y, z)); b.add(head);
      T.specs = new THREE.Group(); for (const s of [-1, 1]) T.specs.add(at(solid(new THREE.TorusGeometry(.125, .03, 14, 40), mat(BUTTER)), s * .165, 0, 0)); const bar = solid(new THREE.CapsuleGeometry(.024, .06, 6, 12), mat(BUTTER)); bar.rotation.z = Math.PI / 2; T.specs.add(bar); head.add(at(T.specs, 0, .01, .475));
      const mist = mat('#eef2fc'); T.mist = [[-.62, .4, .42, .19], [.66, .78, .36, .16], [-.12, .22, .6, .17], [.6, .3, .42, .17], [-.72, .86, .25, .15]].map(([x, y, z, r]) => { const p = at(puff(r, mist, 1.5, .62, .8), x, y, z); p.castShadow = false; b.add(p); return { p, x, y, z, s: p.scale.clone() }; });
      T.move = (t, k) => { T.mist.forEach((q, i) => { const w = calm ? 0 : Math.sin(t * .9 + i * 1.7), o = Math.max(.001, 1 - k); q.p.position.set(q.x + w * .12 + q.x * k * 1.2, q.y + (calm ? 0 : Math.sin(t * 1.3 + i) * .03) + k * .4, q.z); q.p.scale.copy(q.s).multiplyScalar(o); }); T.specs.scale.setScalar(Math.max(.001, k)); T.specs.position.y = .01 + .5 * (1 - k); };
    });
    make('tangle', 'stuck', (b, T) => {
      const tones = ['#cdbcf0', '#dccff6', '#c3b0ec'], ball = r => { const o = new THREE.Group(); o.add(solid(new THREE.SphereGeometry(r, 36, 26), mat(tones[0]))); for (let i = 0; i < 9; i++) { const w = solid(new THREE.TorusGeometry(r * (.995 - (i % 3) * .035), r * .075, 10, 52), mat(tones[i % 3])); w.rotation.set(i * 1.13, i * .77, 0); o.add(w); } return o; };
      feet(b, mat(tones[2]), .2); T.big = at(ball(.5), 0, .6, 0); const plate = new THREE.SphereGeometry(.4, 36, 26); plate.scale(1, .82, .5); T.visor = skinOf(plate, .84); const fr = at(new THREE.Group(), 0, 0, .36); fr.add(solid(plate, mat('#f3edfd')), T.visor); T.big.add(fr);
      for (const s of [-1, 1]) { const n = new THREE.Group(); n.add(pill(.03, .5, mat('#fffaf2')), at(puff(.08, mat(BUTTER)), 0, .32, 0)); at(n, s * .2, .55, -.12); n.rotation.z = -s * .5; T.big.add(n); } b.add(T.big);
      const pts = [[.36, .3, .3], [.7, .07, .42], [.95, .06, .1], [1.2, .06, .4], [1.02, .1, .68], [.8, .06, .46], [1.32, .06, .16], [1.6, .06, .34]].map(p => new THREE.Vector3(...p)); T.yarn = solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, .048, 10), mat(tones[0])); b.add(T.yarn);
      T.kids = [-1, 1].map(s => { const k = new THREE.Group(), q = ball(.27), f = new THREE.SphereGeometry(.215, 26, 20); f.scale(1, .82, .5); const v = skinOf(f, .46); v.material.map = v.material.emissiveMap = face('happy'); const h = at(new THREE.Group(), 0, 0, .195); h.add(solid(f, mat('#f3edfd')), v); q.add(h); k.add(at(q, 0, .29, 0), at(blob(.8), 0, .014, 0)); b.add(k); return { k, s }; });
      T.move = (t, k) => { T.big.scale.setScalar(1 - .3 * k); T.big.position.y = .6 - .15 * k; T.yarn.visible = k < .98; T.yarn.scale.setScalar(Math.max(.001, 1 - k)); T.kids.forEach(({ k: o, s }) => { o.visible = k > .02; o.scale.setScalar(Math.max(.001, k)); o.position.set(s * .82 * k, calm ? 0 : Math.abs(Math.sin(t * 2.6 + s)) * .07 * k, .12 * k); }); };
    });
  }
  const noTroubles = () => { train.visible = chip.visible = false; for (const id in troubles) troubles[id].g.visible = false; };
  function trouble(id, { x = 0, y = 0, z = 0, s = 1, turn = 0, good = 0 } = {}) { const T = troubles[id]; T.g.visible = true; T.g.position.set(x, y, z); T.g.scale.setScalar(s); T.turn = turn; T.good = good; T.lift = 0; T.sq = T.sv = 0; T.mood = good ? 'happy' : T.sad; return T; }
  const mend = (id, dur = 1.1) => { const T = troubles[id]; if (!calm) T.sv += 5; return tween(dur, k => { T.good = k; T.lift = calm ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, k))) * .35; if (k > .55) T.mood = 'happy'; }, 'back').then(() => { T.good = 1; T.lift = 0; T.mood = 'happy'; if (!skipping && !calm) T.sv -= 6; }); };
  const troubleTop = (id, y = 2, dx = 0) => () => v3.copy(troubles[id].g.position).add({ x: dx * troubles[id].g.scale.x, y: y * troubles[id].g.scale.x, z: 0 });
  const troubleBoing = (id, v = 5) => { if (!calm) troubles[id].sv += v; };

  /* ---------- ERLCG as a toy train: three wagons that do one job each, going round until the plan is proven ---------- */
  const train = new THREE.Group(); scene.add(train); train.visible = false; const cars = []; let ride = 0;
  const RX = 3.7, RZ = 2.05, track = (() => { const p = [[0, 0]]; let d = 0; for (let i = 1; i <= 720; i++) { const a = i / 720 * 2 * Math.PI, b = (i - 1) / 720 * 2 * Math.PI; d += Math.hypot(RX * (Math.sin(a) - Math.sin(b)), RZ * (Math.cos(a) - Math.cos(b))); p.push([d, a]); } return { long: d, angle(s) { s = ((s % d) + d) % d; let l = 0, h = 720; while (h - l > 1) { const m = (l + h) >> 1; if (p[m][0] <= s) l = m; else h = m; } return p[l][1] + (p[h][1] - p[l][1]) * (s - p[l][0]) / (p[h][0] - p[l][0]); } }; })();
  {
    const g = train, cream = mat('#fffaf2'), solid = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; return o; };
    g.add(at(blob(14, 10.6, 0), 0, FLOOR + .01, .1), at(box(10.6, .5, 7.1, .24, mat('#e2daf3'), 10), 0, -.37, 0), at(box(10, .2, 6.5, .09, cream), 0, -.1, 0));
    for (const off of [-.2, .2]) { const pts = Array.from({ length: 72 }, (_, i) => { const a = i / 72 * 2 * Math.PI, n = new THREE.Vector2(Math.sin(a) / RX, Math.cos(a) / RZ).normalize(); return new THREE.Vector3(RX * Math.sin(a) + n.x * off, .09, RZ * Math.cos(a) + n.y * off); }); g.add(solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 220, .042, 8, true), mat('#c9b8ee'))); }
    const ties = new THREE.InstancedMesh(new THREE.RoundedBoxGeometry(.72, .07, .15, 3, .03), mat('#f6d9c6'), 44), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 44; i++) { const a = track.angle(i / 44 * track.long); q.setFromAxisAngle(up, Math.atan2(RX * Math.cos(a), -RZ * Math.sin(a))); m4.compose(new THREE.Vector3(RX * Math.sin(a), .03, RZ * Math.cos(a)), q, new THREE.Vector3(1, 1, 1)); ties.setMatrixAt(i, m4); } ties.receiveShadow = true; g.add(ties);
    for (const [x, z, s, c] of [[-.9, -.1, 1.15, MINT], [.15, -.55, .85, '#cfeedd'], [1.35, .1, 1, BLUSH]]) g.add(at(tree(s, c), x, 0, z)); g.add(at(shroom(.8, CORAL), .35, 0, .55), at(shroom(.6, BUTTER), -.25, 0, .8));
    const wheels = (c, dz) => { for (const x of [-.36, .36]) for (const z of [-dz, dz]) { const o = solid(new THREE.CylinderGeometry(.17, .17, .1, 22), mat('#fff1dc')); o.rotation.z = Math.PI / 2; c.add(at(o, x, .26, z)); } };
    const car = build => { const c = new THREE.Group(); build(c); c.scale.setScalar(1.36); g.add(c); cars.push(c); return c; };
    car(c => { // the engine
      const body = new THREE.RoundedBoxGeometry(.86, .58, 1.1, 8, .22), visor = skin(body, .74, .74, new THREE.MeshStandardMaterial({ map: face('happy'), transparent: true, roughness: 1, emissive: '#fff', emissiveMap: face('happy'), emissiveIntensity: .1, depthWrite: false }));
      c.add(at(solid(body, mat(BUTTER)), 0, .56, 0), at(visor, 0, .56, 0), at(box(.8, .62, .52, .18, mat(CORAL)), 0, .98, -.3), at(box(.96, .14, .68, .07, mat('#ffe7a6')), 0, 1.33, -.3), at(pill(.1, .2, mat(CORAL)), 0, .98, .28), at(puff(.15, mat('#ffe7a6'), 1, .55, 1), 0, 1.16, .28)); wheels(c, .32);
      const t = document.createElement('canvas'); t.width = 512; t.height = 160; const x = t.getContext('2d'); x.fillStyle = PLUM; x.font = '600 132px Fredoka, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('ERLCG', 256, 86); const tex = new THREE.CanvasTexture(t); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(.84, .262), new THREE.MeshBasicMaterial({ map: tex, transparent: true })); p.rotation.y = s * Math.PI / 2; c.add(at(p, s * .438, .55, -.02)); }
    });
    const bed = (c, color) => { c.add(at(box(.82, .3, 1.06, .13, mat(color)), 0, .46, 0), at(pill(.05, .3, mat('#c9b8ee')), 0, .4, .68)); c.children.at(-1).rotation.x = Math.PI / 2; wheels(c, .3); };
    car(c => { bed(c, '#ffb5a4'); [1, 2, 3].forEach((n, i) => { const k = new THREE.Group(); k.add(box(.12, .42, .3, .05, mat(BUTTER))); for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(.27, .27), new THREE.MeshBasicMaterial({ map: badge(n), transparent: true, depthWrite: false })); p.rotation.y = s * Math.PI / 2; k.add(at(p, s * .066, 0, 0)); } c.add(at(k, 0, .8, .33 - i * .33)); }); });
    car(c => { bed(c, '#bfd0f3'); const b = booth.clone(); b.visible = true; b.scale.setScalar(.72); b.rotation.y = Math.PI / 2; c.add(at(b, 0, .58, .12)); for (let i = 0; i < 4; i++) c.add(at(solid(coinGeo, mat(i % 2 ? BUTTER : '#ffe08c')), .02 * (i % 2), .66 + i * .095, -.34)); });
    car(c => { bed(c, '#cdbcf0'); [[.34, MINT], [0, '#c9ecdb'], [-.34, '#b6e3cd']].forEach(([z, m], i) => c.add(at(box(.62, .1, .25, .045, mat('#fffaf2')), 0, .68, z), at(puff(.12, mat(m), 1.2, .9, .85), -.14, .79, z), at(puff(.1, mat(ROBOTS[[0, 3, 5][i]].color)), .16, .8, z))); });
    const gate = new THREE.Group(); for (const s of [-1, 1]) gate.add(at(pill(.1, 1.9, cream), 0, 1.05, s * .82)); gate.add(at(box(.24, .4, 2.05, .12, mat(MINT)), 0, 2.2, 0)); at(gate, 0, 0, -RZ); g.add(gate);
  }
  const smoke = Array.from({ length: 4 }, () => { const p = puff(.13, mat('#ffffff')); p.castShadow = false; train.add(p); return p; });
  const showTrain = () => { train.visible = true; small.visible = false; ride = 1.5; };
  const trainTop = i => () => i > 3 ? v3.set(-.9, 3.15, -RZ) : v3.copy(cars[i].position).setY(i ? 1.62 : 2.12);

  /* ---------- a toy quantum chip. The whole puzzle is one tangled ball of beads, the islands are its loose pieces ---------- */
  const chip = new THREE.Group(); scene.add(chip); chip.visible = false; let beads = null;
  {
    const PW = 13, PH = 9, gap = .5, pads = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), D = new THREE.Vector3(), tint = new THREE.Color();
    chip.add(at(blob(12.6, 10.4, 0), 0, FLOOR + .01, .1), at(box(8.9, .5, 7, .24, mat('#e2daf3'), 10), 0, -.37, 0), at(box(7.3, .34, 5.3, .14, mat('#cfe2f8'), 8), 0, .03, 0));
    for (let r = 0; r < PH; r++) for (let c = 0; c < PW; c++) pads.push([(c - (PW - 1) / 2) * gap, (r - (PH - 1) / 2) * gap]);
    const pad = new THREE.InstancedMesh(new THREE.CylinderGeometry(.155, .155, .06, 20), mat('#ffffff'), pads.length), wire = new THREE.InstancedMesh(new THREE.BoxGeometry(1, .02, .05), mat('#a9c8ee'), PW * PH * 2), pins = new THREE.InstancedMesh(new THREE.RoundedBoxGeometry(.2, .14, .42, 3, .06), mat('#ffe08c'), 52); let k = 0;
    pads.forEach(([x, z], i) => { pad.setMatrixAt(i, m4.makeTranslation(x, .22, z)); pad.setColorAt(i, tint.set('#fffdf8')); if (i % PW < PW - 1) wire.setMatrixAt(k++, m4.makeScale(gap, 1, 1).setPosition(x + gap / 2, .205, z)); if (i + PW < pads.length) wire.setMatrixAt(k++, m4.makeRotationY(Math.PI / 2).scale(new THREE.Vector3(gap, 1, 1)).setPosition(x, .205, z + gap / 2)); }); wire.count = k; k = 0;
    for (const s of [-1, 1]) { for (let i = 0; i < 15; i++) pins.setMatrixAt(k++, m4.makeTranslation((i - 7) * .46, -.02, s * 2.78)); for (let i = 0; i < 11; i++) { q.setFromAxisAngle(up, Math.PI / 2); pins.setMatrixAt(k++, m4.compose(P.set(s * 3.78, -.02, (i - 5) * .44), q, one)); } } pins.count = k; [pad, wire, pins].forEach(o => { o.receiveShadow = true; o.frustumCulled = false; chip.add(o); });
    const SIZE = [22, 14, 12, 11, 10, 9, 8, 7, 5, 4, 2], N = SIZE.reduce((a, b) => a + b, 0), group = SIZE.flatMap((n, c) => Array(n).fill(c)), first = SIZE.map((_, c) => group.indexOf(c)); // eleven islands, the largest holding about a fifth, as in the appendix at 100 robots
    const fib = (i, n, R) => { const y = 1 - 2 * (i + .5) / n, a = i * 2.39996, s = Math.sqrt(1 - y * y), r = R * Math.cbrt((((i * 29) % n) + .7) / n); return [Math.cos(a) * s * r, y * r, Math.sin(a) * s * r]; };
    const near = pads.map((p, i) => [Math.hypot(p[0], p[1] * 1.15), i]).sort((a, b) => a[0] - b[0]).map(p => pads[p[1]]), spotOf = c => c === 0 ? [0, 2.7, -.2] : [(c - 5.5) * .82, 2.35 + (c % 2) * .75, -2.2];
    const mixed = Array.from({ length: N }, (_, i) => (i * 37) % N), states = {
      high: i => { const p = fib(mixed[i], N, 1.45); return [p[0], p[1] + 5.4, p[2]]; }, ball: i => { const p = fib(mixed[i], N, 1.45); return [p[0], p[1] + 2.5, p[2]]; }, sit: i => { const p = fib(mixed[i], N, 1.5); return [p[0] * 1.14, p[1] * .84 + 1.55, p[2] * 1.14]; },
      split: i => { const c = group[i], p = fib(i - first[c], SIZE[c], .17 * Math.cbrt(SIZE[c]) + .08), s = spotOf(c); return [p[0] + s[0], p[1] + s[1], p[2] + s[2]]; }, fit: i => group[i] ? states.split(i) : [near[i][0], .42, near[i][1]] };
    const ball = new THREE.InstancedMesh(new THREE.SphereGeometry(.135, 18, 14), mat('#ffffff'), N), inner = [], cross = []; group.forEach((c, i) => { for (const d of [1, 2, 5]) if (group[i + d] === c) inner.push([i, i + d]); }); for (let i = 0; i < 120; i++) cross.push([(i * 53) % N, (i * 71 + 17) % N]);
    const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(.024, .024, 1, 6), mat('#ffffff'), inner.length + cross.length); ball.castShadow = true; [ball, rods].forEach(o => { o.frustumCulled = false; chip.add(o); });
    const hue = SIZE.map((_, c) => new THREE.Color(ROBOTS[c % 6].color)), hot = new THREE.Color(CORAL), cur = Array.from({ length: N }, () => [0, 0, 0]); let from = [], to = [], mixK = 1, tangled = 1, wantT = 1, fromT = 1, shakeK = 0;
    const set = name => { from = cur.map(p => [...p]); to = cur.map((_, i) => states[name](i)); fromT = tangled; wantT = name === 'split' || name === 'fit' ? 0 : 1; mixK = 0; };
    const rod = (n, a, b, w) => { P.set(...a); D.set(...b).sub(P); const L = D.length() || .001; q.setFromUnitVectors(up, D.clone().divideScalar(L)); m4.compose(P.addScaledVector(D, .5), q, new THREE.Vector3(w, L, w)); rods.setMatrixAt(n, m4); };
    beads = {
      show(name) { chip.visible = true; small.visible = false; set(name); mixK = 1; shakeK = 0; }, go(name, dur, e) { set(name); return tween(dur, k => { mixK = k; }, e); }, wobble: dur => tween(dur, k => { shakeK = Math.sin(Math.PI * k); }, 'lin'),
      light(k) { pads.forEach((p, i) => { const on = near.indexOf(p) < SIZE[0]; pad.setColorAt(i, tint.set('#fffdf8').lerp(new THREE.Color(BUTTER), on ? k : 0)); }); pad.instanceColor.needsUpdate = true; },
      tick(t) { const k = Math.max(0, Math.min(1.2, mixK)); tangled = fromT + (wantT - fromT) * Math.min(1, k); for (let i = 0; i < N; i++) { const f = calm ? 0 : Math.sin(t * 1.6 + group[i] * 1.3) * .05 * (to[i][1] > 1 ? 1 : 0), s = shakeK * .16 * Math.sin(t * 40 + i); for (let a = 0; a < 3; a++) cur[i][a] = from[i][a] + (to[i][a] - from[i][a]) * k + (a === 1 ? f * Math.min(1, k) : a === 0 ? s : 0); ball.setMatrixAt(i, m4.makeTranslation(...cur[i])); ball.setColorAt(i, tint.copy(hue[group[i]]).lerp(hot, tangled * .72)); }
        inner.forEach(([a, b], n) => { rod(n, cur[a], cur[b], 1); rods.setColorAt(n, tint.copy(hue[group[a]]).lerp(hot, tangled * .72)); }); cross.forEach(([a, b], n) => { rod(inner.length + n, cur[a], cur[b], Math.max(.0001, tangled)); rods.setColorAt(inner.length + n, hot); });
        for (const o of [ball, rods]) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; } },
    };
  }
  const point = (x, y, z) => () => v3.set(x, y, z);

  /* ---------- mood: daylight, or a blush tint when time stops ---------- */
  let mood = 0;
  function setDark(k) {
    mood = k; scene.background.lerpColors(DAY, PINK, k); scene.fog.color.copy(scene.background); ground.material.color.copy(scene.background); ground.material.emissive.copy(scene.background).multiplyScalar(.1);
  }
  const dim = (to, dur = .8) => { const from = mood; return tween(dur, k => setDark(from + (to - from) * k)); };

  /* ---------- camera: each shot names what must fit, then leaves room for the sign ---------- */
  const cam = { x: 0, y: 0, z: 0, az: 0, el: 40, w: 9, h: 6 }, view = { x: 0, y: 0, w: 1, h: 1 };
  let camFrom = { ...cam }, camTo = { ...cam }, viewFrom = { ...view }, viewTo = { ...view }, camT = 1, camDur = 1.4;
  const mix = (a, b, k, o) => { for (const key in b) o[key] = a[key] + (b[key] - a[key]) * k; };
  function shot(s, dur = 1.4) {
    camFrom = { ...cam }; viewFrom = { ...view };
    camTo = { ...cam, ...s }; viewTo = freeRect(); camDur = calm ? 0 : dur; camT = camDur ? 0 : 1; if (!camDur) { mix(camFrom, camTo, 1, cam); mix(viewFrom, viewTo, 1, view); }
  }
  let freeRect = () => ({ x: 0, y: 0, w: innerWidth, h: innerHeight });
  const setFree = fn => { freeRect = fn; };
  const v3 = new THREE.Vector3();
  function aim() {
    const VW = innerWidth, VH = innerHeight, th = Math.tan(camera.fov * Math.PI / 360), tw = th * VW / VH;
    const d = Math.max(cam.w / 2 / (tw * view.w / VW), cam.h / 2 / (th * view.h / VH)), az = cam.az * Math.PI / 180, el = cam.el * Math.PI / 180;
    camera.position.set(cam.x + d * Math.sin(az) * Math.cos(el), cam.y + d * Math.sin(el), cam.z + d * Math.cos(az) * Math.cos(el));
    if (shake > .001) camera.position.add(v3.set(Math.sin(now * 91) * shake, Math.sin(now * 77) * shake, 0));
    camera.lookAt(cam.x, cam.y, cam.z);
    scene.fog.near = d + 9; scene.fog.far = d + 46;
    camera.setViewOffset(VW, VH, VW / 2 - (view.x + view.w / 2), VH / 2 - (view.y + view.h / 2), VW, VH);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); viewTo = freeRect(); if (camT >= 1) Object.assign(view, viewTo); }

  /* ---------- labels that follow things ---------- */
  const labels = new Map();
  function label(key, html, pos, cls = '') {
    unlabel(key); const el = document.createElement('div'); el.className = 'tag ' + cls; el.innerHTML = html; labelLayer.append(el); labels.set(key, { el, pos }); return el;
  }
  const unlabel = key => { const l = labels.get(key); if (l) { l.el.remove(); labels.delete(key); } };
  const clearLabels = () => { for (const k of [...labels.keys()]) unlabel(k); };
  const beside = (id, dx, y) => () => v3.copy(robots[id].g.position).add({ x: dx, y, z: 0 });
  const above = (id, y = 1.12) => () => v3.copy(robots[id].g.position).setY(y + robots[id].b.position.y);
  const spot = (cell, dx, y) => () => v3.set(X(cell) + dx, y, Z(cell));
  const over = (cell, y = .05) => () => v3.set(X(cell), y, Z(cell));

  /* ---------- sound ---------- */
  let ac = null, muted = false;
  function note(f, t, d, type, vol, to) { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, s); if (to) o.frequency.exponentialRampToValueAtTime(to, s + d); g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(.0001, s + d); o.connect(g).connect(ac.destination); o.start(s); o.stop(s + d); }
  function sound(kind) {
    if (muted || skipping || !navigator.userActivation?.hasBeenActive) return;
    try {
      ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume();
      if (kind === 'step') note(320, 0, .07, 'triangle', .08, 260);
      if (kind === 'pick') { note(520, 0, .09, 'triangle', .12); note(780, .06, .12, 'triangle', .1); }
      if (kind === 'crash') { note(180, 0, .3, 'sawtooth', .12, 50); note(90, 0, .35, 'square', .08, 40); }
      if (kind === 'thunk') { note(140, 0, .22, 'sine', .4, 42); note(900, 0, .05, 'square', .03, 300); }
      if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => note(f, i * .09, .28, 'triangle', .11));
      if (kind === 'meh') { note(392, 0, .18, 'triangle', .11); note(311, .16, .32, 'triangle', .11); }
    } catch { muted = true; }
  }

  /* ---------- picking ---------- */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let onPick = null, hovered = null;
  const under = e => { ptr.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); ray.setFromCamera(ptr, camera); return ray.intersectObjects(pickables.filter(h => h.parent.visible))[0]?.object.userData.id; };
  canvas.addEventListener('pointermove', e => { hovered = onPick && e.pointerType === 'mouse' ? under(e) : null; canvas.style.cursor = hovered ? 'pointer' : ''; });
  canvas.addEventListener('pointerdown', e => { const id = onPick && under(e); if (id) onPick(id); });
  const pickWith = fn => { onPick = fn; if (!fn) { hovered = null; canvas.style.cursor = ''; } };

  /* ---------- frame ---------- */
  function tick(dt, draw = true) {
    now += dt;
    for (const j of [...jobs]) { if (!jobs.has(j)) continue; j.t += dt; const k = Math.min(1, j.t / j.dur); j.fn(k >= 1 ? 1 : j.e(k)); if (k >= 1) { jobs.delete(j); j.done(); } }
    if (camT < 1) { camT = Math.min(1, camT + dt / camDur); const k = ease.io(camT); mix(camFrom, camTo, k, cam); mix(viewFrom, viewTo, k, view); }
    shake *= Math.exp(-dt * 9);
    for (const id in robots) {
      const R = robots[id], idle = calm ? 0 : Math.sin(now * 2.4 + R.i * 1.7), blink = R.mood === 'idle' && (now * .9 + R.i * 1.37) % 3.6 < .12;
      R.sv += (-190 * R.sq - 15 * R.sv) * dt; R.sq = Math.max(-.34, Math.min(.34, R.sq + R.sv * dt)); // squash spring
      const jump = R.joy && !calm ? Math.abs(Math.sin(now * 5.4 + R.i * .7)) : 0, air = R.hop * .3 + R.lift + jump * .3 * R.joy;
      const st = R.sq + R.hop * .12 + (R.joy && !calm ? (jump - .35) * .22 * R.joy : 0) + idle * .016;
      R.b.position.y = air; R.b.scale.set(1 - st * .55, 1 + st, 1 - st * .55);
      R.shade.material.opacity = 1 - Math.min(.65, air * 1.4); R.shade.scale.setScalar(1 - Math.min(.35, air * .7));
      let dy = R.yaw - R.g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); R.g.rotation.y += dy * (1 - Math.exp(-dt * 11));
      R.head.rotation.z = idle * .035; R.head.position.y = .56 + idle * .006; R.b.rotation.x = R.hop * .14;
      R.feet[0].position.y = .055 + (R.tap ? Math.max(0, Math.sin(now * 15)) * .06 : 0) - R.hop * .02; R.feet[1].position.y = .055 - R.hop * .02;
      R.arms.forEach((a, s) => { const d = s ? 1 : -1, up = Math.max(R.hop, R.joy); a.rotation.z = d * (.55 + 1.75 * up); a.position.y = .23 + .07 * up; });
      R.antenna.rotation.z = idle * .1; R.antenna.scale.y = 1 + st * .8;
      const tex = face(blink ? 'blink' : R.mood); if (R.visor.material.map !== tex) { R.visor.material.map = R.visor.material.emissiveMap = tex; }
      const want = hovered === id ? 1 : 0; if (want && R.hover < .02) boing(id, 3.5); R.hover += (want - R.hover) * (1 - Math.exp(-dt * 14)); R.g.scale.setScalar((1.12 + .1 * R.hover) * R.size);
      const p = 1 + (calm ? 0 : .045 * Math.sin(now * 3 + R.i)); goals[id].ring.scale.set(p, p, .75);
    }
    for (let i = live.length - 1; i >= 0; i--) { const p = live[i]; p.t += dt / .45; if (p.t >= 1) { p.m.visible = false; live.splice(i, 1); continue; } const o = 1 - (1 - p.t) ** 2; p.m.position.set(p.x + Math.cos(p.a) * (.22 + .3 * o), .06 + .1 * o, p.z + Math.sin(p.a) * (.22 + .3 * o)); p.m.scale.setScalar(1.2 * (1 - p.t)); }
    if (arenaNow) arenaNow.A.tickle(now, arenaNow.k);
    if (chip.visible) beads.tick(now);
    if (train.visible) {
      if (!calm) ride += dt * .72;
      cars.forEach((c, i) => { const s = ride - (i ? 2 + (i - 1) * 1.86 : 0), a = track.angle(s), b = track.angle(s + .12); c.position.set(RX * Math.sin(a), calm ? 0 : Math.abs(Math.sin(now * 7 + i)) * .018, RZ * Math.cos(a)); c.rotation.y = Math.atan2(RX * (Math.sin(b) - Math.sin(a)), RZ * (Math.cos(b) - Math.cos(a))); });
      const e = cars[0]; smoke.forEach((p, i) => { const k = calm ? .3 + i * .2 : (now * .7 + i / 4) % 1, h = e.rotation.y; p.position.set(e.position.x + Math.sin(h) * (.38 - k * 1.1), 1.75 + k * .9, e.position.z + Math.cos(h) * (.38 - k * 1.1)); p.scale.setScalar(Math.max(.001, 1.25 * (.35 + k) * Math.min(1, (1 - k) * 2.4))); });
    }
    for (const id in troubles) {
      const T = troubles[id]; if (!T.g.visible) continue; const idle = calm ? 0 : Math.sin(now * 2 + T.phase);
      T.sv += (-150 * T.sq - 12 * T.sv) * dt; T.sq = Math.max(-.3, Math.min(.3, T.sq + T.sv * dt)); const st = T.sq + idle * .018;
      T.b.scale.set(1 - st * .5, 1 + st, 1 - st * .5); T.b.position.y = T.lift; T.g.rotation.y = T.turn + cam.az * Math.PI / 180; T.b.rotation.x = -cam.el * Math.PI / 180 * .5; T.b.rotation.z = idle * .03 * (T.good ? 1 : 1.6); T.move(now, T.good);
      const blink = T.mood === 'happy' || T.mood === 'dizzy' || T.mood === 'squint' ? false : (now * .8 + T.phase) % 3.4 < .12, tex = face(blink ? 'blink' : T.mood); if (T.visor.material.map !== tex) T.visor.material.map = T.visor.material.emissiveMap = tex;
    }
    if (!calm) clouds.forEach((c, i) => { c.position.x = c.userData.x + Math.sin(now * .16 + i * 2) * .5; });
    aim(); camera.updateMatrixWorld();
    for (const { el, pos } of labels.values()) { pos().project(camera); el.style.transform = `translate(${((v3.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - v3.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%,-100%)`; }
    if (draw) renderer.render(scene, camera);
  }
  let last = 0;
  function loop(t) { const dt = Math.min(.05, (t - last) / 1000 || 0); last = t; tick(dt); requestAnimationFrame(loop); }
  function start() { resize(); addEventListener('resize', resize); requestAnimationFrame(loop); }

  function reset(w = Town) {
    clearRibbons(); clearRopes(); load(w); clearLabels(); toys.visible = true; setHot([]); showStop(null); setDark(0); arena(null); noTroubles(); small.visible = true;
    for (const id in robots) { const R = robots[id]; R.ox = R.oz = 0; R.size = 1; if (world.byId[id]) place(id, [world.byId[id].start], 0); Object.assign(R, { mood: 'idle', hop: 0, lift: 0, tap: 0, joy: 0, yaw: 0, sq: 0, sv: 0, step: 0 }); }
    for (const p of [...dust, ...stars, ...confetti]) p.visible = false;
    pickWith(null);
  }

  return {
    tween, wait, skip, resume, start, reset, shot, setFree, label, unlabel, clearLabels, above, beside, over, spot, sound, robots, setFace, face0, boing, party, toys, place, ribbon, ghost, clearRibbons, drawRoute, show, setGap, rope, tie, clearRopes,
    setHot, setToll, tollTop, plantStop, crash, arena, walk, trouble, mend, troubleTop, troubleBoing, showTrain, trainTop, beads, point, dim, pickWith,
    get muted() { return muted; }, set muted(v) { muted = v; }, get busy() { return jobs.size > 0; },
  };
})();
