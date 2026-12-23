import type { BuildingType, EntityKind, SimEvent, WorldState } from "../types.ts";
import { createInitialWorldState, generateSigilSVG } from "../engine/entities.ts";
import {
  buildStructure,
  canBuildAt,
  getEntity,
  launchRecaptureExpedition,
  mountCaptureRitual,
  reinforceVault,
  stepSimulation,
  toggleOverclock,
  wireTwilightDynamo,
} from "../engine/simulation.ts";
import {
  clearWorldIDB,
  exportWorldJSON,
  importWorldJSON,
  loadWorldFromIDB,
  saveWorldToIDB,
} from "../engine/persistence.ts";
import { Soundscape } from "../audio/soundscape.ts";
import { CityScene } from "../scene/CityScene.ts";

export interface ChoirDebugAPI {
  getState: () => WorldState;
  step: (dtSeconds: number) => SimEvent[];
  selectVault: (vaultId: string) => void;
  toggleOverclock: (vaultId: string) => boolean;
  wireTwilight: (vaultAId: string, vaultBId: string) => { ok: boolean; reason?: string };
  capture: (kind: EntityKind, vaultId?: string) => { ok: boolean; reason?: string };
  recapture: (tyrantId: string, vaultId?: string) => { ok: boolean; reason?: string };
  tryBuild: (type: BuildingType, x: number, z: number, terrace: number) => { ok: boolean; reason?: string };
  canBuildAt: (type: BuildingType | "dark_ward", x: number, z: number) => { allowed: boolean; reason?: string };
  saveNow: () => Promise<void>;
  reloadFromIDB: () => Promise<boolean>;
  resetWorld: () => Promise<void>;
  exportJSON: () => string;
  importJSON: (raw: string) => Promise<void>;
  openBook: (open: boolean) => void;
  setCameraPose: (pos: [number, number, number], look: [number, number, number], immediate?: boolean) => void;
  getAudioLog: () => Soundscape["eventLog"];
  resetAudioLog: () => void;
  getFpsStats: () => { avgFps: number; frames: number };
}

declare global {
  interface Window {
    __CHOIR_APP__?: ChoirDebugAPI;
  }
}

export class ChoirApp {
  private root: HTMLElement;
  private state: WorldState;
  private sound = new Soundscape();
  private scene!: CityScene;
  private selectedVaultId = "vault-1";
  private bookOpen = false;
  private toastTimer: number | null = null;
  private autosaveAccum = 0;
  private uiRefreshAccum = 0;
  private lastFrameTime = performance.now();
  private frameTimes: number[] = [];

  private elTopResources!: HTMLElement;
  private elInspector!: HTMLElement;
  private elSideStack!: HTMLElement;
  private elToast!: HTMLElement;
  private elBookBackdrop!: HTMLElement;
  private elBookList!: HTMLElement;
  private elBookBtn!: HTMLButtonElement;
  private elMuteBtn!: HTMLButtonElement;
  private elFileInput!: HTMLInputElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.state = createInitialWorldState();
  }

  public async init(): Promise<void> {
    try {
      const saved = await loadWorldFromIDB();
      if (saved) {
        this.state = saved;
      }
    } catch {
      // Fallback to fresh world if IDB unavailable
    }

    this.mountDOM();
    const canvasHost = this.root.querySelector(".viewport-canvas") as HTMLElement;
    this.scene = new CityScene(
      canvasHost,
      (vaultId) => {
        this.sound.playClick();
        this.selectedVaultId = vaultId;
        this.scene.setSelectedVault(vaultId, this.state);
        this.renderUI();
      },
      (tyrantId) => {
        this.sound.playClick();
        const t = this.state.tyrants.find((x) => x.id === tyrantId);
        if (t) {
          this.showToast(
            "Regional Tyrant " + t.entityName + " roosts on the ridge (" + t.raidsCount + " raids). Launch a Recapture Expedition!",
            "demon"
          );
        }
      }
    );

    this.scene.syncState(this.state);
    this.scene.setSelectedVault(this.selectedVaultId, this.state);
    this.renderUI();
    this.exposeDebugAPI();

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private mountDOM(): void {
    this.root.innerHTML =
      '<div class="viewport-canvas"></div>' +
      '<header class="hud-top">' +
      '  <div class="brand-card">' +
      '    <div><div class="brand-title">The Choir &amp; The Furnace</div><div class="brand-sub">Containment Citadel · Permanent Mythic Scars</div></div>' +
      "  </div>" +
      '  <div class="resource-strip" id="res-strip"></div>' +
      '  <div class="toolbar-btns">' +
      '    <button class="btn gold" id="btn-book">Book of Names</button>' +
      '    <button class="btn" id="btn-mute">Sound: On</button>' +
      '    <button class="btn" id="btn-save">Save</button>' +
      '    <button class="btn" id="btn-export">Export JSON</button>' +
      '    <button class="btn" id="btn-import">Import</button>' +
      '    <button class="btn" id="btn-reset">New World</button>' +
      '    <input type="file" id="json-file-input" accept="application/json" style="display:none" />' +
      "  </div>" +
      "</header>" +
      '<div class="toast-banner" id="toast-banner"></div>' +
      '<section class="hud-bottom">' +
      '  <div class="inspector-card" id="inspector-card"></div>' +
      '  <div class="side-stack" id="side-stack"></div>' +
      "</section>" +
      '<div class="drawer-backdrop" id="book-backdrop">' +
      '  <div class="book-drawer">' +
      '    <div class="book-header">' +
      '      <h2>Book of Names &amp; Breaches</h2>' +
      '      <button class="btn" id="btn-close-book">Close</button>' +
      "    </div>" +
      '    <div class="book-list" id="book-list"></div>' +
      "  </div>" +
      "</div>";

    this.elTopResources = this.root.querySelector("#res-strip")!;
    this.elInspector = this.root.querySelector("#inspector-card")!;
    this.elSideStack = this.root.querySelector("#side-stack")!;
    this.elToast = this.root.querySelector("#toast-banner")!;
    this.elBookBackdrop = this.root.querySelector("#book-backdrop")!;
    this.elBookList = this.root.querySelector("#book-list")!;
    this.elBookBtn = this.root.querySelector("#btn-book") as HTMLButtonElement;
    this.elMuteBtn = this.root.querySelector("#btn-mute") as HTMLButtonElement;
    this.elFileInput = this.root.querySelector("#json-file-input") as HTMLInputElement;

    this.elBookBtn.addEventListener("click", () => {
      this.sound.playClick();
      this.setBookOpen(true);
    });
    this.root.querySelector("#btn-close-book")!.addEventListener("click", () => {
      this.sound.playClick();
      this.setBookOpen(false);
    });
    this.elBookBackdrop.addEventListener("click", (e) => {
      if (e.target === this.elBookBackdrop) this.setBookOpen(false);
    });

    this.elMuteBtn.addEventListener("click", () => {
      this.sound.setMuted(!this.sound.isMuted());
      this.elMuteBtn.textContent = this.sound.isMuted() ? "Sound: Muted" : "Sound: On";
    });

    this.root.querySelector("#btn-save")!.addEventListener("click", async () => {
      this.sound.playClick();
      await saveWorldToIDB(this.state);
      this.showToast("World saved to IndexedDB.", "neutral");
    });

    this.root.querySelector("#btn-export")!.addEventListener("click", () => {
      this.sound.playClick();
      const json = exportWorldJSON(this.state);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "choir-and-furnace-save.json";
      a.click();
      URL.revokeObjectURL(url);
      this.showToast("Exported JSON backup.", "neutral");
    });

    this.root.querySelector("#btn-import")!.addEventListener("click", () => {
      this.sound.playClick();
      this.elFileInput.click();
    });

    this.elFileInput.addEventListener("change", async () => {
      const file = this.elFileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        this.state = importWorldJSON(text);
        await saveWorldToIDB(this.state);
        this.scene.syncState(this.state);
        this.renderUI();
        this.showToast("Restored world from JSON backup.", "angel");
      } catch (err) {
        this.showToast("Import failed: " + String(err), "demon");
      }
      this.elFileInput.value = "";
    });

    this.root.querySelector("#btn-reset")!.addEventListener("click", async () => {
      this.sound.playClick();
      await this.resetWorld();
      this.showToast("Started a fresh Containment Citadel.", "neutral");
    });
  }

  private setBookOpen(open: boolean): void {
    this.bookOpen = open;
    this.elBookBackdrop.classList.toggle("open", open);
    if (open) this.renderBook();
  }

  private showToast(msg: string, tone: "neutral" | "demon" | "angel"): void {
    this.elToast.textContent = msg;
    this.elToast.className = "toast-banner visible" + (tone !== "neutral" ? " " + tone : "");
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.elToast.classList.remove("visible");
    }, 4500);
  }

  private handleEvents(events: SimEvent[]): void {
    if (events.length === 0) return;
    this.scene.triggerEvents(events);
    for (const ev of events) {
      if (ev.type === "ward_crack") {
        this.sound.playWardCrack();
      } else if (ev.type === "alarm_warning") {
        this.sound.playBrassAlarm();
        this.showToast("WARD ALARM: " + ev.entityName + " nearing containment breach!", ev.kind);
      } else if (ev.type === "demon_breach") {
        this.sound.playDemonBreach(ev.entityName);
        this.showToast(
          "DEMON BREACH! " +
            ev.entityName +
            " tore a permanent Rift-Scar, shocked " +
            ev.stressedVaultIds.length +
            " vault(s), and roosted on the ridge!",
          "demon"
        );
        saveWorldToIDB(this.state).catch(() => {});
      } else if (ev.type === "angel_breach") {
        this.sound.playAngelBreach(ev.entityName);
        this.showToast(
          "ANGEL JUDGMENT! " +
            ev.entityName +
            " froze " +
            ev.saltGlassedBuildingIds.length +
            " buildings into Salt-Glass Pillars & branded a Blinding Sanctum!",
          "angel"
        );
        saveWorldToIDB(this.state).catch(() => {});
      } else if (ev.type === "tyrant_raid") {
        this.sound.playBrassAlarm();
        this.showToast("Tyrant " + ev.entityName + " raided a convoy (-" + ev.alloyLost + " Alloy)!", "demon");
      }
    }
  }

  private loop(now: number): void {
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 120) this.frameTimes.shift();

    const events = stepSimulation(this.state, dt);
    this.handleEvents(events);
    this.scene.syncState(this.state);
    this.scene.update(dt);

    this.uiRefreshAccum += dt;
    if (this.uiRefreshAccum >= 0.25 || events.length > 0) {
      this.uiRefreshAccum = 0;
      this.renderUI();
    }

    this.autosaveAccum += dt;
    if (this.autosaveAccum >= 5.0) {
      this.autosaveAccum = 0;
      saveWorldToIDB(this.state).catch(() => {});
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private renderUI(): void {
    const r = this.state.resources;
    this.elTopResources.innerHTML =
      '<span class="res-pill demon">Ember ' + r.emberPower + " MW</span>" +
      '<span class="res-pill angel">Choral ' + r.choralPower + " MW</span>" +
      '<span class="res-pill">Alloy ' + Math.floor(r.alloy) + "</span>" +
      '<span class="res-pill">Wards ' + Math.floor(r.wards) + "</span>" +
      '<span class="res-pill">Era Day ' + Math.floor(this.state.eraDay) + "</span>";

    this.elBookBtn.textContent = "Book of Names (" + this.state.bookEntries.length + ")";

    this.renderInspector();
    this.renderSideStack();
    if (this.bookOpen) this.renderBook();
  }

  private renderInspector(): void {
    const vault = this.state.vaults.find((v) => v.id === this.selectedVaultId) ?? this.state.vaults[0];
    const entity = getEntity(this.state, vault.entityId);

    const tabsHtml = this.state.vaults
      .map((v, idx) => {
        const cls =
          "vault-chip" +
          (v.id === vault.id ? " selected" : "") +
          (v.breached ? " breached" : "");
        return '<button class="' + cls + '" data-vault="' + v.id + '">V' + (idx + 1) + "</button>";
      })
      .join("");

    let bodyHtml = "";
    if (vault.breached) {
      bodyHtml =
        '<div class="entity-header"><div>' +
        '<div class="entity-name" style="color:var(--crimson)">' + vault.label + " — SHATTERED</div>" +
        '<div class="entity-meta">Breached by ' + (vault.breachedBy ?? "Unknown") + " · Permanent Scar Left</div>" +
        "</div></div>";
    } else if (!entity) {
      bodyHtml =
        '<div class="entity-header"><div>' +
        '<div class="entity-name">' + vault.label + " — Empty Cage</div>" +
        '<div class="entity-meta">' + vault.containmentType + " · Ready for Perimeter Capture Ritual</div>" +
        "</div></div>" +
        '<div class="action-grid">' +
        '  <button class="btn crimson" data-act="capture-demon">Capture Demon (45 Alloy, 35 Wards)</button>' +
        '  <button class="btn gold" data-act="capture-angel">Capture Angel (45 Alloy, 35 Wards)</button>' +
        "</div>";
    } else {
      const p = Math.round(vault.escapePressure);
      const fillColor =
        p >= 75 ? "#ff4020" : entity.kind === "demon" ? "#ff7744" : "#f6cc68";
      const matchText =
        vault.containmentType === entity.preferredContainment
          ? "Ward Match"
          : "Ward Mismatch (+drift)";
      const twilightPartner = vault.twilightPartnerVaultId
        ? this.state.vaults.find((x) => x.id === vault.twilightPartnerVaultId)
        : null;

      // Find an available opposite-kind vault for one-tap Twilight Dynamo wiring
      const oppositeCandidate = !twilightPartner
        ? this.state.vaults.find((other) => {
            if (other.id === vault.id || other.breached || other.twilightPartnerVaultId || !other.entityId)
              return false;
            const oe = getEntity(this.state, other.entityId);
            return oe && oe.kind !== entity.kind;
          })
        : null;

      bodyHtml =
        '<div class="entity-header">' +
        generateSigilSVG(entity.sigilSeed, entity.kind, 46) +
        "<div>" +
        '<div class="entity-name" style="color:' + (entity.kind === "demon" ? "#ff8b70" : "#ffe28a") + '">' +
        entity.name + ' <span style="font-size:12px;color:var(--muted)">' + entity.epithet + "</span></div>" +
        '<div class="entity-meta">' +
        entity.archetype + " · " + entity.powerOutput + " MW · " + vault.containmentType + " (" + matchText + ")" +
        (twilightPartner ? ' · <strong style="color:var(--twilight)">TWILIGHT DYNAMO</strong>' : "") +
        "</div></div></div>" +
        '<div class="pressure-wrap">' +
        '  <div class="pressure-label"><span>Escape Pressure</span><span>' + p + "%</span></div>" +
        '  <div class="pressure-bar"><div class="pressure-fill" style="width:' + p + "%;background:" + fillColor + '"></div></div>' +
        "</div>" +
        '<div class="action-grid">' +
        '  <button class="btn crimson' + (vault.overclocked ? " active" : "") + '" data-act="overclock">' +
        (vault.overclocked ? "Stop Overclock" : "Overclock (+65% MW)") + "</button>" +
        '  <button class="btn" data-act="reinforce">Reinforce (-28% · 25 Wards)</button>' +
        (oppositeCandidate
          ? '<button class="btn twilight" data-act="twilight" data-partner="' + oppositeCandidate.id + '">Wire Twilight Dynamo</button>'
          : "") +
        "</div>";
    }

    this.elInspector.innerHTML = '<div class="vault-tabs">' + tabsHtml + "</div>" + bodyHtml;

    this.elInspector.querySelectorAll<HTMLButtonElement>("[data-vault]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.sound.playClick();
        this.selectedVaultId = btn.dataset.vault!;
        this.scene.setSelectedVault(this.selectedVaultId, this.state);
        this.renderInspector();
      });
    });

    this.elInspector.querySelectorAll<HTMLButtonElement>("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.act!;
        if (act === "overclock") {
          const on = toggleOverclock(this.state, vault.id);
          if (on) this.sound.playOverclock();
          else this.sound.playClick();
        } else if (act === "reinforce") {
          const res = reinforceVault(this.state, vault.id);
          this.sound.playClick();
          if (!res.ok && res.reason) this.showToast(res.reason, "neutral");
        } else if (act === "twilight") {
          const partnerId = btn.dataset.partner!;
          const res = wireTwilightDynamo(this.state, vault.id, partnerId);
          if (res.ok) {
            this.sound.playTwilightWire();
            this.showToast("Twilight Dynamo online! +160% surge — opposing auras stressing both vaults.", "angel");
          } else if (res.reason) {
            this.showToast(res.reason, "neutral");
          }
        } else if (act === "capture-demon" || act === "capture-angel") {
          const kind: EntityKind = act === "capture-demon" ? "demon" : "angel";
          const res = mountCaptureRitual(this.state, kind, vault.id);
          if (res.ok && res.entity) {
            this.sound.playCapture(kind);
            this.showToast("Snared " + res.entity.name + " (" + res.entity.archetype + ") into " + vault.label + ".", kind);
          } else if (res.reason) {
            this.showToast(res.reason, "neutral");
          }
        }
        this.scene.syncState(this.state);
        this.renderUI();
      });
    });
  }

  private renderSideStack(): void {
    const saltCount = this.state.buildings.filter((b) => b.saltGlassed).length;
    const tyrantHtml =
      this.state.tyrants.length > 0
        ? '<div class="mini-panel">' +
          '<div class="mini-title">Roosted Regional Tyrants (' + this.state.tyrants.length + ")</div>" +
          this.state.tyrants
            .map(
              (t) =>
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:5px;font-size:12px;">' +
                '<span><strong style="color:var(--crimson)">' + t.entityName + "</strong> · " + t.raidsCount + " raids</span>" +
                '<button class="btn crimson" data-recapture="' + t.id + '">Recapture (' + t.recaptureCostAlloy + "A/" + t.recaptureCostWards + "W)</button>" +
                "</div>"
            )
            .join("") +
          "</div>"
        : "";

    this.elSideStack.innerHTML =
      tyrantHtml +
      '<div class="mini-panel">' +
      '  <div class="mini-title">Permanent World Scars</div>' +
      '  <div class="scar-stats">' +
      '    <span>Rift-Scars: <strong style="color:var(--crimson)">' + this.state.riftScars.length + "</strong></span>" +
      '    <span>Salt-Glass Pillars: <strong style="color:var(--gold)">' + saltCount + "</strong></span>" +
      '    <span>Blinding Sanctums: <strong style="color:var(--gold)">' + this.state.blindingSanctums.length + "</strong></span>" +
      "  </div>" +
      "</div>";

    this.elSideStack.querySelectorAll<HTMLButtonElement>("[data-recapture]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const res = launchRecaptureExpedition(this.state, btn.dataset.recapture!);
        if (res.ok) {
          this.sound.playCapture("demon");
          this.showToast("Recapture Expedition succeeded! Tyrant re-bound in vault.", "neutral");
        } else if (res.reason) {
          this.showToast(res.reason, "demon");
        }
        this.scene.syncState(this.state);
        this.renderUI();
      });
    });
  }

  private renderBook(): void {
    this.elBookList.innerHTML = this.state.bookEntries
      .map((entry) => {
        const sigil =
          entry.sigilSeed && entry.entityKind
            ? generateSigilSVG(entry.sigilSeed, entry.entityKind, 38)
            : "";
        const cls =
          "book-entry" +
          (entry.action === "breached"
            ? entry.entityKind === "angel"
              ? " angel-breach"
              : " breached"
            : "");
        return (
          '<div class="' + cls + '">' +
          sigil +
          '<div class="book-entry-body">' +
          '<div class="book-entry-meta">Era Day ' + entry.eraDay + " · " + entry.action.toUpperCase() + "</div>" +
          "<div>" + entry.summary + "</div>" +
          (entry.scarDescription ? '<div class="book-scar-tag">' + entry.scarDescription + "</div>" : "") +
          "</div></div>"
        );
      })
      .join("");
  }

  private async resetWorld(): Promise<void> {
    await clearWorldIDB();
    this.state = createInitialWorldState();
    this.selectedVaultId = "vault-1";
    this.scene.syncState(this.state);
    this.scene.setSelectedVault(this.selectedVaultId, this.state);
    this.renderUI();
  }

  private exposeDebugAPI(): void {
    window.__CHOIR_APP__ = {
      getState: () => structuredClone(this.state),
      step: (dtSeconds: number) => {
        const events = stepSimulation(this.state, dtSeconds);
        this.handleEvents(events);
        this.scene.syncState(this.state);
        this.renderUI();
        return events;
      },
      selectVault: (vaultId: string) => {
        this.selectedVaultId = vaultId;
        this.scene.setSelectedVault(vaultId, this.state);
        this.renderUI();
      },
      toggleOverclock: (vaultId: string) => {
        const on = toggleOverclock(this.state, vaultId);
        if (on) this.sound.playOverclock();
        this.scene.syncState(this.state);
        this.renderUI();
        return on;
      },
      wireTwilight: (a: string, b: string) => {
        const res = wireTwilightDynamo(this.state, a, b);
        if (res.ok) this.sound.playTwilightWire();
        this.scene.syncState(this.state);
        this.renderUI();
        return res;
      },
      capture: (kind: EntityKind, vaultId?: string) => {
        const res = mountCaptureRitual(this.state, kind, vaultId);
        if (res.ok) this.sound.playCapture(kind);
        this.scene.syncState(this.state);
        this.renderUI();
        return { ok: res.ok, reason: res.reason };
      },
      recapture: (tyrantId: string, vaultId?: string) => {
        const res = launchRecaptureExpedition(this.state, tyrantId, vaultId);
        if (res.ok) this.sound.playCapture("demon");
        this.scene.syncState(this.state);
        this.renderUI();
        return res;
      },
      tryBuild: (type: BuildingType, x: number, z: number, terrace: number) => {
        const res = buildStructure(this.state, type, x, z, terrace);
        if (!res.ok) {
          this.sound.playBuildBlocked();
          if (res.reason) this.showToast(res.reason, "angel");
        }
        this.scene.syncState(this.state);
        this.renderUI();
        return { ok: res.ok, reason: res.reason };
      },
      canBuildAt: (type: BuildingType | "dark_ward", x: number, z: number) => canBuildAt(this.state, type, x, z),
      saveNow: () => saveWorldToIDB(this.state),
      reloadFromIDB: async () => {
        const loaded = await loadWorldFromIDB();
        if (!loaded) return false;
        this.state = loaded;
        this.scene.syncState(this.state);
        this.renderUI();
        return true;
      },
      resetWorld: () => this.resetWorld(),
      exportJSON: () => exportWorldJSON(this.state),
      importJSON: async (raw: string) => {
        this.state = importWorldJSON(raw);
        await saveWorldToIDB(this.state);
        this.scene.syncState(this.state);
        this.renderUI();
      },
      openBook: (open: boolean) => this.setBookOpen(open),
      setCameraPose: (pos, look, immediate = false) => this.scene.setCameraPose(pos, look, immediate),
      getAudioLog: () => [...this.sound.eventLog],
      resetAudioLog: () => this.sound.resetEventLog(),
      getFpsStats: () => {
        if (this.frameTimes.length === 0) return { avgFps: 0, frames: 0 };
        const avgDt = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
        return { avgFps: Number((1 / avgDt).toFixed(1)), frames: this.frameTimes.length };
      },
    };
  }
}
