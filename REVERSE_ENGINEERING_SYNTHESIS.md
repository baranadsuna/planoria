# Clean-Room Reverse Engineering & Architectural Synthesis

Planoria was engineered from first principles in a clean-room environment. No proprietary source code, rule scripts, or proprietary binaries were copied or adapted. Planoria synthesizes high-level architectural, morphological, and urban microclimatic concepts into a native, open-source QGIS 3 & 4 and WebGL studio.

---

## 1. Architectural Synthesis Matrix

| Capability / Domain | Esri CityEngine (CGA Rules) | Modelur (Urban Feasibility) | ENVI-met / SimScale | Planoria (Clean-Room Synthesis) |
| :--- | :--- | :--- | :--- | :--- |
| **Data Ingestion** | Shapefile / FileGDB / OBJ | SketchUp / Rhino CAD layers | Proprietary grid files | Native Turkish MPYY GeoPackage (`pln3113_nip`, `mpyy_117`, `yerel_nip`), QGIS Vector & DEM layers |
| **Real Building Extraction** | Manual import | Manual import | Manual geometry setup | Multi-tier: User vector footprints, live OpenStreetMap Overpass extraction, and satellite roof image extraction |
| **Legal Zoning Envelopes** | CGA `setback()` & `envelope()` grammar | Bounding prism extrusions | None | Procedural 3D legal envelope mesh (`PAIY Art. 9 & 23`) with road-width caps and statutory setbacks |
| **Setback Computation** | Edge-by-edge rule syntax | Fixed offset distance | None | Inward polygon buffer (`5m front`, `3m side/rear`) with morphological parcel orientation detection |
| **Typology Synthesis** | Rule-based CGA grammar | Block massings | Block geometry | High/Med/Low residential, mixed-use storefront podiums, domed mosques with minarets, multi-court school campuses |
| **Microclimate & UHI** | None | None | Heavy computational CFD grid | Fast real-time UHI Vulnerability Index, 3D Wind blockage, 16-ray Sky View Factor (SVF), and viewshed analysis |
| **Real-Time KPIs** | Report dashboard via CGA python | Live GFA, FAR, parking, unit counts | None | MPYY Ek-2 live scorecard: Total GFA, TAKS, KAKS, housing units, plan population, parking stalls, and active green per capita |
| **Road Network 3D** | Street network CGA shape grammars | 2D axis lines | Flat surfaces | Parametric multi-element cross-sections: carriageways, sidewalks, medians, bike paths, and lane markings |
| **Visual Themes** | Procedural PBR materials | Flat conceptual colors | Scientific contour color ramps | 6 curated architectural themes (Swiss Maquette, Obsidian Studio, Nordic Blueprint, Editorial Paper, Mediterranean Atlas, Monochrome) |
| **3D Deliverables** | 3ws Web Scene / FBX / glTF | SketchUp model files | Volumetric grid outputs | 60+ FPS WebGL 2.0 Studio, binary glTF 2.0 (.GLB), OBJ/MTL, research CSV, and portable standalone HTML |

---

## 2. Open-Source Architectural Conceptual Foundations (Clean-Room Study)

During the development of Planoria v1.2, high-level architectural concepts, workflow conventions, and spatial kinematics from pioneering open-source QGIS and procedural graphics projects were studied in a strict clean-room setting:

1. **PlanX 3D City & 3D OSM Model (Geophilo / Yusuf Eminoğlu, MIT/GPL)**:
   - *Studied Concepts*: Floating popover UI cards for astronomical sun and shadow positioning, real-time time-of-day shadow angles, season presets ($\delta = \pm 23.44^\circ, 0^\circ$), interactive 3D measurement ruler between points on terrain/buildings, and architectural presentation sheet snapshot export with title block.
   - *Planoria Clean-Room Implementation*: Authored entirely from scratch in native Three.js ES modules (`app.js`, `geometry_builder.js`, `avatar_drone.js`) with zero copied lines of code, maintaining full offline independence and 60 FPS performance.

2. **PlanX Urban Procedural 3D (Geophilo / Yusuf Eminoğlu, MIT/GPL)**:
   - *Studied Concepts*: Live what-if building massing simulation allowing users to dynamically modify floor counts and observe real-time height, GFA, and regulatory compliance updates.
   - *Planoria Clean-Room Implementation*: Procedural overlay preview mesh (`previewBuildingFloors`) computed on-the-fly with live TAKS/KAKS delta calculation without mutating the batched city mesh.

3. **02Geo3D Analyzer (Geophilo / Yusuf Eminoğlu, MIT/GPL)**:
   - *Studied Concepts*: Numbered 3-step dock workflow card pattern (`Step 1: Terrain -> Step 2: Objects -> Step 3: 3D View`), flood/water-level simulation plane, EPW weather catalog lookup concept, and exporting analyzed 3D geometry back into QGIS.
   - *Planoria Clean-Room Implementation*: Clean-room PyQt5/PyQt6 dock layout in `dock_widget.py`, dynamic `qgis_result_exporter.py` for exporting styled EPSG:5253 GeoPackages, and reflective water plane in `geometry_builder.js`.

4. **02Route3D (Geophilo / Yusuf Eminoğlu, MIT/GPL)**:
   - *Studied Concepts*: Biomechanical avatar kinematics applying Tobler's Hiking Function and bicycle grade resistance based on live terrain slope, accompanied by real-time HUD slope grade `%` and velocity telemetry.
   - *Planoria Clean-Room Implementation*: Pure mathematical formulation in `AvatarController.update()` with forward terrain lookahead and smooth exponential speed decay, rendering directly to `#avatar-telemetry`.

5. **citygen (hxtnv, MIT License)**:
   - *Studied Concepts*: Street-facing building frontage alignment (orienting retail facades toward the nearest road centerline) and procedural parking lot circulation aisle striping.
   - *Planoria Clean-Room Implementation*: Spatial indexing via `shapely.strtree.STRtree` in `building_generator.py` for awning orientation and parallel line segment generation for parking circulation.

---

## 3. Clean-Room Guarantees & Verification

1. **Independent Implementation**: All algorithms in Planoria (`nip_reader.py`, `building_generator.py`, `building_fetcher.py`, `road_generator.py`, `climate_analyzer.py`, `kpi_analyzer.py`, `mesh_exporter.py`, `scene_exporter.py`, `qgis_result_exporter.py`, `dock_widget.py`, and the entire `web_viewer/` suite) were authored 100% from scratch in Python and JavaScript.
2. **Zero Code Duplication**: No code blocks, shader chunks, pre-baked 3D assets, or rule files were copied or derived from external proprietary or open-source packages.
3. **Statutory Integrity**: Building heights, setbacks, and floor counts are derived strictly from published Turkish legislation:
   - *Planlı Alanlar İmar Yönetmeliği (PAİY)*: Article 9 (Road width building height limits) and Article 23 (Setback distances).
   - *Mekânsal Planlar Yapım Yönetmeliği (MPYY)*: Annex-1e (Zoning legend and density definitions) and Annex-2 (Social and technical infrastructure standards).
4. **Scientific Climatology**: Urban microclimate formulations implement peer-reviewed atmospheric physics from Stewart & Oke (2012, `10.1175/BAMS-D-11-00019.1`) and Oke (1982, `10.1002/qj.49710845502`).
5. **Open Standards**: Fully compliant with OGC GeoPackage, CityJSON 1.1, glTF 2.0, Wavefront OBJ, Open-Meteo API, OpenStreetMap, and EPSG:5253 (TUREF / TM30).
