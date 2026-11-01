"""Tests de la nomenclature (hors Blender) : python3 -m unittest discover -s pipeline/tests"""

import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "blender"))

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
    slugify,
)

with open(os.path.join(HERE, "..", "config", "pipeline.json"), encoding="utf-8") as f:
    CONFIG = json.load(f)
ALIASES = {k.lower(): v for k, v in CONFIG["aliases"].items()}
SYSTEMS = compile_systems(CONFIG["systems"])


class NormalizeTest(unittest.TestCase):
    def test_suffixe_lateralite(self):
        self.assertEqual(normalize_name("Femur.l")[:2], ("femur_L", "L"))
        self.assertEqual(normalize_name("Femur.R")[:2], ("femur_R", "R"))
        self.assertEqual(normalize_name("Humerus_left")[:2], ("humerus_L", "L"))

    def test_prefixe_lateralite(self):
        self.assertEqual(normalize_name("Left lung")[:2], ("lung_L", "L"))
        self.assertEqual(normalize_name("Right kidney")[:2], ("kidney_R", "R"))

    def test_latin(self):
        self.assertEqual(normalize_name("Pulmo dexter", ALIASES)[:2], ("lung_R", "R"))
        self.assertEqual(normalize_name("Cor", ALIASES)[0], "heart")

    def test_doublon_blender(self):
        self.assertEqual(normalize_name("Thoracic aorta.001", ALIASES)[0], "aorta_thoracic")

    def test_alias_complet(self):
        self.assertEqual(normalize_name("Right lobe of liver", ALIASES)[0], "liver_right_lobe")

    def test_slug(self):
        self.assertEqual(slugify("Muscle grand pectoral (partie claviculaire)"), "muscle_grand_pectoral_partie_claviculaire")
        self.assertEqual(slugify("Cœur & péricarde"), "coeur_and_pericarde")

    def test_mot_ambigu_non_lateral(self):
        # "Hallux" se termine par "x", pas par un suffixe de côté.
        self.assertEqual(normalize_name("Hallux")[:2], ("hallux", None))

    def test_unicite(self):
        ids = UniqueIds()
        self.assertEqual([ids.take("rib"), ids.take("rib"), ids.take("rib")], ["rib", "rib_2", "rib_3"])


class ClassifyTest(unittest.TestCase):
    def system(self, path, name=""):
        hit = classify_name(name, SYSTEMS) or classify_path(path, SYSTEMS)
        return hit and hit["id"]

    def test_racine_prioritaire(self):
        path = ["7: Visceral systems", "Digestive system", "Muscular layer of stomach"]
        self.assertEqual(self.system(path), "viscera")

    def test_systemes(self):
        self.assertEqual(self.system(["1: Skeletal system", "Lower limb"]), "skeleton")
        self.assertEqual(self.system(["3: Muscular system"]), "muscles")
        self.assertEqual(self.system(["Nervous system & Sense organs", "Eye"]), "nervous")
        self.assertEqual(self.system(["Lymphoid organs"]), "vascular")

    def test_coeur_dans_les_visceres(self):
        self.assertEqual(self.system(["4: Cardiovascular system"], "heart"), "viscera")
        self.assertEqual(self.system(["4: Cardiovascular system"], "aorta_thoracic"), "vascular")

    def test_non_classe(self):
        self.assertIsNone(self.system(["Misc"]))

    def test_peau_z_anatomy(self):
        self.assertEqual(self.system(["Regions of human body", "Leg region.g"]), "skin")

    def test_groupe_coeur(self):
        groups = group_ids(["Arterial system.g", "Heart.g", "Valvular complex of heart.g"], ALIASES)
        self.assertEqual(groups, ["arterial_system", "heart", "valvular_complex_heart"])
        self.assertEqual(classify_groups(groups, SYSTEMS)["id"], "viscera")


class ExcludeTest(unittest.TestCase):
    rx = __import__("re").compile(CONFIG["exclude"]["names"], __import__("re").IGNORECASE)

    def test_exclus(self):
        for name in ["Cross Section X", "Sella turcica.j", "Body of ulna.i", "Stapes.t", "Hip bone.s",
                     "Appendicular skeleton.g", "Soleus muscle.o1r", "Pectoralis minor muscle.e2r",
                     "Abductor hallucis.ol", "Hairs of head", "Pubic hairs"]:
            self.assertRegex(name, self.rx)

    def test_conserves(self):
        for name in ["Femur.l", "Capitate bone.r", "Liver", "Atlas (C1)", "Nail plate.l", "Stomach"]:
            self.assertNotRegex(name, self.rx)


class OrganFmaTest(unittest.TestCase):
    def test_organes(self):
        organs = CONFIG["organs"]
        self.assertEqual(find_organ("heart", organs), "heart")
        self.assertEqual(find_organ("lung_L", organs), "lungs")
        self.assertEqual(find_organ("liver", organs), "liver")
        self.assertIsNone(find_organ("liver_right_lobe_artery", {"liver": "^liver$"}))

    def test_organe_par_groupe(self):
        organs = CONFIG["organs"]
        brain = group_ids(["Central nervous system.g", "Brain.g", "Cerebellum.g"], ALIASES)
        self.assertEqual(find_organ("culmen", organs, brain), "brain")
        lung = group_ids(["Respiratory system.g", "Lungs.g", "Right lung.g"], ALIASES)
        self.assertEqual(find_organ("middle_lobe_right_lung", organs, lung), "lungs")
        self.assertIsNone(find_organ("spinal_cord", organs, ["central_nervous_system"]))

    def test_fma(self):
        table = {"lung_L": "FMA7310", "femur": "FMA9611"}
        self.assertEqual(lookup_fma("lung_L", "L", table), "FMA7310")
        self.assertEqual(lookup_fma("femur_R", "R", table), "FMA9611")
        self.assertIsNone(lookup_fma("tibia_R", "R", table))


if __name__ == "__main__":
    unittest.main()
