# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban Planning & Zoning Engine
Module: standalone_launcher.py

Standalone Command-Line Interface (CLI) and desktop launcher for Planoria.
Parses statutory master plans from GeoPackage files, computes 3D massing,
MPYY Ek-2 / Modelur feasibility KPIs, and urban microclimate analytics, then serves
the interactive 60+ FPS Web Studio via an ephemeral HTTP daemon on 127.0.0.1.

Enables Planoria execution outside the QGIS GUI for batch headless pipeline
processing, Docker workflows, and standalone desktop app packaging.
"""

import os
import sys
import time
import signal
import logging
import argparse
import webbrowser
from typing import Optional

# Setup standalone logging
logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [%(levelname)s] [Planoria] %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("Planoria.Standalone")


def run_standalone(
    gpkg_path: str,
    theme_id: str = "swiss_architectural",
    port: int = 8088,
    open_browser: bool = True,
    export_html: Optional[str] = None,
    export_glb: Optional[str] = None,
    export_csv: Optional[str] = None,
    weather_path: Optional[str] = None,
    wind_dir: Optional[float] = None,
    wind_speed: Optional[float] = None,
) -> int:
    """
    Load a statutory master plan GeoPackage, build complete 3D scene data,
    optionally export artifacts (HTML/GLB/CSV), and serve the live Web Studio.
    """
    # Ensure planoria package is discoverable
    pkg_root = os.path.dirname(os.path.abspath(__file__))
    src_root = os.path.dirname(pkg_root)
    if src_root not in sys.path:
        sys.path.insert(0, src_root)

    from planoria.nip_reader import read_plan_from_gpkg
    from planoria.scene_exporter import build_scene_data, LocalStudioServer, export_portable_html, export_kpi_csv
    from planoria.mesh_exporter import export_glb, export_obj

    if not os.path.exists(gpkg_path):
        logger.error("Specified GeoPackage file does not exist: %s", gpkg_path)
        return 1

    logger.info("Ingesting statutory plan GeoPackage (EPSG:5253): %s", gpkg_path)
    start_t = time.time()

    try:
        dataset = read_plan_from_gpkg(gpkg_path)
    except Exception as exc:
        logger.error("Failed to read GeoPackage: %s", exc)
        return 1

    read_elapsed = time.time() - start_t
    logger.info(
        "Plan ingested successfully in %.2fs: %d parcels, %d road platforms, %d centerlines.",
        read_elapsed,
        len(dataset.parcels),
        len(dataset.road_platforms),
        len(dataset.road_centerlines),
    )

    options = {
        "theme": theme_id,
        "enforce_paiy_art9_road_cap": True,
        "enforce_paiy_art23_setbacks": True,
        "enable_road_cross_sections": True,
        "weather_path": weather_path,
    }
    if wind_dir is not None:
        options["wind_dir_deg"] = wind_dir
    if wind_speed is not None:
        options["wind_speed_ms"] = wind_speed

    logger.info("Synthesizing 3D masses, statutory envelopes, and microclimate analytics...")
    gen_t = time.time()
    try:
        scene_data = build_scene_data(dataset, options)
    except Exception as exc:
        logger.error("Failed to build 3D scene data: %s", exc)
        return 1

    gen_elapsed = time.time() - gen_t
    bldgs_cnt = len(scene_data.get("buildings", []))
    analytics = scene_data.get("analytics", {})
    kpis = scene_data.get("kpis", {})

    logger.info(
        "Scene generation complete in %.2fs: %d buildings generated.",
        gen_elapsed,
        bldgs_cnt,
    )
    logger.info(
        "Feasibility summary: TAKS=%.3f, KAKS=%.2f, Population=%s, Green/Capita=%.1f m².",
        kpis.get("avg_taks", 0.0),
        kpis.get("avg_kaks", 0.0),
        f"{kpis.get('est_population', 0):,}",
        kpis.get("green_per_capita_m2", 0.0),
    )
    if analytics:
        logger.info(
            "Microclimate analytics: Mean UHI=%.1f, Mean SVF=%.3f, Prevailing Wind=%s° @ %s m/s.",
            analytics.get("mean_uhi", 0.0),
            analytics.get("mean_svf", 0.0),
            analytics.get("wind_dir_deg", 45.0),
            analytics.get("wind_speed_ms", 4.2),
        )

    # Optional offline file exports
    if export_csv:
        logger.info("Exporting Feasibility & Microclimate CSV -> %s", export_csv)
        export_kpi_csv(scene_data, export_csv)

    if export_glb:
        logger.info("Exporting binary glTF 2.0 (GLB) mesh -> %s", export_glb)
        export_glb(scene_data, export_glb)

    if export_html:
        logger.info("Exporting portable self-contained HTML bundle -> %s", export_html)
        export_portable_html(scene_data, export_html)

    # Serve interactive Web Studio
    web_dir = os.path.join(pkg_root, "web_viewer")
    server = LocalStudioServer.get_server_instance(web_dir)
    server.set_scene_data(scene_data)

    url = server.start(port=port)
    logger.info("Planoria Web Studio daemon active at: %s", url)
    logger.info("Press Ctrl+C to terminate the local server.")

    if open_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass

    # Keep alive until interrupt
    try:
        while True:
            time.sleep(1.0)
    except KeyboardInterrupt:
        logger.info("Keyboard interrupt received. Shutting down Planoria Web Studio...")
    finally:
        server.stop()
        logger.info("Server stopped cleanly. Goodbye!")

    return 0


def main():
    """Command-line interface entry point."""
    parser = argparse.ArgumentParser(
        prog="planoria-standalone",
        description="Planoria - Standalone 3D Statutory Master Plan & Feasibility Studio",
    )
    parser.add_argument(
        "--gpkg",
        "-g",
        required=True,
        help="Path to the statutory plan GeoPackage (.gpkg) file in EPSG:5253.",
    )
    parser.add_argument(
        "--theme",
        "-t",
        default="swiss_architectural",
        choices=[
            "swiss_architectural",
            "obsidian_studio",
            "nordic_blueprint",
            "editorial_paper",
            "mediterranean_sun",
            "monochrome_maquette",
        ],
        help="Visual theme profile for the 3D Web Studio (default: swiss_architectural).",
    )
    parser.add_argument(
        "--port",
        "-p",
        type=int,
        default=8088,
        help="Local HTTP port to bind the Web Studio daemon (default: 8088).",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically launch the system default web browser.",
    )
    parser.add_argument(
        "--export-html",
        help="Optional path to output a self-contained portable offline HTML bundle.",
    )
    parser.add_argument(
        "--export-glb",
        help="Optional path to output a binary glTF 2.0 (.glb) 3D mesh.",
    )
    parser.add_argument(
        "--export-csv",
        help="Optional path to output a detailed Feasibility & Microclimate Analytics CSV.",
    )
    parser.add_argument(
        "--weather",
        help="Optional path to local EnergyPlus Weather (.epw) or weather time-series (.csv) file.",
    )
    parser.add_argument(
        "--wind-dir",
        type=float,
        help="Override meteorological prevailing wind direction in degrees (0..360).",
    )
    parser.add_argument(
        "--wind-speed",
        type=float,
        help="Override mean near-surface wind speed in m/s.",
    )

    args = parser.parse_args()

    exit_code = run_standalone(
        gpkg_path=args.gpkg,
        theme_id=args.theme,
        port=args.port,
        open_browser=not args.no_browser,
        export_html=args.export_html,
        export_glb=args.export_glb,
        export_csv=args.export_csv,
        weather_path=args.weather,
        wind_dir=args.wind_dir,
        wind_speed=args.wind_speed,
    )
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
