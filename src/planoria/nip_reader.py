# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: nip_reader.py

Resilient multi-schema parser for Turkish Master Development Plans (NİP - Nazım İmar Planı),
supporting consolidated pln3113_nip (mpyy_birlesik), standard MPYY 1.1.7 multi-layer datasets,
local planning layers (yerel_nip), and generic QGIS spatial layers.
Strictly transforms all inputs to EPSG:5253 (TUREF / TM30).
Clean-room implementation.
"""

import os
import re
import sqlite3
import math
from dataclasses import dataclass, field
from typing import Dict, Any, List, Optional, Tuple, Callable, Union

import shapely
from shapely.geometry import Polygon, MultiPolygon, LineString, MultiLineString, mapping, shape
from shapely.wkb import loads as wkb_loads

from qgis.core import (
    QgsVectorLayer,
    QgsRasterLayer,
    QgsCoordinateReferenceSystem,
    QgsCoordinateTransform,
    QgsProject,
    QgsFeature,
    QgsGeometry,
    QgsPointXY,
    QgsRectangle,
    QgsRasterBandStats,
)

from .turkish_zoning_rules import norm_tr, classify_feature, is_status_or_boundary


# =============================================================================
# 1. PLAN DATASET CONTAINER
# =============================================================================

@dataclass
class PlanDataset:
    schema_detected: str
    source_name: str
    crs_authid: str = "EPSG:5253"
    parcels: List[Dict[str, Any]] = field(default_factory=list)
    road_platforms: List[Dict[str, Any]] = field(default_factory=list)
    road_centerlines: List[Dict[str, Any]] = field(default_factory=list)
    boundaries: List[Dict[str, Any]] = field(default_factory=list)
    user_buildings: List[Dict[str, Any]] = field(default_factory=list)
    terrain_grid: Optional[Dict[str, Any]] = None
    dem_sampler: Optional[Callable[[float, float], float]] = None
    meta: Dict[str, Any] = field(default_factory=dict)
    bbox_epsg5253: Tuple[float, float, float, float] = (0.0, 0.0, 0.0, 0.0)

    @property
    def schema_kind(self) -> str:
        return self.schema_detected

    @property
    def name(self) -> str:
        return self.source_name

    def sample_elevation(self, easting: float, northing: float) -> float:
        """Sample elevation in meters at EPSG:5253 (E, N). Returns 0.0 if no DEM."""
        if self.dem_sampler is not None:
            try:
                val = self.dem_sampler(easting, northing)
                if val is not None and not math.isnan(val):
                    return round(float(val), 2)
            except Exception:
                pass
        return 0.0


# =============================================================================
# 2. SCHEMA AUTO-DETECTION
# =============================================================================

MPYY_117_CANONICAL_TABLES = {
    "mevcutkonut", "gelismekonut", "egitimtesisalani", "ibadetalani",
    "acikyesilalan", "kentselcalisma", "yolorta", "digeryolnesneleri",
    "plansiniri", "saglikalani", "sporalani", "ticaretalani",
    "resmikurum", "turizmalani", "sosyalkultureltesis",
}


def detect_gpkg_schema(gpkg_path: str) -> str:
    """
    Detect the zoning database schema of a GeoPackage:
      - 'mpyy_birlesik': consolidated pln3113_nip schema (nip_alan, nip_cizgi, pln3113_nip)
      - 'mpyy_117': standard multi-table Turkish MPYY 1.1.7 schema
      - 'yerel_nip': local municipal NIP schema (alanlar-5000, cizgiler_5000_v2, etc.)
      - 'generic': unclassified vector tables
    """
    if not os.path.exists(gpkg_path):
        return "generic"

    table_names = []
    try:
        conn = sqlite3.connect(gpkg_path)
        cursor = conn.cursor()
        # Query GeoPackage contents
        cursor.execute("SELECT table_name FROM gpkg_contents WHERE data_type IN ('features', '2d-features')")
        table_names = [row[0].lower() for row in cursor.fetchall()]
        
        # Check mpyy_metadata if present
        try:
            cursor.execute("SELECT kind FROM mpyy_metadata LIMIT 1")
            meta_row = cursor.fetchone()
            if meta_row:
                k = str(meta_row[0]).upper()
                if "BIRLESIK" in k:
                    conn.close()
                    return "mpyy_birlesik"
                elif "117" in k or "XSD" in k:
                    conn.close()
                    return "mpyy_117"
                elif "YEREL" in k:
                    conn.close()
                    return "yerel_nip"
        except Exception:
            pass
        conn.close()
    except Exception:
        pass

    # Check table names
    joined = " ".join(table_names)
    if "nip_alan" in joined or "pln3113_nip" in joined:
        return "mpyy_birlesik"

    # Count MPYY 1.1.7 table occurrences
    match_count = sum(1 for t in table_names if t in MPYY_117_CANONICAL_TABLES or any(c in t for c in MPYY_117_CANONICAL_TABLES))
    if match_count >= 2:
        return "mpyy_117"

    if any(k in joined for k in ("alanlar-5000", "alanlar_5000", "cizgiler_5000", "cizgiler_5000_v2")):
        return "yerel_nip"

    return "generic"


# =============================================================================
# 3. GEOMETRY UTILITIES & CRS REPROJECTION
# =============================================================================

def _to_shapely(qgs_geom: QgsGeometry) -> Optional[Any]:
    """Convert QgsGeometry to Shapely geometry using WKB."""
    if not qgs_geom or qgs_geom.isEmpty():
        return None
    try:
        wkb = bytes(qgs_geom.asWkb())
        sh_geom = wkb_loads(wkb)
        if not sh_geom.is_valid:
            sh_geom = sh_geom.buffer(0)
        return sh_geom
    except Exception:
        return None


def _extract_rings(sh_poly: Any) -> List[List[List[List[float]]]]:
    """
    Convert Shapely Polygon, MultiPolygon, or GeometryCollection to depth-4 rings:
    [ [ [ [x, y], ... ], [hole1...], [hole2...] ], ... ]
    Strictly preserves all interior polygon holes accurately, strips NaN/Inf, and never crashes on mixed types.
    """
    out_parts: List[List[List[List[float]]]] = []
    if sh_poly is None or getattr(sh_poly, "is_empty", True):
        return out_parts

    polys: List[Any] = []

    def _collect(g: Any) -> None:
        if g is None or getattr(g, "is_empty", True):
            return
        gt = getattr(g, "geom_type", "")
        if gt == "Polygon":
            polys.append(g)
        elif gt in ("MultiPolygon", "GeometryCollection"):
            for sub in getattr(g, "geoms", ()):
                _collect(sub)

    _collect(sh_poly)

    for p in polys:
        if p.is_empty or not hasattr(p, "exterior"):
            continue
        rings_for_p = []
        try:
            ext_coords = []
            for pt in p.exterior.coords:
                x, y = float(pt[0]), float(pt[1])
                if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                    ext_coords.append([round(x, 2), round(y, 2)])
        except Exception:
            continue
        # Clean consecutive duplicates
        cleaned_ext = []
        for pt in ext_coords:
            if not cleaned_ext or (pt[0] != cleaned_ext[-1][0] or pt[1] != cleaned_ext[-1][1]):
                cleaned_ext.append(pt)
        if len(cleaned_ext) >= 2 and cleaned_ext[0] == cleaned_ext[-1]:
            cleaned_ext.pop()
        if len(cleaned_ext) < 3:
            continue
        cleaned_ext.append(cleaned_ext[0])
        rings_for_p.append(cleaned_ext)

        for interior in getattr(p, "interiors", ()):
            try:
                hole_coords = []
                for pt in interior.coords:
                    x, y = float(pt[0]), float(pt[1])
                    if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                        hole_coords.append([round(x, 2), round(y, 2)])
                cleaned_h = []
                for pt in hole_coords:
                    if not cleaned_h or (pt[0] != cleaned_h[-1][0] or pt[1] != cleaned_h[-1][1]):
                        cleaned_h.append(pt)
                if len(cleaned_h) >= 2 and cleaned_h[0] == cleaned_h[-1]:
                    cleaned_h.pop()
                if len(cleaned_h) >= 3:
                    cleaned_h.append(cleaned_h[0])
                    rings_for_p.append(cleaned_h)
            except Exception:
                continue
        out_parts.append(rings_for_p)
    return out_parts


NON_ROAD_LINE_KEYWORDS = (
    "ADAKENARI", "ADA_KENARI", "ADA KENARI",
    "PLANSINIRI", "PLAN_SINIRI", "PLAN SINIRI",
    "ONAMA", "ONAMA_SINIRI", "ONAMA SINIRI",
    "KADEME", "DIRI_FAY", "DIRI FAY", "FAY",
    "DERE", "AKARSU", "NEHIR", "CAY",
    "HAT", "ENERJI_NAKIL", "ENERJI NAKIL", "ENERJINAKIL",
    "MULKIYET", "SINIR", "KORUMA", "KESIT", "ESYUKSELTI"
)


def _is_non_road_line(text: Any) -> bool:
    """Check if layer name or feature attributes indicate a non-road boundary line."""
    txt = norm_tr(text)
    if not txt:
        return False
    return any(kw in txt for kw in NON_ROAD_LINE_KEYWORDS)


def _extract_line_pts(sh_line: Any) -> List[List[List[float]]]:
    """Extract list of [ [x, y], ... ] point sequences from LineString, MultiLineString, or GeometryCollection, stripping NaN/Inf."""
    lines: List[List[List[float]]] = []
    if sh_line is None or getattr(sh_line, "is_empty", True):
        return lines
    gt = getattr(sh_line, "geom_type", "")
    if gt == "LineString":
        try:
            pts = []
            for pt in sh_line.coords:
                x, y = float(pt[0]), float(pt[1])
                if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                    pts.append([round(x, 2), round(y, 2)])
            cleaned: List[List[float]] = []
            for p in pts:
                if not cleaned or (p[0] != cleaned[-1][0] or p[1] != cleaned[-1][1]):
                    cleaned.append(p)
            if len(cleaned) >= 2:
                lines.append(cleaned)
        except Exception:
            pass
    elif gt in ("MultiLineString", "GeometryCollection"):
        for sub in getattr(sh_line, "geoms", ()):
            lines.extend(_extract_line_pts(sub))
    return lines


# =============================================================================
# 4. DEM TERRAIN SAMPLER
# =============================================================================

def _build_dem_sampler(
    dem_layer: Optional[QgsRasterLayer],
    target_crs: QgsCoordinateReferenceSystem,
    bounds: Optional[Tuple[float, float, float, float]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Callable[[float, float], float]]]:
    """
    Build a normalized elevation sampler and a 96x96 grid from a QgsRasterLayer.
    Returns (terrain_grid_dict, dem_sampler_callable).
    Normalizes elevations relative to local minimum (min_elev = 0.0) to prevent
    buildings and terrain from floating 200m in the sky above roads/avatar.
    """
    if dem_layer is None or not dem_layer.isValid():
        return None, None

    provider = dem_layer.dataProvider()
    if provider is None:
        return None, None

    # Check CRS transformation
    layer_crs = dem_layer.crs()
    xform = None
    if layer_crs.isValid() and target_crs.isValid() and layer_crs != target_crs:
        xform = QgsCoordinateTransform(target_crs, layer_crs, QgsProject.instance())

    def _raw_sample(e: float, n: float) -> Optional[float]:
        pt = QgsPointXY(e, n)
        if xform is not None:
            try:
                pt = xform.transform(pt)
            except Exception:
                pass
        val, res = provider.sample(pt, 1)
        if res and val is not None and not math.isnan(val):
            return float(val)
        return None

    min_elev_abs = 0.0
    terrain_grid = None

    if bounds:
        min_e, min_n, max_e, max_n = bounds
        cols = 96
        rows = 96
        step_x = (max_e - min_e) / max(1, cols - 1)
        step_y = (max_n - min_n) / max(1, rows - 1)

        raw_grid: List[List[Optional[float]]] = []
        valid_elevations: List[float] = []

        # Fast single block read: ~100x faster than 9,216 individual point sample calls
        block_succeeded = False
        try:
            rect_target = QgsRectangle(min_e, min_n, max_e, max_n)
            rect_raster = xform.transformBoundingBox(rect_target) if xform is not None else rect_target
            block = provider.block(1, rect_raster, cols, rows)
            if block is not None and block.isValid():
                for r in range(rows):
                    row_vals: List[Optional[float]] = []
                    for c in range(cols):
                        if not block.isNoData(r, c):
                            v = block.value(r, c)
                            if v is not None and not math.isnan(v):
                                v_f = float(v)
                                row_vals.append(v_f)
                                valid_elevations.append(v_f)
                            else:
                                row_vals.append(None)
                        else:
                            row_vals.append(None)
                    raw_grid.append(row_vals)
                if len(valid_elevations) > 0:
                    block_succeeded = True
        except Exception:
            block_succeeded = False

        # Fallback to provider.sample() point-by-point only if block reading failed
        if not block_succeeded:
            raw_grid = []
            valid_elevations = []
            for r in range(rows):
                cur_n = max_n - r * step_y
                row_vals = []
                for c in range(cols):
                    cur_e = min_e + c * step_x
                    val = _raw_sample(cur_e, cur_n)
                    row_vals.append(val)
                    if val is not None:
                        valid_elevations.append(val)
                raw_grid.append(row_vals)

        if valid_elevations:
            min_elev_abs = float(min(valid_elevations))
            max_elev_abs = float(max(valid_elevations))
        else:
            min_elev_abs = 0.0
            max_elev_abs = 0.0

        grid2d: List[List[float]] = []
        for r in range(rows):
            row_h: List[float] = []
            for c in range(cols):
                val = raw_grid[r][c]
                norm_h = max(0.0, val - min_elev_abs) if val is not None else 0.0
                row_h.append(norm_h)
            grid2d.append(row_h)

        # Two light 3x3 Gaussian passes remove coarse raster pixel staircases (e.g. 12.5m/30m DEMs)
        # while preserving real slope gradients and elevation relief cleanly.
        for _ in range(2):
            smoothed: List[List[float]] = [[0.0] * cols for _ in range(rows)]
            for r in range(rows):
                r0 = max(0, r - 1)
                r1 = min(rows - 1, r + 1)
                for c in range(cols):
                    c0 = max(0, c - 1)
                    c1 = min(cols - 1, c + 1)
                    s_val = (
                        grid2d[r0][c0] + 2.0 * grid2d[r0][c] + grid2d[r0][c1]
                        + 2.0 * grid2d[r][c0] + 4.0 * grid2d[r][c] + 2.0 * grid2d[r][c1]
                        + grid2d[r1][c0] + 2.0 * grid2d[r1][c] + grid2d[r1][c1]
                    ) / 16.0
                    smoothed[r][c] = s_val
            grid2d = smoothed

        sm_min = min(min(row) for row in grid2d) if grid2d else 0.0
        sm_max = max(max(row) for row in grid2d) if grid2d else 0.0
        heights: List[float] = [
            round(max(0.0, grid2d[r][c] - sm_min), 2)
            for r in range(rows)
            for c in range(cols)
        ]

        norm_max = max(0.0, sm_max - sm_min)

        terrain_grid = {
            "cols": cols,
            "rows": rows,
            "min_easting": min_e,
            "max_easting": max_e,
            "min_northing": min_n,
            "max_northing": max_n,
            "min_elev": 0.0,
            "max_elev": round(norm_max, 2),
            "min_elev_abs": round(min_elev_abs, 2),
            "heights": heights,
        }

    def sampler(e: float, n: float) -> float:
        val = _raw_sample(e, n)
        if val is not None:
            return max(0.0, val - min_elev_abs)
        return 0.0

    return terrain_grid, sampler


def _parse_floor_value(val: Any) -> Optional[int]:
    """
    Parse floor counts from various formats:
      - Integers / floats (e.g. 4, 4.0, "4.0" -> 4)
      - Strings with units / words (e.g. "5 Kat" -> 5, "3K" -> 3, "4 katlı" -> 4)
      - Turkish building notation:
          "Z+3" -> 4 (Zemin + 3 upper = 4)
          "B+Z+4" -> 5 (Zemin + 4 upper = 5)
          "2B+Z+5" -> 6 (Zemin + 5 upper = 6)
          "Z" -> 1
    Returns a positive integer if successfully parsed, or None.
    """
    if val is None or val == "":
        return None

    if isinstance(val, int) and not isinstance(val, bool):
        return val if val > 0 else None

    if isinstance(val, float):
        if math.isnan(val) or math.isinf(val):
            return None
        i_val = int(round(val))
        return i_val if i_val > 0 else None

    s = norm_tr(val).strip()
    if not s:
        return None

    # 1. Turkish building notation: (nB+)?Z+n or Z or similar
    # e.g. "2B+Z+5", "B+Z+4", "Z+3", "Z+1", "ZEMIN+4"
    m_not = re.search(r'(?:(\d*)\s*B\s*\+\s*)?Z(?:EMIN)?\s*\+\s*(\d+)', s)
    if m_not:
        upper = int(m_not.group(2))
        return 1 + upper

    if s in ("Z", "ZEMIN", "ZEMINKAT", "ZEMIN KAT"):
        return 1

    m_inv = re.search(r'(\d+)\s*\+\s*Z(?:EMIN)?', s)
    if m_inv:
        upper = int(m_inv.group(1))
        return 1 + upper

    # 2. Simple numeric float / int string: e.g. "4.0", "5", "12"
    try:
        f_val = float(s.replace(",", "."))
        if not (math.isnan(f_val) or math.isinf(f_val)):
            i_val = int(round(f_val))
            if i_val > 0:
                return i_val
    except (ValueError, TypeError):
        pass

    # 3. Numeric prefix / suffix with words: e.g. "5 Kat", "3K", "4 katli", "Kat: 5"
    m_prefix = re.search(r'(\d+)\s*(?:KAT|K|LEVEL|LEVELS|FLOOR|FLOORS)?', s)
    if m_prefix:
        digits = m_prefix.group(1)
        try:
            i_val = int(digits)
            if i_val > 0:
                return i_val
        except (ValueError, TypeError):
            pass

    return None


def _parse_building_layer(
    building_layer: Optional[QgsVectorLayer],
    target_crs: QgsCoordinateReferenceSystem,
    project: Optional[QgsProject] = None,
    floor_field: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Parse a user building polygon layer into standardized user_buildings records.
    Transforms every feature to EPSG:5253, converts via _to_shapely, and extracts
    height/floor attributes (KatAdedi, KAT, floors, building:levels, YapiYuksekligi, height, HMAKS).
    """
    if building_layer is None or not building_layer.isValid():
        return []

    proj = project or QgsProject.instance()
    src_crs = building_layer.crs()
    xform = None
    if src_crs.isValid() and target_crs.isValid() and src_crs != target_crs:
        xform = QgsCoordinateTransform(src_crs, target_crs, proj)

    results: List[Dict[str, Any]] = []

    candidate_floor_keys = (
        "zemin_ustu_kat_sayisi", "zemin ustu kat sayisi", "zeminustu_kat_sayisi",
        "zemin_ustu_kat", "zem_ust_kat", "zemin ustu",
        "kat_sayisi", "kat sayisi", "katsayisi",
        "kat_adedi", "katadedi", "kat_adeti",
        "bina_kat", "mevcut_kat", "kat",
        "floors", "levels", "building:levels",
    )
    height_keys = ("height", "yapiyuksekligi", "yapi_yuksekligi", "hmaks", "h_maks", "bina_yuksekligi", "bldg_height")

    for feat in building_layer.getFeatures():
        geom = feat.geometry()
        if not geom or geom.isEmpty():
            continue

        if xform is not None:
            geom = QgsGeometry(geom)
            try:
                geom.transform(xform)
            except Exception:
                pass

        sh_poly = _to_shapely(geom)
        if sh_poly is None or sh_poly.is_empty:
            continue

        attrs = {f.name(): feat.attribute(f.name()) for f in building_layer.fields()}

        opt_int: Optional[int] = None
        # 1. Explicit user-selected floor field
        if floor_field and floor_field in attrs and attrs[floor_field] is not None:
            opt_int = _parse_floor_value(attrs[floor_field])

        # 2. Candidate floor keys equality match
        if opt_int is None:
            for fk in candidate_floor_keys:
                fk_norm = norm_tr(fk)
                for k, val in attrs.items():
                    if val is not None and norm_tr(k) == fk_norm:
                        parsed = _parse_floor_value(val)
                        if parsed is not None:
                            opt_int = parsed
                            break
                if opt_int is not None:
                    break

        # 3. Candidate substring patterns: "ZEMIN"+"KAT", "KAT"+"SAYI", "KAT"+"ADET"
        if opt_int is None:
            for k, val in attrs.items():
                if val is None:
                    continue
                k_norm = norm_tr(k)
                if (
                    ("ZEMIN" in k_norm and "KAT" in k_norm)
                    or ("KAT" in k_norm and "SAYI" in k_norm)
                    or ("KAT" in k_norm and "ADET" in k_norm)
                ):
                    parsed = _parse_floor_value(val)
                    if parsed is not None:
                        opt_int = parsed
                        break

        opt_float: Optional[float] = None
        for hk in height_keys:
            hk_norm = norm_tr(hk)
            for k, val in attrs.items():
                if norm_tr(k) == hk_norm and val is not None:
                    try:
                        v_str = str(val).strip().replace(",", ".")
                        parsed_f = float(v_str)
                        if parsed_f > 0.0:
                            opt_float = round(parsed_f, 2)
                            break
                    except Exception:
                        pass
            if opt_float is not None:
                break

        results.append({
            "polygon": sh_poly,
            "floors": opt_int,
            "height_m": opt_float,
            "floors_explicit": opt_int is not None,
            "height_explicit": opt_float is not None,
            "source": "user",
            "raw_attrs": attrs,
        })

    return results


# =============================================================================
# 5. GEOPACKAGE READER (All Schemas)
# =============================================================================

def read_plan_from_gpkg(
    gpkg_path: str,
    dem_layer: Optional[QgsRasterLayer] = None,
    rules_override: Optional[Dict[str, Any]] = None,
    building_layer: Optional[QgsVectorLayer] = None,
    progress_callback: Optional[Callable[[int, str], None]] = None,
    floor_field: Optional[str] = None,
) -> PlanDataset:
    """
    Read and parse an entire master development plan from a GeoPackage file.
    Automatically handles schema detection, EPSG:5253 reprojection, road platform
    routing, block line skipping, and statutory attribute classification.
    """
    def _report(pct: int, msg: str) -> None:
        if progress_callback is not None:
            try:
                progress_callback(pct, msg)
            except Exception:
                pass

    _report(5, "Scanning GeoPackage schema & discovering tables...")
    if not os.path.exists(gpkg_path):
        raise FileNotFoundError(f"GeoPackage not found: {gpkg_path}")

    schema = detect_gpkg_schema(gpkg_path)
    base_name = os.path.splitext(os.path.basename(gpkg_path))[0]
    target_crs = QgsCoordinateReferenceSystem("EPSG:5253")

    # Discover tables
    raw_table_names = []
    try:
        conn = sqlite3.connect(gpkg_path)
        cursor = conn.cursor()
        cursor.execute("SELECT table_name FROM gpkg_contents WHERE data_type IN ('features', '2d-features')")
        raw_table_names = [row[0] for row in cursor.fetchall()]
        conn.close()
    except Exception:
        pass

    canonical_birlesik = {"nip_alan", "nip_cizgi", "pln3113_nip"}
    if schema == "mpyy_birlesik" and any(tbl.lower() in canonical_birlesik for tbl in raw_table_names):
        candidate_tables = [tbl for tbl in raw_table_names if tbl.lower() in canonical_birlesik]
    else:
        aux_exclude = (
            "KIRILGANLIK", "NAZIK", "FAY", "DIRI_FAY", "JEOLOJI", "EGIM",
            "TEHLIKE", "RISK", "BUFFER", "KESIT", "HALIHAZIR", "LAYER_STYLES",
            "QGIS_LAYER_TREE", "METADATA"
        )
        candidate_tables = [
            tbl for tbl in raw_table_names
            if not any(kw in norm_tr(tbl) for kw in aux_exclude)
        ]

    # Pre-scan candidate tables to determine geometry type
    poly_tables: List[str] = []
    line_tables: List[str] = []

    for tbl in candidate_tables:
        uri = f"{gpkg_path}|layername={tbl}"
        vlayer = QgsVectorLayer(uri, tbl, "ogr")
        if not vlayer.isValid():
            continue
        gtype = vlayer.geometryType()
        if gtype == 2:  # Polygon
            poly_tables.append(tbl)
        elif gtype == 1:  # Line
            line_tables.append(tbl)

    # If any remaining polygon table starts with revizyon_, exclude legacy duplicate tables starting with meri_
    if any(tbl.lower().startswith("revizyon_") for tbl in poly_tables):
        poly_tables = [tbl for tbl in poly_tables if not tbl.lower().startswith("meri_")]

    # For LineString tables: exclude non-road and auxiliary line layers
    line_skip_kw = (
        "ADAKENARI", "ADA_KENARI", "YOLLAR_VE_ADALAR_ICIN_CIZGILER",
        "YOLGENISLIKSEMBOL", "FAY", "DIRI_FAY", "AKARSU", "DERE", "NEHIR",
        "CAY", "ESYUKSELTI", "KONTO", "SINIR", "ONAMA", "KORUMA", "ENERJI",
        "HAT", "BORU", "KESIT", "BUFFER", "KIRILGANLIK", "NAZIK", "DEMIRYOLU",
        "PLANSINIRI", "PLAN_SINIRI", "KADEME", "MULKIYET"
    )
    valid_line_tables = [
        tbl for tbl in line_tables
        if not any(sk in norm_tr(tbl) for sk in line_skip_kw)
    ]

    road_kw = ("YOL", "CADDE", "SOKAK", "BULVAR", "NIP_CIZGI", "CIZGILER_5000", "ULASIM", "TRAFIK", "ROAD", "STREET")
    road_matched_lines = [
        tbl for tbl in valid_line_tables
        if any(rkw in norm_tr(tbl) for rkw in road_kw)
    ]
    if road_matched_lines:
        valid_line_tables = road_matched_lines

    tables_to_process = [(tbl, 2) for tbl in poly_tables] + [(tbl, 1) for tbl in valid_line_tables]
    _report(20, f"Discovered {len(tables_to_process)} planning layers. Reading features...")

    parcels: List[Dict[str, Any]] = []
    road_platforms: List[Dict[str, Any]] = []
    road_centerlines: List[Dict[str, Any]] = []
    boundaries: List[Dict[str, Any]] = []

    all_xs: List[float] = []
    all_ys: List[float] = []
    parcel_xs: List[float] = []
    parcel_ys: List[float] = []

    total_tbl = max(1, len(tables_to_process))
    # Map tables according to detected schema
    for t_idx, (tbl, geom_type) in enumerate(tables_to_process):
        tbl_lower = tbl.lower()
        pct = 20 + int(45 * (t_idx / total_tbl))
        _report(pct, f"Processing layer {tbl} ({t_idx+1}/{total_tbl})...")
        uri = f"{gpkg_path}|layername={tbl}"
        vlayer = QgsVectorLayer(uri, tbl, "ogr")
        if not vlayer.isValid():
            continue

        src_crs = vlayer.crs()
        xform = None
        if src_crs.isValid() and target_crs.isValid() and src_crs != target_crs:
            xform = QgsCoordinateTransform(src_crs, target_crs, QgsProject.instance())

        # -------------------------------------------------------------
        # A. LINE LAYERS (Centerlines vs Block Borders)
        # -------------------------------------------------------------
        if geom_type == 1:  # Line geometry
            # CRITICAL RULE: SKIP AdaKenari (block borders) so they never become 10m roads!
            if any(skip_kw in tbl_lower for skip_kw in ("adakenari", "ada_kenari", "yollar_ve_adalar_icin_cizgiler", "yolgenisliksembol")):
                continue

            for feat in vlayer.getFeatures():
                geom = feat.geometry()
                if not geom or geom.isEmpty():
                    continue

                attrs = {f.name(): feat.attribute(f.name()) for f in vlayer.fields()}
                feat_attrs_txt = " ".join(str(val) for key, val in attrs.items() if val is not None)
                if _is_non_road_line(feat_attrs_txt):
                    continue

                if xform is not None:
                    geom = QgsGeometry(geom)
                    try:
                        geom.transform(xform)
                    except Exception:
                        pass

                sh_line = _to_shapely(geom)
                if sh_line is None:
                    continue

                line_pts_list = _extract_line_pts(sh_line)
                if not line_pts_list:
                    continue

                # Parse width and lanes
                def _get_val(k_list: List[str], default: float) -> float:
                    for k in k_list:
                        v = attrs.get(k)
                        if v is not None and str(v).strip() != "":
                            try:
                                return float(str(v).replace(",", "."))
                            except Exception:
                                pass
                    return default

                w_val = _get_val(["YolGenisligi", "YOL_GENISLIGI", "yolGenislik", "WIDTH", "GENISLIK"], 10.0)
                lanes_l = int(_get_val(["SolSeritSayisi", "SOL_SERIT", "LANES_L"], 1))
                lanes_r = int(_get_val(["SagSeritSayisi", "SAG_SERIT", "LANES_R"], 1))
                r_class = str(attrs.get("YolTip") or attrs.get("YOL_TIPI") or "local")

                for pts in line_pts_list:
                    for p in pts:
                        all_xs.append(p[0])
                        all_ys.append(p[1])
                    road_centerlines.append({
                        "id": f"road_{len(road_centerlines)+1}",
                        "width_m": w_val,
                        "road_class": r_class,
                        "lanes_left": lanes_l,
                        "lanes_right": lanes_r,
                        "pts": pts,
                        "base_y": 0.0,
                        "raw_attrs": attrs,
                    })

        # -------------------------------------------------------------
        # B. POLYGON LAYERS (Parcels, Road Platforms, Boundaries)
        # -------------------------------------------------------------
        elif geom_type == 2:  # Polygon geometry
            for feat in vlayer.getFeatures():
                geom = feat.geometry()
                if not geom or geom.isEmpty():
                    continue

                attrs = {f.name(): feat.attribute(f.name()) for f in vlayer.fields()}
                attrs["_layer_name"] = tbl

                if xform is not None:
                    geom = QgsGeometry(geom)
                    try:
                        geom.transform(xform)
                    except Exception:
                        pass

                sh_poly = _to_shapely(geom)
                if sh_poly is None or sh_poly.is_empty:
                    continue

                rings_depth4 = _extract_rings(sh_poly)
                if not rings_depth4:
                    continue

                for part in rings_depth4:
                    for ring in part:
                        for pt in ring:
                            all_xs.append(pt[0])
                            all_ys.append(pt[1])

                area_m2 = round(float(sh_poly.area), 2)
                cls_info = classify_feature(attrs, rules_override=rules_override)

                status_k = cls_info.get("status_kind")
                cat = cls_info.get("category")

                # Disambiguate routing
                if status_k == "road_platform" or cat == "road_platform":
                    road_platforms.append({
                        "id": f"platform_{len(road_platforms)+1}",
                        "label": cls_info.get("label", "Road Platform"),
                        "mpyy_type": cls_info.get("mpyy_type", "DigerYolNesneleri"),
                        "area_m2": area_m2,
                        "polygon": sh_poly,
                        "rings": rings_depth4,
                        "base_y": 0.0,
                        "raw_attrs": attrs,
                    })
                elif status_k == "boundary" or cat == "boundary":
                    boundaries.append({
                        "id": f"bound_{len(boundaries)+1}",
                        "label": cls_info.get("label", "Boundary"),
                        "color": cls_info.get("color", "#D63031"),
                        "rings": rings_depth4,
                        "polygon": sh_poly,
                        "raw_attrs": attrs,
                    })
                else:
                    # Valid parcel
                    for part in rings_depth4:
                        for ring in part:
                            for pt in ring:
                                parcel_xs.append(pt[0])
                                parcel_ys.append(pt[1])

                    raw_label = str(
                        attrs.get("fonksiyon")
                        or attrs.get("FONKSIYON")
                        or attrs.get("mpyy_tur")
                        or attrs.get("MPYY_TUR")
                        or attrs.get("kullanim")
                        or attrs.get("KULLANIM")
                        or attrs.get("Adi")
                        or attrs.get("ADI")
                        or attrs.get("NAME")
                        or tbl
                        or ""
                    ).strip()

                    p_rec = {
                        "id": f"parcel_{len(parcels)+1}",
                        "raw_label": raw_label,
                        "category": cat,
                        "group": cls_info.get("group", "other"),
                        "label": cls_info.get("label", "Parcel"),
                        "mpyy_type": cls_info.get("mpyy_type", ""),
                        "status_kind": None,
                        "area_m2": area_m2,
                        "taks": cls_info.get("taks", 0.35),
                        "kaks": cls_info.get("kaks", 1.50),
                        "floors": cls_info.get("floors", 4),
                        "height_m": cls_info.get("height_m", 12.5),
                        "ground_floor_h": cls_info.get("ground_floor_h", 3.2),
                        "upper_floor_h": cls_info.get("upper_floor_h", 3.0),
                        "roof_type": cls_info.get("roof_type", "flat_parapet"),
                        "roof_height_m": cls_info.get("roof_height_m", 1.0),
                        "archetype": cls_info.get("archetype", "residential_box"),
                        "base_y": 0.0,
                        "law_basis": cls_info.get("law_basis", "MPYY"),
                        "color": cls_info.get("color", "#FBE7C6"),
                        "roof_color": cls_info.get("roof_color", "#7F8C8D"),
                        "accent_color": cls_info.get("accent_color", "#D35400"),
                        "front_setback": cls_info.get("front_setback", 5.0),
                        "side_setback": cls_info.get("side_setback", 3.0),
                        "rear_setback": cls_info.get("rear_setback", 3.0),
                        "polygon": sh_poly,
                        "rings": rings_depth4,
                        "raw_attrs": attrs,
                    }
                    parcels.append(p_rec)

    # Compute bounding box with parcel isolation hygiene
    if parcel_xs and parcel_ys:
        bbox = (min(parcel_xs), min(parcel_ys), max(parcel_xs), max(parcel_ys))
    elif all_xs and all_ys:
        bbox = (min(all_xs), min(all_ys), max(all_xs), max(all_ys))
    else:
        bbox = (500000.0, 4200000.0, 501000.0, 4201000.0)

    # DEM Sampling
    _report(70, "Building bounding box & DEM elevation grid...")
    terrain_grid, dem_sampler = _build_dem_sampler(dem_layer, target_crs, bounds=bbox)

    _report(85, "Parsing user building layers & applying elevation offsets...")
    user_buildings = []
    if building_layer is not None and building_layer.isValid():
        user_buildings = _parse_building_layer(building_layer, target_crs, floor_field=floor_field)
    else:
        b_candidates = [
            tbl for tbl in poly_tables
            if any(bk in norm_tr(tbl) for bk in ("BINA", "YAPI", "BUILDING", "MEVCUT_BINA"))
        ]
        if b_candidates:
            b_vlayer = QgsVectorLayer(f"{gpkg_path}|layername={b_candidates[0]}", b_candidates[0], "ogr")
            if b_vlayer.isValid():
                user_buildings = _parse_building_layer(b_vlayer, target_crs, floor_field=floor_field)

    dataset = PlanDataset(
        schema_detected=schema,
        source_name=base_name,
        crs_authid="EPSG:5253",
        parcels=parcels,
        road_platforms=road_platforms,
        road_centerlines=road_centerlines,
        boundaries=boundaries,
        user_buildings=user_buildings,
        terrain_grid=terrain_grid,
        dem_sampler=dem_sampler,
        meta={"gpkg_path": gpkg_path, "table_count": len(tables_to_process)},
        bbox_epsg5253=bbox,
    )

    # Apply terrain elevation to base_y
    if dem_sampler is not None:
        for p in dataset.parcels:
            c = p["polygon"].centroid
            p["base_y"] = dataset.sample_elevation(c.x, c.y)
        for r in dataset.road_platforms:
            c = r["polygon"].centroid
            r["base_y"] = dataset.sample_elevation(c.x, c.y)
        for cl in dataset.road_centerlines:
            pts = cl.get("pts", [])
            if pts:
                cl["base_y"] = dataset.sample_elevation(pts[0][0], pts[0][1])

    _report(100, f"Plan dataset successfully compiled ({len(parcels)} parcels, {len(road_centerlines)} road centerlines).")
    return dataset


# =============================================================================
# 6. ACTIVE QGIS PROJECT LAYER READER
# =============================================================================

def read_plan_from_project(
    project: Optional[QgsProject] = None,
    polygon_layer: Optional[QgsVectorLayer] = None,
    road_layer: Optional[QgsVectorLayer] = None,
    function_field: Optional[str] = None,
    dem_layer: Optional[QgsRasterLayer] = None,
    rules_override: Optional[Dict[str, Any]] = None,
    building_layer: Optional[QgsVectorLayer] = None,
    progress_callback: Optional[Callable[[int, str], None]] = None,
    floor_field: Optional[str] = None,
) -> PlanDataset:
    """
    Read zoning polygons and road centerlines directly from active QGIS project layers.
    Guarantees EPSG:5253 transformation, statutory classification, and strict road line hygiene.
    """
    def _report(pct: int, msg: str) -> None:
        if progress_callback is not None:
            try:
                progress_callback(pct, msg)
            except Exception:
                pass

    _report(10, "Reading parcels & reprojecting to EPSG:5253...")
    proj = project or QgsProject.instance()
    target_crs = QgsCoordinateReferenceSystem("EPSG:5253")

    parcels: List[Dict[str, Any]] = []
    road_platforms: List[Dict[str, Any]] = []
    road_centerlines: List[Dict[str, Any]] = []
    boundaries: List[Dict[str, Any]] = []

    all_xs: List[float] = []
    all_ys: List[float] = []
    parcel_xs: List[float] = []
    parcel_ys: List[float] = []

    # Parse Polygons
    if polygon_layer and polygon_layer.isValid():
        src_crs = polygon_layer.crs()
        xform = None
        if src_crs.isValid() and target_crs.isValid() and src_crs != target_crs:
            xform = QgsCoordinateTransform(src_crs, target_crs, proj)

        for feat in polygon_layer.getFeatures():
            geom = feat.geometry()
            if not geom or geom.isEmpty():
                continue

            attrs = {f.name(): feat.attribute(f.name()) for f in polygon_layer.fields()}
            if function_field and function_field in attrs:
                attrs["fonksiyon"] = attrs[function_field]

            if xform is not None:
                geom = QgsGeometry(geom)
                try:
                    geom.transform(xform)
                except Exception:
                    pass

            sh_poly = _to_shapely(geom)
            if sh_poly is None or sh_poly.is_empty:
                continue

            rings_depth4 = _extract_rings(sh_poly)
            if not rings_depth4:
                continue

            for part in rings_depth4:
                for ring in part:
                    for pt in ring:
                        all_xs.append(pt[0])
                        all_ys.append(pt[1])

            area_m2 = round(float(sh_poly.area), 2)
            cls_info = classify_feature(attrs, rules_override=rules_override)

            status_k = cls_info.get("status_kind")
            cat = cls_info.get("category")

            if status_k == "road_platform" or cat == "road_platform":
                road_platforms.append({
                    "id": f"platform_{len(road_platforms)+1}",
                    "label": cls_info.get("label", "Road Platform"),
                    "mpyy_type": cls_info.get("mpyy_type", "DigerYolNesneleri"),
                    "area_m2": area_m2,
                    "polygon": sh_poly,
                    "rings": rings_depth4,
                    "base_y": 0.0,
                    "raw_attrs": attrs,
                })
            elif status_k == "boundary" or cat == "boundary":
                boundaries.append({
                    "id": f"bound_{len(boundaries)+1}",
                    "label": cls_info.get("label", "Boundary"),
                    "color": cls_info.get("color", "#D63031"),
                    "rings": rings_depth4,
                    "polygon": sh_poly,
                    "raw_attrs": attrs,
                })
            else:
                for part in rings_depth4:
                    for ring in part:
                        for pt in ring:
                            parcel_xs.append(pt[0])
                            parcel_ys.append(pt[1])

                raw_label = str(
                    attrs.get("fonksiyon")
                    or attrs.get("FONKSIYON")
                    or attrs.get("mpyy_tur")
                    or attrs.get("MPYY_TUR")
                    or attrs.get("kullanim")
                    or attrs.get("KULLANIM")
                    or attrs.get("Adi")
                    or attrs.get("ADI")
                    or attrs.get("NAME")
                    or (polygon_layer.name() if polygon_layer else "")
                    or ""
                ).strip()

                parcels.append({
                    "id": f"parcel_{len(parcels)+1}",
                    "raw_label": raw_label,
                    "category": cat,
                    "group": cls_info.get("group", "other"),
                    "label": cls_info.get("label", "Parcel"),
                    "mpyy_type": cls_info.get("mpyy_type", ""),
                    "status_kind": None,
                    "area_m2": area_m2,
                    "taks": cls_info.get("taks", 0.35),
                    "kaks": cls_info.get("kaks", 1.50),
                    "floors": cls_info.get("floors", 4),
                    "height_m": cls_info.get("height_m", 12.5),
                    "ground_floor_h": cls_info.get("ground_floor_h", 3.2),
                    "upper_floor_h": cls_info.get("upper_floor_h", 3.0),
                    "roof_type": cls_info.get("roof_type", "flat_parapet"),
                    "roof_height_m": cls_info.get("roof_height_m", 1.0),
                    "archetype": cls_info.get("archetype", "residential_box"),
                    "base_y": 0.0,
                    "law_basis": cls_info.get("law_basis", "QGIS Project Layer"),
                    "color": cls_info.get("color", "#FBE7C6"),
                    "roof_color": cls_info.get("roof_color", "#7F8C8D"),
                    "accent_color": cls_info.get("accent_color", "#D35400"),
                    "front_setback": cls_info.get("front_setback", 5.0),
                    "side_setback": cls_info.get("side_setback", 3.0),
                    "rear_setback": cls_info.get("rear_setback", 3.0),
                    "polygon": sh_poly,
                    "rings": rings_depth4,
                    "raw_attrs": attrs,
                })

    # Parse Roads with strict road line hygiene and polygon road platform routing
    if road_layer and road_layer.isValid():
        _report(50, "Reading road networks & filtering boundary lines...")
        src_crs = road_layer.crs()
        xform = None
        if src_crs.isValid() and target_crs.isValid() and src_crs != target_crs:
            xform = QgsCoordinateTransform(src_crs, target_crs, proj)

        is_poly_layer = road_layer.geometryType() == 2  # Polygon layer

        for feat in road_layer.getFeatures():
            geom = feat.geometry()
            if not geom or geom.isEmpty():
                continue

            attrs = {f.name(): feat.attribute(f.name()) for f in road_layer.fields()}
            feat_attrs_txt = " ".join(str(val) for key, val in attrs.items() if val is not None)
            if _is_non_road_line(feat_attrs_txt):
                continue

            if xform is not None:
                geom = QgsGeometry(geom)
                try:
                    geom.transform(xform)
                except Exception:
                    pass

            sh_geom = _to_shapely(geom)
            if sh_geom is None or sh_geom.is_empty:
                continue

            # If a polygon layer is passed as road_layer, route it to road_platforms (preserving ALL interior holes!)
            if is_poly_layer or sh_geom.geom_type in ("Polygon", "MultiPolygon"):
                rings_depth4 = _extract_rings(sh_geom)
                if not rings_depth4:
                    continue
                for part in rings_depth4:
                    for ring in part:
                        for pt in ring:
                            all_xs.append(pt[0])
                            all_ys.append(pt[1])
                road_platforms.append({
                    "id": f"platform_{len(road_platforms)+1}",
                    "label": str(attrs.get("ad") or attrs.get("adi") or attrs.get("mpyy_tur") or "Road Platform"),
                    "mpyy_type": str(attrs.get("mpyy_tur") or "DigerYolNesneleri"),
                    "area_m2": round(float(sh_geom.area), 2),
                    "polygon": sh_geom,
                    "rings": rings_depth4,
                    "base_y": 0.0,
                    "raw_attrs": attrs,
                })
            else:
                line_pts_list = _extract_line_pts(sh_geom)
                if not line_pts_list:
                    continue

                w_val = 10.0
                for k in ("YolGenisligi", "yolGenislik", "WIDTH", "GENISLIK"):
                    if k in attrs and attrs[k] is not None:
                        try:
                            w_val = float(str(attrs[k]).replace(",", "."))
                            break
                        except Exception:
                            pass

                for pts in line_pts_list:
                    for p in pts:
                        all_xs.append(p[0])
                        all_ys.append(p[1])
                    road_centerlines.append({
                        "id": f"road_{len(road_centerlines)+1}",
                        "width_m": w_val,
                        "road_class": str(attrs.get("YolTip") or "local"),
                        "lanes_left": 1,
                        "lanes_right": 1,
                        "pts": pts,
                        "base_y": 0.0,
                        "raw_attrs": attrs,
                    })

    if parcel_xs and parcel_ys:
        bbox = (min(parcel_xs), min(parcel_ys), max(parcel_xs), max(parcel_ys))
    elif all_xs and all_ys:
        bbox = (min(all_xs), min(all_ys), max(all_xs), max(all_ys))
    else:
        bbox = (0.0, 0.0, 100.0, 100.0)

    _report(75, "Sampling DEM terrain elevation grid...")
    terrain_grid, dem_sampler = _build_dem_sampler(dem_layer, target_crs, bounds=bbox)

    user_buildings = []
    if building_layer and building_layer.isValid():
        user_buildings = _parse_building_layer(building_layer, target_crs, project=proj, floor_field=floor_field)

    dataset = PlanDataset(
        schema_detected="project_layers",
        source_name=polygon_layer.name() if polygon_layer else "project_plan",
        crs_authid="EPSG:5253",
        parcels=parcels,
        road_platforms=road_platforms,
        road_centerlines=road_centerlines,
        boundaries=boundaries,
        user_buildings=user_buildings,
        terrain_grid=terrain_grid,
        dem_sampler=dem_sampler,
        meta={"source": "qgis_project"},
        bbox_epsg5253=bbox,
    )

    _report(90, "Applying terrain elevations to parcels & roads...")
    if dem_sampler is not None:
        for p in dataset.parcels:
            c = p["polygon"].centroid
            p["base_y"] = dataset.sample_elevation(c.x, c.y)
        for r in dataset.road_platforms:
            c = r["polygon"].centroid
            r["base_y"] = dataset.sample_elevation(c.x, c.y)
        for cl in dataset.road_centerlines:
            pts = cl.get("pts", [])
            if pts:
                cl["base_y"] = dataset.sample_elevation(pts[0][0], pts[0][1])

    _report(100, f"Plan dataset loaded from project layers ({len(parcels)} parcels, {len(road_centerlines)} centerlines, {len(road_platforms)} platforms).")
    return dataset


# Alias for backwards compatibility & modular invocation
read_plan_from_layers = read_plan_from_project
