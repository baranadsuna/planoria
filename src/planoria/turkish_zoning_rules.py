# -*- coding: utf-8 -*-
"""
Planoria - 3D Statutory Master Plan & Feasibility Studio for QGIS
Module: turkish_zoning_rules.py

Statutory zoning classification engine, Turkish standard profiles (MPYY, PAIY, MEB,
Diyanet, TSE, Otopark Yonetmeligi), setback formulas, and Modelur feasibility constants.
Clean-room implementation.
"""

import math
from dataclasses import dataclass, field
from typing import Dict, Any, Optional, Tuple, List, Union


# =============================================================================
# 1. TURKISH TEXT NORMALIZATION & FOLDING
# =============================================================================

def norm_tr(text: Any) -> str:
    """
    Fold Turkish characters (I/İ/ı/ş/ğ/ü/ö/ç) to uppercase ASCII representation
    for resilient substring matching against MPYY schemas and user layers.
    """
    if text is None:
        return ""
    s = str(text).strip()
    tr_map = {
        'ı': 'I', 'İ': 'I', 'i': 'I', 'I': 'I',
        'ş': 'S', 'Ş': 'S',
        'ğ': 'G', 'Ğ': 'G',
        'ü': 'U', 'Ü': 'U',
        'ö': 'O', 'Ö': 'O',
        'ç': 'C', 'Ç': 'C',
    }
    return "".join(tr_map.get(ch, ch.upper()) for ch in s)


# =============================================================================
# 2. STATUTORY PROFILE DATA STRUCTURE
# =============================================================================

@dataclass
class ZoningRuleProfile:
    category: str
    group: str
    label: str
    is_buildable: bool
    taks: float
    kaks: float
    floors: int
    height_m: float
    ground_floor_h: float
    upper_floor_h: float
    roof_type: str
    roof_height_m: float
    archetype: str
    color: str
    roof_color: str
    accent_color: str
    front_setback: float
    side_setback: float
    rear_setback: float
    law_basis: str
    target_density: float = 0.0  # people / hectare

    def to_dict(self) -> Dict[str, Any]:
        return {
            "category": self.category,
            "group": self.group,
            "label": self.label,
            "is_buildable": self.is_buildable,
            "taks": self.taks,
            "kaks": self.kaks,
            "floors": self.floors,
            "height_m": self.height_m,
            "ground_floor_h": self.ground_floor_h,
            "upper_floor_h": self.upper_floor_h,
            "roof_type": self.roof_type,
            "roof_height_m": self.roof_height_m,
            "archetype": self.archetype,
            "color": self.color,
            "roof_color": self.roof_color,
            "accent_color": self.accent_color,
            "front_setback": self.front_setback,
            "side_setback": self.side_setback,
            "rear_setback": self.rear_setback,
            "law_basis": self.law_basis,
            "target_density": self.target_density,
        }


# =============================================================================
# 3. STATUTORY ZONING PROFILES & CONSTANTS
# =============================================================================

# Feasibility & Demographic Constants (Turkish Standards & Modelur)
AVG_UNIT_M2: float = 110.0
HOUSEHOLD_SIZE: float = 3.2
JOB_M2_COMMERCIAL: float = 35.0
JOB_M2_INDUSTRIAL: float = 65.0
PARKING_PER_UNIT: float = 1.0
PARKING_PER_100M2_COMM: float = 2.0
MPYY_EK2_GREEN_TARGET_PER_CAPITA: float = 10.0  # MPYY Ek-2 statutory requirement (m2/capita)


DEFAULT_STATUTORY_RULES: Dict[str, ZoningRuleProfile] = {
    "residential_sparse": ZoningRuleProfile(
        category="residential_sparse",
        group="residential",
        label="Sparse Residential (<50 p/ha)",
        is_buildable=True,
        taks=0.18,
        kaks=0.36,
        floors=2,
        height_m=6.80,
        ground_floor_h=3.40,
        upper_floor_h=3.00,
        roof_type="hipped",
        roof_height_m=2.20,
        archetype="residential_pitched",
        color="#f3e3b4",
        roof_color="#b45309",
        accent_color="#d97706",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.0,
        law_basis="MPYY Ek-1e (<50 k/ha) & PAIY Art. 28",
        target_density=40.0,
    ),
    "residential_low": ZoningRuleProfile(
        category="residential_low",
        group="residential",
        label="Low Density Residential (51-150 p/ha)",
        is_buildable=True,
        taks=0.28,
        kaks=0.84,
        floors=3,
        height_m=9.80,
        ground_floor_h=3.40,
        upper_floor_h=3.00,
        roof_type="hipped",
        roof_height_m=2.20,
        archetype="residential_pitched",
        color="#eab308",
        roof_color="#b45309",
        accent_color="#d97706",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.5,
        law_basis="MPYY Ek-1e (51-150 k/ha) & PAIY Art. 28",
        target_density=120.0,
    ),
    "residential_medium": ZoningRuleProfile(
        category="residential_medium",
        group="residential",
        label="Medium Density Residential (151-300 p/ha)",
        is_buildable=True,
        taks=0.35,
        kaks=1.75,
        floors=5,
        height_m=15.80,
        ground_floor_h=3.40,
        upper_floor_h=3.00,
        roof_type="hipped",
        roof_height_m=2.00,
        archetype="residential_box",
        color="#d97706",
        roof_color="#9a3412",
        accent_color="#b45309",
        front_setback=5.0,
        side_setback=3.5,
        rear_setback=4.0,
        law_basis="MPYY Ek-1e (151-300 k/ha) & PAIY Art. 28",
        target_density=240.0,
    ),
    "residential_high": ZoningRuleProfile(
        category="residential_high",
        group="residential",
        label="High Density Residential (301-600 p/ha)",
        is_buildable=True,
        taks=0.35,
        kaks=2.80,
        floors=8,
        height_m=24.80,
        ground_floor_h=3.40,
        upper_floor_h=3.00,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="residential_box",
        color="#b45309",
        roof_color="#78350f",
        accent_color="#9a3412",
        front_setback=5.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="MPYY Ek-1e (301-600 k/ha) & PAIY Art. 23/28",
        target_density=450.0,
    ),
    "residential_very_high": ZoningRuleProfile(
        category="residential_very_high",
        group="residential",
        label="Very High Density Residential (>600 p/ha)",
        is_buildable=True,
        taks=0.35,
        kaks=3.50,
        floors=12,
        height_m=36.80,
        ground_floor_h=3.60,
        upper_floor_h=3.00,
        roof_type="flat_parapet",
        roof_height_m=1.20,
        archetype="residential_tower",
        color="#9a3412",
        roof_color="#451a03",
        accent_color="#78350f",
        front_setback=7.0,
        side_setback=7.0,
        rear_setback=6.0,
        law_basis="MPYY Ek-1e (>600 k/ha) & PAIY Art. 9/23/28",
        target_density=750.0,
    ),
    "mixed_use": ZoningRuleProfile(
        category="mixed_use",
        group="commercial",
        label="Mixed-Use Commercial + Residential",
        is_buildable=True,
        taks=0.40,
        kaks=2.40,
        floors=6,
        height_m=20.20,
        ground_floor_h=4.20,
        upper_floor_h=3.10,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="commercial_glazed",
        color="#ea580c",
        roof_color="#c2410c",
        accent_color="#9a3412",
        front_setback=5.0,
        side_setback=4.0,
        rear_setback=4.0,
        law_basis="MPYY Ticaret+Konut & PAIY Art. 19/28",
        target_density=180.0,
    ),
    "commercial": ZoningRuleProfile(
        category="commercial",
        group="commercial",
        label="Commercial & Business Area",
        is_buildable=True,
        taks=0.40,
        kaks=2.00,
        floors=5,
        height_m=17.50,
        ground_floor_h=4.50,
        upper_floor_h=3.20,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="commercial_glazed",
        color="#dc2626",
        roof_color="#b91c1c",
        accent_color="#991b1b",
        front_setback=5.0,
        side_setback=3.5,
        rear_setback=4.0,
        law_basis="MPYY Ticaret & PAIY Art. 19/28",
        target_density=0.0,
    ),
    "education": ZoningRuleProfile(
        category="education",
        group="education",
        label="Educational Facility (MEB Standard)",
        is_buildable=True,
        taks=0.30,
        kaks=1.20,
        floors=4,
        height_m=14.00,
        ground_floor_h=3.80,
        upper_floor_h=3.30,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="school_campus",
        color="#2563eb",
        roof_color="#1d4ed8",
        accent_color="#1e40af",
        front_setback=7.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="MEB Tip Proje Standartları & MPYY Ek-2",
        target_density=0.0,
    ),
    "worship": ZoningRuleProfile(
        category="worship",
        group="worship",
        label="Religious Facility (Mosque Standard)",
        is_buildable=True,
        taks=0.38,
        kaks=0.38,
        floors=1,
        height_m=10.50,
        ground_floor_h=10.50,
        upper_floor_h=0.00,
        roof_type="dome",
        roof_height_m=4.50,
        archetype="mosque_main",
        color="#06b6d4",
        roof_color="#0891b2",
        accent_color="#0e7490",
        front_setback=7.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="Diyanet Cami Standartları & MPYY Ek-2",
        target_density=0.0,
    ),
    "health": ZoningRuleProfile(
        category="health",
        group="health",
        label="Health Facility / Hospital",
        is_buildable=True,
        taks=0.35,
        kaks=1.40,
        floors=4,
        height_m=14.00,
        ground_floor_h=4.00,
        upper_floor_h=3.20,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="health_clinic",
        color="#0ea5e9",
        roof_color="#0284c7",
        accent_color="#0369a1",
        front_setback=5.0,
        side_setback=4.0,
        rear_setback=4.0,
        law_basis="MPYY Saglik & PAIY Art. 19",
        target_density=0.0,
    ),
    "civic": ZoningRuleProfile(
        category="civic",
        group="civic",
        label="Civic & Municipal Services",
        is_buildable=True,
        taks=0.35,
        kaks=1.05,
        floors=3,
        height_m=10.50,
        ground_floor_h=3.80,
        upper_floor_h=3.20,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="civic_hall",
        color="#1e40af",
        roof_color="#1e3a8a",
        accent_color="#172554",
        front_setback=5.0,
        side_setback=3.5,
        rear_setback=3.5,
        law_basis="MPYY Kamu/Belediye Hizmet Alani",
        target_density=0.0,
    ),
    "social_cultural": ZoningRuleProfile(
        category="social_cultural",
        group="social_sports",
        label="Social & Cultural Center",
        is_buildable=True,
        taks=0.35,
        kaks=1.05,
        floors=3,
        height_m=10.50,
        ground_floor_h=3.80,
        upper_floor_h=3.20,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="civic_hall",
        color="#db2777",
        roof_color="#be185d",
        accent_color="#9d174d",
        front_setback=5.0,
        side_setback=3.5,
        rear_setback=3.5,
        law_basis="MPYY Sosyal Kulturel Tesis",
        target_density=0.0,
    ),
    "sports": ZoningRuleProfile(
        category="sports",
        group="social_sports",
        label="Sports Facility",
        is_buildable=True,
        taks=0.30,
        kaks=0.30,
        floors=1,
        height_m=8.50,
        ground_floor_h=8.50,
        upper_floor_h=0.00,
        roof_type="gable",
        roof_height_m=2.50,
        archetype="sports_hall",
        color="#be185d",
        roof_color="#9d174d",
        accent_color="#831843",
        front_setback=5.0,
        side_setback=4.0,
        rear_setback=4.0,
        law_basis="MPYY Spor Alani & PAIY",
        target_density=0.0,
    ),
    "industrial": ZoningRuleProfile(
        category="industrial",
        group="industrial",
        label="Urban Work & Industrial Area",
        is_buildable=True,
        taks=0.50,
        kaks=1.00,
        floors=2,
        height_m=9.00,
        ground_floor_h=5.00,
        upper_floor_h=4.00,
        roof_type="sawtooth",
        roof_height_m=2.00,
        archetype="industrial_hall",
        color="#8b5cf6",
        roof_color="#7c3aed",
        accent_color="#6d28d9",
        front_setback=7.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="MPYY Kentsel Calisma / Sanayi",
        target_density=0.0,
    ),
    "storage_wholesale": ZoningRuleProfile(
        category="storage_wholesale",
        group="industrial",
        label="Storage & Logistics",
        is_buildable=True,
        taks=0.50,
        kaks=1.00,
        floors=2,
        height_m=9.00,
        ground_floor_h=5.00,
        upper_floor_h=4.00,
        roof_type="sawtooth",
        roof_height_m=2.00,
        archetype="industrial_hall",
        color="#7c3aed",
        roof_color="#5b21b6",
        accent_color="#8b5cf6",
        front_setback=7.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="MPYY Depolama ve Lojistik Tesis",
        target_density=0.0,
    ),
    "technical_infra": ZoningRuleProfile(
        category="technical_infra",
        group="technical_infra",
        label="Technical Infrastructure / Utility",
        is_buildable=True,
        taks=0.40,
        kaks=0.80,
        floors=1,
        height_m=5.00,
        ground_floor_h=5.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.50,
        archetype="industrial_hall",
        color="#6d28d9",
        roof_color="#5b21b6",
        accent_color="#7c3aed",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.0,
        law_basis="MPYY Teknik Altyapı Tesis Alanı",
        target_density=0.0,
    ),
    "military_restricted": ZoningRuleProfile(
        category="military_restricted",
        group="civic",
        label="Military / Restricted Zone",
        is_buildable=True,
        taks=0.25,
        kaks=0.50,
        floors=2,
        height_m=7.50,
        ground_floor_h=3.80,
        upper_floor_h=3.20,
        roof_type="flat_parapet",
        roof_height_m=0.80,
        archetype="civic_hall",
        color="#475569",
        roof_color="#334155",
        accent_color="#1e293b",
        front_setback=10.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="Askeri Yasak ve Güvenlik Bölgeleri Kanunu",
        target_density=0.0,
    ),
    "tourism": ZoningRuleProfile(
        category="tourism",
        group="commercial",
        label="Tourism Facility Area",
        is_buildable=True,
        taks=0.35,
        kaks=1.75,
        floors=5,
        height_m=16.50,
        ground_floor_h=4.00,
        upper_floor_h=3.10,
        roof_type="flat_parapet",
        roof_height_m=1.00,
        archetype="commercial_glazed",
        color="#c026d3",
        roof_color="#a21caf",
        accent_color="#86198f",
        front_setback=5.0,
        side_setback=4.0,
        rear_setback=4.0,
        law_basis="MPYY Turizm Alani",
        target_density=0.0,
    ),
    "fuel_station": ZoningRuleProfile(
        category="fuel_station",
        group="fuel_station",
        label="Fuel & Service Station",
        is_buildable=True,
        taks=0.25,
        kaks=0.25,
        floors=1,
        height_m=5.50,
        ground_floor_h=5.50,
        upper_floor_h=0.00,
        roof_type="canopy",
        roof_height_m=0.80,
        archetype="fuel_station",
        color="#e11d48",
        roof_color="#ffffff",
        accent_color="#0f766e",
        front_setback=10.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="MPYY Akaryakit ve Servis Istasyonu",
        target_density=0.0,
    ),
    "parking": ZoningRuleProfile(
        category="parking",
        group="parking",
        label="Public Parking Area",
        is_buildable=False,
        taks=0.70,
        kaks=2.10,
        floors=3,
        height_m=9.00,
        ground_floor_h=3.20,
        upper_floor_h=2.90,
        roof_type="flat_parapet",
        roof_height_m=0.80,
        archetype="parking_deck",
        color="#64748b",
        roof_color="#475569",
        accent_color="#334155",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.0,
        law_basis="Otopark Yonetmeligi Standartları",
        target_density=0.0,
    ),
    "square_plaza": ZoningRuleProfile(
        category="square_plaza",
        group="square_plaza",
        label="Urban Square / Plaza",
        is_buildable=False,
        taks=0.00,
        kaks=0.00,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="park_green",
        color="#cbd5e1",
        roof_color="#94a3b8",
        accent_color="#64748b",
        front_setback=0.0,
        side_setback=0.0,
        rear_setback=0.0,
        law_basis="MPYY Meydan / Yaya Alanı",
        target_density=0.0,
    ),
    "park_green": ZoningRuleProfile(
        category="park_green",
        group="green",
        label="Park & Public Green Space",
        is_buildable=False,
        taks=0.00,
        kaks=0.00,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="park_green",
        color="#16a34a",
        roof_color="#15803d",
        accent_color="#166534",
        front_setback=0.0,
        side_setback=0.0,
        rear_setback=0.0,
        law_basis="MPYY Acik ve Yesil Alan",
        target_density=0.0,
    ),
    "cemetery": ZoningRuleProfile(
        category="cemetery",
        group="cemetery",
        label="Cemetery / Memorial Grove",
        is_buildable=False,
        taks=0.00,
        kaks=0.00,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="park_green",
        color="#4d7c0f",
        roof_color="#365314",
        accent_color="#65a30d",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.0,
        law_basis="MPYY Mezarlık Alanı",
        target_density=0.0,
    ),
    "forest": ZoningRuleProfile(
        category="forest",
        group="forest",
        label="Forest & Afforestation Area",
        is_buildable=False,
        taks=0.00,
        kaks=0.00,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="forest",
        color="#15803d",
        roof_color="#166534",
        accent_color="#14532d",
        front_setback=0.0,
        side_setback=0.0,
        rear_setback=0.0,
        law_basis="Orman Kanunu",
        target_density=0.0,
    ),
    "agriculture": ZoningRuleProfile(
        category="agriculture",
        group="agriculture",
        label="Agricultural Protection Area",
        is_buildable=False,
        taks=0.05,
        kaks=0.05,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="agriculture",
        color="#a3c962",
        roof_color="#84cc16",
        accent_color="#65a30d",
        front_setback=10.0,
        side_setback=5.0,
        rear_setback=5.0,
        law_basis="Tarim Arazileri Koruma",
        target_density=0.0,
    ),
    "water": ZoningRuleProfile(
        category="water",
        group="water",
        label="Water Body & Stream Protection",
        is_buildable=False,
        taks=0.00,
        kaks=0.00,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="water",
        color="#0284c7",
        roof_color="#0369a1",
        accent_color="#075985",
        front_setback=0.0,
        side_setback=0.0,
        rear_setback=0.0,
        law_basis="Su Havzalari Koruma",
        target_density=0.0,
    ),
    "other": ZoningRuleProfile(
        category="other",
        group="other",
        label="Other Zoning / Unclassified",
        is_buildable=False,
        taks=0.20,
        kaks=0.40,
        floors=0,
        height_m=0.00,
        ground_floor_h=0.00,
        upper_floor_h=0.00,
        roof_type="flat_parapet",
        roof_height_m=0.00,
        archetype="residential_box",
        color="#94a3b8",
        roof_color="#64748b",
        accent_color="#475569",
        front_setback=5.0,
        side_setback=3.0,
        rear_setback=3.0,
        law_basis="Genel Imar Mevzuati",
        target_density=0.0,
    ),
}


# =============================================================================
# 4. STATUS & BOUNDARY LAYER DETECTION
# =============================================================================

STATUS_BOUNDARY_KEYWORDS = [
    "PLANSINIRI", "PLAN SINIRI", "ONAMA SINIRI", "MUDAHALESINIRI", "MUDAHALE SINIRI",
    "SITALANLARI", "SIT ALANI", "KORUMA KUSAGI", "AFETTEHLIKELIALANLAR", "AFETE MARUZ",
    "ETAPLAMASINIRI", "ETAPLAMA SINIRI", "ETAPLAMA",
    "BELEDIYESINIRI", "BELEDIYE SINIRI", "KENTSELDONUSUMSINIRLARI", "DONUSUM SINIRI",
    "OZEL PROJE", "RISKLI ALAN", "REZERV YAPI",
    "ONLEMLI ALAN", "ONEMLI ALAN", "JEOLOJIK", "ARAZI KULLANIM", "KADEME",
    "KADEME AYRIMI", "KORUMA SINIRI", "SIT SINIRI",
]


def is_status_or_boundary(text: Any) -> bool:
    """
    Check if feature or text represents a statutory plan boundary or protected status overlay
    (which must NOT generate 3D building masses).
    """
    norm = norm_tr(text)
    if not norm:
        return False
    if norm in ("PLANSINIRI", "MUDAHALESINIRI", "SITALANLARI", "AFETTEHLIKELIALANLAR",
                "ETAPLAMASINIRI", "BELEDIYESINIRI", "KENTSELDONUSUMSINIRLARI"):
        return True
    for kw in STATUS_BOUNDARY_KEYWORDS:
        if kw in norm:
            return True
    return False


# =============================================================================
# 5. PAIY (PLANLI ALANLAR IMAR YONETMELIGI) STATUTORY FORMULAS
# =============================================================================

def paiy_max_floors_for_road_width(road_width_m: float) -> int:
    """
    PAİY Article 9 - Maximum statutory floor count based on adjacent road width:
      - road < 7.0m: max 2 floors
      - 7.0 <= road < 10.0m: max 3 floors
      - 10.0 <= road < 12.0m: max 4 floors
      - 12.0 <= road < 15.0m: max 5 floors
      - 15.0 <= road < 20.0m: max 6 floors
      - 20.0 <= road < 25.0m: max 8 floors
      - road >= 25.0m: max 10+ floors
    """
    w = max(0.0, float(road_width_m))
    if w < 7.0:
        return 2
    elif w < 10.0:
        return 3
    elif w < 12.0:
        return 4
    elif w < 15.0:
        return 5
    elif w < 20.0:
        return 6
    elif w < 25.0:
        return 8
    else:
        return 12


def calculate_paiy_setbacks(
    front_road_w: float = 10.0,
    rear_road_w: float = 0.0,
    side_road_w: float = 0.0,
    floors: int = 4,
    height_m: float = 12.5,
    parcel_area: float = 500.0,
) -> Tuple[float, float, float]:
    """
    Calculate statutory setbacks according to PAIY Article 23:
      - Front setback: min 5.0m for road <= 17m; min 7.0m for road > 17m (Art. 23/1-a)
      - Side setback: min 3.0m for floors <= 4; +0.5m for each floor above 4 (Art. 23/1-b)
      - Rear setback: min max(3.0m, height_m / 2.0) (Art. 23/1-c)
    Returns: (front_setback_m, side_setback_m, rear_setback_m)
    """
    # Front setback
    front = 7.0 if front_road_w > 17.0 else 5.0

    # Side setback (Article 23/1-b: 4 floors = 3.0m, +0.5m per additional floor)
    extra_floors = max(0, int(floors) - 4)
    side = 3.0 + 0.5 * extra_floors

    # Rear setback (Article 23/1-c: h/2 but never less than 3.0m)
    rear = max(3.0, round(float(height_m) / 2.0, 2))

    # Guard against parcel over-constriction on small lots
    if parcel_area < 250.0:
        front = min(front, 3.5)
        side = min(side, 2.5)
        rear = min(rear, 3.0)

    return (front, side, rear)


# =============================================================================
# 6. TSE ROAD CROSS-SECTION RESOLUTION (TS 7937, TS 12576, TS 9826)
# =============================================================================

def resolve_road_cross_section(
    width_m: float,
    road_class: Optional[str] = None,
    explicit_attrs: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Resolve road geometry, lane allocation, sidewalk dimensions, and median presence
    according to Turkish Standards (TSE TS 7937, TS 12576 accessibility, TS 9826).
    """
    w = max(4.0, float(width_m))
    attrs = explicit_attrs or {}

    # Check for explicit plan attributes
    sol_serit = attrs.get("SolSeritSayisi")
    sag_serit = attrs.get("SagSeritSayisi")
    serit_w = attrs.get("SeritGenisligi")
    refuj_w = attrs.get("RefujGenisligi")
    sol_kald = attrs.get("SolKaldirimGenisligi")
    sag_kald = attrs.get("SagKaldirimGenisligi")

    if all(x is not None for x in (sol_serit, sag_serit, refuj_w)):
        try:
            lanes_l = int(sol_serit)
            lanes_r = int(sag_serit)
            median = float(refuj_w)
            l_sw = float(sol_kald) if sol_kald is not None else 2.0
            r_sw = float(sag_kald) if sag_kald is not None else 2.0
            lw = float(serit_w) if serit_w is not None else 3.25
            c_w = (lanes_l + lanes_r) * lw
            paiy_f = paiy_max_floors_for_road_width(w)
            return {
                "width_m": w,
                "road_class": road_class or "arterial",
                "lanes_left": lanes_l,
                "lanes_right": lanes_r,
                "lane_width_m": lw,
                "median_w": median,
                "left_sw_w": l_sw,
                "right_sw_w": r_sw,
                "bike_lane_w": 1.5 if w >= 20.0 else 0.0,
                "carriageway_w": c_w,
                "paiy_max_floors": paiy_f,
            }
        except (ValueError, TypeError):
            pass

    # Standard TSE Cross-Section Logic based on total right-of-way width
    if w < 7.0:
        # Narrow local access road / cul-de-sac
        sw = max(1.0, round((w - 4.5) / 2.0, 2)) if w > 5.0 else 0.8
        cw = max(3.5, w - (2 * sw))
        return {
            "width_m": w,
            "road_class": "access",
            "lanes_left": 1,
            "lanes_right": 0,
            "lane_width_m": cw,
            "median_w": 0.0,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 0.0,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }
    elif w < 10.0:
        # Local residential street (e.g. 7m - 9m)
        sw = 1.5
        cw = round(w - (2 * sw), 2)
        return {
            "width_m": w,
            "road_class": "local",
            "lanes_left": 1,
            "lanes_right": 1,
            "lane_width_m": round(cw / 2.0, 2),
            "median_w": 0.0,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 0.0,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }
    elif w < 15.0:
        # Secondary collector road (10m - 14m)
        sw = 2.0
        cw = round(w - (2 * sw), 2)
        return {
            "width_m": w,
            "road_class": "collector",
            "lanes_left": 1,
            "lanes_right": 1,
            "lane_width_m": round(cw / 2.0, 2),
            "median_w": 0.0,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 0.0,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }
    elif w < 22.0:
        # Primary collector / sub-arterial (15m - 20m)
        sw = 2.5
        cw = round(w - (2 * sw), 2)
        return {
            "width_m": w,
            "road_class": "sub_arterial",
            "lanes_left": 2,
            "lanes_right": 2,
            "lane_width_m": round(cw / 4.0, 2),
            "median_w": 0.0,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 0.0,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }
    elif w < 32.0:
        # Major arterial boulevard (22m - 30m) with median and wide sidewalks
        median = 2.0
        sw = 3.0
        cw = round(w - median - (2 * sw), 2)
        return {
            "width_m": w,
            "road_class": "arterial",
            "lanes_left": 2,
            "lanes_right": 2,
            "lane_width_m": round(cw / 4.0, 2),
            "median_w": median,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 1.5,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }
    else:
        # Grand expressway / major transit boulevard (>= 32m)
        median = 3.0
        sw = 4.0
        cw = round(w - median - (2 * sw), 2)
        return {
            "width_m": w,
            "road_class": "boulevard",
            "lanes_left": 3,
            "lanes_right": 3,
            "lane_width_m": round(cw / 6.0, 2),
            "median_w": median,
            "left_sw_w": sw,
            "right_sw_w": sw,
            "bike_lane_w": 1.8,
            "carriageway_w": cw,
            "paiy_max_floors": paiy_max_floors_for_road_width(w),
        }


# =============================================================================
# 7. FEATURE CLASSIFIER (MPYY, PLN3113_NIP, LOCAL ZONING)
# =============================================================================

def classify_feature(
    raw_attrs: Optional[Dict[str, Any]] = None,
    rules_override: Optional[Dict[str, Any]] = None,
    **kwargs: Any,
) -> Dict[str, Any]:
    """
    Classify a zoning feature into a canonical Planoria category, extracting
    statutory floor limits, TAKS, KAKS, floor heights, setbacks, and 3D archetype.

    Honors:
      - mpyy_tur, fonksiyon, MevcutKonutYogunluk, GelismeKonutAlaniYogunluk, YogunlukDeger
      - EgitimTesisTip, IbadetTip, YesilTip, CalismaTip
      - Taks, EmsalKaks, Emsal, KatAdedi, YapiYuksekligi, Adi
      - rules_override dictionary (User customizable per Rule #5)
    """
    attrs = dict(raw_attrs or {})
    attrs.update(kwargs)

    # Extract all candidate text fields
    mpyy_tur = str(attrs.get("mpyy_tur") or attrs.get("MPYY_TUR") or "").strip()
    fonksiyon = str(attrs.get("fonksiyon") or attrs.get("FONKSIYON") or attrs.get("KULLANIM") or "").strip()
    adi = str(attrs.get("Adi") or attrs.get("ADI") or attrs.get("NAME") or "").strip()
    layer_name = str(attrs.get("_layer_name") or "").strip()

    # Combined normalized text
    combined_norm = f"{norm_tr(mpyy_tur)} {norm_tr(fonksiyon)} {norm_tr(adi)} {norm_tr(layer_name)}".strip()
    norm_tokens = set(combined_norm.split())

    # 1. Check for Status or Boundary overlay (Zero 3D buildings)
    if is_status_or_boundary(combined_norm):
        return {
            "category": "boundary",
            "group": "other",
            "label": adi or mpyy_tur or "Plan Boundary",
            "mpyy_type": mpyy_tur or "PlanSiniri",
            "status_kind": "boundary",
            "is_buildable": False,
            "taks": 0.0,
            "kaks": 0.0,
            "floors": 0,
            "height_m": 0.0,
            "ground_floor_h": 0.0,
            "upper_floor_h": 0.0,
            "roof_type": "flat_parapet",
            "roof_height_m": 0.0,
            "archetype": "boundary",
            "color": "#D63031",
            "roof_color": "#D63031",
            "accent_color": "#E74C3C",
            "front_setback": 0.0,
            "side_setback": 0.0,
            "rear_setback": 0.0,
            "law_basis": "MPYY Sinir ve Kentsel Durum Katmani",
            "facade_style": "boundary",
        }

    # 2. Check for Road Platform / Object in polygon layer (DigerYolNesneleri, etc.)
    diger_yol = str(attrs.get("DigerYolNesneTip") or "").strip()
    if (
        mpyy_tur == "DigerYolNesneleri"
        or "DIGERYOLNESNELERI" in combined_norm
        or diger_yol in ("TasitYolu", "Refuj", "Kaldirim")
        or "TASITYOLU" in combined_norm
        or "YOL PLATFORMU" in combined_norm
    ):
        return {
            "category": "road_platform",
            "group": "roads",
            "label": diger_yol or "Road Platform",
            "mpyy_type": mpyy_tur or "DigerYolNesneleri",
            "status_kind": "road_platform",
            "is_buildable": False,
            "taks": 0.0,
            "kaks": 0.0,
            "floors": 0,
            "height_m": 0.0,
            "ground_floor_h": 0.0,
            "upper_floor_h": 0.0,
            "roof_type": "flat_parapet",
            "roof_height_m": 0.0,
            "archetype": "road_platform",
            "color": "#636E72",
            "roof_color": "#636E72",
            "accent_color": "#2D3436",
            "front_setback": 0.0,
            "side_setback": 0.0,
            "rear_setback": 0.0,
            "law_basis": "MPYY Diger Yol Nesneleri",
            "facade_style": "road_platform",
        }

    # 3. Disambiguate Functional Categories
    # Check for Water / Rivers / Streams (AKARSU, DERE, NEHIR, etc. - non-buildable, must precede generic checks!)
    is_water = (
        "AKARSU" in combined_norm
        or "DERE" in combined_norm
        or "NEHIR" in combined_norm
        or "CAY" in norm_tokens
        or "GOL" in combined_norm
        or "DENIZ" in combined_norm
        or "SU YUZEYI" in combined_norm
        or "SU KANALI" in combined_norm
        or "GOLET" in combined_norm
        or "KANAL" in combined_norm
        or "BARAJ" in combined_norm
        or "SU" in norm_tokens
    )

    is_cemetery = (
        "MEZAR" in combined_norm
        or "KABRISTAN" in combined_norm
        or "MEZARLIK" in combined_norm
        or "SEHITLIK" in combined_norm
    )

    is_military = (
        "ASKERI" in combined_norm
        or "YASAK BOLGE" in combined_norm
        or "GUVENLIK BOLGESI" in combined_norm
        or "MSB" in norm_tokens
        or "GARNIZON" in combined_norm
        or "KISLA" in combined_norm
    )

    is_tech_infra = (
        "TEKNIK" in combined_norm
        or "ALTYAPI" in combined_norm
        or "TRAFO" in combined_norm
        or "ARITMA" in combined_norm
        or "SU DEPOSU" in combined_norm
        or "ENERJI" in combined_norm
        or "TERFI" in combined_norm
        or "DOGALGAZ" in combined_norm
        or "KOMUNIKASYON" in combined_norm
        or "TELEKOM" in combined_norm
        or "SANTRAL" in combined_norm
    )

    is_storage = (
        "DEPOLAMA" in combined_norm
        or "TOPTANCI" in combined_norm
        or "HAL" in norm_tokens
        or "ANTREPO" in combined_norm
        or "LOJISTIK" in combined_norm
        or "DEPO" in norm_tokens
    )

    is_square = (
        "MEYDAN" in combined_norm
        or "TOREN ALANI" in combined_norm
        or "YAYA BOLGESI" in combined_norm
        or "YAYA ALANI" in combined_norm
        or "PLAZA" in combined_norm
    )

    is_fuel_station = (
        "AKARYAKIT" in combined_norm
        or "BENZIN" in combined_norm
        or "LPG" in combined_norm
        or "PETROL" in combined_norm
        or "SERVIS ISTASYON" in combined_norm
        or "AKARYAKIT VE SERVIS" in combined_norm
    )

    is_parking = (
        "OTOPARK" in combined_norm
        or "TERMINAL" in combined_norm
        or "OTOGAR" in combined_norm
        or "GAR" in norm_tokens
        or "TRANSFER MERKEZI" in combined_norm
        or "TOPLU TASIMA" in combined_norm
    )

    is_tourism = (
        "TURIZM" in combined_norm
        or "OTEL" in combined_norm
        or "KONAKLAMA" in combined_norm
        or "PANSIYON" in combined_norm
        or "TATIL KOYU" in combined_norm
        or "MOTEL" in combined_norm
        or "BUTIK OTEL" in combined_norm
    )

    is_commerce = (
        "TICARET" in combined_norm
        or "TIRC" in combined_norm
        or "TIC" in norm_tokens
        or any(t.startswith("TIC_") or t.startswith("TICARET") for t in norm_tokens)
        or "AVM" in combined_norm
        or "CARSI" in combined_norm
        or "IS MERKEZI" in combined_norm
        or "OFIS" in combined_norm
    )

    is_residential = (
        "KONUT" in combined_norm
        or "KONUTADA" in combined_norm
        or "KONUT_ADA" in combined_norm
        or "MEVCUTKONUT" in combined_norm
        or "GELISMEKONUT" in combined_norm
    )

    # RULE: Check MIXED-USE (Ticaret+Konut / Karma / TICK) BEFORE pure Residential / Commercial!
    is_mixed_use = (
        "TICK" in norm_tokens
        or "TICARET+KONUT" in combined_norm
        or "TICARET + KONUT" in combined_norm
        or "T+K" in norm_tokens
        or (is_commerce and is_residential)
        or "KARMA" in combined_norm
        or "TICKON" in combined_norm
    )

    is_worship = (
        "IBADET" in combined_norm
        or "CAMI" in combined_norm
        or "MESCIT" in combined_norm
        or "KILISE" in combined_norm
        or "HAVRA" in combined_norm
        or "SINAGOG" in combined_norm
        or str(attrs.get("IbadetTip") or "") != ""
    )

    is_education = (
        "EGITIM" in combined_norm
        or "OKUL" in combined_norm
        or "LİSE" in combined_norm
        or "LISE" in combined_norm
        or "ILKOKUL" in combined_norm
        or "ORTAOKUL" in combined_norm
        or "ANAOKULU" in combined_norm
        or "KRES" in combined_norm
        or "UNIVERSITE" in combined_norm
        or "FAKULTE" in combined_norm
        or "KAMPUS" in combined_norm
        or str(attrs.get("EgitimTesisTip") or "") != ""
    )

    fonk_norm = norm_tr(fonksiyon)
    adi_norm = norm_tr(adi)
    is_health = (
        "SAGLIK" in combined_norm
        or "HASTANE" in combined_norm
        or "SAGLIK TESISI" in combined_norm
        or "DEVLET HASTANESI" in combined_norm
        or "DISPANSER" in combined_norm
        or "POLIKLINIK" in combined_norm
        or "TIP MERKEZI" in combined_norm
        or "AILE SAGLIGI" in combined_norm
        or "AMBULANS" in combined_norm
        or "OCAK" in norm_tokens
        or fonk_norm == "S"
        or adi_norm == "S"
    )

    is_park_green = (
        "PARK" in combined_norm
        or "YESIL" in combined_norm
        or "REKREASYON" in combined_norm
        or "COCUK BAHCESI" in combined_norm
        or "ACIKYESILALAN" in combined_norm
        or "BOTANIK" in combined_norm
        or "MESIRE" in combined_norm
        or str(attrs.get("YesilTip") or "") != ""
    )

    is_forest = (
        "ORMAN" in combined_norm
        or "AGACLANDIR" in combined_norm
        or "AGACLIK" in combined_norm
        or "MAKILIK" in combined_norm
        or "KORULUK" in combined_norm
    )

    is_industrial = (
        "SANAYI" in combined_norm
        or "ENDUSTRI" in combined_norm
        or "KUCUK SANAYI" in combined_norm
        or "KSS" in norm_tokens
        or "KENTSELCALISMA" in combined_norm
        or "ORGANİZE SANAYİ" in combined_norm
        or "ORGANIZE SANAYI" in combined_norm
        or "OSB" in norm_tokens
        or "IMALAT" in combined_norm
        or "ATOLYE" in combined_norm
        or str(attrs.get("CalismaTip") or "") != ""
    )

    is_sports = (
        "SPOR" in combined_norm
        or "STADYUM" in combined_norm
        or "KAPALI SPOR" in combined_norm
        or "HIPODROM" in combined_norm
        or "YUZME" in combined_norm
        or "SAHA" in combined_norm
        or "TENIS" in combined_norm
    )

    is_civic = (
        "BELEDIYE" in combined_norm
        or "KAMU HIZMET" in combined_norm
        or "RESMI KURUM" in combined_norm
        or "IDARI" in combined_norm
        or "HUKUMET" in combined_norm
        or "ADLIYE" in combined_norm
        or "EMNIYET" in combined_norm
        or "POLIS" in combined_norm
        or "JANDARMA" in combined_norm
        or "ITFAIYE" in combined_norm
        or "KAYMAKAMLIK" in combined_norm
        or "VALILIK" in combined_norm
    )

    is_social = (
        "SOSYAL" in combined_norm
        or "KULTUR" in combined_norm
        or "PAZAR" in combined_norm
        or "FUAR" in combined_norm
        or "SERGI" in combined_norm
        or "KUTUPHANE" in combined_norm
        or "SINEMA" in combined_norm
        or "TIYATRO" in combined_norm
        or "MUZE" in combined_norm
        or "YURT" in norm_tokens
        or "OGRENCI YURDU" in combined_norm
    )

    is_agriculture = (
        "TARIM" in combined_norm
        or "ZEYTIN" in combined_norm
        or "BAG" in norm_tokens
        or "BAHCE" in norm_tokens
        or "BAG-BAHCE" in combined_norm
        or "MERA" in combined_norm
        or "SERA" in combined_norm
        or "TARIMSAL" in combined_norm
        or "OTLAK" in combined_norm
        or "CIFTALAN" in combined_norm
    )

    cat_key = "other"

    if is_water:
        cat_key = "water"
    elif is_cemetery:
        cat_key = "cemetery"
    elif is_military:
        cat_key = "military_restricted"
    elif is_tech_infra:
        cat_key = "technical_infra"
    elif is_storage:
        cat_key = "storage_wholesale"
    elif is_square:
        cat_key = "square_plaza"
    elif is_fuel_station:
        cat_key = "fuel_station"
    elif is_parking:
        cat_key = "parking"
    elif is_mixed_use:
        cat_key = "mixed_use"
    elif is_worship:
        cat_key = "worship"
    elif is_education:
        cat_key = "education"
    elif is_health:
        cat_key = "health"
    elif is_park_green:
        cat_key = "park_green"
    elif is_forest:
        cat_key = "forest"
    elif is_tourism:
        cat_key = "tourism"
    elif is_commerce:
        cat_key = "commercial"
    elif is_industrial:
        cat_key = "industrial"
    elif is_sports:
        cat_key = "sports"
    elif is_civic:
        cat_key = "civic"
    elif is_social:
        cat_key = "social_cultural"
    elif is_agriculture:
        cat_key = "agriculture"
    elif is_residential:
        # Residential Density Sub-Tiers: CHECK 'COK YUKSEK' BEFORE 'YUKSEK'!
        mevcut_y = norm_tr(attrs.get("MevcutKonutYogunluk") or "")
        gelisme_y = norm_tr(attrs.get("GelismeKonutAlaniYogunluk") or "")
        yogunluk_deg = str(attrs.get("YogunlukDeger") or "").strip()
        y_text = f"{mevcut_y} {gelisme_y} {yogunluk_deg} {combined_norm}".strip()

        if "COK YUKSEK" in y_text or ">600" in y_text or ">400" in y_text:
            cat_key = "residential_very_high"
        elif "YUKSEK" in y_text or "301-600" in y_text or "251-400" in y_text:
            cat_key = "residential_high"
        elif "ORTA" in y_text or "151-300" in y_text or "121-250" in y_text:
            cat_key = "residential_medium"
        elif "DUSUK" in y_text or "51-150" in y_text or "51-120" in y_text:
            cat_key = "residential_low"
        elif "SEYREK" in y_text or "<50" in y_text:
            cat_key = "residential_sparse"
        else:
            cat_key = "residential_medium"  # default mid-tier

    # 4. Fetch base default profile
    profile = DEFAULT_STATUTORY_RULES.get(cat_key, DEFAULT_STATUTORY_RULES["other"])
    out = profile.to_dict()
    out["mpyy_type"] = mpyy_tur or cat_key
    out["status_kind"] = None
    raw_label = str(
        attrs.get("fonksiyon")
        or attrs.get("FONKSIYON")
        or attrs.get("mpyy_tur")
        or attrs.get("MPYY_TUR")
        or attrs.get("KULLANIM")
        or attrs.get("kullanim")
        or attrs.get("Adi")
        or attrs.get("ADI")
        or attrs.get("NAME")
        or layer_name
        or ""
    ).strip()
    out["raw_label"] = raw_label

    # 5. Apply explicit plan attributes (Override statutory defaults where given in data)
    def _parse_float(v: Any) -> Optional[float]:
        if v is None or v == "":
            return None
        try:
            val = float(str(v).replace(",", "."))
            return val if val > 0.0 else None
        except (ValueError, TypeError):
            return None

    # Explicit TAKS
    exp_taks = _parse_float(attrs.get("Taks") or attrs.get("TAKS"))
    if exp_taks is not None:
        out["taks"] = min(0.80, exp_taks)

    # Explicit KAKS / Emsal
    exp_kaks = _parse_float(attrs.get("EmsalKaks") or attrs.get("Emsal") or attrs.get("KAKS") or attrs.get("EMSAL"))
    if exp_kaks is not None:
        out["kaks"] = exp_kaks

    # Explicit Floors (Kat Adedi)
    exp_floors = _parse_float(attrs.get("KatAdedi") or attrs.get("KAT_ADEDI") or attrs.get("KAT"))
    if exp_floors is not None:
        f_int = max(1, int(round(exp_floors)))
        out["floors"] = f_int
        out["height_m"] = round(out["ground_floor_h"] + max(0, f_int - 1) * out["upper_floor_h"], 2)

    # Explicit Height (YapiYuksekligi / Hmaks / Yençok)
    exp_h = _parse_float(attrs.get("YapiYuksekligi") or attrs.get("HMAKS") or attrs.get("YENCOK"))
    if exp_h is not None:
        out["height_m"] = exp_h
        f_calc = max(1, int(round((exp_h - out["ground_floor_h"]) / max(1.0, out["upper_floor_h"]))) + 1)
        if exp_floors is None:
            out["floors"] = f_calc

    # 6. Apply rules_override if specified by user/caller
    if rules_override and isinstance(rules_override, dict):
        # Category specific overrides
        cat_overrides = rules_override.get(cat_key) or rules_override.get("categories", {}).get(cat_key)
        if hasattr(cat_overrides, "to_dict"):
            cat_overrides = cat_overrides.to_dict()
        if isinstance(cat_overrides, dict):
            for k, v in cat_overrides.items():
                if k in out and v is not None:
                    out[k] = v

        # Density matrix overrides
        dens_matrix = rules_override.get("density_matrix")
        if isinstance(dens_matrix, dict) and cat_key in dens_matrix:
            dm = dens_matrix[cat_key]
            if hasattr(dm, "to_dict"):
                dm = dm.to_dict()
            if isinstance(dm, dict):
                for k in ("floors", "taks", "kaks", "height_m", "roof_type"):
                    if k in dm and dm[k] is not None:
                        out[k] = dm[k]

    # 7. Facade style (Gelişme konut vs statutory category)
    is_gelisme = (
        "GELISME" in combined_norm
        or "GELISMEKONUT" in combined_norm
        or str(attrs.get("GelismeKonutAlaniYogunluk") or "").strip() != ""
    )
    if cat_key.startswith("residential_") and is_gelisme:
        out["facade_style"] = "residential_dev"
    else:
        out["facade_style"] = cat_key

    return out
