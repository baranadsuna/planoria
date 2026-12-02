# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: kpi_analyzer.py

Modelur & MPYY Ek-2 urban feasibility analyzer.
Computes real-time urban indicators: built footprint, average and maximum allowable
TAKS, total GFA, average and maximum allowable KAKS, estimated housing units,
population, commercial jobs, mandatory parking requirements (Otopark Yonetmeligi),
green space per capita vs MPYY Ek-2 10.0 m2/capita standard, and statutory compliance alerts.
Clean-room implementation.
"""

import math
from typing import Dict, Any, List, Optional, Union

from .turkish_zoning_rules import (
    AVG_UNIT_M2,
    HOUSEHOLD_SIZE,
    JOB_M2_COMMERCIAL,
    JOB_M2_INDUSTRIAL,
    PARKING_PER_UNIT,
    PARKING_PER_100M2_COMM,
    MPYY_EK2_GREEN_TARGET_PER_CAPITA,
)


def compute_feasibility_kpis(
    parcels: List[Dict[str, Any]],
    buildings: List[Dict[str, Any]],
    road_centerlines: Optional[List[Dict[str, Any]]] = None,
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Compute complete urban development feasibility KPIs, demographics,
    parking requirements, and MPYY Ek-2 green space compliance scorecard.

    Supports both local Three.js coordinates and EPSG:5253 coordinates.
    """
    if options is None:
        options = {}

    opts = options or {}
    avg_unit_m2 = float(opts.get("avg_unit_m2") or AVG_UNIT_M2)
    household_size = float(opts.get("household_size") or HOUSEHOLD_SIZE)
    job_m2_comm = float(opts.get("job_m2_commercial") or JOB_M2_COMMERCIAL)
    job_m2_ind = float(opts.get("job_m2_industrial") or JOB_M2_INDUSTRIAL)
    parking_unit = float(opts.get("parking_per_unit") or PARKING_PER_UNIT)
    parking_comm = float(opts.get("parking_per_100m2_comm") or PARKING_PER_100M2_COMM)
    green_target = float(opts.get("green_target_m2") or MPYY_EK2_GREEN_TARGET_PER_CAPITA)

    # 1. Parcel Statistics
    parcel_count = len(parcels)
    total_plan_area_m2 = 0.0
    residential_parcel_area_m2 = 0.0
    green_area_m2 = 0.0
    buildable_parcel_area_m2 = 0.0
    max_allowed_fp_m2 = 0.0
    max_allowed_gfa_m2 = 0.0

    category_counts: Dict[str, int] = {}
    group_areas_m2: Dict[str, float] = {}

    for p in parcels:
        cat = str(p.get("category", "other"))
        grp = str(p.get("group", "other"))
        area = float(p.get("area_m2", 0.0))

        total_plan_area_m2 += area
        category_counts[cat] = category_counts.get(cat, 0) + 1
        group_areas_m2[grp] = group_areas_m2.get(grp, 0.0) + area

        is_buildable = cat not in ("park_green", "forest", "agriculture", "water", "road_platform", "boundary")
        if is_buildable:
            buildable_parcel_area_m2 += area
            taks = float(p.get("taks", 0.35))
            kaks = float(p.get("kaks", 1.50))
            max_allowed_fp_m2 += area * taks
            max_allowed_gfa_m2 += area * kaks

        if grp == "residential" or cat.startswith("residential"):
            residential_parcel_area_m2 += area
        elif cat == "mixed_use":
            residential_parcel_area_m2 += area * 0.60

        if grp == "green" or cat in ("park_green", "forest"):
            green_area_m2 += area

    # 2. Building Statistics
    building_count = len(buildings)
    built_footprint_m2 = 0.0
    total_gfa_m2 = 0.0
    residential_gfa_m2 = 0.0
    commercial_gfa_m2 = 0.0
    industrial_gfa_m2 = 0.0

    group_gfa_m2: Dict[str, float] = {}

    for b in buildings:
        cat = str(b.get("category", "other"))
        grp = str(b.get("group", "other"))

        fp_area = float(b.get("footprint_area_m2", 0.0))
        if fp_area <= 0.0:
            # Calculate from polygon footprint if needed
            fp_pts = b.get("footprint", [])
            if len(fp_pts) >= 3:
                # Shoelace formula
                n_pts = len(fp_pts)
                s = 0.0
                for i in range(n_pts):
                    j = (i + 1) % n_pts
                    s += fp_pts[i][0] * fp_pts[j][1] - fp_pts[j][0] * fp_pts[i][1]
                fp_area = abs(s) / 2.0

        floors = int(b.get("floors", 1))
        b_gfa = float(b.get("gfa_m2", 0.0))
        if b_gfa <= 0.0:
            b_gfa = fp_area * max(1, floors)

        built_footprint_m2 += fp_area
        total_gfa_m2 += b_gfa
        group_gfa_m2[grp] = group_gfa_m2.get(grp, 0.0) + b_gfa

        if grp == "residential" or cat.startswith("residential"):
            residential_gfa_m2 += b_gfa
        elif cat == "mixed_use":
            # Mixed-use: 65% residential, 35% ground/podium commercial
            residential_gfa_m2 += b_gfa * 0.65
            commercial_gfa_m2 += b_gfa * 0.35
        elif grp == "commercial" or cat in ("commercial", "tourism"):
            commercial_gfa_m2 += b_gfa
        elif grp == "industrial" or cat == "industrial":
            industrial_gfa_m2 += b_gfa

    # 3. Road Network Length
    total_road_length_m = 0.0
    if road_centerlines:
        for cl in road_centerlines:
            pts = cl.get("pts", [])
            if len(pts) >= 2:
                r_len = 0.0
                for i in range(1, len(pts)):
                    dx = pts[i][0] - pts[i - 1][0]
                    dz = pts[i][1] - pts[i - 1][1]
                    r_len += math.hypot(dx, dz)
                total_road_length_m += r_len

    # 4. Averages & Statutory Limits
    ref_area = buildable_parcel_area_m2 if buildable_parcel_area_m2 > 0.0 else total_plan_area_m2
    avg_taks = round(built_footprint_m2 / max(1.0, ref_area), 3) if ref_area > 0.0 else 0.0
    max_allowed_taks = round(max_allowed_fp_m2 / max(1.0, ref_area), 3) if ref_area > 0.0 else 0.35

    avg_kaks = round(total_gfa_m2 / max(1.0, ref_area), 2) if ref_area > 0.0 else 0.0
    max_allowed_kaks = round(max_allowed_gfa_m2 / max(1.0, ref_area), 2) if ref_area > 0.0 else 1.50

    # 5. Demographics & Feasibility Metrics
    est_housing_units = int(round(residential_gfa_m2 / max(20.0, avg_unit_m2)))
    est_population = int(round(est_housing_units * household_size))
    est_jobs = int(round(
        (commercial_gfa_m2 / max(10.0, job_m2_comm)) +
        (industrial_gfa_m2 / max(10.0, job_m2_ind))
    ))

    # Required Parking (Turkish Parking Regulation standard)
    req_parking_res = est_housing_units * parking_unit
    req_parking_comm = (commercial_gfa_m2 / 100.0) * parking_comm
    required_parking_spaces = int(round(req_parking_res + req_parking_comm))

    # Green per Capita vs MPYY Ek-2
    green_per_capita = round(green_area_m2 / max(1, est_population), 2) if est_population > 0 else 0.0

    # 6. Compliance Evaluation & Statutory Alerts
    alerts: List[str] = []

    # TAKS Compliance (Allow 2% numerical leeway for rotated polygon intersection)
    taks_ok = built_footprint_m2 <= (max_allowed_fp_m2 * 1.02) or (avg_taks <= max_allowed_taks + 0.015)
    if not taks_ok:
        alerts.append(
            f"TAKS Exceeded: Built footprint ({built_footprint_m2:,.1f} m2) exceeds allowable max ({max_allowed_fp_m2:,.1f} m2)."
        )

    # KAKS Compliance
    kaks_ok = total_gfa_m2 <= (max_allowed_gfa_m2 * 1.02) or (avg_kaks <= max_allowed_kaks + 0.05)
    if not kaks_ok:
        alerts.append(
            f"KAKS / FAR Exceeded: Total GFA ({total_gfa_m2:,.1f} m2) exceeds allowable max ({max_allowed_gfa_m2:,.1f} m2)."
        )

    # MPYY Ek-2 Green Target Compliance (10.0 m2 per capita)
    green_ek2_ok = (green_per_capita >= green_target) or (est_population == 0)
    if not green_ek2_ok:
        deficit = round(green_target - green_per_capita, 2)
        alerts.append(
            f"MPYY Ek-2 Green Space Deficit: {green_per_capita:.1f} m2/capita is below 10.0 m2/capita minimum (Deficit: {deficit:.1f} m2/person)."
        )

    return {
        "parcel_count": parcel_count,
        "building_count": building_count,
        "total_plan_area_m2": round(total_plan_area_m2, 2),
        "residential_area_m2": round(residential_parcel_area_m2, 2),
        "built_footprint_m2": round(built_footprint_m2, 2),
        "avg_taks": avg_taks,
        "max_allowed_taks": max_allowed_taks,
        "total_gfa_m2": round(total_gfa_m2, 2),
        "avg_kaks": avg_kaks,
        "max_allowed_kaks": max_allowed_kaks,
        "est_housing_units": est_housing_units,
        "est_population": est_population,
        "est_jobs": est_jobs,
        "required_parking_spaces": required_parking_spaces,
        "green_area_m2": round(green_area_m2, 2),
        "green_per_capita_m2": green_per_capita,
        "mpyy_ek2_green_target_m2": green_target,
        "road_length_m": round(total_road_length_m, 2),
        "category_counts": category_counts,
        "group_areas_m2": {k: round(v, 2) for k, v in group_areas_m2.items()},
        "group_gfa_m2": {k: round(v, 2) for k, v in group_gfa_m2.items()},
        "compliance": {
            "taks_ok": taks_ok,
            "kaks_ok": kaks_ok,
            "green_ek2_ok": green_ek2_ok,
            "alerts": alerts,
        },
    }
