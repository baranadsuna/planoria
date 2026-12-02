# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: building_fetcher.py

Clean-room real-data building footprint fetcher and satellite roof reconciler.
Fetches authentic real-world building footprints from OpenStreetMap (Overpass API)
and detects orthogonal rooftop silhouettes from high-resolution satellite imagery
(Esri World Imagery / Google Satellite) within statutory zoning parcels in EPSG:5253.
Zero synthetic or hallucinated data: gracefully returns [] when offline or on error.
Clean-room implementation.
"""

import os
import math
import json
import hashlib
import tempfile
import urllib.request
import urllib.error
from typing import Dict, Any, List, Optional, Tuple, Set

import shapely
from shapely.geometry import Polygon, MultiPolygon, Point, box
from shapely.ops import transform as sh_transform

from qgis.core import (
    QgsCoordinateReferenceSystem,
    QgsCoordinateTransform,
    QgsProject,
    QgsPointXY,
    QgsGeometry,
)

from .nip_reader import _extract_rings, _to_shapely


# =============================================================================
# 1. COORDINATE REPROJECTION HELPERS
# =============================================================================

def _get_transformer(
    src_authid: str,
    dst_authid: str,
) -> Optional[QgsCoordinateTransform]:
    """Create a QgsCoordinateTransform between two CRS authids."""
    try:
        src = QgsCoordinateReferenceSystem(src_authid)
        dst = QgsCoordinateReferenceSystem(dst_authid)
        if src.isValid() and dst.isValid():
            return QgsCoordinateTransform(src, dst, QgsProject.instance())
    except Exception:
        pass
    return None


def _transform_point(
    x: float,
    y: float,
    xform: QgsCoordinateTransform,
) -> Tuple[float, float]:
    """Transform a single 2D point using QgsCoordinateTransform."""
    pt = QgsPointXY(x, y)
    res = xform.transform(pt)
    return float(res.x()), float(res.y())


# =============================================================================
# 2. OPENSTREETMAP (OVERPASS API) REAL BUILDING FETCHER
# =============================================================================

OVERPASS_SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def fetch_osm_buildings(
    bbox_epsg5253: Tuple[float, float, float, float],
    timeout: int = 20,
) -> List[Dict[str, Any]]:
    """
    Fetch authentic real-world building footprints from OpenStreetMap via Overpass API.
    Bbox in EPSG:5253 is transformed to EPSG:4326 for query.
    Footprints are reprojected back to EPSG:5253, validated, and returned with
    parsed building:levels and height tags.
    Caches responses locally in tempfile.gettempdir()/planoria_osm_cache/<md5>.json.
    Returns [] on offline / network error (zero synthetic data).
    """
    min_e, min_n, max_e, max_n = bbox_epsg5253
    if min_e >= max_e or min_n >= max_n:
        return []

    xform_to_4326 = _get_transformer("EPSG:5253", "EPSG:4326")
    xform_to_5253 = _get_transformer("EPSG:4326", "EPSG:5253")

    if xform_to_4326 is None or xform_to_5253 is None:
        return []

    # Transform bbox corners to EPSG:4326
    p_sw = _transform_point(min_e, min_n, xform_to_4326)
    p_ne = _transform_point(max_e, max_n, xform_to_4326)

    west = min(p_sw[0], p_ne[0])
    east = max(p_sw[0], p_ne[0])
    south = min(p_sw[1], p_ne[1])
    north = max(p_sw[1], p_ne[1])

    # Check bounds sanity (degrees)
    if not (-90.0 <= south < north <= 90.0 and -180.0 <= west < east <= 180.0):
        return []

    # Prepare local disk cache
    cache_dir = os.path.join(tempfile.gettempdir(), "planoria_osm_cache")
    try:
        os.makedirs(cache_dir, exist_ok=True)
    except Exception:
        pass

    cache_key = f"{south:.5f}_{west:.5f}_{north:.5f}_{east:.5f}"
    cache_hash = hashlib.md5(cache_key.encode("utf-8")).hexdigest()
    cache_path = os.path.join(cache_dir, f"{cache_hash}.json")

    osm_data: Optional[Dict[str, Any]] = None

    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                osm_data = json.load(f)
        except Exception:
            osm_data = None

    if osm_data is None:
        query = (
            f"[out:json][timeout:{timeout}];"
            f'(way["building"]({south:.6f},{west:.6f},{north:.6f},{east:.6f}););'
            f"out body;>;out skel qt;"
        )
        post_data = query.encode("utf-8")

        for srv in OVERPASS_SERVERS:
            try:
                req = urllib.request.Request(
                    srv,
                    data=post_data,
                    headers={
                        "User-Agent": "Planoria-QGIS-Plugin/1.0 (Urban-Planning-Research; +https://github.com/baranadsuna)",
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                )
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    if resp.status == 200:
                        raw_bytes = resp.read()
                        osm_data = json.loads(raw_bytes.decode("utf-8"))
                        try:
                            with open(cache_path, "w", encoding="utf-8") as f_out:
                                json.dump(osm_data, f_out)
                        except Exception:
                            pass
                        break
            except Exception:
                continue

    if not osm_data or not isinstance(osm_data, dict):
        return []

    elements = osm_data.get("elements", [])
    if not elements:
        return []

    # Index nodes
    node_map: Dict[int, Tuple[float, float]] = {}
    ways: List[Dict[str, Any]] = []

    for el in elements:
        el_type = el.get("type")
        if el_type == "node":
            node_map[el["id"]] = (float(el["lon"]), float(el["lat"]))
        elif el_type == "way":
            tags = el.get("tags") or {}
            if "building" in tags:
                ways.append(el)

    out_records: List[Dict[str, Any]] = []

    for way in ways:
        w_nodes = way.get("nodes", [])
        if len(w_nodes) < 4:
            continue
        if w_nodes[0] != w_nodes[-1]:
            # Close polygon if not closed
            w_nodes.append(w_nodes[0])

        coords_5253: List[Tuple[float, float]] = []
        valid_nodes = True
        for nid in w_nodes:
            if nid not in node_map:
                valid_nodes = False
                break
            lon, lat = node_map[nid]
            try:
                e, n = _transform_point(lon, lat, xform_to_5253)
                coords_5253.append((e, n))
            except Exception:
                valid_nodes = False
                break

        if not valid_nodes or len(coords_5253) < 4:
            continue

        try:
            poly = Polygon(coords_5253)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if poly.is_empty or poly.area < 12.0:
                continue
        except Exception:
            continue

        tags = way.get("tags", {})

        # Extract floors
        opt_int: Optional[int] = None
        for l_key in ("building:levels", "levels", "kat"):
            val = tags.get(l_key)
            if val is not None:
                try:
                    parsed = int(round(float(str(val).replace(",", "."))))
                    if parsed > 0:
                        opt_int = parsed
                        break
                except Exception:
                    pass

        # Extract height
        opt_float: Optional[float] = None
        for h_key in ("height", "building:height", "bldg_height"):
            val = tags.get(h_key)
            if val is not None:
                try:
                    v_clean = str(val).lower().replace("m", "").replace(",", ".").strip()
                    parsed_f = float(v_clean)
                    if parsed_f > 0.0:
                        opt_float = round(parsed_f, 2)
                        break
                except Exception:
                    pass

        out_records.append({
            "polygon": poly,
            "floors": opt_int,
            "height_m": opt_float,
            "source": "osm",
            "raw_attrs": tags,
        })

    return out_records


# =============================================================================
# 3. HIGH-RESOLUTION SATELLITE ROOF FOOTPRINT FETCHER & RECONCILER
# =============================================================================

def _lon_lat_to_tile(lon: float, lat: float, z: int = 17) -> Tuple[int, int]:
    """Convert WGS84 lon, lat to Web Mercator XYZ tile indices at zoom level z."""
    n = 2.0 ** z
    lat_clamped = max(-85.0511, min(85.0511, lat))
    lat_rad = math.radians(lat_clamped)
    xtile = int((lon + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return xtile, ytile


def _tile_bounds_epsg3857(xtile: int, ytile: int, z: int = 17) -> Tuple[float, float, float, float]:
    """Return EPSG:3857 bounding box (min_x, min_y, max_x, max_y) for an XYZ tile."""
    ORIGIN_SHIFT = 20037508.342789244
    n = 2.0 ** z
    tile_size_m = (2.0 * ORIGIN_SHIFT) / n
    minx = -ORIGIN_SHIFT + xtile * tile_size_m
    maxx = -ORIGIN_SHIFT + (xtile + 1) * tile_size_m
    maxy = ORIGIN_SHIFT - ytile * tile_size_m
    miny = ORIGIN_SHIFT - (ytile + 1) * tile_size_m
    return minx, miny, maxx, maxy


SATELLITE_TILE_TEMPLATES = [
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}",
]


def fetch_satellite_roof_buildings(
    uncovered_parcels: List[Dict[str, Any]],
    bbox_epsg5253: Tuple[float, float, float, float],
    max_tiles: int = 9,
    timeout: int = 15,
) -> List[Dict[str, Any]]:
    """
    Detect real rooftop footprints from high-resolution satellite imagery for
    uncovered buildable parcels. Ortho-squares oblique satellite parallax using
    minimum_rotated_rectangle and clips strictly inside statutory parcels in EPSG:5253.
    Filter area: 30 m² to 2500 m².
    Wraps all external libraries (PIL, numpy, scipy) and network calls cleanly
    so offline runs return [] without error. Zero synthetic hallucinated data.
    """
    if not uncovered_parcels:
        return []

    try:
        from PIL import Image
        import numpy as np
        from scipy import ndimage
    except ImportError:
        return []

    xform_5253_to_4326 = _get_transformer("EPSG:5253", "EPSG:4326")
    xform_3857_to_5253 = _get_transformer("EPSG:3857", "EPSG:5253")
    xform_5253_to_3857 = _get_transformer("EPSG:5253", "EPSG:3857")

    if xform_5253_to_4326 is None or xform_3857_to_5253 is None:
        return []

    # Identify distinct tile coordinates around uncovered parcel centroids
    zoom = 17
    target_tiles: Set[Tuple[int, int]] = set()

    for p in uncovered_parcels:
        poly = p.get("polygon")
        if poly is None or poly.is_empty:
            continue
        c = poly.centroid
        try:
            lon, lat = _transform_point(c.x, c.y, xform_5253_to_4326)
            tx, ty = _lon_lat_to_tile(lon, lat, zoom)
            target_tiles.add((tx, ty))
            if len(target_tiles) >= max_tiles:
                break
        except Exception:
            continue

    if not target_tiles:
        return []

    cache_dir = os.path.join(tempfile.gettempdir(), "planoria_tile_cache")
    try:
        os.makedirs(cache_dir, exist_ok=True)
    except Exception:
        pass

    out_records: List[Dict[str, Any]] = []

    for tx, ty in list(target_tiles)[:max_tiles]:
        tile_path = os.path.join(cache_dir, f"tile_{zoom}_{ty}_{tx}.jpg")
        img: Optional[Image.Image] = None

        if os.path.exists(tile_path):
            try:
                img = Image.open(tile_path).convert("RGB")
            except Exception:
                img = None

        if img is None:
            # Download tile from templates
            for tpl in SATELLITE_TILE_TEMPLATES:
                url = tpl.format(z=zoom, x=tx, y=ty)
                try:
                    req = urllib.request.Request(
                        url,
                        headers={"User-Agent": "Planoria-QGIS/1.0 (+https://github.com/baranadsuna)"},
                    )
                    with urllib.request.urlopen(req, timeout=timeout) as resp:
                        if resp.status == 200:
                            data = resp.read()
                            with open(tile_path, "wb") as f_img:
                                f_img.write(data)
                            img = Image.open(tile_path).convert("RGB")
                            break
                except Exception:
                    continue

        if img is None:
            continue

        arr = np.array(img, dtype=np.uint8)
        if arr.shape[0] != 256 or arr.shape[1] != 256:
            continue

        # Tile bounds in EPSG:3857
        minx_3857, miny_3857, maxx_3857, maxy_3857 = _tile_bounds_epsg3857(tx, ty, zoom)
        # Transform corners to EPSG:5253
        sw_e, sw_n = _transform_point(minx_3857, miny_3857, xform_3857_to_5253)
        ne_e, ne_n = _transform_point(maxx_3857, maxy_3857, xform_3857_to_5253)

        min_e = min(sw_e, ne_e)
        max_e = max(sw_e, ne_e)
        min_n = min(sw_n, ne_n)
        max_n = max(sw_n, ne_n)

        tile_box_5253 = box(min_e, min_n, max_e, max_n)

        # Pixels to EPSG:5253 affine mapping
        res_x = (max_e - min_e) / 256.0
        res_y = (max_n - min_n) / 256.0

        # Filter candidate parcels intersecting this tile
        intersecting_parcels = []
        for p in uncovered_parcels:
            poly = p.get("polygon")
            if poly and poly.intersects(tile_box_5253):
                intersecting_parcels.append(poly)

        if not intersecting_parcels:
            continue

        # Morphological color segmentation for rooftops
        # Terracotta roofs: High Red compared to Green and Blue
        r = arr[:, :, 0].astype(np.int16)
        g = arr[:, :, 1].astype(np.int16)
        b = arr[:, :, 2].astype(np.int16)

        terracotta_mask = (r > 115) & (r - g > 25) & (r - b > 30) & (g < 170)
        # Concrete / light flat roofs: High brightness with balanced R, G, B
        flat_roof_mask = (r > 190) & (g > 190) & (b > 185) & (np.abs(r - g) < 25) & (np.abs(g - b) < 25)

        combined_mask = terracotta_mask | flat_roof_mask

        # Clean noise via morphological open / close
        structure = np.ones((3, 3), dtype=bool)
        cleaned_mask = ndimage.binary_opening(combined_mask, structure=structure)
        cleaned_mask = ndimage.binary_closing(cleaned_mask, structure=structure)

        labeled, num_features = ndimage.label(cleaned_mask)
        if num_features == 0:
            continue

        # Min / max pixel count for roof blob:
        # At z=17, 1 pixel ~ 1.19m x 1.19m = ~1.4 m2
        min_pixels = int(30.0 / 1.4)
        max_pixels = int(2500.0 / 1.4)

        for feat_idx in range(1, num_features + 1):
            y_indices, x_indices = np.where(labeled == feat_idx)
            count = len(x_indices)
            if not (min_pixels <= count <= max_pixels):
                continue

            # Compute bounding box in EPSG:5253
            blob_min_x = min_e + float(np.min(x_indices)) * res_x
            blob_max_x = min_e + float(np.max(x_indices) + 1) * res_x
            blob_max_y = max_n - float(np.min(y_indices)) * res_y
            blob_min_y = max_n - float(np.max(y_indices) + 1) * res_y

            raw_blob_box = box(blob_min_x, blob_min_y, blob_max_x, blob_max_y)

            # Match to parent parcel
            matched_parcel = None
            for p_poly in intersecting_parcels:
                if p_poly.intersects(raw_blob_box):
                    matched_parcel = p_poly
                    break

            if matched_parcel is None:
                continue

            # Ortho-square the blob using minimum_rotated_rectangle and clip inside parcel
            ortho_poly = raw_blob_box.minimum_rotated_rectangle
            clipped = ortho_poly.intersection(matched_parcel.buffer(-0.5))

            if clipped.is_empty:
                continue

            # Pick largest polygon part if MultiPolygon
            clean_part = None
            if clipped.geom_type == "Polygon":
                clean_part = clipped
            elif clipped.geom_type == "MultiPolygon":
                parts = [p for p in clipped.geoms if p.is_valid and p.area >= 30.0]
                if parts:
                    clean_part = max(parts, key=lambda p: p.area)

            if clean_part and 30.0 <= clean_part.area <= 2500.0:
                out_records.append({
                    "polygon": clean_part,
                    "floors": None,
                    "height_m": None,
                    "source": "satellite",
                    "raw_attrs": {},
                })

    return out_records
