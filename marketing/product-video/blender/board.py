"""Tabiya launch film, 3D part. Blender frame f = film time f/30; everything is a pure function of t.
  blender -b --factory-startup -P blender/board.py -- --out blender/look --still 20,100 --scale 50 --samples 32
Transparent PNG frames. The square a pawn is about to step on is a hole (holdout): the app footage is drawn under it by scene.js,
which reads blender/track.json (the four projected corners of that square, per frame)."""
import json, math, os, sys
HERE = os.path.dirname(os.path.realpath(__file__)); sys.path.insert(0, HERE)
import blender_kit as B, bpy, bmesh
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
A = B.args(); S = B.start(fps=30, frames=1381, look='AgX - Medium High Contrast', exposure=.8); S.frame_start = 0; S.render.film_transparent = True; S.render.use_motion_blur = True; S.render.motion_blur_shutter = .5; S.render.motion_blur_position = 'START'
clamp = lambda x, a=0., b=1.: min(b, max(a, x)); lerp = lambda a, b, p: a + (b - a) * p
def seg(t, a, b, e='io'):
    x = clamp((t - a) / (b - a)); return {'io': x ** 3 * (x * (x * 6 - 15) + 10), 'out': 1 - (1 - x) ** 4, 'in': x ** 3, 'lin': x, 'sine': .5 - math.cos(math.pi * x) / 2}[e]
lv = lambda a, b, p: Vector([lerp(x, y, p) for x, y in zip(a, b)])
sq = lambda s: Vector((ord(s[0]) - 97 - 3.5, int(s[1]) - 4.5, 0))        # one square = 1 unit, white at -y

# ---------- materials
def satin(name, c, rough=.34, coat=.35, bump=.03, scale=90, sss=0): return B.mat(name, c, rough=rough, coat=coat, bump=bump, bump_scale=scale, sss=sss)
cream = satin('cream', '#f8e6c2', .32, .45, sss=.06); dark = satin('dark', '#123c48', .28, .6); orange = satin('orange', '#f04a14', .3, .5)
light_sq = satin('light_sq', '#eef0dc', .42, .25); dark_sq = satin('dark_sq', '#3d8496', .4, .3); frame = satin('frame', '#0f2e38', .38, .4); floor = satin('floor', '#164352', .5, .15)
def shader(name, node, **inp):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; n.nodes.clear(); s = n.nodes.new(node); o = n.nodes.new('ShaderNodeOutputMaterial'); n.links.new(s.outputs[0], o.inputs[0])
    for k, v in inp.items(): s.inputs[k].default_value = v
    return m
hole = shader('hole', 'ShaderNodeHoldout'); glow = shader('glow', 'ShaderNodeEmission', Color=B.col('#ff5a20'), Strength=1.6); red = shader('red', 'ShaderNodeEmission', Color=B.col('#ff2a18'), Strength=1.6)

# ---------- pieces: lathe profiles (radius, height), one square = 1
def lathe(name, prof, m, parent, n=72):
    bm = bmesh.new(); rings = []
    # smooth the profile with Catmull-Rom; a point repeated twice stays a hard edge
    P = []
    for i in range(len(prof) - 1):
        a, b = prof[i], prof[i + 1]
        if a == b: continue
        p0 = prof[i - 1] if i else a; p3 = prof[i + 2] if i + 2 < len(prof) else b
        for k in range(6):
            u = k / 6; P.append(tuple(.5 * (2 * a[j] + (b[j] - p0[j]) * u + (2 * p0[j] - 5 * a[j] + 4 * b[j] - p3[j]) * u * u + (3 * a[j] - p0[j] - 3 * b[j] + p3[j]) * u ** 3) for j in (0, 1)))
    P.append(prof[-1])
    for r, z in P: rings.append([bm.verts.new((max(r, 1e-4) * math.cos(math.tau * i / n), max(r, 1e-4) * math.sin(math.tau * i / n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n): j = (i + 1) % n; bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); return mesh(name, bm, m, parent)
def mesh(name, bm, m, parent, bevel=0., smooth=True):
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(m); o.parent = parent
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 4; b.limit_method = 'ANGLE'; b.angle_limit = .7; b.harden_normals = True
    return o
base = lambda r: [(0, 0), (r * .96, 0), (r * .96, 0), (r, .02), (r, .08), (r * .97, .105)]
foot = lambda r: [(r * .9, .105), (r * .9, .105), (r * .88, .14), (r * .66, .19)]
SHAPES = {
 'p': (.33, [(.20, .27), (.135, .42), (.115, .53), (.115, .53), (.20, .55), (.215, .575), (.2, .60), (.12, .615), (.12, .615)], (.19, .755)),
 'b': (.35, [(.21, .28), (.14, .48), (.115, .74), (.115, .74), (.21, .76), (.225, .785), (.21, .81), (.12, .825), (.12, .825), (.17, .90), (.185, .98), (.155, 1.09), (.08, 1.19), (.045, 1.21), (.045, 1.21), (.062, 1.245), (.045, 1.285), (0, 1.3)], None),
 'r': (.36, [(.25, .27), (.2, .45), (.185, .68), (.185, .68), (.255, .71), (.265, .74), (.265, .74), (.275, .92), (.275, .92), (.19, .92), (.19, .92), (.185, .85), (.185, .85), (0, .85)], None),
 'q': (.38, [(.24, .30), (.15, .55), (.12, .90), (.12, .90), (.23, .925), (.245, .95), (.23, .98), (.13, 1.0), (.13, 1.0), (.17, 1.14), (.245, 1.30), (.245, 1.30), (.20, 1.30), (.20, 1.30), (.13, 1.33), (.05, 1.36), (.05, 1.36), (.075, 1.41), (.05, 1.465), (0, 1.48)], None),
 'k': (.39, [(.25, .30), (.165, .55), (.13, .98), (.13, .98), (.24, 1.005), (.255, 1.03), (.24, 1.06), (.14, 1.08), (.14, 1.08), (.18, 1.22), (.235, 1.38), (.235, 1.38), (.19, 1.42), (.07, 1.46), (0, 1.465)], None),
}
KN = [(-.20, .20), (-.235, .33), (-.19, .47), (-.075, .60), (-.03, .70), (-.13, .66), (-.215, .615), (-.29, .625), (-.325, .69), (-.30, .765), (-.215, .87), (-.155, .985), (-.10, 1.06), (-.085, 1.175), (-.015, 1.105), (.09, 1.06), (.19, .95), (.245, .78), (.25, .56), (.225, .36), (.215, .20)]
def smooth_closed(P, k=5):
    out = []
    for i in range(len(P)):
        p0, a, b, p3 = P[i - 1], P[i], P[(i + 1) % len(P)], P[(i + 2) % len(P)]
        for j in range(k): u = j / k; out.append(tuple(.5 * (2 * a[q] + (b[q] - p0[q]) * u + (2 * p0[q] - 5 * a[q] + 4 * b[q] - p3[q]) * u * u + (3 * a[q] - p0[q] - 3 * b[q] + p3[q]) * u ** 3) for q in (0, 1)))
    return out
N = 0
def piece(kind, white=True, hero=False):
    global N; N += 1; e = B.empty(f'{kind}{N}'); m = cream if white else dark; k = kind
    if k == 'n':
        lathe(f'nb{N}', base(.36), orange if hero else m, e); lathe(f'nf{N}', foot(.36) + [(.25, .215), (.25, .215), (0, .22)], m, e); bm = bmesh.new(); P = smooth_closed(KN)
        a, b = [[bm.verts.new((s * (.165 - .055 * clamp((z - .45) / .6)), y * -1, z)) for y, z in P] for s in (-1, 1)]; bm.faces.new(a); bm.faces.new(b[::-1])
        for i in range(len(P)): j = (i + 1) % len(P); bm.faces.new((a[i], b[i], b[j], a[j]))
        o = mesh(f'nk{N}', bm, m, e, .06, False); [setattr(f, 'use_smooth', True) for f in o.data.polygons]
        for s in (-1, 1): q = B.add('uv_sphere', dark if white else cream, segments=16, ring_count=8, radius=.026); q.parent = e; q.location = (s * .128, .12, .88); q.scale = (.5, 1, 1)
        e.rotation_euler.z = 0 if white else math.pi; return e
    r, body, ball = SHAPES[k]; lathe(f'{k}b{N}', base(r), orange if hero else m, e); lathe(f'{k}f{N}', foot(r) + body, m, e)
    if ball: o = B.add('uv_sphere', m, segments=48, ring_count=32, radius=ball[0]); o.parent = e; o.location = (0, 0, ball[1])
    if k == 'r':
        for i in range(6): c = B.add('cube', m, size=1, scale=(.09, .13, .1), bevel=.016); c.parent = e; w = math.tau * i / 6; c.location = (.232 * math.cos(w), .232 * math.sin(w), .955); c.rotation_euler.z = w
    if k == 'q':
        for i in range(9): c = B.add('uv_sphere', m, segments=20, ring_count=12, radius=.043); c.parent = e; w = math.tau * i / 9; c.location = (.225 * math.cos(w), .225 * math.sin(w), 1.33)
    if k == 'k':
        for sc, z in (((.055, .055, .21), 1.56), ((.17, .055, .055), 1.585)): c = B.add('cube', m, size=1, scale=sc, bevel=.012); c.parent = e; c.location = (0, 0, z)
    return e

# ---------- board
tiles = {}
for f in range(8):
    for r in range(8):
        o = B.add('cube', light_sq if (f + r) % 2 else dark_sq, (f - 3.5, r - 3.5, -.06), size=1, scale=(.985, .985, .12), bevel=.018); tiles['abcdefgh'[f] + str(r + 1)] = o
B.add('cube', frame, (0, 0, -.14), size=1, scale=(8.7, 8.7, .2), bevel=.07);   # no floor: the board floats on the backdrop that scene.js draws
hs = B.add('plane', hole, (0, 0, .004), size=1); hs.scale = (.97, .97, 1)
def ring(m, name): o = B.add('torus', m, major_radius=.43, minor_radius=.014, major_segments=96, minor_segments=12, name=name); o.location.z = .012; return o
rings = [ring(red, f'r{i}') for i in range(3)]; land = ring(glow, 'land')
B.world('#1d4450', .55)
B.light((-6, -5, 8), (0, 0, 0), 900, 5, '#fff1dc'); B.light((7, 5, 5), (0, 0, .5), 520, 4, '#9fe0f0'); B.light((0, 9, 6), (0, 0, .4), 900, 7, '#ffd9b8'); B.light((-9, 4, 3), (0, 0, .5), 420, 3, '#8fd8ea')
spot = B.light((0, 0, 5), (0, 0, 0), 0, 1.6, '#ffb48a')

# ---------- positions. Act 1 is a real one (Lichess puzzle b4VCQ); each return to the board shows a later, emptier game.
FEN1 = 'r2qk2r/ppp2ppp/5n2/3p4/1b1n2b1/1QNP2P1/PP1BPPBP/R3K1NR'
ACTS = [(0., FEN1), (18., 'r4rk1/ppp3pp/5n2/8/8/2NB4/PPP5/2KR4'), (23., 'r4rk1/pp4pp/2n5/8/8/5N2/5PPP/3R2K1'), (29., '3r2k1/pp3p1p/6p1/2n5/8/2N5/PPK5/3R4'), (34., '6k1/p6p/6p1/8/8/6P1/5K1P/8'), (39., '6k1/p6p/8/8/8/1P4K1/P6P/8')]
cast = []
for ai, (t0, fen) in enumerate(ACTS):
    t1 = ACTS[ai + 1][0] if ai + 1 < len(ACTS) else 99
    for r, row in enumerate(fen.split('/')):
        x = 0
        for ch in row:
            if ch.isdigit(): x += int(ch); continue
            s = 'abcdefgh'[x] + str(8 - r); x += 1
            if ai == 0 and s == 'e2': continue
            o = piece(ch.lower(), ch.isupper()); o.location = sq(s); cast.append((o, s, ch, t0, t1))
find = lambda s: next(o for o, q, c, a, b in cast if q == s and a == 0.)
hero = piece('p', True, True); newq = piece('q', True, True); queen, bishop, knight = find('b3'), find('b4'), find('d4')
def show(o, on):
    for c in (o, *o.children): c.hide_render = not on
def hop(o, a, b, t, t0, t1, h=.75, lean=.0):
    p = clamp((t - t0) / (t1 - t0)); q = p * p * (3 - 2 * p); o.location = lv(a, b, q); o.location.z = 4 * h * q * (1 - q)
def squash(o, t, t0, a=.09):
    k = a * math.exp(-(t - t0) * 11) * math.cos((t - t0) * 40) if t >= t0 else 0; o.scale = (1 + k * .5, 1 + k * .5, 1 - k)

# ---------- camera: keyed as (position, look-at, lens)
cam, tgt = B.camera((0, -5, 3), (0, 0, 0), 50, 4.0); foc = B.empty('focus'); cam.data.dof.focus_object = foc
cam.constraints.clear()
def aim(pos, at, lens, focus=None, fs=4.0, up=Vector((0, 0, 1))):
    pos, at = Vector(pos), Vector(at); z = (pos - at).normalized(); x = up.cross(z)
    if x.length < 1e-4: x = Vector((1, 0, 0))
    x.normalize(); y = z.cross(x); from mathutils import Matrix
    cam.rotation_mode = 'QUATERNION'; cam.rotation_quaternion = Matrix((x, y, z)).transposed().to_quaternion(); cam.location = pos; cam.data.lens = lens; foc.location = focus if focus is not None else at; cam.data.dof.aperture_fstop = fs
TOP = 36 / 1920 * 0 + 50 / 36.0                                          # with a 50 mm lens on a 36 mm sensor, a 1-unit square fills the width at this height
def dive(s): c = sq(s); return c + Vector((0, -.0004, TOP * .97)), c, 50
def behind(s, k=0): c = sq(s); return [(c + Vector((2.4, -4.6, 2.9)), c + Vector((-.2, .7, .45)), 46), (c + Vector((-2.9, -4.4, 2.6)), c + Vector((.2, .7, .45)), 46), (c + Vector((3.2, -3.9, 3.0)), c + Vector((-.2, .6, .4)), 46), (c + Vector((-3.0, -4.2, 2.2)), c + Vector((.1, .8, .45)), 44)][k % 4]
mixc = lambda a, b, p: (lv(a[0], b[0], p), lv(a[1], b[1], p), lerp(a[2], b[2], p))
def arc(a, b, p, lift=.0): c = mixc(a, b, p); return c[0] + Vector((0, 0, lift * math.sin(math.pi * p))), c[1], c[2]
UP = Vector((0, .25, 1)).normalized()
STEPS = [(18., 'e2', 'e3', 'e4'), (23., 'e3', 'e4', 'e5'), (29., 'e4', 'e5', 'e6'), (34., 'e5', 'e6', 'e7')]
state = {}
def pose(t, f=0):
    for o, s, c, a, b in cast: show(o, a <= t < b)
    for r in rings: r.hide_render = True
    hs.location.z = -5; land.hide_render = True; spot.data.energy = 0; show(newq, False); show(hero, True); hero.scale = (1, 1, 1); hero.rotation_euler = (0, 0, 0); hero.location = sq('e2'); hidden = None
    if t < 18:
        # act 1: Qxb4, Nc2+, Nxb4
        for o in (queen, bishop, knight): o.rotation_euler = (0, 0, o.rotation_euler.z)
        queen.location = sq('b3'); bishop.location = sq('b4'); knight.location = sq('d4'); queen.scale = (1, 1, 1)
        if t < 2.2: hop(queen, sq('b3'), sq('b4'), t, .45, 1.0, .5); squash(queen, t, 1.0)
        else: queen.location = sq('b4')
        p = seg(t, .92, 1.45, 'out'); bishop.location = sq('b4') + Vector((-1.15 * p, .75 * p, .55 * math.sin(math.pi * p) - 2.0 * seg(t, 1.45, 1.7, 'in') * 0)); bishop.rotation_euler = (0, -1.5 * p, 0)
        if t > 2.0: show(bishop, False)
        if t < 4.3: hop(knight, sq('d4'), sq('c2'), t, 2.4, 3.0, .95); squash(knight, t, 3.0)
        else: hop(knight, sq('c2'), sq('b4'), t, 4.4, 5.0, 1.0); squash(knight, t, 5.0)
        for i, s in enumerate(('e1', 'b4', 'a1')):
            a = 3.05 + i * .14
            if a <= t < 4.7: rings[i].hide_render = False; rings[i].location = sq(s) + Vector((0, 0, .012)); k = seg(t, a, a + .3, 'out'); rings[i].scale = (1.6 - .6 * k,) * 2 + (1,)
        k = seg(t, 4.93, 5.7, 'out'); g = seg(t, 5.0, 5.55, 'in')
        if t > 4.93: queen.location = sq('b4') + Vector((-.55 * k, -.75 * k, .33 * math.sin(math.pi * min(1, k)) + .28 * k)); queen.rotation_euler = (1.25 * seg(t, 4.95, 5.5, 'in') + .32 * seg(t, 5.5, 5.62), -.5 * k, .4 * k)
        a = ((-7.6, -4.6, 1.75), (-1.75, -.1, 1.12), 50); b = ((-6.9, -5.0, 1.95), (-1.75, -.3, 1.1), 50); c = ((-6.9, -5.6, 3.3), (-.75, -1.9, .85), 44); d = ((-7.2, -4.2, 1.7), (-1.75, -.55, .95), 50)
        P = sq('e2'); e = (P + Vector((-1.5, -4.3, 1.35)), P + Vector((-.95, 0, .86)), 50); e2 = (P + Vector((-1.2, -4.0, 1.5)), P + Vector((-.8, 0, .8)), 50); z = dive('e3')
        if t < 2.0: cm = mixc(a, b, seg(t, 0, 2.0, 'sine')); fo = sq('b4') + Vector((0, 0, .6))
        elif t < 4.0: cm = mixc(b, c, seg(t, 2.0, 3.1)); fo = lv(sq('b4'), sq('c2'), seg(t, 2, 3)) + Vector((0, 0, .5))
        elif t < 6.0: cm = mixc(c, d, seg(t, 4.0, 5.0)); fo = sq('b4') + Vector((0, 0, .5))
        elif t < 8.9: cm = mixc(e, e2, seg(t, 6.0, 8.9, 'lin')); fo = sq('e2') + Vector((0, 0, .6))
        else: cm = arc(e2, z, seg(t, 8.9, 10.0), .55); fo = lv(sq('e2') + Vector((0, 0, .6)), sq('e3'), seg(t, 8.9, 9.5))
        hs.location = sq('e3') + Vector((0, 0, .004)) if t >= 8.0 else (0, 0, -5); hidden = 'e3' if t >= 8 else None
        fs = 2.4 if t < 9 else lerp(2.4, 16, seg(t, 9, 9.7)); [show(find(q), t < 6.0) for q in ('e1', 'd2', 'c3', 'd3')]; aim(*cm, focus=fo, fs=fs, up=lv((0, 0, 1), (0, 1, .02), seg(t, 8.9, 9.8)).normalized()); hero.location = sq('e2')
        return hidden
    for i, (t0, a, b, n) in enumerate(STEPS):
        if t0 <= t < t0 + 3.01 if i in (0, 2) else t0 <= t < t0 + 2.01:
            u = t - t0; z0, z1 = dive(b), dive(n); m = behind(b, i); m2 = (m[0] + Vector((0, .15, -.1)), m[1], m[2])
            cm = arc(z0, m, seg(u, 0, .85), .5) if u < .9 else mixc(m, m2, seg(u, .85, 1.15)) if u < 1.12 else arc(m2, z1, seg(u, 1.12, 2.0), .5)
            hop(hero, sq(a), sq(b), u, .5, 1.0, .7); squash(hero, u, 1.0, .12); up = lv((0, 0, 1), (0, 1, .02), (1 - seg(u, .05, .7)) if u < 1 else seg(u, 1.2, 1.85)).normalized()
            hidden = b if u < .96 else n; hs.location = sq(hidden) + Vector((0, 0, .004)); aim(*cm, focus=sq(b) + Vector((0, 0, .45 * (seg(u, .2, .8) - seg(u, 1.2, 1.7)))), fs=lerp(16, 3.4, seg(u, .3, .8) - seg(u, 1.1, 1.6)), up=up)
            if 1.0 <= u < 1.5: land.hide_render = False; land.location = sq(b) + Vector((0, 0, .012)); k = 1 + .5 * seg(u, 1.0, 1.5, 'out'); land.scale = (k, k, 1 - seg(u, 1.0, 1.5))
            return hidden
    if t >= 39:
        u = t - 39; z0 = dive('e7'); m = (sq('e7') + Vector((-2.6, -3.4, 1.5)), sq('e7') + Vector((.25, .35, .5)), 46); q = (sq('e8') + Vector((-1.5, -4.3, 1.0)), sq('e8') + Vector((0, 0, .72)), 50); q2 = (sq('e8') + Vector((-.75, -4.5, 1.15)), sq('e8') + Vector((0, 0, .72)), 50)
        cm = arc(z0, m, seg(u, 0, .9), .5) if u < .95 else mixc(m, q, seg(u, 1.05, 2.0)); cm = mixc(cm, q2, seg(u, 2.0, 7.0, 'sine')) if u >= 2 else cm
        if u < 1.3: hop(hero, sq('e6'), sq('e7'), u, .5, 1.0, .7); squash(hero, u, 1.0, .12); hs.location = sq('e7') + Vector((0, 0, .004)) if u < .96 else Vector((0, 0, -5)); hidden = 'e7' if u < .96 else None
        else: hop(hero, sq('e7'), sq('e8'), u, 1.4, 2.0, .5); hero.rotation_euler.z = math.tau * seg(u, 1.4, 2.0)
        if u >= 1.9: show(hero, False); show(newq, True); newq.location = hero.location; k = seg(u, 1.9, 2.02, 'lin'); newq.scale = (.8 + .2 * k, .8 + .2 * k, .55 + .45 * k)
        if u >= 2.0: squash(newq, u, 2.0, .16); newq.rotation_euler.z = .6 * seg(u, 2.0, 7, 'sine')
        for a, o in ((1.0, land), (2.0, rings[0])):
            if a <= u < a + (.5 if a == 1 else 1.3): o.hide_render = False; o.data.materials[0] = glow; o.location = sq('e7' if a == 1 else 'e8') + Vector((0, 0, .012)); k = 1 + (.5 if a == 1 else 3.2) * seg(u, a, a + (.5 if a == 1 else 1.3), 'out'); o.scale = (k, k, 1 - seg(u, a, a + (.5 if a == 1 else 1.3)))
        spot.location = sq('e8') + Vector((-.6, -1.6, 4)); spot.rotation_euler = (Vector(sq('e8')) - spot.location).to_track_quat('-Z', 'Y').to_euler(); spot.data.energy = 260 * seg(u, 1.95, 2.15, 'out') * (1 - .55 * seg(u, 2.2, 3.4))
        aim(*cm, focus=lv(sq('e7'), sq('e8'), seg(u, 1.1, 1.9)) + Vector((0, 0, .7 * seg(u, .2, .9))), fs=lerp(16, 2.6, seg(u, .3, .9)), up=lv((0, 0, 1), (0, 1, .02), 1 - seg(u, .05, .75)).normalized()); return hidden
    return None
def track():
    out = {}; r = S.render
    for f in [*range(238, 301), *[x for t0, *_ in STEPS for x in range(int(t0 * 30), int(t0 * 30) + 61)], *range(1170, 1200)]:
        h = pose(f / 30); bpy.context.view_layer.update()
        if h:
            c = sq(h); q = [world_to_camera_view(S, cam, c + Vector((x * .485, y * .485, .004))) for x, y in ((-1, 1), (1, 1), (1, -1), (-1, -1))]; out[f] = [h] + [[round(p.x * 1920, 2), round((1 - p.y) * 1080, 2)] for p in q]
    json.dump(out, open(HERE + '/track.json', 'w'))
track(); bpy.app.handlers.frame_change_pre.append(lambda s, *_: pose(s.frame_current_final / 30)); B.render(A, blur=True)
