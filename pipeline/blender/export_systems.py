"""Pipeline d'assets l'Homme : Z-Anatomy (.blend) -> un .glb par système + manifest.json.

Lancement (via `npm run assets:build`, qui appelle) :
  blender -b --factory-startup Z-Anatomy.blend --python pipeline/blender/export_systems.py -- \
      --config pipeline/config/pipeline.json --sources pipeline/config/sources.json \
      --fma pipeline/config/fma.csv --out public/assets [--systems skeleton,viscera] [--list] [--no-draco]

Étapes : collecte des meshes -> classement par système -> nommage normalisé ->
nettoyage (parents, doublons, sommets confondus) -> matériaux PBR ->
export glTF par système et par LOD -> manifest.json + rapport.

Le fichier .blend source n'est jamais enregistré : toutes les modifications
restent en mémoire.
"""

import argparse
import csv
import json
import os
import re
import sys
import time

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lhomme_naming import (  # noqa: E402
    UniqueIds,
    classify_groups,
    classify_name,
    classify_path,
    compile_systems,
    find_organ,
    group_ids,
    lookup_fma,
    normalize_name,
    split_side,
    strip_blender_suffix,
)

MIN_BLENDER = (4, 0, 0)
GENERATOR = "pipeline/blender/export_systems.py"


# ---------------------------------------------------------------------------
# Arguments et configuration
# ---------------------------------------------------------------------------

def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Export Z-Anatomy -> glTF pour l'Homme")
    p.add_argument("--config", required=True)
    p.add_argument("--sources", required=True)
    p.add_argument("--fma", default=None)
    p.add_argument("--source-id", default="z-anatomy")
    p.add_argument("--out", default="public/assets")
    p.add_argument("--public-root", default=None, help="Racine servie (par défaut : parent de --out)")
    p.add_argument("--systems", default=None, help="Liste séparée par des virgules (par défaut : tous)")
    p.add_argument("--report", default="pipeline/build/report.json")
    p.add_argument("--list", action="store_true", help="Analyse seulement : arborescence et classement, sans export")
    p.add_argument("--no-draco", action="store_true")
    p.add_argument("--import-fbx", default=None, help="Dossier de .fbx Z-Anatomy à importer (au lieu d'un .blend)")
    return p.parse_args(argv)


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_fma(path):
    if not path or not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8", newline="") as f:
        return {row["id"]: row["fma_id"] for row in csv.DictReader(f) if row.get("id") and row.get("fma_id")}


def fail(message):
    print(f"[l'Homme] ERREUR : {message}", file=sys.stderr)
    sys.exit(1)


def log(message):
    print(f"[l'Homme] {message}", flush=True)


# ---------------------------------------------------------------------------
# Collecte et classement
# ---------------------------------------------------------------------------

def collection_paths():
    """Nom de collection -> chemin depuis la racine (liste de noms)."""
    parent = {}
    for col in bpy.data.collections:
        for child in col.children:
            parent[child.name] = col.name
    paths = {}
    for col in bpy.data.collections:
        chain, name = [], col.name
        while name is not None:
            chain.append(name)
            name = parent.get(name)
        paths[col.name] = list(reversed(chain))
    return paths


def ancestors(obj):
    """Noms des parents, de la racine au parent direct (groupes « .g » de Z-Anatomy)."""
    chain, parent = [], obj.parent
    while parent is not None:
        chain.append(parent.name)
        parent = parent.parent
    return list(reversed(chain))


def object_paths(obj, paths):
    """Chemins collections + hiérarchie d'objets, de la racine vers l'objet."""
    chain = ancestors(obj)
    return [paths[c.name] + chain for c in obj.users_collection if c.name in paths] or [chain]


def import_fbx_dir(folder):
    """Importe chaque .fbx dans sa propre collection (« SkeletalSystem100.fbx » -> « SkeletalSystem »)."""
    files = sorted(f for f in os.listdir(folder) if f.lower().endswith(".fbx"))
    if not files:
        fail(f"Aucun .fbx dans {folder}.")
    # Scène vide : on retire le cube, la caméra et la lumière de démarrage.
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    root = bpy.context.scene.collection
    for name in files:
        label = re.sub(r"\d+$", "", os.path.splitext(name)[0]).strip()
        col = bpy.data.collections.new(label)
        root.children.link(col)
        bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[col.name]
        log(f"Import {name} -> collection « {col.name} »")
        bpy.ops.import_scene.fbx(filepath=os.path.join(folder, name))


def triangle_count(mesh):
    return sum(len(poly.vertices) - 2 for poly in mesh.polygons)


def collect(config, fma_table):
    """Classe chaque mesh. Renvoie (objets retenus, non classés, nb exclus, nb doublons)."""
    systems = compile_systems(config["systems"])
    exclude_cols = re.compile(config["exclude"]["collections"], re.IGNORECASE)
    exclude_names = re.compile(config["exclude"]["names"], re.IGNORECASE)
    aliases = {k.lower(): v for k, v in config.get("aliases", {}).items()}
    paths = collection_paths()
    ids = UniqueIds()

    kept, unclassified, excluded, seen = [], [], 0, set()
    duplicates = 0
    for obj in sorted(bpy.data.objects, key=lambda o: o.name):
        if obj.type != "MESH" or not obj.data or len(obj.data.polygons) == 0:
            continue
        obj_paths = object_paths(obj, paths)
        if exclude_names.search(strip_blender_suffix(obj.name)) or any(exclude_cols.search(c) for path in obj_paths for c in path):
            excluded += 1
            continue

        # Doublon strict : même maillage, même position.
        key = (obj.data.name, tuple(round(v, 5) for row in obj.matrix_world for v in row))
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)

        ident, side, clean = normalize_name(obj.name, aliases)
        groups = group_ids(ancestors(obj), aliases)
        system = classify_name(ident, systems) or classify_groups(groups, systems)
        if system is None:
            system = next((s for s in (classify_path(p, systems) for p in obj_paths) if s), None)
        if system is None:
            unclassified.append({"name": obj.name, "collections": [" / ".join(p) for p in obj_paths]})
            continue

        kept.append({
            "obj": obj,
            "id": ids.take(ident),
            "side": side,
            # Nom lisible sans marque de côté (« Femur.l » -> « Femur ») ; le côté est dans `side`.
            "name": split_side(clean)[0] if side else clean,
            "source": obj.name,
            "system": system["id"],
            "layer": system["layer"],
            "organ": (organ := find_organ(ident, config.get("organs", {}), groups)),
            "fma": lookup_fma(ident, side, fma_table),
            "material": material_for(ident, organ, system, config),
            "paths": obj_paths,
        })
    return kept, unclassified, excluded, duplicates


def material_for(ident, organ, system, config):
    """Règle par identifiant, puis matériau de l'organe, puis celui du système."""
    for rule in config.get("materialRules", []):
        if re.search(rule["match"], ident, re.IGNORECASE):
            return rule["material"]
    return config.get("organMaterials", {}).get(organ) or system["material"]


def print_tree(kept, unclassified, excluded, duplicates):
    """Mode --list : résumé par collection racine pour ajuster pipeline.json."""
    by_root = {}
    for item in kept:
        root = item["paths"][0][0] if item["paths"][0] else "(sans collection)"
        by_root.setdefault(root, {}).setdefault(item["system"], 0)
        by_root[root][item["system"]] += 1
    for item in unclassified:
        root = item["collections"][0].split(" / ")[0] or "(sans collection)"
        by_root.setdefault(root, {}).setdefault("NON CLASSÉ", 0)
        by_root[root]["NON CLASSÉ"] += 1

    log("Collections racines -> systèmes :")
    for root in sorted(by_root):
        detail = ", ".join(f"{k}: {v}" for k, v in sorted(by_root[root].items()))
        print(f"   {root:<45} {detail}")
    log(f"{len(kept)} meshes retenus, {len(unclassified)} non classés, {excluded} exclus, {duplicates} doublons ignorés.")
    suffixes = {}
    for item in kept:
        m = re.search(r"\.([a-z0-9]{1,4})$", item["name"], re.IGNORECASE)
        suffixes[m.group(1) if m else "(aucun)"] = suffixes.get(m.group(1) if m else "(aucun)", 0) + 1
    log("Suffixes des meshes retenus : " + ", ".join(f".{k}: {v}" for k, v in sorted(suffixes.items(), key=lambda kv: -kv[1])[:15]))
    for system in sorted({i["system"] for i in kept}):
        sample = [i["id"] for i in kept if i["system"] == system][:8]
        print(f"   exemples {system:<9} : {', '.join(sample)}")
    for item in unclassified[:30]:
        print(f"   non classé : {item['name']}  ({'; '.join(item['collections'])})")
    if len(unclassified) > 30:
        print(f"   … et {len(unclassified) - 30} autres (voir le rapport JSON).")


# ---------------------------------------------------------------------------
# Échelle commune : 1,75 m, pieds au sol, axe Y vers le haut (glTF)
# ---------------------------------------------------------------------------

def world_bounds(objects):
    lo = [float("inf")] * 3
    hi = [float("-inf")] * 3
    for obj in objects:
        for corner in obj.bound_box:
            v = obj.matrix_world @ Vector(corner)
            for i in range(3):
                lo[i] = min(lo[i], v[i])
                hi[i] = max(hi[i], v[i])
    return lo, hi


def body_transform(objects, target_height):
    """Calculé sur tout le corps, pour que tous les systèmes restent alignés."""
    lo, hi = world_bounds(objects)
    height = hi[2] - lo[2]
    if height <= 0:
        fail("Hauteur du corps nulle : aucun mesh exploitable.")
    s = target_height / height
    cx, cy = (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2
    # Blender (Z haut) -> glTF (Y haut) : (x, y, z) -> (x, z, -y).
    return {"scale": s, "position": [-cx * s, -lo[2] * s, cy * s], "_origin": (cx, cy, lo[2])}


def to_gltf_bounds(lo, hi, transform):
    s = transform["scale"]
    cx, cy, z0 = transform["_origin"]
    rnd = lambda v: round(v, 4)  # noqa: E731
    return {
        "min": [rnd((lo[0] - cx) * s), rnd((lo[2] - z0) * s), rnd(-(hi[1] - cy) * s)],
        "max": [rnd((hi[0] - cx) * s), rnd((hi[2] - z0) * s), rnd(-(lo[1] - cy) * s)],
    }


# ---------------------------------------------------------------------------
# Nettoyage, nommage, matériaux
# ---------------------------------------------------------------------------

def clear_parents(objects):
    """Détache chaque objet de son parent sans le déplacer."""
    worlds = {obj.name: obj.matrix_world.copy() for obj in objects}
    for obj in objects:
        if obj.parent is not None:
            obj.parent = None
            obj.matrix_world = worlds[obj.name]


def merge_vertices(objects, distance):
    """Fusionne les sommets confondus (une fois par maillage partagé)."""
    removed = 0
    for mesh in {obj.data for obj in objects}:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        before = len(bm.verts)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=distance)
        removed += before - len(bm.verts)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
    return removed


def rename(items, kept_objects):
    """Donne à chaque objet son identifiant normalisé, sans collision Blender (.001)."""
    for obj in bpy.data.objects:
        if obj not in kept_objects:
            obj.name = f"~{obj.name}"[:63]
    for i, item in enumerate(items):
        item["obj"].name = f"__lhomme_{i}"
    for item in items:
        obj = item["obj"]
        obj.name = item["id"]
        if obj.name != item["id"]:
            log(f"Attention : nom {item['id']!r} devenu {obj.name!r}.")
            item["id"] = obj.name
        obj["lhomme_id"] = item["id"]
        obj["system"] = item["system"]
        obj["layer"] = item["layer"]
        obj["source_name"] = item["source"]
        if item["side"]:
            obj["side"] = item["side"]
        if item["organ"]:
            obj["organ"] = item["organ"]
        if item["fma"]:
            obj["fma_id"] = item["fma"]


def srgb_to_linear(hex_color):
    h = hex_color.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return out


def set_input(node, names, value):
    """Les noms des entrées du Principled BSDF changent selon la version de Blender."""
    for name in names:
        socket = node.inputs.get(name)
        if socket is not None:
            socket.default_value = value
            return True
    return False


def build_material(mat_id, spec):
    mat = bpy.data.materials.new(f"lhomme_{mat_id}")
    if not mat.node_tree:  # Blender < 5 : les nœuds ne sont pas créés d'office.
        mat.use_nodes = True
    mat["lhomme_material"] = mat_id
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    set_input(bsdf, ["Base Color"], (*srgb_to_linear(spec["color"]), 1.0))
    set_input(bsdf, ["Roughness"], spec.get("roughness", 0.5))
    set_input(bsdf, ["Metallic"], 0.0)
    set_input(bsdf, ["IOR"], spec.get("ior", 1.45))
    set_input(bsdf, ["Subsurface Weight", "Subsurface"], spec.get("subsurface", 0.0))
    set_input(bsdf, ["Transmission Weight", "Transmission"], spec.get("transmission", 0.0))
    set_input(bsdf, ["Coat Weight", "Clearcoat"], spec.get("coat", 0.0))
    set_input(bsdf, ["Sheen Weight", "Sheen"], spec.get("sheen", 0.0))
    alpha = spec.get("alpha", 1.0)
    set_input(bsdf, ["Alpha"], alpha)
    if alpha < 1.0:
        for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            if hasattr(mat, attr):
                try:
                    setattr(mat, attr, value)
                except (TypeError, AttributeError):
                    pass
    return mat


def assign_materials(items, specs):
    """Remplace les matériaux d'origine par la palette PBR de pipeline.json."""
    mats = {mid: build_material(mid, spec) for mid, spec in specs.items()}
    owner = {}
    for item in items:
        obj, mat_id = item["obj"], item["material"]
        if mat_id not in mats:
            fail(f"Matériau inconnu {mat_id!r} pour {item['id']} (voir pipeline.json -> materials).")
        # Maillage partagé avec un autre matériau : on le duplique pour cet objet.
        if owner.get(obj.data.name, mat_id) != mat_id:
            obj.data = obj.data.copy()
        owner[obj.data.name] = mat_id
        obj.data.materials.clear()
        obj.data.materials.append(mats[mat_id])


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------

def gltf_kwargs(path, draco):
    wanted = {
        "filepath": path,
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": True,
        "export_extras": True,
        "export_yup": True,
        "export_materials": "EXPORT",
        "export_texcoords": True,
        "export_normals": True,
        "export_cameras": False,
        "export_lights": False,
        "export_animations": False,
        "export_skins": False,
        "export_morph": False,
    }
    if draco:
        wanted.update({
            "export_draco_mesh_compression_enable": True,
            "export_draco_mesh_compression_level": draco["level"],
            "export_draco_position_quantization": draco["positionBits"],
            "export_draco_normal_quantization": draco["normalBits"],
            "export_draco_texcoord_quantization": draco["texcoordBits"],
        })
    accepted = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    missing = sorted(k for k in wanted if k not in accepted)
    if any(k.startswith("export_draco") for k in missing):
        fail("Cette version de Blender n'exporte pas en Draco. Relancer avec --no-draco.")
    return {k: v for k, v in wanted.items() if k in accepted}


def make_exportable(objects):
    """Rend tous les objets retenus visibles et sélectionnables dans la scène courante.

    Une collection dédiée les accroche à la scène, même si leurs collections
    d'origine sont exclues ou masquées (cas fréquent dans un .blend).
    """
    scene = bpy.context.scene
    col = bpy.data.collections.new("lhomme_export")
    scene.collection.children.link(col)
    for obj in objects:
        if col not in obj.users_collection:
            col.objects.link(obj)
        obj.hide_viewport = False
        obj.hide_select = False
    bpy.context.view_layer.update()
    for obj in objects:
        obj.hide_set(False)


def select_only(objects):
    view_layer = bpy.context.view_layer
    for obj in view_layer.objects:
        obj.select_set(False)
    for obj in objects:
        obj.select_set(True)


def export_system(system, items, config, out_dir, public_root, draco):
    """Exporte un système à chaque niveau de détail. Renvoie la liste des LOD."""
    objects = [item["obj"] for item in items]
    select_only(objects)

    target_dir = os.path.join(out_dir, "macro", system["id"])
    os.makedirs(target_dir, exist_ok=True)
    lods = []
    for lod in config["lods"]:
        ratio = lod["ratio"]
        modifiers = []
        if ratio < 1.0:
            for obj in objects:
                if triangle_count(obj.data) >= config["minTrianglesToDecimate"]:
                    mod = obj.modifiers.new("lhomme_lod", "DECIMATE")
                    mod.decimate_type = "COLLAPSE"
                    mod.ratio = ratio
                    modifiers.append((obj, mod))
        triangles = count_evaluated_triangles(objects)

        path = os.path.join(target_dir, f"{system['id']}_lod{lod['level']}.glb")
        try:
            bpy.ops.export_scene.gltf(**gltf_kwargs(path, draco))
        finally:
            for obj, mod in modifiers:
                obj.modifiers.remove(mod)

        size = os.path.getsize(path)
        lods.append({
            "level": lod["level"],
            "ratio": ratio,
            "path": os.path.relpath(path, public_root).replace(os.sep, "/"),
            "bytes": size,
            "triangles": triangles,
        })
        log(f"  {system['id']} LOD{lod['level']} : {triangles:,} triangles, {size / 1e6:.1f} Mo")
    return lods


def count_evaluated_triangles(objects):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in objects:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        total += len(mesh.loop_triangles)
        evaluated.to_mesh_clear()
    return total


# ---------------------------------------------------------------------------
# Manifest et rapport
# ---------------------------------------------------------------------------

def write_manifest(out_dir, assets, config):
    path = os.path.join(out_dir, "manifest.json")
    previous = load_json(path) if os.path.exists(path) else {}
    new_ids = {a["id"] for a in assets}
    kept = [a for a in previous.get("assets", []) if a["id"] not in new_ids]
    manifest = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "generator": GENERATOR,
        "blender": bpy.app.version_string,
        "units": "m",
        "upAxis": "Y",
        "materials": config["materials"],
        "viewPresets": config.get("viewPresets", {}),
        "assets": sorted(kept + assets, key=lambda a: a["id"]),
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")
    log(f"Manifest écrit : {path} ({len(manifest['assets'])} assets).")


def write_report(path, data):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    log(f"Rapport écrit : {path}")


# ---------------------------------------------------------------------------
# Programme principal
# ---------------------------------------------------------------------------

def main():
    if bpy.app.version < MIN_BLENDER:
        fail(f"Blender {'.'.join(map(str, MIN_BLENDER))} ou plus récent requis (version actuelle : {bpy.app.version_string}).")
    args = parse_args()
    config = load_json(args.config)
    sources = load_json(args.sources)
    source = sources["sources"].get(args.source_id)
    if source is None:
        fail(f"Source {args.source_id!r} absente de {args.sources}.")
    if source.get("license") not in sources["allowedLicenses"]:
        fail(f"Licence {source.get('license')!r} de {args.source_id!r} non autorisée : aucun export.")

    started = time.time()
    if args.import_fbx:
        import_fbx_dir(args.import_fbx)
    kept, unclassified, excluded, duplicates = collect(config, load_fma(args.fma))
    report = {
        "source": args.source_id,
        "blendFile": bpy.data.filepath,
        "kept": len(kept),
        "excluded": excluded,
        "duplicates": duplicates,
        "unclassified": unclassified,
        "bySystem": {},
    }
    for item in kept:
        report["bySystem"][item["system"]] = report["bySystem"].get(item["system"], 0) + 1
    report["structures"] = [
        {"id": i["id"], "source": i["source"], "system": i["system"], "organ": i["organ"],
         "material": i["material"], "path": " / ".join(i["paths"][0])}
        for i in kept
    ]

    if args.list:
        print_tree(kept, unclassified, excluded, duplicates)
        write_report(args.report, report)
        return
    if not kept:
        fail("Aucun mesh classé : vérifier pipeline.json avec --list.")

    wanted = set(args.systems.split(",")) if args.systems else None
    systems = [s for s in config["systems"] if wanted is None or s["id"] in wanted]
    if wanted and len(systems) != len(wanted):
        fail(f"Système inconnu dans --systems : {sorted(wanted - {s['id'] for s in systems})}.")

    # L'échelle porte sur tout le corps, même si seuls quelques systèmes sont exportés.
    transform = body_transform([i["obj"] for i in kept], config["targetHeight"])
    kept_objects = {i["obj"] for i in kept}
    clear_parents(list(kept_objects))
    log(f"{merge_vertices(kept_objects, config['mergeDistance']):,} sommets confondus fusionnés.")
    rename(kept, kept_objects)
    assign_materials(kept, config["materials"])
    make_exportable(kept_objects)

    out_dir = os.path.abspath(args.out)
    public_root = os.path.abspath(args.public_root or os.path.dirname(out_dir))
    draco = None if args.no_draco else config["draco"]
    assets = []
    for system in systems:
        items = [i for i in kept if i["system"] == system["id"]]
        if not items:
            log(f"Système {system['id']} : aucun mesh dans la source, ignoré.")
            report.setdefault("emptySystems", []).append(system["id"])
            continue
        log(f"Système {system['id']} : {len(items)} structures.")
        lods = export_system(system, items, config, out_dir, public_root, draco)
        lo, hi = world_bounds([i["obj"] for i in items])
        assets.append({
            "id": f"macro.{system['id']}",
            "scale": "macro",
            "kind": "system",
            "system": system["id"],
            "layer": system["layer"],
            "label": system["label"],
            "source": args.source_id,
            "author": source["author"],
            "license": source["license"],
            "licenseUrl": source["licenseUrl"],
            "url": source["url"],
            "attribution": source["attribution"],
            "compression": "draco" if draco else "none",
            "transform": {"scale": round(transform["scale"], 8), "position": [round(v, 6) for v in transform["position"]]},
            "bounds": to_gltf_bounds(lo, hi, transform),
            "lods": lods,
            "structures": [
                {k: v for k, v in {
                    "id": i["id"], "name": i["name"], "side": i["side"],
                    "organ": i["organ"], "fma": i["fma"], "material": i["material"],
                }.items() if v}
                for i in items
            ],
        })

    write_manifest(out_dir, assets, config)
    report["durationSeconds"] = round(time.time() - started, 1)
    write_report(args.report, report)
    if unclassified:
        log(f"{len(unclassified)} meshes non classés n'ont pas été exportés (voir le rapport).")


main()
