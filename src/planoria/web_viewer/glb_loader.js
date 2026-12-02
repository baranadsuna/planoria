/**
 * Planoria 3D Studio - Zero-CDN GLB 2.0 Loader
 * Version: 2.2.0
 *
 * 100% offline — imports only from ./vendor/three.module.min.js.
 * Parses binary GLB 2.0 (magic 0x46546C67), supports full node
 * hierarchy transforms, BufferViews, Accessors, Primitives and
 * pbrMetallicRoughness materials.
 *
 * Zero external CDN dependencies. Zero hallucination.
 */

import * as THREE from './vendor/three.module.min.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** All 22 canonical Planoria asset names. */
export const PLANORIA_MODEL_NAMES = [
  'avatar_male', 'avatar_female', 'bicycle',
  'car_sedan', 'car_suv', 'car_bus', 'car_van',
  'hospital_helipad', 'hospital_entrance', 'school_portico', 'rooftop_hvac',
  'tree_deciduous', 'tree_cypress', 'tree_olive', 'shrub_ornamental',
  'street_lamp', 'park_bench', 'park_gazebo', 'trash_bin',
  'bus_stop', 'mosque_landmark', 'fuel_canopy',
];

// ---------------------------------------------------------------------------
// Internal asset registry
// ---------------------------------------------------------------------------

/** Parsed GLB documents keyed by asset name. */
const _registry = new Map();   // name -> parsed glb doc
/** Geometry cache: keyed by `name::key`. */
const _geomCache = new Map();

// ---------------------------------------------------------------------------
// GLB 2.0 binary parser
// ---------------------------------------------------------------------------

const GLB_MAGIC   = 0x46546C67; // 'glTF' LE
const CHUNK_JSON  = 0x4E4F534A; // 'JSON'
const CHUNK_BIN   = 0x004E4942; // 'BIN\0'

/** Component type byte sizes. */
const COMP_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
/** Accessor element component counts. */
const ELEM_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/**
 * Parse a binary GLB 2.0 ArrayBuffer.
 * Returns { json, binBuffer } or throws on invalid magic/version.
 */
function _parseGlbBuffer(buffer) {
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) throw new Error(`Invalid GLB magic: 0x${magic.toString(16)}`);
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`Unsupported GLB version: ${version}`);

  let offset = 12; // skip header (magic + version + length)
  let jsonChunk = null;
  let binBuffer = null;

  while (offset < buffer.byteLength) {
    const chunkLen  = view.getUint32(offset,     true);
    const chunkType = view.getUint32(offset + 4, true);
    offset += 8;
    const chunkData = buffer.slice(offset, offset + chunkLen);
    offset += chunkLen;

    if (chunkType === CHUNK_JSON && !jsonChunk) {
      const text = new TextDecoder().decode(chunkData);
      jsonChunk = JSON.parse(text);
    } else if (chunkType === CHUNK_BIN && !binBuffer) {
      binBuffer = chunkData;
    }
  }

  if (!jsonChunk) throw new Error('GLB has no JSON chunk');
  return { json: jsonChunk, binBuffer: binBuffer || new ArrayBuffer(0) };
}

// ---------------------------------------------------------------------------
// Accessor helpers
// ---------------------------------------------------------------------------

/** Return a typed array view for a glTF accessor (no interleave unpack). */
function _getAccessorData(json, binBuffer, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  const bv  = json.bufferViews[acc.bufferViewIndex ?? acc.bufferView];
  const compSize  = COMP_SIZES[acc.componentType] ?? 4;
  const elemCount = ELEM_COUNT[acc.type] ?? 1;
  const totalComponents = acc.count * elemCount;

  const bufStart = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const byteStride = bv.byteStride ?? (compSize * elemCount);

  // Fast path: tightly packed
  if (byteStride === compSize * elemCount) {
    const slice = binBuffer.slice(bufStart, bufStart + totalComponents * compSize);
    return _typedArray(acc.componentType, slice);
  }

  // Interleaved — unpack manually
  const out = new Float32Array(totalComponents);
  const srcView = new DataView(binBuffer, bv.byteOffset ?? 0);
  for (let i = 0; i < acc.count; i++) {
    const elemOff = (acc.byteOffset ?? 0) + i * byteStride;
    for (let c = 0; c < elemCount; c++) {
      out[i * elemCount + c] = _readComponent(srcView, elemOff + c * compSize, acc.componentType, acc.normalized);
    }
  }
  return out;
}

function _typedArray(componentType, buffer) {
  switch (componentType) {
    case 5120: return new Int8Array(buffer);
    case 5121: return new Uint8Array(buffer);
    case 5122: return new Int16Array(buffer);
    case 5123: return new Uint16Array(buffer);
    case 5125: return new Uint32Array(buffer);
    case 5126: return new Float32Array(buffer);
    default:   return new Float32Array(buffer);
  }
}

function _readComponent(view, offset, componentType, normalized) {
  let val;
  switch (componentType) {
    case 5120: val = view.getInt8(offset);   return normalized ? Math.max(val / 127, -1)   : val;
    case 5121: val = view.getUint8(offset);  return normalized ? val / 255                  : val;
    case 5122: val = view.getInt16(offset, true);  return normalized ? Math.max(val / 32767, -1) : val;
    case 5123: val = view.getUint16(offset, true); return normalized ? val / 65535              : val;
    case 5125: return view.getUint32(offset, true);
    case 5126: return view.getFloat32(offset, true);
    default:   return view.getFloat32(offset, true);
  }
}

// ---------------------------------------------------------------------------
// Node transform helpers
// ---------------------------------------------------------------------------

function _decomposeTRS(node) {
  const m = new THREE.Matrix4();
  if (node.matrix) {
    m.fromArray(node.matrix);
  } else {
    const t = node.translation ? new THREE.Vector3(...node.translation) : new THREE.Vector3();
    const r = node.rotation    ? new THREE.Quaternion(...node.rotation)  : new THREE.Quaternion();
    const s = node.scale       ? new THREE.Vector3(...node.scale)        : new THREE.Vector3(1, 1, 1);
    m.compose(t, r, s);
  }
  return m;
}

/** Build world-space matrix for each node by walking the hierarchy. */
function _buildWorldMatrices(json) {
  const count = (json.nodes || []).length;
  const world = new Array(count).fill(null);
  const local = (json.nodes || []).map(_decomposeTRS);

  // Build parent map
  const parentOf = new Array(count).fill(-1);
  (json.nodes || []).forEach((n, i) => {
    (n.children || []).forEach(c => { parentOf[c] = i; });
  });

  function resolve(i) {
    if (world[i]) return world[i];
    if (parentOf[i] === -1) {
      world[i] = local[i].clone();
    } else {
      world[i] = resolve(parentOf[i]).clone().multiply(local[i]);
    }
    return world[i];
  }
  for (let i = 0; i < count; i++) resolve(i);
  return world;
}

// ---------------------------------------------------------------------------
// Geometry builder (per primitive -> merged BufferGeometry)
// ---------------------------------------------------------------------------

/**
 * Build a single merged, non-indexed THREE.BufferGeometry from all primitives
 * of all meshes in the scene, applying world-space node transforms.
 *
 * @param {object} json  - Parsed glTF JSON
 * @param {ArrayBuffer} binBuffer
 * @param {string[]} neutralMaterials - Material names that get [1,1,1] color
 * @returns {THREE.BufferGeometry|null}
 */
function _buildMergedGeometry(json, binBuffer, neutralMaterials = []) {
  const worldMats = _buildWorldMatrices(json);
  const normalMats = worldMats.map(m => {
    const n = new THREE.Matrix3();
    n.getNormalMatrix(m);
    return n;
  });

  const allPositions = [];
  const allNormals   = [];
  const allColors    = [];

  const neutralSet = new Set(
    (neutralMaterials || []).map(n => n.toLowerCase())
  );

  // Walk nodes to find mesh nodes
  (json.nodes || []).forEach((node, ni) => {
    if (node.mesh == null) return;
    const mesh = json.meshes[node.mesh];
    if (!mesh) return;
    const wm = worldMats[ni];
    const nm = normalMats[ni];

    mesh.primitives.forEach(prim => {
      // ---- POSITION ----
      if (prim.attributes.POSITION == null) return;
      const posArr = _getAccessorData(json, binBuffer, prim.attributes.POSITION);
      const posAcc = json.accessors[prim.attributes.POSITION];
      const vertexCount = posAcc.count;

      // ---- INDICES ----
      let indices = null;
      if (prim.indices != null) {
        const idxRaw = _getAccessorData(json, binBuffer, prim.indices);
        indices = Array.from(idxRaw);
      }

      // ---- NORMAL ----
      let normArr = null;
      if (prim.attributes.NORMAL != null) {
        normArr = _getAccessorData(json, binBuffer, prim.attributes.NORMAL);
      }

      // ---- MATERIAL color ----
      let r = 0.8, g = 0.8, b = 0.8;
      let matName = '';
      if (prim.material != null && json.materials) {
        const mat = json.materials[prim.material];
        if (mat) {
          matName = (mat.name || '').toLowerCase();
          const pbr = mat.pbrMetallicRoughness;
          if (pbr && pbr.baseColorFactor) {
            [r, g, b] = pbr.baseColorFactor;
          }
        }
      }

      // If neutralMaterials match, override with white so setColorAt can tint
      if (neutralSet.size > 0) {
        for (const n of neutralSet) {
          if (matName === n || matName.includes(n)) {
            r = 1; g = 1; b = 1;
            break;
          }
        }
      }

      // ---- Expand triangles ----
      const triIndices = indices ?? Array.from({ length: vertexCount }, (_, i) => i);

      // ---- Accumulate ----
      for (const idx of triIndices) {
        // Position
        const px = posArr[idx * 3],
              py = posArr[idx * 3 + 1],
              pz = posArr[idx * 3 + 2];
        const pv = new THREE.Vector3(px, py, pz).applyMatrix4(wm);
        allPositions.push(pv.x, pv.y, pv.z);

        // Normal
        if (normArr) {
          const nx = normArr[idx * 3],
                ny = normArr[idx * 3 + 1],
                nz = normArr[idx * 3 + 2];
          const nv = new THREE.Vector3(nx, ny, nz).applyMatrix3(nm).normalize();
          allNormals.push(nv.x, nv.y, nv.z);
        }

        // Color
        allColors.push(r, g, b);
      }
    });
  });

  if (allPositions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(allPositions), 3));
  geo.setAttribute('color',    new THREE.BufferAttribute(new Float32Array(allColors),    3));

  if (allNormals.length === allPositions.length) {
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(allNormals), 3));
  } else {
    // Auto-compute vertex normals if GLB had none
    geo.computeVertexNormals();
  }

  return geo;
}

// ---------------------------------------------------------------------------
// Group builder (per primitive -> MeshStandardMaterial, hierarchy preserved)
// ---------------------------------------------------------------------------

/**
 * Build a THREE.Group with per-primitive MeshStandardMaterial from the parsed
 * glTF document. Applies world transforms, sets castShadow/receiveShadow,
 * and places base at y=0.
 */
function _buildGroup(json, binBuffer) {
  const group = new THREE.Group();
  const worldMats = _buildWorldMatrices(json);

  // Collect per-primitive meshes
  (json.nodes || []).forEach((node, ni) => {
    if (node.mesh == null) return;
    const mesh = json.meshes[node.mesh];
    if (!mesh) return;
    const wm = worldMats[ni];

    mesh.primitives.forEach(prim => {
      if (prim.attributes.POSITION == null) return;

      const posArr = _getAccessorData(json, binBuffer, prim.attributes.POSITION);
      const posAcc = json.accessors[prim.attributes.POSITION];
      const vertexCount = posAcc.count;

      let indices = null;
      if (prim.indices != null) {
        indices = _getAccessorData(json, binBuffer, prim.indices);
      }

      let normArr = null;
      if (prim.attributes.NORMAL != null) {
        normArr = _getAccessorData(json, binBuffer, prim.attributes.NORMAL);
      }

      const geo = new THREE.BufferGeometry();

      // Apply world transform to positions
      const transformedPos = new Float32Array(vertexCount * 3);
      for (let i = 0; i < vertexCount; i++) {
        const pv = new THREE.Vector3(
          posArr[i * 3], posArr[i * 3 + 1], posArr[i * 3 + 2]
        ).applyMatrix4(wm);
        transformedPos[i * 3]     = pv.x;
        transformedPos[i * 3 + 1] = pv.y;
        transformedPos[i * 3 + 2] = pv.z;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(transformedPos, 3));

      if (normArr) {
        const nm = new THREE.Matrix3().getNormalMatrix(wm);
        const transformedNorm = new Float32Array(vertexCount * 3);
        for (let i = 0; i < vertexCount; i++) {
          const nv = new THREE.Vector3(
            normArr[i * 3], normArr[i * 3 + 1], normArr[i * 3 + 2]
          ).applyMatrix3(nm).normalize();
          transformedNorm[i * 3]     = nv.x;
          transformedNorm[i * 3 + 1] = nv.y;
          transformedNorm[i * 3 + 2] = nv.z;
        }
        geo.setAttribute('normal', new THREE.BufferAttribute(transformedNorm, 3));
      } else {
        geo.computeVertexNormals();
      }

      if (indices) geo.setIndex(new THREE.BufferAttribute(indices, 1));

      // Material
      let color = new THREE.Color(0.8, 0.8, 0.8);
      let roughness = 0.7;
      let metalness = 0.0;
      let emissive = new THREE.Color(0, 0, 0);

      if (prim.material != null && json.materials) {
        const mat = json.materials[prim.material];
        if (mat) {
          const pbr = mat.pbrMetallicRoughness;
          if (pbr) {
            if (pbr.baseColorFactor) {
              const [cr, cg, cb] = pbr.baseColorFactor;
              color = new THREE.Color(cr, cg, cb);
            }
            if (pbr.roughnessFactor != null) roughness = pbr.roughnessFactor;
            if (pbr.metallicFactor  != null) metalness = pbr.metallicFactor;
          }
          if (mat.emissiveFactor) {
            emissive = new THREE.Color(...mat.emissiveFactor);
          }
        }
      }

      const material = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive,
        side: THREE.FrontSide,
      });

      const threeMesh = new THREE.Mesh(geo, material);
      threeMesh.castShadow    = true;
      threeMesh.receiveShadow = true;

      group.add(threeMesh);
    });
  });

  // Translate so base sits at y=0
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    group.position.y -= box.min.y;
  }

  return group;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Preload all 18 Planoria GLB assets in parallel with a 3500ms timeout per
 * request. Never throws. Returns { loaded, total, names }.
 *
 * @param {string} basePath - Relative path to models directory (trailing slash required).
 * @param {function|null} onProgress - Called with (loadedCount, total, name) after each asset.
 * @returns {Promise<{loaded: number, total: number, names: string[]}>}
 */
export async function preloadPlanoriaAssets(basePath = 'assets/models/', onProgress = null) {
  const total = PLANORIA_MODEL_NAMES.length;
  let loaded = 0;

  const tasks = PLANORIA_MODEL_NAMES.map(async (name) => {
    const url = `${basePath}${name}.glb`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
      const buffer = await resp.arrayBuffer();
      const { json, binBuffer } = _parseGlbBuffer(buffer);
      _registry.set(name, { json, binBuffer });
      loaded++;
      if (typeof onProgress === 'function') onProgress(loaded, total, name);
    } catch (err) {
      clearTimeout(timer);
      console.warn(`[GLBLoader] Could not load ${name}.glb:`, err.message || err);
    }
  });

  await Promise.allSettled(tasks);
  return { loaded, total, names: Array.from(_registry.keys()) };
}

/**
 * Returns true if the named asset was successfully loaded.
 * @param {string} name
 * @returns {boolean}
 */
export function hasAsset(name) {
  return _registry.has(name);
}

/**
 * Returns a single merged, non-indexed THREE.BufferGeometry with
 * `position`, `normal`, and `color` (Float32 RGB) attributes.
 *
 * Uses per-primitive baseColorFactor as vertex color.
 * If `options.neutralMaterials` is provided, vertices whose material name
 * matches (case-insensitive substring or exact) get [1,1,1] white so
 * InstancedMesh.setColorAt can tint only those parts.
 *
 * Result is cached by (name + options key).
 * Returns null if the asset is not loaded.
 *
 * @param {string} name
 * @param {{ neutralMaterials?: string[] }} options
 * @returns {THREE.BufferGeometry|null}
 */
export function getInstancedGeometry(name, options = {}) {
  if (!_registry.has(name)) return null;

  const neutralMaterials = options.neutralMaterials || [];
  const cacheKey = `${name}::${neutralMaterials.join(',')}`;
  if (_geomCache.has(cacheKey)) return _geomCache.get(cacheKey);

  const { json, binBuffer } = _registry.get(name);
  const geo = _buildMergedGeometry(json, binBuffer, neutralMaterials);
  if (geo) _geomCache.set(cacheKey, geo);
  return geo;
}

/**
 * Returns a fresh THREE.Group cloned from the parsed GLB document with
 * per-primitive MeshStandardMaterial, castShadow & receiveShadow enabled,
 * base at y=0.
 *
 * Returns null if the asset is not loaded.
 *
 * @param {string} name
 * @returns {THREE.Group|null}
 */
export function cloneAssetGroup(name) {
  if (!_registry.has(name)) return null;
  const { json, binBuffer } = _registry.get(name);
  return _buildGroup(json, binBuffer);
}
