import type {
  AngelArchetype,
  ContainmentType,
  DemonArchetype,
  Entity,
  EntityKind,
  Temperament,
  WorldState,
} from "../types.ts";

const DEMON_PREFIXES = [
  "Mal", "Khar", "Vex", "Orr", "Zul", "Brim",
  "Ska", "Drak", "Nox", "Cind", "Thar", "Vor",
];
const DEMON_SUFFIXES = [
  "goth", "ashar", "morn", "kesh", "vul", "raxx",
  "durn", "velk", "syr", "thok", "bane", "grimm",
];
const DEMON_EPITHETS = [
  "of the Clinker Pit",
  "the Cinder-Swallower",
  "Who Melts the Bell-Iron",
  "the Crucible-Born",
  "of Seven Smokes",
  "the Slag-Crowned",
];

const ANGEL_PREFIXES = [
  "Ser", "Aure", "Oph", "Vael", "Cael", "Iri",
  "Lumi", "Chora", "Thal", "Zeph", "Sola", "Elo",
];
const ANGEL_SUFFIXES = [
  "iel", "aphon", "orim", "ael", "eon", "uris",
  "eth", "alon", "ion", "arel", "im", "os",
];
const ANGEL_EPITHETS = [
  "of the Sixfold Wheel",
  "the Unblinking",
  "Who Weighs in Salt",
  "of the Brass Choir",
  "the Prism-Crowned",
  "of the White Meridian",
];

const DEMON_ARCHETYPES: DemonArchetype[] = ["Ash-Lord", "Maw-Engine", "Whisper-Fiend"];
const ANGEL_ARCHETYPES: AngelArchetype[] = ["Six-Winged Watcher", "Bell-Seraph", "Glass-Throne"];
const DEMON_TEMPERAMENTS: Temperament[] = ["Smoldering", "Voracious", "Insidious"];
const ANGEL_TEMPERAMENTS: Temperament[] = ["Unblinking", "Resonant", "Implacable"];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateEntity(
  kind: EntityKind,
  seed: number,
  id: string,
  eraDay: number,
  vaultId: string | null = null,
  forcedArchetype?: DemonArchetype | AngelArchetype
): Entity {
  const rng = mulberry32(seed);
  if (kind === "demon") {
    const pre = DEMON_PREFIXES[Math.floor(rng() * DEMON_PREFIXES.length)];
    const suf = DEMON_SUFFIXES[Math.floor(rng() * DEMON_SUFFIXES.length)];
    const ep = DEMON_EPITHETS[Math.floor(rng() * DEMON_EPITHETS.length)];
    const archetype =
      (forcedArchetype as DemonArchetype | undefined) ??
      DEMON_ARCHETYPES[Math.floor(rng() * DEMON_ARCHETYPES.length)];
    const temperament = DEMON_TEMPERAMENTS[Math.floor(rng() * DEMON_TEMPERAMENTS.length)];
    const preferredContainment: ContainmentType =
      archetype === "Ash-Lord"
        ? "Obsidian Anchors"
        : archetype === "Maw-Engine"
          ? "Salt-Iron Rings"
          : "Choral Ward-Spires";
    return {
      id,
      name: pre + suf,
      epithet: ep,
      kind,
      archetype,
      sigilSeed: seed,
      powerOutput: Math.round(38 + rng() * 34),
      temperament,
      preferredContainment,
      status: "bound",
      vaultId,
      overclockCount: 0,
      breachCount: 0,
      capturedAtDay: eraDay,
    };
  }
  const pre = ANGEL_PREFIXES[Math.floor(rng() * ANGEL_PREFIXES.length)];
  const suf = ANGEL_SUFFIXES[Math.floor(rng() * ANGEL_SUFFIXES.length)];
  const ep = ANGEL_EPITHETS[Math.floor(rng() * ANGEL_EPITHETS.length)];
  const archetype =
    (forcedArchetype as AngelArchetype | undefined) ??
    ANGEL_ARCHETYPES[Math.floor(rng() * ANGEL_ARCHETYPES.length)];
  const temperament = ANGEL_TEMPERAMENTS[Math.floor(rng() * ANGEL_TEMPERAMENTS.length)];
  const preferredContainment: ContainmentType =
    archetype === "Six-Winged Watcher"
      ? "Choral Ward-Spires"
      : archetype === "Bell-Seraph"
        ? "Salt-Iron Rings"
        : "Obsidian Anchors";
  return {
    id,
    name: pre + suf,
    epithet: ep,
    kind,
    archetype,
    sigilSeed: seed,
    powerOutput: Math.round(40 + rng() * 32),
    temperament,
    preferredContainment,
    status: "bound",
    vaultId,
    overclockCount: 0,
    breachCount: 0,
    capturedAtDay: eraDay,
  };
}

export function generateSigilSVG(seed: number, kind: EntityKind, size = 44): string {
  const rng = mulberry32(seed + 7919);
  const stroke = kind === "demon" ? "#ff5238" : "#f6cc68";
  const accent = kind === "demon" ? "#ffb074" : "#fff4cc";
  const bg = kind === "demon" ? "rgba(80,14,10,0.55)" : "rgba(62,48,14,0.55)";
  const cx = 50;
  const cy = 50;
  const points = kind === "demon" ? 5 + Math.floor(rng() * 3) : 6 + Math.floor(rng() * 3);
  const step = kind === "demon" ? 2 : Math.max(2, Math.floor(points / 2));
  const outerR = 38;
  const innerR = 16 + rng() * 8;

  const polyPts: string[] = [];
  for (let i = 0; i < points; i++) {
    const idx = (i * step) % points;
    const angle = (idx / points) * Math.PI * 2 - Math.PI / 2;
    polyPts.push((cx + Math.cos(angle) * outerR).toFixed(1) + "," + (cy + Math.sin(angle) * outerR).toFixed(1));
  }

  const spokes: string[] = [];
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2 - Math.PI / 2;
    const x1 = (cx + Math.cos(angle) * innerR).toFixed(1);
    const y1 = (cy + Math.sin(angle) * innerR).toFixed(1);
    const x2 = (cx + Math.cos(angle) * (outerR + 4)).toFixed(1);
    const y2 = (cy + Math.sin(angle) * (outerR + 4)).toFixed(1);
    spokes.push('<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + stroke + '" stroke-width="1.6" opacity="0.8"/>');
  }

  const core =
    kind === "demon"
      ? '<polygon points="50,36 62,56 38,56" fill="none" stroke="' + accent + '" stroke-width="2.2"/><circle cx="50" cy="50" r="4.5" fill="' + stroke + '"/>'
      : '<circle cx="50" cy="50" r="10" fill="none" stroke="' + accent + '" stroke-width="2"/><ellipse cx="50" cy="50" rx="18" ry="7" fill="none" stroke="' + stroke + '" stroke-width="1.6"/><circle cx="50" cy="50" r="3.5" fill="' + accent + '"/>';

  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 100 100" aria-hidden="true">' +
    '<circle cx="50" cy="50" r="46" fill="' + bg + '" stroke="' + stroke + '" stroke-width="2.2"/>' +
    '<circle cx="50" cy="50" r="40" fill="none" stroke="' + stroke + '" stroke-width="1" stroke-dasharray="4 3" opacity="0.7"/>' +
    spokes.join("") +
    '<polygon points="' + polyPts.join(" ") + '" fill="none" stroke="' + stroke + '" stroke-width="2.1" stroke-linejoin="round"/>' +
    '<circle cx="50" cy="50" r="' + innerR.toFixed(1) + '" fill="none" stroke="' + accent + '" stroke-width="1.4" opacity="0.85"/>' +
    core +
    "</svg>"
  );
}

export const TYRANT_RIDGES: Array<{ x: number; y: number; z: number; name: string }> = [
  { x: -34, y: 12.5, z: -26, name: "Cinderhorn Crag" },
  { x: 35, y: 13.5, z: -24, name: "Ironspire Ridge" },
  { x: -32, y: 11.5, z: 27, name: "Ashen Jaw Peak" },
  { x: 33, y: 12.0, z: 25, name: "Marrow-Tooth Bluff" },
];

export function terraceElevation(terrace: number): number {
  if (terrace >= 2) return 3.2;
  if (terrace === 1) return 1.6;
  return 0.0;
}

export function createInitialWorldState(): WorldState {
  const e1: Entity = {
    id: "ent-1",
    name: "Khargoth",
    epithet: "the Cinder-Swallower",
    kind: "demon",
    archetype: "Ash-Lord",
    sigilSeed: 104729,
    powerOutput: 64,
    temperament: "Smoldering",
    preferredContainment: "Obsidian Anchors",
    status: "bound",
    vaultId: "vault-1",
    overclockCount: 0,
    breachCount: 0,
    capturedAtDay: 1,
  };
  const e2: Entity = {
    id: "ent-2",
    name: "Aurephiel",
    epithet: "of the Sixfold Wheel",
    kind: "angel",
    archetype: "Six-Winged Watcher",
    sigilSeed: 224737,
    powerOutput: 68,
    temperament: "Unblinking",
    preferredContainment: "Choral Ward-Spires",
    status: "bound",
    vaultId: "vault-2",
    overclockCount: 0,
    breachCount: 0,
    capturedAtDay: 1,
  };
  const e3: Entity = {
    id: "ent-3",
    name: "Brimvelk",
    epithet: "Who Melts the Bell-Iron",
    kind: "demon",
    archetype: "Maw-Engine",
    sigilSeed: 350377,
    powerOutput: 56,
    temperament: "Voracious",
    preferredContainment: "Salt-Iron Rings",
    status: "bound",
    vaultId: "vault-3",
    overclockCount: 0,
    breachCount: 0,
    capturedAtDay: 1,
  };
  const e4: Entity = {
    id: "ent-4",
    name: "Chorathiel",
    epithet: "of the Brass Choir",
    kind: "angel",
    archetype: "Bell-Seraph",
    sigilSeed: 479909,
    powerOutput: 58,
    temperament: "Resonant",
    preferredContainment: "Salt-Iron Rings",
    status: "bound",
    vaultId: "vault-4",
    overclockCount: 0,
    breachCount: 0,
    capturedAtDay: 1,
  };

  const vaults: WorldState["vaults"] = [
    {
      id: "vault-1",
      label: "Vault I · Furnace Spire",
      x: -5.5,
      z: -3.5,
      terrace: 2,
      containmentType: "Obsidian Anchors",
      entityId: e1.id,
      overclocked: false,
      escapePressure: 14,
      breached: false,
      crackedLevel: 0.08,
      twilightPartnerVaultId: null,
    },
    {
      id: "vault-2",
      label: "Vault II · Choir Spire",
      x: 5.5,
      z: -3.5,
      terrace: 2,
      containmentType: "Choral Ward-Spires",
      entityId: e2.id,
      overclocked: false,
      escapePressure: 12,
      breached: false,
      crackedLevel: 0.06,
      twilightPartnerVaultId: null,
    },
    {
      id: "vault-3",
      label: "Vault III · Slag Bastion",
      x: -9.5,
      z: 6.5,
      terrace: 1,
      containmentType: "Salt-Iron Rings",
      entityId: e3.id,
      overclocked: false,
      escapePressure: 18,
      breached: false,
      crackedLevel: 0.1,
      twilightPartnerVaultId: null,
    },
    {
      id: "vault-4",
      label: "Vault IV · Prism Bastion",
      x: 9.5,
      z: 6.5,
      terrace: 1,
      containmentType: "Salt-Iron Rings",
      entityId: e4.id,
      overclocked: false,
      escapePressure: 10,
      breached: false,
      crackedLevel: 0.05,
      twilightPartnerVaultId: null,
    },
    {
      id: "vault-5",
      label: "Vault V · West Perimeter Cage",
      x: -14.5,
      z: -6.5,
      terrace: 0,
      containmentType: "Obsidian Anchors",
      entityId: null,
      overclocked: false,
      escapePressure: 0,
      breached: false,
      crackedLevel: 0,
      twilightPartnerVaultId: null,
    },
    {
      id: "vault-6",
      label: "Vault VI · East Perimeter Cage",
      x: 14.5,
      z: -6.5,
      terrace: 0,
      containmentType: "Choral Ward-Spires",
      entityId: null,
      overclocked: false,
      escapePressure: 0,
      breached: false,
      crackedLevel: 0,
      twilightPartnerVaultId: null,
    },
  ];

  const buildings: WorldState["buildings"] = [
    { id: "bld-1", name: "Blackiron Foundry", type: "foundry", x: -11.5, z: -0.5, terrace: 1, poweredBy: "demon", corruption: "none", saltGlassed: false },
    { id: "bld-2", name: "Cinder-Kiln Smelter", type: "smelter", x: -3.5, z: 7.5, terrace: 1, poweredBy: "demon", corruption: "none", saltGlassed: false },
    { id: "bld-3", name: "Crucible Works", type: "foundry", x: 2.0, z: 5.5, terrace: 1, poweredBy: "demon", corruption: "none", saltGlassed: false },
    { id: "bld-4", name: "Solstice Greenhouse", type: "greenhouse", x: 11.5, z: -0.5, terrace: 1, poweredBy: "angel", corruption: "none", saltGlassed: false },
    { id: "bld-5", name: "Aegis Ward-Citadel", type: "aegis", x: 0.0, z: -9.0, terrace: 1, poweredBy: "angel", corruption: "none", saltGlassed: false },
    { id: "bld-6", name: "Lower Slag Foundry", type: "foundry", x: -14.5, z: 12.0, terrace: 0, poweredBy: "demon", corruption: "none", saltGlassed: false },
    { id: "bld-7", name: "Sunken Smelter Row", type: "smelter", x: -6.5, z: 14.5, terrace: 0, poweredBy: "demon", corruption: "none", saltGlassed: false },
    { id: "bld-8", name: "Gilded Conservatory", type: "greenhouse", x: 14.5, z: 12.0, terrace: 0, poweredBy: "angel", corruption: "none", saltGlassed: false },
    { id: "bld-9", name: "Lantern Aegis Spire", type: "aegis", x: 6.5, z: 14.5, terrace: 0, poweredBy: "angel", corruption: "none", saltGlassed: false },
    { id: "bld-10", name: "Crown Smelter", type: "smelter", x: 0.0, z: 1.5, terrace: 2, poweredBy: "demon", corruption: "none", saltGlassed: false },
  ];

  const conduits: WorldState["conduits"] = [
    { id: "cnd-1", fromVaultId: "vault-1", toTargetId: "bld-1", toTargetKind: "building", mode: "demon" },
    { id: "cnd-2", fromVaultId: "vault-1", toTargetId: "bld-10", toTargetKind: "building", mode: "demon" },
    { id: "cnd-3", fromVaultId: "vault-2", toTargetId: "bld-4", toTargetKind: "building", mode: "angel" },
    { id: "cnd-4", fromVaultId: "vault-2", toTargetId: "bld-5", toTargetKind: "building", mode: "angel" },
    { id: "cnd-5", fromVaultId: "vault-3", toTargetId: "bld-2", toTargetKind: "building", mode: "demon" },
    { id: "cnd-6", fromVaultId: "vault-3", toTargetId: "bld-6", toTargetKind: "building", mode: "demon" },
    { id: "cnd-7", fromVaultId: "vault-3", toTargetId: "bld-7", toTargetKind: "building", mode: "demon" },
    { id: "cnd-8", fromVaultId: "vault-4", toTargetId: "bld-8", toTargetKind: "building", mode: "angel" },
    { id: "cnd-9", fromVaultId: "vault-4", toTargetId: "bld-9", toTargetKind: "building", mode: "angel" },
    { id: "cnd-10", fromVaultId: "vault-1", toTargetId: "bld-3", toTargetKind: "building", mode: "demon" },
  ];

  const nowIso = new Date().toISOString();

  return {
    version: 1,
    eraDay: 1,
    elapsedSeconds: 0,
    nextIdCounter: 20,
    resources: {
      emberPower: 120,
      choralPower: 126,
      alloy: 240,
      wards: 160,
    },
    vaults,
    entities: [e1, e2, e3, e4],
    buildings,
    conduits,
    riftScars: [],
    blindingSanctums: [],
    tyrants: [],
    bookEntries: [
      {
        id: "book-1",
        eraDay: 1,
        timestamp: nowIso,
        action: "bound",
        entityId: e1.id,
        entityName: e1.name,
        entityKind: "demon",
        archetype: e1.archetype,
        sigilSeed: e1.sigilSeed,
        summary: "Bound Khargoth (Ash-Lord) inside Vault I · Furnace Spire behind Obsidian Anchors.",
      },
      {
        id: "book-2",
        eraDay: 1,
        timestamp: nowIso,
        action: "bound",
        entityId: e2.id,
        entityName: e2.name,
        entityKind: "angel",
        archetype: e2.archetype,
        sigilSeed: e2.sigilSeed,
        summary: "Bound Aurephiel (Six-Winged Watcher) inside Vault II · Choir Spire behind Choral Ward-Spires.",
      },
      {
        id: "book-3",
        eraDay: 1,
        timestamp: nowIso,
        action: "bound",
        entityId: e3.id,
        entityName: e3.name,
        entityKind: "demon",
        archetype: e3.archetype,
        sigilSeed: e3.sigilSeed,
        summary: "Bound Brimvelk (Maw-Engine) inside Vault III · Slag Bastion behind Salt-Iron Rings.",
      },
      {
        id: "book-4",
        eraDay: 1,
        timestamp: nowIso,
        action: "bound",
        entityId: e4.id,
        entityName: e4.name,
        entityKind: "angel",
        archetype: e4.archetype,
        sigilSeed: e4.sigilSeed,
        summary: "Bound Chorathiel (Bell-Seraph) inside Vault IV · Prism Bastion behind Salt-Iron Rings.",
      },
    ],
    stats: {
      totalBound: 4,
      totalOverclocks: 0,
      totalDemonBreaches: 0,
      totalAngelBreaches: 0,
      totalRecaptures: 0,
      totalSaltGlassed: 0,
      totalRaids: 0,
    },
  };
}
