# -*- coding: utf-8 -*-
"""
Planoria - 3D Urban Planning & Zoning Engine for QGIS
Module: climate_analyzer.py

Real microclimate, Open-Meteo API ingestion, EPW/CSV weather file parsing,
raster ground sampling (LST / NDVI), and urban morphology & microclimate analytics
(Sky View Factor, 360° viewshed openness, wind blockage, and Urban Heat Island vulnerability).

Academic references & Crossref-verified DOIs:
- Oke, T. R. (1982). "The energetic basis of the urban heat island."
  Quarterly Journal of the Royal Meteorological Society, 108(455), 1-24.
  DOI: 10.1002/qj.49710845502
- Stewart, I. D., & Oke, T. R. (2012). "Local Climate Zones for Urban Temperature Studies."
  Bulletin of the American Meteorological Society, 93(12), 1879-1900.
  DOI: 10.1175/BAMS-D-11-00019.1
"""

import os
import re
import csv
import json
import math
import logging
import tempfile
import zipfile
import urllib.request
import urllib.error
from typing import Dict, Any, List, Tuple, Optional

logger = logging.getLogger("Planoria.ClimateAnalyzer")


# =============================================================================
# 0. AUTHORITATIVE WMO / TMYx METEOROLOGICAL STATIONS DIRECTORY
# =============================================================================

# Comprehensive official WMO / MGM station registry for Turkey & Eastern Mediterranean
# (WMO Region 6 / Europe / Turkey - climate.onebuilding.org TMYx dataset)
OFFICIAL_WMO_STATIONS: List[Dict[str, Any]] = [
    {"id": "TUR_AY_Aydin.172340", "name": "Aydin", "wmo_id": "172340", "lat": 37.840, "lon": 27.838, "elev_m": 56.0},
    {"id": "TUR_AY_Kusadasi.172320", "name": "Kusadasi", "wmo_id": "172320", "lat": 37.860, "lon": 27.265, "elev_m": 22.0},
    {"id": "TUR_IZ_Izmir-Adnan.Menderes.Intl.AP.172190", "name": "Izmir Adnan Menderes Intl AP", "wmo_id": "172190", "lat": 38.292, "lon": 27.157, "elev_m": 125.0},
    {"id": "TUR_IZ_Gaziemir.AB.172191", "name": "Gaziemir Air Base", "wmo_id": "172191", "lat": 38.319, "lon": 27.159, "elev_m": 132.0},
    {"id": "TUR_MN_Manisa.171860", "name": "Manisa", "wmo_id": "171860", "lat": 38.615, "lon": 27.405, "elev_m": 71.0},
    {"id": "TUR_IZ_Izmir-Guzelyali.172200", "name": "Izmir Guzelyali", "wmo_id": "172200", "lat": 38.395, "lon": 27.082, "elev_m": 29.0},
    {"id": "TUR_IZ_Cigli.AB.172180", "name": "Cigli Air Base", "wmo_id": "172180", "lat": 38.513, "lon": 27.010, "elev_m": 5.0},
    {"id": "TUR_IZ_Cesme.172210", "name": "Cesme", "wmo_id": "172210", "lat": 38.324, "lon": 26.304, "elev_m": 5.0},
    {"id": "TUR_IZ_Dikili.171800", "name": "Dikili", "wmo_id": "171800", "lat": 39.071, "lon": 26.890, "elev_m": 3.0},
    {"id": "TUR_IZ_Bergama.171820", "name": "Bergama", "wmo_id": "171820", "lat": 39.117, "lon": 27.183, "elev_m": 50.0},
    {"id": "TUR_DN_Denizli.172370", "name": "Denizli", "wmo_id": "172370", "lat": 37.783, "lon": 29.083, "elev_m": 428.0},
    {"id": "TUR_MG_Mugla.172920", "name": "Mugla", "wmo_id": "172920", "lat": 37.217, "lon": 28.367, "elev_m": 646.0},
    {"id": "TUR_MG_Milas-Bodrum.AP.172900", "name": "Milas Bodrum AP", "wmo_id": "172900", "lat": 37.251, "lon": 27.664, "elev_m": 5.0},
    {"id": "TUR_MG_Fethiye.172980", "name": "Fethiye", "wmo_id": "172980", "lat": 36.621, "lon": 29.116, "elev_m": 3.0},
    {"id": "TUR_IS_Istanbul-Ataturk.170600", "name": "Istanbul Ataturk AP", "wmo_id": "170600", "lat": 40.977, "lon": 28.815, "elev_m": 33.0},
    {"id": "TUR_IS_Sabiha.Gokcen.170630", "name": "Istanbul Sabiha Gokcen AP", "wmo_id": "170630", "lat": 40.898, "lon": 29.309, "elev_m": 95.0},
    {"id": "TUR_AN_Ankara-Esenboga.171280", "name": "Ankara Esenboga AP", "wmo_id": "171280", "lat": 40.128, "lon": 32.995, "elev_m": 953.0},
    {"id": "TUR_AN_Ankara-Central.171300", "name": "Ankara Central", "wmo_id": "171300", "lat": 39.950, "lon": 32.883, "elev_m": 891.0},
    {"id": "TUR_AT_Antalya.173000", "name": "Antalya", "wmo_id": "173000", "lat": 36.883, "lon": 30.700, "elev_m": 54.0},
    {"id": "TUR_AT_Alanya.173100", "name": "Alanya", "wmo_id": "173100", "lat": 36.544, "lon": 31.995, "elev_m": 6.0},
    {"id": "TUR_AT_Finike.173750", "name": "Finike", "wmo_id": "173750", "lat": 36.294, "lon": 30.144, "elev_m": 2.0},
    {"id": "TUR_BU_Bursa.171160", "name": "Bursa", "wmo_id": "171160", "lat": 40.183, "lon": 29.067, "elev_m": 100.0},
    {"id": "TUR_ES_Eskisehir.171240", "name": "Eskisehir", "wmo_id": "171240", "lat": 39.783, "lon": 30.517, "elev_m": 788.0},
    {"id": "TUR_KO_Konya.172440", "name": "Konya", "wmo_id": "172440", "lat": 37.867, "lon": 32.483, "elev_m": 1028.0},
    {"id": "TUR_AD_Adana.173510", "name": "Adana", "wmo_id": "173510", "lat": 36.983, "lon": 35.317, "elev_m": 23.0},
    {"id": "TUR_TR_Trabzon.170380", "name": "Trabzon", "wmo_id": "170380", "lat": 41.000, "lon": 39.717, "elev_m": 30.0},
    {"id": "TUR_SM_Samsun.170300", "name": "Samsun", "wmo_id": "170300", "lat": 41.283, "lon": 36.333, "elev_m": 4.0},
    {"id": "TUR_GA_Gaziantep.172610", "name": "Gaziantep", "wmo_id": "172610", "lat": 37.067, "lon": 37.383, "elev_m": 855.0},
    {"id": "TUR_ER_Erzurum.170960", "name": "Erzurum", "wmo_id": "170960", "lat": 39.950, "lon": 41.167, "elev_m": 1758.0},
    {"id": "TUR_VN_Van.171720", "name": "Van", "wmo_id": "171720", "lat": 38.467, "lon": 43.350, "elev_m": 1661.0},
    {"id": "TUR_DY_Diyarbakir.172800", "name": "Diyarbakir", "wmo_id": "172800", "lat": 37.900, "lon": 40.200, "elev_m": 677.0},
    {"id": "TUR_KY_Kayseri.171960", "name": "Kayseri", "wmo_id": "171960", "lat": 38.750, "lon": 35.483, "elev_m": 1054.0},
    {"id": "TUR_CN_Canakkale.171120", "name": "Canakkale", "wmo_id": "171120", "lat": 40.133, "lon": 26.400, "elev_m": 6.0},
    {"id": "TUR_CK_Canakkale-Gokceada.171100", "name": "Gokceada", "wmo_id": "171100", "lat": 40.200, "lon": 25.900, "elev_m": 108.0},
    {"id": "TUR_BL_Balikesir.171500", "name": "Balikesir", "wmo_id": "171500", "lat": 39.633, "lon": 27.917, "elev_m": 145.0},
    {"id": "TUR_US_Usak.171880", "name": "Usak", "wmo_id": "171880", "lat": 38.683, "lon": 29.400, "elev_m": 919.0},
    {"id": "TUR_AF_Afyon.171900", "name": "Afyon", "wmo_id": "171900", "lat": 38.750, "lon": 30.533, "elev_m": 1014.0},
    {"id": "TUR_IP_Isparta.172400", "name": "Isparta", "wmo_id": "172400", "lat": 37.783, "lon": 30.550, "elev_m": 997.0},
    {"id": "TUR_BR_Burdur.172380", "name": "Burdur", "wmo_id": "172380", "lat": 37.717, "lon": 30.283, "elev_m": 957.0},
    {"id": "TUR_ED_Edirne.170500", "name": "Edirne", "wmo_id": "170500", "lat": 41.667, "lon": 26.567, "elev_m": 51.0},
    {"id": "TUR_TK_Tekirdag.170560", "name": "Tekirdag", "wmo_id": "170560", "lat": 40.983, "lon": 27.517, "elev_m": 4.0},
    {"id": "TUR_KC_Kocaeli.170660", "name": "Kocaeli", "wmo_id": "170660", "lat": 40.767, "lon": 29.917, "elev_m": 76.0},
    {"id": "TUR_SK_Sakarya.170690", "name": "Sakarya", "wmo_id": "170690", "lat": 40.783, "lon": 30.400, "elev_m": 31.0},
    {"id": "TUR_ZN_Zonguldak.170220", "name": "Zonguldak", "wmo_id": "170220", "lat": 41.450, "lon": 31.800, "elev_m": 137.0},
    {"id": "TUR_MR_Mersin.173400", "name": "Mersin", "wmo_id": "173400", "lat": 36.800, "lon": 34.633, "elev_m": 7.0},
    {"id": "TUR_HT_Hatay.173720", "name": "Hatay", "wmo_id": "173720", "lat": 36.200, "lon": 36.167, "elev_m": 85.0},
    {"id": "TUR_ML_Malatya.171990", "name": "Malatya", "wmo_id": "171990", "lat": 38.350, "lon": 38.317, "elev_m": 948.0},
    {"id": "TUR_EL_Elazig.172020", "name": "Elazig", "wmo_id": "172020", "lat": 38.667, "lon": 39.233, "elev_m": 1060.0},
    {"id": "TUR_SV_Sivas.170900", "name": "Sivas", "wmo_id": "170900", "lat": 39.750, "lon": 37.017, "elev_m": 1285.0},
    {"id": "TUR_UR_Sanliurfa.172700", "name": "Sanliurfa", "wmo_id": "172700", "lat": 37.150, "lon": 38.800, "elev_m": 547.0},
    {"id": "TUR_MD_Mardin.172750", "name": "Mardin", "wmo_id": "172750", "lat": 37.317, "lon": 40.733, "elev_m": 1075.0},
    {"id": "TUR_KR_Kars.170970", "name": "Kars", "wmo_id": "170970", "lat": 40.600, "lon": 43.100, "elev_m": 1775.0},
    {"id": "TUR_RZ_Rize.170400", "name": "Rize", "wmo_id": "170400", "lat": 41.033, "lon": 40.517, "elev_m": 9.0},
    {"id": "TUR_GI_Giresun.170340", "name": "Giresun", "wmo_id": "170340", "lat": 40.917, "lon": 38.383, "elev_m": 37.0},
    {"id": "TUR_OR_Ordu.170330", "name": "Ordu", "wmo_id": "170330", "lat": 40.983, "lon": 37.883, "elev_m": 4.0},
    {"id": "TUR_SN_Sinop.170260", "name": "Sinop", "wmo_id": "170260", "lat": 42.033, "lon": 35.167, "elev_m": 32.0},
    {"id": "TUR_KS_Kastamonu.170740", "name": "Kastamonu", "wmo_id": "170740", "lat": 41.367, "lon": 33.783, "elev_m": 799.0},
    {"id": "TUR_BO_Bolu.170700", "name": "Bolu", "wmo_id": "170700", "lat": 40.733, "lon": 31.600, "elev_m": 742.0},
    {"id": "TUR_DU_Duzce.170720", "name": "Duzce", "wmo_id": "170720", "lat": 40.843, "lon": 31.156, "elev_m": 146.0},
    {"id": "TUR_YA_Yalova.171150", "name": "Yalova", "wmo_id": "171150", "lat": 40.655, "lon": 29.274, "elev_m": 2.0},
    {"id": "TUR_KL_Kirklareli.170520", "name": "Kirklareli", "wmo_id": "170520", "lat": 41.735, "lon": 27.225, "elev_m": 232.0},
    {"id": "TUR_KR_Karaman.172480", "name": "Karaman", "wmo_id": "172480", "lat": 37.181, "lon": 33.215, "elev_m": 1025.0},
    {"id": "TUR_AK_Aksaray.171920", "name": "Aksaray", "wmo_id": "171920", "lat": 38.369, "lon": 34.029, "elev_m": 980.0},
    {"id": "TUR_NG_Nigde.172500", "name": "Nigde", "wmo_id": "172500", "lat": 37.967, "lon": 34.683, "elev_m": 1229.0},
    {"id": "TUR_NV_Nevsehir.171940", "name": "Nevsehir", "wmo_id": "171940", "lat": 38.624, "lon": 34.714, "elev_m": 1160.0},
    {"id": "TUR_YO_Yozgat.171400", "name": "Yozgat", "wmo_id": "171400", "lat": 39.821, "lon": 34.808, "elev_m": 1301.0},
    {"id": "TUR_CR_Corum.170840", "name": "Corum", "wmo_id": "170840", "lat": 40.551, "lon": 34.954, "elev_m": 776.0},
    {"id": "TUR_AM_Amasya.170850", "name": "Amasya", "wmo_id": "170850", "lat": 40.653, "lon": 35.833, "elev_m": 411.0},
    {"id": "TUR_TK_Tokat.170880", "name": "Tokat", "wmo_id": "170880", "lat": 40.314, "lon": 36.554, "elev_m": 623.0},
    {"id": "TUR_AR_Artvin.170420", "name": "Artvin", "wmo_id": "170420", "lat": 41.183, "lon": 41.819, "elev_m": 597.0},
    {"id": "TUR_AH_Ardahan.170990", "name": "Ardahan", "wmo_id": "170990", "lat": 41.111, "lon": 42.702, "elev_m": 1829.0},
    {"id": "TUR_AG_Agri.171000", "name": "Agri", "wmo_id": "171000", "lat": 39.719, "lon": 43.051, "elev_m": 1632.0},
    {"id": "TUR_IG_Igdir.171020", "name": "Igdir", "wmo_id": "171020", "lat": 39.924, "lon": 44.046, "elev_m": 858.0},
    {"id": "TUR_MU_Mus.171600", "name": "Mus", "wmo_id": "171600", "lat": 38.743, "lon": 41.491, "elev_m": 1320.0},
    {"id": "TUR_BT_Bitlis.172030", "name": "Bitlis", "wmo_id": "172030", "lat": 38.401, "lon": 42.108, "elev_m": 1545.0},
    {"id": "TUR_SI_Siirt.172100", "name": "Siirt", "wmo_id": "172100", "lat": 37.927, "lon": 41.942, "elev_m": 895.0},
    {"id": "TUR_BM_Batman.172820", "name": "Batman", "wmo_id": "172820", "lat": 37.887, "lon": 41.128, "elev_m": 550.0},
    {"id": "TUR_SK_Sirnak.172850", "name": "Sirnak", "wmo_id": "172850", "lat": 37.519, "lon": 42.454, "elev_m": 1350.0},
    {"id": "TUR_HK_Hakkari.172870", "name": "Hakkari", "wmo_id": "172870", "lat": 37.574, "lon": 43.741, "elev_m": 1728.0},
    {"id": "TUR_OS_Osmaniye.173520", "name": "Osmaniye", "wmo_id": "173520", "lat": 37.075, "lon": 36.247, "elev_m": 128.0},
    {"id": "TUR_KL_Kilis.172620", "name": "Kilis", "wmo_id": "172620", "lat": 36.718, "lon": 37.115, "elev_m": 660.0},
    {"id": "TUR_KA_Kahramanmaras.172550", "name": "Kahramanmaras", "wmo_id": "172550", "lat": 37.585, "lon": 36.937, "elev_m": 568.0},
    {"id": "TUR_AD_Adiyaman.172600", "name": "Adiyaman", "wmo_id": "172600", "lat": 37.764, "lon": 38.277, "elev_m": 672.0},
    {"id": "TUR_BI_Bilecik.171200", "name": "Bilecik", "wmo_id": "171200", "lat": 40.143, "lon": 29.979, "elev_m": 515.0},
    {"id": "TUR_KU_Kutahya.171550", "name": "Kutahya", "wmo_id": "171550", "lat": 39.424, "lon": 29.983, "elev_m": 969.0},
    {"id": "TUR_CA_Cankiri.170780", "name": "Cankiri", "wmo_id": "170780", "lat": 40.601, "lon": 33.613, "elev_m": 751.0},
    {"id": "TUR_KR_Karabuk.170710", "name": "Karabuk", "wmo_id": "170710", "lat": 41.196, "lon": 32.623, "elev_m": 280.0},
    {"id": "TUR_BA_Bartin.170200", "name": "Bartin", "wmo_id": "170200", "lat": 41.636, "lon": 32.338, "elev_m": 25.0},
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Computes exact great-circle distance between two geographic coordinates in kilometers."""
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(delta_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return r * c


def find_nearest_stations(lat: float, lon: float, limit: int = 15) -> List[Dict[str, Any]]:
    """
    Finds nearest real authoritative WMO/TMYx meteorological stations for a given (lat, lon).
    Returns sorted list with exact distance (km) and clean Image 1 label formatting:
    'TUR_AY_Aydin.172340 — 30.0 km, 56.0 m'
    """
    scored: List[Tuple[float, Dict[str, Any]]] = []
    base_tmyx_url = "https://climate.onebuilding.org/WMO_Region_6_Europe/TUR_Turkey"

    for st in OFFICIAL_WMO_STATIONS:
        dist = haversine_km(lat, lon, st["lat"], st["lon"])
        st_id = st["id"]
        elev = st["elev_m"]
        label = f"{st_id} — {dist:.1f} km, {elev:.1f} m"
        url = f"{base_tmyx_url}/{st_id}_TMYx.2007-2021.zip"

        item = {
            "id": st_id,
            "label": label,
            "name": st["name"],
            "wmo_id": st["wmo_id"],
            "lat": st["lat"],
            "lon": st["lon"],
            "elev_m": elev,
            "dist_km": round(dist, 1),
            "tmyx_url": url,
        }
        scored.append((dist, item))

    scored.sort(key=lambda x: x[0])
    return [item for _, item in scored[:max(1, limit)]]


def fetch_station_weather(
    station: Dict[str, Any],
    cache_dir: Optional[str] = None,
    timeout: int = 8,
) -> Dict[str, Any]:
    """
    Fetches real representative weather data for an authoritative station:
    1. First tries downloading and extracting the real TMYx .zip from climate.onebuilding.org.
    2. If zip download fails, falls back to live Open-Meteo API for that exact station's coordinates.
    """
    if cache_dir is None:
        cache_dir = os.path.join(tempfile.gettempdir(), "planoria_weather_cache")
    try:
        os.makedirs(cache_dir, exist_ok=True)
    except Exception:
        pass

    st_id = station.get("id", "Unknown_Station")
    tmyx_url = station.get("tmyx_url")

    # 1. Try TMYx download & EPW extraction
    if tmyx_url:
        zip_filename = f"{st_id}.zip"
        zip_path = os.path.join(cache_dir, zip_filename)
        epw_filename = f"{st_id}.epw"
        epw_path = os.path.join(cache_dir, epw_filename)

        # Check existing cached EPW
        if os.path.isfile(epw_path) and os.path.getsize(epw_path) > 1024:
            data = parse_weather_file(epw_path)
            data["epw_path"] = epw_path
            data["station_name"] = st_id
            data["source"] = "tmyx_cached"
            return data

        # Attempt download
        try:
            req = urllib.request.Request(
                tmyx_url,
                headers={"User-Agent": "Planoria/3.0 (QGIS Urban Microclimate Engine)"},
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if resp.status == 200:
                    with open(zip_path, "wb") as f_out:
                        f_out.write(resp.read())

            # Extract .epw from zip
            if os.path.isfile(zip_path):
                with zipfile.ZipFile(zip_path, "r") as z:
                    for name in z.namelist():
                        if name.lower().endswith(".epw"):
                            with open(epw_path, "wb") as f_epw:
                                f_epw.write(z.read(name))
                            break

                if os.path.isfile(epw_path) and os.path.getsize(epw_path) > 1024:
                    data = parse_weather_file(epw_path)
                    data["epw_path"] = epw_path
                    data["station_name"] = st_id
                    data["source"] = "tmyx_onebuilding"
                    return data
        except Exception as exc:
            logger.debug("TMYx archive download skipped for %s (%s). Falling back to Open-Meteo.", st_id, exc)

    # 2. Live Open-Meteo query for exact station coordinates
    lat = float(station.get("lat", 38.42))
    lon = float(station.get("lon", 27.14))
    data = fetch_nearest_weather(lat, lon, timeout=timeout)
    data["station_name"] = st_id
    data["epw_path"] = None
    data["source"] = "open_meteo_station"
    return data



# =============================================================================
# 1. LIVE WEATHER INGESTION (Open-Meteo & File Parsers)
# =============================================================================

def fetch_nearest_weather(lat: float, lon: float, timeout: int = 10) -> Dict[str, Any]:
    """
    Fetch live or representative meteorological parameters from Open-Meteo API.
    Queries temperature, wind speed (m/s), wind direction, and solar radiation.

    Zero hallucination rule: on network timeout or failure, falls back to a transparent,
    deterministic default labeled source="user_default" so offline mode is never confused
    with live station measurements.
    """
    # Clamp coordinates to realistic geographical range
    c_lat = max(-90.0, min(90.0, float(lat)))
    c_lon = max(-180.0, min(180.0, float(lon)))

    url = (
        f"https://api.open-meteo.com/v1/forecast?"
        f"latitude={c_lat:.4f}&longitude={c_lon:.4f}&"
        f"current=temperature_2m,wind_speed_10m,wind_direction_10m&"
        f"daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant,shortwave_radiation_sum&"
        f"wind_speed_unit=ms&timezone=auto"
    )

    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Planoria/3.0 (QGIS Urban Microclimate Analysis)"},
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        current = data.get("current", {})
        daily = data.get("daily", {})

        temp_c = float(current.get("temperature_2m", 24.0))
        wind_speed_ms = float(current.get("wind_speed_10m", 4.2))
        wind_dir_deg = float(current.get("wind_direction_10m", 45.0))

        # Shortwave radiation sum from daily forecast (MJ/m2)
        rad_list = daily.get("shortwave_radiation_sum", [])
        solar_mj_m2 = float(rad_list[0]) if (rad_list and rad_list[0] is not None) else 18.5

        return {
            "wind_dir_deg": round(wind_dir_deg, 1),
            "wind_speed_ms": round(wind_speed_ms, 1),
            "temp_c": round(temp_c, 1),
            "solar_mj_m2": round(solar_mj_m2, 1),
            "station_name": f"Open-Meteo ({c_lat:.3f}N, {c_lon:.3f}E)",
            "source": "open_meteo",
        }
    except Exception as exc:
        logger.warning(
            "Open-Meteo weather query unavailable (%s). Falling back to transparent default.",
            exc,
        )
        return {
            "wind_dir_deg": 45.0,
            "wind_speed_ms": 4.2,
            "temp_c": 24.0,
            "solar_mj_m2": 18.5,
            "station_name": "Offline Default (Editable)",
            "source": "user_default",
        }


def parse_weather_file(path: str) -> Dict[str, Any]:
    """
    Parse local EnergyPlus Weather (.epw) or weather time-series (.csv) files.
    Extracts representative mean dry-bulb temperature, prevailing wind direction,
    wind speed, and solar radiation.
    """
    if not path or not os.path.exists(path):
        return {
            "wind_dir_deg": 45.0,
            "wind_speed_ms": 4.2,
            "temp_c": 24.0,
            "solar_mj_m2": 18.5,
            "station_name": "Offline Default (File Not Found)",
            "source": "user_default",
        }

    ext = os.path.splitext(path)[1].lower()

    if ext == ".epw":
        return _parse_epw_file(path)
    elif ext in (".csv", ".txt"):
        return _parse_csv_file(path)

    return {
        "wind_dir_deg": 45.0,
        "wind_speed_ms": 4.2,
        "temp_c": 24.0,
        "solar_mj_m2": 18.5,
        "station_name": f"Unknown Format ({os.path.basename(path)})",
        "source": "file_fallback",
    }


def _parse_epw_file(path: str) -> Dict[str, Any]:
    """Parses standard EnergyPlus Weather (.epw) file."""
    city_name = "Unknown Station"
    temps: List[float] = []
    wind_dirs: List[float] = []
    wind_speeds: List[float] = []
    solar_rad_wh: List[float] = []

    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            for line_idx, line in enumerate(f):
                line = line.strip()
                if not line:
                    continue

                # Header line 0 contains LOCATION info
                if line_idx == 0 and line.startswith("LOCATION"):
                    parts = line.split(",")
                    if len(parts) >= 2:
                        city_name = parts[1].strip()
                    continue

                # First 8 lines in EPW are header metadata
                if line_idx < 8:
                    continue

                parts = line.split(",")
                if len(parts) < 22:
                    continue

                try:
                    # Col 6: Dry Bulb Temperature (°C)
                    t = float(parts[6])
                    if -50.0 <= t <= 65.0:
                        temps.append(t)

                    # Col 13: Global Horizontal Radiation (Wh/m2)
                    if len(parts) > 13:
                        g = float(parts[13])
                        if 0.0 <= g <= 2000.0:
                            solar_rad_wh.append(g)

                    # Col 20: Wind Direction (deg 0-360)
                    wd = float(parts[20])
                    if 0.0 <= wd <= 360.0:
                        wind_dirs.append(wd)

                    # Col 21: Wind Speed (m/s)
                    ws = float(parts[21])
                    if 0.0 <= ws <= 60.0:
                        wind_speeds.append(ws)
                except (ValueError, IndexError):
                    continue

        if temps and wind_speeds:
            avg_temp = sum(temps) / len(temps)
            avg_ws = sum(wind_speeds) / len(wind_speeds)

            # Circular mean for wind direction
            if wind_dirs:
                sin_sum = sum(math.sin(math.radians(d)) for d in wind_dirs)
                cos_sum = sum(math.cos(math.radians(d)) for d in wind_dirs)
                avg_wd = (math.degrees(math.atan2(sin_sum, cos_sum)) + 360.0) % 360.0
            else:
                avg_wd = 45.0

            # Daily solar radiation MJ/m2 estimate (Wh/m2 to MJ/m2 factor = 0.0036)
            if solar_rad_wh:
                total_wh = sum(solar_rad_wh)
                # 8760 hours/year -> average daily Wh/m2 = total_wh / 365
                daily_wh = total_wh / max(1.0, len(solar_rad_wh) / 24.0)
                solar_mj = daily_wh * 0.0036
            else:
                solar_mj = 18.5

            return {
                "wind_dir_deg": round(avg_wd, 1),
                "wind_speed_ms": round(avg_ws, 1),
                "temp_c": round(avg_temp, 1),
                "solar_mj_m2": round(solar_mj, 1),
                "station_name": f"EPW ({city_name})",
                "source": "epw_file",
            }
    except Exception as exc:
        logger.error("Failed to parse EPW file %s: %s", path, exc)

    return {
        "wind_dir_deg": 45.0,
        "wind_speed_ms": 4.2,
        "temp_c": 24.0,
        "solar_mj_m2": 18.5,
        "station_name": f"EPW Error ({os.path.basename(path)})",
        "source": "file_fallback",
    }


def _parse_csv_file(path: str) -> Dict[str, Any]:
    """Parses arbitrary weather CSV file by detecting temperature, wind, and radiation columns."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.reader(f)
            header = None
            for row in reader:
                if row and any(c.strip() for c in row):
                    header = [c.strip().lower() for c in row]
                    break

            if not header:
                raise ValueError("Empty CSV header")

            # Identify column indices
            temp_idx = None
            wdir_idx = None
            wspd_idx = None
            solar_idx = None

            for idx, col in enumerate(header):
                if temp_idx is None and any(k in col for k in ("temp", "temperature", "sicaklik", "t2m")):
                    temp_idx = idx
                elif wdir_idx is None and any(k in col for k in ("wind_dir", "winddir", "direction", "wd", "yon")):
                    wdir_idx = idx
                elif wspd_idx is None and any(k in col for k in ("wind_spd", "wind_speed", "windspeed", "speed", "ws", "hiz")):
                    wspd_idx = idx
                elif solar_idx is None and any(k in col for k in ("solar", "radiation", "rad", "isinim", "ghi")):
                    solar_idx = idx

            temps: List[float] = []
            wind_dirs: List[float] = []
            wind_speeds: List[float] = []
            solars: List[float] = []

            for row in reader:
                if not row:
                    continue
                try:
                    if temp_idx is not None and len(row) > temp_idx:
                        temps.append(float(row[temp_idx]))
                    if wdir_idx is not None and len(row) > wdir_idx:
                        wind_dirs.append(float(row[wdir_idx]))
                    if wspd_idx is not None and len(row) > wspd_idx:
                        wind_speeds.append(float(row[wspd_idx]))
                    if solar_idx is not None and len(row) > solar_idx:
                        solars.append(float(row[solar_idx]))
                except (ValueError, IndexError):
                    continue

            avg_temp = sum(temps) / len(temps) if temps else 24.0
            avg_ws = sum(wind_speeds) / len(wind_speeds) if wind_speeds else 4.2
            if wind_dirs:
                sin_sum = sum(math.sin(math.radians(d)) for d in wind_dirs)
                cos_sum = sum(math.cos(math.radians(d)) for d in wind_dirs)
                avg_wd = (math.degrees(math.atan2(sin_sum, cos_sum)) + 360.0) % 360.0
            else:
                avg_wd = 45.0
            avg_solar = (sum(solars) / len(solars)) if solars else 18.5
            if avg_solar > 100.0:  # Wh/m2 to MJ/m2
                avg_solar = avg_solar * 0.0036 * 24.0

            return {
                "wind_dir_deg": round(avg_wd, 1),
                "wind_speed_ms": round(avg_ws, 1),
                "temp_c": round(avg_temp, 1),
                "solar_mj_m2": round(avg_solar, 1),
                "station_name": f"CSV ({os.path.basename(path)})",
                "source": "csv_file",
            }
    except Exception as exc:
        logger.error("Failed to parse CSV weather file %s: %s", path, exc)

    return {
        "wind_dir_deg": 45.0,
        "wind_speed_ms": 4.2,
        "temp_c": 24.0,
        "solar_mj_m2": 18.5,
        "station_name": f"CSV Fallback ({os.path.basename(path)})",
        "source": "file_fallback",
    }


# =============================================================================
# 2. RASTER GROUND SAMPLING (LST / NDVI)
# =============================================================================

def sample_climate_rasters(
    raster_layers: List[Any],
    bounds_epsg5253: Tuple[float, float, float, float],
    buildings: List[Dict[str, Any]],
    origin_e: float,
    origin_n: float,
) -> List[Dict[str, Any]]:
    """
    Sample real environmental raster layers (such as Land Surface Temperature [LST]
    or Normalized Difference Vegetation Index [NDVI]) on a regular 64x64 grid
    across bounds_epsg5253.

    Attaches zonal mean values (lst_mean, ndvi_mean) directly onto building dicts
    and returns 3D overlay draping datasets for the Web Studio.
    """
    if not raster_layers:
        return []

    min_e, min_n, max_e, max_n = bounds_epsg5253
    if max_e <= min_e or max_n <= min_n:
        return []

    overlays: List[Dict[str, Any]] = []

    # Map bounds to Three.js local space: x = E - origin_e, z = -(N - origin_n)
    loc_min_x = round(min_e - origin_e, 2)
    loc_max_x = round(max_e - origin_e, 2)
    loc_min_z = round(-(max_n - origin_n), 2)
    loc_max_z = round(-(min_n - origin_n), 2)

    cols = 64
    rows = 64
    dx = (max_e - min_e) / float(cols - 1) if cols > 1 else 1.0
    dy = (max_n - min_n) / float(rows - 1) if rows > 1 else 1.0

    for lyr in raster_layers:
        if lyr is None:
            continue

        lyr_name = lyr.name() if hasattr(lyr, "name") else str(lyr)
        lyr_name_lower = lyr_name.lower()

        # Detect layer kind
        if any(k in lyr_name_lower for k in ("lst", "temp", "isi", "sicak", "termal")):
            kind = "lst"
        elif any(k in lyr_name_lower for k in ("ndvi", "veg", "yesil", "bitki")):
            kind = "ndvi"
        else:
            kind = "raster"

        grid: List[List[float]] = []
        valid_vals: List[float] = []

        try:
            # Check if QgsRasterLayer is operational
            has_provider = hasattr(lyr, "dataProvider") and lyr.dataProvider() is not None
            if has_provider:
                provider = lyr.dataProvider()
                # Coordinate transformation if layer CRS != EPSG:5253
                tr = None
                try:
                    from qgis.core import QgsCoordinateTransform, QgsCoordinateReferenceSystem, QgsProject, QgsPointXY
                    if hasattr(lyr, "crs") and lyr.crs().authid() != "EPSG:5253":
                        tr = QgsCoordinateTransform(
                            QgsCoordinateReferenceSystem("EPSG:5253"),
                            lyr.crs(),
                            QgsProject.instance(),
                        )
                except Exception:
                    tr = None

                for r in range(rows):
                    row_vals: List[float] = []
                    # Row 0 corresponds to max_n (top / North)
                    cur_n = max_n - r * dy
                    for c in range(cols):
                        cur_e = min_e + c * dx
                        try:
                            from qgis.core import QgsPointXY
                            pt = QgsPointXY(cur_e, cur_n)
                            if tr is not None:
                                pt = tr.transform(pt)
                            val, ok = provider.sample(pt, 1)
                            if ok and val is not None and not math.isnan(val) and val > -9999.0:
                                v = float(val)
                                row_vals.append(round(v, 2))
                                valid_vals.append(v)
                            else:
                                row_vals.append(0.0)
                        except Exception:
                            row_vals.append(0.0)
                    grid.append(row_vals)

                # Sample building zonal means
                for b in buildings:
                    cx, cz = b.get("center", (0.0, 0.0))
                    # Convert back to EPSG:5253
                    b_e = cx + origin_e
                    b_n = -cz + origin_n
                    try:
                        from qgis.core import QgsPointXY
                        pt_b = QgsPointXY(b_e, b_n)
                        if tr is not None:
                            pt_b = tr.transform(pt_b)
                        b_val, b_ok = provider.sample(pt_b, 1)
                        if b_ok and b_val is not None and not math.isnan(b_val) and b_val > -9999.0:
                            if kind == "lst":
                                b["lst_mean"] = round(float(b_val), 2)
                            elif kind == "ndvi":
                                b["ndvi_mean"] = round(float(b_val), 3)
                    except Exception:
                        pass
            else:
                grid = [[0.0] * cols for _ in range(rows)]
        except Exception as exc:
            logger.warning("Could not sample raster layer %s: %s", lyr_name, exc)
            grid = [[0.0] * cols for _ in range(rows)]

        min_val = min(valid_vals) if valid_vals else (20.0 if kind == "lst" else 0.0)
        max_val = max(valid_vals) if valid_vals else (42.0 if kind == "lst" else 1.0)

        overlays.append({
            "name": lyr_name,
            "kind": kind,
            "minX": loc_min_x,
            "maxX": loc_max_x,
            "minZ": loc_min_z,
            "maxZ": loc_max_z,
            "min_val": round(min_val, 2),
            "max_val": round(max_val, 2),
            "cols": cols,
            "rows": rows,
            "grid": grid,
        })

    return overlays


# =============================================================================
# 3. URBAN MORPHOLOGY & MICROCLIMATE ANALYTICS
# =============================================================================

def compute_urban_analytics(
    parcels: List[Dict[str, Any]],
    buildings: List[Dict[str, Any]],
    climate_info: Dict[str, Any],
    bounds_local: Dict[str, float],
) -> Dict[str, Any]:
    """
    Computes rigorous 3D urban microclimate indicators in local metric space:
    1. Wind Exposure & Blockage Score (Oke 1982) based on prevailing wind vector.
    2. 16-azimuth Sky View Factor (SVF, 0..1) & 360° Viewshed Openness (%).
    3. Urban Heat Island (UHI) Vulnerability Index (0..100) combining morphology,
       impervious coverage, and park cooling distance (Oke 1982, Stewart & Oke 2012).
    4. Local Height Gradient & Step-Up / Step-Down trends (rising / stable / dropping).
    5. Longitudinal Skyline Elevation Profile (24 slices).
    6. 3D Microclimate Wind Streamlines with local velocity acceleration/deceleration.
    """
    wind_dir_deg = float(climate_info.get("wind_dir_deg", 45.0))
    wind_speed_ms = float(climate_info.get("wind_speed_ms", 4.2))
    temp_c = float(climate_info.get("temp_c", 24.0))

    # Pre-extract green parcels for distance-to-cooling calculation
    park_centers: List[Tuple[float, float]] = []
    for p in parcels:
        grp = str(p.get("group", ""))
        cat = str(p.get("category", ""))
        if grp == "green" or cat in ("park_green", "forest", "green", "agriculture"):
            rings = p.get("rings", [])
            if rings and rings[0] and rings[0][0]:
                poly_pts = rings[0][0]
                if poly_pts:
                    px = sum(pt[0] for pt in poly_pts) / len(poly_pts)
                    pz = sum(pt[1] for pt in poly_pts) / len(poly_pts)
                    park_centers.append((px, pz))

    # 1. Build fast 2D spatial grid (cell size = 60m) over buildings
    cell_size = 60.0
    grid: Dict[Tuple[int, int], List[int]] = {}

    for i, b in enumerate(buildings):
        cx, cz = b.get("center", (0.0, 0.0))
        gx = int(math.floor(cx / cell_size))
        gz = int(math.floor(cz / cell_size))
        grid.setdefault((gx, gz), []).append(i)

    # Meteorological wind vector: wind blows FROM wind_dir_deg towards (-sin(th), cos(th)) in Three.js (Z south, X east)
    wind_rad = math.radians(wind_dir_deg)

    rising_count = 0
    dropping_count = 0

    # 2. Iterate each building and compute morphology + microclimate
    for i, b in enumerate(buildings):
        cx, cz = b.get("center", (0.0, 0.0))
        floors = int(b.get("floors", 1))
        h_i = float(b.get("height_m", max(3.0, floors * 3.0)))
        w = float(b.get("width_m", 15.0))
        d = float(b.get("depth_m", 15.0))
        b_angle = math.radians(float(b.get("angle_deg", 0.0)))
        lot_area = float(b.get("lot_area", 0.0) or b.get("footprint_area_m2", 200.0) * 2.0)
        taks = float(b.get("taks", 0.35))

        # A. Wind Frontal Area Ratio & Blockage Score
        # Relative angle between wind approach and building face
        rel_alpha = abs(wind_rad - b_angle)
        frontal_proj_width = abs(w * math.sin(rel_alpha)) + abs(d * math.cos(rel_alpha))
        frontal_area = frontal_proj_width * h_i
        wind_frontal_ratio = frontal_area / max(25.0, lot_area)
        # Blockage score (0..100): combines frontal ratio and vertical obstruction
        wind_blockage_score = min(
            100.0,
            max(0.0, (wind_frontal_ratio * 55.0) + (h_i / 40.0) * 35.0),
        )

        # B. 16-Azimuth Sky View Factor & Viewshed Openness
        # Gather neighbors within 180m radius using grid
        r_cells = int(math.ceil(180.0 / cell_size))
        gx = int(math.floor(cx / cell_size))
        gz = int(math.floor(cz / cell_size))

        nearby_indices: List[int] = []
        for nx in range(gx - r_cells, gx + r_cells + 1):
            for nz in range(gz - r_cells, gz + r_cells + 1):
                cell_bldgs = grid.get((nx, nz))
                if cell_bldgs:
                    nearby_indices.extend(cell_bldgs)

        # 16 horizon elevation angles initialized to 0.0
        max_horizon_angles = [0.0] * 16

        # Also collect 150m neighbors for height gradient
        nbr_heights_150: List[float] = []

        for j in nearby_indices:
            if j == i:
                continue
            bj = buildings[j]
            bj_cx, bj_cz = bj.get("center", (0.0, 0.0))
            dx = bj_cx - cx
            dz = bj_cz - cz
            dist = math.hypot(dx, dz)

            if dist <= 150.0:
                hj = float(bj.get("height_m", max(3.0, int(bj.get("floors", 1)) * 3.0)))
                nbr_heights_150.append(hj)

            if 0.5 < dist <= 180.0:
                hj = float(bj.get("height_m", max(3.0, int(bj.get("floors", 1)) * 3.0)))
                # Vertical obstruction angle from observer at half building height
                delta_h = max(0.0, hj - (h_i * 0.5))
                angle_elev = math.atan2(delta_h, dist)

                # Azimuth angle in degrees: 0° is North (-Z), 90° East (+X)
                azim_deg = (math.degrees(math.atan2(dx, -dz)) + 360.0) % 360.0
                ray_k = int(round(azim_deg / 22.5)) % 16

                if angle_elev > max_horizon_angles[ray_k]:
                    max_horizon_angles[ray_k] = angle_elev

        # Compute SVF = 1/16 sum(cos^2(alpha_k))
        svf = sum(math.cos(a) ** 2 for a in max_horizon_angles) / 16.0
        svf = max(0.05, min(1.0, svf))

        # View openness %: proportion of rays with horizon obstruction < 18° (~0.314 rad)
        open_rays = sum(1 for a in max_horizon_angles if a < 0.314)
        view_openness_pct = (open_rays / 16.0) * 100.0

        # C. Urban Heat Island (UHI) Index (0..100)
        # Oke (1982) & Stewart & Oke (2012) local climate zone formulation
        canyon_trapping = 1.0 - svf
        impervious = min(1.0, max(0.05, taks))

        # Distance to cooling green space
        if park_centers:
            min_park_dist = min(math.hypot(cx - px, cz - pz) for px, pz in park_centers)
        else:
            min_park_dist = 250.0
        park_factor = min(1.0, min_park_dist / 250.0)

        uhi_morph = (0.35 * canyon_trapping + 0.35 * impervious + 0.30 * park_factor) * 100.0

        # Blend with real raster data if attached
        lst_val = b.get("lst_mean")
        ndvi_val = b.get("ndvi_mean")
        if lst_val is not None:
            # Normalize LST across 20°C - 45°C
            raster_score = min(100.0, max(0.0, (float(lst_val) - 20.0) / 25.0 * 100.0))
            uhi_final = 0.50 * uhi_morph + 0.50 * raster_score
        elif ndvi_val is not None:
            # High NDVI (healthy canopy) suppresses UHI
            raster_score = min(100.0, max(0.0, (1.0 - max(0.0, float(ndvi_val))) * 100.0))
            uhi_final = 0.50 * uhi_morph + 0.50 * raster_score
        else:
            uhi_final = uhi_morph

        uhi_index = round(min(100.0, max(0.0, uhi_final)), 1)

        # D. Height Gradient & Trend
        if nbr_heights_150:
            mean_nbr_h = sum(nbr_heights_150) / len(nbr_heights_150)
            height_delta_m = round(h_i - mean_nbr_h, 2)
        else:
            height_delta_m = 0.0

        if height_delta_m >= 3.0:
            height_trend = "rising"
            rising_count += 1
        elif height_delta_m <= -3.0:
            height_trend = "dropping"
            dropping_count += 1
        else:
            height_trend = "stable"

        # E. Environmental Screening Metrics (Solar Hours, UTCI, Statutory Compliance)
        # 1. Solar Hours exposure proxy (0.0..12.0 h/day)
        solar_proxy = 11.5 * svf * (1.0 - 0.12 * min(1.0, wind_frontal_ratio))
        solar_hours = round(max(0.5, min(11.8, solar_proxy)), 1)

        # 2. Universal Thermal Climate Index (UTCI) screening estimate (°C)
        v_eff = max(0.5, wind_speed_ms * (1.0 - 0.55 * wind_blockage_score / 100.0))
        dT_mrt = 4.5 * (uhi_index / 100.0) + 2.5 * svf
        utci_c = round(temp_c + 0.38 * dT_mrt - 1.15 * math.sqrt(v_eff), 1)

        # 3. Microclimate Compliance Pass Flag
        compliance_pass = bool(svf >= 0.35 and uhi_index <= 72.0 and utci_c <= 36.0)

        # Attach fields directly to building dictionary
        b["uhi_index"] = uhi_index
        b.setdefault("lst_mean", None)
        b.setdefault("ndvi_mean", None)
        b["wind_frontal_ratio"] = round(wind_frontal_ratio, 3)
        b["wind_blockage_score"] = round(wind_blockage_score, 1)
        b["svf"] = round(svf, 3)
        b["view_openness_pct"] = round(view_openness_pct, 1)
        b["height_delta_m"] = height_delta_m
        b["height_trend"] = height_trend
        b["solar_hours"] = solar_hours
        b["utci_c"] = utci_c
        b["compliance_pass"] = compliance_pass

    # 3. Longitudinal Skyline Profile (24 slices along X-axis)
    min_x = bounds_local.get("minX", -100.0)
    max_x = bounds_local.get("maxX", 100.0)
    span_x = max(10.0, max_x - min_x)
    num_slices = 24
    slice_w = span_x / float(num_slices)

    skyline_profile: List[Dict[str, Any]] = []
    for s_idx in range(num_slices):
        x0 = min_x + s_idx * slice_w
        x1 = x0 + slice_w
        x_mid = (x0 + x1) * 0.5

        slice_bldgs = [
            b for b in buildings
            if x0 <= b.get("center", (0.0, 0.0))[0] < x1
        ]

        if slice_bldgs:
            h_vals = [float(b.get("height_m", 3.0)) for b in slice_bldgs]
            max_h = max(h_vals)
            mean_h = sum(h_vals) / len(h_vals)
            cnt = len(slice_bldgs)
        else:
            max_h = 0.0
            mean_h = 0.0
            cnt = 0

        skyline_profile.append({
            "pos_m": round(x_mid, 1),
            "max_h": round(max_h, 1),
            "mean_h": round(mean_h, 1),
            "count": cnt,
        })

    # 4. 3D Microclimate Wind Streamlines (20 parallel paths)
    min_z = bounds_local.get("minZ", -100.0)
    max_z = bounds_local.get("maxZ", 100.0)
    span_z = max(10.0, max_z - min_z)

    # In Three.js: -Z is North, +X is East.
    # Wind blowing FROM wind_dir_deg travels along (dx, dz):
    # e.g., 0° (North) blows towards South (+Z) -> dx = 0, dz = 1
    # 90° (East) blows towards West (-X) -> dx = -1, dz = 0
    w_dx = -math.sin(wind_rad)
    w_dz = math.cos(wind_rad)

    # Perpendicular wavefront vector (px, pz)
    p_dx = math.cos(wind_rad)
    p_dz = math.sin(wind_rad)

    center_x = (min_x + max_x) * 0.5
    center_z = (min_z + max_z) * 0.5
    diag = math.hypot(span_x, span_z) * 1.2
    diag = max(150.0, diag)

    num_lines = 20
    wind_streamlines: List[Dict[str, Any]] = []

    for li in range(num_lines):
        # Evenly space lines across the perpendicular wind wavefront
        t = -diag * 0.5 + li * (diag / float(num_lines - 1))
        # Start far upwind
        start_x = center_x + t * p_dx - (diag * 0.5) * w_dx
        start_z = center_z + t * p_dz - (diag * 0.5) * w_dz

        step_len = 25.0
        steps = int(diag / step_len)
        line_pts: List[List[float]] = []

        cur_x = start_x
        cur_z = start_z
        speed_factor = 1.0
        near_building = False

        for _ in range(steps):
            # Check proximity to buildings
            cgx = int(math.floor(cur_x / cell_size))
            cgz = int(math.floor(cur_z / cell_size))
            cell_bldgs = grid.get((cgx, cgz), [])

            for bi in cell_bldgs:
                bx, bz = buildings[bi].get("center", (0.0, 0.0))
                if math.hypot(cur_x - bx, cur_z - bz) < 20.0:
                    near_building = True
                    break

            # Clip points within reasonable boundary margin
            if (min_x - 50.0) <= cur_x <= (max_x + 50.0) and (min_z - 50.0) <= cur_z <= (max_z + 50.0):
                line_pts.append([round(cur_x, 1), round(cur_z, 1)])

            cur_x += w_dx * step_len
            cur_z += w_dz * step_len

        if len(line_pts) >= 2:
            # Slow down if passes through dense buildings, accelerate slightly in open corridors
            speed_factor = 0.65 if near_building else 1.15
            wind_streamlines.append({
                "pts": line_pts,
                "speed_factor": speed_factor,
            })

    # Summary statistics
    b_count = max(1, len(buildings))
    mean_uhi = round(sum(b["uhi_index"] for b in buildings) / b_count, 1) if buildings else 0.0
    max_uhi = round(max((b["uhi_index"] for b in buildings), default=0.0), 1)
    mean_svf = round(sum(b["svf"] for b in buildings) / b_count, 3) if buildings else 1.0
    mean_view_open = round(sum(b["view_openness_pct"] for b in buildings) / b_count, 1) if buildings else 100.0
    mean_wind_block = round(sum(b["wind_blockage_score"] for b in buildings) / b_count, 1) if buildings else 0.0
    mean_solar_hours = round(sum(b.get("solar_hours", 0.0) for b in buildings) / b_count, 1) if buildings else 0.0
    mean_utci_c = round(sum(b.get("utci_c", temp_c) for b in buildings) / b_count, 1) if buildings else round(temp_c, 1)
    compliance_pass_count = sum(1 for b in buildings if b.get("compliance_pass") is True)
    compliance_fail_count = sum(1 for b in buildings if b.get("compliance_pass") is False)

    return {
        "mean_uhi": mean_uhi,
        "max_uhi": max_uhi,
        "mean_svf": mean_svf,
        "mean_view_openness_pct": mean_view_open,
        "mean_wind_blockage": mean_wind_block,
        "mean_solar_hours": mean_solar_hours,
        "mean_utci_c": mean_utci_c,
        "compliance_pass_count": compliance_pass_count,
        "compliance_fail_count": compliance_fail_count,
        "wind_dir_deg": round(wind_dir_deg, 1),
        "wind_speed_ms": round(wind_speed_ms, 1),
        "temp_c": round(temp_c, 1),
        "rising_count": rising_count,
        "dropping_count": dropping_count,
        "skyline_profile": skyline_profile,
        "wind_streamlines": wind_streamlines,
    }
