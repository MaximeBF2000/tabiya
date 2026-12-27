"""Small Blender toolkit for scripted films (tested on Blender 5.2, headless).
  import sys; sys.path.insert(0, '<this folder>'); import blender_kit as B
Render:  blender -b --factory-startup -P scene.py -- --out frames --from 1 --to 120 [--still 60] [--scale 50] [--samples 64] [--engine cycles]
Then:    ffmpeg -framerate 24 -i frames/%04d.png -c:v libx264 -crf 16 -pix_fmt yuv420p film.mp4"""
import argparse, math, os, sys
import bpy
from mathutils import Vector

def args():
    a = argparse.ArgumentParser(); a.add_argument('--out', default='frames'); a.add_argument('--from', dest='a', type=int); a.add_argument('--to', dest='b', type=int); a.add_argument('--still', default=''); a.add_argument('--scale', type=int, default=100); a.add_argument('--samples', type=int, default=64); a.add_argument('--engine', default='eevee'); a.add_argument('--save', default='')
    return a.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])

def start(w=1920, h=1080, fps=24, frames=120, look='AgX - Medium High Contrast', exposure=0.0):
    """Empty scene. Only call it on a file you own: it removes every object."""
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y, s.render.fps = w, h, fps; s.frame_start, s.frame_end = 1, frames; s.view_settings.view_transform = 'AgX'
    try: s.view_settings.look = look
    except TypeError: print('look not found, kept', s.view_settings.look)
    s.view_settings.exposure = exposure; return s

def col(h): h = h.lstrip('#'); return tuple((c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))) + (1,)

def mat(name, color='#cccccc', rough=.5, metal=0.0, coat=0.0, sss=0.0, glow=0.0, glass=0.0, bump=0.0, bump_scale=60.0):
    """One principled material. bump = fine surface relief: the cheapest way out of the 'plastic CG' look."""
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; p = next(x for x in n if x.type == 'BSDF_PRINCIPLED'); I = p.inputs
    I['Base Color'].default_value = col(color); I['Roughness'].default_value = rough; I['Metallic'].default_value = metal; I['Coat Weight'].default_value = coat; I['Subsurface Weight'].default_value = sss; I['Transmission Weight'].default_value = glass
    if sss: I['Subsurface Radius'].default_value = (.1, .04, .02)
    if glow: I['Emission Color'].default_value = col(color); I['Emission Strength'].default_value = glow
    if bump: t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = bump_scale; t.inputs['Detail'].default_value = 6; b = n.new('ShaderNodeBump'); b.inputs['Strength'].default_value = bump; b.inputs['Distance'].default_value = .02; m.node_tree.links.new(t.outputs[0], b.inputs['Height']); m.node_tree.links.new(b.outputs[0], I['Normal'])
    return m

def add(kind, m=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), bevel=0.0, subsurf=0, smooth=True, name=None, parent=None, **kw):
    """kind: cube, uv_sphere, ico_sphere, cylinder, cone, torus, plane, monkey. A bevel on every hard edge catches the light."""
    getattr(bpy.ops.mesh, f'primitive_{kind}_add')(location=loc, rotation=rot, **kw); o = bpy.context.object; o.scale = scale
    if name: o.name = name
    if bevel: bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); b = o.modifiers.new('bevel', 'BEVEL'); b.width = bevel; b.segments = 4
    if subsurf: s = o.modifiers.new('sub', 'SUBSURF'); s.levels = s.render_levels = subsurf
    if smooth and kind != 'plane': o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    if m: o.data.materials.append(m)
    if parent: o.parent = parent
    return o

def empty(name, loc=(0, 0, 0)): o = bpy.data.objects.new(name, None); o.location = loc; bpy.context.collection.objects.link(o); return o

def light(loc, target=(0, 0, 0), energy=500, size=2.0, color='#ffffff', kind='AREA'):
    d = bpy.data.lights.new('light', kind); d.energy = energy; d.color = col(color)[:3]
    if kind == 'AREA': d.size = size
    if kind == 'SUN': d.angle = size
    o = bpy.data.objects.new('light', d); o.location = loc; bpy.context.collection.objects.link(o); o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o

def world(color='#0b0d14', strength=1.0):
    w = bpy.data.worlds.new('world'); bpy.context.scene.world = w; w.use_nodes = True; b = next(x for x in w.node_tree.nodes if x.type == 'BACKGROUND'); b.inputs[0].default_value = col(color); b.inputs[1].default_value = strength; return w

def haze(density=.02, color='#ffffff', size=40): m = bpy.data.materials.new('haze'); m.use_nodes = True; n = m.node_tree; n.nodes.clear(); v = n.nodes.new('ShaderNodeVolumePrincipled'); v.inputs['Density'].default_value = density; v.inputs['Color'].default_value = col(color); o = n.nodes.new('ShaderNodeOutputMaterial'); n.links.new(v.outputs[0], o.inputs['Volume']); return add('cube', m, size=size, smooth=False)

def camera(loc, target, lens=50, fstop=0.0, focus=None):
    """target is an empty you can animate; the camera always looks at it. fstop>0 turns on depth of field."""
    d = bpy.data.cameras.new('cam'); d.lens = lens; c = bpy.data.objects.new('cam', d); c.location = loc; bpy.context.collection.objects.link(c); t = target if hasattr(target, 'location') else empty('look', target); k = c.constraints.new('TRACK_TO'); k.target = t; k.track_axis, k.up_axis = 'TRACK_NEGATIVE_Z', 'UP_Y'
    if fstop: d.dof.use_dof = True; d.dof.aperture_fstop = fstop; d.dof.focus_object = focus or t
    bpy.context.scene.camera = c; return c, t

def curves(o):
    a = o.animation_data and o.animation_data.action
    if not a: return []
    return a.fcurves if hasattr(a, 'fcurves') else [f for l in a.layers for s in l.strips for b in s.channelbags for f in b.fcurves]

EASE = {'inout': ('CUBIC', 'EASE_IN_OUT'), 'out': ('QUINT', 'EASE_OUT'), 'in': ('CUBIC', 'EASE_IN'), 'linear': ('LINEAR', 'AUTO'), 'sine': ('SINE', 'EASE_IN_OUT'), 'hold': ('CONSTANT', 'AUTO'), 'back': ('BACK', 'EASE_OUT')}
def key(o, prop, frames, ease='inout'):
    """key(obj, 'location', {1:(0,0,0), 24:(1,0,0)}, 'out')  the ease applies between these keys"""
    for f, v in frames.items(): setattr(o, prop, v); o.keyframe_insert(prop, frame=f)
    i, e = EASE[ease]
    for c in curves(o):
        if c.data_path == prop:
            for p in c.keyframe_points:
                if round(p.co.x) in frames: p.interpolation = i; p.easing = e

def every_frame(fn):
    """Drive the scene from code: fn(t_seconds, frame) runs before each render. Pure function of t, like the canvas kit."""
    def h(s, *_): fn((s.frame_current - 1) / s.render.fps, s.frame_current)
    bpy.app.handlers.frame_change_pre.append(h); return h

def on_twos(frame, n=2): return frame - (frame - 1) % n

def render(a=None, blur=False):
    """blur=True only for keyframed motion: every_frame() code runs once per whole frame, so it cannot be blurred."""
    a = a or args(); s = bpy.context.scene; r = s.render; r.resolution_percentage = a.scale; r.image_settings.file_format = 'PNG'; r.use_persistent_data = True
    if a.engine == 'cycles':
        r.engine = 'CYCLES'; s.cycles.samples = a.samples; s.cycles.use_denoising = True; P = bpy.context.preferences.addons['cycles'].preferences
        for t in ('METAL', 'OPTIX', 'CUDA', 'HIP'):
            try: P.compute_device_type = t; P.get_devices(); [setattr(d, 'use', True) for d in P.devices]; s.cycles.device = 'GPU'; break
            except TypeError: pass
    else:
        for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
            try: r.engine = e; break
            except TypeError: pass
        s.eevee.taa_render_samples = a.samples; s.eevee.use_raytracing = True
    r.use_motion_blur = blur; r.motion_blur_shutter = .5; out = os.path.abspath(a.out); os.makedirs(out, exist_ok=True)
    if a.save: bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.save))
    if a.still:
        for f in map(int, a.still.split(',')): s.frame_set(f); r.filepath = f'{out}/still_{f:04d}.png'; bpy.ops.render.render(write_still=True)
    else: s.frame_start, s.frame_end = a.a or s.frame_start, a.b or s.frame_end; r.filepath = out + '/'; bpy.ops.render.render(animation=True)
