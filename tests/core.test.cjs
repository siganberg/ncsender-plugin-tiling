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
      assert.ok(code.indexOf('(Alignment holes)') < code.indexOf('M5'));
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
  assert.strictEqual(pl.depth, -21, 'a tiling from before Pin depth keeps 3 mm');
});

test('dowel pins: the pin depth sets how far the holes go into the spoilboard', () => {
  const prog = TL.readProgram(long);
  const pl = TL.plan(prog, Object.assign({}, OPTS, { mode: 'pins', pinDepth: 10 }));
  assert.ok(Math.abs(pl.depth + 28) < 1e-9);
  for (let k = 0; k < pl.n - 1; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'long.nc');
    const zs = code.split('(Alignment holes)')[1].match(/Z-?[\d.]+/g).map(z => parseFloat(z.slice(1)));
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
  assert.ok(pl.tiles.every(t => Math.abs(t.hole - 6.35) < 1e-9), 'the hole size is the bit, whatever Hole size says');
  assert.ok(Math.abs(pl.depth + 6) < 1e-9);
  for (let k = 0; k < pl.n; k++) {
    const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'long.nc'), holes = code.split('(Alignment holes)')[1] || '';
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
  assert.match(TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', lastDia: 2.9 })).error, /too thin/);
  assert.ok(!TL.plan(prog, Object.assign({}, OPTS, { mode: 'bit', lastDia: 3 })).error);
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
      const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 't.nc'), before = code.split('(Alignment holes)')[0];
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

test('a drilling point right on the line between two tiles is drilled once', () => {
  for (let w = 1000; w < 1200; w++) {
    const text = x => `G20 G90\nG0 Z1\nG0 X0 Y0\nG1 Z-1 F9\nG1 X${w / 17}\nG0 Z1\nG81 X${x} Y1 Z-1 R1 F9\nG80\nG0 Z1\nM30`;
    const o = Object.assign({}, OPTS, { longest: 700 }), line = TL.plan(TL.readProgram(text(1)), o).tiles[0].own[1];
    const prog = TL.readProgram(text(line)), pl = TL.plan(prog, o);
    const n = pl.tiles.filter((t, k) => /G81/.test(TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'd.nc'))).length;
    assert.strictEqual(n, 1, 'width ' + w);
    pl.tiles.slice(1).forEach((t, k) => assert.strictEqual(t.own[0], pl.tiles[k].own[1]));
  }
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
  const pl = TL.plan(prog, OPTS), code = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 'a.nc').split('(Alignment holes)')[0];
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

test('a program zeroed on the spoilboard is noticed, one zeroed on top is not', () => {
  // An 18 mm board cut in three passes, Z0 on the spoilboard, the last pass 0.2 mm into it.
  const outline = z => [`G1 Z${z} F300`, 'G1 X2000 Y0 F1500', 'G1 X2000 Y300', 'G1 X0 Y300', 'G1 X0 Y0'];
  const bottom = ['G21 G90', 'T1 M6', 'S18000 M3', 'G0 Z23', 'G0 X0 Y0', ...outline(12), ...outline(6), ...outline(-0.2), 'G0 Z23', 'M5', 'M30'].join('\n');
  assert.ok(TL.readProgram(bottom).lowZero);
  assert.ok(TL.readProgram(bottom.replace(/G21/, 'G20').replace(/Z12/, 'Z0.47').replace(/Z6 /, 'Z0.24 ').replace(/Z-0.2/, 'Z-0.01').replace(/Z23/g, 'Z0.9').replace(/X2000/g, 'X80').replace(/Y300/g, 'Y12')).lowZero, 'inch');
  // Two passes: half the cutting above Z0.
  const two = ['G21 G90', 'G0 Z15', 'G0 X0 Y0', ...outline(5), ...outline(-0.3), 'G0 Z15', 'M30'].join('\n');
  assert.ok(TL.readProgram(two).lowZero);
  // Roughing much faster than the through pass; a dip of 1.2 mm; holes drilled from above the board.
  assert.ok(TL.readProgram(bottom.replace(/F1500/, 'F6000')).lowZero);
  assert.ok(TL.readProgram(bottom.replace('Z-0.2', 'Z-1.2')).lowZero);
  assert.ok(TL.readProgram('G21 G90\nG0 Z25\nG0 X0 Y0\nG81 X10 Y10 Z-0.5 R20 F200\nX1500 Y10\nG80\nG0 Z25\nM30').lowZero);
  assert.ok(!TL.readProgram('G21 G90\nG0 Z25\nG0 X0 Y0\nG81 X10 Y10 Z-12 R5 F200\nX1500 Y10\nG80\nG0 Z25\nM30').lowZero);
  // The same board zeroed on top passes.
  assert.strictEqual(TL.readProgram(bottom.replace(/Z12/, 'Z-6').replace(/Z6 /, 'Z-12 ').replace(/Z-0.2/, 'Z-18.2').replace(/Z23/g, 'Z5')).lowZero, false);
});

test('a program zeroed on top, with ramps, lead-ins and feed moves for travel, is not mistaken for a spoilboard zero', () => {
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
  assert.strictEqual(prog.lowZero, false);
  assert.ok(TL.plan(prog, OPTS).n > 1);
  // Short cuts, each entered by a helix that starts 2 mm above the top: a sixth of the cutting length is above.
  const lines = ['G21 G90', 'G0 Z10'];
  [100, 700, 1300, 1900].forEach(x => lines.push(`G0 X${x + 10} Y0`, 'G1 Z2 F300', `G2 X${x + 10} Y0 Z1.2 I-10 J0 F1500`,
    `G2 X${x + 10} Y0 Z0.4 I-10 J0`, `G2 X${x + 10} Y0 Z-0.4 I-10 J0`, `G2 X${x + 10} Y0 Z-0.8 I-10 J0`, `G1 X${x + 300} Y0`, 'G0 Z10'));
  lines.push('M30');
  const helix = TL.readProgram(lines.join('\n'));
  assert.strictEqual(helix.lowZero, false);
  // Z0 on the model, the stock 1 mm higher: a facing pass above Z0, then a profile 18 mm deep.
  const face = ['G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G1 Z1 F300'];
  for (let y = 0; y <= 300; y += 20) face.push(`G1 X${y % 40 ? 0 : 2000} Y${y} F3000`, `G1 Y${y + 20}`);
  face.push('G0 Z15', 'G0 X0 Y0', 'G1 Z-18 F300', 'G1 X2000 F1500', 'G0 Z15', 'M30');
  assert.strictEqual(TL.readProgram(face.join('\n')).lowZero, false);
  const inchFace = face.join('\n').replace('G21', 'G20').replace(/Z15/g, 'Z0.6').replace('Z1 F300', 'Z0.04 F12').replace('Z-18 F300', 'Z-0.1 F12')
    .replace(/X2000/g, 'X80').replace(/Y(\d+)/g, (m, y) => 'Y' + y / 25);
  assert.strictEqual(TL.readProgram(inchFace).lowZero, false, 'inch');
  // Travel as G1 at a retract height below the clearance, at the cutting feed, between 6 mm deep circles.
  const hop = ['G21 G90', 'G0 Z15'];
  for (let x = 0; x <= 1800; x += 150) hop.push(`G1 X${x + 15} Y0 Z5 F2000`, 'G1 Z-6 F300', `G2 X${x + 15} Y0 I-15 J0 F2000`, 'G1 Z5 F300');
  hop.push('G0 Z15', 'M30');
  assert.strictEqual(TL.readProgram(hop.join('\n')).lowZero, false);
  // The same travel in a 0.5 mm engraving: reached by lifting, so not a cut.
  assert.strictEqual(TL.readProgram(hop.join('\n').replace(/Z-6/g, 'Z-0.5')).lowZero, false);
});

/** Runs a program: where the machine is for every move, what tool is in, and anything unsafe. A tool change leaves the machine far away. */
function run(code) {
  let p = { x: 9999, y: 9999, z: 50 }, g = 0, tool = 0, next = 0, on = false, ended = false;
  const moves = [], bad = [];
  code.split('\n').forEach(line => {
    const c = line.replace(/\([^)]*\)/g, '').trim(), at = p, deep = () => p.z < -1e-6;
    if (!c) return;
    if (ended) bad.push('after the end: ' + line);
    const w = {}; let m6 = false, cycle = false;
    (c.match(/[A-Z]-?[\d.]+/g) || []).forEach(q => {
      const l = q[0], v = parseFloat(q.slice(1));
      if (l === 'G') { if (v <= 3) g = v; if (v === 81) cycle = true; }
      else if (l === 'M') {
        if (v === 3) on = true;
        if (v === 5 || v === 6 || v === 30) { if (deep()) bad.push('in the material: ' + line); if (v !== 6) on = false; }
        if (v === 6) m6 = true;
        if (v === 30) ended = true;
      } else if (l === 'T') next = v; else w[l] = v;
    });
    if (m6) { tool = next; p = { x: -7777, y: -7777, z: 50 }; return; }
    if (cycle) { moves.push({ g: 1, a: { x: w.X, y: w.Y, z: w.R }, b: { x: w.X, y: w.Y, z: w.Z }, tool, on }); p = { x: w.X, y: w.Y, z: p.z }; return; }
    if (w.X === undefined && w.Y === undefined && w.Z === undefined) return;
    p = { x: w.X ?? p.x, y: w.Y ?? p.y, z: w.Z ?? p.z };
    const across = Math.hypot(p.x - at.x, p.y - at.y) > 1e-6;
    if (g === 0 && across && Math.min(p.z, at.z) < 0) bad.push('rapid across at depth: ' + line);
    if (g !== 0 && across && at.x < -7000) bad.push('feeds from the changer: ' + line);
    if (g !== 0 && p.z < 0 && !on) bad.push('cuts with the spindle off: ' + line);
    moves.push({ g, a: at, b: p, tool, on, line });
  });
  return { moves, bad };
}
const HEAD = ['G21 G90', 'T1 M6', 'M3 S9000', 'G0 Z5'];
const tiles = (lines, o) => {
  const prog = TL.readProgram(lines.join('\n')), pl = TL.plan(prog, Object.assign({}, OPTS, o));
  assert.ok(!prog.error && !pl.error, prog.error || pl.error);
  return pl.tiles.map((t, k) => Object.assign(run(TL.tileProgram(prog, pl, k, TL.slide(pl, k), 't.nc')), { t, pl }));
};

test('after a tool change the bit goes to its spot before it plunges', () => {
  const [one] = tiles([...HEAD, 'G0 X1500 Y50', 'G1 Z-1 F200', 'G0 Z5', 'G0 X100 Y50', 'G1 Z-1 F200', 'G0 Z5',
    'T2 M6', 'M3 S9000', 'G0 X100 Y50', 'G1 Z-12 F200', 'G0 Z5', 'M5', 'M30']);
  assert.deepStrictEqual(one.bad, []);
  assert.ok(one.moves.some(m => m.tool === 2 && m.b.z === -12 && m.b.x === 100 && m.b.y === 50));
  // Through a tool this tile leaves out, which parks where the next one starts.
  const [skip] = tiles([...HEAD, 'G0 X0 Y50', 'G1 Z-3 F200', 'G1 X2000 F900', 'G0 Z5', 'T2 M6', 'M3 S9000', 'G0 X1900 Y10', 'G1 Z-1 F200', 'G0 Z5', 'G0 X0 Y0',
    'T3 M6', 'M3 S9000', 'G0 X0 Y0', 'G1 Z-3 F200', 'G1 X300', 'G0 Z5', 'M5', 'M30']);
  assert.deepStrictEqual(skip.bad, []);
  assert.ok(skip.moves.some(m => m.tool === 3 && m.a.x === 0 && m.a.y === 0 && m.a.z === -3 && m.b.x === 300));
});

test('a cut that leaves the tile for good lifts before the spindle stops or the tool changes', () => {
  const all = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-6 F300', 'G1 X2000 F1500', 'G0 Z5', 'M5', 'T2 M6', 'M3 S9000', 'G0 X2000 Y20', 'G1 Z-6 F300', 'G1 X0 F1500', 'G0 Z5', 'M5', 'M30']);
  all.forEach(r => assert.deepStrictEqual(r.bad, []));
});

test('a rapid back through a slot at depth does not leave the bit down in the tiles it crosses', () => {
  const back = [...HEAD, 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X2000 F1500', 'G0 X0 M0', 'G0 Z5', 'M5', 'M30'];
  ['probe', 'bit', 'pins'].forEach(mode => tiles(back, { mode, pinDepth: 10 }).slice(1).forEach(r => {
    const at = r.moves[r.moves.length - 1].b;
    assert.ok(at.z >= 5, mode + ' tile ' + (r.t.k + 1) + ' ends at Z' + at.z);
    assert.deepStrictEqual(r.bad.filter(b => !/rapid across/.test(b)), []);
  }));
});

test('a tile with no cuts drills its holes before the spindle stops', () => {
  const all = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X100', 'G0 Z5', 'G0 X1900', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5', 'M5', 'M30']);
  all.forEach(r => assert.deepStrictEqual(r.bad, []));
  assert.ok(all[1].moves.some(m => m.b.z === -6 && m.on && m.tool === 1));
  assert.strictEqual(all[1].t.bit, 1);
});

test('a tool named on a line of its own is the one changed to, and one picked early is not in yet', () => {
  const [one] = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X100', 'G0 Z5', 'T2', 'M6', 'G0 X1900 Y0', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5',
    'T3', 'M6', 'G0 X50 Y0', 'G1 Z-2 F300', 'G1 X80', 'G0 Z5', 'M5', 'M30']);
  assert.ok(one.moves.filter(m => m.b.z === -2).every(m => m.tool === 3));
  assert.strictEqual(one.t.bit, 3);
  const early = TL.readProgram(['G21 G90', 'T1 M6', 'T2', 'M3 S9000', 'G0 Z5', 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5', 'M6', 'G0 X0 Y5', 'G1 Z-1 F300', 'G1 X9', 'G0 Z5', 'M30'].join('\n'));
  assert.deepStrictEqual(early.tools, [1, 2]);
  assert.deepStrictEqual(TL.plan(early, OPTS).tiles.map(t => t.bit), [2, 1, 1]);
});

test('the holes come after a ramp out of the material, and are drilled by the bit the plan names', () => {
  const ramp = [...HEAD, 'G0 X400 Y0', 'G1 Z-6 F300', 'G1 X100 Z1 F900', 'G0 Z5', 'G0 X1900', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5', 'M5', 'M30'];
  const [one] = tiles(ramp);
  const cut = one.moves.findIndex(m => m.a.x === 400 && m.a.z === -6 && m.b.x === 100 && m.b.z === 1), hole = one.moves.findIndex(m => Math.abs(m.b.y) > 10 && Math.abs(m.b.y) < 50);
  assert.ok(cut >= 0 && cut < hole, 'the ramp is cut, before the holes');
  // T2 ramps down from above and only reaches the material in the next tile.
  const cross = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000 F900', 'G0 Z5', 'T2 M6', 'M3 S9000', 'G0 X650 Y0', 'G1 X760 Z-3 F300', 'G0 Z5', 'M5', 'M30']);
  assert.deepStrictEqual(cross.map(r => r.t.bit), [1, 2, 1]);
});

test('every bit is known by its own size: the holes come out the size asked for, with nothing left standing', () => {
  const lines = [...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000 F900', 'G0 Z5', 'T2 M6', 'M3 S9000', 'G0 X900 Y0', 'G1 Z-1 F300', 'G1 X950', 'G0 Z5', 'M5', 'M30'];
  const dias = { 1: 3.175, 2: 8 }, all = tiles(lines, { dias });
  assert.deepStrictEqual(all.map(r => r.t.bit), [1, 2, 1]);
  all.slice(0, 2).forEach(r => r.t.holes.forEach(h => {
    const c = TL.apply(TL.slide(r.pl, r.t.k), h), rb = dias[r.t.bit] / 2;
    const radii = [...new Set(r.moves.filter(m => m.b.z === -6 && Math.hypot(m.b.x - c.x, m.b.y - c.y) < 6).map(m => +Math.hypot(m.b.x - c.x, m.b.y - c.y).toFixed(3)))].sort((a, b) => a - b);
    assert.ok(Math.abs(radii[radii.length - 1] + rb - 5) < 2e-3, 'tile ' + (r.t.k + 1) + ' hole radius ' + (radii[radii.length - 1] + rb));
    assert.ok(radii.filter(q => q > 0)[0] <= rb, 'the first ring clears the middle');
    radii.filter(q => q > 0).forEach((q, i, a) => { if (i) assert.ok(q - a[i - 1] < 2 * rb, 'no ridge between rings'); });
  }));
  // Bit in the hole: each tile's holes are its own bit's size.
  assert.deepStrictEqual(tiles(lines, { dias, mode: 'bit' }).map(r => r.t.hole), [3.175, 8, 3.175]);
  // Only the bits that drill are checked: a thin or wide one that ends the last tile doesn't matter.
  const last = lines.map(l => l.replace('X900', 'X1900').replace('X950', 'X1950'));
  [1, 25].forEach(d => assert.ok(!TL.plan(TL.readProgram(last.join('\n')), Object.assign({}, OPTS, { mode: 'bit', dias: { 1: 6.35, 2: d } })).error));
  assert.ok(TL.plan(TL.readProgram(lines.join('\n')), Object.assign({}, OPTS, { dias: { 1: 6.35, 2: 12.7 } })).error);
});

test('a pin hole the size of the bit is pecked', () => {
  const [one] = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5', 'M5', 'M30'], { mode: 'pins', hole: 6.35, pinDepth: 10 });
  const down = one.moves.filter(m => m.g === 1 && m.b.z < m.a.z && m.b.z < -2);
  assert.strictEqual(Math.min(...down.map(m => m.b.z)), -28);
  assert.ok(down.filter(m => m.b.z === -28).every(m => m.a.z - m.b.z <= 6.35 + 0.5 + 1e-6));
});

test('arcs are measured where they really reach, in inches too', () => {
  const inch = TL.readProgram('G20 G90\nG0 Z0.5\nG0 X0 Y0\nG1 Z-0.1 F20\nG1 X60 F80\nG1 Y12\nG3 X0 Y12 I-30 J-20\nG1 Y0\nG0 Z0.5\nM30');
  assert.ok(Math.abs(inch.y1 - (12 - 20 + Math.hypot(30, 20))) < 1e-9, 'top ' + inch.y1);
  // A tiling started with v0.1.0 keeps the bounds its first tile was made with.
  assert.ok(inch.v1.y1 < inch.y1 - 1);
  const mm = TL.readProgram(long);
  assert.deepStrictEqual([mm.v1.x0, mm.v1.x1, mm.v1.y0, mm.v1.y1], [mm.x0, mm.x1, mm.y0, mm.y1]);
});

test('what a tile adds is safe for any controller, and a program without F still gets one', () => {
  const prog = TL.readProgram('G21 G90\nG0 Z5\nG0 X0 Y0\nG1 Z-1\nG1 X2000 F900\nG0 Z5\nM30'), pl = TL.plan(prog, OPTS);
  const code = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 'Küche - what now?! ~50% (final) ' + 'x'.repeat(80) + '.nc');
  code.split('\n').forEach(l => assert.ok(l.length <= 79 && /^[\x20-\x7e]*$/.test(l) && !/[!?~]/.test(l), l));
  assert.match(code, /^\(Tiling: tile 1 of 3, .*\)$/m);
  assert.match(code, /^G1 Z-1 F\d/m);
});

test('a tile with no cuts drills with the last bit that cuts, not with what is put in at the end', () => {
  ['probe', 'bit', 'pins'].forEach(mode => {
    const all = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X100 F1500', 'G0 Z5', 'G0 X1900', 'G1 Z-3', 'G1 X2000', 'G0 Z5', 'M5', 'T0 M6', 'M30'], { mode, pinDepth: 10 });
    all.forEach(r => assert.deepStrictEqual(r.bad, []));
    assert.deepStrictEqual(all.map(r => r.t.bit), [1, 1, 1]);
    const depth = all[1].pl.depth;
    assert.ok(all[1].moves.some(m => m.b.z === depth && m.on && m.tool === 1), mode);
    const two = tiles([...HEAD, 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X100 F1500', 'G0 Z5', 'M5', 'T2 M6', 'M3 S9000', 'G0 X1900 Y0', 'G1 Z-3', 'G1 X2000', 'G0 Z5', 'M5', 'T3 M6', 'M30'], { mode, pinDepth: 10 });
    two.forEach(r => assert.deepStrictEqual(r.bad, []));
    assert.deepStrictEqual(two.map(r => r.t.bit), [1, 2, 2]);
    assert.ok(two[1].moves.filter(m => m.b.z === depth).every(m => m.tool === 2), mode);
  });
});

/** The lines of tile k. */
const code = (lines, k, o) => { const prog = TL.readProgram(lines.join('\n')); assert.ok(!prog.error, prog.error); const pl = TL.plan(prog, Object.assign({}, OPTS, o)); return TL.tileProgram(prog, pl, k, TL.slide(pl, k), 't').split('\n'); };

test('what a left out part had set is said again', () => {
  const cut = (a, b) => [`G0 X${a} Y0`, 'G1 Z-1 F300', `G1 X${b} F900`, 'G0 Z5'];
  // T1 only cuts in tile 1; units, workspace, speed, coolant and G90 come from its part or from T2's.
  const out = code(['T1 M6', 'G21 G90 G55 G17', 'S9000 M3', 'G0 Z5', ...cut(0, 10), 'S12000 M7', 'M8', 'T2 M6', ...cut(0, 2000), 'G91 G28 Z0', 'T3 M6', 'G90', ...cut(0, 20), 'T4 M6', ...cut(1500, 1600), 'M5 M9', 'M30'], 1);
  assert.ok(out.indexOf('G21 G55 G90 G17') === 1 && out[2] === 'T2 M6' && out[3] === 'S12000 M3 M7 M8', out.join('\n'));
  const last = code(['T1 M6', 'G21 G90 G55 G17', 'S9000 M3', 'G0 Z5', ...cut(0, 10), 'T2 M6', ...cut(0, 2000), 'G91 G28 Z0', 'T3 M6', 'G90', ...cut(0, 20), 'T4 M6', ...cut(1500, 1600), 'M5', 'M30'], 2);
  assert.strictEqual(last[last.indexOf('T4 M6') - 1], 'G90');
  // Nothing is added when nothing was left out, or when the part sets it itself.
  const plain = code([...HEAD, ...cut(0, 2000), 'M5', 'T2 M6', 'M3 S5000', ...cut(0, 2000), 'M5', 'M30'], 0);
  assert.strictEqual(plain.filter(l => /^G90$|^S\d+$|^M3$/.test(l)).length, 0);
  const own = code([...HEAD, ...cut(0, 2000), 'M5', 'T2 M6', 'M3 S5000', ...cut(0, 9), 'M5', 'T3 M6', 'S7000 M3', ...cut(0, 2000), 'M5', 'M30'], 1);
  assert.strictEqual(own[own.indexOf('T3 M6') + 1], 'S7000 M3');
  // Its spindle start is its own, also when the one left out never stopped.
  const on = code([...HEAD, ...cut(0, 2000), 'M5', 'T2 M6', 'M3 S5000', ...cut(0, 9), 'T3 M6', 'S7000 M3', ...cut(0, 2000), 'M5', 'M30'], 1);
  assert.strictEqual(on[on.indexOf('T3 M6') + 1], 'S7000 M3');
  // A change on the line that stops the spindle is not made either.
  const stop = code([...HEAD, ...cut(0, 2000), 'M5 T2 M6', 'M3 S5000', ...cut(0, 9), 'M5', 'M30'], 1);
  assert.ok(stop.includes('M5') && !stop.some(l => /T2|M6/.test(l) && !/T1/.test(l)), stop.join('\n'));
});

test('holes and re-entries go at the feeds of their own bit', () => {
  const air = code([HEAD[0], HEAD[1], HEAD[2], 'G1 Z15 F2500', 'G0 X0 Y0', 'G1 Z5', 'G1 Z1 F300', 'G1 Z-3', 'G1 X2000 F2500', 'G0 Z15', 'M5', 'M30'], 1, { mode: 'bit' });
  assert.ok(air.filter(l => /^G1 Z-/.test(l)).length >= 3 && air.filter(l => /^G1 Z-/.test(l)).every(l => / F300$/.test(l)), air.join('\n'));
  const two = code([...HEAD, 'G0 X0 Y0', 'G1 Z-3 F1200', 'G1 X2000 F5000', 'G0 Z5', 'M5', 'T2 M6', 'M3 S9000', 'G0 X0 Y0', 'G1 Z-4 F150', 'G1 X2000 F600', 'G0 Z5', 'M5', 'M30'], 0, { dias: { 1: 6.35, 2: 3.175 } });
  const holes = two.slice(two.indexOf('(Alignment holes)'), two.lastIndexOf('M5')).map(l => (l.match(/ F(\d+)$/) || [])[1]).filter(Boolean);
  assert.deepStrictEqual([...new Set(holes)].sort(), ['150', '600']);
  // A bit that only ramps goes straight down slowly.
  const ramp = code([...HEAD, 'G0 X0 Y0', 'G1 X100 Z-3 F4000', 'G1 X2000', 'G0 Z5', 'M5', 'M30'], 1);
  assert.ok(ramp.includes('G1 Z-3 F250'), ramp.join('\n'));
});

test('codes that give the axis words another meaning are refused, the usual ones are not', () => {
  const job = l => TL.readProgram(['G21 G90', 'G0 Z5', 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X2000', 'G0 Z5', l, 'M30'].join('\n')).error || '';
  ['G84 X100 Y20 Z-10 R2', 'G43.1 Z-12.5', 'G5 X10 Y10 I1 J1 P1 Q1', 'G93', 'G90.1', 'G76 X1 Z-2'].forEach(l => assert.match(job(l), /uses .*G\d|\(G9/, l));
  ['G43 H1 Z5', 'G0 G49 Z5', 'G53 G0 Z0', 'G28 Z0', 'G0 G40 X5', 'G64 P0.01', 'G4 P1', 'G94 G1 Z5 F100', 'G17 G54 G0 X5', 'G0 G91.1 X5'].forEach(l => assert.strictEqual(job(l), '', l));
});

test('a stop or the end on the line of a move comes after it', () => {
  const end = code([...HEAD, 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X1990 F900', 'G0 Z5 M0', 'G1 Z-3', 'G1 X2000', 'M9 G0 Z5 M30'], 2);
  assert.deepStrictEqual(end.slice(-3), ['M9', 'G0 Z5', 'M30']);
  assert.strictEqual(end[end.indexOf('M0') - 1], 'G0 Z5');
});

test('an arc given by its radius is written from its centre', () => {
  const lines = ['G21 G90', 'G0 Z5', 'G0 X0 Y20', 'G1 Z-3 F300', 'G1 X1000 F900', 'G2 X1000 Y40 R10', 'G1 X2000', 'G0 Z5', 'M30'], prog = TL.readProgram(lines.join('\n')), pl = TL.plan(prog, OPTS);
  for (let q = 1; q < 200; q++) {
    const th = q * 2e-4, T = { c: Math.cos(th), s: Math.sin(th), tx: -500, ty: 3 };
    const out = TL.tileProgram(prog, pl, 1, T, 't').split('\n'), n = out.findIndex(l => /^G2 /.test(l)), at = w => l => parseFloat((l.match(new RegExp(w + '(-?[\\d.]+)')) || [])[1]);
    assert.ok(!/R/.test(out[n]), out[n]);
    const [x0, y0, x, y, i, j] = [at('X')(out[n - 1]), at('Y')(out[n - 1]), ...['X', 'Y', 'I', 'J'].map(w => at(w)(out[n]))];
    assert.ok(Math.abs(Math.hypot(i, j) - Math.hypot(x - x0 - i, y - y0 - j)) < 0.002, out[n]);
  }
});

test('moves above the material after the last cut do not start from a locator hole', () => {
  const prog = TL.readProgram([...HEAD, 'G0 X0 Y0', 'G1 Z-3 F300', 'G1 X300 F900', 'G1 Z1 F300', 'G3 X300 Y20 I0 J10', 'G1 X200', 'G0 Z5', 'G0 X1900', 'G1 Z-3', 'G1 X2000', 'G0 Z5', 'M5', 'M30'].join('\n')), pl = TL.plan(prog, OPTS);
  const text = TL.tileProgram(prog, pl, 0, TL.slide(pl, 0), 't'), r = run(text);
  assert.deepStrictEqual(r.bad, []);
  const arc = r.moves.find(m => /^G3 /.test(m.line));
  assert.deepStrictEqual([arc.a.x, arc.a.y, arc.a.z], [300, 0, 1]);
  assert.ok(!r.moves.some(m => m.g === 1 && m.b.x === 300 && m.b.y === 0 && m.b.z < 0 && m.a.z > 0), 'not cut again');
});

test('a standing arc that dips between its ends is a cut, as deep as it goes, in inches too', () => {
  const p = TL.readProgram([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000 F900', 'G0 Z5', 'T2 M6', 'M3 S9000', 'G0 X100 Y0', 'G0 Z0.5', 'G18 G2 X120 Z0.5 I10 K0 F900', 'G17', 'G0 Z5', 'M5', 'M30'].join('\n'));
  assert.ok(Math.abs(p.minZ + 9.5) < 0.01, String(p.minZ));
  assert.deepStrictEqual(p.tools, [1, 2]);
  assert.strictEqual(TL.plan(p, OPTS).tiles[0].bit, 2);
  // v0.1.0 took no notice of it, and a tiling started with it keeps those bounds.
  const far = TL.readProgram(['G21 G90', 'G0 Z5', 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000 F900', 'G0 Z0.5', 'G0 X2100', 'G18 G2 X2120 Z0.5 I10 K0', 'G0 Z5', 'M30'].join('\n'));
  assert.deepStrictEqual([far.x1, far.v1.x1], [2120, 2000]);
  const arcs = (u, k) => TL.readProgram([u + ' G90', `G0 Z${5 / k}`, 'G0 X0 Y0', `G1 Z${-1 / k} F9`, `G1 X${2000 / k}`, `G18 G2 X${2050 / k} Z${-1 / k} I${25 / k} K0`, `G0 Z${5 / k}`, 'M30'].join('\n')).steps.find(s => s.t === 'arc3').pts.length;
  assert.ok(Math.abs(arcs('G20', 25.4) - arcs('G21', 1)) <= 1);
});

test('an inch arc that only grazes a tile is known to the plan', () => {
  for (let q = 0; q < 200; q++) {
    const x = 24.2 + q * 0.005, prog = TL.readProgram(['G20 G90', 'T1 M6', 'M3 S9000', 'G0 Z0.2', 'G0 X0 Y0', 'G1 Z-0.1 F9', 'G1 X78', 'G0 Z0.2', 'M5', 'T2 M6', 'M3 S9000', `G0 X${x} Y3`, 'G1 Z-0.1', `G2 X${x} Y3 I0 J1`, 'G0 Z0.2', 'M5', 'M30'].join('\n'));
    const pl = TL.plan(prog, Object.assign({}, OPTS, { longest: 700 }));
    pl.tiles.slice(0, -1).forEach((t, k) => {
      const out = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 't'), before = out.slice(0, out.indexOf('(Alignment holes)'));
      assert.strictEqual(+before.match(/T(\d) M6(?![\s\S]*T\d M6)/)[1], t.bit);
      assert.ok(!/T2 M6/.test(out) || t.bit === 2, 'x ' + x + ' tile ' + (k + 1));
    });
  }
});

test('a hole size that misses the bit by a rounding is the size of the bit', () => {
  const prog = TL.readProgram(long);
  [3.17, 3.175, 3.18].forEach(hole => assert.strictEqual(TL.plan(prog, Object.assign({}, OPTS, { hole, lastDia: 3.175 })).tiles[0].hole, 3.175));
  assert.match(TL.plan(prog, Object.assign({}, OPTS, { hole: 5, lastDia: 6.35 }), v => v / 25.4 + ' in').error, /0\.25 in/);
});

test('a tile is known as one of its own tiling only', () => {
  const text = code([...HEAD, 'G0 X0 Y0', 'G1 Z-1 F300', 'G1 X2000', 'G0 Z5', 'M30'], 1).join('\n');
  assert.strictEqual(TL.tileOf(text, 3, 't'), 2);
  assert.strictEqual(TL.tileOf(text, 5, 't'), 0);
  assert.strictEqual(TL.tileOf(text, 3, 'other.nc'), 0);
  assert.strictEqual(TL.tileOf('(Tiling: tile 2 of 3, K\u00fcche (a).nc)\nG21', 3, 'K\u00fcche (a).nc'), 2);
  assert.strictEqual(TL.tileOf('G21', 3, 't'), null);
});

test('random programs: every tile is safe, its holes are drilled by the named bit, and nothing is left uncut', () => {
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  for (let i = 0; i < 1500; i++) {
    const lines = ['G21 G90'], cuts = [];
    for (let j = 0, n = 1 + rnd(4); j < n; j++) {
      const t = 1 + rnd(3);
      lines.push(rnd(2) ? `T${t} M6` : `T${t}\nM6`, 'M3 S9000', 'G0 Z5');
      for (let c = 0, m = 1 + rnd(3); c < m; c++) {
        let x = rnd(41) * 50, y = rnd(7) * 50; const z = -1 - rnd(6);
        if (rnd(5) === 0) { lines.push(`G81 X${x} Y${y} Z${z} R2 F200`, 'G80'); continue; }
        lines.push(`G0 X${x} Y${y}`, `G1 Z${z} F300`);
        for (let q = 0, k = 1 + rnd(3); q < k; q++) {
          const nx = rnd(41) * 50, ny = rnd(7) * 50;
          lines.push(`G1 X${nx} Y${ny} F1500`); cuts.push([{ x, y }, { x: nx, y: ny }, t]); x = nx; y = ny;
        }
        lines.push('G0 Z5');
      }
      lines.push('M5');
    }
    lines.push('G0 X0 Y0', 'M30');
    const text = lines.join('\n'), axis = rnd(4) ? 'x' : 'y', prog = TL.readProgram(text);
    if (prog.error) continue;
    const pl = TL.plan(prog, Object.assign({}, OPTS, { axis, longest: axis === 'x' ? 900 : 200, dias: { 1: 3.175, 2: 6.35, 3: 8 }, mode: ['pins', 'probe', 'bit'][rnd(3)], pinDepth: 10 }));
    assert.ok(!pl.error, pl.error);
    const done = [];
    pl.tiles.forEach((t, k) => {
      const code = TL.tileProgram(prog, pl, k, TL.slide(pl, k), 'r.nc'), r = run(code), where = 'program ' + i + ' tile ' + (k + 1) + '\n' + text;
      assert.deepStrictEqual(r.bad, [], where);
      const back = q => pl.axis === 'x' ? { x: q.x + t.shift, y: q.y } : { x: q.x, y: q.y + t.shift };
      r.moves.forEach(m => { if (m.g && Math.min(m.a.z, m.b.z) < 0) done.push([back(m.a), back(m.b), m.tool]); });
      t.holes.forEach(h => {
        const hit = r.moves.filter(m => { const q = back(m.b); return Math.abs(m.b.z - pl.depth) < 1e-6 && Math.hypot(q.x - h.x, q.y - h.y) <= t.hole / 2; });
        assert.ok(hit.length && hit.every(m => m.tool === t.bit && m.on), 'hole by T' + t.bit + ' ' + where);
      });
    });
    cuts.forEach(([a, b, tool]) => dense([[a, b]], 40).forEach(p => assert.ok(done.some(d => d[2] === tool && dist(p, d[0], d[1]) < 0.02), 'uncut ' + JSON.stringify(p) + ' T' + tool + ' program ' + i + '\n' + text)));
  }
});

test('the board lies around the cut: near its front left corner, or with X0 Y0 where told', () => {
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, a + ' for ' + b));
  [[21, 1], [20, 25.4]].forEach(([g, k]) => {
    // A cut from 240 to 360 and 10 to 2010, with a 6 mm bit: 126 by 2006.
    const prog = TL.readProgram(`G${g} G90\nG0 Z${5 / k}\nG0 X${240 / k} Y${10 / k}\nG1 Z${-6 / k} F9\nG1 X${360 / k} Y${2010 / k}\nG0 Z${5 / k}\nM30`);
    const at = o => TL.board(prog, Object.assign({ dia: 6, space: 30 }, o));
    near(at({ x: 600, y: 2100 }).x, [207 / k, 807 / k]); near(at({ x: 600, y: 2100 }).y, [-23 / k, 2077 / k]);
    // Less than that on both sides: the same on both; and a board shorter than the cut too.
    near(at({ x: 146, y: 2006 }).x, [227 / k, 373 / k]); near(at({ x: 146, y: 2006 }).y, [7 / k, 2013 / k]); near(at({ y: 1906 }).y, [57 / k, 1963 / k]);
    near(at({ x: 600, zero: { x: -217, y: null } }).x, [217 / k, 817 / k]);
    near(at({ y: 2100, zero: { x: 20, y: 0 } }).y, [0, 2100 / k]);
    near(at({ x: 600, zero: { x: 50 } }).x, [-50 / k, 550 / k]);
    assert.strictEqual(at({ x: 600, y: null }).y, null);
    assert.deepStrictEqual(at({ x: null, y: null, zero: { x: 5, y: 5 } }), { x: null, y: null });
  });
});

test('where the holes land on the board is measured from the holes the tiles drill', () => {
  ['x', 'y'].forEach(axis => ['pins', 'probe', 'bit'].forEach(mode => [1, 25.4].forEach(k => {
    // Cuts from 100 to 200 across and 0 to 2000 along: the holes are 25 + 3.175 out from them.
    const p = (a, b) => axis === 'x' ? `X${a / k} Y${b / k}` : `X${b / k} Y${a / k}`, size = (a, b) => axis === 'x' ? { x: a, y: b } : { x: b, y: a };
    const prog = TL.readProgram(`G${k === 1 ? 21 : 20} G90\nG0 Z${5 / k}\nG0 ${p(0, 100)}\nG1 Z${-6 / k} F9\nG1 ${p(2000, 100)}\nG1 ${p(2000, 200)}\nG0 Z${5 / k}\nM30`);
    const pl = TL.plan(prog, Object.assign({}, OPTS, { axis, mode, margin: 50, pinDepth: 10 })), r = pl.tiles[0].hole * k / 2;
    const on = (b, from, end) => TL.holesOn(prog, pl, TL.board(prog, Object.assign({ dia: 6.35, space: 50, zero: size(end === undefined ? null : end + 3.175, typeof from === 'number' ? from + 3.175 - 100 : null) }, b))), near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, m + ': ' + a + ' for ' + b);
    // Not told: the margin beside the cut, so 25 to the hole's centre.
    near(on(size(2106.35, 500)).inset, 25, 'inset'); near(on(size(2106.35, 500)).across, 25 - r, 'across');
    // In the middle of a 500 wide board: 196.825 beside the cut on both sides.
    near(on(size(2006.35, 500), 196.825).inset, 171.825, 'well in'); near(on(size(2006.35, 500), 196.825).across, 171.825 - r, 'well in, across');
    // Near one side only: the nearer one counts, whichever it is.
    near(on(size(2006.35, 500), 40).inset, 15, 'near side'); near(on(size(2006.35, 500), 40).across, 15 - r, 'near side, across');
    near(on(size(2006.35, 500), 360).inset, 500 - 360 - 106.35 - 25, 'far side'); near(on(size(2006.35, 500), 360).across, 500 - 360 - 106.35 - 25 - r, 'far side, across');
    assert.ok(on(size(2006.35, 500), 20).across < 0, 'misses the board'); assert.ok(on(size(2006.35, 500), 380).across < 0, 'misses it at the far edge');
    assert.ok(on(size(2006.35, 140)).across < 0, 'a board too narrow');
    if (mode === 'pins') { near(on(size(2006.35, 500)).along, 12.5 + 3.175 - r, 'the pin holes at the end'); near(on(size(2106.35, 500), null, 20).along, 20 + 12.5 + 3.175 - r, 'told the space at the end'); }
    assert.ok(on(size(600, 500)).along < 0 && on(size(600, 500)).across > 0, 'a board too short');
    assert.deepStrictEqual(on({}), { across: Infinity, along: Infinity, inset: 0 });
    assert.strictEqual(on(size(2000, null)).across, Infinity);
  })));
});

test('what the machine reaches follows the home corner and the work offset', () => {
  const at = (home, x, y) => TL.reach({ x: 800, y: 1200, home, wco: { x, y } });
  assert.deepStrictEqual(at('front-left', 300, 400), { x: [-300, 500], y: [-400, 800] });
  assert.deepStrictEqual(at('back-left', 300, -400), { x: [-300, 500], y: [-800, 400] });
  assert.deepStrictEqual(at(undefined, 300, -400), at('back-left', 300, -400));
  assert.deepStrictEqual(at('back-right', -300, -400), { x: [-500, 300], y: [-800, 400] });
  assert.deepStrictEqual(at('front-right', -300, 400), { x: [-500, 300], y: [-400, 800] });
});

test('how far tile 1 runs past the travel counts its cuts and its holes', () => {
  ['x', 'y'].forEach(axis => [1, 25.4].forEach(k => {
    const p = (a, b) => axis === 'x' ? `X${a / k} Y${b / k}` : `X${b / k} Y${a / k}`;
    const prog = TL.readProgram(`G${k === 1 ? 21 : 20} G90\nG0 Z${5 / k}\nG0 ${p(0, 100)}\nG1 Z${-6 / k} F9\nG1 ${p(2000, 100)}\nG1 ${p(2000, 200)}\nG0 Z${5 / k}\nM30`);
    const pl = TL.plan(prog, Object.assign({}, OPTS, { axis, mode: 'probe', margin: 50 })), end = pl.tiles[0].end * k;
    // The holes are 25 + 3.175 out from the cuts at 100 and 200, and the bit goes 1.825 round in them.
    const past = (a, b) => TL.past(TL.area(prog, pl), axis === 'x' ? { x: a, y: b } : { x: b, y: a }), near = (o, l, r, f, b) => { const w = axis === 'x' ? [l, r, f, b] : [f, b, l, r]; ['left', 'right', 'front', 'back'].forEach((n, i) => assert.ok(Math.abs(o[n] - w[i]) < 1e-6, axis + ' ' + n + ': ' + o[n] + ' for ' + w[i])); };
    near(past([0, end], [70, 230]), 0, 0, 0, 0);
    // Slid back, every other tile's cuts are in that same stretch.
    pl.tiles.forEach(t => assert.ok(Math.abs((t.start - t.shift) - pl.tiles[0].start) < 1e-9 && Math.abs((t.end - t.shift) - pl.tiles[0].end) < 1e-9));
    near(past([30, end - 7], [80, 220]), 30, 7, 10, 10);
    near(past([-500, 5000], [100, 200]), 0, 0, 30, 30);
    // The last tile: to where the job ends, no holes of its own.
    const last = TL.area(prog, pl, pl.n - 1), t = pl.tiles[pl.n - 1], o = axis === 'x' ? 'y' : 'x';
    assert.ok(Math.abs(last[axis][0] - (t.start - t.shift) * k) < 1e-6 && Math.abs(last[axis][1] - (2000 - t.shift * k)) < 1e-6 && last[axis][1] <= end + 1e-6, String(last[axis]));
    assert.ok(Math.abs(last[o][0] - 100) < 1e-6 && Math.abs(last[o][1] - 200) < 1e-6, String(last[o]));
  }));
});

test('with X0 Y0 at a corner of the job no hole is past it, and all are clear of the cuts', () => {
  let seed = 7, moved = 0, none = 0;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
  for (let i = 0; i < 160; i++) {
    const axis = i % 2 ? 'y' : 'x', u = i % 3 ? 1 : 25.4, W = rnd(150, 500), sx = i & 4 ? -1 : 1, sy = i & 8 ? -1 : 1, mode = ['pins', 'probe', 'bit'][i % 3];
    // Along and across, from the corner; then each on its side of X0 and Y0.
    const p = (l, c) => { const q = axis === 'x' ? [l * sx, c * sy] : [c * sx, l * sy]; return `X${(q[0] / u).toFixed(4)} Y${(q[1] / u).toFixed(4)}`; };
    const over = i % 5 ? 3.175 : -3.175; let g = `G${u === 1 ? 21 : 20} G90\nG0 Z${5 / u}\nG0 ${p(over, over)}\nG1 Z${-6 / u} F9\nG1 ${p(2000, over)}\nG1 ${p(2000, W)}\nG1 ${p(over, W)}\nG1 ${p(over, over)}\nG0 Z${5 / u}\n`;
    for (let k = 0; k < 14; k++) {
      const l = rnd(30, 1900), c = rnd(20, W - 45), r = rnd(5, 20);
      g += k % 3 === 0 ? `G0 ${p(l, c)}\nG1 Z${-3 / u}\nG1 ${p(rnd(30, 1900), rnd(20, W - 20))}\nG0 Z${5 / u}\n` : k % 3 === 1 ? `G0 ${p(l, c)}\nG1 Z${-3 / u}\nG2 ${p(l, c + 2 * r)} R${(r * 1.01 / u).toFixed(4)}\nG0 Z${5 / u}\n` : `G0 ${p(l, c)}\nG81 ${p(l, c)} Z${-5 / u} R${2 / u} F9\nG80\n`;
    }
    const prog = TL.readProgram(g + 'M30'); assert.ok(!prog.error, prog.error);
    // By the board's edge, on a board just as wide as the job or not; and as tilings started before that have it.
    const wide = i % 7 < 2 ? W + 8 : i % 7 < 4 ? W + 90 : null, new_ = { margin: undefined, edge: i % 4 ? 15 : 30, edge2: i % 5 ? undefined : 45, board: axis === 'x' ? { x: null, y: wide } : { x: wide, y: null } };
    const o = Object.assign({}, OPTS, { axis, mode, inside: true, margin: i % 4 ? 30 : 60 }, i % 7 < 5 ? new_ : {}), pl = TL.plan(prog, o), old = TL.plan(prog, Object.assign({}, o, { inside: false, edge: undefined, margin: 60 }));
    if (pl.error) { assert.match(pl.error, /no room|longer overlap/); none++; continue; }
    const hole = (mode === 'bit' ? OPTS.toolDia : o.hole) / 2, cuts = [];
    prog.steps.filter(st => st.cut !== undefined).forEach(st => { if (st.t === 'cycle') cuts.push([st.at, st.at]); });
    prog.strokes.forEach(s => s.forEach((q, j) => { if (j) cuts.push([s[j - 1], q]); }));
    const far = (h, [a, b]) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((h.x - a.x) * dx + (h.y - a.y) * dy) / l)) : 0; return Math.hypot(h.x - a.x - dx * t, h.y - a.y - dy * t) * u; };
    pl.tiles.forEach(t => t.holes.concat(t.from_holes).forEach(h => {
      const x = h.x * u * sx, y = h.y * u * sy;
      assert.ok(x - hole >= -1e-6 && y - hole >= -1e-6, i + ': a hole at ' + x + ', ' + y);
      if (o.edge && wide) assert.ok((axis === 'x' ? y : x) + hole <= wide + 1e-6, i + ': a hole at ' + x + ', ' + y + ' on a board ' + wide + ' wide');
      // The strokes are drawn 2 mm coarse at most; the hole is reckoned from the true arc.
      cuts.forEach(c => assert.ok(far(h, c) >= hole + 3.175 + 3 - 0.35, i + ': ' + far(h, c) + ' from a cut'));
    }));
    if (pl.moved) moved++;
    // The holes a board is slid onto are in line with the ones drilled, and the tiles are as they were.
    assert.deepStrictEqual(pl.tiles.map(t => [t.start, t.end, t.shift]), old.tiles.map(t => [t.start, t.end, t.shift]));
    assert.strictEqual(new Set(pl.tiles.flatMap(t => t.holes.concat(t.from_holes)).map(h => h[pl.other])).size, 2);
  }
  assert.ok(moved > 80 && none < 60, moved + ' moved, ' + none + ' without room');
});

test('the holes stay beside the job when X0 Y0 is in its middle, and in a tiling started before', () => {
  const job = (x, y, W) => TL.readProgram(`G21 G90\nG0 Z5\nG0 X${x} Y${y}\nG1 Z-6 F300\nG1 X${x + 2000}\nG1 Y${y + W}\nG1 X${x}\nG1 Y${y}\nG0 Z5\nM30`);
  const o = Object.assign({}, OPTS, { inside: true }), at = (p, q) => { const pl = TL.plan(p, q); return [pl.front, pl.back, pl.low, pl.high].map(v => +v.toFixed(6)).concat(pl.moved); };
  assert.deepStrictEqual(at(job(-1000, -150, 300), o), [-168.175, 168.175, -183.175, 183.175, false]);
  assert.deepStrictEqual(at(job(0, 0, 300), OPTS), [-18.175, 318.175, -33.175, 333.175, false]);
  assert.deepStrictEqual(at(job(0, 0, 300), o), [15, 318.175, 0, 333.175, true]);
  assert.deepStrictEqual(at(job(0, -300, 300), o), [-318.175, -15, -333.175, 0, true]);
  // Far enough in from Y0 already.
  assert.deepStrictEqual(at(job(0, 40, 300), o), [21.825, 358.175, 0, 373.175, false]);
  // Each cut is kept clear of by the size of its own bit: 25 mm only where T2 cuts.
  const two = y => TL.readProgram(`G21 G90\nT2 M6\nG0 Z5\nG0 X50 Y${y}\nG1 Z-1 F300\nG1 X1950\nG0 Z5\nT1 M6\nG0 X0 Y0\nG1 Z-6\nG1 X2000\nG1 Y300\nG1 X0\nG1 Y0\nG0 Z5\nM30`);
  const wide = Object.assign({}, o, { mode: 'pins', toolDia: 25, dias: { 1: 6.35, 2: 25 } });
  assert.deepStrictEqual([at(two(150), wide)[0], at(two(30), wide)[0]], [15, 50.5]);
  // Cut all over: refused, not drilled into a cut.
  let g = 'G21 G90\nG0 Z5\nG0 X0 Y0\nG1 Z-1 F300\n'; for (let y = 0; y <= 300; y += 5) g += `G1 Y${y}\nG1 X${(y / 5) % 2 ? 0 : 2000}\n`;
  assert.match(TL.plan(TL.readProgram(g + 'G0 Z5\nM30'), o).error, /no room .* Y0 in the middle/);
  assert.match(TL.plan(job(0, 0, 300), Object.assign({}, o, { mode: 'pins', overlap: 8 })).error, /no room for the pin holes at the start of tile 1\. Use a longer overlap/);
});

test('a job on both sides of Y0 is not taken for one at the edge, however narrow', () => {
  const box = (y0, y1, z, t) => `${t || ''}G0 Z5\nG0 X0 Y${y0}\nG1 Z${z || -6} F300\nG1 X2000\nG1 Y${y1}\nG1 X0\nG1 Y${y0}\nG0 Z5\n`, job = g => TL.readProgram('G21 G90\n' + g + 'M30');
  const o = Object.assign({}, OPTS, { inside: true }), same = (p, q) => { const b = TL.plan(p, Object.assign({}, q, { inside: false })), a = TL.plan(p, q); assert.ok(!a.error, a.error); assert.deepStrictEqual([a.front, a.back, a.moved], [b.front, b.back, false]); };
  [3, 6, 10, 20, 45].forEach(h => same(job(box(-h, h)), o));
  same(job('G0 Z5\nG0 X0 Y0\nG1 Z-6 F300\nG1 X2000\nG0 Z5\n'), o);
  same(job(box(-45, 45, -1, 'T2 M6\n') + box(-45, 45, -6, 'T1 M6\n')), Object.assign({}, o, { toolDia: 25.4, dias: { 1: 6.35, 2: 25.4 } }));
  // One at the edge with a cut a little over it still is.
  assert.strictEqual(TL.corner(job(box(-3.175, 63.175)), 6.35).y, 'lo');
});

test('the two holes are never too close together, and what the bit travels across counts them', () => {
  const job = (y0, y1) => TL.readProgram(`G21 G90\nG0 Z5\nG0 X0 Y${y0}\nG1 Z-6 F300\nG1 X2000\nG1 Y${y1}\nG1 X0\nG1 Y${y0}\nG0 Z5\nM30`), o = Object.assign({}, OPTS, { inside: true });
  assert.match(TL.plan(job(0, 10), o).error, /no room .* Y0 in the middle/);
  for (let w = 5; w < 200; w += 5) [15, 30, 60].forEach(margin => { const pl = TL.plan(job(0, w), Object.assign({}, o, { margin: Math.max(16, margin) })); if (!pl.error) assert.ok(pl.back - pl.front >= Math.max(40, w / 2), w + ': ' + (pl.back - pl.front)); });
  // From the cut at Y0 to the far side of the hole behind the job.
  [30, 60, 100].forEach(margin => { const pl = TL.plan(job(0, 300), Object.assign({}, o, { margin })); assert.ok(pl.moved && Math.abs(pl.across - (pl.back + 5)) < 1e-9, String(pl.across)); });
  assert.strictEqual(TL.plan(job(0, 300), OPTS).across, 300 + 6.35 + 30 + 10);
});

test('with room between Y0 and the job the holes go there, not into the job', () => {
  const o = Object.assign({}, OPTS, { inside: true }), job = (y, s) => TL.readProgram(`G21 G90\nG0 Z5\nG0 X0 Y${y * s}\nG1 Z-6 F300\nG1 X2000\nG1 Y${(y + 300) * s}\nG1 X0\nG1 Y${y * s}\nG0 Z5\nM30`);
  [[20, 30], [30, 60], [37, 60]].forEach(([y, margin]) => [1, -1].forEach(s => {
    const pl = TL.plan(job(y, s), Object.assign({}, o, { margin })), at = s > 0 ? pl.front : -pl.back;
    assert.ok(!pl.error && !pl.moved && Math.abs(at - (y - 3.175) / 2) < 1e-9 && at >= 8, y + ': ' + at);
  }));
  assert.ok(TL.plan(job(18, 1), o).moved);
});

test('no hole is drilled in a piece that is already cut loose', () => {
  const o = Object.assign({}, OPTS, { inside: true }), box = (x0, y0, x1, y1, z) => `G0 X${x0} Y${y0}\nG1 Z${z} F300\nG1 X${x1}\nG1 Y${y1}\nG1 X${x0}\nG1 Y${y0}\nG0 Z5\n`, job = g => TL.readProgram('G21 G90\nG0 Z5\n' + g + 'M30');
  const front = (g, q) => { const pl = TL.plan(job(g), Object.assign({}, o, q)); return pl.error || pl.front; };
  const out = box(0, 0, 1100, 300, -18.2), n = { longest: 575 };
  // The window ends in tile 1, whose end is at 562.5: cut through it is loose, and the hole at 550 goes past it.
  assert.ok(front(out + box(510, 3.5, 561.5, 60, -18.2), n) > 60 + 3.175 + 5 + 3 - 1e-6);
  // Not cut through, or not yet all round, it holds.
  assert.strictEqual(front(out + box(510, 3.5, 561.5, 60, -12), n), 15);
  assert.strictEqual(front(out + box(510, 3.5, 590, 60, -18.2), n), 15);
  // Held by tabs, it holds too.
  const tabs = 'G0 X510 Y3.5\nG1 Z-18.2 F300\nG1 X561.5\nG1 Y60\nG1 X542\nG1 Z-10\nG1 X530\nG1 Z-18.2\nG1 X510\nG1 Y3.5\nG0 Z5\n';
  assert.strictEqual(front(out + tabs, n), 15);
  // Cut loose against the board's own edge: a notch at Y0, also with the bit half over it, and a corner that is cut off.
  [0, -3.175].forEach(d => assert.ok(front(`G0 X${d} Y${d}\nG1 Z-18.2 F300\nG1 X500\nG1 Y60\nG1 X${561.5 + d}\nG1 Y${d}\nG1 X1100\nG1 Y300\nG1 X${d}\nG1 Y${d}\nG0 Z5\n`, n) > 60 + 3.175 + 5 + 3 - 1e-6));
  [90, 110, 130].forEach(r => {
    const pl = TL.plan(job(`G0 X${r} Y0\nG1 Z-18.2 F300\nG1 X1100\nG1 Y300\nG1 X0\nG1 Y${r}\nG3 X${r} Y0 I${r} J0\nG0 Z5\n`), Object.assign({}, o, n, { mode: 'pins' }));
    if (!pl.error) pl.tiles[0].holes.forEach(h => assert.ok(h.x > r || h.y > r || Math.hypot(h.x - r, h.y - r) < r - 3.175 - 5 - 3 + 0.02, r + ': ' + h.x + ', ' + h.y));
  });
  // The same from the other side of Y0.
  const back = TL.plan(job('G0 X0 Y0\nG1 Z-18.2 F300\nG1 X500\nG1 Y-60\nG1 X561.5\nG1 Y0\nG1 X1100\nG1 Y-300\nG1 X0\nG1 Y0\nG0 Z5\n'), Object.assign({}, o, n));
  assert.ok(back.back < -71);
  // Two cuts that only just meet, on a large board: 20 mm slugs beside each other's edge.
  for (let q = 0; q < 40; q++) {
    const x = 420 + q * 0.37, w = 6.3, pl = TL.plan(job(box(0, 0, 3000, 1200, -18.2) + `G0 X${x} Y4\nG1 Z-18.2 F300\nG1 X${x} Y80\nG1 X${x + 60} Y80\nG1 X${x + 60} Y4\nG0 Z5\nG0 X${x + 60 + w} Y4\nG1 Z-18.2\nG1 X${x - w} Y4\nG0 Z5\n`), Object.assign({}, o, { longest: 500 })), end = pl.tiles[0].end;
    pl.tiles[0].holes.slice(0, 1).forEach(h => assert.ok(!(x + 60 <= end && h.x > x && h.x < x + 60 && h.y > 4 && h.y < 80), q + ': ' + h.x + ', ' + h.y));
  }
  // Many round parts on a long board, in mm and inches, along X and Y, from either side: every hole is between them.
  let seed = 11, count = 0;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
  for (let i = 0; i < 60; i++) {
    const u = i % 3 ? 1 : 25.4, axis = i % 2 ? 'x' : 'y', s = i & 4 ? -1 : 1, parts = [], mode = ['probe', 'bit', 'pins'][i % 3];
    for (let k = 0; k < 90; k++) { const c = { a: rnd(80, 1900), b: rnd(75, 400), r: rnd(20, 70) }; if (!parts.some(q => Math.hypot(q.a - c.a, q.b - c.b) < q.r + c.r + 7)) parts.push(c); }
    const p = (a, b) => axis === 'x' ? `X${(a / u).toFixed(4)} Y${(b * s / u).toFixed(4)}` : `X${(b * s / u).toFixed(4)} Y${(a / u).toFixed(4)}`;
    let g = `G${u === 1 ? 21 : 20} G90\nG0 Z${5 / u}\nG0 ${p(0, 1)}\nG1 Z${-1 / u} F9\nG1 ${p(3, 1)}\nG0 Z${5 / u}\nG0 ${p(2000, 470)}\nG1 Z${-1 / u}\nG1 ${p(1997, 470)}\nG0 Z${5 / u}\n`;
    parts.forEach(q => { g += `G0 ${p(q.a - q.r, q.b)}\nG1 Z${-18.3 / u}\nG2 ${p(q.a + q.r, q.b)} R${(q.r / u).toFixed(4)}\nG2 ${p(q.a - q.r, q.b)} R${(q.r / u).toFixed(4)}\nG0 Z${5 / u}\n`; });
    const prog = TL.readProgram(g + 'M30'), pl = TL.plan(prog, Object.assign({}, o, { axis, mode })); assert.ok(!prog.error, prog.error);
    if (pl.error) { assert.match(pl.error, /no room|longer overlap/); continue; }
    count++; assert.ok(pl.moved);
    const half = (mode === 'bit' ? 6.35 : 10) / 2;
    pl.tiles.forEach(t => t.holes.forEach(h => parts.forEach(q => {
      const d = Math.hypot(h[pl.axis] * u - q.a, h[pl.other] * u * s - q.b);
      if (q.a + q.r <= t.end * u) assert.ok(d >= q.r + 3.175 + half + 3 - 0.02, i + ': a hole in a loose part');
      else assert.ok(Math.abs(d - q.r) >= 3.175 + half + 3 - 0.02, i + ': a hole in a cut');
    })));
  }
  assert.ok(count > 25, String(count));
});

test('each tile is measured by its own cuts, and from where the board was found', () => {
  // 600 deep up to X600, 200 deep from there on.
  const prog = TL.readProgram('G21 G90 G55\nG0 Z5\nG0 X0 Y0\nG1 Z-6 F300\nG1 X2000\nG1 Y200\nG1 X600\nG1 Y600\nG1 X0\nG1 Y0\nG0 Z5\nM30'), pl = TL.plan(prog, Object.assign({}, OPTS, { inside: true })), end = pl.n - 1;
  assert.strictEqual(prog.wcs, 'G55');
  assert.deepStrictEqual(TL.area(prog, pl, end).y, [0, 200]);
  assert.ok(TL.area(prog, pl, 0).y[1] > 600);
  const T = TL.slide(pl, end), at = TL.area(prog, pl, end, Object.assign({}, T, { ty: 30 }));
  at.y.concat(at.x).forEach((v, i) => assert.ok(Math.abs(v - [30, 230, ...TL.area(prog, pl, end).x][i]) < 1e-9));
  // Turned, its far corners reach further.
  const th = 0.02, turned = TL.area(prog, pl, end, { c: Math.cos(th), s: Math.sin(th), tx: T.tx, ty: 0 });
  assert.ok(Math.abs(turned.y[1] - (2000 * Math.sin(th) + 200 * Math.cos(th))) < 1e-6);
});

test('drilled points are drawn and played, each in one tile', () => {
  const prog = TL.readProgram('G21 G90\nG0 Z5\n' + Array.from({ length: 21 }, (_, i) => `G81 X${i * 100} Y${i % 2 ? 250 : 20} Z-10 R2 F200`).join('\n') + '\nG80\nM30'), pl = TL.plan(prog, OPTS);
  assert.strictEqual(prog.strokes.length, 21);
  assert.strictEqual(pl.tiles.reduce((n, t) => n + TL.cutPath(prog.strokes, pl, t.k).length, 0), 21);
});

test('with a corner zero the board is drawn from it', () => {
  const prog = { x0: 0, x1: 2000, y0: -300, y1: 0, u: 1 }, c = TL.corner(prog, 6.35);
  assert.deepStrictEqual(c, { x: 'lo', y: 'hi' });
  assert.deepStrictEqual(TL.board(prog, { x: 2400, y: 600, dia: 6.35, space: 30, corner: c }), { x: [0, 2400], y: [-600, 0] });
  // Whatever was told for another program.
  assert.deepStrictEqual(TL.board(prog, { x: 2400, y: 600, dia: 6.35, space: 30, corner: c, zero: { x: 50, y: 20 } }), { x: [0, 2400], y: [-600, 0] });
  assert.deepStrictEqual(TL.edges(prog, { x: 2400, y: 600 }, 6.35), { x: [0, 2400], y: [-600, 0] });
  assert.deepStrictEqual(TL.edges(prog, {}, 6.35), { x: [0, Infinity], y: [-Infinity, 0] });
  assert.deepStrictEqual(TL.corner({ x0: -1000, x1: 1000, y0: -40, y1: 260, u: 1 }, 6.35), { x: '', y: '' });
});

test('the steps: zero, a tile, then slide, line up and cut for each of the others', () => {
  assert.deepStrictEqual(TL.steps({ n: 3 }).map(s => s.do + s.k), ['zero0', 'cut0', 'slide1', 'find1', 'cut1', 'slide2', 'find2', 'cut2']);
});

test('the path drawn for each tile is what it cuts, with the overlap in both', () => {
  ['x', 'y'].forEach(axis => {
    const pt = (a, b) => axis === 'x' ? { x: a, y: b } : { x: b, y: a };
    const pl = { axis, tiles: [{ from: -Infinity, to: 60 }, { from: 40, to: 100 }, { from: 80, to: Infinity }] };
    const strokes = [[pt(0, 0), pt(120, 0), pt(120, 30), pt(0, 30)], [pt(50, 5), pt(50, 9)]];
    const len = k => TL.cutPath(strokes, pl, k).reduce((n, m) => { assert.ok(Math.abs(m.at - n) < 1e-9, 'at'); return n + Math.hypot(m.x1 - m.x0, m.y1 - m.y0); }, 0);
    assert.strictEqual(len(0), 60 + 60 + 4); assert.strictEqual(len(1), 60 + 60 + 4); assert.strictEqual(len(2), 40 + 30 + 40);
    // It goes the way it is cut: back along the second long side.
    const back = TL.cutPath(strokes, pl, 1)[1], along = m => axis === 'x' ? [m.x0, m.x1] : [m.y0, m.y1];
    along(back).forEach((v, i) => assert.ok(Math.abs(v - [100, 40][i]) < 1e-9, 'way back ' + v));
  });
});

test('a job that fits needs one tile', () => {
  const prog = TL.readProgram('G21 G90\nG0 Z5\nG0 X0 Y0\nG1 Z-1 F100\nG1 X500 F1000\nG0 Z5\nM30');
  assert.strictEqual(TL.plan(prog, OPTS).n, 1);
});

// A cut 300 wide and 2000 long from X0, y0 up from Y0. at: X0 and Y0 on the board, for a job that has them in its middle.
const strip = (y0, u = 1, x0 = 0) => TL.readProgram(`G${u === 1 ? 21 : 20} G90\nG0 Z${5 / u}\nG0 X${x0 / u} Y${y0 / u}\nG1 Z${-6 / u} F300\nG1 X${(x0 + 2000) / u}\nG1 Y${(y0 + 300) / u}\nG1 X${x0 / u}\nG1 Y${y0 / u}\nG0 Z${5 / u}\nM30`);
const byEdge = (prog, o) => { const pl = TL.plan(prog, Object.assign({}, OPTS, { margin: undefined, edge: 15 }, o)); if (!pl.error) ['front', 'back', 'low', 'high'].forEach(k => { pl[k] = +(pl[k] * prog.u).toFixed(4); }); return pl; };
const four = pl => [pl.front, pl.back, pl.low, pl.high];

test('the holes go by the edges of the board, where those are known', () => {
  [1, 25.4].forEach(u => {
    // X0 Y0 at the corner: Y0 is an edge, and the size gives the other one.
    assert.deepStrictEqual(four(byEdge(strip(100, u), { board: { x: 2400, y: 600 } })), [15, 585, 0, 600]);
    // On the other side of Y0.
    assert.deepStrictEqual(four(byEdge(strip(-400, u), { board: { x: 2400, y: 600 } })), [-585, -15, -600, 0]);
    // No size: from the cut there, with as much again behind the hole.
    assert.deepStrictEqual(four(byEdge(strip(100, u), {})), [15, 418.175, 0, 433.175]);
    // Y0 in the middle of the job: from the cut on both sides, until it is told where that is on the board.
    const beside = [-168.175, 168.175, -183.175, 183.175];
    assert.deepStrictEqual(four(byEdge(strip(-150, u), {})), beside);
    assert.deepStrictEqual(four(byEdge(strip(-150, u), { board: { x: 2400, y: 600, zero: { x: null, y: null } } })), beside);
    assert.deepStrictEqual(four(byEdge(strip(-150, u), { board: { x: 2400, y: 600, zero: { x: null, y: 250 } } })), [-235, 335, -250, 350]);
    // Where it is without the size says nothing of the board.
    assert.deepStrictEqual(four(byEdge(strip(-150, u), { board: { x: 2400, y: null, zero: { x: null, y: 250 } } })), beside);
  });
  assert.match(byEdge(strip(100), { edge: 7.9 }).error, /Hole center to board edge must be at least 8 mm for this hole size/);
  assert.match(byEdge(strip(100), { edge: 6, mode: 'bit' }).error, /at least 6.175 mm for this bit/);
  assert.ok(!byEdge(strip(100), { edge: 8 }).error);
  // The least there can be is told with any plan, and what can't be made can still be drawn.
  assert.strictEqual(byEdge(strip(100), { edge: 15 }).least, 8);
  [{ edge: 6 }, { edge: 15, hole: 5 }].forEach(o => {
    const bad = byEdge(strip(100), o), good = byEdge(strip(100), Object.assign({}, o, { edge: 15, hole: 10 }));
    assert.ok(bad.error && bad.full === false);
    assert.deepStrictEqual([bad.n, bad.first, bad.last, bad.tiles.map(t => [t.start, t.end])], [good.n, good.first, good.last, good.tiles.map(t => [t.start, t.end])]);
    assert.ok([bad.low, bad.high, bad.front, bad.back].every(isFinite));
  });
});

test('the holes can be further from one edge of the board than from the other', () => {
  const b = { board: { x: 2400, y: 600 } }, two = { edge: 15, edge2: 40 };
  [1, 25.4].forEach(u => {
    assert.deepStrictEqual(four(byEdge(strip(100, u), { ...b, ...two })), [15, 560, 0, 600]);
    // The front is the front, also with Y0 at the back edge.
    assert.deepStrictEqual(four(byEdge(strip(-400, u), { ...b, ...two })), [-585, -40, -600, 0]);
    // Beside the cut: that far from it, with as much again behind the hole.
    assert.deepStrictEqual(four(byEdge(strip(-150, u), two)), [-168.175, 193.175, -183.175, 233.175]);
    assert.deepStrictEqual(four(byEdge(strip(-150, u), { edge: 40, edge2: 15 })), [-193.175, 168.175, -233.175, 183.175]);
  });
  // Split along Y it is the left and the right edge.
  const tall = TL.readProgram('G21 G90\nG0 Z5\nG0 X100 Y0\nG1 Z-6 F300\nG1 Y2000\nG1 X400\nG1 Y0\nG1 X100\nG0 Z5\nM30');
  assert.deepStrictEqual(four(byEdge(tall, { axis: 'y', board: { x: 600, y: 2400 }, ...two })), [15, 560, 0, 600]);
  // Not given, it is the same as the other.
  assert.deepStrictEqual(byEdge(strip(100), b), byEdge(strip(100), { ...b, edge2: 15 }));
  // Each must leave wood at the edge, and room on one side does nothing for the other.
  assert.match(byEdge(strip(100), { ...b, edge: 40, edge2: 7 }).error, /at least 8 mm/);
  assert.match(byEdge(strip(100), { ...b, edge: 7, edge2: 40 }).error, /at least 8 mm/);
  assert.deepStrictEqual(four(byEdge(strip(20), { board: { x: null, y: 443.175 }, ...two })), [8.4125, 403.175, 0, 443.175]);
  // In between the cuts, each from its own edge.
  const pl = byEdge(strip(4), { board: { x: null, y: 308 }, edge: 30, edge2: 60 }); assert.deepStrictEqual([pl.moved, pl.front, pl.back], [true, 30, 248]);
  // The board as drawn while it is not known where the cut is on it: room for both, as even as can be.
  const mid = strip(-150), at = (y, space, lean) => { const q = TL.board(mid, { x: null, y, dia: 6.35, space, lean: { y: lean } }).y; return [-153.175 - q[0], q[1] - 153.175].map(v => +v.toFixed(4)); };
  assert.deepStrictEqual(at(306.35 + 120, 30, -30), [30, 90]); assert.deepStrictEqual(at(306.35 + 120, 150, 30), [90, 30]);
  assert.deepStrictEqual(at(306.35 + 20, 150, 30), [20, 0]); assert.deepStrictEqual(at(306.35 - 10, 150, 30), [-5, -5]);
});

test('a job turned over, with the two distances changed about, gets the same holes turned over', () => {
  let seed = 11, n = 0; const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
  for (let i = 0; i < 80; i++) {
    const W = rnd(120, 500), y0 = i % 3 ? rnd(4, 90) : -W * rnd(0.3, 0.7), spare = rnd(0, 90), notch = rnd(700, 1300), deep = rnd(0, 70), size = (i % 3 ? y0 : 60) + W + spare;
    const job = f => TL.readProgram('G21 G90\nG0 Z5\n' + [[0, 0], [notch - 150, 0], [notch, deep], [notch + 150, 0], [2000, 0], [2000, W], [notch + 90, W], [notch, W - deep], [notch - 90, W], [0, W], [0, 0]].map((q, j) => `G${j ? 1 : 0} X${q[0]} Y${(f * (y0 + q[1])).toFixed(4)}${j ? '' : '\nG1 Z-18 F300'}`).join('\n') + '\nG0 Z5\nM30');
    const e = [rnd(10, 60), rnd(10, 60)], zero = i % 3 ? null : 60 - y0, o = { mode: ['pins', 'probe', 'bit'][i % 3], thickness: 18 };
    const one = byEdge(job(1), { ...o, edge: e[0], edge2: e[1], board: { x: null, y: size, zero: { y: zero } } }), other = byEdge(job(-1), { ...o, edge: e[1], edge2: e[0], board: { x: null, y: size, zero: { y: zero === null ? null : size - zero } } });
    assert.strictEqual(!one.error, !other.error, i + ': ' + one.error + ' / ' + other.error);
    if (one.error) continue;
    n++;
    [[one.front, -other.back], [one.back, -other.front], [one.low, -other.high], [one.high, -other.low], [one.step, other.step]].forEach(q => assert.ok(Math.abs(q[0] - q[1]) < 0.01, i + ': ' + q));
  }
  assert.ok(n > 50, n + ' with holes');
});

test('hardly any waste: the middle of it, and with none both holes go inside the job, on the board', () => {
  // 16.825 of waste in front, 20 behind.
  let pl = byEdge(strip(20), { board: { x: null, y: 343.175 } });
  assert.deepStrictEqual(four(pl), [8.4125, 333.175, 0, 343.175]); assert.ok(!pl.moved);
  // None on either side.
  pl = byEdge(strip(4), { board: { x: null, y: 308 } });
  assert.ok(pl.moved && pl.front >= 4 + 3.175 + 8 - 1e-6 && pl.back <= 304 - 3.175 - 8 + 1e-6 && pl.back - pl.front > 150, String(four(pl)));
  // Behind only.
  pl = byEdge(strip(100), { board: { x: null, y: 404 } });
  assert.ok(pl.moved && pl.front === 15 && pl.back <= 400 - 3.175 - 8 + 1e-6 && pl.high === 404, String(four(pl)));
  const thin = TL.readProgram('G21 G90\nG0 Z5\nG0 X0 Y4\nG1 Z-6 F300\nG1 X2000\nG1 Y34\nG1 X0\nG0 Z5\nM30');
  assert.match(byEdge(thin, { board: { x: null, y: 38 } }).error, /no room for the alignment holes on this board.*use a wider board/);
  assert.strictEqual(byEdge(thin, { board: { x: null, y: 38 } }).full, true, 'no place for the holes');
});

test('a board edge the machine cannot reach: the hole goes beside the cut', () => {
  const o = { board: { x: null, y: 1500 } };
  let pl = byEdge(strip(100), Object.assign({ travel: 800 }, o)); assert.deepStrictEqual([pl.front, pl.back, pl.near], [15, 418.175, true]); assert.ok(pl.across <= 800);
  pl = byEdge(strip(100), Object.assign({ travel: 1600 }, o)); assert.deepStrictEqual([pl.front, pl.back, pl.near], [15, 1485, false]);
  // The travel is enough, but not from where X0 Y0 is.
  pl = byEdge(strip(100), Object.assign({ travel: 1600, reach: [-200, 1400] }, o)); assert.deepStrictEqual([pl.front, pl.back, pl.near], [15, 418.175, true]);
  pl = byEdge(strip(100), Object.assign({ travel: 1600, reach: [50, 1650] }, o)); assert.deepStrictEqual([pl.front, pl.back, pl.near], [100 - 18.175, 1485, true]);
  // The hole itself counts, to its rim.
  assert.strictEqual(byEdge(strip(100), Object.assign({ reach: [0, 1490] }, o)).near, false); assert.strictEqual(byEdge(strip(100), Object.assign({ reach: [0, 1489] }, o)).near, true);
});

test('no hole in a piece that only the far edge of the board holds', () => {
  // The outline has a notch behind that the edge of the board closes: what is in it falls out once it is cut round.
  const g = 'G21 G90\nG0 Z5\nG0 X0 Y4\nG1 Z-18.5 F300\nG1 X2000\nG1 Y300\nG1 X700\nG1 Y200\nG1 X500\nG1 Y300\nG1 X0\nG1 Y4\nG0 Z5\nM30', prog = TL.readProgram(g);
  const on = y => byEdge(prog, { overlap: 60, board: { x: null, y } }), wide = on(400), tight = on(304);
  assert.strictEqual(wide.back, 385); assert.ok(wide.tiles.some(t => t.holes.some(h => h.x > 510 && h.x < 690)), 'a hole at the notch');
  assert.ok(tight.error || tight.back < 200 - 3.175 - 8 + 1e-6, 'in the notch: ' + tight.back);
});

test('the plan is the same from options that were saved', () => {
  [{}, { board: { x: null, y: null, zero: { x: null, y: null } }, reach: null, travel: null }, { board: { x: 2400, y: 600, zero: { x: null, y: null } }, reach: [-10, 700], travel: 710 }].forEach(o => [100, 4, -150].forEach(y => {
    const all = Object.assign({}, OPTS, { margin: undefined, edge: 15 }, o);
    assert.deepStrictEqual(TL.plan(strip(y), JSON.parse(JSON.stringify(all))), TL.plan(strip(y), all));
  }));
});

test('where the cut leaves waste at a seam, the hole goes there and not inside the job', () => {
  // An ellipse of 2438 x 914 that touches the board's front edge halfway, on a board with 50 mm left over at the back.
  const ell = (X, Y, z) => { const g = ['G21 G90', 'T1 M6', 'M3 S1', 'G0 Z5'], n = 720, r = 3.175;
    for (let i = 0; i <= n; i++) { const t = i / n * 2 * Math.PI, p = 'X' + (X / 2 - (X / 2 - r) * Math.cos(t)).toFixed(4) + ' Y' + (Y / 2 + (Y / 2 - r) * Math.sin(t)).toFixed(4); if (!i) g.push('G0 ' + p, 'G1 Z' + z + ' F300'); else g.push('G1 ' + p + ' F1500'); }
    return TL.readProgram(g.concat('G0 Z5', 'M5', 'M30').join('\n')); };
  const prog = ell(2438.4, 914.4, -6.35), front = x => 457.2 - 457.2 * Math.sqrt(1 - Math.pow((x - 1219.2) / 1219.2, 2));
  const o = { axis: 'x', overlap: 25.4, longest: 797, thickness: 6.35, edge: 12.7, board: { x: 2438.4, y: 965.2, zero: {} } };
  ['bit', 'probe', 'pins'].forEach(mode => {
    const pl = byEdge(prog, Object.assign({ mode, hole: 6.35 }, o)); assert.ok(!pl.error, pl.error);
    assert.ok(!pl.moved && pl.uneven && pl.n === 4 && pl.len <= 797);
    assert.strictEqual(pl.back, 952.5, 'the back has room as it is');
    pl.tiles.forEach(t => t.holes.filter(h => h.y < 400).forEach(h => assert.ok(h.y >= 6.175 - 1e-6 && h.y + 6.175 <= Math.min(front(h.x - 6), front(h.x + 6)) + 0.1, mode + ' ' + h.x + ', ' + h.y)));
    // The tiles still cover the job, each from where the one before it ends less the overlap.
    pl.tiles.forEach((t, k) => assert.ok(Math.abs(t.start - (prog.x0 + k * pl.step)) < 1e-6 && t.end - t.start <= 797 + 1e-6 && (!k || pl.tiles[k - 1].end - t.start > 25.3)));
    assert.ok(Math.abs(pl.tiles[3].end - prog.x1) < 1e-9);
  });
  // The machine doesn't get further than the even tiles: inside the job, as before.
  const held = byEdge(prog, Object.assign({ mode: 'bit', to: 640 }, o)); assert.ok(held.moved && !held.uneven);
  // With an even number of seams there is waste at each: the tiles stay as they are.
  const three = byEdge(prog, Object.assign({}, o, { mode: 'bit', longest: 850 })); assert.ok(three.n === 3 && !three.moved && !three.uneven, JSON.stringify([three.n, three.moved, three.uneven]));
  // A straight edge along the board has no waste anywhere: nothing to gain by other tiles.
  const strip0 = TL.readProgram('G21 G90\nT1 M6\nM3 S1\nG0 Z5\nG0 X3 Y3\nG1 Z-3 F300\nG1 X2435 F900\nG1 Y900\nG1 X3\nG1 Y3\nG0 Z5\nM30');
  const s0 = byEdge(strip0, Object.assign({ mode: 'bit' }, o)); assert.ok(s0.moved && !s0.uneven);
});
