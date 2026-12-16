// node --test tests/core.test.cjs
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'config.html'), 'utf8');
const core = html.slice(html.indexOf('// ==== core start'), html.indexOf('// ==== core end'));
const TL = new Function(core + '\nreturn TL;')();

const OPTS = { axis: 'x', longest: 900, overlap: 25, margin: 30, hole: 10, toolDia: 6.35, lastDia: 6.35, mode: 'probe', thickness: 18 };

// A 2000 x 300 rectangle, cut in two passes, with an arc corner and a pocket line.
const long = `(Long sign)
G21 G90 G17
T1 M6
S18000 M3
G0 Z5
G0 X0 Y0
G1 Z-3 F300
G1 X2000 Y0 F1500
G1 X2000 Y280
G3 X1980 Y300 I-20 J0
G1 X0 Y300
G1 X0 Y0
G1 Z-6 F300
G1 X2000 Y0 F1500
G1 X2000 Y280
G3 X1980 Y300 I-20 J0
G1 X0 Y300
G1 X0 Y0
G0 Z5
G0 X100 Y150
G1 Z-2 F300
G1 X1900 Y150 F1500
G0 Z5
M5
M30`;

function dist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function dense(strokes, every) {
  const out = [];
  strokes.forEach(s => { for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / every));
    for (let j = 0; j <= n; j++) out.push({ x: a.x + (b.x - a.x) * j / n, y: a.y + (b.y - a.y) * j / n });
  } });
  return out;
}
function covered(p, strokes) { return strokes.some(s => s.some((q, i) => i > 0 && dist(p, s[i - 1], q) < 0.02)); }

/** Every rapid that travels sideways is above the top of the material. */
function rapidsAbove(code) {
  let x = null, y = null, z = null, g = 0;
  code.split('\n').forEach(line => {
    const c = line.replace(/\([^)]*\)/g, '').toUpperCase();
    const m = {}; (c.match(/[A-Z][+-]?[\d.]+/g) || []).forEach(w => { m[w[0]] = parseFloat(w.slice(1)); });
    if (m.G === 0 || m.G === 1 || m.G === 2 || m.G === 3) g = m.G;
    const nx = m.X ?? x, ny = m.Y ?? y, nz = m.Z ?? z;
    if (g === 0 && (nx !== x || ny !== y) && x !== null) assert.ok(z > 0 && nz > 0, 'rapid sideways at Z' + z + ': ' + line);
    x = nx; y = ny; z = nz;
  });
}

test('a long sign is split into tiles that cover every cut, inside the machine', () => {
  const prog = TL.readProgram(long);
  assert.ok(!prog.error, prog.error);
  const pl = TL.plan(prog, OPTS);
  assert.strictEqual(pl.n, 3);
  assert.ok(pl.len <= 900 + 1e-9);
  const pieces = [];
  for (let k = 0; k < pl.n; k++) {
    const T = TL.slide(pl, k), code = TL.tileProgram(prog, pl, k, T, 'long.nc');
    rapidsAbove(code);
    assert.match(code, /^\(Tiling: tile \d of 3/);
    assert.match(code, /M30/);
    const out = TL.readProgram(code);
    assert.ok(!out.error, out.error);
    // Inside the tile once slid back (the holes sit in the waste, outside the design).
    out.strokes.forEach(s => s.forEach(p => {
      if (p.y < -5 || p.y > 305) return;
      assert.ok(p.x >= -1e-6 && p.x <= pl.len + 1e-6, 'tile ' + (k + 1) + ' cuts at X' + p.x);
    }));
    pieces.push(...out.strokes.map(s => s.map(p => ({ x: p.x + pl.tiles[k].shift, y: p.y }))));
  }
  dense(prog.strokes, 5).forEach(p => assert.ok(covered(p, pieces), 'not cut: ' + p.x.toFixed(2) + ',' + p.y.toFixed(2)));
});

test('a cut that leaves the tile lifts out, and comes back in with a plunge', () => {
  const prog = TL.readProgram(long), pl = TL.plan(prog, OPTS);
  const code = TL.tileProgram(prog, pl, 1, TL.slide(pl, 1), 'long.nc');
  const lines = code.split('\n');
  const i = lines.findIndex(l => /^G1 Z-3 F300$/.test(l));
  assert.ok(i > 0, 'plunges at the edge');
  assert.match(lines[i - 1], /^G0 X/);
  assert.match(lines[i - 2], /^G0 Z5$/);
  // Arcs that stay inside a tile stay arcs.
  const last = TL.tileProgram(prog, pl, 2, TL.slide(pl, 2), 'long.nc');
  assert.match(last, /^G3 .*I-20 J0/m);
});

test('each tile but the last drills two locator holes, in the waste margin, after its last cut', () => {
  const prog = TL.readProgram(long), pl = TL.plan(prog, OPTS);
  for (let k = 0; k < pl.n; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'long.nc');
    const n = (code.match(/^G0 Z[\d.]+\nG1 Z0 F300/gm) || []).length;
    assert.strictEqual(n, k < pl.n - 1 ? 2 : 0, 'tile ' + (k + 1));
    if (k < pl.n - 1) {
      assert.ok(code.indexOf('(Locator holes)') < code.indexOf('M5'));
      assert.match(code, /G2 .*Z-6 /);
    }
  }
  // Where tile 2 finds them: at the start of its overlap, either side of the design.
  const t = pl.tiles[1], at = t.from_holes.map(h => TL.apply(TL.slide(pl, 1), h));
  assert.ok(Math.abs(at[0].x - 12.5) < 1e-6 && Math.abs(at[1].x - 12.5) < 1e-6);
  assert.ok(at[0].y < -3.175 && at[1].y > 303.175);
});

test('dowel pins: tile 1 also drills the pin holes, through into the spoilboard', () => {
  const prog = TL.readProgram(long), pl = TL.plan(prog, Object.assign({}, OPTS, { mode: 'pins' }));
  const code = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 'long.nc');
  assert.strictEqual((code.match(/^G1 Z0 F300/gm) || []).length, 4);
  assert.match(code, /G2 .*Z-21 /);
});

test('dowel pins: the pin depth sets how far the holes go into the spoilboard', () => {
  const prog = TL.readProgram(long);
  const pl = TL.plan(prog, Object.assign({}, OPTS, { mode: 'pins', pinDepth: 10 }));
  assert.ok(Math.abs(pl.depth + 28) < 1e-9);
  for (let k = 0; k < pl.n - 1; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'long.nc');
    const zs = code.split('(Locator holes)')[1].match(/Z-?[\d.]+/g).map(z => parseFloat(z.slice(1)));
    assert.strictEqual(Math.min(...zs), -28, 'tile ' + (k + 1));
  }
  // In an inch program: 3/4 in board, 3/8 in into the spoilboard.
  const inch = TL.readProgram(long.replace('G21', 'G20').replace(/X2000/g, 'X80').replace(/X1980/g, 'X79.2').replace(/X1900/g, 'X76').replace(/Y300/g, 'Y12').replace(/Y280/g, 'Y11.2').replace(/X100 Y150/, 'X4 Y6').replace(/Y150/g, 'Y6').replace(/I-20/g, 'I-0.8').replace(/F300/g, 'F12').replace(/F1500/g, 'F60').replace(/Z-3 /g, 'Z-0.1 ').replace(/Z-6 /g, 'Z-0.2 ').replace(/Z-2 /g, 'Z-0.05 ').replace(/Z5/g, 'Z0.2'));
  assert.ok(!inch.error, inch.error);
  const ip = TL.plan(inch, Object.assign({}, OPTS, { mode: 'pins', thickness: 19.05, pinDepth: 9.525 }));
  assert.ok(Math.abs(ip.depth + 1.125) < 1e-9, 'depth ' + ip.depth);
  assert.match(TL.tileProgram(inch, ip, 0, TL.slide(ip, 0), 'inch.nc'), /^G2 .*Z-1\.125 /m);
});

test('bit in the hole: the holes are plunged by the bit, its own size, to the probe depth', () => {
  const prog = TL.readProgram(long);
  const pl = TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', hole: 20 }));
  assert.ok(!pl.error, pl.error);
  assert.ok(Math.abs(pl.hole - 6.35) < 1e-9, 'the hole size is the bit, whatever Hole size says');
  assert.ok(Math.abs(pl.depth + 6) < 1e-9);
  for (let k = 0; k < pl.n; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'long.nc'), holes = code.split('(Locator holes)')[1] || '';
    rapidsAbove(code);
    assert.strictEqual((holes.match(/^G1 Z-6 F300$/gm) || []).length, k < pl.n - 1 ? 2 : 0, 'tile ' + (k + 1));
    assert.doesNotMatch(holes, /^G[23] /m, 'a plunge, not a helix');
    assert.ok(code.split('\n').every(l => l.length <= 79 && /^[\x20-\x7e]*$/.test(l) && !/[!?~]/.test(l)));
  }
  // Thin material: no deeper than the board. No pin holes on tile 1.
  const thin = TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', thickness: 4 }));
  assert.ok(Math.abs(thin.depth + 4) < 1e-9);
  assert.strictEqual(thin.tiles[0].holes.length, 2);
  // The margin is checked against the bit's size; a bit too thin to find by hand is refused.
  assert.ok(!TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', hole: 40, margin: 13 })).error);
  assert.ok(TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', margin: 12 })).error);
  assert.match(TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', lastDia: 2 })).error, /too thin/);
});

test('bit in the hole: where the bit dropped in moves and turns the tile to match', () => {
  const prog = TL.readProgram(long), pl = TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit' }));
  const k = 1, t = pl.tiles[k], nominal = TL.slide(pl, k), th = -0.8 * Math.PI / 180;
  // The board slid 1.2 mm short and 0.4 mm toward the back, and turned a little.
  const real = p => { const q = TL.apply(nominal, p); return { x: Math.cos(th) * q.x - Math.sin(th) * q.y + 1.2, y: Math.sin(th) * q.x + Math.cos(th) * q.y + 0.4 }; };
  const F = real(t.from_holes[0]), B = real(t.from_holes[1]);
  const T = TL.located(t.from_holes[0], t.from_holes[1], F, B);
  assert.ok(Math.abs(T.turn + 0.8) < 1e-9);
  // Every point of tile 2 lands where it is on the real board.
  [{ x: 900, y: 150 }, { x: 1300, y: 0 }, { x: 1500, y: 300 }].forEach(p => {
    const w = TL.apply(T, p), e = real(p);
    assert.ok(Math.hypot(w.x - e.x, w.y - e.y) < 1e-9);
  });
  // Its own holes, for tile 3, are plunged where they are on the real board.
  const code = TL.tileProgram(prog, pl, k, T, 'long.nc'), at = real(t.holes[0]);
  assert.ok(code.includes('G0 X' + TL.num(at.x) + ' Y' + TL.num(at.y)), 'hole at ' + TL.num(at.x) + ',' + TL.num(at.y));
});

test('the plan knows which bit drills each tile\'s holes: the bit of its last cut', () => {
  const two = (t2) => TL.readProgram(`G21 G90
T1 M6
M3 S18000
G0 Z5
G0 X0 Y0
G1 Z-2 F300
G1 X2000 F1500
G1 Y300
G1 X0
G1 Y0
G0 Z5
T2 M6
M3 S18000
G0 X${t2} Y150
G1 Z-1 F300
G1 X${t2 + 50} F1500
G0 Z5
M5
M30`);
  [[1900, [1, 1]], [100, [2, 1]], [1000, [1, 2]]].forEach(([x, want]) => {
    const prog = two(x), pl = TL.plan(prog, OPTS);
    assert.strictEqual(pl.n, 3);
    for (let k = 0; k < pl.n - 1; k++) {
      assert.strictEqual(pl.tiles[k].bit, want[k], 'T2 at X' + x + ', tile ' + (k + 1));
      // The tool in the spindle when the holes are drilled.
      const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 't.nc'), before = code.split('(Locator holes)')[0];
      const t = (before.match(/^T(\d+) M6$/gm) || ['T1']).pop().match(/\d+/)[0];
      assert.strictEqual(+t, want[k], 'drilled with T' + t);
    }
  });
});

test('the holes found by the probe move and turn the tile to match', () => {
  const f = { x: 670.8, y: -21.2 }, b = { x: 670.8, y: 321.2 }, th = 0.4 * Math.PI / 180;
  const rot = p => ({ x: Math.cos(th) * p.x - Math.sin(th) * p.y + 3 - 658.3, y: Math.sin(th) * p.x + Math.cos(th) * p.y - 1.5 });
  const T = TL.located(f, b, rot(f), rot(b));
  const p = { x: 900, y: 150 }, w = TL.apply(T, p), e = rot(p);
  assert.ok(Math.hypot(w.x - e.x, w.y - e.y) < 1e-9);
  assert.ok(Math.abs(T.turn - 0.4) < 1e-9);
});

test('drilling points are drilled once, by the tile they belong to', () => {
  const holes = ['G21 G90', 'G0 Z5', 'G81 X10 Y10 Z-5 R2 F200'];
  for (let x = 100; x <= 1900; x += 100) holes.push('X' + x + ' Y10');
  holes.push('G80', 'G0 Z5', 'M30');
  const prog = TL.readProgram(holes.join('\n'));
  assert.ok(!prog.error, prog.error);
  const pl = TL.plan(prog, OPTS);
  let n = 0;
  for (let k = 0; k < pl.n; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'd.nc');
    n += (code.match(/G81 X/g) || []).length;
  }
  assert.strictEqual(n, 20);
});

test('a tool a tile does not use is not changed to', () => {
  const prog = TL.readProgram(`G21 G90
T1 M6
M3 S18000
G0 Z5
G0 X0 Y0
G1 Z-2 F300
G1 X200 F1500
G0 Z5
T2 M6
M3 S18000
G0 X1800 Y0
G1 Z-2 F300
G1 X2000 F1500
G0 Z5
M5
M30`);
  const pl = TL.plan(prog, OPTS);
  const first = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 'x.nc');
  assert.doesNotMatch(first, /T2 M6/);
  assert.match(first, /M30/);
  const last = TL.tileProgram(prog, pl, pl.n - 1, TL.slide(pl, pl.n - 1), 'x.nc');
  assert.match(last, /T2 M6/);
});

test('an arc standing up (a lead-in in XZ) is cut as straight moves', () => {
  const prog = TL.readProgram('G21 G90\nG0 Z5\nG0 X-5 Y0\nG1 Z0 F100\nG18 G2 X0 Z-5 I5 K0 F500\nG17 G1 X1500 F1000\nG0 Z5\nM30');
  assert.ok(!prog.error, prog.error);
  const pl = TL.plan(prog, OPTS), code = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 'a.nc').split('(Locator holes)')[0];
  assert.doesNotMatch(code, /^G2 /m);
  // It dips below the start: a clockwise arc in XZ seen from +Y.
  const zs = code.match(/Z-?[\d.]+/g).map(z => parseFloat(z.slice(1)));
  assert.ok(Math.abs(Math.min(...zs) + 5) < 1e-6, 'lowest ' + Math.min(...zs));
});

test('programs that cannot be split safely are refused', () => {
  assert.ok(TL.readProgram('G21 G91\nG1 X10 Z-1 F100').error);
  assert.ok(TL.readProgram('G21 G90\nG41 D1\nG1 X10 Z-1 F100').error);
  assert.ok(TL.readProgram('G21 G90\nG0 Z5\nG1 X10 Z1 F100').error, 'never below Z0');
  assert.ok(TL.readProgram('G21 G90\n#1=5\nG1 X#1 Z-1').error);
});

test('a program zeroed on the spoilboard is refused, one zeroed on top is not', () => {
  // An 18 mm board cut in three passes, Z0 on the spoilboard, the last pass 0.2 mm into it.
  const outline = z => [`G1 Z${z} F300`, 'G1 X2000 Y0 F1500', 'G1 X2000 Y300', 'G1 X0 Y300', 'G1 X0 Y0'];
  const bottom = ['G21 G90', 'T1 M6', 'S18000 M3', 'G0 Z23', 'G0 X0 Y0', ...outline(12), ...outline(6), ...outline(-0.2), 'G0 Z23', 'M5', 'M30'].join('\n');
  assert.match(TL.readProgram(bottom).error || '', /Z0 on top of the material/);
  assert.match(TL.readProgram(bottom.replace(/G21/, 'G20').replace(/Z12/, 'Z0.47').replace(/Z6 /, 'Z0.24 ').replace(/Z-0.2/, 'Z-0.01').replace(/Z23/g, 'Z0.9').replace(/X2000/g, 'X80').replace(/Y300/g, 'Y12')).error || '', /Z0 on top/, 'inch');
  // Two passes: half the cutting above Z0.
  const two = ['G21 G90', 'G0 Z15', 'G0 X0 Y0', ...outline(5), ...outline(-0.3), 'G0 Z15', 'M30'].join('\n');
  assert.match(TL.readProgram(two).error || '', /Z0 on top/);
  // The same board zeroed on top passes.
  assert.ok(!TL.readProgram(bottom.replace(/Z12/, 'Z-6').replace(/Z6 /, 'Z-12 ').replace(/Z-0.2/, 'Z-18.2').replace(/Z23/g, 'Z5')).error);
});

test('a program zeroed on top, with ramps, lead-ins and feed moves for travel, is not refused', () => {
  // A 0.8 mm engraving: as shallow as a spoilboard dip, so only the travel rules keep it.
  const prog = TL.readProgram(`G21 G90
G0 Z10
G0 X0 Y-5
G1 Z1 F300
G2 X0 Y5 Z0.6 I0 J5 F1500
G2 X0 Y-5 Z-0.5 I0 J-5
G1 X10 Y-5 Z0.8 F1500
G1 X40 Y-5 Z-0.8
G1 X2000 Y-5
G1 X2000 Y300
G1 X0 Y300
G1 Z2 F300
G1 X1000 Y300 F6000
G1 X1000 Y150 F6000
G1 X0 Y150 F6000
G1 Z-0.8 F300
G1 X500 Y150 F1500
G1 Z10 F1500
G1 X1500 Y0 F1500
G1 X1500 Y300 F1500
G1 X100 Y300 F1500
G1 Z-0.5 F300
G1 X200 F1500
G0 Z10
M30`);
  assert.ok(!prog.error, prog.error);
  assert.ok(TL.plan(prog, OPTS).n > 1);
  // Short cuts, each entered by a helix that starts 2 mm above the top: a sixth of the cutting length is above.
  const lines = ['G21 G90', 'G0 Z10'];
  [100, 700, 1300, 1900].forEach(x => lines.push(`G0 X${x + 10} Y0`, 'G1 Z2 F300', `G2 X${x + 10} Y0 Z1.2 I-10 J0 F1500`,
    `G2 X${x + 10} Y0 Z0.4 I-10 J0`, `G2 X${x + 10} Y0 Z-0.4 I-10 J0`, `G2 X${x + 10} Y0 Z-0.8 I-10 J0`, `G1 X${x + 300} Y0`, 'G0 Z10'));
  lines.push('M30');
  const helix = TL.readProgram(lines.join('\n'));
  assert.ok(!helix.error, helix.error);
  // Z0 on the model, the stock 1 mm higher: a facing pass above Z0, then a profile 18 mm deep.
  const face = ['G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G1 Z1 F300'];
  for (let y = 0; y <= 300; y += 20) face.push(`G1 X${y % 40 ? 0 : 2000} Y${y} F3000`, `G1 Y${y + 20}`);
  face.push('G0 Z15', 'G0 X0 Y0', 'G1 Z-18 F300', 'G1 X2000 F1500', 'G0 Z15', 'M30');
  assert.ok(!TL.readProgram(face.join('\n')).error);
  const inchFace = face.join('\n').replace('G21', 'G20').replace(/Z15/g, 'Z0.6').replace('Z1 F300', 'Z0.04 F12').replace('Z-18 F300', 'Z-0.1 F12')
    .replace(/X2000/g, 'X80').replace(/Y(\d+)/g, (m, y) => 'Y' + y / 25);
  assert.ok(!TL.readProgram(inchFace).error, 'inch');
  // Travel as G1 at a retract height below the clearance, at the cutting feed, between 6 mm deep circles.
  const hop = ['G21 G90', 'G0 Z15'];
  for (let x = 0; x <= 1800; x += 150) hop.push(`G1 X${x + 15} Y0 Z5 F2000`, 'G1 Z-6 F300', `G2 X${x + 15} Y0 I-15 J0 F2000`, 'G1 Z5 F300');
  hop.push('G0 Z15', 'M30');
  assert.ok(!TL.readProgram(hop.join('\n')).error);
});

test('a job that fits needs one tile', () => {
  const prog = TL.readProgram('G21 G90\nG0 Z5\nG0 X0 Y0\nG1 Z-1 F100\nG1 X500 F1000\nG0 Z5\nM30');
  assert.strictEqual(TL.plan(prog, OPTS).n, 1);
});
