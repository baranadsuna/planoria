# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: road_generator.py

Parametric Turkish road network & complete streetscape generator.
Synthesizes carriageways, sidewalks, medians, bike lanes, zebra crosswalks,
lane markings, streetlamps, street trees, and urban furniture from centerline
alignments and DigerYolNesneleri platform polygons in EPSG:5253.
Clean-room implementation.
"""

import math
from typing import Dict, Any, List, Optional, Tuple, Union

import shapely
from shapely.geometry import Point, LineString, Polygon, MultiPolygon
from shapely.ops import linemerge, unary_union

from .nip_reader import PlanDataset, _extract_rings
from .turkish_zoning_rules import resolve_road_cross_section, norm_tr


# =============================================================================
# 1. GEOMETRY HELPERS
# =============================================================================

def _extract_midline_from_polygon(poly: Polygon) -> Tuple[Optional[LineString], float]:
    """
    Extract a clean longitudinal centerline and estimated road width from a road platform polygon
    using its oriented minimum bounding rectangle (dominant axis).
    Returns (LineString, width_m).
    """
    if poly is None or poly.is_empty or poly.area < 5.0:
        return None, 10.0
    try:
        mrr = poly.minimum_rotated_rectangle
        if mrr.geom_type != "Polygon" or len(mrr.exterior.coords) < 5:
            return None, 10.0
        coords = list(mrr.exterior.coords)[:4]
        e0_len = math.hypot(coords[1][0] - coords[0][0], coords[1][1] - coords[0][1])
        e1_len = math.hypot(coords[2][0] - coords[1][0], coords[2][1] - coords[1][1])
        if e0_len >= e1_len:
            mid1 = ((coords[0][0] + coords[3][0]) * 0.5, (coords[0][1] + coords[3][1]) * 0.5)
            mid2 = ((coords[1][0] + coords[2][0]) * 0.5, (coords[1][1] + coords[2][1]) * 0.5)
            width = max(4.0, e1_len)
        else:
            mid1 = ((coords[0][0] + coords[1][0]) * 0.5, (coords[0][1] + coords[1][1]) * 0.5)
            mid2 = ((coords[2][0] + coords[3][0]) * 0.5, (coords[2][1] + coords[3][1]) * 0.5)
            width = max(4.0, e0_len)

        raw_mid = LineString([mid1, mid2])
        if raw_mid.length < 2.0:
            return None, width

        clipped = raw_mid.intersection(poly)
        if clipped.is_empty:
            return raw_mid, width
        if clipped.geom_type == "LineString":
            return (clipped if clipped.length >= 2.0 else raw_mid), width
        elif clipped.geom_type in ("MultiLineString", "GeometryCollection"):
            lines = [g for g in getattr(clipped, "geoms", []) if g.geom_type == "LineString" and g.length >= 2.0]
            if lines:
                return max(lines, key=lambda l: l.length), width
        return raw_mid, width
    except Exception:
        return None, 10.0


def _clean_poly(poly: Any) -> Optional[Polygon]:
    """Ensure a clean, valid, non-empty Shapely Polygon."""
    if poly is None or poly.is_empty:
        return None
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.geom_type == "Polygon":
        return poly if poly.area > 1.0 else None
    elif poly.geom_type == "MultiPolygon":
        valid_parts = [p for p in poly.geoms if p.is_valid and p.area > 1.0]
        if not valid_parts:
            return None
        return max(valid_parts, key=lambda p: p.area)
    return None


def _to_depth4_rings(geom: Any) -> List[List[List[List[float]]]]:
    """Convert any Shapely polygon/multipolygon to depth-4 rings."""
    return _extract_rings(geom)


class RoadNetworkResult(tuple):
    """
    10-tuple for backward-compatible unpacking:
    (carriageways, sidewalks, medians, bike_lanes, crosswalks, lane_markings, centerlines, streetlamps, street_trees, street_furniture)
    plus named attributes for v2.0.0 streetscape elements (median_trees, median_flowers, trash_bins, bus_stops).
    """
    def __new__(
        cls,
        carriageways: List[Dict[str, Any]],
        sidewalks: List[Dict[str, Any]],
        medians: List[Dict[str, Any]],
        bike_lanes: List[Dict[str, Any]],
        crosswalks: List[Dict[str, Any]],
        lane_markings: List[Dict[str, Any]],
        centerlines: List[Dict[str, Any]],
        streetlamps: List[Dict[str, Any]],
        street_trees: List[Dict[str, Any]],
        street_furniture: List[Dict[str, Any]],
        median_trees: Optional[List[Dict[str, Any]]] = None,
        median_flowers: Optional[List[Dict[str, Any]]] = None,
        trash_bins: Optional[List[Dict[str, Any]]] = None,
        bus_stops: Optional[List[Dict[str, Any]]] = None,
    ):
        inst = super().__new__(cls, (
            carriageways,
            sidewalks,
            medians,
            bike_lanes,
            crosswalks,
            lane_markings,
            centerlines,
            streetlamps,
            street_trees,
            street_furniture,
        ))
        inst.carriageways = carriageways
        inst.sidewalks = sidewalks
        inst.medians = medians
        inst.bike_lanes = bike_lanes
        inst.crosswalks = crosswalks
        inst.lane_markings = lane_markings
        inst.centerlines = centerlines
        inst.streetlamps = streetlamps
        inst.street_trees = street_trees
        inst.street_furniture = street_furniture
        inst.median_trees = median_trees or []
        inst.median_flowers = median_flowers or []
        inst.trash_bins = trash_bins or []
        inst.bus_stops = bus_stops or []
        return inst



# =============================================================================
# 2. ROAD NETWORK GENERATOR
# =============================================================================

def generate_road_network(
    dataset: PlanDataset,
    generate_streetscape: bool = True,
) -> Tuple[
    List[Dict[str, Any]],  # carriageways
    List[Dict[str, Any]],  # sidewalks
    List[Dict[str, Any]],  # medians
    List[Dict[str, Any]],  # bike_lanes
    List[Dict[str, Any]],  # crosswalks
    List[Dict[str, Any]],  # lane_markings
    List[Dict[str, Any]],  # centerlines
    List[Dict[str, Any]],  # streetlamps
    List[Dict[str, Any]],  # street_trees
    List[Dict[str, Any]],  # street_furniture
]:
    """
    Generate complete 3D road elements, cross-sections, crosswalks, and streetscape.
    Returns 10 lists in EPSG:5253.
    """
    carriageways: List[Dict[str, Any]] = []
    sidewalks: List[Dict[str, Any]] = []
    medians: List[Dict[str, Any]] = []
    bike_lanes: List[Dict[str, Any]] = []
    crosswalks: List[Dict[str, Any]] = []
    lane_markings: List[Dict[str, Any]] = []
    centerlines: List[Dict[str, Any]] = []
    streetlamps: List[Dict[str, Any]] = []
    street_trees: List[Dict[str, Any]] = []
    street_furniture: List[Dict[str, Any]] = []
    median_trees: List[Dict[str, Any]] = []
    median_flowers: List[Dict[str, Any]] = []
    trash_bins: List[Dict[str, Any]] = []
    bus_stops: List[Dict[str, Any]] = []

    # -----------------------------------------------------------------
    # A. PROCESS EXPLICIT ROAD PLATFORMS (DigerYolNesneleri)
    # -----------------------------------------------------------------
    min_e, min_n, max_e, max_n = dataset.bbox_epsg5253
    bbox_area = max(1.0, (max_e - min_e) * (max_n - min_n))

    for plat in dataset.road_platforms:
        poly = plat.get("polygon")
        if poly is None or poly.is_empty:
            continue

        if not poly.is_valid:
            try:
                poly = poly.buffer(0)
            except Exception:
                continue

        if poly is None or poly.is_empty:
            continue

        # Flatten Polygon / MultiPolygon / GeometryCollection safely
        flat_parts = []
        def _collect_polys(g):
            if g is None or getattr(g, "is_empty", True):
                return
            gt = getattr(g, "geom_type", "")
            if gt == "Polygon":
                flat_parts.append(g)
            elif gt in ("MultiPolygon", "GeometryCollection"):
                for sub in g.geoms:
                    _collect_polys(sub)
        _collect_polys(poly)

        valid_parts = []
        for p in flat_parts:
            has_holes = len(getattr(p, "interiors", ())) > 0
            if not has_holes and p.area > 0.60 * bbox_area:
                print(f"[Planoria RoadGen Warning] Skipped pathological un-punched road platform part covering {p.area:.1f} m2 (>60% of bbox)!")
                continue
            valid_parts.append(p)
        if not valid_parts:
            continue
        sanitized_poly = MultiPolygon(valid_parts) if len(valid_parts) > 1 else valid_parts[0]

        lbl = norm_tr(plat.get("label", ""))
        m_type = norm_tr(plat.get("mpyy_type", ""))
        base_y = plat.get("base_y", 0.0)
        # Strictly preserve all interior holes (city blocks) in depth-4 rings
        d4_rings = _to_depth4_rings(sanitized_poly)
        if not d4_rings:
            continue

        if "REFUJ" in lbl or "REFUJ" in m_type or "MEDIAN" in lbl:
            medians.append({
                "id": f"med_p_{len(medians)+1}",
                "width_m": 2.0,
                "height_m": 0.18,
                "base_y": base_y,
                "rings": d4_rings,
            })
            # Generate median trees (every ~14m) and median flowers/shrubs (every ~5m) along real Refuj polygon
            if generate_streetscape and sanitized_poly.area >= 15.0:
                poly_parts = [sanitized_poly] if sanitized_poly.geom_type == "Polygon" else [p for p in getattr(sanitized_poly, "geoms", []) if p.geom_type == "Polygon"]
                for p_sub in poly_parts:
                    p_midline, p_w = _extract_midline_from_polygon(p_sub)
                    if p_midline is not None and p_midline.length >= 8.0:
                        p_len = p_midline.length
                        # Median trees every ~14m
                        n_poly_t = max(1, int(p_len // 14.0))
                        for pt_i in range(1, n_poly_t + 1):
                            if len(median_trees) >= 3500 or len(street_trees) >= 8000:
                                break
                            d_t = pt_i * 14.0 - 7.0
                            if d_t >= p_len - 2.5:
                                break
                            pt_sample = p_midline.interpolate(d_t)
                            if p_sub.contains(pt_sample):
                                m_tr = {
                                    "x": round(pt_sample.x, 2),
                                    "z": round(pt_sample.y, 2),
                                    "y": base_y + 0.18,
                                    "scale": 1.15,
                                    "kind": "deciduous",
                                    "group": "median",
                                }
                                median_trees.append(m_tr)
                                street_trees.append(m_tr)
                        # Median flowers & shrubs every ~5m
                        n_poly_f = max(1, int(p_len // 5.0))
                        for pf_i in range(1, n_poly_f + 1):
                            if len(median_flowers) >= 4000:
                                break
                            d_f = pf_i * 5.0 - 2.5
                            if d_f >= p_len - 1.5:
                                break
                            pf_sample = p_midline.interpolate(d_f)
                            if p_sub.contains(pf_sample):
                                median_flowers.append({
                                    "x": round(pf_sample.x, 2),
                                    "z": round(pf_sample.y, 2),
                                    "y": base_y + 0.20,
                                    "kind": "median_shrub_flower",
                                    "scale": round(0.75 + (pf_i % 5) * 0.10, 2),
                                    "color": "#f43f5e" if pf_i % 2 == 0 else "#f59e0b",
                                })
        elif "KALDIRIM" in lbl or "KALDIRIM" in m_type or "SIDEWALK" in lbl:
            sidewalks.append({
                "id": f"sw_p_{len(sidewalks)+1}",
                "width_m": 2.0,
                "height_m": 0.15,
                "base_y": base_y,
                "rings": d4_rings,
            })
        else:
            # Carriageway
            carriageways.append({
                "id": f"cw_p_{len(carriageways)+1}",
                "road_class": "arterial",
                "width_m": 15.0,
                "lanes_left": 1,
                "lanes_right": 1,
                "lane_width_m": 3.25,
                "median_w": 0.0,
                "left_sw_w": 2.0,
                "right_sw_w": 2.0,
                "paiy_max_floors": 6,
                "base_y": base_y,
                "rings": d4_rings,
            })

    # -----------------------------------------------------------------
    # B. PROCESS ROAD CENTERLINES (With Polygon Fallback Extraction)
    # -----------------------------------------------------------------
    # If explicit road centerlines are empty or very sparse (< 2) while road platform
    # polygons exist, extract clean centerlines from the road polygons so TrafficManager
    # and pedestrian NPCs always function seamlessly.
    road_centerlines_input = list(getattr(dataset, "road_centerlines", []) or [])
    if len(road_centerlines_input) < 2 and dataset.road_platforms:
        extracted_cls = []
        for p_idx, plat in enumerate(dataset.road_platforms):
            poly = plat.get("polygon")
            if poly is None or poly.is_empty:
                continue
            lbl = norm_tr(plat.get("label", ""))
            m_type = norm_tr(plat.get("mpyy_type", ""))
            if "REFUJ" in lbl or "REFUJ" in m_type or "KALDIRIM" in lbl or "KALDIRIM" in m_type:
                continue
            # MultiPolygon-safe extraction via geoms check
            sub_polys = []
            if poly.geom_type == "Polygon":
                sub_polys.append(poly)
            elif poly.geom_type in ("MultiPolygon", "GeometryCollection"):
                for sp in getattr(poly, "geoms", []):
                    if sp.geom_type == "Polygon" and sp.area >= 10.0:
                        sub_polys.append(sp)
            for sp in sub_polys:
                mid_line, est_w = _extract_midline_from_polygon(sp)
                if mid_line is not None and mid_line.length >= 3.0:
                    extracted_cls.append({
                        "id": f"cl_fb_{p_idx+1}_{len(extracted_cls)+1}",
                        "pts": [[round(pt[0], 2), round(pt[1], 2)] for pt in mid_line.coords],
                        "width_m": round(est_w, 2),
                        "road_class": "arterial" if est_w >= 14.0 else ("collector" if est_w >= 9.0 else "local"),
                        "base_y": plat.get("base_y", 0.0),
                    })
        if extracted_cls:
            road_centerlines_input.extend(extracted_cls)

    raw_lines = []
    for cl_data in road_centerlines_input:
        pts = cl_data.get("pts", [])
        if len(pts) < 2:
            continue

        raw_line = LineString(pts)
        if raw_line.length < 1.0:
            continue

        raw_lines.append((raw_line, cl_data, raw_line.bounds))

    # Intersection points discovery for crosswalks
    intersection_nodes = []
    seen_grid_nodes = set()
    candidate_lines = raw_lines[:350]
    n_cand = len(candidate_lines)

    for i in range(n_cand):
        l1, _, b1 = candidate_lines[i]
        minx1, miny1, maxx1, maxy1 = b1
        for j in range(i + 1, n_cand):
            l2, _, b2 = candidate_lines[j]
            minx2, miny2, maxx2, maxy2 = b2

            # Check bbox overlap with 1.0m tolerance BEFORE calling l1.intersection(l2)
            if (minx1 - 1.0 > maxx2 or maxx1 + 1.0 < minx2 or
                miny1 - 1.0 > maxy2 or maxy1 + 1.0 < miny2):
                continue

            try:
                inter = l1.intersection(l2)
                if not inter.is_empty:
                    pts_found = []
                    if inter.geom_type == "Point":
                        pts_found.append((inter.x, inter.y))
                    elif inter.geom_type == "MultiPoint":
                        for pt in inter.geoms:
                            pts_found.append((pt.x, pt.y))

                    for px, py in pts_found:
                        grid_key = (round(px / 20.0), round(py / 20.0))
                        if grid_key not in seen_grid_nodes:
                            seen_grid_nodes.add(grid_key)
                            intersection_nodes.append((px, py))
            except Exception:
                pass

    total_road_len = sum(l.length for l, _, _ in raw_lines)
    step_dist = max(25.0, total_road_len / 500.0)
    lamp_spacing = step_dist * 1.12
    tree_spacing = step_dist * 0.80

    # Build road elements along each centerline
    for cl_idx, (line, cl_data, _) in enumerate(raw_lines):
        width_m = cl_data.get("width_m", 10.0)
        road_cls = cl_data.get("road_class", "local")
        raw_attrs = cl_data.get("raw_attrs", {})
        base_y = cl_data.get("base_y", 0.0)

        cs = resolve_road_cross_section(width_m, road_cls, raw_attrs)

        c_w = cs["carriageway_w"]
        l_sw = cs["left_sw_w"]
        r_sw = cs["right_sw_w"]
        med_w = cs["median_w"]
        bike_w = cs["bike_lane_w"]

        # Centerline record
        cl_rec = {
            "id": f"cl_{cl_idx+1}",
            "width_m": width_m,
            "road_class": cs["road_class"],
            "lanes_left": cs["lanes_left"],
            "lanes_right": cs["lanes_right"],
            "pts": [[round(p[0], 2), round(p[1], 2)] for p in line.coords],
            "base_y": base_y,
        }
        centerlines.append(cl_rec)

        # 1. Carriageway Polygon
        half_cw = c_w / 2.0
        cw_geom = line.buffer(half_cw, cap_style="flat", join_style="mitre")
        cw_poly = _clean_poly(cw_geom)
        if cw_poly:
            carriageways.append({
                "id": f"cw_{cl_idx+1}",
                "road_class": cs["road_class"],
                "width_m": width_m,
                "lanes_left": cs["lanes_left"],
                "lanes_right": cs["lanes_right"],
                "lane_width_m": cs["lane_width_m"],
                "median_w": med_w,
                "left_sw_w": l_sw,
                "right_sw_w": r_sw,
                "paiy_max_floors": cs["paiy_max_floors"],
                "base_y": base_y,
                "rings": _to_depth4_rings(cw_poly),
            })

        # 2. Sidewalks (Left & Right corridors)
        if l_sw > 0.5:
            try:
                # Left sidewalk offset
                l_off = line.offset_curve(half_cw + l_sw / 2.0)
                if l_off and not l_off.is_empty:
                    l_poly = _clean_poly(l_off.buffer(l_sw / 2.0, cap_style="flat"))
                    if l_poly:
                        sidewalks.append({
                            "id": f"sw_l_{cl_idx+1}",
                            "width_m": l_sw,
                            "height_m": 0.15,
                            "base_y": base_y,
                            "rings": _to_depth4_rings(l_poly),
                        })
            except Exception:
                pass

        if r_sw > 0.5:
            try:
                # Right sidewalk offset
                r_off = line.offset_curve(-(half_cw + r_sw / 2.0))
                if r_off and not r_off.is_empty:
                    r_poly = _clean_poly(r_off.buffer(r_sw / 2.0, cap_style="flat"))
                    if r_poly:
                        sidewalks.append({
                            "id": f"sw_r_{cl_idx+1}",
                            "width_m": r_sw,
                            "height_m": 0.15,
                            "base_y": base_y,
                            "rings": _to_depth4_rings(r_poly),
                        })
            except Exception:
                pass

        # 3. Median (Refüj)
        if med_w > 0.5:
            med_geom = line.buffer(med_w / 2.0, cap_style="flat")
            med_poly = _clean_poly(med_geom)
            if med_poly:
                medians.append({
                    "id": f"med_{cl_idx+1}",
                    "width_m": med_w,
                    "height_m": 0.18,
                    "base_y": base_y,
                    "rings": _to_depth4_rings(med_poly),
                })
                # Along arterial medians (median_w >= 1.2m or road width >= 14.0m): generate median_trees, median_flowers & shrubs
                is_wide_median = (med_w >= 1.2 or width_m >= 14.0)
                if is_wide_median and generate_streetscape and line.length >= 15.0:
                    med_len = line.length
                    # Median trees every ~14m
                    n_med_t = max(1, int(med_len // 14.0))
                    for mt_i in range(1, n_med_t + 1):
                        if len(median_trees) >= 3500 or len(street_trees) >= 8000:
                            break
                        dist_mt = mt_i * 14.0 - 7.0
                        if dist_mt >= med_len - 3.0:
                            break
                        m_pt = line.interpolate(dist_mt)
                        m_tr = {
                            "x": round(m_pt.x, 2),
                            "z": round(m_pt.y, 2),
                            "y": base_y + 0.18,
                            "scale": 1.15,
                            "kind": "deciduous",
                            "group": "median",
                        }
                        median_trees.append(m_tr)
                        street_trees.append(m_tr)

                    # Median flowers & shrubs every ~5m along median
                    n_med_f = max(1, int(med_len // 5.0))
                    for mf_i in range(1, n_med_f + 1):
                        if len(median_flowers) >= 4000:
                            break
                        dist_mf = mf_i * 5.0 - 2.5
                        if dist_mf >= med_len - 2.0:
                            break
                        mf_pt = line.interpolate(dist_mf)
                        median_flowers.append({
                            "x": round(mf_pt.x, 2),
                            "z": round(mf_pt.y, 2),
                            "y": base_y + 0.20,
                            "kind": "median_shrub_flower",
                            "scale": round(0.75 + (mf_i % 5) * 0.10, 2),
                            "color": "#f43f5e" if mf_i % 2 == 0 else "#f59e0b",
                        })

        # 4. Bike Lanes
        if bike_w > 0.8:
            try:
                b_off = line.offset_curve(half_cw + bike_w / 2.0)
                if b_off and not b_off.is_empty:
                    b_poly = _clean_poly(b_off.buffer(bike_w / 2.0, cap_style="flat"))
                    if b_poly:
                        bike_lanes.append({
                            "id": f"bike_{cl_idx+1}",
                            "width_m": bike_w,
                            "base_y": base_y,
                            "rings": _to_depth4_rings(b_poly),
                        })
            except Exception:
                pass

        # 5. Lane Markings
        line_pts = list(line.coords)
        if cs["lanes_left"] + cs["lanes_right"] > 1:
            lane_markings.append({
                "kind": "dashed" if med_w <= 0.0 else "solid",
                "pts": [[round(p[0], 2), round(p[1], 2)] for p in line_pts],
                "base_y": base_y + 0.01,
            })

        # 6. Crosswalks (Zebra crossings at intersections & endpoints)
        line_len = line.length
        # Check start and end of road for proximity to intersections
        for frac, dist_offset in [(0.0, 7.0), (1.0, -7.0)]:
            eval_dist = 7.0 if frac == 0.0 else (line_len - 7.0)
            if eval_dist > 2.0 and eval_dist < line_len - 2.0:
                pt_cw = line.interpolate(eval_dist)
                # Compute tangent angle
                p_before = line.interpolate(max(0.0, eval_dist - 1.5))
                p_after = line.interpolate(min(line_len, eval_dist + 1.5))
                dx = p_after.x - p_before.x
                dy = p_after.y - p_before.y
                tangent_ang = math.atan2(dy, dx)

                # Check if near an intersection node or long road
                is_near_node = any(math.hypot(pt_cw.x - nx, pt_cw.y - ny) < 25.0 for nx, ny in intersection_nodes)
                if (is_near_node or width_m >= 15.0) and len(crosswalks) < 400:
                    crosswalks.append({
                        "cx": round(pt_cw.x, 2),
                        "cz": round(pt_cw.y, 2),
                        "width_m": 3.60,
                        "length_m": round(c_w, 2),
                        "angle_rad": round(tangent_ang, 3),
                        "base_y": base_y + 0.015,
                    })

        # 7. Streetscape Elements (Streetlamps, Trees, Furniture)
        if generate_streetscape and line_len >= 20.0:
            lamp_spacing = 28.0
            tree_spacing = 18.0
            bin_spacing = 42.0
            bus_spacing = 180.0

            n_lamps = max(1, int(line_len / lamp_spacing))
            n_trees = max(1, int(line_len / tree_spacing))
            n_bins = max(1, int(line_len / bin_spacing))
            n_bus = max(1, int(line_len / bus_spacing))

            # Streetlamps (every ~28m along sidewalks on BOTH sides, angle facing carriageway)
            has_wide_median = med_w >= 2.0
            for i in range(1, n_lamps + 1):
                if len(streetlamps) >= 2500:
                    break
                dist = i * lamp_spacing - (lamp_spacing / 2.0)
                if dist >= line_len - 4.0:
                    break
                lamp_pt = line.interpolate(dist)
                p_before = line.interpolate(max(0.0, dist - 1.0))
                p_after = line.interpolate(min(line_len, dist + 1.0))
                tang_ang = math.atan2(p_after.y - p_before.y, p_after.x - p_before.x)
                perp_ang = tang_ang + math.pi / 2.0

                if has_wide_median:
                    # Place double-arm streetlamp in center median
                    streetlamps.append({
                        "x": round(lamp_pt.x, 2),
                        "z": round(lamp_pt.y, 2),
                        "y": base_y,
                        "angle_rad": round(tang_ang, 3),
                        "double_arm": True,
                    })
                else:
                    off_dist = half_cw + 0.6
                    # Right sidewalk (facing inwards towards road centerline)
                    rx = lamp_pt.x + math.cos(perp_ang) * off_dist
                    ry = lamp_pt.y + math.sin(perp_ang) * off_dist
                    streetlamps.append({
                        "x": round(rx, 2),
                        "z": round(ry, 2),
                        "y": base_y,
                        "angle_rad": round(tang_ang - math.pi / 2.0, 3),
                        "double_arm": False,
                    })
                    # Left sidewalk
                    if width_m >= 7.0 and len(streetlamps) < 2500:
                        lx = lamp_pt.x - math.cos(perp_ang) * off_dist
                        ly = lamp_pt.y - math.sin(perp_ang) * off_dist
                        streetlamps.append({
                            "x": round(lx, 2),
                            "z": round(ly, 2),
                            "y": base_y,
                            "angle_rad": round(tang_ang + math.pi / 2.0, 3),
                            "double_arm": False,
                        })

            # Street Trees (every ~18m along roads where curbs/sidewalks exist, capped at 8000)
            if r_sw >= 1.2 or l_sw >= 1.2:
                for j in range(1, n_trees + 1):
                    if len(street_trees) >= 8000:
                        break
                    dist = j * tree_spacing
                    if dist >= line_len - 4.0:
                        break
                    tree_pt = line.interpolate(dist)
                    p_before = line.interpolate(max(0.0, dist - 1.0))
                    p_after = line.interpolate(min(line_len, dist + 1.0))
                    tang_ang = math.atan2(p_after.y - p_before.y, p_after.x - p_before.x)
                    perp_ang = tang_ang + math.pi / 2.0

                    # Right side curb tree
                    if r_sw >= 1.2:
                        tx_r = tree_pt.x + math.cos(perp_ang) * (half_cw + 1.1)
                        ty_r = tree_pt.y + math.sin(perp_ang) * (half_cw + 1.1)
                        street_trees.append({
                            "x": round(tx_r, 2),
                            "z": round(ty_r, 2),
                            "y": base_y,
                            "scale": round(1.0 + (j % 4) * 0.08, 2),
                            "kind": "deciduous",
                            "group": "roads",
                        })

                    # Left side curb tree for wider roads
                    if l_sw >= 1.8 and width_m >= 10.0 and len(street_trees) < 8000:
                        tx_l = tree_pt.x - math.cos(perp_ang) * (half_cw + 1.1)
                        ty_l = tree_pt.y - math.sin(perp_ang) * (half_cw + 1.1)
                        street_trees.append({
                            "x": round(tx_l, 2),
                            "z": round(ty_l, 2),
                            "y": base_y,
                            "scale": round(0.95 + ((j + 2) % 4) * 0.08, 2),
                            "kind": "deciduous",
                            "group": "roads",
                        })

            # Trash bins (every 42m along sidewalks)
            if r_sw >= 1.5:
                for bi in range(1, n_bins + 1):
                    if len(trash_bins) >= 1500:
                        break
                    dist = bi * bin_spacing - (bin_spacing / 3.0)
                    if dist >= line_len - 4.0:
                        break
                    tb_pt = line.interpolate(dist)
                    p_before = line.interpolate(max(0.0, dist - 1.0))
                    p_after = line.interpolate(min(line_len, dist + 1.0))
                    tang_ang = math.atan2(p_after.y - p_before.y, p_after.x - p_before.x)
                    perp_ang = tang_ang + math.pi / 2.0
                    tbx = tb_pt.x + math.cos(perp_ang) * (half_cw + 1.1)
                    tby = tb_pt.y + math.sin(perp_ang) * (half_cw + 1.1)
                    bin_rec = {
                        "x": round(tbx, 2),
                        "z": round(tby, 2),
                        "y": base_y,
                        "angle_rad": round(tang_ang, 3),
                        "kind": "trash_bin",
                    }
                    trash_bins.append(bin_rec)
                    street_furniture.append(bin_rec)

            # Bus stops (every 180m on collector / arterial roads)
            if (width_m >= 10.0 or r_sw >= 1.8) and line_len >= 55.0:
                for bsi in range(1, n_bus + 1):
                    if len(bus_stops) >= 300:
                        break
                    dist = bsi * bus_spacing - (bus_spacing / 2.0)
                    if dist >= line_len - 6.0:
                        break
                    bs_pt = line.interpolate(dist)
                    p_before = line.interpolate(max(0.0, dist - 1.0))
                    p_after = line.interpolate(min(line_len, dist + 1.0))
                    tang_ang = math.atan2(p_after.y - p_before.y, p_after.x - p_before.x)
                    perp_ang = tang_ang + math.pi / 2.0
                    bs_x = bs_pt.x + math.cos(perp_ang) * (half_cw + 1.6)
                    bs_y = bs_pt.y + math.sin(perp_ang) * (half_cw + 1.6)
                    bs_rec = {
                        "x": round(bs_x, 2),
                        "z": round(bs_y, 2),
                        "y": base_y,
                        "angle_rad": round(tang_ang, 3),
                        "kind": "bus_stop",
                    }
                    bus_stops.append(bs_rec)
                    street_furniture.append(bs_rec)

            # Street Furniture (Benches along wide sidewalks >= 2.2m)
            if r_sw >= 2.2 and line_len >= 55.0:
                bn_dist = line_len * 0.65
                bn_pt = line.interpolate(bn_dist)
                p_before = line.interpolate(max(0.0, bn_dist - 1.0))
                p_after = line.interpolate(min(line_len, bn_dist + 1.0))
                tang_ang = math.atan2(p_after.y - p_before.y, p_after.x - p_before.x)
                perp_ang = tang_ang + math.pi / 2.0
                bn_x = bn_pt.x + math.cos(perp_ang) * (half_cw + 1.6)
                bn_y = bn_pt.y + math.sin(perp_ang) * (half_cw + 1.6)
                street_furniture.append({
                    "x": round(bn_x, 2),
                    "z": round(bn_y, 2),
                    "y": base_y,
                    "angle_rad": round(tang_ang, 3),
                    "kind": "bench",
                })

    return RoadNetworkResult(
        carriageways,
        sidewalks,
        medians,
        bike_lanes,
        crosswalks,
        lane_markings,
        centerlines,
        streetlamps,
        street_trees,
        street_furniture,
        median_trees=median_trees,
        median_flowers=median_flowers,
        trash_bins=trash_bins,
        bus_stops=bus_stops,
    )
