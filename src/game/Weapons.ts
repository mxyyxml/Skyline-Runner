/**
 * Inventory (two slots), held-weapon animation and thrown flares.
 *
 * The animation works in view space: each pose is a grip position (where the right hand holds the
 * handle) and a blade direction. Poses blend for idle (breathing), running (gait sway, then a
 * low "runner's carry" at sprint), the draw when you switch, and swings built from wind-up ->
 * strike -> follow-through -> recover keyframes. The body's arm IK reaches for the grip and the
 * weapon is attached to where the hand actually lands, so they never separate. Damage happens at
 * the strike frame, not on the button press.
 */
import * as THREE from 'three';
import type { CollisionWorld } from '../physics/collision';
import type { Horde } from './Infected';
import { buildKatana, buildSaya, BLADE_BASE, BLADE_LEN, GRIP_LEFT } from './Katana';

export type ItemKind = 'katana' | 'pipe' | 'flares';
export interface Item { kind: ItemKind; count: number }
type MeleeKind = 'katana' | 'pipe';
type Spec = { range: number; arc: number; dmg: number; push: number; floor: boolean; tankStagger: boolean };
export const SPECS: Record<MeleeKind, Spec & { dur: number; impact: number; name: string }> = {
  katana: { name: 'Katana', range: 2.7, arc: 0.2, dmg: 2, push: 3, floor: false, tankStagger: true, dur: 0.46, impact: 0.42 },
  pipe: { name: 'Steel pipe', range: 2.4, arc: 0.45, dmg: 1, push: 11, floor: true, tankStagger: true, dur: 0.66, impact: 0.5 },
};
export const ITEM_NAME: Record<ItemKind, string> = { katana: 'Katana', pipe: 'Steel pipe', flares: 'Flares' };

// ---- poses (view space: x right, y up, -z forward) --------------------------------------------
// A pose is the grip point and the weapon's full orientation: model +Y = toward the tip, +Z = the
// cutting edge (see Katana.ts). Both are needed: a direction alone leaves the edge spinning freely.
type Pose = { g: THREE.Vector3; q: THREE.Quaternion };
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
function frame(b: THREE.Vector3, e: THREE.Vector3, out = new THREE.Quaternion()) {
  _y.copy(b).normalize();
  _z.copy(e).addScaledVector(_y, -e.dot(_y)).normalize();    // edge made exactly perpendicular to the blade
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const P = (g: THREE.Vector3, b: THREE.Vector3, e: THREE.Vector3): Pose => ({ g, q: frame(b, e) });
/** a swing [wind-up, mid, end]: each key's edge faces the way the blade tip is travelling there, so the edge leads the cut */
function cut(pts: [THREE.Vector3, THREE.Vector3][]): Pose[] {
  const tip = pts.map(([g, b]) => g.clone().addScaledVector(b.clone().normalize(), 0.7));
  const dirs = [tip[1].clone().sub(tip[0]), tip[2].clone().sub(tip[0]), tip[2].clone().sub(tip[1])];
  return pts.map(([g, b], i) => P(g, b, dirs[i]));
}
// all grips sit within arm's reach of the shoulders (view space ~(±0.19, -0.25, 0.13), arm ~0.6 m)
const POSES: Record<ItemKind, { idle: Pose; run: Pose; draw: Pose; swings: Pose[][] }> = {
  katana: {
    idle: P(v3(0.14, -0.21, -0.42), v3(-0.2, 0.84, -0.5), v3(0, -0.5, -0.86)),   // chudan guard: tip up toward the eyes, edge down-forward
    run: P(v3(0.2, -0.4, -0.3), v3(0.05, 0.2, -0.98), v3(0, -1, 0)),           // sprint: low ready, tip forward, edge down
    draw: P(v3(0.1, -0.3, -0.36), v3(-0.12, 0.82, -0.56), v3(0, -0.5, -0.86)), // (the katana draws from its sheath instead)
    swings: [
      cut([[v3(0.2, -0.12, -0.3), v3(0.45, 0.8, 0.4)], [v3(0.06, -0.22, -0.4), v3(-0.55, 0.45, -0.7)], [v3(-0.06, -0.3, -0.36), v3(-0.9, -0.25, -0.35)]]),  // kesa-giri: high right -> low left
      cut([[v3(0.0, -0.12, -0.3), v3(-0.55, 0.75, 0.35)], [v3(0.08, -0.22, -0.4), v3(0.55, 0.45, -0.7)], [v3(0.22, -0.32, -0.34), v3(0.9, -0.25, -0.35)]]),  // gyaku-kesa: high left -> low right
      cut([[v3(0.24, -0.24, -0.28), v3(0.9, 0.2, 0.35)], [v3(0.08, -0.25, -0.42), v3(-0.45, 0.15, -0.88)], [v3(-0.08, -0.27, -0.36), v3(-0.95, 0.1, -0.3)]]),  // yoko: flat cut
    ],
  },
  pipe: {
    idle: P(v3(0.22, -0.32, -0.32), v3(0.05, 0.9, -0.4), v3(0, -0.4, -0.9)),
    run: P(v3(0.22, -0.17, -0.2), v3(0.15, 0.22, 0.96), v3(0, 1, 0)),         // resting on the shoulder
    draw: P(v3(0.28, -0.7, -0.1), v3(0.4, 0.3, 0.85), v3(0, 0, -1)),
    swings: [
      cut([[v3(0.2, -0.06, -0.22), v3(0.15, 0.55, 0.8)], [v3(0.14, -0.16, -0.4), v3(0.05, 0.75, -0.65)], [v3(0.08, -0.38, -0.36), v3(0, -0.5, -0.85)]]),  // overhead smash
      cut([[v3(0.36, -0.22, -0.22), v3(0.8, 0.45, 0.35)], [v3(0.12, -0.26, -0.42), v3(-0.4, 0.35, -0.85)], [v3(-0.04, -0.3, -0.34), v3(-0.9, 0.15, -0.4)]]), // side swing
    ],
  },
  flares: {
    idle: P(v3(0.22, -0.32, -0.32), v3(0.2, 0.9, -0.3), v3(0, 0, -1)),
    run: P(v3(0.22, -0.36, -0.26), v3(0.3, 0.8, 0.2), v3(0, 0, -1)),
    draw: P(v3(0.28, -0.7, -0.12), v3(0.3, 0.8, 0.3), v3(0, 0, -1)),
    swings: [cut([[v3(0.3, -0.08, -0.16), v3(0.3, 0.9, 0.4)], [v3(0.2, -0.12, -0.36), v3(0.1, 0.7, -0.6)], [v3(0.08, -0.2, -0.44), v3(0, 0.4, -0.9)]])],  // throw
  },
};
const SHOULDER_R = new THREE.Vector3(0.19, -0.25, 0.13), SHOULDER_L = new THREE.Vector3(-0.19, -0.25, 0.13), REACH = 0.6;
/** keep a hand target where the arm can actually get to, so the weapon never parts from the hand */
function reach(p: THREE.Vector3, shoulder: THREE.Vector3) {
  const d = p.clone().sub(shoulder), l = d.length();
  return l > REACH ? shoulder.clone().addScaledVector(d, REACH / l) : p;
}
const ease = (t: number) => t * t * (3 - 2 * t);
const easeOutBack = (t: number) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
function blend(a: Pose, b: Pose, t: number, out: Pose) {
  out.g.copy(a.g).lerp(b.g, t);
  out.q.copy(a.q).slerp(b.q, t);
  return out;
}
const pose = (): Pose => ({ g: new THREE.Vector3(), q: new THREE.Quaternion() });

/** katana lifecycle: in the saya on the hip, drawing out of it, in hand, or going back in */
export type KatanaState = 'sheathed' | 'drawing' | 'ready' | 'sheathing';
const DRAW_T = 0.62, SHEATH_T = 0.7, FAST_SHEATH_T = 0.32;
const SAYA_BIKI = 0.45;                  // the scabbard slides back this far while the right hand draws forward
// during a draw/sheathe the hips turn and the left hand lifts the koiguchi: the saya comes up and back
// by this much (view space) so the handle and the clearing point stay inside the right arm's reach
const PRESENT = new THREE.Vector3(0, 0.1, 0.1);
const PULL = BLADE_LEN + 0.02 - SAYA_BIKI; // what the hand itself travels to clear the blade

export class Weapons {
  slots: (Item | null)[] = [null, null];
  active = 0;
  private swingT = -1; private swingI = 0; private swingKind: ItemKind = 'katana'; private struck = false;
  private drawT = 1;
  private pose: Pose = pose();
  private runBlend = 0; private t = 0;
  private view = new THREE.Group();
  private models: Record<'pipe' | 'flares', THREE.Object3D>;
  /** the katana and its saya live in the world: in the hand, or in the saya on the hip */
  readonly katana = buildKatana();
  readonly saya = buildSaya();
  kState: KatanaState = 'sheathed';
  private kT = 0; private kDur = DRAW_T;
  private sayaWorld = new THREE.Matrix4();        // saya frame on the hip, from the body (world)
  private camWorld = new THREE.Matrix4(); private camInv = new THREE.Matrix4();
  private biki = 0;                               // current saya-biki (scabbard drawn back along its axis)
  private present = 0;                            // 0..1 how far the saya is presented for a draw/sheathe
  private katanaView: Pose | null = null;         // when set, the katana is placed exactly here (drawing / sheathing)
  private pendingSelect = -1;                     // switching away from a drawn katana: sheathe first
  private leftOnSaya = false;
  private flare: { mesh: THREE.Mesh; light: THREE.PointLight; vel: THREE.Vector3; landed: boolean; t: number } | null = null;

  constructor(private scene: THREE.Scene, private camera: THREE.Camera, private world: CollisionWorld) {
    const black = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.7 });
    // pipe and flare are built with the grip at the origin and their length along +Y
    const pipe = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.78, 12), new THREE.MeshStandardMaterial({ color: 0x6b6e72, metalness: 0.9, roughness: 0.45 }));
    tube.position.y = 0.3;
    pipe.add(tube, new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 12), black));
    const flare = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xc01a14, roughness: 0.5 }));
    stick.position.y = 0.06;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.03, 8), black); cap.position.y = 0.18;
    flare.add(stick, cap);
    this.models = { pipe, flares: flare };
    for (const m of Object.values(this.models)) { m.visible = false; this.view.add(m); }
    camera.add(this.view);
    for (const o of [this.katana, this.saya]) { o.matrixAutoUpdate = false; o.visible = false; scene.add(o); }
  }

  // ---- inventory --------------------------------------------------------------------------------
  get held(): Item | null { return this.slots[this.active]; }
  get hasKatana() { return this.slots.some((s) => s?.kind === 'katana'); }
  /** the katana is in hand and usable (not sheathed, not mid-draw) */
  get katanaOut() { return this.held?.kind === 'katana' && this.kState === 'ready'; }
  reset() { this.slots = [null, null]; this.active = 0; this.swingT = -1; this.kState = 'sheathed'; this.katanaView = null; this.pendingSelect = -1; this.removeFlare(); }
  /** pick something up: flares stack; else an empty slot (preferring the hand); else swap with the hand. Returns what was dropped. */
  give(kind: ItemKind, count = kind === 'flares' ? 3 : 1): Item | null {
    const stack = this.slots.find((s) => s?.kind === 'flares');
    if (kind === 'flares' && stack) { stack.count += count; return null; }
    const free = this.slots[this.active] ? this.slots.findIndex((s) => !s) : this.active;
    const item = { kind, count };
    if (free >= 0) { this.slots[free] = item; if (free === this.active) this.onSelected(); return null; }
    const dropped = this.slots[this.active];
    if (dropped?.kind === 'katana') { this.kState = 'sheathed'; this.katanaView = null; }
    this.slots[this.active] = item; this.swingT = -1; this.onSelected();
    return dropped;
  }
  /** 1 / 2: switch slots. A drawn katana goes back into its saya before the other item comes out. */
  select(i: number) {
    if (i === this.active) { if (this.held?.kind === 'katana') this.kState === 'ready' ? this.sheathe() : this.draw(); return; }
    if (this.held?.kind === 'katana' && this.kState !== 'sheathed') { this.pendingSelect = i; this.sheathe(); return; }
    this.active = i; this.swingT = -1; this.onSelected();
  }
  private onSelected() { if (this.held?.kind === 'katana') this.draw(); else this.drawT = 0; }
  draw() { if (this.kState === 'sheathed') { this.kState = 'drawing'; this.kT = 0; this.kDur = DRAW_T; this.swingT = -1; } }
  /** put the katana away; `fast` for when the hands are suddenly needed (a climb, a grab, the grapple) */
  sheathe(fast = false) {
    if (this.kState === 'ready' || this.kState === 'drawing') { this.kState = 'sheathing'; this.kT = 0; this.kDur = fast ? FAST_SHEATH_T : SHEATH_T; this.swingT = -1; }
  }
  get label() { return this.slots.map((s, i) => `${i === this.active ? '▸' : ' '}${i + 1} ${s ? ITEM_NAME[s.kind] + (s.kind === 'flares' ? ` ×${s.count}` : '') : '—'}`).join('   '); }
  get busy() { return this.swingT >= 0 || this.drawT < 1 || this.kState === 'drawing' || this.kState === 'sheathing'; }

  /** F: swing / throw with what's in hand; a sheathed katana is drawn first. false = empty hand (caller kicks) */
  use(): boolean {
    const h = this.held;
    if (!h) return false;
    if (h.kind === 'katana' && this.kState === 'sheathed') { this.draw(); return true; }
    if (this.busy) return true;
    const sw = POSES[h.kind].swings;
    this.swingKind = h.kind; this.swingT = 0; this.struck = false; this.swingI = (this.swingI + 1) % sw.length;
    return true;
  }

  /** where the saya hangs this frame (world), and the camera (for view-space hand targets) */
  setFrames(sayaWorld: THREE.Matrix4, camWorld: THREE.Matrix4) {
    this.sayaWorld.copy(sayaWorld); this.camWorld.copy(camWorld); this.camInv.copy(camWorld).invert();
  }
  /** the saya frame in view space, slid back along its axis by `biki` */
  private sayaView(biki: number) {
    const lift = new THREE.Matrix4().makeTranslation(PRESENT.x * this.present, PRESENT.y * this.present, PRESENT.z * this.present);
    return lift.multiply(this.camInv).multiply(this.sayaWorld).multiply(new THREE.Matrix4().makeTranslation(0, biki, 0));
  }
  /**
   * The katana frame in view space when the hand has pulled it `pull` metres along the saya's axis
   * (measured from the saya at rest; the saya itself slides back by biki, so the two add up).
   */
  private inSaya(pull: number): Pose {
    const m = this.sayaView(0).multiply(new THREE.Matrix4().makeTranslation(0, -BLADE_BASE - pull, 0));
    const p = pose(); m.decompose(p.g, p.q, new THREE.Vector3());
    return p;
  }

  /**
   * Advance the animation. Returns the melee spec at the exact strike frame of a swing (the caller
   * applies the hit), or 'throw' at the release frame of a flare throw.
   */
  update(dt: number, c: { speed: number; gait: number; airborne: boolean; eye: THREE.Vector3; look: THREE.Vector3 }, horde: Horde | null): (Spec & { name: string }) | 'throw' | null {
    this.t += dt;
    this.drawT = Math.min(1, this.drawT + dt / 0.35);
    this.updateFlare(dt, horde);
    this.katanaView = null; this.leftOnSaya = false; this.biki = 0; this.present = 0;
    const h = this.held;
    if (!h) { this.view.visible = false; return null; }
    const set = POSES[h.kind];
    // base: idle with breathing, blending to the run carry with speed; gait sway on top
    const run = clamp01((c.speed - 5.5) / 3);
    this.runBlend += (run - this.runBlend) * Math.min(1, dt * 6);
    const base = blend(set.idle, set.run, this.runBlend, pose());
    const moving = Math.min(1, c.speed / 4);
    base.g.y += Math.sin(this.t * 1.7) * 0.006 * (1 - moving) + (Math.abs(Math.sin(c.gait)) - 0.5) * 0.035 * moving;
    base.g.x += Math.cos(c.gait) * 0.022 * moving;
    if (c.airborne) { base.g.y += 0.05; base.g.z += 0.04; }
    let out = base, stiff = 28, event: (Spec & { name: string }) | 'throw' | null = null;
    if (h.kind === 'katana' && this.kState !== 'ready') {
      out = this.updateKatana(dt, base);
      stiff = 70;
    } else if (this.drawT < 1) {
      out = blend(set.draw, base, easeOutBack(this.drawT), pose()); stiff = 34;
    } else if (this.swingT >= 0) {
      const kind = this.swingKind, dur = kind === 'flares' ? 0.45 : SPECS[kind as MeleeKind].dur;
      const impact = kind === 'flares' ? 0.55 : SPECS[kind as MeleeKind].impact;
      this.swingT += dt / dur;
      const u = this.swingT, [wind, mid, end] = set.swings[this.swingI % set.swings.length];
      const tmp = pose();
      if (u < 0.3) out = blend(base, wind, ease(u / 0.3), tmp);                                   // wind-up (anticipation)
      else if (u < 0.42) out = blend(wind, mid, Math.pow((u - 0.3) / 0.12, 1.4), tmp);          // strike: accelerating
      else if (u < 0.56) out = blend(mid, end, 1 - Math.pow(1 - (u - 0.42) / 0.14, 2), tmp);   // follow-through: decelerating
      else if (u < 0.7) out = blend(end, end, 0, tmp);                                           // hold
      else out = blend(end, base, ease((u - 0.7) / 0.3), tmp);                                   // recover
      stiff = u > 0.28 && u < 0.6 ? 90 : 40;
      if (!this.struck && u >= impact) { this.struck = true; event = kind === 'flares' ? 'throw' : SPECS[kind as MeleeKind]; }
      if (u >= 1) this.swingT = -1;
    }
    this.pose.g.copy(out.g); this.pose.q.copy(out.q);
    this.stiff = stiff;
    if (event === 'throw') this.throwFlare(c.eye, c.look);
    return event;
  }

  /**
   * Draw: reach for the handle, the left hand takes the saya at the mouth, the right hand pulls the
   * blade forward along the saya's axis while the saya slides back (saya-biki) until the tip clears,
   * then the blade swings up into the guard. Sheathing runs the same path the other way: bring the
   * tip to the mouth along the saya's axis, slide it home, let go. The blade really travels through
   * the mouth: its frame is the saya's, offset along the saya's own axis.
   */
  private updateKatana(dt: number, guard: Pose): Pose {
    this.kT += dt / this.kDur;
    const u = clamp01(this.kT);
    if (this.kState === 'sheathed') {
      this.katanaView = this.inSaya(0);
      return this.katanaView;
    }
    if (this.kState === 'drawing') {
      const reachEnd = 0.24, pullEnd = 0.72;
      if (u < reachEnd) {                               // reach: the hand goes to the handle (blade still home)
        this.present = ease(u / reachEnd);
        this.katanaView = this.inSaya(0); this.leftOnSaya = u > 0.08;
        if (this.kT >= 1) this.kState = 'ready';
        return this.katanaView;
      }
      if (u < pullEnd) {                                // pull: blade out along the saya axis, saya drawn back
        const k = ease((u - reachEnd) / (pullEnd - reachEnd));
        this.biki = SAYA_BIKI * k; this.present = 1;
        this.katanaView = this.inSaya(PULL * k); this.leftOnSaya = true;
        return this.katanaView;
      }
      // free: from the clear position up into the guard
      this.present = 1;
      const free = this.inSaya(PULL);
      const k = ease((u - pullEnd) / (1 - pullEnd));
      this.biki = SAYA_BIKI * (1 - k); this.present = 1 - k;
      if (this.kT >= 1) { this.kState = 'ready'; return guard; }
      this.katanaView = blend(free, guard, k, pose());   // the katana follows the pose exactly; the hand is on it
      return this.katanaView;
    }
    // sheathing
    const fast = this.kDur === FAST_SHEATH_T;
    const alignEnd = fast ? 0.3 : 0.38, slideEnd = fast ? 0.85 : 0.82;
    if (u < alignEnd) {                                 // bring the tip to the mouth, aligned with the saya
      const k = ease(u / alignEnd);
      this.biki = SAYA_BIKI * k; this.present = k;
      this.katanaView = blend(this.pose, this.inSaya(PULL), k, pose()); // from wherever the blade is (even mid-swing)
      return this.katanaView;
    }
    if (u < slideEnd) {                                 // slide it home
      const k = ease((u - alignEnd) / (slideEnd - alignEnd));
      this.biki = SAYA_BIKI * (1 - k); this.present = 1;
      this.katanaView = this.inSaya(PULL * (1 - k)); this.leftOnSaya = true;
      return this.katanaView;
    }
    this.present = 1 - ease((u - slideEnd) / (1 - slideEnd)); // seated: let go, hips settle
    this.katanaView = this.inSaya(0);
    if (this.kT >= 1) {
      this.kState = 'sheathed';
      if (this.pendingSelect >= 0) { const i = this.pendingSelect; this.pendingSelect = -1; this.active = i; this.onSelected(); }
    }
    return this.katanaView;
  }

  stiff = 28;
  /**
   * Hand targets for the body (view space). Each hand is placed on the spine side of the handle,
   * palm toward the handle and fingers across it, so they wrap around it when curled: the grip is
   * derived from the weapon's frame, not guessed. The katana is two-handed (left hand lower on the
   * handle) except at a sprint and while the left hand holds the saya during a draw.
   * `force`: the hands are on the sword even during moves that normally use them (a fast sheathe).
   */
  handTargets() {
    const h = this.held;
    if (!h) return null;
    const kat = h.kind === 'katana';
    if (kat && this.kState === 'sheathed') return null;
    const q = this.pose.q;
    const blade = new THREE.Vector3(0, 1, 0).applyQuaternion(q), edge = new THREE.Vector3(0, 0, 1).applyQuaternion(q), flat = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const grip = this.pose.g.clone().addScaledVector(edge, -0.016);           // hand sits on the spine side of the handle
    const release = kat && this.kState === 'sheathing' && this.kT > 0.85;     // seated: the hand comes away
    if (release) return null;
    let left: THREE.Vector3 | null = null;
    if (kat && this.leftOnSaya) left = reach(new THREE.Vector3().setFromMatrixPosition(this.sayaView(this.biki).multiply(new THREE.Matrix4().makeTranslation(0, 0.03, 0))), SHOULDER_L); // holding the saya at the mouth
    else if (kat && this.kState === 'ready' && this.runBlend < 0.6 && this.swingT < 0.9) left = reach(grip.clone().addScaledVector(blade, GRIP_LEFT), SHOULDER_L);
    else if (kat && this.kState === 'ready' && this.swingT >= 0) left = reach(grip.clone().addScaledVector(blade, GRIP_LEFT), SHOULDER_L);
    return { right: reach(grip, SHOULDER_R), left, blade, palm: edge, fingers: flat, leftOnSaya: this.leftOnSaya, stiff: this.stiff, force: kat && this.kState !== 'ready' };
  }

  /**
   * Place the models. Drawing and sheathing put the katana exactly on the saya's axis (it is sliding
   * through the mouth); in hand it goes where the hand really is, with the pose's orientation, so it
   * never floats away from the fist. Sheathed, it sits in the saya on the hip.
   */
  attach(handView: THREE.Vector3, show: boolean) {
    const h = this.held;
    const kat = h?.kind === 'katana';
    this.view.visible = show && !!h && !kat;
    for (const [k, m] of Object.entries(this.models)) m.visible = !!h && k === h.kind;
    // the saya is worn whenever the katana is carried in either slot
    this.saya.visible = this.katana.visible = this.hasKatana;
    if (this.hasKatana) this.saya.matrix.copy(this.camWorld).multiply(this.sayaView(this.biki));
    if (this.hasKatana) {
      if (!kat || this.kState === 'sheathed' || !show) this.katana.matrix.copy(this.saya.matrix).multiply(new THREE.Matrix4().makeTranslation(0, -BLADE_BASE, 0));
      else if (this.katanaView) this.katana.matrix.copy(this.camWorld).multiply(new THREE.Matrix4().compose(this.katanaView.g, this.katanaView.q, new THREE.Vector3(1, 1, 1)));
      else {
        const edge = new THREE.Vector3(0, 0, 1).applyQuaternion(this.pose.q);
        const at = handView.clone().addScaledVector(edge, 0.016);                // the handle centre, inside the fist
        this.katana.matrix.copy(this.camWorld).multiply(new THREE.Matrix4().compose(at, this.pose.q, new THREE.Vector3(1, 1, 1)));
      }
    }
    if (!h || kat) return;
    const m = this.models[h.kind as 'pipe' | 'flares'];
    const edge = new THREE.Vector3(0, 0, 1).applyQuaternion(this.pose.q);
    m.position.copy(handView).addScaledVector(edge, 0.016);
    m.quaternion.copy(this.pose.q);
    if (h.kind === 'flares') m.visible = h.count > 0 && !(this.swingT > 0.55);
  }

  // ---- flares -----------------------------------------------------------------------------------
  private throwFlare(eye: THREE.Vector3, dir: THREE.Vector3) {
    const h = this.held;
    if (!h || h.kind !== 'flares' || h.count <= 0) return;
    if (--h.count === 0) this.slots[this.active] = null;
    this.removeFlare();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff2010, emissiveIntensity: 4 }));
    const light = new THREE.PointLight(0xff3a20, 8, 22, 1.6);
    mesh.add(light); mesh.position.copy(eye).addScaledVector(dir, 0.6);
    this.scene.add(mesh);
    this.flare = { mesh, light, vel: dir.clone().multiplyScalar(17).add(new THREE.Vector3(0, 3, 0)), landed: false, t: 0 };
  }
  private removeFlare() {
    if (!this.flare) return;
    const f = this.flare;
    this.scene.remove(f.mesh); f.light.dispose(); f.mesh.geometry.dispose(); (f.mesh.material as THREE.Material).dispose();
    this.flare = null;
  }
  private updateFlare(dt: number, horde: Horde | null) {
    const f = this.flare;
    if (!f) return;
    f.t += dt;
    f.light.intensity = 6 + Math.sin(f.t * 37) * 1.5 + Math.sin(f.t * 11) * 1.5; // flicker
    if (!f.landed) {
      f.vel.y -= 20 * dt;
      const step = f.vel.clone().multiplyScalar(dt), len = step.length();
      const hit = this.world.raycast(f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, step.x / len, step.y / len, step.z / len, len + 0.05);
      if (hit) {
        f.mesh.position.set(hit.x + hit.nx * 0.05, hit.y + hit.ny * 0.05, hit.z + hit.nz * 0.05);
        if (hit.ny > 0.6) { f.landed = true; f.mesh.rotation.z = Math.PI / 2; if (horde) horde.lure = { x: hit.x, y: hit.y, z: hit.z, t: 10 }; }
        else f.vel.set(hit.nx * 2, 0, hit.nz * 2); // off a wall: drop
      } else f.mesh.position.add(step);
      if (f.t > 4 && !f.landed) this.removeFlare();
    }
    if (f.t > 11) this.removeFlare();
  }
}
