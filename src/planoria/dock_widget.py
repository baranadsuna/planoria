# -*- coding: utf-8 -*-
"""
Planoria - Swiss Architectural Studio Dock Widget (v2.0.0).
Implements the clean-room Step-Card 4-tab studio interface:
- Tab 1: Source (Numbered Step-Cards: Step 1 · Plan & Terrain Source + Step 2 · Real Buildings & Microclimate
          with Pre-Flight Status Banner, 1-Click Auto-Detect, and Collapsible Folds)
- Tab 2: Zoning Rules (Statutory toggles + editable Density table + Scenario Preset Save/Load JSON)
- Tab 3: Feasibility KPIs (Modelur/CityEngine & MPYY Ek-2 live scorecard)
- Tab 4: Web 3D and Export (Theme picker, Default Graphics Quality preset, WebGL studio launcher,
          Camera & AI Render Studio highlight strip, glTF/OBJ/CSV/HTML/CityJSON 1.1 exports,
          and bidirectional QGIS EPSG:5253 GeoPackage result exporter)
- Persistent Bottom Quick-Launch Bar & Collapsible Build Log visible across all tabs.
100% English UI default with seamless dynamic EN/TR toggling.
"""

import os
import time
import json
import math
import webbrowser
from typing import Dict, Any, Optional, List, Tuple

from qgis.PyQt.QtCore import Qt, QSize
from qgis.PyQt.QtWidgets import (
    QApplication,
    QDialog,
    QDockWidget,
    QWidget,
    QVBoxLayout,
    QHBoxLayout,
    QGridLayout,
    QLabel,
    QPushButton,
    QComboBox,
    QLineEdit,
    QFileDialog,
    QTabWidget,
    QGroupBox,
    QTableWidget,
    QTableWidgetItem,
    QCheckBox,
    QScrollArea,
    QFrame,
    QMessageBox,
    QProgressBar,
    QListWidget,
    QListWidgetItem,
    QDoubleSpinBox,
)
from qgis.PyQt.QtGui import QIcon, QFont, QColor

from qgis.core import (
    QgsProject,
    QgsVectorLayer,
    QgsRasterLayer,
    QgsWkbTypes,
    QgsCoordinateReferenceSystem,
    QgsCoordinateTransform,
)

from .qt_compat import (
    ALIGN_CENTER,
    ALIGN_LEFT,
    ALIGN_RIGHT,
    CHECKED,
    UNCHECKED,
    USER_ROLE,
    HEADER_STRETCH,
    FRAME_NO_FRAME,
    ITEM_IS_EDITABLE,
    GEOM_POLYGON,
    GEOM_LINE,
    resolve_enum,
    exec_dialog,
    log_info,
    log_warning,
    log_critical,
)
from .i18n import tr, get_language, set_language
from .turkish_zoning_rules import DEFAULT_STATUTORY_RULES, ZoningRuleProfile, norm_tr
from .themes import PLANORIA_THEMES, DEFAULT_THEME_ID


SWISS_QSS = """
QDockWidget {
    background-color: #F8FAFC;
    color: #0F172A;
    font-family: "Segoe UI", "Inter", -apple-system, Arial, sans-serif;
    font-size: 11px;
}
QWidget#mainContainer {
    background-color: #F8FAFC;
}
QFrame#headerCard {
    background: qlineargradient(x1:0, y1:0, x2:1, y2:0, stop:0 #0F172A, stop:0.65 #1E293B, stop:1 #064E3B);
    border: 1px solid #334155;
    border-radius: 8px;
    padding: 6px 10px;
}
QTabWidget::pane {
    border: 1px solid #CBD5E1;
    background-color: #FFFFFF;
    border-radius: 8px;
    top: -1px;
}
QTabWidget::tab-bar {
    alignment: left;
}
QTabBar::tab {
    background: #F1F5F9;
    color: #64748B;
    border: 1px solid #E2E8F0;
    padding: 7px 12px;
    margin-right: 3px;
    border-top-left-radius: 6px;
    border-top-right-radius: 6px;
    font-weight: 600;
    font-size: 11px;
}
QTabBar::tab:hover {
    background: #E2E8F0;
    color: #0F172A;
}
QTabBar::tab:selected {
    background: #FFFFFF;
    color: #0D9488;
    border: 1px solid #CBD5E1;
    border-bottom: 3px solid #0D9488;
}
QGroupBox {
    background-color: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
    margin-top: 14px;
    padding: 12px 10px 10px 10px;
    font-weight: 600;
    color: #0F172A;
}
QGroupBox::title {
    subcontrol-origin: margin;
    subcontrol-position: top left;
    padding: 0 8px;
    background-color: #FFFFFF;
    color: #0F766E;
    font-weight: 700;
}
QPushButton {
    background-color: #FFFFFF;
    color: #0F172A;
    border: 1px solid #CBD5E1;
    border-radius: 6px;
    padding: 5px 10px;
    font-weight: 500;
    font-size: 11px;
}
QPushButton:hover {
    background-color: #F1F5F9;
    border-color: #94A3B8;
}
QPushButton#primaryCta {
    background-color: #0D9488;
    color: #FFFFFF;
    border: none;
    font-weight: 700;
    padding: 9px 14px;
    font-size: 12px;
    border-radius: 6px;
}
QPushButton#primaryCta:hover {
    background-color: #0F766E;
}
QPushButton#primaryCta:pressed {
    background-color: #115E59;
}
QPushButton#secondaryAction {
    background-color: #F8FAFC;
    color: #0F172A;
    border: 1px solid #CBD5E1;
    font-weight: 600;
}
QPushButton#secondaryAction:hover {
    background-color: #E2E8F0;
}
QPushButton#langToggle {
    background-color: #1E293B;
    color: #F8FAFC;
    border: 1px solid #475569;
    border-radius: 4px;
    padding: 2px 7px;
    font-weight: 700;
    font-size: 10px;
}
QPushButton#langToggle:hover {
    background-color: #0D9488;
    border-color: #14B8A6;
}
QLineEdit, QComboBox, QDoubleSpinBox {
    background-color: #FFFFFF;
    border: 1px solid #CBD5E1;
    border-radius: 5px;
    padding: 4px 6px;
    color: #0F172A;
    font-size: 11px;
}
QLineEdit:focus, QComboBox:focus, QDoubleSpinBox:focus {
    border: 1px solid #0D9488;
}
QTableWidget, QListWidget {
    background-color: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 6px;
    gridline-color: #F1F5F9;
    font-size: 11px;
}
QHeaderView::section {
    background-color: #F8FAFC;
    color: #475569;
    padding: 4px 6px;
    border: 1px solid #E2E8F0;
    font-weight: 600;
    font-size: 10px;
}
QFrame.kpiCard {
    background-color: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 6px;
    padding: 6px 8px;
}
QLabel.kpiVal {
    font-size: 15px;
    font-weight: 700;
    color: #0F172A;
}
QLabel.kpiLbl {
    font-size: 9px;
    color: #64748B;
    font-weight: 600;
    text-transform: uppercase;
}
"""


# =============================================================================
# HELPER: QT MNEMONIC AMPERSAND ESCAPER & COLLAPSIBLE SECTION WIDGET
# =============================================================================

def _qt_esc_amp(text: str) -> str:
    """Escapes literal '&' as '&&' for Qt buttons, checkboxes, tabs, and group boxes."""
    return str(text).replace("&&", "&").replace("&", "&&")


class CollapsibleSection(QWidget):
    """
    Sleek lightweight collapsible accordion container with toggle arrow button.
    Clean-room pattern inspired by 02Geo3D & modern CAD/GIS inspector panels.
    """

    def __init__(self, title: str = "", parent: Optional[QWidget] = None, collapsed: bool = True):
        super().__init__(parent)
        self._is_collapsed = collapsed
        self._raw_title = title

        main_layout = QVBoxLayout(self)
        main_layout.setContentsMargins(0, 0, 0, 0)
        main_layout.setSpacing(3)

        self.toggle_btn = QPushButton(self)
        self.toggle_btn.setCheckable(False)
        self.toggle_btn.setStyleSheet("""
            QPushButton {
                background-color: #F1F5F9;
                color: #0F172A;
                border: 1px solid #E2E8F0;
                border-radius: 5px;
                padding: 5px 8px;
                font-weight: 600;
                font-size: 11px;
                text-align: left;
            }
            QPushButton:hover {
                background-color: #E2E8F0;
                color: #0D9488;
                border-color: #CBD5E1;
            }
        """)
        self.toggle_btn.clicked.connect(self.toggle)
        main_layout.addWidget(self.toggle_btn)

        self.content_widget = QWidget(self)
        self.content_layout = QVBoxLayout(self.content_widget)
        self.content_layout.setContentsMargins(2, 2, 2, 2)
        self.content_layout.setSpacing(6)
        main_layout.addWidget(self.content_widget)

        self.update_header()
        self.content_widget.setVisible(not self._is_collapsed)

    def set_title(self, title: str):
        self._raw_title = title
        self.update_header()

    def update_header(self):
        arrow = "▸" if self._is_collapsed else "▾"
        self.toggle_btn.setText(_qt_esc_amp(f"{arrow} {self._raw_title}"))

    def toggle(self):
        self._is_collapsed = not self._is_collapsed
        self.content_widget.setVisible(not self._is_collapsed)
        self.update_header()

    def is_collapsed(self) -> bool:
        return self._is_collapsed

    def set_collapsed(self, collapsed: bool):
        self._is_collapsed = collapsed
        self.content_widget.setVisible(not self._is_collapsed)
        self.update_header()


# =============================================================================
# NEAREST WEATHER STATIONS PICKER DIALOG
# =============================================================================

class NearestWeatherStationsDialog(QDialog):
    """
    Dialog for choosing nearest real authoritative WMO/TMYx weather stations.
    Clean Swiss UI matching clean-room specification.
    """

    def __init__(self, lat: float, lon: float, parent=None):
        super().__init__(parent)
        self.setWindowTitle(tr("title_nearest_stations", "Nearest weather stations"))
        self.resize(520, 420)
        self.selected_station: Optional[Dict[str, Any]] = None

        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 16, 16, 16)
        layout.setSpacing(12)

        header_pattern = tr("lbl_stations_header", "TMYx / WMO weather stations near {lat:.4f}, {lon:.4f}")
        try:
            header_text = header_pattern.format(lat=lat, lon=lon)
        except Exception:
            header_text = f"TMYx / WMO weather stations near {lat:.4f}, {lon:.4f}"

        self.lbl_header = QLabel(header_text, self)
        self.lbl_header.setStyleSheet("font-size: 13px; font-weight: 600; color: #0F172A;")
        layout.addWidget(self.lbl_header)

        from .climate_analyzer import find_nearest_stations
        self.stations = find_nearest_stations(lat, lon, limit=15)

        self.list_widget = QListWidget(self)
        self.list_widget.setStyleSheet("""
            QListWidget {
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                background-color: #FFFFFF;
                padding: 4px;
                font-family: 'Segoe UI', 'Inter', monospace, sans-serif;
                font-size: 12px;
            }
            QListWidget::item {
                padding: 7px 10px;
                border-radius: 4px;
            }
            QListWidget::item:selected {
                background-color: #0D9488;
                color: #FFFFFF;
            }
            QListWidget::item:hover:!selected {
                background-color: #F1F5F9;
                color: #0F172A;
            }
        """)

        for st in self.stations:
            item = QListWidgetItem(st["label"])
            item.setData(USER_ROLE, st)
            self.list_widget.addItem(item)

        if self.list_widget.count() > 0:
            self.list_widget.setCurrentRow(0)

        self.list_widget.itemDoubleClicked.connect(self.accept)
        layout.addWidget(self.list_widget)

        # Buttons
        btn_layout = QHBoxLayout()
        btn_layout.addStretch()

        self.btn_cancel = QPushButton(tr("btn_cancel", "Cancel"), self)
        self.btn_cancel.clicked.connect(self.reject)
        btn_layout.addWidget(self.btn_cancel)

        self.btn_ok = QPushButton(tr("btn_ok", "OK"), self)
        self.btn_ok.setStyleSheet("background-color: #0D9488; color: #FFFFFF; font-weight: 600; padding: 6px 18px; border-radius: 6px;")
        self.btn_ok.clicked.connect(self.accept)
        btn_layout.addWidget(self.btn_ok)

        layout.addLayout(btn_layout)

    def accept(self):
        item = self.list_widget.currentItem()
        if item:
            self.selected_station = item.data(USER_ROLE)
        super().accept()


# =============================================================================
# LIVE NON-FREEZING BUILD PROGRESS DIALOG
# =============================================================================

class PlanoriaProgressDialog(QDialog):
    """
    Non-freezing live build progress dialog with elapsed timer,
    stage status, step log, and continuous QApplication event processing.
    """

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle(tr("title_progress_dialog", "Building Planoria 3D Scene..."))
        self.resize(480, 260)
        self.start_time = time.time()

        layout = QVBoxLayout(self)
        layout.setContentsMargins(18, 18, 18, 18)
        layout.setSpacing(10)

        # Header with stage title & elapsed seconds
        hdr_layout = QHBoxLayout()
        self.lbl_stage = QLabel(tr("lbl_progress_starting", "Initializing 3D synthesis pipeline..."), self)
        self.lbl_stage.setStyleSheet("font-size: 13px; font-weight: 600; color: #0F172A;")
        hdr_layout.addWidget(self.lbl_stage, 1)

        self.lbl_elapsed = QLabel("Elapsed: 0.0s", self)
        self.lbl_elapsed.setStyleSheet("font-size: 11px; font-weight: 600; color: #0D9488;")
        hdr_layout.addWidget(self.lbl_elapsed)
        layout.addLayout(hdr_layout)

        # Progress bar
        self.progress_bar = QProgressBar(self)
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.progress_bar.setStyleSheet("""
            QProgressBar {
                border: 1px solid #CBD5E1;
                border-radius: 6px;
                text-align: center;
                background-color: #F1F5F9;
                font-weight: 600;
                color: #0F172A;
                height: 22px;
            }
            QProgressBar::chunk {
                background-color: #0D9488;
                border-radius: 5px;
            }
        """)
        layout.addWidget(self.progress_bar)

        # Scrollable step log
        self.log_list = QListWidget(self)
        self.log_list.setStyleSheet("""
            QListWidget {
                border: 1px solid #E2E8F0;
                border-radius: 6px;
                background-color: #F8FAFC;
                font-size: 11px;
                color: #334155;
            }
            QListWidget::item {
                padding: 3px 6px;
            }
        """)
        layout.addWidget(self.log_list)

        QApplication.processEvents()

    def update_progress(self, pct: int, msg: str = ""):
        """Updates monotonic percentage, stage label, log item, and flushes Qt event queue."""
        elapsed = time.time() - self.start_time
        self.lbl_elapsed.setText(f"Elapsed: {elapsed:.1f}s")
        prev_pct = getattr(self, "_max_pct", 0)
        safe_pct = max(prev_pct, max(0, min(100, int(pct))))
        self._max_pct = safe_pct
        self.progress_bar.setValue(safe_pct)
        if msg:
            self.lbl_stage.setText(msg)
            self.log_list.addItem(f"[{elapsed:.1f}s] {safe_pct}% — {msg}")
            self.log_list.scrollToBottom()
        QApplication.processEvents()


# =============================================================================
# MAIN STUDIO DOCK WIDGET
# =============================================================================

class PlanoriaDockWidget(QDockWidget):
    """Sleek Swiss Architectural Web Studio Dock Widget for Planoria v1.3.0."""

    def __init__(self, iface=None, parent=None):
        super().__init__(parent)
        self.iface = iface
        self.setObjectName("PlanoriaDockWidget")
        self.setWindowTitle("Planoria")

        self.plugin_dir = os.path.dirname(__file__)
        self.current_gpkg_path = ""
        self.detected_schema = "none"
        self.selected_station_name = ""
        self.scene_data: Optional[Dict[str, Any]] = None
        self.local_server = None

        self.init_ui()
        self.retranslate_ui()
        self.setStyleSheet(SWISS_QSS)
        self.update_preflight_banner()

    def minimumSizeHint(self) -> QSize:
        return QSize(410, 560)

    def sizeHint(self) -> QSize:
        return QSize(430, 680)

    def init_ui(self):
        """Constructs the complete Swiss architectural widget tree with Step-Cards."""
        main_widget = QWidget(self)
        main_widget.setObjectName("mainContainer")
        self.setWidget(main_widget)

        root_layout = QVBoxLayout(main_widget)
        root_layout.setContentsMargins(8, 8, 8, 8)
        root_layout.setSpacing(6)

        # -------------------------------------------------------------
        # 1. HEADER: Sleek Architectural Header Card with v2.0 & EPSG:5253
        # -------------------------------------------------------------
        header_frame = QFrame(self)
        header_frame.setObjectName("headerCard")
        header_layout = QHBoxLayout(header_frame)
        header_layout.setContentsMargins(8, 6, 8, 6)
        header_layout.setSpacing(8)

        # Logo icon
        self.logo_label = QLabel(self)
        icon_path = os.path.join(self.plugin_dir, "icon.png")
        if not os.path.exists(icon_path):
            icon_path = os.path.join(self.plugin_dir, "icon.svg")
        if os.path.exists(icon_path):
            icon_pix = QIcon(icon_path).pixmap(QSize(28, 28))
            self.logo_label.setPixmap(icon_pix)
        header_layout.addWidget(self.logo_label)

        # Titles
        title_box = QVBoxLayout()
        title_box.setSpacing(1)
        self.title_label = QLabel("Planoria", self)
        self.title_label.setStyleSheet("font-size: 14px; font-weight: 800; color: #F8FAFC; letter-spacing: 0.5px;")
        self.sub_label = QLabel(tr("app_subtitle", "3D Urban & Microclimate Web Studio"), self)
        self.sub_label.setStyleSheet("font-size: 10px; color: #94A3B8; font-weight: 500;")
        title_box.addWidget(self.title_label)
        title_box.addWidget(self.sub_label)
        header_layout.addLayout(title_box)

        header_layout.addStretch(1)

        # Badges: v2.0 Pill and EPSG:5253 Pill
        self.v2_pill = QLabel(tr("version_badge", "v2.0"), self)
        self.v2_pill.setStyleSheet(
            "background-color: #047857; color: #ECFDF5; font-size: 9px; "
            "font-weight: 700; padding: 2px 6px; border-radius: 4px; border: 1px solid #059669;"
        )
        self.v2_pill.setToolTip("Planoria v2.0 Architecture & WebGL Studio")
        header_layout.addWidget(self.v2_pill)

        # EPSG:5253 Pill
        self.crs_pill = QLabel("EPSG:5253", self)
        self.crs_pill.setStyleSheet(
            "background-color: #064E3B; color: #6EE7B7; font-size: 9px; "
            "font-weight: 700; padding: 2px 6px; border-radius: 4px; border: 1px solid #047857;"
        )
        self.crs_pill.setToolTip("Mandatory Coordinate Reference System: TUREF / TM30 (EPSG:5253)")
        header_layout.addWidget(self.crs_pill)

        # Language Toggle Button
        self.btn_lang_toggle = QPushButton("TR", self)
        self.btn_lang_toggle.setObjectName("langToggle")
        self.btn_lang_toggle.setFixedWidth(32)
        self.btn_lang_toggle.clicked.connect(self.toggle_language)
        header_layout.addWidget(self.btn_lang_toggle)

        root_layout.addWidget(header_frame)

        # -------------------------------------------------------------
        # 2. MAIN TAB WIDGET (4 Tabs)
        # -------------------------------------------------------------
        self.tab_widget = QTabWidget(self)
        self.tab_widget.setUsesScrollButtons(False)
        self.tab_widget.tabBar().setExpanding(False)
        tab_font = QFont("Segoe UI", 9)
        tab_font.setBold(True)
        self.tab_widget.tabBar().setFont(tab_font)
        root_layout.addWidget(self.tab_widget, 1)

        self.tab_source = QWidget()
        self.tab_rules = QWidget()
        self.tab_feasibility = QWidget()
        self.tab_export = QWidget()

        self.tab_widget.addTab(self.tab_source, "Source")
        self.tab_widget.addTab(self.tab_rules, "Zoning Rules")
        self.tab_widget.addTab(self.tab_feasibility, "Feasibility KPIs")
        self.tab_widget.addTab(self.tab_export, "Web 3D and Export")

        self.setup_tab_source()
        self.setup_tab_rules()
        self.setup_tab_feasibility()
        self.setup_tab_export()

        # -------------------------------------------------------------
        # 3. PERSISTENT BOTTOM QUICK-LAUNCH BAR (Visible across ALL tabs!)
        # -------------------------------------------------------------
        self.quick_launch_bar = QFrame(self)
        self.quick_launch_bar.setFrameShape(FRAME_NO_FRAME)
        quick_layout = QVBoxLayout(self.quick_launch_bar)
        quick_layout.setContentsMargins(0, 2, 0, 0)
        quick_layout.setSpacing(4)

        # Primary CTA: Build & Launch Planoria Web Studio
        self.btn_build_and_launch = QPushButton("Build & Launch Planoria Web Studio", self.quick_launch_bar)
        self.btn_build_and_launch.setObjectName("primaryCta")
        self.btn_build_and_launch.clicked.connect(self.build_and_launch_web_studio)
        quick_layout.addWidget(self.btn_build_and_launch)

        # Collapsible Messages & Build Log fold
        self.fold_messages = CollapsibleSection("Messages & Build Log", self.quick_launch_bar, collapsed=True)
        log_box = QVBoxLayout()
        log_box.setContentsMargins(0, 0, 0, 0)
        log_box.setSpacing(3)

        self.txt_messages_log = QListWidget(self.fold_messages.content_widget)
        self.txt_messages_log.setFixedHeight(75)
        self.txt_messages_log.setStyleSheet("background-color: #F8FAFC; border: 1px solid #E2E8F0; font-size: 10px; color: #334155;")
        log_box.addWidget(self.txt_messages_log)

        btn_clear_row = QHBoxLayout()
        btn_clear_row.addStretch()
        self.btn_clear_log = QPushButton(tr("btn_clear_log", "Clear Log"), self.fold_messages.content_widget)
        self.btn_clear_log.setStyleSheet("font-size: 9px; padding: 2px 6px;")
        self.btn_clear_log.clicked.connect(self.txt_messages_log.clear)
        btn_clear_row.addWidget(self.btn_clear_log)
        log_box.addLayout(btn_clear_row)

        self.fold_messages.content_layout.addLayout(log_box)
        quick_layout.addWidget(self.fold_messages)

        root_layout.addWidget(self.quick_launch_bar)

        # -------------------------------------------------------------
        # 4. FOOTER: Status bar & Progress
        # -------------------------------------------------------------
        footer_layout = QHBoxLayout()
        footer_layout.setContentsMargins(0, 0, 0, 0)
        self.status_label = QLabel(tr("ready_status"), self)
        self.status_label.setStyleSheet("color: #64748B; font-size: 11px;")
        footer_layout.addWidget(self.status_label, 1)

        self.progress_bar = QProgressBar(self)
        self.progress_bar.setFixedHeight(6)
        self.progress_bar.setTextVisible(False)
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.progress_bar.setVisible(False)
        self.progress_bar.setStyleSheet(
            "QProgressBar { background-color: #E2E8F0; border-radius: 3px; }"
            "QProgressBar::chunk { background-color: #0D9488; border-radius: 3px; }"
        )
        footer_layout.addWidget(self.progress_bar)

        root_layout.addLayout(footer_layout)

    # -----------------------------------------------------------------
    # TAB 1: SOURCE (Numbered Step-Cards)
    # -----------------------------------------------------------------
    def setup_tab_source(self):
        tab_layout = QVBoxLayout(self.tab_source)
        tab_layout.setContentsMargins(0, 0, 0, 0)

        scroll = QScrollArea(self.tab_source)
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(FRAME_NO_FRAME)
        scroll.setHorizontalScrollBarPolicy(
            resolve_enum(Qt, "ScrollBarPolicy", "ScrollBarAlwaysOff")
        )

        content = QWidget()
        layout = QVBoxLayout(content)
        layout.setContentsMargins(6, 6, 6, 6)
        layout.setSpacing(8)

        # 0. Pre-Flight Status Banner (Live readiness badge)
        self.preflight_banner = QLabel(tr("preflight_no_source"), content)
        self.preflight_banner.setAlignment(ALIGN_CENTER)
        self.preflight_banner.setStyleSheet("""
            background-color: #F1F5F9;
            color: #475569;
            font-weight: 600;
            border: 1px solid #E2E8F0;
            border-radius: 6px;
            padding: 6px 10px;
            font-size: 11px;
        """)
        layout.addWidget(self.preflight_banner)

        combo_policy = resolve_enum(
            QComboBox, "SizeAdjustPolicy", "AdjustToMinimumContentsLengthWithIcon"
        )

        def _make_compact_combo(parent):
            cmb = QComboBox(parent)
            cmb.setSizeAdjustPolicy(combo_policy)
            cmb.setMinimumContentsLength(10)
            cmb.setMinimumWidth(110)
            return cmb

        # -------------------------------------------------------------
        # STEP 1 CARD: Plan & Terrain Source
        # -------------------------------------------------------------
        self.grp_step_1 = QGroupBox(content)
        step_1_layout = QVBoxLayout(self.grp_step_1)
        step_1_layout.setContentsMargins(8, 10, 8, 8)
        step_1_layout.setSpacing(6)

        # GeoPackage Source sub-group
        self.grp_gpkg = QGroupBox(self.grp_step_1)
        grp_gpkg_layout = QVBoxLayout(self.grp_gpkg)
        grp_gpkg_layout.setSpacing(6)
        grp_gpkg_layout.setContentsMargins(6, 8, 6, 6)

        file_row = QHBoxLayout()
        self.txt_gpkg_path = QLineEdit(self.grp_gpkg)
        self.txt_gpkg_path.setReadOnly(True)
        self.txt_gpkg_path.setMinimumWidth(80)
        self.txt_gpkg_path.setPlaceholderText("Select statutory Master Plan GeoPackage (*.gpkg)...")
        file_row.addWidget(self.txt_gpkg_path, 1)

        self.btn_browse_gpkg = QPushButton("Browse...", self.grp_gpkg)
        self.btn_browse_gpkg.clicked.connect(self.browse_gpkg)
        file_row.addWidget(self.btn_browse_gpkg)
        grp_gpkg_layout.addLayout(file_row)

        schema_row = QHBoxLayout()
        self.lbl_schema_title = QLabel("Detected Schema:", self.grp_gpkg)
        self.lbl_schema_title.setStyleSheet("color: #64748B; font-size: 10px;")
        schema_row.addWidget(self.lbl_schema_title)

        self.lbl_schema_val = QLabel("None / Unknown", self.grp_gpkg)
        self.lbl_schema_val.setStyleSheet("font-weight: 700; color: #0D9488; font-size: 11px;")
        schema_row.addWidget(self.lbl_schema_val)
        schema_row.addStretch(1)
        grp_gpkg_layout.addLayout(schema_row)

        step_1_layout.addWidget(self.grp_gpkg)

        # Active Project Layers sub-group
        self.grp_layers = QGroupBox(self.grp_step_1)
        grp_layers_layout = QGridLayout(self.grp_layers)
        grp_layers_layout.setContentsMargins(6, 8, 6, 6)
        grp_layers_layout.setSpacing(5)
        grp_layers_layout.setColumnStretch(0, 0)
        grp_layers_layout.setColumnStretch(1, 1)

        self.lbl_poly_layer = QLabel("Parcels / Zones Layer:", self.grp_layers)
        grp_layers_layout.addWidget(self.lbl_poly_layer, 0, 0)
        self.cmb_poly_layer = _make_compact_combo(self.grp_layers)
        self.cmb_poly_layer.currentIndexChanged.connect(self.on_poly_layer_changed)
        grp_layers_layout.addWidget(self.cmb_poly_layer, 0, 1)

        self.lbl_road_layer = QLabel("Road Centerlines Layer:", self.grp_layers)
        grp_layers_layout.addWidget(self.lbl_road_layer, 1, 0)
        self.cmb_road_layer = _make_compact_combo(self.grp_layers)
        grp_layers_layout.addWidget(self.cmb_road_layer, 1, 1)

        self.lbl_func_field = QLabel("Land Use / Function Field:", self.grp_layers)
        grp_layers_layout.addWidget(self.lbl_func_field, 2, 0)
        self.cmb_func_field = _make_compact_combo(self.grp_layers)
        grp_layers_layout.addWidget(self.cmb_func_field, 2, 1)

        self.lbl_dem_raster = QLabel("Optional DEM Elevation Raster:", self.grp_layers)
        grp_layers_layout.addWidget(self.lbl_dem_raster, 3, 0)
        self.cmb_dem_raster = _make_compact_combo(self.grp_layers)
        grp_layers_layout.addWidget(self.cmb_dem_raster, 3, 1)

        # Buttons row: Auto-Detect & Refresh
        actions_row = QHBoxLayout()
        self.btn_auto_detect = QPushButton(tr("btn_auto_detect", "Auto-Detect Project Layers"), self.grp_layers)
        self.btn_auto_detect.setObjectName("secondaryAction")
        self.btn_auto_detect.clicked.connect(self.auto_detect_project_layers)
        actions_row.addWidget(self.btn_auto_detect, 1)

        self.btn_refresh_layers = QPushButton(tr("btn_refresh_layers", "Refresh"), self.grp_layers)
        self.btn_refresh_layers.clicked.connect(self.populate_project_layers)
        actions_row.addWidget(self.btn_refresh_layers)
        grp_layers_layout.addLayout(actions_row, 4, 0, 1, 2)

        step_1_layout.addWidget(self.grp_layers)
        layout.addWidget(self.grp_step_1)

        # -------------------------------------------------------------
        # STEP 2 CARD: Real Buildings & Microclimate
        # -------------------------------------------------------------
        self.grp_step_2 = QGroupBox(content)
        step_2_layout = QVBoxLayout(self.grp_step_2)
        step_2_layout.setContentsMargins(8, 10, 8, 8)
        step_2_layout.setSpacing(6)

        # Building footprint layer row
        bldg_row = QGridLayout()
        bldg_row.setSpacing(5)
        self.lbl_bldg_layer = QLabel("Optional Building Footprints Layer:", self.grp_step_2)
        bldg_row.addWidget(self.lbl_bldg_layer, 0, 0)
        self.cmb_bldg_layer = _make_compact_combo(self.grp_step_2)
        self.cmb_bldg_layer.currentIndexChanged.connect(self.on_bldg_layer_changed)
        bldg_row.addWidget(self.cmb_bldg_layer, 0, 1)

        self.lbl_bldg_floor_field = QLabel("Optional Floor Count Field:", self.grp_step_2)
        bldg_row.addWidget(self.lbl_bldg_floor_field, 1, 0)
        self.cmb_bldg_floor_field = _make_compact_combo(self.grp_step_2)
        bldg_row.addWidget(self.cmb_bldg_floor_field, 1, 1)

        self.lbl_bldg_hint = QLabel(
            "When selected, Planoria builds strictly from your real footprints (zero synthetic boxes on empty parcels).",
            self.grp_step_2,
        )
        self.lbl_bldg_hint.setWordWrap(True)
        self.lbl_bldg_hint.setStyleSheet("color: #64748B; font-size: 10px; font-style: italic;")
        bldg_row.addWidget(self.lbl_bldg_hint, 2, 0, 1, 2)
        step_2_layout.addLayout(bldg_row)

        # Collapsible Section 1: Climate Data & Weather Station
        self.fold_climate = CollapsibleSection("Climate Data & Weather Station (Optional)", self.grp_step_2, collapsed=True)
        self.grp_climate = self.fold_climate.content_widget  # For backwards compatibility

        self.lbl_climate_hint = QLabel(
            "Rasters to drape on the ground and average per building, e.g. land surface temperature or NDVI.",
            self.fold_climate.content_widget,
        )
        self.lbl_climate_hint.setWordWrap(True)
        self.lbl_climate_hint.setStyleSheet("color: #64748B; font-size: 10px;")
        self.fold_climate.content_layout.addWidget(self.lbl_climate_hint)

        self.lst_climate_rasters = QListWidget(self.fold_climate.content_widget)
        self.lst_climate_rasters.setFixedHeight(68)
        self.fold_climate.content_layout.addWidget(self.lst_climate_rasters)

        weather_row = QHBoxLayout()
        self.lbl_weather_file = QLabel("Weather file:", self.fold_climate.content_widget)
        self.lbl_weather_file.setStyleSheet("color: #475569; font-size: 11px;")
        weather_row.addWidget(self.lbl_weather_file)

        self.txt_weather_path = QLineEdit(self.fold_climate.content_widget)
        self.txt_weather_path.setMinimumWidth(80)
        self.txt_weather_path.setPlaceholderText("Optional .epw / .csv file...")
        weather_row.addWidget(self.txt_weather_path, 1)

        self.btn_browse_weather = QPushButton("...", self.fold_climate.content_widget)
        self.btn_browse_weather.setFixedWidth(28)
        self.btn_browse_weather.clicked.connect(self.browse_weather_file)
        weather_row.addWidget(self.btn_browse_weather)
        self.fold_climate.content_layout.addLayout(weather_row)

        self.btn_nearest_station = QPushButton("Nearest station...", self.fold_climate.content_widget)
        self.btn_nearest_station.clicked.connect(self.fetch_nearest_station_action)
        self.fold_climate.content_layout.addWidget(self.btn_nearest_station)

        wind_row = QHBoxLayout()
        wind_row.setSpacing(6)
        self.lbl_wind_dir = QLabel("Wind Dir (°):", self.fold_climate.content_widget)
        self.lbl_wind_dir.setStyleSheet("color: #475569; font-size: 11px;")
        wind_row.addWidget(self.lbl_wind_dir)

        self.spn_wind_dir = QDoubleSpinBox(self.fold_climate.content_widget)
        self.spn_wind_dir.setRange(0.0, 360.0)
        self.spn_wind_dir.setValue(45.0)
        self.spn_wind_dir.setDecimals(1)
        self.spn_wind_dir.setSuffix("°")
        self.spn_wind_dir.setFixedWidth(68)
        wind_row.addWidget(self.spn_wind_dir)

        wind_row.addStretch(1)

        self.lbl_wind_speed = QLabel("Wind Spd (m/s):", self.fold_climate.content_widget)
        self.lbl_wind_speed.setStyleSheet("color: #475569; font-size: 11px;")
        wind_row.addWidget(self.lbl_wind_speed)

        self.spn_wind_speed = QDoubleSpinBox(self.fold_climate.content_widget)
        self.spn_wind_speed.setRange(0.0, 60.0)
        self.spn_wind_speed.setValue(4.2)
        self.spn_wind_speed.setDecimals(1)
        self.spn_wind_speed.setSuffix(" m/s")
        self.spn_wind_speed.setFixedWidth(78)
        wind_row.addWidget(self.spn_wind_speed)
        self.fold_climate.content_layout.addLayout(wind_row)

        step_2_layout.addWidget(self.fold_climate)

        # Collapsible Section 2: Online Real Building Extraction
        self.fold_online_bldg = CollapsibleSection("Online Building Extraction (Optional)", self.grp_step_2, collapsed=True)
        self.grp_building_extract = self.fold_online_bldg.content_widget  # Backwards compatibility

        self.chk_fetch_osm = QCheckBox("Fetch Real Buildings (OSM Overpass)", self.fold_online_bldg.content_widget)
        self.chk_fetch_osm.setChecked(False)
        self.chk_fetch_osm.setToolTip("Queries live OpenStreetMap Overpass API for real building geometry inside the plan area.")
        self.fold_online_bldg.content_layout.addWidget(self.chk_fetch_osm)

        self.chk_fetch_sat = QCheckBox("Satellite Roof Extraction Fallback (Esri/Google)", self.fold_online_bldg.content_widget)
        self.chk_fetch_sat.setChecked(False)
        self.chk_fetch_sat.setToolTip("Extracts roof outlines from aerial imagery for parcels without statutory building data.")
        self.fold_online_bldg.content_layout.addWidget(self.chk_fetch_sat)

        step_2_layout.addWidget(self.fold_online_bldg)

        layout.addWidget(self.grp_step_2)
        layout.addStretch(1)

        scroll.setWidget(content)
        tab_layout.addWidget(scroll)

        self.populate_project_layers()

    # -----------------------------------------------------------------
    # TAB 2: ZONING RULES
    # -----------------------------------------------------------------
    def setup_tab_rules(self):
        layout = QVBoxLayout(self.tab_rules)
        layout.setContentsMargins(8, 8, 8, 8)
        layout.setSpacing(8)

        # Statutory Toggles Group
        self.grp_toggles = QGroupBox(self.tab_rules)
        toggles_layout = QVBoxLayout(self.grp_toggles)
        toggles_layout.setSpacing(4)

        self.chk_road_cap = QCheckBox("PAIY Art. 9: Road Width Height Cap", self.grp_toggles)
        self.chk_road_cap.setChecked(True)
        toggles_layout.addWidget(self.chk_road_cap)

        self.chk_setbacks = QCheckBox("PAIY Art. 23: Front (5m) & Side (3m) Setbacks", self.grp_toggles)
        self.chk_setbacks.setChecked(True)
        toggles_layout.addWidget(self.chk_setbacks)

        self.chk_envelopes = QCheckBox("CityEngine 3D Legal Zoning Envelopes", self.grp_toggles)
        self.chk_envelopes.setChecked(True)
        toggles_layout.addWidget(self.chk_envelopes)

        self.chk_skyline = QCheckBox("Skyline Variation & Floor Variance", self.grp_toggles)
        self.chk_skyline.setChecked(True)
        toggles_layout.addWidget(self.chk_skyline)

        self.chk_mosque_school = QCheckBox("Mosque & School Architectural Synthesis", self.grp_toggles)
        self.chk_mosque_school.setChecked(True)
        toggles_layout.addWidget(self.chk_mosque_school)

        self.chk_road_sections = QCheckBox("3D Road Cross-Sections (Sidewalk, Median)", self.grp_toggles)
        self.chk_road_sections.setChecked(True)
        toggles_layout.addWidget(self.chk_road_sections)

        layout.addWidget(self.grp_toggles)

        # Editable Density Table Group (Rule #5 Individual Responsibility)
        self.grp_density_tbl = QGroupBox(self.tab_rules)
        tbl_layout = QVBoxLayout(self.grp_density_tbl)
        tbl_layout.setSpacing(6)

        self.tbl_rules = QTableWidget(self.grp_density_tbl)
        self.tbl_rules.setColumnCount(7)
        self.tbl_rules.setHorizontalHeaderLabels([
            "Category", "Density / Tier", "TAKS", "KAKS", "Floors", "Floor H (m)", "Roof Archetype"
        ])
        header = self.tbl_rules.horizontalHeader()
        if hasattr(header, "setSectionResizeMode"):
            header.setSectionResizeMode(HEADER_STRETCH)
        self.tbl_rules.setAlternatingRowColors(True)
        tbl_layout.addWidget(self.tbl_rules)

        # Preset & Default Management row
        preset_row = QHBoxLayout()
        preset_row.setSpacing(6)

        self.btn_reset_defaults = QPushButton("Reset Statutory Defaults", self.grp_density_tbl)
        self.btn_reset_defaults.clicked.connect(self.populate_rules_table)
        preset_row.addWidget(self.btn_reset_defaults)

        self.btn_save_preset = QPushButton(tr("btn_save_preset", "Save Preset..."), self.grp_density_tbl)
        self.btn_save_preset.clicked.connect(self.save_preset_action)
        preset_row.addWidget(self.btn_save_preset)

        self.btn_load_preset = QPushButton(tr("btn_load_preset", "Load Preset..."), self.grp_density_tbl)
        self.btn_load_preset.clicked.connect(self.load_preset_action)
        preset_row.addWidget(self.btn_load_preset)

        tbl_layout.addLayout(preset_row)
        layout.addWidget(self.grp_density_tbl)

        self.populate_rules_table()

    # -----------------------------------------------------------------
    # TAB 3: FEASIBILITY KPIS
    # -----------------------------------------------------------------
    def setup_tab_feasibility(self):
        layout = QVBoxLayout(self.tab_feasibility)
        layout.setContentsMargins(8, 8, 8, 8)
        layout.setSpacing(8)

        self.grp_scorecard = QGroupBox(self.tab_feasibility)
        scorecard_layout = QVBoxLayout(self.grp_scorecard)
        scorecard_layout.setSpacing(6)

        # KPI Grid
        kpi_grid = QGridLayout()
        kpi_grid.setSpacing(6)

        self.kpi_labels = {}
        cards = [
            ("parcels", "Total Parcels", "0", 0, 0),
            ("buildings", "Total Buildings", "0", 0, 1),
            ("footprint", "Built Footprint", "0 m²", 1, 0),
            ("avg_taks", "Avg. TAKS", "0.00", 1, 1),
            ("total_gfa", "Total GFA", "0 m²", 2, 0),
            ("avg_kaks", "Avg. KAKS", "0.00", 2, 1),
            ("est_units", "Est. Units", "0", 3, 0),
            ("est_pop", "Est. Population", "0", 3, 1),
            ("req_parking", "Req. Parking", "0 stalls", 4, 0),
            ("green_capita", "Active Green", "0.0 m²/capita", 4, 1),
        ]

        for key, title, def_val, r, c in cards:
            card_frame = QFrame(self.grp_scorecard)
            card_frame.setProperty("class", "kpiCard")
            card_frame.setStyleSheet(
                "QFrame { background-color: #FFFFFF; border: 1px solid #E2E8F0; "
                "border-radius: 6px; padding: 4px 6px; }"
            )
            c_box = QVBoxLayout(card_frame)
            c_box.setContentsMargins(0, 0, 0, 0)
            c_box.setSpacing(1)

            lbl_title = QLabel(title, card_frame)
            lbl_title.setStyleSheet("font-size: 9px; color: #64748B; font-weight: 600;")
            lbl_val = QLabel(def_val, card_frame)
            lbl_val.setStyleSheet("font-size: 14px; font-weight: 700; color: #0F172A;")

            c_box.addWidget(lbl_title)
            c_box.addWidget(lbl_val)
            kpi_grid.addWidget(card_frame, r, c)

            self.kpi_labels[key] = (lbl_title, lbl_val)

        scorecard_layout.addLayout(kpi_grid)

        # Compliance Banner Badge
        self.banner_compliance = QLabel("COMPLIANCE STATUS: Ready to analyze", self.grp_scorecard)
        self.banner_compliance.setAlignment(ALIGN_CENTER)
        self.banner_compliance.setStyleSheet(
            "background-color: #F1F5F9; color: #475569; font-weight: 700; "
            "padding: 6px; border-radius: 6px; border: 1px solid #E2E8F0; margin-top: 4px;"
        )
        scorecard_layout.addWidget(self.banner_compliance)

        self.btn_recompute_kpis = QPushButton("Recompute Feasibility Scorecard", self.grp_scorecard)
        self.btn_recompute_kpis.clicked.connect(self.recompute_kpis)
        scorecard_layout.addWidget(self.btn_recompute_kpis)

        layout.addWidget(self.grp_scorecard)
        layout.addStretch(1)

    # -------------------------------------------------------------
    # TAB 4: WEB 3D AND EXPORT
    # -----------------------------------------------------------------
    def _populate_or_update_quality_combo(self):
        """Populates or retranslates the default graphics quality preset combo."""
        curr_data = self.cmb_quality.currentData() if hasattr(self, "cmb_quality") and self.cmb_quality.count() > 0 else "balanced"
        self.cmb_quality.blockSignals(True)
        self.cmb_quality.clear()
        self.cmb_quality.addItem(tr("quality_balanced", "Balanced (Recommended)"), "balanced")
        self.cmb_quality.addItem(tr("quality_ultra", "Ultra Realistic"), "ultra")
        self.cmb_quality.addItem(tr("quality_fast", "Fast (Low-Spec PC)"), "fast")
        idx = self.cmb_quality.findData(curr_data or "balanced")
        if idx >= 0:
            self.cmb_quality.setCurrentIndex(idx)
        else:
            self.cmb_quality.setCurrentIndex(0)
        self.cmb_quality.blockSignals(False)

    def setup_tab_export(self):
        layout = QVBoxLayout(self.tab_export)
        layout.setContentsMargins(8, 8, 8, 8)
        layout.setSpacing(8)

        # Studio Feature Highlight Strip
        self.studio_highlight_strip = QLabel(
            tr("lbl_studio_features_strip", "✦ Camera & AI Render Studio · Day/Night Atmosphere · Fast/Balanced/Ultra WebGL"),
            self.tab_export,
        )
        self.studio_highlight_strip.setAlignment(ALIGN_CENTER)
        self.studio_highlight_strip.setWordWrap(True)
        self.studio_highlight_strip.setStyleSheet("""
            background: qlineargradient(x1:0, y1:0, x2:1, y2:0, stop:0 #0F172A, stop:1 #064E3B);
            color: #5EEAD4;
            font-size: 11px;
            font-weight: 600;
            padding: 8px 10px;
            border-radius: 6px;
            border: 1px solid #0D9488;
        """)
        layout.addWidget(self.studio_highlight_strip)

        # Theme & Studio Settings Group
        self.grp_themes = QGroupBox(self.tab_export)
        thm_layout = QGridLayout(self.grp_themes)
        thm_layout.setContentsMargins(8, 10, 8, 8)
        thm_layout.setSpacing(6)
        thm_layout.setColumnStretch(0, 0)
        thm_layout.setColumnStretch(1, 1)

        self.lbl_active_theme = QLabel(tr("lbl_active_theme", "Active Visual Theme:"), self.grp_themes)
        thm_layout.addWidget(self.lbl_active_theme, 0, 0)

        self.cmb_theme = QComboBox(self.grp_themes)
        for thm_id, thm in PLANORIA_THEMES.items():
            display_name = thm.get("name", thm_id)
            self.cmb_theme.addItem(display_name, thm_id)
        thm_layout.addWidget(self.cmb_theme, 0, 1)

        self.lbl_graphics_quality = QLabel(tr("lbl_graphics_quality", "Default Web Studio Graphics Quality:"), self.grp_themes)
        thm_layout.addWidget(self.lbl_graphics_quality, 1, 0)

        self.cmb_quality = QComboBox(self.grp_themes)
        self.cmb_quality_preset = self.cmb_quality  # Convenient alias
        self._populate_or_update_quality_combo()
        thm_layout.addWidget(self.cmb_quality, 1, 1)

        layout.addWidget(self.grp_themes)

        # Actions Group
        self.grp_actions = QGroupBox(self.tab_export)
        act_layout = QVBoxLayout(self.grp_actions)
        act_layout.setSpacing(6)

        # Secondary Actions
        secondary_row = QHBoxLayout()
        self.btn_build_only = QPushButton("Build Scene Only", self.grp_actions)
        self.btn_build_only.clicked.connect(self.build_3d_scene)
        secondary_row.addWidget(self.btn_build_only)

        self.btn_reopen_web_studio = QPushButton("Reopen Web Studio", self.grp_actions)
        self.btn_reopen_web_studio.clicked.connect(self.open_web_studio)
        secondary_row.addWidget(self.btn_reopen_web_studio)
        act_layout.addLayout(secondary_row)

        # QGIS Bi-directional Sync CTA
        self.btn_send_to_qgis = QPushButton(tr("btn_send_to_qgis", "Send Results to QGIS (EPSG:5253 GeoPackage)"), self.grp_actions)
        self.btn_send_to_qgis.setStyleSheet("background-color: #0F766E; color: #FFFFFF; font-weight: 600; padding: 6px;")
        self.btn_send_to_qgis.clicked.connect(self.send_results_to_qgis_action)
        act_layout.addWidget(self.btn_send_to_qgis)

        # Export Grid
        exp_grid = QGridLayout()
        exp_grid.setSpacing(5)

        self.btn_export_cityjson = QPushButton(tr("btn_export_cityjson", "Export CityJSON 1.1 (.city.json)"), self.grp_actions)
        self.btn_export_cityjson.clicked.connect(self.export_cityjson_action)
        exp_grid.addWidget(self.btn_export_cityjson, 0, 0)

        self.btn_export_glb = QPushButton("Export .GLB (glTF 2.0)", self.grp_actions)
        self.btn_export_glb.clicked.connect(self.export_glb_action)
        exp_grid.addWidget(self.btn_export_glb, 0, 1)

        self.btn_export_obj = QPushButton("Export Wavefront .OBJ", self.grp_actions)
        self.btn_export_obj.clicked.connect(self.export_obj_action)
        exp_grid.addWidget(self.btn_export_obj, 1, 0)

        self.btn_export_html = QPushButton("Export Standalone HTML", self.grp_actions)
        self.btn_export_html.clicked.connect(self.export_html_action)
        exp_grid.addWidget(self.btn_export_html, 1, 1)

        self.btn_export_csv = QPushButton("Export Feasibility .CSV", self.grp_actions)
        self.btn_export_csv.clicked.connect(self.export_csv_action)
        exp_grid.addWidget(self.btn_export_csv, 2, 0)

        self.btn_export_analytics_csv = QPushButton("Export Research Analytics .CSV", self.grp_actions)
        self.btn_export_analytics_csv.clicked.connect(self.export_analytics_csv_action)
        exp_grid.addWidget(self.btn_export_analytics_csv, 2, 1)

        act_layout.addLayout(exp_grid)
        layout.addWidget(self.grp_actions)
        layout.addStretch(1)

    # -----------------------------------------------------------------
    # LOGIC, PRE-FLIGHT & EVENT HANDLERS
    # -----------------------------------------------------------------
    def log_message(self, msg: str):
        """Appends timestamped message to collapsible build log and status bar."""
        t_str = time.strftime("%H:%M:%S")
        entry = f"[{t_str}] {msg}"
        if hasattr(self, "txt_messages_log"):
            self.txt_messages_log.addItem(entry)
            self.txt_messages_log.scrollToBottom()
        if hasattr(self, "status_label"):
            self.status_label.setText(msg)

    def update_preflight_banner(self):
        """Dynamically updates the pre-flight readiness status banner in Tab 1."""
        if not hasattr(self, "preflight_banner"):
            return

        has_gpkg = bool(self.current_gpkg_path and os.path.exists(self.current_gpkg_path))
        has_poly = bool(self.cmb_poly_layer.currentData() is not None)
        has_bldg = bool(self.cmb_bldg_layer.currentData() is not None)

        if has_gpkg or has_poly:
            if has_bldg:
                text = tr("preflight_ready_strict", "✓ Ready · EPSG:5253 · Strict Real Buildings Mode")
                style = "background-color: #CCFBF1; color: #0F766E; font-weight: 700; border: 1px solid #99F6E4; border-radius: 6px; padding: 6px 10px; font-size: 11px;"
            else:
                text = tr("preflight_ready_parametric", "✓ Ready · EPSG:5253 · Parametric Massing Mode")
                style = "background-color: #E0F2FE; color: #0369A1; font-weight: 700; border: 1px solid #BAE6FD; border-radius: 6px; padding: 6px 10px; font-size: 11px;"
        else:
            text = tr("preflight_no_source", "ℹ Select a GeoPackage or Project Parcel Layer")
            style = "background-color: #F1F5F9; color: #475569; font-weight: 600; border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px 10px; font-size: 11px;"

        self.preflight_banner.setText(text)
        self.preflight_banner.setStyleSheet(style)

    def auto_detect_project_layers(self):
        """
        Fuzzily scans QgsProject layers to auto-select best matching
        parcels, real buildings, roads, DEM, and climate rasters.
        """
        proj = QgsProject.instance()
        if not proj:
            return

        poly_keywords = ["alan", "parsel", "ada", "konut", "fonksiyon", "kullanim", "imar", "zoning", "parcel"]
        bldg_keywords = ["bina", "yapi", "yapilar", "building", "footprint"]
        road_keywords = ["yol", "road", "cizgi", "street", "merkez", "centerline"]
        dem_keywords = ["dem", "dtm", "elev", "yukseklik", "srtm", "alos", "topo", "sloped"]
        climate_keywords = ["lst", "ndvi", "temp", "heat", "sicaklik", "surface_temp"]

        matched_parcel = None
        matched_bldg = None
        matched_road = None
        matched_dem = None

        all_layers = list(proj.mapLayers().values())

        # 1. Vectors
        for layer in all_layers:
            if not isinstance(layer, QgsVectorLayer) or not layer.isValid():
                continue
            name_lower = layer.name().lower()
            geom_type = layer.geometryType()

            if geom_type == GEOM_POLYGON:
                if any(k in name_lower for k in bldg_keywords):
                    if matched_bldg is None:
                        matched_bldg = layer
                elif any(k in name_lower for k in poly_keywords):
                    if matched_parcel is None:
                        matched_parcel = layer
                elif matched_parcel is None:
                    matched_parcel = layer

            elif geom_type == GEOM_LINE:
                # Avoid non-road traps if possible
                if any(k in name_lower for k in road_keywords):
                    if not any(trap in name_lower for trap in ["adakenari", "ada_kenari", "plansiniri"]):
                        if matched_road is None:
                            matched_road = layer

        # 2. Rasters
        for layer in all_layers:
            if not isinstance(layer, QgsRasterLayer) or not layer.isValid():
                continue
            name_lower = layer.name().lower()
            if any(k in name_lower for k in dem_keywords) and matched_dem is None:
                matched_dem = layer

        # Apply selections
        if matched_parcel:
            idx = self.cmb_poly_layer.findData(matched_parcel)
            if idx >= 0:
                self.cmb_poly_layer.setCurrentIndex(idx)

        if matched_bldg:
            idx = self.cmb_bldg_layer.findData(matched_bldg)
            if idx >= 0:
                self.cmb_bldg_layer.setCurrentIndex(idx)

        if matched_road:
            idx = self.cmb_road_layer.findData(matched_road)
            if idx >= 0:
                self.cmb_road_layer.setCurrentIndex(idx)

        if matched_dem:
            idx = self.cmb_dem_raster.findData(matched_dem)
            if idx >= 0:
                self.cmb_dem_raster.setCurrentIndex(idx)

        # Check climate rasters
        checked_climates = []
        for i in range(self.lst_climate_rasters.count()):
            item = self.lst_climate_rasters.item(i)
            item_text = item.text().lower()
            if any(k in item_text for k in climate_keywords):
                item.setCheckState(CHECKED)
                checked_climates.append(item.text())

        # Auto-detect function field on selected polygon layer
        self.on_poly_layer_changed()
        self.update_preflight_banner()

        det_summary = (
            f"Auto-detected: Parcels={matched_parcel.name() if matched_parcel else 'None'}, "
            f"Buildings={matched_bldg.name() if matched_bldg else 'None'}, "
            f"Roads={matched_road.name() if matched_road else 'None'}, "
            f"DEM={matched_dem.name() if matched_dem else 'None'}"
        )
        self.log_message(det_summary)

    def toggle_language(self):
        """Toggles active language between 'en' and 'tr'."""
        curr = get_language()
        new_lang = "tr" if curr == "en" else "en"
        set_language(new_lang)
        self.btn_lang_toggle.setText("EN" if new_lang == "tr" else "TR")
        self.retranslate_ui()

    def retranslate_ui(self):
        """Dynamically retranslates all labels, tabs, headers, and tooltips."""
        lang = get_language()
        self.title_label.setText(tr("app_title"))
        self.sub_label.setText(tr("app_subtitle"))
        self.status_label.setText(tr("ready_status"))
        if hasattr(self, "v2_pill"):
            self.v2_pill.setText(tr("version_badge", "v2.0"))

        # Tabs
        self.tab_widget.setTabText(0, _qt_esc_amp(tr("tab_source")))
        self.tab_widget.setTabText(1, _qt_esc_amp(tr("tab_rules")))
        self.tab_widget.setTabText(2, _qt_esc_amp(tr("tab_feasibility")))
        self.tab_widget.setTabText(3, _qt_esc_amp(tr("tab_export")))

        # Tab 1: Source Step-Cards
        self.grp_step_1.setTitle(_qt_esc_amp(tr("step_1_title")))
        self.grp_step_2.setTitle(_qt_esc_amp(tr("step_2_title")))
        self.btn_auto_detect.setText(_qt_esc_amp(tr("btn_auto_detect")))
        self.btn_refresh_layers.setText(_qt_esc_amp(tr("btn_refresh_layers")))
        self.grp_gpkg.setTitle(_qt_esc_amp(tr("grp_gpkg_source")))
        self.btn_browse_gpkg.setText(_qt_esc_amp(tr("btn_browse_gpkg")))
        self.lbl_schema_title.setText(tr("lbl_schema_detected"))
        self.grp_layers.setTitle(_qt_esc_amp(tr("grp_layer_source")))
        self.lbl_poly_layer.setText(tr("lbl_parcel_layer"))
        self.lbl_road_layer.setText(tr("lbl_road_layer"))
        self.lbl_func_field.setText(tr("lbl_func_field"))
        self.lbl_dem_raster.setText(tr("lbl_dem_raster"))
        self.lbl_bldg_layer.setText(tr("lbl_bldg_layer"))
        self.lbl_bldg_floor_field.setText(tr("lbl_bldg_floor_field"))
        self.lbl_bldg_hint.setText(tr("lbl_bldg_hint"))

        self.fold_climate.set_title(tr("fold_climate"))
        self.lbl_climate_hint.setText(tr("lbl_climate_hint"))
        self.lbl_weather_file.setText(tr("lbl_weather_file"))
        self.btn_nearest_station.setText(_qt_esc_amp(tr("btn_nearest_station")))
        self.lbl_wind_dir.setText(tr("lbl_wind_dir"))
        self.lbl_wind_speed.setText(tr("lbl_wind_speed"))

        self.fold_online_bldg.set_title(tr("fold_online_bldg"))
        self.chk_fetch_osm.setText(_qt_esc_amp(tr("chk_fetch_osm")))
        self.chk_fetch_sat.setText(_qt_esc_amp(tr("chk_fetch_sat")))

        # Quick launch bar & message log
        self.btn_build_and_launch.setText(_qt_esc_amp(tr("btn_build_and_launch")))
        self.fold_messages.set_title(tr("fold_messages"))
        self.btn_clear_log.setText(_qt_esc_amp(tr("btn_clear_log")))

        # Tab 2: Rules
        self.grp_toggles.setTitle(_qt_esc_amp(tr("grp_statutory_toggles")))
        self.chk_road_cap.setText(_qt_esc_amp(tr("chk_paiy_road_cap")))
        self.chk_setbacks.setText(_qt_esc_amp(tr("chk_paiy_setbacks")))
        self.chk_envelopes.setText(_qt_esc_amp(tr("chk_legal_envelope")))
        self.chk_skyline.setText(_qt_esc_amp(tr("chk_skyline_variation")))
        self.chk_mosque_school.setText(_qt_esc_amp(tr("chk_mosque_school")))
        self.chk_road_sections.setText(_qt_esc_amp(tr("chk_road_cross_sections")))
        self.grp_density_tbl.setTitle(_qt_esc_amp(tr("grp_density_table")))
        self.btn_reset_defaults.setText(_qt_esc_amp(tr("btn_reset_defaults")))
        self.btn_save_preset.setText(_qt_esc_amp(tr("btn_save_preset")))
        self.btn_load_preset.setText(_qt_esc_amp(tr("btn_load_preset")))

        self.tbl_rules.setHorizontalHeaderLabels([
            tr("tbl_col_category"),
            tr("tbl_col_density"),
            tr("tbl_col_taks"),
            tr("tbl_col_kaks"),
            tr("tbl_col_floors"),
            tr("tbl_col_floor_h"),
            tr("tbl_col_roof"),
        ])

        # Tab 3: Feasibility
        self.grp_scorecard.setTitle(_qt_esc_amp(tr("grp_kpi_scorecard")))
        kpi_titles = {
            "parcels": tr("kpi_parcels"),
            "buildings": tr("kpi_buildings"),
            "footprint": tr("kpi_footprint"),
            "avg_taks": tr("kpi_avg_taks"),
            "total_gfa": tr("kpi_total_gfa"),
            "avg_kaks": tr("kpi_avg_kaks"),
            "est_units": tr("kpi_est_units"),
            "est_pop": tr("kpi_est_population"),
            "req_parking": tr("kpi_req_parking"),
            "green_capita": tr("kpi_green_per_capita"),
        }
        for k, (t_lbl, _) in self.kpi_labels.items():
            if k in kpi_titles:
                t_lbl.setText(kpi_titles[k])
        self.btn_recompute_kpis.setText(_qt_esc_amp(tr("btn_calculate_kpis")))

        # Tab 4: 3D & Export
        if hasattr(self, "studio_highlight_strip"):
            self.studio_highlight_strip.setText(tr("lbl_studio_features_strip"))
        self.grp_themes.setTitle(_qt_esc_amp(tr("grp_theme_selection")))
        self.lbl_active_theme.setText(tr("lbl_active_theme"))
        if hasattr(self, "lbl_graphics_quality"):
            self.lbl_graphics_quality.setText(tr("lbl_graphics_quality"))
        if hasattr(self, "cmb_quality"):
            self._populate_or_update_quality_combo()
        self.grp_actions.setTitle(_qt_esc_amp(tr("grp_actions")))
        self.btn_build_only.setText(_qt_esc_amp(tr("btn_build_only")))
        self.btn_reopen_web_studio.setText(_qt_esc_amp(tr("btn_reopen_web_studio")))
        self.btn_send_to_qgis.setText(_qt_esc_amp(tr("btn_send_to_qgis")))
        self.btn_export_cityjson.setText(_qt_esc_amp(tr("btn_export_cityjson")))
        self.btn_export_glb.setText(_qt_esc_amp(tr("btn_export_glb")))
        self.btn_export_obj.setText(_qt_esc_amp(tr("btn_export_obj")))
        self.btn_export_csv.setText(_qt_esc_amp(tr("btn_export_csv")))
        self.btn_export_analytics_csv.setText(_qt_esc_amp(tr("btn_export_analytics_csv")))
        self.btn_export_html.setText(_qt_esc_amp(tr("btn_export_html")))

        self.update_preflight_banner()

    def browse_gpkg(self):
        """Browse dialog to pick a GeoPackage and detect schema."""
        path, _ = QFileDialog.getOpenFileName(
            self,
            "Select Master Plan GeoPackage",
            "",
            "GeoPackage Files (*.gpkg);;All Files (*.*)",
        )
        if not path:
            return
        self.set_gpkg_source(path)

    def set_gpkg_source(self, path: str):
        """Sets active GPKG source and triggers schema detection."""
        self.current_gpkg_path = path
        self.txt_gpkg_path.setText(path)

        try:
            from .nip_reader import detect_gpkg_schema
            schema = detect_gpkg_schema(path)
            self.detected_schema = schema
            self.lbl_schema_val.setText(schema)
            self.log_message(f"Loaded {os.path.basename(path)} ({schema})")
        except Exception as e:
            self.detected_schema = "error"
            self.lbl_schema_val.setText("Error reading schema")
            log_warning(f"Failed to detect schema for {path}: {e}")

        self.update_preflight_banner()

    def browse_weather_file(self):
        """Browse dialog for EnergyPlus Weather (.epw) or CSV weather file."""
        path, _ = QFileDialog.getOpenFileName(
            self,
            "Select Weather File",
            "",
            "Weather Files (*.epw *.csv);;EnergyPlus Weather (*.epw);;CSV Files (*.csv);;All Files (*.*)",
        )
        if not path:
            return
        self.txt_weather_path.setText(path)
        try:
            from .climate_analyzer import parse_weather_file
            data = parse_weather_file(path)
            if data:
                if "wind_dir_deg" in data:
                    self.spn_wind_dir.setValue(float(data["wind_dir_deg"]))
                if "wind_speed_ms" in data:
                    self.spn_wind_speed.setValue(float(data["wind_speed_ms"]))
                self.log_message(f"Loaded weather from {os.path.basename(path)}")
        except Exception as e:
            log_warning(f"Could not parse weather file: {e}")

    def find_plan_centroid(self) -> Tuple[float, float]:
        """
        Calculates plan bbox centroid in WGS84 (lat, lon) for nearest weather lookup.
        Checks in strict order:
        (1) selected poly_layer extent
        (2) selected current_gpkg_path extent
        (3) active QGIS map canvas extent
        (4) Fallback Izmir (38.4237, 27.1428)
        """
        extent = None
        src_crs = None

        poly_layer = self.cmb_poly_layer.currentData()
        if poly_layer and hasattr(poly_layer, "isValid") and poly_layer.isValid() and poly_layer.featureCount() > 0:
            ext = poly_layer.extent()
            if ext and not ext.isEmpty():
                extent = ext
                src_crs = poly_layer.crs()

        if (not extent or extent.isEmpty()) and self.current_gpkg_path and os.path.exists(self.current_gpkg_path):
            try:
                vlayer = QgsVectorLayer(self.current_gpkg_path, "temp_extent", "ogr")
                if vlayer.isValid() and not vlayer.extent().isEmpty():
                    extent = vlayer.extent()
                    src_crs = vlayer.crs()
            except Exception:
                pass

        if (not extent or extent.isEmpty()) and self.iface is not None and hasattr(self.iface, "mapCanvas"):
            try:
                canvas = self.iface.mapCanvas()
                if canvas:
                    ext = canvas.extent()
                    if ext and not ext.isEmpty():
                        extent = ext
                        src_crs = canvas.mapSettings().destinationCrs()
            except Exception:
                pass

        if not extent or extent.isEmpty() or not src_crs or not src_crs.isValid():
            return 38.4237, 27.1428

        try:
            center = extent.center()
            wgs84 = QgsCoordinateReferenceSystem("EPSG:4326")
            xform = QgsCoordinateTransform(src_crs, wgs84, QgsProject.instance())
            pt = xform.transform(center)
            lat = float(pt.y())
            lon = float(pt.x())
            if not math.isnan(lat) and not math.isnan(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
                return lat, lon
        except Exception as e:
            log_warning(f"Could not transform centroid to WGS84: {e}")

        return 38.4237, 27.1428

    def fetch_nearest_station_action(self):
        """Opens nearest weather stations picker dialog and loads selected authoritative station."""
        lat, lon = self.find_plan_centroid()
        dlg = NearestWeatherStationsDialog(lat, lon, parent=self)
        if exec_dialog(dlg) == QDialog.Accepted and dlg.selected_station:
            station = dlg.selected_station
            st_id = station.get("id", "Selected Station")
            self.status_label.setText(f"Fetching weather for {st_id}...")
            QApplication.processEvents()

            try:
                from .climate_analyzer import fetch_station_weather
                data = fetch_station_weather(station)
                epw_path = data.get("epw_path")
                if epw_path and os.path.isfile(epw_path):
                    self.txt_weather_path.setText(epw_path)
                else:
                    self.txt_weather_path.setText(st_id)
                self.selected_station_name = st_id

                if "wind_dir_deg" in data:
                    self.spn_wind_dir.setValue(float(data["wind_dir_deg"]))
                if "wind_speed_ms" in data:
                    self.spn_wind_speed.setValue(float(data["wind_speed_ms"]))

                temp_c = data.get("temp_c", 24.0)
                wind_dir = data.get("wind_dir_deg", 45.0)
                wind_spd = data.get("wind_speed_ms", 4.2)
                self.log_message(f"Weather: {st_id} | Temp: {temp_c}°C | Wind: {wind_dir:.0f}°, {wind_spd:.1f} m/s")
                log_info(f"Loaded weather from station {st_id}")
            except Exception as e:
                self.selected_station_name = st_id
                self.txt_weather_path.setText(st_id)
                self.log_message(f"Weather lookup fallback: {st_id} ({e})")
                log_warning(f"Could not fetch station weather for {st_id}: {e}")

    def populate_project_layers(self):
        """Populates layer combo boxes and climate raster list from active QGIS project."""
        self.cmb_poly_layer.clear()
        self.cmb_road_layer.clear()
        self.cmb_dem_raster.clear()
        self.cmb_bldg_layer.clear()
        self.cmb_bldg_floor_field.clear()
        self.lst_climate_rasters.clear()

        self.cmb_poly_layer.addItem("(None - Use GeoPackage)", None)
        self.cmb_road_layer.addItem("(None - Use GeoPackage)", None)
        self.cmb_dem_raster.addItem("(None - Flat Plane)", None)
        self.cmb_bldg_layer.addItem("(None - Parametric Massing)", None)
        self.cmb_bldg_floor_field.addItem("(Auto-detect floor field)", "")

        proj = QgsProject.instance()
        if not proj:
            return

        for layer_id, layer in proj.mapLayers().items():
            if isinstance(layer, QgsVectorLayer) and layer.isValid():
                geom_type = layer.geometryType()
                if geom_type == GEOM_POLYGON:
                    self.cmb_poly_layer.addItem(layer.name(), layer)
                    self.cmb_bldg_layer.addItem(layer.name(), layer)
                elif geom_type == GEOM_LINE:
                    self.cmb_road_layer.addItem(layer.name(), layer)
            elif isinstance(layer, QgsRasterLayer) and layer.isValid():
                self.cmb_dem_raster.addItem(layer.name(), layer)
                item = QListWidgetItem(layer.name())
                item.setCheckState(UNCHECKED)
                item.setData(USER_ROLE, layer)
                self.lst_climate_rasters.addItem(item)

        self.update_preflight_banner()

    def on_poly_layer_changed(self):
        """Updates function field combo and pre-flight banner when polygon layer changes."""
        self.cmb_func_field.clear()
        self.cmb_func_field.addItem("(Auto-detect function field)", "")

        layer = self.cmb_poly_layer.currentData()
        if not layer or not isinstance(layer, QgsVectorLayer):
            self.update_preflight_banner()
            return

        func_keywords = ["fonksiyon", "kullanim", "tur", "fonk", "use", "landuse", "function", "tip"]
        best_field_idx = 0

        for idx, field in enumerate(layer.fields(), start=1):
            fname = field.name()
            self.cmb_func_field.addItem(fname, fname)
            if any(k in fname.lower() for k in func_keywords) and best_field_idx == 0:
                best_field_idx = idx

        if best_field_idx > 0:
            self.cmb_func_field.setCurrentIndex(best_field_idx)

        self.update_preflight_banner()

    def on_bldg_layer_changed(self):
        """Populates floor field combo and updates pre-flight banner when building footprints layer changes."""
        self.cmb_bldg_floor_field.clear()
        self.cmb_bldg_floor_field.addItem("(Auto-detect floor field)", "")

        layer = self.cmb_bldg_layer.currentData()
        if layer and isinstance(layer, QgsVectorLayer) and layer.isValid():
            floor_keywords = [
                "zemin_ustu_kat", "zemin ustu kat", "zeminustu", "kat_sayisi", "kat sayisi",
                "katsayisi", "kat_adedi", "katadedi", "kat_adeti", "kat", "floor", "level"
            ]
            best_idx = 0
            for idx, field in enumerate(layer.fields(), start=1):
                fname = field.name()
                self.cmb_bldg_floor_field.addItem(fname, fname)
                f_norm = norm_tr(fname).lower()
                if best_idx == 0 and any(k in f_norm for k in floor_keywords):
                    best_idx = idx

            if best_idx > 0:
                self.cmb_bldg_floor_field.setCurrentIndex(best_idx)

        self.update_preflight_banner()

    def populate_rules_table(self):
        """Populates the editable density and zoning parameters table."""
        self.tbl_rules.setRowCount(0)
        self.tbl_rules.setRowCount(len(DEFAULT_STATUTORY_RULES))

        for row, (cat_key, profile) in enumerate(DEFAULT_STATUTORY_RULES.items()):
            # Col 0: Category
            item_cat = QTableWidgetItem(cat_key)
            item_cat.setData(USER_ROLE, cat_key)
            item_cat.setFlags(item_cat.flags() & ~ITEM_IS_EDITABLE)
            self.tbl_rules.setItem(row, 0, item_cat)

            # Col 1: Label / Tier
            item_lbl = QTableWidgetItem(profile.label)
            item_lbl.setFlags(item_lbl.flags() & ~ITEM_IS_EDITABLE)
            self.tbl_rules.setItem(row, 1, item_lbl)

            # Col 2: TAKS
            item_taks = QTableWidgetItem(f"{profile.taks:.2f}")
            self.tbl_rules.setItem(row, 2, item_taks)

            # Col 3: KAKS
            item_kaks = QTableWidgetItem(f"{profile.kaks:.2f}")
            self.tbl_rules.setItem(row, 3, item_kaks)

            # Col 4: Floors
            item_floors = QTableWidgetItem(str(profile.floors))
            self.tbl_rules.setItem(row, 4, item_floors)

            # Col 5: Floor Height (m)
            item_fh = QTableWidgetItem(f"{profile.upper_floor_h:.1f}")
            self.tbl_rules.setItem(row, 5, item_fh)

            # Col 6: Roof
            item_roof = QTableWidgetItem(profile.roof_type)
            item_roof.setFlags(item_roof.flags() & ~ITEM_IS_EDITABLE)
            self.tbl_rules.setItem(row, 6, item_roof)

    def get_rules_override(self) -> Dict[str, Any]:
        """Extracts customized parameters from the table to respect Rule #5 Individual Responsibility."""
        overrides = {}
        for row in range(self.tbl_rules.rowCount()):
            item_cat = self.tbl_rules.item(row, 0)
            if not item_cat:
                continue
            cat_key = item_cat.data(USER_ROLE)
            base_profile = DEFAULT_STATUTORY_RULES.get(cat_key)
            if not base_profile:
                continue

            try:
                taks_val = float(self.tbl_rules.item(row, 2).text())
                kaks_val = float(self.tbl_rules.item(row, 3).text())
                floors_val = int(self.tbl_rules.item(row, 4).text())
                fh_val = float(self.tbl_rules.item(row, 5).text())

                custom_profile = ZoningRuleProfile(
                    category=base_profile.category,
                    group=base_profile.group,
                    label=base_profile.label,
                    is_buildable=base_profile.is_buildable,
                    taks=taks_val,
                    kaks=kaks_val,
                    floors=floors_val,
                    height_m=round(base_profile.ground_floor_h + max(0, floors_val - 1) * fh_val, 1),
                    ground_floor_h=base_profile.ground_floor_h,
                    upper_floor_h=fh_val,
                    roof_type=base_profile.roof_type,
                    roof_height_m=base_profile.roof_height_m,
                    archetype=base_profile.archetype,
                    color=base_profile.color,
                    roof_color=base_profile.roof_color,
                    accent_color=base_profile.accent_color,
                    front_setback=base_profile.front_setback,
                    side_setback=base_profile.side_setback,
                    rear_setback=base_profile.rear_setback,
                    law_basis=base_profile.law_basis,
                    target_density=base_profile.target_density,
                )
                overrides[cat_key] = custom_profile.to_dict()
            except Exception:
                pass
        return overrides

    def save_preset_action(self):
        """Saves current zoning rules, statutory toggles, wind parameters, and theme as a scenario preset JSON."""
        path, _ = QFileDialog.getSaveFileName(
            self,
            tr("title_save_preset", "Save Scenario Preset"),
            "planoria_scenario_preset.json",
            "JSON Files (*.json);;All Files (*.*)",
        )
        if not path:
            return

        preset = {
            "version": "2.0.0",
            "timestamp": time.time(),
            "theme": self.cmb_theme.currentData() or DEFAULT_THEME_ID,
            "quality_preset": (self.cmb_quality.currentData() if hasattr(self, "cmb_quality") else "balanced") or "balanced",
            "toggles": {
                "paiy_road_cap": self.chk_road_cap.isChecked(),
                "paiy_setbacks": self.chk_setbacks.isChecked(),
                "legal_envelope": self.chk_envelopes.isChecked(),
                "skyline_variation": self.chk_skyline.isChecked(),
                "mosque_school": self.chk_mosque_school.isChecked(),
                "road_cross_sections": self.chk_road_sections.isChecked(),
            },
            "climate": {
                "wind_dir_deg": self.spn_wind_dir.value(),
                "wind_speed_ms": self.spn_wind_speed.value(),
                "weather_path": self.txt_weather_path.text().strip(),
            },
            "rules_override": self.get_rules_override(),
        }

        try:
            with open(path, "w", encoding="utf-8") as f:
                json.dump(preset, f, indent=2, ensure_ascii=False)
            msg = f"{tr('preset_saved_success')}\n{path}"
            self.log_message(f"Saved scenario preset: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), msg)
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to save preset:\n{e}")

    def load_preset_action(self):
        """Loads a scenario preset JSON and updates table, toggles, wind parameters, and theme."""
        path, _ = QFileDialog.getOpenFileName(
            self,
            tr("title_load_preset", "Load Scenario Preset"),
            "",
            "JSON Files (*.json);;All Files (*.*)",
        )
        if not path or not os.path.exists(path):
            return

        try:
            with open(path, "r", encoding="utf-8") as f:
                preset = json.load(f)

            # Restore toggles
            toggles = preset.get("toggles", {})
            if "paiy_road_cap" in toggles:
                self.chk_road_cap.setChecked(bool(toggles["paiy_road_cap"]))
            if "paiy_setbacks" in toggles:
                self.chk_setbacks.setChecked(bool(toggles["paiy_setbacks"]))
            if "legal_envelope" in toggles:
                self.chk_envelopes.setChecked(bool(toggles["legal_envelope"]))
            if "skyline_variation" in toggles:
                self.chk_skyline.setChecked(bool(toggles["skyline_variation"]))
            if "mosque_school" in toggles:
                self.chk_mosque_school.setChecked(bool(toggles["mosque_school"]))
            if "road_cross_sections" in toggles:
                self.chk_road_sections.setChecked(bool(toggles["road_cross_sections"]))

            # Restore climate/wind
            climate = preset.get("climate", {})
            if "wind_dir_deg" in climate:
                self.spn_wind_dir.setValue(float(climate["wind_dir_deg"]))
            if "wind_speed_ms" in climate:
                self.spn_wind_speed.setValue(float(climate["wind_speed_ms"]))
            if "weather_path" in climate and climate["weather_path"]:
                self.txt_weather_path.setText(str(climate["weather_path"]))

            # Restore theme
            thm_id = preset.get("theme")
            if thm_id:
                idx = self.cmb_theme.findData(thm_id)
                if idx >= 0:
                    self.cmb_theme.setCurrentIndex(idx)

            # Restore quality preset
            quality_preset = preset.get("quality_preset")
            if quality_preset and hasattr(self, "cmb_quality"):
                idx_q = self.cmb_quality.findData(quality_preset)
                if idx_q >= 0:
                    self.cmb_quality.setCurrentIndex(idx_q)

            # Restore table overrides
            overrides = preset.get("rules_override", {})
            for row in range(self.tbl_rules.rowCount()):
                item_cat = self.tbl_rules.item(row, 0)
                if not item_cat:
                    continue
                cat_key = item_cat.data(USER_ROLE)
                if cat_key in overrides:
                    ov = overrides[cat_key]
                    if "taks" in ov:
                        self.tbl_rules.item(row, 2).setText(f"{float(ov['taks']):.2f}")
                    if "kaks" in ov:
                        self.tbl_rules.item(row, 3).setText(f"{float(ov['kaks']):.2f}")
                    if "floors" in ov:
                        self.tbl_rules.item(row, 4).setText(str(int(ov["floors"])))
                    if "upper_floor_h" in ov:
                        self.tbl_rules.item(row, 5).setText(f"{float(ov['upper_floor_h']):.1f}")

            msg = f"{tr('preset_loaded_success')}\n{path}"
            self.log_message(f"Loaded scenario preset: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), msg)
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"{tr('preset_load_error')}\n{e}")

    def build_and_launch_web_studio(self):
        """Builds 3D scene data and directly opens the interactive Web Studio in browser."""
        self.build_3d_scene()
        if self.scene_data:
            self.open_web_studio()

    def build_3d_scene(self):
        """Executes full 3D procedural synthesis pipeline with microclimate and building extraction."""
        self.status_label.setText(tr("msg_generating"))
        self.progress_bar.setVisible(True)
        self.progress_bar.setValue(5)

        theme_id = self.cmb_theme.currentData() or DEFAULT_THEME_ID

        # Collect checked climate rasters
        climate_rasters = []
        for i in range(self.lst_climate_rasters.count()):
            item = self.lst_climate_rasters.item(i)
            if item.checkState() == CHECKED:
                layer = item.data(USER_ROLE)
                if layer:
                    climate_rasters.append(layer)

        station_name = getattr(self, "selected_station_name", None) or self.txt_weather_path.text().strip()
        has_user_bldg = (self.cmb_bldg_layer.currentData() is not None)
        floor_field_val = self.cmb_bldg_floor_field.currentData() or None
        quality_preset = (self.cmb_quality.currentData() if hasattr(self, "cmb_quality") else "balanced") or "balanced"

        options = {
            "theme": theme_id,
            "quality_preset": quality_preset,
            "enable_paiy_road_cap": self.chk_road_cap.isChecked(),
            "enable_setbacks": self.chk_setbacks.isChecked(),
            "enable_legal_envelope": self.chk_envelopes.isChecked(),
            "enable_skyline_variation": self.chk_skyline.isChecked(),
            "enable_special_archetypes": self.chk_mosque_school.isChecked(),
            "enable_road_cross_sections": self.chk_road_sections.isChecked(),
            "rules_override": self.get_rules_override(),
            "building_layer": self.cmb_bldg_layer.currentData(),
            "floor_field": floor_field_val,
            "has_user_building_layer": has_user_bldg,
            "fetch_osm_buildings": self.chk_fetch_osm.isChecked(),
            "fetch_satellite_roofs": self.chk_fetch_sat.isChecked(),
            "climate_rasters": climate_rasters,
            "weather_path": self.txt_weather_path.text().strip(),
            "station_name": station_name,
            "wind_dir_deg": self.spn_wind_dir.value(),
            "wind_speed_ms": self.spn_wind_speed.value(),
        }

        # Resolve data source
        poly_layer = self.cmb_poly_layer.currentData()
        if poly_layer:
            source = {
                "project": QgsProject.instance(),
                "poly_layer": poly_layer,
                "road_layer": self.cmb_road_layer.currentData(),
                "func_field": self.cmb_func_field.currentData(),
                "dem_layer": self.cmb_dem_raster.currentData(),
                "building_layer": self.cmb_bldg_layer.currentData(),
                "floor_field": floor_field_val,
            }
        elif self.current_gpkg_path and os.path.exists(self.current_gpkg_path):
            source = self.current_gpkg_path
            options["dem_layer"] = self.cmb_dem_raster.currentData()
            options["floor_field"] = floor_field_val
        else:
            QMessageBox.warning(self, tr("title_warning"), tr("msg_select_gpkg_first"))
            self.progress_bar.setVisible(False)
            self.status_label.setText(tr("ready_status"))
            return

        # Show live non-freezing progress dialog
        progress_dlg = PlanoriaProgressDialog(self)
        progress_dlg.show()
        QApplication.processEvents()

        def _progress_cb(pct: int, msg: str = ""):
            self.progress_bar.setValue(pct)
            progress_dlg.update_progress(pct, msg)
            QApplication.processEvents()

        options["progress_callback"] = _progress_cb

        try:
            from .scene_exporter import build_scene_data, LocalStudioServer

            self.scene_data = build_scene_data(source, options)

            # Update Local Web Studio Server
            server = LocalStudioServer.get_server_instance()
            server.start_or_update(self.scene_data)
            self.local_server = server

            # Update Scorecard
            self.update_scorecard_from_scene(self.scene_data)

            self.progress_bar.setValue(100)
            self.log_message(tr("msg_success"))
            log_info("Planoria 3D scene built successfully.")
        except Exception as e:
            self.log_message(tr("msg_error") + f" {e}")
            log_critical(f"Build 3D Scene failed: {e}")
            QMessageBox.critical(self, tr("title_error"), f"{tr('msg_error')}\n{e}")
        finally:
            self.progress_bar.setVisible(False)
            try:
                progress_dlg.close()
            except Exception:
                pass

    def update_scorecard_from_scene(self, scene_data: Dict[str, Any]):
        """Populates KPI scorecard from scene_data kpis/stats."""
        kpis = scene_data.get("kpis") or scene_data.get("stats", {})

        p_cnt = kpis.get("parcel_count", len(scene_data.get("parcels", [])))
        b_cnt = kpis.get("building_count", len(scene_data.get("buildings", [])))
        footprint = kpis.get("total_footprint_m2", kpis.get("built_footprint_m2", 0.0))
        avg_taks = kpis.get("avg_taks", 0.0)
        gfa = kpis.get("total_gfa_m2", 0.0)
        avg_kaks = kpis.get("avg_kaks", 0.0)
        units = kpis.get("est_residential_units", kpis.get("est_housing_units", 0))
        pop = kpis.get("est_population", 0)
        parking = kpis.get("req_parking_stalls", kpis.get("required_parking_spaces", 0))
        green_pc = kpis.get("active_green_m2_per_capita", kpis.get("green_per_capita_m2", 0.0))

        self.kpi_labels["parcels"][1].setText(f"{p_cnt:,}")
        self.kpi_labels["buildings"][1].setText(f"{b_cnt:,}")
        self.kpi_labels["footprint"][1].setText(f"{footprint:,.0f} m²")
        self.kpi_labels["avg_taks"][1].setText(f"{avg_taks:.2f}")
        self.kpi_labels["total_gfa"][1].setText(f"{gfa:,.0f} m²")
        self.kpi_labels["avg_kaks"][1].setText(f"{avg_kaks:.2f}")
        self.kpi_labels["est_units"][1].setText(f"{units:,}")
        self.kpi_labels["est_pop"][1].setText(f"{pop:,}")
        self.kpi_labels["req_parking"][1].setText(f"{parking:,} stalls")
        self.kpi_labels["green_capita"][1].setText(f"{green_pc:.1f} m²/capita")

        # Statutory MPYY Ek-2 Check (10.0 m2/capita target)
        if pop > 0:
            if green_pc >= 10.0:
                self.banner_compliance.setText(f"✓ {tr('kpi_compliant')}")
                self.banner_compliance.setStyleSheet(
                    "background-color: #CCFBF1; color: #0F766E; font-weight: 700; "
                    "padding: 6px; border-radius: 6px; border: 1px solid #99F6E4; margin-top: 4px;"
                )
            else:
                self.banner_compliance.setText(f"⚠ {tr('kpi_deficit')}")
                self.banner_compliance.setStyleSheet(
                    "background-color: #FEF3C7; color: #92400E; font-weight: 700; "
                    "padding: 6px; border-radius: 6px; border: 1px solid #FDE68A; margin-top: 4px;"
                )
        else:
            self.banner_compliance.setText("COMPLIANCE STATUS: Analyzed")
            self.banner_compliance.setStyleSheet(
                "background-color: #F1F5F9; color: #475569; font-weight: 700; "
                "padding: 6px; border-radius: 6px; border: 1px solid #E2E8F0; margin-top: 4px;"
            )

    def recompute_kpis(self):
        """Recomputes feasibility KPIs from current scene data."""
        if not self.scene_data:
            self.build_3d_scene()
            return
        self.update_scorecard_from_scene(self.scene_data)

    def open_web_studio(self):
        """Launches the interactive local WebGL studio in the default browser."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        try:
            from .scene_exporter import LocalStudioServer
            server = LocalStudioServer.get_server_instance()
            server.start_or_update(self.scene_data)
            url = server.get_url()
            webbrowser.open(url)
            self.log_message(f"Web Studio opened at {url}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to start Web Studio:\n{e}")

    def send_results_to_qgis_action(self):
        """Exports 3D synthesized buildings and zoning parcels to EPSG:5253 GeoPackage and loads them into QGIS."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(
            self,
            tr("title_send_to_qgis", "Send Results to QGIS"),
            "planoria_results_5253.gpkg",
            "GeoPackage Files (*.gpkg);;All Files (*.*)",
        )
        if not path:
            return

        try:
            from .qgis_result_exporter import export_results_to_gpkg
            res = export_results_to_gpkg(self.scene_data, path, add_to_project=True)
            b_cnt = res.get("buildings_written", 0)
            p_cnt = res.get("parcels_written", 0)
            msg = tr("msg_qgis_gpkg_success").format(path=path, bldg_cnt=b_cnt, parcel_cnt=p_cnt)
            self.log_message(f"Results loaded into QGIS: {b_cnt} bldgs, {p_cnt} parcels ({os.path.basename(path)})")
            QMessageBox.information(self, tr("title_success"), msg)
        except Exception as e:
            log_critical(f"Failed to export results to QGIS: {e}")
            QMessageBox.critical(self, tr("title_error"), f"Failed to send results to QGIS:\n{e}")

    def export_cityjson_action(self):
        """Exports scene to OGC CityJSON 1.1 standard file in EPSG:5253."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(
            self,
            tr("title_export_cityjson", "Export CityJSON"),
            "planoria_citymodel.city.json",
            "CityJSON Files (*.city.json *.json);;All Files (*.*)",
        )
        if not path:
            return

        try:
            from .mesh_exporter import export_cityjson
            export_cityjson(self.scene_data, path)
            msg = tr("msg_cityjson_success").format(path=path)
            self.log_message(f"Exported CityJSON 1.1: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), msg)
        except Exception as e:
            log_critical(f"Failed to export CityJSON: {e}")
            QMessageBox.critical(self, tr("title_error"), f"Failed to export CityJSON:\n{e}")

    def export_glb_action(self):
        """Exports scene to binary glTF 2.0 (.glb)."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(self, "Export glTF 2.0 Binary", "planoria_model.glb", "glTF Binary (*.glb)")
        if not path:
            return

        try:
            from .mesh_exporter import export_glb
            export_glb(self.scene_data, path)
            self.log_message(f"Exported glTF 2.0: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), f"{tr('msg_export_success')}\n{path}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to export GLB:\n{e}")

    def export_obj_action(self):
        """Exports scene to Wavefront OBJ / MTL."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(self, "Export Wavefront 3D", "planoria_model.obj", "Wavefront OBJ (*.obj)")
        if not path:
            return

        try:
            from .mesh_exporter import export_obj
            export_obj(self.scene_data, path)
            self.log_message(f"Exported OBJ: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), f"{tr('msg_export_success')}\n{path}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to export OBJ:\n{e}")

    def export_csv_action(self):
        """Exports feasibility scorecard to CSV."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(self, "Export Feasibility Report", "feasibility_report.csv", "CSV Files (*.csv)")
        if not path:
            return

        try:
            from .scene_exporter import export_kpi_csv
            export_kpi_csv(self.scene_data, path)
            self.log_message(f"Exported Feasibility CSV: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), f"{tr('msg_export_success')}\n{path}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to export CSV:\n{e}")

    def export_analytics_csv_action(self):
        """Exports research microclimate & morphology analytics to CSV."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(
            self,
            "Export Research Analytics Report",
            "planoria_analytics_report.csv",
            "CSV Files (*.csv)",
        )
        if not path:
            return

        try:
            from .scene_exporter import export_kpi_csv
            export_kpi_csv(self.scene_data, path)
            self.log_message(f"Exported Research Analytics CSV: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), f"{tr('msg_export_success')}\n{path}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to export Analytics CSV:\n{e}")

    def export_html_action(self):
        """Exports standalone portable WebGL HTML file."""
        if not self.scene_data:
            self.build_3d_scene()
            if not self.scene_data:
                return

        path, _ = QFileDialog.getSaveFileName(self, "Export Portable HTML", "planoria_studio.html", "HTML Files (*.html)")
        if not path:
            return

        try:
            from .scene_exporter import export_portable_html
            export_portable_html(self.scene_data, path)
            self.log_message(f"Exported Portable HTML: {os.path.basename(path)}")
            QMessageBox.information(self, tr("title_success"), f"{tr('msg_export_success')}\n{path}")
        except Exception as e:
            QMessageBox.critical(self, tr("title_error"), f"Failed to export Portable HTML:\n{e}")

    def cleanup(self):
        """Cleans up resources and shuts down background local server."""
        try:
            from .scene_exporter import LocalStudioServer
            server = LocalStudioServer.get_server_instance()
            if server:
                server.stop()
        except Exception as e:
            log_warning(f"Error terminating local studio server: {e}")
