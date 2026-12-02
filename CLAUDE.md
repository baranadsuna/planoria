# CLAUDE.md — Anthropic Claude Code Directives for Planoria

> **Context**: Planoria Plugin Workspace (`02_gelistirilen_eklentiler/planoria/`).
> **Developer**: Baran Adsuna (Dokuz Eylül University).

---

## 1. Non-Negotiable Standards
- **EPSG:5253 Standard**: TUREF / TM30 mandatory for all spatial layers.
- **Strict Qt Imports**: Import Qt only via `qgis.PyQt` (`QtCore`, `QtWidgets`, `QtGui`). Never import bare `PyQt5` or `PyQt6`.
- **UI Default**: 100% English default with Turkish translation toggle (`i18n.py`).
- **Clean Room**: Conceptual synthesis only; no direct code copying from third-party tools.
- **Academic DOIs**: Only the 8 Crossref-verified DOIs permitted (`10.1145/383259.383292`, `10.1145/1141911.1141931`, `10.1007/978-3-540-87395-2_2`, `10.3390/ijgi4042842`, `10.1016/j.compenvurbsys.2016.04.005`, `10.1016/j.compenvurbsys.2017.01.001`, `10.1175/BAMS-D-11-00019.1`, `10.1002/qj.49710845502`).
