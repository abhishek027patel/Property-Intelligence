/**
 * Draws a scene with three.js. Nothing here decides where things go: that is scene.ts. It draws only when something
 * changed or the camera moves, joins an item's shapes into a few meshes and uses one shadow light, so a phone can keep
 * up. No textures, files or workers are loaded, so the Studio's security policy needs no exceptions.
 */
import {
  ACESFilmicToneMapping, AmbientLight, Box3, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DataTexture, DirectionalLight, Group, LineBasicMaterial, LineSegments, EdgesGeometry, LinearFilter, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, Scene as World, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Surface } from "./furniture.ts";
import type { Block, Face, Scene } from "./scene.ts";

const BLUE = "#3B82F6", NIGHT = "#0A0A0A", SKY = "#C3D9E8";
const OUT: Record<Exclude<Face, null>, [number, number]> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
type Moved = { x: number; z: number; turn: number };
type Thing = { group: Group; key: string; to: Moved; from: Moved | null; since: number; fresh: boolean };
type Flight = { from: [Vector3, Vector3, number]; to: [Vector3, Vector3, number]; since: number };
const ease = (t: number) => 1 - (1 - t) ** 3;

function geometryOf(b: Block): BufferGeometry {
  let g: BufferGeometry;
  if (b.shape === "soft") g = new RoundedBoxGeometry(b.w, b.h, b.d, 2, Math.min(0.05, Math.min(b.w, b.h, b.d) * 0.35));
  else if (b.shape === "tube") g = new CylinderGeometry(0.5, 0.5, 1, 24).scale(b.w, b.h, b.d);
  else if (b.shape === "ball") g = new SphereGeometry(0.5, 24, 16).scale(b.w, b.h, b.d);
  else g = new BoxGeometry(b.w, b.h, b.d);
  if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; }
  g.deleteAttribute("uv");
  g.translate(b.x, b.y, b.z);
  const n = g.getAttribute("position").count, c = new Color(b.colour), colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  return g.setAttribute("color", new BufferAttribute(colours, 3));
}

/** The soft dark edge where something meets the floor: a square that fades out over its outer quarter. */
function softSquare(): DataTexture {
  const n = 64, px = new Uint8Array(n * n * 4), fade = (i: number) => Math.min(1, Math.min(i + 0.5, n - i - 0.5) / (n * 0.25));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = fade(x) * fade(y); px[(y * n + x) * 4 + 3] = Math.round(255 * a * a * (3 - 2 * a)); }
  const t = new DataTexture(px, n, n);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export type DrawOptions = { onSelect: (id: string | null) => void; /** The device took 3D away while it was in use. */ onLost: () => void; still: boolean };

export class HomeDrawing {
  private readonly renderer: WebGLRenderer;
  private readonly world = new World();
  private readonly camera = new PerspectiveCamera(45, 1, 0.05, 400);
  private readonly controls: OrbitControls;
  private readonly sun = new DirectionalLight("#FFF3E2", 2.6);
  private readonly fill = new AmbientLight("#FFFFFF", 0.12);
  private readonly ground: Mesh;
  private readonly home = new Group();
  private readonly ceilings = new Group();
  private readonly things = new Map<string, Thing>();
  private readonly materials: Record<Surface, MeshStandardMaterial>;
  /** Walls in the way of the camera are not drawn, but still cast their shadow. */
  private readonly unseen = new MeshStandardMaterial({ colorWrite: false, depthWrite: false });
  private readonly contact = new MeshBasicMaterial({ map: softSquare(), transparent: true, opacity: 0.36, depthWrite: false });
  private readonly sides: { face: Face; mesh: Mesh; material: Material }[] = [];
  private readonly resize: ResizeObserver;
  private readonly down = new Vector2();
  private outline: LineSegments | null = null;
  private scene: Scene | null = null;
  private shell = "";
  private roof = false;
  private room: string | null = null;
  private selected: string | null = null;
  private flight: Flight | null = null;
  private frame = 0;
  private active = false;

  /** Throws when the device cannot draw 3D. */
  constructor(private readonly host: HTMLElement, private readonly options: DrawOptions) {
    this.renderer = new WebGLRenderer({ antialias: true });
    const { renderer, world, sun } = this, el = renderer.domElement;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const maker = new PMREMGenerator(renderer), light = new RoomEnvironment();
    world.environment = maker.fromScene(light, 0.04).texture;
    world.environmentIntensity = 0.42;
    light.dispose(); maker.dispose();
    const paint = (roughness: number, metalness = 0) => new MeshStandardMaterial({ vertexColors: true, roughness, metalness });
    this.materials = { matte: paint(0.72), fabric: paint(0.95), gloss: paint(0.22), metal: paint(0.32, 0.75), glass: new MeshStandardMaterial({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }) };
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.03;
    sun.shadow.bias = -0.0004;
    this.ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#7E8E78", roughness: 1 }));
    this.ground.position.y = -0.35;
    world.add(sun, sun.target, this.fill, this.ground, this.home, this.ceilings);

    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = false;
    this.controls.addEventListener("change", () => this.draw());
    // Scrolling the page past the picture must not zoom it: a plain scroll zooms only once the picture is in use.
    // A pinch on a trackpad arrives as ctrl + wheel and always zooms.
    host.addEventListener("wheel", this.onWheel, { capture: true, passive: false });
    host.addEventListener("pointerleave", this.onLeave);
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("webglcontextlost", this.onLost);
    host.append(el);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
  }

  private readonly onWheel = (e: WheelEvent) => {
    const zoom = e.ctrlKey || this.active;
    this.controls.enableZoom = zoom && !this.room;
    if (zoom && this.room) { e.preventDefault(); this.widen(e.deltaY * (e.ctrlKey ? 0.25 : 0.03)); }
  };
  private readonly onLeave = (e: PointerEvent) => { if (e.pointerType === "mouse") this.active = false; };
  private readonly onLost = (e: Event) => { e.preventDefault(); this.options.onLost(); };
  private readonly onDown = (e: PointerEvent) => { this.active = true; this.controls.enableZoom = !this.room; this.flight = null; this.down.set(e.clientX, e.clientY); };
  private readonly onUp = (e: PointerEvent) => {
    if (e.button !== 0 || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) return;
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new Raycaster();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const seen = [...this.sides.filter((s) => s.mesh.material !== this.unseen && s.material !== this.materials.glass).map((s) => s.mesh), ...(this.ceilings.visible ? this.ceilings.children : []), ...[...this.things.values()].map((t) => t.group)];
    let hit: Object3D | null = ray.intersectObjects(seen, true)[0]?.object ?? null;
    while (hit && !hit.userData.item) hit = hit.parent;
    const id = (hit?.userData.item as string | undefined) ?? null;
    this.options.onSelect(id === this.selected ? null : id);
  };

  private meshes(blocks: Block[]): Mesh[] {
    const by = new Map<Surface, BufferGeometry[]>();
    for (const b of blocks) by.set(b.surface, [...(by.get(b.surface) ?? []), geometryOf(b)]);
    return [...by].map(([surface, parts]) => {
      const mesh = new Mesh(mergeGeometries(parts), this.materials[surface]);
      parts.forEach((g) => g.dispose());
      mesh.castShadow = surface !== "glass";
      mesh.receiveShadow = surface !== "glass";
      return mesh;
    });
  }
  private shadowUnder(blocks: Block[]): Mesh {
    const low = blocks.filter((b) => b.y - b.h / 2 < 0.2), w = Math.max(...low.map((b) => Math.abs(b.x) + b.w / 2)) * 2, d = Math.max(...low.map((b) => Math.abs(b.z) + b.d / 2)) * 2;
    const mesh = new Mesh(new PlaneGeometry(w + 0.35, d + 0.35).rotateX(-Math.PI / 2), this.contact);
    mesh.position.y = 0.004;
    mesh.userData.under = true;
    return mesh;
  }
  private clear(group: Group) {
    for (const c of [...group.children]) { if (c instanceof Mesh) (c.geometry as BufferGeometry).dispose(); group.remove(c); }
  }

  /** Shows a design. Items that changed since the last one move or grow into place; the camera stays where it is. */
  show(scene: Scene) {
    const first = !this.scene, shell = JSON.stringify([scene.rooms, scene.walls, scene.openings]);
    this.scene = scene;
    const moving = !first && !this.options.still, now = performance.now();
    if (shell !== this.shell) {
      this.shell = shell;
      this.clear(this.home); this.clear(this.ceilings);
      this.sides.length = 0;
      this.home.add(...this.meshes(scene.rooms.map((r) => r.floor)));
      this.ceilings.add(...this.meshes(scene.rooms.flatMap((r) => r.ceiling ?? [])));
      for (const face of ["N", "E", "S", "W", null] as Face[])
        for (const mesh of this.meshes([...scene.walls, ...scene.openings].filter((w) => w.face === face).map((w) => w.block))) { this.sides.push({ face, mesh, material: mesh.material as Material }); this.home.add(mesh); }
      const { x, z, width, depth, height } = scene.bounds, r = Math.hypot(width, depth, height) / 2 + 1, cam = this.sun.shadow.camera;
      this.sun.target.position.set(x, 0, z);
      this.sun.position.set(x - r * 0.7, r * 2, z + r * 0.9);
      Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 4 });
      cam.updateProjectionMatrix();
    }
    for (const [id, t] of this.things) if (!scene.items.some((i) => i.id === id)) { this.clear(t.group); this.world.remove(t.group); this.things.delete(id); }
    for (const i of scene.items) {
      const to = { x: i.x, z: i.z, turn: i.turn }, was = this.things.get(i.id);
      const t = was ?? { group: new Group(), key: "", to, from: null, since: 0, fresh: true };
      if (!was) { t.group.userData.item = i.id; this.world.add(t.group); this.things.set(i.id, t); }
      const changed = t.key !== i.key, moved = t.to.x !== to.x || t.to.z !== to.z || t.to.turn !== to.turn;
      if (changed) { this.clear(t.group); t.group.add(...this.meshes(i.blocks), this.shadowUnder(i.blocks)); }
      if (moving && (!was || moved)) { t.from = { x: t.group.position.x, z: t.group.position.z, turn: t.group.rotation.y }; t.fresh = !was; t.since = now; }
      t.key = i.key; t.to = to;
      if (!t.from) this.place(t, 1);
    }
    this.renderer.shadowMap.needsUpdate = true;
    // A room that is no longer there cannot be stood in.
    if (this.room && !scene.rooms.some((r) => r.id === this.room)) this.room = null;
    if (first) this.look(false);
    this.mark();
    this.draw();
  }

  private place(t: Thing, at: number) {
    const k = ease(at), f = t.fresh || !t.from ? t.to : t.from;
    // The short way round.
    const turn = MathUtils.euclideanModulo(t.to.turn - f.turn + Math.PI, 2 * Math.PI) - Math.PI;
    t.group.position.set(f.x + (t.to.x - f.x) * k, 0, f.z + (t.to.z - f.z) * k);
    t.group.rotation.y = at === 1 ? t.to.turn : f.turn + turn * k;
    t.group.scale.setScalar(t.fresh && t.from ? 0.6 + 0.4 * k : 1);
    if (at === 1) { t.from = null; t.fresh = false; }
  }

  select(id: string | null) { this.selected = id; this.mark(); this.draw(); }
  private mark() {
    if (this.outline) { this.outline.removeFromParent(); this.outline.geometry.dispose(); (this.outline.material as Material).dispose(); this.outline = null; }
    const t = this.selected ? this.things.get(this.selected) : null;
    if (!t) return;
    const box = new Box3();
    for (const c of t.group.children) if (c instanceof Mesh && !c.userData.under) { const g = c.geometry as BufferGeometry; g.computeBoundingBox(); box.union(g.boundingBox!); }
    const size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3()), solid = new BoxGeometry(size.x + 0.03, size.y + 0.03, size.z + 0.03);
    this.outline = new LineSegments(new EdgesGeometry(solid), new LineBasicMaterial({ color: BLUE, depthTest: false }));
    solid.dispose();
    this.outline.position.copy(mid);
    this.outline.renderOrder = 10;
    t.group.add(this.outline);
  }

  /** The whole home, or standing in one of its rooms. */
  goTo(room: string | null) { this.room = room; this.look(!this.options.still); }
  /** With the roof on you look at the house from the garden, without it down into the rooms. */
  setRoof(on: boolean) { this.roof = on; this.look(!this.options.still); }

  private look(fly: boolean) {
    const s = this.scene;
    if (!s) return;
    const r = s.rooms.find((x) => x.id === this.room), c = this.controls;
    let eye: Vector3, at: Vector3, fov = 45;
    if (r) {
      eye = new Vector3(r.stand.x, r.stand.y, r.stand.z);
      // The camera turns around a point just in front of it, which is how it looks around instead of circling the room.
      at = eye.clone().add(new Vector3(r.look.x, r.look.y, r.look.z).sub(eye).setLength(0.01));
      fov = this.camera.aspect < 1 ? 74 : 56;
    } else {
      const { x, z, width, depth, height } = s.bounds, half = Math.hypot(width, depth, height) / 2, v = MathUtils.degToRad(fov / 2), h = Math.atan(Math.tan(v) * this.camera.aspect);
      at = new Vector3(x, height * 0.25, z);
      eye = at.clone().add((this.roof ? new Vector3(0.8, 0.5, 1) : new Vector3(0.38, 1.5, 0.72)).setLength((half / Math.sin(Math.min(v, h))) * (this.camera.aspect < 1 ? 1.02 : 0.92)));
    }
    Object.assign(c, r
      ? { minDistance: 0, maxDistance: 1, minPolarAngle: 0.5, maxPolarAngle: 2.5, rotateSpeed: -0.4, enablePan: false, enableZoom: false }
      : { minDistance: 1.5, maxDistance: Math.max(s.bounds.width, s.bounds.depth) * 5, minPolarAngle: 0, maxPolarAngle: 1.5, rotateSpeed: 0.8, enablePan: true, enableZoom: true });
    this.renderer.shadowMap.needsUpdate = true;
    if (fly) this.flight = { from: [this.camera.position.clone(), c.target.clone(), this.camera.fov], to: [eye, at, fov], since: performance.now() };
    else { this.flight = null; this.aim(eye, at, fov); }
    this.draw();
  }
  private aim(eye: Vector3, at: Vector3, fov: number) {
    this.camera.position.copy(eye);
    this.controls.target.copy(at);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(at);
  }

  /** For the buttons: a step round, in radians, and a step closer (above 0) or away. */
  turn(by: number) {
    this.flight = null;
    const c = this.controls, up = new Vector3(0, 1, 0);
    if (this.room) c.target.copy(this.camera.position.clone().add(c.target.clone().sub(this.camera.position).applyAxisAngle(up, by)));
    else this.camera.position.copy(c.target.clone().add(this.camera.position.clone().sub(c.target).applyAxisAngle(up, by)));
    c.update(); this.draw();
  }
  zoom(by: number) {
    this.flight = null;
    if (this.room) return this.widen(-by * 40);
    const c = this.controls, d = this.camera.position.clone().sub(c.target);
    this.camera.position.copy(c.target.clone().add(d.setLength(MathUtils.clamp(d.length() * (1 - by), c.minDistance, c.maxDistance))));
    c.update(); this.draw();
  }
  private widen(degrees: number) { this.camera.fov = MathUtils.clamp(this.camera.fov + degrees, 30, 90); this.camera.updateProjectionMatrix(); this.draw(); }

  private fit() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    const before = this.camera.aspect;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // The first size, or a phone turned round: frame the view again.
    if ((before < 1) !== (w / h < 1) || before === 1) this.look(false);
    this.paint(performance.now());
  }

  private draw() { this.frame ||= requestAnimationFrame((t) => { this.frame = 0; this.paint(t); }); }
  private paint(now: number) {
    if (!this.scene) return;
    let busy = false;
    for (const t of this.things.values()) if (t.from) { const at = Math.min(1, Math.max(0, now - t.since) / 450); this.place(t, at); this.renderer.shadowMap.needsUpdate = true; busy ||= at < 1; }
    if (this.flight) {
      const { from, to, since } = this.flight, at = Math.min(1, Math.max(0, now - since) / 900), k = at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2;
      if (at === 1) this.flight = null; else busy = true;
      // The target runs ahead, so the camera always looks forward on its way in.
      this.aim(from[0].clone().lerp(to[0], k), from[1].clone().lerp(to[1], k), from[2] + (to[2] - from[2]) * k);
    }
    const inside = !!this.room && !this.flight, covered = inside || (this.roof && !this.room), d = this.camera.position.clone().sub(this.controls.target).setY(0).normalize();
    if (this.ceilings.visible !== covered) { this.ceilings.visible = covered; this.renderer.shadowMap.needsUpdate = true; }
    this.ground.visible = covered;
    this.world.background = new Color(covered ? SKY : NIGHT);
    this.fill.intensity = inside ? 0.85 : 0.12;
    for (const s of this.sides) s.mesh.material = !covered && s.face && OUT[s.face][0] * d.x + OUT[s.face][1] * d.z > 0.2 ? this.unseen : s.material;
    this.renderer.render(this.world, this.camera);
    if (busy) this.draw();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.host.removeEventListener("wheel", this.onWheel, { capture: true });
    this.host.removeEventListener("pointerleave", this.onLeave);
    const el = this.renderer.domElement;
    el.removeEventListener("webglcontextlost", this.onLost);
    this.controls.dispose();
    this.world.traverse((o) => { if (o instanceof Mesh || o instanceof LineSegments) (o.geometry as BufferGeometry).dispose(); });
    for (const m of [...Object.values(this.materials), this.unseen, this.contact, this.ground.material as Material]) m.dispose();
    this.contact.map?.dispose();
    this.world.environment?.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }
}
