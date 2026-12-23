import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  BlindingSanctum,
  Building,
  Conduit,
  Entity,
  RegionalTyrant,
  RiftScar,
  SimEvent,
  Vault,
  WorldState,
} from "../types.ts";
import { terraceElevation, TYRANT_RIDGES } from "../engine/entities.ts";
import { getEntity } from "../engine/simulation.ts";

interface VaultVisual {
  group: THREE.Group;
  wardMat: THREE.ShaderMaterial;
  wardMesh: THREE.Mesh;
  cageGroup: THREE.Group;
  entityGroup: THREE.Group;
  entityId: string | null;
  corruptionRing: THREE.Mesh;
  statusLight: THREE.PointLight;
  breachedApplied: boolean;
}

interface BuildingVisual {
  group: THREE.Group;
  saltGlassedApplied: boolean;
  glowMat: THREE.MeshStandardMaterial;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

interface ShockwaveVFX {
  mesh: THREE.Mesh;
  beam?: THREE.Mesh;
  age: number;
  maxAge: number;
  maxScale: number;
}

interface FlyingTyrantVFX {
  mesh: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  age: number;
  duration: number;
}

const RUNE_WARD_VERT = `
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RUNE_WARD_FRAG = `
  uniform float uTime;
  uniform float uCrack;
  uniform float uOverclock;
  uniform vec3 uColor;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying vec3 vNormal;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    float y = vUv.y;
    float a = vUv.x * 6.2831853;

    // Horizontal rune bands
    float band1 = smoothstep(0.03, 0.0, abs(y - 0.25)) + smoothstep(0.03, 0.0, abs(y - 0.75));
    float band2 = smoothstep(0.02, 0.0, abs(y - 0.5 + sin(a * 6.0 + uTime * 1.4) * 0.04));

    // Rotating glyph ticks
    float glyphAngle = fract((vUv.x * 16.0) + uTime * (0.12 + uOverclock * 0.35));
    float glyphMask = step(0.35, glyphAngle) * step(glyphAngle, 0.68);
    float runeBands = (band1 * 0.9 + band2 * 0.7) * (0.55 + 0.45 * glyphMask);

    // Jagged fracture crack lines that grow with uCrack
    float crackLine1 = abs(sin(a * 4.0 + y * 9.0 + hash(floor(vUv * 12.0)) * 0.6));
    float crackLine2 = abs(cos(a * 7.0 - y * 11.0));
    float crackMask = (smoothstep(0.075 * uCrack, 0.0, crackLine1) + smoothstep(0.06 * uCrack, 0.0, crackLine2)) * smoothstep(0.18, 0.95, uCrack);

    float fresnel = pow(1.0 - abs(vNormal.z), 2.0);
    float pulse = 0.78 + 0.22 * sin(uTime * (3.0 + uOverclock * 7.0) + y * 8.0);

    vec3 col = mix(uColor, uAccent, clamp(runeBands + crackMask * 1.2, 0.0, 1.0));
    float alpha = clamp(0.16 + fresnel * 0.34 + runeBands * 0.46 + crackMask * 0.78, 0.0, 0.92) * pulse;
    gl_FragColor = vec4(col * (1.1 + uOverclock * 0.65 + crackMask * 0.9), alpha);
  }
`;

const CONDUIT_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CONDUIT_FRAG = `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vUv;
  void main() {
    float wave = 0.5 + 0.5 * sin(vUv.x * 24.0 - uTime * 5.2);
    float pulse = smoothstep(0.25, 0.95, wave);
    vec3 col = mix(uColorA, uColorB, pulse);
    gl_FragColor = vec4(col * (0.9 + pulse * 0.9), 0.95);
  }
`;

export class CityScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private vaultVisuals = new Map<string, VaultVisual>();
  private buildingVisuals = new Map<string, BuildingVisual>();
  private conduitGroup = new THREE.Group();
  private conduitMaterials: THREE.ShaderMaterial[] = [];
  private riftGroup = new THREE.Group();
  private sanctumGroup = new THREE.Group();
  private tyrantGroup = new THREE.Group();
  private vfxGroup = new THREE.Group();

  private renderedRiftIds = new Set<string>();
  private renderedSanctumIds = new Set<string>();
  private renderedTyrantIds = new Set<string>();
  private conduitSignature = "";

  private debris: DebrisParticle[] = [];
  private shockwaves: ShockwaveVFX[] = [];
  private flyingTyrants: FlyingTyrantVFX[] = [];
  private emberSystems: THREE.Points[] = [];

  private cameraLerpTarget: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private time = 0;
  private selectedVaultId: string | null = null;
  private selectionRing: THREE.Mesh;
  private onSelectVault: (vaultId: string) => void;
  private onSelectTyrant: (tyrantId: string) => void;
  private pointerDownPos = { x: 0, y: 0 };

  constructor(
    container: HTMLElement,
    onSelectVault: (vaultId: string) => void,
    onSelectTyrant: (tyrantId: string) => void
  ) {
    this.container = container;
    this.onSelectVault = onSelectVault;
    this.onSelectTyrant = onSelectTyrant;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090b12);
    this.scene.fog = new THREE.FogExp2(0x0b0e18, 0.0115);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.2, 220);
    this.camera.position.set(0, 26, 33);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 72;
    this.controls.target.set(0, 2.5, 0);

    this.setupLighting();
    this.buildMesaAndRidges();

    this.scene.add(this.conduitGroup);
    this.scene.add(this.riftGroup);
    this.scene.add(this.sanctumGroup);
    this.scene.add(this.tyrantGroup);
    this.scene.add(this.vfxGroup);

    // Selection brass halo ring
    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.05, 40),
      new THREE.MeshBasicMaterial({
        color: 0xf7d070,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.renderer.domElement.addEventListener("pointerdown", (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.cameraLerpTarget = null;
    });
    this.renderer.domElement.addEventListener("pointerup", (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist < 8) {
        this.handleTap(e.clientX, e.clientY);
      }
    });

    window.addEventListener("resize", () => this.resize());
  }

  public resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setSelectedVault(vaultId: string | null, state: WorldState): void {
    this.selectedVaultId = vaultId;
    const v = state.vaults.find((x) => x.id === vaultId);
    if (v) {
      this.selectionRing.position.set(v.x, terraceElevation(v.terrace) + 0.08, v.z);
      this.selectionRing.visible = true;
    } else {
      this.selectionRing.visible = false;
    }
  }

  public focusOn(x: number, y: number, z: number, camOffset: [number, number, number] = [0, 15, 20]): void {
    this.cameraLerpTarget = {
      look: new THREE.Vector3(x, y, z),
      pos: new THREE.Vector3(x + camOffset[0], y + camOffset[1], z + camOffset[2]),
    };
  }

  public setCameraPose(
    pos: [number, number, number],
    look: [number, number, number],
    immediate = false
  ): void {
    if (immediate) {
      this.cameraLerpTarget = null;
      this.camera.position.set(pos[0], pos[1], pos[2]);
      this.controls.target.set(look[0], look[1], look[2]);
      this.controls.update();
    } else {
      this.cameraLerpTarget = {
        pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
        look: new THREE.Vector3(look[0], look[1], look[2]),
      };
    }
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0x4c5a8a, 0x241410, 0.9);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffdca8, 1.45);
    key.position.set(22, 36, 18);
    this.scene.add(key);

    const crimsonRim = new THREE.DirectionalLight(0xff4a2c, 0.7);
    crimsonRim.position.set(-28, 14, 22);
    this.scene.add(crimsonRim);

    const goldRim = new THREE.DirectionalLight(0xf7cc66, 0.65);
    goldRim.position.set(26, 18, -22);
    this.scene.add(goldRim);
  }

  private buildMesaAndRidges(): void {
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x161924,
      roughness: 0.72,
      metalness: 0.28,
    });
    const darkBasaltMat = new THREE.MeshStandardMaterial({
      color: 0x10121b,
      roughness: 0.88,
      metalness: 0.14,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0x9f7a3c,
      roughness: 0.38,
      metalness: 0.82,
    });

    // Abyss floor
    const abyss = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ color: 0x07080e, roughness: 0.95 })
    );
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.y = -4.5;
    this.scene.add(abyss);

    // Lower terrace (Terrace 0, top at y = 0)
    const t0 = new THREE.Mesh(new THREE.CylinderGeometry(21.5, 25, 4.5, 12), darkBasaltMat);
    t0.position.y = -2.25;
    this.scene.add(t0);

    const t0Rim = new THREE.Mesh(new THREE.TorusGeometry(21.4, 0.16, 8, 48), brassMat);
    t0Rim.rotation.x = Math.PI / 2;
    t0Rim.position.y = 0.02;
    this.scene.add(t0Rim);

    // Mid terrace (Terrace 1, top at y = 1.6)
    const t1 = new THREE.Mesh(new THREE.CylinderGeometry(14.8, 16.5, 1.6, 10), obsidianMat);
    t1.position.y = 0.8;
    this.scene.add(t1);

    const t1Rim = new THREE.Mesh(new THREE.TorusGeometry(14.75, 0.15, 8, 40), brassMat);
    t1Rim.rotation.x = Math.PI / 2;
    t1Rim.position.y = 1.62;
    this.scene.add(t1Rim);

    // Upper Citadel terrace (Terrace 2, top at y = 3.2)
    const t2 = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 10.2, 1.6, 8), obsidianMat);
    t2.position.y = 2.4;
    this.scene.add(t2);

    const t2Rim = new THREE.Mesh(new THREE.TorusGeometry(8.75, 0.16, 8, 32), brassMat);
    t2Rim.rotation.x = Math.PI / 2;
    t2Rim.position.y = 3.22;
    this.scene.add(t2Rim);

    // Wild perimeter capture monoliths
    const monoMat = new THREE.MeshStandardMaterial({
      color: 0x202536,
      roughness: 0.65,
      metalness: 0.35,
      emissive: 0x1b2640,
      emissiveIntensity: 0.45,
    });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.25;
      const r = 20.0;
      const mono = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.6, 5), monoMat);
      mono.position.set(Math.cos(ang) * r, 1.6, Math.sin(ang) * r);
      this.scene.add(mono);
    }

    // 4 Distant jagged Tyrant Ridges
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x151520,
      roughness: 0.85,
      metalness: 0.18,
    });
    for (const r of TYRANT_RIDGES) {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(7.2, r.y + 4.5, 6), ridgeMat);
      peak.position.set(r.x, (r.y - 4.5) / 2, r.z);
      this.scene.add(peak);

      const shoulder = new THREE.Mesh(new THREE.ConeGeometry(4.6, (r.y + 4.5) * 0.68, 5), ridgeMat);
      shoulder.position.set(r.x + (r.x > 0 ? -4 : 4), (r.y - 4.5) * 0.32, r.z + 2.5);
      this.scene.add(shoulder);
    }

    // Subtle atmospheric stars / ash motes
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 140;
      starPos[i * 3 + 1] = 10 + Math.random() * 48;
      starPos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xbac8f0, size: 0.25, transparent: true, opacity: 0.55 })
    );
    this.scene.add(stars);
  }

  private buildEntityMesh(entity: Entity): THREE.Group {
    const g = new THREE.Group();
    g.userData.kind = entity.kind;
    g.userData.archetype = entity.archetype;

    if (entity.kind === "demon") {
      const emberMat = new THREE.MeshStandardMaterial({
        color: 0xff4c24,
        emissive: 0xff3b14,
        emissiveIntensity: 1.5,
        roughness: 0.3,
      });
      const darkMat = new THREE.MeshStandardMaterial({
        color: 0x1b1014,
        roughness: 0.5,
        metalness: 0.5,
      });

      if (entity.archetype === "Ash-Lord") {
        const torso = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 1), emberMat);
        torso.scale.set(0.85, 1.35, 0.85);
        g.add(torso);
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 5), darkMat);
          horn.position.set(side * 0.45, 0.95, 0);
          horn.rotation.z = -side * 0.45;
          g.add(horn);
        }
        const halo = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.06, 6, 18), emberMat);
        halo.rotation.x = Math.PI * 0.35;
        g.add(halo);
      } else if (entity.archetype === "Maw-Engine") {
        const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68), emberMat);
        g.add(core);
        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.12, 6, 12), darkMat);
        const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.08, 6, 12), emberMat);
        ring2.rotation.x = Math.PI / 2;
        g.add(ring1, ring2);
      } else {
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 12), darkMat);
        g.add(core);
        for (let i = 0; i < 3; i++) {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(0.85 + i * 0.15, 0.05, 6, 18), emberMat);
          rib.rotation.set(i * 0.9, i * 1.1, 0);
          g.add(rib);
        }
      }
    } else {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xffe291,
        emissive: 0xf7be42,
        emissiveIntensity: 1.4,
        roughness: 0.2,
        metalness: 0.75,
      });
      const whiteMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfff1c4,
        emissiveIntensity: 1.6,
        roughness: 0.15,
      });

      if (entity.archetype === "Six-Winged Watcher") {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 14), whiteMat);
        g.add(eye);
        for (let i = 0; i < 3; i++) {
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.95 + i * 0.16, 0.055, 8, 28), goldMat);
          wheel.rotation.set(i * 1.05, i * 0.7, 0);
          g.add(wheel);
        }
        for (let i = 0; i < 6; i++) {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.1, 4), whiteMat);
          const ang = (i / 6) * Math.PI * 2;
          wing.position.set(Math.cos(ang) * 0.75, Math.sin(ang) * 0.3, Math.sin(ang) * 0.75);
          wing.rotation.z = ang + Math.PI / 2;
          g.add(wing);
        }
      } else if (entity.archetype === "Bell-Seraph") {
        const bell = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.45, 12, 1, true), goldMat);
        bell.material.side = THREE.DoubleSide;
        g.add(bell);
        const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), whiteMat);
        clapper.position.y = -0.35;
        g.add(clapper);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.06, 8, 24), whiteMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.y = 0.65;
        g.add(halo);
      } else {
        const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), whiteMat);
        g.add(prism);
        const frame = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.06, 6, 6), goldMat);
        frame.rotation.x = Math.PI * 0.25;
        g.add(frame);
      }
    }
    return g;
  }

  private createVaultVisual(vault: Vault): VaultVisual {
    const group = new THREE.Group();
    const y = terraceElevation(vault.terrace);
    group.position.set(vault.x, y, vault.z);
    group.userData.vaultId = vault.id;

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x262936,
      roughness: 0.45,
      metalness: 0.78,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb08a46,
      roughness: 0.32,
      metalness: 0.85,
    });

    // Plinth
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.7, 0.7, 8), ironMat);
    plinth.position.y = 0.35;
    plinth.userData.vaultId = vault.id;
    group.add(plinth);

    const cageGroup = new THREE.Group();
    group.add(cageGroup);

    // 6 gothic iron ribs + top crown
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.2, 0.18), ironMat);
      rib.position.set(Math.cos(ang) * 1.98, 3.2, Math.sin(ang) * 1.98);
      rib.userData.vaultId = vault.id;
      cageGroup.add(rib);
    }
    const crown = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.14, 8, 24), brassMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 5.75;
    cageGroup.add(crown);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 6), brassMat);
    spire.position.y = 6.5;
    cageGroup.add(spire);

    // Procedural GLSL Rune-Ward glass cylinder
    const wardMat = new THREE.ShaderMaterial({
      vertexShader: RUNE_WARD_VERT,
      fragmentShader: RUNE_WARD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCrack: { value: 0.05 },
        uOverclock: { value: 0.0 },
        uColor: { value: new THREE.Color(0x5577aa) },
        uAccent: { value: new THREE.Color(0x99ccff) },
      },
    });
    const wardMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 1.88, 4.9, 28, 1, true), wardMat);
    wardMesh.position.y = 3.15;
    wardMesh.userData.vaultId = vault.id;
    cageGroup.add(wardMesh);

    // Corruption bleed ring on terrace floor
    const corruptionRing = new THREE.Mesh(
      new THREE.RingGeometry(2.5, 4.8, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff3b1f,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    corruptionRing.rotation.x = -Math.PI / 2;
    corruptionRing.position.y = 0.06;
    group.add(corruptionRing);

    const entityGroup = new THREE.Group();
    entityGroup.position.y = 3.2;
    group.add(entityGroup);

    const statusLight = new THREE.PointLight(0x88aadd, 1.8, 14);
    statusLight.position.y = 3.4;
    group.add(statusLight);

    this.scene.add(group);

    return {
      group,
      wardMat,
      wardMesh,
      cageGroup,
      entityGroup,
      entityId: null,
      corruptionRing,
      statusLight,
      breachedApplied: false,
    };
  }

  private createBuildingVisual(b: Building): BuildingVisual {
    const group = new THREE.Group();
    group.position.set(b.x, terraceElevation(b.terrace), b.z);
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x33384a,
      emissive: 0x111111,
      emissiveIntensity: 0.8,
      roughness: 0.4,
      metalness: 0.5,
    });
    this.populateBuildingGeometry(group, b, glowMat);
    this.scene.add(group);
    return { group, saltGlassedApplied: b.saltGlassed, glowMat };
  }

  private populateBuildingGeometry(
    group: THREE.Group,
    b: Building,
    glowMat: THREE.MeshStandardMaterial
  ): void {
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }

    if (b.saltGlassed) {
      // Permanent frozen crystalline Pillars of Salt & Glass
      const saltMat = new THREE.MeshStandardMaterial({
        color: 0xf4f7ff,
        emissive: 0xfff0c8,
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.25,
      });
      const mainPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 1.25, 4.4, 6), saltMat);
      mainPillar.position.y = 2.2;
      group.add(mainPillar);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + 0.4;
        const shard = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.3 + (i % 2) * 0.9, 5), saltMat);
        shard.position.set(Math.cos(ang) * 0.95, 1.15, Math.sin(ang) * 0.95);
        shard.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.22;
        group.add(shard);
      }
      return;
    }

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x1f222e,
      roughness: 0.72,
      metalness: 0.35,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0x9b7940,
      roughness: 0.36,
      metalness: 0.8,
    });

    if (b.type === "foundry" || b.type === "smelter") {
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.8, 2.1), stoneMat);
      body.position.y = 0.9;
      group.add(body);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 3.2, 8), stoneMat);
      stack.position.set(0.55, 2.4, -0.35);
      group.add(stack);
      const vent = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.25), glowMat);
      vent.position.set(0, 0.75, 1.02);
      group.add(vent);
    } else if (b.type === "greenhouse") {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.55, 0.6, 8), stoneMat);
      base.position.y = 0.3;
      group.add(base);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(1.28, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
        glowMat
      );
      dome.position.y = 0.55;
      group.add(dome);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.08, 6, 20), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.6;
      group.add(ring);
    } else {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.2, 6), stoneMat);
      base.position.y = 0.6;
      group.add(base);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.8, 6), brassMat);
      spire.position.y = 2.4;
      group.add(spire);
      const shield = new THREE.Mesh(
        new THREE.SphereGeometry(1.55, 14, 10),
        new THREE.MeshBasicMaterial({
          color: 0xf7cf6a,
          transparent: true,
          opacity: 0.16,
          wireframe: true,
        })
      );
      shield.position.y = 1.6;
      group.add(shield);
    }
  }

  private rebuildConduits(state: WorldState): void {
    const sig = state.conduits.map((c) => c.id + ":" + c.mode).join("|");
    if (sig === this.conduitSignature) return;
    this.conduitSignature = sig;

    while (this.conduitGroup.children.length > 0) {
      this.conduitGroup.remove(this.conduitGroup.children[0]);
    }
    this.conduitMaterials = [];

    for (const c of state.conduits) {
      const vFrom = state.vaults.find((v) => v.id === c.fromVaultId);
      if (!vFrom || vFrom.breached) continue;

      let toPos: THREE.Vector3 | null = null;
      if (c.toTargetKind === "building") {
        const b = state.buildings.find((x) => x.id === c.toTargetId);
        if (!b || b.saltGlassed) continue;
        toPos = new THREE.Vector3(b.x, terraceElevation(b.terrace) + 1.1, b.z);
      } else {
        const vTo = state.vaults.find((x) => x.id === c.toTargetId);
        if (!vTo || vTo.breached) continue;
        toPos = new THREE.Vector3(vTo.x, terraceElevation(vTo.terrace) + 4.8, vTo.z);
      }

      const fromPos = new THREE.Vector3(
        vFrom.x,
        terraceElevation(vFrom.terrace) + (c.toTargetKind === "vault" ? 4.8 : 1.4),
        vFrom.z
      );
      const mid = fromPos.clone().lerp(toPos, 0.5);
      mid.y += c.toTargetKind === "vault" ? 2.8 : 1.1;

      const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, toPos);
      const radius = c.mode === "twilight" ? 0.16 : 0.11;
      const geo = new THREE.TubeGeometry(curve, 22, radius, 6, false);

      const colA =
        c.mode === "demon"
          ? new THREE.Color(0x9a190c)
          : c.mode === "angel"
            ? new THREE.Color(0x9d7a1d)
            : new THREE.Color(0x9e2dff);
      const colB =
        c.mode === "demon"
          ? new THREE.Color(0xff6238)
          : c.mode === "angel"
            ? new THREE.Color(0xffe58a)
            : new THREE.Color(0xffc857);

      const mat = new THREE.ShaderMaterial({
        vertexShader: CONDUIT_VERT,
        fragmentShader: CONDUIT_FRAG,
        transparent: true,
        uniforms: {
          uTime: { value: this.time },
          uColorA: { value: colA },
          uColorB: { value: colB },
        },
      });
      this.conduitMaterials.push(mat);
      this.conduitGroup.add(new THREE.Mesh(geo, mat));
    }
  }

  private addRiftScarMesh(scar: RiftScar): void {
    const g = new THREE.Group();
    const y = terraceElevation(scar.terrace) + 0.06;
    g.position.set(scar.x, y, scar.z);
    g.rotation.y = scar.angle;

    const magmaMat = new THREE.MeshBasicMaterial({ color: 0xff491c });
    const crustMat = new THREE.MeshStandardMaterial({
      color: 0x1a0b09,
      emissive: 0x7c1506,
      emissiveIntensity: 0.9,
      roughness: 0.85,
    });

    const fissure = new THREE.Mesh(new THREE.BoxGeometry(scar.length, 0.12, 1.35), crustMat);
    g.add(fissure);
    const core = new THREE.Mesh(new THREE.BoxGeometry(scar.length * 0.92, 0.18, 0.52), magmaMat);
    g.add(core);

    const light = new THREE.PointLight(0xff4218, 2.2, 14);
    light.position.y = 1.2;
    g.add(light);

    // Rising ember particles
    const count = 48;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * scar.length;
      pos[i * 3 + 1] = Math.random() * 3.8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const embers = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xff8a3c, size: 0.24, transparent: true, opacity: 0.9 })
    );
    g.add(embers);
    this.emberSystems.push(embers);

    this.riftGroup.add(g);
  }

  private addBlindingSanctumMesh(sanctum: BlindingSanctum): void {
    const g = new THREE.Group();
    const y = terraceElevation(sanctum.terrace) + 0.08;
    g.position.set(sanctum.x, y, sanctum.z);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(sanctum.radius * 0.68, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfff0be,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    g.add(disc);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(sanctum.radius * 0.62, sanctum.radius * 0.72, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffdc72,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI / 2;
    g.add(outerRing);

    const veil = new THREE.Mesh(
      new THREE.CylinderGeometry(sanctum.radius * 0.52, sanctum.radius * 0.62, 6.5, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe89c,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    veil.position.y = 3.25;
    g.add(veil);

    const light = new THREE.PointLight(0xffe28a, 2.4, 18);
    light.position.y = 2.6;
    g.add(light);

    this.sanctumGroup.add(g);
  }

  private addTyrantMesh(tyrant: RegionalTyrant): void {
    const g = new THREE.Group();
    g.position.set(tyrant.x, tyrant.y + 1.8, tyrant.z);
    g.userData.tyrantId = tyrant.id;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xff3b1c,
      emissive: 0xff2f10,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    });
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 1), bodyMat);
    body.scale.set(1.0, 1.5, 1.0);
    body.userData.tyrantId = tyrant.id;
    g.add(body);

    const crown = new THREE.Mesh(
      new THREE.TorusGeometry(2.9, 0.18, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff8444 })
    );
    crown.rotation.x = Math.PI * 0.35;
    g.add(crown);

    const beacon = new THREE.PointLight(0xff3818, 4.0, 26);
    g.add(beacon);

    this.tyrantGroup.add(g);
  }

  public triggerEvents(events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === "demon_breach") {
        const y = terraceElevation(ev.terrace) + 3.0;
        this.spawnShatterBurst(ev.x, y, ev.z, 0xff5428, 24);
        this.spawnShockwave(ev.x, terraceElevation(ev.terrace) + 0.3, ev.z, 0xff3b18, 17, false);
        this.spawnFlyingTyrant(
          new THREE.Vector3(ev.x, y + 1.5, ev.z),
          new THREE.Vector3(ev.tyrant.x, ev.tyrant.y + 2.0, ev.tyrant.z)
        );
      } else if (ev.type === "angel_breach") {
        const y = terraceElevation(ev.terrace) + 3.0;
        this.spawnShatterBurst(ev.x, y, ev.z, 0xffe48a, 24);
        this.spawnShockwave(ev.x, terraceElevation(ev.terrace) + 0.3, ev.z, 0xffe488, 20, true);
      }
    }
  }

  private spawnShatterBurst(x: number, y: number, z: number, color: number, count: number): void {
    const geo = new THREE.TetrahedronGeometry(0.32);
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 2.2, y + (Math.random() - 0.5) * 2.4, z + (Math.random() - 0.5) * 2.2);
      this.vfxGroup.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 7;
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4 + Math.random() * 6, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 2.2,
      });
    }
  }

  private spawnShockwave(
    x: number,
    y: number,
    z: number,
    color: number,
    maxScale: number,
    withBeam: boolean
  ): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.0, 36),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y, z);
    this.vfxGroup.add(ring);

    let beam: THREE.Mesh | undefined;
    if (withBeam) {
      beam = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 2.2, 34, 18, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xfff3c4,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      beam.position.set(x, y + 17, z);
      this.vfxGroup.add(beam);
    }

    this.shockwaves.push({ mesh: ring, beam, age: 0, maxAge: 1.6, maxScale });
  }

  private spawnFlyingTyrant(from: THREE.Vector3, to: THREE.Vector3): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.3, 0),
      new THREE.MeshBasicMaterial({ color: 0xff4c24 })
    );
    g.add(body);
    g.position.copy(from);
    this.vfxGroup.add(g);
    this.flyingTyrants.push({ mesh: g, from, to, age: 0, duration: 2.2 });
  }

  public syncState(state: WorldState): void {
    // Sync Vaults
    for (const vault of state.vaults) {
      let vis = this.vaultVisuals.get(vault.id);
      if (!vis) {
        vis = this.createVaultVisual(vault);
        this.vaultVisuals.set(vault.id, vis);
      }

      const entity = getEntity(state, vault.entityId);
      if (vault.breached && !vis.breachedApplied) {
        vis.breachedApplied = true;
        vis.wardMesh.visible = false;
        vis.cageGroup.rotation.z = 0.14;
        vis.cageGroup.scale.y = 0.42;
        vis.statusLight.intensity = 0.5;
        vis.statusLight.color.setHex(vault.breachedKind === "angel" ? 0xffe488 : 0xff3b18);
      } else if (!vault.breached && vis.breachedApplied) {
        vis.breachedApplied = false;
        vis.wardMesh.visible = true;
        vis.cageGroup.rotation.z = 0;
        vis.cageGroup.scale.y = 1;
      }

      if (vis.entityId !== vault.entityId) {
        vis.entityId = vault.entityId;
        while (vis.entityGroup.children.length > 0) {
          vis.entityGroup.remove(vis.entityGroup.children[0]);
        }
        if (entity) {
          vis.entityGroup.add(this.buildEntityMesh(entity));
        }
      }

      // Update rune-ward shader uniforms
      const isTwilight = Boolean(vault.twilightPartnerVaultId);
      if (entity) {
        if (isTwilight) {
          vis.wardMat.uniforms.uColor.value.setHex(0xa23aff);
          vis.wardMat.uniforms.uAccent.value.setHex(0xffd268);
          vis.statusLight.color.setHex(0xc864ff);
        } else if (entity.kind === "demon") {
          vis.wardMat.uniforms.uColor.value.setHex(0xe83b1e);
          vis.wardMat.uniforms.uAccent.value.setHex(0xffb470);
          vis.statusLight.color.setHex(0xff4622);
        } else {
          vis.wardMat.uniforms.uColor.value.setHex(0xf2bf48);
          vis.wardMat.uniforms.uAccent.value.setHex(0xfff6d2);
          vis.statusLight.color.setHex(0xffd978);
        }
        vis.statusLight.intensity = vault.overclocked ? 3.4 : 2.0;
      } else if (!vault.breached) {
        vis.wardMat.uniforms.uColor.value.setHex(0x4b628c);
        vis.wardMat.uniforms.uAccent.value.setHex(0x88a8dc);
        vis.statusLight.intensity = 0.7;
      }

      vis.wardMat.uniforms.uCrack.value = vault.crackedLevel;
      vis.wardMat.uniforms.uOverclock.value = vault.overclocked ? 1.0 : 0.0;

      // Corruption bleed ring
      const cMat = vis.corruptionRing.material as THREE.MeshBasicMaterial;
      if (!vault.breached && entity && (vault.overclocked || vault.escapePressure >= 55)) {
        cMat.color.setHex(entity.kind === "demon" ? 0xff3b18 : 0xfff5d4);
        cMat.opacity = 0.25 + 0.22 * Math.sin(this.time * 5.0);
      } else {
        cMat.opacity = 0;
      }
    }

    // Sync Buildings
    for (const b of state.buildings) {
      let vis = this.buildingVisuals.get(b.id);
      if (!vis) {
        vis = this.createBuildingVisual(b);
        this.buildingVisuals.set(b.id, vis);
      }
      if (vis.saltGlassedApplied !== b.saltGlassed) {
        vis.saltGlassedApplied = b.saltGlassed;
        this.populateBuildingGeometry(vis.group, b, vis.glowMat);
      }
      if (!b.saltGlassed) {
        if (b.poweredBy === "twilight") {
          vis.glowMat.emissive.setHex(0xc85eff);
          vis.glowMat.emissiveIntensity = 1.4;
        } else if (b.poweredBy === "demon") {
          vis.glowMat.emissive.setHex(0xff4a1f);
          vis.glowMat.emissiveIntensity = 1.1;
        } else if (b.poweredBy === "angel") {
          vis.glowMat.emissive.setHex(0xf5c858);
          vis.glowMat.emissiveIntensity = 1.1;
        } else {
          vis.glowMat.emissive.setHex(0x141722);
          vis.glowMat.emissiveIntensity = 0.2;
        }
      }
    }

    this.rebuildConduits(state);

    // Sync Permanent Rift-Scars
    for (const scar of state.riftScars) {
      if (!this.renderedRiftIds.has(scar.id)) {
        this.renderedRiftIds.add(scar.id);
        this.addRiftScarMesh(scar);
      }
    }
    if (state.riftScars.length === 0 && this.renderedRiftIds.size > 0) {
      this.renderedRiftIds.clear();
      this.emberSystems = [];
      while (this.riftGroup.children.length > 0) this.riftGroup.remove(this.riftGroup.children[0]);
    }

    // Sync Permanent Blinding Sanctums
    for (const s of state.blindingSanctums) {
      if (!this.renderedSanctumIds.has(s.id)) {
        this.renderedSanctumIds.add(s.id);
        this.addBlindingSanctumMesh(s);
      }
    }
    if (state.blindingSanctums.length === 0 && this.renderedSanctumIds.size > 0) {
      this.renderedSanctumIds.clear();
      while (this.sanctumGroup.children.length > 0) this.sanctumGroup.remove(this.sanctumGroup.children[0]);
    }

    // Sync Regional Tyrants
    const liveTyrantIds = new Set(state.tyrants.map((t) => t.id));
    for (const t of state.tyrants) {
      if (!this.renderedTyrantIds.has(t.id)) {
        this.renderedTyrantIds.add(t.id);
        this.addTyrantMesh(t);
      }
    }
    for (const child of [...this.tyrantGroup.children]) {
      if (!liveTyrantIds.has(child.userData.tyrantId)) {
        this.tyrantGroup.remove(child);
        this.renderedTyrantIds.delete(child.userData.tyrantId);
      }
    }

    if (this.selectedVaultId) {
      this.setSelectedVault(this.selectedVaultId, state);
    }
  }

  public update(dt: number): void {
    this.time += dt;

    // Animate rune-ward shaders & bound entities
    for (const vis of this.vaultVisuals.values()) {
      vis.wardMat.uniforms.uTime.value = this.time;
      const ent = vis.entityGroup.children[0];
      if (ent) {
        const isDemon = ent.userData.kind === "demon";
        ent.rotation.y += dt * (isDemon ? 1.15 : 0.85);
        ent.rotation.x = Math.sin(this.time * (isDemon ? 2.4 : 1.3)) * 0.22;
        ent.position.y = Math.sin(this.time * 2.2) * 0.22;
      }
    }

    // Animate conduit pulses
    for (const mat of this.conduitMaterials) {
      mat.uniforms.uTime.value = this.time;
    }

    // Animate Rift-Scar embers
    for (const pts of this.emberSystems) {
      const attr = pts.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) + dt * 1.65;
        if (y > 4.2) y = 0.1;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }

    // Animate Tyrants circling ridges
    for (const child of this.tyrantGroup.children) {
      child.rotation.y += dt * 1.2;
      child.position.y += Math.sin(this.time * 2.5) * dt * 0.6;
    }

    // Animate shatter debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 13.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.rotVel.x * dt;
      d.mesh.rotation.y += d.rotVel.y * dt;
      if (d.life <= 0) {
        this.vfxGroup.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }

    // Animate shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.age += dt;
      const p = Math.min(1, s.age / s.maxAge);
      const sc = 1 + p * s.maxScale;
      s.mesh.scale.set(sc, sc, 1);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      if (s.beam) {
        (s.beam.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.78;
      }
      if (s.age >= s.maxAge) {
        this.vfxGroup.remove(s.mesh);
        if (s.beam) this.vfxGroup.remove(s.beam);
        this.shockwaves.splice(i, 1);
      }
    }

    // Animate flying tyrant
    for (let i = this.flyingTyrants.length - 1; i >= 0; i--) {
      const f = this.flyingTyrants[i];
      f.age += dt;
      const p = Math.min(1, f.age / f.duration);
      f.mesh.position.lerpVectors(f.from, f.to, p);
      f.mesh.position.y += Math.sin(p * Math.PI) * 11;
      f.mesh.rotation.y += dt * 5;
      if (f.age >= f.duration) {
        this.vfxGroup.remove(f.mesh);
        this.flyingTyrants.splice(i, 1);
      }
    }

    // Smooth camera fly-to
    if (this.cameraLerpTarget) {
      this.camera.position.lerp(this.cameraLerpTarget.pos, Math.min(1, dt * 3.5));
      this.controls.target.lerp(this.cameraLerpTarget.look, Math.min(1, dt * 3.5));
      if (
        this.camera.position.distanceTo(this.cameraLerpTarget.pos) < 0.25 &&
        this.controls.target.distanceTo(this.cameraLerpTarget.look) < 0.25
      ) {
        this.cameraLerpTarget = null;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  private handleTap(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets: THREE.Object3D[] = [
      ...Array.from(this.vaultVisuals.values()).map((v) => v.group),
      ...this.tyrantGroup.children,
    ];
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object;
      while (cur) {
        if (cur.userData.vaultId) {
          this.onSelectVault(cur.userData.vaultId);
          return;
        }
        if (cur.userData.tyrantId) {
          this.onSelectTyrant(cur.userData.tyrantId);
          return;
        }
        cur = cur.parent;
      }
    }
  }
}
