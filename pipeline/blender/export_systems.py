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
from mathutils import Matrix, Vector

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
    p.add_argument("--import-gltf", default=None, help="Fichier .glb/.gltf à importer (Human Reference Atlas…)")
    p.add_argument("--import-stl", default=None, help="Dossier de .stl à importer dans une collection (Université de Denver…)")
    return p.parse_args(argv)


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_config(path):
    """Configuration du pipeline ; `extends` hérite d'une autre config (clés de premier niveau)."""
    config = load_json(path)
    parent = config.pop("extends", None)
    if parent:
        base = load_config(os.path.join(os.path.dirname(path), parent))
        base.update(config)
        config = base
    # Ajouts à la config héritée, sans la recopier. Un système ajouté qui porte l'id
    # d'un système existant élargit ses règles (une source de plus pour le même système).
    systems = [dict(s) for s in config["systems"]]
    for extra in reversed(config.pop("systemsPrepend", [])):
        same = next((s for s in systems if s["id"] == extra["id"]), None)
        if same:
            same["collections"] = f"(?:{same['collections']})|(?:{extra['collections']})"
            if extra.get("label"):
                same["label"] = extra["label"]
        else:
            systems.insert(0, extra)
    config["systems"] = systems
    config["organs"] = {**config.get("organs", {}), **config.pop("organsExtra", {})}
    config["organMaterials"] = {**config.get("organMaterials", {}), **config.pop("organMaterialsExtra", {})}
    return config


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


def import_gltf_file(path):
    """Importe un .glb dans sa propre collection (nommée d'après le fichier)."""
    col = bpy.data.collections.new(os.path.splitext(os.path.basename(path))[0])
    bpy.context.scene.collection.children.link(col)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[col.name]
    log(f"Import {os.path.basename(path)} -> collection « {col.name} »")
    bpy.ops.import_scene.gltf(filepath=path)


# ---------------------------------------------------------------------------
# Recalage d'une source sur une autre (corps composite)
# ---------------------------------------------------------------------------

def box_of(objects):
    box_lo, box_hi = world_bounds(objects)
    center = Vector([(a + b) / 2 for a, b in zip(box_lo, box_hi)])
    return box_lo, box_hi, center


def objects_by_ident(root_name, strip, groups_too=False):
    """Meshes d'une collection racine, indexés par identifiant normalisé (et par groupe parent)."""
    paths = collection_paths()
    by_id, by_group = {}, {}
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        obj_paths = object_paths(obj, paths)
        if not obj_paths[0] or obj_paths[0][0] != root_name:
            continue
        ident = normalize_name(strip(obj.name))[0]
        by_id.setdefault(ident, []).append(obj)
        for g in group_ids([strip(n) for n in ancestors(obj)]):
            by_group.setdefault(g, []).append(obj)
    return by_id, by_group


def pick(index, pattern):
    rx = re.compile(pattern)
    out = []
    for key, objs in index.items():
        if rx.search(key):
            out.extend(objs)
    if not out:
        fail(f"Recalage : aucun repère ne correspond à {pattern!r}.")
    # Un objet peut appartenir à plusieurs groupes qui correspondent (« fallopian_tube »
    # puis « fallopian_tube_L ») : sans dédoublonnage, il serait déplacé deux fois.
    return list(dict.fromkeys(out))


def register_sources(config):
    """Recale les organes d'une source (atlas féminin) dans le repère d'une autre (Z-Anatomy).

    Échelle uniforme facultative (rapport des longueurs du rachis thoracique), sinon taille réelle.
    Puis, par région, translation qui superpose un repère anatomique commun (bassin, T4),
    et éventuellement appui sur une surface (seins posés sur le grand pectoral).
    Ce n'est pas une déformation : chaque organe garde sa forme réelle.
    """
    reg = config["registration"]
    strip = make_cleaner(config)
    if reg.get("method") == "similarity":
        return register_similarity(reg, strip)
    src_ids, src_groups = objects_by_ident(reg["source"], strip)
    dst_ids, _ = objects_by_ident(reg["target"], lambda n: n)
    roots = {c.name for c in bpy.context.scene.collection.children}
    if reg["target"] == "*":
        dst_ids = {}
        for root in roots - {reg["source"]}:
            ids, _ = objects_by_ident(root, lambda n: n)
            for k, v in ids.items():
                dst_ids.setdefault(k, []).extend(v)

    sc = reg.get("scale")
    s = 1.0
    if sc:
        d_src = (box_of(pick(src_ids, sc["source"][1]))[2] - box_of(pick(src_ids, sc["source"][0]))[2]).length
        d_dst = (box_of(pick(dst_ids, sc["target"][1]))[2] - box_of(pick(dst_ids, sc["target"][0]))[2]).length
        s = d_dst / d_src
        log(f"Recalage : échelle {s:.3f} (rachis thoracique {d_src * 100:.1f} cm -> {d_dst * 100:.1f} cm)")
    else:
        log("Recalage : taille réelle conservée (échelle 1)")
    report = {"scale": round(s, 4), "regions": []}

    for region in reg["regions"]:
        objs = pick(src_groups, region["groups"])
        c_src = box_of(pick(src_ids, region["anchorSource"]))[2]
        c_dst = box_of(pick(dst_ids, region["anchorTarget"]))[2]
        log(f"  repère {tuple(round(v, 3) for v in c_src)} -> {tuple(round(v, 3) for v in c_dst)}")
        m = Matrix.Translation(c_dst) @ Matrix.Scale(s, 4) @ Matrix.Translation(-c_src)
        for obj in objs:
            obj.matrix_world = m @ obj.matrix_world
        bpy.context.view_layer.update()
        shift = 0.0
        if region.get("restOn"):
            # Avant = -y. Le dos de la région (y max) vient au contact de l'avant du muscle (y min).
            muscle_front = world_bounds(pick(dst_ids, region["restOn"]))[0][1]
            region_back = world_bounds(objs)[1][1]
            shift = muscle_front + region.get("overlap", 0) - region_back
            for obj in objs:
                obj.matrix_world = Matrix.Translation((0, shift, 0)) @ obj.matrix_world
            bpy.context.view_layer.update()
        log(f"Recalage {region['label']} : {len(objs)} meshes, repère {region['anchorSource']!r} -> {region['anchorTarget']!r}, appui {shift * 100:+.1f} cm")
        report["regions"].append({"label": region["label"], "meshes": len(objs), "anchorShiftCm": round(shift * 100, 2)})
    return report


def import_stl_dir(folder, collection_name, unit_scale=1.0):
    """Importe tous les .stl d'un dossier (récursivement) dans une collection."""
    files = sorted(os.path.join(d, f) for d, _, fs in os.walk(folder) for f in fs if f.lower().endswith(".stl"))
    if not files:
        fail(f"Aucun .stl dans {folder}.")
    col = bpy.data.collections.new(collection_name)
    bpy.context.scene.collection.children.link(col)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[col.name]
    op = bpy.ops.wm.stl_import if hasattr(bpy.ops.wm, "stl_import") else bpy.ops.import_mesh.stl
    for path in files:
        op(filepath=path, global_scale=unit_scale)
    log(f"Import de {len(files)} STL -> collection « {col.name} »")


def similarity_fit(src, dst, allow_reflection=False):
    """Similitude (rotation, échelle, translation) qui envoie les points src sur dst
    au sens des moindres carrés (Umeyama, IEEE TPAMI 1991). Renvoie une Matrix 4×4 et l'erreur RMS.
    `allow_reflection` : accepte une symétrie (repère d'image « gaucher » d'une des sources)."""
    import numpy as np
    a = np.array(src, dtype=float)
    b = np.array(dst, dtype=float)
    ma, mb = a.mean(0), b.mean(0)
    ca, cb = a - ma, b - mb
    u, d, vt = np.linalg.svd(cb.T @ ca / len(a))
    sign = np.eye(3)
    if not allow_reflection and np.linalg.det(u) * np.linalg.det(vt) < 0:
        sign[2, 2] = -1
    rot = u @ sign @ vt
    scale = np.trace(np.diag(d) @ sign) / ca.var(0).sum()
    trans = mb - scale * rot @ ma
    m = Matrix.Identity(4)
    for i in range(3):
        for j in range(3):
            m[i][j] = scale * rot[i, j]
        m[i][3] = trans[i]
    rms = float(np.sqrt((((scale * (rot @ a.T)).T + trans - b) ** 2).sum(1).mean()))
    return m, float(scale), rms


def register_similarity(reg, strip):
    """Recale toute une source sur une autre à partir de paires de repères (centres d'os)."""
    src_ids, _ = objects_by_ident(reg["source"], strip)
    dst_ids, _ = objects_by_ident(reg["target"], strip)
    src_pts, dst_pts = [], []
    for s_rx, d_rx in reg["pairs"]:
        src_pts.append(box_of(pick(src_ids, s_rx))[2])
        dst_pts.append(box_of(pick(dst_ids, d_rx))[2])
    m, scale, rms = similarity_fit(src_pts, dst_pts, reg.get("allowReflection", False))
    mirrored = m.to_3x3().determinant() < 0
    for (s_rx, d_rx), p, q in zip(reg["pairs"], src_pts, dst_pts):
        log(f"  paire {s_rx} : écart {((m @ p) - q).length * 1000:.1f} mm")
    for s_rx, d_rx in reg.get("checks", []):
        p = box_of(pick(src_ids, s_rx))[2]
        q = box_of(pick(dst_ids, d_rx))[2]
        log(f"  contrôle {s_rx} (hors ajustement) : écart {((m @ p) - q).length * 1000:.1f} mm")
    objs = [o for objs in src_ids.values() for o in objs]
    for obj in dict.fromkeys(objs):
        # La transformation est appliquée aux sommets ; une symétrie inverse l'orientation des faces.
        obj.data.transform(m @ obj.matrix_world)
        obj.matrix_world = Matrix.Identity(4)
        if mirrored:
            obj.data.flip_normals()
        obj.data.update()
    bpy.context.view_layer.update()
    log(f"Recalage par similitude : {len(reg['pairs'])} paires de repères, échelle {scale:.5f}, écart RMS {rms * 1000:.1f} mm{' (avec symétrie)' if mirrored else ''}")
    result = {"method": "similarity", "pairs": len(reg["pairs"]), "scale": round(scale, 6), "rmsMm": round(rms * 1000, 2), "mirrored": mirrored}
    if reg.get("segments"):
        # Le global ne sert que d'initialisation ; la précision vient des segments.
        result["segments"] = register_segments(reg, strip, src_ids, dst_ids)
    elif rms > reg.get("maxRmsMm", 15) / 1000:
        fail(f"Recalage trop imprécis ({rms * 1000:.1f} mm) : vérifier les paires de repères.")
    return result


def make_cleaner(config):
    """Nom source -> nom exploitable : préfixe retiré, réécritures, CamelCase séparé.
    Ex. « VHF_Left_Muscle_GluteusMaximus_smooth » -> « Gluteus Maximus.Left »."""
    strip = re.compile(config["stripPrefix"]) if config.get("stripPrefix") else None
    rewrites = [(re.compile(a), b) for a, b in config.get("nameRewrite", [])]
    camel = config.get("splitCamelCase", False)

    def clean(name):
        if strip:
            name = strip.sub("", name)
        for rx, repl in rewrites:
            name = rx.sub(repl, name)
        if camel:
            name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name)
        return name
    return clean


def mesh_points(objs, limit=None):
    """Sommets en coordonnées monde (numpy N×3), éventuellement sous-échantillonnés."""
    import numpy as np
    pts = []
    for obj in objs:
        mw = np.array(obj.matrix_world)
        co = np.empty(len(obj.data.vertices) * 3)
        obj.data.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        pts.append(co @ mw[:3, :3].T + mw[:3, 3])
    pts = np.vstack(pts)
    if limit and len(pts) > limit:
        pts = pts[np.linspace(0, len(pts) - 1, limit).astype(int)]
    return pts


def icp_rigid(src, dst, iterations=80, trim=0.8, scale_range=None):
    """ICP rigide (rotation + translation) de src vers la surface dst. Renvoie (R, t, rms).
    `scale_range` (min, max) : autorise aussi une échelle uniforme bornée (R contient alors l'échelle)."""
    import numpy as np
    from mathutils.kdtree import KDTree
    tree = KDTree(len(dst))
    for i, p in enumerate(dst):
        tree.insert(p, i)
    tree.balance()
    # Départ : centres superposés et grands axes (ACP) alignés, sens choisi le plus proche
    # de l'orientation actuelle. Évite qu'une posture différente piège l'ICP loin du bon os.
    def main_axis(p):
        w, v = np.linalg.eigh(np.cov((p - p.mean(0)).T))
        return v[:, -1]
    a_src, a_dst = main_axis(src), main_axis(dst)
    if a_src @ a_dst < 0:
        a_dst = -a_dst
    v = np.cross(a_src, a_dst)
    c = float(a_src @ a_dst)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    R = np.eye(3) + vx + vx @ vx / (1 + c)
    if scale_range == "extent":
        # Échelle fixée par le rapport des longueurs le long du grand axe (mesure robuste).
        k = np.ptp(dst @ a_dst) / np.ptp(src @ a_src)
        R = R * k
    t = dst.mean(0) - R @ src.mean(0)
    cur = src @ R.T + t
    for _ in range(iterations):
        nearest = np.array([tree.find(p)[0] for p in cur])
        dist = np.linalg.norm(nearest - cur, axis=1)
        keep = dist <= np.quantile(dist, trim)  # on écarte les appariements les plus douteux
        a, b = cur[keep], nearest[keep]
        ma, mb = a.mean(0), b.mean(0)
        u, sv, vt = np.linalg.svd((b - mb).T @ (a - ma))
        d = np.eye(3)
        d[2, 2] = np.sign(np.linalg.det(u @ vt))
        r = u @ d @ vt
        if scale_range and scale_range != "extent":
            k = np.trace(np.diag(sv) @ d) / ((a - ma) ** 2).sum()
            r = r * float(np.clip(k, *scale_range))
        step_t = mb - r @ ma
        cur = cur @ r.T + step_t
        R, t = r @ R, r @ t + step_t
    final = np.array([tree.find(p)[2] for p in cur])
    return R, t, float(np.sqrt((final ** 2).mean()))


def register_segments(reg, strip, src_ids, dst_ids):
    """Recalage par segments osseux : chaque os de la source est ajusté (ICP) sur le même os
    de la cible, puis chaque sommet de muscle suit ses os les plus proches (mélange progressif
    aux articulations). Corrige une différence de posture entre deux jeux d'une même personne."""
    import numpy as np
    from mathutils.kdtree import KDTree
    segments = []
    for seg in reg["segments"]:
        src_objs = pick(src_ids, seg["source"])
        dst_objs = pick(dst_ids, seg["target"])
        src_pts = mesh_points(src_objs, 4000)
        R, t, rms = icp_rigid(src_pts, mesh_points(dst_objs), scale_range=reg.get("segmentScaleRange"))
        log(f"  segment {seg['label']} : ICP {rms * 1000:.1f} mm, échelle {np.cbrt(np.linalg.det(R)):.3f}")
        if rms > reg.get("maxSegmentRmsMm", 6) / 1000:
            fail(f"Segment {seg['label']} mal recalé ({rms * 1000:.1f} mm).")
        tree = KDTree(len(src_pts))
        for i, p in enumerate(src_pts):
            tree.insert(p, i)
        tree.balance()
        segments.append({"label": seg["label"], "R": R, "t": t, "tree": tree, "rmsMm": round(rms * 1000, 2), "scale": round(float(np.cbrt(np.linalg.det(R))), 4)})

    falloff = reg.get("blendFalloff", 4)
    moved = 0
    for objs in src_ids.values():
        for obj in dict.fromkeys(objs):
            co = mesh_points([obj])
            dists = np.array([[seg["tree"].find(p)[2] for seg in segments] for p in co])
            w = 1.0 / np.maximum(dists, 1e-4) ** falloff
            w /= w.sum(1, keepdims=True)
            out = np.zeros_like(co)
            for k, seg in enumerate(segments):
                out += w[:, k:k + 1] * (co @ seg["R"].T + seg["t"])
            # Repasse en coordonnées locales (identité après le recalage global).
            obj.data.vertices.foreach_set("co", out.ravel())
            obj.data.update()
            moved += 1
    bpy.context.view_layer.update()
    log(f"Recalage par segments : {len(segments)} os, {moved} objets suivis")
    return [{"label": s["label"], "icpRmsMm": s["rmsMm"], "scale": s["scale"]} for s in segments]


def humanize(name):
    """« left_main_bronchus » -> « Left main bronchus » (sources aux noms en snake_case)."""
    text = name.replace("_", " ").strip()
    return text[:1].upper() + text[1:]


def collect(config, fma_table):
    """Classe chaque mesh. Renvoie (objets retenus, non classés, nb exclus, nb doublons)."""
    systems = compile_systems(config["systems"])
    exclude_cols = re.compile(config["exclude"]["collections"], re.IGNORECASE)
    exclude_names = re.compile(config["exclude"]["names"], re.IGNORECASE)
    aliases = {k.lower(): v for k, v in config.get("aliases", {}).items()}
    # Préfixe propre à une source (« VH_F_heart » -> « heart »), réécritures de noms.
    clean_name = make_cleaner(config)
    exclude_raw = re.compile(config["excludeRaw"]) if config.get("excludeRaw") else None
    # Filtre par source : d'une collection racine, ne garder que certains groupes
    # (ex. seuls les organes féminins de la Human Reference Atlas).
    source_filters = {k: re.compile(v) for k, v in config.get("sourceFilters", {}).items()}
    paths = collection_paths()
    ids = UniqueIds()

    kept, unclassified, excluded, seen = [], [], 0, set()
    duplicates = 0
    for obj in sorted(bpy.data.objects, key=lambda o: o.name):
        if obj.type != "MESH" or not obj.data or len(obj.data.polygons) == 0:
            continue
        obj_paths = object_paths(obj, paths)
        root = obj_paths[0][0] if obj_paths[0] else ""
        if root in source_filters:
            wanted = source_filters[root]
            if not any(wanted.search(g) for g in group_ids([clean_name(n) for n in ancestors(obj)], aliases)):
                excluded += 1
                continue
        if (exclude_raw and exclude_raw.search(obj.name)) or exclude_names.search(clean_name(strip_blender_suffix(obj.name))) or any(exclude_cols.search(c) for path in obj_paths for c in path):
            excluded += 1
            continue

        # Doublon strict : même maillage, même position.
        key = (obj.data.name, tuple(round(v, 5) for row in obj.matrix_world for v in row))
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)

        ident, side, clean = normalize_name(clean_name(obj.name), aliases)
        groups = group_ids([clean_name(n) for n in ancestors(obj)], aliases)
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
            "name": (humanize if config.get("humanizeNames") else str)(split_side(clean)[0] if side else clean),
            "source": obj.name,
            "root": root,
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
    # Sans hauteur cible, on garde l'échelle réelle de la source (déjà en mètres).
    s = target_height / height if target_height else 1.0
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

    target_dir = os.path.join(out_dir, config.get("assetPrefix", "macro"), system["id"])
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

def describe_bodies(config, kept):
    """Corps composites : structures du corps de base à masquer (ids exacts)."""
    out = {}
    for body_id, spec in config.get("bodies", {}).items():
        if spec is None:  # null : ce corps n'est plus composite, on retire sa description
            out[body_id] = None
            continue
        hide_paths = re.compile(spec["hidePaths"]) if spec.get("hidePaths") else None
        hide_ids = re.compile(spec["hideIds"]) if spec.get("hideIds") else None
        hidden = sorted({
            i["id"] for i in kept
            if i["root"] != config.get("registration", {}).get("source")
            and ((hide_paths and any(hide_paths.search(c) for c in i["paths"][0])) or (hide_ids and hide_ids.search(i["id"])))
        })
        out[body_id] = {k: v for k, v in spec.items() if k not in ("hidePaths", "hideIds")}
        out[body_id]["hide"] = hidden
        log(f"Corps {body_id} : base {spec['base']!r}, {len(hidden)} structures masquées.")
    return out


def write_manifest(out_dir, assets, config, bodies=None):
    path = os.path.join(out_dir, "manifest.json")
    previous = load_json(path) if os.path.exists(path) else {}
    new_ids = {a["id"] for a in assets}
    prefix = f"{config.get('assetPrefix', 'macro')}."
    # Une config qui remplace un corps retire les anciens assets de son préfixe.
    replace = config.get("replacePrefix", False)
    kept = [a for a in previous.get("assets", []) if a["id"] not in new_ids and not (replace and a["id"].startswith(prefix))]
    manifest = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "generator": GENERATOR,
        "blender": bpy.app.version_string,
        "units": "m",
        "upAxis": "Y",
        "materials": config["materials"],
        "viewPresets": config.get("viewPresets", {}),
        "bodies": {k: v for k, v in {**previous.get("bodies", {}), **(bodies or {})}.items() if v is not None},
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
    config = load_config(args.config)
    sources = load_json(args.sources)
    source = sources["sources"].get(args.source_id)
    if source is None:
        fail(f"Source {args.source_id!r} absente de {args.sources}.")
    if source.get("license") not in sources["allowedLicenses"]:
        fail(f"Licence {source.get('license')!r} de {args.source_id!r} non autorisée : aucun export.")
    for sid in config.get("rootSources", {}).values():
        if sources["sources"].get(sid, {}).get("license") not in sources["allowedLicenses"]:
            fail(f"Source secondaire {sid!r} absente ou sous licence non autorisée : aucun export.")

    started = time.time()
    if args.import_fbx or args.import_gltf or args.import_stl:
        # Scène vide : on retire le cube, la caméra et la lumière de démarrage.
        for obj in list(bpy.data.objects):
            bpy.data.objects.remove(obj)
    if args.import_fbx:
        import_fbx_dir(args.import_fbx)
    if args.import_gltf:
        import_gltf_file(args.import_gltf)
    if args.import_stl:
        stl = config.get("stlImport", {})
        import_stl_dir(args.import_stl, stl.get("collection", "stl"), stl.get("unitScale", 1.0))
    registration = register_sources(config) if config.get("registration") else None
    kept, unclassified, excluded, duplicates = collect(config, load_fma(args.fma))
    report = {
        "registration": registration,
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

    # Export partiel (--systems) : ne jamais retirer du manifest les autres systèmes du corps.
    if args.systems:
        config["replacePrefix"] = False
    wanted = set(args.systems.split(",")) if args.systems else (set(config["exportSystems"]) if config.get("exportSystems") else None)
    systems = [s for s in config["systems"] if wanted is None or s["id"] in wanted]
    if wanted and len(systems) != len(wanted):
        fail(f"Système inconnu dans --systems : {sorted(wanted - {s['id'] for s in systems})}.")

    # L'échelle porte sur tout le corps, même si seuls quelques systèmes sont exportés.
    # Corps composite : même transformation que le corps de base (sa source seule).
    reg_source = config.get("registration", {}).get("source")
    transform = body_transform([i["obj"] for i in kept if i["root"] != reg_source], config["targetHeight"])
    bodies = describe_bodies(config, kept)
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
            "id": f"{config.get('assetPrefix', 'macro')}.{system['id']}",
            "scale": "macro",
            "body": config.get("body", "male"),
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
            # Sources secondaires présentes dans ce système (ex. muscles de Denver) : créditées aussi.
            "credits": [
                {k: sources["sources"][sid][k] for k in ("name", "author", "license", "licenseUrl", "url", "attribution")} | {"source": sid}
                for sid in sorted({config.get("rootSources", {}).get(i["root"]) for i in items} - {None})
            ],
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

    write_manifest(out_dir, assets, config, bodies)
    report["durationSeconds"] = round(time.time() - started, 1)
    write_report(args.report, report)
    if unclassified:
        log(f"{len(unclassified)} meshes non classés n'ont pas été exportés (voir le rapport).")


main()
