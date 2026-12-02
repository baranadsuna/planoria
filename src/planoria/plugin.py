# -*- coding: utf-8 -*-
"""
Planoria - QGIS Plugin Lifecycle Controller (v1.2.0).
Clean-room plugin lifecycle management:
- Registers toolbar icon and menu item under Plugins -> Planoria
- Spawns and toggles the Swiss Architectural PlanoriaDockWidget
- Cleans up QGIS UI actions and gracefully terminates background LocalStudioServer on unload
- Enforces EPSG:5253 and full QGIS 3 & QGIS 4 + Qt5 & Qt6 compatibility
"""

import os
from qgis.PyQt.QtCore import Qt
from qgis.PyQt.QtGui import QIcon
from qgis.PyQt.QtWidgets import QAction

from .qt_compat import DOCK_RIGHT, log_info, log_warning
from .dock_widget import PlanoriaDockWidget


class PlanoriaPlugin:
    """Planoria QGIS plugin main controller class."""

    def __init__(self, iface):
        """
        Constructor.
        :param iface: QgisInterface instance (or None in headless testing mode).
        """
        self.iface = iface
        self.plugin_dir = os.path.dirname(__file__)
        self.action = None
        self.menu_name = "&Planoria"
        self.dock_widget = None

    def initGui(self):
        """Initializes plugin GUI actions, menus, and toolbar items."""
        icon_path = os.path.join(self.plugin_dir, "icon.png")
        if not os.path.exists(icon_path):
            icon_path = os.path.join(self.plugin_dir, "icon.svg")

        icon = QIcon(icon_path)
        parent = self.iface.mainWindow() if self.iface else None
        self.action = QAction(icon, "Planoria - 3D Urban Studio", parent)
        self.action.setObjectName("planoria_open_studio_action")
        self.action.setStatusTip("Open Planoria 3D Urban & Microclimate Web Studio (v1.2.0)")
        self.action.triggered.connect(self.run)

        if self.iface:
            self.iface.addToolBarIcon(self.action)
            self.iface.addPluginToMenu(self.menu_name, self.action)

        log_info("Planoria plugin v1.2.0 initialized successfully.")

    def run(self):
        """Opens or toggles visibility of the Planoria Dock Widget."""
        parent = self.iface.mainWindow() if self.iface else None
        if self.dock_widget is None:
            self.dock_widget = PlanoriaDockWidget(self.iface, parent)
            if self.iface:
                self.iface.addDockWidget(DOCK_RIGHT, self.dock_widget)

        self.dock_widget.show()
        self.dock_widget.raise_()

    def unload(self):
        """Tears down plugin actions, menu items, and background servers."""
        if self.dock_widget is not None:
            try:
                self.dock_widget.cleanup()
            except Exception as e:
                log_warning(f"Error during dock widget cleanup: {e}")

            if self.iface:
                try:
                    self.iface.removeDockWidget(self.dock_widget)
                except Exception:
                    pass
            self.dock_widget = None

        if self.iface and self.action:
            self.iface.removePluginMenu(self.menu_name, self.action)
            self.iface.removeToolBarIcon(self.action)
            self.action = None

        log_info("Planoria plugin unloaded cleanly.")
