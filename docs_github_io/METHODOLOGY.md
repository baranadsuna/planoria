# Planoria Methodology & Mathematical Framework

**Author**: Baran Adsuna (Dokuz Eylül University, Department of Urban and Regional Planning)  
**Standard Coordinate Reference System**: EPSG:5253 (TUREF / TM30)  
**Target Platform**: QGIS 3.22–4.99 (Qt5 / Qt6) & 60+ FPS Three.js WebGL Studio  

---

## 1. Architectural & Climatological Overview

Planoria generates deterministic 3D urban massing, volumetric zoning envelopes, and procedural road infrastructure directly from Turkish Master Development Plans (Nazım İmar Planı - NİP / Uygulama İmar Planı - UİP), while integrating real building footprints and empirical urban microclimate analytics. The methodology bridges statutory spatial definitions (Mekânsal Planlar Yapım Yönetmeliği - MPYY and Planlı Alanlar İmar Yönetmeliği - PAİY) with real-time computational feasibility, urban climatology, and procedural architectural massing.

![Planoria Logo](assets/logo_256.png)

---

## 2. Mathematical & Statutory Formulations

### 2.1. Floor Area Ratio (KAKS / FAR) and Coverage (TAKS)

The building coverage ratio ($\text{TAKS}$) and floor area ratio ($\text{KAKS}$) define the statutory utilization limits of urban parcels:

$$\text{TAKS} = \frac{A_{\text{footprint}}}{A_{\text{parcel}}} \le \text{TAKS}_{\text{max}}$$

$$\text{KAKS} = \frac{\sum_{i=1}^{N_{\text{floors}}} A_{\text{GFA}, i}}{A_{\text{parcel}}} \le \text{KAKS}_{\text{max}}$$

For typical multi-storey residential and commercial typology:
$$A_{\text{GFA}} = A_{\text{footprint}} \times N_{\text{floors}}$$

### 2.2. PAİY Article 9 Road-Width Height Caps

Pursuant to Article 9 of the Turkish Planned Areas Zoning Regulation (PAİY), building heights on zoning parcels cannot exceed statutory maximums determined by the width of the fronting roadway ($W_{\text{road}}$):

$$H_{\text{max}} = f(W_{\text{road}}) = \begin{cases}
6.50\text{ m } (2\text{ storeys}), & W_{\text{road}} < 7.00\text{ m} \\
9.50\text{ m } (3\text{ storeys}), & 7.00\text{ m} \le W_{\text{road}} < 10.00\text{ m} \\
12.50\text{ m } (4\text{ storeys}), & 10.00\text{ m} \le W_{\text{road}} < 12.00\text{ m} \\
15.50\text{ m } (5\text{ storeys}), & 12.00\text{ m} \le W_{\text{road}} < 15.00\text{ m} \\
18.50\text{ m } (6\text{ storeys}), & 15.00\text{ m} \le W_{\text{road}} < 20.00\text{ m} \\
24.50\text{ m } (8\text{ storeys}), & 20.00\text{ m} \le W_{\text{road}} < 25.00\text{ m} \\
H_{\text{custom}}, & W_{\text{road}} \ge 25.00\text{ m}
\end{cases}$$

### 2.3. PAİY Article 23 Setback Envelopes

Setback envelopes are computed via morphological inward polygon buffering ($\text{buf}_{-d}$):
$$P_{\text{envelope}} = P_{\text{parcel}} \ominus d_{\text{setback}}$$
where:
$$d_{\text{front}} = 5.00\text{ m}, \quad d_{\text{side}} = 3.00\text{ m}$$

### 2.4. Demographics & MPYY Annex-2 Active Green Standard

Estimated residential dwelling units ($U$) and plan population ($P_{\text{plan}}$) are derived from residential gross floor area ($A_{\text{GFA, res}}$):

$$U = \left\lfloor \frac{A_{\text{GFA, res}}}{120.0\text{ m}^2} \right\rfloor$$

$$P_{\text{plan}} = U \times 3.20 \text{ persons/dwelling}$$

Under MPYY Annex-2, active green space per person ($G_{\text{capita}}$) must satisfy:

$$G_{\text{capita}} = \frac{A_{\text{green}}}{P_{\text{plan}}} \ge 10.00\text{ m}^2/\text{person}$$

---

## 3. Microclimate & Urban Morphology Formulations

### 3.1. Urban Heat Island (UHI) Vulnerability Index

Following the energetic balance principles of Oke (1982) and the Local Climate Zones (LCZ) framework of Stewart & Oke (2012), microclimatic vulnerability integrates urban geometry and surface cover:

$$\text{UHI}_{\text{index}} = 100 \times \left[ 0.40 \cdot (1 - \text{SVF}) + 0.35 \cdot \text{TAKS} + 0.25 \cdot \min\left(1.0, \frac{d_{\text{park}}}{250.0\text{ m}}\right) \right]$$

When real land surface temperature ($\text{LST}$) or $\text{NDVI}$ rasters are supplied, the index blends satellite radiometric readings with geometric morphology ($50\%$ empirical raster $+ 50\%$ geometric index).

### 3.2. Sky View Factor (SVF) & 360° Viewshed Openness

For each building centroid at mid-height ($H_i / 2$), 16 radial azimuth sightlines ($\Delta\theta = 22.5^\circ$) are evaluated up to a search radius $R = 180\text{ m}$. For each ray $k$, the maximum obstruction horizon elevation angle $\alpha_k$ is computed:

$$\alpha_k = \max_{j} \left( \arctan\left( \frac{\max(0, H_j - 0.5 \cdot H_i)}{d_{ij}} \right) \right)$$

$$\text{SVF} = \frac{1}{16} \sum_{k=1}^{16} \cos^2(\alpha_k)$$

$$\text{View Openness} = \frac{100}{16} \sum_{k=1}^{16} \mathbb{I}(\alpha_k < 18^\circ)$$

### 3.3. Directional Wind Blockage & Frontal Area Ratio ($\lambda_f$)

Frontal area perpendicular to the meteorological wind azimuth ($\theta_{\text{wind}}$) determines wind impedance:

$$A_f = (|w \sin\alpha| + |d \cos\alpha|) \cdot H$$

$$\lambda_f = \frac{A_f}{\max(25.0, A_{\text{lot}})}$$

---

## 4. Visual Interface & Workflow

![Planoria Dock Widget](assets/gui_dock_en.png)

![Planoria Web Studio 3D Scene](assets/web3d_preview.png)

---

## 5. Academic References (Verified DOIs)

1. Parish, Y. I. H., & Müller, P. (2001). *Procedural modeling of cities*. ACM SIGGRAPH 2001.  
   DOI: [10.1145/383259.383292](https://doi.org/10.1145/383259.383292)
2. Müller, P., Wonka, P., Haegler, S., Ulmer, A., & Van Gool, L. (2006). *Procedural modeling of buildings*. ACM TOG.  
   DOI: [10.1145/1141911.1141931](https://doi.org/10.1145/1141911.1141931)
3. Kelly, G., & Wonka, P. (2008). *Interactive architectural modeling with procedural extrusions*. Computer Graphics Forum.  
   DOI: [10.1007/978-3-540-87395-2_2](https://doi.org/10.1007/978-3-540-87395-2_2)
4. Biljecki, F., Stoter, J., Ledoux, H., Zlatanova, S., & Çöltekin, A. (2015). *Applications of 3D city models: State of the art review*. ISPRS IJGI.  
   DOI: [10.3390/ijgi4042842](https://doi.org/10.3390/ijgi4042842)
5. Brasebin, M., Perret, J., Mustière, S., & Weber, C. (2016). *A generic 3D data structure for urban planning regulation modeling*. CEUS.  
   DOI: [10.1016/j.compenvurbsys.2016.04.005](https://doi.org/10.1016/j.compenvurbsys.2016.04.005)
6. Virtanen, J. P., Hyyppä, H., Kalliakov, A., & Biljecki, F. (2017). *Intelligent 3D city model for urban planning and public engagement*. CEUS.  
   DOI: [10.1016/j.compenvurbsys.2017.01.001](https://doi.org/10.1016/j.compenvurbsys.2017.01.001)
7. Stewart, I. D., & Oke, T. R. (2012). *Local Climate Zones for Urban Temperature Studies*. Bulletin of the American Meteorological Society.  
   DOI: [10.1175/BAMS-D-11-00019.1](https://doi.org/10.1175/BAMS-D-11-00019.1)
8. Oke, T. R. (1982). *The energetic basis of the urban heat island*. Quarterly Journal of the Royal Meteorological Society.  
   DOI: [10.1002/qj.49710845502](https://doi.org/10.1002/qj.49710845502)
