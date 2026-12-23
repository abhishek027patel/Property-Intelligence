/**
 * Draws a scene with three.js. Nothing here decides where things go: that is scene.ts. It draws only when something
 * changed or the camera moves, joins an item's shapes into a few meshes and uses one shadow light, so a phone can keep
 * up. Floors, tiles and grain are pictures worked out here (patterns.ts); no files or workers are loaded, so the Studio's security policy needs no exceptions.
 */
import {
  ACESFilmicToneMapping, AmbientLight, Box3, BoxGeometry, BufferAttribute, Color, CylinderGeometry, DataTexture, EquirectangularReflectionMapping, DirectionalLight, Group, LineBasicMaterial, LineSegments, EdgesGeometry, LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, RedFormat, RepeatWrapping, Scene as World, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TimeOfDay } from "@pi/domain/design-lights";
import type { Surface } from "./furniture.ts";
import { readModel, type Model } from "./model.ts";
import { corner, lightAt, type RoomLight } from "./glow.ts";
import { drawFinish, drawTexture, hasPattern, pictureSize, type FullFinish, type Picture } from "./patterns.ts";
import { TIME_LOOK, type Block, type Face, type ItemModel, type Scene, type Sheet } from "./scene.ts";

const BLUE = "#3B82F6", NIGHT = "#0A0A0A";
const OUT: Record<Exclude<Face, null>, [number, number]> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
type Moved = { x: number; z: number; turn: number; up: number };
type Thing = { group: Group; key: string; lit: string; to: Moved; from: Moved | null; since: number; fresh: boolean; model: string | null };
type Flight = { from: [Vector3, Vector3, number]; to: [Vector3, Vector3, number]; since: number };
const ease = (t: number) => 1 - (1 - t) ** 3;

/** Where the grain or weave goes: straight onto each side, with wood grain along the longest edge. */
function layOut(g: BufferGeometry, b: Block) {
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = new Float32Array(p.count * 2), size = [b.w, b.h, b.d], long = size.indexOf(Math.max(...size)), shift = b.x * 3.7 + b.y * 1.9 + b.z * 2.3;
  const [w, h] = b.surface === "fabric" ? [0.06, 0.06] : [0.9, 0.3];
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)], to = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))], face = to.indexOf(Math.max(...to)), [a, c] = [0, 1, 2].filter((k) => k !== face) as [number, number], along = c === long ? c : a, across = along === a ? c : a;
    uv[i * 2] = at[along]! / w + shift; uv[i * 2 + 1] = at[across]! / h + shift;
  }
  g.setAttribute("uv", new BufferAttribute(uv, 2));
}

/** A picture as three.js wants it: its colours, and its height for joints and grain. */
function texturesOf(p: Picture): { map: DataTexture; bumpMap: DataTexture } {
  const map = new DataTexture(p.colour, p.size, p.size), bumpMap = new DataTexture(p.height, p.size, p.size, RedFormat);
  map.colorSpace = SRGBColorSpace;
  for (const t of [map, bumpMap]) { t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.unpackAlignment = 1; t.needsUpdate = true; }
  return { map, bumpMap };
}

/** Horizon to zenith; below the horizon it is the horizon's colour. */
function skyOf([low, high]: [string, string]): DataTexture {
  const n = 128, px = new Uint8Array(n * 2 * 4), a = new Color(low).convertLinearToSRGB(), b = new Color(high).convertLinearToSRGB(), c = new Color();
  for (let j = 0; j < n; j++) { c.copy(a).lerp(b, Math.min(1, Math.max(0, (j / n - 0.5) / 0.3))); for (let i = 0; i < 2; i++) px.set([c.r * 255, c.g * 255, c.b * 255, 255], (j * 2 + i) * 4); }
  const t = new DataTexture(px, 2, n);
  t.mapping = EquirectangularReflectionMapping; t.colorSpace = SRGBColorSpace; t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

function geometryOf(b: Block): BufferGeometry {
  let g: BufferGeometry;
  if (b.shape === "soft") g = new RoundedBoxGeometry(b.w, b.h, b.d, 2, Math.min(0.05, Math.min(b.w, b.h, b.d) * 0.35));
  else if (b.shape === "tube") g = new CylinderGeometry(0.5, 0.5, 1, 24).scale(b.w, b.h, b.d);
  else if (b.shape === "ball") g = new SphereGeometry(0.5, 24, 16).scale(b.w, b.h, b.d);
  else g = new BoxGeometry(b.w, b.h, b.d);
  if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; }
  layOut(g, b);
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

export type DrawOptions = { onSelect: (id: string | null) => void; /** The device took 3D away while it was in use. */ onLost: () => void; still: boolean; /** The bytes of a product's 3D file. Without it every item is a plain shape. */ load?: LoadModel };
export type LoadModel = (productId: string, version: string) => Promise<Uint8Array>;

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
  private readonly materials: Record<Exclude<Surface, "glow">, MeshStandardMaterial>;
  /** How much the lamps count now; shared by every material that shows their light. */
  private readonly lamps = { value: 0 };
  private readonly lampFace = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private readonly finishes = new Map<string, MeshStandardMaterial>();
  private readonly skies = new Map<TimeOfDay, DataTexture>();
  private readonly fixtures = new Group();
  private time: TimeOfDay = "DAY";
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
    light.dispose(); maker.dispose();
    const paint = (roughness: number, metalness = 0, picture?: Picture, bumpScale = 0) => this.lit(new MeshStandardMaterial({ vertexColors: true, roughness, metalness, ...(picture ? { ...texturesOf(picture), bumpScale } : {}) }));
    this.materials = { matte: paint(0.72), wood: paint(0.55, 0, drawTexture("wood"), 0.6), fabric: paint(0.95, 0, drawTexture("fabric"), 1.2), gloss: paint(0.22), metal: paint(0.32, 0.75), glass: new MeshStandardMaterial({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }) };
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.normalBias = 0.03;
    sun.shadow.bias = -0.0004;
    this.ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#7E8E78", roughness: 1 }));
    this.ground.position.y = -0.35;
    world.add(sun, sun.target, this.fill, this.ground, this.home, this.ceilings, this.fixtures);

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

  /** Adds the light of the room's lamps, and darker corners, to a material: worked out per corner of each shape in bake(). */
  private lit<T extends MeshStandardMaterial>(m: T): T {
    m.onBeforeCompile = (s) => {
      s.uniforms.lamps = this.lamps;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 bake;\nvarying vec4 vBake;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBake = bake;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float lamps;\nvarying vec4 vBake;")
        .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\nirradiance = (irradiance + vBake.rgb * lamps * 3.14159) * vBake.a;\nradiance = (radiance + vBake.rgb * lamps * 0.35) * vBake.a;");
    };
    m.customProgramCacheKey = () => "lit";
    return m;
  }
  /** Writes how the room's lamps reach every corner of a shape. x, z, turn: where it stands. */
  private bake(g: BufferGeometry, room: RoomLight | undefined, at: Moved = { x: 0, z: 0, turn: 0, up: 0 }, shade: (x: number, y: number, z: number) => number = () => 1) {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), out = new Float32Array(p.count * 4), c = Math.cos(at.turn), s = Math.sin(at.turn), rgb: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), pz = p.getZ(i), nx = n.getX(i), nz = n.getZ(i), x = at.x + px * c + pz * s, y = p.getY(i) + at.up, z = at.z - px * s + pz * c;
      if (room) lightAt([x, y, z], [nx * c + nz * s, n.getY(i), nz * c - nx * s], room, rgb);
      out[i * 4] = rgb[0]; out[i * 4 + 1] = rgb[1]; out[i * 4 + 2] = rgb[2]; out[i * 4 + 3] = shade(x, y, z);
    }
    g.setAttribute("bake", new BufferAttribute(out, 4));
  }
  /** One floor, ceiling or stretch of wall, in small squares so that light falls off smoothly. */
  private sheet(s: Sheet, scene: Scene): Mesh {
    const across = Math.max(1, Math.ceil(s.w / 0.22)), up = Math.max(1, Math.ceil(s.h / 0.22)), g = new PlaneGeometry(1, 1, across, up), p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv"), f = hasPattern(s.finish) ? pictureSize(s.finish) : null, box = scene.boxes[s.roomId]!;
    for (let i = 0; i < p.count; i++) {
      const a = (p.getX(i) + 0.5) * s.w, b = (p.getY(i) + 0.5) * s.h, at = [0, 1, 2].map((k) => s.at[k]! + s.u[k]! * a + s.v[k]! * b) as [number, number, number];
      p.setXYZ(i, ...at); n.setXYZ(i, ...s.n);
      if (f) uv.setXY(i, (at[0] * s.u[0] + at[2] * s.u[2]) / f.width, (at[1] * s.v[1] + at[2] * s.v[2]) / f.depth);
    }
    // Drawn only from inside the room: turn the triangles round when they face the other way.
    const facing = (s.u[1] * s.v[2] - s.u[2] * s.v[1]) * s.n[0] + (s.u[2] * s.v[0] - s.u[0] * s.v[2]) * s.n[1] + (s.u[0] * s.v[1] - s.u[1] * s.v[0]) * s.n[2], ix = g.index!;
    if (facing < 0) for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
    this.bake(g, scene.glow[s.roomId], undefined, (x, y, z) => {
      const sides = [x - box.x, box.x + box.w - x, z - box.z, box.z + box.d - z].filter((_, k) => (k < 2 ? !s.n[0] : !s.n[2]));
      return sides.reduce((v, d) => v * corner(d), 1) * (s.n[1] ? 1 : corner(y) * corner(box.height - y));
    });
    const mesh = new Mesh(g, this.finish(s.finish));
    mesh.receiveShadow = true;
    return mesh;
  }
  private dress(m: MeshStandardMaterial, f: FullFinish) {
    Object.assign(m, texturesOf(this.picture(f)), { bumpScale: 1.4 });
    m.color.set("#FFFFFF");
    m.needsUpdate = true;
  }
  /** Pictures still to draw. The room shows in plain colours first and they follow one at a time, so a slow phone never stalls. */
  private toDraw: [string, FullFinish][] = [];
  private timer = 0;
  private drawNext = () => {
    this.timer = 0;
    const next = this.toDraw.shift(), m = next && this.finishes.get(next[0]);
    if (next && m) { this.dress(m, next[1]); this.draw(); }
    if (this.toDraw.length) this.timer = window.setTimeout(this.drawNext, 30);
  };
  private readonly pictures = new Map<string, Picture>();
  private picture(f: FullFinish): Picture {
    const key = JSON.stringify(f), had = this.pictures.get(key);
    if (had) return had;
    const p = drawFinish(f);
    // The dots go to the graphics card; keep a few so that going back and forth is quick.
    if (this.pictures.size > 11) this.pictures.delete(this.pictures.keys().next().value!);
    this.pictures.set(key, p);
    return p;
  }
  private finish(f: FullFinish): MeshStandardMaterial {
    const key = JSON.stringify(f), had = this.finishes.get(key);
    if (had) return had;
    const look = { roughness: Math.max(0.12, 0.95 - 0.8 * f.shine) };
    const m = this.lit(new MeshStandardMaterial({ ...look, color: f.colours[0] }));
    this.finishes.set(key, m);
    if (this.pictures.has(key)) this.dress(m, f);
    else if (hasPattern(f)) this.toDraw.push([key, f]);
    return m;
  }

  private meshes(blocks: Block[]): Mesh[] {
    const by = new Map<Surface, BufferGeometry[]>();
    for (const b of blocks) by.set(b.surface, [...(by.get(b.surface) ?? []), geometryOf(b)]);
    return [...by].map(([surface, parts]) => {
      const mesh = new Mesh(mergeGeometries(parts), surface === "glow" ? this.lampFace : this.materials[surface]);
      parts.forEach((g) => g.dispose());
      mesh.castShadow = surface !== "glass" && surface !== "glow";
      mesh.receiveShadow = surface !== "glass";
      return mesh;
    });
  }
  /** Read files by what was asked for; null when one could not be read. Kept while the view is open. */
  private readonly models = new Map<string, Model | null>();
  private readonly asked = new Set<string>();
  private gone = false;
  /** A model's shapes for one item: its own copy, because the light on it depends on where it stands. */
  private modelMeshes(model: Model): Mesh[] {
    return model.parts.map((p) => { const mesh = new Mesh(p.geometry.clone(), this.lit(p.material)); mesh.castShadow = !p.glass; mesh.receiveShadow = !p.glass; return mesh; });
  }
  /** Fetches a file once and puts it in place of the plain shapes. Until then, and if it fails, they stay. */
  private fetchModel(m: ItemModel) {
    const key = JSON.stringify(m), { load } = this.options;
    if (!load || this.asked.has(key)) return;
    this.asked.add(key);
    load(m.productId, m.version).then((bytes) => readModel(bytes, m.tint)).then((model) => {
      if (this.gone) return model.dispose();
      this.models.set(key, model);
      for (const [id, t] of this.things) {
        const item = t.model === key ? this.scene?.items.find((i) => i.id === id) : undefined;
        if (!item || !this.scene) continue;
        this.clear(t.group);
        t.group.add(...this.modelMeshes(model), ...(item.up ? [] : [this.shadowUnder(item.blocks)]));
        for (const c of t.group.children) if (c instanceof Mesh && !c.userData.under) this.bake(c.geometry as BufferGeometry, this.scene.glow[item.roomId], t.to);
      }
      this.renderer.shadowMap.needsUpdate = true;
      this.mark(); this.draw();
    }).catch(() => { if (!this.gone) this.models.set(key, null); });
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
    const first = !this.scene, shell = JSON.stringify([scene.rooms, scene.walls, scene.openings, scene.sheets, scene.glow]);
    this.scene = scene;
    const moving = !first && !this.options.still, now = performance.now();
    if (shell !== this.shell) {
      this.shell = shell;
      this.clear(this.home); this.clear(this.ceilings);
      this.sides.length = 0;
      this.home.add(...this.meshes(scene.rooms.map((r) => r.floor)));
      this.ceilings.add(...this.meshes(scene.rooms.flatMap((r) => r.ceiling ?? [])));
      for (const s of scene.sheets) (s.part === "ceiling" ? this.ceilings : this.home).add(this.sheet(s, scene));
      if (this.toDraw.length && !this.timer) this.timer = window.setTimeout(this.drawNext, 30);
      const used = new Set(scene.sheets.map((s) => JSON.stringify(s.finish)));
      for (const [key, m] of this.finishes) if (!used.has(key)) { m.map?.dispose(); m.bumpMap?.dispose(); m.dispose(); this.finishes.delete(key); }
      this.clear(this.fixtures);
      for (const m of this.meshes(scene.fixtures)) this.fixtures.add(m);
      for (const m of this.fixtures.children) m.castShadow = false;
      // Frames and the cut edges of walls belong to no room: they get a little of every room's light.
      const all = Object.values(scene.glow), edge: RoomLight = { sources: [], around: [0, 1, 2].map((k) => (all.reduce((v, g) => v + g.around[k]!, 0) / Math.max(1, all.length)) * 0.6) as [number, number, number] };
      for (const face of ["N", "E", "S", "W", null] as Face[])
        for (const mesh of this.meshes([...scene.walls, ...scene.openings].filter((w) => w.face === face).map((w) => w.block))) { this.bake(mesh.geometry as BufferGeometry, edge); this.sides.push({ face, mesh, material: mesh.material as Material }); this.home.add(mesh); }
      const { width, depth, height } = scene.bounds, r = Math.hypot(width, depth, height) / 2 + 1, cam = this.sun.shadow.camera;
      this.aimSun();
      Object.assign(cam, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 4 });
      cam.updateProjectionMatrix();
    }
    for (const [id, t] of this.things) if (!scene.items.some((i) => i.id === id)) { this.clear(t.group); this.world.remove(t.group); this.things.delete(id); }
    for (const i of scene.items) {
      const to = { x: i.x, z: i.z, turn: i.turn, up: i.up }, was = this.things.get(i.id);
      const t = was ?? { group: new Group(), key: "", lit: "", to, from: null, since: 0, fresh: true, model: null };
      if (!was) { t.group.userData.item = i.id; this.world.add(t.group); this.things.set(i.id, t); }
      const changed = t.key !== i.key, moved = t.to.x !== to.x || t.to.z !== to.z || t.to.turn !== to.turn || t.to.up !== to.up;
      if (changed) {
        this.clear(t.group);
        const ready = i.model ? this.models.get(JSON.stringify(i.model)) : undefined;
        t.group.add(...(ready ? this.modelMeshes(ready) : this.meshes(i.blocks)), ...(i.up ? [] : [this.shadowUnder(i.blocks)]));
        t.model = i.model ? JSON.stringify(i.model) : null;
        if (i.model && ready === undefined) this.fetchModel(i.model);
      }
      if (moving && (!was || moved)) { t.from = { x: t.group.position.x, z: t.group.position.z, turn: t.group.rotation.y, up: t.group.position.y }; t.fresh = !was; t.since = now; }
      const lit = JSON.stringify([scene.glow[i.roomId], to]);
      if (changed || lit !== t.lit) for (const m of t.group.children) if (m instanceof Mesh && !m.userData.under) this.bake(m.geometry as BufferGeometry, scene.glow[i.roomId], to);
      t.key = i.key; t.to = to; t.lit = lit;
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
    t.group.position.set(f.x + (t.to.x - f.x) * k, f.up + (t.to.up - f.up) * k, f.z + (t.to.z - f.z) * k);
    t.group.rotation.y = at === 1 ? t.to.turn : f.turn + turn * k;
    t.group.scale.setScalar(t.fresh && t.from ? 0.6 + 0.4 * k : 1);
    if (at === 1) { t.from = null; t.fresh = false; }
  }

  setTime(time: TimeOfDay) { this.time = time; this.aimSun(); this.draw(); }
  private aimSun() {
    if (!this.scene) return;
    const { bounds: { x, z, width, depth, height }, west } = this.scene, r = Math.hypot(width, depth, height) / 2 + 1, look = TIME_LOOK[this.time], up = MathUtils.degToRad(look.height), [wx, wz] = OUT[west];
    // By day the light comes over a corner, so every room gets some; the evening sun is low in the west.
    const flat = this.time === "EVENING" ? new Vector3(wx + wz * 0.35, 0, wz - wx * 0.35) : new Vector3(-0.62, 0, 0.78), way = flat.normalize().multiplyScalar(Math.cos(up)).setY(Math.sin(up));
    this.sun.target.position.set(x, 1, z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(way, r * 2.2);
    this.renderer.shadowMap.needsUpdate = true;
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

  /** Where the camera is now, in metres, for an image of the same view. */
  view(): { eye: [number, number, number]; at: [number, number, number]; fov: number } { return { eye: this.camera.position.toArray(), at: this.controls.target.toArray(), fov: this.camera.fov }; }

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
    const inside = !!this.room && !this.flight, covered = inside || (this.roof && !this.room), { x, z, width, depth } = this.scene.bounds, eye = this.camera.position;
    // A wall is in the way when the camera is beyond it.
    const beyond = (face: Exclude<Face, null>) => (eye.x - x) * OUT[face][0] + (eye.z - z) * OUT[face][1] > (OUT[face][0] ? width : depth) / 2;
    if (this.ceilings.visible !== covered) { this.ceilings.visible = covered; this.renderer.shadowMap.needsUpdate = true; }
    this.ground.visible = covered;
    const look = TIME_LOOK[this.time];
    if (covered && !this.skies.has(this.time)) this.skies.set(this.time, skyOf(look.sky));
    this.world.background = covered ? this.skies.get(this.time)! : new Color(NIGHT);
    this.world.environmentIntensity = look.around;
    this.sun.color.set(look.sun); this.sun.intensity = look.power;
    this.fill.color.set(look.fill); this.fill.intensity = look.fillPower * (inside ? 1 : 0.3);
    this.lamps.value = look.lamps;
    this.lampFace.color.setScalar(look.lamps ? 1 : 0.86);
    for (const s of this.sides) s.mesh.material = !covered && s.face && beyond(s.face) ? this.unseen : s.material;
    this.renderer.render(this.world, this.camera);
    if (busy) this.draw();
  }

  dispose() {
    this.gone = true;
    for (const m of this.models.values()) m?.dispose();
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.timer);
    this.resize.disconnect();
    this.host.removeEventListener("wheel", this.onWheel, { capture: true });
    this.host.removeEventListener("pointerleave", this.onLeave);
    const el = this.renderer.domElement;
    el.removeEventListener("webglcontextlost", this.onLost);
    this.controls.dispose();
    this.world.traverse((o) => { if (o instanceof Mesh || o instanceof LineSegments) (o.geometry as BufferGeometry).dispose(); });
    for (const m of [...this.finishes.values(), ...Object.values(this.materials)]) { m.map?.dispose(); m.bumpMap?.dispose(); m.dispose(); }
    for (const t of this.skies.values()) t.dispose();
    for (const m of [this.lampFace, this.unseen, this.contact, this.ground.material as Material]) m.dispose();
    this.contact.map?.dispose();
    this.world.environment?.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }
}
