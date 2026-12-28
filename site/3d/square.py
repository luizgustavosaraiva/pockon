"""The square gadget, Waveshare ESP32-S3-Touch-LCD-1.54, from the maker's size drawing: 46 x 46 x 22.5 mm, corners of
5.8 mm, a black glass of 40.15 mm, a screen of 28.12 mm, three buttons of 5.6 mm on top. Units: 1 = 10 mm.
The screen faces +Z, its top is +Y, as in round.py."""
import math
import bmesh, bpy
from mathutils import Matrix
import round as R

HALF, CORNER, TOP, BACK = 2.3, .58, 1.125, -1.125
GLASS, SCREEN_R = 2.0075, 1.406
BUTTON_Z = BACK + .96


def outline(half, corner, n=24):
    pts = []
    for q in range(4):
        cx, cy = ((1, 1), (-1, 1), (-1, -1), (1, -1))[q]
        for i in range(n + 1):
            a = math.pi / 2 * (q + i / n)
            pts.append((cx * (half - corner) + corner * math.cos(a), cy * (half - corner) + corner * math.sin(a)))
    return pts


def slab(name, layers, material, parent):
    """Rounded squares, one over the other: (half, corner, z)."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, y in outline(h, c)] for h, c, z in layers]
    for a, b in zip(rings, rings[1:]):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0][::-1]), bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return R.finish(bm, name, material, parent)


def edge(half, corner, z, r, up, n=10):
    out = []
    for i in range(n + 1):
        a = math.pi / 2 * i / n
        k = 1 - math.cos(a) if up else 1 - math.sin(a)
        out.append((half - r * k, corner - r * k * .9, z + (-r + r * math.sin(a) if up else r - r * math.cos(a))))
    return out


def rod(name, rad, depth, material, parent, matrix, bevel=0.):
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=rad, depth=depth)
    o = bpy.context.object
    o.name = name
    if bevel:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6 and e.verts[0].co.z > 0], offset=bevel, segments=5, affect="EDGES")
        bm.to_mesh(o.data), bm.free()
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    o.data.transform(matrix)
    o.parent = parent
    if material:
        o.data.materials.append(material)
    return o


def pill(name, wide, tall, deep, parent, matrix):
    bm = bmesh.new()
    r, pts = tall / 2, []
    for side, start in ((1, -90), (-1, 90)):
        pts += [(side * (wide / 2 - r) + r * math.cos(math.radians(start + 180 * i / 24)), r * math.sin(math.radians(start + 180 * i / 24))) for i in range(25)]
    a, b = [bm.verts.new((x, y, -deep / 2)) for x, y in pts], [bm.verts.new((x, y, deep / 2)) for x, y in pts]
    bm.faces.new(a[::-1]), bm.faces.new(b)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    return R.finish(bm, name, None, parent)


def build():
    root = bpy.data.objects.new("square", None)
    bpy.context.collection.objects.link(root)
    white = R.mat("white", Base_Color=(.80, .80, .79, 1), Roughness=.42)[0]
    white.node_tree.nodes["Principled BSDF"].inputs["Subsurface Weight"].default_value = .08
    dark = R.mat("hole", Base_Color=(.004, .004, .004, 1), Roughness=.6)[0]
    glass = R.mat("black glass", Base_Color=(.002, .002, .0025, 1), Roughness=.05)[0]
    seam = BACK + .5
    body = slab("case", edge(HALF, CORNER, BACK, .16, False) + [(HALF, CORNER, seam - .012), (HALF - .02, CORNER - .02, seam), (HALF, CORNER, seam + .012)] + edge(HALF, CORNER, TOP, .2, True), white, root)
    up, side, down = Matrix.Rotation(-math.pi / 2, 4, "X"), Matrix.Rotation(math.pi / 2, 4, "Y"), Matrix.Rotation(math.pi / 2, 4, "X")
    at = lambda x, y, z: Matrix.Translation((x, y, z))
    cuts = [slab("bed", [(GLASS + .02, .40, TOP - .05), (GLASS + .02, .40, TOP + .3)], None, root)]
    for i, n in enumerate(("PLUS", "PWR", "BOOT")):
        cuts.append(rod(n + " slot", .31, .4, None, root, at(1 - i, HALF, BUTTON_Z) @ up))
        rod(n, .285, .34, white, root, at(1 - i, HALF - .04, BUTTON_Z) @ up, .05)
    cuts.append(pill("usb", .94, .34, .6, root, at(0, -HALF, TOP - .86) @ down))
    rod("usb dark", .6, .02, dark, root, at(0, -HALF + .28, TOP - .86) @ down)
    for y, long in ((.42, .12), (.25, .34), (.08, .52), (-.09, .12), (-.26, .40), (-.43, .12)):  # the speaker, on the right
        cuts.append(pill("speaker", long, .09, .5, root, at(HALF, y, .05) @ side @ Matrix.Rotation(math.pi, 4, "Z")))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1), bmesh.ops.scale(bm, vec=(.02, 1.4, .9), verts=bm.verts), bmesh.ops.translate(bm, vec=(HALF - .2, 0, .05), verts=bm.verts)
    R.finish(bm, "speaker dark", dark, root, False)
    cuts.append(pill("card", 1.3, .15, .5, root, at(-HALF, 0, TOP - .83) @ side @ Matrix.Rotation(math.pi / 2, 4, "Z")))
    for x in (HALF, -HALF):
        cuts.append(rod("mic", .045, .4, None, root, at(x, 1.25, .2) @ side))
    for c in cuts:
        R.cut(body, c)
    R.clean(body)
    slab("face", [(GLASS, .38, TOP - .05), (GLASS, .38, TOP - .02), (GLASS - .02, .36, TOP + .004)], glass, root)
    return root
