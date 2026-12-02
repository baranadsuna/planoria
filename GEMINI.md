# GEMINI.md — Google Gemini & Antigravity IDE Directives for Planoria

> **Context**: Planoria Plugin Workspace (`02_gelistirilen_eklentiler/planoria/`).
> **Developer**: Baran Adsuna (Dokuz Eylül University).

---

## 1. Execution Directives
- **Interpreter**: `"C:\Program Files\QGIS 3.44.14\bin\python-qgis-ltr.bat"`
- **PowerShell Syntax**: Always use `& "C:\Program Files\QGIS 3.44.14\bin\python-qgis-ltr.bat"` with `@' ... '@` piping.
- **Headless QGIS**: Set `QT_QPA_PLATFORM=offscreen` (or `QT_QPA_PLATFORM=windows` offscreen `(-4000, -4000)` for crisp font rendering).
- **EPSG:5253 Standard**: Enforce TUREF / TM30 in all vector inputs/outputs.
- **DOIs**: Strictly enforce the 8 Crossref-verified DOIs (`10.1145/383259.383292`, `10.1145/1141911.1141931`, `10.1007/978-3-540-87395-2_2`, `10.3390/ijgi4042842`, `10.1016/j.compenvurbsys.2016.04.005`, `10.1016/j.compenvurbsys.2017.01.001`, `10.1175/BAMS-D-11-00019.1`, `10.1002/qj.49710845502`).
