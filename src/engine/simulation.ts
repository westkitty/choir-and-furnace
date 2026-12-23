import type {
  BlindingSanctum,
  BookEntry,
  BuildCheckResult,
  Building,
  BuildingType,
  Entity,
  EntityKind,
  RegionalTyrant,
  RiftScar,
  SimEvent,
  Vault,
  WorldState,
} from "../types.ts";
import { generateEntity, TYRANT_RIDGES } from "./entities.ts";

function nextId(state: WorldState, prefix: string): string {
  state.nextIdCounter += 1;
  return prefix + "-" + state.nextIdCounter;
}

export function getEntity(state: WorldState, entityId: string | null): Entity | undefined {
  if (!entityId) return undefined;
  return state.entities.find((e) => e.id === entityId);
}

export function getVault(state: WorldState, vaultId: string | null): Vault | undefined {
  if (!vaultId) return undefined;
  return state.vaults.find((v) => v.id === vaultId);
}

function pushBookEntry(
  state: WorldState,
  entry: Omit<BookEntry, "id" | "eraDay" | "timestamp">
): void {
  state.bookEntries.unshift({
    id: nextId(state, "book"),
    eraDay: Math.max(1, Math.floor(state.eraDay)),
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (state.bookEntries.length > 200) {
    state.bookEntries.length = 200;
  }
}

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function canBuildAt(
  state: WorldState,
  type: BuildingType | "dark_ward",
  x: number,
  z: number
): BuildCheckResult {
  const isIndustrialOrDark =
    type === "foundry" || type === "smelter" || type === "dark_ward";

  if (isIndustrialOrDark) {
    for (const sanctum of state.blindingSanctums) {
      const d = distance2D(x, z, sanctum.x, sanctum.z);
      if (d <= sanctum.radius) {
        return {
          allowed: false,
          reason:
            "Blocked by permanent Blinding Sanctum (" +
            sanctum.entityName +
            ") — no forge, smelter, or dark ward can ever be built here.",
        };
      }
    }
  }

  for (const scar of state.riftScars) {
    const d = distance2D(x, z, scar.x, scar.z);
    if (d <= 3.0) {
      return {
        allowed: false,
        reason:
          "Blocked by permanent burning Rift-Scar (" +
          scar.entityName +
          ") — magma fissure prevents construction.",
      };
    }
  }

  return { allowed: true };
}

export function toggleOverclock(state: WorldState, vaultId: string): boolean {
  const vault = getVault(state, vaultId);
  if (!vault || vault.breached || !vault.entityId) return false;
  const entity = getEntity(state, vault.entityId);
  if (!entity) return false;

  vault.overclocked = !vault.overclocked;
  if (vault.overclocked) {
    entity.overclockCount += 1;
    state.stats.totalOverclocks += 1;
    pushBookEntry(state, {
      action: "overclocked",
      entityId: entity.id,
      entityName: entity.name,
      entityKind: entity.kind,
      archetype: entity.archetype,
      sigilSeed: entity.sigilSeed,
      summary: "Overclocked " + vault.label + " containing " + entity.name + " for emergency surge power.",
    });
  }
  return vault.overclocked;
}

export function reinforceVault(state: WorldState, vaultId: string): { ok: boolean; reason?: string } {
  const vault = getVault(state, vaultId);
  if (!vault || vault.breached || !vault.entityId) {
    return { ok: false, reason: "No active bound entity in this vault." };
  }
  const wardCost = 25;
  if (state.resources.wards < wardCost) {
    return { ok: false, reason: "Requires " + wardCost + " Wards." };
  }
  state.resources.wards -= wardCost;
  vault.overclocked = false;
  vault.escapePressure = Math.max(0, vault.escapePressure - 28);
  vault.crackedLevel = Math.max(0, vault.escapePressure / 100);
  return { ok: true };
}

export function wireTwilightDynamo(
  state: WorldState,
  vaultAId: string,
  vaultBId: string
): { ok: boolean; reason?: string } {
  if (vaultAId === vaultBId) {
    return { ok: false, reason: "Select two distinct vaults." };
  }
  const vA = getVault(state, vaultAId);
  const vB = getVault(state, vaultBId);
  if (!vA || !vB || vA.breached || vB.breached) {
    return { ok: false, reason: "Both vaults must be intact." };
  }
  const eA = getEntity(state, vA.entityId);
  const eB = getEntity(state, vB.entityId);
  if (!eA || !eB) {
    return { ok: false, reason: "Both vaults must hold a bound entity." };
  }
  if (eA.kind === eB.kind) {
    return { ok: false, reason: "A Twilight Dynamo requires one Demon vault and one Angel vault." };
  }
  if (vA.twilightPartnerVaultId || vB.twilightPartnerVaultId) {
    return { ok: false, reason: "One of these vaults is already wired into a Twilight Dynamo." };
  }

  vA.twilightPartnerVaultId = vB.id;
  vB.twilightPartnerVaultId = vA.id;

  state.conduits.push({
    id: nextId(state, "cnd"),
    fromVaultId: vA.id,
    toTargetId: vB.id,
    toTargetKind: "vault",
    mode: "twilight",
  });

  for (const c of state.conduits) {
    if (c.fromVaultId === vA.id || c.fromVaultId === vB.id) {
      c.mode = "twilight";
    }
  }

  pushBookEntry(state, {
    action: "twilight_wired",
    entityId: eA.id,
    entityName: eA.name + " / " + eB.name,
    entityKind: eA.kind,
    archetype: eA.archetype,
    sigilSeed: eA.sigilSeed,
    summary:
      "Wired Twilight Dynamo linking " +
      eA.name +
      " (" +
      eA.kind +
      ") and " +
      eB.name +
      " (" +
      eB.kind +
      ") for +160% surge output — opposing auras now stress both cages.",
  });

  return { ok: true };
}

export function mountCaptureRitual(
  state: WorldState,
  kind: EntityKind,
  targetVaultId?: string
): { ok: boolean; entity?: Entity; vault?: Vault; reason?: string } {
  const alloyCost = 45;
  const wardCost = 35;
  if (state.resources.alloy < alloyCost || state.resources.wards < wardCost) {
    return {
      ok: false,
      reason: "Capture Ritual requires " + alloyCost + " Alloy and " + wardCost + " Wards.",
    };
  }
  const vault = targetVaultId
    ? state.vaults.find((v) => v.id === targetVaultId && !v.breached && !v.entityId)
    : state.vaults.find((v) => !v.breached && !v.entityId);

  if (!vault) {
    return { ok: false, reason: "No empty intact Containment Vault available." };
  }

  state.resources.alloy -= alloyCost;
  state.resources.wards -= wardCost;

  const seed = 700001 + state.nextIdCounter * 131071 + Math.floor(state.elapsedSeconds * 17);
  const entity = generateEntity(
    kind,
    seed,
    nextId(state, "ent"),
    Math.floor(state.eraDay),
    vault.id
  );
  state.entities.push(entity);
  vault.entityId = entity.id;
  vault.escapePressure = 10;
  vault.crackedLevel = 0.05;
  vault.overclocked = false;
  state.stats.totalBound += 1;

  const preferredTypes: BuildingType[] =
    kind === "demon" ? ["foundry", "smelter"] : ["greenhouse", "aegis"];
  const candidate = state.buildings
    .filter((b) => !b.saltGlassed && preferredTypes.includes(b.type))
    .sort((a, b) => distance2D(a.x, a.z, vault.x, vault.z) - distance2D(b.x, b.z, vault.x, vault.z))[0];
  if (candidate) {
    state.conduits.push({
      id: nextId(state, "cnd"),
      fromVaultId: vault.id,
      toTargetId: candidate.id,
      toTargetKind: "building",
      mode: kind,
    });
  }

  pushBookEntry(state, {
    action: "bound",
    entityId: entity.id,
    entityName: entity.name,
    entityKind: entity.kind,
    archetype: entity.archetype,
    sigilSeed: entity.sigilSeed,
    summary:
      "Perimeter Capture Ritual snared " +
      entity.name +
      " (" +
      entity.archetype +
      ", " +
      entity.powerOutput +
      " MW) into " +
      vault.label +
      ".",
  });

  return { ok: true, entity, vault };
}

export function launchRecaptureExpedition(
  state: WorldState,
  tyrantId: string,
  targetVaultId?: string
): { ok: boolean; reason?: string } {
  const idx = state.tyrants.findIndex((t) => t.id === tyrantId);
  if (idx === -1) return { ok: false, reason: "Regional Tyrant not found." };
  const tyrant = state.tyrants[idx];

  if (
    state.resources.alloy < tyrant.recaptureCostAlloy ||
    state.resources.wards < tyrant.recaptureCostWards
  ) {
    return {
      ok: false,
      reason:
        "Expedition requires " +
        tyrant.recaptureCostAlloy +
        " Alloy & " +
        tyrant.recaptureCostWards +
        " Wards.",
    };
  }

  const vault = targetVaultId
    ? state.vaults.find((v) => v.id === targetVaultId && !v.breached && !v.entityId)
    : state.vaults.find((v) => !v.breached && !v.entityId);

  if (!vault) {
    return { ok: false, reason: "Need an empty intact vault to re-imprison the Tyrant." };
  }

  state.resources.alloy -= tyrant.recaptureCostAlloy;
  state.resources.wards -= tyrant.recaptureCostWards;
  state.tyrants.splice(idx, 1);

  const entity = getEntity(state, tyrant.entityId);
  if (entity) {
    entity.status = "recaptured";
    entity.vaultId = vault.id;
  }
  vault.entityId = tyrant.entityId;
  vault.escapePressure = 24;
  vault.crackedLevel = 0.2;
  vault.overclocked = false;
  state.stats.totalRecaptures += 1;

  pushBookEntry(state, {
    action: "recaptured",
    entityId: tyrant.entityId,
    entityName: tyrant.entityName,
    entityKind: "demon",
    archetype: tyrant.archetype,
    sigilSeed: tyrant.sigilSeed,
    summary:
      "Recapture Expedition dragged " +
      tyrant.entityName +
      " down from the ridge into " +
      vault.label +
      " after " +
      tyrant.raidsCount +
      " convoy raids.",
  });

  return { ok: true };
}

export function buildStructure(
  state: WorldState,
  type: BuildingType,
  x: number,
  z: number,
  terrace: number
): { ok: boolean; building?: Building; reason?: string } {
  const check = canBuildAt(state, type, x, z);
  if (!check.allowed) {
    return { ok: false, reason: check.reason };
  }
  const cost = 40;
  if (state.resources.alloy < cost) {
    return { ok: false, reason: "Building requires " + cost + " Alloy." };
  }
  state.resources.alloy -= cost;

  const labels: Record<BuildingType, string> = {
    foundry: "Obsidian Foundry",
    smelter: "Brass Smelter",
    greenhouse: "Choral Greenhouse",
    aegis: "Aegis Shield Spire",
  };
  const b: Building = {
    id: nextId(state, "bld"),
    name: labels[type] + " #" + (state.buildings.length + 1),
    type,
    x,
    z,
    terrace,
    poweredBy: "none",
    corruption: "none",
    saltGlassed: false,
  };
  state.buildings.push(b);

  pushBookEntry(state, {
    action: "built",
    summary: "Constructed " + b.name + " on Terrace " + (terrace + 1) + ".",
  });

  return { ok: true, building: b };
}

function disconnectVaultConduits(state: WorldState, vault: Vault): void {
  if (vault.twilightPartnerVaultId) {
    const partner = getVault(state, vault.twilightPartnerVaultId);
    if (partner) {
      partner.twilightPartnerVaultId = null;
      const partnerEntity = getEntity(state, partner.entityId);
      for (const c of state.conduits) {
        if (c.fromVaultId === partner.id && c.toTargetKind === "building" && partnerEntity) {
          c.mode = partnerEntity.kind;
        }
      }
    }
    vault.twilightPartnerVaultId = null;
  }
  state.conduits = state.conduits.filter(
    (c) => c.fromVaultId !== vault.id && !(c.toTargetKind === "vault" && c.toTargetId === vault.id)
  );
}

function triggerDemonBreach(state: WorldState, vault: Vault, entity: Entity, events: SimEvent[]): void {
  vault.breached = true;
  vault.breachedBy = entity.name;
  vault.breachedKind = "demon";
  vault.overclocked = false;
  vault.escapePressure = 100;
  vault.crackedLevel = 1;
  vault.entityId = null;

  entity.status = "escaped";
  entity.vaultId = null;
  entity.breachCount += 1;
  state.stats.totalDemonBreaches += 1;

  disconnectVaultConduits(state, vault);

  const scar: RiftScar = {
    id: nextId(state, "rift"),
    x: vault.x + (vault.x < 0 ? -1.8 : 1.8),
    z: vault.z + 2.4,
    terrace: vault.terrace,
    angle: vault.x < 0 ? 0.42 : -0.42,
    length: 10.5,
    entityId: entity.id,
    entityName: entity.name,
    createdAtDay: Math.floor(state.eraDay),
  };
  state.riftScars.push(scar);

  const stressedVaultIds: string[] = [];
  for (const other of state.vaults) {
    if (other.id === vault.id || other.breached || !other.entityId) continue;
    const dist = distance2D(vault.x, vault.z, other.x, other.z);
    if (dist <= 16.5) {
      const stressDelta = Math.round(38 * Math.max(0.45, 1 - dist / 24));
      other.escapePressure = Math.min(100, other.escapePressure + stressDelta);
      other.crackedLevel = Math.min(1, other.escapePressure / 100);
      stressedVaultIds.push(other.id);
    }
  }

  const usedRidges = new Set(state.tyrants.map((t) => t.ridgeIndex));
  let ridgeIndex = 0;
  for (let i = 0; i < TYRANT_RIDGES.length; i++) {
    if (!usedRidges.has(i)) {
      ridgeIndex = i;
      break;
    }
  }
  const ridge = TYRANT_RIDGES[ridgeIndex % TYRANT_RIDGES.length];
  const tyrant: RegionalTyrant = {
    id: nextId(state, "tyr"),
    entityId: entity.id,
    entityName: entity.name,
    archetype: entity.archetype,
    sigilSeed: entity.sigilSeed,
    ridgeIndex,
    x: ridge.x,
    y: ridge.y,
    z: ridge.z,
    raidsCount: 0,
    raidTimer: 16,
    recaptureCostAlloy: 110,
    recaptureCostWards: 85,
  };
  state.tyrants.push(tyrant);

  pushBookEntry(state, {
    action: "breached",
    entityId: entity.id,
    entityName: entity.name,
    entityKind: "demon",
    archetype: entity.archetype,
    sigilSeed: entity.sigilSeed,
    summary:
      "DEMON BREACH: " +
      entity.name +
      " shattered " +
      vault.label +
      ", tore a permanent burning Rift-Scar, shocked " +
      stressedVaultIds.length +
      " adjacent vault(s), and roosted atop " +
      ridge.name +
      " as a Regional Tyrant.",
    scarDescription:
      "Permanent Rift-Scar (" + scar.length.toFixed(1) + "m magma fissure) + Tyrant on " + ridge.name,
  });

  events.push({
    type: "demon_breach",
    vaultId: vault.id,
    x: vault.x,
    z: vault.z,
    terrace: vault.terrace,
    entityName: entity.name,
    scar,
    tyrant,
    stressedVaultIds,
  });
}

function triggerAngelBreach(state: WorldState, vault: Vault, entity: Entity, events: SimEvent[]): void {
  vault.breached = true;
  vault.breachedBy = entity.name;
  vault.breachedKind = "angel";
  vault.overclocked = false;
  vault.escapePressure = 100;
  vault.crackedLevel = 1;
  vault.entityId = null;

  entity.status = "escaped";
  entity.vaultId = null;
  entity.breachCount += 1;
  state.stats.totalAngelBreaches += 1;

  disconnectVaultConduits(state, vault);

  const sanctum: BlindingSanctum = {
    id: nextId(state, "sanc"),
    x: vault.x,
    z: vault.z,
    terrace: vault.terrace,
    radius: 9.5,
    entityId: entity.id,
    entityName: entity.name,
    createdAtDay: Math.floor(state.eraDay),
  };
  state.blindingSanctums.push(sanctum);

  const saltGlassedBuildingIds: string[] = [];
  for (const b of state.buildings) {
    if (b.saltGlassed) continue;
    const dist = distance2D(vault.x, vault.z, b.x, b.z);
    const isIndustrial = b.type === "foundry" || b.type === "smelter";
    if ((isIndustrial && dist <= 18.5) || dist <= 11.0) {
      b.saltGlassed = true;
      b.saltGlassedBy = entity.name;
      b.poweredBy = "none";
      b.corruption = "calcify";
      saltGlassedBuildingIds.push(b.id);
      state.stats.totalSaltGlassed += 1;
    }
  }

  const smitedVaultIds: string[] = [];
  for (const other of state.vaults) {
    if (other.id === vault.id || other.breached || !other.entityId) continue;
    const otherEnt = getEntity(state, other.entityId);
    if (!otherEnt) continue;
    const dist = distance2D(vault.x, vault.z, other.x, other.z);
    if (otherEnt.kind === "demon" && dist <= 20.5) {
      other.escapePressure = Math.min(100, other.escapePressure + 78);
      other.crackedLevel = Math.min(1, other.escapePressure / 100);
      smitedVaultIds.push(other.id);
    } else if (dist <= 16.0) {
      other.escapePressure = Math.min(100, other.escapePressure + 24);
      other.crackedLevel = Math.min(1, other.escapePressure / 100);
    }
  }

  pushBookEntry(state, {
    action: "breached",
    entityId: entity.id,
    entityName: entity.name,
    entityKind: "angel",
    archetype: entity.archetype,
    sigilSeed: entity.sigilSeed,
    summary:
      "ANGEL JUDGMENT: " +
      entity.name +
      " erupted from " +
      vault.label +
      ", turned " +
      saltGlassedBuildingIds.length +
      " building(s) into frozen Pillars of Salt & Glass, smote " +
      smitedVaultIds.length +
      " Demon vault(s), and branded a permanent Blinding Sanctum.",
    scarDescription:
      "Permanent Blinding Sanctum (r=" +
      sanctum.radius +
      "m) + " +
      saltGlassedBuildingIds.length +
      " Salt-Glass Pillars",
  });

  events.push({
    type: "angel_breach",
    vaultId: vault.id,
    x: vault.x,
    z: vault.z,
    terrace: vault.terrace,
    entityName: entity.name,
    sanctum,
    saltGlassedBuildingIds,
    smitedVaultIds,
  });
}

export function stepSimulation(state: WorldState, dtSeconds: number): SimEvent[] {
  const dt = Math.min(0.5, Math.max(0, dtSeconds));
  const events: SimEvent[] = [];
  if (dt <= 0) return events;

  state.elapsedSeconds += dt;
  state.eraDay += dt / 18;

  for (const b of state.buildings) {
    if (!b.saltGlassed) {
      b.poweredBy = "none";
      b.corruption = "none";
    }
  }

  let emberOut = 0;
  let choralOut = 0;

  for (const vault of state.vaults) {
    if (vault.breached || !vault.entityId) continue;
    const entity = getEntity(state, vault.entityId);
    if (!entity) continue;

    const isTwilight = Boolean(vault.twilightPartnerVaultId);
    const containmentMatched = vault.containmentType === entity.preferredContainment;

    let mult = 1.0;
    if (vault.overclocked) mult *= 1.65;
    if (isTwilight) mult *= 1.6;
    const output = entity.powerOutput * mult;
    if (entity.kind === "demon") emberOut += output;
    else choralOut += output;

    let pressureRate = containmentMatched ? -0.35 : 0.9;
    if (isTwilight) pressureRate += 6.5;
    if (vault.overclocked) pressureRate += 18.0;

    const prevPressure = vault.escapePressure;
    vault.escapePressure = Math.max(0, Math.min(100, vault.escapePressure + pressureRate * dt));
    vault.crackedLevel = Math.min(1, vault.escapePressure / 100);

    if (prevPressure < 55 && vault.escapePressure >= 55) {
      events.push({
        type: "ward_crack",
        vaultId: vault.id,
        x: vault.x,
        z: vault.z,
        kind: entity.kind,
      });
    }
    if (prevPressure < 78 && vault.escapePressure >= 78) {
      events.push({
        type: "alarm_warning",
        vaultId: vault.id,
        entityName: entity.name,
        kind: entity.kind,
      });
    }

    if (vault.overclocked || vault.escapePressure >= 55) {
      for (const b of state.buildings) {
        if (b.saltGlassed) continue;
        if (distance2D(vault.x, vault.z, b.x, b.z) <= 13.0) {
          b.corruption = entity.kind === "demon" ? "heat" : "calcify";
        }
      }
    }

    for (const c of state.conduits) {
      if (c.fromVaultId === vault.id && c.toTargetKind === "building") {
        const b = state.buildings.find((x) => x.id === c.toTargetId);
        if (b && !b.saltGlassed) {
          b.poweredBy = isTwilight ? "twilight" : entity.kind;
        }
      }
    }
  }

  let safetyLoop = 0;
  while (safetyLoop < 8) {
    safetyLoop += 1;
    const breachingVault = state.vaults.find(
      (v) => !v.breached && v.entityId !== null && v.escapePressure >= 100
    );
    if (!breachingVault) break;
    const entity = getEntity(state, breachingVault.entityId);
    if (!entity) break;

    if (entity.kind === "demon") {
      triggerDemonBreach(state, breachingVault, entity, events);
    } else {
      triggerAngelBreach(state, breachingVault, entity, events);
    }
  }

  state.resources.emberPower = Math.round(emberOut);
  state.resources.choralPower = Math.round(choralOut);
  const activeFoundries = state.buildings.filter(
    (b) => !b.saltGlassed && (b.type === "foundry" || b.type === "smelter") && b.poweredBy !== "none"
  ).length;
  const activeSanctuaries = state.buildings.filter(
    (b) => !b.saltGlassed && (b.type === "greenhouse" || b.type === "aegis") && b.poweredBy !== "none"
  ).length;

  state.resources.alloy = Math.min(9999, state.resources.alloy + (1.2 + activeFoundries * 0.85) * dt);
  state.resources.wards = Math.min(9999, state.resources.wards + (1.0 + activeSanctuaries * 0.75) * dt);

  for (const tyrant of state.tyrants) {
    tyrant.raidTimer -= dt;
    if (tyrant.raidTimer <= 0) {
      tyrant.raidTimer = 22;
      tyrant.raidsCount += 1;
      state.stats.totalRaids += 1;
      const alloyLost = Math.min(Math.floor(state.resources.alloy), 18);
      state.resources.alloy = Math.max(0, state.resources.alloy - alloyLost);
      pushBookEntry(state, {
        action: "raid",
        entityId: tyrant.entityId,
        entityName: tyrant.entityName,
        entityKind: "demon",
        archetype: tyrant.archetype,
        sigilSeed: tyrant.sigilSeed,
        summary:
          "Regional Tyrant " +
          tyrant.entityName +
          " swooped from the ridge and raided a supply convoy (-" +
          alloyLost +
          " Alloy).",
      });
      events.push({
        type: "tyrant_raid",
        tyrantId: tyrant.id,
        entityName: tyrant.entityName,
        alloyLost,
      });
    }
  }

  return events;
}
