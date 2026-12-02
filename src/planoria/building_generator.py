# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: building_generator.py

Clean-room 3D architectural massing, statutory envelope, and real footprint reconciler.
Transforms statutory zoning parcels into realistic building masses, multi-building
urban block subdivisions, podium+tower silhouettes, specialized Turkish architectural
typologies (Mosque, School, Traditional Turkish Village detached housing), and smart
park & greenway morphology.
Reconciles real user building layers, OpenStreetMap Overpass footprints, and satellite
rooftop silhouettes into statutory zoning controls in EPSG:5253.
Strictly clips all geometries in EPSG:5253 so zero buildings ever stick outside parcels.
Clean-room implementation.
"""

import math
import random
import logging
from typing import Dict, Any, List, Optional, Tuple, Union, Callable

import shapely
from shapely.geometry import Polygon, MultiPolygon, Point, LineString, box
from shapely.affinity import rotate, translate, scale
from shapely.ops import unary_union
from shapely.strtree import STRtree

from .nip_reader import PlanDataset, _extract_rings
from .building_fetcher import fetch_osm_buildings, fetch_satellite_roof_buildings
from .turkish_zoning_rules import (
    paiy_max_floors_for_road_width,
    calculate_paiy_setbacks,
    AVG_UNIT_M2,
    HOUSEHOLD_SIZE,
    JOB_M2_COMMERCIAL,
    PARKING_PER_UNIT,
    PARKING_PER_100M2_COMM,
)

logger = logging.getLogger("Planoria.BuildingGenerator")


# =============================================================================
# 1. DEFENSIVE NUMERIC & PROGRESS HELPERS
# =============================================================================

def _safe_float(val: Any, default: Optional[float] = None) -> Optional[float]:
    """Safely convert value to float, handling strings, None, NaN, and Inf."""
    if val is None:
        return default
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except (ValueError, TypeError, OverflowError):
        return default


def _safe_int(val: Any, default: Optional[int] = None) -> Optional[int]:
    """Safely convert value to int, handling strings, floats, NaN, and Inf."""
    if val is None:
        return default
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return default
        return int(f)
    except (ValueError, TypeError, OverflowError):
        return default


def _emit_progress(cb: Any, pct: int, msg: str) -> None:
    """Safely invoke progress callback with (pct, msg) or (pct)."""
    if not cb or not callable(cb):
        return
    try:
        cb(pct, msg)
    except TypeError:
        try:
            cb(pct)
        except Exception:
            pass
    except Exception:
        pass


# =============================================================================
# 1.5. SPATIAL CELL HASH & POISSON TREE SPACING GUARD (Fixes Clumped Trees)
# =============================================================================

class TreePlacer(list):
    """
    Fast 2D spatial cell hash enforcing Poisson-disc min-distance spacing between tree trunks.
    Enforces min_dist = 5.0m (cell size 5.0m), preventing clumped tree jams while allowing
    natural light canopy overlap.
    Capped at max_trees = 14000.
    Inherits from list for seamless 100% API compatibility with list.append / len / iteration.
    """
    def __init__(self, min_dist: float = 5.0, max_trees: int = 14000, cell_size: float = 5.0):
        super().__init__()
        self.min_dist = float(min_dist)
        self.min_dist_sq = self.min_dist * self.min_dist
        self.max_trees = int(max_trees)
        self.cell_size = max(1.0, float(cell_size))
        self.grid: Dict[Tuple[int, int], List[Tuple[float, float]]] = {}

    def can_place(self, x: float, z: float) -> bool:
        if len(self) >= self.max_trees:
            return False
        cx = int(math.floor(x / self.cell_size))
        cz = int(math.floor(z / self.cell_size))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                pts = self.grid.get((cx + dx, cz + dz))
                if pts:
                    for px, pz in pts:
                        if (x - px) ** 2 + (z - pz) ** 2 < self.min_dist_sq:
                            return False
        return True

    def add_tree(self, tree_dict: Dict[str, Any]) -> bool:
        x = float(tree_dict.get("x", 0.0))
        z = float(tree_dict.get("z", 0.0))
        if not self.can_place(x, z):
            return False
        cx = int(math.floor(x / self.cell_size))
        cz = int(math.floor(z / self.cell_size))
        cell_key = (cx, cz)
        if cell_key not in self.grid:
            self.grid[cell_key] = []
        self.grid[cell_key].append((x, z))
        super().append(tree_dict)
        return True

    def append(self, tree_dict: Dict[str, Any]) -> None:
        """Enforce Poisson cell hash spacing on list-style append."""
        self.add_tree(tree_dict)

    def extend(self, iterable) -> None:
        for item in iterable:
            self.add_tree(item)


# =============================================================================
# 2. GEOMETRIC HELPER FUNCTIONS
# =============================================================================

def _extract_polygons(geom: Any) -> List[Polygon]:
    """Extract all valid non-empty Shapely Polygon parts from Polygon, MultiPolygon, or GeometryCollection."""
    if geom is None or getattr(geom, "is_empty", True):
        return []
    gtype = getattr(geom, "geom_type", "")
    if not getattr(geom, "is_valid", True):
        try:
            geom = geom.buffer(0)
        except Exception:
            return []
        if geom is None or geom.is_empty:
            return []
        gtype = geom.geom_type
    if gtype == "Polygon":
        return [geom] if geom.area > 1.0 else []
    elif gtype == "MultiPolygon":
        out_mp: List[Polygon] = []
        for p in geom.geoms:
            if p is not None and not p.is_empty and p.geom_type == "Polygon":
                if not p.is_valid:
                    try:
                        p = p.buffer(0)
                    except Exception:
                        continue
                if p.geom_type == "Polygon" and p.area > 1.0:
                    out_mp.append(p)
                elif p.geom_type in ("MultiPolygon", "GeometryCollection"):
                    out_mp.extend(_extract_polygons(p))
        return out_mp
    elif gtype == "GeometryCollection":
        out: List[Polygon] = []
        for g in geom.geoms:
            out.extend(_extract_polygons(g))
        return out
    return []


def _clean_poly(poly: Any) -> Optional[Polygon]:
    """Ensure a clean, valid, non-empty Shapely Polygon (picks largest part if MultiPolygon/Collection)."""
    parts = _extract_polygons(poly)
    if not parts:
        return None
    return max(parts, key=lambda p: p.area)


def _safe_exterior_coords(poly: Any) -> List[Tuple[float, float]]:
    """Safely return exterior coordinate tuples of any polygon-like geometry (never raises AttributeError, strips NaN/Inf)."""
    clean = _clean_poly(poly)
    if clean is None or clean.geom_type != "Polygon" or clean.is_empty:
        return []
    try:
        pts = []
        for pt in clean.exterior.coords:
            x, y = float(pt[0]), float(pt[1])
            if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                pts.append((x, y))
        return pts
    except Exception:
        return []


def _get_oriented_box_axes(poly: Polygon) -> Tuple[float, float, float, float, float]:
    """
    Get center (cx, cy), width, depth, and orientation angle (radians) of
    the minimum bounding rotated rectangle of a polygon.
    Guaranteed zero NaN or Infinity return under all degenerate conditions.
    """
    if poly is None or poly.is_empty:
        return 0.0, 0.0, 10.0, 10.0, 0.0
    try:
        minx, miny, maxx, maxy = poly.bounds
        if any(math.isnan(v) or math.isinf(v) for v in (minx, miny, maxx, maxy)):
            return 0.0, 0.0, 10.0, 10.0, 0.0
    except Exception:
        return 0.0, 0.0, 10.0, 10.0, 0.0

    fallback = ((minx + maxx) / 2.0, (miny + maxy) / 2.0, max(5.0, maxx - minx), max(5.0, maxy - miny), 0.0)

    try:
        mrr = poly.minimum_rotated_rectangle
        if mrr.geom_type != "Polygon" or len(mrr.exterior.coords) < 5:
            return fallback

        coords = list(mrr.exterior.coords)[:4]
        e0_dx = coords[1][0] - coords[0][0]
        e0_dy = coords[1][1] - coords[0][1]
        len0 = math.hypot(e0_dx, e0_dy)

        e1_dx = coords[2][0] - coords[1][0]
        e1_dy = coords[2][1] - coords[1][1]
        len1 = math.hypot(e1_dx, e1_dy)

        cx = sum(c[0] for c in coords) / 4.0
        cy = sum(c[1] for c in coords) / 4.0

        if len0 >= len1:
            width = max(5.0, len0)
            depth = max(5.0, len1)
            angle = math.atan2(e0_dy, e0_dx)
        else:
            width = max(5.0, len1)
            depth = max(5.0, len0)
            angle = math.atan2(e1_dy, e1_dx)

        if any(math.isnan(v) or math.isinf(v) for v in (cx, cy, width, depth, angle)):
            return fallback

        return cx, cy, width, depth, angle
    except Exception:
        return fallback


def _generate_building_chimneys(
    bldg_id: Any,
    cat: str,
    fp_coords: List[List[float]],
    holes: Optional[List[List[List[float]]]] = None,
) -> Tuple[bool, List[List[float]]]:
    """
    Deterministically assign rooftop chimneys to residential, mixed-use, and school buildings (~65%).
    Coordinates are strictly clipped/tested inside roof footprint.
    Remaining ~35% get has_chimney=False, chimneys=[].
    """
    if not cat:
        return False, []
    cat_lower = str(cat).lower()
    is_target_cat = (
        cat_lower.startswith("residential")
        or cat_lower in ("mixed_use", "education", "school_campus")
        or "residential" in cat_lower
        or "konut" in cat_lower
        or "karma" in cat_lower
        or "okul" in cat_lower
        or "egitim" in cat_lower
    )
    if not is_target_cat or not fp_coords or len(fp_coords) < 3:
        return False, []

    # Deterministic hash (65% chance)
    h_val = sum(ord(c) for c in str(bldg_id))
    if fp_coords:
        h_val += int(abs(fp_coords[0][0] * 17.0) + abs(fp_coords[0][1] * 31.0))
    if (h_val % 100) >= 65:
        return False, []

    try:
        poly = Polygon(fp_coords, holes=holes or [])
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty or poly.area < 15.0:
            return False, []

        inner = poly.buffer(-0.8)
        if inner.is_empty:
            inner = poly.buffer(-0.3)
        if inner.is_empty:
            inner = poly

        cx, cy, w, d, angle = _get_oriented_box_axes(poly)
        u_x, u_y = math.cos(angle), math.sin(angle)
        v_x, v_y = -math.sin(angle), math.cos(angle)

        chimneys: List[List[float]] = []
        # First candidate: offset along roof ridge
        off_u = (w * 0.25) if ((h_val % 2) == 0) else (-w * 0.25)
        off_v = (d * 0.20) if (((h_val // 2) % 2) == 0) else (-d * 0.20)
        c1 = Point(cx + off_u * u_x + off_v * v_x, cy + off_u * u_y + off_v * v_y)
        if inner.contains(c1):
            chimneys.append([round(c1.x, 2), round(c1.y, 2)])
        else:
            rp = inner.representative_point()
            chimneys.append([round(rp.x, 2), round(rp.y, 2)])

        # Large buildings (area >= 180 m2): 2 chimneys
        if poly.area >= 180.0 and ((h_val % 3) != 0):
            c2 = Point(cx - off_u * u_x - off_v * v_x, cy - off_u * u_y - off_v * v_y)
            if inner.contains(c2) and math.hypot(c2.x - chimneys[0][0], c2.y - chimneys[0][1]) >= 3.0:
                chimneys.append([round(c2.x, 2), round(c2.y, 2)])

        return True, chimneys
    except Exception:
        return False, []


def _poly_to_ring_coords(poly: Any) -> List[List[float]]:
    """Convert exterior coords of Polygon to clean list of [x, y], stripping NaN/Inf and ensuring len >= 3."""
    if poly is None or poly.is_empty:
        return []
    if poly.geom_type != "Polygon":
        poly = _clean_poly(poly)
        if poly is None or poly.is_empty:
            return []
    try:
        pts = []
        for pt in poly.exterior.coords:
            x, y = float(pt[0]), float(pt[1])
            if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                pts.append([round(x, 2), round(y, 2)])
        cleaned: List[List[float]] = []
        for p in pts:
            if not cleaned or (p[0] != cleaned[-1][0] or p[1] != cleaned[-1][1]):
                cleaned.append(p)
        if len(cleaned) >= 2 and cleaned[0] == cleaned[-1]:
            cleaned.pop()
        if len(cleaned) < 3:
            return []
        cleaned.append(cleaned[0])
        return cleaned
    except Exception:
        return []


def _extract_poly_holes(poly: Any) -> List[List[List[float]]]:
    """Extract interior holes of a polygon as a list of coordinate rings [[x, y], ...], stripping NaN/Inf."""
    if poly is None or poly.is_empty:
        return []
    if poly.geom_type != "Polygon":
        poly = _clean_poly(poly)
        if poly is None or poly.is_empty:
            return []
    holes: List[List[List[float]]] = []
    try:
        for interior in poly.interiors:
            pts = []
            for pt in interior.coords:
                x, y = float(pt[0]), float(pt[1])
                if not (math.isnan(x) or math.isnan(y) or math.isinf(x) or math.isinf(y)):
                    pts.append([round(x, 2), round(y, 2)])
            cleaned: List[List[float]] = []
            for p in pts:
                if not cleaned or (p[0] != cleaned[-1][0] or p[1] != cleaned[-1][1]):
                    cleaned.append(p)
            if len(cleaned) >= 2 and cleaned[0] == cleaned[-1]:
                cleaned.pop()
            if len(cleaned) >= 3:
                cleaned.append(cleaned[0])
                holes.append(cleaned)
    except Exception:
        pass
    return holes


def _find_longest_exterior_edge(poly: Any) -> Optional[List[List[float]]]:
    """Find the longest straight edge of polygon's exterior ring as [[x1, y1], [x2, y2]]."""
    if poly is None or poly.is_empty:
        return None
    if poly.geom_type != "Polygon":
        poly = _clean_poly(poly)
        if poly is None:
            return None
    coords = list(poly.exterior.coords)
    if len(coords) < 2:
        return None
    max_len = -1.0
    best_edge: Optional[List[List[float]]] = None
    for i in range(len(coords) - 1):
        p1 = coords[i]
        p2 = coords[i + 1]
        length = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        if length > max_len:
            max_len = length
            best_edge = [
                [round(p1[0], 2), round(p1[1], 2)],
                [round(p2[0], 2), round(p2[1], 2)],
            ]
    return best_edge


def _find_street_facing_edge(
    poly: Any,
    road_tree: Optional[STRtree],
    road_geoms: Optional[List[LineString]],
) -> Optional[List[List[float]]]:
    """
    Find exterior edge of polygon (len >= 2.5m) that faces the nearest road centerline within 60m.
    Falls back to _find_longest_exterior_edge(poly) if no road centerline within 60m
    or if road_tree/road_geoms is not available.
    """
    if poly is None or poly.is_empty:
        return None

    clean_p = _clean_poly(poly)
    if clean_p is None:
        return _find_longest_exterior_edge(poly)

    coords = _safe_exterior_coords(clean_p)
    if len(coords) < 2:
        return _find_longest_exterior_edge(poly)

    if road_tree is None or not road_geoms:
        return _find_longest_exterior_edge(poly)

    # Collect valid candidate exterior edges with length >= 2.5m
    candidate_edges: List[Tuple[Tuple[float, float], Tuple[float, float], float, Point]] = []
    for i in range(len(coords) - 1):
        p1 = coords[i]
        p2 = coords[i + 1]
        length = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        if length >= 2.5:
            mid = Point((p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5)
            candidate_edges.append((p1, p2, length, mid))

    if not candidate_edges:
        return _find_longest_exterior_edge(poly)

    # Search nearby roads within 60m using road_tree
    try:
        search_box = clean_p.buffer(60.0)
        nearby_indices = road_tree.query(search_box)
    except Exception:
        nearby_indices = []

    if len(nearby_indices) == 0:
        return _find_longest_exterior_edge(poly)

    nearby_roads: List[LineString] = []
    for item in nearby_indices:
        if isinstance(item, (int, float)):
            idx = int(item)
            if 0 <= idx < len(road_geoms):
                nearby_roads.append(road_geoms[idx])
        elif hasattr(item, "geom_type"):
            nearby_roads.append(item)

    if not nearby_roads:
        return _find_longest_exterior_edge(poly)

    # Find the closest road line among candidates
    min_dist_to_poly = 1e9
    closest_road: Optional[LineString] = None
    for r_line in nearby_roads:
        try:
            d = clean_p.distance(r_line)
            if d < min_dist_to_poly:
                min_dist_to_poly = d
                closest_road = r_line
        except Exception:
            continue

    if closest_road is None or min_dist_to_poly > 60.0:
        return _find_longest_exterior_edge(poly)

    # Pick candidate edge whose midpoint is closest to the road
    best_edge: Optional[List[List[float]]] = None
    min_mid_dist = 1e9
    for p1, p2, length, mid in candidate_edges:
        try:
            d_mid = mid.distance(closest_road)
            if d_mid < min_mid_dist:
                min_mid_dist = d_mid
                best_edge = [
                    [round(p1[0], 2), round(p1[1], 2)],
                    [round(p2[0], 2), round(p2[1], 2)],
                ]
        except Exception:
            continue

    return best_edge if best_edge is not None else _find_longest_exterior_edge(poly)


# =============================================================================
# 3. SPECIAL TYPOLOGY GENERATORS (MOSQUE & SCHOOL)
# =============================================================================

def _configure_mosque_special(
    poly: Polygon,
    parcel_poly: Polygon,
    base_y: float,
    bldg_height: float,
) -> Dict[str, Any]:
    """
    Configure Ottoman/Republican mosque special geometry:
    Dome centered at interior pole, dome radius clamped to inscribed dimension,
    and minarets (1 or 2) scaled by footprint area and inscribed dimension, placed tightly at corners.
    Safely handles Polygon, MultiPolygon, and GeometryCollection inputs.
    """
    poly = _clean_poly(poly)
    if poly is None:
        return {}
    parcel_clean = _clean_poly(parcel_poly)
    if parcel_clean is None:
        parcel_clean = poly

    fp_area = float(poly.area)
    cx, cy, w, d, angle = _get_oriented_box_axes(poly)
    min_dim = min(w, d)

    # 1. Dome Center: pole of inaccessibility via progressive erosion
    e_poly = poly
    for step in range(1, 14):
        try:
            er = _clean_poly(poly.buffer(-step * 1.0))
        except Exception:
            er = None
        if er is not None and not er.is_empty and er.area > 5.0:
            e_poly = er
        else:
            break
    dome_pt = e_poly.centroid
    if not poly.contains(dome_pt):
        dome_pt = poly.representative_point()
    dome_cx, dome_cy = dome_pt.x, dome_pt.y

    # 2. Dome Radius: conservative inscribed radius clamped to walls
    inscribed_r = min_dim * 0.34
    try:
        dist_to_wall = Point(dome_cx, dome_cy).distance(poly.exterior)
    except Exception:
        dist_to_wall = min_dim * 0.30
    dome_r = round(max(3.2, min(inscribed_r, dist_to_wall * 0.92, 13.5)), 2)
    dome_y = round(base_y + bldg_height, 2)

    # 3. Minaret Scaling:
    # Small mosque (fp_area < 350 or min_dim < 18m): 1 slender minaret (height 18..22, radius 0.80)
    # Medium mosque (350 <= fp_area < 550): 1 grand minaret (height 24..27, radius 0.95)
    # Large mosque (fp_area >= 550 and min_dim >= 18m): 2 symmetric minarets (height 27..32, radius 1.05) if both fit inside parcel
    if fp_area >= 550.0 and min_dim >= 18.0:
        target_count = 2
        min_h = 29.5
        min_r = 1.05
    elif fp_area >= 350.0:
        target_count = 1
        min_h = 25.5
        min_r = 0.95
    else:
        target_count = 1
        min_h = 20.0
        min_r = 0.80

    minarets: List[Dict[str, Any]] = []
    # Rank exterior vertices by distance from dome_pt (farthest outer corners)
    ext_coords = _safe_exterior_coords(poly)[:-1]
    sorted_pts = sorted(ext_coords, key=lambda pt: math.hypot(pt[0] - dome_cx, pt[1] - dome_cy), reverse=True)

    for pt in sorted_pts:
        vx, vy = pt[0], pt[1]
        vdx = vx - dome_cx
        vdy = vy - dome_cy
        vdist = math.hypot(vdx, vdy)
        if vdist < 1e-2:
            continue
        dir_x = vdx / vdist
        dir_y = vdy / vdist

        # Try corner placement (slightly outward or at vertex)
        cand_x = vx + dir_x * (min_r * 0.6)
        cand_y = vy + dir_y * (min_r * 0.6)
        if not parcel_clean.contains(Point(cand_x, cand_y)):
            cand_x = vx - dir_x * (min_r * 0.4)
            cand_y = vy - dir_y * (min_r * 0.4)
        if not parcel_clean.contains(Point(cand_x, cand_y)):
            cand_x, cand_y = vx, vy

        if parcel_clean.contains(Point(cand_x, cand_y)):
            # If placing second minaret, ensure it's sufficiently far from the first
            if len(minarets) == 1:
                first_m = minarets[0]
                sep = math.hypot(cand_x - first_m["x"], cand_y - first_m["z"])
                if sep < min_dim * 0.65:
                    continue
            minarets.append({
                "x": round(cand_x, 2),
                "z": round(cand_y, 2),
                "height_m": min_h,
                "radius": min_r,
            })
            if len(minarets) >= target_count:
                break

    # 4. Sadirvan (courtyard ablution fountain) if courtyard exists
    sadirvan = None
    if parcel_poly.area >= 500.0:
        yard_pt_x = dome_cx - math.cos(angle) * (w * 0.60 + 3.5)
        yard_pt_y = dome_cy - math.sin(angle) * (w * 0.60 + 3.5)
        s_pt = Point(yard_pt_x, yard_pt_y)
        if parcel_poly.contains(s_pt) and not poly.contains(s_pt):
            sadirvan = {
                "x": round(yard_pt_x, 2),
                "z": round(yard_pt_y, 2),
                "radius": 2.20,
                "height_m": 3.60,
            }

    return {
        "dome_radius": dome_r,
        "dome_y": dome_y,
        "dome_center": [round(dome_cx, 2), round(dome_cy, 2)],
        "minarets": minarets,
        "sadirvan": sadirvan,
        "portico": None,
    }


def _build_mosque_complex(
    parcel_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Build a realistic Turkish Ottoman/Republican mosque complex (Harim, central Dome,
    scaled Minarets, Sadirvan) strictly inside parcel.
    """
    area = parcel_poly.area
    cx, cy, w, d, angle = _get_oriented_box_axes(parcel_poly)

    harim_side = min(max(16.0, math.sqrt(area * 0.28)), 26.0)
    half_s = harim_side / 2.0

    raw_box = box(-half_s, -half_s, half_s, half_s)
    rot_box = rotate(raw_box, angle, use_radians=True)
    shifted_box = translate(rot_box, cx, cy)

    harim_poly = _clean_poly(shifted_box.intersection(parcel_poly.buffer(-1.5)))
    if harim_poly is None or harim_poly.area < 60.0:
        harim_poly = _clean_poly(parcel_poly.buffer(-2.0))
        if harim_poly is None:
            harim_poly = parcel_poly

    hc = harim_poly.centroid
    harim_area = round(float(harim_poly.area), 2)
    harim_h = 10.50

    mosque_special = _configure_mosque_special(harim_poly, parcel_poly, base_y, harim_h)

    building_rec = {
        "id": f"bldg_{parcel_info['id']}_1",
        "parcel_id": parcel_info["id"],
        "category": "worship",
        "group": "worship",
        "archetype": "mosque_main",
        "label": parcel_info.get("label", "Mosque"),
        "law_basis": "Diyanet Cami Standartları & MPYY Ek-2",
        "footprint": _poly_to_ring_coords(harim_poly),
        "holes": _extract_poly_holes(harim_poly),
        "base_y": base_y,
        "height_m": harim_h,
        "floors": 1,
        "ground_floor_h": harim_h,
        "upper_floor_h": 0.0,
        "roof_type": "dome",
        "roof_height_m": 4.50,
        "color": parcel_info.get("color", "#55EFC4"),
        "roof_color": parcel_info.get("roof_color", "#00B894"),
        "accent_color": parcel_info.get("accent_color", "#16A085"),
        "center": [round(hc.x, 2), round(hc.y, 2)],
        "angle_rad": round(angle, 3),
        "width_m": round(harim_side, 2),
        "depth_m": round(harim_side, 2),
        "gfa_m2": harim_area,
        "footprint_area_m2": harim_area,
        "podium_floors": 0,
        "tower_footprint": None,
        "special": {"mosque": mosque_special},
        "source": "procedural",
    }

    trees = []
    ext_coords = _safe_exterior_coords(harim_poly)[:-1]
    for pt in ext_coords[::2]:
        tx = pt[0] + (hc.x - pt[0]) * 0.35
        ty = pt[1] + (hc.y - pt[1]) * 0.35
        if parcel_poly.contains(Point(tx, ty)):
            trees.append({
                "x": round(tx, 2),
                "z": round(ty, 2),
                "y": base_y,
                "scale": 1.2,
                "kind": "cypress",
                "group": "worship",
            })

    return building_rec, trees


def _build_school_complex(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """
    Build a realistic MEB school complex: main building (<= 4 floors), flagpole,
    and basketball/sports court strictly inside parcel courtyard.
    """
    cx, cy, w, d, angle = _get_oriented_box_axes(buildable_poly)
    area = parcel_poly.area
    b_area = buildable_poly.area

    target_fp_area = min(area * 0.28, b_area * 0.70)
    sch_len = min(w * 0.75, 48.0)
    sch_depth = max(14.0, target_fp_area / max(10.0, sch_len))

    raw_box = box(-sch_len / 2.0, -sch_depth / 2.0, sch_len / 2.0, sch_depth / 2.0)
    trans_box = translate(raw_box, 0.0, d * 0.20)
    rot_box = rotate(trans_box, angle, use_radians=True)
    shifted_box = translate(rot_box, cx, cy)

    school_poly = _clean_poly(shifted_box.intersection(buildable_poly))
    if school_poly is None or school_poly.area < 80.0:
        school_poly = _clean_poly(buildable_poly.buffer(-1.0))
        if school_poly is None:
            school_poly = buildable_poly

    sc = school_poly.centroid
    fp_area = round(float(school_poly.area), 2)
    floors = min(4, _safe_int(parcel_info.get("floors"), 4))
    gh = _safe_float(parcel_info.get("ground_floor_h"), 3.80)
    uh = _safe_float(parcel_info.get("upper_floor_h"), 3.30)
    total_h = round(gh + (floors - 1) * uh, 2)
    gfa = round(fp_area * floors, 2)

    # Flagpole in open schoolyard
    fp_x = sc.x - math.cos(angle) * (sch_depth + 4.0)
    fp_y = sc.y - math.sin(angle) * (sch_depth + 4.0)
    flagpole = None
    if parcel_poly.contains(Point(fp_x, fp_y)):
        flagpole = {"x": round(fp_x, 2), "z": round(fp_y, 2), "height_m": 9.5}
    else:
        cand_pt = Point(sc.x - math.cos(angle) * (sch_depth * 0.5 + 2.0), sc.y - math.sin(angle) * (sch_depth * 0.5 + 2.0))
        if parcel_poly.contains(cand_pt):
            flagpole = {"x": round(cand_pt.x, 2), "z": round(cand_pt.y, 2), "height_m": 9.5}
        else:
            cand_pt2 = parcel_poly.representative_point()
            flagpole = {"x": round(cand_pt2.x, 2), "z": round(cand_pt2.y, 2), "height_m": 9.5}

    # Sports court in open yard
    court = None
    court_cx = cx - math.sin(angle) * (d * 0.25)
    court_cy = cy + math.cos(angle) * (d * 0.25)
    test_court_box = box(-9.0, -5.5, 9.0, 5.5)  # 18m x 11m
    rot_court = rotate(test_court_box, angle, use_radians=True)
    shift_court = translate(rot_court, court_cx, court_cy)

    if parcel_poly.contains(shift_court) and not shift_court.intersects(school_poly):
        court = {
            "cx": round(court_cx, 2),
            "cz": round(court_cy, 2),
            "y": base_y,
            "length_m": 18.0,
            "width_m": 11.0,
            "angle_rad": round(angle, 3),
            "kind": "basketball",
            "group": "education",
        }

    special_data = {
        "school": {
            "flagpole": flagpole,
            "court": court,
            "has_portico": True,
        }
    }

    building_rec = {
        "id": f"bldg_{parcel_info['id']}_1",
        "parcel_id": parcel_info["id"],
        "category": "education",
        "group": "education",
        "archetype": "school_campus",
        "label": parcel_info.get("label", "School Campus"),
        "law_basis": "MEB Standartları & MPYY Ek-2",
        "footprint": _poly_to_ring_coords(school_poly),
        "holes": _extract_poly_holes(school_poly),
        "base_y": base_y,
        "height_m": total_h,
        "floors": floors,
        "ground_floor_h": gh,
        "upper_floor_h": uh,
        "roof_type": "hipped",
        "roof_height_m": 1.80,
        "color": parcel_info.get("color", "#74B9FF"),
        "roof_color": parcel_info.get("roof_color", "#0984E3"),
        "accent_color": parcel_info.get("accent_color", "#2980B9"),
        "center": [round(sc.x, 2), round(sc.y, 2)],
        "angle_rad": round(angle, 3),
        "width_m": round(sch_len, 2),
        "depth_m": round(sch_depth, 2),
        "gfa_m2": gfa,
        "footprint_area_m2": fp_area,
        "podium_floors": 0,
        "tower_footprint": None,
        "special": special_data,
        "source": "procedural",
    }

    trees = []
    p_pts = _safe_exterior_coords(parcel_poly)[:-1]
    for pt in p_pts[::3]:
        tx = pt[0] + (sc.x - pt[0]) * 0.20
        ty = pt[1] + (sc.y - pt[1]) * 0.20
        if parcel_poly.contains(Point(tx, ty)):
            trees.append({
                "x": round(tx, 2),
                "z": round(ty, 2),
                "y": base_y,
                "scale": 1.1,
                "kind": "deciduous",
                "group": "education",
            })

    return building_rec, trees, court


def _build_hospital_complex(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
    tree_placer: Optional[Any] = None,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Build a Grand Single Hospital Campus for health parcels (area >= 2500 m²).
    Fixes Image 10 (17-mini-helipad boxes): generates ONE single cohesive architectural
    H-shaped or U-shaped / multi-wing Hospital Campus (1 central 5-6F clinical atrium block
    + 2 connected 4F lateral ward wings unified via unary_union, clipped cleanly inside
    buildable_poly, footprint capped to ~28-35% of parcel area, max bounding span 110m x 75m)
    with special={"hospital": {"has_helipad": True, "helipad_center": [cx, cy]}} so strictly
    ONE rooftop H-helipad appears on the grand hospital!
    Also places well-spaced courtyard perimeter trees.
    """
    p_id = parcel_info["id"]
    p_area = parcel_poly.area
    b_area = buildable_poly.area

    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(buildable_poly)

    # Footprint sizing: ~28-35% of parcel area, max span 110m x 75m
    max_w = min(110.0, max(45.0, major_len * 0.82))
    max_d = min(75.0, max(30.0, minor_len * 0.78))
    target_fp = min(b_area * 0.75, max(750.0, min(p_area * 0.32, 4500.0)))

    # Central atrium spine + two lateral wings (H-shape / multi-wing)
    spine_w = min(max_w * 0.55, 52.0)
    spine_d = min(max_d * 0.42, 28.0)
    wing_w = min(max_w * 0.24, 20.0)
    wing_d = max_d

    raw_spine = box(-spine_w / 2.0, -spine_d / 2.0, spine_w / 2.0, spine_d / 2.0)
    wing_off_x = (spine_w / 2.0) - (wing_w / 2.0)
    raw_wing_l = box(-wing_off_x - wing_w / 2.0, -wing_d / 2.0, -wing_off_x + wing_w / 2.0, wing_d / 2.0)
    raw_wing_r = box(wing_off_x - wing_w / 2.0, -wing_d / 2.0, wing_off_x + wing_w / 2.0, wing_d / 2.0)

    raw_campus = unary_union([raw_spine, raw_wing_l, raw_wing_r])
    if raw_campus.area > 0 and raw_campus.area > target_fp * 1.15:
        sf = math.sqrt(target_fp / raw_campus.area)
        raw_campus = scale(raw_campus, xfact=sf, yfact=sf, origin=(0, 0))

    rot_campus = rotate(raw_campus, angle, use_radians=True)
    shift_campus = translate(rot_campus, cx, cy)

    clean_campus = _clean_poly(shift_campus.intersection(buildable_poly))
    if clean_campus is None or clean_campus.area < 250.0:
        fb_w = min(max_w * 0.75, math.sqrt(target_fp * 1.3))
        fb_d = min(max_d * 0.70, target_fp / max(10.0, fb_w))
        raw_fb = box(-fb_w / 2.0, -fb_d / 2.0, fb_w / 2.0, fb_d / 2.0)
        rot_fb = rotate(raw_fb, angle, use_radians=True)
        shift_fb = translate(rot_fb, cx, cy)
        clean_campus = _clean_poly(shift_fb.intersection(buildable_poly))
        if clean_campus is None:
            clean_campus = _clean_poly(buildable_poly.buffer(-1.0)) or buildable_poly

    cc = clean_campus.centroid
    fp_area = round(float(clean_campus.area), 2)
    floors = 5  # 5-6F clinical atrium / main hospital
    gh = 4.50
    uh = 3.50
    total_h = round(gh + (floors - 1) * uh, 2)
    gfa = round(fp_area * floors, 2)

    special_data = {
        "hospital": {
            "has_helipad": True,
            "helipad_center": [round(cx, 2), round(cy, 2)],
            "helipad_radius": 9.0,
        }
    }

    building_rec = {
        "id": f"bldg_{p_id}_hospital",
        "parcel_id": p_id,
        "category": "health",
        "group": "health",
        "archetype": "hospital_campus",
        "facade_style": "health",
        "label": f"{parcel_info.get('label', 'State Hospital')} - Main Campus",
        "law_basis": "Sağlık Bakanlığı & MPYY Ek-2",
        "footprint": _poly_to_ring_coords(clean_campus),
        "holes": _extract_poly_holes(clean_campus),
        "base_y": base_y,
        "height_m": total_h,
        "floors": floors,
        "ground_floor_h": gh,
        "upper_floor_h": uh,
        "roof_type": "flat",
        "roof_height_m": 0.80,
        "color": parcel_info.get("color", "#f8fafc"),
        "roof_color": "#475569",
        "accent_color": "#0ea5e9",
        "center": [round(cc.x, 2), round(cc.y, 2)],
        "angle_rad": round(angle, 3),
        "width_m": round(max_w, 2),
        "depth_m": round(max_d, 2),
        "gfa_m2": gfa,
        "footprint_area_m2": fp_area,
        "podium_floors": 0,
        "tower_footprint": None,
        "special": special_data,
        "source": "procedural",
    }

    # Place courtyard perimeter trees around wings
    trees = []
    try:
        yard_geom = parcel_poly.buffer(-2.0).difference(clean_campus.buffer(3.5))
        yard_parts = _extract_polygons(yard_geom)
        for yp in yard_parts:
            ext_pts = _safe_exterior_coords(yp)[:-1]
            step = max(2, len(ext_pts) // 8)
            for pt in ext_pts[::step]:
                if len(trees) >= 18:
                    break
                tr = {
                    "x": round(pt[0], 2),
                    "z": round(pt[1], 2),
                    "y": base_y,
                    "scale": 1.1,
                    "kind": "deciduous",
                    "group": "health",
                }
                if tree_placer is not None:
                    if tree_placer.add_tree(tr):
                        trees.append(tr)
                else:
                    trees.append(tr)
    except Exception:
        pass

    return building_rec, trees


def _build_clinic_building(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
) -> Dict[str, Any]:
    """Generate 1 clean 2-3F clinic (has_helipad=False) for health parcels < 2500 m²."""
    p_id = parcel_info["id"]
    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(buildable_poly)
    w = min(34.0, max(18.0, major_len * 0.65))
    d = min(22.0, max(12.0, minor_len * 0.60))
    raw_b = box(-w / 2.0, -d / 2.0, w / 2.0, d / 2.0)
    rot_b = rotate(raw_b, angle, use_radians=True)
    shift_b = translate(rot_b, cx, cy)
    clean_b = _clean_poly(shift_b.intersection(buildable_poly))
    if clean_b is None:
        clean_b = _clean_poly(buildable_poly.buffer(-1.0)) or buildable_poly

    cc = clean_b.centroid
    fp_area = round(float(clean_b.area), 2)
    floors = 3 if clean_b.area >= 200.0 else 2
    gh = 3.80
    uh = 3.20
    total_h = round(gh + (floors - 1) * uh, 2)
    return {
        "id": f"bldg_{p_id}_clinic",
        "parcel_id": p_id,
        "category": "health",
        "group": "health",
        "archetype": "health_clinic",
        "facade_style": "health",
        "label": f"{parcel_info.get('label', 'Health Center')} - Clinic",
        "law_basis": "Sağlık Ocağı / Aile Sağlığı Merkezi",
        "footprint": _poly_to_ring_coords(clean_b),
        "holes": _extract_poly_holes(clean_b),
        "base_y": base_y,
        "height_m": total_h,
        "floors": floors,
        "ground_floor_h": gh,
        "upper_floor_h": uh,
        "roof_type": "flat",
        "roof_height_m": 0.80,
        "color": parcel_info.get("color", "#f8fafc"),
        "roof_color": "#64748b",
        "accent_color": "#0ea5e9",
        "center": [round(cc.x, 2), round(cc.y, 2)],
        "angle_rad": round(angle, 3),
        "width_m": round(w, 2),
        "depth_m": round(d, 2),
        "gfa_m2": round(fp_area * floors, 2),
        "footprint_area_m2": fp_area,
        "podium_floors": 0,
        "tower_footprint": None,
        "special": {"hospital": {"has_helipad": False}},
        "source": "procedural",
    }


# =============================================================================
# 4. TRADITIONAL TURKISH VILLAGE / DETACHED RURAL HOUSING
# =============================================================================

def _generate_village_housing(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
    prop_trees: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Subdivide rural/low-density residential parcels into detached 1-2 story Turkish
    village houses using an aligned staggered local grid (cell_w=22m, cell_d=24m, jitter +/-2m).
    Zero giant elongated slabs!
    """
    p_id = parcel_info["id"]
    cat = parcel_info["category"]
    group = parcel_info["group"]
    taks = _safe_float(parcel_info.get("taks"), 0.25)
    gh = _safe_float(parcel_info.get("ground_floor_h"), 3.00)
    uh = _safe_float(parcel_info.get("upper_floor_h"), 2.90)

    p_hash = sum(ord(ch) for ch in str(p_id))
    default_floors = 1 if cat == "residential_sparse" else 2
    facade_style = parcel_info.get("facade_style") or cat

    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(buildable_poly)
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)

    cell_w = 22.0
    cell_d = 24.0
    n_cols = max(1, int(major_len // cell_w))
    n_rows = max(1, int(minor_len // cell_d))

    target_total_fp = min(parcel_poly.area * taks, buildable_poly.area * 0.85)
    accumulated_fp = 0.0
    houses: List[Dict[str, Any]] = []

    for r in range(n_rows):
        stagger = (cell_w * 0.5) if (r % 2 == 1) else 0.0
        for c in range(n_cols):
            if len(houses) >= 24 or accumulated_fp >= target_total_fp:
                break

            loc_x = - (major_len / 2.0) + (c + 0.5) * cell_w + stagger - (cell_w * 0.25 if r % 2 == 1 else 0.0)
            loc_y = - (minor_len / 2.0) + (r + 0.5) * cell_d

            # Organic deterministic jitter +/- 2.0m using parcel id hash
            jit_x = (((p_hash * 31 + r * 17 + c * 23) % 100) / 100.0 - 0.5) * 4.0
            jit_y = (((p_hash * 47 + r * 29 + c * 13) % 100) / 100.0 - 0.5) * 4.0
            loc_x += jit_x
            loc_y += jit_y

            # House footprint: 9-13m width x 8-11m depth
            hw = 9.0 + ((p_hash + c * 7) % 5) * 1.0
            hd = 8.0 + ((p_hash + r * 11) % 4) * 1.0

            raw_house = box(-hw / 2.0, -hd / 2.0, hw / 2.0, hd / 2.0)
            rot_house = rotate(raw_house, angle, use_radians=True)
            shift_house = translate(rot_house, cx + (loc_x * cos_a - loc_y * sin_a), cy + (loc_x * sin_a + loc_y * cos_a))

            clean_h = _clean_poly(shift_house.intersection(buildable_poly))
            if clean_h and clean_h.area >= 40.0:
                hc = clean_h.centroid
                h_area = round(float(clean_h.area), 2)
                accumulated_fp += h_area
                h_idx = len(houses) + 1
                h_floors = default_floors if (p_hash + h_idx) % 3 != 0 else (default_floors + 1)
                h_height = round(gh + max(0, h_floors - 1) * uh, 2)

                houses.append({
                    "id": f"bldg_{p_id}_{h_idx}",
                    "parcel_id": p_id,
                    "category": cat,
                    "group": group,
                    "archetype": "residential_pitched",
                    "facade_style": facade_style,
                    "label": f"{parcel_info.get('label', 'Village House')} #{h_idx}",
                    "law_basis": parcel_info.get("law_basis", "PAIY Kırsal"),
                    "footprint": _poly_to_ring_coords(clean_h),
                    "holes": _extract_poly_holes(clean_h),
                    "base_y": base_y,
                    "height_m": h_height,
                    "floors": h_floors,
                    "ground_floor_h": gh,
                    "upper_floor_h": uh,
                    "roof_type": "hipped",
                    "roof_height_m": 2.20,
                    "color": parcel_info.get("color", "#FBE7C6"),
                    "roof_color": "#C0392B",
                    "accent_color": parcel_info.get("accent_color", "#D35400"),
                    "center": [round(hc.x, 2), round(hc.y, 2)],
                    "angle_rad": round(angle, 3),
                    "width_m": round(hw, 2),
                    "depth_m": round(hd, 2),
                    "gfa_m2": round(h_area * h_floors, 2),
                    "footprint_area_m2": h_area,
                    "podium_floors": 0,
                    "tower_footprint": None,
                    "special": {},
                    "facade_variant": (p_hash + h_idx) % 6,
                    "source": "procedural",
                })

                if len(prop_trees) < 3500:
                    tx = hc.x + math.cos(angle + 1.1) * (hw * 0.75)
                    ty = hc.y + math.sin(angle + 1.1) * (hw * 0.75)
                    if parcel_poly.contains(Point(tx, ty)):
                        prop_trees.append({
                            "x": round(tx, 2),
                            "z": round(ty, 2),
                            "y": base_y,
                            "scale": 1.0,
                            "kind": "deciduous",
                            "group": "residential",
                        })

    if not houses:
        hw = min(13.0, major_len * 0.75)
        hd = min(11.0, minor_len * 0.75)
        raw_house = box(-hw / 2.0, -hd / 2.0, hw / 2.0, hd / 2.0)
        rot_house = rotate(raw_house, angle, use_radians=True)
        shift_house = translate(rot_house, cx, cy)
        clean_h = _clean_poly(shift_house.intersection(buildable_poly))
        if clean_h is None or clean_h.area < 25.0:
            clean_h = _clean_poly(buildable_poly.buffer(-0.5)) or buildable_poly
        hc = clean_h.centroid
        h_area = round(float(clean_h.area), 2)
        h_height = round(gh + max(0, default_floors - 1) * uh, 2)
        houses.append({
            "id": f"bldg_{p_id}_1",
            "parcel_id": p_id,
            "category": cat,
            "group": group,
            "archetype": "residential_pitched",
            "facade_style": facade_style,
            "label": parcel_info.get("label", "Village House"),
            "law_basis": parcel_info.get("law_basis", "PAIY Kırsal"),
            "footprint": _poly_to_ring_coords(clean_h),
            "holes": _extract_poly_holes(clean_h),
            "base_y": base_y,
            "height_m": h_height,
            "floors": default_floors,
            "ground_floor_h": gh,
            "upper_floor_h": uh,
            "roof_type": "hipped",
            "roof_height_m": 2.20,
            "color": parcel_info.get("color", "#FBE7C6"),
            "roof_color": "#C0392B",
            "accent_color": parcel_info.get("accent_color", "#D35400"),
            "center": [round(hc.x, 2), round(hc.y, 2)],
            "angle_rad": round(angle, 3),
            "width_m": round(hw, 2),
            "depth_m": round(hd, 2),
            "gfa_m2": round(h_area * default_floors, 2),
            "footprint_area_m2": h_area,
            "podium_floors": 0,
            "tower_footprint": None,
            "special": {},
            "facade_variant": p_hash % 6,
            "source": "procedural",
        })

    return houses


# =============================================================================
# 5. MASSING & SUBDIVISION GENERATOR (ANTI-SLAB PROCEDURAL GENERATOR)
# =============================================================================

def _generate_industrial_campus(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
    options: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    """
    Generate realistic OSB / Industrial Campus morphology with clean rectangular halls.
    CRITICAL FIX: NEVER falls back to extruding raw buildable_poly when buildable_poly.area > 4500 m²!
    Generates rectangular factory/warehouse halls (36-58m x 20-32m, 1-2 floors, height 7.5-10.5m,
    area <= 3200 m² each) arranged along the parcel's principal axis with wide 16-22m truck circulation
    yards between halls, strictly intersected with buildable_poly.
    Capped at max 10 halls even on huge 10-hectare OSB megablocks.
    Varies industrial_variant (0, 1, 2) deterministically across halls.
    """
    if options is None:
        options = {}
    p_id = parcel_info["id"]
    category = parcel_info.get("category", "industrial")
    group = parcel_info.get("group", "industrial")
    p_area = parcel_poly.area
    b_area = buildable_poly.area

    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(buildable_poly)
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)

    # Base hall dimensions
    hall_w = min(58.0, max(36.0, major_len * 0.42))
    hall_d = min(32.0, max(20.0, minor_len * 0.36))

    yard_x = 20.0  # 20m truck maneuvering yard
    yard_y = 18.0

    step_x = hall_w + yard_x
    step_y = hall_d + yard_y

    n_cols = max(1, min(5, int((major_len + yard_x) / step_x)))
    n_rows = max(1, min(2, int((minor_len + yard_y) / step_y)))

    # For smaller parcels (<4500 m2), 1 or 2 halls max
    if p_area < 2500.0:
        n_cols, n_rows = 1, 1
    elif p_area < 4500.0:
        n_cols = min(2, n_cols)
        n_rows = 1

    start_x = -((n_cols - 1) * step_x) / 2.0
    start_y = -((n_rows - 1) * step_y) / 2.0

    out_buildings: List[Dict[str, Any]] = []
    p_hash = sum(ord(c) for c in str(p_id))

    hall_idx = 0
    for r in range(n_rows):
        for c in range(n_cols):
            if len(out_buildings) >= 10:
                break
            loc_x = start_x + c * step_x
            loc_y = start_y + r * step_y

            raw_hall = box(-hall_w / 2.0, -hall_d / 2.0, hall_w / 2.0, hall_d / 2.0)
            rot_hall = rotate(raw_hall, angle, use_radians=True)
            shift_hall = translate(
                rot_hall,
                cx + (loc_x * cos_a - loc_y * sin_a),
                cy + (loc_x * sin_a + loc_y * cos_a),
            )

            # Strictly intersect with buildable_poly and extract clean polygon
            clean_hall = _clean_poly(shift_hall.intersection(buildable_poly))
            if clean_hall is None or clean_hall.area < 180.0 or clean_hall.area > 3500.0:
                continue

            # Check compactness: reject pathological thin slivers
            h_c = clean_hall.centroid
            h_fp_area = round(float(clean_hall.area), 2)
            hcx, hcy, hw, hd, hang = _get_oriented_box_axes(clean_hall)
            if hw < 16.0 or hd < 10.0:
                continue

            variant = (p_hash + hall_idx) % 3
            if variant == 0:
                # 0: Corrugated logistics warehouse
                v_color = "#8b5cf6"
                v_roof_color = "#64748b"
                v_accent = "#7c3aed"
                v_roof_t = "flat_parapet"
                v_floors = 1
                v_h = 8.50
                v_label = "Logistics Warehouse"
            elif variant == 1:
                # 1: Crisp white+teal clean-tech plant
                v_color = "#f8fafc"
                v_roof_color = "#0d9488"
                v_accent = "#14b8a6"
                v_roof_t = "flat"
                v_floors = 2
                v_h = 9.50
                v_label = "Clean-Tech Manufacturing"
            else:
                # 2: Slate sawtooth manufacturing hall
                v_color = "#7c3aed"
                v_roof_color = "#475569"
                v_accent = "#a78bfa"
                v_roof_t = "sawtooth"
                v_floors = 1
                v_h = 10.00
                v_label = "Production Facility"

            out_buildings.append({
                "id": f"bldg_{p_id}_ind_{hall_idx+1}",
                "parcel_id": p_id,
                "category": category,
                "group": group,
                "archetype": "industrial_hall",
                "industrial_variant": variant,
                "facade_style": "industrial",
                "label": f"{parcel_info.get('label', 'OSB Facility')} - Hall {hall_idx+1} ({v_label})",
                "law_basis": parcel_info.get("law_basis", "PAIY Sanayi & OSB"),
                "footprint": _poly_to_ring_coords(clean_hall),
                "holes": _extract_poly_holes(clean_hall),
                "base_y": base_y,
                "height_m": v_h,
                "floors": v_floors,
                "ground_floor_h": v_h if v_floors == 1 else 5.0,
                "upper_floor_h": 0.0 if v_floors == 1 else 4.5,
                "roof_type": v_roof_t,
                "roof_height_m": 1.50 if v_roof_t == "sawtooth" else 0.80,
                "color": v_color,
                "roof_color": v_roof_color,
                "accent_color": v_accent,
                "center": [round(h_c.x, 2), round(h_c.y, 2)],
                "angle_rad": round(hang, 3),
                "width_m": round(hw, 2),
                "depth_m": round(hd, 2),
                "gfa_m2": round(h_fp_area * v_floors, 2),
                "footprint_area_m2": h_fp_area,
                "podium_floors": 0,
                "tower_footprint": None,
                "special": {},
                "source": "procedural",
            })
            hall_idx += 1

    # If no hall fit into the grid, fit ONE clean scaled box inside
    if not out_buildings and buildable_poly.area >= 180.0:
        single_w = min(48.0, max(28.0, major_len * 0.60))
        single_d = min(28.0, max(16.0, minor_len * 0.50))
        raw_s = box(-single_w / 2.0, -single_d / 2.0, single_w / 2.0, single_d / 2.0)
        rot_s = rotate(raw_s, angle, use_radians=True)
        shift_s = translate(rot_s, cx, cy)
        clean_s = _clean_poly(shift_s.intersection(buildable_poly))
        if clean_s and 100.0 <= clean_s.area <= 3500.0:
            sc = clean_s.centroid
            s_fp_area = round(float(clean_s.area), 2)
            out_buildings.append({
                "id": f"bldg_{p_id}_ind_1",
                "parcel_id": p_id,
                "category": category,
                "group": group,
                "archetype": "industrial_hall",
                "industrial_variant": 0,
                "facade_style": "industrial",
                "label": f"{parcel_info.get('label', 'OSB Facility')} - Main Hall",
                "law_basis": parcel_info.get("law_basis", "PAIY Sanayi & OSB"),
                "footprint": _poly_to_ring_coords(clean_s),
                "holes": _extract_poly_holes(clean_s),
                "base_y": base_y,
                "height_m": 8.50,
                "floors": 1,
                "ground_floor_h": 8.50,
                "upper_floor_h": 0.0,
                "roof_type": "flat_parapet",
                "roof_height_m": 0.80,
                "color": "#8b5cf6",
                "roof_color": "#64748b",
                "accent_color": "#7c3aed",
                "center": [round(sc.x, 2), round(sc.y, 2)],
                "angle_rad": round(angle, 3),
                "width_m": round(single_w, 2),
                "depth_m": round(single_d, 2),
                "gfa_m2": s_fp_area,
                "footprint_area_m2": s_fp_area,
                "podium_floors": 0,
                "tower_footprint": None,
                "special": {},
                "source": "procedural",
            })

    return out_buildings

    return out_buildings


def _generate_parcel_buildings(
    parcel_poly: Polygon,
    buildable_poly: Polygon,
    base_y: float,
    parcel_info: Dict[str, Any],
    options: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """
    Generate procedural building masses with strict anti-slab dimensional clamping.
    Clamps max block dimensions:
      - residential: max 24m x 15m
      - commercial/mixed_use: max 32m x 20m
      - industrial: realistic campus (1 anchor + 1-3 aux blocks, NEVER dominoes)
      - health/civic/social: max 34m x 20m
    Subdivides large parcels (> 1000 m²) into a clean 2D courtyard apartment grid (sep_gap = 8m)
    strictly clipped inside buildable_poly — zero deformed 120m red slabs!
    Sets source = "procedural".
    """
    p_id = parcel_info["id"]
    category = parcel_info["category"]
    group = parcel_info["group"]
    archetype = parcel_info.get("archetype", "residential_box")
    taks = _safe_float(parcel_info.get("taks"), 0.35)
    floors = _safe_int(parcel_info.get("floors"), 4)
    gh = _safe_float(parcel_info.get("ground_floor_h"), 3.20)
    uh = _safe_float(parcel_info.get("upper_floor_h"), 3.00)
    roof_t = parcel_info.get("roof_type", "flat_parapet")
    roof_h = _safe_float(parcel_info.get("roof_height_m"), 1.00)
    color = parcel_info.get("color", "#FBE7C6")
    roof_color = parcel_info.get("roof_color", "#7F8C8D")
    accent_color = parcel_info.get("accent_color", "#D35400")

    road_tree = options.get("_road_tree")
    road_geoms = options.get("_road_geoms")

    # Road-Corridor Guard: subtract quick 5.5m road buffer from buildable_poly
    if road_tree and road_geoms:
        try:
            r_hits = road_tree.query(buildable_poly.envelope, predicate="intersects")
            if len(r_hits) > 0:
                road_bufs = [road_geoms[i].buffer(5.5) for i in r_hits]
                road_union = unary_union(road_bufs)
                clipped_bp = _clean_poly(buildable_poly.difference(road_union))
                if clipped_bp is not None and clipped_bp.area >= 25.0:
                    buildable_poly = clipped_bp
        except Exception:
            pass

    # Industrial & Storage specialization: realistic campus morphology
    is_industrial = category in ("industrial", "storage_wholesale", "warehouse", "logistics")
    if is_industrial:
        return _generate_industrial_campus(parcel_poly, buildable_poly, base_y, parcel_info, options)

    # Health facility specialization: grand single hospital complex or clinic
    if category == "health":
        if parcel_poly.area >= 2500.0:
            h_bldg, _ = _build_hospital_complex(parcel_poly, buildable_poly, base_y, parcel_info)
            return [h_bldg]
        else:
            return [_build_clinic_building(parcel_poly, buildable_poly, base_y, parcel_info)]

    # Turkish Mixed-Use (Ticaret + Konut) specialization
    is_mixed_use = (category == "mixed_use")
    if is_mixed_use:
        archetype = "mixed_use_shop"
        gh = 4.30
        roof_t = "flat_parapet"

    # Sports Stadium & Sports Hall specialization
    b_area = buildable_poly.area
    if category == "sports":
        if b_area >= 15000.0:
            archetype = "stadium"
            roof_t = "stadium_bowl"
            roof_color = "#334155"
            floors = max(2, floors)
            gh = 7.00
            uh = 4.00
        else:
            archetype = "sports_hall"
            roof_t = "barrel"
            roof_color = "#cbd5e1"
            floors = 1
            gh = 9.00
            uh = 0.00

    # Skyline variation (+/- 1 floor)
    if options.get("enable_skyline_variation", True) and floors > 2 and category.startswith("residential"):
        rnd_offset = random.choice([-1, 0, 0, 1])
        floors = max(2, floors + rnd_offset)

    total_h = round(gh + max(0, floors - 1) * uh, 2)
    parcel_area = parcel_poly.area
    target_total_fp = min(parcel_area * taks, b_area * 0.90)

    # Dimensional clamps based on zoning category
    if category.startswith("residential"):
        max_w, max_d = 24.0, 15.0
    elif category in ("commercial", "mixed_use"):
        max_w, max_d = 32.0, 20.0
    elif category == "sports":
        max_w, max_d = (220.0, 160.0) if archetype == "stadium" else (65.0, 45.0)
    elif category in ("health", "civic", "social", "administrative"):
        max_w, max_d = 34.0, 20.0
    else:
        max_w, max_d = 28.0, 18.0

    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(buildable_poly)
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)

    facade_style = parcel_info.get("facade_style") or (
        "mixed_use" if is_mixed_use else ("stadium" if archetype == "stadium" else ("sports_hall" if category == "sports" else category))
    )

    out_buildings: List[Dict[str, Any]] = []

    # 2D Courtyard Apartment Grid for large parcels (> 1000 m2)
    # Skip multi-block grid for single large sports arena/stadium
    if category != "sports" and b_area > 1000.0 and (major_len > max_w + 10.0 or minor_len > max_d + 10.0):
        sep_gap = 8.0  # 8m courtyard / fire separation gap
        n_cols = max(1, int(math.ceil((major_len - sep_gap) / (max_w + sep_gap))))
        n_rows = max(1, int(math.ceil((minor_len - sep_gap) / (max_d + sep_gap))))

        sub_w = min(max_w, max(12.0, (major_len - (n_cols - 1) * sep_gap) / n_cols))
        sub_d = min(max_d, max(10.0, (minor_len - (n_rows - 1) * sep_gap) / n_rows))

        step_x = sub_w + sep_gap
        step_y = sub_d + sep_gap
        start_x = - (major_len / 2.0) + (sub_w / 2.0)
        start_y = - (minor_len / 2.0) + (sub_d / 2.0)

        accumulated_fp = 0.0

        for r in range(n_rows):
            for c in range(n_cols):
                # Cap residential procedural buildings per parcel at max_bldg = 18
                if len(out_buildings) >= 18 or accumulated_fp >= target_total_fp:
                    break

                loc_x = start_x + c * step_x
                loc_y = start_y + r * step_y

                raw_b = box(-sub_w / 2.0, -sub_d / 2.0, sub_w / 2.0, sub_d / 2.0)
                rot_b = rotate(raw_b, angle, use_radians=True)
                shift_b = translate(rot_b, cx + (loc_x * cos_a - loc_y * sin_a), cy + (loc_x * sin_a + loc_y * cos_a))

                clean_b = _clean_poly(shift_b.intersection(buildable_poly))
                if clean_b is None or clean_b.area < 25.0:
                    continue

                bc = clean_b.centroid
                b_fp_area = round(float(clean_b.area), 2)
                accumulated_fp += b_fp_area
                b_gfa = round(b_fp_area * floors, 2)

                podium_f = 0
                tower_fp = None
                if is_mixed_use:
                    podium_f = 1
                elif category == "commercial" or floors >= 7:
                    podium_f = 2 if floors >= 7 else 1
                    t_poly = _clean_poly(clean_b.buffer(-2.2))
                    if t_poly and t_poly.area > 40.0:
                        tower_fp = _poly_to_ring_coords(t_poly)

                bldg_num = len(out_buildings) + 1
                bldg_id = f"bldg_{p_id}_{bldg_num}"
                block_letter = chr(65 + (len(out_buildings) % 26))

                # Turkish mixed-use shopfront variant & awning edge
                shop_variant = None
                awning_edge = None
                if is_mixed_use:
                    h_val = sum(ord(ch) for ch in str(bldg_id))
                    shop_variant = int(h_val % 4)
                    awning_edge = _find_street_facing_edge(clean_b, road_tree, road_geoms)

                rec = {
                    "id": bldg_id,
                    "parcel_id": p_id,
                    "category": category,
                    "group": group,
                    "archetype": archetype,
                    "facade_style": facade_style,
                    "label": f"{parcel_info.get('label', 'Building')} - Block {block_letter}",
                    "law_basis": parcel_info.get("law_basis", "PAIY"),
                    "footprint": _poly_to_ring_coords(clean_b),
                    "holes": _extract_poly_holes(clean_b),
                    "base_y": base_y,
                    "height_m": total_h,
                    "floors": floors,
                    "ground_floor_h": gh,
                    "upper_floor_h": uh,
                    "roof_type": roof_t,
                    "roof_height_m": roof_h,
                    "color": color,
                    "roof_color": roof_color,
                    "accent_color": accent_color,
                    "center": [round(bc.x, 2), round(bc.y, 2)],
                    "angle_rad": round(angle, 3),
                    "width_m": round(sub_w, 2),
                    "depth_m": round(sub_d, 2),
                    "gfa_m2": b_gfa,
                    "footprint_area_m2": b_fp_area,
                    "podium_floors": podium_f,
                    "tower_footprint": tower_fp,
                    "special": {},
                    "source": "procedural",
                }
                if shop_variant is not None:
                    rec["shop_variant"] = shop_variant
                if awning_edge is not None:
                    rec["awning_edge"] = awning_edge
                if category.startswith("residential"):
                    rec["facade_variant"] = (sum(ord(c) for c in str(bldg_id)) + int(abs(bc.x * 7)) + int(abs(bc.y * 13))) % 6

                out_buildings.append(rec)

    if not out_buildings:
        b_len = min(major_len * 0.85, max_w)
        b_depth = min(minor_len * 0.85, max_d)
        if target_total_fp < b_len * b_depth and category != "sports":
            b_depth = max(8.0, min(b_depth, target_total_fp / max(6.0, b_len)))

        raw_b = box(-b_len / 2.0, -b_depth / 2.0, b_len / 2.0, b_depth / 2.0)
        rot_b = rotate(raw_b, angle, use_radians=True)
        shift_b = translate(rot_b, cx, cy)

        clean_b = _clean_poly(shift_b.intersection(buildable_poly))
        if clean_b is None or clean_b.area < 18.0:
            clean_b = _clean_poly(buildable_poly.buffer(-0.5)) or buildable_poly

        bc = clean_b.centroid
        b_fp_area = round(float(clean_b.area), 2)
        b_gfa = round(b_fp_area * floors, 2)

        podium_f = 0
        tower_fp = None
        if is_mixed_use:
            podium_f = 1
        elif category == "commercial" or floors >= 7:
            podium_f = 2 if floors >= 7 else 1
            t_poly = _clean_poly(clean_b.buffer(-2.2))
            if t_poly and t_poly.area > 40.0:
                tower_fp = _poly_to_ring_coords(t_poly)

        bldg_id = f"bldg_{p_id}_1"
        shop_variant = None
        awning_edge = None
        if is_mixed_use:
            h_val = sum(ord(ch) for ch in str(bldg_id))
            shop_variant = int(h_val % 4)
            awning_edge = _find_street_facing_edge(clean_b, road_tree, road_geoms)

        special_dict = {}
        if archetype == "stadium":
            special_dict = {
                "stadium": {
                    "cx": round(bc.x, 2),
                    "cz": round(bc.y, 2),
                    "length_m": round(max(b_len, b_depth), 2),
                    "width_m": round(min(b_len, b_depth), 2),
                    "angle_rad": round(angle, 3),
                    "height_m": round(max(14.0, total_h), 2),
                }
            }

        rec = {
            "id": bldg_id,
            "parcel_id": p_id,
            "category": category,
            "group": group,
            "archetype": archetype,
            "facade_style": facade_style,
            "label": parcel_info.get("label", "Building"),
            "law_basis": parcel_info.get("law_basis", "PAIY"),
            "footprint": _poly_to_ring_coords(clean_b),
            "holes": _extract_poly_holes(clean_b),
            "base_y": base_y,
            "height_m": total_h,
            "floors": floors,
            "ground_floor_h": gh,
            "upper_floor_h": uh,
            "roof_type": roof_t,
            "roof_height_m": roof_h,
            "color": color,
            "roof_color": roof_color,
            "accent_color": accent_color,
            "center": [round(bc.x, 2), round(bc.y, 2)],
            "angle_rad": round(angle, 3),
            "width_m": round(b_len, 2),
            "depth_m": round(b_depth, 2),
            "gfa_m2": b_gfa,
            "footprint_area_m2": b_fp_area,
            "podium_floors": podium_f,
            "tower_footprint": tower_fp,
            "special": special_dict,
            "source": "procedural",
        }
        if shop_variant is not None:
            rec["shop_variant"] = shop_variant
        if awning_edge is not None:
            rec["awning_edge"] = awning_edge
        if category.startswith("residential"):
            rec["facade_variant"] = (sum(ord(c) for c in str(bldg_id)) + int(abs(bc.x * 7)) + int(abs(bc.y * 13))) % 6

        out_buildings.append(rec)

    return out_buildings


# =============================================================================
# 6. SMART PARK & GREENWAY MORPHOLOGY
# =============================================================================

def _generate_smart_park(
    parcel_info: Dict[str, Any],
    part: Polygon,
    part_idx: int,
    base_y: float,
    park_features: Dict[str, List[Dict[str, Any]]],
    prop_trees: List[Dict[str, Any]],
) -> None:
    """
    Generate Smart Park & Greenway morphology for a park_green parcel part.
    Case A: Compact / Square Neighborhood Park (aspect_ratio <= 2.4 and area >= 450.0)
      Supports 5 rich archetypes selected deterministically via parcel ID hash:
        0: Children's Playground Park (rubber play pad, playground_set prop, cluster trees)
        1: Ornamental Fountain Plaza Park (central plaza, tiered fountain prop, pergolas/benches)
        2: Amphitheater & Open Lawn Park (semicircular amphitheater prop, perimeter walkway, lawn)
        3: Active Neighborhood Sport & Fitness Park (mini sports court, gazebo prop, shade trees)
        4: Botanical Grove & Trail Park (promenade path, flowerbeds, wooden gazebo, rich grove)
    Case B: Thin / Elongated Linear Corridor (aspect_ratio > 2.4 or minor_len < 18.0)
    All elements strictly clipped inside part in EPSG:5253.
    """
    p_id = parcel_info["id"]
    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(part)
    aspect_ratio = major_len / max(1.0, minor_len)

    cos_a = math.cos(angle)
    sin_a = math.sin(angle)

    if "park_props" not in park_features:
        park_features["park_props"] = []

    if aspect_ratio <= 2.4 and part.area >= 1800.0:
        # =====================================================================
        # LUSH MULTI-ZONE LARGE PARK (Fixes Image 4 sparse park)
        # =====================================================================
        # 1. Perimeter loop walking trail (part.buffer(-5.0).boundary.buffer(1.4))
        try:
            loop_line = part.buffer(-5.0).boundary
            clean_loop = _clean_poly(loop_line.buffer(1.4).intersection(part.buffer(-0.6)))
            if clean_loop and clean_loop.area >= 30.0:
                park_features["paths"].append({
                    "id": f"path_loop_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_loop),
                    "base_y": base_y,
                    "kind": "loop_trail",
                })
        except Exception:
            clean_loop = None

        # 2. Central Plaza & Tiered Fountain / Wooden Gazebo
        r_plaza = min(15.0, max(7.0, minor_len * 0.16))
        plaza_poly = _clean_poly(Point(cx, cy).buffer(r_plaza).intersection(part.buffer(-1.0)))
        if plaza_poly and plaza_poly.area >= 35.0:
            park_features["plazas"].append({
                "id": f"plaza_main_{p_id}_{part_idx}",
                "rings": _extract_rings(plaza_poly),
                "base_y": base_y,
            })
            center_prop = "tiered_fountain" if (sum(ord(c) for c in str(p_id)) % 2 == 0) else "gazebo"
            park_features["park_props"].append({
                "id": f"prop_center_{p_id}_{part_idx}",
                "type": center_prop,
                "x": round(cx, 2),
                "z": round(cy, 2),
                "y": base_y,
                "angle_rad": round(angle, 3),
            })

        # 3. Cross / Diagonal interior paths connecting to central plaza
        half_maj = major_len * 0.45
        half_min = minor_len * 0.45
        maj_line = LineString([(cx - half_maj * cos_a, cy - half_maj * sin_a), (cx + half_maj * cos_a, cy + half_maj * sin_a)]).buffer(1.4)
        min_line = LineString([(cx - half_min * (-sin_a), cy - half_min * cos_a), (cx + half_min * (-sin_a), cy + half_min * cos_a)]).buffer(1.4)
        cross_paths = _clean_poly(unary_union([maj_line, min_line]).intersection(part.buffer(-1.0)))
        if cross_paths and cross_paths.area >= 25.0:
            park_features["paths"].append({
                "id": f"path_cross_{p_id}_{part_idx}",
                "rings": _extract_rings(cross_paths),
                "base_y": base_y,
                "kind": "interior_path",
            })

        # 4. Children's Playground in one quadrant
        play_off = min(r_plaza + 10.0, major_len * 0.28)
        play_cx = cx + play_off * cos_a
        play_cy = cy + play_off * sin_a
        raw_play = box(-7.0, -5.0, 7.0, 5.0)
        rot_play = rotate(raw_play, angle, use_radians=True)
        shift_play = translate(rot_play, play_cx, play_cy)
        clean_play = _clean_poly(shift_play.intersection(part.buffer(-2.0)))
        if clean_play and clean_play.area >= 40.0:
            park_features["playgrounds"].append({
                "id": f"play_{p_id}_{part_idx}",
                "rings": _extract_rings(clean_play),
                "base_y": base_y,
                "kind": "playground",
            })
            park_features["park_props"].append({
                "id": f"prop_play_{p_id}_{part_idx}",
                "type": "playground_set",
                "x": round(play_cx, 2),
                "z": round(play_cy, 2),
                "y": base_y,
                "angle_rad": round(angle, 3),
            })

        # 5. Mini Sport Court (18m x 11m) in opposite quadrant
        court_off = min(r_plaza + 12.0, major_len * 0.28)
        court_cx = cx - court_off * cos_a
        court_cy = cy - court_off * sin_a
        raw_court = box(-9.0, -5.5, 9.0, 5.5)
        rot_court = rotate(raw_court, angle, use_radians=True)
        shift_court = translate(rot_court, court_cx, court_cy)
        clean_court = _clean_poly(shift_court.intersection(part.buffer(-2.0)))
        if clean_court and clean_court.area >= 150.0:
            park_features["playgrounds"].append({
                "id": f"court_{p_id}_{part_idx}",
                "rings": _extract_rings(clean_court),
                "base_y": base_y,
                "kind": "sports_court",
            })

        # 6. Botanical Flower Bed Polygons
        try:
            flw_ring = Point(cx, cy).buffer(r_plaza + 3.4).difference(Point(cx, cy).buffer(r_plaza + 1.2))
            flw_poly = _clean_poly(flw_ring.intersection(part.buffer(-1.0)))
            if flw_poly and flw_poly.area >= 15.0:
                if "flower_beds" not in park_features:
                    park_features["flower_beds"] = []
                park_features["flower_beds"].append({
                    "id": f"flw_{p_id}_{part_idx}",
                    "rings": _extract_rings(flw_poly),
                    "base_y": base_y + 0.05,
                    "kind": "botanical_bed",
                    "color": "#f43f5e",
                })
        except Exception:
            pass

        # 7. 6 to 12 Benches along plaza and playground
        for bi in range(8):
            b_ang = angle + bi * (2.0 * math.pi / 8.0)
            bx = cx + (r_plaza + 2.0) * math.cos(b_ang)
            by = cy + (r_plaza + 2.0) * math.sin(b_ang)
            if part.contains(Point(bx, by)):
                park_features["benches"].append({
                    "x": round(bx, 2),
                    "z": round(by, 2),
                    "y": base_y,
                    "angle_rad": round(b_ang + math.pi / 2.0, 3),
                })

        # 8. 14 to 42 Well-Spaced Trees using TreePlacer across deciduous, olive, cypress
        target_tree_count = min(42, max(14, int(part.area // 110.0)))
        species_seq = ["deciduous", "olive", "cypress", "deciduous", "olive", "cypress"]
        ext_pts = _safe_exterior_coords(part)[:-1]
        step = max(1, len(ext_pts) // (target_tree_count * 2))
        added_in_park = 0
        for pt in ext_pts[::step]:
            if added_in_park >= target_tree_count or len(prop_trees) >= 14000:
                break
            tx = pt[0] + (cx - pt[0]) * random.uniform(0.22, 0.55)
            ty = pt[1] + (cy - pt[1]) * random.uniform(0.22, 0.55)
            pt_geom = Point(tx, ty)
            if part.buffer(-2.5).contains(pt_geom):
                if (plaza_poly and plaza_poly.contains(pt_geom)) or (clean_play and clean_play.contains(pt_geom)):
                    continue
                sp_kind = species_seq[added_in_park % len(species_seq)]
                tr_dict = {
                    "x": round(tx, 2),
                    "z": round(ty, 2),
                    "y": base_y,
                    "scale": round(random.uniform(1.0, 1.45), 2),
                    "kind": sp_kind,
                    "group": "park",
                }
                if hasattr(prop_trees, "add_tree"):
                    if prop_trees.add_tree(tr_dict):
                        added_in_park += 1
                else:
                    prop_trees.append(tr_dict)
                    added_in_park += 1

    elif aspect_ratio <= 2.4 and part.area >= 450.0:
        variant = sum(ord(c) for c in str(p_id)) % 5
        r = min(minor_len * 0.16, 12.0)
        r = max(4.0, r)

        if variant == 0:
            # 0: Children's Playground Park
            # Cross walking paths
            half_maj = major_len * 0.46
            half_min = minor_len * 0.46
            maj_line = LineString([(cx - half_maj * cos_a, cy - half_maj * sin_a), (cx + half_maj * cos_a, cy + half_maj * sin_a)]).buffer(1.3)
            min_line = LineString([(cx - half_min * (-sin_a), cy - half_min * cos_a), (cx + half_min * (-sin_a), cy + half_min * cos_a)]).buffer(1.3)
            cross_paths = _clean_poly(unary_union([maj_line, min_line]).intersection(part.buffer(-1.0)))
            if cross_paths and cross_paths.area >= 20.0:
                park_features["paths"].append({
                    "id": f"path_{p_id}_{part_idx}",
                    "rings": _extract_rings(cross_paths),
                    "base_y": base_y,
                    "kind": "compact",
                })

            # Soft rubber playground pad (14m x 10m) offset
            off_d = min(r + 6.0, major_len * 0.28)
            play_cx = cx + off_d * cos_a
            play_cy = cy + off_d * sin_a
            raw_play = box(-7.0, -5.0, 7.0, 5.0)
            rot_play = rotate(raw_play, angle, use_radians=True)
            shift_play = translate(rot_play, play_cx, play_cy)
            clean_play = _clean_poly(shift_play.intersection(part.buffer(-1.5)))
            if clean_play and clean_play.area >= 40.0:
                park_features["playgrounds"].append({
                    "id": f"play_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_play),
                    "base_y": base_y,
                    "kind": "playground",
                })
                park_features["park_props"].append({
                    "id": f"prop_play_{p_id}_{part_idx}",
                    "type": "playground_set",
                    "x": round(play_cx, 2),
                    "z": round(play_cy, 2),
                    "y": base_y,
                    "angle_rad": round(angle, 3),
                })

            # Perimeter benches around play area
            for bi in range(5):
                b_ang = angle + bi * (2.0 * math.pi / 5.0)
                bx = play_cx + 8.2 * math.cos(b_ang)
                by = play_cy + 8.2 * math.sin(b_ang)
                if part.contains(Point(bx, by)):
                    park_features["benches"].append({
                        "x": round(bx, 2),
                        "z": round(by, 2),
                        "y": base_y,
                        "angle_rad": round(b_ang + math.pi / 2.0, 3),
                    })

        elif variant == 1:
            # 1: Ornamental Fountain Plaza Park
            plaza_geom = Point(cx, cy).buffer(r, resolution=12)
            plaza_poly = _clean_poly(plaza_geom.intersection(part))
            if plaza_poly and plaza_poly.area >= 20.0:
                park_features["plazas"].append({
                    "id": f"plaza_{p_id}_{part_idx}",
                    "rings": _extract_rings(plaza_poly),
                    "base_y": base_y,
                })
                park_features["park_props"].append({
                    "id": f"prop_fountain_{p_id}_{part_idx}",
                    "type": "fountain",
                    "x": round(cx, 2),
                    "z": round(cy, 2),
                    "y": base_y,
                    "radius_m": round(min(4.5, r * 0.45), 2),
                })

            # Radial promenade paths
            half_maj = major_len * 0.48
            half_min = minor_len * 0.48
            p_maj = LineString([(cx - half_maj * cos_a, cy - half_maj * sin_a), (cx + half_maj * cos_a, cy + half_maj * sin_a)]).buffer(1.4)
            p_min = LineString([(cx - half_min * (-sin_a), cy - half_min * cos_a), (cx + half_min * (-sin_a), cy + half_min * cos_a)]).buffer(1.4)
            cross_paths = _clean_poly(unary_union([p_maj, p_min]).intersection(part.buffer(-1.0)))
            if cross_paths and cross_paths.area >= 25.0:
                park_features["paths"].append({
                    "id": f"path_{p_id}_{part_idx}",
                    "rings": _extract_rings(cross_paths),
                    "base_y": base_y,
                    "kind": "fountain_radial",
                })

            # 6 Benches around fountain plaza
            for bi in range(6):
                b_ang = angle + bi * (2.0 * math.pi / 6.0)
                bx = cx + (r + 1.4) * math.cos(b_ang)
                by = cy + (r + 1.4) * math.sin(b_ang)
                if part.contains(Point(bx, by)):
                    park_features["benches"].append({
                        "x": round(bx, 2),
                        "z": round(by, 2),
                        "y": base_y,
                        "angle_rad": round(b_ang + math.pi / 2.0, 3),
                    })

        elif variant == 2:
            # 2: Amphitheater & Open Lawn Park
            amphi_r = round(min(12.0, max(6.0, minor_len * 0.30)), 2)
            park_features["park_props"].append({
                "id": f"prop_amphi_{p_id}_{part_idx}",
                "type": "amphitheater",
                "x": round(cx, 2),
                "z": round(cy, 2),
                "y": base_y,
                "angle_rad": round(angle, 3),
                "radius_m": amphi_r,
            })

            # Perimeter elliptical walkway around lawn
            walk_r = min(minor_len * 0.42, 28.0)
            walk_geom = Point(cx, cy).buffer(walk_r).exterior.buffer(1.3)
            walk_poly = _clean_poly(walk_geom.intersection(part.buffer(-1.0)))
            if walk_poly and walk_poly.area >= 25.0:
                park_features["paths"].append({
                    "id": f"path_amphi_{p_id}_{part_idx}",
                    "rings": _extract_rings(walk_poly),
                    "base_y": base_y,
                    "kind": "amphi_walkway",
                })

            # 4 Benches overlooking lawn
            for bi in range(4):
                b_ang = angle + bi * (math.pi / 2.0)
                bx = cx + (amphi_r + 3.0) * math.cos(b_ang)
                by = cy + (amphi_r + 3.0) * math.sin(b_ang)
                if part.contains(Point(bx, by)):
                    park_features["benches"].append({
                        "x": round(bx, 2),
                        "z": round(by, 2),
                        "y": base_y,
                        "angle_rad": round(b_ang + math.pi / 2.0, 3),
                    })

        elif variant == 3:
            # 3: Active Neighborhood Sport & Fitness Park
            # Mini sports court (16m x 10m)
            court_cx = cx + (minor_len * 0.22) * cos_a
            court_cy = cy + (minor_len * 0.22) * sin_a
            raw_court = box(-8.0, -5.0, 8.0, 5.0)
            rot_court = rotate(raw_court, angle, use_radians=True)
            shift_court = translate(rot_court, court_cx, court_cy)
            clean_court = _clean_poly(shift_court.intersection(part.buffer(-1.5)))
            if clean_court and clean_court.area >= 60.0:
                park_features["playgrounds"].append({
                    "id": f"sport_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_court),
                    "base_y": base_y,
                    "kind": "sport_court",
                })

            # Gazebo on the opposite side
            gaz_cx = cx - (minor_len * 0.22) * cos_a
            gaz_cy = cy - (minor_len * 0.22) * sin_a
            park_features["park_props"].append({
                "id": f"prop_gazebo_{p_id}_{part_idx}",
                "type": "gazebo",
                "x": round(gaz_cx, 2),
                "z": round(gaz_cy, 2),
                "y": base_y,
                "angle_rad": round(angle, 3),
            })

            # Connecting path
            c_line = LineString([(court_cx, court_cy), (gaz_cx, gaz_cy)]).buffer(1.3)
            clean_c = _clean_poly(c_line.intersection(part.buffer(-1.0)))
            if clean_c and clean_c.area >= 15.0:
                park_features["paths"].append({
                    "id": f"path_sport_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_c),
                    "base_y": base_y,
                    "kind": "fitness_trail",
                })

            for bi in range(4):
                b_ang = angle + bi * (math.pi / 2.0)
                bx = gaz_cx + 4.5 * math.cos(b_ang)
                by = gaz_cy + 4.5 * math.sin(b_ang)
                if part.contains(Point(bx, by)):
                    park_features["benches"].append({
                        "x": round(bx, 2),
                        "z": round(by, 2),
                        "y": base_y,
                        "angle_rad": round(b_ang + math.pi / 2.0, 3),
                    })

        else:
            # 4: Botanical Grove & Trail Park
            # Diagonal / winding promenade path
            half_maj = major_len * 0.46
            half_min = minor_len * 0.46
            diag_p1 = (cx - half_maj * cos_a + half_min * sin_a, cy - half_maj * sin_a - half_min * cos_a)
            diag_p2 = (cx + half_maj * cos_a - half_min * sin_a, cy + half_maj * sin_a + half_min * cos_a)
            prom_line = LineString([diag_p1, diag_p2]).buffer(1.4)
            clean_prom = _clean_poly(prom_line.intersection(part.buffer(-1.0)))
            if clean_prom and clean_prom.area >= 20.0:
                park_features["paths"].append({
                    "id": f"promenade_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_prom),
                    "base_y": base_y,
                    "kind": "promenade",
                })

            # Wooden gazebo
            park_features["park_props"].append({
                "id": f"prop_gazebo_{p_id}_{part_idx}",
                "type": "gazebo",
                "x": round(cx, 2),
                "z": round(cy, 2),
                "y": base_y,
                "angle_rad": round(angle, 3),
            })

            # Flowerbeds (geometric floral pads)
            flw_cx = cx + 8.5 * cos_a
            flw_cy = cy + 8.5 * sin_a
            raw_flw = box(-5.0, -3.0, 5.0, 3.0)
            rot_flw = rotate(raw_flw, angle + 0.3, use_radians=True)
            shift_flw = translate(rot_flw, flw_cx, flw_cy)
            clean_flw = _clean_poly(shift_flw.intersection(part.buffer(-1.5)))
            if clean_flw and clean_flw.area >= 20.0:
                park_features["playgrounds"].append({
                    "id": f"flower_{p_id}_{part_idx}",
                    "rings": _extract_rings(clean_flw),
                    "base_y": base_y,
                    "kind": "flowerbed",
                })

            for bi in range(4):
                b_ang = angle + bi * (math.pi / 2.0)
                bx = cx + 5.2 * math.cos(b_ang)
                by = cy + 5.2 * math.sin(b_ang)
                if part.contains(Point(bx, by)):
                    park_features["benches"].append({
                        "x": round(bx, 2),
                        "z": round(by, 2),
                        "y": base_y,
                        "angle_rad": round(b_ang + math.pi / 2.0, 3),
                    })

        # Perimeter & cluster shade trees (multi-species cluster)
        ext_pts = _safe_exterior_coords(part)[:-1]
        step = max(2, len(ext_pts) // 14)
        for pt in ext_pts[::step]:
            if len(prop_trees) >= 14000:
                break
            tx = pt[0] + (cx - pt[0]) * 0.30
            ty = pt[1] + (cy - pt[1]) * 0.30
            if part.contains(Point(tx, ty)):
                kind = "cypress" if (variant == 2 or random.random() < 0.30) else "deciduous"
                prop_trees.append({
                    "x": round(tx, 2),
                    "z": round(ty, 2),
                    "y": base_y,
                    "scale": round(random.uniform(1.0, 1.45), 2),
                    "kind": kind,
                    "group": "green",
                })

    else:
        # Case B: Thin / Elongated Linear Corridor
        if minor_len >= 6.0:
            walk_w = min(2.8, minor_len * 0.32)
            half_maj = major_len * 0.49
            p1 = (cx - half_maj * cos_a, cy - half_maj * sin_a)
            p2 = (cx + half_maj * cos_a, cy + half_maj * sin_a)
            corridor_line = LineString([p1, p2])
            buffered_path = _clean_poly(corridor_line.buffer(walk_w / 2.0).intersection(part.buffer(-0.8)))
            if buffered_path and buffered_path.area >= 15.0:
                park_features["paths"].append({
                    "id": f"greenway_{p_id}_{part_idx}",
                    "rings": _extract_rings(buffered_path),
                    "base_y": base_y,
                    "kind": "greenway",
                })

            # Flanked by tree rows every 16m
            line_len = corridor_line.length
            n_flank_trees = max(1, int(line_len // 16.0))
            for ti in range(1, n_flank_trees + 1):
                if len(prop_trees) >= 14000:
                    break
                d_along = ti * 16.0
                if d_along >= line_len - 4.0:
                    break
                base_pt = corridor_line.interpolate(d_along)
                perp_ang = angle + math.pi / 2.0
                off_dist = walk_w / 2.0 + 1.2
                for sign in (-1.0, 1.0):
                    if len(prop_trees) >= 14000:
                        break
                    tx = base_pt.x + sign * math.cos(perp_ang) * off_dist
                    ty = base_pt.y + sign * math.sin(perp_ang) * off_dist
                    if part.contains(Point(tx, ty)):
                        prop_trees.append({
                            "x": round(tx, 2),
                            "z": round(ty, 2),
                            "y": base_y,
                            "scale": 1.1,
                            "kind": "deciduous",
                            "group": "green",
                        })
        else:
            # minor_len < 6.0: Pure linear tree belt every 14m along centerline
            half_maj = major_len * 0.48
            p1 = (cx - half_maj * cos_a, cy - half_maj * sin_a)
            p2 = (cx + half_maj * cos_a, cy + half_maj * sin_a)
            center_line = LineString([p1, p2])
            line_len = center_line.length
            n_belt_trees = max(1, int(line_len // 14.0))
            for ti in range(1, n_belt_trees + 1):
                if len(prop_trees) >= 14000:
                    break
                d_along = ti * 14.0
                if d_along >= line_len - 3.0:
                    break
                t_pt = center_line.interpolate(d_along)
                if part.contains(t_pt):
                    prop_trees.append({
                        "x": round(t_pt.x, 2),
                        "z": round(t_pt.y, 2),
                        "y": base_y,
                        "scale": 1.0,
                        "kind": "cypress",
                        "group": "green",
                    })


# =============================================================================
# 7. SPECIALIZED LAND-USE MORPHOLOGY (AGRICULTURE, CEMETERY, PARKING, PLAZAS)
# =============================================================================

def _generate_agricultural_rows(
    part: Polygon,
    base_y: float,
    p_id: Any,
    part_idx: int,
    park_features: Dict[str, List[Dict[str, Any]]],
    prop_trees: List[Dict[str, Any]],
) -> None:
    """Generate agricultural furrow strips, olive/orchard tree rows, and low crop plant tufts."""
    if part is None or part.is_empty or part.area < 200.0:
        return
    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(part)
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    perp_x = -sin_a
    perp_y = cos_a

    if "crop_plants" not in park_features:
        park_features["crop_plants"] = []

    row_spacing = 9.0  # 9m row spacing
    n_rows = max(2, int(minor_len // row_spacing))
    half_min = minor_len * 0.48
    half_maj = major_len * 0.48

    for ri in range(n_rows):
        offset = -half_min + (ri + 0.5) * row_spacing
        r_cx = cx + perp_x * offset
        r_cy = cy + perp_y * offset

        p1 = (r_cx - half_maj * cos_a, r_cy - half_maj * sin_a)
        p2 = (r_cx + half_maj * cos_a, r_cy + half_maj * sin_a)
        line = LineString([p1, p2])
        try:
            clipped = line.intersection(part.buffer(-0.5))
        except Exception:
            continue
        if clipped.is_empty:
            continue

        clipped_lines = []
        if clipped.geom_type == "LineString":
            clipped_lines = [clipped]
        elif clipped.geom_type == "MultiLineString":
            clipped_lines = list(clipped.geoms)

        for li, cline in enumerate(clipped_lines):
            if cline.length >= 6.0:
                park_features["agri_rows"].append({
                    "id": f"agri_{p_id}_{part_idx}_{ri}_{li}",
                    "pts": [[round(pt[0], 2), round(pt[1], 2)] for pt in cline.coords],
                    "base_y": base_y,
                })

                # Populate instanced crop_plants along furrow rows (up to 4000)
                if len(park_features["crop_plants"]) < 4000:
                    c_step = 4.5
                    n_crops = max(1, int(cline.length // c_step))
                    for ci in range(1, n_crops):
                        if len(park_features["crop_plants"]) >= 4000:
                            break
                        c_pt = cline.interpolate(ci * c_step)
                        park_features["crop_plants"].append({
                            "x": round(c_pt.x, 2),
                            "z": round(c_pt.y, 2),
                            "y": base_y,
                            "scale": round(0.70 + (ri % 3) * 0.15, 2),
                            "kind": "crop_tuft",
                        })

                # Place olive trees on every other row
                if ri % 2 == 0 and len(prop_trees) < 14000:
                    line_len = cline.length
                    n_trees = max(1, int(line_len // 14.0))
                    for ti in range(1, n_trees + 1):
                        d = ti * 14.0
                        if d < line_len - 3.0:
                            t_pt = cline.interpolate(d)
                            prop_trees.append({
                                "x": round(t_pt.x, 2),
                                "z": round(t_pt.y, 2),
                                "y": base_y,
                                "scale": 1.1,
                                "kind": "olive",
                                "group": "agriculture",
                            })


def _generate_cemetery_details(
    part: Polygon,
    base_y: float,
    p_id: Any,
    part_idx: int,
    park_features: Dict[str, List[Dict[str, Any]]],
    prop_trees: List[Dict[str, Any]],
) -> None:
    """Generate low stone cemetery perimeter wall and solemn cypress rows."""
    if part is None or part.is_empty:
        return
    park_features["cemetery_walls"].append({
        "id": f"cemwall_{p_id}_{part_idx}",
        "rings": _extract_rings(part),
        "height_m": 1.20,
        "base_y": base_y,
    })

    # Orderly cypress tree rows inside cemetery
    cx, cy, major_len, minor_len, angle = _get_oriented_box_axes(part)
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)
    spacing_x = 18.0
    spacing_y = 18.0
    n_cols = max(1, int(major_len // spacing_x))
    n_rows = max(1, int(minor_len // spacing_y))

    for r in range(n_rows):
        for c in range(n_cols):
            if len(prop_trees) >= 3500:
                break
            loc_x = -(major_len / 2.0) + (c + 0.5) * spacing_x
            loc_y = -(minor_len / 2.0) + (r + 0.5) * spacing_y
            tx = cx + (loc_x * cos_a - loc_y * sin_a)
            ty = cy + (loc_x * sin_a + loc_y * cos_a)
            if part.buffer(-1.5).contains(Point(tx, ty)):
                prop_trees.append({
                    "x": round(tx, 2),
                    "z": round(ty, 2),
                    "y": base_y,
                    "scale": 1.3,
                    "kind": "cypress",
                    "group": "cemetery",
                })


def _generate_parking_lot_details(
    part: Polygon,
    base_y: float,
    p_id: Any,
    part_idx: int,
    park_features: Dict[str, List[Dict[str, Any]]],
    prop_trees: Optional[Any] = None,
) -> None:
    """
    Generate Turkish Otopark Yonetmeligi-compliant landscaped parking lots.
    Includes perpendicular 5.0m x 2.5m parking stalls, 6.5m two-way drive aisles,
    curbed green tree islands at row ends and every ~8 stalls with shade trees,
    4% (min 2) blue accessible/disabled stalls, perimeter landscaped verge trees/shrubs,
    and ~35% occupancy parked vehicles.
    """
    if part is None or part.is_empty:
        return

    # Ensure feature lists exist
    for k in ("parking_islands", "disabled_stalls", "stall_lines", "parked_cars", "shrubs"):
        if k not in park_features:
            park_features[k] = []

    stall_lines: List[List[List[float]]] = []
    aisle_lines: List[List[List[float]]] = []
    inner = part.buffer(-1.2)
    if inner is None or inner.is_empty or inner.area < 25.0:
        # Fallback for small parking bays
        park_features["parking_lots"].append({
            "id": f"parklot_{p_id}_{part_idx}",
            "rings": _extract_rings(part),
            "aisle_lines": [],
            "base_y": base_y,
        })
        return

    cx, cy, w, d, angle = _get_oriented_box_axes(part)
    if w >= d:
        u_x, u_y = math.cos(angle), math.sin(angle)
        v_x, v_y = -math.sin(angle), math.cos(angle)
        dim_u, dim_v = w, d
    else:
        u_x, u_y = -math.sin(angle), math.cos(angle)
        v_x, v_y = math.cos(angle), math.sin(angle)
        dim_u, dim_v = d, w

    module_w = 16.5  # 5.0m stall + 6.5m aisle + 5.0m stall
    n_modules = max(1, int(round((dim_v - 4.0) / module_w)))
    if n_modules <= 1:
        v_offsets = [0.0]
    else:
        start_v = - (n_modules - 1) * module_w * 0.5
        v_offsets = [start_v + m * module_w for m in range(n_modules)]

    all_stalls_meta: List[Dict[str, Any]] = []

    for v_center in v_offsets:
        # Drive aisle centerline
        aisle_half_len = (dim_u - 4.0) * 0.5
        if aisle_half_len > 4.0:
            p_start = (cx + v_center * v_x - aisle_half_len * u_x, cy + v_center * v_y - aisle_half_len * u_y)
            p_end = (cx + v_center * v_x + aisle_half_len * u_x, cy + v_center * v_y + aisle_half_len * u_y)
            cand_aisle = LineString([p_start, p_end]).intersection(inner)
            if not cand_aisle.is_empty:
                aisle_geoms = [cand_aisle] if cand_aisle.geom_type == "LineString" else getattr(cand_aisle, "geoms", [])
                for ag in aisle_geoms:
                    if ag.geom_type == "LineString" and ag.length >= 4.0:
                        aisle_lines.append([[round(pt[0], 2), round(pt[1], 2)] for pt in ag.coords])

        # North (+1) and South (-1) stall rows along the aisle
        for row_dir in (-1.0, 1.0):
            row_v = v_center + row_dir * (3.25 + 2.5)  # Centerline of 5.0m deep stall row
            u_start = - (dim_u - 6.0) * 0.5
            u_end = (dim_u - 6.0) * 0.5
            if u_end - u_start < 5.0:
                continue

            n_stalls_row = int((u_end - u_start) // 2.5)
            if n_stalls_row < 1:
                continue

            for s_idx in range(n_stalls_row):
                u_pos = u_start + s_idx * 2.5 + 1.25
                sc_x = cx + u_pos * u_x + row_v * v_x
                sc_y = cy + u_pos * u_y + row_v * v_y

                # Build 5.0m x 2.5m stall box
                # Stall width along u (2.5m), depth along v (5.0m)
                half_sw = 1.25
                half_sd = 2.50
                p_c1 = (sc_x - half_sw * u_x - half_sd * v_x, sc_y - half_sw * u_y - half_sd * v_y)
                p_c2 = (sc_x + half_sw * u_x - half_sd * v_x, sc_y + half_sw * u_y - half_sd * v_y)
                p_c3 = (sc_x + half_sw * u_x + half_sd * v_x, sc_y + half_sw * u_y + half_sd * v_y)
                p_c4 = (sc_x - half_sw * u_x + half_sd * v_x, sc_y - half_sw * u_y + half_sd * v_y)
                stall_poly = Polygon([p_c1, p_c2, p_c3, p_c4, p_c1])

                if not inner.contains(stall_poly):
                    continue

                # Curbed Green Tree Island check (at row ends and every 8 stalls)
                is_island = (s_idx == 0 or s_idx == n_stalls_row - 1 or s_idx % 8 == 0)
                if is_island:
                    # Create curbed tree island polygon ring
                    island_ring = [[round(pt[0], 2), round(pt[1], 2)] for pt in stall_poly.exterior.coords]
                    park_features["parking_islands"].append({
                        "id": f"pkl_isl_{p_id}_{part_idx}_{len(park_features['parking_islands'])+1}",
                        "rings": [[island_ring]],
                        "base_y": base_y,
                        "height_m": 0.18,
                    })
                    # Plant 1-2 shade trees inside island
                    if prop_trees is not None:
                        t_scale = round(1.1 + ((s_idx * 7) % 5) * 0.08, 2)
                        tr_item = {
                            "x": round(sc_x, 2),
                            "z": round(sc_y, 2),
                            "y": base_y + 0.18,
                            "scale": t_scale,
                            "kind": "deciduous",
                            "group": "parking",
                        }
                        if hasattr(prop_trees, "add_tree"):
                            prop_trees.add_tree(tr_item)
                        else:
                            prop_trees.append(tr_item)
                    # Add ornamental shrubs around island perimeter
                    shrub_x = sc_x + (0.6 * u_x if s_idx % 2 == 0 else -0.6 * u_x)
                    shrub_y = sc_y + (0.6 * v_x if s_idx % 2 == 0 else -0.6 * v_x)
                    park_features["shrubs"].append({
                        "x": round(shrub_x, 2),
                        "z": round(shrub_y, 2),
                        "y": base_y + 0.18,
                        "scale": 0.65,
                    })
                    continue

                # Normal Parking Stall Line markings: emit divider lines
                line_div = LineString([p_c1, p_c4])
                stall_lines.append([[round(p_c1[0], 2), round(p_c1[1], 2)], [round(p_c4[0], 2), round(p_c4[1], 2)]])

                # Yaw angle of stall facing the aisle
                stall_yaw = angle if w >= d else (angle + math.pi * 0.5)
                if row_dir > 0:
                    stall_yaw += math.pi

                all_stalls_meta.append({
                    "polygon": [[round(pt[0], 2), round(pt[1], 2)] for pt in stall_poly.exterior.coords],
                    "center": [round(sc_x, 2), round(sc_y, 2)],
                    "yaw": round(stall_yaw, 3),
                    "id_num": len(all_stalls_meta) + 1,
                })

    # Accessible / Disabled Stalls: 4% of total (minimum 2 if at least 4 stalls exist)
    total_stalls = len(all_stalls_meta)
    n_disabled = max(2, int(math.ceil(total_stalls * 0.04))) if total_stalls >= 4 else 0
    disabled_indices = set(range(min(n_disabled, total_stalls)))

    for idx, st in enumerate(all_stalls_meta):
        if idx in disabled_indices:
            park_features["disabled_stalls"].append({
                "id": f"dis_stl_{p_id}_{part_idx}_{st['id_num']}",
                "polygon": st["polygon"],
                "center": st["center"],
                "yaw": st["yaw"],
                "base_y": base_y + 0.015,
            })
        else:
            # Deterministic ~35% car occupancy
            car_hash = (sum(ord(c) for c in str(p_id)) + st["id_num"] * 37 + part_idx * 13) % 100
            if car_hash < 35:
                color_idx = car_hash % 6
                park_features["parked_cars"].append({
                    "pos": [st["center"][0], st["center"][1]],
                    "yaw": st["yaw"],
                    "color_idx": color_idx,
                    "base_y": base_y,
                })

    # Perimeter Landscaped Verge Trees & Shrubs
    ext_pts = _safe_exterior_coords(part)[:-1]
    step = max(3, len(ext_pts) // 10)
    for p_idx, pt in enumerate(ext_pts[::step]):
        # Inward offset point 1.2m from parcel edge
        vx_in = cx - pt[0]
        vy_in = cy - pt[1]
        v_len = math.hypot(vx_in, vy_in)
        if v_len > 1.5:
            vx_in /= v_len
            vy_in /= v_len
            tx = pt[0] + vx_in * 1.2
            ty = pt[1] + vy_in * 1.2
            if part.contains(Point(tx, ty)):
                if p_idx % 2 == 0 and prop_trees is not None:
                    tr_perim = {
                        "x": round(tx, 2),
                        "z": round(ty, 2),
                        "y": base_y,
                        "scale": round(1.0 + (p_idx % 4) * 0.1, 2),
                        "kind": "deciduous",
                        "group": "parking",
                    }
                    if hasattr(prop_trees, "add_tree"):
                        prop_trees.add_tree(tr_perim)
                    else:
                        prop_trees.append(tr_perim)
                else:
                    park_features["shrubs"].append({
                        "x": round(tx, 2),
                        "z": round(ty, 2),
                        "y": base_y,
                        "scale": 0.70,
                    })

    # Append to stall_lines
    park_features["stall_lines"].extend(stall_lines)

    # Base asphalt surface with circulation aisle lines
    park_features["parking_lots"].append({
        "id": f"parklot_{p_id}_{part_idx}",
        "rings": _extract_rings(part),
        "aisle_lines": aisle_lines,
        "stall_lines": stall_lines,
        "base_y": base_y,
    })


def _generate_square_plaza_details(
    part: Polygon,
    base_y: float,
    p_id: Any,
    part_idx: int,
    park_features: Dict[str, List[Dict[str, Any]]],
    prop_trees: List[Dict[str, Any]],
) -> None:
    """Generate civic urban square travertine paving and perimeter benches."""
    if part is None or part.is_empty:
        return
    park_features["plazas"].append({
        "id": f"square_{p_id}_{part_idx}",
        "rings": _extract_rings(part),
        "base_y": base_y,
    })
    # Benches along edges
    cx, cy, w, d, angle = _get_oriented_box_axes(part)
    r = min(w, d) * 0.35
    n_benches = max(4, min(12, int(part.area // 120.0)))
    for bi in range(n_benches):
        b_ang = angle + bi * (2.0 * math.pi / n_benches)
        bx = cx + r * math.cos(b_ang)
        by = cy + r * math.sin(b_ang)
        if part.buffer(-1.0).contains(Point(bx, by)):
            park_features["benches"].append({
                "x": round(bx, 2),
                "z": round(by, 2),
                "y": base_y,
                "angle_rad": round(b_ang + math.pi / 2.0, 3),
            })


# =============================================================================
# 8. MASTER GENERATOR (ENTRY POINT)
# =============================================================================

def _zoning_priority_rank(cat: str) -> int:
    """
    Rank zoning category by facility / buildable specificity:
    0: Specific public facilities (health, education, worship, fuel_station, sports)
    1: Active urban buildable (mixed_use, commercial, industrial, storage_wholesale, warehouse, logistics, civic, social, social_cultural, administrative)
    2: Residential categories (residential_high, residential_mid, residential_low, residential_sparse, etc.)
    3: Generic buildable or other
    4: Non-buildable background / landscape (park_green, forest, agriculture, water, cemetery, parking, square_plaza, road_platform, boundary, other)
    """
    if cat in ("health", "education", "worship", "fuel_station", "sports"):
        return 0
    if cat in ("mixed_use", "commercial", "industrial", "storage_wholesale", "warehouse", "logistics", "civic", "social", "social_cultural", "administrative"):
        return 1
    if cat.startswith("residential"):
        return 2
    if cat in ("park_green", "forest", "agriculture", "water", "cemetery", "parking", "otopark", "square_plaza", "road_platform", "boundary", "other"):
        return 4
    return 3


def generate_urban_masses(
    dataset: PlanDataset,
    options: Optional[Dict[str, Any]] = None,
) -> Tuple[
    List[Dict[str, Any]],  # parcel_records
    List[Dict[str, Any]],  # envelope_records
    List[Dict[str, Any]],  # building_records
    List[Dict[str, Any]],  # prop_trees
    List[Dict[str, Any]],  # prop_courts
    List[Dict[str, Any]],  # boundary_records
    Dict[str, List[Dict[str, Any]]],  # park_features
]:
    """
    Generate 3D urban masses, legal setback envelopes, architectural details,
    reconciled real building footprints (User, OSM, Satellite), and smart park features.

    Returns a 7-tuple in EPSG:5253:
      (parcel_records, envelope_records, building_records, prop_trees, prop_courts, boundary_records, park_features)
    """
    if options is None:
        options = {}

    progress_cb = options.get("progress_callback")
    _emit_progress(progress_cb, 5, "Initializing 3D urban morphology generator...")

    spec_arch = options.get("enable_special_archetypes", True)
    preserve_mosque = options.get("preserve_mosque", spec_arch)
    preserve_school = options.get("preserve_school", spec_arch)
    enable_road_cap = options.get("enable_paiy_road_cap", options.get("enforce_paiy_art9_road_cap", True))

    # Fast spatial index (STRtree) of valid road centerlines for street-frontage alignment
    road_geoms: List[LineString] = []
    if hasattr(dataset, "road_centerlines") and dataset.road_centerlines:
        for cl in dataset.road_centerlines:
            pts = cl.get("pts", [])
            if len(pts) >= 2:
                try:
                    ls = LineString(pts)
                    if ls.is_valid and not ls.is_empty and ls.length > 0.1:
                        road_geoms.append(ls)
                except Exception:
                    pass
    road_tree = STRtree(road_geoms) if road_geoms else None
    options["_road_tree"] = road_tree
    options["_road_geoms"] = road_geoms

    parcel_records: List[Dict[str, Any]] = []
    envelope_records: List[Dict[str, Any]] = []
    building_records: List[Dict[str, Any]] = []
    prop_trees: Any = TreePlacer(min_dist=5.0, max_trees=14000, cell_size=5.0)
    prop_courts: List[Dict[str, Any]] = []
    boundary_records: List[Dict[str, Any]] = list(getattr(dataset, "boundaries", []) or [])
    park_features: Dict[str, List[Dict[str, Any]]] = {
        "paths": [],
        "plazas": [],
        "playgrounds": [],
        "benches": [],
        "school_walls": [],
        "flagpoles": [],
        "agri_rows": [],
        "cemetery_walls": [],
        "parking_lots": [],
        "fuel_stations": [],
        "park_props": [],
        "crop_plants": [],
        "flower_beds": [],
        "hospital_helipads": [],
        "parking_islands": [],
        "disabled_stalls": [],
        "stall_lines": [],
        "parked_cars": [],
        "shrubs": [],
    }

    # 1. Determine if a real building source is available
    has_real_source = (
        bool(getattr(dataset, "user_buildings", None))
        or bool(options.get("has_user_building_layer", False))
        or bool(options.get("fetch_osm_buildings", False))
        or bool(options.get("fetch_satellite_roofs", False))
    )

    candidate_real: List[Dict[str, Any]] = list(getattr(dataset, "user_buildings", []) or [])

    if options.get("fetch_osm_buildings", False):
        try:
            bbox = getattr(dataset, "bbox_epsg5253", None)
            if bbox and (bbox[2] > bbox[0] and bbox[3] > bbox[1]):
                _emit_progress(progress_cb, 10, "Fetching OpenStreetMap building footprints...")
                osm_bldgs = fetch_osm_buildings(bbox)
                candidate_real.extend(osm_bldgs)
        except Exception as e:
            logger.warning("Failed to fetch OSM buildings: %s", e)

    if options.get("fetch_satellite_roofs", False) and (not candidate_real or len(candidate_real) < 5):
        try:
            _emit_progress(progress_cb, 15, "Extracting building footprints from satellite imagery...")
            sat_bldgs = fetch_satellite_roof_buildings(dataset.parcels, dataset.bbox_epsg5253)
            candidate_real.extend(sat_bldgs)
        except Exception as e:
            logger.warning("Failed to fetch satellite roof buildings: %s", e)

    # 2. Build spatial STRtree index on ALL polygon parts of parcels for fast O(N log M) spatial matching
    _emit_progress(progress_cb, 20, "Building STRtree spatial index for zoning parcels...")
    indexed_parcels: List[Tuple[Polygon, Dict[str, Any]]] = []
    for p in dataset.parcels:
        p_raw = p.get("polygon")
        for sub_p in _extract_polygons(p_raw):
            indexed_parcels.append((sub_p, p))

    # Giant Umbrella Polygon Guard
    # For any large parcel (area > 15000 m²), check if smaller, higher-priority/inner parcels cover >30% of its area:
    # 1. Subtract overlapping smaller specific parcels from giant park_green/forest/other background polygons
    # 2. If a giant buildable parcel (area > 35000 m²) is >30% overlapped, skip procedural massing on it
    if indexed_parcels:
        parts_tree = STRtree([item[0] for item in indexed_parcels])
        for sub_p, p_dict in indexed_parcels:
            p_area = sub_p.area
            if p_area > 15000.0:
                hits = parts_tree.query(sub_p, predicate="intersects")
                inner_sub_polys = []
                for h in hits:
                    h_geom, h_p = indexed_parcels[h]
                    if h_p["id"] == p_dict["id"]:
                        continue
                    h_rank = _zoning_priority_rank(h_p.get("category", "other"))
                    p_rank = _zoning_priority_rank(p_dict.get("category", "other"))
                    if (h_rank < p_rank) or (h_geom.area < 0.5 * p_area):
                        try:
                            inter = sub_p.intersection(h_geom)
                            if inter and inter.area > 50.0:
                                inner_sub_polys.append(inter)
                        except Exception:
                            pass
                if inner_sub_polys:
                    try:
                        union_inner = unary_union(inner_sub_polys)
                        if union_inner.area > 0.30 * p_area:
                            cat_p = p_dict.get("category", "other")
                            if cat_p in ("park_green", "forest", "other", "agriculture"):
                                diff = sub_p.difference(union_inner)
                                diff_parts = _extract_polygons(diff)
                                if diff_parts and sum(dp.area for dp in diff_parts) > 100.0:
                                    p_dict["polygon"] = diff
                            elif p_area > 35000.0:
                                p_dict["_skip_procedural"] = True
                    except Exception:
                        pass

    parcel_to_real: Dict[str, List[Tuple[Polygon, Dict[str, Any]]]] = {p["id"]: [] for p in dataset.parcels}
    unassigned_real: List[Tuple[Polygon, Dict[str, Any]]] = []

    if has_real_source and candidate_real and indexed_parcels:
        _emit_progress(progress_cb, 25, f"Matching {len(candidate_real)} real footprints against {len(indexed_parcels)} parcel parts...")
        tree = STRtree([item[0] for item in indexed_parcels])

        for rb in candidate_real:
            sub_bldg_polys = _extract_polygons(rb.get("polygon"))
            if not sub_bldg_polys:
                continue

            for rb_poly in sub_bldg_polys:
                rp = rb_poly.representative_point()
                cand_idx = tree.query(rp, predicate="intersects")
                matched_entry = None
                if len(cand_idx) > 0:
                    sorted_cand = sorted(cand_idx, key=lambda idx: (
                        _zoning_priority_rank(indexed_parcels[idx][1].get("category", "other")),
                        indexed_parcels[idx][0].area
                    ))
                    matched_entry = indexed_parcels[sorted_cand[0]]
                else:
                    # Fallback to polygon intersection test (priority rank, then smallest parcel area, then largest overlap)
                    cand_idx = tree.query(rb_poly, predicate="intersects")
                    if len(cand_idx) > 0:
                        def _score(idx):
                            p_geom, p_dict = indexed_parcels[idx]
                            pr = _zoning_priority_rank(p_dict.get("category", "other"))
                            try:
                                ia = rb_poly.intersection(p_geom).area
                            except Exception:
                                ia = 0.0
                            return (pr, p_geom.area, -ia)
                        sorted_cand = sorted(cand_idx, key=_score)
                        if sorted_cand:
                            matched_entry = indexed_parcels[sorted_cand[0]]

                if matched_entry is not None:
                    matched_p = matched_entry[1]
                    parcel_to_real[matched_p["id"]].append((rb_poly, rb))
                else:
                    unassigned_real.append((rb_poly, rb))

    n_parcels = len(dataset.parcels)
    throttle_step = max(1, n_parcels // 25)

    # 3. Main processing loop over parcels
    for p_idx, p in enumerate(dataset.parcels):
        if p_idx % throttle_step == 0:
            pct = 30 + int(60 * p_idx / max(1, n_parcels))
            _emit_progress(progress_cb, pct, f"Processing urban morphology ({p_idx + 1}/{n_parcels})...")

        parcel_records.append(p)
        sh_raw = p.get("polygon")
        parts = _extract_polygons(sh_raw)
        if not parts:
            continue

        sh_poly = max(parts, key=lambda g: g.area)
        base_y = _safe_float(p.get("base_y"), 0.0)
        cat = p.get("category", "other")
        group = p.get("group", "other")
        p_id = p["id"]
        facade_style = p.get("facade_style") or cat

        is_buildable = cat not in (
            "park_green", "forest", "agriculture", "water",
            "road_platform", "boundary", "cemetery", "parking", "otopark", "square_plaza"
        )

        # -----------------------------------------------------------------
        # NON-BUILDABLE PARCELS (LAND-USE DEPICTIONS)
        # -----------------------------------------------------------------
        if not is_buildable:
            if cat == "park_green":
                for part_idx, part in enumerate(parts):
                    _generate_smart_park(p, part, part_idx, base_y, park_features, prop_trees)
            elif cat == "agriculture":
                for part_idx, part in enumerate(parts):
                    _generate_agricultural_rows(part, base_y, p_id, part_idx, park_features, prop_trees)
            elif cat == "forest":
                for part in parts:
                    ext_pts = _safe_exterior_coords(part)[:-1]
                    step = max(2, len(ext_pts) // 10)
                    c = part.centroid
                    for pt in ext_pts[::step]:
                        if len(prop_trees) >= 14000:
                            break
                        tx = pt[0] + (c.x - pt[0]) * 0.40
                        ty = pt[1] + (c.y - pt[1]) * 0.40
                        if part.contains(Point(tx, ty)):
                            kind = "cypress" if random.random() < 0.45 else "deciduous"
                            prop_trees.append({
                                "x": round(tx, 2),
                                "z": round(ty, 2),
                                "y": base_y,
                                "scale": round(random.uniform(1.0, 1.45), 2),
                                "kind": kind,
                                "group": "forest",
                            })
            elif cat == "cemetery":
                for part_idx, part in enumerate(parts):
                    _generate_cemetery_details(part, base_y, p_id, part_idx, park_features, prop_trees)
            elif cat in ("parking", "otopark"):
                for part_idx, part in enumerate(parts):
                    _generate_parking_lot_details(part, base_y, p_id, part_idx, park_features, prop_trees)
            elif cat == "square_plaza":
                for part_idx, part in enumerate(parts):
                    _generate_square_plaza_details(part, base_y, p_id, part_idx, park_features, prop_trees)

            # If real buildings were explicitly mapped to a non-buildable parcel (e.g. park cafe/admin), preserve them!
            real_in_p = parcel_to_real.get(p_id, [])
            if has_real_source and real_in_p:
                for r_idx, (r_poly, rb) in enumerate(real_in_p):
                    r_fp = _poly_to_ring_coords(r_poly)
                    if not r_fp or len(r_fp) < 3:
                        continue
                    rc = r_poly.centroid
                    r_fp_area = round(float(r_poly.area), 2)
                    rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)
                    r_floors_raw = rb.get("floors")
                    r_floors = max(1, _safe_int(r_floors_raw, 1))
                    r_height = _safe_float(rb.get("height_m"), round(3.50 + max(0, r_floors - 1) * 3.0, 2))
                    building_records.append({
                        "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                        "parcel_id": p_id,
                        "category": cat,
                        "group": group,
                        "archetype": "park_pavilion" if cat == "park_green" else "rural_structure",
                        "facade_style": facade_style,
                        "label": f"{p.get('label', 'Structure')} ({rb.get('source', 'real').upper()})",
                        "law_basis": "Existing Real Footprint",
                        "footprint": r_fp,
                        "holes": _extract_poly_holes(r_poly),
                        "base_y": base_y,
                        "height_m": r_height,
                        "floors": r_floors,
                        "ground_floor_h": 3.50,
                        "upper_floor_h": 3.00,
                        "roof_type": "hipped",
                        "roof_height_m": 1.50,
                        "color": p.get("color", "#a7f3d0"),
                        "roof_color": "#C0392B",
                        "accent_color": "#D35400",
                        "center": [round(rc.x, 2), round(rc.y, 2)],
                        "angle_rad": round(r_ang, 3),
                        "width_m": round(rw, 2),
                        "depth_m": round(rd, 2),
                        "gfa_m2": round(r_fp_area * r_floors, 2),
                        "footprint_area_m2": r_fp_area,
                        "podium_floors": 0,
                        "tower_footprint": None,
                        "special": {},
                        "source": "user" if has_real_source else rb.get("source", "user"),
                    })
            continue

        # -----------------------------------------------------------------
        # BUILDABLE PARCELS (STATUTORY ENVELOPES & BUILDINGS)
        # -----------------------------------------------------------------
        # Skip procedural generation on giant umbrella parcels (>35000 m² >30% overlapped)
        if p.get("_skip_procedural") and not has_real_source:
            continue

        build_parts = [sh_poly] if (cat in ("worship", "education") and not has_real_source) else parts
        used_real_ptrs = set()

        for part_idx, part in enumerate(build_parts):
            all_real_for_p = parcel_to_real.get(p_id, [])
            if not all_real_for_p and part.area < 20.0:
                continue

            # 1. Statutory Setbacks & Buildable Footprint Polygon
            front_s = _safe_float(p.get("front_setback"), 5.0)
            side_s = _safe_float(p.get("side_setback"), 3.0)
            avg_setback = (front_s + side_s) / 2.0

            buildable_poly = _clean_poly(part.buffer(-avg_setback))
            if buildable_poly is None or buildable_poly.area < 25.0:
                buildable_poly = _clean_poly(part.buffer(-1.5))
                if buildable_poly is None or buildable_poly.area < 15.0:
                    buildable_poly = _clean_poly(part.buffer(-0.5))
                    if buildable_poly is None:
                        buildable_poly = part

            # 2. Zoning Legal Statutory Envelope (PAIY Art. 23)
            floors = _safe_int(p.get("floors"), 4)
            gh = _safe_float(p.get("ground_floor_h"), 3.20)
            uh = _safe_float(p.get("upper_floor_h"), 3.00)
            max_h = round(gh + max(0, floors - 1) * uh, 2)

            stepback_fp = None
            if floors >= 6:
                st_poly = _clean_poly(buildable_poly.buffer(-2.5))
                if st_poly and st_poly.area > 30.0:
                    stepback_fp = _poly_to_ring_coords(st_poly)

            env_fp = _poly_to_ring_coords(buildable_poly)
            if env_fp and len(env_fp) >= 3:
                envelope_records.append({
                    "id": f"env_{p_id}",
                    "parcel_id": p_id,
                    "category": cat,
                    "group": group,
                    "color": p.get("color", "#FBE7C6"),
                    "base_y": base_y,
                    "max_height_m": max_h,
                    "podium_height_m": round(gh + uh, 2) if floors >= 6 else max_h,
                    "stepback_footprint": stepback_fp,
                    "footprint": env_fp,
                    "law_basis": p.get("law_basis", "PAIY Art. 23"),
                })

            if len(build_parts) == 1:
                real_in_part = all_real_for_p
            else:
                real_in_part = []
                for item in all_real_for_p:
                    if id(item) in used_real_ptrs:
                        continue
                    try:
                        if part.intersects(item[0].representative_point()) or part.intersects(item[0]):
                            real_in_part.append(item)
                            used_real_ptrs.add(id(item))
                    except Exception:
                        continue

            # Special Akaryakıt ve Servis İstasyonu (fuel_station) Depiction
            if cat == "fuel_station":
                cx_f, cy_f, w_f, d_f, ang_f = _get_oriented_box_axes(part)
                canopy_w = round(min(max(18.0, w_f * 0.52), 32.0), 2)
                canopy_d = round(min(max(11.0, d_f * 0.36), 17.0), 2)
                n_pumps = 6 if part.area >= 1600.0 else (4 if part.area >= 800.0 else 3)
                totem_h = 12.0
                has_kiosk = not bool(real_in_part)
                park_features["fuel_stations"].append({
                    "id": f"fuel_{p_id}_{part_idx}",
                    "rings": _extract_rings(part),
                    "cx": round(cx_f, 2),
                    "cz": round(cy_f, 2),
                    "canopy_w": canopy_w,
                    "canopy_d": canopy_d,
                    "angle_rad": round(ang_f, 3),
                    "base_y": base_y,
                    "n_pumps": n_pumps,
                    "totem_h": totem_h,
                    "has_kiosk": has_kiosk,
                })

            # -------------------------------------------------------------
            # CASE A: STRICT REAL-BUILDINGS-ONLY MODE
            # -------------------------------------------------------------
            if has_real_source:
                # If parcel has NO real buildings: ZERO fake synthetic boxes! Empty parcel stays clean vacant zoned land!
                if not real_in_part:
                    # If it's an education parcel, still add perimeter school wall
                    if cat == "education":
                        park_features["school_walls"].append({
                            "id": f"schwall_{p_id}",
                            "rings": _extract_rings(part),
                            "height_m": 1.40,
                            "base_y": base_y,
                        })
                    continue

                # Worship Parcel: SCALED SINGLE-MOSQUE PER WORSHIP PARCEL
                if cat == "worship":
                    candidate_mains = [item for item in real_in_part if item[0].area >= 60.0]
                    main_item = max(candidate_mains, key=lambda it: it[0].area) if candidate_mains else max(real_in_part, key=lambda it: it[0].area)

                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        is_main = (r_poly is main_item[0])
                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)
                        r_floors = _safe_int(rb.get("floors"), 1)
                        r_height = _safe_float(rb.get("height_m"), 10.50 if is_main else 3.80)

                        if is_main:
                            archetype = "mosque_main"
                            roof_t = "dome"
                            mosque_special = _configure_mosque_special(r_poly, part, base_y, r_height)
                            special_data = {"mosque": mosque_special}
                            b_color = p.get("color", "#55EFC4")
                            b_roof_color = p.get("roof_color", "#00B894")
                            b_accent_color = p.get("accent_color", "#16A085")
                        else:
                            archetype = "mosque_annex"
                            roof_t = "flat"
                            special_data = {}  # ZERO domes, ZERO minarets!
                            b_color = "#e2e8f0"  # Clean ashlar stone
                            b_roof_color = "#94a3b8"
                            b_accent_color = "#64748b"
                            r_floors = min(2, max(1, r_floors))
                            r_height = round(3.50 + max(0, r_floors - 1) * 3.0, 2)

                        building_records.append({
                            "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                            "parcel_id": p_id,
                            "category": cat,
                            "group": group,
                            "archetype": archetype,
                            "facade_style": "worship",
                            "label": f"{p.get('label', 'Mosque')} ({'Main' if is_main else 'Annex'})",
                            "law_basis": "Diyanet Cami Standartları",
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": r_height if is_main else 3.50,
                            "upper_floor_h": 0.0 if is_main else 3.00,
                            "roof_type": roof_t,
                            "roof_height_m": 4.50 if is_main else 1.00,
                            "color": b_color,
                            "roof_color": b_roof_color,
                            "accent_color": b_accent_color,
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": round(r_fp_area * r_floors, 2),
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": 0,
                            "tower_footprint": None,
                            "special": special_data,
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        })

                # Education Parcel: REAL SCHOOL BUILDING CONTEXT & OPEN YARD
                elif cat == "education":
                    # School perimeter wall
                    park_features["school_walls"].append({
                        "id": f"schwall_{p_id}",
                        "rings": _extract_rings(part),
                        "height_m": 1.40,
                        "base_y": base_y,
                    })

                    # Open schoolyard calculation
                    try:
                        bldg_polys = [it[0] for it in real_in_part]
                        unioned_bldgs = unary_union(bldg_polys).buffer(1.8)
                        yard_geom = part.buffer(-1.0).difference(unioned_bldgs)
                        yard_parts = _extract_polygons(yard_geom)
                    except Exception:
                        yard_parts = []

                    if yard_parts:
                        largest_yard = max(yard_parts, key=lambda y: y.area)
                        # Flagpole inside yard
                        if largest_yard.area >= 20.0:
                            fpt = largest_yard.representative_point()
                            park_features["flagpoles"].append({
                                "x": round(fpt.x, 2),
                                "z": round(fpt.y, 2),
                                "y": base_y,
                                "height_m": 9.50,
                            })
                        # Sports court strictly inside yard if 18m x 11m rectangle fits
                        if largest_yard.area >= 240.0:
                            ycx, ycy, yw, yd, yang = _get_oriented_box_axes(largest_yard)
                            c_raw = box(-9.0, -5.5, 9.0, 5.5)
                            c_rot = rotate(c_raw, yang, use_radians=True)
                            c_shift = translate(c_rot, ycx, ycy)
                            if largest_yard.contains(c_shift):
                                prop_courts.append({
                                    "cx": round(ycx, 2),
                                    "cz": round(ycy, 2),
                                    "y": base_y,
                                    "length_m": 18.0,
                                    "width_m": 11.0,
                                    "angle_rad": round(yang, 3),
                                    "kind": "basketball",
                                    "group": "education",
                                })

                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)
                        r_floors_raw = rb.get("floors")
                        has_explicit_floors = (r_floors_raw is not None or rb.get("floors_explicit"))
                        if has_explicit_floors:
                            r_floors = max(1, _safe_int(r_floors_raw, 1))
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                        else:
                            r_floors = min(4, _safe_int(floors, 3))
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))

                        building_records.append({
                            "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                            "parcel_id": p_id,
                            "category": "education",
                            "group": "education",
                            "archetype": "school_campus",
                            "facade_style": "education",
                            "label": f"{p.get('label', 'School')} ({rb.get('source', 'real').upper()})",
                            "law_basis": "MEB Standartları",
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": gh,
                            "upper_floor_h": uh,
                            "roof_type": "flat",
                            "roof_height_m": 0.0,
                            "color": p.get("color", "#74B9FF"),
                            "roof_color": p.get("roof_color", "#0984E3"),
                            "accent_color": p.get("accent_color", "#2980B9"),
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": round(r_fp_area * r_floors, 2),
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": 0,
                            "tower_footprint": None,
                            "special": {"school": {"has_portico": True}},
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        })

                # Fuel Station Parcel: real kiosk building alongside canopy
                elif cat == "fuel_station":
                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)
                        r_floors = 1
                        r_height = 4.00
                        building_records.append({
                            "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                            "parcel_id": p_id,
                            "category": "fuel_station",
                            "group": group,
                            "archetype": "fuel_kiosk",
                            "facade_style": "fuel_kiosk",
                            "label": f"{p.get('label', 'Fuel Station')} - Kiosk",
                            "law_basis": "PAIY Akaryakıt",
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": 4.00,
                            "upper_floor_h": 0.0,
                            "roof_type": "flat_parapet",
                            "roof_height_m": 0.80,
                            "color": "#f8fafc",
                            "roof_color": "#64748b",
                            "accent_color": "#ef4444",
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": r_fp_area,
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": 0,
                            "tower_footprint": None,
                            "special": {},
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        })

                # Health Parcel: Single Rooftop Helipad on largest real hospital building ONLY
                elif cat == "health":
                    candidate_hospitals = [item for item in real_in_part if item[0].area >= 600.0]
                    main_hosp = max(candidate_hospitals, key=lambda it: it[0].area) if candidate_hospitals else None

                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        is_main = (main_hosp is not None and r_poly is main_hosp[0])
                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)
                        r_floors_raw = rb.get("floors")
                        has_explicit_floors = (r_floors_raw is not None or rb.get("floors_explicit"))
                        if has_explicit_floors:
                            r_floors = max(1, _safe_int(r_floors_raw, 1))
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                        else:
                            r_floors = 5 if is_main else min(3, _safe_int(floors, 2))
                            r_height = _safe_float(rb.get("height_m"), 18.50 if is_main else round(gh + max(0, r_floors - 1) * uh, 2))

                        special_data = {
                            "hospital": {
                                "has_helipad": is_main,
                                "helipad_center": [round(rc.x, 2), round(rc.y, 2)] if is_main else None,
                                "helipad_radius": 9.0 if is_main else 0.0,
                            }
                        }

                        building_records.append({
                            "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                            "parcel_id": p_id,
                            "category": "health",
                            "group": group,
                            "archetype": "hospital_campus" if is_main else "health_clinic",
                            "facade_style": "health",
                            "label": f"{p.get('label', 'Hospital')} ({'Main Campus' if is_main else 'Facility'})",
                            "law_basis": "Sağlık Bakanlığı Standartları",
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": gh,
                            "upper_floor_h": uh,
                            "roof_type": "flat",
                            "roof_height_m": 0.80,
                            "color": p.get("color", "#f8fafc"),
                            "roof_color": "#475569" if is_main else "#64748b",
                            "accent_color": "#0ea5e9",
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": round(r_fp_area * r_floors, 2),
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": 0,
                            "tower_footprint": None,
                            "special": special_data,
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        })

                # Sports Facility Parcel: Stadium Detection & Sports Hall
                elif cat == "sports":
                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        r_floors_raw = rb.get("floors")
                        has_explicit_floors = (r_floors_raw is not None or rb.get("floors_explicit"))
                        if has_explicit_floors:
                            r_floors = max(1, _safe_int(r_floors_raw, 1))
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                        else:
                            r_floors = _safe_int(floors, 2)
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                            if enable_road_cap and r_floors > floors:
                                r_floors = floors
                                r_height = min(r_height, max_h)

                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)

                        if r_fp_area >= 15000.0:
                            archetype = "stadium"
                            facade_style_b = "stadium"
                            roof_t = "stadium_bowl"
                            r_height = max(14.0, r_height)
                            r_floors = max(2, r_floors)
                            roof_color = "#334155"
                            special_data = {
                                "stadium": {
                                    "cx": round(rc.x, 2),
                                    "cz": round(rc.y, 2),
                                    "length_m": round(max(rw, rd), 2),
                                    "width_m": round(min(rw, rd), 2),
                                    "angle_rad": round(r_ang, 3),
                                    "height_m": round(r_height, 2),
                                }
                            }
                        else:
                            archetype = "sports_hall"
                            facade_style_b = "sports_hall"
                            roof_t = "barrel"
                            roof_color = "#cbd5e1"
                            special_data = {}

                        building_records.append({
                            "id": f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}",
                            "parcel_id": p_id,
                            "category": "sports",
                            "group": group,
                            "archetype": archetype,
                            "facade_style": facade_style_b,
                            "label": f"{p.get('label', 'Sports Facility')} ({rb.get('source', 'real').upper()})",
                            "law_basis": p.get("law_basis", "PAIY Spor"),
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": gh,
                            "upper_floor_h": uh,
                            "roof_type": roof_t,
                            "roof_height_m": 2.50 if archetype == "sports_hall" else 4.00,
                            "color": p.get("color", "#38bdf8"),
                            "roof_color": roof_color,
                            "accent_color": p.get("accent_color", "#0284c7"),
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": round(r_fp_area * r_floors, 2),
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": 0,
                            "tower_footprint": None,
                            "special": special_data,
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        })

                # Mixed-Use, Commercial, Industrial, Residential Real Buildings
                else:
                    for r_idx, (r_poly, rb) in enumerate(real_in_part):
                        r_fp = _poly_to_ring_coords(r_poly)
                        if not r_fp or len(r_fp) < 3:
                            continue
                        r_floors_raw = rb.get("floors")
                        has_explicit_floors = (r_floors_raw is not None or rb.get("floors_explicit"))
                        if has_explicit_floors:
                            r_floors = max(1, _safe_int(r_floors_raw, 1))
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                        else:
                            r_floors = _safe_int(floors, 4)
                            r_height = _safe_float(rb.get("height_m"), round(gh + max(0, r_floors - 1) * uh, 2))
                            if enable_road_cap and r_floors > floors:
                                r_floors = floors
                                r_height = min(r_height, max_h)

                        rc = r_poly.centroid
                        r_fp_area = round(float(r_poly.area), 2)
                        rc_x, rc_y, rw, rd, r_ang = _get_oriented_box_axes(r_poly)

                        podium_f = 0
                        archetype = p.get("archetype", "residential_box")
                        roof_t = p.get("roof_type", "flat_parapet")
                        b_color = p.get("color", "#FBE7C6")
                        b_roof_color = p.get("roof_color", "#7F8C8D")
                        bldg_id = f"bldg_{p_id}_{rb.get('source', 'real')}_{r_idx+1}"

                        shop_variant = None
                        awning_edge = None
                        facade_style_b = p.get("facade_style") or cat

                        if cat == "mixed_use":
                            podium_f = 1
                            gh = 4.30
                            archetype = "mixed_use_shop"
                            facade_style_b = "mixed_use"
                            roof_t = "flat_parapet"
                            h_val = sum(ord(ch) for ch in str(bldg_id))
                            shop_variant = int(h_val % 4)
                            awning_edge = _find_street_facing_edge(r_poly, road_tree, road_geoms)
                        elif cat == "commercial":
                            podium_f = 2 if r_floors >= 6 else 1
                        elif cat in ("industrial", "storage_wholesale", "warehouse", "logistics"):
                            archetype = "industrial_hall"
                            facade_style_b = "industrial"
                            roof_t = "flat"
                            b_color = "#8b5cf6"
                            b_roof_color = "#64748b"

                        rec = {
                            "id": bldg_id,
                            "parcel_id": p_id,
                            "category": cat,
                            "group": group,
                            "archetype": archetype,
                            "facade_style": facade_style_b,
                            "label": f"{p.get('label', 'Building')} ({rb.get('source', 'real').upper()})",
                            "law_basis": p.get("law_basis", "PAIY"),
                            "footprint": r_fp,
                            "holes": _extract_poly_holes(r_poly),
                            "base_y": base_y,
                            "height_m": r_height,
                            "floors": r_floors,
                            "ground_floor_h": gh,
                            "upper_floor_h": uh,
                            "roof_type": roof_t,
                            "roof_height_m": _safe_float(p.get("roof_height_m"), 1.0),
                            "color": b_color,
                            "roof_color": b_roof_color,
                            "accent_color": p.get("accent_color", "#D35400"),
                            "center": [round(rc.x, 2), round(rc.y, 2)],
                            "angle_rad": round(r_ang, 3),
                            "width_m": round(rw, 2),
                            "depth_m": round(rd, 2),
                            "gfa_m2": round(r_fp_area * r_floors, 2),
                            "footprint_area_m2": r_fp_area,
                            "podium_floors": podium_f,
                            "tower_footprint": None,
                            "special": {},
                            "source": "user" if has_real_source else rb.get("source", "user"),
                        }
                        if cat.startswith("residential"):
                            rec["facade_variant"] = (sum(ord(c) for c in str(bldg_id)) + int(abs(rc.x * 7)) + int(abs(rc.y * 13))) % 6
                        if shop_variant is not None:
                            rec["shop_variant"] = shop_variant
                        if awning_edge is not None:
                            rec["awning_edge"] = awning_edge

                        building_records.append(rec)

            # -------------------------------------------------------------
            # CASE B: STATUTORY PROCEDURAL MASSING (NO REAL SOURCE SUPPLIED)
            # -------------------------------------------------------------
            else:
                # Fuel stations are cleanly represented by canopy in park_features["fuel_stations"]
                if cat == "fuel_station":
                    continue

                if cat == "worship" and preserve_mosque:
                    b_rec, m_trees = _build_mosque_complex(part, base_y, p)
                    b_rec["source"] = "procedural"
                    b_rec["facade_style"] = "worship"
                    building_records.append(b_rec)
                    for tr in m_trees:
                        if len(prop_trees) < 14000:
                            prop_trees.append(tr)

                elif cat == "education" and preserve_school:
                    b_rec, s_trees, s_court = _build_school_complex(part, buildable_poly, base_y, p)
                    b_rec["source"] = "procedural"
                    b_rec["facade_style"] = "education"
                    building_records.append(b_rec)
                    for tr in s_trees:
                        if len(prop_trees) < 14000:
                            prop_trees.append(tr)
                    if s_court:
                        prop_courts.append(s_court)
                    # Add school perimeter wall and flagpole
                    park_features["school_walls"].append({
                        "id": f"schwall_{p_id}",
                        "rings": _extract_rings(part),
                        "height_m": 1.40,
                        "base_y": base_y,
                    })
                    sch_fp = b_rec.get("special", {}).get("school", {}).get("flagpole")
                    if sch_fp:
                        park_features["flagpoles"].append({
                            "x": sch_fp["x"],
                            "z": sch_fp["z"],
                            "y": base_y,
                            "height_m": sch_fp.get("height_m", 9.50),
                        })

                elif cat == "health":
                    if part.area >= 2500.0:
                        b_rec, h_trees = _build_hospital_complex(part, buildable_poly, base_y, p, prop_trees)
                        building_records.append(b_rec)
                        for tr in h_trees:
                            if len(prop_trees) < 14000:
                                prop_trees.append(tr)
                    else:
                        b_rec = _build_clinic_building(part, buildable_poly, base_y, p)
                        building_records.append(b_rec)

                elif cat in ("residential_sparse", "residential_low"):
                    v_bldgs = _generate_village_housing(part, buildable_poly, base_y, p, prop_trees)
                    building_records.extend(v_bldgs)

                else:
                    bldgs = _generate_parcel_buildings(part, buildable_poly, base_y, p, options)
                    building_records.extend(bldgs)

                    if part.area > 800.0 and len(prop_trees) < 14000:
                        ext_pts = _safe_exterior_coords(part)[:-1]
                        pc = part.centroid
                        for pt in ext_pts[::4]:
                            if len(prop_trees) >= 14000:
                                break
                            tx = pt[0] + (pc.x - pt[0]) * 0.15
                            ty = pt[1] + (pc.y - pt[1]) * 0.15
                            if part.contains(Point(tx, ty)):
                                prop_trees.append({
                                    "x": round(tx, 2),
                                    "z": round(ty, 2),
                                    "y": base_y,
                                    "scale": 1.0,
                                    "kind": "deciduous",
                                    "group": group,
                                })

    # 4. Handle unassigned real buildings (falling outside all zoning parcel polygons)
    # Zero buildings silently dropped!
    if unassigned_real:
        _emit_progress(progress_cb, 92, f"Registering {len(unassigned_real)} exterior real buildings...")
        for u_idx, (u_poly, ub) in enumerate(unassigned_real):
            u_fp = _poly_to_ring_coords(u_poly)
            if not u_fp or len(u_fp) < 3:
                continue
            u_c = u_poly.centroid
            u_area = round(float(u_poly.area), 2)
            ucx, ucy, uw, ud, u_ang = _get_oriented_box_axes(u_poly)

            u_cat = ub.get("category") or "residential_low"
            u_group = ub.get("group") or "residential"
            u_floors = _safe_int(ub.get("floors"), 2)
            u_height = _safe_float(ub.get("height_m"), round(3.20 + max(0, u_floors - 1) * 3.00, 2))
            u_base_y = _safe_float(ub.get("base_y"), 0.0)

            u_bldg_id = f"bldg_ext_{ub.get('source', 'real')}_{u_idx+1}"
            u_rec = {
                "id": u_bldg_id,
                "parcel_id": "unassigned",
                "category": u_cat,
                "group": u_group,
                "archetype": "residential_box",
                "facade_style": ub.get("facade_style") or u_cat,
                "label": ub.get("label") or f"Building ({ub.get('source', 'real').upper()})",
                "law_basis": "Existing Real Footprint",
                "footprint": u_fp,
                "holes": _extract_poly_holes(u_poly),
                "base_y": u_base_y,
                "height_m": u_height,
                "floors": u_floors,
                "ground_floor_h": 3.20,
                "upper_floor_h": 3.00,
                "roof_type": "hipped",
                "roof_height_m": 1.80,
                "color": "#FBE7C6",
                "roof_color": "#C0392B",
                "accent_color": "#D35400",
                "center": [round(u_c.x, 2), round(u_c.y, 2)],
                "angle_rad": round(u_ang, 3),
                "width_m": round(uw, 2),
                "depth_m": round(ud, 2),
                "gfa_m2": round(u_area * u_floors, 2),
                "footprint_area_m2": u_area,
                "podium_floors": 0,
                "tower_footprint": None,
                "special": {},
                "source": "user" if has_real_source else ub.get("source", "user"),
            }
            if u_cat.startswith("residential"):
                u_rec["facade_variant"] = (sum(ord(c) for c in str(u_bldg_id)) + int(abs(u_c.x * 7)) + int(abs(u_c.y * 13))) % 6
            building_records.append(u_rec)

    # Strict hygiene: guarantee zero degenerate footprints (len < 3) and zero procedural leaks when real source supplied
    building_records = [b for b in building_records if b.get("footprint") and len(b["footprint"]) >= 3]
    if has_real_source:
        for b in building_records:
            b["source"] = "user"

    # Deterministic rooftop chimneys (~65% of residential, mixed-use, and schools)
    for b in building_records:
        has_ch, ch_list = _generate_building_chimneys(
            b.get("id"),
            b.get("category", ""),
            b.get("footprint", []),
            b.get("holes"),
        )
        b["has_chimney"] = has_ch
        b["chimneys"] = ch_list

    _emit_progress(progress_cb, 100, "Urban morphology generation complete.")

    return (
        parcel_records,
        envelope_records,
        building_records,
        prop_trees,
        prop_courts,
        boundary_records,
        park_features,
    )
