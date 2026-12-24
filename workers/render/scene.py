# SPDX-License-Identifier: GPL-2.0-or-later
# This file uses Blender's Python API, so it carries a licence that goes with Blender's. It runs as its own program:
# it reads one folder and writes one picture, and shares no code with the rest of the platform.
"""Draws a scene made by src/scene-file.ts. It comes in on standard input (src/blender.ts): one line of JSON, then the
bytes of the pictures and 3D files that it lists. The picture goes out as out.jpg in the folder.

    blender -b --factory-startup --python scene.py -- <folder>     or, with the bpy package:     python3 scene.py <folder>

It decides nothing about the design. Metres; the file has up as y, Blender has up as z: (x, y, z) becomes (x, -z, y).
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import detail  # noqa: E402 - Blender does not look for modules beside its script

folder = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else sys.argv[1]
S = json.loads(sys.stdin.buffer.readline())
DOTS = {p["name"]: (p["size"], sys.stdin.buffer.read(p["bytes"])) for p in S["pictures"]}
for m in S["models"]:
    # The number of a product, never a path.
    with open(os.path.join(folder, f"{os.path.basename(m['id'])}.glb"), "wb") as f:
        f.write(sys.stdin.buffer.read(m["bytes"]))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
ALL = scene.collection


def way(v):
    return Vector((v[0], -v[2], v[1]))


def linear(hex_colour):
    out = []
    for i in (1, 3, 5):
        c = int(hex_colour[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


# ---------- Materials ----------
pictures = {}


def picture(name, colour):
    key = (name, colour)
    if key not in pictures:
        size, dots = DOTS[name]
        px = np.frombuffer(dots, dtype=np.uint8).reshape(size * size, -1).astype(np.float32) / 255
        if px.shape[1] == 1:
            px = np.concatenate([np.repeat(px, 3, axis=1), np.ones((size * size, 1), dtype=np.float32)], axis=1)
        image = bpy.data.images.new(name, size, size, alpha=True)
        image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        image.pixels.foreach_set(px.reshape(-1))
        image.update()
        image.pack()
        pictures[key] = image
    return pictures[key]


def node(tree, kind, **values):
    n = tree.nodes.new(kind)
    for k, v in values.items():
        setattr(n, k, v)
    return n


def fresh(name):
    m = bpy.data.materials.new(name)
    m.node_tree.nodes.clear()
    return m, m.node_tree


def textured(tree, shader, look, tint=None, bump=0.15):
    """Colour and height pictures onto a shader. tint: the picture is grey and this colour goes over it."""
    img = node(tree, "ShaderNodeTexImage", image=picture(look["picture"], True))
    if tint:
        mix = node(tree, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
        mix.inputs["Factor"].default_value = 1
        mix.inputs[7].default_value = tint
        tree.links.new(img.outputs["Color"], mix.inputs[6])
        tree.links.new(mix.outputs[2], shader.inputs["Base Color"])
    else:
        tree.links.new(img.outputs["Color"], shader.inputs["Base Color"])
    high = node(tree, "ShaderNodeTexImage", image=picture(look["heights"], False))
    b = node(tree, "ShaderNodeBump")
    b.inputs["Strength"].default_value = bump
    b.inputs["Distance"].default_value = 0.002
    tree.links.new(high.outputs["Color"], b.inputs["Height"])
    tree.links.new(b.outputs["Normal"], shader.inputs["Normal"])


SURFACE = {"matte": (0.6, 0), "wood": (0.42, 0), "fabric": (0.95, 0), "gloss": (0.12, 0), "metal": (0.25, 1), "glass": (0.0, 0), "glow": (1, 0)}
made = {}


def surface(colour, kind):
    key = (colour, kind)
    if key in made:
        return made[key]
    m, tree = fresh(f"{kind} {colour}")
    out = node(tree, "ShaderNodeOutputMaterial")
    if kind == "glow":
        e = node(tree, "ShaderNodeEmission")
        e.inputs["Color"].default_value = linear(colour)
        # Bright to look at. The light itself comes from the lamps below, so it stays free of sparkles.
        e.inputs["Strength"].default_value = GLOW
        tree.links.new(e.outputs[0], out.inputs["Surface"])
    elif kind == "glass":
        # Thin window glass: light goes straight through, with a clear reflection.
        clear, shine, mix, edge = node(tree, "ShaderNodeBsdfTransparent"), node(tree, "ShaderNodeBsdfGlossy"), node(tree, "ShaderNodeMixShader"), node(tree, "ShaderNodeFresnel")
        shine.inputs["Roughness"].default_value = 0.0
        edge.inputs["IOR"].default_value = 1.3
        # Light on its way in passes whole, and the inner side of the pane does not reflect: otherwise slanting sun stays out.
        side, path, front, eyes = node(tree, "ShaderNodeNewGeometry"), node(tree, "ShaderNodeLightPath"), node(tree, "ShaderNodeMath", operation="SUBTRACT", use_clamp=True), node(tree, "ShaderNodeMath", operation="SUBTRACT", use_clamp=True)
        for a, b in ((edge.outputs[0], front.inputs[0]), (side.outputs["Backfacing"], front.inputs[1]), (front.outputs[0], eyes.inputs[0]), (path.outputs["Is Shadow Ray"], eyes.inputs[1])):
            tree.links.new(a, b)
        for a, b in ((eyes.outputs[0], mix.inputs[0]), (clear.outputs[0], mix.inputs[1]), (shine.outputs[0], mix.inputs[2]), (mix.outputs[0], out.inputs["Surface"])):
            tree.links.new(a, b)
    else:
        p = node(tree, "ShaderNodeBsdfPrincipled")
        rough, metal = SURFACE[kind]
        p.inputs["Base Color"].default_value = linear(colour)
        p.inputs["Roughness"].default_value = rough
        p.inputs["Metallic"].default_value = metal
        if kind in ("wood", "fabric"):
            textured(tree, p, S["grain"][kind], linear(colour), 0.12 if kind == "wood" else 0.5)
        if kind == "fabric":
            p.inputs["Sheen Weight"].default_value = 0.25
        tree.links.new(p.outputs[0], out.inputs["Surface"])
    made[key] = m
    return m


def covering(look):
    """Floors, walls and ceilings: solid from inside the room, not there when looked at from behind."""
    key = json.dumps(look, sort_keys=True)
    if key in made:
        return made[key]
    m, tree = fresh("covering")
    out, p = node(tree, "ShaderNodeOutputMaterial"), node(tree, "ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = linear(look["colour"])
    p.inputs["Roughness"].default_value = look["roughness"]
    if "picture" in look:
        textured(tree, p, look, None, 0.5)
    clear, mix, side, path, both = node(tree, "ShaderNodeBsdfTransparent"), node(tree, "ShaderNodeMixShader"), node(tree, "ShaderNodeNewGeometry"), node(tree, "ShaderNodeLightPath"), node(tree, "ShaderNodeMath", operation="MULTIPLY")
    for a, b in ((side.outputs["Backfacing"], both.inputs[0]), (path.outputs["Is Camera Ray"], both.inputs[1]), (both.outputs[0], mix.inputs[0]), (p.outputs[0], mix.inputs[1]), (clear.outputs[0], mix.inputs[2]), (mix.outputs[0], out.inputs["Surface"])):
        tree.links.new(a, b)
    made[key] = m
    return m


# ---------- Shapes ----------
def shape(b):
    """One block as a mesh in the file's axes, around its own middle: faces as boxes, tubes and balls."""
    w, h, d = b["w"] / 2, b["h"] / 2, b["d"] / 2
    kind = b["shape"]
    if kind == "tube":
        n = 48
        ring = [(math.cos(2 * math.pi * i / n) * w, math.sin(2 * math.pi * i / n) * d) for i in range(n)]
        points = [(x, -h, z) for x, z in ring] + [(x, h, z) for x, z in ring]
        faces = [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)] + [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
        return points, faces, set(range(n))
    if kind == "ball":
        u, v = 40, 24
        points = [(0, -h, 0)] + [(math.sin(math.pi * j / v) * math.cos(2 * math.pi * i / u) * w, -math.cos(math.pi * j / v) * h, math.sin(math.pi * j / v) * math.sin(2 * math.pi * i / u) * d) for j in range(1, v) for i in range(u)] + [(0, h, 0)]
        last = len(points) - 1
        at = lambda j, i: 1 + (j - 1) * u + i % u  # noqa: E731
        faces = [(0, at(1, i), at(1, i + 1)) for i in range(u)] + [(at(j, i), at(j + 1, i), at(j + 1, i + 1), at(j, i + 1)) for j in range(1, v - 1) for i in range(u)] + [(last, at(v - 1, i + 1), at(v - 1, i)) for i in range(u)]
        return points, faces, set(range(len(faces)))
    points = [(x, y, z) for x in (-w, w) for y in (-h, h) for z in (-d, d)]
    return points, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], set()


def place(name, points, faces, smooth, material, matrix, hidden=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([way(p) for p in points], [], faces)
    mesh.materials.append(material)
    mesh.update()
    for i in smooth:
        mesh.polygons[i].use_smooth = True
    ob = bpy.data.objects.new(name, mesh)
    ob.matrix_world = matrix
    ob.visible_camera = not hidden
    ALL.objects.link(ob)
    return ob


def lay_out(ob, b):
    """Grain straight onto each side, along the longest edge: the same rule as the 3D view."""
    size = [b["w"], b["h"], b["d"]]
    longest = size.index(max(size))
    shift = b["x"] * 3.7 + b["y"] * 1.9 + b["z"] * 2.3
    w, h = (0.06, 0.06) if b["surface"] == "fabric" else (0.9, 0.3)
    mesh = ob.data
    uv = mesh.uv_layers.new(name="grain")
    for poly in mesh.polygons:
        n = poly.normal
        to = [abs(n.x), abs(n.z), abs(n.y)]
        a, c = [k for k in range(3) if k != to.index(max(to))]
        along = c if c == longest else a
        across = c if along == a else a
        for i in poly.loop_indices:
            q = mesh.vertices[mesh.loops[i].vertex_index].co
            at = (q.x, q.z, -q.y)
            uv.data[i].uv = (at[along] / w + shift, at[across] / h + shift)


EYE = way(S["camera"]["eye"])


def slimmer(b, k):
    """Two parts on exactly the same plane show as black patches: each is a fraction of a millimetre smaller than the last."""
    less = min(k, 60) * 0.00012
    return {**b, **{side: b[side] - min(less, b[side] * 0.05) for side in ("w", "h", "d")}}


def block(b, base, hidden=False):
    # The camera can stand inside a cabinet. The 3D view looks through it from there; so does the image.
    q = base.inverted() @ EYE - way((b["x"], b["y"], b["z"]))
    if abs(q.x) < b["w"] / 2 + 0.06 and abs(q.y) < b["d"] / 2 + 0.06 and abs(q.z) < b["h"] / 2 + 0.06:
        hidden = True
    points, faces, smooth = shape(b)
    ob = place(b["shape"], points, faces, smooth, surface(b["colour"], b["surface"]), base @ Matrix.Translation(way((b["x"], b["y"], b["z"]))), hidden)
    if b["surface"] in ("wood", "fabric"):
        lay_out(ob, b)
    small = min(b["w"], b["h"], b["d"])
    if b["shape"] == "soft":
        width, steps = min(0.05, small * 0.35), 5
    elif b["shape"] == "box" and base is not HOME and small > 0.012:
        width, steps = 0.002, 2  # nothing real has a perfectly sharp edge
    else:
        width, steps = 0, 0
    if width:
        m = ob.modifiers.new("edges", "BEVEL")
        m.width, m.segments, m.limit_method = width, steps, "NONE"
        for poly in ob.data.polygons:
            poly.use_smooth = True
        flat = ob.modifiers.new("flat sides", "WEIGHTED_NORMAL")
        flat.keep_sharp = True
    if b["surface"] == "glow":
        ob.visible_shadow = ob.visible_diffuse = False


def recolour(image, colour):
    """The cloth's own folds in another colour: the same sum as packages/design-3d/src/recolour.ts."""
    px = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(px)
    dots = px.reshape(-1, 4)
    light = dots[:, :3] @ np.array([0.3, 0.59, 0.11], dtype=np.float32) * 255
    seen = np.round(light[light > 8])
    usual = max(1.0, float(np.median(seen))) if len(seen) else 1.0
    to = np.array([int(colour[i : i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)
    dots[:, :3] = np.clip((light / usual)[:, None] * to, 0, 1)
    copy = image.copy()
    copy.pixels.foreach_set(dots.reshape(-1))
    copy.update()
    return copy


def model(m, base):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(folder, f"{m['productId']}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.matrix_world = base @ o.matrix_world
        for slot in o.material_slots:
            tint = m["tint"]
            if not tint or not slot.material or slot.material.name.split(".")[0] != tint["part"]:
                continue
            slot.material = slot.material.copy()
            tree = slot.material.node_tree
            for p in [n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"]:
                into = p.inputs["Base Color"]
                source = [n for n in tree.nodes if n.type == "TEX_IMAGE" and n.image and n.image.colorspace_settings.name == "sRGB"] if into.is_linked else []
                if source:
                    source[0].image = recolour(source[0].image, tint["colour"])
                else:
                    into.default_value = linear(tint["colour"])


# ---------- The home ----------
TIME = S["time"]
GLOW = {"DAY": 2.0, "EVENING": 9.0, "NIGHT": 6.0}[TIME]
HOME = Matrix.Identity(4)
for k, b in enumerate(S["shell"]):
    block(slimmer(b, k % 24), HOME, b["hidden"])
NEAR = []
for i in S["items"]:
    had = set(bpy.data.objects) if i["near"] else set()
    base = Matrix.Translation(way((i["x"], i["up"], i["z"]))) @ Matrix.Rotation(i["turn"], 4, "Z")
    drawn = False
    if i["model"] and os.path.exists(os.path.join(folder, f"{i['model']['productId']}.glb")):
        try:
            model(i["model"], base)
            drawn = True
        except Exception as e:  # noqa: BLE001 - the plain shape is shown instead, as in the 3D view
            print("model not used:", type(e).__name__)
    how = i["detail"]
    maker = detail.Maker(base)
    if how:
        # As for a block: not in the way of a camera that stands inside it.
        q = base.inverted() @ EYE
        maker.hide = abs(q.x) < how["w"] / 2 + 0.06 and abs(q.y) < how["d"] / 2 + 0.06 and q.z < how["h"] + 0.06
    if not drawn and how and how["type"] in detail.KINDS:
        detail.KINDS[how["type"]](maker, how)
        drawn = True
    if not drawn:
        for k, b in enumerate(i["blocks"]):
            block(slimmer(b, k), base)
    for a in i["decor"]:
        detail.DECOR[a["kind"]](detail.Maker(base @ Matrix.Translation((a["x"], a["y"], a["z"])), maker.hide), a)
    if i["near"]:
        NEAR += [o for o in bpy.data.objects if o not in had]
for a in S["decor"]:
    detail.DECOR[a["kind"]](detail.Maker(Matrix.Translation(way((a["x"], a["up"], a["z"]))) @ Matrix.Rotation(a["turn"], 4, "Z")), a)
for s in S["sheets"]:
    at, u, v, n = (Vector(s[k]) for k in ("at", "u", "v", "n"))
    points = [at, at + u * s["w"], at + u * s["w"] + v * s["h"], at + v * s["h"]]
    order = (0, 1, 2, 3) if u.cross(v).dot(n) > 0 else (3, 2, 1, 0)
    ob = place("covering", points, [order], (), covering(s["finish"]), HOME)
    if "picture" in s["finish"]:
        uv = ob.data.uv_layers.new(name="laid from the corner of the plan")
        for k, loop in enumerate(ob.data.loops):
            q = points[loop.vertex_index]
            uv.data[k].uv = ((q.x * u.x + q.z * u.z) / s["finish"]["width"], (q.y * v.y + q.z * v.z) / s["finish"]["depth"])
if S["covered"]:
    m, tree = fresh("ground")
    out, p = node(tree, "ShaderNodeOutputMaterial"), node(tree, "ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = linear("#7E8E78")
    p.inputs["Roughness"].default_value = 1
    tree.links.new(p.outputs[0], out.inputs["Surface"])
    # From inside, the view through a window is the photo of the sky below.
    ob = place("ground", [(-400, -0.35, -400), (400, -0.35, -400), (400, -0.35, 400), (-400, -0.35, 400)], [(3, 2, 1, 0)], (), m, HOME)
    ob.visible_camera = ob.visible_glossy = not S["inside"]

# ---------- Light ----------
sun = bpy.data.lights.new("sun", "SUN")
sun.color = linear(S["sun"]["colour"])[:3]
sun.angle = math.radians(1.2)
sun.energy = {"DAY": 5.0, "EVENING": 2.6, "NIGHT": 0.02}[TIME]
ob = bpy.data.objects.new("sun", sun)
ob.rotation_euler = way(S["sun"]["way"]).to_track_quat("Z", "Y").to_euler()
ALL.objects.link(ob)

# In daylight lamps only help rooms without a window; at night they are the light.
LAMP = {"DAY": 0.12, "EVENING": 5.0, "NIGHT": 9.0}[TIME]
for i, lamp in enumerate(S["lamps"]):
    at, power = way(lamp["at"]), lamp["power"] * LAMP * 4 * math.pi
    if "to" in lamp:
        to = way(lamp["to"])
        light = bpy.data.lights.new(f"strip {i}", "AREA")
        light.shape, light.size, light.size_y = "RECTANGLE", (to - at).length, 0.02
        light.energy = power * (to - at).length * 0.5
        ob = bpy.data.objects.new(light.name, light)
        along, down = (to - at).normalized(), Vector((0, 0, -1))
        ob.matrix_world = Matrix.Translation((at + to) / 2) @ Matrix((along, (-down).cross(along), -down)).transposed().to_4x4()
    elif lamp["down"] >= 2:
        light = bpy.data.lights.new(f"spot {i}", "SPOT")
        light.spot_size, light.spot_blend, light.shadow_soft_size = math.radians(120), 1.0, 0.04
        light.energy = power * 1.2
        ob = bpy.data.objects.new(light.name, light)
        ob.location = at
    else:
        light = bpy.data.lights.new(f"lamp {i}", "POINT")
        light.shadow_soft_size, light.energy = 0.07, power
        ob = bpy.data.objects.new(light.name, light)
        ob.location = at
    light.color = lamp["colour"]
    ob.visible_camera = False
    ALL.objects.link(ob)

world = bpy.data.worlds.new("sky")
scene.world = world
tree = world.node_tree
tree.nodes.clear()
out, sky, plain, mix, path = node(tree, "ShaderNodeOutputWorld"), node(tree, "ShaderNodeBackground"), node(tree, "ShaderNodeBackground"), node(tree, "ShaderNodeMixShader"), node(tree, "ShaderNodeLightPath")
where, height, ramp = node(tree, "ShaderNodeTexCoord"), node(tree, "ShaderNodeSeparateXYZ"), node(tree, "ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = linear(S["sky"][0]), linear(S["sky"][1])
ramp.color_ramp.elements[1].position = 0.6
sky.inputs["Strength"].default_value = {"DAY": 2.2, "EVENING": 0.7, "NIGHT": 0.12}[TIME]
plain.inputs["Color"].default_value = linear("#0A0A0A")
# From above, the home stands on the dark page of the Studio, but the sky still lights it.
tree.links.new(where.outputs["Generated"], height.inputs[0])
tree.links.new(height.outputs["Z"], ramp.inputs["Fac"])
tree.links.new(ramp.outputs["Color"], sky.inputs["Color"])
tree.links.new(sky.outputs[0], mix.inputs[1])
tree.links.new(plain.outputs[0], mix.inputs[2])
if not S["covered"]:
    tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
else:
    # What you see through a window is a photo of open country (Poly Haven, CC0). The light in the room stays that of the sky.
    view = node(tree, "ShaderNodeTexEnvironment", image=bpy.data.images.load(os.path.join(detail.HERE, "models", "park.exr")))
    dusk = node(tree, "ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    dusk.inputs["Factor"].default_value = 1
    dusk.inputs[7].default_value = {"DAY": (1, 1, 1, 1), "EVENING": (0.42, 0.56, 1, 1), "NIGHT": (0.25, 0.4, 1, 1)}[TIME]
    tree.links.new(view.outputs[0], dusk.inputs[6])
    tree.links.new(dusk.outputs[2], plain.inputs["Color"])
    tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
tree.links.new(mix.outputs[0], out.inputs["Surface"])

# ---------- Camera ----------
cam = bpy.data.cameras.new("camera")
cam.sensor_fit, cam.angle, cam.clip_start = "VERTICAL", math.radians(S["camera"]["fov"]), 0.05
cam.clip_end = 1000
eye, look_at = way(S["camera"]["eye"]), way(S["camera"]["at"])
ob = bpy.data.objects.new("camera", cam)
ob.matrix_world = Matrix.Translation(eye) @ (look_at - eye).to_track_quat("-Z", "Y").to_matrix().to_4x4()
ALL.objects.link(ob)
scene.camera = ob

# ---------- Render ----------
r, c = scene.render, scene.cycles
r.engine = "CYCLES"
c.device = "CPU"
prefs = bpy.context.preferences.addons["cycles"].preferences if "cycles" in bpy.context.preferences.addons else None
for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL") if prefs and os.environ.get("RENDER_DEVICE") != "cpu" else ():
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == kind]
        if found:
            for d in prefs.devices:
                d.use = d.type == kind
            c.device = "GPU"
            break
    except (TypeError, ValueError):
        continue
print("device:", c.device)
c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transparent_max_bounces = 10, 6, 4, 16
c.sample_clamp_indirect = 6
c.caustics_reflective = c.caustics_refractive = False
c.use_adaptive_sampling, c.adaptive_threshold = True, 0.025
r.use_persistent_data = True
scene.view_settings.view_transform = "Standard"

# A quick small picture first, to set the brightness as a photographer would.
r.resolution_x, r.resolution_y = 192, round(192 * S["size"][1] / S["size"][0])
c.samples = 48
r.image_settings.file_format = "OPEN_EXR"
r.filepath = os.path.join(folder, "meter.exr")
bpy.ops.render.render(write_still=True)
meter = bpy.data.images.load(r.filepath)
px = np.empty(len(meter.pixels), dtype=np.float32)
meter.pixels.foreach_get(px)
light = px.reshape(-1, meter.channels)[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
light = light[light > 0.004] if not S["covered"] else light
goal = {"DAY": 0.42, "EVENING": 0.3, "NIGHT": 0.22}[TIME]
middle = float(np.percentile(light, 55)) if len(light) else 0.1
# In the film, not in the picture's look, so the words on it stay as bright as they are.
c.film_exposure = max(0.02, min(250, goal / max(1e-4, middle)))
print("exposure:", round(c.film_exposure, 3))
if S["covered"]:
    # Bright outside, but still to be seen, as in a photo made from two exposures.
    seen = np.empty(len(view.image.pixels), dtype=np.float32)
    view.image.pixels.foreach_get(seen)
    seen = seen.reshape(view.image.size[1], view.image.size[0], -1)[view.image.size[1] // 3 :, :, :3]
    plain.inputs["Strength"].default_value = {"DAY": 1.15, "EVENING": 0.3, "NIGHT": 0.03}[TIME] / max(1e-4, float(np.nanmedian(seen)) * c.film_exposure)

r.resolution_x, r.resolution_y = S["size"]
c.samples = S["samples"]
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
if S["inside"] and TIME == "DAY":
    # The sky is blue light: a camera set to daylight in a room takes that out.
    scene.view_settings.use_white_balance = True
    scene.view_settings.white_balance_temperature = 6900
r.image_settings.file_format, r.image_settings.quality = "JPEG", 92
for k in [k for k in dir(r) if k.startswith("use_stamp_")]:
    setattr(r, k, False)
r.use_stamp = r.use_stamp_note = True
r.use_stamp_labels = False
r.stamp_note_text, r.stamp_font_size = S["label"], max(12, S["size"][1] // 45)
r.stamp_foreground, r.stamp_background = (1, 1, 1, 1), (0, 0, 0, 0.7)
r.filepath = os.path.join(folder, "out.jpg")
bpy.ops.render.render(write_still=True)

if S["layers"] and NEAR:
    # The pieces in front apart: first their outline, then the same picture without them. layers.py puts the room behind them into the first picture.
    shown = {o for o in NEAR if o.visible_camera}
    seen, usual = {o: o.is_holdout for o in bpy.data.objects}, (c.samples, c.max_bounces, r.use_stamp)
    for o in bpy.data.objects:
        o.is_holdout = o not in shown
    r.film_transparent, r.use_stamp = True, False
    c.samples, c.use_denoising, c.max_bounces = 32, False, 0
    r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA"
    r.filepath = os.path.join(folder, "near.png")
    bpy.ops.render.render(write_still=True)
    mask = bpy.data.images.load(r.filepath)
    dots = np.empty(len(mask.pixels), dtype=np.float32)
    mask.pixels.foreach_get(dots)
    ys, xs = np.nonzero(dots.reshape(mask.size[1], mask.size[0], 4)[:, :, 3] > 0.002)
    for o, was in seen.items():
        o.is_holdout = was
    for o in shown:
        o.hide_render = True
    r.film_transparent, c.use_denoising = False, True
    c.samples, c.max_bounces, r.use_stamp = usual
    # Only where the pieces were: the rest is the picture above.
    r.use_border, r.use_crop_to_border = True, False
    pad = 0.01
    r.border_min_x, r.border_max_x = max(0, xs.min() / mask.size[0] - pad), min(1, xs.max() / mask.size[0] + pad)
    r.border_min_y, r.border_max_y = max(0, ys.min() / mask.size[1] - pad), min(1, ys.max() / mask.size[1] + pad)
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.filepath = os.path.join(folder, "back.png")
    bpy.ops.render.render(write_still=True)
