// Paramètres biologiques du moteur l'Homme (unités : µm, minutes, mmHg, mM).
//
// Chaque valeur cite sa source. « Estimation calibrée » signifie : ordre de
// grandeur publié, valeur exacte ajustée pour que le comportement observé
// (seuils de quiescence et de nécrose) reste physiologiquement plausible.
// Référence de modélisation : PhysiCell / BioFVM (Ghaffarizadeh et al.,
// PLoS Comput Biol 2018 ; Bioinformatics 2016).

// Patch de parenchyme hépatique, modèle 2D : un site du réseau = une cellule.
export const TISSUE = {
  cols: 120,
  rows: 120,
  // Diamètre d'un hépatocyte : 20 à 30 µm (Duncan et al., Gastroenterology 2009).
  voxelUm: 20,
  // Sinusoïdes : une colonne capillaire tous les 5 sites (100 µm), quelques
  // interruptions aléatoires (graine). Réseau simplifié, estimation calibrée.
  capillarySpacing: 5,
  capillaryGap: 0.12,
  // Rayon de la région ciblée par une pathologie (500 µm, échelle d'un lobule).
  targetRadius: 25,
};

export const PARAMS = {
  // Pas de temps fixe du moteur (diffusion + métabolisme). Le solveur implicite
  // est stable à ce pas (PhysiCell utilise 0,01 min explicite-implicite).
  dt: 0.1,

  o2: {
    // Coefficient de diffusion de l'O₂ : 1e5 µm²/min (valeur par défaut PhysiCell).
    D: 1e5,
    // pO₂ sinusoïdale : ~65 mmHg périportale, ~35 mmHg périveineuse
    // (Jungermann & Kietzmann, Hepatology 2000). Gradient appliqué sur l'axe x.
    bloodPortal: 65,
    bloodCentral: 35,
    // Échange capillaire-tissu (1/min). Estimation calibrée.
    exchange: 100,
    // Solubilité de l'O₂ dans l'eau à 37 °C : ~1,3 µM/mmHg.
    solubility: 0.0013,
    // Absorption cellulaire maximale (mM O₂/min) et Km apparent (mmHg).
    // Estimation calibrée sur la longueur de pénétration de l'O₂ (~100-200 µm, PhysiCell).
    vmax: 0.5,
    km: 2,
    // Seuil d'hypoxie pour les compteurs : 5 mmHg (seuil de nécrose PhysiCell).
    hypoxia: 5,
  },

  glucose: {
    // Diffusion du glucose dans les tissus : ~6e-6 cm²/s ≈ 3,6e4 µm²/min.
    D: 3.6e4,
    // Glycémie : 5 mM.
    blood: 5,
    exchange: 100,
    // Absorption maximale (mM/min) et Km (mM). Estimation calibrée (ordre de grandeur GLUT).
    vmax: 0.06,
    km: 1,
  },

  atp: {
    // Rendement : 2 ATP par glucose en glycolyse, ~28 de plus par phosphorylation
    // oxydative avec 6 O₂ par glucose (Rich, Biochem Soc Trans 2003 : ~30 ATP/glucose).
    glycolysisYield: 2,
    oxphosYield: 28,
    o2PerGlucose: 6,
    // Concentration d'ATP : 2 à 5 mM dans les hépatocytes. Plafond 5 mM.
    max: 5,
    initial: 4.5,
    // Coût d'entretien (mM/min), réduit de moitié en quiescence. Estimation calibrée :
    // la production passe sous l'entretien vers 1-2 mmHg d'O₂.
    maintenance: 1.2,
    quiescentFactor: 0.5,
    // Surcoût de croissance avant division (mM/min). Estimation calibrée.
    growth: 0.2,
    // Seuils (mM) : mitose possible au-dessus, quiescence en dessous, mort en dessous.
    mitosis: 3.5,
    hypoxic: 2,
    death: 1,
  },

  cycle: {
    // Durée du cycle : 24 h pour un hépatocyte en régénération (Michalopoulos,
    // Am J Pathol 2010), 18 h pour une lignée tumorale. Volume relatif 1 -> 2.
    normalMinutes: 24 * 60,
    tumorMinutes: 18 * 60,
    // Limite de Hayflick : ~50 divisions (Hayflick, Exp Cell Res 1965).
    hayflick: 50,
    // Probabilité de mutation par division. Estimation calibrée (rare à l'échelle du patch).
    mutationRate: 1e-3,
  },

  death: {
    // Durée sous le seuil de mort avant nécrose : lésions irréversibles des
    // hépatocytes après 1 à 2 h d'ischémie chaude. 90 min.
    tau: 90,
    // Lyse et disparition d'une cellule nécrosée : 12 h. Estimation calibrée
    // (PhysiCell : lyse nécrotique sur plusieurs heures à quelques jours).
    lysis: 12 * 60,
  },

  tumor: {
    // Effet Warburg : absorption de glucose multipliée (Vander Heiden, Science 2009).
    warburg: 2.5,
    // Distance maximale de poussée d'une cellule tumorale qui se divise sans place (sites).
    // Au-delà, elle comprime une voisine saine, qui meurt (apoptose induite par la
    // compression : Cheng et al., PLoS One 2009). Estimation calibrée.
    shoveRadius: 6,
    // Compression des capillaires : effondrement si au moins 6 voisins sur 8 sont
    // tumoraux (stress solide, Padera et al., Nature 2004). Perfusion résiduelle 5 %.
    collapseNeighbors: 6,
    collapsedPerfusion: 0.05,
  },

  oxidative: {
    // Stress oxydatif : surcoût d'entretien et hausse du taux de mutation,
    // proportionnels à l'intensité. Estimation calibrée.
    maintenanceIncrease: 0.6,
    mutationFactor: 20,
  },
};

// --- Profils de tissus ---------------------------------------------------------
//
// Chaque organe a son tissu : géométrie (vascularisation, air, matrice), apport
// sanguin, métabolisme relatif, capacité à se diviser et délai de nécrose.
// Le métabolisme est exprimé relativement au foie (consommation d'O₂ au repos,
// ordres de grandeur : cœur ~2×, cerveau ~1×, muscle au repos ~0,1×, os ~0,3×).
// Simplification commune : un site = 20 µm, une cellule par site, patch 2D.
//
// Apport capillaire : la conductance d'échange est calculée pour que, au repos,
// les capillaires cèdent la fraction d'O₂ publiée (`extraction`) de ce qu'ils
// transportent. Elle fixe la réserve de débit, donc la sensibilité à l'ischémie.
// Le poumon n'en a pas besoin : l'air alvéolaire est sa source d'O₂.
//
// Dispositions :
//   columns   capillaires en colonnes tous les `capillarySpacing` sites
//   alveolar  alvéoles remplies d'air (source d'O₂, pas de glucose) séparées de septa
//   epidermis bande de peau : air en surface, épiderme avasculaire, derme capillarisé
//   osteon    canaux de Havers en réseau, ostéocytes clairsemés dans la matrice minéralisée

export const TISSUES = {
  liver: {
    ...TISSUE,
    id: 'liver',
    label: 'Parenchyme hépatique',
    region: 'foie',
    cell: 'Hépatocyte',
    layout: 'columns',
    blood: { in: 65, out: 35 }, // pO₂ périportale -> périveineuse (Jungermann & Kietzmann 2000)
    extraction: 0.4, // extraction d'O₂ hépatique ~30-50 %
    // Zonation lobulaire : le sang s'appauvrit en O₂ de l'espace porte à la veine centrale.
    zonation: true,
    metabolism: 1,
    divides: true,
    cycleMinutes: 24 * 60,
    tau: 90,
    lysis: 12 * 60,
  },
  myocardium: {
    id: 'myocardium',
    label: 'Myocarde',
    region: 'cœur',
    cell: 'Cardiomyocyte',
    layout: 'columns',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    // ~3 000 capillaires/mm², distance intercapillaire ~20 µm (Rakusan et al., Circ Res 1987).
    // Au pas de 20 µm, une colonne sur trois (60 µm) : simplification, estimation calibrée.
    capillarySpacing: 3,
    capillaryGap: 0.04,
    targetRadius: 25,
    // Forte extraction coronaire : ~95 mmHg artériel -> ~25 mmHg veineux.
    blood: { in: 95, out: 25 },
    // Extraction d'O₂ ~70-75 % dès le repos : aucune réserve d'extraction.
    extraction: 0.7,
    // ~8-10 mL O₂/min/100 g au repos, environ 2× le foie.
    metabolism: 2,
    // Renouvellement < 1 %/an : post-mitotique (Bergmann et al., Science 2009).
    divides: false,
    // Lésions irréversibles après ~20 min d'ischémie (Jennings & Reimer, Am J Pathol 1981).
    tau: 20,
    lysis: 72 * 60,
  },
  brain: {
    id: 'brain',
    label: 'Cortex cérébral',
    region: 'cerveau',
    cell: 'Neurone',
    layout: 'columns',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    // Distance intercapillaire corticale ~40 µm (Pawlik et al., Brain Res 1981) ; 60 µm ici.
    capillarySpacing: 3,
    capillaryGap: 0.06,
    targetRadius: 25,
    blood: { in: 95, out: 35 },
    extraction: 0.4, // OEF cérébrale ~40 % (Raichle, PNAS 2001)
    // CMRO₂ ~3,5 mL/min/100 g, du même ordre que le foie.
    metabolism: 1,
    divides: false, // neurones post-mitotiques
    // Lésions neuronales irréversibles après ~5 min d'anoxie.
    tau: 5,
    lysis: 48 * 60,
  },
  lung: {
    id: 'lung',
    label: 'Parenchyme pulmonaire',
    region: 'poumon',
    cell: 'Pneumocyte',
    layout: 'alveolar',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    // Alvéoles de ~200 µm de diamètre (Ochs et al., Am J Respir Crit Care Med 2004).
    alveolusSpacing: 12,
    alveolusRadius: 4.5,
    septumCapillary: 0.45,
    targetRadius: 25,
    // Sang artériel pulmonaire désaturé (~40 mmHg) qui s'oxygène (~100 mmHg).
    blood: { in: 40, out: 100 },
    // Air alvéolaire : PAO₂ ~100 mmHg.
    air: { o2: 100, exchange: 100 },
    metabolism: 1,
    divides: true,
    cycleMinutes: 48 * 60, // pneumocytes II : renouvellement lent, estimation calibrée
    tau: 60,
    lysis: 24 * 60,
  },
  intestine: {
    id: 'intestine',
    label: 'Muqueuse digestive',
    region: 'tube digestif',
    cell: 'Entérocyte',
    layout: 'columns',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    capillarySpacing: 4,
    capillaryGap: 0.08,
    targetRadius: 25,
    blood: { in: 95, out: 40 },
    extraction: 0.2, // extraction splanchnique au repos ~15-25 %
    metabolism: 1.2,
    // Épithélium renouvelé en 3 à 5 jours (Barker, Nat Rev Mol Cell Biol 2014) ; cycle ~24 h.
    divides: true,
    cycleMinutes: 24 * 60,
    // Muqueuse très sensible : lésions dès 30-60 min d'ischémie (Chiu et al., Arch Surg 1970).
    tau: 45,
    lysis: 12 * 60,
  },
  muscle: {
    id: 'muscle',
    label: 'Muscle squelettique',
    region: 'muscle',
    cell: 'Fibre musculaire',
    layout: 'columns',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    // ~300-500 capillaires/mm² au repos, ~1-2 par fibre ; 60 µm ici.
    capillarySpacing: 3,
    capillaryGap: 0.1,
    // Ischémie de membre (garrot, syndrome des loges) : toute la région, pas un foyer.
    targetRadius: 90,
    blood: { in: 95, out: 40 },
    extraction: 0.3, // muscle au repos ~25-35 %
    // Repos : ~0,2-0,3 mL O₂/min/100 g, environ 0,1× le foie.
    metabolism: 0.1,
    divides: false, // régénération par cellules satellites non modélisée
    // Tolérance à l'ischémie (garrot) ~2-3 h, lésions irréversibles vers 4-6 h.
    tau: 4 * 60,
    lysis: 72 * 60,
  },
  epidermis: {
    id: 'epidermis',
    label: 'Épiderme et derme papillaire',
    region: 'peau',
    cell: 'Kératinocyte',
    layout: 'epidermis',
    cols: 120,
    rows: 14,
    voxelUm: 20,
    // Épiderme de ~100 µm, avasculaire ; anses capillaires du derme papillaire.
    epidermisRows: 6,
    capillarySpacing: 4,
    capillaryGap: 0.1,
    targetRadius: 70, // lambeau ou compression cutanée : toute la bande
    blood: { in: 95, out: 60 },
    extraction: 0.1, // peau : débit bien supérieur aux besoins (thermorégulation)
    // Les couches superficielles reçoivent l'O₂ de l'air (Stücker et al., J Physiol 2002),
    // freiné par la couche cornée : échange faible.
    air: { o2: 150, exchange: 2 },
    metabolism: 0.5,
    divides: true,
    cycleMinutes: 72 * 60, // cellules basales, estimation calibrée
    tau: 120,
    lysis: 24 * 60,
  },
  bone: {
    id: 'bone',
    label: 'Os cortical (ostéons)',
    region: 'os',
    cell: 'Ostéocyte',
    layout: 'osteon',
    cols: 120,
    rows: 120,
    voxelUm: 20,
    // Canaux de Havers espacés de ~200 µm ; ostéocytes dans ~25 % des sites, le reste
    // est de la matrice minéralisée (estimation calibrée).
    capillarySpacing: 10,
    cellDensity: 0.25,
    targetRadius: 90, // ischémie osseuse (ostéonécrose) : toute la région

    blood: { in: 95, out: 60 },
    extraction: 0.3, // estimation calibrée
    metabolism: 0.3,
    divides: false,
    // Mort des ostéocytes après plusieurs heures d'ischémie : 6 h, estimation calibrée.
    tau: 6 * 60,
    lysis: 7 * 24 * 60,
  },
};

// Paramètres complets d'un tissu : la base (PARAMS) ajustée par son profil.
export function tissueParams(profile) {
  const P = structuredClone(PARAMS);
  const k = profile.metabolism ?? 1;
  if (profile.blood) {
    P.o2.bloodPortal = profile.blood.in;
    P.o2.bloodCentral = profile.blood.out;
  }
  P.o2.vmax *= k;
  P.glucose.vmax *= k;
  P.atp.maintenance *= k;
  P.atp.growth *= k;
  P.divides = profile.divides ?? true;
  if (profile.cycleMinutes) P.cycle.normalMinutes = profile.cycleMinutes;
  if (profile.tau) P.death.tau = profile.tau;
  if (profile.lysis) P.death.lysis = profile.lysis;
  P.air = profile.air ?? null;
  return P;
}

// Pathologies modélisées par le moteur à ce stade.
export const MODELED = {
  ischemie: true,
  tumeur: true,
  oxydatif: true,
  infection: false, // immunité et pathogènes : étape 6 de la feuille de route
};
