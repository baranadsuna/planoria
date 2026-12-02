/**
 * Planoria 3D Studio - 60+ FPS Ultra-Optimized WebGL Geometry Builder
 * Zero external dependencies beyond Three.js.
 * High-performance batched meshes (<= 40 draw calls), 8 instant display & research modes,
 * Bilinear DEM sampling, solid foundation skirts, solid Ottoman mosque domes & minarets,
 * Smart park features, 3D wind streamlines, draped climate overlays, viewshed sightlines.
 */

import * as THREE from './vendor/three.module.min.js';
import { textureGen } from './textures.js';
import { getInstancedGeometry, cloneAssetGroup, hasAsset } from './glb_loader.js';

// --- GEOMETRIC UTILITY FUNCTIONS ---

/**
 * High-performance BufferGeometry merger for combining multiple meshes into 1 draw call.
 */
export function mergeBufferGeometries(geometries) {
  let totalPos = 0;
  geometries.forEach(g => {
    if (g && g.attributes && g.attributes.position) {
      totalPos += g.attributes.position.count;
    }
  });

  const positions = new Float32Array(totalPos * 3);
  const normals = new Float32Array(totalPos * 3);
  const uvs = new Float32Array(totalPos * 2);
  const indices = [];

  let posOffset = 0;

  geometries.forEach(g => {
    if (!g || !g.attributes || !g.attributes.position) return;
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const idx = g.index;
    const count = pos.count;

    positions.set(pos.array, posOffset * 3);
    if (norm) normals.set(norm.array, posOffset * 3);
    if (uv) uvs.set(uv.array, posOffset * 2);

    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(idx.getX(i) + posOffset);
      }
    } else {
      for (let i = 0; i < count; i++) {
        indices.push(i + posOffset);
      }
    }
    posOffset += count;
  });

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(indices);
  return merged;
}

/**
 * Robust MultiPolygon / Polygon unwrap to array of Polygon parts:
 * Each part is [exteriorRing, ...interiorHoles] where ring is [[x, z], ...]
 */
export function unwrapPolygonParts(rings) {
  if (!rings || !rings.length) return [];
  const first = rings[0];
  if (!first || !first.length) return [];
  const second = first[0];
  if (!second || !second.length) return [];
  const third = second[0];

  if (Array.isArray(third)) {
    // rings is depth 4: MultiPolygon [ [ [ [x,z], ... ] ] ]
    return rings;
  } else if (typeof third === 'number') {
    // rings is depth 3: Single Polygon [ [ [x,z], ... ] ]
    return [rings];
  }
  return [rings];
}

/**
 * Compute signed area in XZ plane (X = East, Z = South).
 * Positive means Clockwise in screen (X right, Z down).
 */
export function signedAreaXZ(ring) {
  if (!ring || !Array.isArray(ring) || ring.length < 3) return 0;
  let area = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!ring[i] || !ring[j] || ring[i].length < 2 || ring[j].length < 2) continue;
    area += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return area / 2;
}

/**
 * Ensure ring is wound Counter-Clockwise from top:
 * In XZ space (X right, Z down), looking from +Y down:
 * CCW rotation has signedAreaXZ < 0.
 */
export function ensureCCW(ring) {
  if (!ring || !Array.isArray(ring)) return [];
  if (signedAreaXZ(ring) > 0) {
    return [...ring].reverse();
  }
  return ring;
}

export function ensureCW(ring) {
  if (!ring || !Array.isArray(ring)) return [];
  if (signedAreaXZ(ring) < 0) {
    return [...ring].reverse();
  }
  return ring;
}

/**
 * Remove consecutive duplicate points and closing loop duplicate
 */
export function cleanRing(ring) {
  if (!ring || !Array.isArray(ring)) return [];
  const cleaned = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    if (!p || !Array.isArray(p) || p.length < 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number' || isNaN(p[0]) || isNaN(p[1])) continue;
    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      const dx = p[0] - prev[0];
      const dz = p[1] - prev[1];
      if (Math.hypot(dx, dz) < 0.001) continue;
    }
    cleaned.push(p);
  }
  // Check if last closes with first
  if (cleaned.length > 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.001) {
      cleaned.pop();
    }
  }
  return cleaned;
}

/**
 * Scale a 2D polygon ring around its centroid or an optional center point.
 * Preserves point ordering and enables clean concentric insets/outsets.
 */
export function scaleRing(ring, scale, center = null) {
  if (!ring || !Array.isArray(ring) || ring.length < 3) return ring || [];
  let cx = 0, cz = 0;
  if (center && typeof center[0] === 'number' && typeof center[1] === 'number') {
    cx = center[0]; cz = center[1];
  } else {
    ring.forEach(p => { cx += p[0]; cz += p[1]; });
    cx /= ring.length;
    cz /= ring.length;
  }
  return ring.map(p => [cx + (p[0] - cx) * scale, cz + (p[1] - cz) * scale]);
}

/**
 * Official Turkish Spatial Plans Construction Regulation (MPYY Ek-1) Statutory Colors
 */
export const MPYY_FUNCTION_COLORS = {
  education: '#2563eb',          // Blue
  worship: '#06b6d4',            // Turquoise
  industrial: '#8b5cf6',         // Purple
  storage_wholesale: '#8b5cf6',  // Purple
  commercial: '#dc2626',         // Crimson Red
  mixed_use: '#ea580c',          // Orange-Red
  residential_sparse: '#f3e3b4', // Very light ochre
  residential_low: '#eab308',    // Yellow-ochre
  residential_medium: '#d97706', // Amber-ochre
  residential_high: '#b45309',   // Warm brown
  residential_very_high: '#9a3412', // Dark brown
  residential: '#d97706',        // Default residential amber
  health: '#0ea5e9',             // Sky Blue
  health_civic: '#0ea5e9',
  civic: '#1e40af',              // Navy
  fuel_station: '#e11d48',       // Crimson Red Fuel Station
  social_cultural: '#db2777',    // Magenta
  social_sports: '#db2777',
  sports: '#be185d',
  tourism: '#c026d3',
  technical_infra: '#6d28d9',
  infrastructure: '#6d28d9',
  park_green: '#16a34a',         // Green
  green: '#16a34a',
  agriculture: '#a3c962',        // Light olive green
  forest: '#15803d',             // Deep green
  water: '#0284c7',              // Water blue
  parking: '#64748b',            // Slate grey
  cemetery: '#4d7c0f',           // Olive dark green
  square_plaza: '#cbd5e1'        // Light slate
};

/**
 * Triangulate 2D polygon with optional interior holes using THREE.ShapeUtils.triangulateShape.
 * Falls back to ear-clipping algorithm if no holes and ShapeUtils returns empty.
 * Returns array of triangle index triplets: [i0, i1, i2, ...].
 * Also exposes .points, .allPoints, and .indices for convenient destructuring.
 */
export function triangulatePolygon2D(outerRing, holeRings = []) {
  const cleanedOuter = ensureCCW(cleanRing(outerRing));
  const n = cleanedOuter.length;
  if (n < 3) {
    const empty = [];
    empty.points = [];
    empty.allPoints = [];
    empty.indices = empty;
    empty.outerLength = 0;
    return empty;
  }

  const validHoles = [];
  if (Array.isArray(holeRings) && holeRings.length > 0) {
    for (const h of holeRings) {
      if (!h) continue;
      const cleanH = ensureCW(cleanRing(h));
      if (cleanH.length >= 3) {
        validHoles.push(cleanH);
      }
    }
  }

  // Combined points: outer ring points followed by hole points
  const combinedPoints = [...cleanedOuter];
  const contour = cleanedOuter.map(p => new THREE.Vector2(p[0], p[1]));
  const holeContours = [];

  for (const h of validHoles) {
    holeContours.push(h.map(p => new THREE.Vector2(p[0], p[1])));
    for (let i = 0; i < h.length; i++) {
      combinedPoints.push(h[i]);
    }
  }

  const indices = [];
  let success = false;

  try {
    if (THREE.ShapeUtils && typeof THREE.ShapeUtils.triangulateShape === 'function') {
      const faces = THREE.ShapeUtils.triangulateShape(contour, holeContours);
      if (faces && faces.length > 0) {
        for (let i = 0; i < faces.length; i++) {
          const f = faces[i];
          indices.push(f[0], f[1], f[2]);
        }
        success = true;
      }
    }
  } catch (err) {
    console.warn('ShapeUtils.triangulateShape failed:', err);
  }

  if (!success && validHoles.length === 0) {
    const fallback = simpleEarCut(cleanedOuter);
    for (let i = 0; i < fallback.length; i++) {
      indices.push(fallback[i]);
    }
  }

  indices.points = combinedPoints;
  indices.allPoints = combinedPoints;
  indices.indices = indices;
  indices.outerLength = n;
  indices.holes = validHoles;
  return indices;
}

export function simpleEarCut(points) {
  const n = points.length;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];

  const indices = [];
  for (let i = 0; i < n; i++) indices.push(i);

  const triangles = [];
  let count = n;
  let iter = 0;
  const maxIter = n * 4;

  function isEar(u, v, w) {
    const a = points[u], b = points[v], c = points[w];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross >= 0) return false;

    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (idx === u || idx === v || idx === w) continue;
      const p = points[idx];
      if (pointInTriangle2D(p, a, b, c)) return false;
    }
    return true;
  }

  let curr = 0;
  while (count > 3 && iter++ < maxIter) {
    const prev = (curr + count - 1) % count;
    const next = (curr + 1) % count;

    const u = indices[prev];
    const v = indices[curr];
    const w = indices[next];

    if (isEar(u, v, w)) {
      triangles.push(u, v, w);
      indices.splice(curr, 1);
      count--;
      curr = prev % count;
    } else {
      curr = (curr + 1) % count;
    }
  }

  if (count === 3) {
    triangles.push(indices[0], indices[1], indices[2]);
  }

  return triangles;
}

function pointInTriangle2D(p, a, b, c) {
  const cross1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const cross2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
  const cross3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
  return (cross1 <= 0 && cross2 <= 0 && cross3 <= 0) || (cross1 >= 0 && cross2 >= 0 && cross3 >= 0);
}

// --- RESEARCH ANALYSIS COLOR PALETTES ---

/**
 * Height Heatmap Palette (Viridis-inspired Turbo ramp)
 */
export function getHeightHeatmapColor(height, maxExpected = 60) {
  const t = Math.max(0, Math.min(1, height / maxExpected));
  if (t < 0.25) {
    const s = t / 0.25;
    return [0.15 + s * 0.05, 0.2 + s * 0.6, 0.5 + s * 0.4];
  } else if (t < 0.5) {
    const s = (t - 0.25) / 0.25;
    return [0.2 + s * 0.1, 0.8 + s * 0.15, 0.9 - s * 0.6];
  } else if (t < 0.75) {
    const s = (t - 0.5) / 0.25;
    return [0.3 + s * 0.65, 0.95 - s * 0.1, 0.3 - s * 0.25];
  } else {
    const s = (t - 0.75) / 0.25;
    return [0.95 + s * 0.05, 0.85 - s * 0.65, 0.05 + s * 0.2];
  }
}

/**
 * UHI (Urban Heat Island) Perceptual Thermal Ramp
 */
export function getUhiHeatmapColor(uhi) {
  const t = Math.max(0, Math.min(1, uhi !== undefined ? (uhi > 1.0 ? uhi / 10.0 : uhi) : 0.5));
  if (t < 0.25) {
    const s = t / 0.25;
    return [0.05 + s * 0.15, 0.65 + s * 0.25, 0.85 - s * 0.15];
  } else if (t < 0.5) {
    const s = (t - 0.25) / 0.25;
    return [0.2 + s * 0.7, 0.9 - s * 0.15, 0.7 - s * 0.6];
  } else if (t < 0.75) {
    const s = (t - 0.5) / 0.25;
    return [0.9 + s * 0.05, 0.75 - s * 0.45, 0.1 + s * 0.02];
  } else {
    const s = (t - 0.75) / 0.25;
    return [0.95 - s * 0.15, 0.3 - s * 0.2, 0.12 + s * 0.4];
  }
}

/**
 * Wind Blockage / Ventilation Perceptual Ramp
 */
export function getWindBlockageColor(score) {
  const t = Math.max(0, Math.min(1, score !== undefined ? score : 0.3));
  if (t < 0.33) {
    const s = t / 0.33;
    return [0.0, 0.85 - s * 0.2, 0.8 + s * 0.15];
  } else if (t < 0.66) {
    const s = (t - 0.33) / 0.33;
    return [0.0 + s * 0.95, 0.65 + s * 0.15, 0.95 - s * 0.85];
  } else {
    const s = (t - 0.66) / 0.34;
    return [0.95 - s * 0.05, 0.8 - s * 0.65, 0.1 + s * 0.1];
  }
}

/**
 * Viewshed Openness Perceptual Ramp
 */
export function getViewOpennessColor(pct) {
  const t = Math.max(0, Math.min(1, pct !== undefined ? (pct > 1 ? pct / 100 : pct) : 0.7));
  if (t < 0.5) {
    const s = t / 0.5;
    return [0.35 + s * 0.55, 0.15 + s * 0.55, 0.35 - s * 0.15];
  } else {
    const s = (t - 0.5) / 0.5;
    return [0.9 - s * 0.8, 0.7 + s * 0.22, 0.2 + s * 0.35];
  }
}

/**
 * Height Gradient Viridis Ramp
 */
export function getHeightGradColor(height, maxExpected = 60) {
  const t = Math.max(0, Math.min(1, height / maxExpected));
  if (t < 0.33) {
    const s = t / 0.33;
    return [0.28 - s * 0.05, 0.13 + s * 0.19, 0.45 + s * 0.1];
  } else if (t < 0.66) {
    const s = (t - 0.33) / 0.33;
    return [0.23 + s * 0.13, 0.32 + s * 0.46, 0.55 - s * 0.16];
  } else {
    const s = (t - 0.66) / 0.34;
    return [0.36 + s * 0.63, 0.78 + s * 0.12, 0.39 - s * 0.24];
  }
}

export function parseHexColor(hex) {
  if (!hex) return [0.8, 0.8, 0.8];
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/**
 * Solar Hours Sun Exposure Perceptual Ramp (Blue -> Cyan -> Amber -> Brilliant Gold)
 */
export function getSolarHeatmapColor(solarHours, maxExpected = 10) {
  const raw = (solarHours !== undefined && solarHours !== null) ? Number(solarHours) : 5.0;
  const t = Math.max(0, Math.min(1, (Number.isFinite(raw) ? raw : 5.0) / maxExpected));
  if (t < 0.25) {
    const s = t / 0.25;
    return [0.08 + s * 0.1, 0.25 + s * 0.45, 0.75 + s * 0.15];
  } else if (t < 0.5) {
    const s = (t - 0.25) / 0.25;
    return [0.18 + s * 0.65, 0.70 + s * 0.15, 0.90 - s * 0.65];
  } else if (t < 0.75) {
    const s = (t - 0.5) / 0.25;
    return [0.83 + s * 0.12, 0.85 - s * 0.25, 0.25 - s * 0.15];
  } else {
    const s = (t - 0.75) / 0.25;
    return [0.95 + s * 0.05, 0.60 + s * 0.35, 0.10 + s * 0.10];
  }
}

// --- BATCH GEOMETRY ACCUMULATOR ---
export class BatchedGeometryBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this.altColors = [];
    this.uhiColors = [];
    this.windColors = [];
    this.viewColors = [];
    this.heightGradColors = [];
    this.solarColors = [];
    this.indices = [];
    this.vertexOffset = 0;
  }

  addVertex(x, y, z, nx, ny, nz, u, v,
            r = 1, g = 1, b = 1,
            hr = r, hg = g, hb = b,
            ur = r, ug = g, ub = b,
            wr = r, wg = g, wb = b,
            vr = r, vg = g, vb = b,
            gr = hr, gg = hg, gb = hb,
            sr = r, sg = g, sb = b) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.colors.push(r, g, b);
    this.altColors.push(hr, hg, hb);
    this.uhiColors.push(ur, ug, ub);
    this.windColors.push(wr, wg, wb);
    this.viewColors.push(vr, vg, vb);
    this.heightGradColors.push(gr, gg, gb);
    this.solarColors.push(sr, sg, sb);
    return this.vertexOffset++;
  }

  addIndex(i) {
    this.indices.push(i);
  }

  addTriangle(i0, i1, i2) {
    this.indices.push(i0, i1, i2);
  }

  addQuad(i0, i1, i2, i3) {
    this.indices.push(i0, i1, i2);
    this.indices.push(i0, i2, i3);
  }

  /**
   * Outward-facing triangle enforcement (Guarantees zero hollow/back-face inside-out artifacts!)
   */
  addOutwardTriangle(i0, i1, i2, outNx = 0, outNy = 1, outNz = 0) {
    const p0x = this.positions[i0 * 3], p0y = this.positions[i0 * 3 + 1], p0z = this.positions[i0 * 3 + 2];
    const p1x = this.positions[i1 * 3], p1y = this.positions[i1 * 3 + 1], p1z = this.positions[i1 * 3 + 2];
    const p2x = this.positions[i2 * 3], p2y = this.positions[i2 * 3 + 1], p2z = this.positions[i2 * 3 + 2];

    const e1x = p1x - p0x, e1y = p1y - p0y, e1z = p1z - p0z;
    const e2x = p2x - p0x, e2y = p2y - p0y, e2z = p2z - p0z;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    const dot = nx * outNx + ny * outNy + nz * outNz;
    if (dot < 0) {
      this.indices.push(i0, i2, i1);
    } else {
      this.indices.push(i0, i1, i2);
    }
  }

  addOutwardQuad(i0, i1, i2, i3, outNx = 0, outNy = 1, outNz = 0) {
    this.addOutwardTriangle(i0, i1, i2, outNx, outNy, outNz);
    this.addOutwardTriangle(i0, i2, i3, outNx, outNy, outNz);
  }

  /**
   * Extrude a 2D horizontal polygon ring vertically with optional terrain heightFn draping and interior holes.
   */
  extrudePolygon(ring, baseY, height, colorRGB, uvScale = 1.0, wallNormalOut = true, altColorRGB = null,
                 heightFn = null, bottomOffset = 0, topOffset = 0,
                 uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, holes = null, solarRGB = null,
                 clampVerticalUV = false) {
    const cleaned = ensureCCW(cleanRing(ring));
    const n = cleaned.length;
    if (n < 3) return;

    colorRGB = Array.isArray(colorRGB) && colorRGB.length >= 3 ? colorRGB : [0.8, 0.8, 0.8];
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    // 1. Build outer walls
    let accumulatedDistance = 0;
    for (let i = 0; i < n; i++) {
      const nextIdx = (i + 1) % n;
      const p0 = cleaned[i];
      const p1 = cleaned[nextIdx];
      const dx = p1[0] - p0[0];
      const dz = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-6) continue;

      let nx = -dz / segLen;
      let nz = dx / segLen;
      if (!wallNormalOut) {
        nx = -nx;
        nz = -nz;
      }

      const u0 = accumulatedDistance * uvScale * 0.2;
      const u1 = (accumulatedDistance + segLen) * uvScale * 0.2;
      const v0 = 0.0;
      const v1 = clampVerticalUV ? 1.0 : (height * uvScale * 0.25);

      let y0_b, y1_b, y1_t, y0_t;
      if (heightFn) {
        const h0 = heightFn(p0[0], p0[1]);
        const h1 = heightFn(p1[0], p1[1]);
        y0_b = h0 + bottomOffset;
        y1_b = h1 + bottomOffset;
        y1_t = h1 + topOffset;
        y0_t = h0 + topOffset;
      } else {
        y0_b = baseY;
        y1_b = baseY;
        y1_t = baseY + height;
        y0_t = baseY + height;
      }

      const v0_idx = this.addVertex(p0[0], y0_b, p0[1], nx, 0, nz, u0, v0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const v1_idx = this.addVertex(p1[0], y1_b, p1[1], nx, 0, nz, u1, v0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const v2_idx = this.addVertex(p1[0], y1_t, p1[1], nx, 0, nz, u1, v1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const v3_idx = this.addVertex(p0[0], y0_t, p0[1], nx, 0, nz, u0, v1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

      this.addQuad(v0_idx, v1_idx, v2_idx, v3_idx);
      accumulatedDistance += segLen;
    }

    // 1b. Build inner hole walls (if holes are present)
    const validHoles = [];
    if (Array.isArray(holes) && holes.length > 0) {
      for (const h of holes) {
        if (!h) continue;
        const cleanH = ensureCW(cleanRing(h));
        if (cleanH.length >= 3) {
          validHoles.push(cleanH);
          let holeDist = 0;
          const hLen = cleanH.length;
          for (let i = 0; i < hLen; i++) {
            const nextIdx = (i + 1) % hLen;
            const p0 = cleanH[i];
            const p1 = cleanH[nextIdx];
            const dx = p1[0] - p0[0];
            const dz = p1[1] - p0[1];
            const segLen = Math.hypot(dx, dz);
            if (segLen < 1e-6) continue;

            // Inner hole wall normal points towards interior of hole
            let nx = dz / segLen;
            let nz = -dx / segLen;
            if (!wallNormalOut) {
              nx = -nx;
              nz = -nz;
            }

            const u0 = holeDist * uvScale * 0.2;
            const u1 = (holeDist + segLen) * uvScale * 0.2;
            const v0 = 0.0;
            const v1 = clampVerticalUV ? 1.0 : (height * uvScale * 0.25);

            let y0_b, y1_b, y1_t, y0_t;
            if (heightFn) {
              const h0 = heightFn(p0[0], p0[1]);
              const h1 = heightFn(p1[0], p1[1]);
              y0_b = h0 + bottomOffset;
              y1_b = h1 + bottomOffset;
              y1_t = h1 + topOffset;
              y0_t = h0 + topOffset;
            } else {
              y0_b = baseY;
              y1_b = baseY;
              y1_t = baseY + height;
              y0_t = baseY + height;
            }

            const v0_idx = this.addVertex(p0[0], y0_b, p0[1], nx, 0, nz, u0, v0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
            const v1_idx = this.addVertex(p1[0], y1_b, p1[1], nx, 0, nz, u1, v0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
            const v2_idx = this.addVertex(p1[0], y1_t, p1[1], nx, 0, nz, u1, v1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
            const v3_idx = this.addVertex(p0[0], y0_t, p0[1], nx, 0, nz, u0, v1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

            this.addQuad(v0_idx, v1_idx, v2_idx, v3_idx);
            holeDist += segLen;
          }
        }
      }
    }

    // 2. Build top cap punched with holes
    const capIndices = triangulatePolygon2D(cleaned, validHoles);
    const allPoints = capIndices.points || capIndices.allPoints || cleaned;

    if (heightFn) {
      this._addSubdividedTerrainTriangles(allPoints, capIndices, heightFn, topOffset, 1.0, uvScale,
        r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
    } else {
      const topCapVertexMap = [];
      for (let i = 0; i < allPoints.length; i++) {
        const p = allPoints[i];
        const u = p[0] * uvScale;
        const v = p[1] * uvScale;
        const yTop = baseY + height;
        const idx = this.addVertex(p[0], yTop, p[1], 0, 1, 0, u, v, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        topCapVertexMap.push(idx);
      }

      for (let i = 0; i < capIndices.length; i += 3) {
        const i0 = topCapVertexMap[capIndices[i]];
        const i1 = topCapVertexMap[capIndices[i + 1]];
        const i2 = topCapVertexMap[capIndices[i + 2]];

        const p0 = allPoints[capIndices[i]];
        const p1 = allPoints[capIndices[i + 1]];
        const p2 = allPoints[capIndices[i + 2]];
        const ny = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);

        if (ny > 0) {
          this.addTriangle(i0, i1, i2);
        } else {
          this.addTriangle(i0, i2, i1);
        }
      }
    }
  }

  /**
   * Fast, exact DEM terrain-conforming adaptive bisection subdivision for draped polygon top caps & flat surfaces.
   * Recursively bisects the longest edge if maxEdgeLen > 14.0 and (maxEdgeLen > 45.0 or elevErr > 0.12 or hSpan > 0.35)
   * up to max recursion depth 5. Never escapes polygon boundaries or enters interior holes!
   */
  _addSubdividedTerrainTriangles(allPoints, capIndices, heightFn, yOffset, normalY, uvScale,
                                 r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb) {
    const maxDepth = 10;

    const addTri = (p0, p1, p2, y0, y1, y2) => {
      const u0 = p0[0] * uvScale;
      const v0 = p0[1] * uvScale;
      const u1 = p1[0] * uvScale;
      const v1 = p1[1] * uvScale;
      const u2 = p2[0] * uvScale;
      const v2 = p2[1] * uvScale;

      const i0 = this.addVertex(p0[0], y0, p0[1], 0, normalY, 0, u0, v0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const i1 = this.addVertex(p1[0], y1, p1[1], 0, normalY, 0, u1, v1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const i2 = this.addVertex(p2[0], y2, p2[1], 0, normalY, 0, u2, v2, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      this.addTriangle(i0, i1, i2);
    };

    const subdivide = (p0, p1, p2, y0, y1, y2, depth) => {
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const d20 = Math.hypot(p0[0] - p2[0], p0[1] - p2[1]);
      const maxEdgeLen = Math.max(d01, d12, d20);

      if (depth < maxDepth && maxEdgeLen > 6.0) {
        let longest = 0; // 0: p0-p1, 1: p1-p2, 2: p2-p0
        let pA = p0, pB = p1, yA = y0, yB = y1;
        if (d12 >= d01 && d12 >= d20) {
          longest = 1;
          pA = p1; pB = p2; yA = y1; yB = y2;
        } else if (d20 >= d01 && d20 >= d12) {
          longest = 2;
          pA = p2; pB = p0; yA = y2; yB = y0;
        }

        const mx = (pA[0] + pB[0]) * 0.5;
        const mz = (pA[1] + pB[1]) * 0.5;
        const my = heightFn(mx, mz) + yOffset;
        const elevErr = Math.abs(my - 0.5 * (yA + yB));
        const cx = (p0[0] + p1[0] + p2[0]) / 3.0;
        const cz = (p0[1] + p1[1] + p2[1]) / 3.0;
        const cy = heightFn(cx, cz) + yOffset;
        const centroidErr = Math.abs(cy - (y0 + y1 + y2) / 3.0);
        const hSpan = Math.max(y0, y1, y2) - Math.min(y0, y1, y2);

        if (maxEdgeLen > 18.0 || elevErr > 0.04 || centroidErr > 0.04 || hSpan > 0.15) {
          const m = [mx, mz];
          if (longest === 0) {
            subdivide(p0, m, p2, y0, my, y2, depth + 1);
            subdivide(m, p1, p2, my, y1, y2, depth + 1);
          } else if (longest === 1) {
            subdivide(p0, p1, m, y0, y1, my, depth + 1);
            subdivide(p0, m, p2, y0, my, y2, depth + 1);
          } else {
            subdivide(p0, p1, m, y0, y1, my, depth + 1);
            subdivide(m, p1, p2, my, y1, y2, depth + 1);
          }
          return;
        }
      }
      addTri(p0, p1, p2, y0, y1, y2);
    };

    for (let i = 0; i < capIndices.length; i += 3) {
      const idx0 = capIndices[i];
      const idx1 = capIndices[i + 1];
      const idx2 = capIndices[i + 2];
      const p0 = allPoints[idx0];
      const p1 = allPoints[idx1];
      const p2 = allPoints[idx2];
      if (!p0 || !p1 || !p2) continue;

      const ny = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);
      let a = p0, b = p1, c = p2;
      if ((ny > 0 && normalY < 0) || (ny < 0 && normalY > 0)) {
        b = p2;
        c = p1;
      }
      const y0 = heightFn(a[0], a[1]) + yOffset;
      const y1 = heightFn(b[0], b[1]) + yOffset;
      const y2 = heightFn(c[0], c[1]) + yOffset;
      subdivide(a, b, c, y0, y1, y2, 0);
    }
  }

  /**
   * Build flat horizontal surface (e.g. road surface, parcel slab) with optional heightFn draping and holes.
   */
  addFlatPolygon(ring, yOffset, colorRGB, normalY = 1.0, uvScale = 0.05, altColorRGB = null, heightFn = null,
                 uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, holes = null, solarRGB = null) {
    const cleaned = ensureCCW(cleanRing(ring));
    const n = cleaned.length;
    if (n < 3) return;

    colorRGB = Array.isArray(colorRGB) && colorRGB.length >= 3 ? colorRGB : [0.8, 0.8, 0.8];
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    const capIndices = triangulatePolygon2D(cleaned, holes);
    const allPoints = capIndices.points || capIndices.allPoints || cleaned;

    if (heightFn) {
      this._addSubdividedTerrainTriangles(allPoints, capIndices, heightFn, yOffset, normalY, uvScale,
        r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
    } else {
      const vMap = [];
      for (let i = 0; i < allPoints.length; i++) {
        const p = allPoints[i];
        const u = p[0] * uvScale;
        const v = p[1] * uvScale;
        const py = yOffset;
        const idx = this.addVertex(p[0], py, p[1], 0, normalY, 0, u, v, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        vMap.push(idx);
      }

      for (let i = 0; i < capIndices.length; i += 3) {
        const i0 = vMap[capIndices[i]];
        const i1 = vMap[capIndices[i + 1]];
        const i2 = vMap[capIndices[i + 2]];

        const p0 = allPoints[capIndices[i]];
        const p1 = allPoints[capIndices[i + 1]];
        const p2 = allPoints[capIndices[i + 2]];
        const ny = (p1[1] - p0[1]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[1] - p0[1]);

        if ((ny > 0 && normalY > 0) || (ny < 0 && normalY < 0)) {
          this.addTriangle(i0, i1, i2);
        } else {
          this.addTriangle(i0, i2, i1);
        }
      }
    }
  }

  /**
   * Procedural cylinder or cone with guaranteed outward normals and top cap.
   */
  addCylinder(cx, baseY, cz, rBottom, rTop, height, segments = 16, colorRGB = [0.8, 0.8, 0.8], altColorRGB = null,
              uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, solarRGB = null) {
    const segs = Math.max(3, segments || 16);
    colorRGB = Array.isArray(colorRGB) && colorRGB.length >= 3 ? colorRGB : [0.8, 0.8, 0.8];
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    const isCone = rTop <= 0.001;
    const dr = rBottom - rTop;
    const sideLen = Math.hypot(dr, height);
    const ny = sideLen > 1e-6 ? dr / sideLen : 0;
    const nr = sideLen > 1e-6 ? height / sideLen : 1;

    for (let i = 0; i < segs; i++) {
      const theta0 = (i / segs) * Math.PI * 2;
      const theta1 = ((i + 1) / segs) * Math.PI * 2;
      const cos0 = Math.cos(theta0), sin0 = Math.sin(theta0);
      const cos1 = Math.cos(theta1), sin1 = Math.sin(theta1);

      const n0x = cos0 * nr, n0z = sin0 * nr;
      const n1x = cos1 * nr, n1z = sin1 * nr;

      const u0 = i / segs;
      const u1 = (i + 1) / segs;

      const v0 = this.addVertex(cx + rBottom * cos0, baseY, cz + rBottom * sin0, n0x, ny, n0z, u0, 0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const v1 = this.addVertex(cx + rBottom * cos1, baseY, cz + rBottom * sin1, n1x, ny, n1z, u1, 0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

      const thetaMid = (theta0 + theta1) * 0.5;
      const outNx = Math.cos(thetaMid) * nr;
      const outNz = Math.sin(thetaMid) * nr;

      if (isCone) {
        const vApex = this.addVertex(cx, baseY + height, cz, (n0x + n1x) * 0.5, ny, (n0z + n1z) * 0.5, (u0 + u1) * 0.5, 1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        this.addOutwardTriangle(v0, v1, vApex, outNx, ny, outNz);
      } else {
        const v2 = this.addVertex(cx + rTop * cos1, baseY + height, cz + rTop * sin1, n1x, ny, n1z, u1, 1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        const v3 = this.addVertex(cx + rTop * cos0, baseY + height, cz + rTop * sin0, n0x, ny, n0z, u0, 1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        this.addOutwardQuad(v0, v1, v2, v3, outNx, ny, outNz);
      }
    }

    // Top cap (only if not a cone)
    if (!isCone) {
      const centerIdx = this.addVertex(cx, baseY + height, cz, 0, 1, 0, 0.5, 0.5, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      for (let i = 0; i < segs; i++) {
        const theta0 = (i / segs) * Math.PI * 2;
        const theta1 = ((i + 1) / segs) * Math.PI * 2;
        const cos0 = Math.cos(theta0), sin0 = Math.sin(theta0);
        const cos1 = Math.cos(theta1), sin1 = Math.sin(theta1);

        const vTop0 = this.addVertex(cx + rTop * cos0, baseY + height, cz + rTop * sin0, 0, 1, 0, 0.5 + 0.5 * cos0, 0.5 + 0.5 * sin0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
        const vTop1 = this.addVertex(cx + rTop * cos1, baseY + height, cz + rTop * sin1, 0, 1, 0, 0.5 + 0.5 * cos1, 0.5 + 0.5 * sin1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

        this.addOutwardTriangle(centerIdx, vTop1, vTop0, 0, 1, 0);
      }
    }
  }

  /**
   * Procedural upper hemisphere dome with guaranteed outward normals.
   */
  addHemisphere(cx, baseY, cz, radius, segW = 20, segH = 12, colorRGB = [0.8, 0.8, 0.8], altColorRGB = null,
                uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, solarRGB = null) {
    const sw = Math.max(4, segW || 20);
    const sh = Math.max(2, segH || 12);
    colorRGB = Array.isArray(colorRGB) && colorRGB.length >= 3 ? colorRGB : [0.8, 0.8, 0.8];
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    for (let j = 0; j < sh; j++) {
      const phi0 = (j / sh) * (Math.PI / 2);
      const phi1 = ((j + 1) / sh) * (Math.PI / 2);

      const y0 = baseY + radius * Math.cos(phi0);
      const y1 = baseY + radius * Math.cos(phi1);
      const r0 = radius * Math.sin(phi0);
      const r1 = radius * Math.sin(phi1);

      const vFrac0 = j / sh;
      const vFrac1 = (j + 1) / sh;

      for (let i = 0; i < sw; i++) {
        const theta0 = (i / sw) * Math.PI * 2;
        const theta1 = ((i + 1) / sw) * Math.PI * 2;

        const cos0 = Math.cos(theta0), sin0 = Math.sin(theta0);
        const cos1 = Math.cos(theta1), sin1 = Math.sin(theta1);

        const uFrac0 = i / sw;
        const uFrac1 = (i + 1) / sw;

        const thetaMid = (theta0 + theta1) * 0.5;
        const phiMid = (phi0 + phi1) * 0.5;
        const outNx = Math.sin(phiMid) * Math.cos(thetaMid);
        const outNy = Math.cos(phiMid);
        const outNz = Math.sin(phiMid) * Math.sin(thetaMid);

        if (j === 0) {
          // Zenith apex triangle
          const vApex = this.addVertex(cx, baseY + radius, cz, 0, 1, 0, (uFrac0 + uFrac1) * 0.5, 0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const n10x = (r1 * cos0) / radius, n10y = (y1 - baseY) / radius, n10z = (r1 * sin0) / radius;
          const n11x = (r1 * cos1) / radius, n11y = (y1 - baseY) / radius, n11z = (r1 * sin1) / radius;
          const v10 = this.addVertex(cx + r1 * cos0, y1, cz + r1 * sin0, n10x, n10y, n10z, uFrac0, vFrac1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const v11 = this.addVertex(cx + r1 * cos1, y1, cz + r1 * sin1, n11x, n11y, n11z, uFrac1, vFrac1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          this.addOutwardTriangle(vApex, v11, v10, outNx, outNy, outNz);
        } else {
          const n00x = (r0 * cos0) / radius, n00y = (y0 - baseY) / radius, n00z = (r0 * sin0) / radius;
          const n01x = (r0 * cos1) / radius, n01y = (y0 - baseY) / radius, n01z = (r0 * sin1) / radius;
          const n10x = (r1 * cos0) / radius, n10y = (y1 - baseY) / radius, n10z = (r1 * sin0) / radius;
          const n11x = (r1 * cos1) / radius, n11y = (y1 - baseY) / radius, n11z = (r1 * sin1) / radius;

          const v00 = this.addVertex(cx + r0 * cos0, y0, cz + r0 * sin0, n00x, n00y, n00z, uFrac0, vFrac0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const v01 = this.addVertex(cx + r0 * cos1, y0, cz + r0 * sin1, n01x, n01y, n01z, uFrac1, vFrac0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const v10 = this.addVertex(cx + r1 * cos0, y1, cz + r1 * sin0, n10x, n10y, n10z, uFrac0, vFrac1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const v11 = this.addVertex(cx + r1 * cos1, y1, cz + r1 * sin1, n11x, n11y, n11z, uFrac1, vFrac1, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

          this.addOutwardTriangle(v00, v10, v11, outNx, outNy, outNz);
          this.addOutwardTriangle(v00, v11, v01, outNx, outNy, outNz);
        }
      }
    }
  }

  /**
   * Procedural rotated horizontal quad (+Y upward normal) for sports courts, etc.
   */
  addRotatedQuad(cx, y, cz, width, length, angleRad, colorRGB = [0.8, 0.8, 0.8], altColorRGB = null,
                 uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, solarRGB = null) {
    const hw = width * 0.5;
    const hl = length * 0.5;
    colorRGB = Array.isArray(colorRGB) && colorRGB.length >= 3 ? colorRGB : [0.8, 0.8, 0.8];
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);

    const corners = [
      [-hw, -hl],
      [ hw, -hl],
      [ hw,  hl],
      [-hw,  hl]
    ];

    const indices = corners.map(([lx, lz], idx) => {
      const rx = lx * cosA - lz * sinA;
      const rz = lx * sinA + lz * cosA;
      const u = idx === 1 || idx === 2 ? 1 : 0;
      const v = idx >= 2 ? 1 : 0;
      return this.addVertex(cx + rx, y, cz + rz, 0, 1, 0, u, v, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
    });

    this.addTriangle(indices[0], indices[3], indices[2]);
    this.addTriangle(indices[0], indices[2], indices[1]);
  }

  toBufferGeometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.userData.zoningColors = new Float32Array(this.colors);
    geo.userData.heightColors = new Float32Array(this.altColors);
    geo.userData.uhiColors = new Float32Array(this.uhiColors);
    geo.userData.windColors = new Float32Array(this.windColors);
    geo.userData.viewColors = new Float32Array(this.viewColors);
    geo.userData.heightGradColors = new Float32Array(this.heightGradColors);
    geo.userData.solarColors = new Float32Array(this.solarColors);
    geo.setIndex(this.indices);
    return geo;
  }
}

// --- MAIN 3D CITY BUILDER CLASS ---
export class CityGeometryBuilder {
  constructor(scene, options = {}) {
    this.scene = scene;
    this.options = options;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'CityRoot';
    this.scene.add(this.rootGroup);

    // Groups for layering and solo/ghosting
    this.layers = {
      plinth: new THREE.Group(),
      parcels: new THREE.Group(),
      roads: new THREE.Group(),
      buildings: new THREE.Group(),
      envelopes: new THREE.Group(),
      props: new THREE.Group(),
      traffic: new THREE.Group(),
      boundaries: new THREE.Group(),
      windArrows: new THREE.Group(),
      climateOverlay: new THREE.Group(),
      viewshedRays: new THREE.Group(),
      floodPlane: new THREE.Group(),
      measureTool: new THREE.Group(),
      whatIfPreview: new THREE.Group()
    };

    Object.entries(this.layers).forEach(([name, grp]) => {
      grp.name = `Layer_${name}`;
      this.rootGroup.add(grp);
    });

    // Material library for instant mode switching
    this.displayMode = 'realistic'; // realistic | zoning | height_heatmap | monochrome | uhi | wind | viewshed | height_gradient | solar
    this.materials = new Map();
    this.buildingMeshes = [];
    this.parcelMesh = null;
    this.envelopeMesh = null;
    this.plinthMesh = null;
    this.terrainMesh = null;
    this.gridHelper = null;
    this.parcelGroups = {};
    this.buildingGroups = {};
    this.parkTreesGroup = null;
    this.streetPropsGroup = null;

    // Interactive tools state
    this.floodMesh = null;

    // Terrain data & bounds for exact bilinear height sampling
    this.terrainData = null;
    this.terrainBounds = null;

    // Wind animation streamlines & instanced directional flow markers
    this.windStreamlines = [];
    this.windCurves = [];
    this.windParticles = null;
    this.windParticleState = [];
    this.climateMesh = null;

    // Pickable objects map: id -> data record
    this.interactiveObjects = new Map();

    // Exported building colliders for avatar & drone navigation
    this.buildingColliders = [];

    // Atmospheric Sky Dome, Sun, Moon, Starfield & Clouds
    this.atmosphereGroup = null;
    this.skyMesh = null;
    this.sunOrb = null;
    this.sunCorona = null;
    this.moonOrb = null;
    this.starfield = null;
    this.cloudClusters = [];
    this.cloudMaterial = null;
    this.atmosphereMode = 'day';
    this.qualityPreset = 'balanced';
    this.sunDirection = new THREE.Vector3(0.5, 0.8, 0.3).normalize();
    this.streetlampBulbMeshes = [];
    this.categoryVisibility = {};
    this.activeSoloCategory = null;
    this.terrainDrapeTexture = null;
  }

  getBuildingColliders() {
    return this.buildingColliders;
  }

  _disposeNode(obj) {
    if (!obj) return;
    if (obj.children && obj.children.length > 0) {
      [...obj.children].forEach(child => this._disposeNode(child));
      obj.clear();
    }
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
      else obj.material.dispose();
    }
  }

  clear() {
    this.clearViewshed();
    this.clearMeasure();
    this.clearWhatIfPreview();
    if (this.floodMesh) {
      this._disposeNode(this.floodMesh);
      this.layers.floodPlane.remove(this.floodMesh);
      this.floodMesh = null;
    }
    if (this.terrainDrapeTexture) {
      this.terrainDrapeTexture.dispose();
      this.terrainDrapeTexture = null;
    }
    if (this.atmosphereGroup) {
      this._disposeNode(this.atmosphereGroup);
      this.scene.remove(this.atmosphereGroup);
      this.atmosphereGroup = null;
      this.skyDome = null;
      this.skyMesh = null;
      this.sunMesh = null;
      this.moonMesh = null;
      this.starField = null;
      this.sunOrb = null;
      this.sunCorona = null;
      this.moonOrb = null;
      this.starfield = null;
      this.cloudClusters = [];
      this.cloudMaterial = null;
    }
    Object.values(this.layers).forEach(grp => {
      while (grp.children.length > 0) {
        const obj = grp.children[0];
        this._disposeNode(obj);
        grp.remove(obj);
      }
    });
    this.buildingMeshes = [];
    this.parcelMesh = null;
    this.envelopeMesh = null;
    this.plinthMesh = null;
    this.terrainMesh = null;
    this.gridHelper = null;
    this.parcelGroups = {};
    this.buildingGroups = {};
    this.parkTreesGroup = null;
    this.streetPropsGroup = null;
    this.streetlampBulbMeshes = [];
    this.categoryVisibility = {};
    this.activeSoloCategory = null;
    this.windStreamlines = [];
    this.windCurves = [];
    this.windParticles = null;
    this.windParticleState = [];
    this.climateMesh = null;
    this.interactiveObjects.clear();
    this.buildingColliders = [];
  }

  async build(sceneData, theme = {}, onProgress = null) {
    this.clear();
    this.sceneData = sceneData;
    this.theme = theme;

    const report = async (pct, stage) => {
      if (typeof onProgress === 'function') onProgress(pct, stage);
      // Race rAF against a 32ms timer so background/throttled tabs NEVER hang at 85%
      await new Promise(r => {
        let done = false;
        const finish = () => { if (!done) { done = true; r(); } };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish);
        setTimeout(finish, 32);
      });
    };

    await report(15, 'Loading scene data...');

    // 1. Plinth / Ground
    this.buildGroundPlinth(sceneData.meta, sceneData.terrain, theme);

    // 1b. Atmospheric Sky Dome, Sun, Drifting Clouds & Starfield
    this.initSkyAndAtmosphere(this.terrainBounds || sceneData.meta?.bounds_local);

    // 2. Boundaries
    if (sceneData.boundaries) {
      this.buildBoundaries(sceneData.boundaries);
    }

    await report(35, 'Drape DEM Terrain & Parcels...');

    // 3. Parcels
    if (sceneData.parcels) {
      this.buildParcels(sceneData.parcels);
    }

    // 4. Roads, Sidewalks, Medians, Crosswalks, Markings
    if (sceneData.roads) {
      this.buildRoads(sceneData.roads);
    }

    // 4b. Bake 100% Impenetrable DEM Terrain Drape Canvas (Permanent Fix for grey terrain poke-through)
    this.updateTerrainDrapeCanvas();

    await report(60, 'Building Structures & Landmarks...');

    // 5. Buildings (including Ottoman Mosque, MEB School, Storefront Podiums)
    if (sceneData.buildings) {
      this.buildBuildings(sceneData.buildings);
    }

    // 6. CityEngine Legal Zoning Envelopes
    if (sceneData.envelopes) {
      this.buildZoningEnvelopes(sceneData.envelopes);
    }

    await report(85, 'Finalizing Microclimate & Shaders...');

    // 7. Instanced Props & Smart Park Features
    try {
      this.buildProps(sceneData.props, sceneData.park_features);
    } catch (err) { console.warn('[Planoria] Post-85 props warning:', err); }

    await report(90, 'Initializing Urban Traffic...');

    // 8. Living Multi-Type Traffic Simulation (Sedans, Taxis, Buses, Vans)
    try {
      if (sceneData.roads && sceneData.roads.centerlines) {
        this.trafficManager = new TrafficManager(this.layers.traffic, sceneData.roads.centerlines, (x, z) => this.sampleTerrainHeight(x, z));
      }
    } catch (err) { console.warn('[Planoria] Post-85 traffic warning:', err); }

    await report(95, 'Finalizing Wind & Climate Overlays...');

    // 9. 3D Wind Streamlines (Visible in 'wind' mode)
    try {
      this.buildWindStreamlines(sceneData.analytics?.wind_streamlines, sceneData.meta?.bounds_local);
    } catch (err) { console.warn('[Planoria] Post-85 wind warning:', err); }

    // 10. Draped Climate Raster Overlay (Visible in 'uhi' mode)
    try {
      this.buildClimateOverlay(sceneData.climate, sceneData.meta?.bounds_local);
    } catch (err) { console.warn('[Planoria] Post-85 climate warning:', err); }

    await report(100, 'Ready!');
  }

  applyTheme(theme = {}) {
    this.theme = theme;
    if (this.plinthMesh?.material?.color && theme.plinth) {
      this.plinthMesh.material.color.set(theme.plinth);
    }
    if (this.terrainMesh?.material?.color && theme.ground) {
      this.terrainMesh.material.color.set(theme.ground);
    }
    if (this.gridHelper && theme.grid) {
      const col = new THREE.Color(theme.grid);
      const colorAttr = this.gridHelper.geometry?.attributes?.color;
      if (colorAttr) {
        for (let i = 0; i < colorAttr.count; i++) {
          colorAttr.setXYZ(i, col.r, col.g, col.b);
        }
        colorAttr.needsUpdate = true;
      }
      if (this.gridHelper.material?.color) {
        this.gridHelper.material.color.set(theme.grid);
      }
    }
  }

  // --- EXACT BILINEAR TERRAIN DEM SAMPLER ---
  sampleTerrainHeight(x, z) {
    if (!this.terrainData || !this.terrainData.heights || !this.terrainData.heights.length) {
      return 0.0;
    }
    const tb = this.terrainBounds;
    if (!tb || tb.width <= 0 || tb.depth <= 0) return 0.0;
    const cols = this.terrainData.cols;
    const rows = this.terrainData.rows;
    if (!cols || !rows || cols < 2 || rows < 2) {
      return this.terrainData.heights[0] || 0.0;
    }

    const u = (x - tb.minX) / tb.width;
    const v = (z - tb.minZ) / tb.depth;
    const clampedU = Math.max(0, Math.min(1, u));
    const clampedV = Math.max(0, Math.min(1, v));

    const gx = clampedU * (cols - 1);
    const gz = clampedV * (rows - 1);

    const ix0 = Math.floor(gx);
    const ix1 = Math.min(cols - 1, ix0 + 1);
    const iz0 = Math.floor(gz);
    const iz1 = Math.min(rows - 1, iz0 + 1);

    const fx = gx - ix0;
    const fz = gz - iz0;

    const heights = this.terrainData.heights;
    const h00 = heights[iz0 * cols + ix0] ?? 0;
    const h10 = heights[iz0 * cols + ix1] ?? 0;
    const h01 = heights[iz1 * cols + ix0] ?? 0;
    const h11 = heights[iz1 * cols + ix1] ?? 0;

    const h0 = h00 * (1 - fx) + h10 * fx;
    const h1 = h01 * (1 - fx) + h11 * fx;
    return h0 * (1 - fz) + h1 * fz;
  }

  // --- 1. GROUND PLINTH / TERRAIN ---
  buildGroundPlinth(meta, terrain, theme) {
    const bounds = meta?.bounds_local || { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
    const rawWidth = Math.max(20, (bounds.maxX - bounds.minX) || 400);
    const rawDepth = Math.max(20, (bounds.maxZ - bounds.minZ) || 400);
    const pad = Math.min(Math.max(40, Math.max(rawWidth, rawDepth) * 0.08), 500);
    const width = Math.min(Math.max(rawWidth + pad * 2, 200), 25000);
    const depth = Math.min(Math.max(rawDepth + pad * 2, 200), 25000);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;

    const planeMinX = centerX - width / 2;
    const planeMaxX = centerX + width / 2;
    const planeMinZ = centerZ - depth / 2;
    const planeMaxZ = centerZ + depth / 2;

    this.terrainBounds = {
      minX: planeMinX, maxX: planeMaxX,
      minZ: planeMinZ, maxZ: planeMaxZ,
      width, depth, centerX, centerZ
    };

    if (terrain && terrain.heights && terrain.cols && terrain.rows) {
      this.terrainData = terrain;
      // Align DEM PlaneGeometry strictly to the exact terrain.minX..maxX, minZ..maxZ bounds
      const hasExactBounds = (
        Number.isFinite(terrain.minX) && Number.isFinite(terrain.maxX) &&
        Number.isFinite(terrain.minZ) && Number.isFinite(terrain.maxZ) &&
        terrain.maxX > terrain.minX && terrain.maxZ > terrain.minZ
      );
      const tMinX = hasExactBounds ? terrain.minX : planeMinX;
      const tMaxX = hasExactBounds ? terrain.maxX : planeMaxX;
      const tMinZ = hasExactBounds ? terrain.minZ : planeMinZ;
      const tMaxZ = hasExactBounds ? terrain.maxZ : planeMaxZ;
      const tWidth = Math.max(10, tMaxX - tMinX);
      const tDepth = Math.max(10, tMaxZ - tMinZ);
      const tCenterX = (tMinX + tMaxX) * 0.5;
      const tCenterZ = (tMinZ + tMaxZ) * 0.5;

      this.terrainBounds = {
        minX: tMinX, maxX: tMaxX,
        minZ: tMinZ, maxZ: tMaxZ,
        width: tWidth, depth: tDepth,
        centerX: tCenterX, centerZ: tCenterZ
      };

      // PlaneGeometry rotated -Math.PI/2 maps row 0 -> minZ (North), row rows-1 -> maxZ (South)
      const geo = new THREE.PlaneGeometry(tWidth, tDepth, terrain.cols - 1, terrain.rows - 1);
      geo.rotateX(-Math.PI / 2);
      geo.translate(tCenterX, 0, tCenterZ);

      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (terrain.heights[i] !== undefined) {
          // Offset visual DEM mesh -0.14m below mathematical sampleTerrainHeight() so draped parcels & roads never z-fight or tear
          pos.setY(i, terrain.heights[i] - 0.14);
        }
      }
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        color: theme.ground || '#2d3436',
        roughness: 0.88,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.terrainMesh = mesh;
      this.layers.plinth.add(mesh);

      // Subtle sub-terrain base slab so sloped edges never expose void underneath
      const apronGeo = new THREE.BoxGeometry(Math.max(width, tWidth + 80), 2.0, Math.max(depth, tDepth + 80));
      const apronMat = new THREE.MeshStandardMaterial({
        color: theme.plinth || '#181b1e',
        roughness: 0.95
      });
      const apronMesh = new THREE.Mesh(apronGeo, apronMat);
      apronMesh.position.set(tCenterX, -3.6, tCenterZ);
      this.plinthMesh = apronMesh;
      this.layers.plinth.add(apronMesh);
    } else {
      this.terrainData = null;
      const plinthGeo = new THREE.BoxGeometry(width, 1.2, depth);
      const plinthMat = new THREE.MeshStandardMaterial({
        color: theme.plinth || '#181b1e',
        roughness: 0.95
      });
      const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
      plinthMesh.position.set(centerX, -0.6, centerZ);
      plinthMesh.receiveShadow = true;
      this.plinthMesh = plinthMesh;
      this.layers.plinth.add(plinthMesh);

      const gridHelper = new THREE.GridHelper(Math.max(width, depth), 40, theme.grid || '#34495e', theme.grid || '#2c3e50');
      gridHelper.position.set(centerX, 0.005, centerZ);
      gridHelper.material.opacity = 0.35;
      gridHelper.material.transparent = true;
      this.gridHelper = gridHelper;
      this.layers.plinth.add(gridHelper);
    }

    // Initialize reflective flood screening plane spanning the computed terrain bounds
    this._initFloodPlane();
  }

  // --- 2. BOUNDARIES ---
  buildBoundaries(boundaries) {
    if (!boundaries || boundaries.length === 0) return;
    const points = [];
    const colors = [];

    boundaries.forEach(b => {
      const parts = unwrapPolygonParts(b.rings);
      const [r, g, bColor] = parseHexColor(b.color || '#e74c3c');

      parts.forEach(poly => {
        const ext = cleanRing(poly[0]);
        if (ext.length < 2) return;
        const n = ext.length;
        for (let i = 0; i < n; i++) {
          const nextIdx = (i + 1) % n;
          const y0 = this.sampleTerrainHeight(ext[i][0], ext[i][1]) + 0.35;
          const y1 = this.sampleTerrainHeight(ext[nextIdx][0], ext[nextIdx][1]) + 0.35;
          points.push(
            ext[i][0], y0, ext[i][1],
            ext[nextIdx][0], y1, ext[nextIdx][1]
          );
          colors.push(r, g, bColor, r, g, bColor);
        }
      });
    });

    if (points.length === 0) return;

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      linewidth: 2
    });
    const lineSegs = new THREE.LineSegments(lineGeo, lineMat);
    this.layers.boundaries.add(lineSegs);
  }

  // --- 3. PARCELS ---
  buildParcels(parcels) {
    const groupBatches = new Map();
    const heightFn = (x, z) => this.sampleTerrainHeight(x, z);

    parcels.forEach(p => {
      const grp = p.group || 'other';
      if (!groupBatches.has(grp)) {
        groupBatches.set(grp, new BatchedGeometryBuilder());
      }
      const batcher = groupBatches.get(grp);
      const parts = unwrapPolygonParts(p.rings);
      // Statutory MPYY color lookup: industrial -> #8b5cf6 Purple base (Image 5 fix!), education -> #2563eb, etc.
      const mpyyHex = MPYY_FUNCTION_COLORS[p.category] || MPYY_FUNCTION_COLORS[p.group] || p.color || '#dfe6e9';
      const colorRGB = parseHexColor(mpyyHex);

      parts.forEach(poly => {
        const ext = cleanRing(poly[0]);
        const holes = poly.length > 1 ? poly.slice(1) : null;
        // Draped parcel top at terrainY + 0.30 with downward skirt -0.8m (Zero terrain clipping on slopes!)
        batcher.extrudePolygon(ext, 0, 0, colorRGB, 0.1, true, null, heightFn, -0.8, 0.30, null, null, null, null, holes);
      });
    });

    groupBatches.forEach((batcher, grp) => {
      const geo = batcher.toBufferGeometry();
      if (!geo.attributes.position || geo.attributes.position.count === 0) {
        geo.dispose();
        return;
      }
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.userData = { group: grp, isParcel: true };

      const grpNode = new THREE.Group();
      grpNode.name = `ParcelGroup_${grp}`;
      grpNode.add(mesh);
      this.parcelGroups[grp] = grpNode;
      this.layers.parcels.add(grpNode);
      if (!this.parcelMesh) this.parcelMesh = mesh;
    });
  }

  // --- 4. ROADS, SIDEWALKS, MEDIANS, CROSSWALKS, MARKINGS ---
  buildRoads(roads) {
    if (!roads || typeof roads !== 'object') return;
    const heightFn = (x, z) => this.sampleTerrainHeight(x, z);

    // 4a. Asphalt carriageways (Draped at terrainY + 0.44 with polygonOffset)
    // Punches out interior courtyard/block holes with ShapeUtils -> Zero black asphalt sheet!
    if (roads.carriageways) {
      const asphaltBatch = new BatchedGeometryBuilder();
      const asphaltColor = [0.14, 0.15, 0.16];

      roads.carriageways.forEach(cw => {
        const parts = unwrapPolygonParts(cw.rings);
        parts.forEach(poly => {
          const holes = poly.length > 1 ? poly.slice(1) : null;
          asphaltBatch.addFlatPolygon(poly[0], 0.44, asphaltColor, 1.0, 0.1, null, heightFn, null, null, null, null, holes);
        });
      });

      const asphaltGeo = asphaltBatch.toBufferGeometry();
      const asphaltMat = new THREE.MeshStandardMaterial({
        map: textureGen.getAsphalt(),
        roughness: 0.92,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
      const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
      asphaltMesh.receiveShadow = true;
      this.layers.roads.add(asphaltMesh);
    }

    // 4b. Curbed Sidewalks (Draped top at terrainY + 0.60, bottom skirt at terrainY + 0.30)
    if (roads.sidewalks) {
      const swBatch = new BatchedGeometryBuilder();
      const swColor = [0.82, 0.85, 0.88];

      roads.sidewalks.forEach(sw => {
        const parts = unwrapPolygonParts(sw.rings);
        parts.forEach(poly => {
          const holes = poly.length > 1 ? poly.slice(1) : null;
          swBatch.extrudePolygon(poly[0], 0, 0, swColor, 0.12, true, null, heightFn, 0.30, 0.60, null, null, null, null, holes);
        });
      });

      const swGeo = swBatch.toBufferGeometry();
      const swMat = new THREE.MeshStandardMaterial({
        map: textureGen.getPaverSidewalk(),
        roughness: 0.90,
        metalness: 0.05
      });
      const swMesh = new THREE.Mesh(swGeo, swMat);
      swMesh.receiveShadow = true;
      this.layers.roads.add(swMesh);
    }

    // 4c. Medians (Grass curbed top at terrainY + 0.66, bottom skirt at terrainY + 0.32)
    if (roads.medians) {
      const medBatch = new BatchedGeometryBuilder();
      const grassColor = [0.18, 0.65, 0.28];

      roads.medians.forEach(m => {
        const parts = unwrapPolygonParts(m.rings);
        parts.forEach(poly => {
          const holes = poly.length > 1 ? poly.slice(1) : null;
          medBatch.extrudePolygon(poly[0], 0, 0, grassColor, 0.2, true, null, heightFn, 0.32, 0.66, null, null, null, null, holes);
        });
      });

      const medGeo = medBatch.toBufferGeometry();
      const medMat = new THREE.MeshStandardMaterial({
        map: textureGen.getGrass(),
        roughness: 0.9
      });
      this.layers.roads.add(new THREE.Mesh(medGeo, medMat));
    }

    // 4d. Bike Lanes (Draped at terrainY + 0.46)
    if (roads.bike_lanes) {
      const bikeBatch = new BatchedGeometryBuilder();
      const bikeColor = [0.12, 0.55, 0.72];

      roads.bike_lanes.forEach(bl => {
        const parts = unwrapPolygonParts(bl.rings);
        parts.forEach(poly => {
          const holes = poly.length > 1 ? poly.slice(1) : null;
          bikeBatch.addFlatPolygon(poly[0], 0.46, bikeColor, 1.0, 0.1, null, heightFn, null, null, null, null, holes);
        });
      });

      const bikeGeo = bikeBatch.toBufferGeometry();
      const bikeMat = new THREE.MeshStandardMaterial({
        color: '#0984e3',
        roughness: 0.75,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      });
      this.layers.roads.add(new THREE.Mesh(bikeGeo, bikeMat));
    }

    // 4e. Zebra Crosswalks (Draped at terrainY + 0.48, polygonOffset -4, -4)
    if (roads.crosswalks && roads.crosswalks.length > 0) {
      const cwMat = new THREE.MeshStandardMaterial({
        map: textureGen.getZebraCrosswalk(),
        roughness: 0.8,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4
      });
      const cwGeo = new THREE.PlaneGeometry(1, 1);
      cwGeo.rotateX(-Math.PI / 2);
      const instMesh = new THREE.InstancedMesh(cwGeo, cwMat, roads.crosswalks.length);
      const dummy = new THREE.Object3D();

      roads.crosswalks.forEach((cw, idx) => {
        const w = cw.width_m || 3.0;
        const l = cw.length_m || 8.0;
        const groundY = this.sampleTerrainHeight(cw.cx, cw.cz);
        dummy.position.set(cw.cx, groundY + 0.48, cw.cz);
        dummy.rotation.set(0, -(cw.angle_rad || 0), 0);
        dummy.scale.set(w, 1, l);
        dummy.updateMatrix();
        instMesh.setMatrixAt(idx, dummy.matrix);
      });
      instMesh.instanceMatrix.needsUpdate = true;
      instMesh.receiveShadow = true;
      this.layers.roads.add(instMesh);
    }

    // 4f. Lane Markings (Draped at terrainY + 0.47)
    if (roads.lane_markings) {
      const markPoints = [];
      roads.lane_markings.forEach(lm => {
        if (!lm.pts || lm.pts.length < 2) return;
        for (let i = 0; i < lm.pts.length - 1; i++) {
          const y0 = this.sampleTerrainHeight(lm.pts[i][0], lm.pts[i][1]) + 0.47;
          const y1 = this.sampleTerrainHeight(lm.pts[i + 1][0], lm.pts[i + 1][1]) + 0.47;
          markPoints.push(
            new THREE.Vector3(lm.pts[i][0], y0, lm.pts[i][1]),
            new THREE.Vector3(lm.pts[i + 1][0], y1, lm.pts[i + 1][1])
          );
        }
      });

      if (markPoints.length > 0) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints(markPoints);
        const lineMat = new THREE.LineBasicMaterial({
          color: '#ffffff',
          linewidth: 2
        });
        this.layers.roads.add(new THREE.LineSegments(lineGeo, lineMat));
      }
    }
  }

  // --- 5. BUILDINGS (Zero Floating Gaps, Solid Foundations & Storefronts) ---
  buildBuildings(buildings) {
    const getBuildingGroup = (grp) => {
      if (!this.buildingGroups[grp]) {
        const g = new THREE.Group();
        g.name = `BuildingGroup_${grp}`;
        this.layers.buildings.add(g);
        this.buildingGroups[grp] = g;
      }
      return this.buildingGroups[grp];
    };

    const matConfigs = {
      residential: { wallTex: textureGen.getResidentialPaletteFacade(0), roofTex: textureGen.getTerracottaTiles() },
      residential_sparse: { wallTex: textureGen.getResidentialPaletteFacade(0), roofTex: textureGen.getTerracottaTiles() },
      residential_low: { wallTex: textureGen.getResidentialPaletteFacade(1), roofTex: textureGen.getTerracottaTiles() },
      residential_medium_0: { wallTex: textureGen.getResidentialPaletteFacade(3), roofTex: textureGen.getTerracottaTiles() },
      residential_medium_1: { wallTex: textureGen.getResidentialPaletteFacade(4), roofTex: textureGen.getTerracottaTiles(), roofColor: '#b45309' },
      residential_high: { wallTex: textureGen.getResidentialPaletteFacade(2), roofTex: null, roofColor: '#475569' },
      residential_dev: { wallTex: textureGen.getResidentialPaletteFacade(5), roofTex: null, roofColor: '#334155' },
      mixed_use_upper: { wallTex: textureGen.getResidentialPaletteFacade(3), roofTex: null, roofColor: '#64748b' },
      arch_trim: { wallTex: null, roofTex: null, roofColor: '#ffffff' },
      glass_tower: { wallTex: textureGen.getGlassTowerFacade(), roofTex: null, roofColor: '#34495e' },
      commercial: { wallTex: textureGen.getCommercialStorefront(), roofTex: null, roofColor: '#2c3e50' },
      school: { wallTex: textureGen.getSchoolFacade(), roofTex: textureGen.getTerracottaTiles(), roofColor: '#b45309' },
      health: { wallTex: textureGen.getHealthHospitalFacade(), roofTex: null, roofColor: '#f8fafc' },
      sports_hall: { wallTex: textureGen.getSportsHallFacade(), roofTex: textureGen.getCorrugatedSteel(), roofColor: '#94a3b8' },
      industrial_0: { wallTex: textureGen.getIndustrialVariantFacade(0), roofTex: textureGen.getCorrugatedSteel(), roofColor: '#94a3b8' },
      industrial_1: { wallTex: textureGen.getIndustrialVariantFacade(1), roofTex: null, roofColor: '#0d9488' },
      industrial_2: { wallTex: textureGen.getIndustrialVariantFacade(2), roofTex: textureGen.getCorrugatedSteel(), roofColor: '#334155' },
      industrial: { wallTex: textureGen.getIndustrialFacade(), roofTex: textureGen.getCorrugatedSteel(), roofColor: '#94a3b8' },
      mosque: { wallTex: textureGen.getKufekiStone(), roofTex: textureGen.getLeadDomePatina() },
      mosque_annex: { wallTex: textureGen.getKufekiStone(), roofTex: null, roofColor: '#78716c' },
      mixed_use_shop_0: { wallTex: textureGen.getTurkishShopfront(0), roofTex: null, roofColor: '#059669' },
      mixed_use_shop_1: { wallTex: textureGen.getTurkishShopfront(1), roofTex: null, roofColor: '#c2410c' },
      mixed_use_shop_2: { wallTex: textureGen.getTurkishShopfront(2), roofTex: null, roofColor: '#1e3a8a' },
      mixed_use_shop_3: { wallTex: textureGen.getTurkishShopfront(3), roofTex: null, roofColor: '#d97706' },
      stadium: { wallTex: textureGen.getSportsHallFacade(), roofTex: null, roofColor: '#f1f5f9' },
      generic: { wallTex: textureGen.getCorrugatedSteel(), roofTex: null, roofColor: '#95a5a6' }
    };

    const batches = new Map();
    const getBatch = (grp, archKey) => {
      const key = `${grp}::${archKey}`;
      if (!batches.has(key)) {
        batches.set(key, {
          group: grp,
          archKey,
          walls: new BatchedGeometryBuilder(),
          roofs: new BatchedGeometryBuilder()
        });
      }
      return batches.get(key);
    };

    // 4 Batched striped awnings for mixed-use buildings (1 draw call per variant!)
    const awningBatches = [0, 1, 2, 3].map(() => new BatchedGeometryBuilder());

    buildings.forEach(b => {
      const archetype = b.archetype || 'residential_pitched';
      const category = b.category || 'residential_medium';
      const grp = b.group || 'other';
      const targetGroup = getBuildingGroup(grp);
      const fp = ensureCCW(cleanRing(b.footprint));
      if (fp.length < 3) return;

      const height = b.height_m || 15.0;
      // Turkish MPYY Ek-1 statutory color lookup: Solid MPYY statutory colors in Functions (MPYY) mode!
      const mpyyColorHex = MPYY_FUNCTION_COLORS[category] || MPYY_FUNCTION_COLORS[archetype] || MPYY_FUNCTION_COLORS[grp] || b.color || '#d97706';
      const zoningColor = parseHexColor(mpyyColorHex);
      const heightColor = getHeightHeatmapColor(height);

      // Register building collider bounding box for avatar/drone physics
      let cMinX = Infinity, cMaxX = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
      fp.forEach(pt => {
        if (pt[0] < cMinX) cMinX = pt[0];
        if (pt[0] > cMaxX) cMaxX = pt[0];
        if (pt[1] < cMinZ) cMinZ = pt[1];
        if (pt[1] > cMaxZ) cMaxZ = pt[1];
      });
      this.buildingColliders.push({
        minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ,
        fp, height, id: b.id || ''
      });

      // Per-building research analysis metrics
      const uhiColor = getUhiHeatmapColor(b.uhi_index);
      const windColor = getWindBlockageColor(b.wind_blockage_score);
      const viewColor = getViewOpennessColor(b.view_openness_pct);
      const gradColor = getHeightGradColor(height);
      const solarColor = getSolarHeatmapColor(b.solar_hours);

      // Terrain elevation sampling at all footprint corners
      let minTerrainY = Infinity;
      let maxTerrainY = -Infinity;
      fp.forEach(pt => {
        const ty = this.sampleTerrainHeight(pt[0], pt[1]);
        if (ty < minTerrainY) minTerrainY = ty;
        if (ty > maxTerrainY) maxTerrainY = ty;
      });
      if (!Number.isFinite(minTerrainY)) {
        minTerrainY = maxTerrainY = b.base_y || 0.15;
      }

      // Solid foundation skirt buried 2.5m into slope -> ZERO GAPS!
      const foundY = minTerrainY - 2.5;
      const roofBaseY = maxTerrainY + height;
      const wallTotalH = roofBaseY - foundY;

      // Select batch target based on archetype, category, and facade style
      const facadeStyle = b.facade_style || '';
      let archKey = 'residential_medium_0';

      if (archetype === 'stadium' || b.special?.stadium) {
        archKey = 'stadium';
      } else if (b.special && b.special.mosque) {
        archKey = (b.special?.mosque?.is_annex || category === 'mosque_annex' || archetype === 'mosque_annex') ? 'mosque_annex' : 'mosque';
      } else if (archetype === 'mosque_annex' || category === 'worship') {
        archKey = 'mosque_annex';
      } else if ((b.special && b.special.school) || category === 'education' || archetype === 'school_campus') {
        archKey = 'school';
      } else if (category === 'health' || facadeStyle === 'health' || archetype === 'hospital') {
        archKey = 'health';
      } else if (archetype === 'sports_hall' || category === 'sports' || category === 'social_sports') {
        archKey = 'sports_hall';
      } else if (category === 'industrial' || category === 'storage_wholesale' || archetype === 'industrial_hall' || grp === 'industrial') {
        const indVar = Math.abs(((b.id ? b.id.charCodeAt(b.id.length - 1) : 0) + Math.round(fp[0][0] || 0)) % 3);
        archKey = `industrial_${indVar}`;
      } else if (archetype === 'residential_tower' || archetype === 'commercial_glazed') {
        archKey = 'glass_tower';
      } else if (category === 'commercial') {
        archKey = 'commercial';
      } else if (category === 'mixed_use' || b.podium_floors > 0) {
        const varIdx = (typeof b.shop_variant === 'number')
          ? Math.abs(Math.floor(b.shop_variant)) % 4
          : Math.abs(((b.id ? b.id.charCodeAt(b.id.length - 1) : 0) + (Math.round(fp[0][0]) || 0)) % 4);
        archKey = `mixed_use_shop_${varIdx}`;
      } else if (category === 'residential_sparse' || facadeStyle === 'residential_sparse') {
        archKey = 'residential_sparse';
      } else if (category === 'residential_low' || facadeStyle === 'residential_low') {
        archKey = 'residential_low';
      } else if (category === 'residential_dev' || facadeStyle === 'residential_dev' || archetype === 'residential_dev') {
        archKey = 'residential_dev';
      } else if (category === 'residential_high' || category === 'residential_very_high' || facadeStyle === 'residential_high' || b.floors >= 7) {
        archKey = 'residential_high';
      } else if (category === 'residential_medium' || category === 'residential') {
        const hash = Math.abs(((b.id ? b.id.charCodeAt(b.id.length - 1) : 0) + Math.round(fp[0][0] || 0)) % 2);
        archKey = `residential_medium_${hash}`;
      } else {
        archKey = 'generic';
      }

      const targetBatch = getBatch(grp, archKey);

      // 0. 3D Open-Bowl Stadium Synthesis
      if (archKey === 'stadium') {
        this.synthesizeStadium(b, targetBatch, zoningColor, foundY, roofBaseY, maxTerrainY, height, heightColor, targetGroup, uhiColor, windColor, viewColor, gradColor, solarColor);
      }
      // 1. Mixed-Use with explicit Tower Footprint
      else if (b.podium_floors > 0 && b.tower_footprint && b.tower_footprint.length >= 3) {
        const podiumH = (b.ground_floor_h || 4.3) + (b.podium_floors - 1) * (b.upper_floor_h || 3.0);
        const towerH = Math.max(3.0, height - podiumH);
        const podiumRoofY = maxTerrainY + podiumH;
        const podiumWallH = podiumRoofY - foundY;

        const podiumBatch = getBatch(grp, 'commercial');
        const towerBatch = getBatch(grp, 'glass_tower');

        podiumBatch.walls.extrudePolygon(fp, foundY, podiumWallH, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        const towerFp = ensureCCW(cleanRing(b.tower_footprint));
        towerBatch.walls.extrudePolygon(towerFp, podiumRoofY, towerH, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
        towerBatch.roofs.addFlatPolygon(towerFp, roofBaseY, zoningColor, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, null, solarColor);
      }
      // 2. Mixed-Use Storefront Base on Single Real Footprint (Commercial retail ground floor + residential/tower above)
      else if ((b.podium_floors > 0 || category === 'mixed_use') && !b.tower_footprint) {
        const podiumH = b.ground_floor_h || 4.3; // tall 4.3m commercial ground floor!
        const podiumRoofY = maxTerrainY + podiumH;
        const podiumWallH = podiumRoofY - foundY;
        const upperH = Math.max(3.0, height - podiumH);

        const varIdx = (typeof b.shop_variant === 'number')
          ? Math.abs(Math.floor(b.shop_variant)) % 4
          : Math.abs(((b.id ? b.id.charCodeAt(b.id.length - 1) : 0) + (Math.round(fp[0][0]) || 0)) % 4);
        const commBatch = getBatch(grp, `mixed_use_shop_${varIdx}`);
        const upperBatch = getBatch(grp, 'mixed_use_upper');

        // Ground floor commercial shopfronts with clampVerticalUV = true (Fixes Image 7 duplicate shopfront text!)
        commBatch.walls.extrudePolygon(fp, foundY, podiumWallH, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor, true);

        // Projecting dark-trim cornice band (+0.35m ledge) separating retail from upper residential
        const ledgeH = 0.35;
        commBatch.roofs.extrudePolygon(fp, podiumRoofY - 0.1, ledgeH, [0.18, 0.20, 0.24], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        // 3D Architectural Depth: Projecting floor cornice lip (+0.28m) at podium level
        if (this.qualityPreset !== 'fast') {
          let cx = 0, cz = 0;
          fp.forEach(p => { cx += p[0]; cz += p[1]; });
          cx /= fp.length; cz /= fp.length;
          const lipRing = fp.map(p => [cx + (p[0] - cx) * 1.025, cz + (p[1] - cz) * 1.025]);
          commBatch.roofs.extrudePolygon(lipRing, podiumRoofY - 0.14, 0.24, [0.22, 0.24, 0.28], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
        }

        // Upper residential floors
        upperBatch.walls.extrudePolygon(fp, podiumRoofY + 0.2, upperH - 0.2, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        // Modern flat parapet roof
        upperBatch.roofs.addFlatPolygon(fp, roofBaseY, zoningColor, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        // 3D Slanted Striped Shopfront Awning (Tente) strictly protruding OUTWARD along primary facade edge
        let bestP0 = fp[0], bestP1 = fp[1], maxLen = 0;
        if (b.awning_edge && b.awning_edge.length >= 2) {
          bestP0 = b.awning_edge[0];
          bestP1 = b.awning_edge[1];
        } else {
          for (let i = 0; i < fp.length; i++) {
            const pA = fp[i];
            const pB = fp[(i + 1) % fp.length];
            const len = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
            if (len > maxLen) {
              maxLen = len;
              bestP0 = pA;
              bestP1 = pB;
            }
          }
        }
        const dx = bestP1[0] - bestP0[0];
        const dz = bestP1[1] - bestP0[1];
        const edgeLen = Math.hypot(dx, dz);
        if (edgeLen > 1.8) {
          let nx = -dz / edgeLen;
          let nz = dx / edgeLen;
          // Ensure awning normal points strictly OUTWARD away from building center
          let bcx = 0, bcz = 0;
          fp.forEach(pt => { bcx += pt[0]; bcz += pt[1]; });
          bcx /= fp.length; bcz /= fp.length;
          const midX = (bestP0[0] + bestP1[0]) * 0.5;
          const midZ = (bestP0[1] + bestP1[1]) * 0.5;
          if ((midX - bcx) * nx + (midZ - bcz) * nz < 0) {
            nx = -nx;
            nz = -nz;
          }
          const overhang = 1.6;
          const yBack = maxTerrainY + 3.6;
          const yFront = maxTerrainY + 2.8;

          const a0 = [bestP0[0], yBack, bestP0[1]];
          const a1 = [bestP1[0], yBack, bestP1[1]];
          const a2 = [bestP1[0] + nx * overhang, yFront, bestP1[1] + nz * overhang];
          const a3 = [bestP0[0] + nx * overhang, yFront, bestP0[1] + nz * overhang];

          const awBatch = awningBatches[varIdx];
          const [zr, zg, zb] = zoningColor;
          const [hr, hg, hb] = heightColor || zoningColor;
          const [ur, ug, ub] = uhiColor || zoningColor;
          const [wr, wg, wb] = windColor || zoningColor;
          const [vr, vg, vb] = viewColor || zoningColor;
          const [gr, gg, gb] = gradColor || zoningColor;
          const [sr, sg, sb] = solarColor || zoningColor;

          const i0 = awBatch.addVertex(a0[0], a0[1], a0[2], 0, 0.9, 0, 0, 0, zr, zg, zb, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const i1 = awBatch.addVertex(a1[0], a1[1], a1[2], 0, 0.9, 0, edgeLen * 0.5, 0, zr, zg, zb, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const i2 = awBatch.addVertex(a2[0], a2[1], a2[2], 0, 0.9, 0, edgeLen * 0.5, 1, zr, zg, zb, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          const i3 = awBatch.addVertex(a3[0], a3[1], a3[2], 0, 0.9, 0, 0, 1, zr, zg, zb, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
          awBatch.addQuad(i0, i1, i2, i3);
        }
      }
      // 3. Clinical Hospital Facility Synthesis + Blender Helipad, Entrance & Rooftop HVAC
      else if (archKey === 'health') {
        targetBatch.walls.extrudePolygon(fp, foundY, wallTotalH, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);
        targetBatch.roofs.addFlatPolygon(fp, roofBaseY, zoningColor, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        // Floor cornice bands & parapet on clinical facilities
        if (this.qualityPreset !== 'fast' && wallTotalH >= 5.5) {
          const numFl = Math.max(2, Math.floor(wallTotalH / 3.4));
          for (let fl = 1; fl < numFl; fl++) {
            const flY = maxTerrainY + fl * 3.4;
            targetBatch.roofs.extrudePolygon(fp, flY - 0.12, 0.22, [0.90, 0.93, 0.96], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
          }
        }

        const fpArea = b.footprint_area_m2 || Math.abs(signedAreaXZ(fp));
        let hcx = 0, hcz = 0;
        fp.forEach(p => { hcx += p[0]; hcz += p[1]; });
        hcx /= fp.length; hcz /= fp.length;

        if (fpArea >= 400 || b.special?.helipad) {
          if (hasAsset('hospital_helipad')) {
            const heliGrp = cloneAssetGroup('hospital_helipad');
            if (heliGrp) {
              const s = Math.min(1.25, Math.max(0.75, Math.min(b.width_m || 20, b.depth_m || 20) / 18.0));
              heliGrp.scale.set(s, s, s);
              heliGrp.position.set(hcx, roofBaseY + 0.02, hcz);
              targetGroup.add(heliGrp);
            }
          } else {
            const padR = Math.min(7.5, Math.max(4.5, Math.min(b.width_m || 20, b.depth_m || 20) * 0.32));
            const heliGeo = new THREE.CircleGeometry(padR, 28);
            heliGeo.rotateX(-Math.PI / 2);
            const heliMat = new THREE.MeshStandardMaterial({
              map: textureGen.getHelipadTexture(),
              roughness: 0.72,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2
            });
            const heliMesh = new THREE.Mesh(heliGeo, heliMat);
            heliMesh.position.set(hcx, roofBaseY + 0.14, hcz);
            heliMesh.receiveShadow = true;
            targetGroup.add(heliMesh);
          }

          // Blender Hospital Ambulance Entrance Canopy on longest ground-floor facade edge
          if (hasAsset('hospital_entrance') && targetGroup) {
            let bestA = fp[0], bestB = fp[1], bestL = 0;
            for (let i = 0; i < fp.length; i++) {
              const pA = fp[i], pB = fp[(i + 1) % fp.length];
              const d = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
              if (d > bestL) { bestL = d; bestA = pA; bestB = pB; }
            }
            if (bestL >= 10.0) {
              const ex = (bestA[0] + bestB[0]) * 0.5;
              const ez = (bestA[1] + bestB[1]) * 0.5;
              let enx = -(bestB[1] - bestA[1]) / bestL;
              let enz = (bestB[0] - bestA[0]) / bestL;
              if ((ex - hcx) * enx + (ez - hcz) * enz < 0) { enx = -enx; enz = -enz; }
              const entGrp = cloneAssetGroup('hospital_entrance');
              if (entGrp) {
                const ey = this.sampleTerrainHeight(ex + enx * 2.5, ez + enz * 2.5);
                entGrp.position.set(ex + enx * 2.4, ey, ez + enz * 2.4);
                entGrp.rotation.y = Math.atan2(enx, enz);
                targetGroup.add(entGrp);
              }
            }
          }
        } else if (hasAsset('rooftop_hvac') && targetGroup && fpArea >= 120) {
          const hvacGrp = cloneAssetGroup('rooftop_hvac');
          if (hvacGrp) {
            hvacGrp.position.set(hcx, roofBaseY + 0.02, hcz);
            targetGroup.add(hvacGrp);
          }
        }
      }
      // 4. Ottoman Mosque Synthesis
      else if (b.special && b.special.mosque) {
        this.synthesizeOttomanMosque(b, targetBatch, zoningColor, foundY, roofBaseY, maxTerrainY, height, heightColor, targetGroup, uhiColor, windColor, viewColor, gradColor, solarColor);
      }
      // 5. MEB School Synthesis
      else if ((b.special && b.special.school) || category === 'education') {
        this.synthesizeMEBSchool(b, targetBatch, zoningColor, foundY, roofBaseY, maxTerrainY, height, heightColor, targetGroup, uhiColor, windColor, viewColor, gradColor, solarColor);
      }
      // 6. Standard Buildings
      else {
        targetBatch.walls.extrudePolygon(fp, foundY, wallTotalH, zoningColor, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

        // 3D Architectural Depth: Protruding balcony slabs & floor cornice ledges along residential & mixed-use upper floors
        const offsetRingNormal = (ring, dist) => {
          const pts = ensureCCW(cleanRing(ring));
          const m = pts.length;
          if (m < 3) return pts;
          const out = [];
          for (let i = 0; i < m; i++) {
            const pPrev = pts[(i - 1 + m) % m];
            const pCurr = pts[i];
            const pNext = pts[(i + 1) % m];
            const dx1 = pCurr[0] - pPrev[0], dz1 = pCurr[1] - pPrev[1];
            const l1 = Math.hypot(dx1, dz1) || 1;
            const n1x = -dz1 / l1, n1z = dx1 / l1;
            const dx2 = pNext[0] - pCurr[0], dz2 = pNext[1] - pCurr[1];
            const l2 = Math.hypot(dx2, dz2) || 1;
            const n2x = -dz2 / l2, n2z = dx2 / l2;
            let mx = n1x + n2x, mz = n1z + n2z;
            const ml = Math.hypot(mx, mz);
            if (ml > 1e-4) {
              const scale = Math.min(1.6, 1.0 / Math.max(0.5, (mx * n1x + mz * n1z) / ml));
              mx = (mx / ml) * scale;
              mz = (mz / ml) * scale;
            } else {
              mx = n1x; mz = n1z;
            }
            out.push([pCurr[0] + mx * dist, pCurr[1] + mz * dist]);
          }
          return out;
        };

        if (this.qualityPreset !== 'fast' && (archKey.startsWith('residential') || archKey.startsWith('mixed_use')) && wallTotalH >= 5.5) {
          const numFloors = Math.max(2, Math.floor(wallTotalH / 3.0));
          let cx = 0, cz = 0;
          fp.forEach(p => { cx += p[0]; cz += p[1]; });
          cx /= fp.length; cz /= fp.length;

          const trimBatch = getBatch(grp, 'arch_trim').roofs;
          for (let fl = 1; fl < numFloors; fl++) {
            const flY = maxTerrainY + fl * 3.0;
            // Floor cornice accent band using outward normal offset (safe for L/U-shaped footprints)
            const bandRing = offsetRingNormal(fp, 0.14);
            trimBatch.extrudePolygon(bandRing, flY - 0.10, 0.18, [0.85, 0.87, 0.90], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);

            // Protruding balcony slabs on prominent edges with sleek light-concrete slab + slim glass-blue parapet
            for (let i = 0; i < fp.length; i++) {
              const pA = fp[i];
              const pB = fp[(i + 1) % fp.length];
              const eDx = pB[0] - pA[0];
              const eDz = pB[1] - pA[1];
              const eLen = Math.hypot(eDx, eDz);
              if (eLen > 4.5 && ((fl + i) % 2 === 0)) {
                let eNx = -eDz / eLen;
                let eNz = eDx / eLen;
                const eMidX = (pA[0] + pB[0]) * 0.5;
                const eMidZ = (pA[1] + pB[1]) * 0.5;
                if ((eMidX - cx) * eNx + (eMidZ - cz) * eNz < 0) { eNx = -eNx; eNz = -eNz; }
                const bProj = 1.05;
                const bSpan = eLen * 0.50;
                const bStart = (eLen - bSpan) * 0.5;
                const b0 = [pA[0] + (eDx / eLen) * bStart, pA[1] + (eDz / eLen) * bStart];
                const b1 = [pA[0] + (eDx / eLen) * (bStart + bSpan), pA[1] + (eDz / eLen) * (bStart + bSpan)];
                const b2 = [b1[0] + eNx * bProj, b1[1] + eNz * bProj];
                const b3 = [b0[0] + eNx * bProj, b0[1] + eNz * bProj];
                // Balcony concrete slab + slim architectural glass balustrade (clean untextured architectural trim)
                trimBatch.extrudePolygon([b0, b1, b2, b3], flY - 0.06, 0.18, [0.90, 0.91, 0.93], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
                const railFront0 = [b3[0] - eNx * 0.08, b3[1] - eNz * 0.08];
                const railFront1 = [b2[0] - eNx * 0.08, b2[1] - eNz * 0.08];
                trimBatch.extrudePolygon([railFront0, railFront1, b2, b3], flY + 0.12, 0.58, [0.56, 0.72, 0.84], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
              }
            }
          }
        }

        let roofType = b.roof_type;
        if (!roofType) {
          if (archKey === 'residential_high' || archKey === 'residential_dev' || archKey.startsWith('industrial') || archKey === 'glass_tower' || archKey === 'sports_hall') {
            roofType = 'flat_parapet';
          } else {
            roofType = 'hipped';
          }
        }

        // 3D Flat-Roof Parapet Rim Walls vs Pitched Roofs
        if (roofType === 'flat_parapet' || roofType === 'flat') {
          const outerRing = offsetRingNormal(fp, 0.12);
          const innerRing = offsetRingNormal(fp, -0.25);
          // Rim wall upstand (clean untextured architectural trim)
          getBatch(grp, 'arch_trim').roofs.extrudePolygon(outerRing, roofBaseY - 0.15, 0.65, [0.24, 0.27, 0.32], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, [innerRing], solarColor);
          // Recessed roof surface slab
          targetBatch.roofs.addFlatPolygon(innerRing, roofBaseY, zoningColor, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

          // Blender Rooftop HVAC + Solar Rack on large flat roofs
          const rArea = b.footprint_area_m2 || Math.abs(signedAreaXZ(fp));
          if (this.qualityPreset !== 'fast' && hasAsset('rooftop_hvac') && targetGroup && rArea >= 150 && ((Math.round(fp[0][0]) + Math.round(fp[0][1])) % 2 === 0)) {
            let rcx = 0, rcz = 0;
            fp.forEach(pt => { rcx += pt[0]; rcz += pt[1]; });
            rcx /= fp.length; rcz /= fp.length;
            const hvacGrp = cloneAssetGroup('rooftop_hvac');
            if (hvacGrp) {
              hvacGrp.position.set(rcx, roofBaseY + 0.02, rcz);
              hvacGrp.rotation.y = b.angle_rad || 0;
              targetGroup.add(hvacGrp);
            }
          }
        } else if (roofType === 'hipped' || roofType === 'gable') {
          this.buildPitchedRoof(fp, roofBaseY, b.roof_height_m || 2.8, targetBatch.roofs, zoningColor, heightColor, uhiColor, windColor, viewColor, gradColor, solarColor);
        } else {
          targetBatch.roofs.addFlatPolygon(fp, roofBaseY, zoningColor, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);
        }

        // 3D Brick/Stucco Rooftop Chimneys with Terracotta Caps (~65% of residential/mixed-use/school)
        const chimneyList = (b.chimneys && Array.isArray(b.chimneys)) ? b.chimneys : null;
        let placeChimney = false;
        if (chimneyList && chimneyList.length > 0) {
          placeChimney = true;
        } else if (b.has_chimney !== false) {
          const isEligible = (archKey.startsWith('residential') || archKey.startsWith('mixed_use') || archKey === 'school');
          const hashRoll = Math.abs(((b.id ? b.id.charCodeAt(0) : 0) + Math.round(fp[0][0] * 13 + fp[0][1] * 7)) % 100);
          if (isEligible && hashRoll < 65) {
            placeChimney = true;
          }
        }

        if (placeChimney) {
          let cx = 0, cz = 0;
          fp.forEach(p => { cx += p[0]; cz += p[1]; });
          cx /= fp.length; cz /= fp.length;
          const chBaseY = (roofType === 'hipped' || roofType === 'gable') ? (roofBaseY + (b.roof_height_m || 2.8) * 0.72) : roofBaseY;
          const coords = (chimneyList && chimneyList.length > 0)
            ? chimneyList.map(c => [c.x !== undefined ? c.x : c[0], c.z !== undefined ? c.z : c[1]])
            : [[cx + 1.2, cz - 0.8]];

          coords.forEach(([chX, chZ]) => {
            const chW = 0.65, chD = 0.65, chH = 1.35;
            const shaftRing = [
              [chX - chW * 0.5, chZ - chD * 0.5],
              [chX + chW * 0.5, chZ - chD * 0.5],
              [chX + chW * 0.5, chZ + chD * 0.5],
              [chX - chW * 0.5, chZ + chD * 0.5]
            ];
            // Red-brick chimney shaft
            targetBatch.roofs.extrudePolygon(shaftRing, chBaseY, chH, [0.65, 0.28, 0.18], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
            // Overhanging terracotta chimney cap
            const capW = 0.84, capD = 0.84;
            const capRing = [
              [chX - capW * 0.5, chZ - capD * 0.5],
              [chX + capW * 0.5, chZ - capD * 0.5],
              [chX + capW * 0.5, chZ + capD * 0.5],
              [chX - capW * 0.5, chZ + capD * 0.5]
            ];
            targetBatch.roofs.extrudePolygon(capRing, chBaseY + chH, 0.12, [0.76, 0.25, 0.05], 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);
          });
        }
      }
    });

    batches.forEach(bData => {
      const cfg = matConfigs[bData.archKey] || matConfigs.generic;
      const targetGroup = getBuildingGroup(bData.group);
      const wallGeo = bData.walls.toBufferGeometry();
      const roofGeo = bData.roofs.toBufferGeometry();

      if (wallGeo.attributes.position && wallGeo.attributes.position.count > 0) {
        const bumpTex = cfg.bumpMap || textureGen.getFacadeBumpMap(bData.archKey);
        const roughTex = cfg.roughnessMap || textureGen.getFacadeRoughnessMap(bData.archKey);
        const wallMat = new THREE.MeshStandardMaterial({
          map: cfg.wallTex,
          bumpMap: bumpTex,
          bumpScale: 0.35,
          roughnessMap: roughTex,
          color: 0xffffff,
          vertexColors: false,
          roughness: 0.85,
          metalness: 0.1
        });
        const wallMesh = new THREE.Mesh(wallGeo, wallMat);
        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
        wallMesh.userData = {
          archetype: bData.archKey,
          group: bData.group,
          isWall: true,
          originalMap: cfg.wallTex,
          originalBumpMap: bumpTex,
          originalRoughnessMap: roughTex,
          originalColor: 0xffffff,
          originalVertexColors: false
        };
        targetGroup.add(wallMesh);
        this.buildingMeshes.push(wallMesh);
      } else {
        wallGeo.dispose();
      }

      if (roofGeo.attributes.position && roofGeo.attributes.position.count > 0) {
        const roofColHex = cfg.roofColor ? new THREE.Color(cfg.roofColor).getHex() : 0xffffff;
        const roofMat = new THREE.MeshStandardMaterial({
          map: cfg.roofTex || null,
          color: roofColHex,
          vertexColors: false,
          roughness: 0.8
        });
        const roofMesh = new THREE.Mesh(roofGeo, roofMat);
        roofMesh.castShadow = true;
        roofMesh.receiveShadow = true;
        roofMesh.userData = {
          archetype: bData.archKey,
          group: bData.group,
          isRoof: true,
          originalMap: cfg.roofTex || null,
          originalColor: roofColHex,
          originalVertexColors: false
        };
        targetGroup.add(roofMesh);
        this.buildingMeshes.push(roofMesh);
      } else {
        roofGeo.dispose();
      }
    });

    // Batched striped awnings for all mixed-use shopfronts
    awningBatches.forEach((awBatch, vIdx) => {
      const geo = awBatch.toBufferGeometry();
      if (geo.attributes.position && geo.attributes.position.count > 0) {
        const mat = new THREE.MeshStandardMaterial({
          map: textureGen.getStripedAwning(vIdx),
          roughness: 0.8,
          side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = {
          archetype: 'awning',
          isRoof: true,
          originalMap: mat.map,
          originalColor: 0xffffff,
          originalVertexColors: false
        };
        this.layers.buildings.add(mesh);
        this.buildingMeshes.push(mesh);
      } else {
        geo.dispose();
      }
    });
  }

  /**
   * Synthesize Hipped/Pitched Roof Geometry
   */
  buildPitchedRoof(fp, baseY, roofHeight, roofBatch, colorRGB, altColorRGB = null,
                   uhiRGB = null, windRGB = null, viewRGB = null, gradRGB = null, solarRGB = null) {
    let cx = 0, cz = 0;
    fp.forEach(p => { cx += p[0]; cz += p[1]; });
    cx /= fp.length;
    cz /= fp.length;
    const apexY = baseY + roofHeight;
    const [r, g, b] = colorRGB;
    const [hr, hg, hb] = altColorRGB || colorRGB;
    const [ur, ug, ub] = uhiRGB || colorRGB;
    const [wr, wg, wb] = windRGB || colorRGB;
    const [vr, vg, vb] = viewRGB || colorRGB;
    const [gr, gg, gb] = gradRGB || altColorRGB || colorRGB;
    const [sr, sg, sb] = solarRGB || altColorRGB || colorRGB;

    const n = fp.length;
    for (let i = 0; i < n; i++) {
      const p0 = fp[i];
      const p1 = fp[(i + 1) % n];

      const dx = p1[0] - p0[0];
      const dz = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-6) continue;

      const v0 = new THREE.Vector3(p0[0], baseY, p0[1]);
      const v1 = new THREE.Vector3(p1[0], baseY, p1[1]);
      const vApex = new THREE.Vector3(cx, apexY, cz);

      const triCross = new THREE.Vector3().crossVectors(
        new THREE.Vector3().subVectors(v1, v0),
        new THREE.Vector3().subVectors(vApex, v0)
      );
      const normal = triCross.clone().normalize();
      if (normal.y < 0) normal.negate();

      const i0 = roofBatch.addVertex(v0.x, v0.y, v0.z, normal.x, normal.y, normal.z, 0, 0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const i1 = roofBatch.addVertex(v1.x, v1.y, v1.z, normal.x, normal.y, normal.z, segLen * 0.2, 0, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);
      const i2 = roofBatch.addVertex(vApex.x, vApex.y, vApex.z, normal.x, normal.y, normal.z, segLen * 0.1, roofHeight * 0.3, r, g, b, hr, hg, hb, ur, ug, ub, wr, wg, wb, vr, vg, vb, gr, gg, gb, sr, sg, sb);

      if (triCross.y < 0) {
        roofBatch.addTriangle(i0, i2, i1);
      } else {
        roofBatch.addTriangle(i0, i1, i2);
      }
    }
  }

  /**
   * 3D Open-Bowl Stadium Synthesis:
   * Textured emerald regulation football pitch (with white touchlines, penalty boxes, center circle),
   * sloped tiered concrete seating rings, cantilevered architectural roof canopy (pitch open to sky),
   * and 4 corner metallic stadium floodlight towers with bright emissive light banks.
   */
  synthesizeStadium(b, targetBatch, zoningColor, foundY, roofBaseY, maxTerrainY, height, heightColor = null, targetGroup = null,
                    uhiColor = null, windColor = null, viewColor = null, gradColor = null, solarColor = null) {
    const fp = ensureCCW(cleanRing(b.footprint));
    if (fp.length < 3) return;
    const sp = b.special?.stadium || {};
    const hCol = heightColor || getHeightHeatmapColor(height);
    const angleRad = -(sp.angle_rad ?? b.angle_rad ?? 0);

    let cx = sp.cx ?? (b.center ? b.center[0] : undefined);
    let cz = sp.cz ?? (b.center ? b.center[1] : undefined);
    if (cx === undefined || cz === undefined) {
      cx = 0; cz = 0;
      fp.forEach(p => { cx += p[0]; cz += p[1]; });
      cx /= fp.length;
      cz /= fp.length;
    }
    const center = [cx, cz];

    const lengthM = sp.length_m || Math.max(b.width_m || 105, b.depth_m || 68);
    const widthM = sp.width_m || Math.min(b.width_m || 105, b.depth_m || 68);
    const bowlH = Math.max(14.0, Math.min(24.0, sp.height_m || height));

    // 1. Concentric Inset Rings of the stadium footprint fp itself (100% gapless closure!):
    // 100% outer perimeter -> 94% top rim -> 74% canopy inner edge -> 64% pitch boundary
    const outerRing = fp; // 100%
    const rimRing = scaleRing(fp, 0.94, center); // 94%
    const canopyInnerRing = scaleRing(fp, 0.74, center); // 74%
    const pitchRing = scaleRing(fp, 0.64, center); // 64%

    const wallTopY = maxTerrainY + bowlH;
    const rimY = maxTerrainY + bowlH * 0.85;
    const pitchY = maxTerrainY + 0.65;
    const canopyTopY = wallTopY + 0.35;
    const canopyInnerY = wallTopY - 1.2;

    const standColor = [0.76, 0.79, 0.82];
    const canopyColor = [0.95, 0.96, 0.98];

    // 2. Solid Closed Outer Vertical Stadium Perimeter Wall (scale 1.0, foundY to wallTopY)
    let wallDist = 0;
    const nPts = outerRing.length;
    for (let i = 0; i < nPts; i++) {
      const p0 = outerRing[i];
      const p1 = outerRing[(i + 1) % nPts];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;
      const nx = -dz / segLen, nz = dx / segLen;
      const u0 = wallDist * 0.15, u1 = (wallDist + segLen) * 0.15;
      const v0 = targetBatch.walls.addVertex(p0[0], foundY, p0[1], nx, 0, nz, u0, 0, zoningColor[0], zoningColor[1], zoningColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v1 = targetBatch.walls.addVertex(p1[0], foundY, p1[1], nx, 0, nz, u1, 0, zoningColor[0], zoningColor[1], zoningColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v2 = targetBatch.walls.addVertex(p1[0], wallTopY, p1[1], nx, 0, nz, u1, 2, zoningColor[0], zoningColor[1], zoningColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v3 = targetBatch.walls.addVertex(p0[0], wallTopY, p0[1], nx, 0, nz, u0, 2, zoningColor[0], zoningColor[1], zoningColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      targetBatch.walls.addQuad(v0, v1, v2, v3);
      wallDist += segLen;
    }

    // 3. Wall-to-Rim Top Parapet Shelf (Outer wall 100% -> Rim 94% gapless bridge)
    for (let i = 0; i < nPts; i++) {
      const next = (i + 1) % nPts;
      const o0 = outerRing[i], o1 = outerRing[next];
      const r0 = rimRing[i], r1 = rimRing[next];

      const v0 = targetBatch.roofs.addVertex(o0[0], wallTopY, o0[1], 0, 1, 0, 0, 0, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v1 = targetBatch.roofs.addVertex(o1[0], wallTopY, o1[1], 0, 1, 0, 1, 0, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v2 = targetBatch.roofs.addVertex(r1[0], rimY, r1[1], 0, 1, 0, 1, 1, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v3 = targetBatch.roofs.addVertex(r0[0], rimY, r0[1], 0, 1, 0, 0, 1, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      targetBatch.roofs.addOutwardQuad(v0, v1, v2, v3, 0, 1, 0);
    }

    // 4. Sloped Tiered Concrete Seating Bowl (Rim 94% @ rimY down to Pitch boundary 64% @ pitchY)
    for (let i = 0; i < nPts; i++) {
      const next = (i + 1) % nPts;
      const r0 = rimRing[i], r1 = rimRing[next];
      const p0 = pitchRing[i], p1 = pitchRing[next];

      const v0 = targetBatch.walls.addVertex(p0[0], pitchY, p0[1], 0, 0.75, 0, 0, 0, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v1 = targetBatch.walls.addVertex(p1[0], pitchY, p1[1], 0, 0.75, 0, 4, 0, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v2 = targetBatch.walls.addVertex(r1[0], rimY, r1[1], 0, 0.75, 0, 4, 2, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v3 = targetBatch.walls.addVertex(r0[0], rimY, r0[1], 0, 0.75, 0, 0, 2, standColor[0], standColor[1], standColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      targetBatch.walls.addOutwardQuad(v0, v1, v2, v3, 0, 1, 0);
    }

    // 5. Cantilevered White Architectural Membrane Canopy Ringing Stands (Outer wall 100% -> Inner edge 74%, Center 100% Open!)
    for (let i = 0; i < nPts; i++) {
      const next = (i + 1) % nPts;
      const o0 = outerRing[i], o1 = outerRing[next];
      const c0 = canopyInnerRing[i], c1 = canopyInnerRing[next];

      const v0 = targetBatch.roofs.addVertex(o0[0], canopyTopY, o0[1], 0, 1, 0, 0, 0, canopyColor[0], canopyColor[1], canopyColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v1 = targetBatch.roofs.addVertex(o1[0], canopyTopY, o1[1], 0, 1, 0, 1, 0, canopyColor[0], canopyColor[1], canopyColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v2 = targetBatch.roofs.addVertex(c1[0], canopyInnerY, c1[1], 0, 1, 0, 1, 1, canopyColor[0], canopyColor[1], canopyColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v3 = targetBatch.roofs.addVertex(c0[0], canopyInnerY, c0[1], 0, 1, 0, 0, 1, canopyColor[0], canopyColor[1], canopyColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      targetBatch.roofs.addOutwardQuad(v0, v1, v2, v3, 0, 1, 0);
    }

    // 6. Textured Football Pitch Inside (Crisp Canvas Texture Mesh)
    const pitchL = lengthM * 0.60;
    const pitchW = widthM * 0.52;
    if (targetGroup) {
      const pitchGeo = new THREE.PlaneGeometry(pitchL, pitchW);
      pitchGeo.rotateX(-Math.PI / 2);
      const pitchMat = new THREE.MeshStandardMaterial({
        map: textureGen.getStadiumPitchTexture(),
        roughness: 0.85,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });
      const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
      pitchMesh.position.set(cx, pitchY, cz);
      pitchMesh.rotation.y = -angleRad;
      pitchMesh.receiveShadow = true;
      targetGroup.add(pitchMesh);
    }

    // 7. 4 Tall Corner Stadium Floodlight Towers with Bright Emissive Heads
    const towerH = bowlH + 14.0;
    const steelColor = [0.85, 0.88, 0.92];
    const lightBankColor = [1.0, 1.0, 0.95];
    const towerRadius = 0.75;

    const floodlightIndices = [
      0,
      Math.floor(nPts * 0.25),
      Math.floor(nPts * 0.50),
      Math.floor(nPts * 0.75)
    ];
    floodlightIndices.forEach(idx => {
      const corner = outerRing[idx];
      const gY = this.sampleTerrainHeight(corner[0], corner[1]);
      targetBatch.walls.addCylinder(corner[0], gY, corner[1], towerRadius, towerRadius * 0.7, towerH, 8, steelColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
      const headY = gY + towerH;
      targetBatch.roofs.addCylinder(corner[0], headY, corner[1], 2.8, 2.8, 1.8, 6, lightBankColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
    });
  }

  /**
   * Ottoman Mosque Synthesis (Zero Inside-Out Bug Fix + Solid Cylindrical Dome Drum Kasnak + Scaled Dome Center)
   */
  synthesizeOttomanMosque(b, batch, colorRGB, foundY, roofBaseY, maxTerrainY, height, heightColor = null, targetGroup = null,
                          uhiColor = null, windColor = null, viewColor = null, gradColor = null, solarColor = null) {
    const fp = ensureCCW(cleanRing(b.footprint));
    const special = b.special?.mosque || {};
    const isAnnex = special.is_annex || b.category === 'mosque_annex' || b.archetype === 'mosque_annex';

    // If mosque annex: clean ashlar limestone walls + flat roof (NO dome, NO minaret!)
    if (isAnnex) {
      const wallH = roofBaseY - foundY;
      batch.walls.extrudePolygon(fp, foundY, wallH, colorRGB, 1.0, true, heightColor, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);
      batch.roofs.addFlatPolygon(fp, roofBaseY, colorRGB, 1.0, 0.05, heightColor, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);
      return;
    }

    const harimRoofY = maxTerrainY + height * 0.72;
    const harimWallH = Math.max(2.0, harimRoofY - foundY);
    const hCol = heightColor || getHeightHeatmapColor(height);

    // 1. Harim Main Hall (Ashlar limestone walls from solid buried foundation)
    batch.walls.extrudePolygon(fp, foundY, harimWallH, colorRGB, 1.0, true, hCol, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);
    batch.roofs.addFlatPolygon(fp, harimRoofY, colorRGB, 1.0, 0.05, hCol, null, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

    // Centroid or explicitly provided dome_center (Image 7 fix: guarantees dome sits strictly centered!)
    let cx = special.dome_center?.x ?? b.dome_center?.x;
    let cz = special.dome_center?.z ?? b.dome_center?.z;
    if (cx === undefined || cz === undefined) {
      cx = 0; cz = 0;
      fp.forEach(p => { cx += p[0]; cz += p[1]; });
      cx /= fp.length;
      cz /= fp.length;
    }

    // 2. Solid Cylindrical Dome Drum (Kasnak, height 1.4m, radius domeRadius * 1.03)
    const domeRadius = special.dome_radius || Math.min(b.width_m || 20, b.depth_m || 20) * 0.38;
    const drumR = domeRadius * 1.03;
    const drumH = 1.4;
    const stoneColor = [0.88, 0.85, 0.78];
    batch.walls.addCylinder(cx, harimRoofY, cz, drumR, drumR, drumH, 20, stoneColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

    // 3. Central Lead Dome (Outward-facing solid hemisphere)
    const domeBaseY = harimRoofY + drumH;
    const domeLeadColor = [0.45, 0.55, 0.52];
    batch.roofs.addHemisphere(cx, domeBaseY, cz, domeRadius, 20, 12, domeLeadColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

    // Gold Alem finial on top of dome
    const goldColor = [0.95, 0.77, 0.06];
    batch.roofs.addCylinder(cx, domeBaseY + domeRadius, cz, 0.25, 0.08, 1.8, 8, goldColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

    // 4. Minarets with Solid Cylinders, Balconies (Şerefe) & Conical Spires (Külah)
    const minarets = special.minarets || [
      { x: fp[0][0], z: fp[0][1], height_m: height * 1.6, radius: 1.2 }
    ];

    minarets.forEach(m => {
      const minH = m.height_m || height * 1.5;
      const minR = m.radius || 1.1;
      const minGroundY = this.sampleTerrainHeight(m.x, m.z);
      const minFoundY = minGroundY - 2.5;

      // Shaft
      const shaftH = (maxTerrainY - minFoundY) + minH * 0.76;
      batch.walls.addCylinder(m.x, minFoundY, m.z, minR, minR * 0.86, shaftH, 16, stoneColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

      // Balcony / Şerefe
      const balconyY = minFoundY + shaftH;
      batch.walls.addCylinder(m.x, balconyY, m.z, minR * 0.88, minR * 1.38, 0.85, 16, stoneColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

      // Conical Lead Spire / Külah
      const spireH = minH * 0.24;
      const spireBaseY = balconyY + 0.85;
      batch.roofs.addCylinder(m.x, spireBaseY, m.z, minR * 0.86, 0.0, spireH, 16, domeLeadColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

      // Gold Alem on minaret tip
      batch.roofs.addCylinder(m.x, spireBaseY + spireH, m.z, 0.14, 0.04, 1.1, 8, goldColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
    });
  }

  /**
   * MEB School Synthesis + Dedicated Schoolyard Wall & Fluttering Turkish Flag (Image 4 fix)
   */
  synthesizeMEBSchool(b, batch, colorRGB, foundY, roofBaseY, maxTerrainY, height, heightColor = null, targetGroup = null,
                      uhiColor = null, windColor = null, viewColor = null, gradColor = null, solarColor = null) {
    const fp = ensureCCW(cleanRing(b.footprint));
    if (fp.length < 3) return;
    const special = b.special?.school || {};
    const hCol = heightColor || getHeightHeatmapColor(height);
    const wallH = roofBaseY - foundY;

    // MEB statutory school colors: warm ochre/ivory walls with navy blue cornice trim
    const ochreWallColor = [0.98, 0.94, 0.84]; // warm ochre / ivory plaster
    const trimNavyColor = [0.12, 0.25, 0.48];  // navy blue cornice band
    const terracottaRoofColor = [0.71, 0.33, 0.08]; // terracotta tile tone

    // 1. Campus building walls (ochre/ivory facade)
    batch.walls.extrudePolygon(fp, foundY, wallH, ochreWallColor, 1.0, true, hCol, null, 0, 0, uhiColor, windColor, viewColor, gradColor, b.holes, solarColor);

    // Cornice trim strip at top of walls (+0.25m band)
    const corniceH = 0.45;
    const corniceRing = scaleRing(fp, 1.02);
    batch.walls.extrudePolygon(corniceRing, roofBaseY - corniceH, corniceH, trimNavyColor, 1.0, true, hCol, null, 0, 0, uhiColor, windColor, viewColor, gradColor, null, solarColor);

    // 2. Classic Pitched Terracotta Hipped Roof with Overhanging Eaves (+0.45m lip)
    const eaveRing = scaleRing(fp, 1.04);
    let schoolCx = 0, schoolCz = 0;
    fp.forEach(p => { schoolCx += p[0]; schoolCz += p[1]; });
    schoolCx /= fp.length; schoolCz /= fp.length;
    const ridgeScale = 0.40;
    const ridgeRing = scaleRing(fp, ridgeScale, [schoolCx, schoolCz]);
    const pitchH = Math.max(3.2, Math.min(5.5, wallH * 0.35));
    const ridgeY = roofBaseY + pitchH;

    // Build hipped roof sloped segments from eaveRing to ridgeRing
    const nR = eaveRing.length;
    for (let i = 0; i < nR; i++) {
      const next = (i + 1) % nR;
      const e0 = eaveRing[i], e1 = eaveRing[next];
      const r0 = ridgeRing[i], r1 = ridgeRing[next];

      const v0 = batch.roofs.addVertex(e0[0], roofBaseY, e0[1], 0, 1, 0, 0, 0, terracottaRoofColor[0], terracottaRoofColor[1], terracottaRoofColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v1 = batch.roofs.addVertex(e1[0], roofBaseY, e1[1], 0, 1, 0, 1, 0, terracottaRoofColor[0], terracottaRoofColor[1], terracottaRoofColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v2 = batch.roofs.addVertex(r1[0], ridgeY, r1[1], 0, 1, 0, 1, 1, terracottaRoofColor[0], terracottaRoofColor[1], terracottaRoofColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      const v3 = batch.roofs.addVertex(r0[0], ridgeY, r0[1], 0, 1, 0, 0, 1, terracottaRoofColor[0], terracottaRoofColor[1], terracottaRoofColor[2], hCol[0], hCol[1], hCol[2], uhiColor[0], uhiColor[1], uhiColor[2], windColor[0], windColor[1], windColor[2], viewColor[0], viewColor[1], viewColor[2], gradColor[0], gradColor[1], gradColor[2], solarColor[0], solarColor[1], solarColor[2]);
      batch.roofs.addOutwardQuad(v0, v1, v2, v3, 0, 1, 0);
    }
    // Cap top ridge ring flat
    batch.roofs.addFlatPolygon(ridgeRing, ridgeY, terracottaRoofColor, 1.0, 0.05, hCol, null, uhiColor, windColor, viewColor, gradColor, null, solarColor);

    // 3. Blender 3D Front Entrance Portico Canopy (with procedural fallback)
    let longestIdx = 0, maxSegLen = 0;
    for (let i = 0; i < fp.length; i++) {
      const p0 = fp[i], p1 = fp[(i + 1) % fp.length];
      const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (d > maxSegLen) { maxSegLen = d; longestIdx = i; }
    }
    const pA = fp[longestIdx], pB = fp[(longestIdx + 1) % fp.length];
    const midX = (pA[0] + pB[0]) * 0.5, midZ = (pA[1] + pB[1]) * 0.5;
    const segDx = pB[0] - pA[0], segDz = pB[1] - pA[1];
    const segL = Math.hypot(segDx, segDz);
    if (segL > 6.5) {
      let outwardNx = -segDz / segL, outwardNz = segDx / segL;
      if ((midX - schoolCx) * outwardNx + (midZ - schoolCz) * outwardNz < 0) {
        outwardNx = -outwardNx;
        outwardNz = -outwardNz;
      }
      const porticoBaseY = this.sampleTerrainHeight(midX + outwardNx * 1.4, midZ + outwardNz * 1.4);
      if (hasAsset('school_portico') && targetGroup) {
        const portGrp = cloneAssetGroup('school_portico');
        if (portGrp) {
          portGrp.position.set(midX + outwardNx * 1.35, porticoBaseY, midZ + outwardNz * 1.35);
          portGrp.rotation.y = Math.atan2(outwardNx, outwardNz);
          targetGroup.add(portGrp);
        }
      } else {
        const porticoW = 5.0, porticoDepth = 3.2, porticoH = 4.2;
        const porticoTopY = porticoBaseY + porticoH;
        const colHalfSpan = 2.0;
        const c1X = midX - (segDx / segL) * colHalfSpan + outwardNx * porticoDepth;
        const c1Z = midZ - (segDz / segL) * colHalfSpan + outwardNz * porticoDepth;
        const c2X = midX + (segDx / segL) * colHalfSpan + outwardNx * porticoDepth;
        const c2Z = midZ + (segDz / segL) * colHalfSpan + outwardNz * porticoDepth;
        const colWhite = [0.95, 0.95, 0.95];
        batch.walls.addCylinder(c1X, porticoBaseY, c1Z, 0.22, 0.22, porticoH, 8, colWhite, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
        batch.walls.addCylinder(c2X, porticoBaseY, c2Z, 0.22, 0.22, porticoH, 8, colWhite, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
        const porticoCorners = [
          [midX - (segDx / segL) * (porticoW * 0.5), midZ - (segDz / segL) * (porticoW * 0.5)],
          [midX + (segDx / segL) * (porticoW * 0.5), midZ + (segDz / segL) * (porticoW * 0.5)],
          [c2X + (segDx / segL) * 0.5, c2Z + (segDz / segL) * 0.5],
          [c1X - (segDx / segL) * 0.5, c1Z - (segDz / segL) * 0.5]
        ];
        batch.roofs.addFlatPolygon(porticoCorners, porticoTopY, trimNavyColor, 1.0, 0.35, hCol, null, uhiColor, windColor, viewColor, gradColor, null, solarColor);
      }
    }

    // 4. Silver Flagpole with fluttering Turkish flag
    let flagPos = special.flagpole;
    if (!flagPos && pA && pB && segL > 0) {
      const outNx = -segDz / segL, outNz = segDx / segL;
      flagPos = { x: midX + outNx * 6.5, z: midZ + outNz * 6.5, height_m: 10.0 };
    }
    if (flagPos) {
      const poleH = flagPos.height_m || 10.0;
      const poleColor = [0.92, 0.94, 0.95];
      const flagBaseY = this.sampleTerrainHeight(flagPos.x, flagPos.z);
      batch.walls.addCylinder(flagPos.x, flagBaseY, flagPos.z, 0.12, 0.06, poleH, 8, poleColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);

      const flagGeo = new THREE.PlaneGeometry(2.4, 1.6);
      flagGeo.translate(1.2, flagBaseY + poleH - 0.9, 0);
      const flagMat = new THREE.MeshStandardMaterial({
        map: textureGen.getTurkishFlag(),
        roughness: 0.6,
        side: THREE.DoubleSide
      });
      const flagMesh = new THREE.Mesh(flagGeo, flagMat);
      flagMesh.position.set(flagPos.x, 0, flagPos.z);
      flagMesh.castShadow = true;
      this.layers.buildings.add(flagMesh);
    }

    // 5. Regulation Sports Court
    const court = special.court;
    if (court) {
      const courtColor = [0.18, 0.52, 0.38];
      const courtW = court.width_m || 15;
      const courtL = court.length_m || 28;
      const courtAngle = -(court.angle_rad || 0);
      const courtY = this.sampleTerrainHeight(court.cx, court.cz) + 0.06;
      batch.roofs.addRotatedQuad(court.cx, courtY, court.cz, courtW, courtL, courtAngle, courtColor, hCol, uhiColor, windColor, viewColor, gradColor, solarColor);
    }
  }

  // --- 6. CITYENGINE LEGAL ZONING ENVELOPES ---
  buildZoningEnvelopes(envelopes) {
    const batcher = new BatchedGeometryBuilder();
    envelopes.forEach(env => {
      const fp = cleanRing(env.footprint);
      if (fp.length < 3) return;
      const maxH = env.max_height_m || 24.0;
      const colorRGB = parseHexColor(env.color || '#3498db');

      let minTerrainY = Infinity;
      fp.forEach(pt => {
        const ty = this.sampleTerrainHeight(pt[0], pt[1]);
        if (ty < minTerrainY) minTerrainY = ty;
      });
      if (!Number.isFinite(minTerrainY)) minTerrainY = env.base_y || 0.1;

      batcher.extrudePolygon(fp, minTerrainY, maxH, colorRGB, 1.0, true);
    });

    const geo = batcher.toBufferGeometry();
    const mat = new THREE.MeshPhysicalMaterial({
      color: '#3498db',
      transparent: true,
      opacity: 0.22,
      roughness: 0.2,
      transmission: 0.6,
      depthWrite: false
    });

    this.envelopeMesh = new THREE.Mesh(geo, mat);
    this.envelopeMesh.visible = false;
    this.layers.envelopes.add(this.envelopeMesh);
  }

  // --- 7. INSTANCED PROPS & SMART PARK FEATURES ---
  buildProps(props = {}, parkFeatures = null) {
    this.parkTreesGroup = new THREE.Group();
    this.parkTreesGroup.name = 'Props_ParkTrees';
    this.streetPropsGroup = new THREE.Group();
    this.streetPropsGroup.name = 'Props_Streetscape';
    this.layers.props.add(this.parkTreesGroup);
    this.layers.props.add(this.streetPropsGroup);

    const heightFn = (x, z) => this.sampleTerrainHeight(x, z);

    // 7a. Smart Park Features (Paths, Plazas, Playgrounds, Benches, School Walls, Flagpoles, Agri Rows, Cemetery Walls, Parking Lots, Fuel Stations, Props)
    if (parkFeatures) {
      // Paths (warm stabilized gravel at terrainY + 0.38)
      if (parkFeatures.paths && parkFeatures.paths.length > 0) {
        const pathBatch = new BatchedGeometryBuilder();
        const pathColor = [0.84, 0.81, 0.76];
        parkFeatures.paths.forEach(p => {
          const parts = unwrapPolygonParts(p.rings);
          parts.forEach(poly => {
            const holes = poly.length > 1 ? poly.slice(1) : null;
            pathBatch.addFlatPolygon(poly[0], 0.38, pathColor, 1.0, 0.1, null, heightFn, null, null, null, null, holes);
          });
        });
        const pathGeo = pathBatch.toBufferGeometry();
        if (pathGeo.attributes.position && pathGeo.attributes.position.count > 0) {
          const pathMat = new THREE.MeshStandardMaterial({
            map: textureGen.getParkPathTexture(),
            roughness: 0.92,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
          });
          const pathMesh = new THREE.Mesh(pathGeo, pathMat);
          pathMesh.receiveShadow = true;
          this.parkTreesGroup.add(pathMesh);
        }
      }

      // Plazas (architectural travertine at terrainY + 0.44)
      if (parkFeatures.plazas && parkFeatures.plazas.length > 0) {
        const plazaBatch = new BatchedGeometryBuilder();
        const plazaColor = [0.89, 0.86, 0.81];
        parkFeatures.plazas.forEach(p => {
          const parts = unwrapPolygonParts(p.rings);
          parts.forEach(poly => {
            const holes = poly.length > 1 ? poly.slice(1) : null;
            plazaBatch.addFlatPolygon(poly[0], 0.44, plazaColor, 1.0, 0.05, null, heightFn, null, null, null, null, holes);
          });
        });
        const plazaGeo = plazaBatch.toBufferGeometry();
        if (plazaGeo.attributes.position && plazaGeo.attributes.position.count > 0) {
          const plazaMat = new THREE.MeshStandardMaterial({
            map: textureGen.getTravertinePlaza(),
            roughness: 0.84,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3
          });
          const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
          plazaMesh.receiveShadow = true;
          this.parkTreesGroup.add(plazaMesh);
        }
      }

      // Playgrounds / Courts (teal acrylic surface at terrainY + 0.46)
      if (parkFeatures.playgrounds && parkFeatures.playgrounds.length > 0) {
        const playBatch = new BatchedGeometryBuilder();
        const playColor = [0.16, 0.62, 0.56];
        parkFeatures.playgrounds.forEach(p => {
          if (p.rings) {
            const parts = unwrapPolygonParts(p.rings);
            parts.forEach(poly => {
              const holes = poly.length > 1 ? poly.slice(1) : null;
              playBatch.addFlatPolygon(poly[0], 0.46, playColor, 1.0, 0.05, null, heightFn, null, null, null, null, holes);
            });
          } else if (p.cx !== undefined) {
            const w = p.width_m || 14;
            const l = p.length_m || 24;
            const py = this.sampleTerrainHeight(p.cx, p.cz) + 0.46;
            playBatch.addRotatedQuad(p.cx, py, p.cz, w, l, -(p.angle_rad || 0), playColor);
          }
        });
        const playGeo = playBatch.toBufferGeometry();
        if (playGeo.attributes.position && playGeo.attributes.position.count > 0) {
          const playMat = new THREE.MeshStandardMaterial({
            color: '#2a9d8f',
            roughness: 0.78,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4
          });
          this.parkTreesGroup.add(new THREE.Mesh(playGeo, playMat));
        }
      }

      // 5 Varied Architectural Park Props (playground_set, fountain, amphitheater, gazebo)
      if (parkFeatures.park_props && parkFeatures.park_props.length > 0) {
        const propBatch = new BatchedGeometryBuilder();
        parkFeatures.park_props.forEach(pp => {
          const px = pp.x, pz = pp.z;
          if (px === undefined || pz === undefined) return;
          const py = this.sampleTerrainHeight(px, pz) + 0.38;
          const angle = -(pp.angle_rad || 0);
          const type = pp.type || 'gazebo';

          if (type === 'playground_set') {
            // Mini play-tower with pitched roof + angled slide + swing A-frame
            const postR = 0.08, pH = 2.6;
            const w = 1.6, l = 1.6;
            const woodColor = [0.55, 0.36, 0.25];
            const platformColor = [0.65, 0.45, 0.30];
            const roofColor = [0.92, 0.25, 0.20]; // bright red roof
            const slideColor = [0.95, 0.75, 0.10]; // yellow slide

            // Platform at 1.2m
            propBatch.addCylinder(px - 0.7, py, pz - 0.7, postR, postR, pH, 6, woodColor);
            propBatch.addCylinder(px + 0.7, py, pz - 0.7, postR, postR, pH, 6, woodColor);
            propBatch.addCylinder(px + 0.7, py, pz + 0.7, postR, postR, pH, 6, woodColor);
            propBatch.addCylinder(px - 0.7, py, pz + 0.7, postR, postR, pH, 6, woodColor);
            propBatch.addRotatedQuad(px, py + 1.2, pz, w, l, angle, platformColor);

            // Pitched roof canopy on top of posts
            propBatch.addCylinder(px, py + pH, pz, 1.3, 0.0, 0.9, 4, roofColor);

            // Angled slide chute ramp from (px+0.7, py+1.2, pz) down to ground (px+2.5, py, pz)
            const slideP0 = [px + 0.7, py + 1.2, pz - 0.35];
            const slideP1 = [px + 0.7, py + 1.2, pz + 0.35];
            const slideP2 = [px + 2.5, py + 0.1, pz + 0.35];
            const slideP3 = [px + 2.5, py + 0.1, pz - 0.35];
            const s0 = propBatch.addVertex(slideP0[0], slideP0[1], slideP0[2], 0, 0.8, 0, 0, 0, slideColor[0], slideColor[1], slideColor[2]);
            const s1 = propBatch.addVertex(slideP1[0], slideP1[1], slideP1[2], 0, 0.8, 0, 1, 0, slideColor[0], slideColor[1], slideColor[2]);
            const s2 = propBatch.addVertex(slideP2[0], slideP2[1], slideP2[2], 0, 0.8, 0, 1, 1, slideColor[0], slideColor[1], slideColor[2]);
            const s3 = propBatch.addVertex(slideP3[0], slideP3[1], slideP3[2], 0, 0.8, 0, 0, 1, slideColor[0], slideColor[1], slideColor[2]);
            propBatch.addQuad(s0, s1, s2, s3);

            // Swing A-frame on opposite side (px - 1.8)
            propBatch.addCylinder(px - 1.8, py, pz - 1.2, postR, postR, 2.4, 6, woodColor);
            propBatch.addCylinder(px - 1.8, py, pz + 1.2, postR, postR, 2.4, 6, woodColor);
            propBatch.addCylinder(px - 1.8, py + 2.3, pz, 0.08, 0.08, 2.4, 6, woodColor);
          } else if (type === 'fountain') {
            // Stepped stone basin + shimmering turquoise water disc + central vertical water-jet tier
            const stoneColor = [0.88, 0.85, 0.80];
            const waterColor = [0.06, 0.72, 0.82]; // turquoise
            // Outer stone basin rim (radius 3.6m, height 0.65m)
            propBatch.addCylinder(px, py, pz, 3.6, 3.6, 0.65, 20, stoneColor);
            // Turquoise water surface disc
            propBatch.addCylinder(px, py + 0.55, pz, 3.3, 3.3, 0.05, 20, waterColor);
            // Central pedestal tier (radius 1.2m, height 1.1m)
            propBatch.addCylinder(px, py + 0.55, pz, 1.2, 0.9, 1.1, 16, stoneColor);
            // Upper small basin (radius 1.4m, height 0.3m)
            propBatch.addCylinder(px, py + 1.65, pz, 1.4, 1.4, 0.3, 16, stoneColor);
            propBatch.addCylinder(px, py + 1.85, pz, 1.2, 1.2, 0.05, 16, waterColor);
            // Jet spout
            propBatch.addCylinder(px, py + 1.90, pz, 0.25, 0.05, 1.2, 8, [0.85, 0.95, 1.0]);
          } else if (type === 'amphitheater') {
            // 3 Concentric stepped travertine seating arcs
            const travColor = [0.89, 0.86, 0.81];
            const tiers = [
              { rIn: 3.5, rOut: 4.8, h: 0.4 },
              { rIn: 5.2, rOut: 6.6, h: 0.8 },
              { rIn: 7.0, rOut: 8.5, h: 1.2 }
            ];
            tiers.forEach(tier => {
              const segs = 14;
              for (let s = 0; s < segs; s++) {
                const a0 = angle - Math.PI * 0.45 + (s / segs) * Math.PI * 0.9;
                const a1 = angle - Math.PI * 0.45 + ((s + 1) / segs) * Math.PI * 0.9;
                const p00 = [px + Math.cos(a0) * tier.rIn, pz + Math.sin(a0) * tier.rIn];
                const p01 = [px + Math.cos(a1) * tier.rIn, pz + Math.sin(a1) * tier.rIn];
                const p10 = [px + Math.cos(a0) * tier.rOut, pz + Math.sin(a0) * tier.rOut];
                const p11 = [px + Math.cos(a1) * tier.rOut, pz + Math.sin(a1) * tier.rOut];

                const arcQuad = [p00, p01, p11, p10];
                propBatch.extrudePolygon(arcQuad, py, tier.h, travColor, 1.0, true);
              }
            });
          } else if (type === 'gazebo') {
            // Hexagonal wooden pergola/pavilion with 6 slender posts + pyramidal roof
            const postColor = [0.55, 0.36, 0.25];
            const deckColor = [0.72, 0.58, 0.46];
            const roofColor = [0.65, 0.22, 0.16]; // terracotta roof
            const gazR = 2.8;

            // Hexagonal floor deck
            propBatch.addCylinder(px, py, pz, gazR, gazR, 0.28, 6, deckColor);

            // 6 Slender posts
            for (let i = 0; i < 6; i++) {
              const theta = (i / 6) * Math.PI * 2;
              const gx = px + Math.cos(theta) * (gazR * 0.88);
              const gz = pz + Math.sin(theta) * (gazR * 0.88);
              propBatch.addCylinder(gx, py + 0.28, gz, 0.08, 0.08, 2.5, 6, postColor);
            }

            // Hexagonal pyramidal roof
            propBatch.addCylinder(px, py + 2.78, pz, gazR * 1.05, 0.0, 1.4, 6, roofColor);
          }
        });

        const geo = propBatch.toBufferGeometry();
        if (geo.attributes.position && geo.attributes.position.count > 0) {
          const mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.78,
            metalness: 0.1
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.parkTreesGroup.add(mesh);
        }
      }

      // 3D Akaryakıt ve Servis İstasyonu Renderer (Prominent 6m Cantilever Canopy + Market + Car-Wash + 12m Totem)
      if (parkFeatures.fuel_stations && parkFeatures.fuel_stations.length > 0) {
        const fsBatch = new BatchedGeometryBuilder();
        const forecourtColor = [0.82, 0.84, 0.86];
        const canopyWhite = [0.96, 0.97, 0.98];
        const redTrim = [0.88, 0.11, 0.28]; // #e11d48
        const columnSilver = [0.75, 0.78, 0.82];
        const pumpRed = [0.85, 0.12, 0.22];
        const glassBlue = [0.22, 0.35, 0.48];
        const marketWall = [0.94, 0.95, 0.96];

        parkFeatures.fuel_stations.forEach(fs => {
          let cx = fs.cx, cz = fs.cz;
          if (cx === undefined && fs.rings) {
            const parts = unwrapPolygonParts(fs.rings);
            const ext = cleanRing(parts[0][0]);
            cx = 0; cz = 0;
            ext.forEach(p => { cx += p[0]; cz += p[1]; });
            cx /= ext.length; cz /= ext.length;
          }
          if (cx === undefined) return;

          const angle = -(fs.angle_rad || 0);
          const cosA = Math.cos(angle), sinA = Math.sin(angle);
          const rotPt = (lx, lz) => [
            cx + (lx * cosA - lz * sinA),
            cz + (lx * sinA + lz * cosA)
          ];
          const groundY = this.sampleTerrainHeight(cx, cz);

          // 1. Concrete forecourt slab at terrainY + 0.36
          const forecourtW = fs.width_m || 28;
          const forecourtL = fs.length_m || 32;
          fsBatch.addRotatedQuad(cx, groundY + 0.36, cz, forecourtW, forecourtL, angle, forecourtColor);

          // 2. Bold Cantilever Canopy (6.0m clearance)
          const canopyW = fs.canopy_width || 16;
          const canopyL = fs.canopy_length || 22;
          const canopyBottomY = groundY + 6.0;
          const canopyTopY = canopyBottomY + 0.85;

          // 4 Heavy-Duty Support Columns
          const colOffX = canopyW * 0.28;
          const colOffZ = canopyL * 0.28;
          const colPositions = [
            rotPt(-colOffX, -colOffZ),
            rotPt( colOffX, -colOffZ),
            rotPt( colOffX,  colOffZ),
            rotPt(-colOffX,  colOffZ)
          ];
          colPositions.forEach(cp => {
            fsBatch.addCylinder(cp[0], groundY + 0.36, cp[1], 0.35, 0.35, 5.64, 8, columnSilver);
          });

          // Canopy top slab
          fsBatch.addRotatedQuad(cx, canopyTopY, cz, canopyW, canopyL, angle, canopyWhite);
          // Canopy soffit underside
          fsBatch.addRotatedQuad(cx, canopyBottomY, cz, canopyW, canopyL, angle, canopyWhite);

          // Canopy perimeter fascia trim sides (bold crimson brand band)
          const hw = canopyW * 0.5, hl = canopyL * 0.5;
          const cCorners = [
            rotPt(-hw, -hl),
            rotPt( hw, -hl),
            rotPt( hw,  hl),
            rotPt(-hw,  hl)
          ];
          for (let i = 0; i < 4; i++) {
            const next = (i + 1) % 4;
            const p0 = cCorners[i], p1 = cCorners[next];
            const v0 = fsBatch.addVertex(p0[0], canopyBottomY, p0[1], 0, 0, 1, 0, 0, redTrim[0], redTrim[1], redTrim[2]);
            const v1 = fsBatch.addVertex(p1[0], canopyBottomY, p1[1], 0, 0, 1, 1, 0, redTrim[0], redTrim[1], redTrim[2]);
            const v2 = fsBatch.addVertex(p1[0], canopyTopY, p1[1], 0, 0, 1, 1, 1, redTrim[0], redTrim[1], redTrim[2]);
            const v3 = fsBatch.addVertex(p0[0], canopyTopY, p0[1], 0, 0, 1, 0, 1, redTrim[0], redTrim[1], redTrim[2]);
            fsBatch.addQuad(v0, v1, v2, v3);
          }

          // 3. Fuel dispenser pump islands underneath canopy (4-6 detailed pump units)
          const nPumps = fs.n_pumps || 6;
          const pumpSpacing = canopyL / (Math.ceil(nPumps / 2) + 1);
          for (let row = -1; row <= 1; row += 2) {
            for (let pIdx = 1; pIdx <= Math.ceil(nPumps / 2); pIdx++) {
              const localZ = -hl + pIdx * pumpSpacing;
              const localX = row * (canopyW * 0.28);
              const pPos = rotPt(localX, localZ);
              // Raised concrete protective curb
              fsBatch.addCylinder(pPos[0], groundY + 0.36, pPos[1], 0.85, 0.85, 0.25, 8, [0.88, 0.88, 0.88]);
              // Fuel dispenser body
              fsBatch.addCylinder(pPos[0], groundY + 0.61, pPos[1], 0.42, 0.42, 1.55, 4, pumpRed);
              // Black nozzle / digital screen housing
              fsBatch.addCylinder(pPos[0], groundY + 1.45, pPos[1], 0.46, 0.46, 0.45, 4, [0.15, 0.18, 0.22]);
            }
          }

          // 4. Glazed Convenience Store Market (12m x 8m x 4.2m)
          if (fs.has_kiosk !== false) {
            const kioskOffset = rotPt(0, -hl - 7.5);
            const kioskY = this.sampleTerrainHeight(kioskOffset[0], kioskOffset[1]);
            const kW = 12.0, kL = 8.0, kH = 4.2;
            const kHw = kW * 0.5, kHl = kL * 0.5;
            const kCorners = [
              rotPt(-kHw, -hl - 7.5 - kHl),
              rotPt( kHw, -hl - 7.5 - kHl),
              rotPt( kHw, -hl - 7.5 + kHl),
              rotPt(-kHw, -hl - 7.5 + kHl)
            ];
            fsBatch.extrudePolygon(kCorners, kioskY, kH, marketWall, 1.0, true);
            fsBatch.addFlatPolygon(kCorners, kioskY + kH, [0.35, 0.40, 0.45], 1.0, 0.2);

            // Red market fascia trim
            const mTrimY = kioskY + kH - 0.6;
            for (let i = 0; i < 4; i++) {
              const next = (i + 1) % 4;
              const p0 = kCorners[i], p1 = kCorners[next];
              const v0 = fsBatch.addVertex(p0[0], mTrimY, p0[1], 0, 0, 1, 0, 0, redTrim[0], redTrim[1], redTrim[2]);
              const v1 = fsBatch.addVertex(p1[0], mTrimY, p1[1], 0, 0, 1, 1, 0, redTrim[0], redTrim[1], redTrim[2]);
              const v2 = fsBatch.addVertex(p1[0], kioskY + kH, p1[1], 0, 0, 1, 1, 1, redTrim[0], redTrim[1], redTrim[2]);
              const v3 = fsBatch.addVertex(p0[0], kioskY + kH, p0[1], 0, 0, 1, 0, 1, redTrim[0], redTrim[1], redTrim[2]);
              fsBatch.addQuad(v0, v1, v2, v3);
            }
          }

          // 5. Automatic Car-Wash Bay (10m x 5.5m x 4.2m)
          const washOffset = rotPt(hw + 8.5, -2.0);
          const washY = this.sampleTerrainHeight(washOffset[0], washOffset[1]);
          const wW = 5.5, wL = 10.0, wH = 4.2;
          const wHw = wW * 0.5, wHl = wL * 0.5;
          const wCorners = [
            rotPt(hw + 8.5 - wHw, -2.0 - wHl),
            rotPt(hw + 8.5 + wHw, -2.0 - wHl),
            rotPt(hw + 8.5 + wHw, -2.0 + wHl),
            rotPt(hw + 8.5 - wHw, -2.0 + wHl)
          ];
          fsBatch.extrudePolygon(wCorners, washY, wH, [0.88, 0.90, 0.92], 1.0, true);
          fsBatch.addFlatPolygon(wCorners, washY + wH, [0.30, 0.35, 0.40], 1.0, 0.15);

          // 6. Prominent Roadside Fuel-Price Totem Pylon (12m tall illuminated brand totem)
          const pylonPos = rotPt(hw + 5.0, hl * 0.6);
          const pylonY = this.sampleTerrainHeight(pylonPos[0], pylonPos[1]);
          // Steel base mast
          fsBatch.addCylinder(pylonPos[0], pylonY, pylonPos[1], 0.7, 0.7, 12.0, 4, redTrim);
          // Upper LED price display matrix box
          fsBatch.addCylinder(pylonPos[0], pylonY + 8.0, pylonPos[1], 1.6, 1.6, 3.8, 4, [0.12, 0.14, 0.18]);
          // Top illuminated brand crown
          fsBatch.addCylinder(pylonPos[0], pylonY + 11.8, pylonPos[1], 1.7, 1.7, 0.8, 4, canopyWhite);
        });

        const fsGeo = fsBatch.toBufferGeometry();
        if (fsGeo.attributes.position && fsGeo.attributes.position.count > 0) {
          const fsMat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.65,
            metalness: 0.2
          });
          const fsMesh = new THREE.Mesh(fsGeo, fsMat);
          fsMesh.castShadow = true;
          fsMesh.receiveShadow = true;
          this.parkTreesGroup.add(fsMesh);
        }
      }

      // Agricultural Crop Plants (InstancedMesh conforming to terrain elevation)
      if (parkFeatures.crop_plants && parkFeatures.crop_plants.length > 0) {
        const cropGeo = new THREE.DodecahedronGeometry(0.55, 0);
        cropGeo.scale(1.4, 0.7, 1.4);
        cropGeo.translate(0, 0.35, 0);
        const cropMat = new THREE.MeshStandardMaterial({
          color: '#556b2f',
          roughness: 0.9
        });
        const instCrops = new THREE.InstancedMesh(cropGeo, cropMat, parkFeatures.crop_plants.length);
        const dummy = new THREE.Object3D();

        const cropColors = [
          new THREE.Color('#556b2f'),
          new THREE.Color('#657d38'),
          new THREE.Color('#4d6027')
        ];

        parkFeatures.crop_plants.forEach((cp, i) => {
          const gy = this.sampleTerrainHeight(cp.x, cp.z) + 0.34;
          dummy.position.set(cp.x, gy, cp.z);
          const s = cp.scale || (0.85 + (i % 5) * 0.08);
          dummy.scale.set(s, s, s);
          dummy.rotation.y = (i * 1.3) % (Math.PI * 2);
          dummy.updateMatrix();
          instCrops.setMatrixAt(i, dummy.matrix);
          instCrops.setColorAt(i, cropColors[i % cropColors.length]);
        });

        instCrops.instanceMatrix.needsUpdate = true;
        if (instCrops.instanceColor) instCrops.instanceColor.needsUpdate = true;
        instCrops.castShadow = true;
        this.parkTreesGroup.add(instCrops);
      }

      // Benches (InstancedMesh at terrainY + 0.42)
      if (parkFeatures.benches && parkFeatures.benches.length > 0) {
        const glbBenchGeo = getInstancedGeometry('park_bench');
        const benchSeatGeo = glbBenchGeo || (() => {
          const g = new THREE.BoxGeometry(1.6, 0.08, 0.45);
          g.translate(0, 0.44, 0);
          return g;
        })();
        const benchMat = new THREE.MeshStandardMaterial({
          color: glbBenchGeo ? 0xffffff : '#8d6e63',
          roughness: 0.75,
          vertexColors: glbBenchGeo != null
        });
        const instBenches = new THREE.InstancedMesh(benchSeatGeo, benchMat, parkFeatures.benches.length);
        const dummy = new THREE.Object3D();

        parkFeatures.benches.forEach((bn, idx) => {
          const by = this.sampleTerrainHeight(bn.x, bn.z) + 0.42;
          dummy.position.set(bn.x, by, bn.z);
          dummy.rotation.y = bn.angle_rad || 0;
          dummy.updateMatrix();
          instBenches.setMatrixAt(idx, dummy.matrix);
        });
        instBenches.instanceMatrix.needsUpdate = true;
        instBenches.castShadow = true;
        this.parkTreesGroup.add(instBenches);
      }

      // Helper: hollow perimeter stone/cream boundary wall ribbon (keeps interior yard 100% open!)
      const addHollowPerimeterWall = (batch, ring, wallH, thickness, colorRGB) => {
        const pts = cleanRing(ring);
        if (pts.length < 3) return;
        const halfT = thickness * 0.5;
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i];
          const p1 = pts[(i + 1) % pts.length];
          const dx = p1[0] - p0[0];
          const dz = p1[1] - p0[1];
          const segLen = Math.hypot(dx, dz);
          if (segLen < 0.4) continue;
          const nx = (-dz / segLen) * halfT;
          const nz = (dx / segLen) * halfT;
          const segPoly = [
            [p0[0] - nx, p0[1] - nz],
            [p1[0] - nx, p1[1] - nz],
            [p1[0] + nx, p1[1] + nz],
            [p0[0] + nx, p0[1] + nz]
          ];
          batch.extrudePolygon(segPoly, 0, 0, colorRGB, 0.25, true, null, heightFn, 0.22, 0.22 + wallH);
        }
      };

      // Schoolyard hollow perimeter walls (1.4m tall cream/stone wall around parcel edge)
      if (parkFeatures.school_walls && parkFeatures.school_walls.length > 0) {
        const wallBatch = new BatchedGeometryBuilder();
        const wallColor = [0.93, 0.91, 0.86];
        parkFeatures.school_walls.forEach(sw => {
          const parts = unwrapPolygonParts(sw.rings);
          const wh = sw.height_m || 1.4;
          parts.forEach(poly => {
            addHollowPerimeterWall(wallBatch, poly[0], wh, 0.42, wallColor);
          });
        });
        const geo = wallBatch.toBufferGeometry();
        if (geo.attributes.position && geo.attributes.position.count > 0) {
          const mat = new THREE.MeshStandardMaterial({ color: '#eee4d1', roughness: 0.85 });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.parkTreesGroup.add(mesh);
        }
      }

      // Flagpoles inside schoolyards / civic parks (silver pole + fluttering Turkish flag)
      if (parkFeatures.flagpoles && parkFeatures.flagpoles.length > 0) {
        parkFeatures.flagpoles.forEach(fp => {
          const poleH = fp.height_m || 10.0;
          const gy = this.sampleTerrainHeight(fp.x, fp.z);
          const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, poleH, 8);
          poleGeo.translate(0, poleH * 0.5, 0);
          const poleMat = new THREE.MeshStandardMaterial({ color: '#d1d5db', metalness: 0.85, roughness: 0.2 });
          const poleMesh = new THREE.Mesh(poleGeo, poleMat);
          poleMesh.position.set(fp.x, gy, fp.z);
          poleMesh.castShadow = true;
          this.parkTreesGroup.add(poleMesh);

          const flagGeo = new THREE.PlaneGeometry(2.4, 1.6);
          flagGeo.translate(1.2, gy + poleH - 0.9, 0);
          const flagMat = new THREE.MeshStandardMaterial({
            map: textureGen.getTurkishFlag(),
            roughness: 0.6,
            side: THREE.DoubleSide
          });
          const flagMesh = new THREE.Mesh(flagGeo, flagMat);
          flagMesh.position.set(fp.x, 0, fp.z);
          flagMesh.castShadow = true;
          this.parkTreesGroup.add(flagMesh);
        });
      }

      // Agricultural furrowed soil rows (supports both polygon rings AND 2D pts furrow lines!)
      if (parkFeatures.agri_rows && parkFeatures.agri_rows.length > 0) {
        const agriBatch = new BatchedGeometryBuilder();
        const agriColor = [0.45, 0.55, 0.28];
        parkFeatures.agri_rows.forEach(ar => {
          if (ar.rings) {
            const parts = unwrapPolygonParts(ar.rings);
            parts.forEach(poly => {
              const holes = poly.length > 1 ? poly.slice(1) : null;
              agriBatch.addFlatPolygon(poly[0], 0.34, agriColor, 1.0, 0.05, null, heightFn, null, null, null, null, holes);
            });
          } else if (ar.pts && ar.pts.length >= 2) {
            const halfW = 1.6;
            for (let i = 0; i < ar.pts.length - 1; i++) {
              const p0 = ar.pts[i], p1 = ar.pts[i + 1];
              const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
              const len = Math.hypot(dx, dz);
              if (len < 0.5) continue;
              const nx = (-dz / len) * halfW, nz = (dx / len) * halfW;
              const strip = [
                [p0[0] - nx, p0[1] - nz],
                [p1[0] - nx, p1[1] - nz],
                [p1[0] + nx, p1[1] + nz],
                [p0[0] + nx, p0[1] + nz]
              ];
              agriBatch.addFlatPolygon(strip, 0.34, agriColor, 1.0, 0.08, null, heightFn);
            }
          }
        });
        const geo = agriBatch.toBufferGeometry();
        if (geo.attributes.position && geo.attributes.position.count > 0) {
          const mat = new THREE.MeshStandardMaterial({
            map: textureGen.getAgricultureFurrows(),
            roughness: 0.92,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.receiveShadow = true;
          this.parkTreesGroup.add(mesh);
        }
      }

      // Cemetery hollow stone perimeter walls
      if (parkFeatures.cemetery_walls && parkFeatures.cemetery_walls.length > 0) {
        const cemBatch = new BatchedGeometryBuilder();
        const stoneColor = [0.82, 0.80, 0.74];
        parkFeatures.cemetery_walls.forEach(cw => {
          const parts = unwrapPolygonParts(cw.rings);
          const wh = cw.height_m || 1.2;
          parts.forEach(poly => {
            addHollowPerimeterWall(cemBatch, poly[0], wh, 0.45, stoneColor);
          });
        });
        const geo = cemBatch.toBufferGeometry();
        if (geo.attributes.position && geo.attributes.position.count > 0) {
          const mat = new THREE.MeshStandardMaterial({
            map: textureGen.getKufekiStone(),
            roughness: 0.88
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.parkTreesGroup.add(mesh);
        }
      }

      // Parking Lots (Asphalt with white parking bay stalls + circulation aisle lines)
      if (parkFeatures.parking_lots && parkFeatures.parking_lots.length > 0) {
        const parkBatch = new BatchedGeometryBuilder();
        const asphaltColor = [0.18, 0.20, 0.22];
        parkFeatures.parking_lots.forEach(pl => {
          const parts = unwrapPolygonParts(pl.rings);
          parts.forEach(poly => {
            const holes = poly.length > 1 ? poly.slice(1) : null;
            parkBatch.addFlatPolygon(poly[0], 0.34, asphaltColor, 1.0, 0.05, null, heightFn, null, null, null, null, holes);
          });
        });
        const geo = parkBatch.toBufferGeometry();
        if (geo.attributes.position && geo.attributes.position.count > 0) {
          const mat = new THREE.MeshStandardMaterial({
            map: textureGen.getParkingAsphalt(),
            roughness: 0.9,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.receiveShadow = true;
          this.parkTreesGroup.add(mesh);
        }

        // Crisp white circulation aisle lines (LineSegments at terrainY + 0.37)
        const aislePoints = [];
        parkFeatures.parking_lots.forEach(pl => {
          if (!pl.aisle_lines || !Array.isArray(pl.aisle_lines)) return;
          pl.aisle_lines.forEach(line => {
            const pts = Array.isArray(line) ? line : (line && Array.isArray(line.pts) ? line.pts : null);
            if (!pts || pts.length < 2) return;
            for (let i = 0; i < pts.length - 1; i++) {
              const p0 = pts[i];
              const p1 = pts[i + 1];
              if (!p0 || !p1 || p0.length < 2 || p1.length < 2) continue;
              const y0 = this.sampleTerrainHeight(p0[0], p0[1]) + 0.37;
              const y1 = this.sampleTerrainHeight(p1[0], p1[1]) + 0.37;
              aislePoints.push(p0[0], y0, p0[1], p1[0], y1, p1[1]);
            }
          });
        });
        if (aislePoints.length > 0) {
          const aisleGeo = new THREE.BufferGeometry();
          aisleGeo.setAttribute('position', new THREE.Float32BufferAttribute(aislePoints, 3));
          const aisleMat = new THREE.LineBasicMaterial({
            color: '#ffffff',
            linewidth: 2
          });
          const aisleMesh = new THREE.LineSegments(aisleGeo, aisleMat);
          this.parkTreesGroup.add(aisleMesh);
        }
      }

      // Parking Islands (curbed green islands with shade trees)
      if (parkFeatures.parking_islands && parkFeatures.parking_islands.length > 0) {
        const islBatch = new BatchedGeometryBuilder();
        const grassColor = [0.22, 0.58, 0.24];
        const islandTrees = [];
        parkFeatures.parking_islands.forEach(isl => {
          const parts = unwrapPolygonParts(isl.rings || (Array.isArray(isl) ? [isl] : []));
          parts.forEach(poly => {
            const holes = poly.length > 1 ? poly.slice(1) : null;
            islBatch.extrudePolygon(poly[0], 0, 0, grassColor, 0.2, true, null, heightFn, 0.34, 0.54, null, null, null, null, holes);
            let icx = 0, icz = 0;
            poly[0].forEach(p => { icx += p[0]; icz += p[1]; });
            icx /= poly[0].length; icz /= poly[0].length;
            islandTrees.push({ x: icx, z: icz, kind: 'deciduous', scale: 0.85 });
          });
        });
        const islGeo = islBatch.toBufferGeometry();
        if (islGeo.attributes.position && islGeo.attributes.position.count > 0) {
          const islMat = new THREE.MeshStandardMaterial({
            map: textureGen.getGrass(),
            roughness: 0.88
          });
          this.parkTreesGroup.add(new THREE.Mesh(islGeo, islMat));
        }
        if (islandTrees.length > 0) {
          buildTreeBucket(islandTrees, this.parkTreesGroup);
        }
      }

      // Disabled Parking Stalls (crisp accessible Aegean blue bays)
      if (parkFeatures.disabled_stalls && parkFeatures.disabled_stalls.length > 0) {
        const disBatch = new BatchedGeometryBuilder();
        const disColor = [0.01, 0.52, 0.78];
        parkFeatures.disabled_stalls.forEach(ds => {
          if (ds.rings) {
            const parts = unwrapPolygonParts(ds.rings);
            parts.forEach(poly => {
              disBatch.addFlatPolygon(poly[0], 0.36, disColor, 1.0, 0.05, null, heightFn);
            });
          } else if (ds.cx !== undefined) {
            const w = ds.width_m || 2.8;
            const l = ds.length_m || 5.0;
            const py = this.sampleTerrainHeight(ds.cx, ds.cz) + 0.36;
            disBatch.addRotatedQuad(ds.cx, py, ds.cz, w, l, -(ds.angle_rad || 0), disColor);
          }
        });
        const disGeo = disBatch.toBufferGeometry();
        if (disGeo.attributes.position && disGeo.attributes.position.count > 0) {
          const disMat = new THREE.MeshStandardMaterial({
            color: '#0284c7',
            roughness: 0.75,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4
          });
          this.parkTreesGroup.add(new THREE.Mesh(disGeo, disMat));
        }
      }

      // Parking Stall Lines (painted white stall dividing lines)
      if (parkFeatures.stall_lines && parkFeatures.stall_lines.length > 0) {
        const stallPoints = [];
        parkFeatures.stall_lines.forEach(line => {
          const pts = Array.isArray(line) ? line : (line && Array.isArray(line.pts) ? line.pts : null);
          if (!pts || pts.length < 2) return;
          for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i];
            const p1 = pts[i + 1];
            if (!p0 || !p1 || p0.length < 2 || p1.length < 2) continue;
            const y0 = this.sampleTerrainHeight(p0[0], p0[1]) + 0.365;
            const y1 = this.sampleTerrainHeight(p1[0], p1[1]) + 0.365;
            stallPoints.push(p0[0], y0, p0[1], p1[0], y1, p1[1]);
          }
        });
        if (stallPoints.length > 0) {
          const stallGeo = new THREE.BufferGeometry();
          stallGeo.setAttribute('position', new THREE.Float32BufferAttribute(stallPoints, 3));
          const stallMat = new THREE.LineBasicMaterial({ color: '#f8fafc', linewidth: 2 });
          this.parkTreesGroup.add(new THREE.LineSegments(stallGeo, stallMat));
        }
      }

      // Flower Beds (dark mulch border with blossoms)
      if (parkFeatures.flower_beds && parkFeatures.flower_beds.length > 0) {
        const bedBatch = new BatchedGeometryBuilder();
        const bedColor = [0.28, 0.20, 0.16];
        parkFeatures.flower_beds.forEach(fb => {
          const parts = unwrapPolygonParts(fb.rings || (Array.isArray(fb) ? [fb] : []));
          parts.forEach(poly => {
            const holes = poly.length > 1 ? poly.slice(1) : null;
            bedBatch.extrudePolygon(poly[0], 0, 0, bedColor, 0.2, true, null, heightFn, 0.32, 0.48, null, null, null, null, holes);
          });
        });
        const bedGeo = bedBatch.toBufferGeometry();
        if (bedGeo.attributes.position && bedGeo.attributes.position.count > 0) {
          const bedMat = new THREE.MeshStandardMaterial({
            map: textureGen.getGrass(),
            roughness: 0.9
          });
          this.parkTreesGroup.add(new THREE.Mesh(bedGeo, bedMat));
        }
      }
    }

    // 7a-bis. Open-Yard Sports Courts (real & procedural schoolyards / sports zones)
    if (props && props.sports_courts && props.sports_courts.length > 0) {
      const courtBatch = new BatchedGeometryBuilder();
      const courtColor = [0.16, 0.56, 0.46];
      props.sports_courts.forEach(c => {
        if (c.cx === undefined || c.cz === undefined) return;
        const w = c.width_m || 11.0;
        const l = c.length_m || 18.0;
        const cy = this.sampleTerrainHeight(c.cx, c.cz) + 0.38;
        courtBatch.addRotatedQuad(c.cx, cy, c.cz, w, l, -(c.angle_rad || 0), courtColor);
      });
      const cGeo = courtBatch.toBufferGeometry();
      if (cGeo.attributes.position && cGeo.attributes.position.count > 0) {
        const cMat = new THREE.MeshStandardMaterial({
          color: '#1e8e68',
          roughness: 0.78,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3
        });
        const cMesh = new THREE.Mesh(cGeo, cMat);
        cMesh.receiveShadow = true;
        this.parkTreesGroup.add(cMesh);
      }
    }

    // 7b. Trees (Organic Multi-Lobe Clustered Foliage + Subtle Mediterranean Colors, 1 Draw Call!)
    const buildTreeBucket = (treeList, targetGroup) => {
      if (!treeList || treeList.length === 0) return;
      const deciduousList = treeList.filter(t => t.kind !== 'cypress' && t.kind !== 'olive');
      const cypressList = treeList.filter(t => t.kind === 'cypress');
      const oliveList = treeList.filter(t => t.kind === 'olive');

      if (deciduousList.length > 0) {
        // --- GLB asset override for deciduous trees ---
        const glbDecidGeo = getInstancedGeometry('tree_deciduous', { neutralMaterials: ['Foliage'] });
        const trunkGeo = glbDecidGeo ? null : (() => {
          const g = new THREE.CylinderGeometry(0.18, 0.32, 2.5, 6);
          g.translate(0, 1.25, 0);
          return g;
        })();
        const trunkMat = glbDecidGeo ? null : new THREE.MeshStandardMaterial({ color: '#6d4c41', roughness: 0.92 });

        // Organic multi-lobe merged foliage geometry (3 soft offset lobes merged into 1 geometry)
        const lobe1 = glbDecidGeo ? null : (() => { const g = new THREE.DodecahedronGeometry(1.9, 1); g.translate(0, 3.2, 0); return g; })();
        const lobe2 = glbDecidGeo ? null : (() => { const g = new THREE.DodecahedronGeometry(1.35, 1); g.translate(0.7, 3.5, 0.4); return g; })();
        const lobe3 = glbDecidGeo ? null : (() => { const g = new THREE.DodecahedronGeometry(1.4, 1); g.translate(-0.65, 2.9, -0.45); return g; })();
        const foliageGeo = glbDecidGeo ? null : (() => { const g = mergeBufferGeometries([lobe1, lobe2, lobe3]); g.computeVertexNormals(); return g; })();

        const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: glbDecidGeo != null });

        const instTrunks = glbDecidGeo ? null : new THREE.InstancedMesh(trunkGeo, trunkMat, deciduousList.length);
        const instFoliage = glbDecidGeo
          ? new THREE.InstancedMesh(glbDecidGeo, treeMat, deciduousList.length)
          : new THREE.InstancedMesh(foliageGeo, treeMat, deciduousList.length);
        const dummy = new THREE.Object3D();

        const medGreenColors = [
          new THREE.Color('#27ae60'), // emerald green
          new THREE.Color('#229954'), // forest lime
          new THREE.Color('#2ecc71')  // vibrant fresh green
        ];

        deciduousList.forEach((t, i) => {
          const gy = this.sampleTerrainHeight(t.x, t.z) + 0.16;
          dummy.position.set(t.x, gy, t.z);
          const s = t.scale || (0.8 + Math.random() * 0.4);
          dummy.scale.set(s, s, s);
          dummy.rotation.y = Math.random() * Math.PI * 2;
          dummy.updateMatrix();
          if (instTrunks) instTrunks.setMatrixAt(i, dummy.matrix);
          instFoliage.setMatrixAt(i, dummy.matrix);
          instFoliage.setColorAt(i, medGreenColors[i % medGreenColors.length]);
        });

        if (instTrunks) {
          instTrunks.instanceMatrix.needsUpdate = true;
          instTrunks.castShadow = true;
          targetGroup.add(instTrunks);
        }
        instFoliage.instanceMatrix.needsUpdate = true;
        if (instFoliage.instanceColor) instFoliage.instanceColor.needsUpdate = true;
        instFoliage.castShadow = true;
        targetGroup.add(instFoliage);
      }

      if (cypressList.length > 0) {
        // --- GLB asset override for cypress trees ---
        const glbCypressGeo = getInstancedGeometry('tree_cypress', { neutralMaterials: ['Foliage'] });
        const trunkGeo = glbCypressGeo ? null : (() => {
          const g = new THREE.CylinderGeometry(0.12, 0.2, 1.4, 6);
          g.translate(0, 0.7, 0);
          return g;
        })();
        const trunkMat = glbCypressGeo ? null : new THREE.MeshStandardMaterial({ color: '#5d4037', roughness: 0.92 });

        // Multi-lobe slender cypress spire
        const cypLobe1 = glbCypressGeo ? null : (() => { const g = new THREE.ConeGeometry(1.2, 7.0, 8); g.translate(0, 4.2, 0); return g; })();
        const cypLobe2 = glbCypressGeo ? null : (() => { const g = new THREE.ConeGeometry(0.85, 4.8, 8); g.translate(0.2, 3.4, 0.2); return g; })();
        const cypressGeo = glbCypressGeo ? null : (() => { const g = mergeBufferGeometries([cypLobe1, cypLobe2]); g.computeVertexNormals(); return g; })();

        const cypressMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: glbCypressGeo != null });

        const instCypTrunks = glbCypressGeo ? null : new THREE.InstancedMesh(trunkGeo, trunkMat, cypressList.length);
        const instCypress = glbCypressGeo
          ? new THREE.InstancedMesh(glbCypressGeo, cypressMat, cypressList.length)
          : new THREE.InstancedMesh(cypressGeo, cypressMat, cypressList.length);
        const dummy = new THREE.Object3D();

        const cypColors = [
          new THREE.Color('#1b4d3e'), // deep cypress green
          new THREE.Color('#145a32'),
          new THREE.Color('#0e3d2f')
        ];

        cypressList.forEach((t, i) => {
          const gy = this.sampleTerrainHeight(t.x, t.z) + 0.16;
          dummy.position.set(t.x, gy, t.z);
          const s = t.scale || 1.0;
          dummy.scale.set(s, s, s);
          dummy.rotation.y = 0;
          dummy.updateMatrix();
          if (instCypTrunks) instCypTrunks.setMatrixAt(i, dummy.matrix);
          instCypress.setMatrixAt(i, dummy.matrix);
          instCypress.setColorAt(i, cypColors[i % cypColors.length]);
        });

        if (instCypTrunks) {
          instCypTrunks.instanceMatrix.needsUpdate = true;
          targetGroup.add(instCypTrunks);
        }
        instCypress.instanceMatrix.needsUpdate = true;
        if (instCypress.instanceColor) instCypress.instanceColor.needsUpdate = true;
        instCypress.castShadow = true;
        targetGroup.add(instCypress);
      }

      // Mediterranean Olive / Orchard Trees
      if (oliveList.length > 0) {
        // --- GLB asset override for olive trees ---
        const glbOliveGeo = getInstancedGeometry('tree_olive', { neutralMaterials: ['Foliage'] });
        const trunkGeo = glbOliveGeo ? null : (() => {
          const g = new THREE.CylinderGeometry(0.22, 0.38, 1.8, 6);
          g.translate(0, 0.9, 0);
          return g;
        })();
        const trunkMat = glbOliveGeo ? null : new THREE.MeshStandardMaterial({ color: '#544336', roughness: 0.95 });

        // Multi-lobe silvery Aegean olive canopy
        const oliveLobe1 = glbOliveGeo ? null : (() => { const g = new THREE.SphereGeometry(2.0, 8, 6); g.scale(1.2, 0.7, 1.2); g.translate(0, 2.4, 0); return g; })();
        const oliveLobe2 = glbOliveGeo ? null : (() => { const g = new THREE.SphereGeometry(1.35, 8, 6); g.scale(1.1, 0.7, 1.1); g.translate(0.65, 2.2, 0.45); return g; })();
        const oliveCanopyGeo = glbOliveGeo ? null : (() => { const g = mergeBufferGeometries([oliveLobe1, oliveLobe2]); g.computeVertexNormals(); return g; })();

        const oliveMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, vertexColors: glbOliveGeo != null });

        const instTrunks = glbOliveGeo ? null : new THREE.InstancedMesh(trunkGeo, trunkMat, oliveList.length);
        const instCanopy = glbOliveGeo
          ? new THREE.InstancedMesh(glbOliveGeo, oliveMat, oliveList.length)
          : new THREE.InstancedMesh(oliveCanopyGeo, oliveMat, oliveList.length);
        const dummy = new THREE.Object3D();

        const oliveColors = [
          new THREE.Color('#789262'), // silvery Aegean olive
          new THREE.Color('#8da370'),
          new THREE.Color('#6b8253')
        ];

        oliveList.forEach((t, i) => {
          const gy = this.sampleTerrainHeight(t.x, t.z) + 0.16;
          dummy.position.set(t.x, gy, t.z);
          const s = t.scale || (0.8 + Math.random() * 0.4);
          dummy.scale.set(s, s, s);
          dummy.rotation.y = Math.random() * Math.PI * 2;
          dummy.updateMatrix();
          if (instTrunks) instTrunks.setMatrixAt(i, dummy.matrix);
          instCanopy.setMatrixAt(i, dummy.matrix);
          instCanopy.setColorAt(i, oliveColors[i % oliveColors.length]);
        });

        if (instTrunks) {
          instTrunks.instanceMatrix.needsUpdate = true;
          instTrunks.castShadow = true;
          targetGroup.add(instTrunks);
        }
        instCanopy.instanceMatrix.needsUpdate = true;
        if (instCanopy.instanceColor) instCanopy.instanceColor.needsUpdate = true;
        instCanopy.castShadow = true;
        targetGroup.add(instCanopy);
      }
    };

    if (props.trees && props.trees.length > 0) {
      const parkTrees = props.trees.filter(t => t.group === 'green');
      const streetTrees = props.trees.filter(t => t.group !== 'green');
      buildTreeBucket(parkTrees, this.parkTreesGroup);
      buildTreeBucket(streetTrees, this.streetPropsGroup);
    }

    // 7c. Streetlamps with Curved Metallic Arm + Glowing Amber Lantern Bulb (stored for night glow!)
    if (props.streetlamps && props.streetlamps.length > 0) {
      // Try GLB asset first, fall back to procedural merged geometry
      const glbLampGeo = getInstancedGeometry('street_lamp');
      let lampMerged, lampMat;
      if (glbLampGeo) {
        lampMerged = glbLampGeo;
        lampMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.35 });
      } else {
        // 1. Steel Pole + Curved Outreach Arm
        const mastGeo = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8);
        mastGeo.translate(0, 3.1, 0);
        const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
        armGeo.rotateZ(Math.PI / 4);
        armGeo.translate(0.55, 6.2, 0);
        const fixtureGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.35, 8);
        fixtureGeo.translate(1.05, 6.35, 0);
        lampMerged = mergeBufferGeometries([mastGeo, armGeo, fixtureGeo]);
        lampMerged.computeVertexNormals();
        lampMat = new THREE.MeshStandardMaterial({
          color: '#2c3e50',
          metalness: 0.85,
          roughness: 0.35
        });
      }
      const instLamps = new THREE.InstancedMesh(lampMerged, lampMat, props.streetlamps.length);

      // 2. Glowing Amber Lantern Bulb (emissive switched on in night mode!)
      const bulbGeo = new THREE.SphereGeometry(0.22, 8, 8);
      bulbGeo.translate(1.05, 6.18, 0);
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffaa33,
        emissiveIntensity: 0.0, // Switched to 2.2 in setAtmosphereMode('night')
        roughness: 0.2
      });
      const instBulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, props.streetlamps.length);
      this.streetlampBulbMeshes.push(instBulbs);

      const dummy = new THREE.Object3D();
      props.streetlamps.forEach((l, i) => {
        const gy = this.sampleTerrainHeight(l.x, l.z) + 0.16;
        dummy.position.set(l.x, gy, l.z);
        dummy.rotation.y = l.angle_rad || 0;
        dummy.updateMatrix();
        instLamps.setMatrixAt(i, dummy.matrix);
        instBulbs.setMatrixAt(i, dummy.matrix);
      });

      instLamps.instanceMatrix.needsUpdate = true;
      instBulbs.instanceMatrix.needsUpdate = true;
      this.streetPropsGroup.add(instLamps);
      this.streetPropsGroup.add(instBulbs);
    }

    // 7d. Modern Sidewalk Trash Bins (Dark anthracite / municipal green)
    if (props.trash_bins && props.trash_bins.length > 0) {
      const glbBinGeo = getInstancedGeometry('trash_bin');
      const binGeo = glbBinGeo || (() => {
        const g = new THREE.CylinderGeometry(0.24, 0.22, 0.85, 8);
        g.translate(0, 0.425, 0);
        return g;
      })();
      const binMat = new THREE.MeshStandardMaterial({
        color: glbBinGeo ? 0xffffff : '#1e293b',
        roughness: 0.6,
        metalness: 0.4,
        vertexColors: glbBinGeo != null
      });
      const instBins = new THREE.InstancedMesh(binGeo, binMat, props.trash_bins.length);
      const dummy = new THREE.Object3D();
      props.trash_bins.forEach((tb, i) => {
        const gy = this.sampleTerrainHeight(tb.x, tb.z) + 0.16;
        dummy.position.set(tb.x, gy, tb.z);
        dummy.rotation.y = tb.angle_rad || 0;
        dummy.updateMatrix();
        instBins.setMatrixAt(i, dummy.matrix);
      });
      instBins.instanceMatrix.needsUpdate = true;
      this.streetPropsGroup.add(instBins);
    }

    // 7e. Glass & Steel Municipal Bus Shelters (Belediye Otobüs Durağı — 1 InstancedMesh Draw Call)
    if (props.bus_stops && props.bus_stops.length > 0) {
      const glbBusStopGeo = getInstancedGeometry('bus_stop');
      if (glbBusStopGeo) {
        const bsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 });
        const instStops = new THREE.InstancedMesh(glbBusStopGeo, bsMat, props.bus_stops.length);
        const dummy = new THREE.Object3D();
        props.bus_stops.forEach((bs, i) => {
          const gy = this.sampleTerrainHeight(bs.x, bs.z) + 0.16;
          dummy.position.set(bs.x, gy, bs.z);
          dummy.rotation.y = -(bs.angle_rad || 0);
          dummy.updateMatrix();
          instStops.setMatrixAt(i, dummy.matrix);
        });
        instStops.instanceMatrix.needsUpdate = true;
        instStops.castShadow = true;
        this.streetPropsGroup.add(instStops);
      } else {
        // Procedural fallback
        const shelterBatch = new BatchedGeometryBuilder();
        props.bus_stops.forEach(bs => {
          const gy = this.sampleTerrainHeight(bs.x, bs.z) + 0.16;
          const angle = -(bs.angle_rad || 0);
          const cosA = Math.cos(angle), sinA = Math.sin(angle);
          const rotPt = (lx, lz) => [
            bs.x + (lx * cosA - lz * sinA),
            bs.z + (lx * sinA + lz * cosA)
          ];
          // 4 Steel posts
          const p1 = rotPt(-2.1, -0.9), p2 = rotPt(2.1, -0.9);
          const p3 = rotPt(-2.1,  0.9), p4 = rotPt(2.1,  0.9);
          shelterBatch.addCylinder(p1[0], gy, p1[1], 0.08, 0.08, 2.7, 6, [0.85, 0.88, 0.92]);
          shelterBatch.addCylinder(p2[0], gy, p2[1], 0.08, 0.08, 2.7, 6, [0.85, 0.88, 0.92]);
          shelterBatch.addCylinder(p3[0], gy, p3[1], 0.08, 0.08, 2.7, 6, [0.85, 0.88, 0.92]);
          shelterBatch.addCylinder(p4[0], gy, p4[1], 0.08, 0.08, 2.7, 6, [0.85, 0.88, 0.92]);
          // Cantilever Teal Canopy
          shelterBatch.addRotatedQuad(bs.x, gy + 2.7, bs.z, 4.6, 2.2, angle, [0.08, 0.58, 0.62]);
          // Glass rear panel
          const bPanel = [p1, p2, [p2[0], p2[1]], [p1[0], p1[1]]];
          shelterBatch.extrudePolygon([p1, p2, rotPt(2.1, -0.85), rotPt(-2.1, -0.85)], gy, 2.5, [0.35, 0.55, 0.65], 1.0, true);
          // Wooden Passenger Bench
          const bBench = rotPt(0, -0.4);
          shelterBatch.addRotatedQuad(bBench[0], gy + 0.48, bBench[1], 3.2, 0.55, angle, [0.65, 0.42, 0.22]);
        });
        const shelterGeo = shelterBatch.toBufferGeometry();
        if (shelterGeo.attributes.position && shelterGeo.attributes.position.count > 0) {
          const shelterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
          const shelterMesh = new THREE.Mesh(shelterGeo, shelterMat);
          shelterMesh.castShadow = true;
          this.streetPropsGroup.add(shelterMesh);
        }
      }
    }

    // 7f. Lush Blooming Median Flowers & Shrubs (Boulevard central divider landscaping)
    if (props.median_flowers && props.median_flowers.length > 0) {
      const shrubGeo = new THREE.DodecahedronGeometry(0.48, 0);
      shrubGeo.scale(1.2, 0.75, 1.2);
      shrubGeo.translate(0, 0.3, 0);
      const shrubMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
      const instFlowers = new THREE.InstancedMesh(shrubGeo, shrubMat, props.median_flowers.length);
      const flowerColors = [
        new THREE.Color('#ec4899'), // vibrant magenta
        new THREE.Color('#f59e0b'), // warm marigold amber
        new THREE.Color('#a855f7'), // lavender purple
        new THREE.Color('#f43f5e'), // rose pink
        new THREE.Color('#22c55e')  // emerald shrub green
      ];
      const dummy = new THREE.Object3D();
      props.median_flowers.forEach((mf, i) => {
        const gy = this.sampleTerrainHeight(mf.x, mf.z) + 0.68;
        dummy.position.set(mf.x, gy, mf.z);
        dummy.rotation.y = (i * 1.37) % (Math.PI * 2);
        dummy.scale.setScalar(0.75 + (i % 5) * 0.12);
        dummy.updateMatrix();
        instFlowers.setMatrixAt(i, dummy.matrix);
        instFlowers.setColorAt(i, flowerColors[i % flowerColors.length]);
      });
      instFlowers.instanceMatrix.needsUpdate = true;
      if (instFlowers.instanceColor) instFlowers.instanceColor.needsUpdate = true;
      this.streetPropsGroup.add(instFlowers);
    }

    // 7g. Median Boulevard Trees
    if (props.median_trees && props.median_trees.length > 0) {
      buildTreeBucket(props.median_trees, this.streetPropsGroup);
    }

    // 7h. Lush Flowering Shrubs Across Parks & Streetscape
    if (props.shrubs && props.shrubs.length > 0) {
      const glbShrubGeo = getInstancedGeometry('shrub_ornamental', { neutralMaterials: ['Foliage'] });
      const shrubGeo = glbShrubGeo || (() => {
        const g = new THREE.DodecahedronGeometry(0.65, 1);
        g.scale(1.3, 0.8, 1.3);
        g.translate(0, 0.45, 0);
        return g;
      })();
      const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, vertexColors: glbShrubGeo != null });
      const instShrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, props.shrubs.length);
      const shrubColors = [
        new THREE.Color('#15803d'),
        new THREE.Color('#166534'),
        new THREE.Color('#4d7c0f'),
        new THREE.Color('#65a30d')
      ];
      const dummy = new THREE.Object3D();
      props.shrubs.forEach((sh, i) => {
        const sx = sh.x !== undefined ? sh.x : sh[0];
        const sz = sh.z !== undefined ? sh.z : sh[1];
        const gy = this.sampleTerrainHeight(sx, sz);
        dummy.position.set(sx, gy + 0.35, sz);
        dummy.rotation.y = (i * 1.618) % (Math.PI * 2);
        dummy.scale.setScalar(0.75 + (i % 6) * 0.1);
        dummy.updateMatrix();
        instShrubs.setMatrixAt(i, dummy.matrix);
        instShrubs.setColorAt(i, shrubColors[i % shrubColors.length]);
      });
      instShrubs.instanceMatrix.needsUpdate = true;
      if (instShrubs.instanceColor) instShrubs.instanceColor.needsUpdate = true;
      this.parkTreesGroup.add(instShrubs);
    }

    // 7i. Instanced Multi-Color Parked Cars in Parking Bays (Blender GLB 2.0 + procedural fallback)
    if (props.parked_cars && props.parked_cars.length > 0) {
      const glbCarGeo = getInstancedGeometry('car_sedan', { neutralMaterials: ['Body_Paint'] });
      const carGeo = glbCarGeo || (() => {
        const chassis = new THREE.BoxGeometry(1.82, 0.44, 4.2);
        chassis.translate(0, 0.38, 0);
        const cabin = new THREE.BoxGeometry(1.48, 0.48, 2.2);
        cabin.translate(0, 0.84, -0.2);
        const cW1 = new THREE.BoxGeometry(0.26, 0.42, 0.65); cW1.translate(-0.86, 0.22, 1.25);
        const cW2 = new THREE.BoxGeometry(0.26, 0.42, 0.65); cW2.translate( 0.86, 0.22, 1.25);
        const cW3 = new THREE.BoxGeometry(0.26, 0.42, 0.65); cW3.translate(-0.86, 0.22, -1.25);
        const cW4 = new THREE.BoxGeometry(0.26, 0.42, 0.65); cW4.translate( 0.86, 0.22, -1.25);
        const g = mergeBufferGeometries([chassis, cabin, cW1, cW2, cW3, cW4]);
        g.computeVertexNormals();
        return g;
      })();

      const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.45, vertexColors: glbCarGeo != null });
      const instCars = new THREE.InstancedMesh(carGeo, carMat, props.parked_cars.length);
      instCars.castShadow = true;

      const carColors = [
        new THREE.Color('#ffffff'), // Pure White
        new THREE.Color('#cbd5e1'), // Silver Metallic
        new THREE.Color('#334155'), // Dark Graphite
        new THREE.Color('#dc2626'), // Crimson Red
        new THREE.Color('#1d4ed8'), // Mediterranean Navy
        new THREE.Color('#0f766e'), // Deep Teal
        new THREE.Color('#facc15')  // Yellow
      ];
      const dummy = new THREE.Object3D();
      props.parked_cars.forEach((pc, i) => {
        const px = pc.x !== undefined ? pc.x : pc[0];
        const pz = pc.z !== undefined ? pc.z : pc[1];
        const rot = pc.angle_rad !== undefined ? -(pc.angle_rad) : (pc[2] !== undefined ? -pc[2] : 0);
        const gy = this.sampleTerrainHeight(px, pz);
        dummy.position.set(px, gy + 0.36, pz);
        dummy.rotation.y = rot;
        dummy.scale.setScalar(1.0);
        dummy.updateMatrix();
        instCars.setMatrixAt(i, dummy.matrix);
        const col = pc.color ? new THREE.Color(pc.color) : carColors[i % carColors.length];
        instCars.setColorAt(i, col);
      });
      instCars.instanceMatrix.needsUpdate = true;
      if (instCars.instanceColor) instCars.instanceColor.needsUpdate = true;
      this.parkTreesGroup.add(instCars);
    }
  }

  // --- 8. 3D WIND STREAMLINES & FLOWING CHEVRONS ---
  buildWindStreamlines(streamlineData, boundsLocal) {
    this.windStreamlines = [];
    this.windCurves = [];
    this.windParticles = null;
    this.windParticleState = [];
    if (!streamlineData || !streamlineData.length) {
      this.layers.windArrows.visible = false;
      return;
    }

    streamlineData.forEach(item => {
      const pts = Array.isArray(item) ? item : (item && Array.isArray(item.pts) ? item.pts : null);
      const speedFactor = (item && typeof item.speed_factor === 'number') ? item.speed_factor : 1.0;
      if (!pts || pts.length < 2) return;

      const v3Points = [];
      for (const p of pts) {
        if (!Array.isArray(p) || p.length < 2) continue;
        const px = Number(p[0]), pz = Number(p[1]);
        if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
        const gy = this.sampleTerrainHeight(px, pz);
        const v = new THREE.Vector3(px, gy + 20.0, pz);
        if (v3Points.length === 0 || v3Points[v3Points.length - 1].distanceTo(v) > 1.0) {
          v3Points.push(v);
        }
      }
      if (v3Points.length < 2) return;

      const curve = new THREE.CatmullRomCurve3(v3Points, false, 'catmullrom', 0.2);
      const curvePoints = curve.getPoints(Math.max(20, Math.min(60, v3Points.length * 3)));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curvePoints);

      const lineColor = speedFactor < 0.85 ? '#f59e0b' : '#00e5c8';
      const lineMat = new THREE.LineBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: 0.72
      });
      const line = new THREE.Line(lineGeo, lineMat);
      this.layers.windArrows.add(line);
      this.windStreamlines.push(line);
      this.windCurves.push({ curve, speedFactor });
    });

    // Instanced 3D directional wind cones gliding continuously along the real streamlines (1 draw call)
    if (this.windCurves.length > 0) {
      const perLine = 3;
      const total = this.windCurves.length * perLine;
      const coneGeo = new THREE.ConeGeometry(1.3, 4.4, 7);
      coneGeo.rotateX(Math.PI / 2); // Point along +Z for lookAt alignment
      const coneMat = new THREE.MeshStandardMaterial({
        color: '#00f5d4',
        emissive: '#0d9488',
        emissiveIntensity: 0.45,
        roughness: 0.35
      });
      const inst = new THREE.InstancedMesh(coneGeo, coneMat, total);
      const dummy = new THREE.Object3D();
      let idx = 0;
      for (let ci = 0; ci < this.windCurves.length; ci++) {
        const entry = this.windCurves[ci];
        for (let k = 0; k < perLine; k++) {
          const t0 = (k / perLine + (ci * 0.13) % 1) % 1;
          this.windParticleState.push({ curveIdx: ci, t: t0, speed: 0.14 * entry.speedFactor });
          const pos = entry.curve.getPointAt(t0);
          const tan = entry.curve.getTangentAt(t0);
          dummy.position.copy(pos);
          dummy.lookAt(pos.clone().add(tan));
          dummy.updateMatrix();
          inst.setMatrixAt(idx++, dummy.matrix);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      this.windParticles = inst;
      this.layers.windArrows.add(inst);
    }

    this.layers.windArrows.visible = (this.displayMode === 'wind');
  }

  updateWindAnimation(delta) {
    if (this.displayMode !== 'wind' || !this.windParticles || !this.windCurves.length) return;
    const dummy = this._windDummy || (this._windDummy = new THREE.Object3D());
    const lookTarget = this._windLook || (this._windLook = new THREE.Vector3());
    const dt = Math.min(delta, 0.05);

    for (let i = 0; i < this.windParticleState.length; i++) {
      const st = this.windParticleState[i];
      st.t = (st.t + st.speed * dt) % 1.0;
      const curve = this.windCurves[st.curveIdx].curve;
      const pos = curve.getPointAt(st.t);
      const tan = curve.getTangentAt(st.t);
      dummy.position.copy(pos);
      lookTarget.copy(pos).add(tan);
      dummy.lookAt(lookTarget);
      dummy.updateMatrix();
      this.windParticles.setMatrixAt(i, dummy.matrix);
    }
    this.windParticles.instanceMatrix.needsUpdate = true;
  }

  // --- 9. DRAPED REAL CLIMATE RASTER OVERLAY (ZERO SYNTHETIC NOISE) ---
  buildClimateOverlay(climateData, boundsLocal) {
    const rasters = climateData?.rasters || climateData?.overlays || [];
    if (!Array.isArray(rasters) || rasters.length === 0) {
      this.climateMesh = null;
      this.layers.climateOverlay.visible = false;
      return;
    }

    // Prefer LST raster if available, otherwise use the first supplied real climate raster
    const r = rasters.find(item => item && item.kind === 'lst' && Array.isArray(item.grid) && item.grid.length > 0)
      || rasters.find(item => item && Array.isArray(item.grid) && item.grid.length > 0);
    if (!r) return;

    const rows = r.rows || r.grid.length;
    const cols = r.cols || (r.grid[0] ? r.grid[0].length : 0);
    if (rows < 2 || cols < 2) return;

    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(cols, rows);

    const minV = Number.isFinite(r.min_val) ? r.min_val : 0.0;
    const maxV = Number.isFinite(r.max_val) && r.max_val > minV ? r.max_val : minV + 1.0;
    const spanV = maxV - minV;

    for (let py = 0; py < rows; py++) {
      const rowArr = r.grid[py] || [];
      for (let px = 0; px < cols; px++) {
        const raw = Number(rowArr[px] ?? minV);
        const norm = Math.max(0, Math.min(1, (raw - minV) / spanV));
        // For NDVI higher value = cooler green (invert thermal scale)
        const heatT = (r.kind === 'ndvi') ? (1.0 - norm) : norm;
        const [cr, cg, cb] = getUhiHeatmapColor(heatT);
        const idx = (py * cols + px) * 4;
        imgData.data[idx] = Math.round(cr * 255);
        imgData.data[idx + 1] = Math.round(cg * 255);
        imgData.data[idx + 2] = Math.round(cb * 255);
        imgData.data[idx + 3] = 195;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const rMinX = Number.isFinite(r.minX) ? r.minX : (this.terrainBounds?.minX ?? -200);
    const rMaxX = Number.isFinite(r.maxX) ? r.maxX : (this.terrainBounds?.maxX ?? 200);
    const rMinZ = Number.isFinite(r.minZ) ? r.minZ : (this.terrainBounds?.minZ ?? -200);
    const rMaxZ = Number.isFinite(r.maxZ) ? r.maxZ : (this.terrainBounds?.maxZ ?? 200);
    const rW = Math.max(10, rMaxX - rMinX);
    const rD = Math.max(10, rMaxZ - rMinZ);
    const rCX = (rMinX + rMaxX) * 0.5;
    const rCZ = (rMinZ + rMaxZ) * 0.5;

    const geo = new THREE.PlaneGeometry(rW, rD, 48, 48);
    geo.rotateX(-Math.PI / 2);
    geo.translate(rCX, 0, rCZ);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      pos.setY(i, this.sampleTerrainHeight(vx, vz) + 0.32);
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });

    this.climateMesh = new THREE.Mesh(geo, mat);
    this.layers.climateOverlay.add(this.climateMesh);
    this.layers.climateOverlay.visible = (this.displayMode === 'uhi');
  }

  // --- 10. INTERACTIVE 3D VIEWSHED SIGHTLINES ---
  showViewshedForBuilding(b) {
    this.clearViewshed();
    if (!b) return;

    let cx = 0, cz = 0;
    if (b.center) {
      cx = b.center[0];
      cz = b.center[1];
    } else if (b.footprint && b.footprint.length > 0) {
      b.footprint.forEach(p => { cx += p[0]; cz += p[1]; });
      cx /= b.footprint.length;
      cz /= b.footprint.length;
    }

    const groundY = this.sampleTerrainHeight(cx, cz);
    const eyeY = groundY + (b.height_m || 15.0) * 0.5;
    const rayOrigin = new THREE.Vector3(cx, eyeY, cz);
    const rayRange = 180.0;
    const numRays = 16;

    const buildings = this.sceneData?.buildings || [];
    const pointsUnob = [];
    const pointsBlock = [];

    for (let i = 0; i < numRays; i++) {
      const angle = (i / numRays) * Math.PI * 2;
      const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize();

      let minHitDist = rayRange;
      let blocked = false;

      buildings.forEach(otherB => {
        if (otherB === b) return;
        const ocx = otherB.center ? otherB.center[0] : (otherB.footprint ? otherB.footprint[0][0] : 0);
        const ocz = otherB.center ? otherB.center[1] : (otherB.footprint ? otherB.footprint[0][1] : 0);
        const toOther = new THREE.Vector3(ocx - cx, 0, ocz - cz);
        const projDist = toOther.dot(dir);

        if (projDist > 2.0 && projDist < minHitDist) {
          const perpDist = toOther.clone().addScaledVector(dir, -projDist).length();
          const halfW = Math.max(otherB.width_m || 12, otherB.depth_m || 12) * 0.5;
          if (perpDist <= halfW) {
            const otherTopY = this.sampleTerrainHeight(ocx, ocz) + (otherB.height_m || 15.0);
            if (otherTopY >= eyeY) {
              minHitDist = projDist;
              blocked = true;
            }
          }
        }
      });

      const endPt = rayOrigin.clone().addScaledVector(dir, minHitDist);
      if (blocked) {
        pointsBlock.push(rayOrigin.clone(), endPt);
      } else {
        pointsUnob.push(rayOrigin.clone(), endPt);
      }
    }

    if (pointsUnob.length > 0) {
      const geoUnob = new THREE.BufferGeometry().setFromPoints(pointsUnob);
      const matUnob = new THREE.LineBasicMaterial({ color: '#10b981', linewidth: 3 });
      this.layers.viewshedRays.add(new THREE.LineSegments(geoUnob, matUnob));
    }

    if (pointsBlock.length > 0) {
      const geoBlock = new THREE.BufferGeometry().setFromPoints(pointsBlock);
      const matBlock = new THREE.LineBasicMaterial({ color: '#ef4444', linewidth: 3 });
      this.layers.viewshedRays.add(new THREE.LineSegments(geoBlock, matBlock));
    }

    this.layers.viewshedRays.visible = true;
  }

  clearViewshed() {
    while (this.layers.viewshedRays.children.length > 0) {
      const child = this.layers.viewshedRays.children[0];
      this._disposeNode(child);
      this.layers.viewshedRays.remove(child);
    }
  }

  // --- INTERACTIVE FLOOD SCREENING PLANE (02Geo3D clean-room concept) ---
  _initFloodPlane() {
    if (this.floodMesh) {
      this._disposeNode(this.floodMesh);
      this.layers.floodPlane.remove(this.floodMesh);
      this.floodMesh = null;
    }
    const tb = this.terrainBounds || { width: 800, depth: 800, centerX: 0, centerZ: 0 };
    const w = Math.max(20, tb.width * 1.05);
    const d = Math.max(20, tb.depth * 1.05);
    const geo = new THREE.PlaneGeometry(w, d, 32, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      transparent: true,
      opacity: 0.58,
      roughness: 0.15,
      metalness: 0.35,
      depthWrite: false
    });
    this.floodMesh = new THREE.Mesh(geo, mat);
    this.floodMesh.position.set(tb.centerX, 0, tb.centerZ);
    this.floodMesh.visible = false;
    this.layers.floodPlane.add(this.floodMesh);
  }

  setFloodLevel(levelMeters) {
    const m = Number(levelMeters);
    if (!this.floodMesh) {
      this._initFloodPlane();
    }
    if (this.floodMesh) {
      if (Number.isFinite(m) && m > 0) {
        this.floodMesh.position.y = m;
        this.floodMesh.visible = true;
        this.layers.floodPlane.visible = true;
      } else {
        this.floodMesh.visible = false;
      }
    }
  }

  // --- INTERACTIVE 3D MEASUREMENT RULER OVERLAY (PlanX 3D City clean-room concept) ---
  _toVec3(p) {
    if (!p) return new THREE.Vector3();
    if (Array.isArray(p)) return new THREE.Vector3(p[0] || 0, p[1] || 0, p[2] || 0);
    return new THREE.Vector3(p.x || 0, p.y || 0, p.z || 0);
  }

  clearMeasure() {
    while (this.layers.measureTool.children.length > 0) {
      const child = this.layers.measureTool.children[0];
      this._disposeNode(child);
      this.layers.measureTool.remove(child);
    }
  }

  setMeasurePoints(p1, p2) {
    this.clearMeasure();
    if (!p1 || !p2) return null;

    const v1 = this._toVec3(p1);
    const v2 = this._toVec3(p2);

    const dx = v2.x - v1.x;
    const dy = v2.y - v1.y;
    const dz = v2.z - v1.z;

    const dist3d = v1.distanceTo(v2);
    const horizDist = Math.hypot(dx, dz);
    const deltaY = dy;
    const gradePct = horizDist > 1e-4 ? (deltaY / horizDist) * 100 : 0;

    // 1. Two crisp glowing cyan endpoint spheres (radius 0.8m)
    const sphereGeo = new THREE.SphereGeometry(0.8, 16, 16);
    const sphereMat = new THREE.MeshStandardMaterial({
      color: '#00f5d4',
      emissive: '#00f5d4',
      emissiveIntensity: 0.85,
      roughness: 0.2
    });
    const s1 = new THREE.Mesh(sphereGeo, sphereMat);
    s1.position.copy(v1);
    const s2 = new THREE.Mesh(sphereGeo, sphereMat);
    s2.position.copy(v2);
    this.layers.measureTool.add(s1);
    this.layers.measureTool.add(s2);

    // 2. Direct 3D line (#00f5d4)
    const directGeo = new THREE.BufferGeometry().setFromPoints([v1, v2]);
    const directMat = new THREE.LineBasicMaterial({
      color: '#00f5d4',
      linewidth: 3
    });
    this.layers.measureTool.add(new THREE.Line(directGeo, directMat));

    // 3. Horizontal run projection dashed line (#f59e0b) from v1 to (v2.x, v1.y, v2.z)
    const vMid = new THREE.Vector3(v2.x, v1.y, v2.z);
    const horizGeo = new THREE.BufferGeometry().setFromPoints([v1, vMid]);
    const horizMat = new THREE.LineDashedMaterial({
      color: '#f59e0b',
      dashSize: 1.5,
      gapSize: 0.8,
      linewidth: 2
    });
    const horizLine = new THREE.Line(horizGeo, horizMat);
    horizLine.computeLineDistances();
    this.layers.measureTool.add(horizLine);

    // 4. Vertical ΔH rise segment (#f43f5e) from vMid to v2
    const vertGeo = new THREE.BufferGeometry().setFromPoints([vMid, v2]);
    const vertMat = new THREE.LineBasicMaterial({
      color: '#f43f5e',
      linewidth: 2
    });
    this.layers.measureTool.add(new THREE.Line(vertGeo, vertMat));

    this.layers.measureTool.visible = true;

    return { dist3d, horizDist, deltaY, gradePct };
  }

  // --- LIVE BUILDING FLOOR WHAT-IF RESCALE PREVIEW (PlanX Urban Procedural clean-room concept) ---
  clearWhatIfPreview() {
    while (this.layers.whatIfPreview.children.length > 0) {
      const child = this.layers.whatIfPreview.children[0];
      this._disposeNode(child);
      this.layers.whatIfPreview.remove(child);
    }
  }

  previewBuildingFloors(bldg, newFloors) {
    this.clearWhatIfPreview();
    if (!bldg || !bldg.footprint) return null;

    const fp = ensureCCW(cleanRing(bldg.footprint));
    if (fp.length < 3) return null;

    const gH = bldg.ground_floor_h || 4.2;
    const uH = bldg.upper_floor_h || 3.0;
    const floors = Math.max(1, Math.round(newFloors));
    const newHeightM = gH + Math.max(0, floors - 1) * uH;

    // Footprint area & GFA computation
    const fpArea = Math.abs(signedAreaXZ(fp)) || (bldg.footprint_area_m2 || 100);
    const newGfaM2 = fpArea * floors;
    const origFloors = bldg.floors || Math.max(1, Math.round((bldg.height_m || 15) / 3.0));
    const origGfaM2 = bldg.gfa_m2 || (fpArea * origFloors);
    const deltaGfaM2 = newGfaM2 - origGfaM2;

    // Terrain sampling
    let minTerrainY = Infinity;
    let maxTerrainY = -Infinity;
    fp.forEach(pt => {
      const ty = this.sampleTerrainHeight(pt[0], pt[1]);
      if (ty < minTerrainY) minTerrainY = ty;
      if (ty > maxTerrainY) maxTerrainY = ty;
    });
    if (!Number.isFinite(minTerrainY)) {
      minTerrainY = maxTerrainY = bldg.base_y || 0.15;
    }

    const foundY = minTerrainY - 1.5;
    const topY = maxTerrainY + newHeightM;
    const totalH = topY - foundY;

    // Build extruded preview geometry
    const batch = new BatchedGeometryBuilder();
    const previewRGB = [0.05, 0.58, 0.53]; // #0d9488
    batch.extrudePolygon(fp, foundY, totalH, previewRGB, 1.0, true, null, null, 0, 0, null, null, null, null, bldg.holes);

    const geo = batch.toBufferGeometry();
    if (geo.attributes.position && geo.attributes.position.count > 0) {
      // Solid translucent preview mesh (#0d9488, opacity: 0.45)
      const solidMat = new THREE.MeshStandardMaterial({
        color: '#0d9488',
        transparent: true,
        opacity: 0.45,
        roughness: 0.3,
        metalness: 0.1,
        depthWrite: false
      });
      const solidMesh = new THREE.Mesh(geo, solidMat);
      solidMesh.renderOrder = 2;
      this.layers.whatIfPreview.add(solidMesh);

      // Architectural wireframe overlay
      const wireMat = new THREE.MeshBasicMaterial({
        color: '#2dd4bf',
        wireframe: true,
        transparent: true,
        opacity: 0.75
      });
      const wireMesh = new THREE.Mesh(geo.clone(), wireMat);
      wireMesh.renderOrder = 3;
      this.layers.whatIfPreview.add(wireMesh);
    }

    this.layers.whatIfPreview.visible = true;

    return { newHeightM, newGfaM2, deltaGfaM2 };
  }

  // --- DISPLAY MODE SWITCHER (8 Instant Modes + Solar) ---
  setDisplayMode(mode) {
    if (this.displayMode === mode) return;
    this.displayMode = mode;

    this.buildingMeshes.forEach(mesh => {
      const mat = mesh.material;
      if (!mat) return;

      const geo = mesh.geometry;
      const colorAttr = geo?.attributes?.color;

      if (mode === 'realistic') {
        if (colorAttr && geo.userData?.zoningColors) {
          colorAttr.array.set(geo.userData.zoningColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = mesh.userData.originalMap ?? null;
        mat.bumpMap = mesh.userData.originalBumpMap ?? null;
        mat.bumpScale = mesh.userData.originalBumpMap ? 0.35 : 0.0;
        mat.roughnessMap = mesh.userData.originalRoughnessMap ?? null;
        mat.vertexColors = Boolean(mesh.userData.originalVertexColors);
        mat.color.setHex(mesh.userData.originalColor ?? 0xffffff);
        mat.wireframe = false;
      } else if (mode === 'zoning') {
        if (colorAttr && geo.userData?.zoningColors) {
          colorAttr.array.set(geo.userData.zoningColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.bumpMap = null;
        mat.roughnessMap = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'height_heatmap') {
        if (colorAttr && geo.userData?.heightColors) {
          colorAttr.array.set(geo.userData.heightColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'monochrome') {
        mat.map = null;
        mat.vertexColors = false;
        mat.color.setHex(0xf1f3f5);
        mat.wireframe = false;
      } else if (mode === 'uhi') {
        if (colorAttr && geo.userData?.uhiColors) {
          colorAttr.array.set(geo.userData.uhiColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'wind') {
        if (colorAttr && geo.userData?.windColors) {
          colorAttr.array.set(geo.userData.windColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'viewshed') {
        if (colorAttr && geo.userData?.viewColors) {
          colorAttr.array.set(geo.userData.viewColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'height_gradient') {
        if (colorAttr && geo.userData?.heightGradColors) {
          colorAttr.array.set(geo.userData.heightGradColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      } else if (mode === 'solar') {
        if (colorAttr && geo.userData?.solarColors) {
          colorAttr.array.set(geo.userData.solarColors);
          colorAttr.needsUpdate = true;
        }
        mat.map = null;
        mat.vertexColors = true;
        mat.color.setHex(0xffffff);
        mat.wireframe = false;
      }
      mat.needsUpdate = true;
    });

    if (this.layers.windArrows) {
      this.layers.windArrows.visible = (mode === 'wind');
    }
    if (this.layers.climateOverlay) {
      this.layers.climateOverlay.visible = (mode === 'uhi');
    }
  }

  setEnvelopesVisible(visible) {
    if (this.envelopeMesh) {
      this.envelopeMesh.visible = visible;
    }
  }

  setLayerVisible(layerName, visible) {
    if (this.layers[layerName]) {
      this.layers[layerName].visible = visible;
    }
  }

  setCategoryVisible(groupKey, visible) {
    if (this.buildingGroups[groupKey]) {
      this.buildingGroups[groupKey].visible = visible;
    }
    if (this.parcelGroups[groupKey]) {
      this.parcelGroups[groupKey].visible = visible;
    }
    if (groupKey === 'green' && this.parkTreesGroup) {
      this.parkTreesGroup.visible = visible;
    }
    this.updateTerrainDrapeCanvas();
  }

  soloCategory(groupKey) {
    if (!groupKey) {
      this.layers.plinth.visible = true;
      this.layers.parcels.visible = true;
      this.layers.roads.visible = true;
      this.layers.buildings.visible = true;
      this.layers.props.visible = true;
      this.layers.traffic.visible = true;
      this.layers.boundaries.visible = true;
      Object.values(this.buildingGroups).forEach(g => { g.visible = true; });
      Object.values(this.parcelGroups).forEach(g => { g.visible = true; });
      if (this.parkTreesGroup) this.parkTreesGroup.visible = true;
      if (this.streetPropsGroup) this.streetPropsGroup.visible = true;
      this.updateTerrainDrapeCanvas();
      return;
    }

    if (groupKey === 'roads') {
      this.layers.plinth.visible = true;
      this.layers.roads.visible = true;
      this.layers.traffic.visible = true;
      this.layers.parcels.visible = false;
      this.layers.buildings.visible = false;
      this.layers.props.visible = true;
      if (this.parkTreesGroup) this.parkTreesGroup.visible = false;
      if (this.streetPropsGroup) this.streetPropsGroup.visible = true;
      this.updateTerrainDrapeCanvas(null, 'roads');
      return;
    }

    this.layers.plinth.visible = true;
    this.layers.parcels.visible = true;
    this.layers.buildings.visible = true;
    this.layers.props.visible = groupKey === 'green';
    this.layers.roads.visible = false;
    this.layers.traffic.visible = false;
    this.layers.boundaries.visible = true;

    Object.entries(this.buildingGroups).forEach(([k, g]) => {
      g.visible = (k === groupKey);
    });
    Object.entries(this.parcelGroups).forEach(([k, g]) => {
      g.visible = (k === groupKey);
    });
    if (this.parkTreesGroup) {
      this.parkTreesGroup.visible = (groupKey === 'green');
    }
    if (this.streetPropsGroup) {
      this.streetPropsGroup.visible = false;
    }
    this.updateTerrainDrapeCanvas(null, groupKey);
  }

  /**
   * 100% Impenetrable DEM Terrain Color Baking:
   * Offscreen 2048x2048 Canvas2D texture mapped 1:1 to this.terrainBounds.
   * Paints exact statutory MPYY parcel functions (interior holes via evenodd) and road carriageways/sidewalks
   * directly onto the DEM terrain mesh itself, permanently eliminating grey terrain poke-through!
   */
  updateTerrainDrapeCanvas(visibleGroups = null, soloGroup = null) {
    if (!this.terrainMesh || !this.terrainBounds) return;
    const { minX, maxX, minZ, maxZ } = this.terrainBounds;
    const w = maxX - minX;
    const d = maxZ - minZ;
    if (w <= 0 || d <= 0) return;

    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Base subtle natural terrain tone
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, size, size);

    // Subtle natural earth terrain stippling
    ctx.fillStyle = 'rgba(163, 180, 162, 0.35)';
    for (let i = 0; i < 400; i++) {
      const rx = (Math.sin(i * 12.9898) * 0.5 + 0.5) * size;
      const ry = (Math.cos(i * 78.233) * 0.5 + 0.5) * size;
      const rr = 8 + (i % 12);
      ctx.beginPath();
      ctx.arc(rx, ry, rr, 0, Math.PI * 2);
      ctx.fill();
    }

    const toPx = (x, z) => [
      ((x - minX) / w) * size,
      ((z - minZ) / d) * size
    ];

    // Paint visible parcels with exact MPYY statutory colors (interior holes with evenodd fill)
    if (this.parcels && this.parcels.length > 0) {
      this.parcels.forEach(p => {
        if (!p.rings || p.rings.length === 0) return;
        const cat = p.function || p.category || 'residential';
        if (soloGroup && cat !== soloGroup) return;
        if (visibleGroups && visibleGroups[cat] === false) return;

        const baseColor = p.color || MPYY_FUNCTION_COLORS[cat] || '#e2e8f0';
        ctx.fillStyle = baseColor;
        ctx.beginPath();

        p.rings.forEach(ring => {
          if (!ring || ring.length < 3) return;
          const [sx, sy] = toPx(ring[0][0], ring[0][1]);
          ctx.moveTo(sx, sy);
          for (let j = 1; j < ring.length; j++) {
            const [px, py] = toPx(ring[j][0], ring[j][1]);
            ctx.lineTo(px, py);
          }
          ctx.closePath();
        });

        ctx.fill('evenodd');

        // Organic grass / park / agri subtle stipple texture
        if (cat === 'park_green' || cat === 'green' || cat === 'agriculture' || cat === 'forest') {
          ctx.fillStyle = 'rgba(21, 128, 61, 0.18)';
          const extRing = p.rings[0];
          let cx = 0, cz = 0;
          extRing.forEach(pt => { cx += pt[0]; cz += pt[1]; });
          cx /= extRing.length; cz /= extRing.length;
          const [cpx, cpy] = toPx(cx, cz);
          ctx.beginPath();
          ctx.arc(cpx, cpy, Math.min(size * 0.04, 30), 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // Paint all visible road carriageways in dark asphalt (#22262c) and sidewalks in light stone (#cbd5e1)
    if (this.roads && this.roads.length > 0 && (!soloGroup || soloGroup === 'roads')) {
      this.roads.forEach(r => {
        const roadWidthM = r.width_m || 10;
        const linePx = (roadWidthM / w) * size;
        if (r.pts && r.pts.length >= 2) {
          // Sidewalk base / shoulder
          ctx.lineWidth = linePx + (size / w) * 3.0;
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          const [x0, z0] = toPx(r.pts[0][0], r.pts[0][1]);
          ctx.moveTo(x0, z0);
          for (let i = 1; i < r.pts.length; i++) {
            const [xi, zi] = toPx(r.pts[i][0], r.pts[i][1]);
            ctx.lineTo(xi, zi);
          }
          ctx.stroke();

          // Dark asphalt carriageway
          ctx.lineWidth = Math.max(2, linePx);
          ctx.strokeStyle = '#22262c';
          ctx.beginPath();
          ctx.moveTo(x0, z0);
          for (let i = 1; i < r.pts.length; i++) {
            const [xi, zi] = toPx(r.pts[i][0], r.pts[i][1]);
            ctx.lineTo(xi, zi);
          }
          ctx.stroke();
        }
      });
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.generateMipmaps = true;

    if (this.terrainDrapeTexture) {
      this.terrainDrapeTexture.dispose();
    }
    this.terrainDrapeTexture = tex;

    this.terrainMesh.material.map = tex;
    this.terrainMesh.material.color.setHex(0xffffff);
    this.terrainMesh.material.roughness = 0.90;
    this.terrainMesh.material.needsUpdate = true;
  }

  /**
   * 3-Tier Sky Dome, Sun Orb, Moon, Starfield & Drifting Procedural Clouds
   */
  initSkyAndAtmosphere(bounds) {
    if (this.skyDome) return;
    if (!this.atmosphereGroup) {
      this.atmosphereGroup = new THREE.Group();
      this.atmosphereGroup.name = 'AtmosphereGroup';
      this.scene.add(this.atmosphereGroup);
    }
    const b = bounds || this.terrainBounds || { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const radius = Math.max(1200, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) * 1.5);
    this.skyCenter = new THREE.Vector3(cx, 0, cz);
    this.skyRadius = radius;

    // 1. Smooth Atmospheric Sky Shader Dome with Soft Procedural Cotton-Candy Clouds
    const skyGeo = new THREE.SphereGeometry(radius, 32, 24);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color('#38bdf8') },    // day zenith azure
        horizonColor: { value: new THREE.Color('#e0f2fe') },// day horizon crisp cyan
        bottomColor: { value: new THREE.Color('#f8fafc') }, // ground haze
        sunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
        uTime: { value: 0.0 },
        uCloudDensity: { value: 0.55 },
        uCloudLightColor: { value: new THREE.Color('#ffffff') }, // bright fluffy tops lit by sun
        uCloudShadowColor: { value: new THREE.Color('#b0c4de') } // soft silver-blue undersides in Day
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform float uTime;
        uniform float uCloudDensity;
        uniform vec3 uCloudLightColor;
        uniform vec3 uCloudShadowColor;
        varying vec3 vWorldPosition;

        // 2D Hash & Value Noise for multi-octave FBM clouds
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
                     mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            v += a * vnoise(p);
            p = rot * p * 2.02 + vec2(0.35, 0.17);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 nPos = normalize(vWorldPosition);
          float h = clamp(nPos.y, 0.0, 1.0);
          vec3 sky = mix(horizonColor, topColor, pow(h, 0.65));
          if (nPos.y < 0.0) {
            sky = mix(horizonColor, bottomColor, clamp(-nPos.y * 3.0, 0.0, 1.0));
          }
          float sunGlow = max(0.0, dot(nPos, sunDir));
          sky += vec3(1.0, 0.9, 0.7) * pow(sunGlow, 32.0) * 0.45;

          // Cotton-Candy Cumulus Clouds projected on upper sphere (nPos.y > 0.04)
          if (nPos.y > 0.04 && uCloudDensity > 0.01) {
            vec2 cloudUV = (nPos.xz / max(nPos.y, 0.06)) * 0.35;
            vec2 windFlow = vec2(uTime * 0.007, uTime * 0.0035);
            float n1 = fbm(cloudUV + windFlow);
            float n2 = fbm(cloudUV * 2.1 - windFlow * 0.7);
            float cloudNoise = n1 * 0.7 + n2 * 0.3;

            // Soft wispy cotton-candy thresholding
            float baseThreshold = 1.0 - uCloudDensity * 0.75;
            float cloudAlpha = smoothstep(baseThreshold, baseThreshold + 0.28, cloudNoise);

            // Fluffy tops lit by sun vs silver-blue / warm shadow undersides
            float sunIllum = clamp(dot(nPos, sunDir) * 0.5 + 0.5, 0.0, 1.0);
            float topHighlight = smoothstep(baseThreshold + 0.1, baseThreshold + 0.35, cloudNoise);
            vec3 cloudCol = mix(uCloudShadowColor, uCloudLightColor, clamp(sunIllum * 0.5 + topHighlight * 0.6, 0.0, 1.0));

            // Blend gently with sky, fading gracefully near horizon
            float horizonFade = smoothstep(0.04, 0.22, nPos.y);
            sky = mix(sky, cloudCol, cloudAlpha * horizonFade * 0.92);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.position.set(cx, 0, cz);
    this.atmosphereGroup.add(this.skyDome);

    // 2. Glowing Sun Mesh with Corona Halo
    const sunGeo = new THREE.SphereGeometry(35, 16, 16);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.atmosphereGroup.add(this.sunMesh);

    // 3. Glowing Moon Mesh (Active in Night Mode)
    const moonGeo = new THREE.SphereGeometry(26, 16, 16);
    const moonMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.visible = false;
    this.atmosphereGroup.add(this.moonMesh);

    // 4. 2,500 Starfield Points (Twinkling in Night Mode)
    const starCount = 2500;
    const starGeo = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0) * 0.5;
      const r = radius * 0.95;
      starPositions[i * 3 + 0] = cx + r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 60;
      starPositions[i * 3 + 2] = cz + r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.4,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    this.starField = new THREE.Points(starGeo, starMat);
    this.atmosphereGroup.add(this.starField);

    this.setSunDirection(new THREE.Vector3(0.5, 0.75, 0.35).normalize());
  }

  updateAtmosphere(delta) {
    const dt = Math.min(delta, 0.1);
    if (this.skyDome?.material?.uniforms?.uTime) {
      this.skyDome.material.uniforms.uTime.value += dt;
    }
  }

  setSunDirection(dirVec) {
    if (!dirVec) return;
    const norm = dirVec.clone().normalize();
    if (this.skyDome?.material?.uniforms?.sunDir) {
      this.skyDome.material.uniforms.sunDir.value.copy(norm);
    }
    const dist = (this.skyRadius || 1200) * 0.85;
    if (this.sunMesh && this.skyCenter) {
      this.sunMesh.position.copy(this.skyCenter).addScaledVector(norm, dist);
    }
    if (this.moonMesh && this.skyCenter) {
      this.moonMesh.position.copy(this.skyCenter).addScaledVector(norm, -dist);
      this.moonMesh.position.y = Math.abs(this.moonMesh.position.y);
    }
  }

  setAtmosphereMode(mode, sunLight = null, ambientLight = null, scene = null) {
    this.atmosphereMode = mode;
    const isNight = (mode === 'night');
    const isGolden = (mode === 'golden');

    // 1. Sky Dome Shader Uniforms
    if (this.skyDome?.material?.uniforms) {
      const u = this.skyDome.material.uniforms;
      if (isNight) {
        u.topColor.value.set('#050a18');     // deep midnight navy
        u.horizonColor.value.set('#101b36'); // dark indigo horizon
        u.bottomColor.value.set('#030712');  // midnight ground
        if (u.uCloudDensity) u.uCloudDensity.value = 0.38;
        if (u.uCloudLightColor) u.uCloudLightColor.value.set('#1e293b'); // subtle dark-indigo wisps
        if (u.uCloudShadowColor) u.uCloudShadowColor.value.set('#0b132b');
      } else if (isGolden) {
        u.topColor.value.set('#3b82f6');     // warm late afternoon azure
        u.horizonColor.value.set('#fb923c'); // glowing amber/rose horizon
        u.bottomColor.value.set('#fed7aa');
        if (u.uCloudDensity) u.uCloudDensity.value = 0.62;
        if (u.uCloudLightColor) u.uCloudLightColor.value.set('#fed7aa'); // warm peach/rose sunlit clouds
        if (u.uCloudShadowColor) u.uCloudShadowColor.value.set('#c2410c'); // warm terracotta underside
      } else {
        u.topColor.value.set('#38bdf8');     // crisp Mediterranean azure
        u.horizonColor.value.set('#e0f2fe'); // crystal cyan horizon
        u.bottomColor.value.set('#f8fafc');
        if (u.uCloudDensity) u.uCloudDensity.value = 0.55;
        if (u.uCloudLightColor) u.uCloudLightColor.value.set('#ffffff'); // bright fluffy tops lit by sun
        if (u.uCloudShadowColor) u.uCloudShadowColor.value.set('#b0c4de'); // soft silver-blue undersides
      }
    }

    // 2. Sun / Moon / Starfield Visibility
    if (this.sunMesh) this.sunMesh.visible = !isNight;
    if (this.moonMesh) this.moonMesh.visible = isNight;
    if (this.starField?.material) {
      this.starField.material.opacity = isNight ? 0.95 : 0.0;
    }

    // 4. Lights Intensities & Colors + Fog Blend
    if (scene && scene.fog && scene.fog.color) {
      if (isNight) scene.fog.color.set('#0b132b');
      else if (isGolden) scene.fog.color.set('#fcd9b6');
      else scene.fog.color.set('#e0f2fe');
    }
    if (sunLight) {
      if (isNight) {
        sunLight.intensity = 0.18;
        sunLight.color.set('#818cf8'); // soft cool moonlight
      } else if (isGolden) {
        sunLight.intensity = 1.35;
        sunLight.color.set('#fdba74'); // warm golden sunset
      } else {
        sunLight.intensity = 1.65;
        sunLight.color.set('#fffbeb'); // pure natural sunlight
      }
    }
    if (ambientLight) {
      if (isNight) {
        ambientLight.intensity = 0.28;
        ambientLight.color.set('#1e1b4b');
      } else if (isGolden) {
        ambientLight.intensity = 0.75;
        ambientLight.color.set('#ffedd5');
      } else {
        ambientLight.intensity = 0.65;
        ambientLight.color.set('#f0f9ff');
      }
    }

    // 5. Glowing Windows on ALL Building Wall Materials
    this.buildingMeshes.forEach(mesh => {
      const mat = mesh.material;
      if (!mat || mesh.userData?.isRoof) return;
      if (isNight) {
        if (mesh.userData?.nightMap) {
          mat.emissiveMap = mesh.userData.nightMap;
        }
        mat.emissive.setHex(0xffd27d); // warm inviting window light
        mat.emissiveIntensity = 0.95;
      } else {
        mat.emissiveIntensity = 0.0;
      }
      mat.needsUpdate = true;
    });

    // 6. Glowing Amber Streetlamp Bulbs
    this.streetlampBulbMeshes.forEach(instBulbs => {
      if (instBulbs?.material) {
        instBulbs.material.emissiveIntensity = isNight ? 2.4 : 0.0;
        instBulbs.material.needsUpdate = true;
      }
    });

    // 7. Traffic Night Mode (Headlights & Taillights)
    if (this.trafficManager?.setNightMode) {
      this.trafficManager.setNightMode(isNight);
    }
  }

  setQualityPreset(preset, renderer = null, sunLight = null) {
    this.qualityPreset = preset || 'balanced';
    if (sunLight?.shadow?.mapSize) {
      if (preset === 'fast') {
        sunLight.shadow.mapSize.width = 1024;
        sunLight.shadow.mapSize.height = 1024;
        sunLight.shadow.bias = -0.0008;
      } else if (preset === 'ultra') {
        sunLight.shadow.mapSize.width = 4096;
        sunLight.shadow.mapSize.height = 4096;
        sunLight.shadow.bias = -0.0002;
      } else {
        sunLight.shadow.mapSize.width = 2048;
        sunLight.shadow.mapSize.height = 2048;
        sunLight.shadow.bias = -0.0004;
      }
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }

    if (renderer) {
      if (preset === 'fast') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
      } else if (preset === 'ultra') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
      } else {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      }
    }

    if (this.trafficManager) {
      const mult = (preset === 'fast') ? 1 : ((preset === 'ultra') ? 5 : 2);
      this.trafficManager.setTrafficMultiplier(mult);
    }
  }

  getRoadPaths() {
    return this.trafficManager?.paths || [];
  }
}

// --- LIVING CITY TRAFFIC SIMULATION (Multi-Type Road-Locked Instanced Vehicles) ---
export class TrafficManager {
  constructor(group, centerlines, getTerrainHeight = null) {
    this.group = group;
    this.centerlines = centerlines || [];
    this.maxCapacity = 1500;
    this.speedMultiplier = 1.0;
    this.trafficMultiplier = 1.0;
    this.speedFactor = 1.0;
    this.activeCount = 0;
    this.vehicles = [];
    this.isNight = false;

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

    this.initPaths();
    this.initInstancedVehicles();
    this.setTrafficMultiplier(1);
  }

  initPaths() {
    this.paths = [];
    (this.centerlines || []).forEach(cl => {
      if (!cl.pts || cl.pts.length < 2) return;
      const points = cl.pts.map(p => {
        const gy = this.getTerrainHeight(p[0], p[1]);
        return new THREE.Vector3(p[0], gy + 0.48, p[1]);
      });
      const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.1);
      this.paths.push({
        curve,
        length: curve.getLength(),
        lanesLeft: cl.lanes_left || 1,
        lanesRight: cl.lanes_right || 1,
        width: cl.width_m || 10
      });
    });

    // Gracefully synthesize local circulation paths if road_centerlines are short/few
    if (this.paths.length < 2) {
      const b = window.app?.builder?.terrainBounds || { minX: -220, maxX: 220, minZ: -220, maxZ: 220 };
      const pad = 35.0;
      const x0 = b.minX + pad, x1 = b.maxX - pad;
      const z0 = b.minZ + pad, z1 = b.maxZ - pad;
      const synthLoops = [
        [[x0, z0], [(x0 + x1) * 0.5, z0], [x1, z0], [x1, (z0 + z1) * 0.5], [x1, z1], [(x0 + x1) * 0.5, z1], [x0, z1], [x0, (z0 + z1) * 0.5], [x0, z0]],
        [[x0, (z0 + z1) * 0.5], [(x0 + x1) * 0.5, (z0 + z1) * 0.5], [x1, (z0 + z1) * 0.5]],
        [[(x0 + x1) * 0.5, z0], [(x0 + x1) * 0.5, (z0 + z1) * 0.5], [(x0 + x1) * 0.5, z1]]
      ];
      synthLoops.forEach(pts => {
        const points = pts.map(p => {
          const gy = this.getTerrainHeight(p[0], p[1]);
          return new THREE.Vector3(p[0], gy + 0.48, p[1]);
        });
        const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.1);
        this.paths.push({
          curve,
          length: curve.getLength(),
          lanesLeft: 1,
          lanesRight: 1,
          width: 8
        });
      });
    }
  }

  initInstancedVehicles() {
    if (this.paths.length === 0) return;

    // 1. Class A: Sedans & Turkish Taxis (75% of fleet) — Blender GLB 2.0 + procedural fallback
    const glbSedanGeo = getInstancedGeometry('car_sedan', { neutralMaterials: ['Body_Paint'] });
    const sedanGeo = glbSedanGeo || (() => {
      const sedanChassis = new THREE.BoxGeometry(1.82, 0.44, 4.2);
      sedanChassis.translate(0, 0.42, 0);
      const sedanCabin = new THREE.BoxGeometry(1.48, 0.48, 2.2);
      sedanCabin.translate(0, 0.88, -0.2);
      const sW1 = new THREE.BoxGeometry(0.26, 0.42, 0.65); sW1.translate(-0.86, 0.24, 1.25);
      const sW2 = new THREE.BoxGeometry(0.26, 0.42, 0.65); sW2.translate( 0.86, 0.24, 1.25);
      const sW3 = new THREE.BoxGeometry(0.26, 0.42, 0.65); sW3.translate(-0.86, 0.24, -1.25);
      const sW4 = new THREE.BoxGeometry(0.26, 0.42, 0.65); sW4.translate( 0.86, 0.24, -1.25);
      const g = mergeBufferGeometries([sedanChassis, sedanCabin, sW1, sW2, sW3, sW4]);
      g.computeVertexNormals();
      return g;
    })();

    this.sedanMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.48,
      vertexColors: glbSedanGeo != null
    });
    const sedanCapacity = Math.round(this.maxCapacity * 0.75);
    this.instSedans = new THREE.InstancedMesh(sedanGeo, this.sedanMat, sedanCapacity);
    this.instSedans.castShadow = true;
    this.group.add(this.instSedans);

    // 2. Class B: Municipal City Bus / Belediye Otobüsü (10% of fleet)
    const glbBusGeo = getInstancedGeometry('car_bus', { neutralMaterials: ['Body_Paint'] });
    const busGeo = glbBusGeo || (() => {
      const busBody = new THREE.BoxGeometry(2.5, 2.7, 10.5);
      busBody.translate(0, 1.65, 0);
      const bW1 = new THREE.BoxGeometry(0.32, 0.68, 0.95); bW1.translate(-1.18, 0.44, 3.4);
      const bW2 = new THREE.BoxGeometry(0.32, 0.68, 0.95); bW2.translate( 1.18, 0.44, 3.4);
      const bW3 = new THREE.BoxGeometry(0.32, 0.68, 0.95); bW3.translate(-1.18, 0.44, -3.4);
      const bW4 = new THREE.BoxGeometry(0.32, 0.68, 0.95); bW4.translate( 1.18, 0.44, -3.4);
      const g = mergeBufferGeometries([busBody, bW1, bW2, bW3, bW4]);
      g.computeVertexNormals();
      return g;
    })();

    this.busMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.25,
      vertexColors: glbBusGeo != null
    });
    const busCapacity = Math.round(this.maxCapacity * 0.10);
    this.instBuses = new THREE.InstancedMesh(busGeo, this.busMat, busCapacity);
    this.instBuses.castShadow = true;
    this.group.add(this.instBuses);

    // 3. Class C: Urban Delivery Vans & SUVs (15% of fleet)
    const glbVanGeo = getInstancedGeometry('car_van', { neutralMaterials: ['Body_Paint'] });
    const vanGeo = glbVanGeo || (() => {
      const vanChassis = new THREE.BoxGeometry(2.0, 0.52, 5.2);
      vanChassis.translate(0, 0.48, 0);
      const vanCabin = new THREE.BoxGeometry(1.88, 1.45, 3.8);
      vanCabin.translate(0, 1.45, -0.4);
      const vW1 = new THREE.BoxGeometry(0.28, 0.52, 0.75); vW1.translate(-0.95, 0.32, 1.6);
      const vW2 = new THREE.BoxGeometry(0.28, 0.52, 0.75); vW2.translate( 0.95, 0.32, 1.6);
      const vW3 = new THREE.BoxGeometry(0.28, 0.52, 0.75); vW3.translate(-0.95, 0.32, -1.6);
      const vW4 = new THREE.BoxGeometry(0.28, 0.52, 0.75); vW4.translate( 0.95, 0.32, -1.6);
      const g = mergeBufferGeometries([vanChassis, vanCabin, vW1, vW2, vW3, vW4]);
      g.computeVertexNormals();
      return g;
    })();

    this.vanMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.35,
      vertexColors: glbVanGeo != null
    });
    const vanCapacity = Math.round(this.maxCapacity * 0.15);
    this.instVans = new THREE.InstancedMesh(vanGeo, this.vanMat, vanCapacity);
    this.instVans.castShadow = true;
    this.group.add(this.instVans);

    // Palettes
    const sedanColors = [
      new THREE.Color('#facc15'), // Turkish Taxi Yellow
      new THREE.Color('#facc15'),
      new THREE.Color('#ffffff'), // Pure White
      new THREE.Color('#cbd5e1'), // Silver Metallic
      new THREE.Color('#334155'), // Dark Graphite
      new THREE.Color('#dc2626'), // Crimson Red
      new THREE.Color('#1d4ed8'), // Mediterranean Navy
      new THREE.Color('#0f766e')  // Deep Teal
    ];
    const busColors = [
      new THREE.Color('#0d9488'), // Belediye Teal Livery
      new THREE.Color('#0284c7'), // Aegean Municipal Blue
      new THREE.Color('#2563eb'), // Metropolitan Transit Blue
      new THREE.Color('#f8fafc')  // Clean White / Silver
    ];
    const vanColors = [
      new THREE.Color('#f8fafc'), // Commercial Delivery White
      new THREE.Color('#475569'), // Slate Grey Cargo
      new THREE.Color('#0284c7'), // Service Blue
      new THREE.Color('#d97706')  // Amber Courier
    ];

    // Build vehicles in a deterministic 20-vehicle recurring pattern (15 sedans, 2 buses, 3 vans)
    // so typeIdx for each type is tightly packed (0..sActive-1, 0..bActive-1, 0..vActive-1) at ANY activeCount!
    let sIdx = 0, bIdx = 0, vIdx = 0;
    const typeSequence = [
      'sedan', 'sedan', 'sedan', 'bus', 'sedan', 'van', 'sedan', 'sedan', 'sedan', 'van',
      'sedan', 'sedan', 'bus', 'sedan', 'sedan', 'van', 'sedan', 'sedan', 'sedan', 'sedan'
    ];

    for (let i = 0; i < this.maxCapacity; i++) {
      const pathIdx = i % this.paths.length;
      const path = this.paths[pathIdx];
      const progress = Math.random();
      const forward = (i % 2 === 0);
      const laneOffset = (path.width * 0.22) * (forward ? 1 : -1);

      let wantedType = typeSequence[i % typeSequence.length];
      if (wantedType === 'sedan' && sIdx >= sedanCapacity) wantedType = (bIdx < busCapacity ? 'bus' : 'van');
      if (wantedType === 'bus' && bIdx >= busCapacity) wantedType = (vIdx < vanCapacity ? 'van' : 'sedan');
      if (wantedType === 'van' && vIdx >= vanCapacity) wantedType = (sIdx < sedanCapacity ? 'sedan' : 'bus');

      let type = 'sedan';
      let typeIdx = 0;
      let baseSpd = (9 + Math.random() * 7) / (path.length || 100);

      if (wantedType === 'bus' && bIdx < busCapacity) {
        type = 'bus';
        typeIdx = bIdx++;
        baseSpd *= 0.72;
        this.instBuses.setColorAt(typeIdx, busColors[typeIdx % busColors.length]);
      } else if (wantedType === 'van' && vIdx < vanCapacity) {
        type = 'van';
        typeIdx = vIdx++;
        baseSpd *= 0.88;
        this.instVans.setColorAt(typeIdx, vanColors[typeIdx % vanColors.length]);
      } else {
        type = 'sedan';
        typeIdx = sIdx++;
        this.instSedans.setColorAt(typeIdx, sedanColors[typeIdx % sedanColors.length]);
      }

      this.vehicles.push({
        type,
        typeIdx,
        pathIdx,
        progress,
        baseSpeed: baseSpd,
        currentSpeed: baseSpd,
        forward,
        laneOffset,
        lastPos: new THREE.Vector3()
      });
    }

    if (this.instSedans.instanceColor) this.instSedans.instanceColor.needsUpdate = true;
    if (this.instBuses.instanceColor) this.instBuses.instanceColor.needsUpdate = true;
    if (this.instVans.instanceColor) this.instVans.instanceColor.needsUpdate = true;

    this.dummy = new THREE.Object3D();
  }

  setNightMode(isNight) {
    this.isNight = isNight;
    const eInt = isNight ? 0.35 : 0.0;
    if (this.sedanMat) {
      this.sedanMat.emissive.setHex(isNight ? 0xffea9f : 0x000000);
      this.sedanMat.emissiveIntensity = eInt;
    }
    if (this.busMat) {
      this.busMat.emissive.setHex(isNight ? 0xffea9f : 0x000000);
      this.busMat.emissiveIntensity = eInt;
    }
    if (this.vanMat) {
      this.vanMat.emissive.setHex(isNight ? 0xffea9f : 0x000000);
      this.vanMat.emissiveIntensity = eInt;
    }
  }

  setTrafficMultiplier(mult) {
    this.trafficMultiplier = mult;
    this.speedMultiplier = mult;

    if (mult <= 0 || this.paths.length === 0) {
      this.activeCount = 0;
      this.speedFactor = 0.0;
      if (this.instSedans) { this.instSedans.count = 0; this.instSedans.visible = false; }
      if (this.instBuses) { this.instBuses.count = 0; this.instBuses.visible = false; }
      if (this.instVans) { this.instVans.count = 0; this.instVans.visible = false; }
      return;
    }

    if (mult === 1) {
      this.activeCount = Math.min(this.maxCapacity, Math.max(220, this.paths.length * 12));
      this.speedFactor = 1.0;
    } else if (mult === 2) {
      this.activeCount = Math.min(this.maxCapacity, 480);
      this.speedFactor = 1.15;
    } else if (mult === 5) {
      this.activeCount = Math.min(this.maxCapacity, 950);
      this.speedFactor = 1.25;
    } else if (mult >= 10) {
      this.activeCount = Math.min(this.maxCapacity, 1500);
      this.speedFactor = 1.35;
    } else {
      this.activeCount = Math.min(this.maxCapacity, Math.round(220 * mult));
      this.speedFactor = 1.0 + mult * 0.035;
    }

    let sActive = 0, bActive = 0, vActive = 0;
    for (let i = 0; i < this.activeCount; i++) {
      const v = this.vehicles[i];
      if (v.type === 'sedan') sActive++;
      else if (v.type === 'bus') bActive++;
      else if (v.type === 'van') vActive++;
    }

    if (this.instSedans) {
      this.instSedans.count = sActive;
      this.instSedans.visible = (sActive > 0);
    }
    if (this.instBuses) {
      this.instBuses.count = bActive;
      this.instBuses.visible = (bActive > 0);
    }
    if (this.instVans) {
      this.instVans.count = vActive;
      this.instVans.visible = (vActive > 0);
    }
  }

  setSpeed(multiplier) {
    this.setTrafficMultiplier(multiplier);
  }

  update(delta, avatarPos = null, avatarActive = false) {
    if (this.activeCount <= 0 || this.vehicles.length === 0) return;

    const dt = Math.min(delta, 0.1);
    const nowSec = Date.now() * 0.001;

    let sUpdated = false, bUpdated = false, vUpdated = false;

    for (let i = 0; i < this.activeCount; i++) {
      const v = this.vehicles[i];
      const path = this.paths[v.pathIdx];
      if (!path) continue;

      let targetSpeed = v.baseSpeed * this.speedFactor;

      // 1. Intersection yield: cyclic stop/go near endpoints
      if (v.progress < 0.08 || v.progress > 0.92) {
        const cycle = (nowSec + v.pathIdx * 3.1) % 12.0;
        if (cycle < 4.5) {
          targetSpeed = 0.0;
        } else if (cycle < 6.0) {
          targetSpeed *= 0.25;
        }
      }

      // 2. Avatar proximity yield: smooth stop within 6m, slow down within 14m
      if (avatarActive && avatarPos && v.lastPos.x !== 0) {
        const distToAvatar = Math.hypot(v.lastPos.x - avatarPos.x, v.lastPos.z - avatarPos.z);
        if (distToAvatar < 6.0) {
          targetSpeed = 0.0;
        } else if (distToAvatar < 14.0) {
          const yieldFactor = Math.max(0, (distToAvatar - 6.0) / 8.0);
          targetSpeed = Math.min(targetSpeed, targetSpeed * yieldFactor);
        }
      }

      v.currentSpeed = THREE.MathUtils.lerp(v.currentSpeed, targetSpeed, Math.min(1.0, dt * 3.5));

      if (v.forward) {
        v.progress = (v.progress + v.currentSpeed * dt) % 1.0;
      } else {
        v.progress = (v.progress - v.currentSpeed * dt + 1.0) % 1.0;
      }

      const pt = path.curve.getPointAt(v.progress);
      const tangent = path.curve.getTangentAt(v.progress).normalize();

      if (!v.forward) {
        tangent.negate();
      }

      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
      const pos = pt.clone().addScaledVector(normal, v.laneOffset);

      const gy = this.getTerrainHeight(pos.x, pos.z);
      pos.y = gy + 0.48;

      v.lastPos.copy(pos);

      this.dummy.position.copy(pos);
      const lookTarget = pos.clone().add(tangent);
      this.dummy.lookAt(lookTarget);
      this.dummy.updateMatrix();

      if (v.type === 'sedan' && this.instSedans) {
        this.instSedans.setMatrixAt(v.typeIdx, this.dummy.matrix);
        sUpdated = true;
      } else if (v.type === 'bus' && this.instBuses) {
        this.instBuses.setMatrixAt(v.typeIdx, this.dummy.matrix);
        bUpdated = true;
      } else if (v.type === 'van' && this.instVans) {
        this.instVans.setMatrixAt(v.typeIdx, this.dummy.matrix);
        vUpdated = true;
      }
    }

    if (sUpdated && this.instSedans) this.instSedans.instanceMatrix.needsUpdate = true;
    if (bUpdated && this.instBuses) this.instBuses.instanceMatrix.needsUpdate = true;
    if (vUpdated && this.instVans) this.instVans.instanceMatrix.needsUpdate = true;
  }
}
