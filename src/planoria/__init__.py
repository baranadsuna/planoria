# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban & Microclimate Web Studio for QGIS.
Entry point for QGIS plugin loader.
"""


def classFactory(iface):
    """Factory function called by QGIS to instantiate the plugin.

    :param iface: QGIS Interface instance (QgisInterface).
    """
    from .plugin import PlanoriaPlugin

    return PlanoriaPlugin(iface)
