"""Builds the jointed mannequin bodies in Blender: `exec(open(path).read()); build(src_glb, out_glb)`.

Each mannequin is drawn around the skeleton of one of our body models and takes its girths from that body, so every body
type keeps its own build. Parts are rigid: every shell and joint ball follows a single bone.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

RING = 28
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


class Body:
    def __init__(self, obj):
        mesh = obj.data
        co = np.empty(len(mesh.vertices) * 3)
        mesh.vertices.foreach_get('co', co)
        self.co = co.reshape(-1, 3) @ np.array(obj.matrix_world.to_3x3()).T + np.array(obj.matrix_world.translation)
        edges = np.empty(len(mesh.edges) * 2, dtype=np.int32)
        mesh.edges.foreach_get('vertices', edges)
        self.a, self.b = self.co[edges[0::2]], self.co[edges[1::2]]

    def section(self, p, axis, u, v, limit=0.15, limit_u=None):
        """Half-widths and centre offsets of the body's cut at `p` across `axis`, on `u` and `v`."""
        p, axis = np.array(p), np.array(axis)
        ta, tb = (self.a - p) @ axis, (self.b - p) @ axis
        cross = (ta * tb) < 0
        k = (ta[cross] / (ta[cross] - tb[cross]))[:, None]
        d = self.a[cross] + (self.b[cross] - self.a[cross]) * k - p
        du, dv = d @ np.array(u), d @ np.array(v)
        near = (np.abs(du) < limit_u) if limit_u else (du * du + dv * dv < limit * limit)
        if near.sum() < 4:
            return None
        lo_u, hi_u, lo_v, hi_v = du[near].min(), du[near].max(), dv[near].min(), dv[near].max()
        return (hi_u - lo_u) / 2, (hi_v - lo_v) / 2, (hi_u + lo_u) / 2, (hi_v + lo_v) / 2


class Parts:
    def __init__(self):
        self.bm = {'Mannequin': bmesh.new(), 'Joints': bmesh.new()}
        self.groups = {'Mannequin': [], 'Joints': []}

    def lathe(self, rings, u, v, bone, kind='Mannequin'):
        """`rings` are (centre, radius on u, radius on v) from one end to the other; both ends close on a point."""
        bm = self.bm[kind]
        first = len(bm.verts)
        loops = []
        for c, ru, rv in rings:
            loops.append([bm.verts.new(c + u * (math.cos(a) * ru) + v * (math.sin(a) * rv)) for a in (2 * math.pi * i / RING for i in range(RING))])
        ends = [bm.verts.new(rings[0][0]), bm.verts.new(rings[-1][0])]
        flip = u.cross(v).dot(rings[-1][0] - rings[0][0]) < 0
        face = (lambda vs: bm.faces.new(vs[::-1])) if flip else bm.faces.new
        for a, b in zip(loops, loops[1:]):
            for i in range(RING):
                j = (i + 1) % RING
                face([a[i], a[j], b[j], b[i]])
        for i in range(RING):
            j = (i + 1) % RING
            face([ends[0], loops[0][j], loops[0][i]])
            face([ends[1], loops[-1][i], loops[-1][j]])
        for f in bm.faces:
            f.smooth = True
        self.groups[kind].append((bone, range(first, len(bm.verts))))

    def shell(self, p0, p1, sections, u, v, bone, cap0=0.03, cap1=0.03, steps=10):
        """A shell from `p0` to `p1` with rounded ends; `sections` are (radius on u, radius on v) spread evenly along it."""
        axis = (p1 - p0).normalized()
        length = (p1 - p0).length
        cap0, cap1 = min(cap0, length * 0.45), min(cap1, length * 0.45)
        def at(t):
            x = t * (len(sections) - 1)
            i = min(int(x), len(sections) - 2)
            f = x - i
            f = f * f * (3 - 2 * f)
            return lerp(sections[i][0], sections[i + 1][0], f), lerp(sections[i][1], sections[i + 1][1], f)
        rings = []
        for i in range(1, 6):
            a = i / 5 * math.pi / 2
            rings.append((p0 + axis * (cap0 * (1 - math.cos(a))), sections[0][0] * math.sin(a), sections[0][1] * math.sin(a)))
        for i in range(1, steps):
            t = i / steps
            rings.append((p0 + axis * (cap0 + (length - cap0 - cap1) * t), *at(t)))
        for i in range(5, 0, -1):
            a = i / 5 * math.pi / 2
            rings.append((p1 - axis * (cap1 * (1 - math.cos(a))), sections[-1][0] * math.sin(a), sections[-1][1] * math.sin(a)))
        self.lathe(rings, u, v, bone)

    def ball(self, c, r, bone, squash=(1, 1, 1), kind='Joints'):
        rings = [(c - Z * (r * squash[2] * math.cos(a)), r * squash[0] * math.sin(a), r * squash[1] * math.sin(a)) for a in (math.pi * i / 14 for i in range(1, 14))]
        self.lathe(rings, X, Y, bone, kind)

    def finish(self, armature):
        out = []
        for kind, bm in self.bm.items():
            mesh = bpy.data.meshes.new(kind)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new(kind, mesh)
            bpy.context.scene.collection.objects.link(obj)
            for i, (bone, _) in enumerate(self.groups[kind]):
                group = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
                group.add(list(self.groups[kind][i][1]), 1.0, 'REPLACE')
            material = bpy.data.materials.new(kind)
            material.diffuse_color = (0.85, 0.85, 0.85, 1) if kind == 'Mannequin' else (0.55, 0.55, 0.55, 1)
            mesh.materials.append(material)
            obj.parent = armature
            obj.modifiers.new('Armature', 'ARMATURE').object = armature
            out.append(obj)
        return out


def lerp(a, b, t):
    return a + (b - a) * t


def limb(parts, body, joints, bones, u, v, limit, girth, ball_scale=1.0, most_u=None):
    """Shells between consecutive `joints`, each on its `bones` entry, with a ball at every joint that follows the part below it.

    `girth` gives each shell's thickness against the body's at its two ends; `most_u` keeps a shell from growing past the body's middle.
    """
    ends = []
    for i, (a, b) in enumerate(zip(joints, joints[1:])):
        axis = (b - a).normalized()
        spots = (0.14, 0.3, 0.5, 0.7, 0.88)
        cuts = [body.section(lerp(a, b, t), axis, u, v, limit=limit) for t in spots]
        known = [c for c in cuts if c]
        cuts = [(c or known[0])[:2] for c in cuts]
        cuts = [(min(c[0] * lerp(*girth[i], t), most_u or 9), c[1] * lerp(*girth[i], t)) for c, t in zip(cuts, spots)]
        even = [sorted(c[k] for c in cuts)[2] * 1.18 for k in (0, 1)]
        cuts = [(min(c[0], even[0]), min(c[1], even[1])) for c in cuts]
        r_a = ends[-1] if ends else min(cuts[0]) * ball_scale
        r_b = min(cuts[-1]) * 1.1
        ends.append(r_b)
        parts.ball(a, r_a, bones[i])
        parts.shell(a + axis * (r_a * 0.5), b - axis * (r_b * 0.6), cuts, u, v, bones[i], cap0=r_a * 0.45, cap1=r_b * 0.45)
    return ends[-1]


def build(src, out):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials):
        for item in list(block):
            block.remove(item)
    bpy.ops.import_scene.gltf(filepath=src)
    armature = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    skinned = [o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() == armature]
    body = Body(max(skinned, key=lambda o: len(o.data.vertices)))
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        bpy.data.objects.remove(o, do_unlink=True)
    armature.name = 'Armature'
    head_of = {b.name: armature.matrix_world @ b.head_local for b in armature.data.bones}
    tail_of = {b.name: armature.matrix_world @ b.tail_local for b in armature.data.bones}
    parts = Parts()
    co = body.co
    tall = co[:, 2].max()

    for side, sx in (('l', 1), ('r', -1)):
        b = lambda name: f'{name}_{side}'
        shoulder, elbow, wrist = head_of[b('upperarm')], head_of[b('lowerarm')], head_of[b('hand')]
        wrist_r = limb(parts, body, [shoulder, elbow, wrist], [b('upperarm'), b('lowerarm')], Y, Z, 0.11, [(1.14, 1.14), (1.16, 1.4)], 1.1)
        out_x = X * sx
        parts.ball(wrist, wrist_r, b('hand'))
        fingers = ['index', 'middle', 'ring', 'pinky']
        knuckles = [head_of[b(f'{f}_01')] for f in fingers]
        finger_r = tall * 0.0078
        across = [k.y for k in knuckles]
        mid_y, half = (max(across) + min(across)) / 2, (max(across) - min(across)) / 2 + finger_r
        palm_end = Vector((sum(k.x for k in knuckles) / 4 + sx * finger_r, mid_y, sum(k.z for k in knuckles) / 4))
        parts.shell(wrist + out_x * (wrist_r * 0.3), palm_end, [(wrist_r * 0.95, wrist_r * 0.7), (half, finger_r * 1.25), (half, finger_r * 1.15)], Y, Z, b('hand'), 0.01, finger_r)
        for f in fingers:
            parts.shell(head_of[b(f'{f}_01')], head_of[b(f'{f}_04_leaf')], [(finger_r, finger_r), (finger_r * 0.85, finger_r * 0.85)], Y, Z, b(f'{f}_01'), finger_r, finger_r, steps=4)
        parts.shell(head_of[b('thumb_01')], head_of[b('thumb_04_leaf')], [(finger_r * 1.25, finger_r * 1.25), (finger_r, finger_r)], Z, out_x, b('thumb_01'), finger_r, finger_r, steps=4)

        hip, knee, ankle = head_of[b('thigh')], head_of[b('calf')], head_of[b('foot')]
        ankle_r = limb(parts, body, [hip, knee, ankle], [b('thigh'), b('calf')], X, Y, min(0.12, abs(hip.x) * 1.08), [(1.16, 1.18), (1.3, 1.2)], 1.0, most_u=abs(hip.x) * 0.99)
        ball = head_of[b('ball')]
        near = co[(np.abs(co[:, 0] - hip.x) < 0.09) & (co[:, 2] < ankle.z + 0.02)]
        heel_y, toe_y = near[:, 1].max() + tall * 0.008, near[:, 1].min() - tall * 0.012
        half_w = min((near[:, 0].max() - near[:, 0].min()) / 2 * 1.15, abs(hip.x) * 0.97)
        top = min(ankle.z * 1.45, tall * 0.075)
        parts.ball(ankle, min(max(ankle_r, half_w * 0.6), ankle.z * 0.85), b('foot'))

        def piece(y0, y1, heights, widths, bone, c0, c1):
            a, c = Vector((hip.x, y0, 0.002 + heights[0] / 2)), Vector((hip.x, y1, 0.002 + heights[-1] / 2))
            parts.shell(a, c, [(w, h / 2) for w, h in zip(widths, heights)], X, Z, bone, c0, c1, steps=6)

        piece(heel_y, ball.y - 0.012, [top * 0.85, top, top * 0.7], [half_w * 0.82, half_w * 0.95, half_w], b('foot'), 0.03, 0.012)
        piece(ball.y + 0.012, toe_y, [top * 0.68, top * 0.55], [half_w, half_w * 0.92], b('ball'), 0.012, 0.035)

    hips_z = head_of['thigh_l'].z
    mid = co[(np.abs(co[:, 0]) < 0.02) & (co[:, 2] > hips_z - 0.25) & (co[:, 2] < hips_z)]
    crotch = mid[:, 2].min() if len(mid) else hips_z - 0.09
    spine = [head_of['spine_01'], head_of['spine_02'], head_of['spine_03'], head_of['neck_01']]
    shoulder_x = head_of['upperarm_l'].x

    def torso(z0, z1, lim, bone, cap0, cap1, n=7, wide=1.0, deep=1.0, top_lim=None, most=9):
        samples = []
        for i in range(n + 1):
            z = lerp(z0, z1, i / n)
            c = body.section(Vector((0, 0, z)), Z, X, Y, limit_u=lerp(lim, top_lim or lim, i / n))
            if c:
                samples.append((Vector((c[2], c[3], z)), min(c[0] * wide, most), c[1] * deep))
        first, last = samples[0], samples[-1]
        rings = []
        for i in range(1, 5):
            a = i / 5 * math.pi / 2
            rings.append((first[0] - Z * (cap0 * math.cos(a)), first[1] * math.sin(a), first[2] * math.sin(a)))
        rings += samples
        for i in range(4, 0, -1):
            a = i / 5 * math.pi / 2
            rings.append((last[0] + Z * (cap1 * math.cos(a)), last[1] * math.sin(a), last[2] * math.sin(a)))
        parts.lathe(rings, X, Y, bone)

    waist_z = spine[0].z
    torso(hips_z + 0.01, waist_z - 0.012, 0.3, 'pelvis', hips_z + 0.01 - crotch, 0.02, n=4, wide=1.02, deep=1.08)
    chest_z0 = lerp(spine[1].z, spine[2].z, 0.45)
    torso(waist_z - 0.04, chest_z0 + 0.05, 0.3, 'spine_02', 0.02, 0.02, n=5, wide=0.94, deep=1.0)
    torso(chest_z0, spine[3].z - 0.025, shoulder_x + 0.03, 'spine_03', 0.03, 0.06, n=8, wide=1.04, deep=1.12, top_lim=shoulder_x - 0.01, most=shoulder_x * 0.98)

    neck0, neck1 = head_of['neck_01'], head_of['head']
    neck = body.section(lerp(neck0, neck1, 0.6), Z, X, Y, limit=0.09)
    neck_r = (min(neck[0], neck[1]) if neck else 0.05) * 1.05
    parts.ball(neck0 - Z * 0.005, neck_r * 1.12, 'neck_01')
    parts.shell(neck0, neck1 + (neck1 - neck0).normalized() * 0.03, [(neck_r, neck_r), (neck_r * 0.9, neck_r * 0.9)], X, Y, 'neck_01', 0.01, 0.01, steps=3)
    skull = co[co[:, 2] > neck1.z]
    lo, hi = skull.min(axis=0), skull.max(axis=0)
    bottom = neck1.z - 0.04
    centre = Vector((0, (lo[1] + hi[1]) / 2, (hi[2] + bottom) / 2))
    rx, ry, rz = (hi[0] - lo[0]) / 2 * 1.04, (hi[1] - lo[1]) / 2 * 1.04, (hi[2] - bottom) / 2
    rings = []
    for i in range(1, 20):
        a = math.pi * i / 20
        down = max(0.0, math.cos(a))
        rings.append((centre - Z * (rz * math.cos(a)) - Y * (ry * 0.22 * down), rx * math.sin(a) * (1 - 0.24 * down), ry * math.sin(a) * (1 - 0.2 * down)))
    parts.lathe(rings, X, Y, 'head')

    def skin(dz):
        """The head's front and side at a height above its middle: (front y, half width)."""
        a = math.acos(max(-1.0, min(1.0, -dz / rz)))
        down = max(0.0, math.cos(a))
        return centre.y - ry * 0.22 * down - ry * math.sin(a) * (1 - 0.2 * down), rx * math.sin(a) * (1 - 0.24 * down)

    brow, tip = rz * 0.08, -rz * 0.24
    parts.shell(
        Vector((0, skin(brow)[0] + ry * 0.1, centre.z + brow)), Vector((0, skin(tip)[0] - ry * 0.04, centre.z + tip)),
        [(rx * 0.1, ry * 0.12), (rx * 0.16, ry * 0.16), (rx * 0.2, ry * 0.17)], X, Y, 'head', rz * 0.06, rz * 0.05, steps=5,
    )
    for sx in (1, -1):
        parts.ball(Vector((sx * skin(-rz * 0.12)[1] * 0.97, centre.y + ry * 0.1, centre.z - rz * 0.12)), 1, 'head', squash=(rx * 0.09, ry * 0.2, rz * 0.2), kind='Mannequin')

    objects = parts.finish(armature)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [armature, *objects]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = armature
    if out:
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_skins=True, export_apply=False)
    return {o.name: len(o.data.vertices) for o in objects}
