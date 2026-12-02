# Third-Party Notices & Open Source Attributions

Planoria incorporates open-source software libraries and architectural concepts developed by the open geospatial, computer graphics, and meteorological communities.

---

## 1. Third-Party Software Libraries

### Three.js
- **Project**: Three.js JavaScript 3D Library
- **Author**: Ricardo Cabello (mrdoob) and the Three.js Authors
- **Website**: https://threejs.org/
- **License**: MIT License
- **Usage**: Used in `web_viewer/vendor/three.module.min.js` for client-side WebGL 2.0 scene rendering, OrbitController navigation, shadow mapping, and PBR shaders.

---

## 2. Architectural & Conceptual Attributions (Clean-Room Synthesis)

The following open-source projects were studied for high-level architectural concepts, graphical UI design patterns, and spatial workflows. All corresponding features in Planoria were implemented completely independently from first principles in a clean-room environment with zero copied code or assets:

### Geophilo Open-Source QGIS Ecosystem
- **Author**: Yusuf Eminoğlu (Geophilo)
- **Projects**:
  - `PlanX 3D City` (MIT/GPL): Popover sun and shadow controls, astronomical solar position calculations, interactive 3D measurement ruler, presentation sheet snapshot export.
  - `PlanX Urban Procedural 3D` (MIT/GPL): Live building what-if floor count modification with instantaneous height and GFA delta feedback.
  - `3D OSM Model` (MIT/GPL): Modular 3D scene packaging conventions and WebGL viewer HUD layout.
  - `02Geo3D Analyzer` (MIT/GPL): 3-step numbered dock workflow card pattern, flood screening plane, EPW weather catalog lookup concept, exporting analyzed 3D layers back into QGIS.
  - `02Route3D` (MIT/GPL): Biomechanical slope-aware locomotion kinematics (Tobler's Hiking Function and bicycle grade resistance) with live HUD slope grade and velocity telemetry.
- **Planoria Synthesis**: 100% original Python and JavaScript implementation adhering to Turkish MPYY/PAİY statutory planning regulations and mandatory EPSG:5253 standard.

### citygen
- **Author**: hxtnv
- **Website**: https://github.com/hxtnv/citygen
- **License**: MIT License
- **Conceptual Attribution**: Procedural street-frontage alignment (orienting shopfronts and awnings toward the nearest road centerline) and structured parking lot circulation aisle striping.
- **Planoria Synthesis**: 100% original spatial indexing and geometric striping implementation in Python and WebGL.

---

## 3. Standards & Open Formats

- **OGC GeoPackage Standard**: Open Geospatial Consortium standard for spatial data storage.
- **CityJSON 1.1**: Open, JSON-based format for 3D city models developed by the 3D geoinformation group at TU Delft.
- **glTF 2.0 (GL Transmission Format)**: Khronos Group 3D scene specification used for binary `.glb` model exports.
- **Wavefront OBJ / MTL**: Standard open 3D geometry and material definition formats.
- **TUREF / TM30 (EPSG:5253)**: Turkish National Reference Frame (3-degree zone 30°E) mandatory standard.
- **Open-Meteo API**: Open-access meteorological forecast API used for live ambient weather data.
- **OpenStreetMap & Overpass API**: Open geospatial data community providing real building footprint geometry.
