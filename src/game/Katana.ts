/**
 * Katana and saya (scabbard) models, built in code so their pivots and axes are exact.
 *
 * Katana frame: origin = where the dominant hand grips (just below the guard), +Y = from the handle
 * toward the tip, +Z = the cutting-edge side, X = the flat of the blade. The blade curves toward the
 * spine (-Z), so the edge is on the convex side, like a real katana.
 *
 * Saya frame: origin = the mouth (koiguchi), +Y = into the scabbard toward the end cap, +Z = the
 * edge side. A sheathed katana sits at saya * T(0, -BLADE_BASE, 0): same axes, blade base at the mouth.
 */
import * as THREE from 'three';

export const BLADE_BASE = 0.10;   // habaki/blade start above the grip point (m)
export const BLADE_LEN = 0.70;    // nagasa
export const GRIP_LEFT = -0.12;   // where the second hand holds (below the dominant hand)
const SORI = 0.018;               // curvature: spine-side offset at the tip
const SAYA_LEN = BLADE_LEN + 0.04;

/** blade centreline offset toward the spine (-Z) at distance y along the blade */
export const bladeCurve = (y: number) => -SORI * Math.pow(Math.max(0, y - BLADE_BASE) / BLADE_LEN, 2);

function sweep(rings: THREE.Vector3[][], closeEnds: boolean, colors?: number[][]) {
  // stitch rings of equal size into a faceted surface (flat shading per face: crisp ridge lines)
  const pos: number[] = [], col: number[] = [];
  const n = rings[0].length;
  const push = (v: THREE.Vector3, c?: number) => { pos.push(v.x, v.y, v.z); if (colors) col.push(c!, c!, c!); };
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % n], c = rings[i + 1][(k + 1) % n], d = rings[i + 1][k];
    const ca = colors?.[i][k], cb = colors?.[i][(k + 1) % n], cc = colors?.[i + 1][(k + 1) % n], cd = colors?.[i + 1][k];
    push(a, ca); push(b, cb); push(c, cc); push(a, ca); push(c, cc); push(d, cd);
  }
  if (closeEnds) for (const [ring, flip] of [[rings[0], true], [rings[rings.length - 1], false]] as [THREE.Vector3[], boolean][]) {
    const ctr = ring.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(n);
    for (let k = 0; k < n; k++) { const a = ring[k], b = ring[(k + 1) % n]; if (flip) { push(ctr, 0.8); push(b, 0.8); push(a, 0.8); } else { push(ctr, 0.8); push(a, 0.8); push(b, 0.8); } }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** ito-maki: the diamond wrap pattern on the handle (silk cord over white ray-skin) */
function wrapTexture() {
  if (typeof document === 'undefined') return null; // headless tests: no canvas, geometry only
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#e9e3d3'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(160,150,130,${Math.random() * 0.35})`; x.beginPath(); x.arc(Math.random() * 128, Math.random() * 256, Math.random() * 2 + 0.5, 0, 7); x.fill(); }
  x.strokeStyle = '#141416'; x.lineWidth = 26; x.lineCap = 'butt';
  for (let k = -2; k < 6; k++) { // crossing diagonal cords leave diamonds of ray-skin showing
    x.beginPath(); x.moveTo(0, k * 64); x.lineTo(128, k * 64 + 64); x.stroke();
    x.beginPath(); x.moveTo(128, k * 64); x.lineTo(0, k * 64 + 64); x.stroke();
  }
  x.strokeStyle = 'rgba(255,255,255,0.10)'; x.lineWidth = 2; // silk sheen along the cords
  for (let k = -2; k < 6; k++) { x.beginPath(); x.moveTo(0, k * 64 - 6); x.lineTo(128, k * 64 + 58); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 4); t.anisotropy = 4;
  return t;
}

export function buildKatana(): THREE.Group {
  const g = new THREE.Group(); g.name = 'katana';
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: 1, roughness: 0.16, clearcoat: 0.4, clearcoatRoughness: 0.1 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b2a2c, metalness: 0.85, roughness: 0.42 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 1, roughness: 0.28 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xb06a3c, metalness: 1, roughness: 0.35 });
  const blackBrass = new THREE.MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.9, roughness: 0.35 });

  // ---- blade: shinogi-zukuri section swept along the curve, kissaki at the tip, tempered edge lighter
  const rings: THREE.Vector3[][] = [], cols: number[][] = [];
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = BLADE_BASE + t * BLADE_LEN;
    const w0 = 0.032 - 0.007 * t, th = 0.0075 - 0.0025 * t;               // width edge-to-spine, spine thickness
    const u = Math.max(0, (t - 0.93) / 0.07);                               // kissaki: edge sweeps up to the spine
    const w = Math.max(0.0006, w0 * Math.pow(1 - u, 0.75));
    const zc = bladeCurve(y) - (w0 - w) / 2;                                // keep the spine line straight into the tip
    const zs = -w / 2 + w * 0.32;                                           // shinogi (ridge) line
    const tt = th * (1 - u * 0.9);
    rings.push([
      new THREE.Vector3(-tt / 2, y, zc - w / 2), new THREE.Vector3(tt / 2, y, zc - w / 2),   // mune (spine)
      new THREE.Vector3(tt / 2, y, zc + zs), new THREE.Vector3(0.0004, y, zc + w / 2),       // shinogi-ji -> ha (edge)
      new THREE.Vector3(-0.0004, y, zc + w / 2), new THREE.Vector3(-tt / 2, y, zc + zs),
    ]);
    const hamon = 0.97 + 0.03 * Math.sin(t * 60);                          // a faint wavy temper line
    cols.push([0.7, 0.7, 0.8, hamon, hamon, 0.8]);
  }
  const blade = new THREE.Mesh(sweep(rings, true, cols), steel); blade.castShadow = true;
  g.add(blade);
  // habaki (brass collar) and seppa (copper washers) around the blade base
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.038), brass); habaki.position.set(0, BLADE_BASE - 0.012, -0.002);
  const seppaA = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.003, 20), copper); seppaA.scale.set(0.55, 1, 1); seppaA.position.y = 0.081;
  const seppaB = seppaA.clone(); seppaB.position.y = 0.067;
  g.add(habaki, seppaA, seppaB);
  // tsuba: rounded-square iron guard with the blade hole and two hitsu-ana openings, bevelled rim
  const s = new THREE.Shape();
  const R = 0.039, r = 0.012;
  s.moveTo(-R + r, -R); s.lineTo(R - r, -R); s.quadraticCurveTo(R, -R, R, -R + r); s.lineTo(R, R - r); s.quadraticCurveTo(R, R, R - r, R);
  s.lineTo(-R + r, R); s.quadraticCurveTo(-R, R, -R, R - r); s.lineTo(-R, -R + r); s.quadraticCurveTo(-R, -R, -R + r, -R);
  const hole = (cx: number, cy: number, rx: number, ry: number) => { const h = new THREE.Path(); h.absellipse(cx, cy, rx, ry, 0, Math.PI * 2, true, 0); return h; };
  s.holes.push(hole(0, 0, 0.0045, 0.015), hole(-0.019, 0.0, 0.004, 0.009), hole(0.019, 0.0, 0.004, 0.009));
  const tsubaGeo = new THREE.ExtrudeGeometry(s, { depth: 0.005, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 2, curveSegments: 8 });
  tsubaGeo.translate(0, 0, -0.0025); tsubaGeo.rotateX(Math.PI / 2); // plate across the blade axis; the blade hole runs edge-to-spine (Z)
  const tsuba = new THREE.Mesh(tsubaGeo, iron); tsuba.position.y = 0.074; tsuba.castShadow = true;
  g.add(tsuba);
  // tsuka: oval handle with the ito wrap, a slight waist; fuchi collar and kashira pommel in dark metal
  const tsukaGeo = new THREE.CylinderGeometry(0.0145, 0.0135, 0.265, 20, 12, true);
  const tp = tsukaGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), waist = 1 - 0.06 * Math.cos(((y + 0.1325) / 0.265) * Math.PI * 2) * 0.5; tp.setXYZ(i, tp.getX(i) * 0.82 * waist, y, tp.getZ(i) * 1.12 * waist); }
  tsukaGeo.computeVertexNormals();
  const tsuka = new THREE.Mesh(tsukaGeo, new THREE.MeshStandardMaterial({ map: wrapTexture(), roughness: 0.75 }));
  tsuka.position.y = 0.067 - 0.265 / 2 - 0.006; tsuka.castShadow = true;
  const fuchi = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.015, 0.012, 20), blackBrass); fuchi.scale.set(0.84, 1, 1.13); fuchi.position.y = 0.058;
  const kashira = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), blackBrass); kashira.scale.set(0.84, 0.9, 1.13); kashira.position.y = 0.067 - 0.265 - 0.012;
  const kashiraBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0152, 0.0152, 0.01, 20), blackBrass); kashiraBand.scale.set(0.84, 1, 1.13); kashiraBand.position.y = kashira.position.y + 0.004;
  // menuki: small gold ornaments under the wrap on both sides
  for (const side of [-1, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 6), brass); m.scale.set(0.5, 1.8, 1); m.position.set(side * 0.0115, -0.06, side * 0.004); g.add(m); }
  // mekugi: the bamboo peg through the handle
  const mekugi = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.03, 8), new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 0.8 })); mekugi.rotation.z = Math.PI / 2; mekugi.position.y = 0.035;
  g.add(tsuka, fuchi, kashira, kashiraBand, mekugi);
  return g;
}

export function buildSaya(): THREE.Group {
  const g = new THREE.Group(); g.name = 'saya';
  const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x140708, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.4, sheenColor: new THREE.Color(0x5a1010) });
  const horn = new THREE.MeshStandardMaterial({ color: 0xe6dfcc, roughness: 0.4 });
  const fitting = new THREE.MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.9, roughness: 0.35 });
  const cord = new THREE.MeshStandardMaterial({ color: 0x7a1016, roughness: 0.85 });
  // body: an oval tube that follows the blade's curve, slightly tapering toward the end
  const rings: THREE.Vector3[][] = [];
  const N = 40, seg = 16;
  for (let i = 0; i <= N; i++) {
    const t = i / N, y = t * SAYA_LEN;
    const hw = 0.0215 - 0.004 * t, ht = 0.0125 - 0.002 * t;               // half-width (edge-spine), half-thickness
    const zc = bladeCurve(y + BLADE_BASE) + 0.002;
    const ring: THREE.Vector3[] = [];
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; ring.push(new THREE.Vector3(Math.cos(a) * ht, y, zc + Math.sin(a) * hw)); }
    rings.push(ring);
  }
  const body = new THREE.Mesh(sweep(rings, false), lacquer); body.castShadow = true;
  // koiguchi (horn mouth) with the dark opening, kojiri (end cap)
  const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.0225, 0.022, seg), horn); mouth.scale.set(0.58, 1, 1); mouth.position.set(0, 0.011, 0.002);
  const opening = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.002, 0.034), new THREE.MeshBasicMaterial({ color: 0x050505 })); opening.position.set(0, -0.0005, -0.0005);
  const kojiri = new THREE.Mesh(new THREE.SphereGeometry(0.0175, seg, 8, 0, Math.PI * 2, 0, Math.PI / 2), fitting); kojiri.scale.set(0.6, 1.4, 1.02);
  kojiri.rotation.x = Math.PI; kojiri.position.set(0, SAYA_LEN, bladeCurve(SAYA_LEN + BLADE_BASE) + 0.002);
  // kurikata (cord knob) on the edge side, and the sageo cord looped through it and tied off
  const kuri = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.012), horn); kuri.position.set(0, 0.09, 0.024);
  const loop = new THREE.CatmullRomCurve3([[0, 0.08, 0.03], [0.004, 0.1, 0.04], [0, 0.12, 0.03], [-0.02, 0.15, 0.015], [-0.03, 0.24, 0.0], [-0.022, 0.3, -0.01]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const sageo = new THREE.Mesh(new THREE.TubeGeometry(loop, 40, 0.0032, 6, false), cord);
  // two decorative bands
  for (const y of [0.22, 0.46]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0205, 0.0205, 0.006, seg), fitting); b.scale.set(0.6, 1, 1); b.position.set(0, y, bladeCurve(y + BLADE_BASE) + 0.002); g.add(b); }
  g.add(body, mouth, opening, kojiri, kuri, sageo);
  return g;
}
