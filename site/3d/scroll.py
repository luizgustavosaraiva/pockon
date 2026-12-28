"""What the site's scroll turns: one take of the round gadget, and a turn of each board, with the screens off. The page lays
the live screen on them (site/gadget), so each frame also says where the glass is. Frames: <out>/<take>/<n>.png, transparent;
<out>/<take>.json: for each frame the four corners of the screen, 0..1 of the picture, or null when it cannot be seen.
blender -b -P 3d/scroll.py -- <take|round|square> [--out dir] [--size 1280] [--spp 40] [--only 0,30,...]"""
import json, math, sys
from pathlib import Path
import bpy, bmesh
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector, Matrix, Euler
sys.path.insert(0, str(Path(__file__).parent))
import round as G
import square as Q

args = sys.argv[sys.argv.index("--") + 1:]
opt = lambda k, d: args[args.index(k) + 1] if k in args else d
TAKE, SIZE, SPP, OUT = args[0], int(opt("--size", 1280)), int(opt("--spp", 40)), Path(opt("--out", "frames"))
rad = math.radians
YELLOW, WHITE = (1, .54, .004), (1, 1, 1)


def smooth(x):
    x = max(0., min(1., x))
    return x * x * x * (x * (6 * x - 15) + 10)


def between(t, a, b):
    return max(0., min(1., (t - a) / (b - a)))


def through(keys, t):
    """A curve through (time, value...) with no corner and nothing past the keys (Fritsch-Carlson)."""
    k = np.array(keys, float); x, y = k[:, 0], k[:, 1:]
    h, d = np.diff(x)[:, None], np.diff(y, axis=0) / np.diff(x)[:, None]
    m = np.zeros_like(y)
    same = d[:-1] * d[1:] > 0
    m[1:-1][same] = (2 * d[:-1] * d[1:] / np.where(same, d[:-1] + d[1:], 1))[same]
    i = int(np.clip(np.searchsorted(x, t, "right") - 1, 0, len(x) - 2)); s = min(1., max(0., (t - x[i]) / h[i, 0]))
    return y[i] * (2 * s ** 3 - 3 * s ** 2 + 1) + h[i] * m[i] * (s ** 3 - 2 * s ** 2 + s) + y[i + 1] * (3 * s ** 2 - 2 * s ** 3) + h[i] * m[i + 1] * (s ** 3 - s ** 2)


bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
LIT = bpy.data.collections.new("lit")  # what the lamps light: all but the glass, which stays black as a screen that is off
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (.0022, .0023, .0026, 1)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 92
LIGHTS = {}


def light(name, at, size, power, color=WHITE):
    if name not in LIGHTS:
        o = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA")); o.data.shape = "RECTANGLE"; sc.collection.objects.link(o); LIGHTS[name] = o; o.light_linking.receiver_collection = LIT
    o = LIGHTS[name]; o.data.size, o.data.size_y = size; o.data.energy, o.data.color = max(power, 0), color
    o.location = at; o.rotation_euler = (-Vector(at)).to_track_quat("-Z", "Y").to_euler(); o.hide_render = power <= .01


def studio(key=1., rim=1., top=1., yellow=1., a=0.):
    s, c = math.sin(rad(a)), math.cos(rad(a)); turn = lambda p: (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2])
    light("key", turn((-9, -3, 5)), (2, 9), 420 * key); light("rim", turn((8, 5, 4)), (1, 9), 700 * rim)
    light("top", turn((0, 8, 6)), (9, 1), 420 * top); light("yellow", turn((7, -7, -3)), (2, 3), 300 * yellow, YELLOW)


def look(d, up=1.):
    cam.location = (0, -d, up); cam.rotation_euler = (-Vector((0, -d, up))).to_track_quat("-Z", "Y").to_euler()


if TAKE != "square":
    g = G.build(bpy.data.images.new("off", 4, 4))
    parts = {o.name: o for o in g.children}
    face, half, high = parts["glass"], G.SCREEN_R, G.TOP - .02
    for n in bpy.data.materials["glass"].node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Emission Strength"].default_value = 0
else:
    g = Q.build()
    parts = {o.name: o for o in g.children}
    face, half, high = parts["face"], Q.SCREEN_R, Q.TOP + .004

if TAKE == "take":
    # What is inside, for the scene where it opens.
    inside = []
    def box(name, size, at, material, parent, bevel=.02):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, affect="EDGES")
        o = G.finish(bm, name, material, parent, False); o.location = at; return o
    def layer(name):
        e = bpy.data.objects.new(name, None); sc.collection.objects.link(e); e.parent = g; inside.append(e); return e
    board = G.mat("board", Base_Color=(.006, .0065, .007, 1), Roughness=.42)[0]; chip = G.mat("chip", Base_Color=(.012, .012, .013, 1), Roughness=.3)[0]
    gold = G.mat("gold", Base_Color=(.95, .62, .22, 1), Metallic=1., Roughness=.28)[0]; tin = G.aluminum("tin", (.62, .63, .65, 1), .3)
    cell = G.mat("cell", Base_Color=(.05, .052, .056, 1), Roughness=.5)[0]
    paint, pb = G.mat("paint", Base_Color=(*YELLOW, 1), Roughness=.38)
    pcb, bat, panel = layer("pcb"), layer("battery"), layer("panel")
    G.lathe("board disc", [(0, -.035), (2.2, -.035), (2.215, -.02), (2.215, .02), (2.2, .035), (0, .035)], board, pcb)
    rng = np.random.default_rng(4)
    box("module", (.95, 1.25, .11), (-.95, .55, .09), tin, pcb); box("soc", (.62, .62, .07), (-.75, -.75, .07), chip, pcb); box("codec", (.34, .34, .06), (.75, .85, .065), chip, pcb)
    box("sensor", (.24, .24, .06), (.15, 1.55, .065), chip, pcb); box("port", (.8, .5, .22), (-.3, -1.95, -.12), tin, pcb)
    for i in range(64):
        a, r = rng.uniform(0, 6.28), rng.uniform(1.2, 2.05); x, y = r * math.cos(a), r * math.sin(a)
        if abs(x - .72) < .88 and abs(y + .8) < .88 or abs(x + .95) < .62 and abs(y - .55) < .78 or abs(x + .75) < .45 and abs(y + .75) < .45: continue
        box(f"part{i}", (.10, .055, .045) if i % 2 else (.055, .10, .045), (x, y, .055), gold if i % 3 == 0 else chip, pcb, .008)
    for i in range(7): box(f"pad{i}", (.075, .24, .02), (.39 + .11 * i, -1.40, .042), gold, pcb, .006)
    G.lathe("cell", [(0, -.13), (1.45, -.13), (1.5, -.08), (1.5, .08), (1.45, .13), (0, .13)], cell, bat)
    G.lathe("cell rim", [(1.3, .131), (1.42, .131), (1.42, .136), (1.3, .136)], tin, bat, True)
    G.lathe("panel back", [(0, -.02), (2.28, -.02), (2.28, .02), (0, .02)], tin, panel)
    shell = G.lathe("shell", [(0, G.BACK), (G.FLAT - .04, G.BACK)] + [(G.wall(z), z) for z in np.linspace(G.BACK + .004, G.TOP - .004, 90)] + [(G.RIM, G.TOP), (2.42, G.TOP - .01), (2.42, -.42), (2.2, -.58), (0, -.58)], bpy.data.materials["aluminum"], g)
    block = bpy.data.objects.new("block", None); sc.collection.objects.link(block); block.parent = pcb
    box("block body", (1.15, 1.15, .24), (0, 0, 0), paint, block, .07)
    for i in range(7): box(f"tooth{i}", (.07, .20, .03), (-.33 + .11 * i, -.47, -.115), gold, block, .006)
    for i, (x, y) in enumerate(((-.18, .18), (0, .18), (.18, .18), (-.18, 0), (.18, 0), (0, -.18))): box(f"px{i}", (.15, .15, .03), (x, y, .118), bpy.data.materials["dark"], block, .008)
    BLOCK_AT = Vector((.72, -.80, .165))
    halo = bpy.data.objects.new("halo", bpy.data.lights.new("halo", "POINT")); sc.collection.objects.link(halo); halo.parent = pcb; halo.data.color = (1, .6, .06); halo.data.shadow_soft_size = .3
    INTERNALS = [o for e in inside for o in e.children_recursive] + [shell, halo]
    for i in range(3):  # the back: a fine groove and its screws
        a = rad(90 + 120 * i); s_ = G.lathe(f"screw{i}", [(0, -.012), (.085, -.012), (.1, .0), (.1, .05), (0, .05)], bpy.data.materials["button"], g); s_.location = (1.46 * math.cos(a), 1.46 * math.sin(a), G.BACK)
        n_ = box(f"slot{i}", (.12, .018, .01), (0, 0, -.0125), bpy.data.materials["dark"], s_, .002); n_.rotation_euler = (0, 0, a)
    G.lathe("groove", [(1.71, G.BACK - .001), (1.735, G.BACK - .001), (1.735, G.BACK + .01), (1.71, G.BACK + .01)], bpy.data.materials["dark"], g, True)
    edge = G.lathe("glass edge", [(2.41, .70), (2.452, .70), (2.452, .66), (2.41, .66)], tin, parts["glass"], True); INTERNALS.append(edge)
    BACKS = [o for o in g.children if o.name.startswith("screw") or o.name == "groove"]
    PLAIN = ["body"]
    BASE = {n: p.location.copy() for n, p in parts.items()}


def opened(on):
    for o in INTERNALS:
        o.hide_render = not on
    parts["body"].hide_render = on
    for n, p in parts.items():
        if n.startswith("Cylinder"):
            p.hide_render = on or p.hide_viewport


# ---- the take. A frame for each step of the scroll: (frame, rx, ry, rz, distance, light's turn)
OPEN, DOCK, SHUT = 206, 246, 264
KEYS = [(0, 84, 0, -32, 20.5, 0), (24, 84, 0, -22, 20, 0), (50, 81, 0, 28, 19, -12), (82, 83, 0, 15, 18, -4), (106, 80, 0, -27, 19, 8), (128, 83, 0, -15, 18, 2),
        (148, 78, 0, 24, 18.5, 14), (178, 82, 0, 10, 17.5, 4), (OPEN, 46, 6, -374, 30, 10), (DOCK, 44, 7, -350, 27, 24), (SHUT, 82, 0, -348, 20, 8), (287, 88, 0, -360, 18, 0)]
FRAMES = 288


def take(f):
    rx, ry, rz, d, turn = through(KEYS, f)
    o = smooth(between(f, OPEN - 14, OPEN + 14)) * (1 - smooth(between(f, DOCK + 3, SHUT)))
    opened(o > 0)
    hit = 0 if f < DOCK else math.exp(-(f - DOCK) / 4)
    g.rotation_euler = Euler((rad(rx), rad(ry), rad(rz)), "XYZ"); look(d, 1 + 1.2 * o)
    parts["glass"].location = (0, 0, 3.7 * o)
    panel.location = (0, 0, .52 + 3.0 * o); pcb.location = (0, 0, .18 + .1 * o); bat.location = (0, 0, -.22 - .95 * o); shell.location = (0, 0, -2. * o)
    for q in BACKS:
        q.delta_location = (0, 0, -2. * o)
    for n in ("PWR", "BOOT", "usb cover"):
        parts[n].location = BASE[n] + Vector((0, 0, -2. * o))
    fly, drop = smooth(between(f, OPEN - 2, DOCK - 8)), between(f, DOCK - 5, DOCK) ** 2
    above = BLOCK_AT + Vector((0, 0, .7)); p = Vector((8.5, -5, 1.2)).lerp(above, fly).lerp(BLOCK_AT, drop)
    block.location = p; block.rotation_euler = (rad(70 * (1 - fly)), rad(-50 * (1 - fly)), rad(200 * (1 - fly))); block.scale = (1.3,) * 3
    halo.location = BLOCK_AT + Vector((0, 0, .55)); halo.data.energy = 16 * hit
    studio(1, 1, 1, 1 + 2 * hit, turn)
    light("front", (-3, -14, 9), (5, 5), 1300 * o); light("inner", (9, -9, 6), (2, 6), 450 * o)


def board(f):  # a turn, for the boards' page: both at the same distance, so one is as big as it is beside the other
    k = f / 47; a = 40 - 80 * smooth(k)
    g.rotation_euler = Euler((rad(106 if TAKE == "square" else 98), 0, rad(a)), "XYZ"); look(20.5, 0)
    studio(*((1.0, .75, 1.6, .55) if TAKE == "square" else (1, 1, 1, 1)))
    if TAKE == "square":
        light("front", (-5, -12, 5), (6, 6), 900)


for o in list(bpy.data.objects):
    if o.type == "MESH" and o is not face:
        LIT.objects.link(o)

r = sc.render; r.engine = "CYCLES"; r.resolution_x = r.resolution_y = SIZE; r.film_transparent = True
p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "OPTIX"; p.get_devices()
for d in p.devices:
    d.use = d.type == "OPTIX"
c = sc.cycles; c.device = "GPU"; c.samples = SPP; c.use_denoising = True; c.denoiser = "OPTIX"; c.max_bounces = 6; c.sample_clamp_indirect = 4; c.use_adaptive_sampling = True; c.adaptive_threshold = .02
r.use_persistent_data = True; sc.view_settings.view_transform = "Khronos PBR Neutral"; r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGBA"; r.image_settings.compression = 20
for o in bpy.data.objects:
    if o.name.endswith(" slot"):
        o.hide_render = True

pose, count = (take, FRAMES) if TAKE == "take" else (board, 48)
only = [int(x) for x in opt("--only", "").split(",") if x]
(OUT / TAKE).mkdir(parents=True, exist_ok=True)
where = []
for f in range(count):  # first where the glass is, in every frame: it costs nothing
    pose(f); bpy.context.view_layer.update()
    m = face.matrix_world; mid, n = m @ Vector((0, 0, high)), (m.to_3x3() @ Vector((0, 0, 1))).normalized()
    seen = n.dot((cam.location - mid).normalized()) > .06
    at = [world_to_camera_view(sc, cam, m @ Vector((x * half, y * half, high))) for x, y in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    where.append([round(v, 5) for q in at for v in (q.x, 1 - q.y)] if seen else None)
(OUT / f"{TAKE}.json").write_text(json.dumps(where, separators=(",", ":")))
if "--where" not in args:
    for f in only or range(count):
        file = OUT / TAKE / f"{f:03d}.png"
        if file.exists() and "--again" not in args:
            continue
        pose(f); r.filepath = str(file); bpy.ops.render.render(write_still=True)
