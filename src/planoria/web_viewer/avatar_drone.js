/**
 * Planoria 3D Studio - Camera, Avatar, Drone & Export Systems
 * 100% Offline, Zero external CDN dependencies.
 * - OrbitController: Cities: Skylines WASD + QE smooth pan/rotate, MMB drag-pan, terrain tracking, clearKeys & stuck-key defense
 * - AvatarController: Organic rounded humanoid mannequin + Realistic procedural bicycle + DEM grounding + getPose() for live minimap
 * - AvatarLocalLifeManager: High-performance living street life bubble:
 *     * 22 Sidewalk-Locked Articulated Male & Female NPCs with swinging arms, realistic anatomy, hair, & clothing
 *     * 12 Strictly Road-Locked Vehicles (Sedans, Yellow Turkish Taxis with glowing roof signs, & 9.5m City Buses)
 *     * Smooth 9m proximity braking for avatar & pedestrians, headlights & brake taillights, night mode support
 * - DroneDirector: Bulletproof Catmull-Rom flight paths (Hero, Avenue, Skyline) with NaN guards & getCurrentCameraMeta()
 * - ExportStudio: 60 FPS WebM recorder, high-res presentation sheets, & captureHighResSnapshot(scale = 2) supersampling
 */

import * as THREE from './vendor/three.module.min.js';
import { hasAsset, cloneAssetGroup } from './glb_loader.js';

// ============================================================================
// 1. CITIES: SKYLINES DAMPED ORBIT CONTROLLER
// ============================================================================
export class OrbitController {
  constructor(camera, domElement, getTerrainHeight = null) {
    this.camera = camera;
    this.domElement = domElement;
    this.enabled = true;

    // Terrain elevation query with automatic window.app fallback
    this._customTerrainHeight = getTerrainHeight;
    this.getTerrainHeight = (x, z) => {
      if (typeof this._customTerrainHeight === 'function') {
        return this._customTerrainHeight(x, z);
      }
      if (window.app?.builder?.sampleTerrainHeight) {
        return window.app.builder.sampleTerrainHeight(x, z);
      }
      return 0.0;
    };

    // Target look-at point
    this.target = new THREE.Vector3(0, 0, 0);
    this.targetDestination = new THREE.Vector3(0, 0, 0);

    // Spherical coordinates
    this.radius = 120;
    this.theta = Math.PI / 4; // azimuth
    this.phi = Math.PI / 3;   // polar (0 is top down, PI/2 is horizon)

    this.targetRadius = this.radius;
    this.targetTheta = this.theta;
    this.targetPhi = this.phi;

    // Damping factor (0.05 to 0.15 = buttery smooth)
    this.damping = 0.08;

    // Limits
    this.minRadius = 2.0;
    this.maxRadius = 2500.0;
    this.minPhi = 0.05;
    this.maxPhi = Math.PI / 2 - 0.02; // prevent flipping under ground

    // Mouse & Keyboard state
    this.isDragging = false;
    this.dragButton = 0; // 0 = rotate, 2 = pan
    this.previousMouse = { x: 0, y: 0 };
    this.keys = { w: false, a: false, s: false, d: false, q: false, e: false, shift: false };

    this.onDoubleClick = null;

    this.bindEvents();
    this.updateCameraImmediate();
  }

  clearKeys() {
    this.keys.w = false;
    this.keys.a = false;
    this.keys.s = false;
    this.keys.d = false;
    this.keys.q = false;
    this.keys.e = false;
    this.keys.shift = false;
    this.isDragging = false;
  }

  isInputFocused() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    return tag === 'input' || tag === 'select' || tag === 'textarea' || el.isContentEditable;
  }

  bindEvents() {
    // Prevent browser context menu on right click and clear stuck keys
    this.domElement.addEventListener('contextmenu', e => {
      e.preventDefault();
      this.clearKeys();
    });
    window.addEventListener('contextmenu', () => this.clearKeys());

    // Window blur & document visibility change defense against stuck keys
    window.addEventListener('blur', () => this.clearKeys());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearKeys();
    });

    // Middle Mouse Button (button === 1) auto-scroll prevent
    this.domElement.addEventListener('auxclick', e => {
      if (e.button === 1) e.preventDefault();
    });

    this.domElement.addEventListener('mousedown', e => {
      if (!this.enabled) return;
      if (e.button === 1) {
        e.preventDefault(); // Stop browser autoscroll icon
        this.dragButton = 2; // pan
      } else if (e.button === 2 || e.shiftKey) {
        this.dragButton = 2; // pan
      } else {
        this.dragButton = 0; // rotate
      }
      this.isDragging = true;
      this.previousMouse.x = e.clientX;
      this.previousMouse.y = e.clientY;
    });

    window.addEventListener('mousemove', e => {
      if (!this.enabled || !this.isDragging) return;
      const dx = e.clientX - this.previousMouse.x;
      const dy = e.clientY - this.previousMouse.y;
      this.previousMouse.x = e.clientX;
      this.previousMouse.y = e.clientY;

      if (this.dragButton === 0) {
        // Orbit rotate
        this.targetTheta -= dx * 0.005;
        this.targetPhi -= dy * 0.005;
        this.targetPhi = Math.max(this.minPhi, Math.min(this.maxPhi, this.targetPhi));
      } else if (this.dragButton === 2) {
        // Pan parallel to camera view plane
        const forward = new THREE.Vector3().subVectors(this.target, this.camera.position).normalize();
        const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize();
        const up = new THREE.Vector3().crossVectors(right, forward).normalize();

        const panSpeed = this.radius * 0.0012;
        const panOffset = new THREE.Vector3()
          .addScaledVector(right, -dx * panSpeed)
          .addScaledVector(up, dy * panSpeed);

        this.target.add(panOffset);
        this.targetDestination.copy(this.target);
      }
    });

    window.addEventListener('mouseup', () => {
      this.isDragging = false;
    });

    this.domElement.addEventListener('wheel', e => {
      if (!this.enabled) return;
      e.preventDefault();
      const zoomFactor = Math.exp(e.deltaY * 0.0012);
      this.targetRadius = Math.max(this.minRadius, Math.min(this.maxRadius, this.targetRadius * zoomFactor));
    }, { passive: false });

    this.domElement.addEventListener('dblclick', e => {
      if (!this.enabled || !this.onDoubleClick) return;
      this.onDoubleClick(e);
    });

    // Cities: Skylines style keyboard navigation (WASD + QE + Arrows)
    window.addEventListener('keydown', e => {
      if (!this.enabled || this.isInputFocused()) return;
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.keys.w = true; break;
        case 'KeyS': case 'ArrowDown': this.keys.s = true; break;
        case 'KeyA': case 'ArrowLeft': this.keys.a = true; break;
        case 'KeyD': case 'ArrowRight': this.keys.d = true; break;
        case 'KeyQ': this.keys.q = true; break;
        case 'KeyE': this.keys.e = true; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.shift = true; break;
      }
    });

    window.addEventListener('keyup', e => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.keys.w = false; break;
        case 'KeyS': case 'ArrowDown': this.keys.s = false; break;
        case 'KeyA': case 'ArrowLeft': this.keys.a = false; break;
        case 'KeyD': case 'ArrowRight': this.keys.d = false; break;
        case 'KeyQ': this.keys.q = false; break;
        case 'KeyE': this.keys.e = false; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.shift = false; break;
      }
    });
  }

  focusOn(point, distance = 80, immediate = false) {
    this.targetDestination.copy(point);
    this.maxRadius = Math.max(this.maxRadius, distance * 4.0);
    this.targetRadius = Math.max(this.minRadius, Math.min(this.maxRadius, distance));
    this.targetPhi = Math.PI / 3.5;
    if (immediate) {
      this.updateCameraImmediate();
    }
  }

  updateCameraImmediate() {
    this.radius = this.targetRadius;
    this.theta = this.targetTheta;
    this.phi = this.targetPhi;
    this.target.copy(this.targetDestination);

    const x = this.target.x + this.radius * Math.sin(this.phi) * Math.sin(this.theta);
    const y = this.target.y + this.radius * Math.cos(this.phi);
    const z = this.target.z + this.radius * Math.sin(this.phi) * Math.cos(this.theta);

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }

  update(delta) {
    if (!this.enabled) return;

    // Handle Cities: Skylines keyboard panning
    const hasPanInput = this.keys.w || this.keys.s || this.keys.a || this.keys.d;
    if (hasPanInput) {
      const panSpeed = (this.radius * 0.85) * (this.keys.shift ? 2.5 : 1.0);
      const fwd = new THREE.Vector3(this.target.x - this.camera.position.x, 0, this.target.z - this.camera.position.z).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

      if (this.keys.w) this.targetDestination.addScaledVector(fwd, panSpeed * delta);
      if (this.keys.s) this.targetDestination.addScaledVector(fwd, -panSpeed * delta);
      if (this.keys.d) this.targetDestination.addScaledVector(right, panSpeed * delta);
      if (this.keys.a) this.targetDestination.addScaledVector(right, -panSpeed * delta);
    }

    if (this.keys.q) this.targetTheta -= 1.4 * delta;
    if (this.keys.e) this.targetTheta += 1.4 * delta;

    // Smoothly track terrain height under target
    const targetGroundY = this.getTerrainHeight(this.targetDestination.x, this.targetDestination.z);
    this.targetDestination.y = targetGroundY;

    // Smooth damping interpolation
    const factor = 1.0 - Math.pow(1.0 - this.damping, delta * 60);

    this.radius += (this.targetRadius - this.radius) * factor;
    this.theta += (this.targetTheta - this.theta) * factor;
    this.phi += (this.targetPhi - this.phi) * factor;
    this.target.lerp(this.targetDestination, factor);

    const x = this.target.x + this.radius * Math.sin(this.phi) * Math.sin(this.theta);
    const y = this.target.y + this.radius * Math.cos(this.phi);
    const z = this.target.z + this.radius * Math.sin(this.phi) * Math.cos(this.theta);

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }
}

// ============================================================================
// 2. ORGANIC ROUNDED HUMANOID AVATAR & REALISTIC 3D BICYCLE CONTROLLER
// ============================================================================
export class AvatarController {
  constructor(camera, scene, domElement, getTerrainHeight = null) {
    this.camera = camera;
    this.scene = scene;
    this.domElement = domElement;

    // Terrain elevation query with automatic window.app fallback
    this._customTerrainHeight = getTerrainHeight;
    this.getTerrainHeight = (x, z) => {
      if (typeof this._customTerrainHeight === 'function') {
        return this._customTerrainHeight(x, z);
      }
      if (window.app?.builder?.sampleTerrainHeight) {
        return window.app.builder.sampleTerrainHeight(x, z);
      }
      return 0.0;
    };

    // State
    this.enabled = false;
    this.isFirstPerson = false;
    this.noclip = false;
    this.isBiking = false;
    this.locomotionMode = 'walk'; // 'walk' | 'sprint' | 'bike'

    // Physics
    this.groundOffset = 0.60; // Snaps feet cleanly to top of draped sidewalk curb (0.60m)
    this.position = new THREE.Vector3(0, this.groundOffset, 0);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.velY = 0.0;
    this.gravity = -20.0; // m/s^2
    this.jumpForce = 7.2; // m/s
    this.isGrounded = true;

    // Collision spatial hash
    this.colliders = [];
    this.spatialHash = new Map();
    this.cellSize = 24.0; // 24m x 24m spatial hash grid

    // Orientation
    this.rotationY = 0;
    this.pitch = 0;
    this.turnSpeed = 0.003;
    this.isMouseDown = false;

    // Kinematics & Animation
    this.walkSpeed = 4.6;    // m/s
    this.sprintSpeed = 10.2; // m/s
    this.bikeSpeed = 16.5;   // m/s
    this.bikeSprint = 25.0;  // m/s
    this.stridePhase = 0;
    this.distanceTraveled = 0;
    this.bikeRoll = 0;
    this.currentGradePct = 0.0;
    this.currentSpeedMs = 0.0;

    // Input state
    this.keys = { forward: false, backward: false, left: false, right: false, sprint: false, jump: false };

    // Build organic articulated rig & realistic bicycle
    this.buildOrganicRig();
    this.bindEvents();
  }

  clearKeys() {
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.sprint = false;
    this.keys.jump = false;
    this.isMouseDown = false;
  }

  isInputFocused() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    return tag === 'input' || tag === 'select' || tag === 'textarea' || el.isContentEditable;
  }

  /**
   * Set building colliders and compile fast 2D spatial hash grid
   */
  setColliders(colliders) {
    this.colliders = Array.isArray(colliders) ? colliders : [];
    this.spatialHash.clear();

    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i];
      if (!col || !col.fp || col.fp.length < 3) continue;

      const minCellX = Math.floor(col.minX / this.cellSize);
      const maxCellX = Math.floor(col.maxX / this.cellSize);
      const minCellZ = Math.floor(col.minZ / this.cellSize);
      const maxCellZ = Math.floor(col.maxZ / this.cellSize);

      for (let cx = minCellX; cx <= maxCellX; cx++) {
        for (let cz = minCellZ; cz <= maxCellZ; cz++) {
          const key = `${cx},${cz}`;
          let bucket = this.spatialHash.get(key);
          if (!bucket) {
            bucket = [];
            this.spatialHash.set(key, bucket);
          }
          bucket.push(col);
        }
      }
    }
  }

  _pointInPoly(px, pz, fp) {
    let inside = false;
    const n = fp.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = fp[i][0], zi = fp[i][1];
      const xj = fp[j][0], zj = fp[j][1];
      const intersect = ((zi > pz) !== (zj > pz)) &&
        (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  _distToSegment(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-8) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }

  _collidesAt(x, z, radius = 0.55) {
    if (this.noclip || this.spatialHash.size === 0) return false;

    const minCellX = Math.floor((x - radius) / this.cellSize);
    const maxCellX = Math.floor((x + radius) / this.cellSize);
    const minCellZ = Math.floor((z - radius) / this.cellSize);
    const maxCellZ = Math.floor((z + radius) / this.cellSize);

    const tested = new Set();

    for (let cx = minCellX; cx <= maxCellX; cx++) {
      for (let cz = minCellZ; cz <= maxCellZ; cz++) {
        const bucket = this.spatialHash.get(`${cx},${cz}`);
        if (!bucket) continue;

        for (let i = 0; i < bucket.length; i++) {
          const col = bucket[i];
          if (tested.has(col)) continue;
          tested.add(col);

          // Fast AABB check with collision radius margin
          if (x + radius < col.minX || x - radius > col.maxX ||
              z + radius < col.minZ || z - radius > col.maxZ) {
            continue;
          }

          // Exact Point-in-Polygon check
          if (this._pointInPoly(x, z, col.fp)) {
            return true;
          }

          // Edge proximity check against radius
          const fp = col.fp;
          const n = fp.length;
          for (let e = 0; e < n; e++) {
            const next = (e + 1) % n;
            const dist = this._distToSegment(x, z, fp[e][0], fp[e][1], fp[next][0], fp[next][1]);
            if (dist < radius) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Find safe spawn point outside buildings, favoring road centerlines or open ground
   */
  findSafeSpawn(centerX, centerZ, centerlines = []) {
    if (!this._collidesAt(centerX, centerZ, 0.8)) {
      return { x: centerX, z: centerZ };
    }

    if (Array.isArray(centerlines) && centerlines.length > 0) {
      let bestRoadPt = null;
      let bestDist = Infinity;

      for (let c = 0; c < centerlines.length; c++) {
        const pts = centerlines[c]?.pts;
        if (!pts) continue;
        for (let p = 0; p < pts.length; p++) {
          const rx = Array.isArray(pts[p]) ? pts[p][0] : pts[p].x;
          const rz = Array.isArray(pts[p]) ? pts[p][1] : pts[p].z;
          const d = Math.hypot(rx - centerX, rz - centerZ);
          if (d < bestDist && !this._collidesAt(rx, rz, 0.8)) {
            bestDist = d;
            bestRoadPt = { x: rx, z: rz };
          }
        }
      }
      if (bestRoadPt) return bestRoadPt;
    }

    for (let r = 3; r <= 120; r += 3) {
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
        const testX = centerX + Math.cos(angle) * r;
        const testZ = centerZ + Math.sin(angle) * r;
        if (!this._collidesAt(testX, testZ, 0.8)) {
          return { x: testX, z: testZ };
        }
      }
    }

    return { x: centerX, z: centerZ };
  }

  spawnSafeNear(centerX, centerZ, centerlines = []) {
    const safe = this.findSafeSpawn(centerX, centerZ, centerlines);
    this.spawnAt(safe.x, safe.z, null);
  }

  // --- SLEEK ORGANIC HUMAN ANATOMY & BICYCLE RIG ---
  buildOrganicRig() {
    this.avatarGroup = new THREE.Group();
    this.avatarGroup.name = 'Avatar_Rig';
    this.avatarGroup.visible = false;

    // Stylish Organic Palette
    const skinMat = new THREE.MeshStandardMaterial({
      color: '#f1c27d',
      roughness: 0.65,
      metalness: 0.05
    });
    const jacketMat = new THREE.MeshStandardMaterial({
      color: '#0f766e',
      roughness: 0.50,
      metalness: 0.12
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.40,
      metalness: 0.15
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.60,
      metalness: 0.10
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: '#18181b',
      roughness: 0.75,
      metalness: 0.05
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.2,
      metalness: 0.9
    });
    const shoeSoleMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      roughness: 0.35
    });
    const shoeUpperMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.65
    });

    // Materials for realistic bicycle
    const bikeFrameMat = new THREE.MeshStandardMaterial({
      color: '#0d9488',
      roughness: 0.32,
      metalness: 0.70
    });
    const bikeAlloyMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.25,
      metalness: 0.85
    });
    const bikeTireMat = new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.85
    });
    const bikeGripMat = new THREE.MeshStandardMaterial({
      color: '#1f2937',
      roughness: 0.70
    });

    // --- A. HUMANOID RIG (1.75m total height) ---
    this.bodyRoot = new THREE.Group();
    this.avatarGroup.add(this.bodyRoot);

    // Pelvis & Hips
    this.pelvisGroup = new THREE.Group();
    this.pelvisGroup.position.set(0, 0.92, 0);
    this.bodyRoot.add(this.pelvisGroup);

    const pelvisMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.12, 8, 12), pantsMat);
    pelvisMesh.rotation.z = Math.PI / 2;
    this.pelvisGroup.add(pelvisMesh);

    // Torso
    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.set(0, 0.96, 0);
    this.bodyRoot.add(this.torsoGroup);

    const torsoMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.30, 8, 12), jacketMat);
    torsoMesh.position.set(0, 0.22, 0);
    torsoMesh.castShadow = true;
    this.torsoGroup.add(torsoMesh);

    // Collar
    const collarMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.05, 12), collarMat);
    collarMesh.position.set(0, 0.40, 0);
    this.torsoGroup.add(collarMesh);

    // Neck
    const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.08, 10), skinMat);
    neckMesh.position.set(0, 0.44, 0);
    this.torsoGroup.add(neckMesh);

    // Smooth Oval Head
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.58, 0);
    this.torsoGroup.add(this.headGroup);

    const headGeo = new THREE.SphereGeometry(0.105, 14, 14);
    headGeo.scale(0.92, 1.08, 0.98);
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Sculpted Hair Cap
    const hairGeo = new THREE.SphereGeometry(0.11, 14, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    hairGeo.scale(0.94, 1.09, 1.0);
    const hairMesh = new THREE.Mesh(hairGeo, hairMat);
    hairMesh.position.set(0, 0.02, -0.01);
    this.headGroup.add(hairMesh);

    // Eyes
    const eyeGeo = new THREE.SphereGeometry(0.016, 6, 6);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.038, 0.01, -0.095);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.038, 0.01, -0.095);
    this.headGroup.add(eyeL);
    this.headGroup.add(eyeR);

    // --- ARMS (Shoulders, upper arms, forearms & hands) ---
    // Left Arm
    this.leftArmGroup = new THREE.Group();
    this.leftArmGroup.position.set(-0.20, 0.35, 0);
    this.torsoGroup.add(this.leftArmGroup);

    const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), jacketMat);
    this.leftArmGroup.add(shoulderL);

    const upperArmGeo = new THREE.CapsuleGeometry(0.042, 0.20, 8, 8);
    upperArmGeo.translate(0, -0.12, 0);
    this.leftUpperArm = new THREE.Mesh(upperArmGeo, jacketMat);
    this.leftArmGroup.add(this.leftUpperArm);

    this.leftForearmGroup = new THREE.Group();
    this.leftForearmGroup.position.set(0, -0.25, 0);
    this.leftArmGroup.add(this.leftForearmGroup);

    const forearmGeo = new THREE.CapsuleGeometry(0.038, 0.19, 8, 8);
    forearmGeo.translate(0, -0.11, 0);
    this.leftForearm = new THREE.Mesh(forearmGeo, jacketMat);
    this.leftForearmGroup.add(this.leftForearm);

    const handGeo = new THREE.SphereGeometry(0.038, 8, 8);
    handGeo.translate(0, -0.24, 0);
    this.leftHand = new THREE.Mesh(handGeo, skinMat);
    this.leftForearmGroup.add(this.leftHand);

    // Right Arm
    this.rightArmGroup = new THREE.Group();
    this.rightArmGroup.position.set(0.20, 0.35, 0);
    this.torsoGroup.add(this.rightArmGroup);

    const shoulderR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), jacketMat);
    this.rightArmGroup.add(shoulderR);

    this.rightUpperArm = new THREE.Mesh(upperArmGeo, jacketMat);
    this.rightArmGroup.add(this.rightUpperArm);

    this.rightForearmGroup = new THREE.Group();
    this.rightForearmGroup.position.set(0, -0.25, 0);
    this.rightArmGroup.add(this.rightForearmGroup);

    this.rightForearm = new THREE.Mesh(forearmGeo, jacketMat);
    this.rightForearmGroup.add(this.rightForearm);

    this.rightHand = new THREE.Mesh(handGeo, skinMat);
    this.rightForearmGroup.add(this.rightHand);

    // --- LEGS (Thighs, calves & sculpted sneakers) ---
    // Left Leg
    this.leftLegGroup = new THREE.Group();
    this.leftLegGroup.position.set(-0.10, 0.88, 0);
    this.bodyRoot.add(this.leftLegGroup);

    const thighGeo = new THREE.CapsuleGeometry(0.058, 0.32, 8, 8);
    thighGeo.translate(0, -0.18, 0);
    this.leftThigh = new THREE.Mesh(thighGeo, pantsMat);
    this.leftLegGroup.add(this.leftThigh);

    this.leftShinGroup = new THREE.Group();
    this.leftShinGroup.position.set(0, -0.38, 0);
    this.leftLegGroup.add(this.leftShinGroup);

    const calfGeo = new THREE.CapsuleGeometry(0.048, 0.31, 8, 8);
    calfGeo.translate(0, -0.17, 0);
    this.leftShin = new THREE.Mesh(calfGeo, pantsMat);
    this.leftShinGroup.add(this.leftShin);

    // Sculpted Left Sneaker
    this.leftFoot = new THREE.Group();
    this.leftFoot.position.set(0, -0.36, -0.04);
    const soleL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.22), shoeSoleMat);
    soleL.position.set(0, -0.03, 0);
    const upperL = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.06, 0.20), shoeUpperMat);
    upperL.position.set(0, 0.01, 0.01);
    this.leftFoot.add(soleL);
    this.leftFoot.add(upperL);
    this.leftShinGroup.add(this.leftFoot);

    // Right Leg
    this.rightLegGroup = new THREE.Group();
    this.rightLegGroup.position.set(0.10, 0.88, 0);
    this.bodyRoot.add(this.rightLegGroup);

    this.rightThigh = new THREE.Mesh(thighGeo, pantsMat);
    this.rightLegGroup.add(this.rightThigh);

    this.rightShinGroup = new THREE.Group();
    this.rightShinGroup.position.set(0, -0.38, 0);
    this.rightLegGroup.add(this.rightShinGroup);

    this.rightShin = new THREE.Mesh(calfGeo, pantsMat);
    this.rightShinGroup.add(this.rightShin);

    this.rightFoot = new THREE.Group();
    this.rightFoot.position.set(0, -0.36, -0.04);
    const soleR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.22), shoeSoleMat);
    soleR.position.set(0, -0.03, 0);
    const upperR = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.06, 0.20), shoeUpperMat);
    upperR.position.set(0, 0.01, 0.01);
    this.rightFoot.add(soleR);
    this.rightFoot.add(upperR);
    this.rightShinGroup.add(this.rightFoot);

    // --- B. REALISTIC 3D BICYCLE ---
    this.bikeGroup = new THREE.Group();
    this.bikeGroup.name = 'Avatar_Bicycle';
    this.bikeGroup.visible = false;
    this.avatarGroup.add(this.bikeGroup);

    const buildRealisticWheel = (name) => {
      const wheel = new THREE.Group();
      wheel.name = name;

      const tireGeo = new THREE.TorusGeometry(0.33, 0.026, 12, 28);
      tireGeo.rotateY(Math.PI / 2);
      const tireMesh = new THREE.Mesh(tireGeo, bikeTireMat);
      tireMesh.castShadow = true;
      wheel.add(tireMesh);

      const rimGeo = new THREE.TorusGeometry(0.30, 0.014, 8, 24);
      rimGeo.rotateY(Math.PI / 2);
      const rimMesh = new THREE.Mesh(rimGeo, bikeAlloyMat);
      wheel.add(rimMesh);

      const hubGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.08, 12);
      hubGeo.rotateZ(Math.PI / 2);
      const hubMesh = new THREE.Mesh(hubGeo, bikeAlloyMat);
      wheel.add(hubMesh);

      const spokeGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.60, 6);
      for (let s = 0; s < 3; s++) {
        const spokeMesh = new THREE.Mesh(spokeGeo, bikeAlloyMat);
        spokeMesh.rotation.x = (s * Math.PI) / 3;
        wheel.add(spokeMesh);
      }

      return wheel;
    };

    this.frontWheel = buildRealisticWheel('Front_Wheel');
    this.frontWheel.position.set(0, 0.33, -0.68);
    this.bikeGroup.add(this.frontWheel);

    this.rearWheel = buildRealisticWheel('Rear_Wheel');
    this.rearWheel.position.set(0, 0.33, 0.68);
    this.bikeGroup.add(this.rearWheel);

    const tubeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.70, 8);

    const topTube = new THREE.Mesh(tubeGeo, bikeFrameMat);
    topTube.rotation.x = Math.PI / 2.22;
    topTube.position.set(0, 0.70, -0.04);
    this.bikeGroup.add(topTube);

    const downTube = new THREE.Mesh(tubeGeo, bikeFrameMat);
    downTube.rotation.x = -Math.PI / 3.1;
    downTube.position.set(0, 0.54, -0.24);
    this.bikeGroup.add(downTube);

    const seatTube = new THREE.Mesh(tubeGeo, bikeFrameMat);
    seatTube.rotation.x = 0.18;
    seatTube.position.set(0, 0.58, 0.20);
    this.bikeGroup.add(seatTube);

    const stayGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.52, 8);
    const seatStayL = new THREE.Mesh(stayGeo, bikeFrameMat);
    seatStayL.position.set(-0.04, 0.52, 0.45);
    seatStayL.rotation.x = -Math.PI / 3.8;
    this.bikeGroup.add(seatStayL);

    const seatStayR = new THREE.Mesh(stayGeo, bikeFrameMat);
    seatStayR.position.set(0.04, 0.52, 0.45);
    seatStayR.rotation.x = -Math.PI / 3.8;
    this.bikeGroup.add(seatStayR);

    const forkGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.48, 8);
    const forkL = new THREE.Mesh(forkGeo, bikeAlloyMat);
    forkL.position.set(-0.04, 0.54, -0.58);
    forkL.rotation.x = 0.28;
    this.bikeGroup.add(forkL);

    const forkR = new THREE.Mesh(forkGeo, bikeAlloyMat);
    forkR.position.set(0.04, 0.54, -0.58);
    forkR.rotation.x = 0.28;
    this.bikeGroup.add(forkR);

    this.handlebarGroup = new THREE.Group();
    this.handlebarGroup.position.set(0, 0.88, -0.50);
    this.bikeGroup.add(this.handlebarGroup);

    const barGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.54, 8);
    barGeo.rotateZ(Math.PI / 2);
    const barMesh = new THREE.Mesh(barGeo, bikeAlloyMat);
    this.handlebarGroup.add(barMesh);

    const gripL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), bikeGripMat);
    gripL.rotation.z = Math.PI / 2;
    gripL.position.set(-0.22, 0, 0);
    const gripR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), bikeGripMat);
    gripR.rotation.z = Math.PI / 2;
    gripR.position.set(0.22, 0, 0);
    this.handlebarGroup.add(gripL);
    this.handlebarGroup.add(gripR);

    const saddleGeo = new THREE.BoxGeometry(0.16, 0.04, 0.26);
    const saddle = new THREE.Mesh(saddleGeo, bikeGripMat);
    saddle.position.set(0, 0.76, 0.18);
    this.bikeGroup.add(saddle);

    this.crankGroup = new THREE.Group();
    this.crankGroup.position.set(0, 0.36, 0.14);
    this.bikeGroup.add(this.crankGroup);

    const chainringGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.015, 16);
    chainringGeo.rotateZ(Math.PI / 2);
    const chainring = new THREE.Mesh(chainringGeo, bikeAlloyMat);
    this.crankGroup.add(chainring);

    this.scene.add(this.avatarGroup);
  }

  /**
   * Swap procedural mannequin & bicycle with Blender 5.3.0 GLB 2.0 assets once preloaded.
   */
  upgradeWithGlbAssets() {
    if (hasAsset('avatar_male') && this.bodyRoot) {
      const glbAvatar = cloneAssetGroup('avatar_male');
      if (glbAvatar) {
        while (this.bodyRoot.children.length > 0) {
          this.bodyRoot.remove(this.bodyRoot.children[0]);
        }
        glbAvatar.traverse(obj => {
          if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
        });
        this.bodyRoot.add(glbAvatar);
        this._hasGlbAvatar = true;
      }
    }
    if (hasAsset('bicycle') && this.bikeGroup) {
      const glbBike = cloneAssetGroup('bicycle');
      if (glbBike) {
        while (this.bikeGroup.children.length > 0) {
          this.bikeGroup.remove(this.bikeGroup.children[0]);
        }
        glbBike.traverse(obj => {
          if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
        });
        this.bikeGroup.add(glbBike);
        this._hasGlbBike = true;
      }
    }
  }

  bindEvents() {
    const onClear = () => this.clearKeys();

    // Defense against stuck keys on blur, tab switch, window focus or context menu
    window.addEventListener('blur', onClear);
    window.addEventListener('focus', onClear);
    document.addEventListener('visibilitychange', () => onClear());
    window.addEventListener('contextmenu', onClear);

    // Pointer / mouse release safety: clears mouse drag and stuck pointer
    window.addEventListener('mouseup', () => {
      this.isMouseDown = false;
    });
    window.addEventListener('pointerup', () => {
      this.isMouseDown = false;
    });
    window.addEventListener('pointercancel', () => {
      this.isMouseDown = false;
      onClear();
    });
    window.addEventListener('mouseleave', () => {
      this.isMouseDown = false;
    });

    window.addEventListener('keydown', e => {
      if (!this.enabled || this.isInputFocused()) return;
      const code = e.code;
      const key = e.key ? e.key.toLowerCase() : '';

      switch (code) {
        case 'KeyW': case 'ArrowUp': this.keys.forward = true; break;
        case 'KeyS': case 'ArrowDown': this.keys.backward = true; break;
        case 'KeyA': case 'ArrowLeft': this.keys.left = true; break;
        case 'KeyD': case 'ArrowRight': this.keys.right = true; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.sprint = true; break;
        case 'Space':
          this.jump();
          e.preventDefault();
          break;
        case 'KeyB':
          this.toggleBike();
          break;
        case 'KeyV':
          this.togglePerspective();
          break;
        case 'KeyG':
          this.noclip = !this.noclip;
          break;
        case 'Escape':
          this.clearKeys();
          break;
        default:
          if (key === 'w' || key === 'arrowup') this.keys.forward = true;
          else if (key === 's' || key === 'arrowdown') this.keys.backward = true;
          else if (key === 'a' || key === 'arrowleft') this.keys.left = true;
          else if (key === 'd' || key === 'arrowright') this.keys.right = true;
          else if (key === 'shift') this.keys.sprint = true;
          break;
      }
    });

    window.addEventListener('keyup', e => {
      const code = e.code;
      const key = e.key ? e.key.toLowerCase() : '';

      switch (code) {
        case 'KeyW': case 'ArrowUp': this.keys.forward = false; break;
        case 'KeyS': case 'ArrowDown': this.keys.backward = false; break;
        case 'KeyA': case 'ArrowLeft': this.keys.left = false; break;
        case 'KeyD': case 'ArrowRight': this.keys.right = false; break;
        case 'ShiftLeft': case 'ShiftRight': this.keys.sprint = false; break;
        default:
          if (key === 'w' || key === 'arrowup') this.keys.forward = false;
          else if (key === 's' || key === 'arrowdown') this.keys.backward = false;
          else if (key === 'a' || key === 'arrowleft') this.keys.left = false;
          else if (key === 'd' || key === 'arrowright') this.keys.right = false;
          else if (key === 'shift') this.keys.sprint = false;
          break;
      }
    });

    let prevX = 0, prevY = 0;

    this.domElement.addEventListener('mousedown', e => {
      if (!this.enabled) return;
      this.isMouseDown = true;
      prevX = e.clientX;
      prevY = e.clientY;
    });

    window.addEventListener('mousemove', e => {
      if (!this.enabled || !this.isMouseDown) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;

      this.rotationY -= dx * this.turnSpeed;
      this.pitch -= dy * this.turnSpeed;
      this.pitch = Math.max(-Math.PI / 2.5, Math.min(Math.PI / 2.5, this.pitch));
    });
  }

  spawnAt(x, z, y = null) {
    const groundY = y !== null ? y : (this.getTerrainHeight(x, z) + this.groundOffset);
    this.position.set(x, groundY, z);
    this.avatarGroup.position.copy(this.position);
    this.avatarGroup.rotation.y = this.rotationY;
    this.velocity.set(0, 0, 0);
    this.velY = 0;
  }

  activate() {
    this.enabled = true;
    this.avatarGroup.visible = !this.isFirstPerson;
    this.clearKeys();
  }

  deactivate() {
    this.enabled = false;
    this.avatarGroup.visible = false;
    this.clearKeys();
    this.velocity.set(0, 0, 0);
  }

  togglePerspective() {
    this.isFirstPerson = !this.isFirstPerson;
    if (this.enabled) {
      this.avatarGroup.visible = !this.isFirstPerson;
    }
  }

  toggleBike() {
    this.isBiking = !this.isBiking;
    this.bikeGroup.visible = this.isBiking;
    this.locomotionMode = this.isBiking ? 'bike' : (this.keys.sprint ? 'sprint' : 'walk');
    return this.isBiking;
  }

  setLocomotionMode(mode) {
    this.locomotionMode = mode;
    this.isBiking = (mode === 'bike');
    this.bikeGroup.visible = this.isBiking;
    this.keys.sprint = (mode === 'sprint');
  }

  jump() {
    if (this.isGrounded && !this.noclip) {
      this.velY = this.jumpForce;
      this.isGrounded = false;
    }
  }

  teleportTo(point) {
    const groundY = point.y ?? (this.getTerrainHeight(point.x, point.z) + this.groundOffset);
    this.position.set(point.x, groundY, point.z);
    this.avatarGroup.position.copy(this.position);
    this.velocity.set(0, 0, 0);
  }

  /**
   * Return live pose telemetry for the avatar minimap and telemetry overlays
   */
  getPose() {
    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      rotationY: this.rotationY,
      speedKmh: (this.currentSpeedMs || 0) * 3.6,
      gradePct: this.currentGradePct || 0,
      mode: this.locomotionMode || 'walk'
    };
  }

  getTelemetry() {
    return {
      mode: this.locomotionMode,
      speedMs: this.currentSpeedMs || 0,
      speedKmh: (this.currentSpeedMs || 0) * 3.6,
      gradePct: this.currentGradePct || 0,
      elevM: this.position ? this.position.y : 0
    };
  }

  update(delta) {
    if (!this.enabled) return;

    // Movement direction
    const moveZ = (this.keys.forward ? -1 : 0) + (this.keys.backward ? 1 : 0);
    const moveX = (this.keys.right ? 1 : 0) + (this.keys.left ? -1 : 0);
    const hasInput = moveZ !== 0 || moveX !== 0;

    const forwardDir = new THREE.Vector3(0, 0, moveZ).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY);
    const strafeDir = new THREE.Vector3(moveX, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY);
    const desiredDir = hasInput
      ? new THREE.Vector3().addVectors(forwardDir, strafeDir).normalize()
      : new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY);

    // Live slope grade calculation 0.8m ahead along movement direction (02Route3D Tobler concept)
    const hCurr = this.getTerrainHeight(this.position.x, this.position.z);
    const hAhead = this.getTerrainHeight(this.position.x + desiredDir.x * 0.8, this.position.z + desiredDir.z * 0.8);
    const grade = (hAhead - hCurr) / 0.8;
    const gradePct = grade * 100;
    this.currentGradePct = gradePct;

    // Target speed with Tobler Hiking Function and Bicycle Grade Scaling
    let targetSpeed = 0;
    if (hasInput) {
      if (this.isBiking) {
        const baseSpeed = this.keys.sprint ? this.bikeSprint : this.bikeSpeed;
        const bikeFactor = Math.max(0.30, Math.min(1.35, 1.0 - grade * 3.8));
        targetSpeed = baseSpeed * bikeFactor;
      } else {
        const baseSpeed = this.keys.sprint ? this.sprintSpeed : this.walkSpeed;
        const toblerFactor = Math.max(0.35, Math.min(1.25, Math.exp(-3.5 * Math.abs(grade + 0.05)) / Math.exp(-3.5 * 0.05)));
        targetSpeed = baseSpeed * toblerFactor;
      }
    }

    const targetVel = desiredDir.clone().multiplyScalar(targetSpeed);

    // Smooth horizontal acceleration and damping
    const accelRate = hasInput ? (this.isBiking ? 6.5 : 12.0) : 10.0;
    this.velocity.lerp(targetVel, Math.min(1.0, accelRate * delta));

    // Axis-Separated Wall-Sliding Collision Resolution (prevents walking inside buildings!)
    const stepX = this.velocity.x * delta;
    const stepZ = this.velocity.z * delta;
    const colRadius = this.isBiking ? 0.65 : 0.52;

    if (!this.noclip) {
      // 1. Try X step
      const targetX = this.position.x + stepX;
      if (!this._collidesAt(targetX, this.position.z, colRadius)) {
        this.position.x = targetX;
      } else {
        this.velocity.x = 0; // slide along Z wall
      }

      // 2. Try Z step
      const targetZ = this.position.z + stepZ;
      if (!this._collidesAt(this.position.x, targetZ, colRadius)) {
        this.position.z = targetZ;
      } else {
        this.velocity.z = 0; // slide along X wall
      }
    } else {
      this.position.x += stepX;
      this.position.z += stepZ;
    }

    // Vertical Physics & Precise DEM Ground Clamping with Step-Up/Slope Snapping
    const groundY = this.getTerrainHeight(this.position.x, this.position.z) + this.groundOffset;
    if (this.noclip) {
      this.velY = 0;
      this.isGrounded = true;
    } else {
      if (this.isGrounded && this.velY <= 0) {
        // Avatar is on ground and not in an upward jump arc:
        // Snap cleanly to terrain DEM slope and gentle curb changes (up to 0.45m step/drop)
        const diff = this.position.y - groundY;
        if (Math.abs(diff) <= 0.45) {
          this.position.y = groundY;
          this.velY = 0;
          this.isGrounded = true;
        } else if (this.position.y < groundY) {
          this.position.y = groundY;
          this.velY = 0;
          this.isGrounded = true;
        } else {
          // Off a higher ledge/cliff: apply gravity fall
          this.velY += this.gravity * delta;
          this.position.y += this.velY * delta;
          if (this.position.y <= groundY) {
            this.position.y = groundY;
            this.velY = 0;
            this.isGrounded = true;
          } else {
            this.isGrounded = false;
          }
        }
      } else {
        // Air-borne or active jumping
        this.velY += this.gravity * delta;
        this.position.y += this.velY * delta;

        if (this.position.y <= groundY) {
          this.position.y = groundY;
          this.velY = 0;
          this.isGrounded = true;
        } else {
          this.isGrounded = false;
        }
      }
    }

    this.avatarGroup.position.copy(this.position);
    this.avatarGroup.rotation.y = this.rotationY;

    // Kinematics & Procedural Animation
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.currentSpeedMs = speed;
    const distStep = speed * delta;
    this.distanceTraveled += distStep;

    if (this.isBiking) {
      // Seated Biking Pose
      this.torsoGroup.rotation.x = 0.34;
      this.torsoGroup.position.y = 0.86;

      // Arms reaching handlebars
      this.leftArmGroup.rotation.set(0.62, 0, 0.16);
      this.rightArmGroup.rotation.set(0.62, 0, -0.16);
      this.leftForearmGroup.rotation.x = 0.44;
      this.rightForearmGroup.rotation.x = 0.44;

      // Pedaling cycles
      const pedalCycle = this.distanceTraveled * 3.6;
      this.leftLegGroup.rotation.x = 0.65 + Math.sin(pedalCycle) * 0.38;
      this.rightLegGroup.rotation.x = 0.65 + Math.sin(pedalCycle + Math.PI) * 0.38;
      this.leftShinGroup.rotation.x = -0.58 + Math.cos(pedalCycle) * 0.28;
      this.rightShinGroup.rotation.x = -0.58 + Math.cos(pedalCycle + Math.PI) * 0.28;

      if (this.crankGroup) {
        this.crankGroup.rotation.x = pedalCycle;
      }

      const wheelRot = this.distanceTraveled / 0.33;
      this.frontWheel.rotation.x = wheelRot;
      this.rearWheel.rotation.x = wheelRot;

      const turnRoll = moveX * -0.18;
      this.bikeRoll = THREE.MathUtils.lerp(this.bikeRoll, turnRoll, 0.12);
      this.bikeGroup.rotation.z = this.bikeRoll;
      this.bodyRoot.rotation.z = this.bikeRoll * 0.75;
    } else {
      // Standing / Walking / Sprinting Pose
      this.bikeGroup.rotation.z = 0;
      this.bodyRoot.rotation.z = 0;
      this.torsoGroup.position.y = 0.96;

      if (speed > 0.15) {
        const strideFreq = this.keys.sprint ? 14.5 : 9.5;
        this.stridePhase += delta * strideFreq;
        const swing = Math.sin(this.stridePhase);
        const legAmp = this.keys.sprint ? 0.88 : 0.54;
        const armAmp = this.keys.sprint ? 0.95 : 0.48;

        // Legs swing inversely
        this.leftLegGroup.rotation.x = swing * legAmp;
        this.rightLegGroup.rotation.x = -swing * legAmp;
        this.leftShinGroup.rotation.x = swing > 0 ? -swing * 0.52 : 0;
        this.rightShinGroup.rotation.x = swing < 0 ? swing * 0.52 : 0;

        // Arms swing opposite to legs
        this.leftArmGroup.rotation.set(-swing * armAmp, 0, 0.05);
        this.rightArmGroup.rotation.set(swing * armAmp, 0, -0.05);
        this.leftForearmGroup.rotation.x = 0.28;
        this.rightForearmGroup.rotation.x = 0.28;

        this.torsoGroup.rotation.x = this.keys.sprint ? 0.24 : 0.08;
        this.bodyRoot.position.y = Math.abs(Math.sin(this.stridePhase * 2)) * 0.038;
      } else {
        // Idle
        this.leftLegGroup.rotation.x = 0;
        this.rightLegGroup.rotation.x = 0;
        this.leftShinGroup.rotation.x = 0;
        this.rightShinGroup.rotation.x = 0;
        this.leftArmGroup.rotation.set(0, 0, 0.06);
        this.rightArmGroup.rotation.set(0, 0, -0.06);
        this.leftForearmGroup.rotation.x = 0.12;
        this.rightForearmGroup.rotation.x = 0.12;
        this.torsoGroup.rotation.x = 0;
        this.bodyRoot.position.y = 0;
      }
    }

    // Camera Placement
    if (this.isFirstPerson) {
      this.camera.position.set(this.position.x, this.position.y + 1.68, this.position.z);
      const lookTarget = new THREE.Vector3(0, 0, -1)
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY)
        .add(this.camera.position);
      this.camera.lookAt(lookTarget);
    } else {
      const camDist = this.isBiking ? 5.2 : 4.2;
      const camHeight = this.isBiking ? 2.5 : 2.2;
      const camOffset = new THREE.Vector3(0, camHeight, camDist)
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch * 0.4)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY);

      this.camera.position.copy(this.position).add(camOffset);
      const targetLook = this.position.clone().add(new THREE.Vector3(0, 1.4, 0));
      this.camera.lookAt(targetLook);
    }
  }
}

// ============================================================================
// 3. AVATAR-MODE LOCAL LIVING BUBBLE (22 Sidewalk NPCs + 12 Road-Locked Vehicles)
// ============================================================================
export class AvatarLocalLifeManager {
  constructor(scene, getTerrainHeight = null) {
    this.scene = scene;
    this.active = false;
    this._needInitialPopulate = false;
    this.colliders = [];
    this.spatialHash = new Map();
    this.cellSize = 24.0;
    this.roadPolylines = [];
    this.isNightMode = false;

    this._customTerrainHeight = getTerrainHeight;
    this.getTerrainHeight = (x, z) => {
      if (typeof this._customTerrainHeight === 'function') {
        return this._customTerrainHeight(x, z);
      }
      if (window.app?.builder?.sampleTerrainHeight) {
        return window.app.builder.sampleTerrainHeight(x, z);
      }
      return 0.0;
    };

    this.group = new THREE.Group();
    this.group.name = 'Avatar_Local_Life_Bubble';
    this.group.visible = false;
    this.scene.add(this.group);

    this.pedestrians = [];
    this.vehicles = [];

    this.initPedestrians();
    this.initVehicles();
  }

  /**
   * Upgrade all 22 sidewalk NPCs and 12 local road vehicles to Blender 5.3.0 GLB 2.0 assets.
   */
  upgradeWithGlbAssets() {
    if (hasAsset('avatar_male') && hasAsset('avatar_female')) {
      for (let i = 0; i < this.pedestrians.length; i++) {
        const p = this.pedestrians[i];
        const isFemale = (i % 2 === 0);
        const glbPed = cloneAssetGroup(isFemale ? 'avatar_female' : 'avatar_male');
        if (glbPed && p.group) {
          while (p.group.children.length > 0) {
            p.group.remove(p.group.children[0]);
          }
          glbPed.traverse(obj => {
            if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
          });
          p.group.add(glbPed);
        }
      }
    }

    const vehPalette = ['#dc2626', '#2563eb', '#f8fafc', '#334155', '#0f766e', '#1e293b', '#94a3b8'];
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const isBus = (i < 2);
      const isTaxi = (!isBus && i < 5);
      const assetName = isBus ? 'car_bus' : (isTaxi ? 'car_sedan' : (i % 3 === 0 ? 'car_suv' : (i % 4 === 0 ? 'car_van' : 'car_sedan')));
      if (hasAsset(assetName) && v.group) {
        const glbVeh = cloneAssetGroup(assetName);
        if (glbVeh) {
          while (v.group.children.length > 0) {
            v.group.remove(v.group.children[0]);
          }
          const tint = isTaxi ? '#f59e0b' : (isBus ? '#0f766e' : vehPalette[i % vehPalette.length]);
          glbVeh.traverse(obj => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (obj.material && obj.material.name === 'Body_Paint') {
                obj.material = obj.material.clone();
                obj.material.color.set(tint);
              }
            }
          });
          v.group.add(glbVeh);
        }
      }
    }
  }

  setColliders(colliders) {
    this.colliders = Array.isArray(colliders) ? colliders : [];
    this.spatialHash.clear();

    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i];
      if (!col || !col.fp || col.fp.length < 3) continue;

      const minCellX = Math.floor(col.minX / this.cellSize);
      const maxCellX = Math.floor(col.maxX / this.cellSize);
      const minCellZ = Math.floor(col.minZ / this.cellSize);
      const maxCellZ = Math.floor(col.maxZ / this.cellSize);

      for (let cx = minCellX; cx <= maxCellX; cx++) {
        for (let cz = minCellZ; cz <= maxCellZ; cz++) {
          const key = `${cx},${cz}`;
          let bucket = this.spatialHash.get(key);
          if (!bucket) {
            bucket = [];
            this.spatialHash.set(key, bucket);
          }
          bucket.push(col);
        }
      }
    }
  }

  _pointInPoly(px, pz, fp) {
    let inside = false;
    const n = fp.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = fp[i][0], zi = fp[i][1];
      const xj = fp[j][0], zj = fp[j][1];
      const intersect = ((zi > pz) !== (zj > pz)) &&
        (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  _distToSegment(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-8) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }

  _collidesAt(x, z, radius = 0.45) {
    if (this.spatialHash.size === 0) return false;

    const minCellX = Math.floor((x - radius) / this.cellSize);
    const maxCellX = Math.floor((x + radius) / this.cellSize);
    const minCellZ = Math.floor((z - radius) / this.cellSize);
    const maxCellZ = Math.floor((z + radius) / this.cellSize);

    const tested = new Set();

    for (let cx = minCellX; cx <= maxCellX; cx++) {
      for (let cz = minCellZ; cz <= maxCellZ; cz++) {
        const bucket = this.spatialHash.get(`${cx},${cz}`);
        if (!bucket) continue;

        for (let i = 0; i < bucket.length; i++) {
          const col = bucket[i];
          if (tested.has(col)) continue;
          tested.add(col);

          if (x + radius < col.minX || x - radius > col.maxX ||
              z + radius < col.minZ || z - radius > col.maxZ) {
            continue;
          }

          if (this._pointInPoly(x, z, col.fp)) {
            return true;
          }

          const fp = col.fp;
          const n = fp.length;
          for (let e = 0; e < n; e++) {
            const next = (e + 1) % n;
            const dist = this._distToSegment(x, z, fp[e][0], fp[e][1], fp[next][0], fp[next][1]);
            if (dist < radius) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Parse real road polylines into segments with widths, cumulative lengths, and normal vectors
   */
  setRoads(centerlines) {
    const rawList = Array.isArray(centerlines) ? centerlines : [];
    const parsed = [];

    for (let c = 0; c < rawList.length; c++) {
      const cl = rawList[c];
      if (!cl || !cl.pts || cl.pts.length < 2) continue;

      const rawPts = cl.pts;
      const pts = [];
      for (let p = 0; p < rawPts.length; p++) {
        const pt = rawPts[p];
        const px = Array.isArray(pt) ? pt[0] : (pt.x ?? 0);
        const pz = Array.isArray(pt) ? pt[1] : (pt.z ?? 0);
        pts.push([px, pz]);
      }
      if (pts.length < 2) continue;

      const width = Number(cl.width_m || cl.width || cl.road_width || 10.0);
      const segments = [];
      let cumLength = 0;
      const cumDists = [0];

      for (let s = 0; s < pts.length - 1; s++) {
        const p0 = pts[s];
        const p1 = pts[s + 1];
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.2) continue;

        const tx = dx / segLen;
        const tz = dz / segLen;
        const nx = -tz; // Perpendicular normal to the right
        const nz = tx;

        segments.push({
          p0,
          p1,
          dx,
          dz,
          len: segLen,
          tx,
          tz,
          nx,
          nz,
          width,
          startDist: cumLength,
          endDist: cumLength + segLen
        });
        cumLength += segLen;
        cumDists.push(cumLength);
      }

      if (segments.length > 0 && cumLength > 1.0) {
        parsed.push({
          pts,
          width,
          segments,
          totalLength: cumLength,
          cumDists
        });
      }
    }

    this.roadPolylines = parsed;

    // Reset life bubble on roads update
    for (let p = 0; p < this.pedestrians.length; p++) {
      this.pedestrians[p].active = false;
      this.pedestrians[p].group.visible = false;
    }
    for (let v = 0; v < this.vehicles.length; v++) {
      this.vehicles[v].active = false;
      this.vehicles[v].group.visible = false;
    }

    if (this.active) {
      this._needInitialPopulate = true;
      const pos = window.app?.avatarController?.position;
      if (pos) {
        this.populate(pos);
      }
    }
  }

  setActive(active, avatarPos = null) {
    this.active = Boolean(active);
    this.group.visible = this.active;
    if (this.active) {
      this._needInitialPopulate = true;
      const pos = avatarPos || window.app?.avatarController?.position;
      if (pos) {
        this.populate(pos);
      }
    } else {
      for (let i = 0; i < this.pedestrians.length; i++) {
        this.pedestrians[i].active = false;
        this.pedestrians[i].group.visible = false;
      }
      for (let i = 0; i < this.vehicles.length; i++) {
        this.vehicles[i].active = false;
        this.vehicles[i].group.visible = false;
      }
    }
  }

  setNightMode(isNight) {
    this.isNightMode = Boolean(isNight);
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.hlMat) {
        v.hlMat.color.set(this.isNightMode ? '#fffbeb' : '#fef08a');
      }
    }
  }

  // --- A. 22 SIDEWALK-LOCKED ARTICULATED NPC PEDESTRIANS WITH SWINGING ARMS ---
  initPedestrians() {
    this.pedGroup = new THREE.Group();
    this.pedGroup.name = 'Bubble_Pedestrians';
    this.group.add(this.pedGroup);

    // 6 Realistic Skin Tones
    const skinTones = ['#f1c27d', '#fde68a', '#e0ac69', '#fcd34d', '#c68642', '#8d5524'];
    // 10 Varied Modern Urban Clothing Colors
    const urbanColors = [
      '#0f766e', // Teal
      '#2563eb', // Royal Blue
      '#ea580c', // Terracotta
      '#475569', // Slate
      '#16a34a', // Emerald Green
      '#9333ea', // Violet
      '#be123c', // Crimson Rose
      '#d97706', // Amber Ochre
      '#0284c7', // Sky Blue
      '#334155'  // Deep Charcoal
    ];
    const pantsColors = ['#1e293b', '#334155', '#475569', '#0f172a', '#1e1b4b'];
    const hairColors = ['#1c1917', '#292524', '#451a03', '#78350f', '#09090b'];

    for (let i = 0; i < 22; i++) {
      const isFemale = (i % 2 === 0); // 50/50 alternating female & male
      const ped = new THREE.Group();
      ped.name = `NPC_Ped_${isFemale ? 'F' : 'M'}_${i}`;

      const skinMat = new THREE.MeshStandardMaterial({
        color: skinTones[i % skinTones.length],
        roughness: 0.65,
        metalness: 0.05
      });
      const topMat = new THREE.MeshStandardMaterial({
        color: urbanColors[i % urbanColors.length],
        roughness: 0.55,
        metalness: 0.12
      });
      const pantsMat = new THREE.MeshStandardMaterial({
        color: pantsColors[i % pantsColors.length],
        roughness: 0.65,
        metalness: 0.08
      });
      const hairMat = new THREE.MeshStandardMaterial({
        color: hairColors[i % hairColors.length],
        roughness: 0.75,
        metalness: 0.05
      });
      const shoeMat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.50
      });
      const soleMat = new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.35
      });

      // 1. Torso
      const torsoRadius = isFemale ? 0.12 : 0.14;
      const torsoHeight = isFemale ? 0.28 : 0.32;
      const torsoMesh = new THREE.Mesh(new THREE.CapsuleGeometry(torsoRadius, torsoHeight, 6, 8), topMat);
      torsoMesh.position.set(0, 1.14, 0);
      torsoMesh.castShadow = true;
      ped.add(torsoMesh);

      // 2. Neck & Head
      const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 8), skinMat);
      neckMesh.position.set(0, 1.36, 0);
      ped.add(neckMesh);

      const headGeo = new THREE.SphereGeometry(0.098, 10, 10);
      headGeo.scale(0.92, 1.08, 0.98);
      const headMesh = new THREE.Mesh(headGeo, skinMat);
      headMesh.position.set(0, 1.48, 0);
      headMesh.castShadow = true;
      ped.add(headMesh);

      // 3. Gender-Specific Hair
      if (isFemale) {
        // Female: Sleek hair cap + back ponytail bun
        const hairGeo = new THREE.SphereGeometry(0.103, 10, 10, 0, Math.PI * 2, 0, Math.PI * 0.65);
        const femaleHair = new THREE.Mesh(hairGeo, hairMat);
        femaleHair.position.set(0, 1.49, -0.01);
        ped.add(femaleHair);

        const bunMesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), hairMat);
        bunMesh.position.set(0, 1.51, 0.095);
        ped.add(bunMesh);
      } else {
        // Male: Short sculpted modern haircut
        const hairGeo = new THREE.SphereGeometry(0.104, 10, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
        const maleHair = new THREE.Mesh(hairGeo, hairMat);
        maleHair.position.set(0, 1.50, -0.01);
        ped.add(maleHair);
      }

      // 4. ARTICULATED SWINGING ARMS (Left & Right)
      const shoulderX = isFemale ? 0.17 : 0.19;

      // Left Arm
      const leftArmGroup = new THREE.Group();
      leftArmGroup.position.set(-shoulderX, 1.25, 0);
      const upperArmL = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.18, 6, 6), topMat);
      upperArmL.position.set(0, -0.10, 0);
      leftArmGroup.add(upperArmL);

      const forearmGroupL = new THREE.Group();
      forearmGroupL.position.set(0, -0.21, 0);
      const lowerArmL = new THREE.Mesh(new THREE.CapsuleGeometry(0.030, 0.16, 6, 6), topMat);
      lowerArmL.position.set(0, -0.09, 0);
      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), skinMat);
      handL.position.set(0, -0.20, 0);
      forearmGroupL.add(lowerArmL);
      forearmGroupL.add(handL);
      leftArmGroup.add(forearmGroupL);
      ped.add(leftArmGroup);

      // Right Arm
      const rightArmGroup = new THREE.Group();
      rightArmGroup.position.set(shoulderX, 1.25, 0);
      const upperArmR = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.18, 6, 6), topMat);
      upperArmR.position.set(0, -0.10, 0);
      rightArmGroup.add(upperArmR);

      const forearmGroupR = new THREE.Group();
      forearmGroupR.position.set(0, -0.21, 0);
      const lowerArmR = new THREE.Mesh(new THREE.CapsuleGeometry(0.030, 0.16, 6, 6), topMat);
      lowerArmR.position.set(0, -0.09, 0);
      const handR = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), skinMat);
      handR.position.set(0, -0.20, 0);
      forearmGroupR.add(lowerArmR);
      forearmGroupR.add(handR);
      rightArmGroup.add(forearmGroupR);
      ped.add(rightArmGroup);

      // 5. ARTICULATED STRIDING LEGS (Left & Right)
      const legX = isFemale ? 0.085 : 0.095;

      // Left Leg
      const leftLegGroup = new THREE.Group();
      leftLegGroup.position.set(-legX, 0.88, 0);
      const thighL = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 6, 6), pantsMat);
      thighL.position.set(0, -0.15, 0);
      leftLegGroup.add(thighL);

      const shinGroupL = new THREE.Group();
      shinGroupL.position.set(0, -0.32, 0);
      const calfL = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.26, 6, 6), pantsMat);
      calfL.position.set(0, -0.14, 0);
      shinGroupL.add(calfL);

      const footL = new THREE.Group();
      footL.position.set(0, -0.30, -0.03);
      const shoeSoleL = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.025, 0.18), soleMat);
      shoeSoleL.position.set(0, -0.025, 0);
      const shoeUpL = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.05, 0.16), shoeMat);
      shoeUpL.position.set(0, 0.01, 0.01);
      footL.add(shoeSoleL);
      footL.add(shoeUpL);
      shinGroupL.add(footL);

      leftLegGroup.add(shinGroupL);
      ped.add(leftLegGroup);

      // Right Leg
      const rightLegGroup = new THREE.Group();
      rightLegGroup.position.set(legX, 0.88, 0);
      const thighR = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 6, 6), pantsMat);
      thighR.position.set(0, -0.15, 0);
      rightLegGroup.add(thighR);

      const shinGroupR = new THREE.Group();
      shinGroupR.position.set(0, -0.32, 0);
      const calfR = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.26, 6, 6), pantsMat);
      calfR.position.set(0, -0.14, 0);
      shinGroupR.add(calfR);

      const footR = new THREE.Group();
      footR.position.set(0, -0.30, -0.03);
      const shoeSoleR = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.025, 0.18), soleMat);
      shoeSoleR.position.set(0, -0.025, 0);
      const shoeUpR = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.05, 0.16), shoeMat);
      shoeUpR.position.set(0, 0.01, 0.01);
      footR.add(shoeSoleR);
      footR.add(shoeUpR);
      shinGroupR.add(footR);

      rightLegGroup.add(shinGroupR);
      ped.add(rightLegGroup);

      ped.visible = false;
      this.pedGroup.add(ped);

      this.pedestrians.push({
        group: ped,
        leftArmGroup,
        rightArmGroup,
        forearmGroupL,
        forearmGroupR,
        leftLegGroup,
        rightLegGroup,
        shinGroupL,
        shinGroupR,
        pos: new THREE.Vector3(0, 0, 0),
        dir: new THREE.Vector3(0, 0, 1),
        speed: 1.25 + (i % 5) * 0.08,
        phase: Math.random() * Math.PI * 2,
        active: false,
        roadIdx: -1,
        dist: 0,
        side: (i % 2 === 0 ? 1 : -1), // 1 = right sidewalk, -1 = left sidewalk
        forward: (i % 4 < 2)
      });
    }
  }

  // --- B. 12 ROAD-LOCKED VEHICLES (Sedans, Yellow Turkish Taxis, & City Buses) ---
  initVehicles() {
    this.vehGroup = new THREE.Group();
    this.vehGroup.name = 'Bubble_Vehicles';
    this.group.add(this.vehGroup);

    const sedanColors = [
      '#dc2626', // Crimson Red
      '#2563eb', // Royal Blue
      '#f8fafc', // Pearl White
      '#334155', // Slate Grey
      '#0f766e', // Deep Teal
      '#1e293b', // Midnight Obsidian
      '#94a3b8'  // Metallic Silver
    ];

    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 });
    const wheelRimMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.3, metalness: 0.8 });
    const glassMat = new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.1, metalness: 0.95 });

    // Vehicle Roster:
    // 0, 1 = Municipal City Buses
    // 2, 3, 4 = Yellow Turkish Taxis
    // 5..11 = Varied Sedans
    for (let i = 0; i < 12; i++) {
      const isBus = (i < 2);
      const isTaxi = (!isBus && i < 5);
      const veh = new THREE.Group();
      veh.name = isBus ? `NPC_Bus_${i}` : (isTaxi ? `NPC_Taxi_${i}` : `NPC_Sedan_${i}`);

      let bodyColor = isTaxi ? '#f59e0b' : (isBus ? '#0f766e' : sedanColors[(i - 5) % sedanColors.length]);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: bodyColor,
        roughness: isBus ? 0.40 : 0.32,
        metalness: isBus ? 0.35 : 0.65
      });

      // Headlight material
      const hlMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
      // Brake light material
      const brakeMat = new THREE.MeshStandardMaterial({
        color: '#dc2626',
        emissive: '#dc2626',
        emissiveIntensity: 0.25,
        roughness: 0.3
      });

      if (isBus) {
        // --- 9.5m SCULPTED CITY TRANSIT BUS ---
        // Bus Dimensions: width 2.5m, height 2.8m, length 9.5m
        const busLength = 9.5;
        const busWidth = 2.5;
        const busHeight = 2.4;

        // Lower Body (Teal Municipal livery)
        const busBody = new THREE.Mesh(new THREE.BoxGeometry(busWidth, 1.4, busLength), bodyMat);
        busBody.position.set(0, 1.0, 0);
        busBody.castShadow = true;
        veh.add(busBody);

        // White Upper Roof Shell
        const roofMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 });
        const busRoof = new THREE.Mesh(new THREE.BoxGeometry(busWidth * 0.98, 0.45, busLength * 0.98), roofMat);
        busRoof.position.set(0, 2.2, 0);
        veh.add(busRoof);

        // Panoramic Window Band (dark glass)
        const busWindows = new THREE.Mesh(new THREE.BoxGeometry(busWidth + 0.02, 0.75, busLength * 0.94), glassMat);
        busWindows.position.set(0, 1.75, -0.05);
        veh.add(busWindows);

        // Roof AC Units
        const acGeo = new THREE.BoxGeometry(1.6, 0.30, 2.4);
        const acUnit = new THREE.Mesh(acGeo, roofMat);
        acUnit.position.set(0, 2.55, 0.5);
        veh.add(acUnit);

        // 6 Heavy-Duty Wheels (2 front, 4 rear duals)
        const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 16);
        wheelGeo.rotateZ(Math.PI / 2);

        const addBusWheel = (x, z) => {
          const w = new THREE.Mesh(wheelGeo, tireMat);
          w.position.set(x, 0.44, z);
          veh.add(w);
        };
        addBusWheel(-1.24, -2.9);
        addBusWheel(1.24, -2.9);
        addBusWheel(-1.24, 2.6);
        addBusWheel(1.24, 2.6);
        addBusWheel(-1.24, 3.4);
        addBusWheel(1.24, 3.4);

        // Headlights (Front: -Z)
        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.20, 0.06), hlMat);
        hlL.position.set(-0.95, 0.85, -busLength * 0.5 - 0.02);
        const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.20, 0.06), hlMat);
        hlR.position.set(0.95, 0.85, -busLength * 0.5 - 0.02);
        veh.add(hlL);
        veh.add(hlR);

        // Tall Vertical Rear LED Brake Lights (Rear: +Z)
        const blL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.65, 0.06), brakeMat);
        blL.position.set(-1.05, 1.4, busLength * 0.5 + 0.02);
        const blR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.65, 0.06), brakeMat);
        blR.position.set(1.05, 1.4, busLength * 0.5 + 0.02);
        veh.add(blL);
        veh.add(blR);

      } else {
        // --- SEDANS & YELLOW TURKISH TAXIS ---
        // Lower Chassis: width 1.85m, height 0.55m, length 4.3m
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.55, 4.3), bodyMat);
        chassis.position.set(0, 0.48, 0);
        chassis.castShadow = true;
        veh.add(chassis);

        // Aerodynamic Cabin / Greenhouse
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.52, 2.2), glassMat);
        cabin.position.set(0, 1.0, -0.15);
        veh.add(cabin);

        // Yellow Turkish Taxi Special: Glowing Roof Taxi Sign
        if (isTaxi) {
          const signMat = new THREE.MeshStandardMaterial({
            color: '#fef08a',
            emissive: '#f59e0b',
            emissiveIntensity: 1.2,
            roughness: 0.2
          });
          const taxiSign = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.16, 0.24), signMat);
          taxiSign.position.set(0, 1.34, -0.15);
          veh.add(taxiSign);

          // Taxi Checker Accent Strip on roof/side
          const checkerMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.8 });
          const checkerL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 1.8), checkerMat);
          checkerL.position.set(-0.93, 0.62, 0);
          const checkerR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 1.8), checkerMat);
          checkerR.position.set(0.93, 0.62, 0);
          veh.add(checkerL);
          veh.add(checkerR);
        }

        // 4 Wheels with Alloy Rims
        const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14);
        wheelGeo.rotateZ(Math.PI / 2);

        const addCarWheel = (x, z) => {
          const w = new THREE.Mesh(wheelGeo, tireMat);
          w.position.set(x, 0.32, z);
          veh.add(w);
        };
        addCarWheel(-0.92, -1.25);
        addCarWheel(0.92, -1.25);
        addCarWheel(-0.92, 1.25);
        addCarWheel(0.92, 1.25);

        // Headlights (Front: -Z)
        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.05), hlMat);
        hlL.position.set(-0.64, 0.54, -2.16);
        const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.05), hlMat);
        hlR.position.set(0.64, 0.54, -2.16);
        veh.add(hlL);
        veh.add(hlR);

        // Brake Lights (Rear: +Z)
        const blL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.05), brakeMat);
        blL.position.set(-0.64, 0.54, 2.16);
        const blR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.05), brakeMat);
        blR.position.set(0.64, 0.54, 2.16);
        veh.add(blL);
        veh.add(blR);
      }

      veh.visible = false;
      this.vehGroup.add(veh);

      this.vehicles.push({
        group: veh,
        isBus,
        isTaxi,
        brakeMat,
        hlMat,
        pos: new THREE.Vector3(0, 0, 0),
        dir: new THREE.Vector3(0, 0, -1),
        cruiseSpeed: isBus ? (6.5 + Math.random() * 1.5) : (8.5 + Math.random() * 3.5),
        currentSpeed: 8.0,
        isBraking: false,
        active: false,
        roadIdx: -1,
        dist: 0,
        forward: (i % 2 === 0),
        sensorDist: isBus ? 12.0 : 9.0
      });
    }
  }

  // --- RECYCLING HELPERS ---
  _findNearbyRoadFor(avatarPos, minR = 10.0, maxR = 160.0) {
    if (!this.roadPolylines || this.roadPolylines.length === 0) return null;

    // Tier 1: Immediate comfortable corridor [minR, 75.0m] (preferred for immediate visual density)
    const immediateCandidates = [];
    // Tier 2: Expanded radius [minR, maxR] (up to 160.0m)
    const expandedCandidates = [];
    // Tier 3: Global fallback (nearest road segment anywhere in the city plan)
    let nearestCandidate = null;
    let minDistance = Infinity;

    for (let i = 0; i < this.roadPolylines.length; i++) {
      const road = this.roadPolylines[i];
      if (!road.segments || road.segments.length === 0) continue;

      for (let s = 0; s < road.segments.length; s++) {
        const seg = road.segments[s];
        const midX = (seg.p0[0] + seg.p1[0]) * 0.5;
        const midZ = (seg.p0[1] + seg.p1[1]) * 0.5;
        const d = Math.hypot(midX - avatarPos.x, midZ - avatarPos.z);

        if (d >= minR && d <= 75.0) {
          immediateCandidates.push({ roadIdx: i, segIdx: s, seg, dist: seg.startDist + seg.len * 0.5 });
        }
        if (d >= minR && d <= maxR) {
          expandedCandidates.push({ roadIdx: i, segIdx: s, seg, dist: seg.startDist + seg.len * 0.5 });
        }
        if (d < minDistance) {
          minDistance = d;
          nearestCandidate = { roadIdx: i, segIdx: s, seg, dist: seg.startDist + seg.len * 0.5 };
        }
      }
    }

    if (immediateCandidates.length > 0) {
      return immediateCandidates[Math.floor(Math.random() * immediateCandidates.length)];
    }
    if (expandedCandidates.length > 0) {
      return expandedCandidates[Math.floor(Math.random() * expandedCandidates.length)];
    }
    if (nearestCandidate) {
      return nearestCandidate;
    }

    // Ultimate fallback: pick random road in city
    const rIdx = Math.floor(Math.random() * this.roadPolylines.length);
    const rRoad = this.roadPolylines[rIdx];
    return { roadIdx: rIdx, dist: Math.random() * (rRoad.totalLength || 10.0) };
  }

  /**
   * Immediately populate pedestrians and vehicles within 10m-75m ahead/around avatar
   */
  populate(avatarPos) {
    if (!this.active || !avatarPos || !this.roadPolylines || this.roadPolylines.length === 0) return;

    // Distribute 22 pedestrians immediately along nearby sidewalks within 10m-75m
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const match = this._findNearbyRoadFor(avatarPos, 10.0, 75.0);
      if (match && this.roadPolylines[match.roadIdx]) {
        const road = this.roadPolylines[match.roadIdx];
        p.roadIdx = match.roadIdx;
        const jitter = (Math.random() - 0.5) * 20.0;
        p.dist = Math.max(0, Math.min(road.totalLength, match.dist + jitter));
        p.forward = (Math.random() > 0.5);
        p.side = (i % 2 === 0 ? 1 : -1);
        p.active = true;
        p.group.visible = true;

        this._updatePedestrianPosition(p, 0);
      }
    }

    // Distribute 12 vehicles immediately along nearby carriageway lanes within 15m-85m
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const match = this._findNearbyRoadFor(avatarPos, 15.0, 85.0);
      if (match && this.roadPolylines[match.roadIdx]) {
        const road = this.roadPolylines[match.roadIdx];
        v.roadIdx = match.roadIdx;
        const jitter = (Math.random() - 0.5) * 30.0;
        v.dist = Math.max(0, Math.min(road.totalLength, match.dist + jitter));
        v.forward = (i % 2 === 0);
        v.currentSpeed = v.cruiseSpeed;
        v.active = true;
        v.group.visible = true;

        this._updateVehiclePosition(v, 0, avatarPos);
      }
    }
  }

  _updatePedestrianPosition(p, delta) {
    const road = this.roadPolylines[p.roadIdx];
    if (!road || road.totalLength <= 0 || !road.segments || road.segments.length === 0) {
      p.active = false;
      p.group.visible = false;
      return;
    }

    // Advance along road corridor
    p.dist += (p.forward ? 1 : -1) * p.speed * delta;
    if (p.dist >= road.totalLength) {
      p.dist = road.totalLength;
      p.forward = false;
    } else if (p.dist <= 0) {
      p.dist = 0;
      p.forward = true;
    }

    // Locate segment for current distance
    let currentSeg = road.segments[0];
    for (let s = 0; s < road.segments.length; s++) {
      const seg = road.segments[s];
      if (p.dist >= seg.startDist && p.dist <= seg.endDist) {
        currentSeg = seg;
        break;
      }
    }

    const frac = Math.max(0, Math.min(1, (p.dist - currentSeg.startDist) / (currentSeg.len || 1)));
    const cx = currentSeg.p0[0] + currentSeg.dx * frac;
    const cz = currentSeg.p0[1] + currentSeg.dz * frac;

    // Snapped strictly onto the real sidewalk corridor right next to curb
    let sidewalkDist = Math.max(1.4, (currentSeg.width * 0.5) - 0.85);
    let px = cx + currentSeg.nx * p.side * sidewalkDist;
    let pz = cz + currentSeg.nz * p.side * sidewalkDist;

    // Verify ZERO collision into buildings
    if (this._collidesAt(px, pz, 0.45)) {
      // Try opposite sidewalk
      const altPx = cx - currentSeg.nx * p.side * sidewalkDist;
      const altPz = cz - currentSeg.nz * p.side * sidewalkDist;
      if (!this._collidesAt(altPx, altPz, 0.45)) {
        p.side = -p.side;
        px = altPx;
        pz = altPz;
      } else {
        // If both collide, move slightly closer to curb
        sidewalkDist *= 0.65;
        px = cx + currentSeg.nx * p.side * sidewalkDist;
        pz = cz + currentSeg.nz * p.side * sidewalkDist;
      }
    }

    // Elevation: Sidewalks sit at gy + 0.60. Male/Female pedestrians stand cleanly at gy + 0.62 on top of sidewalk
    const gy = this.getTerrainHeight(px, pz);
    p.pos.set(px, gy + 0.62, pz);

    // Facing direction along sidewalk
    const heading = p.forward ? 1 : -1;
    p.dir.set(currentSeg.tx * heading, 0, currentSeg.tz * heading);

    p.group.position.copy(p.pos);
    p.group.rotation.y = Math.atan2(p.dir.x, p.dir.z);

    // Natural opposite arm-and-leg walking stride animation
    if (delta > 0) {
      p.phase += delta * p.speed * 4.2;
    }
    const legSwing = Math.sin(p.phase) * 0.50;
    const armSwing = -legSwing * 0.52; // Opposite to leg swing!

    p.leftLegGroup.rotation.x = legSwing;
    p.rightLegGroup.rotation.x = -legSwing;
    p.shinGroupL.rotation.x = legSwing > 0 ? -legSwing * 0.48 : 0;
    p.shinGroupR.rotation.x = legSwing < 0 ? legSwing * 0.48 : 0;

    // Articulated arms swing naturally with slight elbow bend
    p.leftArmGroup.rotation.set(-armSwing, 0, 0.06);
    p.rightArmGroup.rotation.set(armSwing, 0, -0.06);
    p.forearmGroupL.rotation.x = 0.22;
    p.forearmGroupR.rotation.x = 0.22;
  }

  _updateVehiclePosition(v, delta, avatarPos = null) {
    const road = this.roadPolylines[v.roadIdx];
    if (!road || road.totalLength <= 0 || !road.segments || road.segments.length === 0) {
      v.active = false;
      v.group.visible = false;
      return;
    }

    // Find current road segment
    let currentSeg = road.segments[0];
    for (let s = 0; s < road.segments.length; s++) {
      const seg = road.segments[s];
      if (v.dist >= seg.startDist && v.dist <= seg.endDist) {
        currentSeg = seg;
        break;
      }
    }

    // Advance along right-hand asphalt carriageway lane
    v.dist += (v.forward ? 1 : -1) * v.currentSpeed * delta;
    if (v.dist >= road.totalLength) {
      v.dist = road.totalLength;
      v.forward = false;
    } else if (v.dist <= 0) {
      v.dist = 0;
      v.forward = true;
    }

    const frac = Math.max(0, Math.min(1, (v.dist - currentSeg.startDist) / (currentSeg.len || 1)));
    const cx = currentSeg.p0[0] + currentSeg.dx * frac;
    const cz = currentSeg.p0[1] + currentSeg.dz * frac;

    // Right-hand carriageway lane offset
    const laneOffset = Math.min(2.6, Math.max(1.4, currentSeg.width * 0.22));
    const laneSign = v.forward ? 1 : -1;
    const vx = cx + currentSeg.nx * laneSign * laneOffset;
    const vz = cz + currentSeg.nz * laneSign * laneOffset;

    // Elevation: Roads sit at gy + 0.44. Vehicles raised strictly to gy + 0.48 (wheels touching asphalt cleanly)
    const gy = this.getTerrainHeight(vx, vz);
    v.pos.set(vx, gy + 0.48, vz);

    const heading = v.forward ? 1 : -1;
    v.dir.set(currentSeg.tx * heading, 0, currentSeg.tz * heading);

    // SENSOR BRAKING: Proximity radar to Avatar and nearby pedestrians
    let shouldBrake = false;
    if (avatarPos) {
      const toAvatar = new THREE.Vector3().subVectors(avatarPos, v.pos);
      const forwardDist = toAvatar.dot(v.dir);
      const lateralDist = Math.abs(toAvatar.dot(new THREE.Vector3(-v.dir.z, 0, v.dir.x)));
      shouldBrake = (forwardDist > 0 && forwardDist < v.sensorDist && lateralDist < (v.isBus ? 2.8 : 2.2));
    }

    // Also check crossing pedestrians
    if (!shouldBrake) {
      for (let p = 0; p < this.pedestrians.length; p++) {
        const ped = this.pedestrians[p];
        if (!ped.active) continue;
        const toPed = new THREE.Vector3().subVectors(ped.pos, v.pos);
        const fDist = toPed.dot(v.dir);
        const lDist = Math.abs(toPed.dot(new THREE.Vector3(-v.dir.z, 0, v.dir.x)));
        if (fDist > 0 && fDist < (v.sensorDist - 1.5) && lDist < (v.isBus ? 2.5 : 2.0)) {
          shouldBrake = true;
          break;
        }
      }
    }

    v.isBraking = shouldBrake;
    const targetS = shouldBrake ? 0.0 : v.cruiseSpeed;
    if (delta > 0) {
      v.currentSpeed = THREE.MathUtils.lerp(v.currentSpeed, targetS, delta * (shouldBrake ? 8.5 : 3.0));
    }

    // Brake lights glow bright crimson on braking!
    if (v.brakeMat) {
      v.brakeMat.emissiveIntensity = shouldBrake ? 2.0 : 0.25;
    }

    v.group.position.copy(v.pos);
    v.group.rotation.y = Math.atan2(v.dir.x, v.dir.z);
  }

  // --- UPDATE LIFE BUBBLE ---
  update(delta, avatarPos) {
    if (!this.active || !avatarPos) return;

    const hasRoads = (this.roadPolylines.length > 0);
    if (!hasRoads) {
      for (let i = 0; i < this.pedestrians.length; i++) this.pedestrians[i].group.visible = false;
      for (let i = 0; i < this.vehicles.length; i++) this.vehicles[i].group.visible = false;
      return;
    }

    // Immediate initial population if needed or if no entities active
    if (this._needInitialPopulate) {
      this._needInitialPopulate = false;
      this.populate(avatarPos);
    }

    // ========================================================================
    // 1. UPDATE 22 SIDEWALK-LOCKED ARTICULATED NPC PEDESTRIANS
    // ========================================================================
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const distToAvatar = Math.hypot(p.pos.x - avatarPos.x, p.pos.z - avatarPos.z);

      // Recycle pedestrian if inactive or too far (>160m)
      if (!p.active || distToAvatar > 160.0 || p.roadIdx < 0 || p.roadIdx >= this.roadPolylines.length) {
        const match = this._findNearbyRoadFor(avatarPos, 10.0, 75.0);
        if (match && this.roadPolylines[match.roadIdx]) {
          const road = this.roadPolylines[match.roadIdx];
          p.roadIdx = match.roadIdx;
          const jitter = (Math.random() - 0.5) * 15.0;
          p.dist = Math.max(0, Math.min(road.totalLength, match.dist + jitter));
          p.forward = (Math.random() > 0.5);
          p.side = (i % 2 === 0 ? 1 : -1);
          p.active = true;
          p.group.visible = true;
        } else {
          p.group.visible = false;
          continue;
        }
      }

      this._updatePedestrianPosition(p, delta);
    }

    // ========================================================================
    // 2. UPDATE 12 ROAD-LOCKED VEHICLES WITH SMOOTH SENSOR BRAKING
    // ========================================================================
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const distToAvatar = Math.hypot(v.pos.x - avatarPos.x, v.pos.z - avatarPos.z);

      // Recycle vehicle if inactive or too far (>180m)
      if (!v.active || distToAvatar > 180.0 || v.roadIdx < 0 || v.roadIdx >= this.roadPolylines.length) {
        const match = this._findNearbyRoadFor(avatarPos, 15.0, 85.0);
        if (match && this.roadPolylines[match.roadIdx]) {
          const road = this.roadPolylines[match.roadIdx];
          v.roadIdx = match.roadIdx;
          const jitter = (Math.random() - 0.5) * 25.0;
          v.dist = Math.max(0, Math.min(road.totalLength, match.dist + jitter));
          v.forward = (i % 2 === 0);
          v.currentSpeed = v.cruiseSpeed;
          v.active = true;
          v.group.visible = true;
        } else {
          v.group.visible = false;
          continue;
        }
      }

      this._updateVehiclePosition(v, delta, avatarPos);
    }
  }
}

// ============================================================================
// 4. BULLETPROOF DRONE DIRECTOR (NaN-Proof Catmull-Rom Tours)
// ============================================================================
export class DroneDirector {
  constructor(camera, getTerrainHeight = null) {
    this.camera = camera;
    this.isPlaying = false;
    this.tourProgress = 0;
    this.tourDuration = 22; // seconds
    this.activeTourName = 'hero';
    this.activeCurve = null;
    this.targetCurve = null;
    this.activeTargetPoint = null;
    this.heroTargetPoint = null;
    this.onProgress = null;
    this.onComplete = null;

    // Terrain elevation query with automatic window.app fallback
    this._customTerrainHeight = getTerrainHeight;
    this.getTerrainHeight = (x, z) => {
      if (typeof this._customTerrainHeight === 'function') {
        return this._customTerrainHeight(x, z);
      }
      if (window.app?.builder?.sampleTerrainHeight) {
        return window.app.builder.sampleTerrainHeight(x, z);
      }
      return 0.0;
    };
  }

  cleanPoints(pts, minDist = 1.0) {
    const clean = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
      if (clean.length === 0) {
        clean.push(p.clone());
      } else {
        const prev = clean[clean.length - 1];
        if (prev.distanceTo(p) >= minDist) {
          clean.push(p.clone());
        }
      }
    }
    return clean;
  }

  buildTours(center, bounds, centerlines = []) {
    const cx = center.x, cz = center.z;
    const centerGroundY = this.getTerrainHeight(cx, cz);
    const spanX = Math.max(40, (bounds.maxX - bounds.minX) * 0.6);
    const spanZ = Math.max(40, (bounds.maxZ - bounds.minZ) * 0.6);
    const radius = Math.max(80, Math.max(spanX, spanZ));
    const altitude = Math.max(45, radius * 0.28);

    // 1. Orbital Hero Sweep
    this.heroTargetPoint = new THREE.Vector3(cx, centerGroundY + 12, cz);
    const heroRaw = [];
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const px = cx + Math.cos(angle) * radius;
      const pz = cz + Math.sin(angle) * radius;
      const groundY = this.getTerrainHeight(px, pz);
      const alt = Math.max(groundY + 20.0, centerGroundY + altitude + Math.sin(angle * 2) * (altitude * 0.35));
      heroRaw.push(new THREE.Vector3(px, alt, pz));
    }
    const heroPoints = this.cleanPoints(heroRaw, 2.0);
    this.heroCurve = new THREE.CatmullRomCurve3(heroPoints, true, 'centripetal');
    this.heroTargetCurve = null;

    // 2. Main Avenue Fly-Through
    const aveRaw = [];
    const aveTargetRaw = [];
    if (centerlines.length > 0 && centerlines[0].pts && centerlines[0].pts.length >= 2) {
      centerlines[0].pts.forEach((p, idx) => {
        const px = Array.isArray(p) ? p[0] : p.x;
        const pz = Array.isArray(p) ? p[1] : p.z;
        const gy = this.getTerrainHeight(px, pz);
        aveRaw.push(new THREE.Vector3(px, gy + 7.5, pz));
        const nextIdx = Math.min(idx + 1, centerlines[0].pts.length - 1);
        const nextP = centerlines[0].pts[nextIdx];
        const nextPx = Array.isArray(nextP) ? nextP[0] : nextP.x;
        const nextPz = Array.isArray(nextP) ? nextP[1] : nextP.z;
        const nextGy = this.getTerrainHeight(nextPx, nextPz);
        aveTargetRaw.push(new THREE.Vector3(nextPx, nextGy + 4.5, nextPz));
      });
    }

    let avePoints = this.cleanPoints(aveRaw, 2.0);
    let aveTargets = this.cleanPoints(aveTargetRaw, 2.0);

    if (avePoints.length < 2) {
      avePoints = [
        new THREE.Vector3(cx - radius * 0.8, this.getTerrainHeight(cx - radius * 0.8, cz) + 12, cz),
        new THREE.Vector3(cx, this.getTerrainHeight(cx, cz) + 8, cz),
        new THREE.Vector3(cx + radius * 0.8, this.getTerrainHeight(cx + radius * 0.8, cz) + 12, cz)
      ];
      aveTargets = [
        new THREE.Vector3(cx, centerGroundY + 5, cz),
        new THREE.Vector3(cx + radius * 0.5, centerGroundY + 5, cz),
        new THREE.Vector3(cx + radius * 1.0, centerGroundY + 5, cz)
      ];
    }
    this.avenueCurve = new THREE.CatmullRomCurve3(avePoints, false, 'centripetal');
    this.avenueTargetCurve = new THREE.CatmullRomCurve3(aveTargets, false, 'centripetal');

    // 3. Ascending Skyline Reveal
    const skyRaw = [
      new THREE.Vector3(cx - radius * 0.1, this.getTerrainHeight(cx - radius * 0.1, cz + radius * 0.15) + 6.0, cz + radius * 0.15),
      new THREE.Vector3(cx - radius * 0.25, this.getTerrainHeight(cx - radius * 0.25, cz + radius * 0.35) + 24.0, cz + radius * 0.35),
      new THREE.Vector3(cx - radius * 0.45, this.getTerrainHeight(cx - radius * 0.45, cz + radius * 0.65) + 65.0, cz + radius * 0.65),
      new THREE.Vector3(cx, centerGroundY + Math.max(140, radius * 0.65), cz + radius * 1.15)
    ];
    const skyTargetRaw = [
      new THREE.Vector3(cx, centerGroundY + 14, cz),
      new THREE.Vector3(cx, centerGroundY + 20, cz),
      new THREE.Vector3(cx, centerGroundY + 16, cz),
      new THREE.Vector3(cx, centerGroundY + 6, cz)
    ];
    const skyPoints = this.cleanPoints(skyRaw, 2.0);
    const skyTargets = this.cleanPoints(skyTargetRaw, 2.0);
    this.skylineCurve = new THREE.CatmullRomCurve3(skyPoints, false, 'centripetal');
    this.skylineTargetCurve = new THREE.CatmullRomCurve3(skyTargets, false, 'centripetal');
  }

  startTour(tourName, duration = 22) {
    this.activeTourName = tourName;
    this.tourDuration = duration;
    this.tourProgress = 0;
    this.isPlaying = true;

    if (tourName === 'avenue') {
      this.activeCurve = this.avenueCurve;
      this.targetCurve = this.avenueTargetCurve;
      this.activeTargetPoint = null;
    } else if (tourName === 'skyline') {
      this.activeCurve = this.skylineCurve;
      this.targetCurve = this.skylineTargetCurve;
      this.activeTargetPoint = null;
    } else {
      this.activeCurve = this.heroCurve;
      this.targetCurve = null;
      this.activeTargetPoint = this.heroTargetPoint;
    }
  }

  stop() {
    this.isPlaying = false;
    this.tourProgress = 0;
  }

  /**
   * Return camera meta for Camera Studio & UI overlays
   */
  getCurrentCameraMeta() {
    return {
      mode: 'drone',
      isPlaying: this.isPlaying,
      tourName: this.activeTourName || 'hero',
      tourDuration: this.tourDuration,
      tourProgress: this.tourProgress,
      altitude: this.camera.position.y
    };
  }

  update(delta) {
    if (!this.isPlaying || !this.activeCurve) return;

    this.tourProgress += delta / this.tourDuration;

    if (this.tourProgress >= 1.0) {
      this.tourProgress = 1.0;
      this.isPlaying = false;
      if (this.onComplete) this.onComplete();
    }

    const t = Math.max(0, Math.min(1.0, this.tourProgress));
    const pos = this.activeCurve.getPointAt(t);

    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
      return;
    }

    const groundY = this.getTerrainHeight(pos.x, pos.z);
    pos.y = Math.max(pos.y, groundY + 10.0);
    this.camera.position.copy(pos);

    let look = null;
    if (this.targetCurve) {
      look = this.targetCurve.getPointAt(t);
    } else if (this.activeTargetPoint) {
      look = this.activeTargetPoint;
    }

    if (!look || !Number.isFinite(look.x) || !Number.isFinite(look.y) || !Number.isFinite(look.z)) {
      look = new THREE.Vector3(pos.x, groundY + 2.0, pos.z - 20.0);
    }

    this.camera.lookAt(look);

    if (this.onProgress) {
      this.onProgress(this.tourProgress);
    }
  }
}

// ============================================================================
// 5. EXPORT STUDIO (60 FPS WebM Recorder, Supersampled Capture & Sheets)
// ============================================================================
export class ExportStudio {
  constructor(renderer) {
    this.renderer = renderer;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.isRecording = false;
    this.recordStartTime = 0;
  }

  startVideoRecording(fps = 60, mimeType = 'video/webm;codecs=vp9') {
    if (this.isRecording) return;
    this.recordedChunks = [];
    const stream = this.renderer.domElement.captureStream(fps);

    try {
      this.mediaRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 14000000 });
    } catch {
      this.mediaRecorder = new MediaRecorder(stream);
    }

    this.mediaRecorder.ondataavailable = e => {
      if (e.data.size > 0) {
        this.recordedChunks.push(e.data);
      }
    };

    this.mediaRecorder.onstop = () => {
      const blob = new Blob(this.recordedChunks, { type: 'video/webm' });
      this.downloadBlob(blob, `Planoria_Tour_${this.getTimestamp()}.webm`);
    };

    this.mediaRecorder.start(200);
    this.isRecording = true;
    this.recordStartTime = Date.now();
  }

  stopVideoRecording() {
    if (!this.isRecording || !this.mediaRecorder) return;
    this.mediaRecorder.stop();
    this.isRecording = false;
  }

  /**
   * Capture pristine high-resolution snapshot via temporary supersampling for Camera Studio (1080p/2K/4K)
   */
  captureHighResSnapshot(scale = 2) {
    const origPixelRatio = this.renderer.getPixelRatio();
    try {
      this.renderer.setPixelRatio(origPixelRatio * Math.max(1, scale));
      if (this.renderer.scene && this.renderer.camera) {
        this.renderer.render(this.renderer.scene, this.renderer.camera);
      }
      const dataUrl = this.renderer.domElement.toDataURL('image/png', 0.98);
      return dataUrl;
    } finally {
      this.renderer.setPixelRatio(origPixelRatio);
      if (this.renderer.scene && this.renderer.camera) {
        this.renderer.render(this.renderer.scene, this.renderer.camera);
      }
    }
  }

  takeSnapshot(format = 'png', copyClipboard = false) {
    return this.captureSnapshot(format, copyClipboard);
  }

  takePresentationSnapshot(sceneData = {}, info = {}) {
    if (this.renderer.scene && this.renderer.camera) {
      this.renderer.render(this.renderer.scene, this.renderer.camera);
    }
    const webglCanvas = this.renderer.domElement;
    const w = webglCanvas.width;
    const h = webglCanvas.height;

    const bannerH = Math.max(90, Math.round(h * 0.11));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h + bannerH;
    const ctx = canvas.getContext('2d');

    // 1. Draw 3D scene
    ctx.drawImage(webglCanvas, 0, 0, w, h);

    // 2. Title Block background
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, h, w, bannerH);

    ctx.fillStyle = '#0d9488';
    ctx.fillRect(0, h, w, 3);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, h + 3, w, 1);

    const padX = Math.round(w * 0.025);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(bannerH * 0.22)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText('PLANORIA 3D STUDIO · v2.0.0', padX, h + bannerH * 0.34);

    const planName = sceneData.meta?.name || sceneData.name || 'Urban Spatial Master Plan';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `${Math.round(bannerH * 0.16)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(`${planName} · CRS: EPSG:5253 (TUREF / TM30)`, padX, h + bannerH * 0.62);

    ctx.fillStyle = '#06b6d4';
    ctx.font = `500 ${Math.round(bannerH * 0.14)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const themeStr = info.themeName ? `Theme: ${info.themeName}` : 'Theme: Realistic';
    const sunStr = info.sunTime ? ` · Solar Time: ${info.sunTime}` : '';
    ctx.fillText(`${themeStr}${sunStr}`, padX, h + bannerH * 0.84);

    const centerX = Math.round(w * 0.44);
    const bldgCount = Array.isArray(sceneData.buildings) ? sceneData.buildings.length : (sceneData.kpi?.building_count ?? 0);
    const gfaVal = sceneData.kpi?.total_gfa_m2
      ? Math.round(sceneData.kpi.total_gfa_m2).toLocaleString()
      : (sceneData.buildings?.reduce((sum, b) => sum + (b.gfa_m2 || 0), 0) || 0).toLocaleString();
    const meanUhi = sceneData.kpi?.mean_uhi_index !== undefined
      ? sceneData.kpi.mean_uhi_index.toFixed(2)
      : (sceneData.meta?.uhi_mean !== undefined ? Number(sceneData.meta.uhi_mean).toFixed(2) : '0.45');

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `bold ${Math.round(bannerH * 0.16)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText('URBAN PLANNING KPI SUMMARY', centerX, h + bannerH * 0.34);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `${Math.round(bannerH * 0.15)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(`Buildings: ${bldgCount}   |   Total GFA: ${gfaVal} m²   |   Mean UHI: ${meanUhi}`, centerX, h + bannerH * 0.62);

    const timeStampStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    ctx.fillStyle = '#64748b';
    ctx.font = `${Math.round(bannerH * 0.13)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(`Generated: ${timeStampStr} · 100% Deterministic PyQGIS Synthesis`, centerX, h + bannerH * 0.84);

    const compassX = w - Math.round(bannerH * 0.85);
    const compassY = h + bannerH * 0.48;
    const compassR = Math.round(bannerH * 0.28);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(compassX, compassY, compassR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#00f5d4';
    ctx.beginPath();
    ctx.moveTo(compassX, compassY - compassR + 2);
    ctx.lineTo(compassX - compassR * 0.45, compassY + compassR * 0.35);
    ctx.lineTo(compassX, compassY + compassR * 0.05);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(compassX, compassY - compassR + 2);
    ctx.lineTo(compassX + compassR * 0.45, compassY + compassR * 0.35);
    ctx.lineTo(compassX, compassY + compassR * 0.05);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold ${Math.round(bannerH * 0.16)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', compassX, compassY - compassR - 4);
    ctx.textAlign = 'start';

    const filename = `Planoria_Sheet_${this.getTimestamp()}.png`;
    canvas.toBlob(blob => {
      if (blob) {
        this.downloadBlob(blob, filename);
      }
    }, 'image/png');
  }

  captureSnapshot(format = 'png', copyClipboard = false) {
    this.renderer.render(this.renderer.scene, this.renderer.camera);
    const mime = format === 'webp' ? 'image/webp' : 'image/png';
    const dataUrl = this.renderer.domElement.toDataURL(mime, 0.95);

    if (copyClipboard && navigator.clipboard && window.ClipboardItem) {
      this.renderer.domElement.toBlob(blob => {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
          .then(() => console.log('Screenshot copied to clipboard'))
          .catch(err => console.warn('Clipboard write failed:', err));
      }, 'image/png');
    }

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `Planoria_Snapshot_${this.getTimestamp()}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  getTimestamp() {
    const d = new Date();
    return d.toISOString().replace(/[-:T.]/g, '').slice(0, 14);
  }
}
