"""The round gadget, modeled from its measures (55 x 15 mm, 1.75" screen) and the maker's photos. Units: 1 = 10 mm.
The screen faces +Z, its top is +Y. build() returns the parent empty, to be moved and turned as one."""
import math
import bmesh, bpy
from mathutils import Matrix, Vector

SEG = 384
R, TOP, WIDE, SEAM, BACK, FLAT, RIM = 2.75, .75, .10, -.46, -.75, 1.77, 2.46
SCREEN_R, GLASS_R = 2.2225, 2.44


def mat(name, **kw):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items():
        b.inputs[k.replace("_", " ")].default_value = v
    return m, b


def aluminum(name, color=(.70, .71, .73, 1), rough=.33):
    """Bead-blasted, anodized: a satin metal with the finest of grains."""
    m, b = mat(name, Base_Color=color, Metallic=1, Roughness=rough)
    t = m.node_tree
    n, bump = t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeBump")
    co = t.nodes.new("ShaderNodeTexCoord")
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = 260, 2
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = .05, .002
    t.links.new(co.outputs["Object"], n.inputs["Vector"])
    t.links.new(n.outputs["Fac"], bump.inputs["Height"])
    t.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def lathe(name, profile, material, parent, closed=False):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * math.pi * i / SEG for i in range(SEG))])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for i in range(SEG):
            j = (i + 1) % SEG
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], b[0], a[j]))
            else:
                bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(bm, name, material, parent)


def finish(bm, name, material, parent, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me), bm.free()
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    if material:
        me.materials.append(material)
    return o


def capsule(name, long, tall, deep, material, parent, bevel=.03):
    """A pill lying on the wall of the body: long around it, tall along Z, deep outwards (+X)."""
    bm = bmesh.new()
    r, pts = tall / 2, []
    for side, start in ((1, -90), (-1, 90)):
        for i in range(33):
            a = math.radians(start + 180 * i / 32)
            pts.append((side * (long / 2 - r) + r * math.cos(a), r * math.sin(a)))
        for i in range(1, 16):  # points along the straight side too, so it can follow the body
            pts.append((side * (long / 2 - r) * (1 - 2 * i / 16), side * r))
    low = [bm.verts.new((-deep / 2, y, z)) for y, z in pts]
    high = [bm.verts.new((deep / 2, y, z)) for y, z in pts]
    bm.faces.new(low), bm.faces.new(high)
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((low[i], low[j], high[j], high[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        edges = [e for e in bm.edges if len({round(v.co.x, 4) for v in e.verts}) == 1]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=5, affect="EDGES", profile=.6)
    caps = [f for f in bm.faces if len(f.verts) > 8]
    for f in caps:  # strips across, not one flat lid
        low_y = sorted(f.verts, key=lambda v: v.co.y)
        for y in [low_y[0].co.y + (low_y[-1].co.y - low_y[0].co.y) * k / 24 for k in range(1, 24)]:
            geom = [g for g in list(bm.faces) + list(bm.edges) + list(bm.verts)]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, y, 0), plane_no=(0, 1, 0), dist=1e-6)
        break
    for v in bm.verts:  # bent around the body
        a, d = v.co.y / R, R + v.co.x
        v.co.x, v.co.y = d * math.cos(a) - R - v.co.z ** 2 * .22, d * math.sin(a)
    return finish(bm, name, material, parent)


def wall(z):
    """The radius of the body at a height."""
    if z > WIDE:
        return RIM + (R - RIM) * math.sqrt(max(0, 1 - ((z - WIDE) / (TOP - WIDE)) ** 2))
    return FLAT + (R - FLAT) * math.sqrt(max(0, 1 - ((WIDE - z) / (WIDE - BACK)) ** 2))


def on_wall(o, angle, z, out=0.):
    a = math.radians(angle)
    n = Vector((1, 0, 0))
    slope = (wall(z + .01) - wall(z - .01)) / .02
    tilt = math.atan(-slope)
    m = Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((wall(z), 0, z)) @ Matrix.Rotation(-tilt, 4, "Y") @ Matrix.Translation(n * out)
    o.matrix_local = m


def cut(body, cutter):
    b = body.modifiers.new("cut", "BOOLEAN")
    b.object, b.operation, b.solver = cutter, "DIFFERENCE", "EXACT"
    cutter.hide_render = cutter.hide_viewport = True


def clean(body):
    """Makes the cuts real, and keeps the light smooth around them: the small faces do not pull the normals."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(body.evaluated_get(dg))
    body.modifiers.clear()
    body.data = me
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(28))
    n = body.modifiers.new("normals", "WEIGHTED_NORMAL")
    n.keep_sharp, n.weight, n.mode = True, 100, "FACE_AREA"


def screen_material(image):
    """The glass: black, polished, with the lit screen under it. Off outside the round panel."""
    m, b = mat("glass", Base_Color=(.002, .002, .0025, 1), Roughness=.035, IOR=1.5)
    t = m.node_tree
    co, mp, tex = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeMapping"), t.nodes.new("ShaderNodeTexImage")
    mp.inputs["Scale"].default_value = (1 / (2 * SCREEN_R),) * 3
    mp.inputs["Location"].default_value = (.5, .5, 0)
    tex.image, tex.extension, tex.interpolation = image, "CLIP", "Linear"
    t.links.new(co.outputs["Object"], mp.inputs["Vector"])
    t.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    t.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    return m


def build(image):
    root = bpy.data.objects.new("gadget", None)
    bpy.context.collection.objects.link(root)
    metal, dark = aluminum("aluminum"), mat("dark", Base_Color=(.004, .004, .004, 1), Roughness=.6)[0]
    steel = aluminum("button", (.76, .77, .79, 1), .24)
    rubber = mat("rubber", Base_Color=(.16, .165, .17, 1), Roughness=.62)[0]

    prof = [(0, BACK), (FLAT * .5, BACK), (FLAT - .04, BACK)]
    for i in range(1, 60):  # the back, round up to the widest
        a = math.pi / 2 * i / 60
        r, z = FLAT + (R - FLAT) * math.sin(a), WIDE - (WIDE - BACK) * math.cos(a)
        prof.append((r, z))
    k = min(range(len(prof)), key=lambda i: abs(prof[i][1] - SEAM) + (i < 4) * 9)
    r, z = prof[k]
    prof[k:k + 1] = [(r - .004, z - .012), (r - .035, z - .008), (r - .035, z + .008), (r + .004, z + .012)]  # the seam of the back cover
    for i in range(0, 41):
        a = math.pi / 2 * i / 40 * .985
        prof.append((RIM + (R - RIM) * math.cos(a), WIDE + (TOP - WIDE) * math.sin(a)))
    prof += [(RIM + .002, TOP + .004), (RIM - .010, TOP - .004), (RIM - .012, TOP - .12), (0, TOP - .12)]
    body = lathe("body", prof, metal, root)

    glass = [(0, TOP - .02), (GLASS_R - .05, TOP - .02)] + [(GLASS_R - .05 + .05 * math.sin(a), TOP - .07 + .05 * math.cos(a)) for a in (math.pi / 2 * i / 10 for i in range(1, 11))] + [(GLASS_R, TOP - .13)]
    lathe("glass", glass, screen_material(image), root)

    for angle, name, long in ((40, "PWR", .74), (-38, "BOOT", .52)):  # the two buttons, each in its slot
        slot = capsule(name + " slot", long + .035, .30, .24, None, root, 0)
        on_wall(slot, angle, .12), cut(body, slot)
        on_wall(capsule(name, long, .265, .22, steel, root, .04), angle, .12, -.055)
    port = capsule("usb slot", 1.42, .74, .2, None, root, 0)
    on_wall(port, -96, .06), cut(body, port)
    on_wall(capsule("usb cover", 1.39, .71, .18, rubber, root, .02), -96, .06, -.085)
    holes = [(-12 + 3.4 * i, .14, .038) for i in range(5)] + [(118, .2, .034), (121.5, .2, .034), (-118, .16, .045)]
    for i, (angle, z, rad) in enumerate(holes):  # speaker, microphones, the strap's
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=rad, depth=.4)
        c = bpy.context.object
        c.data.transform(Matrix.Rotation(math.pi / 2, 4, "Y"))
        c.parent = root
        on_wall(c, angle, z), cut(body, c)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=rad * 1.05, depth=.02)
        d = bpy.context.object
        d.data.transform(Matrix.Rotation(math.pi / 2, 4, "Y"))
        d.parent = root
        d.data.materials.append(dark)
        on_wall(d, angle, z, -.12)
    clean(body)
    return root
