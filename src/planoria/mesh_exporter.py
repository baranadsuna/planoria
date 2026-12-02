# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban Planning & Zoning Engine for QGIS
Module: mesh_exporter.py

Clean-room, pure-Python 3D mesh exporters for Wavefront OBJ/MTL and binary
glTF 2.0 (GLB). Zero external pip dependencies. Conforms to glTF 2.0 specification
with 4-byte chunk alignment and strict accessor bounds.
"""

import os
import math
import json
import struct
import logging
from typing import Dict, Any, List, Tuple, Optional

from .themes import get_theme, DEFAULT_THEME_ID

logger = logging.getLogger("Planoria.MeshExporter")


# =============================================================================
# 1. 2D POLYGON TRIANGULATION (Ear Clipping Method)
# =============================================================================

def _signed_area_2d(pts: List[List[float]]) -> float:
    """Computes signed area in the XZ plane: positive if counter-clockwise (CCW)."""
    n = len(pts)
    if n < 3:
        return 0.0
    area = 0.0
    for i in range(n):
        j = (i + 1) % n
        area += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1]
    return area * 0.5


def _is_point_in_triangle_2d(
    px: float, pz: float,
    ax: float, az: float,
    bx: float, bz: float,
    cx: float, cz: float,
) -> bool:
    """Determines whether point P is strictly inside triangle ABC."""
    def sign(x1, z1, x2, z2, x3, z3):
        return (x1 - x3) * (z2 - z3) - (x2 - x3) * (z1 - z3)

    d1 = sign(px, pz, ax, az, bx, bz)
    d2 = sign(px, pz, bx, bz, cx, cz)
    d3 = sign(px, pz, cx, cz, ax, az)

    has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
    has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
    return not (has_neg and has_pos)


def _triangulate_polygon_earclip(pts_raw: List[List[float]]) -> List[Tuple[int, int, int]]:
    """
    Pure Python Ear Clipping triangulation of simple 2D polygon in XZ plane.
    Returns list of vertex index triplets [(i0, i1, i2), ...].
    """
    if not pts_raw or len(pts_raw) < 3:
        return []

    # Strip duplicate closing point if present
    pts = [p[:2] for p in pts_raw]
    if len(pts) > 3 and abs(pts[0][0] - pts[-1][0]) < 1e-4 and abs(pts[0][1] - pts[-1][1]) < 1e-4:
        pts = pts[:-1]

    n = len(pts)
    if n < 3:
        return []
    if n == 3:
        return [(0, 1, 2)]

    # Ensure CCW orientation
    area = _signed_area_2d(pts)
    indices = list(range(n))
    if area < 0:
        indices.reverse()

    triangles = []
    count = len(indices)
    max_iterations = count * 3

    while count > 3 and max_iterations > 0:
        max_iterations -= 1
        ear_found = False

        for i in range(count):
            prev_idx = indices[(i - 1 + count) % count]
            curr_idx = indices[i]
            next_idx = indices[(i + 1) % count]

            ax, az = pts[prev_idx]
            bx, bz = pts[curr_idx]
            cx, cz = pts[next_idx]

            # Check convexity (cross product > 0 for CCW)
            cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
            if cross <= 1e-7:
                continue

            # Check if any other vertex is inside triangle
            has_inside = False
            for j in range(count):
                if j in ((i - 1 + count) % count, i, (i + 1) % count):
                    continue
                test_idx = indices[j]
                tx, tz = pts[test_idx]
                if _is_point_in_triangle_2d(tx, tz, ax, az, bx, bz, cx, cz):
                    has_inside = True
                    break

            if not has_inside:
                triangles.append((prev_idx, curr_idx, next_idx))
                indices.pop(i)
                count -= 1
                ear_found = True
                break

        if not ear_found:
            # Degenerate or self-intersecting fallback: fan triangulation
            break

    if len(indices) == 3:
        triangles.append((indices[0], indices[1], indices[2]))
    elif len(indices) > 3:
        for k in range(1, len(indices) - 1):
            triangles.append((indices[0], indices[k], indices[k + 1]))

    return triangles


# =============================================================================
# 2. 3D MESH GENERATION HELPERS
# =============================================================================

def _hex_to_rgb(hex_str: str) -> Tuple[float, float, float]:
    """Parse hex color like '#e07a5f' to RGB floats (0.0 - 1.0)."""
    s = hex_str.lstrip("#")
    if len(s) == 3:
        s = "".join([c * 2 for c in s])
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        return (round(r, 3), round(g, 3), round(b, 3))
    except Exception:
        return (0.7, 0.7, 0.7)


class MeshGroup:
    """Holds vertices, normals, and triangle indices for one material group."""
    def __init__(self, name: str, color_hex: str):
        self.name = name
        self.color_hex = color_hex
        self.color_rgb = _hex_to_rgb(color_hex)
        self.vertices: List[Tuple[float, float, float]] = []
        self.normals: List[Tuple[float, float, float]] = []
        self.indices: List[int] = []

    def add_triangle(
        self,
        v0: Tuple[float, float, float],
        v1: Tuple[float, float, float],
        v2: Tuple[float, float, float],
        normal: Optional[Tuple[float, float, float]] = None,
    ):
        if normal is None:
            # Face normal
            ux, uy, uz = v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]
            vx, vy, vz = v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]
            nx = uy * vz - uz * vy
            ny = uz * vx - ux * vz
            nz = ux * vy - uy * vx
            mag = math.sqrt(nx * nx + ny * ny + nz * nz)
            if mag > 1e-6:
                normal = (nx / mag, ny / mag, nz / mag)
            else:
                normal = (0.0, 1.0, 0.0)

        base_idx = len(self.vertices)
        self.vertices.extend([v0, v1, v2])
        self.normals.extend([normal, normal, normal])
        self.indices.extend([base_idx, base_idx + 1, base_idx + 2])

    def add_quad(
        self,
        v0: Tuple[float, float, float],
        v1: Tuple[float, float, float],
        v2: Tuple[float, float, float],
        v3: Tuple[float, float, float],
        normal: Optional[Tuple[float, float, float]] = None,
    ):
        self.add_triangle(v0, v1, v2, normal)
        self.add_triangle(v0, v2, v3, normal)


def _build_scene_meshes(scene_data: Dict[str, Any]) -> Dict[str, MeshGroup]:
    """Compiles all scene entities into categorized MeshGroups."""
    theme = scene_data.get("theme", {})
    palette = theme.get("palette", {})

    mesh_groups: Dict[str, MeshGroup] = {}

    def get_group(group_key: str, color_hex: Optional[str] = None) -> MeshGroup:
        if group_key not in mesh_groups:
            c = color_hex or palette.get(group_key, "#a0aab5")
            mesh_groups[group_key] = MeshGroup(group_key, c)
        return mesh_groups[group_key]

    # 1. Extrude Buildings
    buildings = scene_data.get("buildings", [])
    for b in buildings:
        grp_name = b.get("group", "residential")
        color = b.get("color") or palette.get(grp_name, "#e07a5f")
        mg = get_group(grp_name, color)

        fp = b.get("footprint", [])
        if len(fp) < 3:
            continue

        base_y = float(b.get("base_y", 0.0))
        h = float(b.get("height_m", 12.0))
        top_y = base_y + h

        # Normalize ring
        ring = [p[:2] for p in fp]
        if len(ring) > 3 and abs(ring[0][0] - ring[-1][0]) < 1e-4 and abs(ring[0][1] - ring[-1][1]) < 1e-4:
            ring = ring[:-1]
        n_pts = len(ring)
        if n_pts < 3:
            continue

        # Extrude vertical walls
        for i in range(n_pts):
            j = (i + 1) % n_pts
            p0, p1 = ring[i], ring[j]

            v0 = (p0[0], base_y, p0[1])
            v1 = (p1[0], base_y, p1[1])
            v2 = (p1[0], top_y, p1[1])
            v3 = (p0[0], top_y, p0[1])

            # Edge outward normal in XZ
            dx = p1[0] - p0[0]
            dz = p1[1] - p0[1]
            mag = math.sqrt(dx * dx + dz * dz)
            if mag > 1e-6:
                wall_norm = (-dz / mag, 0.0, dx / mag)
            else:
                wall_norm = (0.0, 0.0, 1.0)

            mg.add_quad(v0, v1, v2, v3, normal=wall_norm)

        # Roof
        roof_type = b.get("roof_type", "flat_parapet")
        roof_h = float(b.get("roof_height_m", 2.5))
        tri_indices = _triangulate_polygon_earclip(ring)

        if roof_type in ("hipped", "gable") and roof_h > 0.5:
            # Hipped / gable roof to central apex
            cx = sum(p[0] for p in ring) / n_pts
            cz = sum(p[1] for p in ring) / n_pts
            apex = (cx, top_y + roof_h, cz)
            for i in range(n_pts):
                j = (i + 1) % n_pts
                va = (ring[i][0], top_y, ring[i][1])
                vb = (ring[j][0], top_y, ring[j][1])
                mg.add_triangle(va, vb, apex)
        else:
            # Flat roof cap
            up_norm = (0.0, 1.0, 0.0)
            for i0, i1, i2 in tri_indices:
                va = (ring[i0][0], top_y, ring[i0][1])
                vb = (ring[i1][0], top_y, ring[i1][1])
                vc = (ring[i2][0], top_y, ring[i2][1])
                mg.add_triangle(va, vb, vc, normal=up_norm)

        # Mosque special details
        sp = b.get("special")
        if sp and "mosque" in sp:
            msq = sp["mosque"]
            # Minarets
            for m in msq.get("minarets", []):
                mx, mz = m.get("x", 0.0), m.get("z", 0.0)
                mh = m.get("height_m", top_y + 16.0)
                rad = m.get("radius", 1.2)
                _add_cylinder(mg, mx, mz, base_y, mh, rad, 8)
                # Spire (kulah)
                _add_cone(mg, mx, mz, mh, mh + 5.0, rad, 8)

    # 2. Extrude Roads
    roads = scene_data.get("roads", {})
    asphalt_c = theme.get("asphalt", "#4a515e")
    sw_c = theme.get("sidewalk", "#d8dde6")
    med_c = theme.get("median", "#95a894")

    _extrude_multi_polygons(get_group("roads", asphalt_c), roads.get("carriageways", []), 0.04)
    _extrude_multi_polygons(get_group("sidewalks", sw_c), roads.get("sidewalks", []), 0.16)
    _extrude_multi_polygons(get_group("medians", med_c), roads.get("medians", []), 0.20)

    # 3. Green Open Spaces (from parcels)
    parcels = scene_data.get("parcels", [])
    green_c = theme.get("grass", "#7ca47e")
    mg_green = get_group("green", green_c)
    for p in parcels:
        if p.get("group") == "green":
            _extrude_multi_polygons(mg_green, [p], 0.02)

    return mesh_groups


def _extrude_multi_polygons(mg: MeshGroup, items: List[Dict[str, Any]], height_m: float):
    """Triangulates horizontal polygon parts and adds thin slab."""
    for it in items:
        rings_d4 = it.get("rings", [])
        base_y = float(it.get("base_y", 0.0))
        top_y = base_y + height_m

        for poly_part in rings_d4:
            if not poly_part:
                continue
            outer = poly_part[0]
            if len(outer) < 3:
                continue

            ring = [p[:2] for p in outer]
            if len(ring) > 3 and abs(ring[0][0] - ring[-1][0]) < 1e-4 and abs(ring[0][1] - ring[-1][1]) < 1e-4:
                ring = ring[:-1]

            tri_indices = _triangulate_polygon_earclip(ring)
            up_norm = (0.0, 1.0, 0.0)

            for i0, i1, i2 in tri_indices:
                v0 = (ring[i0][0], top_y, ring[i0][1])
                v1 = (ring[i1][0], top_y, ring[i1][1])
                v2 = (ring[i2][0], top_y, ring[i2][1])
                mg.add_triangle(v0, v1, v2, normal=up_norm)


def _add_cylinder(
    mg: MeshGroup,
    cx: float, cz: float,
    y0: float, y1: float,
    radius: float,
    segments: int = 8,
):
    """Appends an n-sided prism/cylinder to mesh group."""
    pts = []
    for s in range(segments):
        angle = (2.0 * math.pi * s) / segments
        px = cx + radius * math.cos(angle)
        pz = cz + radius * math.sin(angle)
        pts.append((px, pz))

    for i in range(segments):
        j = (i + 1) % segments
        p0, p1 = pts[i], pts[j]
        v0 = (p0[0], y0, p0[1])
        v1 = (p1[0], y0, p1[1])
        v2 = (p1[0], y1, p1[1])
        v3 = (p0[0], y1, p0[1])
        mg.add_quad(v0, v1, v2, v3)


def _add_cone(
    mg: MeshGroup,
    cx: float, cz: float,
    y_base: float, y_tip: float,
    radius: float,
    segments: int = 8,
):
    """Appends a conical spire to mesh group."""
    tip = (cx, y_tip, cz)
    pts = []
    for s in range(segments):
        angle = (2.0 * math.pi * s) / segments
        px = cx + radius * math.cos(angle)
        pz = cz + radius * math.sin(angle)
        pts.append((px, pz))

    for i in range(segments):
        j = (i + 1) % segments
        va = (pts[i][0], y_base, pts[i][1])
        vb = (pts[j][0], y_base, pts[j][1])
        mg.add_triangle(va, vb, tip)


# =============================================================================
# 3. WAVEFRONT OBJ & MTL EXPORTER
# =============================================================================

def export_obj(scene_data: Dict[str, Any], out_obj_path: str) -> str:
    """
    Exports a clean Wavefront .obj file and companion .mtl file grouped by
    architectural/MPYY categories.
    """
    out_obj_path = os.path.abspath(out_obj_path)
    os.makedirs(os.path.dirname(out_obj_path), exist_ok=True)

    base_name = os.path.splitext(os.path.basename(out_obj_path))[0]
    out_mtl_path = os.path.splitext(out_obj_path)[0] + ".mtl"
    mtl_filename = os.path.basename(out_mtl_path)

    mesh_groups = _build_scene_meshes(scene_data)

    # Write MTL file
    with open(out_mtl_path, "w", encoding="utf-8") as fm:
        fm.write("# Planoria Wavefront Material Library\n")
        for grp_key, mg in mesh_groups.items():
            r, g, b = mg.color_rgb
            fm.write(f"newmtl mat_{grp_key}\n")
            fm.write(f"Kd {r:.4f} {g:.4f} {b:.4f}\n")
            fm.write("Ka 0.2000 0.2000 0.2000\n")
            fm.write("Ks 0.1000 0.1000 0.1000\n")
            fm.write("Ns 10.0\n")
            fm.write("d 1.0\n")
            fm.write("illum 2\n\n")

    # Write OBJ file
    global_vertex_offset = 1  # 1-indexed in OBJ
    with open(out_obj_path, "w", encoding="utf-8") as fo:
        fo.write(f"# Planoria 3D Urban Model\n")
        fo.write(f"# Source: {scene_data.get('meta', {}).get('source_name', 'Planoria')}\n")
        fo.write(f"mtllib {mtl_filename}\n\n")

        for grp_key, mg in mesh_groups.items():
            if not mg.vertices:
                continue

            fo.write(f"o {grp_key}\n")
            fo.write(f"usemtl mat_{grp_key}\n")
            fo.write(f"s 1\n")

            # Vertices
            for vx, vy, vz in mg.vertices:
                fo.write(f"v {vx:.3f} {vy:.3f} {vz:.3f}\n")

            # Normals
            for nx, ny, nz in mg.normals:
                fo.write(f"vn {nx:.4f} {ny:.4f} {nz:.4f}\n")

            # Faces (triangles)
            for k in range(0, len(mg.indices), 3):
                i0 = global_vertex_offset + mg.indices[k]
                i1 = global_vertex_offset + mg.indices[k + 1]
                i2 = global_vertex_offset + mg.indices[k + 2]
                fo.write(f"f {i0}//{i0} {i1}//{i1} {i2}//{i2}\n")

            global_vertex_offset += len(mg.vertices)
            fo.write("\n")

    logger.info("Planoria exported OBJ -> %s and MTL -> %s", out_obj_path, out_mtl_path)
    return out_obj_path


# =============================================================================
# 4. BINARY glTF 2.0 (GLB) EXPORTER
# =============================================================================

def export_glb(scene_data: Dict[str, Any], out_glb_path: str) -> str:
    """
    Pure-Python binary glTF 2.0 (.glb) exporter with zero external dependencies.
    Builds compliant glTF 2.0 binary chunks with 4-byte alignment, PBR materials,
    and valid POSITION/NORMAL bounding boxes.
    """
    out_glb_path = os.path.abspath(out_glb_path)
    os.makedirs(os.path.dirname(out_glb_path), exist_ok=True)

    mesh_groups = _build_scene_meshes(scene_data)

    bin_data = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    primitives = []

    def align_bin_data(alignment: int = 4):
        pad = (alignment - (len(bin_data) % alignment)) % alignment
        bin_data.extend(b"\x00" * pad)

    mat_idx = 0
    for grp_key, mg in mesh_groups.items():
        if not mg.vertices or not mg.indices:
            continue

        r, g, b = mg.color_rgb
        materials.append({
            "name": f"mat_{grp_key}",
            "pbrMetallicRoughness": {
                "baseColorFactor": [r, g, b, 1.0],
                "metallicFactor": 0.05,
                "roughnessFactor": 0.70,
            },
            "doubleSided": True,
        })

        # 1. POSITION data (Vec3 Float32)
        align_bin_data(4)
        pos_offset = len(bin_data)
        min_x = min(v[0] for v in mg.vertices)
        max_x = max(v[0] for v in mg.vertices)
        min_y = min(v[1] for v in mg.vertices)
        max_y = max(v[1] for v in mg.vertices)
        min_z = min(v[2] for v in mg.vertices)
        max_z = max(v[2] for v in mg.vertices)

        for vx, vy, vz in mg.vertices:
            bin_data.extend(struct.pack("<fff", vx, vy, vz))
        pos_length = len(bin_data) - pos_offset

        bv_pos_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": pos_offset,
            "byteLength": pos_length,
            "target": 34962,  # ARRAY_BUFFER
        })

        acc_pos_idx = len(accessors)
        accessors.append({
            "bufferView": bv_pos_idx,
            "byteOffset": 0,
            "componentType": 5126,  # FLOAT
            "count": len(mg.vertices),
            "type": "VEC3",
            "min": [round(min_x, 4), round(min_y, 4), round(min_z, 4)],
            "max": [round(max_x, 4), round(max_y, 4), round(max_z, 4)],
        })

        # 2. NORMAL data (Vec3 Float32)
        align_bin_data(4)
        norm_offset = len(bin_data)
        for nx, ny, nz in mg.normals:
            bin_data.extend(struct.pack("<fff", nx, ny, nz))
        norm_length = len(bin_data) - norm_offset

        bv_norm_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": norm_offset,
            "byteLength": norm_length,
            "target": 34962,  # ARRAY_BUFFER
        })

        acc_norm_idx = len(accessors)
        accessors.append({
            "bufferView": bv_norm_idx,
            "byteOffset": 0,
            "componentType": 5126,  # FLOAT
            "count": len(mg.normals),
            "type": "VEC3",
        })

        # 3. INDICES data (Scalar UInt32)
        align_bin_data(4)
        idx_offset = len(bin_data)
        min_idx = min(mg.indices)
        max_idx = max(mg.indices)
        for idx in mg.indices:
            bin_data.extend(struct.pack("<I", idx))
        idx_length = len(bin_data) - idx_offset

        bv_idx_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": idx_offset,
            "byteLength": idx_length,
            "target": 34963,  # ELEMENT_ARRAY_BUFFER
        })

        acc_idx_idx = len(accessors)
        accessors.append({
            "bufferView": bv_idx_idx,
            "byteOffset": 0,
            "componentType": 5125,  # UNSIGNED_INT
            "count": len(mg.indices),
            "type": "SCALAR",
            "min": [min_idx],
            "max": [max_idx],
        })

        primitives.append({
            "attributes": {
                "POSITION": acc_pos_idx,
                "NORMAL": acc_norm_idx,
            },
            "indices": acc_idx_idx,
            "material": mat_idx,
        })
        mat_idx += 1

    # Fallback if empty scene
    if not primitives:
        # Create a single minimal triangle
        align_bin_data(4)
        pos_offset = len(bin_data)
        bin_data.extend(struct.pack("<fffffffff", 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0))
        buffer_views.append({"buffer": 0, "byteOffset": pos_offset, "byteLength": 36, "target": 34962})
        accessors.append({"bufferView": 0, "byteOffset": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0,0,0], "max": [1,0,1]})
        align_bin_data(4)
        idx_offset = len(bin_data)
        bin_data.extend(struct.pack("<III", 0, 1, 2))
        buffer_views.append({"buffer": 0, "byteOffset": idx_offset, "byteLength": 12, "target": 34963})
        accessors.append({"bufferView": 1, "byteOffset": 0, "componentType": 5125, "count": 3, "type": "SCALAR", "min": [0], "max": [2]})
        primitives.append({"attributes": {"POSITION": 0}, "indices": 1})

    # glTF JSON Document Structure
    gltf_dict = {
        "asset": {
            "version": "2.0",
            "generator": "Planoria Clean-Room glTF 2.0 Exporter",
        },
        "scene": 0,
        "scenes": [
            {
                "name": "PlanoriaScene",
                "nodes": [0],
            }
        ],
        "nodes": [
            {
                "name": "UrbanMasses",
                "mesh": 0,
            }
        ],
        "meshes": [
            {
                "name": "PlanoriaMesh",
                "primitives": primitives,
            }
        ],
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [
            {
                "byteLength": len(bin_data),
            }
        ],
    }

    # Encode JSON and pad to 4-byte boundary
    json_bytes = json.dumps(gltf_dict, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad

    # Pad binary data to 4-byte boundary
    bin_pad = (4 - (len(bin_data) % 4)) % 4
    bin_data.extend(b"\x00" * bin_pad)

    # GLB Header (12 bytes)
    magic = 0x46546C67  # b"glTF"
    version = 2
    total_length = 12 + 8 + len(json_bytes) + 8 + len(bin_data)

    header = struct.pack("<III", magic, version, total_length)

    # Chunk 0: JSON Chunk (8 bytes + payload)
    json_chunk_header = struct.pack("<II", len(json_bytes), 0x4E4F534A)  # b"JSON"

    # Chunk 1: BIN Chunk (8 bytes + payload)
    bin_chunk_header = struct.pack("<II", len(bin_data), 0x004E4942)  # b"BIN\x00"

    with open(out_glb_path, "wb") as f:
        f.write(header)
        f.write(json_chunk_header)
        f.write(json_bytes)
        f.write(bin_chunk_header)
        f.write(bin_data)

    logger.info("Planoria exported GLB -> %s (bytes: %d)", out_glb_path, total_length)
    return out_glb_path


# =============================================================================
# 5. OGC CITYJSON 1.1 EXPORTER (EPSG:5253 LoD1 Solid Buildings)
# =============================================================================

def export_cityjson(scene_data: Dict[str, Any], out_json_path: str) -> str:
    """
    Exports a standards-compliant OGC CityJSON 1.1 (.city.json) file strictly in EPSG:5253.
    Encodes every building in scene_data['buildings'] as a 'Building' CityObject
    with clean LoD1 Solid boundary geometry and rich urban microclimate attributes.
    """
    out_json_path = os.path.abspath(out_json_path)
    os.makedirs(os.path.dirname(out_json_path), exist_ok=True)

    meta = scene_data.get("meta", {})
    origin_e = float(meta.get("origin_easting", 0.0))
    origin_n = float(meta.get("origin_northing", 0.0))
    terrain = scene_data.get("terrain", {})
    min_elev_abs = float(terrain.get("min_elev_abs", 0.0) or meta.get("min_elev_abs", 0.0))

    # Transform parameters: scale factor 0.01 (centimeter precision), translation to EPSG:5253 origin
    transform = {
        "scale": [0.01, 0.01, 0.01],
        "translate": [round(origin_e, 3), round(origin_n, 3), round(min_elev_abs, 3)],
    }

    vertices: List[List[int]] = []
    vertex_map: Dict[Tuple[int, int, int], int] = {}

    def get_vertex_id(lx: float, ly: float, lz: float) -> int:
        """
        Quantize local Three.js coords (lx=East, ly=elev, lz=-North) to integer vertices.
        Easting = origin_e + lx  => int_x = round(lx * 100)
        Northing = origin_n - lz => int_y = round(-lz * 100)
        Elevation = min_elev_abs + ly => int_z = round(ly * 100)
        """
        k = (int(round(lx * 100.0)), int(round(-lz * 100.0)), int(round(ly * 100.0)))
        if k in vertex_map:
            return vertex_map[k]
        idx = len(vertices)
        vertices.append([k[0], k[1], k[2]])
        vertex_map[k] = idx
        return idx

    city_objects: Dict[str, Any] = {}
    buildings = scene_data.get("buildings", [])

    for b in buildings:
        fp = b.get("footprint", [])
        if not fp or len(fp) < 3:
            continue

        # Strip duplicate closing point if present
        ring = [list(pt[:2]) for pt in fp]
        if len(ring) > 3 and abs(ring[0][0] - ring[-1][0]) < 1e-4 and abs(ring[0][1] - ring[-1][1]) < 1e-4:
            ring = ring[:-1]
        n_pts = len(ring)
        if n_pts < 3:
            continue

        base_y = float(b.get("base_y", 0.0))
        height_m = max(1.0, float(b.get("height_m", 3.0)))
        roof_y = base_y + height_m

        # Ensure CCW orientation in standard East/North plane: (lx, -lz)
        pts_2d = [(pt[0], -pt[1]) for pt in ring]
        area_2d = 0.5 * sum(
            pts_2d[i][0] * pts_2d[(i + 1) % n_pts][1] - pts_2d[(i + 1) % n_pts][0] * pts_2d[i][1]
            for i in range(n_pts)
        )
        if area_2d < 0:
            ring.reverse()

        # 1. Ground Surface (outward normal points downward: CW in E/N plane)
        ground_ring = [get_vertex_id(pt[0], base_y, pt[1]) for pt in reversed(ring)]
        ground_surface = [ground_ring]

        # 2. Roof Surface (outward normal points upward: CCW in E/N plane)
        roof_ring = [get_vertex_id(pt[0], roof_y, pt[1]) for pt in ring]
        roof_surface = [roof_ring]

        # 3. Vertical Wall Surfaces (outward normals)
        shell_surfaces: List[List[List[int]]] = [ground_surface, roof_surface]
        for i in range(n_pts):
            j = (i + 1) % n_pts
            pi = ring[i]
            pj = ring[j]
            v0 = get_vertex_id(pi[0], base_y, pi[1])
            v1 = get_vertex_id(pj[0], base_y, pj[1])
            v2 = get_vertex_id(pj[0], roof_y, pj[1])
            v3 = get_vertex_id(pi[0], roof_y, pi[1])
            shell_surfaces.append([[v0, v1, v2, v3]])

        # LoD1 Solid boundary is a 4-deep list: [ [ [ [v...] ], ... ] ]
        solid_geom = {
            "type": "Solid",
            "lod": "1",
            "boundaries": [shell_surfaces],
        }

        b_id = str(b.get("id") or f"bldg_{len(city_objects) + 1}")
        city_objects[b_id] = {
            "type": "Building",
            "attributes": {
                "category": str(b.get("category", "residential")),
                "floors": int(b.get("floors", 1)),
                "height_m": round(height_m, 2),
                "gfa_m2": round(float(b.get("gfa_m2", 0.0)), 2),
                "uhi_index": round(float(b.get("uhi_index", 0.0)), 1),
                "svf": round(float(b.get("svf", 1.0)), 3),
                "solar_hours": round(float(b.get("solar_hours", 0.0)), 1),
                "utci_c": round(float(b.get("utci_c", 24.0)), 1),
                "wind_blockage_score": round(float(b.get("wind_blockage_score", 0.0)), 1),
                "source": str(b.get("source", "procedural")),
            },
            "geometry": [solid_geom],
        }

    cityjson_doc = {
        "type": "CityJSON",
        "version": "1.1",
        "metadata": {
            "referenceSystem": "https://www.opengis.net/def/crs/EPSG/0/5253",
            "title": meta.get("source_name", "Planoria City Model"),
            "contactName": "Planoria 3D Studio",
        },
        "transform": transform,
        "CityObjects": city_objects,
        "vertices": vertices,
    }

    with open(out_json_path, "w", encoding="utf-8") as f:
        json.dump(cityjson_doc, f, indent=2)

    logger.info(
        "Planoria exported CityJSON 1.1 -> %s (%d buildings, %d vertices)",
        out_json_path,
        len(city_objects),
        len(vertices),
    )
    return out_json_path
