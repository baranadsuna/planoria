# AGENTS.md — Planoria Agent Governance & Engineering Constitution

> **Scope**: Planoria (`02_gelistirilen_eklentiler/planoria/`) — 3D Urban & Microclimate Web Studio for QGIS 3 & 4.
> **Author & Developer**: Baran Adsuna (`https://github.com/baranadsuna`) — Dokuz Eylül University, Department of Urban and Regional Planning.

---

## 1. Immutable Academic & Ethical Rules

1. **Zero Hallucination (Sıfır Halüsinasyon)**: Never fabricate spatial layers, mock fake test pass logs, or invent empirical statistics. All procedural massing and microclimate algorithms operate deterministically on real Turkish MPYY GeoPackage schemas, real OSM geometry, and authentic weather APIs.
2. **Real DOI Requirement (Gerçek DOI Zorunluluğu)**: Only pre-verified DOIs (`10.1145/383259.383292`, `10.1145/1141911.1141931`, `10.1007/978-3-540-87395-2_2`, `10.3390/ijgi4042842`, `10.1016/j.compenvurbsys.2016.04.005`, `10.1016/j.compenvurbsys.2017.01.001`, `10.1175/BAMS-D-11-00019.1`, `10.1002/qj.49710845502`) are cited.
3. **No Orphan Analysis (Öksüz Analiz Yok)**: Every spatial geometry, microclimate metric, or KPI produced must feed directly into the feasibility scorecard, 3D zoning envelope, WebGL studio, or exported master plan deliverable.
4. **Mandatory CRS Standard**: **EPSG:5253** (TUREF / TM30). All distance, buffer, area, setback, and volumetric calculations must execute in projected metric coordinates.
5. **Individual Responsibility (Bireysel Sorumluluk)**: Statutory density tiers, TAKS/KAKS, setbacks, wind parameters, and road caps are fully user-customizable via the parameter table and dock widget.

---

## 2. Mandatory Engineering Directives

- **100% English UI Default**: English default with Turkish localization via `i18n.py`.
- **Full QGIS 3 & 4 + Qt5 & Qt6 Compatibility**: ONLY `from qgis.PyQt...` imports, scoped enum helpers via `qt_compat.py`, `.exec()` execution.
- **Clean-Room Implementation**: Never copy external plugin code. Synthesize architectures cleanly.
- **Desktop Isolation**: Never write to Desktop. Releases reside in `releases/` (max 3 versions).
