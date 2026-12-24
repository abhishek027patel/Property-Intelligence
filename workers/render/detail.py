# SPDX-License-Identifier: GPL-2.0-or-later
# Uses Blender's Python API: see scene.py.
"""Furniture as it looks in a photo: cushions, folds, wood grain, steel, leaves.

Every piece fills the size and has the colours of the design, as the plain shapes of the 3D view do; only the detail is
added here. Pieces that are not listed in KINDS are drawn from those plain shapes. Local axes: x across, y towards the
back, z up, in metres; the front of a piece looks towards -y.
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
materials = {}
rng = random.Random(7)  # noqa: S311 - folds in cloth, not secrets


def linear(h, f=0.0):
    """A colour as light, made lighter (f > 0) or darker (f < 0)."""
    out = []
    for i in (1, 3, 5):
        c = int(h[i : i + 2], 16) / 255
        c = c + (1 - c) * f if f > 0 else c * (1 + f)
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


# ---------- Materials ----------
def material(key, build):
    if key not in materials:
        m = bpy.data.materials.new(str(key[0]))
        tree = m.node_tree
        tree.nodes.clear()
        out, p = tree.nodes.new("ShaderNodeOutputMaterial"), tree.nodes.new("ShaderNodeBsdfPrincipled")
        tree.links.new(p.outputs[0], out.inputs["Surface"])
        build(tree, p, out)
        materials[key] = m
    return materials[key]


def noise(tree, scale, detail=4.0, stretch=(1, 1, 1), rough=0.55):
    where, size, n = tree.nodes.new("ShaderNodeTexCoord"), tree.nodes.new("ShaderNodeMapping"), tree.nodes.new("ShaderNodeTexNoise")
    size.inputs["Scale"].default_value = [scale * s for s in stretch]
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Roughness"].default_value = 1, detail, rough
    tree.links.new(where.outputs["Object"], size.inputs["Vector"])
    tree.links.new(size.outputs[0], n.inputs["Vector"])
    return n


def ramp(tree, source, stops):
    r = tree.nodes.new("ShaderNodeValToRGB")
    while len(r.color_ramp.elements) < len(stops):
        r.color_ramp.elements.new(0.5)
    for e, (at, c) in zip(r.color_ramp.elements, stops, strict=True):
        e.position, e.color = at, c
    tree.links.new(source.outputs[0], r.inputs["Fac"])
    return r


def bump(tree, p, sources):
    last = None
    for n, distance, strength in sources:
        b = tree.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = strength, distance
        tree.links.new(n.outputs[0], b.inputs["Height"])
        if last:
            tree.links.new(last.outputs[0], b.inputs["Normal"])
        last = b
    tree.links.new(last.outputs[0], p.inputs["Normal"])


def cloth(colour, weave=900.0, f=0.0):
    def build(tree, p, _out):
        soft = noise(tree, 5, 3)
        tree.links.new(ramp(tree, soft, [(0.3, linear(colour, f - 0.1)), (0.7, linear(colour, f + 0.05))]).outputs[0], p.inputs["Base Color"])
        p.inputs["Roughness"].default_value = 0.92
        p.inputs["Sheen Weight"].default_value, p.inputs["Sheen Roughness"].default_value = 0.35, 0.45
        bump(tree, p, [(noise(tree, 9, 4), 0.006, 0.35), (noise(tree, weave, 2), 0.0008, 0.5)])

    return material(("cloth", colour, weave, f), build)


def sheer(colour):
    """Curtain cloth: the light of the window comes through."""

    def build(tree, p, out):
        t, mix = tree.nodes.new("ShaderNodeBsdfTranslucent"), tree.nodes.new("ShaderNodeMixShader")
        t.inputs["Color"].default_value = p.inputs["Base Color"].default_value = linear(colour)
        p.inputs["Roughness"].default_value, mix.inputs[0].default_value = 0.95, 0.5
        bump(tree, p, [(noise(tree, 700, 2, (1, 1, 0.4)), 0.0006, 0.4)])
        tree.links.new(p.outputs[0], mix.inputs[1])
        tree.links.new(t.outputs[0], mix.inputs[2])
        tree.links.new(mix.outputs[0], out.inputs["Surface"])

    return material(("sheer", colour), build)


def wood(colour, along=0, f=0.0):
    """Grain that runs along one axis (0 x, 1 y, 2 z)."""
    stretch = [9.0, 9.0, 9.0]
    stretch[along] = 0.7

    def build(tree, p, _out):
        grain, fine = noise(tree, 1.6, 7, stretch, 0.62), noise(tree, 14, 4, stretch, 0.6)
        tree.links.new(ramp(tree, grain, [(0.32, linear(colour, f - 0.28)), (0.5, linear(colour, f)), (0.7, linear(colour, f + 0.1))]).outputs[0], p.inputs["Base Color"])
        p.inputs["Roughness"].default_value, p.inputs["Coat Weight"].default_value, p.inputs["Coat Roughness"].default_value = 0.45, 0.12, 0.25
        bump(tree, p, [(fine, 0.0008, 0.25)])

    return material(("wood", colour, along, f), build)


def painted(colour, rough=0.4, f=0.0):
    def build(tree, p, _out):
        p.inputs["Base Color"].default_value, p.inputs["Roughness"].default_value = linear(colour, f), rough
        bump(tree, p, [(noise(tree, 60, 3), 0.0003, 0.15)])

    return material(("painted", colour, rough, f), build)


def metal(colour="#C4C7CA", rough=0.24, brushed=None):
    def build(tree, p, _out):
        p.inputs["Base Color"].default_value, p.inputs["Metallic"].default_value, p.inputs["Roughness"].default_value = linear(colour), 1, rough
        if brushed is not None:
            stretch = [260.0, 260.0, 260.0]
            stretch[brushed] = 1.5
            bump(tree, p, [(noise(tree, 1, 3, stretch), 0.0004, 0.22)])

    return material(("metal", colour, rough, brushed), build)


def shiny(colour, rough=0.06, coat=0.0):
    def build(_tree, p, _out):
        p.inputs["Base Color"].default_value, p.inputs["Roughness"].default_value, p.inputs["Coat Weight"].default_value = linear(colour), rough, coat

    return material(("shiny", colour, rough, coat), build)


def stone(colour):
    def build(tree, p, _out):
        clouds, dots = noise(tree, 3.2, 8, rough=0.65), noise(tree, 160, 2)
        a, b = ramp(tree, clouds, [(0.35, linear(colour, -0.12)), (0.62, linear(colour, 0.1))]), ramp(tree, dots, [(0.38, linear(colour, 0.35)), (0.44, (1, 1, 1, 1))])
        mix = tree.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.35
        tree.links.new(a.outputs[0], mix.inputs[6])
        tree.links.new(b.outputs[0], mix.inputs[7])
        tree.links.new(mix.outputs[2], p.inputs["Base Color"])
        p.inputs["Roughness"].default_value = 0.16

    return material(("stone", colour), build)


def glowing(colour, strength):
    def build(_tree, p, _out):
        p.inputs["Emission Color"].default_value, p.inputs["Emission Strength"].default_value = (*colour, 1), strength

    return material(("glowing", colour, strength), build)


# ---------- Shapes ----------
class Maker:
    """Puts shapes of one piece in the scene. hide: not for the camera, which may stand inside a cabinet."""

    def __init__(self, base, hide=False):
        self.base, self.hide = base, hide

    def mesh(self, points, faces, mat, at=(0, 0, 0), turn=(0, 0, 0), smooth=True):
        m = bpy.data.meshes.new("detail")
        m.from_pydata(points, [], faces)
        m.materials.append(mat)
        m.update()
        if smooth:
            m.polygons.foreach_set("use_smooth", [True] * len(m.polygons))
            m.set_sharp_from_angle(angle=math.radians(42))
        ob = bpy.data.objects.new("detail", m)
        ob.matrix_world = self.base @ Matrix.Translation(at) @ Matrix.Rotation(turn[2], 4, "Z") @ Matrix.Rotation(turn[1], 4, "Y") @ Matrix.Rotation(turn[0], 4, "X")
        ob.visible_camera = not self.hide
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def box(self, x0, x1, y0, y1, z0, z1, mat, round_=0.003, steps=2, turn=(0, 0, 0)):
        w, d, h = (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2
        points = [(x, y, z) for x in (-w, w) for y in (-d, d) for z in (-h, h)]
        ob = self.mesh(points, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), turn)
        b = ob.modifiers.new("edges", "BEVEL")
        b.width, b.segments, b.limit_method = min(round_, min(w, d, h) * 0.9), steps, "NONE"
        ob.modifiers.new("sides", "WEIGHTED_NORMAL").keep_sharp = True
        return ob

    def turned(self, profile, mat, at=(0, 0, 0), n=48, turn=(0, 0, 0)):
        """A shape made on a wheel: (radius, height) from bottom to top."""
        points = [(math.cos(2 * math.pi * i / n) * r, math.sin(2 * math.pi * i / n) * r, z) for r, z in profile for i in range(n)]
        faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(profile) - 1) for i in range(n)]
        faces += [tuple(reversed(range(n))), tuple(range((len(profile) - 1) * n, len(profile) * n))]
        return self.mesh(points, faces, mat, at, turn)

    def leg(self, x, y, top, thick, mat, lean=0.0):
        """A tapered leg, leaning out from the middle of the piece."""
        sx, sy = math.copysign(lean, x), math.copysign(lean, y)
        n, rings = 20, 6
        points = [(math.cos(2 * math.pi * i / n) * r + sx * (1 - k / rings), math.sin(2 * math.pi * i / n) * r + sy * (1 - k / rings), top * k / rings) for k in range(rings + 1) for r in [thick * (0.32 + 0.2 * k / rings)] for i in range(n)]
        faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(rings) for i in range(n)] + [tuple(reversed(range(n)))]
        self.mesh(points, faces, mat, (x, y, 0))

    def pipe(self, points, radius, mat):
        c = bpy.data.curves.new("pipe", "CURVE")
        c.dimensions, c.bevel_depth, c.bevel_resolution, c.use_fill_caps = "3D", radius, 6, True
        s = c.splines.new("BEZIER")
        s.bezier_points.add(len(points) - 1)
        for q, p in zip(s.bezier_points, points, strict=True):
            q.co, q.handle_left_type, q.handle_right_type = p, "AUTO", "AUTO"
        c.materials.append(mat)
        ob = bpy.data.objects.new("pipe", c)
        ob.matrix_world, ob.visible_camera = self.base, not self.hide
        bpy.context.scene.collection.objects.link(ob)

    def pillow(self, w, d, h, mat, at, turn=(0, 0, 0), square=2.6, creases=0.006, n=44):
        """A filled cushion with a seam. square: 2.6 is a scatter cushion, 9 a seat cushion."""
        seed = rng.random() * 100
        points, faces = [], []
        for side in (1, -1):
            for j in range(n + 1):
                for i in range(n + 1):
                    u, v = 2 * i / n - 1, 2 * j / n - 1
                    # Closer rows at the edges, where the shape bends most.
                    u, v = math.sin(u * math.pi / 2), math.sin(v * math.pi / 2)
                    t = max(0.0, 1 - abs(u) ** square) ** 0.5 * max(0.0, 1 - abs(v) ** square) ** 0.5
                    pull = 1 - 0.05 * (abs(u * v) ** 1.5) * (4 / square)
                    a = math.atan2(v, u)
                    crease = creases * math.sin(a * 9 + seed) * min(1, 3 * t) * (u * u + v * v) + creases * 0.8 * math.sin(u * 5 + seed) * math.cos(v * 4 + seed * 2) * t
                    points.append((u * w / 2 * pull, v * d / 2 * pull, side * (t * h / 2 + crease * (1 if t > 0 else 0))))
        m = n + 1
        for s in (0, 1):
            for j in range(n):
                for i in range(n):
                    q = [s * m * m + j * m + i, s * m * m + j * m + i + 1, s * m * m + (j + 1) * m + i + 1, s * m * m + (j + 1) * m + i]
                    faces.append(q if s == 0 else q[::-1])
        ob = self.mesh(points, faces, mat, at, turn)
        ob.modifiers.new("seam", "WELD").merge_threshold = 0.0005
        return ob

    def sheet(self, grid, mat, thick=0.0, smooth=1):
        """A cloth from rows of points."""
        rows, cols = len(grid), len(grid[0])
        faces = [(j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i) for j in range(rows - 1) for i in range(cols - 1)]
        ob = self.mesh([p for r in grid for p in r], faces, mat)
        if thick:
            s = ob.modifiers.new("thick", "SOLIDIFY")
            s.thickness, s.offset = thick, 1
        if smooth:
            ob.modifiers.new("smooth", "SUBSURF").render_levels = smooth
        return ob


# ---------- Scanned models: Poly Haven, CC0 (models/README.md) ----------
def scan(mk, name, at=(0, 0, 0), height=None, turn=0.0, width=None):
    """One of the models in models/, standing at a point, scaled to a height or a width."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "models", f"{name}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    keep = [o for o in new if o.type == "MESH"]
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(c) for o in keep for c in o.bound_box]
    lo, hi = [min(c[k] for c in corners) for k in range(3)], [max(c[k] for c in corners) for k in range(3)]
    size = height / (hi[2] - lo[2]) if height else width / max(hi[0] - lo[0], hi[1] - lo[1]) if width else 1
    move = mk.base @ Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    for o in keep:
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world, o.visible_camera = move @ world, not mk.hide
    for o in new:
        if o not in keep:
            bpy.data.objects.remove(o)
    return (hi[2] - lo[2]) * size


# ---------- Furniture ----------
def seat(mk, i, n):
    w, d, h = i["w"], i["d"], i["h"]
    c, legs = i["cloth"], wood(i["wood"], 2, -0.25)
    body, arm, foot, sit = cloth(c), min(0.2, w * 0.17), 0.12, min(0.44, h * 0.55)
    for x in (-w / 2 + 0.09, w / 2 - 0.09):
        for y in (-d / 2 + 0.09, d / 2 - 0.09):
            mk.leg(x, y, foot, 0.05, legs, 0.015)
    mk.box(-w / 2 + 0.02, w / 2 - 0.02, -d / 2 + 0.03, d / 2 - 0.02, foot, sit * 0.62, body, 0.03, 5)
    mk.box(-w / 2 + 0.03, w / 2 - 0.03, d / 2 - 0.2, d / 2, foot, h * 0.86, body, 0.07, 7)
    for s in (-1, 1):
        x = s * (w / 2 - arm / 2)
        mk.box(x - arm / 2, x + arm / 2, -d / 2, d / 2 - 0.01, foot, min(h * 0.74, sit + 0.2), body, 0.065, 7)
    room = w - 2 * arm
    each = room / n
    deep = d - 0.2
    for k in range(n):
        x = -room / 2 + each * (k + 0.5)
        mk.pillow(each + 0.012, deep + 0.03, 0.2, cloth(c, f=0.03), (x, -d / 2 + deep / 2 - 0.005, sit - 0.075), square=11, creases=0.004)
        mk.pillow(each + 0.02, h - sit + 0.16, 0.22, cloth(c, f=0.03), (x, d / 2 - 0.27, sit + (h - sit) / 2 + 0.04), (math.radians(-78) + math.pi, 0, 0), square=6, creases=0.006)


def sofa(mk, i):
    n = max(2, round((i["w"] - 0.4) / 0.85))
    seat(mk, i, n)
    side, y, z = i["w"] / 2 - 0.42, -i["d"] / 2 + 0.44, 0.63
    for s, colour, size in ((-1, "#E8E2D6", 0.48), (-0.62, i["accent"], 0.42), (1, "#D8D2C6", 0.46)):
        mk.pillow(size, size, 0.17, cloth(colour, 500), (s * side, y + 0.02 * abs(s), z), (math.radians(-68) + math.pi, 0, s * 0.22), creases=0.01)


def armchair(mk, i):
    seat(mk, i, 1)
    mk.pillow(0.42, 0.3, 0.14, cloth("#E8E2D6", 500), (0.02, -i["d"] / 2 + 0.42, 0.6), (math.radians(-68) + math.pi, 0, 0.1), creases=0.008)


def bed(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    low, soft = 0.3, max(0.5, min(0.58, h * 0.6))
    grain = wood(i["wood"], 0)
    for x in (-w / 2 + 0.1, w / 2 - 0.1):
        for y in (-d / 2 + 0.12, d / 2 - 0.15):
            mk.leg(x, y, 0.13, 0.07, wood(i["wood"], 2, -0.2))
    mk.box(-w / 2, w / 2, -d / 2, d / 2 - 0.06, 0.12, low, grain, 0.012, 3)
    # Headboard: soft panels in a wooden frame. A bed's height on the plan is where you lie; the board behind it stays under a window sill.
    board_top = max(h, 0.88)
    mk.box(-w / 2, w / 2, d / 2 - 0.05, d / 2, 0.12, board_top, wood(i["wood"], 0), 0.012, 3)
    n = max(3, round(w / 0.3))
    for k in range(n):
        x = -w / 2 + 0.03 + (w - 0.06) * (k + 0.5) / n
        mk.box(x - (w - 0.06) / n / 2 + 0.001, x + (w - 0.06) / n / 2 - 0.001, d / 2 - 0.1, d / 2 - 0.04, low + 0.05, board_top - 0.02, cloth("#D9D3C8"), 0.028, 6)
    mk.box(-w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.02, d / 2 - 0.1, low - 0.02, soft, cloth("#F4F2EE", 1200), 0.05, 6)
    # The cover lies over the mattress and hangs down three sides in folds.
    head, foot, over, seed = d / 2 - 0.62, -d / 2 + 0.0, 0.3, rng.random() * 9
    nx, ny = 120, 110
    grid = []
    for b in range(ny + 1):
        along = (head - foot + over) * b / ny
        row = []
        for a in range(nx + 1):
            across = (w + 2 * over) * (a / nx - 0.5)
            ox, oy = max(0.0, abs(across) - w / 2), max(0.0, along - (head - foot))
            x = math.copysign(min(abs(across), w / 2), across)
            y = head - min(along, head - foot)
            drop = max(ox, oy)
            bend = 0.05 * (1 - math.exp(-drop / 0.03))
            fold = 0.028 * min(1, drop / 0.16)
            if ox:
                x += math.copysign(bend + fold * (math.sin(y * 17 + seed) + 0.5 * math.sin(y * 31 + seed * 2)), across)
            if oy:
                y -= bend + fold * (math.sin(x * 16 + seed) + 0.5 * math.sin(x * 29 + seed * 3))
            puff = 0.02 * math.sin(x * 5 + seed) * math.sin(y * 4.3 + seed * 1.7) + 0.009 * math.sin(x * 13 + y * 9 + seed) + 0.006 * math.sin(x * 21 - y * 17)
            z = soft + 0.065 + (puff if not drop else puff * math.exp(-drop / 0.05)) - max(0.0, drop - 0.03) * 0.98
            row.append((x, y, max(0.08, z)))
        grid.append(row)
    mk.sheet(grid, cloth(i["cloth"], 700), 0.03)
    # Its top is folded back.
    fold = [[(w * 1.03 * (a / 60 - 0.5), head + 0.02 - 0.3 * t, soft + 0.1 + 0.03 * math.sin(t * math.pi) + 0.007 * math.sin(a * 0.5 + t * 5 + seed) - (0.16 * max(0, abs(a / 60 - 0.5) * 2 - 0.94) / 0.06)) for a in range(61)] for t in [k / 14 for k in range(15)]]
    mk.sheet(fold, cloth("#F2EFE9", 900), 0.025)
    two = w > 1.25
    pw = min(0.7, w / (2 if two else 1) - 0.08)
    for k in range(2 if two else 1):
        x = (k - 0.5) * w / 2 if two else 0
        mk.pillow(pw, 0.46, 0.2, cloth("#F7F5F1", 1200), (x, d / 2 - 0.24, soft + 0.24), (math.radians(62), 0, 0), square=4, creases=0.01)
        mk.pillow(pw * 0.95, 0.44, 0.19, cloth(i["cloth"], 700, 0.25), (x, d / 2 - 0.4, soft + 0.2), (math.radians(50), 0, 0), square=4, creases=0.01)
    mk.pillow(0.5, 0.32, 0.14, cloth(i["accent"], 500), (0, d / 2 - 0.58, soft + 0.19), (math.radians(48), 0, 0), square=3.4, creases=0.008)
    # A throw across the foot, lying on the cover and hanging down beside it.
    throw = []
    for t in [k / 24 for k in range(25)]:
        y, row = -d / 2 + 0.26 + 0.46 * t, []
        for a in range(141):
            across = (w + 0.44) * (a / 140 - 0.5)
            drop = max(0.0, abs(across) - w / 2)
            out = 0.068 * (1 - math.exp(-drop / 0.03)) + 0.028 * min(1, drop / 0.16) * (math.sin(y * 17 + seed) + 0.5 * math.sin(y * 31 + seed * 2)) + 0.012 * min(1, drop / 0.05)
            row.append((math.copysign(min(abs(across), w / 2) + out, across), y + 0.006 * math.sin(across * 8), soft + 0.116 + 0.008 * math.sin(across * 9 + t * 4) - max(0.0, drop - 0.03) * 0.98))
        throw.append(row)
    mk.sheet(throw, cloth("#CFC6B6", 260), 0.01)


def table(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    low = i["type"] == "COFFEE_TABLE"
    mk.box(-w / 2, w / 2, -d / 2, d / 2, h - 0.035, h, wood(i["wood"], 0), 0.012, 4)
    mk.box(-w / 2 + 0.14, w / 2 - 0.14, -d / 2 + 0.12, d / 2 - 0.12, h - 0.09, h - 0.036, wood(i["wood"], 0, -0.1), 0.004)
    for x in (-w / 2 + 0.13, w / 2 - 0.13):
        for y in (-d / 2 + 0.12, d / 2 - 0.12):
            mk.leg(x, y, h - 0.036, 0.075 if not low else 0.055, wood(i["wood"], 2, -0.05), 0.05)


def chair(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    sit, legs = min(0.46, h * 0.55), wood(i["wood"], 2)
    for x in (-w / 2 + 0.05, w / 2 - 0.05):
        for y in (-d / 2 + 0.06, d / 2 - 0.05):
            mk.leg(x, y, sit - 0.03, 0.045, legs, 0.02)
        mk.pipe([(x, d / 2 - 0.05, sit - 0.05), (x, d / 2 - 0.03, sit + 0.2), (x * 0.96, d / 2 - 0.012, h - 0.03)], 0.014, legs)
    mk.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + 0.01, d / 2 - 0.03, sit - 0.05, sit - 0.02, legs, 0.01, 3)
    mk.pillow(w - 0.03, d - 0.07, 0.07, cloth(i["cloth"]), (0, -0.015, sit - 0.005), square=9, creases=0.002)
    mk.pillow(w - 0.05, 0.24, 0.05, cloth(i["cloth"]), (0, d / 2 - 0.045, h - 0.15), (math.radians(84), 0, 0), square=8, creases=0.002)


def drawers(mk, i):
    """A TV unit, a sideboard or a bedside table: fluted fronts in a frame, on a recessed base."""
    w, d, h = i["w"], i["d"], i["h"]
    foot = min(0.12, h * 0.25)
    for x in (-w / 2 + 0.08, w / 2 - 0.08):
        for y in (-d / 2 + 0.07, d / 2 - 0.07):
            mk.leg(x, y, foot, 0.05, metal("#2B2B2D", 0.4), 0.0)
    g = wood(i["wood"], 0)
    mk.box(-w / 2, w / 2, -d / 2, d / 2, h - 0.025, h, g, 0.004)
    mk.box(-w / 2, w / 2, -d / 2, d / 2, foot, foot + 0.022, g, 0.004)
    for s in (-1, 1):
        mk.box(s * w / 2 - (0.022 if s > 0 else 0), s * w / 2 + (0 if s > 0 else 0.022), -d / 2, d / 2, foot, h, wood(i["wood"], 2), 0.004)
    mk.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + 0.04, d / 2 - 0.005, foot + 0.01, h - 0.01, wood(i["wood"], 0, -0.45), 0.002)
    n, rows = max(1, round(w / 0.5)), 2 if i["type"] == "NIGHTSTAND" else 1
    in_w, in_h, z0 = (w - 0.05) / n, (h - foot - 0.055) / rows, foot + 0.027
    for a in range(n):
        for b in range(rows):
            x0, x1, y = -w / 2 + 0.025 + a * in_w + 0.002, -w / 2 + 0.025 + (a + 1) * in_w - 0.002, -d / 2 + 0.012
            zb, zt = z0 + b * in_h + 0.002, z0 + (b + 1) * in_h - 0.002
            fluted = i["type"] == "TV_UNIT" and a in (0, n - 1)
            mk.box(x0, x1, y, y + 0.018, zb, zt, wood(i["wood"], 0, 0.03), 0.002)
            if fluted:
                k = int((x1 - x0) / 0.02)
                for q in range(k):
                    x = x0 + (x1 - x0) * (q + 0.5) / k
                    mk.box(x - 0.0085, x + 0.0085, y - 0.01, y + 0.002, zb, zt, wood(i["wood"], 2, 0.05), 0.007, 4)
            else:
                mk.turned([(0.006, 0), (0.006, 0.012), (0.012, 0.016), (0.012, 0.022), (0.009, 0.024)], metal("#B9A27C", 0.3), ((x0 + x1) / 2, y, zt - min(0.05, in_h * 0.3)), 24, (math.radians(90), 0, 0))


def television(mk, i):
    w, h, d = i["w"], i["h"], i["d"]
    mk.box(-w / 2, w / 2, d / 2 - 0.045, d / 2 - 0.02, 0, h, painted("#141517", 0.5), 0.004)
    mk.box(-w / 2 + 0.004, w / 2 - 0.004, d / 2 - 0.05, d / 2 - 0.044, 0.01, h - 0.004, shiny("#050607", 0.08), 0.001)
    mk.box(-w / 4, w / 4, d / 2 - 0.03, d / 2, h * 0.25, h * 0.7, painted("#141517", 0.6), 0.004)


def fridge(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    steel = metal("#C9CCCE", 0.27, 0) if not i["own"] else painted(i["wood"], 0.25)
    dark = painted("#1D1E20", 0.6)
    mk.box(-w / 2 + 0.004, w / 2 - 0.004, -d / 2 + 0.07, d / 2, 0.03, h, painted("#8E9296", 0.45), 0.006)
    mk.box(-w / 2 + 0.03, w / 2 - 0.03, -d / 2 + 0.05, d / 2 - 0.05, 0, 0.05, dark, 0.002)
    split = h * 0.37
    for z0, z1 in ((0.05, split - 0.004), (split + 0.004, h)):
        mk.box(-w / 2 + 0.006, w / 2 - 0.006, -d / 2 + 0.055, -d / 2 + 0.072, z0 + 0.004, z1 - 0.004, dark, 0.001)
        mk.box(-w / 2, w / 2, -d / 2, -d / 2 + 0.058, z0, z1, steel, 0.009, 4)
    bar = metal("#D5D7D9", 0.16)
    for z0, z1 in ((split - 0.42, split - 0.06), (split + 0.06, split + 0.62)):
        x = -w / 2 + 0.045
        mk.pipe([(x, -d / 2 + 0.004, z0), (x, -d / 2 - 0.028, z0 + 0.012), (x, -d / 2 - 0.03, z0 + 0.05), (x, -d / 2 - 0.03, z1 - 0.05), (x, -d / 2 - 0.028, z1 - 0.012), (x, -d / 2 + 0.004, z1)], 0.0075, bar)
    mk.box(w * 0.12, w * 0.3, -d / 2 - 0.0012, -d / 2 + 0.002, h * 0.66, h * 0.69, shiny("#0A0B0D", 0.1), 0.0006)


def washer(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    white, r = painted("#F1F2F3", 0.25), min(w, h) * 0.3
    mk.box(-w / 2, w / 2, -d / 2 + 0.03, d / 2, 0.02, h, white, 0.012, 4)
    mk.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + 0.022, -d / 2 + 0.035, h - 0.13, h - 0.012, painted("#E2E4E6", 0.3), 0.004)
    f, z = (math.radians(90), 0, 0), h * 0.45
    mk.turned([(r, 0), (r, 0.03), (r * 0.93, 0.045), (r * 0.78, 0.045), (r * 0.75, 0.025)], metal("#C9CCCF", 0.18), (0, -d / 2 + 0.04, z), 72, f)
    mk.turned([(r * 0.76, 0), (r * 0.7, 0.02), (r * 0.4, 0.034), (0.001, 0.038)], shiny("#0B0D10", 0.03, 1), (0, -d / 2 + 0.035, z), 72, f)
    mk.turned([(0.034, 0), (0.034, 0.016), (0.028, 0.022)], metal("#D7D9DB", 0.25), (0.02, -d / 2 + 0.024, h - 0.07), 48, f)
    mk.box(w * 0.18, w * 0.4, -d / 2 + 0.019, -d / 2 + 0.024, h - 0.092, h - 0.048, shiny("#08090B", 0.08), 0.001)


def rug(mk, i):
    w, d, seed = i["w"], i["d"], rng.random() * 9
    nx, ny = int(w / 0.012), int(d / 0.012)
    r = np.random.default_rng(5)
    high = r.random((ny + 1, nx + 1)) * 0.006
    grid = [[(w * (a / nx - 0.5) + r.uniform(-0.003, 0.003), d * (b / ny - 0.5) + r.uniform(-0.003, 0.003), 0.004 + (0.0 if a in (0, nx) or b in (0, ny) else 0.012 + high[b, a] + 0.0015 * math.sin(a * 0.05 + seed) * math.sin(b * 0.06))) for a in range(nx + 1)] for b in range(ny + 1)]
    mk.sheet(grid, cloth(i["cloth"], 300, 0.12), 0, 0)
    # A woven border in a deeper tone.
    edge, inner = cloth(i["cloth"], 300, -0.18), 0.11
    for x0, x1, y0, y1 in ((-w / 2 + inner, w / 2 - inner, -d / 2 + inner, -d / 2 + inner + 0.025), (-w / 2 + inner, w / 2 - inner, d / 2 - inner - 0.025, d / 2 - inner), (-w / 2 + inner, -w / 2 + inner + 0.025, -d / 2 + inner, d / 2 - inner), (w / 2 - inner - 0.025, w / 2 - inner, -d / 2 + inner, d / 2 - inner)):
        mk.box(x0, x1, y0, y1, 0.012, 0.0265, edge, 0.004)


def pot(mk, at, r, h, colour):
    mk.turned([(r * 0.68, 0), (r * 0.74, 0.01), (r * 0.98, h * 0.75), (r, h - 0.01), (r * 0.985, h), (r * 0.93, h), (r * 0.9, h - 0.03), (r * 0.88, h - 0.035)], painted(colour, 0.55), at, 64)
    mk.turned([(r * 0.88, 0), (r * 0.86, 0.012), (r * 0.5, 0.02), (0.001, 0.022)], painted("#2B211A", 0.95), (at[0], at[1], at[2] + h - 0.045), 40)


# Which plant: by its height, then by its number, so that two are not twins.
TREES = ["tree-1", "tree-2"]
BUSHES = ["leaves-1", "fern-1", "leaves-3", "leaves-2", "fern-2", "leaves-4"]


def plant(mk, i):
    w, h, k = min(i["w"], i["d"]), i["h"], i["n"]
    base = min(0.36, h * 0.32)
    pot(mk, (0, 0, 0), min(w * 0.36, 0.2), base, ("#E9E5DD", "#6F7467", "#D8CFC0")[k % 3])
    # The wide tree needs a wide place.
    kind = BUSHES if h < 0.7 else TREES if w >= 0.6 else TREES[:1]
    scan(mk, kind[k % len(kind)], (0, 0, base - 0.05), h - base + 0.05, k * 1.3)


def fronts(mk, x0, x1, z0, z1, y, mat, handle, n=None, pull=None):
    """Doors side by side with thin shadow gaps; handle: a slim bar near the top, the bottom, upright, or none."""
    n = n or (1 if x1 - x0 < 0.5 else 2)
    steel = pull or metal("#B9A27C", 0.3)
    for k in range(n):
        a, b = x0 + (x1 - x0) * k / n + 0.0015, x0 + (x1 - x0) * (k + 1) / n - 0.0015
        mk.box(a, b, y, y + 0.019, z0 + 0.0015, z1 - 0.0015, mat, 0.0018)
        if handle == "top":
            mk.box((a + b) / 2 - min(0.08, (b - a) / 4), (a + b) / 2 + min(0.08, (b - a) / 4), y - 0.022, y - 0.013, z1 - 0.05, z1 - 0.041, steel, 0.003)
            for s in (-1, 1):
                x = (a + b) / 2 + s * min(0.07, (b - a) / 5)
                mk.box(x - 0.004, x + 0.004, y - 0.016, y + 0.001, z1 - 0.0495, z1 - 0.0415, steel, 0.001)
        elif handle == "side":
            x = b - 0.035 if (k % 2 == 0 and n > 1) else a + 0.035
            zm, tall = (z0 + z1) / 2, min(0.32, (z1 - z0) / 3)
            mk.box(x - 0.005, x + 0.005, y - 0.026, y - 0.016, zm - tall / 2, zm + tall / 2, steel, 0.003)
            for s in (-1, 1):
                mk.box(x - 0.004, x + 0.004, y - 0.018, y + 0.001, zm + s * tall * 0.42 - 0.004, zm + s * tall * 0.42 + 0.004, steel, 0.001)


def faced(i, along):
    """Cabinet fronts: grain, or paint in the colour that the customer chose."""
    return painted(i["wood"], 0.38) if i["own"] and not i["grain"] else wood(i["wood"], along)


def kitchen(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    left, front, back, slab = -w / 2, -d / 2, d / 2, 0.03
    body = faced(i, 2)
    mk.box(left, w / 2, front + 0.06, back, 0, 0.1, painted("#1D1E20", 0.5), 0.002)
    mk.box(left, w / 2, front + 0.036, back, 0.1, h - slab, body, 0.002)
    top = stone(i["stone"])
    hole = None
    x = left
    for m in i["modules"]:
        x1, c = x + m["width"], x + m["width"] / 2
        if m["type"] == "DRAWERS":
            z = [0.1, 0.1 + (h - slab - 0.1) * 0.38, 0.1 + (h - slab - 0.1) * 0.74, h - slab - 0.004]
            for a, b in zip(z, z[1:], strict=False):
                fronts(mk, x, x1, a, b, front + 0.014, body, "top", 1)
        elif m["type"] == "FILLER":
            mk.box(x, x1, front + 0.018, front + 0.036, 0.1, h - slab, body, 0.001)
        else:
            fronts(mk, x, x1, 0.1, h - slab - 0.004, front + 0.014, body, "top")
        if m["type"] == "SINK" and not hole:
            hole = (c - min(0.25, m["width"] / 2 - 0.04), c + min(0.25, m["width"] / 2 - 0.04), front + 0.09, back - 0.13)
        if m["type"] == "HOB":
            hob(mk, c, min(0.6, m["width"] + 0.0), d, h)
            chimney(mk, c, min(0.6, m["width"]), back, i["ceiling"])
        x = x1
    if hole:
        a, b, y0, y1 = hole
        for q in ((left, a, front, back), (b, w / 2, front, back), (a, b, front, y0), (a, b, y1, back)):
            mk.box(*q, h - slab, h, top, 0.0008, 1)
        steel = metal("#C3C6C9", 0.22, 0)
        for q in ((a, a + 0.004, y0, y1), (b - 0.004, b, y0, y1), (a, b, y0, y0 + 0.004), (a, b, y1 - 0.004, y1)):
            mk.box(*q, h - 0.2, h - 0.004, steel, 0.001)
        mk.box(a, b, y0, y1, h - 0.205, h - 0.198, steel, 0.001)
        mk.turned([(0.04, 0), (0.04, 0.003), (0.03, 0.004)], metal("#9EA2A6", 0.3), ((a + b) / 2, (y0 + y1) / 2, h - 0.197), 40)
        tap(Maker(mk.base @ Matrix.Translation(((a + b) / 2, y1 + 0.05, h)), mk.hide), {})
    else:
        mk.box(left, w / 2, front, back, h - slab, h, top, 0.003)
    # A stone upstand between the worktop and the wall cabinets, and the cabinets with a light line under them.
    up = i["cab"]
    mk.box(left, w / 2, back - 0.012, back - 0.001, h, up["from"] if i["cabinets"] else h + 0.1, top, 0.001)
    for q in i["cabinets"]:
        a, b, y = left + q["from"], left + q["to"], back - up["depth"]
        mk.box(a, b, y + 0.02, back, up["from"], up["from"] + up["height"], body, 0.002)
        fronts(mk, a, b, up["from"], up["from"] + up["height"], y, body, None, max(1, round((b - a) / 0.45)))
        mk.box(a + 0.03, b - 0.03, back - 0.06, back - 0.045, up["from"] - 0.006, up["from"], glowing((1, 0.82, 0.62), i["line"]), 0.001)


def hob(mk, c, w, d, h):
    glass, iron = shiny("#08090A", 0.07, 0.4), painted("#17181A", 0.6)
    half = w / 2 - 0.01
    mk.box(c - half, c + half, -d * 0.38, d * 0.34, h, h + 0.007, glass, 0.003)
    for dx in (-half * 0.52, half * 0.52):
        for y, r in ((-d * 0.12, 0.05), (d * 0.19, 0.038)):
            x = c + dx
            mk.turned([(r, 0), (r, 0.008), (r * 0.8, 0.013), (r * 0.78, 0.018), (0.001, 0.019)], metal("#8C8F92", 0.35), (x, y, h + 0.007), 48)
            for k in range(4):
                a = math.pi / 4 + k * math.pi / 2
                p, q = (x + math.cos(a) * 0.03, y + math.sin(a) * 0.03), (x + math.cos(a) * 0.105, y + math.sin(a) * 0.08)
                mk.pipe([(*p, h + 0.036), (*q, h + 0.036), (q[0], q[1], h + 0.007)], 0.0045, iron)
    for k in range(4):
        mk.turned([(0.017, 0), (0.016, 0.018), (0.013, 0.021)], metal("#C9CBCD", 0.25), (c + (k - 1.5) * 0.062, -d * 0.335, h + 0.007), 32)


def chimney(mk, c, w, back, ceiling):
    steel, dark = metal("#BFC2C5", 0.26, 0), painted("#1A1B1D", 0.5)
    z = 1.5
    # A slanted glass-fronted hood and its duct up to the ceiling cabinets.
    points = [(c - w / 2, back, z), (c + w / 2, back, z), (c - w / 2, back - 0.42, z), (c + w / 2, back - 0.42, z), (c - w / 2, back, z + 0.26), (c + w / 2, back, z + 0.26), (c - w / 2, back - 0.42, z + 0.05), (c + w / 2, back - 0.42, z + 0.05)]
    mk.mesh(points, [(0, 1, 3, 2), (2, 3, 7, 6), (6, 7, 5, 4), (0, 2, 6, 4), (1, 5, 7, 3), (0, 4, 5, 1)], steel, smooth=False)
    mk.box(c - w / 2 + 0.02, c + w / 2 - 0.02, back - 0.4, back - 0.02, z - 0.004, z + 0.001, dark, 0.001)
    mk.box(c - 0.13, c + 0.13, back - 0.24, back - 0.002, z + 0.2, ceiling - 0.006, steel, 0.003)


def wardrobe(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    body = faced(i, 2)
    mk.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + 0.05, d / 2, 0, 0.07, painted("#232427", 0.5), 0.001)
    mk.box(-w / 2, w / 2, -d / 2 + 0.034, d / 2, 0.07, h, body, 0.002)
    x = -w / 2
    for k, m in enumerate(i["modules"]):
        x1 = x + m["width"]
        if i["sliding"]:
            y = -d / 2 + (0.018 if k % 2 else 0)
            mk.box(x + 0.002, x1 - 0.002, y, y + 0.018, 0.075, h - 0.005, body if k % 2 else mirror(), 0.002)
            for e in (x + 0.002, x1 - 0.016):
                mk.box(e, e + 0.014, y - 0.004, y + 0.018, 0.075, h - 0.005, metal("#2E2F31", 0.35), 0.001)
        else:
            fronts(mk, x, x1, 0.07, h, -d / 2 + 0.014, body, "side")
        if i["loft"]:
            fronts(mk, x, x1, h, h + i["loft"] - 0.005, -d / 2 + 0.014, body, None)
        x = x1
    if i["loft"]:
        mk.box(-w / 2, w / 2, -d / 2 + 0.034, d / 2, h, h + i["loft"], body, 0.002)


def mirror():
    return metal("#E6EAEC", 0.015)


CHINA = ("#F4F4F2", 0.07, 0.6)


def oval(rx, ry, z, dy=0.0, n=72, power=2.3):
    """One ring of a rounded shape."""
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        out.append((math.copysign(abs(c) ** (2 / power), c) * rx, math.copysign(abs(s) ** (2 / power), s) * ry + dy, z))
    return out


def lofted(mk, rings, mat, close=True):
    n = len(rings[0])
    faces = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(rings) - 1) for i in range(n)]
    if close:
        faces += [tuple(reversed(range(n))), tuple(range((len(rings) - 1) * n, len(rings) * n))]
    return mk.mesh([p for r in rings for p in r], faces, mat)


def toilet(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    china, seat = shiny(*CHINA), min(0.41, h * 0.55)
    long, mid = d * 0.36, -d * 0.12
    lofted(mk, [oval(w * 0.3, long * 0.75, 0, 0.02), oval(w * 0.29, long * 0.74, 0.03, 0.02), oval(w * 0.31, long * 0.8, seat * 0.45, 0), oval(w * 0.45, long * 0.98, seat * 0.85, mid + 0.02), oval(w * 0.47, long, seat - 0.02, mid)], china)
    lofted(mk, [oval(w * 0.475, long * 1.01, seat - 0.018, mid), oval(w * 0.48, long * 1.02, seat, mid), oval(w * 0.475, long * 1.01, seat + 0.018, mid), oval(w * 0.45, long * 0.97, seat + 0.026, mid), oval(0.01, 0.01, seat + 0.029, mid)], china)
    mk.box(-w * 0.44, w * 0.44, d / 2 - 0.17, d / 2, seat * 0.6, h - 0.025, china, 0.03, 6)
    mk.box(-w * 0.46, w * 0.46, d / 2 - 0.18, d / 2, h - 0.024, h, china, 0.01, 4)
    for s, r in ((-0.012, 0.02), (0.024, 0.013)):
        mk.turned([(r, 0), (r, 0.004), (r * 0.9, 0.006)], metal("#D2D4D6", 0.12), (s, d / 2 - 0.09, h), 40)


def basin(mk, i):
    w, d, h = i["w"], i["d"], i["h"]
    body = faced(i, 0)
    # A wall-hung cabinet with a stone top and a bowl on it.
    mk.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + 0.03, d / 2, h * 0.4, h - 0.12, body, 0.003)
    fronts(mk, -w / 2 + 0.01, w / 2 - 0.01, h * 0.4, h - 0.12, -d / 2 + 0.01, body, "top", 2 if w > 0.7 else 1)
    mk.box(-w / 2, w / 2, -d / 2, d / 2, h - 0.12, h - 0.095, stone(i["stone"]), 0.002)
    rx, ry, b, t = min(0.24, w * 0.4), min(0.17, d * 0.36), h - 0.095, h + 0.03
    dy = -0.03
    lofted(mk, [oval(rx * 0.7, ry * 0.7, b, dy), oval(rx * 0.88, ry * 0.88, b + 0.04, dy), oval(rx, ry, t - 0.004, dy), oval(rx * 0.99, ry * 0.99, t, dy), oval(rx * 0.965, ry * 0.955, t - 0.002, dy), oval(rx * 0.86, ry * 0.85, b + 0.05, dy), oval(rx * 0.5, ry * 0.5, b + 0.022, dy), oval(0.012, 0.012, b + 0.018, dy)], shiny(*CHINA))
    chrome = metal("#D2D4D6", 0.08)
    y = d / 2 - 0.05
    mk.turned([(0.022, 0), (0.022, 0.008), (0.015, 0.014), (0.014, 0.23), (0.012, 0.24)], chrome, (0, y, b), 40)
    mk.pipe([(0, y, b + 0.2), (0, y - 0.06, b + 0.215), (0, y - 0.125, b + 0.195)], 0.009, chrome)


def clear_glass():
    """Thin glass: you look straight through it, with a faint reflection."""

    def build(tree, p, out):
        clear, shine, mix = (tree.nodes.new(k) for k in ("ShaderNodeBsdfTransparent", "ShaderNodeBsdfGlossy", "ShaderNodeMixShader"))
        clear.inputs["Color"].default_value, shine.inputs["Roughness"].default_value, mix.inputs[0].default_value = (0.96, 0.988, 0.98, 1), 0.0, 0.05
        for a, b in ((clear.outputs[0], mix.inputs[1]), (shine.outputs[0], mix.inputs[2]), (mix.outputs[0], out.inputs["Surface"])):
            tree.links.new(a, b)
        tree.nodes.remove(p)

    return material(("glass",), build)


def shower(mk, i):
    w, d, h = i["w"], i["d"], min(i["h"], 2.1)
    chrome = metal("#D2D4D6", 0.08)
    mk.box(-w / 2, w / 2, -d / 2, d / 2, 0, 0.03, stone("#D9DADA"), 0.006, 3)
    mk.box(-w * 0.35, w * 0.35, d / 2 - 0.12, d / 2 - 0.05, 0.03, 0.033, metal("#A9ACAF", 0.3, 0), 0.001)
    pane = clear_glass()
    for q in ((-w / 2, w / 2, -d / 2, -d / 2 + 0.008), (w / 2 - 0.008, w / 2, -d / 2, d / 2)) if not i.get("side") else ((-w / 2, w / 2, -d / 2, -d / 2 + 0.008), (-w / 2, -w / 2 + 0.008, -d / 2, d / 2)):
        mk.box(*q, 0.03, h, pane, 0.001, 1)
    # A slim dark frame, so that the glass is seen.
    dark = painted("#1C1D1F", 0.35)
    for x, y in ((-w / 2, -d / 2), (w / 2 - 0.02, -d / 2), (w / 2 - 0.02, d / 2 - 0.02)):
        mk.box(x, x + 0.02, y, y + 0.02, 0.03, h, dark, 0.002)
    for z in (0.03, h - 0.02):
        mk.box(-w / 2, w / 2, -d / 2, -d / 2 + 0.02, z, z + 0.02, dark, 0.002)
        mk.box(w / 2 - 0.02, w / 2, -d / 2, d / 2, z, z + 0.02, dark, 0.002)
    y = d / 2 - 0.03
    mk.pipe([(0, y, 1.05), (0, y, 2.02), (0, y - 0.06, 2.1), (0, y - 0.3, 2.1), (0, y - 0.33, 2.07)], 0.0095, chrome)
    mk.turned([(0.115, 0), (0.115, 0.007), (0.02, 0.012), (0.012, 0.03)], chrome, (0, y - 0.33, 2.045), 64)
    mk.pipe([(-0.09, y - 0.01, 1.05), (0.09, y - 0.01, 1.05)], 0.017, chrome)
    mk.pipe([(0.16, y - 0.02, 1.55), (0.16, y - 0.07, 1.6), (0.16, y - 0.08, 1.75)], 0.011, chrome)


KINDS = {
    "SOFA": sofa, "ARMCHAIR": armchair, "BED_KING": bed, "BED_QUEEN": bed, "BED_SINGLE": bed, "DINING_TABLE": table, "COFFEE_TABLE": table, "CHAIR": chair,
    "TV_UNIT": drawers, "NIGHTSTAND": drawers, "STORAGE": drawers, "TV": television, "FRIDGE": fridge, "WASHING_MACHINE": washer, "RUG": rug, "PLANT": plant,
    "KITCHEN_COUNTER": kitchen, "WARDROBE": wardrobe, "TOILET": toilet, "BASIN": basin, "SHOWER": shower,
}  # fmt: skip


# ---------- Decoration: what makes a room look lived in. Not part of the design, and the picture says so. ----------
def curtain(mk, p):
    """Two linen curtains beside a window, on a rail."""
    w, h = p["w"], p["h"]
    rail = metal("#3A3A3C", 0.35)
    mk.pipe([(-w / 2 - 0.34, -0.09, h), (0, -0.09, h), (w / 2 + 0.34, -0.09, h)], 0.011, rail)
    for s in (-1, 1):
        mk.turned([(0.001, -0.02), (0.018, -0.01), (0.02, 0), (0.018, 0.01), (0.001, 0.02)], rail, (s * (w / 2 + 0.36), -0.09, h), 24, (0, math.radians(90), 0))
        wide, seed, waves = 0.42, rng.random() * 9, 6.5
        x0 = s * (w / 2 + 0.31)
        grid = []
        for b in range(41):
            t = b / 40
            row = []
            for a in range(161):
                u = a / 160
                loose = 0.6 + 0.4 * t
                y = -0.09 + math.sin(u * waves * 2 * math.pi + seed) * 0.034 * loose + 0.012 * math.sin(u * 23 + seed + t * 2)
                row.append((x0 - s * wide * u * (1 - 0.05 * math.sin(t * math.pi)) + 0.008 * math.sin(t * 5 + u * 9), y, h - 0.012 - (h - 0.025) * t))
            grid.append(row)
        mk.sheet(grid, sheer(p.get("colour", "#EFE9DD")), 0.0015, 1)


def skirting(mk, p):
    mk.box(-p["w"] / 2, p["w"] / 2, -0.014, 0, 0, 0.085, painted("#F3F2EF", 0.35), 0.004, 3)


def art(mk, p):
    """A framed print in quiet shapes of our own."""
    w, h, k = p["w"], p["h"], p["n"]
    mk.box(-w / 2, w / 2, -0.028, 0, -h / 2, h / 2, wood(p["wood"], 0, -0.1), 0.003)
    mk.box(-w / 2 + 0.015, w / 2 - 0.015, -0.03, -0.02, -h / 2 + 0.015, h / 2 - 0.015, painted("#F6F4EF", 0.9), 0.001)
    tones = [("#B7694A", "#2F4A46", "#D9B98C"), ("#51645A", "#C98F6B", "#26374F"), ("#8A9A86", "#3A3F45", "#C9A27A")][k % 3]
    flat = (math.radians(90), 0, 0)
    mk.turned([(w * 0.21, 0), (w * 0.21, 0.001)], painted(tones[0], 0.9), (w * (0.1 if k % 2 else -0.08), -0.0302, h * 0.12), 64, flat)
    mk.box(-w * 0.3, w * (0.06 if k % 2 else 0.24), -0.0335, -0.032, -h * 0.34, -h * 0.02, painted(tones[1], 0.9), 0.0005)
    mk.box(-w * 0.02, w * 0.3, -0.0355, -0.034, -h * 0.26, -h * 0.12, painted(tones[2], 0.9), 0.0005)


def vase(mk, p):
    name = f"ceramic_vase_0{1 + p['n'] % 2}"
    scan(mk, name, (0, 0, 0), p["h"])


def books(mk, p):
    z = 0.0
    for k, (tone, thick) in enumerate((("#3F5A5C", 0.032), ("#D6CBB8", 0.024), ("#A65F43", 0.028))):
        a, w, d = (k * 0.7 % 1 - 0.4) * 0.16, 0.24 - k * 0.012, 0.17 - k * 0.008
        mk.box(-w / 2, w / 2, -d / 2, d / 2, z, z + thick, painted(tone, 0.6), 0.002, 2, (0, 0, a))
        mk.box(-w / 2 + 0.004, w / 2 + 0.0015, -d / 2 - 0.0015, d / 2 - 0.004, z + 0.003, z + thick - 0.003, painted("#EFEBE2", 0.9), 0.0005, 1, (0, 0, a))
        z += thick + 0.0005


def lamp(mk, p):
    """A bedside or side table lamp; it glows in the evening."""
    h = p["h"]
    mk.turned([(0.06, 0), (0.075, 0.012), (0.085, 0.06), (0.078, 0.13), (0.045, 0.18), (0.018, 0.2), (0.012, 0.23), (0.012, h * 0.62)], painted("#E4DED2", 0.5), (0, 0, 0), 56)
    r, n = 0.15, 72
    ring = [(r * 0.78 * math.cos(2 * math.pi * k / n), r * 0.78 * math.sin(2 * math.pi * k / n), h) for k in range(n)], [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), h * 0.58) for k in range(n)]
    mk.mesh(ring[0] + ring[1], [(k, k + n, (k + 1) % n + n, (k + 1) % n) for k in range(n)], sheer("#F3EADB"))
    if p.get("on"):
        light = bpy.data.lights.new("table lamp", "POINT")
        light.energy, light.shadow_soft_size, light.color = p["on"], 0.045, (1.0, 0.72, 0.45)
        ob = bpy.data.objects.new("table lamp", light)
        ob.matrix_world = mk.base @ Matrix.Translation((0, 0, h * 0.74))
        bpy.context.scene.collection.objects.link(ob)


def small_plant(mk, p):
    scan(mk, ("potted_plant_04", "potted_plant_02")[p["n"] % 2], (0, 0, 0), p["h"], p["n"] * 0.9)


def fruit(mk, p):
    scan(mk, "wooden_bowl_01", (0, 0, 0), None, 0.4, 0.3)
    for k, (x, y, z) in enumerate(((0.05, 0.02, 0.035), (-0.045, 0.035, 0.035), (0.0, -0.05, 0.035), (0.005, 0.01, 0.085))):
        scan(mk, "food_apple_01" if k % 2 else "food_lime_01", (x, y, z), 0.072 if k % 2 else 0.06, k * 1.9)


def kettle(mk, p):
    steel = metal("#C8CACC", 0.12)
    mk.turned([(0.082, 0), (0.088, 0.008), (0.086, 0.06), (0.07, 0.15), (0.058, 0.185), (0.055, 0.19), (0.03, 0.2), (0.001, 0.203)], steel, (0, 0, 0.018), 64)
    mk.turned([(0.09, 0), (0.09, 0.016), (0.085, 0.018)], painted("#161719", 0.4), (0, 0, 0), 64)
    mk.pipe([(0.06, 0, 0.19), (0.115, 0, 0.18), (0.12, 0, 0.11), (0.085, 0, 0.05)], 0.0095, painted("#161719", 0.35))
    mk.pipe([(-0.062, 0, 0.15), (-0.09, 0, 0.175), (-0.103, 0, 0.196)], 0.013, steel)


def board(mk, p):
    """A cutting board and jars against the wall."""
    mk.box(-0.14, 0.14, -0.045, -0.025, 0.0, 0.38, wood("#B98C5E", 2), 0.014, 4, (math.radians(-7), 0, 0))
    for k, (x, h) in enumerate(((0.24, 0.17), (0.35, 0.13))):
        mk.turned([(0.045, 0), (0.048, 0.006), (0.048, h - 0.02), (0.044, h - 0.012), (0.044, h)], painted(("#ECE7DC", "#59645B")[k], 0.35), (x, -0.07, 0), 48)
        mk.turned([(0.046, 0), (0.047, 0.018), (0.04, 0.022)], wood("#A8713F", 0), (x, -0.07, h), 48)


def cookpot(mk, p):
    enamel = shiny("#2F4A46", 0.12, 0.6)
    mk.turned([(0.1, 0), (0.115, 0.008), (0.118, 0.1), (0.122, 0.112), (0.12, 0.118), (0.09, 0.136), (0.03, 0.146), (0.001, 0.147)], enamel, (0, 0, 0), 72)
    mk.turned([(0.012, 0), (0.01, 0.014), (0.02, 0.022), (0.016, 0.032)], metal("#C2A878", 0.25), (0, 0, 0.145), 32)
    for s in (-1, 1):
        mk.pipe([(s * 0.112, -0.04, 0.085), (s * 0.152, -0.025, 0.09), (s * 0.152, 0.025, 0.09), (s * 0.112, 0.04, 0.085)], 0.007, enamel)


def tap(mk, p):
    chrome = metal("#D2D4D6", 0.08)
    mk.turned([(0.026, 0), (0.026, 0.01), (0.017, 0.016), (0.016, 0.07)], chrome, (0, 0, 0), 40)
    mk.pipe([(0, 0, 0.05), (0, 0, 0.27), (0, -0.05, 0.345), (0, -0.13, 0.34), (0, -0.17, 0.27), (0, -0.172, 0.235)], 0.0115, chrome)
    mk.pipe([(0.014, 0, 0.045), (0.05, 0, 0.055), (0.085, 0, 0.075)], 0.006, chrome)


def looking_glass(mk, p):
    """A round mirror with a thin frame."""
    r, flat = p["w"] / 2, (math.radians(90), 0, 0)
    mk.turned([(r, 0), (r, 0.018), (r - 0.008, 0.02), (r - 0.01, 0.014)], metal("#2B2C2E", 0.35), (0, 0, 0), 96, flat)
    mk.turned([(r - 0.01, 0), (r - 0.01, 0.0145)], mirror(), (0, 0, 0), 96, flat)


DECOR = {"curtain": curtain, "skirting": skirting, "art": art, "vase": vase, "books": books, "lamp": lamp, "small-plant": small_plant, "fruit": fruit, "kettle": kettle, "board": board, "cookpot": cookpot, "mirror": looking_glass}
