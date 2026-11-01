"""Nomenclature normalisée des structures anatomiques de l'Homme.

Module pur (aucune dépendance à bpy) : il est importé par le script Blender
et testé hors Blender avec `python3 -m unittest discover -s pipeline/tests`.

Règles :
  "Femur.l"                -> femur_L
  "Left lung"              -> lung_L
  "Right lobe of liver"    -> liver_right_lobe (via la table d'alias)
  "Thoracic aorta.001"     -> thoracic_aorta (suffixe de doublon Blender retiré)
"""

import re
import unicodedata

# Suffixes de doublon ajoutés par Blender (".001", ".002"…).
_BLENDER_DUP = re.compile(r"\.\d{3}$")

# Latéralité en suffixe : "Femur.l", "Femur_R", "Femur.left", "Pulmo dexter".
_SIDE_SUFFIX = re.compile(
    r"[\s._-](l|r|left|right|gauche|droite?|sinist(?:er|ra|rum)|dext(?:er|ra|rum))$",
    re.IGNORECASE,
)
# Latéralité en préfixe : "Left lung", "Right kidney".
_SIDE_PREFIX = re.compile(r"^(left|right)\s+", re.IGNORECASE)

_LEFT = {"l", "left", "gauche", "sinister", "sinistra", "sinistrum"}

# Mots vides retirés de l'identifiant (anglais et français).
_STOPWORDS = {"of", "the", "de", "du", "des", "la", "le", "les", "d", "l"}


def _side_from(word):
    return "L" if word.lower() in _LEFT else "R"


def strip_blender_suffix(raw):
    return _BLENDER_DUP.sub("", raw.strip())


def split_side(name):
    """Sépare la latéralité du nom. Renvoie (nom_sans_côté, "L" | "R" | None)."""
    m = _SIDE_SUFFIX.search(name)
    if m:
        return name[: m.start()].strip(), _side_from(m.group(1))
    m = _SIDE_PREFIX.match(name)
    if m:
        return name[m.end():].strip(), _side_from(m.group(1))
    return name, None


def slugify(text):
    """Minuscules ASCII séparées par "_", sans accents ni mots vides."""
    text = text.replace("œ", "oe").replace("Œ", "oe").replace("&", " and ")
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    tokens = [t for t in re.split(r"[^a-z0-9]+", text.lower()) if t and t not in _STOPWORDS]
    return "_".join(tokens)


def normalize_name(raw, aliases=None):
    """Nom source -> (identifiant, côté, nom lisible sans suffixe).

    `aliases` associe un nom source en minuscules (avec ou sans côté) à un
    identifiant imposé, par ex. {"right lobe of liver": "liver_right_lobe"}.
    Un alias complet est pris tel quel ; un alias du nom de base reçoit le côté.
    """
    aliases = aliases or {}
    clean = strip_blender_suffix(raw)
    full_key = clean.lower()
    if full_key in aliases:
        return aliases[full_key], None, clean

    base, side = split_side(clean)
    ident = aliases.get(base.lower()) or slugify(base) or "unnamed"
    if side:
        ident = f"{ident}_{side}"
    return ident, side, clean


class UniqueIds:
    """Garantit l'unicité des identifiants : heart, heart_2, heart_3…"""

    def __init__(self):
        self._seen = {}

    def take(self, ident):
        n = self._seen.get(ident, 0) + 1
        self._seen[ident] = n
        return ident if n == 1 else f"{ident}_{n}"


def classify_path(path, systems):
    """Trouve le système d'un objet d'après le chemin de ses collections.

    `path` va de la racine à la feuille, par ex.
    ["7: Visceral systems", "Respiratory system", "Lungs"].
    On teste d'abord la collection racine : dans Z-Anatomy, elle porte le
    système (une sous-collection « Muscular layer » du tube digestif ne doit
    pas faire basculer l'estomac dans les muscles).
    """
    for collection in path:
        for system in systems:
            if system["_collections"].search(collection):
                return system
    return None


def classify_name(name, systems):
    """Règle prioritaire par nom (ex. le cœur va dans les viscères)."""
    for system in systems:
        rx = system.get("_names")
        if rx and rx.search(name):
            return system
    return None


def classify_groups(groups, systems):
    """Règle par groupe parent normalisé (ex. tout ce qui est sous « Heart.g »)."""
    for system in systems:
        rx = system.get("_groups")
        if rx and any(rx.search(g) for g in groups):
            return system
    return None


def compile_systems(systems):
    """Compile les expressions régulières de la configuration."""
    for system in systems:
        system["_collections"] = re.compile(system["collections"], re.IGNORECASE)
        for key in ("names", "groups"):
            if system.get(key):
                system[f"_{key}"] = re.compile(system[key], re.IGNORECASE)
    return systems


def group_ids(names, aliases=None):
    """Noms des groupes parents Z-Anatomy (« Right lung.g ») -> identifiants (lung_R)."""
    return [normalize_name(re.sub(r"\.g$", "", n), aliases)[0] for n in names]


def find_organ(ident, organs, groups=()):
    """Organe de l'appli (heart, liver…) d'après l'identifiant, puis les groupes
    parents du plus proche au plus lointain. None si aucun."""
    for candidate in [ident, *reversed(groups)]:
        for organ_id, pattern in organs.items():
            if re.search(pattern, candidate, re.IGNORECASE):
                return organ_id
    return None


def lookup_fma(ident, side, fma_table):
    """Identifiant FMA : d'abord l'identifiant exact (lung_L), puis la base (femur)."""
    if ident in fma_table:
        return fma_table[ident]
    if side and ident.endswith(f"_{side}"):
        return fma_table.get(ident[: -len(side) - 1])
    return None
