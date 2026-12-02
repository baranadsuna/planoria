# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban Planning & Zoning Engine for QGIS
Module: scene_exporter.py

Builds unified scene_data.json v3 contracts, runs ephemeral local HTTP studio
server, exports standalone portable HTML bundles, generates MPYY Ek-2 / Modelur
feasibility CSV reports, and renders high-res orthographic canvas basemaps.
Clean-room implementation.
"""

import os
import sys
import math
import json
import shutil
import logging
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from typing import Dict, Any, List, Optional, Tuple, Union
from datetime import datetime, timezone

from .themes import get_theme, DEFAULT_THEME_ID

logger = logging.getLogger("Planoria.SceneExporter")


# =============================================================================
# 1. COORDINATE TRANSFORMATION (EPSG:5253 -> Three.js Y-up Local Frame)
# =============================================================================

def _shift_pt(easting: float, northing: float, origin_e: float, origin_n: float) -> List[float]:
    """
    Map EPSG:5253 (E, N) to Three.js right-handed Y-up (x, z):
    x = easting - origin_e (East is +X)
    z = -(northing - origin_n) (North is -Z)
    """
    x = round(easting - origin_e, 2)
    z = round(-(northing - origin_n), 2)
    return [x, z]


def _shift_ring(ring_pts: List[Any], origin_e: float, origin_n: float) -> List[List[float]]:
    """Shift a 2D ring of [E, N] points to local [[x, z], ...]."""
    return [_shift_pt(p[0], p[1], origin_e, origin_n) for p in ring_pts]


def _shift_multi_polygon_rings(rings_depth4: List[Any], origin_e: float, origin_n: float) -> List[List[List[List[float]]]]:
    """
    Shift depth-4 MultiPolygon structure:
    [ [ [ [E, N], ... ], [hole...] ], ... ] -> [ [ [ [x, z], ... ], [hole...] ], ... ]
    """
    out_parts = []
    for poly_part in rings_depth4:
        out_rings = []
        for ring in poly_part:
            out_rings.append(_shift_ring(ring, origin_e, origin_n))
        out_parts.append(out_rings)
    return out_parts


def _origin_to_wgs84(origin_e: float, origin_n: float) -> Tuple[float, float]:
    """
    Convert EPSG:5253 (TUREF / TM27 or TM30) origin (E, N) to WGS84 (lat, lon) in degrees.
    Safe fallback to Izmir (38.42, 27.14) if transformation fails or coordinates invalid.
    """
    fallback = (38.42, 27.14)
    if not (origin_e > 10000.0 and origin_n > 100000.0):
        return fallback
    try:
        from osgeo import osr
        osr.UseExceptions()
        srs5253 = osr.SpatialReference()
        srs5253.ImportFromEPSG(5253)
        srs5253.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        srs4326 = osr.SpatialReference()
        srs4326.ImportFromEPSG(4326)
        srs4326.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        ct = osr.CoordinateTransformation(srs5253, srs4326)
        lon, lat, _ = ct.TransformPoint(float(origin_e), float(origin_n))
        if not (math.isnan(lat) or math.isnan(lon) or math.isinf(lat) or math.isinf(lon)):
            if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
                return round(lat, 6), round(lon, 6)
    except Exception:
        pass
    try:
        import pyproj
        transformer = pyproj.Transformer.from_crs("EPSG:5253", "EPSG:4326", always_xy=True)
        lon, lat = transformer.transform(origin_e, origin_n)
        if not (math.isnan(lat) or math.isnan(lon) or math.isinf(lat) or math.isinf(lon)):
            return round(lat, 6), round(lon, 6)
    except Exception:
        pass
    return fallback


# =============================================================================
# 2. SCENE DATA BUILDER (Contract v3)
# =============================================================================

def build_scene_data(dataset_or_source: Any, options: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Compile a complete Planoria scene_data v3 dictionary from a PlanDataset,
    GPKG path, or project layers dictionary.
    """
    if options is None:
        options = {}

    progress_cb = options.get("progress_callback")

    _last_pct = [0]

    def _report(pct: int, msg: str = ""):
        clamped = max(_last_pct[0], min(100, int(pct)))
        _last_pct[0] = clamped
        if callable(progress_cb):
            try:
                progress_cb(clamped, msg)
            except TypeError:
                try:
                    progress_cb(clamped)
                except Exception:
                    pass

    _report(5, "Resolving spatial dataset & building layers...")

    theme_id = options.get("theme", DEFAULT_THEME_ID)
    active_theme = get_theme(theme_id)

    # Forward strict real-buildings enforcement flag
    has_user_bldg = bool(
        options.get("building_layer")
        or (isinstance(dataset_or_source, dict) and dataset_or_source.get("building_layer"))
    )
    options["has_user_building_layer"] = has_user_bldg

    # Resolve dataset with scaled progress (5% -> 24%)
    def _nip_progress(pct: int, msg: str = ""):
        scaled = 5 + int(max(0, min(100, pct)) * 0.19)
        _report(scaled, msg)

    dataset = dataset_or_source
    if isinstance(dataset_or_source, str):
        from .nip_reader import read_plan_from_gpkg
        dataset = read_plan_from_gpkg(
            dataset_or_source,
            dem_layer=options.get("dem_layer"),
            rules_override=options.get("rules_override"),
            building_layer=options.get("building_layer"),
            progress_callback=_nip_progress,
        )
    elif isinstance(dataset_or_source, dict) and "poly_layer" in dataset_or_source:
        from .nip_reader import read_plan_from_project
        dataset = read_plan_from_project(
            project=dataset_or_source.get("project"),
            polygon_layer=dataset_or_source.get("poly_layer"),
            road_layer=dataset_or_source.get("road_layer"),
            function_field=dataset_or_source.get("func_field"),
            dem_layer=dataset_or_source.get("dem_layer") or options.get("dem_layer"),
            rules_override=options.get("rules_override"),
            building_layer=dataset_or_source.get("building_layer") or options.get("building_layer"),
            progress_callback=_nip_progress,
        )

    # Generate masses & envelopes with scaled progress (25% -> 65%)
    _report(25, "Generating 3D architectural masses & zoning envelopes...")
    from .building_generator import generate_urban_masses
    from .road_generator import generate_road_network
    from .kpi_analyzer import compute_feasibility_kpis
    from .climate_analyzer import (
        fetch_nearest_weather,
        parse_weather_file,
        sample_climate_rasters,
        compute_urban_analytics,
    )

    gen_streetscape = options.get("generate_road_streetscape", options.get("enable_road_cross_sections", True))
    mass_opts = dict(options)
    mass_opts["progress_callback"] = lambda pct, msg="": _report(25 + int(max(0, min(100, pct)) * 0.40), msg)
    mass_results = generate_urban_masses(dataset, mass_opts)
    if len(mass_results) >= 7:
        parcel_recs, env_recs, bldg_recs, trees, courts, boundary_recs, park_features = mass_results[:7]
    else:
        parcel_recs, env_recs, bldg_recs, trees, courts, boundary_recs = mass_results[:6]
        park_features = {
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
        }

    _report(68, "Synthesizing 3D road network & street furniture...")
    road_res = generate_road_network(dataset, generate_streetscape=gen_streetscape)
    (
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
    ) = road_res
    median_trees = getattr(road_res, "median_trees", [])
    median_flowers = getattr(road_res, "median_flowers", [])
    trash_bins = getattr(road_res, "trash_bins", [f for f in street_furniture if f.get("kind") == "trash_bin"])
    bus_stops = getattr(road_res, "bus_stops", [f for f in street_furniture if f.get("kind") == "bus_stop"])

    # Centroid Origin: compute origin_e, origin_n from median (E, N) of parcel exterior coordinates
    parcel_coords_e = []
    parcel_coords_n = []
    for p in parcel_recs:
        rings = p.get("rings")
        if rings and len(rings) > 0 and len(rings[0]) > 0 and len(rings[0][0]) > 0:
            first_pt = rings[0][0][0]
            parcel_coords_e.append(first_pt[0])
            parcel_coords_n.append(first_pt[1])

    if parcel_coords_e and parcel_coords_n:
        sorted_e = sorted(parcel_coords_e)
        sorted_n = sorted(parcel_coords_n)
        mid_idx = len(sorted_e) // 2
        origin_e = round(sorted_e[mid_idx], 2)
        origin_n = round(sorted_n[mid_idx], 2)
    else:
        bbox = getattr(dataset, "bbox_epsg5253", None)
        if bbox and (bbox[2] > bbox[0] or bbox[3] > bbox[1]):
            origin_e = round((bbox[0] + bbox[2]) / 2.0, 2)
            origin_n = round((bbox[1] + bbox[3]) / 2.0, 2)
        else:
            origin_e = 0.0
            origin_n = 0.0

    _report(75, "Transforming coordinates & shifting local features...")

    # Map parcels to local coordinates
    local_parcels = []
    all_local_x = []
    all_local_z = []

    for p in parcel_recs:
        p_copy = dict(p)
        p_copy.pop("polygon", None)
        p_copy.pop("raw_attrs", None)
        if "raw_label" in p:
            p_copy["raw_label"] = p["raw_label"]
        if "rings" in p_copy:
            shifted_rings = _shift_multi_polygon_rings(p_copy["rings"], origin_e, origin_n)
            p_copy["rings"] = shifted_rings
            for part in shifted_rings:
                for ring in part:
                    for pt in ring:
                        all_local_x.append(pt[0])
                        all_local_z.append(pt[1])
        local_parcels.append(p_copy)

    # Map envelopes
    local_envelopes = []
    for env in env_recs:
        env_c = dict(env)
        env_c.pop("polygon", None)
        env_c.pop("raw_attrs", None)
        if "footprint" in env_c and env_c["footprint"]:
            env_c["footprint"] = _shift_ring(env_c["footprint"], origin_e, origin_n)
        if env_c.get("stepback_footprint"):
            env_c["stepback_footprint"] = _shift_ring(env_c["stepback_footprint"], origin_e, origin_n)
        local_envelopes.append(env_c)

    # Map buildings
    local_hospital_helipads = []
    local_buildings = []
    for b in bldg_recs:
        b_c = dict(b)
        b_c.pop("polygon", None)
        b_c.pop("raw_attrs", None)
        if "footprint" in b_c and b_c["footprint"]:
            b_c["footprint"] = _shift_ring(b_c["footprint"], origin_e, origin_n)
            for pt in b_c["footprint"]:
                all_local_x.append(pt[0])
                all_local_z.append(pt[1])
        if "holes" in b_c and b_c["holes"]:
            b_c["holes"] = [_shift_ring(h, origin_e, origin_n) for h in b_c["holes"]]
        if "center" in b_c and b_c["center"]:
            b_c["center"] = _shift_pt(b_c["center"][0], b_c["center"][1], origin_e, origin_n)
        if b_c.get("tower_footprint"):
            b_c["tower_footprint"] = _shift_ring(b_c["tower_footprint"], origin_e, origin_n)
        if b_c.get("awning_edge"):
            b_c["awning_edge"] = _shift_ring(b_c["awning_edge"], origin_e, origin_n)
        if b_c.get("chimneys"):
            b_c["chimneys"] = [
                _shift_pt(ch[0], ch[1], origin_e, origin_n)
                for ch in b_c["chimneys"]
                if len(ch) >= 2
            ]

        # Mosque special
        sp = b_c.get("special")
        if sp and "mosque" in sp:
            msq = dict(sp["mosque"])
            if "minarets" in msq:
                new_minarets = []
                for m in msq["minarets"]:
                    m_c = dict(m)
                    s_pt = _shift_pt(m["x"], m["z"], origin_e, origin_n)
                    m_c["x"], m_c["z"] = s_pt[0], s_pt[1]
                    new_minarets.append(m_c)
                msq["minarets"] = new_minarets
            if msq.get("sadirvan"):
                sadv = dict(msq["sadirvan"])
                s_pt = _shift_pt(sadv["x"], sadv["z"], origin_e, origin_n)
                sadv["x"], sadv["z"] = s_pt[0], s_pt[1]
                msq["sadirvan"] = sadv
            if msq.get("portico"):
                msq["portico"] = _shift_ring(msq["portico"], origin_e, origin_n)
            if msq.get("dome_center"):
                dc = msq["dome_center"]
                s_pt = _shift_pt(dc[0], dc[1], origin_e, origin_n)
                msq["dome_center"] = [s_pt[0], s_pt[1]]
            sp["mosque"] = msq

        # School special
        if sp and "school" in sp:
            sch = dict(sp["school"])
            if "flagpole" in sch and sch["flagpole"]:
                fp = dict(sch["flagpole"])
                s_pt = _shift_pt(fp["x"], fp["z"], origin_e, origin_n)
                fp["x"], fp["z"] = s_pt[0], s_pt[1]
                sch["flagpole"] = fp
            if "court" in sch and sch["court"]:
                crt = dict(sch["court"])
                s_pt = _shift_pt(crt["cx"], crt["cz"], origin_e, origin_n)
                crt["cx"], crt["cz"] = s_pt[0], s_pt[1]
                sch["court"] = crt
            sp["school"] = sch

        # Stadium special
        if sp and "stadium" in sp:
            std = dict(sp["stadium"])
            if "cx" in std and "cz" in std:
                s_pt = _shift_pt(std["cx"], std["cz"], origin_e, origin_n)
                std["cx"], std["cz"] = s_pt[0], s_pt[1]
            sp["stadium"] = std

        # Hospital special (grand campus helipad)
        if sp and "hospital" in sp:
            hsp = dict(sp["hospital"])
            if "helipad_center" in hsp and hsp["helipad_center"]:
                hc = hsp["helipad_center"]
                s_pt = _shift_pt(hc[0], hc[1], origin_e, origin_n)
                hsp["helipad_center"] = [s_pt[0], s_pt[1]]
                if hsp.get("has_helipad"):
                    local_hospital_helipads.append({
                        "id": f"helipad_{b_c.get('id')}",
                        "cx": s_pt[0],
                        "cz": s_pt[1],
                        "base_y": b_c.get("base_y", 0.0) + b_c.get("height_m", 18.0),
                        "radius": hsp.get("helipad_radius", 9.0),
                    })
            sp["hospital"] = hsp

        local_buildings.append(b_c)

    # Map road layers
    def _shift_road_items(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        out = []
        for it in items:
            c = dict(it)
            if "rings" in c:
                c["rings"] = _shift_multi_polygon_rings(c["rings"], origin_e, origin_n)
            out.append(c)
        return out

    local_carriageways = _shift_road_items(carriageways)
    local_sidewalks = _shift_road_items(sidewalks)
    local_medians = _shift_road_items(medians)
    local_bike_lanes = _shift_road_items(bike_lanes)
    local_median_flowers = _shift_road_items(median_flowers)

    # Shift crosswalks
    local_crosswalks = []
    for cw in crosswalks:
        cw_c = dict(cw)
        s_pt = _shift_pt(cw["cx"], cw["cz"], origin_e, origin_n)
        cw_c["cx"], cw_c["cz"] = s_pt[0], s_pt[1]
        local_crosswalks.append(cw_c)

    # Shift lane markings
    local_lane_markings = []
    for lm in lane_markings:
        lm_c = dict(lm)
        if "pts" in lm_c:
            lm_c["pts"] = _shift_ring(lm_c["pts"], origin_e, origin_n)
        local_lane_markings.append(lm_c)

    # Shift centerlines
    local_centerlines = []
    for cl in centerlines:
        cl_c = dict(cl)
        if "pts" in cl_c:
            cl_c["pts"] = _shift_ring(cl_c["pts"], origin_e, origin_n)
        local_centerlines.append(cl_c)

    # Shift props
    all_trees = list(trees) + list(street_trees) + list(median_trees)
    local_trees = []
    for tr in all_trees:
        tr_c = dict(tr)
        s_pt = _shift_pt(tr["x"], tr["z"], origin_e, origin_n)
        tr_c["x"], tr_c["z"] = s_pt[0], s_pt[1]
        local_trees.append(tr_c)

    local_median_trees = []
    for mt in median_trees:
        mt_c = dict(mt)
        s_pt = _shift_pt(mt["x"], mt["z"], origin_e, origin_n)
        mt_c["x"], mt_c["z"] = s_pt[0], s_pt[1]
        local_median_trees.append(mt_c)

    local_streetlamps = []
    for sl in streetlamps:
        sl_c = dict(sl)
        s_pt = _shift_pt(sl["x"], sl["z"], origin_e, origin_n)
        sl_c["x"], sl_c["z"] = s_pt[0], s_pt[1]
        local_streetlamps.append(sl_c)

    local_furniture = []
    for f in street_furniture:
        f_c = dict(f)
        s_pt = _shift_pt(f["x"], f["z"], origin_e, origin_n)
        f_c["x"], f_c["z"] = s_pt[0], s_pt[1]
        local_furniture.append(f_c)

    local_trash_bins = []
    for tb in trash_bins:
        tb_c = dict(tb)
        s_pt = _shift_pt(tb["x"], tb["z"], origin_e, origin_n)
        tb_c["x"], tb_c["z"] = s_pt[0], s_pt[1]
        local_trash_bins.append(tb_c)

    local_bus_stops = []
    for bs in bus_stops:
        bs_c = dict(bs)
        s_pt = _shift_pt(bs["x"], bs["z"], origin_e, origin_n)
        bs_c["x"], bs_c["z"] = s_pt[0], s_pt[1]
        local_bus_stops.append(bs_c)

    local_sports_courts = []
    for sc in courts:
        sc_c = dict(sc)
        s_pt = _shift_pt(sc["cx"], sc["cz"], origin_e, origin_n)
        sc_c["cx"], sc_c["cz"] = s_pt[0], s_pt[1]
        local_sports_courts.append(sc_c)

    # Shift boundaries
    local_boundaries = []
    for bd in boundary_recs:
        bd_c = dict(bd)
        bd_c.pop("polygon", None)
        bd_c.pop("raw_attrs", None)
        if "rings" in bd_c:
            bd_c["rings"] = _shift_multi_polygon_rings(bd_c["rings"], origin_e, origin_n)
        local_boundaries.append(bd_c)

    # Map park features to local space
    local_park_features: Dict[str, Any] = {
        "paths": [],
        "plazas": [],
        "playgrounds": [],
        "benches": [],
        "school_walls": [],
        "flagpoles": [],
        "agri_rows": [],
        "cemetery_walls": [],
        "parking_lots": [],
        "parking_islands": [],
        "disabled_stalls": [],
        "stall_lines": [],
        "parked_cars": [],
        "shrubs": [],
        "fuel_stations": [],
        "park_props": [],
        "crop_plants": [],
        "flower_beds": [],
        "hospital_helipads": list(local_hospital_helipads),
    }
    if isinstance(park_features, dict):
        for p_item in park_features.get("paths", []):
            if isinstance(p_item, dict):
                c_p = dict(p_item)
                if "rings" in c_p:
                    c_p["rings"] = _shift_multi_polygon_rings(c_p["rings"], origin_e, origin_n)
                elif "pts" in c_p:
                    c_p["pts"] = _shift_ring(c_p["pts"], origin_e, origin_n)
                local_park_features["paths"].append(c_p)
            elif isinstance(p_item, list):
                local_park_features["paths"].append({"pts": _shift_ring(p_item, origin_e, origin_n)})

        for pz_item in park_features.get("plazas", []):
            if isinstance(pz_item, dict):
                c_pz = dict(pz_item)
                if "rings" in c_pz:
                    c_pz["rings"] = _shift_multi_polygon_rings(c_pz["rings"], origin_e, origin_n)
                elif "footprint" in c_pz:
                    c_pz["footprint"] = _shift_ring(c_pz["footprint"], origin_e, origin_n)
                elif "pts" in c_pz:
                    c_pz["pts"] = _shift_ring(c_pz["pts"], origin_e, origin_n)
                local_park_features["plazas"].append(c_pz)
            elif isinstance(pz_item, list):
                local_park_features["plazas"].append({"footprint": _shift_ring(pz_item, origin_e, origin_n)})

        for pg_item in park_features.get("playgrounds", []):
            if isinstance(pg_item, dict):
                c_pg = dict(pg_item)
                if "rings" in c_pg:
                    c_pg["rings"] = _shift_multi_polygon_rings(c_pg["rings"], origin_e, origin_n)
                elif "footprint" in c_pg:
                    c_pg["footprint"] = _shift_ring(c_pg["footprint"], origin_e, origin_n)
                elif "pts" in c_pg:
                    c_pg["pts"] = _shift_ring(c_pg["pts"], origin_e, origin_n)
                local_park_features["playgrounds"].append(c_pg)
            elif isinstance(pg_item, list):
                local_park_features["playgrounds"].append({"footprint": _shift_ring(pg_item, origin_e, origin_n)})

        for b_item in park_features.get("benches", []):
            if isinstance(b_item, dict):
                c_b = dict(b_item)
                bx = c_b.get("x", c_b.get("cx", 0.0))
                bz = c_b.get("z", c_b.get("cz", 0.0))
                s_pt = _shift_pt(bx, bz, origin_e, origin_n)
                c_b["x"] = s_pt[0]
                c_b["z"] = s_pt[1]
                local_park_features["benches"].append(c_b)

        # School perimeter walls
        for w_item in park_features.get("school_walls", []):
            if isinstance(w_item, dict):
                c_w = dict(w_item)
                if "rings" in c_w:
                    c_w["rings"] = _shift_multi_polygon_rings(c_w["rings"], origin_e, origin_n)
                elif "pts" in c_w:
                    c_w["pts"] = _shift_ring(c_w["pts"], origin_e, origin_n)
                local_park_features["school_walls"].append(c_w)
            elif isinstance(w_item, list):
                local_park_features["school_walls"].append({"pts": _shift_ring(w_item, origin_e, origin_n)})

        # Flagpoles
        for fp_item in park_features.get("flagpoles", []):
            if isinstance(fp_item, dict):
                c_fp = dict(fp_item)
                fx = c_fp.get("x", c_fp.get("cx", 0.0))
                fz = c_fp.get("z", c_fp.get("cz", 0.0))
                s_pt = _shift_pt(fx, fz, origin_e, origin_n)
                c_fp["x"] = s_pt[0]
                c_fp["z"] = s_pt[1]
                local_park_features["flagpoles"].append(c_fp)
            elif isinstance(fp_item, (list, tuple)) and len(fp_item) >= 2:
                s_pt = _shift_pt(fp_item[0], fp_item[1], origin_e, origin_n)
                local_park_features["flagpoles"].append({"x": s_pt[0], "z": s_pt[1]})

        # Agricultural crop rows
        for ar_item in park_features.get("agri_rows", []):
            if isinstance(ar_item, dict):
                c_ar = dict(ar_item)
                if "rings" in c_ar:
                    c_ar["rings"] = _shift_multi_polygon_rings(c_ar["rings"], origin_e, origin_n)
                elif "pts" in c_ar:
                    c_ar["pts"] = _shift_ring(c_ar["pts"], origin_e, origin_n)
                local_park_features["agri_rows"].append(c_ar)
            elif isinstance(ar_item, list):
                local_park_features["agri_rows"].append({"pts": _shift_ring(ar_item, origin_e, origin_n)})

        # Cemetery walls
        for cw_item in park_features.get("cemetery_walls", []):
            if isinstance(cw_item, dict):
                c_cw = dict(cw_item)
                if "rings" in c_cw:
                    c_cw["rings"] = _shift_multi_polygon_rings(c_cw["rings"], origin_e, origin_n)
                elif "pts" in c_cw:
                    c_cw["pts"] = _shift_ring(c_cw["pts"], origin_e, origin_n)
                local_park_features["cemetery_walls"].append(c_cw)
            elif isinstance(cw_item, list):
                local_park_features["cemetery_walls"].append({"rings": [_shift_ring(cw_item, origin_e, origin_n)]})

        # Parking lot bays and markings
        for pl_item in park_features.get("parking_lots", []):
            if isinstance(pl_item, dict):
                c_pl = dict(pl_item)
                if "rings" in c_pl:
                    c_pl["rings"] = _shift_multi_polygon_rings(c_pl["rings"], origin_e, origin_n)
                elif "footprint" in c_pl:
                    c_pl["footprint"] = _shift_ring(c_pl["footprint"], origin_e, origin_n)
                elif "pts" in c_pl:
                    c_pl["pts"] = _shift_ring(c_pl["pts"], origin_e, origin_n)
                if "aisle_lines" in c_pl and c_pl["aisle_lines"]:
                    c_pl["aisle_lines"] = [
                        _shift_ring(seg, origin_e, origin_n)
                        for seg in c_pl["aisle_lines"]
                        if len(seg) >= 2
                    ]
                local_park_features["parking_lots"].append(c_pl)
            elif isinstance(pl_item, list):
                local_park_features["parking_lots"].append({"rings": [_shift_ring(pl_item, origin_e, origin_n)]})

        # Fuel stations
        for fs_item in park_features.get("fuel_stations", []):
            if isinstance(fs_item, dict):
                c_fs = dict(fs_item)
                if "rings" in c_fs:
                    c_fs["rings"] = _shift_multi_polygon_rings(c_fs["rings"], origin_e, origin_n)
                if "cx" in c_fs and "cz" in c_fs:
                    s_pt = _shift_pt(c_fs["cx"], c_fs["cz"], origin_e, origin_n)
                    c_fs["cx"], c_fs["cz"] = s_pt[0], s_pt[1]
                local_park_features["fuel_stations"].append(c_fs)

        # Park props
        for pp_item in park_features.get("park_props", []):
            if isinstance(pp_item, dict):
                c_pp = dict(pp_item)
                px = c_pp.get("x", c_pp.get("cx", 0.0))
                pz = c_pp.get("z", c_pp.get("cz", 0.0))
                s_pt = _shift_pt(px, pz, origin_e, origin_n)
                c_pp["x"], c_pp["z"] = s_pt[0], s_pt[1]
                local_park_features["park_props"].append(c_pp)

        # Crop plants
        for cp_item in park_features.get("crop_plants", []):
            if isinstance(cp_item, dict):
                c_cp = dict(cp_item)
                cx_c = c_cp.get("x", 0.0)
                cz_c = c_cp.get("z", 0.0)
                s_pt = _shift_pt(cx_c, cz_c, origin_e, origin_n)
                c_cp["x"], c_cp["z"] = s_pt[0], s_pt[1]
                local_park_features["crop_plants"].append(c_cp)

        # Flower beds
        for fb_item in park_features.get("flower_beds", []):
            if isinstance(fb_item, dict):
                c_fb = dict(fb_item)
                if "rings" in c_fb:
                    c_fb["rings"] = _shift_multi_polygon_rings(c_fb["rings"], origin_e, origin_n)
                local_park_features["flower_beds"].append(c_fb)
            elif isinstance(fb_item, list):
                local_park_features["flower_beds"].append({"rings": [_shift_ring(fb_item, origin_e, origin_n)]})

        # Extra hospital helipads from park_features if any
        for hh_item in park_features.get("hospital_helipads", []):
            if isinstance(hh_item, dict):
                c_hh = dict(hh_item)
                if "cx" in c_hh and "cz" in c_hh and not c_hh.get("_shifted"):
                    s_pt = _shift_pt(c_hh["cx"], c_hh["cz"], origin_e, origin_n)
                    c_hh["cx"], c_hh["cz"] = s_pt[0], s_pt[1]
                    c_hh["_shifted"] = True
                local_park_features["hospital_helipads"].append(c_hh)

        # Parking islands (green curbed islands)
        for pi_item in park_features.get("parking_islands", []):
            if isinstance(pi_item, dict):
                c_pi = dict(pi_item)
                if "rings" in c_pi:
                    c_pi["rings"] = _shift_multi_polygon_rings(c_pi["rings"], origin_e, origin_n)
                elif "polygon" in c_pi:
                    c_pi["polygon"] = _shift_ring(c_pi["polygon"], origin_e, origin_n)
                elif "pts" in c_pi:
                    c_pi["pts"] = _shift_ring(c_pi["pts"], origin_e, origin_n)
                local_park_features["parking_islands"].append(c_pi)
            elif isinstance(pi_item, list):
                local_park_features["parking_islands"].append({"rings": [_shift_ring(pi_item, origin_e, origin_n)]})

        # Disabled accessible parking stalls
        for ds_item in park_features.get("disabled_stalls", []):
            if isinstance(ds_item, dict):
                c_ds = dict(ds_item)
                if "polygon" in c_ds:
                    c_ds["polygon"] = _shift_ring(c_ds["polygon"], origin_e, origin_n)
                if "center" in c_ds and len(c_ds["center"]) >= 2:
                    c_ds["center"] = _shift_pt(c_ds["center"][0], c_ds["center"][1], origin_e, origin_n)
                local_park_features["disabled_stalls"].append(c_ds)

        # Parking stall lines
        for sl_item in park_features.get("stall_lines", []):
            if isinstance(sl_item, list) and len(sl_item) >= 2:
                shifted_seg = [_shift_pt(pt[0], pt[1], origin_e, origin_n) for pt in sl_item if len(pt) >= 2]
                local_park_features["stall_lines"].append(shifted_seg)
            elif isinstance(sl_item, dict):
                c_sl = dict(sl_item)
                if "pts" in c_sl:
                    c_sl["pts"] = _shift_ring(c_sl["pts"], origin_e, origin_n)
                local_park_features["stall_lines"].append(c_sl)

        # Parked cars
        for pc_item in park_features.get("parked_cars", []):
            if isinstance(pc_item, dict):
                c_pc = dict(pc_item)
                if "pos" in c_pc and len(c_pc["pos"]) >= 2:
                    c_pc["pos"] = _shift_pt(c_pc["pos"][0], c_pc["pos"][1], origin_e, origin_n)
                elif "x" in c_pc and "z" in c_pc:
                    s_pt = _shift_pt(c_pc["x"], c_pc["z"], origin_e, origin_n)
                    c_pc["x"], c_pc["z"] = s_pt[0], s_pt[1]
                local_park_features["parked_cars"].append(c_pc)

        # Shrubs
        for sh_item in park_features.get("shrubs", []):
            if isinstance(sh_item, dict):
                c_sh = dict(sh_item)
                sx = c_sh.get("x", c_sh.get("cx", 0.0))
                sz = c_sh.get("z", c_sh.get("cz", 0.0))
                s_pt = _shift_pt(sx, sz, origin_e, origin_n)
                c_sh["x"], c_sh["z"] = s_pt[0], s_pt[1]
                local_park_features["shrubs"].append(c_sh)
            elif isinstance(sh_item, (list, tuple)) and len(sh_item) >= 2:
                s_pt = _shift_pt(sh_item[0], sh_item[1], origin_e, origin_n)
                scale = sh_item[2] if len(sh_item) > 2 else 1.0
                local_park_features["shrubs"].append({"x": s_pt[0], "z": s_pt[1], "scale": scale})

    # Shift terrain if present
    local_terrain = None
    terrain_grid = getattr(dataset, "terrain_grid", None)
    if terrain_grid and isinstance(terrain_grid, dict):
        min_e = terrain_grid.get("min_easting", origin_e)
        max_e = terrain_grid.get("max_easting", origin_e)
        min_n = terrain_grid.get("min_northing", origin_n)
        max_n = terrain_grid.get("max_northing", origin_n)

        # Coordinate mapping
        p1 = _shift_pt(min_e, min_n, origin_e, origin_n)
        p2 = _shift_pt(max_e, max_n, origin_e, origin_n)

        local_terrain = {
            "cols": terrain_grid.get("cols", 96),
            "rows": terrain_grid.get("rows", 96),
            "minX": min(p1[0], p2[0]),
            "maxX": max(p1[0], p2[0]),
            "minZ": min(p1[1], p2[1]),
            "maxZ": max(p1[1], p2[1]),
            "minY": terrain_grid.get("min_elev", 0.0),
            "maxY": terrain_grid.get("max_elev", 0.0),
            "min_elev": terrain_grid.get("min_elev", 0.0),
            "max_elev": terrain_grid.get("max_elev", 0.0),
            "min_elev_abs": terrain_grid.get("min_elev_abs", 0.0),
            "heights": terrain_grid.get("heights", []),
        }

    # Outlier-Resistant bounds_local
    core_x = []
    core_z = []
    for b in local_buildings:
        fp = b.get("footprint")
        if fp:
            for pt in fp:
                core_x.append(pt[0])
                core_z.append(pt[1])

    if not core_x:
        for p in local_parcels:
            rings = p.get("rings", [])
            for part in rings:
                for ring in part:
                    for pt in ring:
                        core_x.append(pt[0])
                        core_z.append(pt[1])

    if not core_x:
        core_x = list(all_local_x)
        core_z = list(all_local_z)

    min_x = min(core_x) if core_x else -50.0
    max_x = max(core_x) if core_x else 50.0
    min_z = min(core_z) if core_z else -50.0
    max_z = max(core_z) if core_z else 50.0

    if len(core_x) >= 20:
        sorted_x = sorted(core_x)
        sorted_z = sorted(core_z)
        n_pts = len(sorted_x)
        idx_lo = max(0, int(n_pts * 0.02))
        idx_hi = min(n_pts - 1, int(n_pts * 0.98))

        p02_x, p98_x = sorted_x[idx_lo], sorted_x[idx_hi]
        p02_z, p98_z = sorted_z[idx_lo], sorted_z[idx_hi]

        span_x_full = max_x - min_x
        span_x_core = max(1.0, p98_x - p02_x)
        if span_x_full > 2.2 * span_x_core and span_x_full > 3000.0:
            margin_x = max(100.0, 0.15 * span_x_core)
            min_x = p02_x - margin_x
            max_x = p98_x + margin_x

        span_z_full = max_z - min_z
        span_z_core = max(1.0, p98_z - p02_z)
        if span_z_full > 2.2 * span_z_core and span_z_full > 3000.0:
            margin_z = max(100.0, 0.15 * span_z_core)
            min_z = p02_z - margin_z
            max_z = p98_z + margin_z

    # Filter distant road centerlines, platforms, boundaries, and props
    # so regional outliers never stretch the ground plinth or scene JSON
    core_span = max(max_x - min_x, max_z - min_z)
    dist_limit = max(12000.0, core_span * 2.5)

    def _is_within_dist(item: Dict[str, Any], key: str) -> bool:
        if key in ("pts", "footprint"):
            pts = item.get(key, [])
            if not pts:
                return True
            return math.hypot(pts[0][0], pts[0][1]) <= dist_limit
        elif key == "rings":
            rings = item.get("rings", [])
            if not rings or not rings[0] or not rings[0][0] or not rings[0][0][0]:
                return True
            first_pt = rings[0][0][0]
            return math.hypot(first_pt[0], first_pt[1]) <= dist_limit
        return True

    local_centerlines = [cl for cl in local_centerlines if _is_within_dist(cl, "pts")]
    local_carriageways = [cw for cw in local_carriageways if _is_within_dist(cw, "rings")]
    local_sidewalks = [sw for sw in local_sidewalks if _is_within_dist(sw, "rings")]
    local_medians = [med for med in local_medians if _is_within_dist(med, "rings")]
    local_bike_lanes = [bl for bl in local_bike_lanes if _is_within_dist(bl, "rings")]
    local_boundaries = [bd for bd in local_boundaries if _is_within_dist(bd, "rings")]
    local_crosswalks = [cw for cw in local_crosswalks if math.hypot(cw.get("cx", 0), cw.get("cz", 0)) <= dist_limit]
    local_lane_markings = [lm for lm in local_lane_markings if _is_within_dist(lm, "pts")]
    local_median_flowers = [mf for mf in local_median_flowers if _is_within_dist(mf, "rings")]
    local_trees = [tr for tr in local_trees if math.hypot(tr.get("x", 0), tr.get("z", 0)) <= dist_limit]
    local_median_trees = [tr for tr in local_median_trees if math.hypot(tr.get("x", 0), tr.get("z", 0)) <= dist_limit]
    local_streetlamps = [sl for sl in local_streetlamps if math.hypot(sl.get("x", 0), sl.get("z", 0)) <= dist_limit]
    local_furniture = [f for f in local_furniture if math.hypot(f.get("x", 0), f.get("z", 0)) <= dist_limit]
    local_trash_bins = [tb for tb in local_trash_bins if math.hypot(tb.get("x", 0), tb.get("z", 0)) <= dist_limit]
    local_bus_stops = [bs for bs in local_bus_stops if math.hypot(bs.get("x", 0), bs.get("z", 0)) <= dist_limit]
    local_sports_courts = [sc for sc in local_sports_courts if math.hypot(sc.get("cx", 0), sc.get("cz", 0)) <= dist_limit]

    # Filter park features beyond dist_limit
    local_park_features["paths"] = [p for p in local_park_features["paths"] if _is_within_dist(p, "pts" if "pts" in p else "rings")]
    local_park_features["plazas"] = [p for p in local_park_features["plazas"] if _is_within_dist(p, "footprint" if "footprint" in p else "rings")]
    local_park_features["playgrounds"] = [p for p in local_park_features["playgrounds"] if _is_within_dist(p, "footprint" if "footprint" in p else "rings")]
    local_park_features["benches"] = [b for b in local_park_features["benches"] if math.hypot(b.get("x", 0.0), b.get("z", 0.0)) <= dist_limit]
    local_park_features["school_walls"] = [w for w in local_park_features["school_walls"] if _is_within_dist(w, "pts" if "pts" in w else "rings")]
    local_park_features["flagpoles"] = [fp for fp in local_park_features["flagpoles"] if math.hypot(fp.get("x", 0.0), fp.get("z", 0.0)) <= dist_limit]
    local_park_features["agri_rows"] = [ar for ar in local_park_features["agri_rows"] if _is_within_dist(ar, "pts" if "pts" in ar else "rings")]
    local_park_features["cemetery_walls"] = [cw for cw in local_park_features["cemetery_walls"] if _is_within_dist(cw, "rings")]
    local_park_features["parking_lots"] = [pl for pl in local_park_features["parking_lots"] if _is_within_dist(pl, "footprint" if "footprint" in pl else "rings")]
    local_park_features["parking_islands"] = [pi for pi in local_park_features.get("parking_islands", []) if _is_within_dist(pi, "rings" if "rings" in pi else "polygon")]
    local_park_features["disabled_stalls"] = [ds for ds in local_park_features.get("disabled_stalls", []) if not ds.get("center") or math.hypot(ds["center"][0], ds["center"][1]) <= dist_limit]
    local_park_features["stall_lines"] = [sl for sl in local_park_features.get("stall_lines", []) if (isinstance(sl, list) and sl and math.hypot(sl[0][0], sl[0][1]) <= dist_limit) or isinstance(sl, dict)]
    local_park_features["parked_cars"] = [pc for pc in local_park_features.get("parked_cars", []) if (pc.get("pos") and math.hypot(pc["pos"][0], pc["pos"][1]) <= dist_limit) or math.hypot(pc.get("x", 0.0), pc.get("z", 0.0)) <= dist_limit]
    local_park_features["shrubs"] = [sh for sh in local_park_features.get("shrubs", []) if math.hypot(sh.get("x", 0.0), sh.get("z", 0.0)) <= dist_limit]
    local_park_features["fuel_stations"] = [fs for fs in local_park_features["fuel_stations"] if math.hypot(fs.get("cx", 0.0), fs.get("cz", 0.0)) <= dist_limit]
    local_park_features["park_props"] = [pp for pp in local_park_features["park_props"] if math.hypot(pp.get("x", 0.0), pp.get("z", 0.0)) <= dist_limit]
    local_park_features["crop_plants"] = [cp for cp in local_park_features["crop_plants"] if math.hypot(cp.get("x", 0.0), cp.get("z", 0.0)) <= dist_limit]
    local_park_features["flower_beds"] = [fb for fb in local_park_features.get("flower_beds", []) if _is_within_dist(fb, "rings")]
    local_park_features["hospital_helipads"] = [hh for hh in local_park_features.get("hospital_helipads", []) if math.hypot(hh.get("cx", 0.0), hh.get("cz", 0.0)) <= dist_limit]

    _report(85, "Calculating feasibility KPIs & microclimate...")

    # Feasibility KPIs
    kpis = compute_feasibility_kpis(local_parcels, local_buildings, local_centerlines, options)

    # Microclimate & Weather Ingestion
    weather_path = options.get("weather_path")
    if weather_path and os.path.isfile(weather_path):
        climate_info = parse_weather_file(weather_path)
    elif options.get("wind_dir_deg") is not None or options.get("wind_speed_ms") is not None:
        # Instantaneous 0 ms build from user wind settings / selected station (prevents blocking HTTP latency)
        station_name = options.get("station_name") or "User Wind Settings"
        climate_info = {
            "wind_dir_deg": float(options.get("wind_dir_deg", 45.0)),
            "wind_speed_ms": float(options.get("wind_speed_ms", 4.2)),
            "temp_c": float(options.get("temp_c", 24.0)),
            "solar_mj_m2": float(options.get("solar_mj_m2", 18.5)),
            "station_name": station_name,
            "source": "user_settings",
        }
    else:
        # Fast deterministic fallback without blocking network requests
        station_name = options.get("station_name") or "Default Wind Model"
        climate_info = {
            "wind_dir_deg": 45.0,
            "wind_speed_ms": 4.2,
            "temp_c": 24.0,
            "solar_mj_m2": 18.5,
            "station_name": station_name,
            "source": "user_default",
        }

    # Parameter overrides from UI / Options
    if options.get("wind_dir_deg") is not None:
        try:
            climate_info["wind_dir_deg"] = float(options["wind_dir_deg"])
        except (ValueError, TypeError):
            pass
    if options.get("wind_speed_ms") is not None:
        try:
            climate_info["wind_speed_ms"] = float(options["wind_speed_ms"])
        except (ValueError, TypeError):
            pass
    if options.get("station_name"):
        climate_info["station_name"] = str(options["station_name"])

    # Sample Climate Rasters (LST / NDVI)
    climate_overlays = []
    climate_rasters = options.get("climate_rasters")
    bbox_5253 = getattr(dataset, "bbox_epsg5253", None)
    if not bbox_5253 or bbox_5253[2] <= bbox_5253[0]:
        bbox_5253 = (origin_e + min_x, origin_n - max_z, origin_e + max_x, origin_n - min_z)

    if climate_rasters:
        climate_overlays = sample_climate_rasters(
            climate_rasters,
            bbox_5253,
            local_buildings,
            origin_e,
            origin_n,
        )

    # Urban Morphology & Microclimate Analytics
    bounds_local_dict = {
        "minX": round(min_x, 2),
        "maxX": round(max_x, 2),
        "minZ": round(min_z, 2),
        "maxZ": round(max_z, 2),
    }
    analytics = compute_urban_analytics(
        local_parcels,
        local_buildings,
        climate_info,
        bounds_local_dict,
    )
    analytics["weather_source"] = climate_info.get("source", "user_default")
    analytics["station_name"] = climate_info.get("station_name", "Default Model")
    analytics["temp_c"] = climate_info.get("temp_c")
    analytics["solar_mj_m2"] = climate_info.get("solar_mj_m2")

    source_name = getattr(dataset, "source_name", getattr(dataset, "name", "plan_dataset"))
    schema_detected = getattr(dataset, "schema_detected", getattr(dataset, "schema_kind", "mpyy_birlesik"))

    _report(95, "Compiling unified 3D scene data contract...")

    lat_deg, lon_deg = _origin_to_wgs84(origin_e, origin_n)

    meta = {
        "plugin": "Planoria",
        "version": "2.2.0",
        "schema_version": "2.2",
        "crs": "EPSG:5253",
        "lat_deg": lat_deg,
        "lon_deg": lon_deg,
        "schema_detected": schema_detected,
        "origin_easting": origin_e,
        "origin_northing": origin_n,
        "bounds_local": bounds_local_dict,
        "source_name": source_name,
        "theme": theme_id,
        "quality_preset": str(options.get("quality_preset", "balanced") or "balanced"),
        "has_terrain": local_terrain is not None,
        "has_basemap": False,
        "generated_utc": datetime.now(timezone.utc).isoformat(),
    }

    scene_data = {
        "meta": meta,
        "theme": active_theme,
        "kpis": kpis,
        "stats": kpis,
        "parcels": local_parcels,
        "envelopes": local_envelopes,
        "buildings": local_buildings,
        "park_features": local_park_features,
        "climate": {
            "weather": climate_info,
            "wind_dir_deg": climate_info.get("wind_dir_deg", 45.0),
            "wind_speed_ms": climate_info.get("wind_speed_ms", 4.2),
            "temp_c": climate_info.get("temp_c", 22.0),
            "solar_mj_m2": climate_info.get("solar_mj_m2", 18.0),
            "station_name": climate_info.get("station_name", "Default Model"),
            "source": climate_info.get("source", "user_default"),
            "rasters": climate_overlays,
            "overlays": climate_overlays,
        },
        "analytics": analytics,
        "roads": {
            "carriageways": local_carriageways,
            "sidewalks": local_sidewalks,
            "medians": local_medians,
            "bike_lanes": local_bike_lanes,
            "crosswalks": local_crosswalks,
            "lane_markings": local_lane_markings,
            "centerlines": local_centerlines,
            "median_flowers": local_median_flowers,
            "median_trees": local_median_trees,
            "trash_bins": local_trash_bins,
            "bus_stops": local_bus_stops,
        },
        "props": {
            "trees": local_trees,
            "streetlamps": local_streetlamps,
            "furniture": local_furniture,
            "sports_courts": local_sports_courts,
            "trash_bins": local_trash_bins,
            "bus_stops": local_bus_stops,
            "median_trees": local_median_trees,
            "median_flowers": local_median_flowers,
            "shrubs": local_park_features.get("shrubs", []),
            "parked_cars": local_park_features.get("parked_cars", []),
        },
        "boundaries": local_boundaries,
        "terrain": local_terrain,
    }

    _report(100, "Planoria 3D scene build complete.")

    return scene_data


# =============================================================================
# 3. EPHEMERAL LOCAL HTTP STUDIO SERVER (Unified with AI Render Studio API)
# =============================================================================

from .local_server import (
    LocalStudioServer,
    PlanoriaRequestHandler as _PlanoriaRequestHandler,
)


# =============================================================================
# 4. PORTABLE HTML EXPORTER
# =============================================================================

def export_portable_html(
    scene_data: Dict[str, Any],
    out_path_or_dir: str,
    web_dir: Optional[str] = None,
) -> str:
    """
    Exports a self-contained, offline-compatible portable HTML bundle.
    Copies web_viewer assets and injects scene data into scene_data.json
    and scene_payload.js (window.IMAR_SCENE_DATA).
    """
    if not web_dir:
        pkg_dir = os.path.dirname(os.path.abspath(__file__))
        web_dir = os.path.join(pkg_dir, "web_viewer")

    # Determine destination folder and index.html path
    if out_path_or_dir.lower().endswith(".html"):
        dest_dir = os.path.dirname(os.path.abspath(out_path_or_dir))
        out_html_path = os.path.abspath(out_path_or_dir)
    else:
        dest_dir = os.path.abspath(out_path_or_dir)
        out_html_path = os.path.join(dest_dir, "index.html")

    os.makedirs(dest_dir, exist_ok=True)

    # Copy all static assets from web_viewer
    if os.path.exists(web_dir):
        for item in os.listdir(web_dir):
            s = os.path.join(web_dir, item)
            d = os.path.join(dest_dir, item)
            if item in ("scene_data.json", "scene_payload.js"):
                continue  # will write dynamically
            if os.path.isdir(s):
                if os.path.exists(d):
                    shutil.rmtree(d, ignore_errors=True)
                shutil.copytree(s, d)
            else:
                shutil.copy2(s, d)

    # Write scene_data.json
    json_path = os.path.join(dest_dir, "scene_data.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(scene_data, f, ensure_ascii=False, indent=2, default=str)

    # Write scene_payload.js (for offline file:// execution where fetch might be blocked)
    payload_js_path = os.path.join(dest_dir, "scene_payload.js")
    with open(payload_js_path, "w", encoding="utf-8") as f:
        json_str = json.dumps(scene_data, ensure_ascii=False, default=str)
        f.write(f"/* Planoria Self-Contained Offline Payload */\nwindow.IMAR_SCENE_DATA = {json_str};\n")

    # Ensure target out_html_path exists if custom name was passed
    idx_path = os.path.join(dest_dir, "index.html")
    if out_html_path != idx_path and os.path.exists(idx_path):
        shutil.copy2(idx_path, out_html_path)

    return out_html_path


# =============================================================================
# 5. FEASIBILITY KPI CSV EXPORTER (Modelur / CityEngine & MPYY Ek-2)
# =============================================================================

def export_kpi_csv(scene_data: Dict[str, Any], out_csv_path: str) -> str:
    """
    Exports a comprehensive Modelur/CityEngine & MPYY Ek-2 Feasibility Summary,
    microclimate research analytics, and per-parcel/building CSV table using UTF-8-SIG (Excel-compatible BOM).
    """
    import csv

    out_csv_path = os.path.abspath(out_csv_path)
    os.makedirs(os.path.dirname(out_csv_path), exist_ok=True)

    kpis = scene_data.get("kpis", {})
    meta = scene_data.get("meta", {})
    analytics = scene_data.get("analytics", {})
    parcels = scene_data.get("parcels", [])
    buildings = scene_data.get("buildings", [])
    comp = kpis.get("compliance", {})

    with open(out_csv_path, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)

        # 1. Header & Metadata
        writer.writerow(["# Planoria Urban Planning & Feasibility Report"])
        writer.writerow(["Source Name", meta.get("source_name", "Planoria")])
        writer.writerow(["CRS Standard", meta.get("crs", "EPSG:5253")])
        writer.writerow(["Schema Detected", meta.get("schema_detected", "mpyy_birlesik")])
        writer.writerow(["Generated UTC", meta.get("generated_utc", "")])
        writer.writerow([])

        # 2. Key Feasibility Scorecard (Modelur / CityEngine & MPYY Ek-2)
        writer.writerow(["## 1. Feasibility & Capacity Scorecard"])
        writer.writerow(["Metric", "Value", "Unit", "Regulatory Standard / Benchmark"])
        writer.writerow(["Total Plan Area", kpis.get("total_plan_area_m2", 0.0), "m²", "Master Plan Boundary Area"])
        writer.writerow(["Total Residential Area", kpis.get("residential_area_m2", 0.0), "m²", "Residential Land Allocation"])
        writer.writerow(["Total Built Footprint", kpis.get("built_footprint_m2", 0.0), "m²", "Ground Coverage (Taban Alanı)"])
        writer.writerow(["Average Plan TAKS", kpis.get("avg_taks", 0.0), "-", f"Allowed TAKS: {kpis.get('max_allowed_taks', 0.40)}"])
        writer.writerow(["Total Gross Floor Area (GFA)", kpis.get("total_gfa_m2", 0.0), "m²", "Total Floor Space (Emsal İnşaat Alanı)"])
        writer.writerow(["Average Plan KAKS (FAR)", kpis.get("avg_kaks", 0.0), "-", f"Allowed KAKS: {kpis.get('max_allowed_kaks', 1.75)}"])
        writer.writerow(["Estimated Housing Units", kpis.get("est_housing_units", 0), "units", "Estimated based on 110 m² avg unit"])
        writer.writerow(["Estimated Population", kpis.get("est_population", 0), "persons", "Based on TÜİK avg household size 3.1"])
        writer.writerow(["Estimated Employment / Jobs", kpis.get("est_jobs", 0), "jobs", "Commercial & Service employment"])
        writer.writerow(["Required Parking Spaces", kpis.get("required_parking_spaces", 0), "stalls", "Otopark Yönetmeliği (PAİY standard)"])
        writer.writerow(["Total Green Open Space", kpis.get("green_area_m2", 0.0), "m²", "Parks, Playgrounds & Green Corridors"])
        writer.writerow(["Green Space per Capita", kpis.get("green_per_capita_m2", 0.0), "m²/capita", f"MPYY Ek-2 Target: {kpis.get('mpyy_ek2_green_target_m2', 10.0)} m²/capita"])
        writer.writerow(["Total Road Length", kpis.get("road_length_m", 0.0), "m", "Centerline network length"])
        writer.writerow([])

        # 3. Regulatory Compliance & Alerts
        writer.writerow(["## 2. Statutory Compliance Audit (PAİY & MPYY Ek-2)"])
        writer.writerow(["Check", "Status", "Note"])
        writer.writerow(["TAKS Compliance", "PASS" if comp.get("taks_ok") else "FAIL", "Within statutory maximum coverage"])
        writer.writerow(["KAKS (FAR) Compliance", "PASS" if comp.get("kaks_ok") else "FAIL", "Within statutory density envelopes"])
        writer.writerow(["MPYY Ek-2 Green per Capita", "PASS" if comp.get("green_ek2_ok") else "FAIL", ">= 10.0 m² per person requirement"])
        alerts = comp.get("alerts", [])
        if alerts:
            for al in alerts:
                writer.writerow(["ALERT", "WARNING", al])
        else:
            writer.writerow(["Alerts", "CLEAR", "Zero zoning or statutory violations detected"])
        writer.writerow([])

        # 4. Microclimate & Morphology Analytics (Oke 1982, Stewart & Oke 2012)
        if analytics:
            writer.writerow(["## 3. Microclimate & Urban Morphology Analytics"])
            writer.writerow(["Indicator", "Value", "Unit", "Methodology / Standards"])
            writer.writerow(["Mean UHI Vulnerability Index", analytics.get("mean_uhi", 0.0), "0..100", "Oke (1982) LCZ canyon trapping & green proximity"])
            writer.writerow(["Peak UHI Vulnerability Index", analytics.get("max_uhi", 0.0), "0..100", "Maximum localized heat vulnerability score"])
            writer.writerow(["Mean Sky View Factor (SVF)", analytics.get("mean_svf", 0.0), "0..1", "16-azimuth horizon ray casting"])
            writer.writerow(["Mean Viewshed Openness", analytics.get("mean_view_openness_pct", 0.0), "%", "Percentage of unobstructed rays (< 18° elevation)"])
            writer.writerow(["Mean Wind Blockage Score", analytics.get("mean_wind_blockage", 0.0), "0..100", "Frontal projected area ratio vs prevailing wind"])
            writer.writerow(["Prevailing Wind Direction", f"{analytics.get('wind_dir_deg', 45.0)}°", "deg", "Meteorological wind approach angle"])
            writer.writerow(["Prevailing Wind Speed", f"{analytics.get('wind_speed_ms', 4.2)} m/s", "m/s", "Mean near-surface wind speed"])
            writer.writerow(["Rising Height Count", analytics.get("rising_count", 0), "bldgs", "Step-up height delta >= +3.0m vs neighbors"])
            writer.writerow(["Dropping Height Count", analytics.get("dropping_count", 0), "bldgs", "Step-down height delta <= -3.0m vs neighbors"])
            writer.writerow([])

        # 5. Land-Use Groups Breakdown
        writer.writerow(["## 4. Land-Use Distribution"])
        writer.writerow(["Land-Use Group", "Area (m²)", "Share (%)", "Gross Floor Area (m²)"])
        total_a = kpis.get("total_plan_area_m2", 0.0) or 1.0
        group_areas = kpis.get("group_areas_m2", {})
        group_gfa = kpis.get("group_gfa_m2", {})
        for grp, area in group_areas.items():
            pct = round((area / total_a) * 100.0, 2)
            gfa = group_gfa.get(grp, 0.0)
            writer.writerow([grp.replace("_", " ").title(), area, f"{pct}%", gfa])
        writer.writerow([])

        # 6. Parcel Inventory Table
        writer.writerow(["## 5. Detailed Parcel Inventory"])
        writer.writerow([
            "Parcel_ID",
            "Category",
            "Group",
            "Label",
            "MPYY_Type",
            "Status_Kind",
            "Area_m2",
            "TAKS",
            "KAKS",
            "Max_Floors",
            "Max_Height_m",
            "Statutory_Basis",
        ])
        for p in parcels:
            writer.writerow([
                p.get("id", ""),
                p.get("category", ""),
                p.get("group", ""),
                p.get("label", ""),
                p.get("mpyy_type", ""),
                p.get("status_kind", ""),
                p.get("area_m2", 0.0),
                p.get("taks", 0.0),
                p.get("kaks", 0.0),
                p.get("floors", 0),
                p.get("height_m", 0.0),
                p.get("law_basis", ""),
            ])
        writer.writerow([])

        # 7. Building Massing & Microclimate Inventory Table
        writer.writerow(["## 6. Detailed Building Massing & Microclimate Inventory"])
        writer.writerow([
            "Building_ID",
            "Parcel_ID",
            "Category",
            "Group",
            "Archetype",
            "Label",
            "Footprint_m2",
            "Floors",
            "GFA_m2",
            "Height_m",
            "Roof_Type",
            "Podium_Floors",
            "UHI_Index",
            "LST_Mean",
            "NDVI_Mean",
            "Wind_Frontal_Ratio",
            "Wind_Blockage",
            "SVF",
            "View_Openness_Pct",
            "Height_Delta_m",
            "Height_Trend",
            "Solar_Hours",
            "UTCI_C",
            "Compliance_Pass",
            "Statutory_Basis",
        ])
        for b in buildings:
            writer.writerow([
                b.get("id", ""),
                b.get("parcel_id", ""),
                b.get("category", ""),
                b.get("group", ""),
                b.get("archetype", ""),
                b.get("label", ""),
                b.get("footprint_area_m2", 0.0),
                b.get("floors", 0),
                b.get("gfa_m2", 0.0),
                b.get("height_m", 0.0),
                b.get("roof_type", ""),
                b.get("podium_floors", 0),
                b.get("uhi_index", ""),
                b.get("lst_mean", "") if b.get("lst_mean") is not None else "",
                b.get("ndvi_mean", "") if b.get("ndvi_mean") is not None else "",
                b.get("wind_frontal_ratio", ""),
                b.get("wind_blockage_score", ""),
                b.get("svf", ""),
                b.get("view_openness_pct", ""),
                b.get("height_delta_m", ""),
                b.get("height_trend", ""),
                b.get("solar_hours", ""),
                b.get("utci_c", ""),
                "PASS" if b.get("compliance_pass") is True else ("FAIL" if b.get("compliance_pass") is False else ""),
                b.get("law_basis", ""),
            ])

    return out_csv_path


# =============================================================================
# 6. CANVAS BASEMAP RENDERER (Safe Headless / Desktop QGIS Painter)
# =============================================================================

def export_canvas_basemap(
    project: Any = None,
    bounds_epsg5253: Optional[Tuple[float, float, float, float]] = None,
    out_png_path: Optional[str] = None,
    max_px: int = 2048,
) -> Optional[bytes]:
    """
    Renders high-resolution orthographic canvas basemap if non-Planoria layers
    exist in the project. Safe in both headless and GUI environments.
    """
    try:
        from qgis.core import (
            QgsProject,
            QgsMapSettings,
            QgsRectangle,
            QgsCoordinateReferenceSystem,
            QgsMapRendererCustomPainterJob,
        )
        from qgis.PyQt.QtCore import QSize
        from qgis.PyQt.QtGui import QImage, QPainter, QColor

        proj = project or QgsProject.instance()
        if not proj:
            return None

        layers = [
            lyr for lyr in proj.mapLayers().values()
            if lyr.isValid() and not lyr.name().startswith("PF_3D_")
        ]
        if not layers:
            return None

        crs = QgsCoordinateReferenceSystem("EPSG:5253")

        # Determine extent
        if bounds_epsg5253:
            extent = QgsRectangle(*bounds_epsg5253)
        else:
            extent = proj.mapLayers()[list(proj.mapLayers().keys())[0]].extent()

        if extent.isEmpty() or extent.width() <= 0 or extent.height() <= 0:
            return None

        # Compute aspect-ratio dimensions up to max_px
        aspect = extent.width() / extent.height()
        if aspect >= 1.0:
            w = max_px
            h = max(1, int(max_px / aspect))
        else:
            h = max_px
            w = max(1, int(max_px * aspect))

        map_settings = QgsMapSettings()
        map_settings.setDestinationCrs(crs)
        map_settings.setLayers(layers)
        map_settings.setExtent(extent)
        map_settings.setOutputSize(QSize(w, h))
        map_settings.setBackgroundColor(QColor(0, 0, 0, 0))

        image = QImage(QSize(w, h), QImage.Format.Format_ARGB32_Premultiplied)
        image.fill(QColor(0, 0, 0, 0))

        painter = QPainter(image)
        try:
            job = QgsMapRendererCustomPainterJob(map_settings, painter)
            job.start()
            job.waitForFinished()
        finally:
            painter.end()

        # Save to buffer
        from qgis.PyQt.QtCore import QByteArray, QBuffer, QIODevice
        byte_array = QByteArray()
        buffer = QBuffer(byte_array)
        buffer.open(QIODevice.OpenModeFlag.WriteOnly)
        image.save(buffer, "PNG")
        buffer.close()
        png_bytes = bytes(byte_array)

        if out_png_path:
            os.makedirs(os.path.dirname(os.path.abspath(out_png_path)), exist_ok=True)
            with open(out_png_path, "wb") as f:
                f.write(png_bytes)

        return png_bytes
    except Exception as ex:
        logger.debug("export_canvas_basemap encountered exception (safe fallback): %s", ex)
        return None
