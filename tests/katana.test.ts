import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Weapons } from '../src/game/Weapons';
import { BLADE_BASE, BLADE_LEN } from '../src/game/Katana';
import { CollisionWorld } from '../src/physics/collision';

// camera at the origin looking down -Z; the saya on the left hip, mouth forward of the belly, edge up
const SAYA = (() => {
  const y = new THREE.Vector3(-0.32, -0.42, 0.85).normalize(), z = new THREE.Vector3(0, 1, 0).addScaledVector(y, -y.y).normalize();
  return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z).setPosition(-0.04, 0.16 - 0.8, -0.17);
})();
const sayaAxis = new THREE.Vector3().setFromMatrixColumn(SAYA, 1).normalize();
const sayaMouth = new THREE.Vector3().setFromMatrixPosition(SAYA);
const mk = () => { const cam = new THREE.PerspectiveCamera(); const sc = new THREE.Scene(); sc.add(cam); cam.updateMatrixWorld(); const w = new Weapons(sc, cam, new CollisionWorld()); w.setFrames(SAYA, cam.matrixWorld); return w; };
const ctx = { speed: 0, gait: 0, airborne: false, eye: new THREE.Vector3(), look: new THREE.Vector3(0, 0, -1) };
const frameOf = (w: Weapons) => { const t = w.handTargets()!; return { g: t.right, b: t.blade, e: t.palm!, f: t.fingers! }; };
const step = (w: Weapons, secs: number, each?: (w: Weapons) => void) => { for (let t = 0; t < secs; t += 1 / 120) { w.update(1 / 120, ctx, null); w.attach(w.handTargets()?.right ?? new THREE.Vector3(), true); each?.(w); } };
/** the katana model's frame in the world */
const katanaAxis = (w: Weapons) => new THREE.Vector3().setFromMatrixColumn(w.katana.matrix, 1).normalize();
const katanaOrigin = (w: Weapons) => new THREE.Vector3().setFromMatrixPosition(w.katana.matrix);

describe('katana', () => {
  it('starts in the saya: same axis as the scabbard, blade base at the mouth', () => {
    const w = mk(); w.give('katana'); w.kState = 'sheathed'; w.update(1 / 120, ctx, null); w.attach(new THREE.Vector3(), true);
    expect(katanaAxis(w).dot(sayaAxis)).toBeGreaterThan(0.9999);
    const bladeBase = katanaOrigin(w).addScaledVector(katanaAxis(w), BLADE_BASE);
    expect(bladeBase.distanceTo(sayaMouth)).toBeLessThan(1e-4);
  });

  it('draws out along the saya axis (the blade really leaves through the mouth), then comes up into the guard', () => {
    const w = mk(); w.give('katana');
    expect(w.kState).toBe('drawing');
    let maxOffAxis = 0, cleared = false, minAlong = Infinity, maxGap = 0;
    step(w, 0.62, (q) => {
      if (q.kState !== 'drawing') return;
      // the right hand really reaches the handle all the way through (never clamped short of it)
      const t = q.handTargets();
      if (t) { const edge = new THREE.Vector3().setFromMatrixColumn(q.katana.matrix, 2).normalize(); maxGap = Math.max(maxGap, t.right.distanceTo(katanaOrigin(q).addScaledVector(edge, -0.016))); }
      const sayaNow = new THREE.Vector3().setFromMatrixColumn(q.saya.matrix, 1).normalize();
      const mouthNow = new THREE.Vector3().setFromMatrixPosition(q.saya.matrix);
      const ax = katanaAxis(q);
      if (ax.dot(sayaNow) > 0.9999) {
        // while sliding: the katana's base is on the saya's axis, behind the mouth (outside the scabbard)
        const rel = katanaOrigin(q).sub(mouthNow);
        const along = rel.dot(sayaNow); minAlong = Math.min(minAlong, along);
        maxOffAxis = Math.max(maxOffAxis, rel.addScaledVector(sayaNow, -along).length());
        if (along + BLADE_BASE + BLADE_LEN < 0) cleared = true;   // the tip has come out of the mouth
      }
    });
    expect(maxOffAxis).toBeLessThan(1e-3);
    expect(cleared).toBe(true);
    expect(maxGap).toBeLessThan(0.01);
    expect(w.kState).toBe('ready');
  });

  it('in the guard: tip up and forward, edge facing forward/down, edge exactly perpendicular to the blade', () => {
    const w = mk(); w.give('katana'); step(w, 0.8);
    const { b, e } = frameOf(w);
    expect(b.y).toBeGreaterThan(0.6); expect(b.z).toBeLessThan(-0.3);
    expect(e.dot(new THREE.Vector3(0, -0.5, -0.86))).toBeGreaterThan(0.9);
    expect(Math.abs(b.dot(e))).toBeLessThan(1e-6);
  });

  it('every cut leads with the edge: at the strike the blade moves the way the edge faces', () => {
    const w = mk(); w.give('katana'); step(w, 0.8);
    for (let cutI = 0; cutI < 3; cutI++) {
      w.use();
      let checked = false;
      for (let t = 0; t < 0.6; t += 1 / 120) {
        const before = frameOf(w);
        const tipBefore = before.g.clone().addScaledVector(before.b, 0.7);
        const ev = w.update(1 / 120, ctx, null);
        const after = frameOf(w);
        const tipAfter = after.g.clone().addScaledVector(after.b, 0.7);
        if (ev && ev !== 'throw') { expect(tipAfter.sub(tipBefore).normalize().dot(after.e)).toBeGreaterThan(0.5); checked = true; }
      }
      expect(checked).toBe(true);
    }
  });

  it('the grip is derived from the handle: palm toward it, fingers across it, both hands within reach', () => {
    const w = mk(); w.give('katana'); step(w, 0.8);
    const t = w.handTargets()!;
    expect(Math.abs(t.palm!.dot(t.blade))).toBeLessThan(1e-6);
    expect(Math.abs(t.fingers!.dot(t.blade))).toBeLessThan(1e-6);
    expect(t.left).not.toBeNull();
    expect(t.right.distanceTo(new THREE.Vector3(0.19, -0.25, 0.13))).toBeLessThanOrEqual(0.6001);
    expect(t.left!.distanceTo(new THREE.Vector3(-0.19, -0.25, 0.13))).toBeLessThanOrEqual(0.6001);
  });

  it('sheathes: the tip meets the mouth on the saya axis and slides home; switching away sheathes first', () => {
    const w = mk(); w.give('katana'); w.give('pipe'); step(w, 0.8);
    expect(w.kState).toBe('ready');
    w.select(1);                                  // switch to the pipe: the katana goes away first
    expect(w.kState).toBe('sheathing');
    let slid = false;
    step(w, 0.75, (q) => { if (q.kState === 'sheathing' && katanaAxis(q).dot(new THREE.Vector3().setFromMatrixColumn(q.saya.matrix, 1).normalize()) > 0.9999) slid = true; });
    expect(slid).toBe(true);
    expect(w.kState).toBe('sheathed');
    expect(w.held?.kind).toBe('pipe');
    expect(katanaAxis(w).dot(sayaAxis)).toBeGreaterThan(0.9999);   // home in the saya on the hip
  });
});
