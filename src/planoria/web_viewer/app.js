/**
 * Planoria 3D Studio - Application Entry Point
 * 100% Offline, Zero external CDN dependencies.
 * Full integration of Geometry Builder, Orbit, Avatar, Drone & Export Systems.
 */

import * as THREE from './vendor/three.module.min.js';
import { CityGeometryBuilder, unwrapPolygonParts, cleanRing } from './geometry_builder.js';
import { OrbitController, AvatarController, AvatarLocalLifeManager, DroneDirector, ExportStudio } from './avatar_drone.js';
import { preloadPlanoriaAssets } from './glb_loader.js';

// --- THEME DEFINITIONS (Synced 1:1 with themes.py) ---
export const THEMES = {
  swiss_architectural: {
    id: 'swiss_architectural',
    name: 'Swiss Architectural Maquette',
    name_tr: 'İsviçre Mimari Maket',
    is_dark: false,
    bg: '#f3f5f8',
    fog: '#e8ecf2',
    plinth: '#e2e6ed',
    ground: '#ebeef4',
    grid: '#d4dbe4',
    ambient: '#ffffff',
    sun: '#fffdf8',
    sun_intensity: 1.65
  },
  obsidian_studio: {
    id: 'obsidian_studio',
    name: 'Obsidian CAD Studio',
    name_tr: 'Obsidyen CAD Stüdyo',
    is_dark: true,
    bg: '#0c1118',
    fog: '#090d13',
    plinth: '#151c27',
    ground: '#101620',
    grid: '#1d2737',
    ambient: '#b8c4d4',
    sun: '#ffffff',
    sun_intensity: 1.4
  },
  nordic_blueprint: {
    id: 'nordic_blueprint',
    name: 'Nordic Blueprint',
    name_tr: 'Nordik Mavi Plan',
    is_dark: false,
    bg: '#edf2f7',
    fog: '#e2e8f0',
    plinth: '#cbd5e1',
    ground: '#e6edf5',
    grid: '#bfdbfe',
    ambient: '#f8fafc',
    sun: '#ffffff',
    sun_intensity: 1.6
  },
  editorial_paper: {
    id: 'editorial_paper',
    name: 'Editorial Sandstone & Paper',
    name_tr: 'Editoryal Kağıt ve Kumtaşı',
    is_dark: false,
    bg: '#faf7f2',
    fog: '#f0ede6',
    plinth: '#e6e1d8',
    ground: '#f5f1ea',
    grid: '#ded6c9',
    ambient: '#fffdf9',
    sun: '#fff6e5',
    sun_intensity: 1.7
  },
  mediterranean_atlas: {
    id: 'mediterranean_atlas',
    name: 'Mediterranean Sun & Terracotta',
    name_tr: 'Akdeniz Güneşi ve Terakota',
    is_dark: false,
    bg: '#f9f7f4',
    fog: '#f0ede6',
    plinth: '#e8e1d5',
    ground: '#f3eee5',
    grid: '#dfd5c4',
    ambient: '#fffcf7',
    sun: '#fff4de',
    sun_intensity: 1.75
  },
  monochrome_maquette: {
    id: 'monochrome_maquette',
    name: 'Monochrome Foamcore Maquette',
    name_tr: 'Monokrom Köpük Maket',
    is_dark: false,
    bg: '#f8f9fa',
    fog: '#e9ecef',
    plinth: '#dee2e6',
    ground: '#f1f3f5',
    grid: '#ced4da',
    ambient: '#ffffff',
    sun: '#ffffff',
    sun_intensity: 1.55
  }
};

// --- MULTI-LANGUAGE DICTIONARY (100% English Default + 1-Click TR Switcher) ---
const I18N = {
  en: {
    brand_title: 'Planoria 3D Studio',
    mode_realistic: 'Realistic',
    mode_zoning: 'Functions (MPYY)',
    mode_heatmap: 'Heatmap',
    mode_monochrome: 'Monochrome',
    mode_uhi: '🔥 UHI',
    mode_wind: '💨 Wind',
    mode_viewshed: '👁 Viewshed',
    mode_height_grad: '📈 Height Δ',
    mode_solar: '☀️ Solar',
    fit_plan: 'Fit Plan',
    envelopes: 'Envelopes',
    traffic_prefix: 'Traffic: ',
    btn_sun_panel: 'Sun & Env',
    btn_measure: 'Measure',
    sheet_png: 'Sheet PNG',
    sun_panel_title: '☀️ Sun & Environmental Screening',
    sun_time_label: 'Time of Day:',
    season_label: 'Season Preset:',
    flood_label: 'Flood Screening:',
    show_solar_map: 'Show Solar Hours Map',
    whatif_title: 'Live What-If Floor Rescale',
    whatif_reset: 'Reset',
    measure_click_1: 'Click 1st point on 3D scene...',
    measure_click_2: 'Click 2nd point on 3D scene...',
    layers_title: 'Layers & Visibility',
    cat_section_title: 'Land-Use Filter (Solo / Toggle)',
    sys_section_title: 'Scene Layers',
    show_all: 'Show All',
    cat_residential: 'Residential Zones',
    cat_commercial: 'Commercial & Retail',
    cat_mixed_use: 'Mixed-Use (Commercial + Res.)',
    cat_education: 'Education / Schools',
    cat_worship: 'Worship / Mosques',
    cat_green: 'Parks & Green Areas',
    cat_industrial: 'Industrial & Storage',
    cat_storage_wholesale: 'Storage & Wholesale',
    cat_agriculture: 'Agriculture & Orchards',
    cat_forest: 'Forest & Woodland',
    cat_health_civic: 'Health & Civic',
    cat_health: 'Health / Hospitals',
    cat_civic: 'Civic & Municipal',
    cat_fuel_station: 'Fuel & Service Stations',
    cat_social_sports: 'Social & Sports',
    cat_tourism: 'Tourism Facilities',
    cat_parking: 'Parking & Transport',
    cat_technical_infra: 'Technical Infrastructure',
    cat_cemetery: 'Cemetery Areas',
    cat_water: 'Water & Streams',
    cat_square_plaza: 'Urban Squares & Plazas',
    cat_military_restricted: 'Restricted & Security',
    inspector_title: 'Feature Inspector',
    inspector_empty: 'Double-click or click on any building, parcel, or road segment to inspect statutory zoning parameters.',
    nav_orbit: 'Orbit',
    nav_avatar: 'Avatar (WASD)',
    nav_drone: 'Drone Tour',
    play_tour: '▶ Play Tour',
    pause_tour: '❚❚ Pause',
    snapshot: 'Snapshot',
    record_60fps: 'Record 60 FPS',
    recording: 'Recording...',
    kpi_title: 'Urban Feasibility & MPYY Ek-2',
    analytics_title: 'Microclimate & Urban Morphology',
    layer_plinth: 'Ground Plinth',
    layer_parcels: 'Parcels (All)',
    layer_roads: 'Roads & Sidewalks',
    layer_buildings: 'Buildings (All)',
    layer_envelopes: 'Zoning Envelopes',
    layer_props: 'Street Props & Lamps',
    layer_traffic: 'Living Traffic',
    layer_boundaries: 'Plan Boundaries',
    kpi_parcels: 'Parcels Count',
    kpi_buildings: 'Buildings Count',
    kpi_total_area: 'Total Plan Area',
    kpi_built_footprint: 'Built Footprint',
    kpi_avg_taks: 'Avg TAKS',
    kpi_total_gfa: 'Total GFA (Emsal)',
    kpi_avg_kaks: 'Avg KAKS (FAR)',
    kpi_units: 'Est. Housing Units',
    kpi_population: 'Est. Population',
    kpi_parking: 'Required Parking',
    kpi_green: 'Green Area',
    kpi_green_capita: 'Green / Capita',
    camera_studio: 'Camera / AI',
    camera_dock: 'AI Render Studio',
    quality_fast: 'Fast',
    quality_balanced: 'Balanced',
    quality_ultra: 'Ultra',
    atmo_day: '☀️ Day',
    atmo_golden: '🌅 Golden',
    atmo_night: '🌙 Night',
    minimap_title: '🗺️ Plan Minimap',
    vf_title: 'CAMERA STUDIO',
    vf_focal: 'Focal Lens:',
    vf_res: 'Resolution:',
    vf_mood: 'Atmosphere:',
    vf_shutter: 'Capture & Render',
    rm_title: '✨ Camera Studio & AI Photorealistic Render',
    rm_subtitle: 'Architectural Presentation & Multi-Engine Visualization',
    rm_enhancer_title: 'Studio Post-Production',
    rm_ai_title: 'Real AI Photorealize Engine',
    btn_enhancer: 'Offline Studio Enhancer (Instant)',
    btn_orig: 'Show Original Viewport',
    ai_prompt: 'Scene-Grounded Visualization Prompt:',
    ai_neg_prompt: 'Negative Prompt:',
    ai_settings_toggle: 'Advanced AI Engine ▸',
    ai_settings_toggle_collapsed: 'Advanced AI Engine ▸',
    ai_settings_toggle_expanded: 'Advanced AI Engine ▾',
    ai_free_pill: '⚡ Built-in Free AI (1-Click, No API Key Required)',
    ai_provider: 'AI Provider:',
    ai_key: 'API Key:',
    ai_endpoint: 'Endpoint URL (Optional):',
    ai_strength: 'Denoising Strength:',
    btn_ai_render: 'AI Photorealize Render',
    btn_export_ai: 'Copy Prompt + Save PNG',
    btn_download_render: 'Download Presentation PNG',
    badge_before: '3D Viewport',
    badge_after_enhanced: 'Studio Enhanced',
    badge_after_ai: 'AI Photorealized',
    rendering_ai_status: 'Rendering photorealistic AI view...',
    offline_fallback_status: 'Offline Mode: Studio Enhancer Applied',
    prompt_copied: 'Prompt copied to clipboard & image downloaded! Ready for any external AI generator.'
  },
  tr: {
    brand_title: 'Planoria 3B Stüdyo',
    mode_realistic: 'Gerçekçi',
    mode_zoning: 'Bina Fonksiyonları',
    mode_heatmap: 'Yükseklik Haritası',
    mode_monochrome: 'Monokrom',
    mode_uhi: '🔥 UHI',
    mode_wind: '💨 Rüzgar',
    mode_viewshed: '👁 Görüş Alanı',
    mode_height_grad: '📈 Yükseklik Δ',
    mode_solar: '☀️ Güneş',
    fit_plan: 'Plana Odakla',
    envelopes: 'Yapılaşma Zarfları',
    traffic_prefix: 'Trafik: ',
    btn_sun_panel: 'Güneş & Çevre',
    btn_measure: 'Ölçüm',
    sheet_png: 'Pafta PNG',
    sun_panel_title: '☀️ Güneş ve Çevresel Tarama',
    sun_time_label: 'Günün Saati:',
    season_label: 'Mevsim Ön-ayarı:',
    flood_label: 'Taşkın Taraması:',
    show_solar_map: 'Güneşlenme Haritasını Göster',
    whatif_title: 'Canlı Kat Simülasyonu',
    whatif_reset: 'Sıfırla',
    measure_click_1: '3B sahnede 1. noktaya tıklayın...',
    measure_click_2: '3B sahnede 2. noktaya tıklayın...',
    layers_title: 'Katmanlar ve Görünürlük',
    cat_section_title: 'Arazi Kullanım Filtresi (Yalnız / Aç-Kapa)',
    sys_section_title: 'Sahne Katmanları',
    show_all: 'Tümünü Göster',
    cat_residential: 'Konut Alanları',
    cat_commercial: 'Ticaret ve Perakende',
    cat_mixed_use: 'Karma Kullanım',
    cat_education: 'Eğitim Tesisleri (Okul)',
    cat_worship: 'İbadet Tesisleri (Cami)',
    cat_green: 'Park ve Yeşil Alanlar',
    cat_industrial: 'Sanayi ve Depolama',
    cat_storage_wholesale: 'Depolama ve Toptan Ticaret',
    cat_agriculture: 'Tarım ve Bahçe Alanları',
    cat_forest: 'Orman Alanları',
    cat_health_civic: 'Sağlık ve Resmi Tesisler',
    cat_health: 'Sağlık Tesisleri',
    cat_civic: 'Resmi ve Belediye Alanları',
    cat_fuel_station: 'Akaryakıt İstasyonları',
    cat_social_sports: 'Sosyal ve Spor Tesisleri',
    cat_tourism: 'Turizm Tesisleri',
    cat_parking: 'Otopark ve Ulaşım',
    cat_technical_infra: 'Teknik Altyapı',
    cat_cemetery: 'Mezarlık Alanları',
    cat_water: 'Su ve Dere Yatakları',
    cat_square_plaza: 'Meydanlar ve Açık Alanlar',
    cat_military_restricted: 'Askeri ve Güvenlik Bölgesi',
    inspector_title: 'Öznitelik Müfettişi',
    inspector_empty: 'Mevzuata uygun imar parametrelerini denetlemek için herhangi bir yapı, parsel veya yol nesnesine tıklayın.',
    nav_orbit: 'Yörünge',
    nav_avatar: 'Avatar (WASD)',
    nav_drone: 'Drone Turu',
    play_tour: '▶ Turu Başlat',
    pause_tour: '❚❚ Duraklat',
    snapshot: 'Ekran Görüntüsü',
    record_60fps: '60 FPS Kayıt',
    recording: 'Kaydediliyor...',
    kpi_title: 'Kentsel Fizibilite ve MPYY Ek-2',
    analytics_title: 'Mikroklima ve Kentsel Morfoloji',
    layer_plinth: 'Zemin Kaidesi',
    layer_parcels: 'İmar Parselleri (Tümü)',
    layer_roads: 'Yol Ağı ve Kaldırımlar',
    layer_buildings: 'Yapılar (Tümü)',
    layer_envelopes: 'Yapılaşma Zarfları',
    layer_props: 'Sokak Donatısı ve Aydınlatma',
    layer_traffic: 'Canlı Şehir Trafiği',
    layer_boundaries: 'Plan Sınırları',
    kpi_parcels: 'Parsel Sayısı',
    kpi_buildings: 'Bina Sayısı',
    kpi_total_area: 'Toplam Plan Alanı',
    kpi_built_footprint: 'Taban Oturumu',
    kpi_avg_taks: 'Ortalama TAKS',
    kpi_total_gfa: 'Toplam İnşaat (Emsal)',
    kpi_avg_kaks: 'Ortalama KAKS',
    kpi_units: 'Öngörülen Konut',
    kpi_population: 'Öngörülen Nüfus',
    kpi_parking: 'Otopark İhtiyacı',
    kpi_green: 'Yeşil Alan',
    kpi_green_capita: 'Kişi Başına Yeşil',
    camera_studio: 'Kamera / AI',
    camera_dock: 'AI Render Stüdyo',
    quality_fast: 'Hızlı',
    quality_balanced: 'Dengeli',
    quality_ultra: 'Ultra',
    atmo_day: '☀️ Gündüz',
    atmo_golden: '🌅 Gün Batımı',
    atmo_night: '🌙 Gece',
    minimap_title: '🗺️ Plan Minimap',
    vf_title: 'KAMERA STÜDYOSU',
    vf_focal: 'Odak Uzaklığı:',
    vf_res: 'Çözünürlük:',
    vf_mood: 'Atmosfer:',
    vf_shutter: 'Yakala ve Renderla',
    rm_title: '✨ Kamera Stüdyosu ve Fotogerçekçi AI Render',
    rm_subtitle: 'Mimari Sunum ve Çoklu-Motor Görselleştirme',
    rm_enhancer_title: 'Stüdyo Post-Prodüksiyon',
    rm_ai_title: 'Gerçek AI Fotogerçekleştirme Motoru',
    btn_enhancer: 'Çevrimdışı Stüdyo İyileştirici (Anında)',
    btn_orig: 'Orijinal Sahneyi Göster',
    ai_prompt: 'Sahneye Dayalı Mimari İstem (Prompt):',
    ai_neg_prompt: 'Negatif İstem:',
    ai_settings_toggle: 'Gelişmiş AI Motoru ▸',
    ai_settings_toggle_collapsed: 'Gelişmiş AI Motoru ▸',
    ai_settings_toggle_expanded: 'Gelişmiş AI Motoru ▾',
    ai_free_pill: '⚡ Yerleşik Ücretsiz AI (Tek Tık, API Anahtarı Gerekmez)',
    ai_provider: 'AI Sağlayıcı:',
    ai_key: 'API Anahtarı:',
    ai_endpoint: 'Uç Nokta URL (İsteğe Bağlı):',
    ai_strength: 'Gürültü Giderme (Denoise):',
    btn_ai_render: 'AI Fotogerçekleştir Render',
    btn_export_ai: 'İstemi Kopyala + PNG Kaydet',
    btn_download_render: 'Sunum PNG İndir',
    badge_before: '3B Görünüm',
    badge_after_enhanced: 'Stüdyo İyileştirilmiş',
    badge_after_ai: 'AI Fotogerçekçi',
    rendering_ai_status: 'Fotogerçekçi AI görünümü oluşturuluyor...',
    offline_fallback_status: 'Çevrimdışı Mod: Stüdyo İyileştirici Uygulandı',
    prompt_copied: 'İstem panoya kopyalandı ve kaynak görsel indirildi! Harici AI araçları için hazır.'
  }
};

class PlanoriaApp {
  constructor() {
    this.currentLang = 'en';
    this.currentThemeId = 'swiss_architectural';
    this.trafficMultipliers = [1, 2, 5, 10, 0];
    this.trafficState = 1; // 2x default traffic (cycles 1x -> 2x -> 5x -> 10x -> 0x)
    this.envelopesActive = false;
    this.activeNavMode = 'orbit';
    this.activeDisplayMode = 'realistic';
    this.activeSolo = null;
    this.categoryVisibility = {};

    // v2.1 Graphics Quality, Atmosphere & Camera Studio state
    this.currentQuality = 'balanced';
    this.currentAtmosphere = 'day';
    this.capturedSnapshot = null;
    this.enhancedSnapshot = null;
    this.aiRenderSnapshot = null;
    this.minimapCanvas = null;
    this.minimapCtx = null;
    this.minimapLastUpdate = 0;

    // v1.2 Studio Cockpit Additions:
    this.sunHour = 13.5;
    this.solarDeclination = 23.44; // Jun 21 summer solstice default
    this.floodLevel = 0.0;
    this.isMeasuring = false;
    this.measureP1 = null;
    this.measureP2 = null;
    this.selectedBuilding = null;
    this.buildingFloorOverrides = new Map();

    this.initWebGL();
    this.initControllers();
    this.bindUI();
    this.loadSceneData();
    this.startLoop();
  }

  // --- 1. WEBGL SETUP ---
  initWebGL() {
    this.canvas = document.getElementById('webgl-canvas');
    // Enable logarithmicDepthBuffer to eliminate Z-fighting completely across deep spatial scenes
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
      alpha: false
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 3000);
    this.camera.position.set(120, 90, 160);

    // Lights
    this.ambientLight = new THREE.HemisphereLight('#ffffff', '#22262a', 1.0);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight('#ffffff', 1.4);
    this.sunLight.position.set(150, 250, 100);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 800;
    const shadowD = 250;
    this.sunLight.shadow.camera.left = -shadowD;
    this.sunLight.shadow.camera.right = shadowD;
    this.sunLight.shadow.camera.top = shadowD;
    this.sunLight.shadow.camera.bottom = -shadowD;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Fog
    this.scene.fog = new THREE.FogExp2('#0f1115', 0.0012);

    // City Builder
    this.builder = new CityGeometryBuilder(this.scene);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  // --- 2. CONTROLLERS SETUP ---
  initControllers() {
    // Dynamic bilinear terrain sampler callback for seamless ground tracking
    const getTerrainH = (x, z) => this.builder.sampleTerrainHeight(x, z);

    // Silky Damped Orbit Controller with Cities: Skylines WASD & middle-mouse panning
    this.orbitController = new OrbitController(this.camera, this.canvas, getTerrainH);
    this.orbitController.onDoubleClick = e => this.handleRaycast(e, true);

    // Articulated Humanoid Mannequin Avatar & Bicycle Controller
    // On startup, Orbit Mode is active — AvatarController starts DISABLED & HIDDEN
    this.avatarController = new AvatarController(this.camera, this.scene, this.canvas, getTerrainH);

    // Avatar-Mode Local Living Bubble (20 Articulated Pedestrians + 10 Interactive Braking Cars)
    this.localLifeManager = new AvatarLocalLifeManager(this.scene, getTerrainH);

    // Drone Director with scenic tours
    this.droneDirector = new DroneDirector(this.camera, getTerrainH);
    this.droneDirector.onProgress = p => {
      const bar = document.getElementById('tour-progress-bar');
      if (bar) bar.style.width = `${p * 100}%`;
    };
    this.droneDirector.onComplete = () => {
      const btn = document.getElementById('btn-drone-play');
      if (btn) {
        btn.textContent = this.currentLang === 'en' ? '▶ Play Tour' : '▶ Turu Başlat';
        btn.classList.remove('playing');
      }
      this.setNavMode('orbit');
    };

    // Export Studio
    this.exportStudio = new ExportStudio(this.renderer);
    this.renderer.scene = this.scene;
    this.renderer.camera = this.camera;

    // Raycasting
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.canvas.addEventListener('click', e => this.handleRaycast(e, false));
  }

  // --- 3. SCENE DATA LOADING ---
  async loadSceneData() {
    let data = null;

    if (window.PLANORIA_SCENE_DATA) {
      data = window.PLANORIA_SCENE_DATA;
    } else if (window.IMAR_SCENE_DATA) {
      data = window.IMAR_SCENE_DATA;
    } else {
      try {
        const resp = await fetch('scene_data.json');
        if (resp.ok) {
          data = await resp.json();
        }
      } catch (err) {
        console.log('No local scene_data.json found, checking window payload');
      }
    }

    if (!data) {
      // Clean fallback blueprint scene data (Zero hallucination: standard unit test bounds)
      data = {
        meta: {
          plugin: "Planoria 3D Studio",
          version: "1.0.0",
          crs: "EPSG:5253",
          origin_easting: 500000.0,
          origin_northing: 4200000.0,
          bounds_local: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 }
        },
        kpis: {
          parcel_count: 0,
          building_count: 0,
          total_plan_area_m2: 0,
          avg_taks: 0,
          avg_kaks: 0,
          green_per_capita_m2: 0,
          mpyy_ek2_green_target_m2: 10.0
        },
        analytics: {
          mean_uhi: 28.4,
          max_uhi: 76.2,
          mean_wind_blockage: 34.0,
          wind_dir_deg: 45.0,
          wind_speed_ms: 4.2,
          mean_svf: 0.68,
          mean_view_openness_pct: 72.0,
          rising_count: 0,
          dropping_count: 0,
          weather_source: "Offline Default"
        },
        parcels: [],
        buildings: [],
        roads: { carriageways: [], sidewalks: [], centerlines: [] }
      };
    }

    this.sceneData = data;
    this.applyTheme(data.theme?.id || 'swiss_architectural');

    // Hard watchdog: never allow the loading splash to hang at 85%
    const loadWatchdog = setTimeout(() => {
      console.warn('[Planoria] Loading watchdog triggered — forcing splash dismissal');
      this.finishLoading();
    }, 18000);

    try {
      // Preload Blender GLB 2.0 assets before building the 3D scene
      this.updateLoadingProgress(8, 'Loading Blender 3D Models...');
      await preloadPlanoriaAssets('assets/models/');
      this.avatarController?.upgradeWithGlbAssets?.();
      this.localLifeManager?.upgradeWithGlbAssets?.();

      await this.builder.build(data, THEMES[this.currentThemeId], (pct, stage) => {
        this.updateLoadingProgress(pct, stage);
      });
      this.builder.applyTheme(THEMES[this.currentThemeId]);

      // Setup bounds for camera, drone tours & avatar spawn
      const coreBounds = this.computeEffectiveBounds(null);
      const center = new THREE.Vector3((coreBounds.minX + coreBounds.maxX) / 2, 0, (coreBounds.minZ + coreBounds.maxZ) / 2);

      this.fitCameraToBounds(coreBounds, true);
      this.droneDirector.buildTours(center, coreBounds, data.roads?.centerlines || []);

      // Pass building colliders & road centerlines to AvatarController and LocalLifeManager
      const colliders = this.builder.getBuildingColliders ? this.builder.getBuildingColliders() : [];
      this.avatarController.setColliders(colliders);
      this.localLifeManager.setColliders(colliders);
      this.localLifeManager.setRoads(data.roads?.centerlines || []);

      // Spawn avatar safely on open street / road centerline with exact DEM elevation
      this.avatarController.spawnSafeNear(center.x, center.z, data.roads?.centerlines || []);

      this.activeSolo = null;
      this.categoryVisibility = {};

      // Initialize living traffic simulation with active multiplier
      if (this.builder.trafficManager) {
        const initMult = this.trafficMultipliers[this.trafficState];
        if (typeof this.builder.trafficManager.setTrafficMultiplier === 'function') {
          this.builder.trafficManager.setTrafficMultiplier(initMult);
        } else if (typeof this.builder.trafficManager.setSpeed === 'function') {
          this.builder.trafficManager.setSpeed(initMult);
        }
      }

      this.populateLayersList();
      this.updateKPIDrawer(data.kpis);
      this.updateAnalyticsDrawer(data.analytics);

      // Update diagnostic CRS
      const crsEl = document.getElementById('diag-crs');
      if (crsEl) crsEl.textContent = data.meta?.crs || 'EPSG:5253';
    } catch (err) {
      console.error('[Planoria] Scene load error:', err);
    } finally {
      clearTimeout(loadWatchdog);
      // ALWAYS finish loading so the splash NEVER freezes at 85%
      this.finishLoading();
    }
  }

  updateLoadingProgress(pct, stage) {
    const bar = document.getElementById('loading-bar-fill');
    const pctEl = document.getElementById('loading-pct');
    const stageEl = document.getElementById('loading-stage');
    if (bar) bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    if (stageEl && stage) stageEl.textContent = stage;
  }

  finishLoading() {
    this.updateLoadingProgress(100, 'Ready!');
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
      overlay.classList.add('fade-out');
      setTimeout(() => {
        overlay.style.display = 'none';
      }, 650);
    }
  }

  // --- CAMERA & BOUNDS FITTING ---
  computeEffectiveBounds(filterGroup = null) {
    const xs = [];
    const zs = [];

    const buildings = this.sceneData?.buildings || [];
    buildings.forEach(b => {
      if (filterGroup && b.group !== filterGroup) return;
      if (b.footprint && b.footprint.length > 0) {
        b.footprint.forEach(p => {
          xs.push(p[0]);
          zs.push(p[1]);
        });
      } else if (b.center) {
        xs.push(b.center[0]);
        zs.push(b.center[1]);
      }
    });

    if (xs.length === 0) {
      const parcels = this.sceneData?.parcels || [];
      parcels.forEach(p => {
        if (filterGroup && p.group !== filterGroup) return;
        const parts = unwrapPolygonParts(p.rings);
        parts.forEach(poly => {
          if (poly[0]) {
            poly[0].forEach(pt => {
              xs.push(pt[0]);
              zs.push(pt[1]);
            });
          }
        });
      });
    }

    if (xs.length === 0) {
      return this.sceneData?.meta?.bounds_local || { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    }

    let minX = xs[0], maxX = xs[0], minZ = zs[0], maxZ = zs[0];
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] < minX) minX = xs[i];
      if (xs[i] > maxX) maxX = xs[i];
    }
    for (let i = 1; i < zs.length; i++) {
      if (zs[i] < minZ) minZ = zs[i];
      if (zs[i] > maxZ) maxZ = zs[i];
    }

    if (xs.length >= 20) {
      xs.sort((a, b) => a - b);
      zs.sort((a, b) => a - b);
      const i02 = Math.floor(xs.length * 0.02);
      const i98 = Math.min(xs.length - 1, Math.floor(xs.length * 0.98));
      const p02X = xs[i02];
      const p98X = xs[i98];
      const p02Z = zs[i02];
      const p98Z = zs[i98];

      const rangeX = maxX - minX;
      const robustRangeX = Math.max(1, p98X - p02X);
      if (rangeX > 2.2 * robustRangeX && rangeX > 3000) {
        const padX = Math.max(40, 0.05 * robustRangeX);
        minX = p02X - padX;
        maxX = p98X + padX;
      }

      const rangeZ = maxZ - minZ;
      const robustRangeZ = Math.max(1, p98Z - p02Z);
      if (rangeZ > 2.2 * robustRangeZ && rangeZ > 3000) {
        const padZ = Math.max(40, 0.05 * robustRangeZ);
        minZ = p02Z - padZ;
        maxZ = p98Z + padZ;
      }
    }

    return { minX, maxX, minZ, maxZ };
  }

  fitCameraToBounds(bounds, immediate = false) {
    if (!bounds) return;
    this.sceneBounds = bounds;
    const spanX = Math.max(60, (bounds.maxX - bounds.minX) || 200);
    const spanZ = Math.max(60, (bounds.maxZ - bounds.minZ) || 200);
    const span = Math.max(spanX, spanZ);
    const center = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);

    this.camera.near = Math.max(0.5, Math.min(3.0, span * 0.0003));
    this.camera.far = Math.max(30000, span * 12);
    this.camera.updateProjectionMatrix();

    if (this.scene.fog) {
      this.scene.fog.density = Math.min(0.0006, 0.32 / Math.max(400, span));
    }

    if (this.sunLight) {
      if (!this.sunLight.target.parent) {
        this.scene.add(this.sunLight.target);
      }
      const shadowD = Math.max(250, Math.min(3000, span * 0.65));
      this.sunLight.shadow.camera.left = -shadowD;
      this.sunLight.shadow.camera.right = shadowD;
      this.sunLight.shadow.camera.top = shadowD;
      this.sunLight.shadow.camera.bottom = -shadowD;
      this.sunLight.shadow.camera.far = Math.max(1500, span * 3.0);
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }

    // Initialize astronomical sun position
    this.updateSunPosition(this.sunHour, this.solarDeclination);

    const dist = Math.max(90, span * 0.65);
    this.orbitController.focusOn(center, dist, immediate);
  }

  // --- ASTRONOMICAL SUN & SHADOW POSITIONING (PlanX 3D City / 02Geo3D Clean-Room Synthesis) ---
  formatSunTime(hour) {
    const h = Math.floor(hour);
    const m = Math.round((hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  updateSunPosition(hour = this.sunHour, declDeg = this.solarDeclination) {
    this.sunHour = hour;
    this.solarDeclination = declDeg;

    const latDeg = this.sceneData?.meta?.lat_deg ?? 38.42;
    const latRad = (latDeg * Math.PI) / 180;
    const declRad = (declDeg * Math.PI) / 180;
    const hourAngleRad = (hour - 12) * 15 * (Math.PI / 180);

    // Solar Altitude (Elevation angle above horizon)
    const sinAlt = Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
    const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const clampedAlt = Math.max(0.08, altRad); // prevent negative/sub-surface shadows

    // Solar Azimuth (measured from South toward West in radians)
    const cosAlt = Math.cos(clampedAlt);
    const sinAz = -Math.cos(declRad) * Math.sin(hourAngleRad) / (cosAlt || 1e-6);
    const cosAz = (Math.sin(declRad) * Math.cos(latRad) - Math.cos(declRad) * Math.sin(latRad) * Math.cos(hourAngleRad)) / (cosAlt || 1e-6);
    const azRad = Math.atan2(sinAz, cosAz);

    const bounds = this.sceneBounds || this.computeEffectiveBounds(null);
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ, 200);
    const center = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
    const sunDist = Math.max(300, span * 1.2);

    // X is East (+), Z is South (+), Y is Up (+)
    const dirX = -Math.sin(azRad) * Math.cos(clampedAlt);
    const dirZ = Math.cos(azRad) * Math.cos(clampedAlt);
    const dirY = Math.sin(clampedAlt);

    if (this.sunLight) {
      this.sunLight.position.set(
        center.x + dirX * sunDist,
        center.y + dirY * sunDist,
        center.z + dirZ * sunDist
      );
      this.sunLight.target.position.copy(center);
      this.sunLight.target.updateMatrixWorld();

      // Golden-hour color when altitude is low (< 18 deg)
      const altDeg = (clampedAlt * 180) / Math.PI;
      if (altDeg < 18) {
        const t = Math.max(0, altDeg / 18);
        this.sunLight.color.setRGB(1.0, 0.72 + 0.28 * t, 0.45 + 0.55 * t);
        this.sunLight.intensity = (THEMES[this.currentThemeId]?.sun_intensity || 1.4) * (0.65 + 0.35 * t);
      } else {
        const themeSun = THEMES[this.currentThemeId]?.sun || '#ffffff';
        this.sunLight.color.set(themeSun);
        this.sunLight.intensity = THEMES[this.currentThemeId]?.sun_intensity || 1.4;
      }
    }

    const lblTime = document.getElementById('lbl-sun-time');
    if (lblTime) lblTime.textContent = this.formatSunTime(hour);
  }

  // --- INTERACTIVE 3D MEASUREMENT RULER (PlanX 3D City Clean-Room Synthesis) ---
  toggleMeasureTool(forceState = null) {
    this.isMeasuring = forceState !== null ? forceState : !this.isMeasuring;
    const btn = document.getElementById('btn-measure-tool');
    const hud = document.getElementById('measure-hud');
    if (btn) btn.classList.toggle('active', this.isMeasuring);
    if (hud) hud.style.display = this.isMeasuring ? 'flex' : 'none';
    if (!this.isMeasuring) {
      this.clearMeasurement();
    } else {
      this.measureP1 = null;
      this.measureP2 = null;
      const t = I18N[this.currentLang];
      const txt = document.getElementById('measure-text');
      if (txt) txt.textContent = t.measure_click_1;
    }
  }

  clearMeasurement() {
    this.measureP1 = null;
    this.measureP2 = null;
    this.builder?.clearMeasure?.();
    const t = I18N[this.currentLang];
    const txt = document.getElementById('measure-text');
    if (txt) txt.textContent = t.measure_click_1;
  }

  // --- 4. THEME & DISPLAY MODES ---
  applyTheme(themeId) {
    const theme = THEMES[themeId] || THEMES.swiss_architectural;
    this.currentThemeId = theme.id;

    document.body.setAttribute('data-theme', theme.is_dark ? 'dark' : 'light');

    this.scene.background = new THREE.Color(theme.bg);
    this.scene.fog.color.set(theme.fog);
    this.ambientLight.color.set(theme.ambient);
    if (this.ambientLight.groundColor && theme.ground) {
      this.ambientLight.groundColor.set(theme.ground);
    }
    this.sunLight.color.set(theme.sun);
    this.sunLight.intensity = theme.sun_intensity;
    this.builder?.applyTheme(theme);

    const select = document.getElementById('theme-select');
    if (select) select.value = theme.id;
  }

  setDisplayMode(mode) {
    document.querySelectorAll('.mode-pills .pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    const btnSolar = document.getElementById('mode-solar');
    if (btnSolar) {
      btnSolar.classList.toggle('active', mode === 'solar');
    }
    this.activeDisplayMode = mode;
    this.builder.setDisplayMode(mode);
  }

  setEnvelopesActive(active) {
    this.envelopesActive = Boolean(active);
    const btn = document.getElementById('btn-envelopes');
    if (btn) {
      btn.classList.toggle('active', this.envelopesActive);
      btn.setAttribute('aria-pressed', String(this.envelopesActive));
    }
    const eyeBtn = document.querySelector('[data-layer="envelopes"]');
    if (eyeBtn) {
      eyeBtn.style.opacity = this.envelopesActive ? '1.0' : '0.3';
    }
    this.builder?.setEnvelopesVisible(this.envelopesActive);
  }

  setNavMode(mode) {
    // Clear keys across controllers on any mode switch
    this.orbitController?.clearKeys?.();
    this.avatarController?.clearKeys?.();

    this.activeNavMode = mode;
    document.getElementById('nav-orbit').classList.toggle('active', mode === 'orbit');
    document.getElementById('nav-avatar').classList.toggle('active', mode === 'avatar');
    document.getElementById('nav-drone').classList.toggle('active', mode === 'drone');

    const avatarBar = document.getElementById('avatar-bar');
    if (avatarBar) {
      avatarBar.style.display = mode === 'avatar' ? 'flex' : 'none';
    }

    // Toggle 2D Plan Minimap (visible ONLY in avatar mode!)
    const minimapCard = document.getElementById('avatar-minimap-card');
    if (minimapCard) {
      minimapCard.style.display = mode === 'avatar' ? 'flex' : 'none';
    }

    // Toggle Avatar-Mode Local Living Bubble (active & visible ONLY in avatar mode!)
    this.localLifeManager?.setActive(mode === 'avatar');

    if (mode === 'orbit') {
      this.orbitController.enabled = true;
      this.avatarController.deactivate();
      this.droneDirector.stop();
      const btnDrone = document.getElementById('btn-drone-play');
      if (btnDrone) {
        btnDrone.textContent = I18N[this.currentLang].play_tour;
        btnDrone.classList.remove('playing');
      }
    } else if (mode === 'avatar') {
      this.orbitController.enabled = false;
      this.avatarController.activate();
      this.droneDirector.stop();

      // Drop avatar cleanly onto the exact street/viewpoint the user was observing
      const targetLook = this.orbitController?.target;
      if (targetLook) {
        this.avatarController.spawnSafeNear(targetLook.x, targetLook.z, this.sceneData?.roads?.centerlines || []);
      }

      const btnDrone = document.getElementById('btn-drone-play');
      if (btnDrone) {
        btnDrone.textContent = I18N[this.currentLang].play_tour;
        btnDrone.classList.remove('playing');
      }
    } else if (mode === 'drone') {
      this.orbitController.enabled = false;
      this.avatarController.deactivate();
    }
  }

  // --- 5. UI BINDINGS & I18N ---
  bindUI() {
    // 3-Tier Graphics Quality Control (Fast | Balanced | Ultra)
    document.querySelectorAll('#quality-pills .pill-btn-sm').forEach(btn => {
      btn.addEventListener('click', () => this.setQualityPreset(btn.dataset.quality));
    });

    // Segmented Sky / Atmosphere Control (☀️ Day | 🌅 Golden | 🌙 Night)
    document.querySelectorAll('#atmo-pills .pill-btn-sm').forEach(btn => {
      btn.addEventListener('click', () => this.setAtmosphereMode(btn.dataset.atmo));
    });

    // Camera Studio & AI Render Triggers (Top Bar & Bottom Dock)
    document.getElementById('btn-camera-studio')?.addEventListener('click', () => this.openCameraStudio());
    document.getElementById('btn-camera-dock')?.addEventListener('click', () => this.openCameraStudio());

    // Display Mode & Research Analysis Pills
    document.querySelectorAll('.mode-pills .pill-btn').forEach(btn => {
      btn.addEventListener('click', () => this.setDisplayMode(btn.dataset.mode));
    });

    // Fit Plan Button
    const btnFitView = document.getElementById('btn-fit-view');
    if (btnFitView) {
      btnFitView.addEventListener('click', () => {
        this.fitCameraToBounds(this.computeEffectiveBounds(this.activeSolo && this.activeSolo !== 'roads' ? this.activeSolo : null), false);
      });
    }

    // Envelopes Toggle
    const btnEnvelopes = document.getElementById('btn-envelopes');
    if (btnEnvelopes) {
      btnEnvelopes.addEventListener('click', () => {
        this.setEnvelopesActive(!this.envelopesActive);
      });
    }

    // Traffic Toggle (0x -> 1x -> 2x -> 5x -> 10x)
    const btnTraffic = document.getElementById('btn-traffic');
    if (btnTraffic) {
      btnTraffic.addEventListener('click', () => {
        this.trafficState = (this.trafficState + 1) % this.trafficMultipliers.length;
        const mult = this.trafficMultipliers[this.trafficState];
        const label = btnTraffic.querySelector('.label');
        label.textContent = `${I18N[this.currentLang].traffic_prefix}${mult}x`;
        btnTraffic.classList.toggle('active', mult > 0);
        if (this.builder.trafficManager) {
          if (typeof this.builder.trafficManager.setTrafficMultiplier === 'function') {
            this.builder.trafficManager.setTrafficMultiplier(mult);
          } else {
            this.builder.trafficManager.setSpeed(mult);
          }
        }
      });
    }

    // Theme Switcher
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) {
      themeSelect.addEventListener('change', e => {
        this.applyTheme(e.target.value);
      });
    }

    // Language Switcher (1-Click EN / TR)
    const btnLang = document.getElementById('btn-lang');
    if (btnLang) {
      btnLang.addEventListener('click', () => {
        this.currentLang = this.currentLang === 'en' ? 'tr' : 'en';
        btnLang.textContent = this.currentLang.toUpperCase();
        this.applyTranslations();
      });
    }

    // Navigation Mode Buttons
    document.getElementById('nav-orbit')?.addEventListener('click', () => this.setNavMode('orbit'));
    document.getElementById('nav-avatar')?.addEventListener('click', () => this.setNavMode('avatar'));
    
    // Fix #nav-drone click: sets mode AND starts tour automatically
    document.getElementById('nav-drone')?.addEventListener('click', () => {
      this.setNavMode('drone');
      const tourName = document.getElementById('tour-select')?.value || 'hero';
      this.droneDirector.startTour(tourName, 22);
      const btnDronePlay = document.getElementById('btn-drone-play');
      if (btnDronePlay) {
        btnDronePlay.textContent = I18N[this.currentLang].pause_tour;
        btnDronePlay.classList.add('playing');
      }
    });

    // Drone Tour Play / Pause Button
    const btnDronePlay = document.getElementById('btn-drone-play');
    if (btnDronePlay) {
      btnDronePlay.addEventListener('click', () => {
        if (this.droneDirector.isPlaying) {
          this.droneDirector.stop();
          btnDronePlay.textContent = I18N[this.currentLang].play_tour;
          btnDronePlay.classList.remove('playing');
          this.setNavMode('orbit');
        } else {
          const tourName = document.getElementById('tour-select').value;
          this.setNavMode('drone');
          this.droneDirector.startTour(tourName, 22);
          btnDronePlay.textContent = I18N[this.currentLang].pause_tour;
          btnDronePlay.classList.add('playing');
        }
      });
    }

    // Floating Avatar Bar Controls
    const btnAvatarWalk = document.getElementById('btn-avatar-walk');
    const btnAvatarSprint = document.getElementById('btn-avatar-sprint');
    const btnAvatarBike = document.getElementById('btn-avatar-bike');
    const btnAvatarView = document.getElementById('btn-avatar-view');
    const btnAvatarJump = document.getElementById('btn-avatar-jump');

    const updateAvatarButtons = activeBtn => {
      [btnAvatarWalk, btnAvatarSprint, btnAvatarBike].forEach(b => b?.classList.remove('active'));
      activeBtn?.classList.add('active');
    };

    btnAvatarWalk?.addEventListener('click', () => {
      this.avatarController.setLocomotionMode?.('walk');
      updateAvatarButtons(btnAvatarWalk);
    });
    btnAvatarSprint?.addEventListener('click', () => {
      this.avatarController.setLocomotionMode?.('sprint');
      updateAvatarButtons(btnAvatarSprint);
    });
    btnAvatarBike?.addEventListener('click', () => {
      const isBiking = this.avatarController.toggleBike?.();
      if (isBiking) {
        updateAvatarButtons(btnAvatarBike);
      } else {
        updateAvatarButtons(btnAvatarWalk);
      }
    });
    btnAvatarView?.addEventListener('click', () => {
      this.avatarController.togglePerspective?.();
    });
    btnAvatarJump?.addEventListener('click', () => {
      this.avatarController.jump?.();
    });

    // Keep floating avatar locomotion toolbar synced with keyboard shortcuts (B / Shift)
    window.addEventListener('keydown', (e) => {
      if (!this.avatarController?.enabled) return;
      if (e.code === 'KeyB') {
        setTimeout(() => {
          updateAvatarButtons(this.avatarController.isBiking ? btnAvatarBike : btnAvatarWalk);
        }, 0);
      } else if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !this.avatarController.isBiking) {
        updateAvatarButtons(btnAvatarSprint);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (!this.avatarController?.enabled) return;
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !this.avatarController.isBiking) {
        updateAvatarButtons(btnAvatarWalk);
      }
    });

    // Snapshot & Video Recording
    document.getElementById('btn-snapshot')?.addEventListener('click', () => {
      this.exportStudio.captureSnapshot('png', true);
    });

    // Presentation Print-Sheet Export Button (PlanX / OSM 3D clean-room concept)
    const btnPrintSheet = document.getElementById('btn-print-sheet');
    if (btnPrintSheet) {
      btnPrintSheet.addEventListener('click', () => {
        this.exportStudio.takePresentationSnapshot(this.sceneData, {
          themeName: THEMES[this.currentThemeId]?.name || this.currentThemeId,
          sunTime: this.formatSunTime(this.sunHour)
        });
      });
    }

    // Astronomical Sun & Environmental Screening Popover (PlanX / 02Geo3D clean-room concept)
    const btnSunPanel = document.getElementById('btn-sun-panel');
    const sunPanel = document.getElementById('sun-panel');
    const btnCloseSun = document.getElementById('btn-close-sun');

    if (btnSunPanel && sunPanel) {
      btnSunPanel.addEventListener('click', () => {
        const isHidden = sunPanel.style.display === 'none';
        sunPanel.style.display = isHidden ? 'block' : 'none';
        btnSunPanel.classList.toggle('active', isHidden);
      });
    }
    if (btnCloseSun && sunPanel) {
      btnCloseSun.addEventListener('click', () => {
        sunPanel.style.display = 'none';
        btnSunPanel?.classList.remove('active');
      });
    }

    // Sun Time of Day Slider (Smoothly synced with atmosphere mode & night lights)
    const rngSunHour = document.getElementById('rng-sun-hour');
    if (rngSunHour) {
      rngSunHour.addEventListener('input', e => {
        const h = parseFloat(e.target.value);
        this.updateSunPosition(h, this.solarDeclination);

        // Smoothly sync atmosphere presets with sun hour
        let targetMode = 'day';
        if (h >= 19.5 || h < 6.0) {
          targetMode = 'night';
        } else if (h >= 17.0) {
          targetMode = 'golden';
        }
        if (this.currentAtmosphere !== targetMode) {
          this.currentAtmosphere = targetMode;
          document.querySelectorAll('#atmo-pills .pill-btn-sm').forEach(b => {
            b.classList.toggle('active', b.dataset.atmo === targetMode);
          });
          const vfMood = document.getElementById('vf-mood-select');
          if (vfMood) vfMood.value = targetMode;
          if (this.builder && typeof this.builder.setAtmosphereMode === 'function') {
            this.builder.setAtmosphereMode(targetMode, this.sunLight, this.ambientLight, this.scene);
          }
          if (this.localLifeManager && typeof this.localLifeManager.setNightMode === 'function') {
            this.localLifeManager.setNightMode(targetMode === 'night');
          }
        }
      });
    }

    // Viewfinder Focal Lens selector (live adjusts camera.fov)
    document.querySelectorAll('#vf-focal-pills .vf-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#vf-focal-pills .vf-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const fov = parseFloat(btn.dataset.fov) || 50;
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      });
    });

    // Viewfinder Atmosphere Mood selector
    document.getElementById('vf-mood-select')?.addEventListener('change', e => {
      this.setAtmosphereMode(e.target.value);
    });

    // Viewfinder Close & Shutter Buttons
    document.getElementById('btn-viewfinder-close')?.addEventListener('click', () => this.closeCameraStudio());
    document.getElementById('btn-viewfinder-shutter')?.addEventListener('click', () => this.captureAndOpenRenderStudio());

    // Render Result Modal Controls
    document.getElementById('btn-close-render-modal')?.addEventListener('click', () => {
      const modal = document.getElementById('render-result-modal');
      if (modal) modal.style.display = 'none';
    });

    // Initialize draggable split-comparison slider
    this.initComparisonSlider();

    // Studio Enhancer vs Original Viewport toggles
    document.getElementById('btn-apply-enhancer')?.addEventListener('click', () => {
      if (this.enhancedSnapshot) {
        const imgAfter = document.getElementById('compare-after');
        if (imgAfter) imgAfter.src = this.enhancedSnapshot;
        const badge = document.getElementById('lbl-badge-after');
        if (badge) badge.textContent = I18N[this.currentLang].badge_after_enhanced;
        document.getElementById('btn-apply-enhancer')?.classList.add('active');
        document.getElementById('btn-show-original')?.classList.remove('active');
      }
    });

    document.getElementById('btn-show-original')?.addEventListener('click', () => {
      if (this.capturedSnapshot) {
        const imgAfter = document.getElementById('compare-after');
        if (imgAfter) imgAfter.src = this.capturedSnapshot;
        const badge = document.getElementById('lbl-badge-after');
        if (badge) badge.textContent = I18N[this.currentLang].badge_before;
        document.getElementById('btn-show-original')?.classList.add('active');
        document.getElementById('btn-apply-enhancer')?.classList.remove('active');
      }
    });

    // Toggle AI Settings panel
    document.getElementById('btn-toggle-ai-settings')?.addEventListener('click', () => {
      const p = document.getElementById('ai-settings-panel');
      const toggleLbl = document.getElementById('lbl-ai-settings-toggle');
      if (p) {
        const isHidden = p.style.display === 'none';
        p.style.display = isHidden ? 'flex' : 'none';
        if (toggleLbl) {
          toggleLbl.textContent = isHidden
            ? (I18N[this.currentLang].ai_settings_toggle_expanded || 'Advanced AI Engine ▾')
            : (I18N[this.currentLang].ai_settings_toggle_collapsed || 'Advanced AI Engine ▸');
        }
      }
    });

    // AI Provider selector
    document.getElementById('ai-provider-select')?.addEventListener('change', e => {
      const prov = e.target.value;
      const rowKey = document.getElementById('row-api-key');
      if (rowKey) {
        rowKey.style.display = (prov === 'gemini' || prov === 'openai') ? 'flex' : 'none';
      }
      const endp = document.getElementById('ai-endpoint-url');
      if (endp) {
        if (prov === 'pollinations') endp.placeholder = 'https://image.pollinations.ai (Flux - Free)';
        else if (prov === 'local_sd') endp.placeholder = 'http://127.0.0.1:7860/sdapi/v1/img2img';
        else if (prov === 'comfyui') endp.placeholder = 'http://127.0.0.1:8188';
        else if (prov === 'gemini') endp.placeholder = 'Default Google Gemini Imagen';
        else if (prov === 'openai') endp.placeholder = 'https://api.openai.com/v1/images/generations';
      }
    });

    // Denoising strength slider
    document.getElementById('rng-ai-strength')?.addEventListener('input', e => {
      const val = parseFloat(e.target.value).toFixed(2);
      const span = document.getElementById('lbl-strength-val');
      if (span) span.textContent = val;
    });

    // AI Photorealize trigger
    document.getElementById('btn-trigger-ai-render')?.addEventListener('click', () => {
      this.executeAIRender();
    });

    // Export for external AI (Copy Prompt + Save PNG)
    document.getElementById('btn-export-external-ai')?.addEventListener('click', () => {
      this.exportForExternalAI();
    });

    // Download presentation PNG
    document.getElementById('btn-download-render')?.addEventListener('click', () => {
      this.downloadPresentationPNG();
    });

    // Season Presets
    const seasonButtons = [
      document.getElementById('btn-season-jun'),
      document.getElementById('btn-season-mar'),
      document.getElementById('btn-season-dec')
    ];
    seasonButtons.forEach(btn => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        seasonButtons.forEach(b => b?.classList.remove('active'));
        btn.classList.add('active');
        const decl = parseFloat(btn.dataset.decl || '23.44');
        this.updateSunPosition(this.sunHour, decl);
      });
    });

    // Flood / Water-Level Screening Slider
    const rngFlood = document.getElementById('rng-flood-level');
    const lblFlood = document.getElementById('lbl-flood-val');
    if (rngFlood) {
      rngFlood.addEventListener('input', e => {
        const lvl = parseFloat(e.target.value);
        this.floodLevel = lvl;
        if (lblFlood) lblFlood.textContent = `${lvl.toFixed(1)} m`;
        this.builder?.setFloodLevel?.(lvl);
      });
    }

    // Solar Exposure Mode Button inside Sun Panel
    const btnModeSolar = document.getElementById('mode-solar');
    if (btnModeSolar) {
      btnModeSolar.addEventListener('click', () => {
        this.setDisplayMode('solar');
      });
    }

    // 3D Measurement Ruler
    const btnMeasureTool = document.getElementById('btn-measure-tool');
    if (btnMeasureTool) {
      btnMeasureTool.addEventListener('click', () => {
        this.toggleMeasureTool();
      });
    }
    const btnMeasureClear = document.getElementById('btn-measure-clear');
    if (btnMeasureClear) {
      btnMeasureClear.addEventListener('click', () => {
        this.clearMeasurement();
      });
    }

    const btnRecord = document.getElementById('btn-record');
    if (btnRecord) {
      btnRecord.addEventListener('click', () => {
        if (this.exportStudio.isRecording) {
          this.exportStudio.stopVideoRecording();
          btnRecord.classList.remove('recording');
          btnRecord.querySelector('#lbl-record').textContent = I18N[this.currentLang].record_60fps;
        } else {
          this.exportStudio.startVideoRecording(60);
          btnRecord.classList.add('recording');
          btnRecord.querySelector('#lbl-record').textContent = I18N[this.currentLang].recording;
        }
      });
    }

    // Panels Collapse
    document.getElementById('btn-collapse-left')?.addEventListener('click', () => {
      document.getElementById('left-panel').classList.toggle('collapsed');
    });
    document.getElementById('btn-collapse-right')?.addEventListener('click', () => {
      document.getElementById('right-panel').classList.toggle('collapsed');
    });

    // KPI Drawer
    const kpiDrawer = document.getElementById('kpi-drawer');
    const analyticsDrawer = document.getElementById('analytics-drawer');

    document.getElementById('btn-kpi-drawer')?.addEventListener('click', () => {
      analyticsDrawer?.classList.remove('open');
      kpiDrawer?.classList.toggle('open');
    });
    document.getElementById('btn-close-kpi')?.addEventListener('click', () => {
      kpiDrawer?.classList.remove('open');
    });

    // Analytics Drawer
    document.getElementById('btn-analytics-drawer')?.addEventListener('click', () => {
      kpiDrawer?.classList.remove('open');
      analyticsDrawer?.classList.toggle('open');
    });
    document.getElementById('btn-close-analytics')?.addEventListener('click', () => {
      analyticsDrawer?.classList.remove('open');
    });

    // Export Research Analytics CSV Button
    document.getElementById('btn-export-analytics-csv')?.addEventListener('click', () => {
      this.exportAnalyticsCSV();
    });
  }

  applyTranslations() {
    const t = I18N[this.currentLang];
    document.getElementById('mode-realistic').textContent = t.mode_realistic;
    document.getElementById('mode-zoning').textContent = t.mode_zoning;
    document.getElementById('mode-heatmap').textContent = t.mode_heatmap;
    document.getElementById('mode-monochrome').textContent = t.mode_monochrome;
    document.getElementById('mode-uhi').textContent = t.mode_uhi;
    document.getElementById('mode-wind').textContent = t.mode_wind;
    document.getElementById('mode-viewshed').textContent = t.mode_viewshed;
    document.getElementById('mode-height-grad').textContent = t.mode_height_grad;

    const fitPlanEl = document.querySelector('#btn-fit-view .label');
    if (fitPlanEl) fitPlanEl.textContent = t.fit_plan;

    const sunPanelBtnEl = document.querySelector('#btn-sun-panel .label');
    if (sunPanelBtnEl) sunPanelBtnEl.textContent = t.btn_sun_panel;

    const measureBtnEl = document.querySelector('#btn-measure-tool .label');
    if (measureBtnEl) measureBtnEl.textContent = t.btn_measure;

    const sheetBtnEl = document.querySelector('#lbl-print-sheet');
    if (sheetBtnEl) sheetBtnEl.textContent = t.sheet_png;

    const lblSunTitle = document.getElementById('lbl-sun-panel-title');
    if (lblSunTitle) lblSunTitle.textContent = t.sun_panel_title;

    const lblSunTimeLabel = document.getElementById('lbl-sun-time-label');
    if (lblSunTimeLabel) lblSunTimeLabel.textContent = t.sun_time_label;

    const lblSeasonLabel = document.getElementById('lbl-season-label');
    if (lblSeasonLabel) lblSeasonLabel.textContent = t.season_label;

    const lblFloodLabel = document.getElementById('lbl-flood-label');
    if (lblFloodLabel) lblFloodLabel.textContent = t.flood_label;

    const lblSolarModeText = document.getElementById('lbl-solar-mode-text');
    if (lblSolarModeText) lblSolarModeText.textContent = t.show_solar_map;

    document.querySelector('#btn-envelopes .label').textContent = t.envelopes;
    const currentMult = this.trafficMultipliers[this.trafficState];
    document.querySelector('#btn-traffic .label').textContent = `${t.traffic_prefix}${currentMult}x`;

    document.getElementById('lbl-layers-title').textContent = t.layers_title;
    document.getElementById('lbl-inspector-title').textContent = t.inspector_title;
    document.getElementById('lbl-kpi-title').textContent = t.kpi_title;
    document.getElementById('lbl-analytics-title').textContent = t.analytics_title;
    document.getElementById('lbl-inspector-empty').textContent = t.inspector_empty;

    document.getElementById('lbl-orbit').textContent = t.nav_orbit;
    document.getElementById('lbl-avatar').textContent = t.nav_avatar;
    document.getElementById('lbl-drone').textContent = t.nav_drone;

    document.getElementById('lbl-snapshot').textContent = t.snapshot;
    if (!this.exportStudio.isRecording) {
      document.getElementById('lbl-record').textContent = t.record_60fps;
    }

    // Camera Studio, Minimap & AI Strings
    const lblCamStudio = document.getElementById('lbl-camera-studio');
    if (lblCamStudio) lblCamStudio.textContent = t.camera_studio;
    const lblCamDock = document.getElementById('lbl-camera-dock');
    if (lblCamDock) lblCamDock.textContent = t.camera_dock;
    const lblMinimap = document.getElementById('lbl-minimap-title');
    if (lblMinimap) lblMinimap.textContent = t.minimap_title;
    const qFast = document.getElementById('quality-fast');
    if (qFast) qFast.textContent = t.quality_fast;
    const qBal = document.getElementById('quality-balanced');
    if (qBal) qBal.textContent = t.quality_balanced;
    const qUlt = document.getElementById('quality-ultra');
    if (qUlt) qUlt.textContent = t.quality_ultra;
    const aDay = document.getElementById('atmo-day');
    if (aDay) aDay.textContent = t.atmo_day;
    const aGold = document.getElementById('atmo-golden');
    if (aGold) aGold.textContent = t.atmo_golden;
    const aNight = document.getElementById('atmo-night');
    if (aNight) aNight.textContent = t.atmo_night;
    const vfTitle = document.getElementById('lbl-vf-title');
    if (vfTitle) vfTitle.textContent = t.vf_title;
    const vfFocal = document.getElementById('lbl-vf-focal');
    if (vfFocal) vfFocal.textContent = t.vf_focal;
    const vfRes = document.getElementById('lbl-vf-res');
    if (vfRes) vfRes.textContent = t.vf_res;
    const vfMood = document.getElementById('lbl-vf-mood');
    if (vfMood) vfMood.textContent = t.vf_mood;
    const vfShutter = document.getElementById('lbl-vf-shutter');
    if (vfShutter) vfShutter.textContent = t.vf_shutter;
    const rmTitle = document.getElementById('lbl-rm-title');
    if (rmTitle) rmTitle.textContent = t.rm_title;
    const rmSub = document.getElementById('lbl-rm-subtitle');
    if (rmSub) rmSub.textContent = t.rm_subtitle;
    const rmEnhTitle = document.getElementById('lbl-rm-enhancer-title');
    if (rmEnhTitle) rmEnhTitle.textContent = t.rm_enhancer_title;
    const rmAiTitle = document.getElementById('lbl-rm-ai-title');
    if (rmAiTitle) rmAiTitle.textContent = t.rm_ai_title;
    const btnEnh = document.getElementById('lbl-btn-enhancer');
    if (btnEnh) btnEnh.textContent = t.btn_enhancer;
    const btnOrig = document.getElementById('lbl-btn-orig');
    if (btnOrig) btnOrig.textContent = t.btn_orig;
    const lblPrompt = document.getElementById('lbl-ai-prompt');
    if (lblPrompt) lblPrompt.textContent = t.ai_prompt;
    const lblNegPrompt = document.getElementById('lbl-ai-neg-prompt');
    if (lblNegPrompt) lblNegPrompt.textContent = t.ai_neg_prompt;
    const btnAiRender = document.getElementById('lbl-btn-ai-render');
    if (btnAiRender) btnAiRender.textContent = t.btn_ai_render;
    const pillFree = document.getElementById('lbl-free-ai-pill');
    if (pillFree) pillFree.textContent = t.ai_free_pill;
    const toggleAi = document.getElementById('lbl-ai-settings-toggle');
    if (toggleAi) {
      const p = document.getElementById('ai-settings-panel');
      const isExpanded = p && p.style.display !== 'none';
      toggleAi.textContent = isExpanded ? (t.ai_settings_toggle_expanded || 'Advanced AI Engine ▾') : (t.ai_settings_toggle_collapsed || 'Advanced AI Engine ▸');
    }
    const btnExpAi = document.getElementById('lbl-btn-export-ai');
    if (btnExpAi) btnExpAi.textContent = t.btn_export_ai;
    const btnDownRender = document.getElementById('lbl-btn-download-render');
    if (btnDownRender) btnDownRender.textContent = t.btn_download_render;
    const badgeBefore = document.getElementById('lbl-badge-before');
    if (badgeBefore) badgeBefore.textContent = t.badge_before;
    const badgeAfter = document.getElementById('lbl-badge-after');
    if (badgeAfter) {
      badgeAfter.textContent = this.aiRenderSnapshot ? t.badge_after_ai : t.badge_after_enhanced;
    }

    this.populateLayersList();
    if (this.sceneData?.kpis) {
      this.updateKPIDrawer(this.sceneData.kpis);
    }
    if (this.sceneData?.analytics) {
      this.updateAnalyticsDrawer(this.sceneData.analytics);
    }
  }

  populateLayersList() {
    const container = document.getElementById('layers-list');
    container.innerHTML = '';
    const t = I18N[this.currentLang];

    // 1. DYNAMIC LAND-USE FILTER SIDEBAR (Zero "Other Uses" / "Diğer Kullanımlar"!)
    const SEMANTIC_METAS = {
      residential: { label: t.cat_residential, color: '#d97706' },
      commercial: { label: t.cat_commercial, color: '#dc2626' },
      mixed_use: { label: t.cat_mixed_use, color: '#ea580c' },
      education: { label: t.cat_education, color: '#2563eb' },
      worship: { label: t.cat_worship, color: '#06b6d4' },
      green: { label: t.cat_green, color: '#16a34a' },
      park_green: { label: t.cat_green, color: '#16a34a' },
      industrial: { label: t.cat_industrial, color: '#8b5cf6' },
      storage_wholesale: { label: t.cat_storage_wholesale || 'Storage & Wholesale', color: '#7c3aed' },
      agriculture: { label: t.cat_agriculture, color: '#a3c962' },
      forest: { label: t.cat_forest, color: '#15803d' },
      health_civic: { label: t.cat_health_civic, color: '#0ea5e9' },
      health: { label: t.cat_health, color: '#0ea5e9' },
      civic: { label: t.cat_civic, color: '#1e40af' },
      fuel_station: { label: t.cat_fuel_station, color: '#f59e0b' },
      social_sports: { label: t.cat_social_sports, color: '#db2777' },
      tourism: { label: t.cat_tourism, color: '#c026d3' },
      parking: { label: t.cat_parking, color: '#64748b' },
      infrastructure: { label: t.cat_technical_infra, color: '#6d28d9' },
      technical_infra: { label: t.cat_technical_infra, color: '#6d28d9' },
      cemetery: { label: t.cat_cemetery, color: '#4d7c0f' },
      water: { label: t.cat_water, color: '#0284c7' },
      square_plaza: { label: t.cat_square_plaza, color: '#cbd5e1' },
      military_restricted: { label: t.cat_military_restricted || 'Restricted Zone', color: '#475569' }
    };

    // Helper to resolve clean semantic group key without 'other'
    const resolveSemanticKey = (item) => {
      let k = (item.group || '').toLowerCase().trim();
      if (!k || k === 'other') {
        const cat = (item.category || item.archetype || '').toLowerCase();
        if (cat.includes('residen') || cat.includes('konut')) return 'residential';
        if (cat.includes('school') || cat.includes('educat') || cat.includes('egitim') || cat.includes('okul')) return 'education';
        if (cat.includes('mosque') || cat.includes('worship') || cat.includes('cami') || cat.includes('ibadet')) return 'worship';
        if (cat.includes('comm') || cat.includes('retail') || cat.includes('ticaret')) return 'commercial';
        if (cat.includes('mixed') || cat.includes('karma')) return 'mixed_use';
        if (cat.includes('stor') || cat.includes('depo') || cat.includes('hal') || cat.includes('lojistik')) return 'storage_wholesale';
        if (cat.includes('indus') || cat.includes('sanayi') || cat.includes('kss')) return 'industrial';
        if (cat.includes('park') || cat.includes('green') || cat.includes('yesil')) return 'green';
        if (cat.includes('agri') || cat.includes('tarim') || cat.includes('bahce') || cat.includes('zeytin') || cat.includes('mera')) return 'agriculture';
        if (cat.includes('forest') || cat.includes('orman') || cat.includes('agac')) return 'forest';
        if (cat.includes('cemet') || cat.includes('mezarl') || cat.includes('kabristan')) return 'cemetery';
        if (cat.includes('water') || cat.includes('su') || cat.includes('dere') || cat.includes('akarsu')) return 'water';
        if (cat.includes('akaryakit') || cat.includes('fuel') || cat.includes('petrol') || cat.includes('benzin')) return 'fuel_station';
        if (cat.includes('otopark') || cat.includes('parking') || cat.includes('terminal')) return 'parking';
        if (cat.includes('meydan') || cat.includes('plaza') || cat.includes('square') || cat.includes('pazar')) return 'square_plaza';
        if (cat.includes('tourism') || cat.includes('turizm') || cat.includes('otel') || cat.includes('konaklama')) return 'tourism';
        if (cat.includes('teknik') || cat.includes('altyapi') || cat.includes('infra') || cat.includes('trafo') || cat.includes('aritma') || cat.includes('enerji') || cat.includes('bha')) return 'technical_infra';
        if (cat.includes('askeri') || cat.includes('guvenlik') || cat.includes('military') || cat.includes('restricted')) return 'military_restricted';
        if (cat.includes('saglik') || cat.includes('health') || cat.includes('hospit') || cat.includes('hastane')) return 'health';
        if (cat.includes('resmi') || cat.includes('civic') || cat.includes('belediye') || cat.includes('kamu')) return 'civic';
        if (cat.includes('social') || cat.includes('sport') || cat.includes('sosyal') || cat.includes('spor')) return 'social_sports';
        if (item.raw_label) {
          const raw = String(item.raw_label).trim();
          if (raw && !raw.toLowerCase().includes('other') && !raw.toLowerCase().includes('diğer')) {
            return raw;
          }
        }
        return 'residential';
      }
      return k;
    };

    // Collect actual present counts per clean semantic key
    const groupCounts = new Map();
    const groupDisplayInfo = new Map();

    const registerItem = (item) => {
      const k = resolveSemanticKey(item);
      if (!item.group || item.group === 'other') {
        item.group = k;
      }
      groupCounts.set(k, (groupCounts.get(k) || 0) + 1);

      if (!groupDisplayInfo.has(k)) {
        const meta = SEMANTIC_METAS[k];
        let label = meta ? meta.label : (item.raw_label || k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));
        let color = meta ? meta.color : (item.color || '#6366f1');
        groupDisplayInfo.set(k, { key: k, label, color });
      }
    };

    (this.sceneData?.parcels || []).forEach(p => registerItem(p));
    (this.sceneData?.buildings || []).forEach(b => registerItem(b));

    const catHeader = document.createElement('div');
    catHeader.className = 'layer-section-title';
    catHeader.innerHTML = `<span>${t.cat_section_title}</span>`;
    if (this.activeSolo !== null) {
      const btnReset = document.createElement('button');
      btnReset.className = 'btn-reset-solo';
      btnReset.id = 'btn-reset-solo';
      btnReset.textContent = t.show_all;
      btnReset.addEventListener('click', () => {
        this.activeSolo = null;
        this.categoryVisibility = {};
        this.builder.soloCategory(null);
        this.fitCameraToBounds(this.computeEffectiveBounds(null), false);
        this.populateLayersList();
      });
      catHeader.appendChild(btnReset);
    }
    container.appendChild(catHeader);

    groupDisplayInfo.forEach((cat, key) => {
      const cnt = groupCounts.get(key) || 0;
      if (cnt === 0) return;

      const isSolo = this.activeSolo === key;
      const isVis = this.activeSolo ? isSolo : (this.categoryVisibility[key] ?? true);

      const row = document.createElement('div');
      row.className = 'layer-row';
      row.innerHTML = `
        <div class="layer-info">
          <div class="layer-badge" style="background: ${cat.color}"></div>
          <span class="layer-name">${cat.label}<span class="layer-count">(${cnt})</span></span>
        </div>
        <div class="layer-controls">
          <button class="btn-layer-solo ${isSolo ? 'active' : ''}" data-solo-cat="${key}" title="Solo Category">Solo</button>
          <button class="btn-layer-eye" data-cat-eye="${key}" title="Toggle Visibility" style="opacity: ${isVis ? '1.0' : '0.3'}">👁</button>
        </div>
      `;

      row.querySelector('.btn-layer-solo').addEventListener('click', () => {
        if (this.activeSolo === key) {
          this.activeSolo = null;
          this.builder.soloCategory(null);
          this.fitCameraToBounds(this.computeEffectiveBounds(null), false);
        } else {
          this.activeSolo = key;
          this.builder.soloCategory(key);
          this.fitCameraToBounds(this.computeEffectiveBounds(key), false);
        }
        this.populateLayersList();
      });

      row.querySelector('.btn-layer-eye').addEventListener('click', () => {
        if (this.activeSolo !== null) {
          this.activeSolo = null;
          this.builder.soloCategory(null);
        }
        const nextVis = !(this.categoryVisibility[key] ?? true);
        this.categoryVisibility[key] = nextVis;
        this.builder.setCategoryVisible(key, nextVis);
        this.populateLayersList();
      });

      container.appendChild(row);
    });

    // 2. Global Scene Layers
    const sysHeader = document.createElement('div');
    sysHeader.className = 'layer-section-title';
    sysHeader.innerHTML = `<span>${t.sys_section_title}</span>`;
    container.appendChild(sysHeader);

    const layerDefs = [
      { id: 'roads', name: t.layer_roads, color: '#95a5a6', allowSolo: true },
      { id: 'envelopes', name: t.layer_envelopes, color: '#2ecc71', allowSolo: false },
      { id: 'buildings', name: t.layer_buildings, color: '#f39c12', allowSolo: false },
      { id: 'parcels', name: t.layer_parcels, color: '#3498db', allowSolo: false },
      { id: 'props', name: t.layer_props, color: '#27ae60', allowSolo: false },
      { id: 'traffic', name: t.layer_traffic, color: '#e74c3c', allowSolo: false },
      { id: 'boundaries', name: t.layer_boundaries, color: '#e67e22', allowSolo: false },
      { id: 'plinth', name: t.layer_plinth, color: '#7f8c8d', allowSolo: false }
    ];

    layerDefs.forEach(l => {
      const isVis = l.id === 'envelopes'
        ? this.envelopesActive
        : (this.builder.layers[l.id]?.visible ?? true);
      const isSolo = l.allowSolo && this.activeSolo === l.id;

      const row = document.createElement('div');
      row.className = 'layer-row';
      row.innerHTML = `
        <div class="layer-info">
          <div class="layer-badge" style="background: ${l.color}"></div>
          <span class="layer-name">${l.name}</span>
        </div>
        <div class="layer-controls">
          ${l.allowSolo ? `<button class="btn-layer-solo ${isSolo ? 'active' : ''}" data-solo-cat="${l.id}" title="Solo">Solo</button>` : ''}
          <button class="btn-layer-eye" data-layer="${l.id}" title="Toggle Visibility" style="opacity: ${isVis ? '1.0' : '0.3'}">👁</button>
        </div>
      `;

      const btnSolo = row.querySelector('.btn-layer-solo');
      if (btnSolo) {
        btnSolo.addEventListener('click', () => {
          if (this.activeSolo === l.id) {
            this.activeSolo = null;
            this.builder.soloCategory(null);
          } else {
            this.activeSolo = l.id;
            this.builder.soloCategory(l.id);
          }
          this.populateLayersList();
        });
      }

      const btnEye = row.querySelector('.btn-layer-eye');
      btnEye.addEventListener('click', () => {
        if (l.id === 'envelopes') {
          this.setEnvelopesActive(!this.envelopesActive);
          return;
        }
        const curr = this.builder.layers[l.id]?.visible ?? true;
        this.builder.setLayerVisible(l.id, !curr);
        btnEye.style.opacity = !curr ? '1.0' : '0.3';
      });

      container.appendChild(row);
    });
  }

  updateKPIDrawer(kpis) {
    if (!kpis) return;
    const grid = document.getElementById('kpi-grid');
    grid.innerHTML = '';
    const t = I18N[this.currentLang];

    const formatNum = (n, dec = 0) => n ? Number(n).toLocaleString(undefined, { maximumFractionDigits: dec }) : '0';

    const cards = [
      { label: t.kpi_parcels, val: formatNum(kpis.parcel_count) },
      { label: t.kpi_buildings, val: formatNum(kpis.building_count) },
      { label: t.kpi_total_area, val: `${formatNum(kpis.total_plan_area_m2)} m²` },
      { label: t.kpi_built_footprint, val: `${formatNum(kpis.built_footprint_m2)} m²` },
      { label: t.kpi_avg_taks, val: Number(kpis.avg_taks || 0).toFixed(2) },
      { label: t.kpi_total_gfa, val: `${formatNum(kpis.total_gfa_m2)} m²` },
      { label: t.kpi_avg_kaks, val: Number(kpis.avg_kaks || 0).toFixed(2) },
      { label: t.kpi_units, val: formatNum(kpis.est_housing_units) },
      { label: t.kpi_population, val: formatNum(kpis.est_population) },
      { label: t.kpi_parking, val: formatNum(kpis.required_parking_spaces) },
      { label: t.kpi_green, val: `${formatNum(kpis.green_area_m2)} m²` },
      { label: t.kpi_green_capita, val: `${Number(kpis.green_per_capita_m2 || 0).toFixed(1)} m²/k` }
    ];

    cards.forEach(c => {
      const card = document.createElement('div');
      card.className = 'kpi-card';
      card.innerHTML = `
        <div class="kpi-card-label">${c.label}</div>
        <div class="kpi-card-value">${c.val}</div>
      `;
      grid.appendChild(card);
    });

    // MPYY Ek-2 Standard: 10.0 m2 green space per capita
    const compBox = document.getElementById('kpi-compliance-container');
    const greenCapita = Number(kpis.green_per_capita_m2 || 0);
    const target = Number(kpis.mpyy_ek2_green_target_m2 || 10.0);

    let statusClass = 'pass';
    let statusMsg = this.currentLang === 'en'
      ? `✔ MPYY Ek-2 Compliant (${greenCapita.toFixed(1)} >= ${target.toFixed(1)} m²/capita)`
      : `✔ MPYY Ek-2 Standardına Uygun (${greenCapita.toFixed(1)} >= ${target.toFixed(1)} m²/kişi)`;

    if (greenCapita < target) {
      statusClass = 'warn';
      statusMsg = this.currentLang === 'en'
        ? `⚠ MPYY Ek-2 Deficit: ${greenCapita.toFixed(1)} < ${target.toFixed(1)} m²/capita`
        : `⚠ MPYY Ek-2 Yeşil Açığı: ${greenCapita.toFixed(1)} < ${target.toFixed(1)} m²/kişi`;
    }

    compBox.innerHTML = `<div class="compliance-badge ${statusClass}">${statusMsg}</div>`;
  }

  updateAnalyticsDrawer(analytics) {
    if (!analytics) return;
    const badgeContainer = document.getElementById('analytics-badges');
    const grid = document.getElementById('analytics-grid');
    if (!grid) return;

    // Badges: Weather source, Prevailing Wind
    const windDir = Number(analytics.wind_dir_deg ?? 45.0);
    const windSpd = Number(analytics.wind_speed_ms ?? 4.2);
    const weatherSrc = analytics.weather_source || (analytics.station_name ? analytics.station_name : 'Default Model');

    badgeContainer.innerHTML = `
      <div class="analytics-badge">📡 ${weatherSrc}</div>
      <div class="analytics-badge">💨 Wind: ${windDir.toFixed(0)}° @ ${windSpd.toFixed(1)} m/s</div>
    `;

    // Analytics summary cards
    const meanUhi = Number(analytics.mean_uhi ?? 28.4);
    const maxUhi = Number(analytics.max_uhi ?? 76.2);
    const meanWindBlock = Number(analytics.mean_wind_blockage ?? 34.0);
    const meanSvf = Number(analytics.mean_svf ?? 0.68);
    const meanOpenness = Number(analytics.mean_view_openness_pct ?? 72.0);
    const risingCnt = Number(analytics.rising_count ?? 0);
    const droppingCnt = Number(analytics.dropping_count ?? 0);

    // v1.2 Microclimate & Compliance Analytics
    const meanSolar = Number(analytics.mean_solar_hours ?? 8.2);
    const meanUtci = Number(analytics.mean_utci_c ?? 26.5);
    const passCnt = analytics.compliance_pass_count ?? (this.sceneData?.buildings?.filter(b => b.compliance_pass !== false).length ?? 0);
    const failCnt = analytics.compliance_fail_count ?? (this.sceneData?.buildings?.filter(b => b.compliance_pass === false).length ?? 0);

    grid.innerHTML = `
      <div class="analytics-card">
        <div class="analytics-card-label">Mean UHI Index</div>
        <div class="analytics-card-value">${meanUhi.toFixed(1)} / 100</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Max UHI Hotspot</div>
        <div class="analytics-card-value" style="color:#f87171">${maxUhi.toFixed(1)}</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Wind Blockage</div>
        <div class="analytics-card-value">${meanWindBlock.toFixed(1)}%</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Mean Sky View (SVF)</div>
        <div class="analytics-card-value">${meanSvf.toFixed(2)}</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">360° View Openness</div>
        <div class="analytics-card-value">${meanOpenness.toFixed(1)}%</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Height Trend (Δ)</div>
        <div class="analytics-card-value" style="font-size:12px;margin-top:5px;">
          <span style="color:#34d399">▲ ${risingCnt}</span> · <span style="color:#f87171">▼ ${droppingCnt}</span>
        </div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Mean Solar Exposure</div>
        <div class="analytics-card-value">${meanSolar.toFixed(1)} h/d</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Mean UTCI Comfort</div>
        <div class="analytics-card-value">${meanUtci.toFixed(1)} °C</div>
      </div>
      <div class="analytics-card">
        <div class="analytics-card-label">Compliance Status</div>
        <div class="analytics-card-value" style="font-size:12px;margin-top:5px;">
          <span style="color:#34d399">✓ ${passCnt} Pass</span> · <span style="color:#f87171">⚠ ${failCnt} Fail</span>
        </div>
      </div>
    `;

    // Render interactive Skyline Elevation Profile SVG chart
    this.renderSkylineChart(analytics.skyline_profile);
  }

  renderSkylineChart(profile) {
    const container = document.getElementById('skyline-chart-svg');
    if (!container) return;

    if (!profile || profile.length === 0) {
      container.innerHTML = `<div style="font-size:11px;color:#94a3b8;font-style:italic;">No elevation profile available</div>`;
      return;
    }

    const maxH = Math.max(30, ...profile.map(p => Number(p.max_h || 0)));
    const w = 380, h = 100;
    const padL = 28, padR = 12, padT = 10, padB = 22;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const n = profile.length;
    let pointsMax = '';
    let pointsMean = '';
    let areaPath = `M ${padL} ${padT + innerH}`;

    profile.forEach((p, idx) => {
      const x = padL + (idx / Math.max(1, n - 1)) * innerW;
      const yMax = padT + innerH - (Number(p.max_h || 0) / maxH) * innerH;
      const yMean = padT + innerH - (Number(p.mean_h || 0) / maxH) * innerH;
      pointsMax += `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${yMax.toFixed(1)} `;
      pointsMean += `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${yMean.toFixed(1)} `;
      areaPath += ` L ${x.toFixed(1)} ${yMax.toFixed(1)}`;
    });
    areaPath += ` L ${padL + innerW} ${padT + innerH} Z`;

    container.innerHTML = `
      <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <!-- Grid lines -->
        <line x1="${padL}" y1="${padT + innerH}" x2="${w - padR}" y2="${padT + innerH}" stroke="rgba(255,255,255,0.15)" stroke-width="1" />
        <line x1="${padL}" y1="${padT + innerH / 2}" x2="${w - padR}" y2="${padT + innerH / 2}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="2,2" stroke-width="1" />
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="2,2" stroke-width="1" />
        
        <!-- Y-Axis labels -->
        <text x="${padL - 4}" y="${padT + 4}" font-size="8" fill="#94a3b8" text-anchor="end">${maxH.toFixed(0)}m</text>
        <text x="${padL - 4}" y="${padT + innerH + 3}" font-size="8" fill="#94a3b8" text-anchor="end">0m</text>

        <!-- Area fill -->
        <path d="${areaPath}" fill="rgba(13,148,136,0.22)" />

        <!-- Polyline Max Height -->
        <path d="${pointsMax}" fill="none" stroke="#2dd4bf" stroke-width="2" />

        <!-- Polyline Mean Height -->
        <path d="${pointsMean}" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="3,2" />

        <!-- Legend -->
        <text x="${w - padR}" y="${padT + 8}" font-size="8" fill="#2dd4bf" text-anchor="end">― Max H</text>
        <text x="${w - padR}" y="${padT + 18}" font-size="8" fill="#f59e0b" text-anchor="end">┄ Mean H</text>
      </svg>
    `;
  }

  exportAnalyticsCSV() {
    const buildings = this.sceneData?.buildings || [];
    if (buildings.length === 0) {
      alert("No building data to export.");
      return;
    }

    const headers = [
      "Building_ID",
      "Category",
      "Floors",
      "Height_m",
      "TAKS",
      "KAKS",
      "UHI_Index",
      "LST_Mean_C",
      "NDVI_Mean",
      "Wind_Frontal_Ratio",
      "Wind_Blockage",
      "SVF",
      "View_Openness_Pct",
      "Height_Delta_m",
      "Height_Trend",
      "Source"
    ];

    let csvContent = "\uFEFF" + headers.join(",") + "\n";

    buildings.forEach(b => {
      const row = [
        `"${b.id || ''}"`,
        `"${b.category || b.group || 'other'}"`,
        b.floors ?? '',
        b.height_m ?? '',
        b.taks ?? '',
        b.kaks ?? '',
        b.uhi_index ?? '',
        b.lst_mean ?? '',
        b.ndvi_mean ?? '',
        b.wind_frontal_ratio ?? '',
        b.wind_blockage_score ?? '',
        b.svf ?? '',
        b.view_openness_pct ?? '',
        b.height_delta_m ?? '',
        `"${b.height_trend || 'stable'}"`,
        `"${b.source || 'parametric'}"`
      ];
      csvContent += row.join(",") + "\n";
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `planoria_research_analytics_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // --- 6. RAYCASTING & FEATURE INSPECTOR ---
  handleRaycast(event, isDoubleClick = false) {
    this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);
    const intersects = this.raycaster.intersectObjects(this.scene.children, true);

    if (intersects.length > 0) {
      const hit = intersects[0];

      // Handle 3D measurement clicks when active (PlanX 3D City clean-room concept)
      if (this.isMeasuring && !isDoubleClick) {
        const t = I18N[this.currentLang];
        const txt = document.getElementById('measure-text');
        if (!this.measureP1) {
          this.measureP1 = hit.point.clone();
          if (txt) txt.textContent = t.measure_click_2;
        } else {
          this.measureP2 = hit.point.clone();
          const res = this.builder?.setMeasurePoints?.(this.measureP1, this.measureP2);
          const dx = this.measureP2.x - this.measureP1.x;
          const dy = this.measureP2.y - this.measureP1.y;
          const dz = this.measureP2.z - this.measureP1.z;
          const d3 = res?.dist3d ?? Math.hypot(dx, dy, dz);
          const dH = res?.horizDist ?? Math.hypot(dx, dz);
          const dY = res?.deltaY ?? dy;
          const grade = res?.gradePct ?? (dH > 0.001 ? (dY / dH) * 100 : 0);
          if (txt) {
            txt.textContent = `3D: ${d3.toFixed(1)}m · Horiz: ${dH.toFixed(1)}m · ΔH: ${dY >= 0 ? '+' : ''}${dY.toFixed(1)}m · Grade: ${grade.toFixed(1)}%`;
          }
        }
        return;
      }

      if (isDoubleClick) {
        // Focus orbit camera on double clicked point
        this.orbitController.focusOn(hit.point, 60);
      }

      // Feature detection
      this.inspectFeatureAt(hit.point);
    }
  }

  pointInRing2D(px, pz, ring) {
    if (!ring || ring.length < 3) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], zi = ring[i][1];
      const xj = ring[j][0], zj = ring[j][1];
      const intersect = ((zi > pz) !== (zj > pz)) &&
        (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  pointInPolyParts(px, pz, parts) {
    for (const poly of parts) {
      if (!poly || !poly[0]) continue;
      if (this.pointInRing2D(px, pz, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (this.pointInRing2D(px, pz, poly[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  distPointToSegment2D(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-8) return Math.hypot(px - ax, pz - az);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }

  inspectFeatureAt(point) {
    if (!this.sceneData) return;

    const px = point.x, pz = point.z;
    let found = null;
    let foundType = 'building';

    // 1. Buildings (exact footprint match, fallback centroid radius)
    if (this.sceneData.buildings) {
      for (const b of this.sceneData.buildings) {
        if (b.footprint && this.pointInRing2D(px, pz, b.footprint)) {
          found = b;
          foundType = 'building';
          break;
        }
      }
      if (!found) {
        for (const b of this.sceneData.buildings) {
          if (b.center) {
            const d = Math.hypot(b.center[0] - px, b.center[1] - pz);
            if (d < Math.max(b.width_m || 10, b.depth_m || 10) * 0.7) {
              found = b;
              foundType = 'building';
              break;
            }
          }
        }
      }
    }

    // 2. Road Carriageways & Centerline Corridors
    if (!found && this.sceneData.roads?.carriageways) {
      for (const cw of this.sceneData.roads.carriageways) {
        const parts = unwrapPolygonParts(cw.rings);
        if (this.pointInPolyParts(px, pz, parts)) {
          found = cw;
          foundType = 'road';
          break;
        }
      }
    }
    if (!found && this.sceneData.roads?.centerlines) {
      for (const cl of this.sceneData.roads.centerlines) {
        const pts = cl.pts || [];
        const halfCorridor = (cl.width_m || 10) * 0.7;
        for (let i = 0; i < pts.length - 1; i++) {
          const d = this.distPointToSegment2D(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
          if (d <= halfCorridor) {
            const cwMatch = (this.sceneData.roads.carriageways || []).find(c =>
              c.id === cl.id.replace('cl_', 'cw_')
            );
            found = cwMatch || cl;
            foundType = 'road';
            break;
          }
        }
        if (found) break;
      }
    }

    // 3. Parcels (exact ring containment)
    if (!found && this.sceneData.parcels) {
      for (const p of this.sceneData.parcels) {
        const parts = unwrapPolygonParts(p.rings);
        if (this.pointInPolyParts(px, pz, parts)) {
          found = p;
          foundType = 'parcel';
          break;
        }
      }
    }

    const emptyBox = document.getElementById('lbl-inspector-empty');
    const detailsBox = document.getElementById('inspector-details');
    const svgBox = document.getElementById('inspector-svg-container');
    if (!found) return;

    emptyBox.style.display = 'none';
    detailsBox.style.display = 'block';
    svgBox.style.display = 'flex';

    if (foundType === 'road') {
      const lanesL = Number(found.lanes_left || 1);
      const lanesR = Number(found.lanes_right || 1);
      const laneW = Number(found.lane_width_m || 3.25);
      const leftSw = Number(found.left_sw_w ?? 2.0);
      const rightSw = Number(found.right_sw_w ?? 2.0);
      const medianW = Number(found.median_w || 0);
      const carriagewayW = (lanesL + lanesR) * laneW;
      const totalWidth = Number(found.width_m || (leftSw + carriagewayW + medianW + rightSw));
      const maxFloors = found.paiy_max_floors || 6;

      detailsBox.innerHTML = `
        <div class="prop-row"><span class="prop-label">Feature Type:</span><span class="prop-val">ROAD CROSS-SECTION</span></div>
        <div class="prop-row"><span class="prop-label">ID:</span><span class="prop-val">${found.id || 'N/A'}</span></div>
        <div class="prop-row"><span class="prop-label">Class:</span><span class="prop-val">${String(found.road_class || 'local').toUpperCase()}</span></div>
        <div class="prop-row"><span class="prop-label">Total ROW Width:</span><span class="prop-val">${totalWidth.toFixed(1)} m</span></div>
        <div class="prop-row"><span class="prop-label">Lanes (L + R):</span><span class="prop-val">${lanesL} + ${lanesR} × ${laneW.toFixed(2)} m</span></div>
        <div class="prop-row"><span class="prop-label">Sidewalks (L / R):</span><span class="prop-val">${leftSw.toFixed(1)} m / ${rightSw.toFixed(1)} m</span></div>
        <div class="prop-row"><span class="prop-label">Median (Refüj):</span><span class="prop-val">${medianW.toFixed(1)} m</span></div>
        <div class="prop-row"><span class="prop-label">PAİY Art. 9 Cap:</span><span class="prop-val">Max ${maxFloors} Floors</span></div>
      `;

      // Dynamic proportional SVG road cross-section diagram
      const sumW = Math.max(1, leftSw + carriagewayW + medianW + rightSw);
      const scale = 196 / sumW;
      const wLSw = Math.max(8, leftSw * scale);
      const wRSw = Math.max(8, rightSw * scale);
      const wLanesL = lanesL * laneW * scale;
      const wMed = medianW > 0.1 ? Math.max(6, medianW * scale) : 0;
      const wLanesR = lanesR * laneW * scale;
      const drawW = wLSw + wLanesL + wMed + wLanesR + wRSw;
      const sx = (240 - drawW) / 2;

      const xLSw = sx;
      const xLanesL = xLSw + wLSw;
      const xMed = xLanesL + wLanesL;
      const xLanesR = xMed + wMed;
      const xRSw = xLanesR + wLanesR;

      let laneMarks = '';
      for (let i = 1; i < lanesL; i++) {
        const lx = (xLanesL + (wLanesL * i) / lanesL).toFixed(1);
        laneMarks += `<line x1="${lx}" y1="42" x2="${lx}" y2="78" stroke="#f8fafc" stroke-width="1" stroke-dasharray="3,2" />`;
      }
      for (let i = 1; i < lanesR; i++) {
        const rx = (xLanesR + (wLanesR * i) / lanesR).toFixed(1);
        laneMarks += `<line x1="${rx}" y1="42" x2="${rx}" y2="78" stroke="#f8fafc" stroke-width="1" stroke-dasharray="3,2" />`;
      }

      svgBox.innerHTML = `
        <svg width="240" height="114" viewBox="0 0 240 114">
          <line x1="${sx.toFixed(1)}" y1="16" x2="${(sx + drawW).toFixed(1)}" y2="16" stroke="#0984e3" stroke-width="1.5" />
          <line x1="${sx.toFixed(1)}" y1="12" x2="${sx.toFixed(1)}" y2="20" stroke="#0984e3" stroke-width="1.5" />
          <line x1="${(sx + drawW).toFixed(1)}" y1="12" x2="${(sx + drawW).toFixed(1)}" y2="20" stroke="#0984e3" stroke-width="1.5" />
          <text x="120" y="12" font-size="9" font-weight="700" fill="currentColor" text-anchor="middle">${totalWidth.toFixed(1)}m ROW · PAİY Max ${maxFloors}F</text>
          <rect x="${xLSw.toFixed(1)}" y="54" width="${wLSw.toFixed(1)}" height="24" fill="#cbd5e1" stroke="#64748b" stroke-width="1" />
          <rect x="${xLanesL.toFixed(1)}" y="58" width="${wLanesL.toFixed(1)}" height="20" fill="#475569" />
          ${wMed > 0
            ? `<rect x="${xMed.toFixed(1)}" y="52" width="${wMed.toFixed(1)}" height="26" fill="#7ca47e" stroke="#4d7c52" stroke-width="1" />`
            : `<line x1="${xMed.toFixed(1)}" y1="58" x2="${xMed.toFixed(1)}" y2="78" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="3,2" />`
          }
          <rect x="${xLanesR.toFixed(1)}" y="58" width="${wLanesR.toFixed(1)}" height="20" fill="#475569" />
          <rect x="${xRSw.toFixed(1)}" y="54" width="${wRSw.toFixed(1)}" height="24" fill="#cbd5e1" stroke="#64748b" stroke-width="1" />
          ${laneMarks}
          <text x="${(xLSw + wLSw / 2).toFixed(1)}" y="92" font-size="8" fill="currentColor" text-anchor="middle">${leftSw.toFixed(1)}m</text>
          <text x="120" y="92" font-size="8" font-weight="600" fill="currentColor" text-anchor="middle">Carriageway ${carriagewayW.toFixed(1)}m</text>
          <text x="${(xRSw + wRSw / 2).toFixed(1)}" y="92" font-size="8" fill="currentColor" text-anchor="middle">${rightSw.toFixed(1)}m</text>
          <text x="120" y="106" font-size="8" fill="#64748b" text-anchor="middle">Sidewalk · ${lanesL}+${lanesR} Lanes · Sidewalk</text>
        </svg>
      `;
      return;
    }

    // Building or Parcel feature details
    let microclimateRows = '';
    if (foundType === 'building') {
      const t = I18N[this.currentLang];
      this.selectedBuilding = found;
      const origFloors = Number(found.floors || 4);
      let currentFloors = this.buildingFloorOverrides.get(found.id) ?? origFloors;

      const uhiVal = found.uhi_index !== undefined ? `${Number(found.uhi_index).toFixed(1)} / 100` : 'N/A';
      const svfVal = found.svf !== undefined ? Number(found.svf).toFixed(2) : 'N/A';
      const openVal = found.view_openness_pct !== undefined ? `${Number(found.view_openness_pct).toFixed(0)}%` : 'N/A';
      const windBlock = found.wind_blockage_score !== undefined ? `${Number(found.wind_blockage_score).toFixed(0)} / 100` : 'N/A';
      const deltaH = found.height_delta_m !== undefined ? `${Number(found.height_delta_m).toFixed(1)}m (${found.height_trend || 'stable'})` : '0.0m';
      const rasterVal = found.lst_mean !== undefined ? `${Number(found.lst_mean).toFixed(1)} °C LST` : (found.ndvi_mean !== undefined ? `${Number(found.ndvi_mean).toFixed(2)} NDVI` : 'No Raster');

      // v1.2 Microclimate & Compliance Badge
      const solarHours = found.solar_hours !== undefined ? Number(found.solar_hours).toFixed(1) : '8.2';
      const utciC = found.utci_c !== undefined ? Number(found.utci_c).toFixed(1) : '26.8';
      const isCompliant = found.compliance_pass !== undefined
        ? Boolean(found.compliance_pass)
        : (Number(found.svf ?? 0.5) >= 0.35 && Number(found.uhi_index ?? 30) <= 72.0 && Number(utciC) <= 36.0);

      const complianceBadge = isCompliant
        ? `<span class="compliance-badge pass">✓ Compliant</span>`
        : `<span class="compliance-badge warn">⚠ Review</span>`;

      microclimateRows = `
        <div class="prop-row"><span class="prop-label">Solar Exposure:</span><span class="prop-val">${solarHours} h/day</span></div>
        <div class="prop-row"><span class="prop-label">UTCI Thermal Comfort:</span><span class="prop-val">${utciC} °C</span></div>
        <div class="prop-row"><span class="prop-label">Compliance Status:</span><span class="prop-val">${complianceBadge}</span></div>
        <div class="prop-row"><span class="prop-label">UHI Vulnerability:</span><span class="prop-val">${uhiVal}</span></div>
        <div class="prop-row"><span class="prop-label">Wind Blockage:</span><span class="prop-val">${windBlock}</span></div>
        <div class="prop-row"><span class="prop-label">Sky View Factor (SVF):</span><span class="prop-val">${svfVal}</span></div>
        <div class="prop-row"><span class="prop-label">360° View Openness:</span><span class="prop-val">${openVal}</span></div>
        <div class="prop-row"><span class="prop-label">Height Δ vs Nbrs:</span><span class="prop-val">${deltaH}</span></div>
        <div class="prop-row"><span class="prop-label">Surface Drape:</span><span class="prop-val">${rasterVal}</span></div>
        <div class="prop-row"><span class="prop-label">Building Source:</span><span class="prop-val">${found.source || 'parametric'}</span></div>
        <button type="button" class="btn-viewshed" id="btn-cast-viewshed">👁 Cast 3D Viewshed</button>

        <!-- Live Building What-If Floor Editor (PlanX Urban Procedural clean-room concept) -->
        <div class="whatif-container">
          <div class="whatif-header">
            <span class="whatif-title">${t.whatif_title}</span>
            <span id="lbl-whatif-val" class="whatif-val">${currentFloors} F</span>
          </div>
          <div class="whatif-controls">
            <button type="button" class="btn-whatif" id="btn-whatif-minus">-1 F</button>
            <button type="button" class="btn-whatif" id="btn-whatif-plus">+1 F</button>
            <button type="button" class="btn-whatif" id="btn-whatif-reset">${t.whatif_reset}</button>
          </div>
          <div id="whatif-delta" class="whatif-delta">Δ Height: 0.0m · Δ GFA: 0 m²</div>
        </div>
      `;
    }

    detailsBox.innerHTML = `
      <div class="prop-row"><span class="prop-label">Feature Type:</span><span class="prop-val">${foundType.toUpperCase()}</span></div>
      <div class="prop-row"><span class="prop-label">ID:</span><span class="prop-val">${found.id || 'N/A'}</span></div>
      <div class="prop-row"><span class="prop-label">Category:</span><span class="prop-val">${found.category || found.mpyy_type || 'N/A'}</span></div>
      <div class="prop-row"><span class="prop-label">Floors:</span><span class="prop-val">${found.floors || 'N/A'}</span></div>
      <div class="prop-row"><span class="prop-label">Height (m):</span><span class="prop-val">${found.height_m || 'N/A'} m</span></div>
      <div class="prop-row"><span class="prop-label">TAKS / KAKS:</span><span class="prop-val">${found.taks ?? '0.35'} / ${found.kaks ?? '1.75'}</span></div>
      <div class="prop-row"><span class="prop-label">Statute Basis:</span><span class="prop-val">${found.law_basis || 'PAIY Art. 9'}</span></div>
      ${microclimateRows}
    `;

    // Wire What-If Floor Editor Buttons
    if (foundType === 'building') {
      const origFloors = Number(found.floors || 4);
      const btnWhatIfMinus = document.getElementById('btn-whatif-minus');
      const btnWhatIfPlus = document.getElementById('btn-whatif-plus');
      const btnWhatIfReset = document.getElementById('btn-whatif-reset');
      const lblWhatIfVal = document.getElementById('lbl-whatif-val');
      const lblWhatIfDelta = document.getElementById('whatif-delta');

      const updateWhatIf = (newFloors) => {
        newFloors = Math.max(1, Math.min(35, newFloors));
        this.buildingFloorOverrides.set(found.id, newFloors);
        if (lblWhatIfVal) lblWhatIfVal.textContent = `${newFloors} F`;

        const previewRes = this.builder?.previewBuildingFloors?.(found, newFloors);
        const floorDiff = newFloors - origFloors;
        const heightDiff = floorDiff * 3.0;
        const footprintArea = found.footprint_area_m2 || ((found.width_m || 15) * (found.depth_m || 15));
        const gfaDiff = previewRes?.deltaGfaM2 ?? (floorDiff * footprintArea);

        if (lblWhatIfDelta) {
          lblWhatIfDelta.textContent = `Δ Height: ${heightDiff >= 0 ? '+' : ''}${heightDiff.toFixed(1)}m · Δ GFA: ${gfaDiff >= 0 ? '+' : ''}${Math.round(gfaDiff)} m²`;
        }
      };

      btnWhatIfMinus?.addEventListener('click', () => {
        const cur = this.buildingFloorOverrides.get(found.id) ?? origFloors;
        updateWhatIf(cur - 1);
      });
      btnWhatIfPlus?.addEventListener('click', () => {
        const cur = this.buildingFloorOverrides.get(found.id) ?? origFloors;
        updateWhatIf(cur + 1);
      });
      btnWhatIfReset?.addEventListener('click', () => {
        this.buildingFloorOverrides.delete(found.id);
        this.builder?.clearWhatIfPreview?.();
        if (lblWhatIfVal) lblWhatIfVal.textContent = `${origFloors} F`;
        if (lblWhatIfDelta) lblWhatIfDelta.textContent = `Δ Height: 0.0m · Δ GFA: 0 m²`;
      });
    }

    // Wire Cast 3D Viewshed button
    const btnViewshed = document.getElementById('btn-cast-viewshed');
    if (btnViewshed) {
      btnViewshed.addEventListener('click', () => {
        this.builder.showViewshedForBuilding?.(found);
      });
    }

    // Auto-call viewshed if active mode is 'viewshed'
    if (this.activeDisplayMode === 'viewshed' && foundType === 'building') {
      this.builder.showViewshedForBuilding?.(found);
    }

    // Render architectural SVG cross-section
    const h = Number(found.height_m || 15);
    const w = Number(found.width_m || 16);
    const boxH = Math.min(72, Math.max(18, h * 2.1));
    const boxW = Math.min(90, Math.max(24, w * 2.4));
    const boxX = (220 - boxW) / 2;
    const boxY = 92 - boxH;
    svgBox.innerHTML = `
      <svg width="220" height="110" viewBox="0 0 220 110">
        <line x1="12" y1="92" x2="208" y2="92" stroke="#64748b" stroke-width="2" />
        <rect x="${boxX.toFixed(1)}" y="${boxY.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" fill="#0984e3" fill-opacity="0.28" stroke="#0984e3" stroke-width="1.8" />
        <line x1="${boxX.toFixed(1)}" y1="95" x2="${boxX.toFixed(1)}" y2="103" stroke="#e74c3c" stroke-width="1.5" />
        <line x1="${Math.max(16, boxX - 28).toFixed(1)}" y1="95" x2="${Math.max(16, boxX - 28).toFixed(1)}" y2="103" stroke="#e74c3c" stroke-width="1.5" />
        <text x="${Math.max(24, boxX - 14).toFixed(1)}" y="106" font-size="8.5" fill="#e74c3c" text-anchor="middle">${found.front_setback ?? 5.0}m</text>
        <text x="110" y="${(boxY + boxH / 2 + 4).toFixed(1)}" font-size="10" font-weight="700" fill="currentColor" text-anchor="middle">${h.toFixed(1)}m (${found.floors || Math.round(h / 3)}F)</text>
      </svg>
    `;
  }

  // --- 6.5. CAMERA STUDIO, AI RENDER & 2D MINIMAP METHODS ---

  setQualityPreset(preset) {
    this.currentQuality = preset;
    document.querySelectorAll('#quality-pills .pill-btn-sm').forEach(b => {
      b.classList.toggle('active', b.dataset.quality === preset);
    });
    if (this.builder && typeof this.builder.setQualityPreset === 'function') {
      this.builder.setQualityPreset(preset, this.renderer, this.sunLight);
    }
  }

  setAtmosphereMode(mode) {
    this.currentAtmosphere = mode;
    document.querySelectorAll('#atmo-pills .pill-btn-sm').forEach(b => {
      b.classList.toggle('active', b.dataset.atmo === mode);
    });
    const vfMood = document.getElementById('vf-mood-select');
    if (vfMood && vfMood.value !== mode) {
      vfMood.value = mode;
    }

    if (this.builder && typeof this.builder.setAtmosphereMode === 'function') {
      this.builder.setAtmosphereMode(mode, this.sunLight, this.ambientLight, this.scene);
    }
    if (this.localLifeManager && typeof this.localLifeManager.setNightMode === 'function') {
      this.localLifeManager.setNightMode(mode === 'night');
    }

    // Sync hour slider and position
    if (mode === 'day') {
      this.sunHour = 13.5;
    } else if (mode === 'golden') {
      this.sunHour = 18.25;
    } else if (mode === 'night') {
      this.sunHour = 22.0;
    }
    const rngHour = document.getElementById('rng-sun-hour');
    if (rngHour) rngHour.value = this.sunHour;
    const lblHour = document.getElementById('lbl-sun-time');
    if (lblHour) lblHour.textContent = this.formatSunTime(this.sunHour);
    this.updateSunPosition(this.sunHour, this.solarDeclination);
  }

  initMinimap() {
    this.minimapCanvas = document.getElementById('minimap-canvas');
    if (this.minimapCanvas) {
      this.minimapCtx = this.minimapCanvas.getContext('2d');
    }
  }

  updateMinimap() {
    if (this.activeNavMode !== 'avatar' || !this.avatarController) return;
    const now = performance.now();
    if (now - this.minimapLastUpdate < 40) return; // throttle ~25 FPS
    this.minimapLastUpdate = now;

    if (!this.minimapCtx) {
      this.initMinimap();
      if (!this.minimapCtx) return;
    }
    const ctx = this.minimapCtx;
    const w = 180;
    const h = 180;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, w, h);

    const pos = this.avatarController.position;
    if (!pos) return;

    const rotY = this.avatarController.rotationY || 0;
    const scale = 1.35; // ~1.35px per meter (radius ~66m visible)
    const cx = w / 2;
    const cz = h / 2;

    ctx.save();
    ctx.translate(cx, cz);

    // Draw nearby parcels (using real sceneData.parcels rings!)
    const parcels = this.sceneData?.parcels || [];
    for (let i = 0; i < parcels.length; i++) {
      const p = parcels[i];
      const parts = p.rings ? unwrapPolygonParts(p.rings) : (p.points ? [[p.points]] : []);
      if (!parts || !parts.length) continue;

      ctx.fillStyle = p.color || '#334155';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';

      for (let pi = 0; pi < parts.length; pi++) {
        const ring = parts[pi]?.[0];
        if (!ring || ring.length < 3) continue;
        ctx.beginPath();
        for (let j = 0; j < ring.length; j++) {
          const pt = ring[j];
          if (!pt || pt.length < 2) continue;
          const mx = (pt[0] - pos.x) * scale;
          const mz = (pt[1] - pos.z) * scale;
          if (j === 0) ctx.moveTo(mx, mz);
          else ctx.lineTo(mx, mz);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Draw nearby road centerlines (objects with .pts array OR bare coordinate arrays)
    const roads = this.sceneData?.roads?.centerlines || [];
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < roads.length; i++) {
      const item = roads[i];
      const pts = Array.isArray(item) ? item : (item?.pts || []);
      if (!pts || pts.length < 2) continue;

      ctx.beginPath();
      let started = false;
      for (let j = 0; j < pts.length; j++) {
        const pt = pts[j];
        if (!pt || pt.length < 2) continue;
        const rx = (pt[0] - pos.x) * scale;
        const rz = (pt[1] - pos.z) * scale;
        if (!started) {
          ctx.moveTo(rx, rz);
          started = true;
        } else {
          ctx.lineTo(rx, rz);
        }
      }
      if (started) ctx.stroke();
    }

    // Draw Avatar Center Dot & FOV Wedge (Avatar faces -Z rotated by rotY)
    ctx.globalAlpha = 1.0;
    const coneAngle = 0.52;
    const coneLen = 30;
    const dirX = -Math.sin(rotY);
    const dirZ = -Math.cos(rotY);
    const baseAngle = Math.atan2(dirZ, dirX);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneLen, baseAngle - coneAngle, baseAngle + coneAngle);
    ctx.closePath();
    ctx.fillStyle = 'rgba(20, 184, 166, 0.38)';
    ctx.fill();
    ctx.strokeStyle = '#14b8a6';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Glowing position dot
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#00d2d3';
    ctx.shadowColor = '#00d2d3';
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();

    // Live EPSG:5253 coordinates
    const origE = this.sceneData?.meta?.origin_easting ?? 500000.0;
    const origN = this.sceneData?.meta?.origin_northing ?? 4200000.0;
    const realE = (origE + pos.x).toFixed(1);
    const realN = (origN - pos.z).toFixed(1);

    const elE = document.getElementById('minimap-coords-e');
    const elN = document.getElementById('minimap-coords-n');
    if (elE) elE.textContent = `E: ${realE}`;
    if (elN) elN.textContent = `N: ${realN}`;
  }

  openCameraStudio() {
    const overlay = document.getElementById('viewfinder-overlay');
    if (overlay) overlay.style.display = 'block';
    const vfMood = document.getElementById('vf-mood-select');
    if (vfMood) vfMood.value = this.currentAtmosphere || 'day';
  }

  closeCameraStudio() {
    const overlay = document.getElementById('viewfinder-overlay');
    if (overlay) overlay.style.display = 'none';
  }

  captureViewportToDataUrl(resolution = '2k') {
    let targetW = 1920;
    let targetH = 1080;
    if (resolution === '2k') {
      targetW = 2560;
      targetH = 1440;
    } else if (resolution === '4k') {
      targetW = 3840;
      targetH = 2160;
    }

    const prevAspect = this.camera.aspect;
    this.camera.aspect = targetW / targetH;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(targetW, targetH, false);
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    // Restore viewport size
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);

    return dataUrl;
  }

  captureAndOpenRenderStudio() {
    const resSelect = document.getElementById('vf-resolution-select');
    const res = resSelect ? resSelect.value : '2k';

    const dataUrl = this.captureViewportToDataUrl(res);
    this.capturedSnapshot = dataUrl;

    this.closeCameraStudio();

    const modal = document.getElementById('render-result-modal');
    if (modal) modal.style.display = 'flex';

    const imgBefore = document.getElementById('compare-before');
    if (imgBefore) imgBefore.src = dataUrl;

    // Apply Instant Offline Studio Enhancer
    const enhancedUrl = this.applyStudioEnhancer(dataUrl);
    this.enhancedSnapshot = enhancedUrl;
    this.aiRenderSnapshot = null;

    const imgAfter = document.getElementById('compare-after');
    if (imgAfter) imgAfter.src = enhancedUrl;

    const badgeAfter = document.getElementById('lbl-badge-after');
    if (badgeAfter) badgeAfter.textContent = I18N[this.currentLang].badge_after_enhanced;

    document.getElementById('btn-apply-enhancer')?.classList.add('active');
    document.getElementById('btn-show-original')?.classList.remove('active');

    // Reset slider
    const afterCont = document.getElementById('compare-after-container');
    const divider = document.getElementById('compare-divider');
    if (afterCont) afterCont.style.width = '50%';
    if (divider) divider.style.left = '50%';

    // Generate prompt
    const promptText = this.generateArchitecturalPrompt();
    const promptArea = document.getElementById('ai-prompt-text');
    if (promptArea) promptArea.value = promptText;

    const statusEl = document.getElementById('ai-render-status');
    if (statusEl) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
    }
  }

  applyStudioEnhancer(sourceDataUrl) {
    const img = new Image();
    img.src = sourceDataUrl;

    const canvas = document.createElement('canvas');
    canvas.width = img.width || 1920;
    canvas.height = img.height || 1080;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    const len = d.length;

    // S-curve contrast LUT
    const sLut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const s = x * x * (3 - 2 * x);
      const mapped = s * 0.92 + x * 0.08;
      sLut[i] = Math.max(0, Math.min(255, Math.round(mapped * 255)));
    }

    // 1. Filmic Contrast & Tone Curve + Architectural Warmth
    for (let i = 0; i < len; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      r = sLut[r];
      g = sLut[g];
      b = sLut[b];

      // Subtle architectural sun warmth
      r = Math.min(255, r * 1.03);
      b = Math.max(0, b * 0.985);

      // Micro-saturation
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = Math.min(255, Math.max(0, gray + (r - gray) * 1.12));
      g = Math.min(255, Math.max(0, gray + (g - gray) * 1.12));
      b = Math.min(255, Math.max(0, gray + (b - gray) * 1.12));

      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    ctx.putImageData(imgData, 0, 0);

    // 2. Soft Architectural Vignette
    const w = canvas.width;
    const h = canvas.height;
    const gradient = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.75);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    return canvas.toDataURL('image/png');
  }

  generateArchitecturalPrompt() {
    let viewDesc = 'elevated architectural perspective view';
    if (this.activeNavMode === 'avatar') {
      viewDesc = 'ground-level pedestrian street view with eye-level perspective';
    } else if (this.activeNavMode === 'drone') {
      viewDesc = 'cinematic low-altitude drone aerial view looking across the district';
    } else if (this.camera.position.y > 150) {
      viewDesc = 'high-altitude master plan bird-eye aerial visualization';
    }

    let atmoDesc = 'clear bright daylight with crisp architectural shadows and Mediterranean blue sky';
    if (this.currentAtmosphere === 'golden') {
      atmoDesc = 'warm golden hour late afternoon sunset lighting, amber rim light, long dramatic shadows';
    } else if (this.currentAtmosphere === 'night') {
      atmoDesc = 'atmospheric blue hour twilight, warm glowing building interiors, modern LED streetlights illuminated';
    }

    const landmarks = [];
    const buildings = this.sceneData?.buildings || [];
    let hasMosque = false, hasHospital = false, hasStadium = false, hasCommercial = false, hasPark = false;

    for (let i = 0; i < Math.min(buildings.length, 300); i++) {
      const b = buildings[i];
      const grp = b.group || '';
      if (grp === 'worship' || b.special?.mosque) hasMosque = true;
      if (grp === 'health' || b.special?.hospital) hasHospital = true;
      if (grp === 'social_sports' || b.special?.stadium) hasStadium = true;
      if (grp === 'commercial' || grp === 'mixed_use') hasCommercial = true;
      if (grp === 'green' || grp === 'park_green') hasPark = true;
    }

    if (hasMosque) landmarks.push('contemporary Turkish mosque with elegant minaret and stone dome');
    if (hasHospital) landmarks.push('modern healthcare hospital campus with rooftop helipad');
    if (hasStadium) landmarks.push('curved architectural sports stadium');
    if (hasCommercial) landmarks.push('bustling pedestrian promenades with tree-lined sidewalk cafes and boutique shopfronts');
    if (hasPark) landmarks.push('lush Mediterranean urban park with olive trees and manicured lawns');

    const landmarkStr = landmarks.length > 0 ? landmarks.join(', ') + ', ' : '';

    return `High-class architectural photography of a planned urban district in Turkey, ${viewDesc}, ${landmarkStr}contemporary sustainable architecture, clean paved asphalt roads with pedestrian crossings, realistic vehicle traffic, realistic trees and vegetation, ${atmoDesc}, ArchDaily and Dezeen feature quality, 8k resolution, photorealistic textures, hyper-detailed.`;
  }

  async executeAIRender() {
    const statusEl = document.getElementById('ai-render-status');
    const btnCta = document.getElementById('btn-trigger-ai-render');
    const provider = document.getElementById('ai-provider-select')?.value || 'pollinations';
    const apiKey = document.getElementById('ai-api-key')?.value || '';
    const endpointUrl = document.getElementById('ai-endpoint-url')?.value || '';
    const prompt = document.getElementById('ai-prompt-text')?.value || '';
    const negPrompt = document.getElementById('ai-neg-prompt-text')?.value || '';
    const strength = parseFloat(document.getElementById('rng-ai-strength')?.value || '0.60');

    if (btnCta) btnCta.disabled = true;

    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.className = 'ai-render-status loading';
      statusEl.innerHTML = `<span class="spinner-inline"></span> ${I18N[this.currentLang].rendering_ai_status || 'Rendering photorealistic AI view...'}`;
    }

    const payload = {
      image_base64: this.capturedSnapshot,
      prompt: prompt,
      negative_prompt: negPrompt,
      provider: provider,
      api_key: apiKey,
      endpoint_url: endpointUrl,
      mode: this.activeNavMode,
      time_of_day: this.currentAtmosphere,
      strength: strength
    };

    try {
      const resp = await fetch('/api/ai_render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const result = await resp.json().catch(() => ({}));
      if (resp.ok && result.status === 'success' && result.image_base64) {
        this.aiRenderSnapshot = result.image_base64;
        const imgAfter = document.getElementById('compare-after');
        if (imgAfter) imgAfter.src = result.image_base64;

        const badgeAfter = document.getElementById('lbl-badge-after');
        if (badgeAfter) badgeAfter.textContent = I18N[this.currentLang].badge_after_ai;

        document.getElementById('btn-apply-enhancer')?.classList.remove('active');
        document.getElementById('btn-show-original')?.classList.remove('active');

        if (statusEl) {
          statusEl.className = 'ai-render-status';
          statusEl.textContent = `✓ ${result.info || 'Rendered via Built-in Free AI (Flux, No API Key Required).'}`;
        }
      } else {
        // Transparent fallback if using pollinations or if fallback available
        if (provider === 'pollinations' || result.fallback_available) {
          if (!this.enhancedSnapshot && this.capturedSnapshot) {
            this.enhancedSnapshot = this.applyStudioEnhancer(this.capturedSnapshot);
          }
          const imgAfter = document.getElementById('compare-after');
          if (imgAfter && this.enhancedSnapshot) imgAfter.src = this.enhancedSnapshot;

          const badgeAfter = document.getElementById('lbl-badge-after');
          if (badgeAfter) badgeAfter.textContent = I18N[this.currentLang].badge_after_enhanced;

          document.getElementById('btn-apply-enhancer')?.classList.add('active');
          document.getElementById('btn-show-original')?.classList.remove('active');

          if (statusEl) {
            statusEl.className = 'ai-render-status offline-fallback';
            statusEl.textContent = `⚡ ${I18N[this.currentLang].offline_fallback_status || 'Offline Mode: Studio Enhancer Applied'}`;
          }
        } else {
          if (statusEl) {
            statusEl.className = 'ai-render-status error';
            statusEl.textContent = `⚠ ${result.error || 'AI Render failed. Check server connection or API key.'}`;
          }
        }
      }
    } catch (err) {
      // Local server / network unreachable fallback
      if (this.capturedSnapshot) {
        if (!this.enhancedSnapshot) {
          this.enhancedSnapshot = this.applyStudioEnhancer(this.capturedSnapshot);
        }
        const imgAfter = document.getElementById('compare-after');
        if (imgAfter && this.enhancedSnapshot) imgAfter.src = this.enhancedSnapshot;

        const badgeAfter = document.getElementById('lbl-badge-after');
        if (badgeAfter) badgeAfter.textContent = I18N[this.currentLang].badge_after_enhanced;

        document.getElementById('btn-apply-enhancer')?.classList.add('active');
        document.getElementById('btn-show-original')?.classList.remove('active');
      }

      if (statusEl) {
        statusEl.className = 'ai-render-status offline-fallback';
        statusEl.textContent = `⚡ ${I18N[this.currentLang].offline_fallback_status || 'Offline Mode: Studio Enhancer Applied'}`;
      }
    } finally {
      if (btnCta) btnCta.disabled = false;
    }
  }

  exportForExternalAI() {
    const prompt = document.getElementById('ai-prompt-text')?.value || '';
    if (navigator.clipboard && prompt) {
      navigator.clipboard.writeText(prompt);
    }

    if (this.capturedSnapshot) {
      const a = document.createElement('a');
      a.href = this.capturedSnapshot;
      a.download = `planoria_render_source_${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    const statusEl = document.getElementById('ai-render-status');
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.className = 'ai-render-status';
      statusEl.textContent = I18N[this.currentLang].prompt_copied;
    }
  }

  downloadPresentationPNG() {
    const imgAfter = document.getElementById('compare-after');
    const targetUrl = imgAfter?.src || this.enhancedSnapshot || this.capturedSnapshot;
    if (!targetUrl) return;

    const a = document.createElement('a');
    a.href = targetUrl;
    a.download = `planoria_architectural_render_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  initComparisonSlider() {
    const divider = document.getElementById('compare-divider');
    const afterCont = document.getElementById('compare-after-container');
    const wrapper = document.getElementById('compare-wrapper');
    if (!divider || !afterCont || !wrapper) return;

    let isDragging = false;

    const moveSlider = clientX => {
      const rect = wrapper.getBoundingClientRect();
      let x = clientX - rect.left;
      x = Math.max(0, Math.min(x, rect.width));
      const pct = (x / rect.width) * 100;
      divider.style.left = `${pct}%`;
      afterCont.style.width = `${pct}%`;
    };

    divider.addEventListener('mousedown', e => {
      isDragging = true;
      e.preventDefault();
    });

    window.addEventListener('mousemove', e => {
      if (!isDragging) return;
      moveSlider(e.clientX);
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    divider.addEventListener('touchstart', e => {
      isDragging = true;
    });

    window.addEventListener('touchmove', e => {
      if (!isDragging || !e.touches[0]) return;
      moveSlider(e.touches[0].clientX);
    });

    window.addEventListener('touchend', () => {
      isDragging = false;
    });
  }

  // --- 7. MAIN RENDER LOOP ---
  startLoop() {
    let lastTime = performance.now();
    let frameCount = 0;
    let lastFpsUpdate = performance.now();

    const fpsEl = document.getElementById('diag-fps');
    const drawEl = document.getElementById('diag-draw');
    const triEl = document.getElementById('diag-tri');

    const animate = time => {
      requestAnimationFrame(animate);

      const delta = Math.min(0.1, (time - lastTime) / 1000);
      lastTime = time;

      // Update active navigation controller
      if (this.activeNavMode === 'orbit') {
        this.orbitController.update(delta);
      } else if (this.activeNavMode === 'avatar') {
        this.avatarController.update(delta);
        const telem = this.avatarController.getTelemetry?.();
        if (telem) {
          const telEl = document.getElementById('avatar-telemetry');
          if (telEl) {
            telEl.textContent = `${telem.gradePct >= 0 ? '+' : ''}${telem.gradePct.toFixed(1)}% · ${telem.speedKmh.toFixed(1)} km/h`;
          }
        }
      } else if (this.activeNavMode === 'drone') {
        this.droneDirector.update(delta);
      }

      // Update living traffic simulation
      if (this.builder.trafficManager) {
        if (typeof this.builder.trafficManager.update === 'function') {
          this.builder.trafficManager.update(delta, this.avatarController?.position, this.activeNavMode === 'avatar');
        }
      }

      // Update Avatar-Mode Local Living Bubble (active ONLY in avatar mode)
      if (this.activeNavMode === 'avatar' && this.localLifeManager) {
        this.localLifeManager.update(delta, this.avatarController.position);
      }

      // Update dynamic wind animation (streamlines & particle trails)
      if (this.builder.updateWindAnimation) {
        this.builder.updateWindAnimation(delta);
      }

      // Update dynamic atmosphere effects (stars, celestial sky uniforms)
      if (typeof this.builder.updateAtmosphere === 'function') {
        this.builder.updateAtmosphere(delta);
      }

      // Update 2D Plan Minimap (active ONLY in avatar mode!)
      if (this.activeNavMode === 'avatar') {
        this.updateMinimap();
      }

      this.renderer.render(this.scene, this.camera);

      // Diagnostic readout (FPS, Draw Calls, Triangles)
      frameCount++;
      if (time - lastFpsUpdate >= 500) {
        const fps = Math.round((frameCount * 1000) / (time - lastFpsUpdate));
        if (fpsEl) fpsEl.textContent = fps;
        if (drawEl) drawEl.textContent = this.renderer.info.render.calls;
        if (triEl) triEl.textContent = this.renderer.info.render.triangles.toLocaleString();
        frameCount = 0;
        lastFpsUpdate = time;
      }
    };

    requestAnimationFrame(animate);
  }
}

// Instantiate cleanly whether DOMContentLoaded has already fired or not
const bootPlanoria = () => {
  if (!window.app) {
    window.app = new PlanoriaApp();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootPlanoria, { once: true });
} else {
  bootPlanoria();
}
