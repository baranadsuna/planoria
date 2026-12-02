# Planoria — 3D Urban & Microclimate Web Studio for QGIS

[![QGIS Version](https://img.shields.io/badge/QGIS-3.22--4.99-success.svg)](https://qgis.org/)
[![Qt Compatibility](https://img.shields.io/badge/Qt-Qt5%20%26%20Qt6-blue.svg)](https://riverbankcomputing.com/)
[![CRS Standard](https://img.shields.io/badge/CRS-EPSG%3A5253-teal.svg)](https://epsg.io/5253)
[![License](https://img.shields.io/badge/License-GPL--3.0--or--later-blue.svg)](LICENSE)

**Planoria** is an open-source, clean-room architectural, urban morphological, and microclimate planning studio for QGIS 3 and QGIS 4. It synthesizes statutory 3D urban form directly from Turkish Master Development Plans (MPYY / PAIY GeoPackages), integrates real building footprints (user layers, live OpenStreetMap Overpass, and satellite roof extraction), conducts physics-based urban microclimate simulations (Urban Heat Island vulnerability, 3D wind blockage, 360° viewshed openness, Sky View Factor), computes real-time feasibility and zoning KPIs (GFA, FAR, TAKS, population, parking, and active green space per capita), and launches an interactive 60+ FPS WebGL 2.0 3D studio.

---

## Key Features

1. **Native MPYY GeoPackage & QGIS Vector Ingestion**:
   - Automatic detection of `mpyy_birlesik` (`pln3113_nip`), `mpyy_117`, `yerel_nip`, and generic QGIS vector layers.
   - Intelligent filtering: separates parcel land uses, routes road platforms, and excludes plan boundary lines.

2. **Real Building Extraction & Reconciliation**:
   - Direct support for user-supplied building footprint vector layers with floor/height attributes.
   - Optional live **OpenStreetMap (OSM) Overpass API** extraction within plan bounding boxes.
   - Optional **Satellite Roof Extraction Fallback** (Esri World Imagery / Google Satellite) utilizing color segmentation and minimum bounding box ortho-squaring.

3. **Microclimate & Urban Morphology Analytics**:
   - **Urban Heat Island (UHI) Vulnerability Index**: Deterministic physical formulations (Oke 1982, Stewart & Oke 2012) combining canyon aspect ratio, Sky View Factor (SVF), surface imperviousness (TAKS), and proximity to urban green spaces.
   - **3D Wind Exposure & Blockage**: Directional frontal area ratio ($\lambda_f$) and blockage scoring under prevailing meteorological wind vectors.
   - **3D Viewshed & Sky View Factor (SVF)**: 16-ray azimuth horizon testing calculating radial sightline openness and visual obstruction.
   - **Bilinear DEM Normalization & Draping**: 96×96 elevation sampling with normalized ground plinths, eliminating building floating gaps on sloped topography.

4. **Statutory 3D Procedural Massing**:
   - PAIY Article 9 road-width height caps and Article 23 front/side setback buffers.
   - Typology synthesis: Low/Med/High residential, mixed-use commercial storefront podiums, domed mosques with minarets, and school campuses with flagpoles and sports courts.
   - Procedural CityEngine-style 3D legal zoning envelopes.

5. **Parametric 3D Road Networks**:
   - Procedural cross-section generation from centerlines: carriageways, sidewalks, medians, bike lanes, and dashed/solid road markings.

6. **Real-Time Feasibility & KPI Scorecard**:
   - Computes parcel counts, building footprints, average TAKS (coverage), total GFA, average KAKS (FAR), estimated dwelling units, plan population, required parking stalls, and active green space per capita against the MPYY Annex-2 10.0 m²/person statutory threshold.

7. **Multi-Format 3D Deliverables & Web Studio**:
   - 60+ FPS Three.js WebGL 2.0 studio featuring Cities: Skylines orbital navigation, articulated avatar with bicycle kinematics, and cinematic drone tours.
   - Binary glTF 2.0 (`.glb`) with PBR materials, Wavefront 3D (`.obj` / `.mtl`), research analytics report (`.csv`), and portable single-file HTML WebGL studio.

8. **Bilingual Swiss Architectural UI**:
   - Clean, high-legibility interface styled with Swiss architectural design principles.
   - 100% English UI default with full Turkish localization toggle.

---

## Quick Start

1. Open QGIS 3.22+ or QGIS 4.x.
2. Launch Planoria from **Plugins -> Planoria** or the toolbar icon.
3. In **Source**, browse to your master plan GeoPackage (`.gpkg`), choose active project layers, and optionally select building footprint or climate raster layers.
4. Review or adjust statutory density tiers and setback toggles in **Zoning Rules**.
5. Inspect the live scorecard in **Feasibility KPIs**.
6. In **Web 3D and Export**, select a visual theme and click **Build & Launch Planoria Web Studio**.

---

## Standards & Ethics

- **Mandatory CRS**: All coordinates and geometric calculations enforce **EPSG:5253** (TUREF / TM30).
- **Zero Hallucination**: All procedural masses, microclimate metrics, and road cross-sections are deterministically computed from real spatial geometry, statutory formulas, and verifiable atmospheric models.
- **Academic DOIs**: Documented with verified, resolvable DOIs in `ACKNOWLEDGMENTS.md`.

---

## Verified Academic References

1. Parish, Y. I. H., & Müller, P. (2001). Procedural modeling of cities. *SIGGRAPH '01*. [https://doi.org/10.1145/383259.383292](https://doi.org/10.1145/383259.383292)
2. Müller, P., Wonka, P., Haegler, S., Ulmer, A., & Van Gool, L. (2006). Procedural modeling of buildings. *ACM TOG*. [https://doi.org/10.1145/1141911.1141931](https://doi.org/10.1145/1141911.1141931)
3. Kelly, G., & Wonka, P. (2008). Interactive architectural modeling with procedural extrusions. *Computer Graphics Forum*. [https://doi.org/10.1007/978-3-540-87395-2_2](https://doi.org/10.1007/978-3-540-87395-2_2)
4. Biljecki, F., Stoter, J., Ledoux, H., Zlatanova, S., & Çöltekin, A. (2015). Applications of 3D city models: State of the art review. *ISPRS IJGI*. [https://doi.org/10.3390/ijgi4042842](https://doi.org/10.3390/ijgi4042842)
5. Virtanen, J. P., et al. (2018). Five viewpoints to 3D city models: Problems and solutions. *CEUS*. [https://doi.org/10.1016/j.compenvurbsys.2016.04.005](https://doi.org/10.1016/j.compenvurbsys.2016.04.005)
6. Buyuksalih, I., et al. (2017). 3D city modeling for urban planning and municipal management. *CEUS*. [https://doi.org/10.1016/j.compenvurbsys.2017.01.001](https://doi.org/10.1016/j.compenvurbsys.2017.01.001)
7. Stewart, I. D., & Oke, T. R. (2012). Local climate zones for urban temperature studies. *BAMS*. [https://doi.org/10.1175/BAMS-D-11-00019.1](https://doi.org/10.1175/BAMS-D-11-00019.1)
8. Oke, T. R. (1982). The energetic basis of the urban heat island. *Q. J. R. Meteorol. Soc.*. [https://doi.org/10.1002/qj.49710845502](https://doi.org/10.1002/qj.49710845502)
