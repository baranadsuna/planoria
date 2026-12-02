# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban Planning & Zoning Engine for QGIS
Module: qgis_result_exporter.py

Clean-room bidirectional spatial result exporter. Reconstructs real-world
EPSG:5253 coordinates from Three.js local coordinate frame (Easting = origin_e + x,
Northing = origin_n - z) and exports production-grade GeoPackages containing:
1. 'planoria_buildings_3d' (Polygon, EPSG:5253) with microclimate and statutory attributes.
2. 'planoria_parcels_zoning' (MultiPolygon, EPSG:5253) with statutory density and zoning controls.

Optionally adds exported layers directly to active QgsProject with an automated
thematic Graduated UHI renderer.
"""

import os
import math
import logging
from typing import Dict, Any, List, Optional

from osgeo import ogr, osr

logger = logging.getLogger("Planoria.QgisResultExporter")


def export_results_to_gpkg(
    scene_data: Dict[str, Any],
    out_gpkg_path: str,
    add_to_project: bool = True,
) -> Dict[str, Any]:
    """
    Exports 3D urban masses and zoning parcels to a standardized OGC GeoPackage in EPSG:5253.

    Reconstructs exact real coordinates:
      Easting = origin_e + local_x
      Northing = origin_n - local_z

    Creates two layers:
      1. 'planoria_buildings_3d': Polygon layer with height, GFA, floors, and microclimate indicators.
      2. 'planoria_parcels_zoning': MultiPolygon layer with statutory zoning controls.

    Parameters
    ----------
    scene_data : Dict[str, Any]
        Standard Planoria scene_data contract.
    out_gpkg_path : str
        Target .gpkg filesystem path.
    add_to_project : bool
        If True and running inside QGIS Desktop or active QgsProject context,
        loads the layers and applies a clean graduated UHI renderer.

    Returns
    -------
    Dict[str, Any]
        Summary containing {"gpkg_path": ..., "buildings_written": n_b, "parcels_written": n_p}.
    """
    out_gpkg_path = os.path.abspath(out_gpkg_path)
    os.makedirs(os.path.dirname(out_gpkg_path), exist_ok=True)

    meta = scene_data.get("meta", {})
    origin_e = float(meta.get("origin_easting", 0.0))
    origin_n = float(meta.get("origin_northing", 0.0))

    # Configure Spatial Reference System (EPSG:5253 - TUREF / TM30 or TM27)
    osr.UseExceptions()
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(5253)
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)

    driver = ogr.GetDriverByName("GPKG")
    if os.path.exists(out_gpkg_path):
        try:
            driver.DeleteDataSource(out_gpkg_path)
        except Exception:
            pass

    ds = driver.CreateDataSource(out_gpkg_path)
    if ds is None:
        raise IOError(f"Could not create GeoPackage dataset at '{out_gpkg_path}'.")

    # -------------------------------------------------------------------------
    # 1. LAYER: planoria_buildings_3d (wkbPolygon, EPSG:5253)
    # -------------------------------------------------------------------------
    bldg_layer = ds.CreateLayer("planoria_buildings_3d", srs, ogr.wkbPolygon)

    bldg_fields = [
        ("bldg_id", ogr.OFTString, 64),
        ("parcel_id", ogr.OFTString, 64),
        ("category", ogr.OFTString, 64),
        ("floors", ogr.OFTInteger, 0),
        ("height_m", ogr.OFTReal, 0),
        ("gfa_m2", ogr.OFTReal, 0),
        ("source", ogr.OFTString, 32),
        ("uhi_index", ogr.OFTReal, 0),
        ("utci_c", ogr.OFTReal, 0),
        ("solar_hours", ogr.OFTReal, 0),
        ("svf", ogr.OFTReal, 0),
        ("view_openness", ogr.OFTReal, 0),
        ("wind_block", ogr.OFTReal, 0),
        ("height_delta", ogr.OFTReal, 0),
        ("compliance", ogr.OFTString, 16),
    ]

    for f_name, f_type, f_width in bldg_fields:
        f_defn = ogr.FieldDefn(f_name, f_type)
        if f_width > 0:
            f_defn.SetWidth(f_width)
        bldg_layer.CreateField(f_defn)

    bldg_defn = bldg_layer.GetLayerDefn()
    buildings = scene_data.get("buildings", [])
    n_buildings = 0

    for b in buildings:
        fp = b.get("footprint", [])
        if not fp or len(fp) < 3:
            continue

        # Build Polygon Geometry (E = origin_e + x, N = origin_n - z)
        poly_geom = ogr.Geometry(ogr.wkbPolygon)
        ring_geom = ogr.Geometry(ogr.wkbLinearRing)

        for pt in fp:
            e = origin_e + float(pt[0])
            n = origin_n - float(pt[1])
            ring_geom.AddPoint_2D(round(e, 3), round(n, 3))
        ring_geom.CloseRings()
        poly_geom.AddGeometry(ring_geom)

        holes = b.get("holes", [])
        for h in holes:
            if h and len(h) >= 3:
                h_ring = ogr.Geometry(ogr.wkbLinearRing)
                for pt in h:
                    e = origin_e + float(pt[0])
                    n = origin_n - float(pt[1])
                    h_ring.AddPoint_2D(round(e, 3), round(n, 3))
                h_ring.CloseRings()
                poly_geom.AddGeometry(h_ring)

        feat = ogr.Feature(bldg_defn)
        feat.SetGeometry(poly_geom)
        feat.SetField("bldg_id", str(b.get("id", "")))
        feat.SetField("parcel_id", str(b.get("parcel_id", "")))
        feat.SetField("category", str(b.get("category", "")))
        feat.SetField("floors", int(b.get("floors", 1)))
        feat.SetField("height_m", float(b.get("height_m", 0.0)))
        feat.SetField("gfa_m2", float(b.get("gfa_m2", 0.0)))
        feat.SetField("source", str(b.get("source", "procedural")))
        feat.SetField("uhi_index", float(b.get("uhi_index", 0.0)))
        feat.SetField("utci_c", float(b.get("utci_c", 24.0)))
        feat.SetField("solar_hours", float(b.get("solar_hours", 0.0)))
        feat.SetField("svf", float(b.get("svf", 1.0)))
        feat.SetField("view_openness", float(b.get("view_openness_pct", 100.0)))
        feat.SetField("wind_block", float(b.get("wind_blockage_score", 0.0)))
        feat.SetField("height_delta", float(b.get("height_delta_m", 0.0)))

        comp_val = "PASS" if b.get("compliance_pass") else "FAIL"
        feat.SetField("compliance", comp_val)

        bldg_layer.CreateFeature(feat)
        feat = None
        n_buildings += 1

    # -------------------------------------------------------------------------
    # 2. LAYER: planoria_parcels_zoning (wkbMultiPolygon, EPSG:5253)
    # -------------------------------------------------------------------------
    parcel_layer = ds.CreateLayer("planoria_parcels_zoning", srs, ogr.wkbMultiPolygon)

    parcel_fields = [
        ("parcel_id", ogr.OFTString, 64),
        ("category", ogr.OFTString, 64),
        ("group", ogr.OFTString, 64),
        ("raw_label", ogr.OFTString, 128),
        ("area_m2", ogr.OFTReal, 0),
        ("taks", ogr.OFTReal, 0),
        ("kaks", ogr.OFTReal, 0),
        ("floors", ogr.OFTInteger, 0),
        ("color_hex", ogr.OFTString, 16),
    ]

    for f_name, f_type, f_width in parcel_fields:
        f_defn = ogr.FieldDefn(f_name, f_type)
        if f_width > 0:
            f_defn.SetWidth(f_width)
        parcel_layer.CreateField(f_defn)

    parcel_defn = parcel_layer.GetLayerDefn()
    parcels = scene_data.get("parcels", [])
    n_parcels = 0

    for p in parcels:
        rings_depth4 = p.get("rings", [])
        if not rings_depth4:
            continue

        multi_geom = ogr.Geometry(ogr.wkbMultiPolygon)

        for poly_part in rings_depth4:
            if not poly_part:
                continue
            part_geom = ogr.Geometry(ogr.wkbPolygon)
            for r_idx, ring in enumerate(poly_part):
                if not ring or len(ring) < 3:
                    continue
                r_geom = ogr.Geometry(ogr.wkbLinearRing)
                for pt in ring:
                    e = origin_e + float(pt[0])
                    n = origin_n - float(pt[1])
                    r_geom.AddPoint_2D(round(e, 3), round(n, 3))
                r_geom.CloseRings()
                part_geom.AddGeometry(r_geom)

            if not part_geom.IsEmpty():
                multi_geom.AddGeometry(part_geom)

        if multi_geom.IsEmpty():
            continue

        feat = ogr.Feature(parcel_defn)
        feat.SetGeometry(multi_geom)
        feat.SetField("parcel_id", str(p.get("id", "")))
        feat.SetField("category", str(p.get("category", "")))
        feat.SetField("group", str(p.get("group", "")))
        feat.SetField("raw_label", str(p.get("label", "")))
        feat.SetField("area_m2", float(p.get("area_m2", 0.0)))
        feat.SetField("taks", float(p.get("taks", 0.0)))
        feat.SetField("kaks", float(p.get("kaks", 0.0)))
        feat.SetField("floors", int(p.get("floors", 0)))
        feat.SetField("color_hex", str(p.get("color", "#95A5A6")))

        parcel_layer.CreateFeature(feat)
        feat = None
        n_parcels += 1

    ds = None
    logger.info(
        "Planoria exported results to GPKG -> %s (%d buildings, %d parcels)",
        out_gpkg_path,
        n_buildings,
        n_parcels,
    )

    # -------------------------------------------------------------------------
    # 3. LOAD INTO ACTIVE QGIS PROJECT & APPLY THEMATIC UHI RENDERER
    # -------------------------------------------------------------------------
    if add_to_project:
        try:
            from qgis.core import (
                QgsProject,
                QgsVectorLayer,
                QgsGraduatedSymbolRenderer,
                QgsRendererRange,
                QgsFillSymbol,
            )

            project = QgsProject.instance()
            if project is not None:
                p_lyr = QgsVectorLayer(
                    f"{out_gpkg_path}|layername=planoria_parcels_zoning",
                    "Planoria Parcels & Zoning",
                    "ogr",
                )
                b_lyr = QgsVectorLayer(
                    f"{out_gpkg_path}|layername=planoria_buildings_3d",
                    "Planoria 3D Buildings",
                    "ogr",
                )

                if b_lyr.isValid():
                    # Color classification: 5-class Microclimate UHI Vulnerability
                    color_classes = [
                        (0.0, 35.0, "#2a9d8f", "Low UHI (<35)"),
                        (35.0, 55.0, "#e9c46a", "Moderate UHI (35-55)"),
                        (55.0, 70.0, "#f4a261", "Elevated UHI (55-70)"),
                        (70.0, 85.0, "#e76f51", "High UHI (70-85)"),
                        (85.0, 100.0, "#d62828", "Severe UHI (>=85)"),
                    ]
                    ranges: List[QgsRendererRange] = []
                    for lower, upper, hex_c, label in color_classes:
                        sym = QgsFillSymbol.createSimple({
                            "color": hex_c,
                            "outline_color": "#264653",
                            "outline_width": "0.3",
                        })
                        ranges.append(QgsRendererRange(lower, upper, sym, label))

                    renderer = QgsGraduatedSymbolRenderer("uhi_index", ranges)
                    b_lyr.setRenderer(renderer)
                    b_lyr.triggerRepaint()

                layers_to_add = [l for l in (p_lyr, b_lyr) if l.isValid()]
                if layers_to_add:
                    project.addMapLayers(layers_to_add)
                    logger.info("Planoria layers loaded successfully into active QgsProject.")
        except Exception as ex:
            logger.debug("Project layer addition skipped or headless environment: %s", ex)

    return {
        "gpkg_path": out_gpkg_path,
        "buildings_written": n_buildings,
        "parcels_written": n_parcels,
    }
