# -*- coding: utf-8 -*-
"""
Planoria - Qt5 / Qt6 and QGIS 3 / QGIS 4 Unified Compatibility Layer.
Strictly adheres to clean-room cross-version standards:
- ONLY imports from qgis.PyQt (never bare PyQt5/PyQt6)
- Scoped enum resolution for Qt6 with transparent Qt5 fallbacks
- Dialog execution shims (.exec() vs .exec_())
- Safe QgsMessageLog dispatching
"""

import sys
from qgis.PyQt.QtCore import Qt, QVariant
from qgis.PyQt.QtWidgets import (
    QAction,
    QDialog,
    QFrame,
    QHeaderView,
    QMessageBox,
)
from qgis.PyQt.QtGui import QColor, QFont, QIcon
from qgis.core import Qgis, QgsMessageLog, QgsWkbTypes

PLUGIN_TAG = "Planoria"


def resolve_enum(scope, scoped_class_name, enum_name):
    """
    Safely resolves an enum across Qt5 (flat) and Qt6 (scoped class).
    Example: resolve_enum(Qt, 'AlignmentFlag', 'AlignCenter')
    """
    scoped_class = getattr(scope, scoped_class_name, None)
    if scoped_class is not None and hasattr(scoped_class, enum_name):
        return getattr(scoped_class, enum_name)
    if hasattr(scope, enum_name):
        return getattr(scope, enum_name)
    return getattr(scope, enum_name, 0)


# Alignment Flags
ALIGN_CENTER = resolve_enum(Qt, "AlignmentFlag", "AlignCenter")
ALIGN_LEFT = resolve_enum(Qt, "AlignmentFlag", "AlignLeft")
ALIGN_RIGHT = resolve_enum(Qt, "AlignmentFlag", "AlignRight")
ALIGN_VCENTER = resolve_enum(Qt, "AlignmentFlag", "AlignVCenter")

# Check States
CHECKED = resolve_enum(Qt, "CheckState", "Checked")
UNCHECKED = resolve_enum(Qt, "CheckState", "Unchecked")
PARTIALLY_CHECKED = resolve_enum(Qt, "CheckState", "PartiallyChecked")

# Dock Widget Areas
DOCK_LEFT = resolve_enum(Qt, "DockWidgetArea", "LeftDockWidgetArea")
DOCK_RIGHT = resolve_enum(Qt, "DockWidgetArea", "RightDockWidgetArea")
DOCK_ALL = resolve_enum(Qt, "DockWidgetArea", "AllDockWidgetAreas")

# Frame Shapes
FRAME_NO_FRAME = resolve_enum(QFrame, "Shape", "NoFrame")
FRAME_BOX = resolve_enum(QFrame, "Shape", "Box")
FRAME_PANEL = resolve_enum(QFrame, "Shape", "Panel")

# Header Resize Modes
HEADER_STRETCH = resolve_enum(QHeaderView, "ResizeMode", "Stretch")
HEADER_RESIZE_TO_CONTENTS = resolve_enum(QHeaderView, "ResizeMode", "ResizeToContents")
HEADER_FIXED = resolve_enum(QHeaderView, "ResizeMode", "Fixed")

# Item Flags & Roles
ITEM_IS_EDITABLE = resolve_enum(Qt, "ItemFlag", "ItemIsEditable")
ITEM_IS_SELECTABLE = resolve_enum(Qt, "ItemFlag", "ItemIsSelectable")
ITEM_IS_ENABLED = resolve_enum(Qt, "ItemFlag", "ItemIsEnabled")
USER_ROLE = resolve_enum(Qt, "ItemDataRole", "UserRole")

# Dialog Standard Buttons
BTN_OK = resolve_enum(QMessageBox, "StandardButton", "Ok")
BTN_CANCEL = resolve_enum(QMessageBox, "StandardButton", "Cancel")
BTN_YES = resolve_enum(QMessageBox, "StandardButton", "Yes")
BTN_NO = resolve_enum(QMessageBox, "StandardButton", "No")

# QgsWkbTypes Geometry Types
GEOM_POINT = resolve_enum(QgsWkbTypes, "GeometryType", "PointGeometry")
GEOM_LINE = resolve_enum(QgsWkbTypes, "GeometryType", "LineGeometry")
GEOM_POLYGON = resolve_enum(QgsWkbTypes, "GeometryType", "PolygonGeometry")

# Field QVariant / QMetaType resolution
FIELD_DOUBLE = QVariant.Double
FIELD_INT = QVariant.Int
FIELD_STRING = QVariant.String


def exec_dialog(dialog: QDialog) -> int:
    """Executes a dialog using Qt6 .exec() if available, falling back to Qt5 .exec_()."""
    if dialog is None:
        return 0
    fn = getattr(dialog, "exec", getattr(dialog, "exec_", None))
    if callable(fn):
        return fn()
    return 0


# QAction Compatibility helper
QActionCompat = QAction


def log_info(message: str) -> None:
    """Log an informational message to the QGIS Message Log under the Planoria tag."""
    level = getattr(getattr(Qgis, "MessageLevel", Qgis), "Info", 0)
    QgsMessageLog.logMessage(str(message), PLUGIN_TAG, level)


def log_warning(message: str) -> None:
    """Log a warning message to the QGIS Message Log under the Planoria tag."""
    level = getattr(getattr(Qgis, "MessageLevel", Qgis), "Warning", 1)
    QgsMessageLog.logMessage(str(message), PLUGIN_TAG, level)


def log_critical(message: str) -> None:
    """Log a critical error message to the QGIS Message Log under the Planoria tag."""
    level = getattr(getattr(Qgis, "MessageLevel", Qgis), "Critical", 2)
    QgsMessageLog.logMessage(str(message), PLUGIN_TAG, level)
