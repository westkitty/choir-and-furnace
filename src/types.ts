export type EntityKind = "demon" | "angel";

export type DemonArchetype = "Ash-Lord" | "Maw-Engine" | "Whisper-Fiend";
export type AngelArchetype = "Six-Winged Watcher" | "Bell-Seraph" | "Glass-Throne";
export type EntityArchetype = DemonArchetype | AngelArchetype;

export type ContainmentType =
  | "Salt-Iron Rings"
  | "Choral Ward-Spires"
  | "Obsidian Anchors";

export type Temperament =
  | "Smoldering"
  | "Voracious"
  | "Insidious"
  | "Unblinking"
  | "Resonant"
  | "Implacable";

export interface Entity {
  id: string;
  name: string;
  epithet: string;
  kind: EntityKind;
  archetype: EntityArchetype;
  sigilSeed: number;
  powerOutput: number;
  temperament: Temperament;
  preferredContainment: ContainmentType;
  status: "bound" | "escaped" | "recaptured";
  vaultId: string | null;
  overclockCount: number;
  breachCount: number;
  capturedAtDay: number;
}

export type BuildingType = "foundry" | "smelter" | "greenhouse" | "aegis";

export interface Building {
  id: string;
  name: string;
  type: BuildingType;
  x: number;
  z: number;
  terrace: number;
  poweredBy: "none" | "demon" | "angel" | "twilight";
  corruption: "none" | "heat" | "calcify";
  saltGlassed: boolean;
  saltGlassedBy?: string;
}

export interface Vault {
  id: string;
  label: string;
  x: number;
  z: number;
  terrace: number;
  containmentType: ContainmentType;
  entityId: string | null;
  overclocked: boolean;
  escapePressure: number;
  breached: boolean;
  breachedBy?: string;
  breachedKind?: EntityKind;
  crackedLevel: number;
  twilightPartnerVaultId: string | null;
}

export interface Conduit {
  id: string;
  fromVaultId: string;
  toTargetId: string;
  toTargetKind: "building" | "vault";
  mode: "demon" | "angel" | "twilight";
}

export interface RiftScar {
  id: string;
  x: number;
  z: number;
  terrace: number;
  angle: number;
  length: number;
  entityId: string;
  entityName: string;
  createdAtDay: number;
}

export interface BlindingSanctum {
  id: string;
  x: number;
  z: number;
  terrace: number;
  radius: number;
  entityId: string;
  entityName: string;
  createdAtDay: number;
}

export interface RegionalTyrant {
  id: string;
  entityId: string;
  entityName: string;
  archetype: EntityArchetype;
  sigilSeed: number;
  ridgeIndex: number;
  x: number;
  y: number;
  z: number;
  raidsCount: number;
  raidTimer: number;
  recaptureCostAlloy: number;
  recaptureCostWards: number;
}

export type BookAction =
  | "bound"
  | "overclocked"
  | "twilight_wired"
  | "breached"
  | "cascaded"
  | "recaptured"
  | "raid"
  | "built";

export interface BookEntry {
  id: string;
  eraDay: number;
  timestamp: string;
  action: BookAction;
  entityId?: string;
  entityName?: string;
  entityKind?: EntityKind;
  archetype?: EntityArchetype;
  sigilSeed?: number;
  summary: string;
  scarDescription?: string;
}

export interface Resources {
  emberPower: number;
  choralPower: number;
  alloy: number;
  wards: number;
}

export interface WorldState {
  version: number;
  eraDay: number;
  elapsedSeconds: number;
  nextIdCounter: number;
  resources: Resources;
  vaults: Vault[];
  entities: Entity[];
  buildings: Building[];
  conduits: Conduit[];
  riftScars: RiftScar[];
  blindingSanctums: BlindingSanctum[];
  tyrants: RegionalTyrant[];
  bookEntries: BookEntry[];
  stats: {
    totalBound: number;
    totalOverclocks: number;
    totalDemonBreaches: number;
    totalAngelBreaches: number;
    totalRecaptures: number;
    totalSaltGlassed: number;
    totalRaids: number;
  };
}

export type SimEvent =
  | { type: "ward_crack"; vaultId: string; x: number; z: number; kind: EntityKind }
  | { type: "alarm_warning"; vaultId: string; entityName: string; kind: EntityKind }
  | {
      type: "demon_breach";
      vaultId: string;
      x: number;
      z: number;
      terrace: number;
      entityName: string;
      scar: RiftScar;
      tyrant: RegionalTyrant;
      stressedVaultIds: string[];
    }
  | {
      type: "angel_breach";
      vaultId: string;
      x: number;
      z: number;
      terrace: number;
      entityName: string;
      sanctum: BlindingSanctum;
      saltGlassedBuildingIds: string[];
      smitedVaultIds: string[];
    }
  | { type: "tyrant_raid"; tyrantId: string; entityName: string; alloyLost: number };

export interface BuildCheckResult {
  allowed: boolean;
  reason?: string;
}
