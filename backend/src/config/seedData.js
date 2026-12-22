// Catálogo Oficial 1010 Sushi Express (Rancagua, San Fernando, Pichilemu) extraído de Catalago.pdf

const STANDARD_PROTEINS = [
  { id: 'prot-pollo', name: 'Pollo', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-kanikama', name: 'Kanikama', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-champinon', name: 'Champiñón', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-palmito', name: 'Palmito', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-dinamita', name: 'Pasta Dinamita', price: 0, modalCategory: 'Proteínas' }
];

const SEA_PROTEINS = [
  { id: 'prot-camaron', name: 'Camarón', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-salmon', name: 'Salmón', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-atun', name: 'Atún', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-dinamita', name: 'Pasta Dinamita', price: 0, modalCategory: 'Proteínas' }
];

const FULL_PROTEINS = [
  ...STANDARD_PROTEINS,
  { id: 'prot-camaron', name: 'Camarón', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-salmon', name: 'Salmón', price: 0, modalCategory: 'Proteínas' },
  { id: 'prot-atun', name: 'Atún', price: 0, modalCategory: 'Proteínas' }
];

const FURAI_PROTEINS = [
  { id: 'furai-pollo', name: 'Pollo Furai', price: 0, modalCategory: 'Proteínas' },
  { id: 'furai-camaron', name: 'Camarón Furai', price: 0, modalCategory: 'Proteínas' },
  { id: 'furai-salmon', name: 'Salmón Flameado', price: 0, modalCategory: 'Proteínas' },
  { id: 'furai-champinon', name: 'Champiñón Furai', price: 0, modalCategory: 'Proteínas' },
  { id: 'furai-atun', name: 'Atún Flameado', price: 0, modalCategory: 'Proteínas' }
];

const WRAPPINGS_LIST = [
  { id: 'env-sesamo', name: 'Envoltura Sésamo', shortName: 'Sésamo', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-ciboulette', name: 'Envoltura Ciboulette', shortName: 'Ciboulette', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-merken', name: 'Envoltura Merkén', shortName: 'Merkén', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-nori', name: 'Envoltura Nori', shortName: 'Nori', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-palta', name: 'Envoltura Palta', shortName: 'Palta', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-queso', name: 'Envoltura Queso Crema', shortName: 'Queso Crema', price: 0, modalCategory: 'Envolturas' },
  { id: 'env-panko', name: 'Envoltura Panko Crujiente', shortName: 'Panko Crujiente', price: 0, modalCategory: 'Envolturas' }
];

// Listas limpias de envolturas por tipo de bloque para el armador roll-por-roll
const ALL_ROLL_WRAPPINGS = [
  { id: 'env-sesamo', name: 'Sésamo', price: 0 },
  { id: 'env-ciboulette', name: 'Ciboulette', price: 0 },
  { id: 'env-merken', name: 'Merkén', price: 0 },
  { id: 'env-nori', name: 'Nori', price: 0 },
  { id: 'env-palta', name: 'Palta', price: 0 },
  { id: 'env-queso', name: 'Queso Crema', price: 0 },
  { id: 'env-panko', name: 'Panko Crujiente', price: 0 }
];

const CLASSIC_WRAPPINGS = [
  { id: 'env-sesamo', name: 'Sésamo', price: 0 },
  { id: 'env-ciboulette', name: 'Ciboulette', price: 0 },
  { id: 'env-nori', name: 'Nori', price: 0 },
  { id: 'env-merken', name: 'Merkén', price: 0 }
];

const PREMIUM_WRAPPINGS = [
  { id: 'env-palta', name: 'Palta', price: 0 },
  { id: 'env-queso', name: 'Queso Crema', price: 0 },
  { id: 'env-panko', name: 'Panko Crujiente', price: 0 }
];

const PALTA_QUESO_WRAPPINGS = [
  { id: 'env-palta', name: 'Palta', price: 0 },
  { id: 'env-queso', name: 'Queso Crema', price: 0 }
];

const COLD_WRAPPINGS = [
  { id: 'env-palta', name: 'Palta', price: 0 },
  { id: 'env-queso', name: 'Queso Crema', price: 0 },
  { id: 'env-sesamo', name: 'Sésamo', price: 0 },
  { id: 'env-ciboulette', name: 'Ciboulette', price: 0 },
  { id: 'env-nori', name: 'Nori', price: 0 },
  { id: 'env-merken', name: 'Merkén', price: 0 }
];

const VEGAN_WRAPPINGS = [
  { id: 'env-palta', name: 'Palta', price: 0 },
  { id: 'env-sesamo', name: 'Sésamo', price: 0 },
  { id: 'env-ciboulette', name: 'Ciboulette', price: 0 },
  { id: 'env-merken', name: 'Merkén', price: 0 },
  { id: 'env-nori', name: 'Nori', price: 0 },
  { id: 'env-panko', name: 'Panko Crujiente', price: 0 }
];

const HOUSE_SAUCES_INCLUDED = [
  { id: 'inc-acevichada', name: 'Salsa Acevichada', price: 0 },
  { id: 'inc-anguila', name: 'Salsa Anguila (Unagi)', price: 0 },
  { id: 'inc-teriyaki', name: 'Salsa Teriyaki', price: 0 },
  { id: 'inc-fuji', name: 'Salsa Fuji (Mostaza y Miel)', price: 0 },
  { id: 'inc-spicy', name: 'Salsa Spicy Mayo', price: 0 },
  { id: 'inc-soya', name: 'Salsa de Soya', price: 0 }
];

const DEFAULT_ADDONS = [
  { id: 'add-soya', name: 'Salsa de Soya Extra', price: 200, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-acevichada', name: 'Salsa Acevichada', price: 500, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-anguila', name: 'Salsa Anguila (Unagi)', price: 500, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-teriyaki', name: 'Salsa Teriyaki', price: 500, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-fuji', name: 'Salsa Fuji (Mostaza y Miel)', price: 500, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-spicy', name: 'Salsa Spicy Mayo', price: 500, group: 'Salsas', modalCategory: 'Salsas' },
  { id: 'add-coca-zero', name: 'Coca-Cola Sin Azúcar 350ml', price: 1800, group: 'Bebidas', modalCategory: 'Bebidas' },
  { id: 'add-coca-orig', name: 'Coca-Cola Original 350ml', price: 1800, group: 'Bebidas', modalCategory: 'Bebidas' },
  { id: 'add-jengibre', name: 'Porción Jengibre', price: 500, group: 'Antojos', modalCategory: 'Antojos' },
  { id: 'add-wasabi', name: 'Porción Wasabi', price: 500, group: 'Antojos', modalCategory: 'Antojos' },
  { id: 'add-gyoza-3', name: 'Mini Gyozas (3 uds)', price: 2990, group: 'Antojos', modalCategory: 'Antojos' }
];

const INITIAL_MODAL_CATEGORIES = [
  { id: 'mcat-proteinas', name: 'Proteínas', kind: 'filling', sortOrder: 1 },
  { id: 'mcat-envolturas', name: 'Envolturas', kind: 'filling', sortOrder: 2 },
  { id: 'mcat-salsas', name: 'Salsas', kind: 'addon', sortOrder: 3 },
  { id: 'mcat-bebidas', name: 'Bebidas', kind: 'addon', sortOrder: 4 },
  { id: 'mcat-antojos', name: 'Antojos', kind: 'addon', sortOrder: 5 }
];

const INITIAL_CATALOG_OPTIONS = {
  proteins: [
    ...FULL_PROTEINS.map((p) => ({ ...p })),
    ...FURAI_PROTEINS.map((p) => ({ ...p }))
  ],
  wrappings: WRAPPINGS_LIST.map((w) => ({ ...w })),
  addons: DEFAULT_ADDONS.map((a) => ({ ...a })),
  modalCategories: INITIAL_MODAL_CATEGORIES.map((c) => ({ ...c }))
};

// Helpers para definir configuraciones de receta limpias (1 roll = 10 piezas)
function buildFixedWrappingSingleRoll(idPrefix, rollName, fixedWrapping, proteins) {
  return {
    mode: 'single_roll',
    totalPieces: 10,
    rollGroups: [
      {
        id: `grp-${idPrefix}`,
        label: `1x ${rollName} (10 piezas)`,
        shortLabel: rollName.toUpperCase(),
        rollsCount: 1,
        piecesPerRoll: 10,
        fixedWrapping,
        proteinChoices: proteins
      }
    ],
    extraGroups: []
  };
}

function buildFixedProteinSingleRoll(idPrefix, rollName, fixedProtein, wrappings = ALL_ROLL_WRAPPINGS) {
  return {
    mode: 'single_roll',
    totalPieces: 10,
    rollGroups: [
      {
        id: `grp-${idPrefix}`,
        label: `1x ${rollName} (10 piezas)`,
        shortLabel: rollName.toUpperCase(),
        rollsCount: 1,
        piecesPerRoll: 10,
        fixedProtein,
        wrappingChoices: wrappings
      }
    ],
    extraGroups: []
  };
}

const INITIAL_CATEGORIES = [
  { id: 'cat-handrolls', name: 'Handrolls', slug: 'handrolls', sortOrder: 1 },
  { id: 'cat-promos', name: 'Promociones', slug: 'hits-promociones', sortOrder: 2 },
  { id: 'cat-premium', name: 'Rolls Premium', slug: 'recomendaciones-chef', sortOrder: 3 },
  { id: 'cat-especiales', name: 'Rolls Especiales', slug: 'rolls-especiales', sortOrder: 4 },
  { id: 'cat-barcos', name: 'Barcos de Sushi', slug: 'barcos', sortOrder: 5 },
  { id: 'cat-tradicional', name: 'Menú Tradicional', slug: 'tempura-panko', sortOrder: 6 },
  { id: 'cat-otros', name: 'Sushi Burger, Sushipleto & Gohan', slug: 'para-picar', sortOrder: 7 },
  { id: 'cat-salsas', name: 'Salsas y Extras', slug: 'salsas', sortOrder: 8 }
];

const INITIAL_PRODUCTS = [
  // 1. HANDROLLS (Productos directos + agregados opcionales)
  {
    id: 'prod-hr-1',
    categorySlug: 'handrolls',
    name: 'Handroll Pollo Queso',
    description: 'Handroll crujiente apanado en panko relleno de pollo y abundante queso crema.',
    price: 2000,
    imageUrl: '/assets/products/p2.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: DEFAULT_ADDONS,
      recipeConfig: { mode: 'direct', totalPieces: 1, rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-hr-2',
    categorySlug: 'handrolls',
    name: 'Handroll Pollo Queso Cebollín',
    description: 'Handroll crujiente relleno de pollo, queso crema y cebollín fresco.',
    price: 2200,
    imageUrl: '/assets/products/p3.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: DEFAULT_ADDONS,
      recipeConfig: { mode: 'direct', totalPieces: 1, rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-hr-3',
    categorySlug: 'handrolls',
    name: 'Handroll Pollo, Palta y Queso',
    description: 'Handroll crujiente relleno de pollo, cremosa palta y queso crema.',
    price: 2500,
    imageUrl: '/assets/products/p4.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: DEFAULT_ADDONS,
      recipeConfig: { mode: 'direct', totalPieces: 1, rollGroups: [], extraGroups: [] }
    }
  },

  // 2. PROMOCIONES (Multi-Roll: 1 roll = 10 piezas)
  {
    id: 'prod-pr-1',
    categorySlug: 'hits-promociones',
    name: 'Promo del Mar (40 Piezas)',
    description: '40 piezas con envolturas de tu preferencia: 10 piezas fijas con Kanikama + 30 piezas con proteína a elección (Camarón, Salmón, Atún o Pasta Dinamita) + 1 Salsa de la Casa.',
    price: 12500,
    imageUrl: '/assets/products/p5.jpg',
    isFeaturedSlide: true,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      discountBadge: '40 PIEZAS DEL MAR',
      fillings: [
        ...SEA_PROTEINS,
        { id: 'prot-kanikama', name: 'Kanikama', price: 0, modalCategory: 'Proteínas' },
        ...WRAPPINGS_LIST,
        ...HOUSE_SAUCES_INCLUDED
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 40,
        rollGroups: [
          {
            id: 'grp-mar-kanikama',
            label: '1x Roll Fijo Kanikama (10 piezas)',
            shortLabel: 'KANIKAMA',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedProtein: 'Kanikama',
            wrappingChoices: ALL_ROLL_WRAPPINGS
          },
          {
            id: 'grp-mar-eleccion',
            label: '3x Roll Proteína del Mar (30 piezas)',
            shortLabel: 'DEL MAR',
            rollsCount: 3,
            piecesPerRoll: 10,
            wrappingChoices: ALL_ROLL_WRAPPINGS,
            proteinChoices: SEA_PROTEINS
          }
        ],
        extraGroups: [
          {
            id: 'inc-mar-salsa',
            label: '1x Salsa de la Casa Incluida',
            shortLabel: 'Salsa Casa',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: HOUSE_SAUCES_INCLUDED
          }
        ]
      }
    }
  },
  {
    id: 'prod-pr-2',
    categorySlug: 'hits-promociones',
    name: 'Promo 70 Piezas',
    description: '30 piezas fijas entre sésamo, ciboulette, nori o merkén + 40 piezas a elección envolturas palta, queso o panko. Proteína a elección: Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 17000,
    imageUrl: '/assets/products/p6.jpg',
    isFeaturedSlide: true,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      discountBadge: 'HITS 70 PIEZAS',
      fillings: [...STANDARD_PROTEINS, ...WRAPPINGS_LIST],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 70,
        rollGroups: [
          {
            id: 'grp-70-clasicos',
            label: '3x Roll Sésamo / Ciboulette / Nori / Merkén (30 piezas)',
            shortLabel: 'CLASICO',
            rollsCount: 3,
            piecesPerRoll: 10,
            wrappingChoices: CLASSIC_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-70-especiales',
            label: '4x Roll Palta / Queso / Panko (40 piezas)',
            shortLabel: 'PALTA/QUESO/PANKO',
            rollsCount: 4,
            piecesPerRoll: 10,
            wrappingChoices: PREMIUM_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-3',
    categorySlug: 'hits-promociones',
    name: 'Promo 30 Piezas',
    description: '10 piezas crujientes + 10 piezas envueltas en palta o queso crema + 10 piezas envueltas a elección entre sésamo, ciboulette, nori o merkén.',
    price: 7500,
    imageUrl: '/assets/products/p7.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      discountBadge: 'PROMO 30 PZ',
      fillings: [...STANDARD_PROTEINS, ...WRAPPINGS_LIST],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 30,
        rollGroups: [
          {
            id: 'grp-30-crujiente',
            label: '1x Roll Crujiente (10 piezas)',
            shortLabel: 'CRUJIENTE',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-30-palta-queso',
            label: '1x Roll Envuelto en Palta o Queso (10 piezas)',
            shortLabel: 'PALTA/QUESO',
            rollsCount: 1,
            piecesPerRoll: 10,
            wrappingChoices: PALTA_QUESO_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-30-clasico',
            label: '1x Roll Sésamo / Ciboulette / Nori / Merkén (10 piezas)',
            shortLabel: 'A ELECCION',
            rollsCount: 1,
            piecesPerRoll: 10,
            wrappingChoices: CLASSIC_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-4',
    categorySlug: 'hits-promociones',
    name: 'Promo 20 y 20 (40 Piezas)',
    description: '20 piezas frías a elección y 20 piezas crujientes. Proteínas a elección entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 10500,
    imageUrl: '/assets/products/p8.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [...STANDARD_PROTEINS, ...WRAPPINGS_LIST],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 40,
        rollGroups: [
          {
            id: 'grp-2020-frio',
            label: '2x Roll Frío a Elección (20 piezas)',
            shortLabel: 'FRIO',
            rollsCount: 2,
            piecesPerRoll: 10,
            wrappingChoices: COLD_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-2020-crujiente',
            label: '2x Roll Crujiente (20 piezas)',
            shortLabel: 'CRUJIENTE',
            rollsCount: 2,
            piecesPerRoll: 10,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-5',
    categorySlug: 'hits-promociones',
    name: 'Promo 100 Piezas',
    description: '40 piezas crujientes + 20 piezas envueltas en palta + 20 piezas envueltas en queso + 20 piezas envueltas en sésamo, ciboulette, nori o merkén.',
    price: 25500,
    imageUrl: '/assets/products/p9.jpg',
    isFeaturedSlide: true,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      discountBadge: 'MEGA 100 PIEZAS',
      fillings: [...STANDARD_PROTEINS, ...WRAPPINGS_LIST],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 100,
        rollGroups: [
          {
            id: 'grp-100-crujiente',
            label: '4x Roll Crujiente (40 piezas)',
            shortLabel: 'CRUJIENTE',
            rollsCount: 4,
            piecesPerRoll: 10,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-100-palta',
            label: '2x Roll Envuelto en Palta (20 piezas)',
            shortLabel: 'PALTA',
            rollsCount: 2,
            piecesPerRoll: 10,
            fixedWrapping: 'Palta',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-100-queso',
            label: '2x Roll Envuelto en Queso (20 piezas)',
            shortLabel: 'QUESO',
            rollsCount: 2,
            piecesPerRoll: 10,
            fixedWrapping: 'Queso Crema',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-100-eleccion',
            label: '2x Roll A Elección (20 piezas)',
            shortLabel: 'A ELECCION',
            rollsCount: 2,
            piecesPerRoll: 10,
            wrappingChoices: CLASSIC_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-6',
    categorySlug: 'hits-promociones',
    name: 'Promo Familiar (60 Piezas)',
    description: '60 piezas tal cual las envolturas de la imagen (10 Sésamo, 10 Ciboulette, 10 Nori, 10 Panko, 10 Palta y 10 Queso Crema). Tú eliges la proteína entre: Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 14500,
    imageUrl: '/assets/products/p10.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 60,
        rollGroups: [
          {
            id: 'grp-fam-panko',
            label: '1x Roll Panko Crujiente (10 piezas)',
            shortLabel: 'CRUJIENTE',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-fam-palta',
            label: '1x Roll Envuelto en Palta (10 piezas)',
            shortLabel: 'PALTA',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Palta',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-fam-queso',
            label: '1x Roll Envuelto en Queso Crema (10 piezas)',
            shortLabel: 'QUESO',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Queso Crema',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-fam-sesamo',
            label: '1x Roll Envuelto en Sésamo (10 piezas)',
            shortLabel: 'SESAMO',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Sésamo',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-fam-ciboulette',
            label: '1x Roll Envuelto en Ciboulette (10 piezas)',
            shortLabel: 'CIBOULETTE',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Ciboulette',
            proteinChoices: STANDARD_PROTEINS
          },
          {
            id: 'grp-fam-nori',
            label: '1x Roll Envuelto en Nori (10 piezas)',
            shortLabel: 'NORI',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Nori',
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-7',
    categorySlug: 'hits-promociones',
    name: 'Promo Amigos',
    description: '50 piezas mixtas: escoge las envolturas de tu preferencia entre sésamo, ciboulette, nori, merkén, palta, queso o panko y relleno a elección entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 13000,
    imageUrl: '/assets/products/p11.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [...STANDARD_PROTEINS, ...WRAPPINGS_LIST],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 50,
        rollGroups: [
          {
            id: 'grp-amigos-50',
            label: '5x Roll Mixto a Elección (50 piezas)',
            shortLabel: 'MIXTO',
            rollsCount: 5,
            piecesPerRoll: 10,
            wrappingChoices: ALL_ROLL_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-pr-8',
    categorySlug: 'hits-promociones',
    name: 'Promo Súper Crujientes (40 Piezas)',
    description: '40 piezas crujientes con proteína a elección de Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 10000,
    imageUrl: '/assets/products/p12.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 40,
        rollGroups: [
          {
            id: 'grp-super-crujiente',
            label: '4x Roll Crujiente (40 piezas)',
            shortLabel: 'CRUJIENTE',
            rollsCount: 4,
            piecesPerRoll: 10,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },

  // 3. ROLLS PREMIUM
  {
    id: 'prod-rp-1',
    categorySlug: 'recomendaciones-chef',
    name: 'Tiger Roll',
    description: 'Roll envuelto en panko crujiente relleno base palta, queso crema y ciboulette y a elección la proteína de tu preferencia: Pollo, Kanikama, Champiñón, Palmito, Camarón, Salmón, Atún o Pasta Dinamita.',
    price: 4990,
    imageUrl: '/assets/products/p13.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('tiger', 'Tiger Roll', 'Panko Crujiente', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-rp-2',
    categorySlug: 'recomendaciones-chef',
    name: 'Ebi Especial',
    description: 'Roll envuelto en queso crema y camarón, aderezado con salsa anguila. Rellenos disponibles: Pollo, Kanikama, Champiñón, Palmito, Camarón, Salmón, Atún o Pasta Dinamita.',
    price: 4990,
    imageUrl: '/assets/products/p14.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('ebi-esp', 'Ebi Especial', 'Queso Crema y Camarón', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-rp-3',
    categorySlug: 'recomendaciones-chef',
    name: '1010 Roll de la Casa',
    description: 'Roll tempura crujiente envuelto en queso crema con toques de ciboulette coronado con camarón furai con aderezo de spicy mayo y salsa unagi. Relleno a tu elección.',
    price: 5990,
    imageUrl: '/assets/products/p15.jpg',
    isFeaturedSlide: true,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      discountBadge: 'ESPECIAL 1010',
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('1010-roll', '1010 Roll de la Casa', 'Tempura y Queso Crema', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-rp-4',
    categorySlug: 'recomendaciones-chef',
    name: 'Salmón Especial',
    description: 'Roll envuelto en salmón, flameado con spicy mayo y aderezado con salsa unagi. Rellenos disponibles: Pollo, Kanikama, Champiñón, Palmito, Camarón, Salmón, Atún o Pasta Dinamita.',
    price: 4990,
    imageUrl: '/assets/products/p16.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('salmon-esp', 'Salmón Especial', 'Salmón Flameado', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-rp-5',
    categorySlug: 'recomendaciones-chef',
    name: 'Roll Premium Sin Arroz',
    description: 'Cero Arroz, relleno base palta, queso crema, ciboulette y kanikama con proteína o vegetal a elección (Camarón Furai, Pollo Furai, Salmón o Atún Fresco). Envuelto en panko, palta o queso crema.',
    price: 5490,
    imageUrl: '/assets/products/p17.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        { id: 'sa-camaron', name: 'Camarón Furai', price: 0 },
        { id: 'sa-pollo', name: 'Pollo Furai', price: 0 },
        { id: 'sa-salmon', name: 'Salmón Fresco', price: 0 },
        { id: 'sa-atun', name: 'Atún Fresco', price: 0 },
        { id: 'sa-extra-prot', name: 'Proteína Extra Adicional', price: 1500 },
        ...PREMIUM_WRAPPINGS
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 10,
        rollGroups: [
          {
            id: 'grp-sin-arroz',
            label: '1x Roll Premium Sin Arroz (10 piezas)',
            shortLabel: 'SIN ARROZ',
            rollsCount: 1,
            piecesPerRoll: 10,
            wrappingChoices: PREMIUM_WRAPPINGS,
            proteinChoices: [
              { id: 'sa-camaron', name: 'Camarón Furai', price: 0 },
              { id: 'sa-pollo', name: 'Pollo Furai', price: 0 },
              { id: 'sa-salmon', name: 'Salmón Fresco', price: 0 },
              { id: 'sa-atun', name: 'Atún Fresco', price: 0 }
            ]
          }
        ],
        extraGroups: [
          {
            id: 'upg-sa-extra',
            label: 'Upgrade de Proteína (opcional)',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: 1,
            choices: [{ id: 'sa-extra-prot', name: 'Proteína Extra Adicional', price: 1500 }]
          }
        ]
      }
    }
  },

  // 4. ROLLS ESPECIALES
  {
    id: 'prod-re-1',
    categorySlug: 'rolls-especiales',
    name: 'Mango Roll',
    description: 'Fresco roll envuelto en mango y aderezado con salsa anguila. Relleno base palta y queso crema más la proteína de tu elección.',
    price: 4000,
    imageUrl: '/assets/products/p18.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('mango', 'Mango Roll', 'Mango', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-re-2',
    categorySlug: 'rolls-especiales',
    name: 'Vegan Sushi Roll',
    description: 'Roll relleno de ciboulette, palta y a elección Champiñón o Palmito. Escoge la envoltura de tu preferencia: Palta, Sésamo, Ciboulette, Merkén, Nori o Panko Crujiente.',
    price: 2800,
    imageUrl: '/assets/products/p19.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        { id: 'veg-champinon', name: 'Relleno Champiñón', price: 0 },
        { id: 'veg-palmito', name: 'Relleno Palmito', price: 0 },
        ...WRAPPINGS_LIST
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 10,
        rollGroups: [
          {
            id: 'grp-vegan-roll',
            label: '1x Vegan Sushi Roll (10 piezas)',
            shortLabel: 'VEGAN ROLL',
            rollsCount: 1,
            piecesPerRoll: 10,
            wrappingChoices: VEGAN_WRAPPINGS,
            proteinChoices: [
              { id: 'veg-champinon', name: 'Champiñón', price: 0 },
              { id: 'veg-palmito', name: 'Palmito', price: 0 }
            ]
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-re-3',
    categorySlug: 'rolls-especiales',
    name: 'Aceviroll (Acevichado Roll)',
    description: 'Roll envuelto en palta aderezado con salsa acevichada y toques de ciboulette. Relleno base de palta y queso crema más la proteína de tu elección.',
    price: 4000,
    imageUrl: '/assets/products/p20.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('aceviroll', 'Aceviroll', 'Palta Acevichada', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-re-4',
    categorySlug: 'rolls-especiales',
    name: 'Crujiente Especial',
    description: 'Roll crujiente con doble envoltura de panko y queso con toques de ciboulette, aderezado con salsa unagi. Relleno base palta y queso más proteína a elección.',
    price: 4000,
    imageUrl: '/assets/products/p21.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('cruj-esp', 'Crujiente Especial', 'Doble Panko y Queso', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-re-5',
    categorySlug: 'rolls-especiales',
    name: 'Philadelphia Especial',
    description: 'Cremoso roll envuelto en queso flameado con spicy mayo y aderezado con salsa anguila. Relleno base palta y queso más proteína a elección.',
    price: 4000,
    imageUrl: '/assets/products/p22.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('phila-esp', 'Philadelphia Especial', 'Queso Flameado', FULL_PROTEINS)
    }
  },
  {
    id: 'prod-re-6',
    categorySlug: 'rolls-especiales',
    name: 'Avocado Philadelphia',
    description: 'Delicioso roll con doble cobertura envuelto en cremosa palta y queso philadelphia con toques de ciboulette, aderezado con salsa anguila.',
    price: 4000,
    imageUrl: '/assets/products/p23.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('avophi', 'Avocado Philadelphia', 'Palta y Queso', FULL_PROTEINS)
    }
  },

  // 5. BARCOS DE SUSHI
  {
    id: 'prod-ba-1',
    categorySlug: 'barcos',
    name: 'Barco de Sushi Rolls Tradicionales (40 Piezas)',
    description: '40 piezas tradicionales a tu elección (elige rellenos y envolturas a tu gusto) + Topping de Camarón o Pollo Furai + 2 salsas a elección.',
    price: 17990,
    imageUrl: '/assets/products/p24.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        { id: 'top-camaron', name: 'Topping Camarón Furai', price: 0 },
        { id: 'top-pollo', name: 'Topping Pollo Furai', price: 0 },
        ...STANDARD_PROTEINS,
        ...WRAPPINGS_LIST,
        ...HOUSE_SAUCES_INCLUDED
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 40,
        rollGroups: [
          {
            id: 'grp-ba-trad',
            label: '4x Roll Tradicional a Elección (40 piezas)',
            shortLabel: 'TRADICIONAL',
            rollsCount: 4,
            piecesPerRoll: 10,
            wrappingChoices: ALL_ROLL_WRAPPINGS,
            proteinChoices: STANDARD_PROTEINS
          }
        ],
        extraGroups: [
          {
            id: 'inc-ba-topping',
            label: 'Topping Furai Incluido',
            shortLabel: 'Topping',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: [
              { id: 'top-camaron', name: 'Topping Camarón Furai', price: 0 },
              { id: 'top-pollo', name: 'Topping Pollo Furai', price: 0 }
            ]
          },
          {
            id: 'inc-ba-salsa-1',
            label: 'Salsa Incluida 1',
            shortLabel: 'Salsa 1',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: HOUSE_SAUCES_INCLUDED
          },
          {
            id: 'inc-ba-salsa-2',
            label: 'Salsa Incluida 2',
            shortLabel: 'Salsa 2',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: HOUSE_SAUCES_INCLUDED
          }
        ]
      }
    }
  },
  {
    id: 'prod-ba-2',
    categorySlug: 'barcos',
    name: 'Barco de Sushi Rolls Especiales (40 Piezas)',
    description: '40 piezas de nuestro menú especial a tu elección entre: Crujiente Especial, Mango Roll, Aceviroll, Philadelphia Especial y Avocado Philadelphia.',
    price: 18990,
    imageUrl: '/assets/products/p25.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 40,
        rollGroups: [
          {
            id: 'grp-ba-especiales',
            label: '4x Roll Especial a Elección (40 piezas)',
            shortLabel: 'ROLL ESPECIAL',
            rollsCount: 4,
            piecesPerRoll: 10,
            wrappingLabel: 'Variedad Especial',
            wrappingChoices: [
              { id: 'esp-crujiente', name: 'Crujiente Especial', price: 0 },
              { id: 'esp-mango', name: 'Mango Roll', price: 0 },
              { id: 'esp-aceviroll', name: 'Aceviroll', price: 0 },
              { id: 'esp-phila', name: 'Philadelphia Especial', price: 0 },
              { id: 'esp-avophi', name: 'Avocado Philadelphia', price: 0 }
            ],
            proteinChoices: FULL_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },
  {
    id: 'prod-ba-3',
    categorySlug: 'barcos',
    name: 'Barco de Sushi Rolls Premium (30 Piezas)',
    description: '30 piezas Premium: 10 Tiger Roll + 10 1010 Roll de la Casa + 10 piezas envueltas en Camarón o Salmón. Decorado con deliciosa Pasta Dinamita.',
    price: 20990,
    imageUrl: '/assets/products/p26.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: FULL_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'multi_roll',
        totalPieces: 30,
        rollGroups: [
          {
            id: 'grp-ba-tiger',
            label: '1x Tiger Roll (10 piezas)',
            shortLabel: 'TIGER ROLL',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: 'Tiger Roll (Panko)',
            proteinChoices: FULL_PROTEINS
          },
          {
            id: 'grp-ba-1010',
            label: '1x 1010 Roll de la Casa (10 piezas)',
            shortLabel: '1010 ROLL',
            rollsCount: 1,
            piecesPerRoll: 10,
            fixedWrapping: '1010 Roll (Tempura/Queso)',
            proteinChoices: FULL_PROTEINS
          },
          {
            id: 'grp-ba-cam-sal',
            label: '1x Roll Envuelto en Camarón o Salmón (10 piezas)',
            shortLabel: 'CAMARON/SALMON',
            rollsCount: 1,
            piecesPerRoll: 10,
            wrappingChoices: [
              { id: 'env-camaron-prem', name: 'Envuelto en Camarón', price: 0 },
              { id: 'env-salmon-prem', name: 'Envuelto en Salmón', price: 0 }
            ],
            proteinChoices: FULL_PROTEINS
          }
        ],
        extraGroups: []
      }
    }
  },

  // 6. MENÚ TRADICIONAL
  {
    id: 'prod-rt-1',
    categorySlug: 'tempura-panko',
    name: 'Philadelphia Roll',
    description: 'Roll envuelto en queso crema con relleno base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2800,
    imageUrl: '/assets/products/p27.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('phila', 'Philadelphia Roll', 'Queso Crema', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-2',
    categorySlug: 'tempura-panko',
    name: 'Atún Roll',
    description: 'Roll relleno de atún, palta y queso crema, con envoltura a tu elección: sésamo, merkén, ciboulette, nori, palta, queso crema o panko crujiente.',
    price: 3200,
    imageUrl: '/assets/products/p28.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: WRAPPINGS_LIST,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedProteinSingleRoll('atun-roll', 'Atún Roll', 'Atún')
    }
  },
  {
    id: 'prod-rt-3',
    categorySlug: 'tempura-panko',
    name: 'Ebi Roll',
    description: 'Roll relleno de camarón, palta y queso crema, envuelto a tu elección: sésamo, merkén, ciboulette, nori, palta, queso crema o panko crujiente.',
    price: 3200,
    imageUrl: '/assets/products/p29.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: WRAPPINGS_LIST,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedProteinSingleRoll('ebi-roll', 'Ebi Roll', 'Camarón')
    }
  },
  {
    id: 'prod-rt-4',
    categorySlug: 'tempura-panko',
    name: 'Merkén Roll',
    description: 'Roll envuelto en merkén con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2200,
    imageUrl: '/assets/products/p30.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('merken-roll', 'Merkén Roll', 'Merkén', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-5',
    categorySlug: 'tempura-panko',
    name: 'Goma Roll',
    description: 'Roll envuelto en sésamo mixto con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2200,
    imageUrl: '/assets/products/p31.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('goma-roll', 'Goma Roll', 'Sésamo Mixto', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-6',
    categorySlug: 'tempura-panko',
    name: 'Salmón Roll',
    description: 'Roll relleno de salmón, palta y queso crema, envuelto a tu elección: sésamo, merkén, ciboulette, nori, palta, queso crema o panko crujiente.',
    price: 3200,
    imageUrl: '/assets/products/p32.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: WRAPPINGS_LIST,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedProteinSingleRoll('salmon-roll', 'Salmón Roll', 'Salmón')
    }
  },
  {
    id: 'prod-rt-7',
    categorySlug: 'tempura-panko',
    name: 'Nori Roll',
    description: 'Roll envuelto en alga nori con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2200,
    imageUrl: '/assets/products/p33.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('nori-roll', 'Nori Roll', 'Alga Nori', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-8',
    categorySlug: 'tempura-panko',
    name: 'Avocado Roll',
    description: 'Roll envuelto en cremosa palta con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2800,
    imageUrl: '/assets/products/p34.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('avocado-roll', 'Avocado Roll', 'Palta', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-9',
    categorySlug: 'tempura-panko',
    name: 'Crujiente California',
    description: 'Roll envuelto en panko crujiente con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2600,
    imageUrl: '/assets/products/p35.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('cruj-calif', 'Crujiente California', 'Panko Crujiente', STANDARD_PROTEINS)
    }
  },
  {
    id: 'prod-rt-10',
    categorySlug: 'tempura-panko',
    name: 'Ciboulette Roll',
    description: 'Roll envuelto en ciboulette con relleno a base de queso crema, palta y proteína a elegir entre Pollo, Kanikama, Champiñón, Palmito o Pasta Dinamita.',
    price: 2200,
    imageUrl: '/assets/products/p36.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: STANDARD_PROTEINS,
      addons: DEFAULT_ADDONS,
      recipeConfig: buildFixedWrappingSingleRoll('ciboulette-roll', 'Ciboulette Roll', 'Ciboulette', STANDARD_PROTEINS)
    }
  },

  // 7. SUSHI BURGER, SUSHIPLETO, GOHAN & OTROS
  {
    id: 'prod-ot-1',
    categorySlug: 'para-picar',
    name: 'Sushi Burger',
    description: 'Fina capa de arroz crujiente con relleno base palta, queso crema, ciboulette y proteína a elección: Pollo Furai, Camarón Furai, Salmón Flameado, Champiñón o Atún Flameado.',
    price: 5490,
    imageUrl: '/assets/products/p37.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        ...FURAI_PROTEINS,
        { id: 'sb-2-prot', name: 'Upgrade a 2 Proteínas (+ $1.500)', price: 1500 }
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 1,
        rollGroups: [
          {
            id: 'grp-sushi-burger',
            label: 'Proteína Principal Sushi Burger',
            shortLabel: 'SUSHI BURGER',
            rollsCount: 1,
            piecesPerRoll: 1,
            fixedWrapping: 'Arroz Crujiente',
            proteinChoices: FURAI_PROTEINS
          }
        ],
        extraGroups: [
          {
            id: 'upg-sb-2prot',
            label: 'Upgrade Opcional',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: 1,
            choices: [{ id: 'sb-2-prot', name: 'Upgrade a 2 Proteínas (+ $1.500)', price: 1500 }]
          }
        ]
      }
    }
  },
  {
    id: 'prod-ot-2',
    categorySlug: 'para-picar',
    name: 'Sushipleto',
    description: 'Base de queso crema y palta con Salsa Acevichada y Salsa de Anguila. Proteína a elección: Pollo Furai, Camarón Furai o Champiñón Furai.',
    price: 3490,
    imageUrl: '/assets/products/p38.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        { id: 'sp-pollo', name: 'Pollo Furai', price: 0 },
        { id: 'sp-camaron', name: 'Camarón Furai', price: 0 },
        { id: 'sp-champinon', name: 'Champiñón Furai', price: 0 },
        { id: 'sp-extra', name: 'Proteína Adicional (+ $1.000)', price: 1000 }
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 1,
        rollGroups: [
          {
            id: 'grp-sushipleto',
            label: 'Proteína Principal Sushipleto',
            shortLabel: 'SUSHIPLETO',
            rollsCount: 1,
            piecesPerRoll: 1,
            fixedWrapping: 'Panko Crujiente',
            proteinChoices: [
              { id: 'sp-pollo', name: 'Pollo Furai', price: 0 },
              { id: 'sp-camaron', name: 'Camarón Furai', price: 0 },
              { id: 'sp-champinon', name: 'Champiñón Furai', price: 0 }
            ]
          }
        ],
        extraGroups: [
          {
            id: 'upg-sp-extra',
            label: 'Upgrade Opcional',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: 1,
            choices: [{ id: 'sp-extra', name: 'Proteína Adicional (+ $1.000)', price: 1000 }]
          }
        ]
      }
    }
  },
  {
    id: 'prod-ot-3',
    categorySlug: 'para-picar',
    name: 'Gohan',
    description: 'Base de arroz de sushi con ingredientes básicos: Palta, Queso Crema y Cebollín. Escoge tu proteína entre Pollo Furai, Camarón Furai, Salmón Flameado, Champiñón Furai o Atún Flameado.',
    price: 4990,
    imageUrl: '/assets/products/p39.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: [
        ...FURAI_PROTEINS,
        { id: 'goh-2-prot', name: 'Upgrade a 2 Proteínas (+ $1.510)', price: 1510 }
      ],
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 1,
        rollGroups: [
          {
            id: 'grp-gohan',
            label: 'Proteína Principal Gohan',
            shortLabel: 'GOHAN',
            rollsCount: 1,
            piecesPerRoll: 1,
            fixedWrapping: 'Bowl de Arroz',
            proteinChoices: FURAI_PROTEINS
          }
        ],
        extraGroups: [
          {
            id: 'upg-gohan-2prot',
            label: 'Upgrade Opcional',
            shortLabel: 'Upgrade',
            required: false,
            minSelections: 0,
            maxSelections: 1,
            choices: [{ id: 'goh-2-prot', name: 'Upgrade a 2 Proteínas (+ $1.510)', price: 1510 }]
          }
        ]
      }
    }
  },
  {
    id: 'prod-ot-4',
    categorySlug: 'para-picar',
    name: 'Porción Pollo Furai',
    description: 'Porción de pollo furai crujiente aderezado con salsa a elección y toques de ciboulette.',
    price: 3990,
    imageUrl: '/assets/products/p86.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: HOUSE_SAUCES_INCLUDED,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 1,
        rollGroups: [],
        extraGroups: [
          {
            id: 'inc-pollo-furai-salsa',
            label: 'Salsa Incluida en tu Porción',
            shortLabel: 'Salsa Incluida',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: HOUSE_SAUCES_INCLUDED
          }
        ]
      }
    }
  },
  {
    id: 'prod-ot-5',
    categorySlug: 'para-picar',
    name: 'Porción Camarón Furai',
    description: 'Porción de camarones furai crujientes aderezados con salsa a elección y toques de ciboulette.',
    price: 4990,
    imageUrl: '/assets/products/p87.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: true,
    optionsJson: {
      fillings: HOUSE_SAUCES_INCLUDED,
      addons: DEFAULT_ADDONS,
      recipeConfig: {
        mode: 'combo_upgrade',
        totalPieces: 1,
        rollGroups: [],
        extraGroups: [
          {
            id: 'inc-camaron-furai-salsa',
            label: 'Salsa Incluida en tu Porción',
            shortLabel: 'Salsa Incluida',
            required: true,
            minSelections: 1,
            maxSelections: 1,
            choices: HOUSE_SAUCES_INCLUDED
          }
        ]
      }
    }
  },

  // 8. SALSAS Y EXTRAS (Productos directos)
  {
    id: 'prod-sa-1',
    categorySlug: 'salsas',
    name: 'Salsa de Soya',
    description: 'Es la salsa base para darle sabor a tu sushi, te damos una gratis por cada roll.',
    price: 200,
    imageUrl: '/assets/products/p40.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-2',
    categorySlug: 'salsas',
    name: 'Salsa Teriyaki',
    description: 'Salsa a base de azúcar, mirin, cocción de vegetales asados en soya y especias de la casa.',
    price: 500,
    imageUrl: '/assets/products/p41.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-3',
    categorySlug: 'salsas',
    name: 'Salsa Anguila (Unagi)',
    description: 'Salsa espesa a base de soya, vino y azúcar.',
    price: 500,
    imageUrl: '/assets/products/p42.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-4',
    categorySlug: 'salsas',
    name: 'Salsa Fuji',
    description: 'Salsa especial a base de mostaza y miel.',
    price: 500,
    imageUrl: '/assets/products/p43.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-5',
    categorySlug: 'salsas',
    name: 'Salsa Spicy Mayo',
    description: 'Una mezcla cremosa con ligero picor a base de sriracha y toques secretos de la casa.',
    price: 500,
    imageUrl: '/assets/products/p44.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-6',
    categorySlug: 'salsas',
    name: 'Salsa Acevichada',
    description: 'Salsa a base de mayonesa, condimentos e ingredientes secretos de la casa.',
    price: 500,
    imageUrl: '/assets/products/p45.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-7',
    categorySlug: 'salsas',
    name: 'Jengibre',
    description: 'Acompaña tu roll con el sabor fresco y picante del Jengibre.',
    price: 500,
    imageUrl: '/assets/products/p46.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  },
  {
    id: 'prod-sa-8',
    categorySlug: 'salsas',
    name: 'Wasabi',
    description: 'Disfruta de un rico wasabi para combinar con tus rolls.',
    price: 500,
    imageUrl: '/assets/products/p47.jpg',
    isFeaturedSlide: false,
    isAvailable: true,
    allowIngredientSwap: false,
    optionsJson: {
      fillings: [],
      addons: [],
      recipeConfig: { mode: 'direct', rollGroups: [], extraGroups: [] }
    }
  }
];

const INITIAL_BRANCHES = [
  {
    id: 'branch-pudahuel',
    name: 'RollsAndRolls - Pudahuel',
    address: 'La Travesía 6950, 9020000 Pudahuel, Región Metropolitana',
    commune: 'Pudahuel',
    phone: '+56971751401',
    whatsapp: '56971751401',
    scheduleText: 'Lun a Dom 13:00 - 22:00',
    weeklyAvailability: 'Lunes a Domingo',
    mapsUrl: 'https://www.google.com/maps/search/?api=1&query=La+Travesia+6950+9020000+Pudahuel+Region+Metropolitana+Chile',
    lat: -33.4436,
    lng: -70.7519,
    deliveryBaseFee: 1500,
    deliveryBaseRadiusKm: 3.0,
    deliveryExtraPerKm: 400,
    deliveryMaxRadiusKm: 12.0,
    isOpen: true
  }
];

const INITIAL_COUPONS = [
  {
    id: 'coup-1',
    code: 'BIENVENIDOSUSHI',
    description: '15% de descuento en tu compra en 1010 Sushi Express',
    discountType: 'PERCENT',
    discountValue: 15,
    isActive: true,
    expiresAt: new Date('2027-12-31T23:59:59Z')
  },
  {
    id: 'coup-2',
    code: '1010SUSHI',
    description: '$2.000 de descuento directo en tu pedido',
    discountType: 'FIXED',
    discountValue: 2000,
    isActive: true,
    expiresAt: new Date('2027-12-31T23:59:59Z')
  }
];

const INITIAL_FAQS = [
  {
    id: 'faq-1',
    category: 'Servicio delivery',
    question: '¿Hay un mínimo para pedir?',
    answer: 'No hay pedido mínimo en nuestro local de Pudahuel, Santiago.',
    isActive: true,
    sortOrder: 1
  },
  {
    id: 'faq-2',
    category: 'Servicio delivery',
    question: '¿Se le da propina al motorista?',
    answer: 'La propina es completamente voluntaria, ya que el cargo por despacho cubre parte de la operación del reparto.',
    isActive: true,
    sortOrder: 2
  },
  {
    id: 'faq-3',
    category: 'Servicio delivery',
    question: '¿Tienen costo de envío?',
    answer: 'Sí, la tarifa base de envío parte en $1.500 dentro del radio base de tu sucursal, con recargo progresivo por kilómetro adicional según la distancia calculada antes de pagar. El retiro en local es siempre gratis ($0).',
    isActive: true,
    sortOrder: 3
  },
  {
    id: 'faq-4',
    category: 'Servicio delivery',
    question: '¿Cuánto demora el despacho a domicilio?',
    answer: 'El despacho a domicilio puede demorar entre 50 y 120 minutos dependiendo de la demanda y las condiciones de tránsito.',
    isActive: true,
    sortOrder: 4
  },
  {
    id: 'faq-5',
    category: 'Servicio delivery',
    question: '¿Cuánto demora el retiro en local?',
    answer: 'El retiro en local puede demorar entre 30 y 60 minutos dependiendo de la demanda de cocina.',
    isActive: true,
    sortOrder: 5
  },
  {
    id: 'faq-6',
    category: 'Servicio delivery',
    question: '¿Cuál es el rango de despacho?',
    answer: 'Al ingresar tu dirección en el sitio calculamos automáticamente la cobertura desde nuestro local (Av La Travesia 6950, Pudahuel, Santiago). También puedes consultar el detalle en nuestra sección de Locales.',
    isActive: true,
    sortOrder: 6
  },
  {
    id: 'faq-7',
    category: 'Servicio en Local',
    question: '¿Reciben tarjeta Junaeb?',
    answer: 'Sí, aceptamos tarjeta Junaeb (Sodexo/Pluxee, Edenred y Amipass) directamente en el mesón de nuestro local, además de efectivo, tarjetas de débito/crédito y transferencia.',
    isActive: true,
    sortOrder: 7
  },
  {
    id: 'faq-8',
    category: 'Productos',
    question: '¿Cambian ingredientes de los platos?',
    answer: 'Sí, puedes personalizar proteínas, envolturas y agregados roll por roll al momento de armar tu pedido en la carta. Algunos cambios o ingredientes extra tienen recargos indicados transparentemente antes de confirmar tu compra.',
    isActive: true,
    sortOrder: 8
  },
  {
    id: 'faq-9',
    category: 'Servicio delivery',
    question: '¿Dónde puedo hacer mis sugerencias o reclamos?',
    answer: 'Puedes escribirnos directamente desde la página Contáctanos o comunicarte por WhatsApp con tu sucursal indicando tu número de orden.',
    isActive: true,
    sortOrder: 9
  }
];

const INITIAL_POLICIES = [
  {
    id: 'pol-reembolso',
    slug: 'politica-de-reembolso',
    title: 'Política de Reembolso',
    summary: 'Ley N° 19.496 (Protección de los Derechos de los Consumidores)',
    isActive: true,
    sortOrder: 1,
    updatedAt: '2026-01-01T12:00:00.000Z',
    content: `1. Marco Legal Aplicable (Chile)
La presente Política de Reembolso de RollsAndRolls se rige íntegramente por la Ley N° 19.496 sobre Protección de los Derechos de los Consumidores y sus modificaciones vigentes en la República de Chile.

2. Alimentos Perecibles y Excepción al Derecho a Retracto
Conforme al artículo 3° bis letra b) de la Ley N° 19.496, tratándose de productos alimenticios frescos preparados al momento y susceptibles de deterioro o caducidad rápida (sushi, rolls, gohan y preparaciones Nikkei), no procede el derecho a retracto unilateral una vez que el pedido ha sido confirmado e ingresado a preparación en cocina.

3. Anulación Previa a Preparación
Si solicitas la cancelación antes de que el pedido pase al estado "En Cocina", podrás anular la orden sin costo comunicándote de inmediato con la sucursal seleccionada, gestionándose la devolución del 100% del monto pagado.

4. Garantía de Calidad, Reposición y Reembolso
En cumplimiento de los artículos 19 y 20 de la Ley N° 19.496, tendrás derecho a solicitar la reposición del pedido, un cupón compensatorio o el reembolso total o parcial cuando ocurra cualquiera de las siguientes situaciones imputables a RollsAndRolls:
- Producto entregado incompleto, erróneo o distinto a lo solicitado en el comprobante.
- Daño evidente de empaque o alteración de temperatura/inocuidad atribuible al despacho.
- Cobro duplicado o error técnico verificado en la pasarela de pago.

5. Procedimiento y Plazos de Devolución
Para agilizar la revisión de alimentos perecibles, te solicitamos reportar cualquier incidencia preferentemente dentro de las 2 horas posteriores a la entrega a través del formulario Contáctanos o WhatsApp de tu sucursal, indicando número de pedido y respaldo fotográfico.
Aprobado el reembolso, la reversa se procesará mediante el mismo medio de pago original (Mercado Pago o Transbank Webpay Plus), reflejándose habitualmente entre 3 y 10 días hábiles bancarios según el banco emisor.`
  },
  {
    id: 'pol-envio',
    slug: 'politica-de-envio',
    title: 'Política de Envío',
    summary: 'Ley N° 19.496 (Información veraz, cobertura y despacho a domicilio)',
    isActive: true,
    sortOrder: 2,
    updatedAt: '2026-01-01T12:00:00.000Z',
    content: `1. Modalidades de Entrega
RollsAndRolls ofrece dos modalidades transparentes conforme a los artículos 3° letra b) y 12 de la Ley N° 19.496:
- Delivery a Domicilio: despacho desde nuestro local en Pudahuel, Santiago (y futuras sucursales) hacia direcciones ubicadas dentro del radio máximo de cobertura configurado para cada local.
- Retiro en Local: sin costo adicional ($0 CLP), retirando directamente en el mesón de la sucursal elegida.

2. Cálculo Transparente de Tarifa de Envío
El valor exacto del despacho se calcula e informa antes de confirmar el pago en checkout, considerando:
- Tarifa base dentro del radio inicial de la sucursal.
- Recargo proporcional por kilómetro adicional fuera del radio base hasta el radio máximo de reparto.
- Eventual tarifa temporal por contingencia climática o alta demanda, informada expresamente en el resumen previo al pago.

3. Plazos Estimados de Preparación y Despacho
Los tiempos referenciales de atención son de 50 a 120 minutos para delivery y de 30 a 60 minutos para retiro en local, pudiendo variar según demanda horaria, congestión vehicular o condiciones climáticas. Ante cualquier demora extraordinaria, informaremos oportunamente a través de los canales de contacto registrados.

4. Obligaciones de Dirección y Recepción
El cliente es responsable de ingresar correctamente la calle, numeración, departamento/oficina y un teléfono operativo. El repartidor esperará un tiempo razonable (hasta 10 minutos tras el aviso telefónico o por WhatsApp) en el punto de entrega indicado. Si no es posible concretar la entrega por dirección errónea o ausencia injustificada del receptor, el pedido podrá ser retornado al local para su retiro durante la jornada vigente.`
  },
  {
    id: 'pol-privacidad',
    slug: 'politica-de-privacidad',
    title: 'Política de Privacidad',
    summary: 'Ley N° 21.719 y Ley N° 19.628 (Protección de Datos Personales y Derechos ARSOP)',
    isActive: true,
    sortOrder: 3,
    updatedAt: '2026-11-30T12:00:00.000Z',
    content: `1. Responsable del Tratamiento y Marco Normativo
RollsAndRolls Chile es responsable del tratamiento de los datos personales recopilados en este sitio web y en nuestro local de Pudahuel, Santiago. Tratamos tus datos con estricto apego a la Ley N° 21.719 que regula la protección y el tratamiento de los datos personales (y modifica la Ley N° 19.628 sobre Protección de la Vida Privada) en Chile.

2. Categorías de Datos, Finalidades y Base Legal
a) Ejecución de contrato de compra y obligaciones legales/tributarias:
- Identificación y contacto: nombre, apellido, correo electrónico y teléfono/WhatsApp para gestionar tu compra, enviarte comprobantes y avisos operativos en cocina/reparto.
- Datos de entrega: calle, numeración, departamento/oficina, referencias y coordenadas GPS voluntarias para cotizar envío y concretar el reparto.
- Datos tributarios y antifraude: RUT opcional en checkout para validación bancaria de pasarelas y datos de razón social/giro/dirección cuando solicitas Factura Electrónica ante el SII.
- Historial transaccional: órdenes, ítems, cupones canjeados y tickets de soporte para garantías legales y postventa.

b) Consentimiento libre, expreso, granular y revocable:
- Beneficios de cumpleaños y fidelización: tu fecha de nacimiento (opcional en Mi Perfil) y el envío de cupones o beneficios para clientes frecuentes aprobados por la administración se utilizan EXCLUSIVAMENTE si otorgas autorización expresa activando la casilla de beneficios. Este consentimiento está desactivado por defecto y nunca condiciona una compra.

3. Encargados de Tratamiento y Seguridad de Pagos
Tus datos solo son tratados por proveedores necesarios para operar el servicio bajo estándares de seguridad: Mercado Pago y Transbank Webpay Plus (pagos cifrados; RollsAndRolls nunca almacena números de tarjeta ni códigos CVV), Google Maps / Google OAuth, proveedor de correo transaccional e infraestructura en la nube. No vendemos ni cedemos bases de datos a terceros para fines ajenos a RollsAndRolls.

4. Plazos de Conservación
Conservamos tus datos de perfil y direcciones mientras mantengas tu cuenta activa o hasta que ejerzas tu derecho de supresión. Si solicitas eliminar tu cuenta, anonimizamos tus datos identificatorios; los antecedentes financieros y tributarios mínimos requeridos por el Código Tributario y el SII se conservan bloqueados exclusivamente por el plazo legal exigido.

5. Tus Derechos ARSOP (Acceso, Rectificación, Supresión, Oposición y Portabilidad)
En todo momento y de forma gratuita puedes ejercer directamente desde "Mi Perfil -> Privacidad, Transparencia y tus Derechos (Ley N° 21.719)":
- Acceso y Portabilidad: descargar en formato JSON legible todos tus datos personales, consentimientos, direcciones, cupones e historial de pedidos.
- Rectificación: actualizar o corregir tus datos personales y direcciones en tu perfil.
- Oposición y Revocación: activar o revocar en un clic tu autorización para beneficios promocionales y de cumpleaños (o desde el enlace de baja incluido en cada correo de fidelización).
- Supresión (Derecho al olvido): solicitar la eliminación y anonimización irreversible de tu cuenta directamente desde Mi Perfil o vía Contáctanos.

6. Cookies y Almacenamiento Local
Utilizamos cookies esenciales (sesión segura HttpOnly, carrito, sucursal seleccionada y tema visual) indispensables para operar la tienda. Las preferencias opcionales permanecen inactivas sin tu autorización y puedes ajustarlas en "Configurar cookies".`
  },
  {
    id: 'pol-terminos',
    slug: 'terminos-del-servicio',
    title: 'Términos del Servicio',
    summary: 'Ley N° 19.496 y Reglamento de Comercio Electrónico (Decreto N° 6)',
    isActive: true,
    sortOrder: 4,
    updatedAt: '2026-01-01T12:00:00.000Z',
    content: `1. Identificación del Proveedor y Aceptación
El presente sitio web es operado por RollsAndRolls Chile (Av La Travesia 6950, Pudahuel, Santiago). Al navegar y efectuar compras aceptas estos Términos del Servicio, redactados conforme a la Ley N° 19.496 sobre Protección de los Derechos de los Consumidores y el Reglamento de Comercio Electrónico (Decreto N° 6 del Ministerio de Economía).

2. Formación del Consentimiento Electrónico
De acuerdo con el artículo 12 A de la Ley N° 19.496, el contrato de compra electrónica se entenderá perfeccionado una vez que la pasarela de pago acredite la transacción y se emita la confirmación electrónica con el número de orden, detalle de productos, modalidad de entrega y precio total pagado.

3. Precios, Stock y Promociones
- Todos los precios se exhiben en pesos chilenos ($ CLP) e incluyen IVA.
- La disponibilidad de productos puede variar por sucursal en tiempo real. Si excepcionalmente algún producto se agotara tras la confirmación, te contactaremos para ofrecer un reemplazo equivalente o el reembolso inmediato.
- Los cupones de descuento están sujetos a vigencia, condiciones de uso por cuenta y no son acumulables salvo indicación expresa.

4. Alérgenos e Inocuidad Alimentaria
Nuestras preparaciones se elaboran en cocinas que manipulan pescados, mariscos (camarón, kanikama), soya, sésamo, gluten, huevo y lácteos (queso crema). Si presentas alergias o intolerancias alimentarias, debes indicarlo expresamente en las notas del pedido antes de pagar.

5. Atención de Reclamos y Jurisdicción
Para consultas o reclamos ponemos a disposición nuestra sección Contáctanos y atención directa por sucursal, sin perjuicio de los derechos que asisten al consumidor ante el SERNAC y los Juzgados de Policía Local competentes conforme a la ley chilena.`
  }
];

const INITIAL_TENANT = {
  id: 'tenant-1010-sushi',
  slug: '1010-sushi',
  name: '1010 Sushi Express',
  legalName: '1010 Sushi Express SpA',
  status: 'ACTIVE',
  planCode: 'PRO',
  timezone: 'America/Santiago',
  currency: 'CLP'
};

const INITIAL_TENANT_DOMAINS = [
  {
    id: 'domain-1010-sushi-primary',
    domain: '1010sushiexpress.cl',
    isPrimary: true,
    sslStatus: 'ACTIVE',
    verifiedAt: new Date('2026-12-06T00:00:00.000Z')
  },
  {
    id: 'domain-1010-sushi-www',
    domain: 'www.1010sushiexpress.cl',
    isPrimary: false,
    sslStatus: 'ACTIVE',
    verifiedAt: new Date('2026-12-06T00:00:00.000Z')
  },
  {
    id: 'domain-1010-sushi-local',
    domain: '1010-sushi.local',
    isPrimary: false,
    sslStatus: 'ACTIVE',
    verifiedAt: new Date('2026-12-06T00:00:00.000Z')
  },
  {
    id: 'domain-1010-sushi-localhost',
    domain: 'localhost',
    isPrimary: false,
    sslStatus: 'ACTIVE',
    verifiedAt: new Date('2026-12-06T00:00:00.000Z')
  }
];

const INITIAL_STORE_SETTINGS = {
  isManuallyPaused: false,
  openTime: '00:00',
  closeTime: '23:59',
  deliveryFixedPrice: 1500,
  weatherSurchargeActive: false,
  weatherSurchargeAmount: 500,
  junaebAcceptedText:
    'Sí, aceptamos tarjeta Junaeb (Sodexo/Pluxee, Edenred y Amipass) directamente en el mesón de nuestro local de Pudahuel, Santiago, además de efectivo, tarjetas y Mercado Pago.',
  weeklyScheduleJson: {
    catalogOptions: INITIAL_CATALOG_OPTIONS,
    faqs: INITIAL_FAQS,
    policies: INITIAL_POLICIES
  }
};

const INITIAL_TENANT_SETTINGS = {
  logoUrl: '/assets/logo.png',
  faviconUrl: '/favicon.ico',
  colorsJson: {
    primary: '#DF171E',
    secondary: '#141414',
    accent: '#F59E0B'
  },
  fontFamily: 'Inter',
  ...INITIAL_STORE_SETTINGS,
  enabledModulesJson: {
    delivery: true,
    pickup: true,
    mercadopago: true,
    transbank: true,
    dteSii: true,
    loyalty: true,
    customBuilder: true,
    manualPos: true,
    kds: true
  }
};

module.exports = {
  DEFAULT_FILLINGS: FULL_PROTEINS,
  DEFAULT_WRAPPINGS: WRAPPINGS_LIST,
  DEFAULT_ADDONS,
  INITIAL_MODAL_CATEGORIES,
  INITIAL_CATALOG_OPTIONS,
  INITIAL_FAQS,
  INITIAL_POLICIES,
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_BRANCHES,
  INITIAL_COUPONS,
  INITIAL_TENANT,
  INITIAL_TENANT_DOMAINS,
  INITIAL_TENANT_SETTINGS,
  INITIAL_STORE_SETTINGS
};
