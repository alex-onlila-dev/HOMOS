"""Rendu de contrôle des .glb exportés (vue de face, fond blanc, préréglage « écorché »).

Lancement (via `npm run assets:preview`) :
  blender -b --factory-startup --python pipeline/blender/render_preview.py -- \
      --manifest public/assets/manifest.json --out pipeline/build/preview.png [--lod 1] [--preset ecorche]

Charge les fichiers listés dans le manifest avec la même transformation que
l'appli (un parent commun par asset), donc ce rendu vérifie aussi l'alignement.
"""

import argparse
import json
import math
import os
import re
import sys

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--manifest", default="public/assets/manifest.json")
    p.add_argument("--out", default="pipeline/build/preview.png")
    p.add_argument("--lod", type=int, default=1)
    p.add_argument("--preset", default="ecorche", help="Préréglage de vue du manifest, ou « none »")
    p.add_argument("--body", default="male", help="Corps à rendre : male ou female")
    return p.parse_args(argv)


def load_assets(manifest, public_root, level, body):
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    scene = bpy.context.scene
    for asset in manifest["assets"]:
        # Corps composite : ses propres assets plus ceux de son corps de base.
        spec = manifest.get("bodies", {}).get(body, {})
        bodies = {body, spec.get("base")}
        if asset["scale"] != "macro" or asset.get("body", "male") not in bodies:
            continue
        lod = next((l for l in asset["lods"] if l["level"] == level), asset["lods"][0])
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(public_root, lod["path"]))
        imported = set(bpy.data.objects) - before
        root = bpy.data.objects.new(asset["id"], None)
        scene.collection.objects.link(root)
        for obj in imported:
            if obj.parent is None:
                obj.parent = root
        s = asset["transform"]["scale"]
        x, y, z = asset["transform"]["position"]
        root.scale = (s, s, s)
        root.location = (x, -z, y)  # glTF (Y haut) -> Blender (Z haut)


def hide_body_structures(manifest, body):
    hidden = set(manifest.get("bodies", {}).get(body, {}).get("hide", []))
    count = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj.get("lhomme_id") in hidden:
            obj.hide_render = True
            count += 1
    return count


def apply_preset(manifest, name):
    if name == "none":
        return 0
    preset = manifest.get("viewPresets", {}).get(name)
    if preset is None:
        raise SystemExit(f"Préréglage inconnu : {name}")
    hide = re.compile(preset["hide"])
    hidden = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH" and hide.search(obj.get("lhomme_id", "")):
            obj.hide_render = True
            hidden += 1
    return hidden


def setup_studio(scene):
    """Studio médical : fond blanc, caméra orthographique de face, deux lumières."""
    scene.render.engine = "BLENDER_EEVEE"
    if hasattr(scene.eevee, "use_raytracing"):
        scene.eevee.use_raytracing = True
    scene.render.resolution_x, scene.render.resolution_y = 700, 1300
    scene.view_settings.view_transform = "Standard"

    world = bpy.data.worlds.new("studio")
    scene.world = world
    background = world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (1, 1, 1, 1)
    background.inputs[1].default_value = 1.0

    cam = bpy.data.cameras.new("face")
    cam.type = "ORTHO"
    cam.ortho_scale = 1.9
    cam_obj = bpy.data.objects.new("face", cam)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0, -4, 0.875)
    cam_obj.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam_obj

    for rotation, energy in (((50, 0, 20), 3.0), ((60, 0, -150), 1.5)):
        light = bpy.data.lights.new("soleil", "SUN")
        light.energy = energy
        light_obj = bpy.data.objects.new("soleil", light)
        light_obj.rotation_euler = tuple(math.radians(r) for r in rotation)
        scene.collection.objects.link(light_obj)


def main():
    args = parse_args()
    with open(args.manifest, encoding="utf-8") as f:
        manifest = json.load(f)
    load_assets(manifest, os.path.dirname(os.path.dirname(os.path.abspath(args.manifest))), args.lod, args.body)
    hidden = apply_preset(manifest, args.preset) + hide_body_structures(manifest, args.body)
    scene = bpy.context.scene
    setup_studio(scene)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    scene.render.filepath = os.path.abspath(args.out)
    bpy.ops.render.render(write_still=True)
    print(f"[l'Homme] Aperçu : {scene.render.filepath} (LOD{args.lod}, {hidden} structures masquées)")


main()
