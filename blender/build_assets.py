"""霓虹断崖 NEON RIFT —— Blender 程序化建模脚本（Blender 4.5 LTS，后台运行）

用法：
  blender.exe -b --python blender/build_assets.py

产物：
  public/models/hero.glb     主角（分部件刚性骨骼，游戏内用代码驱动动作）
  public/models/grunt.glb    小怪 魇卒
  public/models/brute.glb    重装怪 铁魈
  public/models/boss.glb     首领 天顶主宰
  public/models/level.glb    六座楼顶平台 + 远景城市 + 霓虹广告牌
  blender/neon_rift_assets.blend  可继续编辑的 Blender 源文件

所有几何、材质、贴图均为本项目脚本生成，不含任何外部美术素材。
坐标约定：关卡 JSON 使用 Three.js 坐标（Y 向上、+Z 向前推进）；
           Blender 中 Z 向上，Blender 的 -Y 为角色正面（导出后对应 Three.js 的 +Z）。
"""
import json
import math
import os
import random

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TEX = os.path.join(HERE, "textures")
OUT = os.path.join(ROOT, "public", "models")
BLEND_PATH = os.path.join(HERE, "neon_rift_assets.blend")
DATA_PATH = os.path.join(ROOT, "src", "level-data.json")
os.makedirs(OUT, exist_ok=True)

with open(DATA_PATH, "r", encoding="utf-8") as fh:
    DATA = json.load(fh)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------
def hex_lin(hex_color):
    h = hex_color.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def make_mat(name, base, metallic=0.0, roughness=0.5, emit=None, emit_strength=0.0, cull=True):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*hex_lin(base), 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*hex_lin(emit), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    m.use_backface_culling = cull
    return m


def image_mat(name, filename, emit_strength=0.0, roughness=0.55, metallic=0.25):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(TEX, filename))
    tex.extension = "REPEAT"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emit_strength > 0:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    m.use_backface_culling = True
    return m


def empty(name, loc=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.25
    scene.collection.objects.link(e)
    e.location = Vector(loc)
    return e


def _apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def cube(name, size, loc, material, rot=(0, 0, 0), bevel=0.0, taper=(1.0, 1.0), parent=None, smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if taper != (1.0, 1.0):
        for v in o.data.vertices:
            if v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
        o.data.update()
    if bevel > 0:
        mod = o.modifiers.new("bev", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(35)
        _apply_mods(o)
    if rot != (0, 0, 0):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent is not None:
        o.parent = parent
    return o


def cyl(name, radius, depth, loc, material, rot=(0, 0, 0), verts=12, bevel=0.0, top_radius=None, parent=None, smooth=True):
    if top_radius is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(
            vertices=verts, radius1=radius, radius2=top_radius, depth=depth, location=loc, rotation=rot
        )
    o = bpy.context.active_object
    o.name = name
    if bevel > 0:
        mod = o.modifiers.new("bev", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(40)
        _apply_mods(o)
    if rot != (0, 0, 0):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent is not None:
        o.parent = parent
    return o


def sphere(name, radius, loc, material, scale=(1, 1, 1), rot=(0, 0, 0), seg=14, rings=10, parent=None, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=radius, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot != (0, 0, 0):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent is not None:
        o.parent = parent
    return o


def torus(name, major, minor, loc, material, rot=(0, 0, 0), major_seg=28, minor_seg=8, parent=None, smooth=True):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor, major_segments=major_seg, minor_segments=minor_seg,
        location=loc, rotation=rot
    )
    o = bpy.context.active_object
    o.name = name
    if rot != (0, 0, 0):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent is not None:
        o.parent = parent
    return o


def plane(name, w, h, loc, material, parent=None):
    """竖直面板，法线朝 Blender +Y（即 Three.js -Z，面向从起点方向走来的人）。"""
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=loc, rotation=(math.radians(-90), 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, h, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    o.data.materials.append(material)
    if parent is not None:
        o.parent = parent
    return o


def uv_box(name, size, loc, material, tile=6.0, parent=None, rot=(0, 0, 0)):
    """按面做盒式 UV 投影的长方体，用于大楼外立面 / 楼顶（贴图平铺）。"""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if rot != (0, 0, 0):
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    me = o.data
    uv_layer = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    for poly in me.polygons:
        n = poly.normal
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            if abs(n.x) >= abs(n.y) and abs(n.x) >= abs(n.z):
                u, vv = v.y / tile, v.z / tile
            elif abs(n.y) >= abs(n.z):
                u, vv = v.x / tile, v.z / tile
            else:
                u, vv = v.x / tile, v.y / tile
            uv_layer.data[li].uv = (u, vv)
    me.materials.append(material)
    if parent is not None:
        o.parent = parent
    return o


def part(name, joint, pieces, parent=None, parent_joint=(0, 0, 0)):
    """把若干图元合并成一个可动部件，并把原点放在关节 joint 处。"""
    mesh = bpy.data.meshes.new(name + "Mesh")
    anchor = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(anchor)
    anchor.location = Vector(joint)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    for p in pieces:
        p.select_set(True)
    anchor.select_set(True)
    bpy.context.view_layer.objects.active = anchor
    bpy.ops.object.join()
    if parent is not None:
        anchor.parent = parent
        anchor.location = Vector(joint) - Vector(parent_joint)
    return anchor


# ----------------------------------------------------------------------------
# 共享材质
# ----------------------------------------------------------------------------
NEON = {
    "cyan": make_mat("NeonCyan", "#22e6ff", 0.0, 0.25, emit="#22e6ff", emit_strength=5.0),
    "magenta": make_mat("NeonMagenta", "#ff2bd6", 0.0, 0.25, emit="#ff2bd6", emit_strength=5.0),
    "red": make_mat("NeonRed", "#ff2a46", 0.0, 0.25, emit="#ff2a46", emit_strength=5.0),
    "amber": make_mat("NeonAmber", "#ff9430", 0.0, 0.25, emit="#ff9430", emit_strength=5.0),
    "violet": make_mat("NeonViolet", "#8f6bff", 0.0, 0.25, emit="#8f6bff", emit_strength=5.0),
    "white": make_mat("NeonWhite", "#eaf6ff", 0.0, 0.2, emit="#eaf6ff", emit_strength=4.0),
}
MAT_CACHE = {}


def cached(key, factory):
    if key not in MAT_CACHE:
        MAT_CACHE[key] = factory()
    return MAT_CACHE[key]


# ----------------------------------------------------------------------------
# 主角：赛博浪人 RONIN-07
# ----------------------------------------------------------------------------
def build_hero():
    armor = make_mat("HeroArmor", "#0f1220", 0.8, 0.32)
    armor2 = make_mat("HeroArmor2", "#2a3556", 0.85, 0.28)
    suit = make_mat("HeroSuit", "#1a2033", 0.25, 0.7)
    cloth = make_mat("HeroCloth", "#0a0c15", 0.05, 0.85)
    cloth2 = make_mat("HeroClothMagenta", "#3a0d2e", 0.25, 0.6)
    metal = make_mat("HeroMetal", "#8fa3c4", 0.95, 0.2)
    blade = make_mat("HeroBlade", "#d4fbff", 0.9, 0.12, emit="#5ff2ff", emit_strength=2.6)
    cyan, mag, white = NEON["cyan"], NEON["magenta"], NEON["white"]

    root = empty("Hero")
    hips_j = (0, 0, 0.98)
    torso_j = (0, 0, 1.12)
    head_j = (0, 0, 1.66)

    # ---- 髋部
    hips = part(
        "Hips", hips_j,
        [
            cube("h_pelvis", (0.34, 0.24, 0.21), (0, 0, 0.99), armor, bevel=0.035),
            cube("h_belt", (0.37, 0.27, 0.065), (0, 0, 1.085), armor2, bevel=0.015),
            cube("h_buckle", (0.07, 0.02, 0.05), (0, -0.14, 1.085), cyan),
            cube("h_pouchL", (0.08, 0.13, 0.13), (0.185, 0.02, 0.99), suit, bevel=0.02),
            cube("h_pouchR", (0.08, 0.13, 0.13), (-0.185, 0.02, 0.99), suit, bevel=0.02),
            cube("h_guardL", (0.08, 0.15, 0.16), (0.18, 0.0, 0.93), armor2, bevel=0.02),
            cube("h_guardR", (0.08, 0.15, 0.16), (-0.18, 0.0, 0.93), armor2, bevel=0.02),
        ],
        parent=root,
    )

    # ---- 躯干
    torso = part(
        "Torso", torso_j,
        [
            cube("t_chest", (0.44, 0.26, 0.44), (0, 0, 1.35), armor, bevel=0.05, taper=(1.12, 1.05)),
            cube("t_plate", (0.32, 0.07, 0.29), (0, -0.14, 1.39), armor2, bevel=0.025),
            cyl("t_core_ring", 0.072, 0.035, (0, -0.165, 1.43), armor2, rot=(math.radians(90), 0, 0), verts=16),
            cyl("t_core", 0.048, 0.04, (0, -0.19, 1.43), mag, rot=(math.radians(90), 0, 0), verts=16),
            cube("t_strip", (0.24, 0.02, 0.028), (0, -0.182, 1.27), cyan),
            cube("t_collar", (0.32, 0.23, 0.09), (0, 0, 1.58), armor2, bevel=0.025),
            cube("t_abdomen", (0.27, 0.2, 0.16), (0, 0, 1.14), suit, bevel=0.025),
            cube("t_backpack", (0.30, 0.13, 0.30), (0, 0.17, 1.40), armor2, bevel=0.035),
            cube("t_ventL", (0.045, 0.02, 0.17), (0.09, 0.242, 1.40), cyan),
            cube("t_ventR", (0.045, 0.02, 0.17), (-0.09, 0.242, 1.40), cyan),
            cube("t_trapL", (0.12, 0.22, 0.07), (0.25, 0, 1.555), armor2, rot=(0, math.radians(18), 0), bevel=0.02),
            cube("t_trapR", (0.12, 0.22, 0.07), (-0.25, 0, 1.555), armor2, rot=(0, math.radians(-18), 0), bevel=0.02),
        ],
        parent=hips, parent_joint=hips_j,
    )

    # ---- 头
    part(
        "Head", head_j,
        [
            cyl("hd_neck", 0.055, 0.10, (0, 0, 1.64), suit, verts=10),
            cube("hd_helmet", (0.23, 0.25, 0.24), (0, -0.005, 1.79), armor, bevel=0.055),
            cube("hd_ridge", (0.055, 0.27, 0.055), (0, 0.01, 1.925), armor2, bevel=0.015),
            cube("hd_visor", (0.185, 0.035, 0.048), (0, -0.132, 1.802), cyan),
            cube("hd_brow", (0.24, 0.06, 0.05), (0, -0.12, 1.868), armor2, bevel=0.015),
            cube("hd_faceplate", (0.17, 0.07, 0.10), (0, -0.10, 1.70), armor2, bevel=0.025),
            cube("hd_finL", (0.03, 0.05, 0.17), (0.105, 0.09, 1.87), armor2, rot=(math.radians(-18), 0, 0), bevel=0.01),
            cube("hd_finR", (0.03, 0.05, 0.17), (-0.105, 0.09, 1.87), armor2, rot=(math.radians(-18), 0, 0), bevel=0.01),
            cube("hd_tail", (0.07, 0.035, 0.46), (0.03, 0.16, 1.63), cloth, rot=(math.radians(26), 0, 0)),
            cube("hd_tail_tip", (0.075, 0.04, 0.10), (0.032, 0.245, 1.405), mag, rot=(math.radians(26), 0, 0)),
        ],
        parent=torso, parent_joint=torso_j,
    )

    arm_joints = {}
    forearm_joints = {}
    for s, tag in ((1, "L"), (-1, "R")):
        aj = (s * 0.31, 0, 1.56)
        fj = (s * 0.31, 0, 1.24)
        arm_joints[tag] = aj
        forearm_joints[tag] = fj
        arm = part(
            f"Arm{tag}", aj,
            [
                cube(f"a_{tag}_pad", (0.25, 0.31, 0.19), (s * 0.355, 0, 1.60), armor2, bevel=0.04),
                cube(f"a_{tag}_plate", (0.10, 0.30, 0.14), (s * 0.46, 0, 1.58), armor, rot=(0, s * 0.2, 0), bevel=0.02),
                cube(f"a_{tag}_neon", (0.02, 0.24, 0.035), (s * 0.492, 0, 1.60), cyan),
                cube(f"a_{tag}_upper", (0.10, 0.125, 0.30), (s * 0.31, 0, 1.40), suit, bevel=0.025),
                sphere(f"a_{tag}_elbow", 0.065, (s * 0.31, 0, 1.24), armor2, seg=10, rings=7),
            ],
            parent=torso, parent_joint=torso_j,
        )
        part(
            f"Forearm{tag}", fj,
            [
                cube(f"f_{tag}_arm", (0.115, 0.135, 0.28), (s * 0.31, 0, 1.10), armor, bevel=0.03),
                cube(f"f_{tag}_plate", (0.13, 0.155, 0.13), (s * 0.31, -0.01, 1.025), armor2, bevel=0.025),
                cube(f"f_{tag}_neon", (0.018, 0.022, 0.16), (s * 0.372, 0.035, 1.10), cyan if s > 0 else mag),
                cube(f"f_{tag}_hand", (0.085, 0.105, 0.10), (s * 0.31, 0, 0.93), suit, bevel=0.02),
            ],
            parent=arm, parent_joint=aj,
        )

    # ---- 长刀（挂在右前臂，原点在握把）
    sword_j = (-0.31, -0.02, 0.90)
    part(
        "Sword", sword_j,
        [
            cyl("sw_grip", 0.027, 0.24, (-0.31, -0.02, 0.90), cloth, rot=(math.radians(90), 0, 0), verts=8),
            cube("sw_pommel", (0.055, 0.045, 0.055), (-0.31, 0.115, 0.90), metal, bevel=0.012),
            cube("sw_guard", (0.15, 0.03, 0.055), (-0.31, -0.155, 0.90), metal, bevel=0.01),
            cube("sw_blade", (0.032, 1.10, 0.085), (-0.31, -0.725, 0.90), blade, bevel=0.012),
            cube("sw_spine", (0.018, 1.09, 0.02), (-0.31, -0.72, 0.945), armor2),
            cube("sw_edge", (0.026, 1.04, 0.018), (-0.31, -0.72, 0.856), cyan),
        ],
        parent=bpy.data.objects["ForearmR"], parent_joint=forearm_joints["R"],
    )

    # ---- 双腿
    for s, tag in ((1, "L"), (-1, "R")):
        tj = (s * 0.13, 0, 0.94)
        sj = (s * 0.13, 0, 0.50)
        thigh = part(
            f"Thigh{tag}", tj,
            [
                cube(f"l_{tag}_thigh", (0.155, 0.18, 0.44), (s * 0.13, 0, 0.72), suit, bevel=0.035),
                cube(f"l_{tag}_plate", (0.055, 0.19, 0.30), (s * 0.215, 0, 0.74), armor, bevel=0.02),
                cube(f"l_{tag}_neon", (0.02, 0.02, 0.22), (s * 0.247, 0.055, 0.74), cyan),
                sphere(f"l_{tag}_hip", 0.075, (s * 0.13, 0, 0.94), armor2, seg=10, rings=7),
            ],
            parent=hips, parent_joint=hips_j,
        )
        part(
            f"Shin{tag}", sj,
            [
                cube(f"sh_{tag}_shin", (0.12, 0.145, 0.38), (s * 0.13, 0, 0.30), armor, bevel=0.03),
                cube(f"sh_{tag}_knee", (0.145, 0.09, 0.12), (s * 0.13, -0.065, 0.49), armor2, bevel=0.02),
                cube(f"sh_{tag}_calf", (0.09, 0.06, 0.17), (s * 0.13, 0.08, 0.34), armor2, bevel=0.02),
                cube(f"sh_{tag}_neon", (0.04, 0.014, 0.12), (s * 0.13, 0.113, 0.34), cyan),
                cube(f"sh_{tag}_foot", (0.145, 0.30, 0.11), (s * 0.13, -0.06, 0.06), armor2, bevel=0.03),
                cube(f"sh_{tag}_sole", (0.15, 0.31, 0.024), (s * 0.13, -0.06, 0.012), cyan),
            ],
            parent=thigh, parent_joint=tj,
        )

    # ---- 长外套下摆（两片，可摆动）
    for s, tag in ((1, "L"), (-1, "R")):
        cj = (s * 0.18, 0.12, 1.06)
        part(
            f"Coat{tag}", cj,
            [
                cube(f"ct_{tag}_panel", (0.21, 0.045, 0.74), (s * 0.19, 0.16, 0.70), cloth, bevel=0.015),
                cube(f"ct_{tag}_trim", (0.19, 0.012, 0.035), (s * 0.19, 0.186, 0.335), mag),
                cube(f"ct_{tag}_top", (0.23, 0.06, 0.14), (s * 0.18, 0.13, 1.03), armor2, bevel=0.02),
            ],
            parent=hips, parent_joint=hips_j,
        )

    # ---- 霓虹围巾
    sj2 = (0.03, 0.13, 1.62)
    part(
        "Scarf", sj2,
        [
            cube("sc_main", (0.12, 0.025, 0.88), (0.06, 0.34, 1.21), make_mat("HeroScarf", "#ff2bd6", 0.1, 0.4, emit="#ff2bd6", emit_strength=2.4), rot=(math.radians(17), 0, 0)),
            cube("sc_dark", (0.08, 0.03, 0.70), (0.10, 0.315, 1.25), cloth, rot=(math.radians(20), 0, 0)),
            cube("sc_knot", (0.14, 0.12, 0.10), (0.02, 0.14, 1.605), cloth, bevel=0.02),
        ],
        parent=torso, parent_joint=torso_j,
    )
    return root


# ----------------------------------------------------------------------------
# 小怪：魇卒 GLITCH
# ----------------------------------------------------------------------------
def build_grunt():
    dark = make_mat("GruntDark", "#170c24", 0.8, 0.35)
    metal = make_mat("GruntMetal", "#3b2a55", 0.85, 0.28)
    mag, red, white = NEON["magenta"], NEON["red"], NEON["white"]
    root = empty("Grunt")
    body_j = (0, 0, 0.86)
    head_j = (0, 0, 1.44)

    body = part(
        "Body", body_j,
        [
            cube("g_pelvis", (0.32, 0.20, 0.16), (0, 0, 0.84), dark, bevel=0.03),
            cube("g_torso", (0.48, 0.34, 0.46), (0, -0.02, 1.14), dark, rot=(math.radians(14), 0, 0), bevel=0.06),
            cube("g_plate", (0.36, 0.08, 0.26), (0, -0.20, 1.18), metal, rot=(math.radians(14), 0, 0), bevel=0.02),
            cube("g_core", (0.10, 0.03, 0.10), (0, -0.258, 1.16), mag, rot=(math.radians(14), 0, 0)),
            cube("g_core2", (0.035, 0.035, 0.16), (0, -0.25, 1.17), red, rot=(math.radians(14), 0, 0)),
            cyl("g_spineL", 0.05, 0.30, (0.12, 0.17, 1.34), metal, rot=(math.radians(-32), 0, 0), verts=8, top_radius=0.0),
            cyl("g_spineR", 0.05, 0.30, (-0.12, 0.17, 1.34), metal, rot=(math.radians(-32), 0, 0), verts=8, top_radius=0.0),
            cube("g_ribL", (0.04, 0.20, 0.04), (0.22, -0.10, 1.08), mag, rot=(math.radians(14), 0, 0)),
            cube("g_ribR", (0.04, 0.20, 0.04), (-0.22, -0.10, 1.08), mag, rot=(math.radians(14), 0, 0)),
        ],
        parent=root,
    )

    part(
        "Head", head_j,
        [
            cyl("g_neck", 0.05, 0.10, (0, 0, 1.43), dark, verts=8),
            cube("g_head", (0.24, 0.26, 0.20), (0, -0.06, 1.55), dark, bevel=0.05),
            cube("g_brow", (0.27, 0.08, 0.05), (0, -0.15, 1.64), metal, bevel=0.015),
            cube("g_visor", (0.17, 0.03, 0.035), (0, -0.195, 1.575), red),
            cyl("g_eye", 0.045, 0.035, (0, -0.205, 1.575), white, rot=(math.radians(90), 0, 0), verts=12),
            cube("g_jaw", (0.15, 0.08, 0.07), (0, -0.15, 1.455), metal, bevel=0.02),
            cyl("g_hornL", 0.045, 0.24, (0.13, -0.02, 1.70), metal, rot=(math.radians(-18), 0, -0.35), verts=8, top_radius=0.0),
            cyl("g_hornR", 0.045, 0.24, (-0.13, -0.02, 1.70), metal, rot=(math.radians(-18), 0, 0.35), verts=8, top_radius=0.0),
        ],
        parent=body, parent_joint=body_j,
    )

    for s, tag in ((1, "L"), (-1, "R")):
        aj = (s * 0.34, 0, 1.30)
        part(
            f"Arm{tag}", aj,
            [
                sphere(f"g_{tag}_shoulder", 0.105, (s * 0.36, 0, 1.30), metal, seg=10, rings=7),
                cube(f"g_{tag}_upper", (0.10, 0.12, 0.34), (s * 0.37, 0, 1.13), dark, bevel=0.025),
                cube(f"g_{tag}_fore", (0.12, 0.14, 0.34), (s * 0.38, -0.03, 0.89), metal, rot=(math.radians(10), 0, 0), bevel=0.02),
                cube(f"g_{tag}_strip", (0.025, 0.02, 0.20), (s * 0.44, 0.04, 1.06), mag),
                cube(f"g_{tag}_blade", (0.035, 0.075, 0.72), (s * 0.38, -0.105, 0.50), mag, rot=(math.radians(11), 0, 0), bevel=0.01),
                cyl(f"g_{tag}_tip", 0.035, 0.16, (s * 0.38, -0.17, 0.13), mag, rot=(math.radians(11), 0, 0), verts=6, top_radius=0.0),
            ],
            parent=body, parent_joint=body_j,
        )

    for s, tag in ((1, "L"), (-1, "R")):
        lj = (s * 0.16, 0, 0.86)
        part(
            f"Leg{tag}", lj,
            [
                cube(f"g_{tag}_thigh", (0.14, 0.16, 0.42), (s * 0.16, 0, 0.66), dark, bevel=0.03),
                cube(f"g_{tag}_shin", (0.12, 0.13, 0.38), (s * 0.16, -0.03, 0.27), metal, rot=(math.radians(-6), 0, 0), bevel=0.025),
                cube(f"g_{tag}_neon", (0.03, 0.02, 0.18), (s * 0.16, -0.10, 0.26), mag, rot=(math.radians(-6), 0, 0)),
                cube(f"g_{tag}_foot", (0.14, 0.28, 0.09), (s * 0.16, -0.10, 0.045), dark, bevel=0.02),
                cyl(f"g_{tag}_toe", 0.05, 0.16, (s * 0.16, -0.27, 0.05), mag, rot=(math.radians(90), 0, 0), verts=6, top_radius=0.0),
            ],
            parent=root,
        )
    return root


# ----------------------------------------------------------------------------
# 重装怪：铁魈 BULWARK
# ----------------------------------------------------------------------------
def build_brute():
    dark = make_mat("BruteDark", "#221b18", 0.78, 0.4)
    metal = make_mat("BruteMetal", "#5a5147", 0.9, 0.3)
    amber, red, white = NEON["amber"], NEON["red"], NEON["white"]
    root = empty("Brute")
    body_j = (0, 0, 1.25)
    head_j = (0, 0, 2.08)

    body = part(
        "Body", body_j,
        [
            cube("b_pelvis", (0.62, 0.42, 0.28), (0, 0, 1.20), dark, bevel=0.05),
            cyl("b_waist", 0.26, 0.20, (0, 0, 1.30), metal, verts=14, bevel=0.02),
            cube("b_torso", (0.95, 0.62, 0.72), (0, -0.02, 1.66), dark, rot=(math.radians(7), 0, 0), bevel=0.1, taper=(1.05, 1.0)),
            cube("b_chest", (0.70, 0.10, 0.50), (0, -0.36, 1.70), metal, rot=(math.radians(7), 0, 0), bevel=0.04),
            cube("b_collar", (0.90, 0.50, 0.16), (0, 0, 2.02), metal, bevel=0.04),
            cube("b_vent1", (0.30, 0.035, 0.04), (-0.14, -0.425, 1.60), amber, rot=(math.radians(7), 0, 0)),
            cube("b_vent2", (0.30, 0.035, 0.04), (-0.14, -0.425, 1.69), amber, rot=(math.radians(7), 0, 0)),
            cube("b_vent3", (0.30, 0.035, 0.04), (-0.14, -0.425, 1.78), amber, rot=(math.radians(7), 0, 0)),
            cyl("b_stackL", 0.09, 0.52, (0.28, 0.38, 2.06), dark, rot=(math.radians(-14), 0, 0), verts=10),
            cyl("b_stackR", 0.09, 0.52, (-0.28, 0.38, 2.06), dark, rot=(math.radians(-14), 0, 0), verts=10),
            cyl("b_stackLglow", 0.07, 0.06, (0.28, 0.44, 2.33), amber, rot=(math.radians(-14), 0, 0), verts=10),
            cyl("b_stackRglow", 0.07, 0.06, (-0.28, 0.44, 2.33), amber, rot=(math.radians(-14), 0, 0), verts=10),
            cube("b_backplate", (0.72, 0.14, 0.5), (0, 0.34, 1.72), metal, bevel=0.04),
        ],
        parent=root,
    )

    part(
        "Head", head_j,
        [
            cyl("b_neck", 0.13, 0.16, (0, 0, 2.05), dark, verts=10),
            cube("b_head", (0.30, 0.32, 0.24), (0, -0.10, 2.22), dark, bevel=0.05),
            cube("b_brow", (0.34, 0.10, 0.07), (0, -0.22, 2.32), metal, bevel=0.02),
            cube("b_visor", (0.22, 0.035, 0.05), (0, -0.27, 2.22), amber),
            cube("b_jaw", (0.22, 0.12, 0.10), (0, -0.20, 2.10), metal, bevel=0.025),
            cyl("b_hornL", 0.05, 0.22, (0.16, 0.0, 2.38), metal, rot=(math.radians(-15), 0, -0.25), verts=8, top_radius=0.0),
            cyl("b_hornR", 0.05, 0.22, (-0.16, 0.0, 2.38), metal, rot=(math.radians(-15), 0, 0.25), verts=8, top_radius=0.0),
        ],
        parent=body, parent_joint=body_j,
    )

    for s, tag in ((1, "L"), (-1, "R")):
        aj = (s * 0.66, 0, 1.92)
        part(
            f"Arm{tag}", aj,
            [
                cube(f"b_{tag}_pauldron", (0.36, 0.44, 0.30), (s * 0.72, 0, 1.98), metal, bevel=0.06),
                cube(f"b_{tag}_pstrip", (0.02, 0.30, 0.05), (s * 0.905, 0, 1.98), amber),
                cube(f"b_{tag}_upper", (0.26, 0.28, 0.48), (s * 0.68, 0, 1.62), dark, bevel=0.05),
                cube(f"b_{tag}_fore", (0.32, 0.36, 0.46), (s * 0.68, -0.04, 1.16), metal, bevel=0.06),
                cube(f"b_{tag}_fist", (0.42, 0.46, 0.40), (s * 0.68, -0.08, 0.84), dark, bevel=0.08),
                cube(f"b_{tag}_knuckle", (0.36, 0.08, 0.10), (s * 0.68, -0.31, 0.86), metal, bevel=0.02),
                cube(f"b_{tag}_glow", (0.24, 0.02, 0.05), (s * 0.68, -0.357, 0.86), amber),
                cube(f"b_{tag}_vent", (0.02, 0.20, 0.16), (s * 0.85, 0.0, 1.18), amber),
            ],
            parent=body, parent_joint=body_j,
        )

    for s, tag in ((1, "L"), (-1, "R")):
        lj = (s * 0.28, 0, 1.12)
        part(
            f"Leg{tag}", lj,
            [
                cube(f"b_{tag}_thigh", (0.28, 0.32, 0.44), (s * 0.28, 0, 0.90), dark, bevel=0.05),
                cube(f"b_{tag}_knee", (0.30, 0.16, 0.18), (s * 0.28, -0.18, 0.72), dark, bevel=0.04),
                cube(f"b_{tag}_shin", (0.26, 0.30, 0.42), (s * 0.28, -0.02, 0.50), metal, bevel=0.05),
                cube(f"b_{tag}_strip", (0.03, 0.02, 0.26), (s * 0.28, -0.18, 0.48), amber),
                cube(f"b_{tag}_foot", (0.30, 0.52, 0.18), (s * 0.28, -0.10, 0.09), dark, bevel=0.04),
                cube(f"b_{tag}_sole", (0.32, 0.54, 0.03), (s * 0.28, -0.10, 0.015), amber),
            ],
            parent=root,
        )
    return root


# ----------------------------------------------------------------------------
# 首领：天顶主宰 APEX OVERLORD
# ----------------------------------------------------------------------------
def build_boss():
    dark = make_mat("BossDark", "#0b0714", 0.85, 0.3)
    armor = make_mat("BossArmor", "#241838", 0.85, 0.28)
    metal = make_mat("BossMetal", "#5b4a7a", 0.95, 0.2)
    blade = make_mat("BossBlade", "#cbbfff", 0.9, 0.12, emit="#7d5cff", emit_strength=1.8)
    core = make_mat("BossCore", "#ff4fa8", 0.2, 0.2, emit="#ff4fa8", emit_strength=8.0)
    mag, cyan, white = NEON["magenta"], NEON["cyan"], NEON["white"]
    root = empty("Boss")
    body_j = (0, 0, 2.15)
    head_j = (0, 0, 3.40)
    halo_j = (0, 0.42, 3.65)
    core_j = (0, -0.54, 2.92)

    body = part(
        "Body", body_j,
        [
            cube("x_pelvis", (0.85, 0.55, 0.36), (0, 0, 2.02), dark, bevel=0.08),
            cyl("x_waist", 0.32, 0.24, (0, 0, 2.27), armor, verts=16, bevel=0.02),
            cube("x_torso", (1.25, 0.78, 0.95), (0, -0.03, 2.82), dark, bevel=0.12, taper=(1.12, 1.02)),
            cube("x_chest", (0.95, 0.14, 0.62), (0, -0.44, 2.88), armor, rot=(math.radians(5), 0, 0), bevel=0.05),
            cube("x_core_ring", (0.62, 0.06, 0.62), (0, -0.515, 2.92), armor, rot=(math.radians(45), 0, 0), bevel=0.03),
            torus("x_core_guard", 0.25, 0.05, (0, -0.545, 2.92), metal, rot=(math.radians(90), 0, 0)),
            cube("x_collar", (1.1, 0.62, 0.2), (0, 0.0, 3.32), armor, bevel=0.05),
            cube("x_lineL", (0.30, 0.035, 0.04), (0.46, -0.50, 3.12), mag, rot=(0, math.radians(18), 0)),
            cube("x_lineR", (0.30, 0.035, 0.04), (-0.46, -0.50, 3.12), mag, rot=(0, math.radians(-18), 0)),
            cube("x_ribL1", (0.05, 0.30, 0.05), (0.50, -0.20, 2.60), mag, rot=(0, 0, math.radians(18))),
            cube("x_ribR1", (0.05, 0.30, 0.05), (-0.50, -0.20, 2.60), mag, rot=(0, 0, math.radians(-18))),
            cyl("x_spikeL", 0.14, 0.72, (0.80, 0.12, 3.50), armor, rot=(math.radians(-22), math.radians(35), 0), verts=8, top_radius=0.0),
            cyl("x_spikeR", 0.14, 0.72, (-0.80, 0.12, 3.50), armor, rot=(math.radians(-22), math.radians(-35), 0), verts=8, top_radius=0.0),
            cyl("x_stackL", 0.11, 0.5, (0.35, 0.42, 3.15), armor, rot=(math.radians(-24), 0, 0), verts=10),
            cyl("x_stackR", 0.11, 0.5, (-0.35, 0.42, 3.15), armor, rot=(math.radians(-24), 0, 0), verts=10),
            cyl("x_stackLglow", 0.085, 0.07, (0.35, 0.52, 3.39), mag, rot=(math.radians(-24), 0, 0), verts=10),
            cyl("x_stackRglow", 0.085, 0.07, (-0.35, 0.52, 3.39), mag, rot=(math.radians(-24), 0, 0), verts=10),
            cube("x_back", (0.8, 0.16, 0.6), (0, 0.42, 2.85), armor, bevel=0.05),
        ],
        parent=root,
    )

    part(
        "Core", core_j,
        [
            sphere("x_core", 0.19, (0, -0.56, 2.92), core, scale=(1.0, 0.55, 1.0), seg=18, rings=12),
            torus("x_core_ring2", 0.27, 0.025, (0, -0.56, 2.92), cyan, rot=(math.radians(90), 0, 0)),
        ],
        parent=body, parent_joint=body_j,
    )

    part(
        "Halo", halo_j,
        [
            torus("x_halo", 0.86, 0.045, (0, 0.42, 3.65), mag, rot=(math.radians(90), 0, 0), major_seg=40, minor_seg=6),
            torus("x_halo2", 0.68, 0.02, (0, 0.42, 3.65), cyan, rot=(math.radians(90), 0, 0), major_seg=36, minor_seg=6),
            sphere("x_halo_orb1", 0.09, (0.86, 0.42, 3.65), white, seg=10, rings=7),
            sphere("x_halo_orb2", 0.09, (-0.43, 0.42, 3.65 + 0.745), white, seg=10, rings=7),
            sphere("x_halo_orb3", 0.09, (-0.43, 0.42, 3.65 - 0.745), white, seg=10, rings=7),
        ],
        parent=body, parent_joint=body_j,
    )

    part(
        "Head", head_j,
        [
            cyl("x_neck", 0.13, 0.20, (0, 0, 3.38), armor, verts=12),
            cube("x_head", (0.40, 0.42, 0.32), (0, -0.08, 3.62), dark, bevel=0.07),
            cube("x_crown", (0.46, 0.34, 0.10), (0, -0.02, 3.82), armor, bevel=0.03),
            cube("x_visor", (0.30, 0.035, 0.05), (0, -0.30, 3.64), cyan),
            cube("x_visor2", (0.18, 0.035, 0.03), (0, -0.30, 3.57), mag),
            cube("x_jaw", (0.28, 0.14, 0.12), (0, -0.20, 3.50), armor, bevel=0.03),
            cube("x_earL", (0.07, 0.16, 0.18), (0.23, 0, 3.62), armor, bevel=0.02),
            cube("x_earR", (0.07, 0.16, 0.18), (-0.23, 0, 3.62), armor, bevel=0.02),
            cyl("x_hornL", 0.085, 0.72, (0.30, 0.02, 3.99), armor, rot=(math.radians(-20), math.radians(32), 0), verts=8, top_radius=0.0),
            cyl("x_hornR", 0.085, 0.72, (-0.30, 0.02, 3.99), armor, rot=(math.radians(-20), math.radians(-32), 0), verts=8, top_radius=0.0),
            cyl("x_hornTipL", 0.035, 0.22, (0.56, 0.15, 4.32), mag, rot=(math.radians(-20), math.radians(32), 0), verts=6, top_radius=0.0),
            cyl("x_hornTipR", 0.035, 0.22, (-0.56, 0.15, 4.32), mag, rot=(math.radians(-20), math.radians(-32), 0), verts=6, top_radius=0.0),
        ],
        parent=body, parent_joint=body_j,
    )

    for s, tag in ((1, "L"), (-1, "R")):
        aj = (s * 0.88, 0, 3.32)
        part(
            f"Arm{tag}", aj,
            [
                cube(f"x_{tag}_pauldron", (0.55, 0.66, 0.46), (s * 1.02, 0, 3.42), armor, bevel=0.08),
                cube(f"x_{tag}_pstrip", (0.03, 0.44, 0.06), (s * 1.305, 0, 3.42), mag),
                cyl(f"x_{tag}_pspike", 0.12, 0.52, (s * 1.22, 0.02, 3.80), armor, rot=(0, s * 0.55, 0), verts=8, top_radius=0.0),
                cube(f"x_{tag}_upper", (0.30, 0.34, 0.65), (s * 0.94, 0, 2.92), dark, bevel=0.06),
                cube(f"x_{tag}_fore", (0.38, 0.42, 0.62), (s * 0.96, -0.04, 2.28), armor, bevel=0.07),
                cube(f"x_{tag}_vent1", (0.22, 0.03, 0.05), (s * 0.96, -0.262, 2.42), cyan),
                cube(f"x_{tag}_vent2", (0.22, 0.03, 0.05), (s * 0.96, -0.262, 2.26), cyan),
                cube(f"x_{tag}_mount", (0.16, 0.30, 0.16), (s * 0.96, -0.08, 1.98), dark, bevel=0.03),
                cube(f"x_{tag}_blade", (0.06, 0.24, 1.35), (s * 0.96, -0.10, 1.28), blade, rot=(math.radians(7), 0, 0), bevel=0.02),
                cube(f"x_{tag}_edge", (0.07, 0.04, 1.30), (s * 0.96, -0.235, 1.28), mag, rot=(math.radians(7), 0, 0)),
            ],
            parent=body, parent_joint=body_j,
        )

    for s, tag in ((1, "L"), (-1, "R")):
        lj = (s * 0.42, 0, 2.02)
        part(
            f"Leg{tag}", lj,
            [
                cube(f"x_{tag}_thigh", (0.36, 0.42, 0.62), (s * 0.42, 0, 1.72), dark, bevel=0.07),
                cube(f"x_{tag}_knee", (0.40, 0.24, 0.26), (s * 0.42, -0.22, 1.40), armor, bevel=0.05),
                cube(f"x_{tag}_knee_glow", (0.20, 0.03, 0.06), (s * 0.42, -0.345, 1.40), mag),
                cube(f"x_{tag}_shin", (0.32, 0.36, 0.74), (s * 0.42, -0.02, 0.98), armor, bevel=0.06),
                cube(f"x_{tag}_strip", (0.04, 0.02, 0.42), (s * 0.42, -0.215, 0.98), mag),
                cube(f"x_{tag}_foot", (0.40, 0.72, 0.24), (s * 0.42, -0.13, 0.12), dark, bevel=0.05),
                cube(f"x_{tag}_sole", (0.42, 0.74, 0.035), (s * 0.42, -0.13, 0.018), mag),
                cyl(f"x_{tag}_toe1", 0.06, 0.26, (s * 0.32, -0.50, 0.08), metal, rot=(math.radians(90), 0, 0), verts=6, top_radius=0.0),
                cyl(f"x_{tag}_toe2", 0.06, 0.26, (s * 0.52, -0.50, 0.08), metal, rot=(math.radians(90), 0, 0), verts=6, top_radius=0.0),
            ],
            parent=root,
        )
    return root


# ----------------------------------------------------------------------------
# 关卡：霓虹楼顶 + 远景城市 + 广告牌
# ----------------------------------------------------------------------------
def build_level():
    facade = image_mat("FacadeWindows", "windows.png", emit_strength=1.35, roughness=0.5, metallic=0.25)
    roof = image_mat("RoofConcrete", "roof.png", emit_strength=0.0, roughness=0.62, metallic=0.25)
    grate = image_mat("RoofGrate", "grate.png", emit_strength=0.0, roughness=0.6, metallic=0.4)
    env_dark = make_mat("EnvDark", "#070a14", 0.55, 0.55)
    env_steel = make_mat("EnvSteel", "#2a3142", 0.85, 0.35)
    env_black = make_mat("EnvBlack", "#03040a", 0.3, 0.6)
    paint_y = make_mat("PaintYellow", "#d9a231", 0.0, 0.55, emit="#ffb000", emit_strength=0.35)
    paint_w = make_mat("PaintWhite", "#cfd8ea", 0.0, 0.55, emit="#cfd8ea", emit_strength=0.25)
    screen_base = make_mat("ScreenBase", "#05060f", 0.0, 0.25, emit="#141428", emit_strength=0.3, cull=False)
    level = empty("Level")
    random.seed(77)

    def themed(p):
        return NEON[p["theme"]]

    def roof_top_piece(p):
        x, y, z, w, d = p["x"], p["y"], p["z"], p["w"], p["d"]
        by = -z
        tm = themed(p)
        uv_box(f"Body_{p['id']}", (w - 0.5, d - 0.5, 72), (x, by, y - 0.5 - 36), facade, tile=6.0, parent=level)
        uv_box(f"Roof_{p['id']}", (w, d, 0.5), (x, by, y - 0.25), roof, tile=7.0, parent=level)
        # 屋顶四边霓虹灯带
        th, ew = 0.055, 0.10
        cube(f"Trim_{p['id']}_far", (w - 0.25, ew, th), (x, by - d / 2 + 0.10, y + 0.03), tm, parent=level)
        cube(f"Trim_{p['id']}_near", (w - 0.25, ew, th), (x, by + d / 2 - 0.10, y + 0.03), tm, parent=level)
        cube(f"Trim_{p['id']}_left", (ew, d - 0.25, th), (x + w / 2 - 0.10, by, y + 0.03), tm, parent=level)
        cube(f"Trim_{p['id']}_right", (ew, d - 0.25, th), (x - w / 2 + 0.10, by, y + 0.03), tm, parent=level)
        # 楼体四角竖向霓虹线
        for sx in (-1, 1):
            for sz in (-1, 1):
                cube(
                    f"Corner_{p['id']}_{sx}_{sz}", (0.07, 0.07, 16),
                    (x + sx * (w / 2 - 0.08), by + sz * (d / 2 - 0.08), y - 8.2), tm, parent=level
                )
        # 角落地标框（涂装）
        inset = 1.5
        bl = 2.4
        for sx in (-1, 1):
            for sz in (-1, 1):
                cx = x + sx * (w / 2 - inset)
                cz_b = by + sz * (d / 2 - inset)
                cube(f"Paint_{p['id']}_{sx}_{sz}_x", (bl, 0.08, 0.012), (cx, cz_b, y + 0.012), paint_y, parent=level)
                cube(f"Paint_{p['id']}_{sx}_{sz}_y", (0.08, bl, 0.012), (cx, cz_b, y + 0.012), paint_y, parent=level)
        # 空调机组（两只）
        def ac_unit(tag, ax, az, face_sign):
            ax_b, az_b = ax, -az
            cube(f"AC_{p['id']}_{tag}_base", (1.9, 1.1, 0.14), (ax_b, az_b, y + 0.07), env_steel, parent=level)
            cube(f"AC_{p['id']}_{tag}_body", (1.7, 1.0, 0.82), (ax_b, az_b, y + 0.52), env_dark, bevel=0.04, parent=level)
            cyl(f"AC_{p['id']}_{tag}_fan", 0.36, 0.05, (ax_b, az_b, y + 0.95), env_black, verts=20, parent=level)
            torus(f"AC_{p['id']}_{tag}_ring", 0.37, 0.025, (ax_b, az_b, y + 0.955), env_steel, major_seg=20, minor_seg=6, parent=level)
            cube(f"AC_{p['id']}_{tag}_blade1", (0.66, 0.08, 0.02), (ax_b, az_b, y + 0.98), env_steel, parent=level)
            cube(f"AC_{p['id']}_{tag}_blade2", (0.08, 0.66, 0.02), (ax_b, az_b, y + 0.98), env_steel, parent=level)
            cube(f"AC_{p['id']}_{tag}_led", (0.45, 0.03, 0.035), (ax_b, az_b - face_sign * 0.515, y + 0.72), tm, parent=level)
            cube(f"AC_{p['id']}_{tag}_grill", (1.2, 0.02, 0.5), (ax_b, az_b - face_sign * 0.505, y + 0.45), env_steel, parent=level)

        ac_unit("a", x - w / 2 + 1.25, z - d / 2 + 0.95, 1)
        ac_unit("b", x + w / 2 - 1.25, z + d / 2 - 0.95, -1)

        # 排气管道
        px, pz = x + w / 2 - 1.15, z - d / 2 + 0.95
        for k in range(2):
            cyl(f"Pipe_{p['id']}_{k}", 0.11, 0.9, (px + k * 0.34, -pz, y + 0.45), env_steel, verts=10, parent=level)
            cyl(f"Pipe_{p['id']}_{k}_cap", 0.16, 0.10, (px + k * 0.34, -pz, y + 0.95), env_dark, verts=10, parent=level)

        # 信号天线
        ax = x - w / 2 + 1.05
        az = z + d / 2 - 1.0
        cube(f"Ant_{p['id']}_base", (0.6, 0.6, 0.5), (ax, -az, y + 0.25), env_dark, bevel=0.04, parent=level)
        cyl(f"Ant_{p['id']}_mast", 0.045, 5.2, (ax, -az, y + 2.9), env_steel, verts=8, parent=level)
        cube(f"Ant_{p['id']}_bar1", (1.15, 0.055, 0.055), (ax, -az, y + 4.35), env_steel, parent=level)
        cube(f"Ant_{p['id']}_bar2", (0.75, 0.055, 0.055), (ax, -az, y + 4.9), env_steel, parent=level)
        cyl(f"Ant_{p['id']}_rod1", 0.022, 0.8, (ax + 0.48, -az, y + 4.78), env_steel, verts=6, parent=level)
        cyl(f"Ant_{p['id']}_rod2", 0.022, 0.8, (ax - 0.48, -az, y + 4.78), env_steel, verts=6, parent=level)
        sphere(f"Ant_{p['id']}_beacon", 0.10, (ax, -az, y + 5.55), NEON["red"], seg=12, rings=8, parent=level)
        cube(f"Ant_{p['id']}_led", (0.5, 0.02, 0.04), (ax, -(az - 0.31), y + 0.34), tm, parent=level)

        # 广告牌（远景可见，位于平台远端外侧上方，不参与碰撞）
        for i, sign in enumerate(p.get("signs", [])):
            dx = sign.get("dx", 0)
            sw, sh = 4.6, 2.5
            sx = x + dx
            sz_b = p["z"] + d / 2 + 0.95
            # 广告牌悬在断口上方 4.5 米处，角色跳跃时从牌下穿过，不会被牌面挡住
            sign_bottom = 4.5
            sy_b = y + sign_bottom + sh / 2
            bsz = -sz_b
            cube(f"SignFrame_{p['id']}_{i}", (sw + 0.34, 0.18, sh + 0.34), (sx, bsz, sy_b), env_dark, bevel=0.03, parent=level)
            cube(f"SignBack_{p['id']}_{i}", (sw + 0.5, 0.1, 0.12), (sx, bsz - 0.16, sy_b + sh / 2 + 0.24), env_steel, parent=level)
            for sxx in (-1, 1):
                cube(f"SignPost_{p['id']}_{i}_{sxx}", (0.10, 0.10, sign_bottom + 0.15), (sx + sxx * (sw / 2 - 0.25), bsz + 0.34, y + (sign_bottom + 0.15) / 2), env_steel, parent=level)
                cube(f"SignPostGlow_{p['id']}_{i}_{sxx}", (0.035, 0.035, sign_bottom - 0.5), (sx + sxx * (sw / 2 - 0.25), bsz + 0.40, y + (sign_bottom - 0.5) / 2), tm, parent=level)
            face = plane(f"Screen_{p['id']}_{i}", sw, sh, (sx, bsz + 0.10, sy_b), screen_base, parent=level)
            face["sign_text"] = sign["text"]
            face["sign_sub"] = sign["sub"]
            face["sign_color"] = sign["color"]
            # 底部托架
            cube(f"SignCatwalk_{p['id']}_{i}", (sw + 0.9, 0.7, 0.08), (sx, bsz + 0.25, y + sign_bottom), env_steel, parent=level)

    for p in DATA["platforms"]:
        roof_top_piece(p)
        if p["kind"] == "boss":
            # 停机坪标线
            x, y, z = p["x"], p["y"], p["z"]
            torus("Helipad_ring", 3.4, 0.07, (x, -z, y + 0.02), paint_w, major_seg=40, minor_seg=6, parent=level)
            torus("Helipad_ring2", 2.7, 0.045, (x, -z, y + 0.02), paint_y, major_seg=36, minor_seg=6, parent=level)
            cube("Helipad_H1", (0.18, 0.06, 1.9), (x - 0.55, -z, y + 0.02), paint_w, parent=level)
            cube("Helipad_H2", (0.18, 0.06, 1.9), (x + 0.55, -z, y + 0.02), paint_w, parent=level)
            cube("Helipad_H3", (1.3, 0.06, 0.18), (x, -z, y + 0.02), paint_w, parent=level)
            # 竞技场四角警示灯柱
            for sx in (-1, 1):
                for sz in (-1, 1):
                    px_ = x + sx * (p["w"] / 2 - 0.9)
                    pz_ = z + sz * (p["d"] / 2 - 0.9)
                    cube(f"Pylon_boss_{sx}_{sz}", (0.28, 0.28, 1.2), (px_, -pz_, y + 0.6), env_dark, bevel=0.04, parent=level)
                    cube(f"PylonGlow_boss_{sx}_{sz}", (0.30, 0.30, 0.08), (px_, -pz_, y + 1.22), NEON["red"], parent=level)

    # 楼顶通风格栅板
    for p in DATA["platforms"]:
        x, y, z = p["x"], p["y"], p["z"]
        uv_box(f"Grate_{p['id']}", (2.2, 1.3, 0.03), (x + p["w"] * 0.18, -(z - p["d"] * 0.25), y + 0.015), grate, tile=2.2, parent=level)

    # ---- 远景城市
    platforms = DATA["platforms"]
    count = 0
    attempts = 0
    while count < 58 and attempts < 600:
        attempts += 1
        ang = random.uniform(0, math.tau)
        rad = random.uniform(30, 150)
        cx, cz = 0.0, 44.0
        bx = cx + math.cos(ang) * rad
        bz = cz + math.sin(ang) * rad
        # 留出推进走廊
        if abs(bx) < 24 and -22 < bz < 118:
            continue
        too_close = False
        for p in platforms:
            if abs(bx - p["x"]) < p["w"] / 2 + 13 and abs(bz - p["z"]) < p["d"] / 2 + 13:
                too_close = True
                break
        if too_close:
            continue
        bw = random.uniform(7, 17)
        bd = random.uniform(7, 17)
        top = random.uniform(-38, 20)
        base = -85.0
        h = top - base
        name = f"City_{count:02d}"
        uv_box(name, (bw, bd, h), (bx, -bz, base + h / 2), facade, tile=random.choice([6.0, 7.5, 9.0]), parent=level)
        # 楼顶小设备 + 航标灯
        uv_box(name + "_cap", (bw * 0.78, bd * 0.78, 0.8), (bx, -bz, top + 0.4), env_dark, tile=4.0, parent=level)
        cyl(name + "_ant", 0.10, random.uniform(3.0, 9.0), (bx + random.uniform(-bw * 0.2, bw * 0.2), -bz, top + 4.0), env_steel, verts=6, parent=level)
        sphere(name + "_light", 0.22, (bx, -bz, top + 8.2), NEON["red"] if count % 3 == 0 else NEON["magenta"], seg=8, rings=5, parent=level)
        tm = NEON[random.choice(["cyan", "magenta", "amber", "violet"])]
        # 竖向霓虹条
        if count % 2 == 0:
            cube(name + "_neon", (0.16, 0.16, h * random.uniform(0.35, 0.6)),
                 (bx + bw / 2, -bz - bd / 2, top - h * 0.25), tm, parent=level)
        count += 1

    # 远处巨型塔（增强纵深）
    for i, (gx, gz, gw, gd, gtop) in enumerate(
        [(-46, 128, 22, 22, 42), (44, 136, 26, 26, 58), (-90, 70, 20, 20, 30), (96, 60, 24, 24, 36), (0, 170, 34, 34, 84), (-60, -30, 18, 18, 26), (70, -20, 20, 20, 30)]
    ):
        h = gtop + 90
        uv_box(f"Mega_{i}", (gw, gd, h), (gx, -gz, -90 + h / 2), facade, tile=10.0, parent=level)
        uv_box(f"Mega_{i}_cap", (gw * 0.8, gd * 0.8, 1.2), (gx, -gz, gtop + 0.6), env_dark, tile=5.0, parent=level)
        cyl(f"Mega_{i}_spire", 0.3, 14, (gx, -gz, gtop + 8), env_steel, verts=8, parent=level)
        sphere(f"Mega_{i}_light", 0.6, (gx, -gz, gtop + 15.2), NEON["red"], seg=10, rings=7, parent=level)
        cube(f"Mega_{i}_neonA", (0.25, 0.25, h * 0.75), (gx + gw / 2, -gz - gd / 2, gtop - h * 0.25), NEON["magenta"], parent=level)
        cube(f"Mega_{i}_neonB", (0.25, 0.25, h * 0.5), (gx - gw / 2, -gz + gd / 2, gtop - h * 0.3), NEON["cyan"], parent=level)

    # 几片悬空全息光幕（由游戏内 JS 贴文字）
    return level


# ----------------------------------------------------------------------------
# 导出
# ----------------------------------------------------------------------------
def select_hierarchy(root):
    bpy.ops.object.select_all(action="DESELECT")

    def rec(o):
        o.select_set(True)
        for c in o.children:
            rec(c)

    rec(root)
    bpy.context.view_layer.objects.active = root


def export_glb(root, filename):
    select_hierarchy(root)
    path = os.path.join(OUT, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_extras=True,
        export_materials="EXPORT",
    )
    size = os.path.getsize(path) if os.path.exists(path) else 0
    print(f"[EXPORT] {filename}: {size / 1024:.1f} KB")


def main():
    print("Building hero ...")
    hero = build_hero()
    print("Building enemies ...")
    grunt = build_grunt()
    brute = build_brute()
    boss = build_boss()
    print("Building level ...")
    level = build_level()

    export_glb(hero, "hero.glb")
    export_glb(grunt, "grunt.glb")
    export_glb(brute, "brute.glb")
    export_glb(boss, "boss.glb")
    export_glb(level, "level.glb")

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print("[DONE] saved", BLEND_PATH)
    print("[STATS] objects:", len(bpy.data.objects), "materials:", len(bpy.data.materials))


if __name__ == "__main__":
    main()
