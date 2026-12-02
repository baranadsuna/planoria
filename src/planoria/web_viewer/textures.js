/**
 * Planoria 3D Studio - Procedural PBR Canvas Textures
 * 100% Offline, Zero external CDN dependencies.
 * Generates day albedo and night emissive maps on HTML5 Canvas.
 */

import * as THREE from './vendor/three.module.min.js';

class TextureGenerator {
  constructor() {
    this.cache = new Map();
    this.anisotropy = 4;
  }

  createCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    return { canvas, ctx };
  }

  toTexture(canvas, repeatX = 1, repeatY = 1) {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.anisotropy = this.anisotropy;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /**
   * Multi-tier residential facade with muted realistic dark slate-blue glass.
   */
  getResidentialFacade(isNight = false) {
    return this.getResidentialPaletteFacade(0, isNight);
  }

  /**
   * 6 Refined Realistic Mediterranean / Turkish Architectural Palettes (100% Zero Cyan Glazing!)
   * Palettes:
   * 0: Aegean warm limestone / cream stucco + rusticated base + graphite rails
   * 1: Soft sandstone / warm apricot plaster + white cornices + terracotta balcony accents
   * 2: Crisp modern off-white + graphite horizontal balcony ribbon rails + charcoal mullions
   * 3: Warm taupe / champagne stucco + bronze window frames + stone plinth
   * 4: Sage-grey modern plaster + warm sienna accent bands + dark aluminum frames
   * 5: Terracotta-brick & ivory architectural precast + elegant window surrounds
   */
  getResidentialPaletteFacade(variant = 0, isNight = false) {
    const v = Math.abs(variant % 6);
    const key = `res_palette_${v}_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    const configs = [
      // 0: Aegean warm limestone / cream stucco
      { wall: '#f5f0e6', plinth: '#d8cfbe', trim: '#cfc4b0', accent: '#334155', rail: '#1e293b', glass: '#1e293b', floors: 3, winPerFloor: 4 },
      // 1: Soft sandstone / warm apricot plaster
      { wall: '#ebd9c8', plinth: '#cbb6a3', trim: '#ffffff', accent: '#9a3412', rail: '#ffffff', glass: '#1e293b', floors: 3, winPerFloor: 3 },
      // 2: Crisp modern off-white + graphite balcony rails
      { wall: '#e8ecf1', plinth: '#94a3b8', trim: '#64748b', accent: '#334155', rail: '#1e293b', glass: '#1e293b', floors: 4, winPerFloor: 4 },
      // 3: Warm taupe / champagne stucco
      { wall: '#ded4c5', plinth: '#b8ab96', trim: '#f1ede6', accent: '#78350f', rail: '#451a03', glass: '#1e293b', floors: 3, winPerFloor: 4 },
      // 4: Sage-grey modern plaster
      { wall: '#d8dfd5', plinth: '#9da89b', trim: '#b5937a', accent: '#7c5e47', rail: '#334155', glass: '#1e293b', floors: 4, winPerFloor: 4 },
      // 5: Terracotta-brick & ivory architectural precast
      { wall: '#f3ede2', plinth: '#9a3412', trim: '#c2410c', accent: '#7c2d12', rail: '#1e293b', glass: '#1e293b', floors: 3, winPerFloor: 4 }
    ];

    const cfg = configs[v];

    if (isNight) {
      ctx.fillStyle = '#060911';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Main wall plaster / render
      ctx.fillStyle = cfg.wall;
      ctx.fillRect(0, 0, w, h);

      // Organic subtle plaster texture stipple
      ctx.fillStyle = 'rgba(0,0,0,0.022)';
      for (let i = 0; i < 400; i++) {
        ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }

      // Ground floor base plinth (bottom 22% of height)
      const plinthY = h * 0.78;
      ctx.fillStyle = cfg.plinth;
      ctx.fillRect(0, plinthY, w, h * 0.22);

      // Rusticated stone course lines on ground floor
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2;
      for (let y = plinthY; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // Horizontal cornice trims at floor lines
      ctx.fillStyle = cfg.trim;
      const floorH = plinthY / cfg.floors;
      for (let f = 1; f <= cfg.floors; f++) {
        ctx.fillRect(0, f * floorH - 6, w, 6);
      }
    }

    // Windows & Balconies across upper residential levels
    const upperH = h * 0.78;
    const floorH = upperH / cfg.floors;
    const colW = w / cfg.winPerFloor;

    for (let f = 0; f < cfg.floors; f++) {
      const fy = f * floorH;

      for (let c = 0; c < cfg.winPerFloor; c++) {
        const wx = c * colW + 28;
        const wy = fy + 20;
        const ww = colW - 56;
        const wh = floorH - 44;

        if (isNight) {
          // Warm illuminated windows with realistic occupancy
          const isLit = ((f * 7 + c * 11 + v * 3) % 4) !== 0;
          if (isLit) {
            const glowGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
            glowGrad.addColorStop(0, '#fffbeb');
            glowGrad.addColorStop(0.5, (f + c + v) % 2 === 0 ? '#fde047' : '#fed7aa');
            glowGrad.addColorStop(1, '#f59e0b');
            ctx.fillStyle = glowGrad;
            ctx.fillRect(wx, wy, ww, wh);

            // Window frame / mullion dark silhouette
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 2.5;
            ctx.strokeRect(wx, wy, ww, wh);
            ctx.beginPath();
            ctx.moveTo(wx + ww * 0.5, wy);
            ctx.lineTo(wx + ww * 0.5, wy + wh);
            ctx.stroke();
          } else {
            // Unlit window (dark glass)
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(wx, wy, ww, wh);
          }
        } else {
          // Window surround / sill
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
          ctx.fillStyle = cfg.trim;
          ctx.fillRect(wx - 6, wy + wh, ww + 12, 6); // Stone sill

          // Muted realistic dark slate-blue reflective glass (NEVER cyan!)
          const glassGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
          glassGrad.addColorStop(0, '#334155');
          glassGrad.addColorStop(0.35, '#1e293b');
          glassGrad.addColorStop(1, '#0f172a');
          ctx.fillStyle = glassGrad;
          ctx.fillRect(wx, wy, ww, wh);

          // Subtle soft white sky glint
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.beginPath();
          ctx.moveTo(wx, wy);
          ctx.lineTo(wx + ww * 0.5, wy);
          ctx.lineTo(wx + ww * 0.2, wy + wh);
          ctx.lineTo(wx, wy + wh);
          ctx.closePath();
          ctx.fill();

          // Architectural window frame & mullion
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(wx, wy, ww, wh);
          ctx.beginPath();
          ctx.moveTo(wx + ww * 0.5, wy);
          ctx.lineTo(wx + ww * 0.5, wy + wh);
          ctx.moveTo(wx, wy + wh * 0.42);
          ctx.lineTo(wx + ww, wy + wh * 0.42);
          ctx.stroke();

          // Balcony railing for alternate bays
          if ((c + f) % 2 === 1) {
            const railY = wy + wh - 16;
            ctx.fillStyle = cfg.rail;
            ctx.fillRect(wx - 2, railY, ww + 4, 3);
            ctx.strokeStyle = cfg.rail;
            ctx.lineWidth = 1.5;
            for (let rx = wx + 4; rx < wx + ww; rx += 10) {
              ctx.beginPath();
              ctx.moveTo(rx, railY);
              ctx.lineTo(rx, wy + wh + 4);
              ctx.stroke();
            }
          }
        }
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Modern glass tower curtain wall
   */
  getGlassTowerFacade(isNight = false) {
    const key = `glass_tower_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#060a10';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Reflective blue-gray tint
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, '#537895');
      skyGrad.addColorStop(0.5, '#7fa3bf');
      skyGrad.addColorStop(1, '#3b5a74');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);
    }

    const cols = 4;
    const rows = 4;
    const cellW = w / cols;
    const cellH = h / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cellW;
        const y = r * cellH;

        if (isNight) {
          const lit = (r * 3 + c * 5) % 2 === 0;
          if (lit) {
            ctx.fillStyle = (r + c) % 3 === 0 ? '#f1f2f6' : '#ffeaa7';
            ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
          }
        } else {
          // Mullions (aluminum frames)
          ctx.strokeStyle = '#1e272e';
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, cellW, cellH);

          // Horizontal sunshade/spandrel band
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(x + 2, y + cellH - 8, cellW - 4, 6);
        }
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Commercial retail + office curtain wall
   */
  getCommercialFacade(isNight = false) {
    const key = `comm_facade_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#080c14';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#2d3436';
      ctx.fillRect(0, 0, w, h);
    }

    // Grid panels
    const cols = 4, rows = 4;
    const cw = w / cols, ch = h / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + 4;
        const y = r * ch + 4;
        const pw = cw - 8;
        const ph = ch - 8;

        if (isNight) {
          if ((r * 2 + c) % 3 !== 1) {
            ctx.fillStyle = '#ffeaa7';
            ctx.fillRect(x, y, pw, ph);
          }
        } else {
          const g = ctx.createLinearGradient(x, y, x, y + ph);
          g.addColorStop(0, '#4a69bd');
          g.addColorStop(1, '#1e3799');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, pw, ph);

          ctx.strokeStyle = '#636e72';
          ctx.lineWidth = 3;
          ctx.strokeRect(x, y, pw, ph);
        }
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Institutional school plaster + wide horizontal ribbon windows + navy/teal mullions
   * Crisp cream/ivory institutional walls clearly distinct from residential apartments.
   */
  getSchoolFacade(isNight = false) {
    const key = `school_facade_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#080c14';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Crisp institutional cream/ivory plaster
      ctx.fillStyle = '#f5f2eb';
      ctx.fillRect(0, 0, w, h);

      // Clean horizontal precast concrete floor band accents
      ctx.fillStyle = '#ded7c8';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h * 0.33, w, 14);
      ctx.fillRect(0, h * 0.66, w, 14);
      ctx.fillRect(0, h - 16, w, 16);

      // Ground floor institutional plinth band
      ctx.fillStyle = '#d1c7b7';
      ctx.fillRect(0, h - 36, w, 36);

      // Institutional navy entrance accent on ground floor center
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(w * 0.38, h - 48, w * 0.24, 48);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(w * 0.40, h - 42, w * 0.20, 6);
    }

    // Wide horizontal ribbon classroom windows with navy & teal architectural mullions
    const floors = 3;
    const fH = h / floors;
    for (let f = 0; f < floors; f++) {
      const wy = f * fH + 28;
      const wh = fH - 58;

      if (isNight) {
        // Warm institutional classroom lighting
        const grad = ctx.createLinearGradient(16, wy, 16, wy + wh);
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(1, '#eab308');
        ctx.fillStyle = grad;
        ctx.fillRect(16, wy, w - 32, wh);
      } else {
        // Continuous concrete sill / lintel
        ctx.fillStyle = '#e2ded4';
        ctx.fillRect(12, wy - 4, w - 24, wh + 8);

        // Modern educational classroom glass (muted slate-blue reflection)
        const glassGrad = ctx.createLinearGradient(16, wy, 16, wy + wh);
        glassGrad.addColorStop(0, '#334155');
        glassGrad.addColorStop(0.35, '#1e293b');
        glassGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = glassGrad;
        ctx.fillRect(16, wy, w - 32, wh);

        // Crisp reflective glare
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.beginPath();
        ctx.moveTo(16, wy);
        ctx.lineTo(w * 0.45, wy);
        ctx.lineTo(w * 0.25, wy + wh);
        ctx.lineTo(16, wy + wh);
        ctx.closePath();
        ctx.fill();

        // Architectural window mullions (Navy / Teal)
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 3;
        ctx.strokeRect(16, wy, w - 32, wh);

        ctx.strokeStyle = '#1e3a8a';
        ctx.lineWidth = 2.5;
        const colW = (w - 32) / 6;
        for (let c = 1; c < 6; c++) {
          ctx.beginPath();
          ctx.moveTo(16 + c * colW, wy);
          ctx.lineTo(16 + c * colW, wy + wh);
          ctx.stroke();
        }
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Ottoman limestone ashlar (küfeki taşı)
   */
  getKufekiStone() {
    const key = 'kufeki_stone';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Warm cream limestone base
    ctx.fillStyle = '#eee4d1';
    ctx.fillRect(0, 0, w, h);

    // Stone block ashlar joints
    const blockH = 32;
    const blockW = 64;

    ctx.strokeStyle = '#b8aa93';
    ctx.lineWidth = 2;

    for (let y = 0; y < h; y += blockH) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();

      const offset = (Math.floor(y / blockH) % 2) * (blockW / 2);
      for (let x = offset; x < w; x += blockW) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + blockH);
        ctx.stroke();

        // Subtle block shade variation
        ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
        ctx.fillRect(x + 2, y + 2, blockW - 4, blockH - 4);
      }
    }

    const tex = this.toTexture(canvas, 2, 2);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Industrial corrugated steel sheet
   */
  getCorrugatedSteel() {
    const key = 'corrugated_steel';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    ctx.fillStyle = '#7f8c8d';
    ctx.fillRect(0, 0, w, h);

    // Vertical ribbed sinusoidal gradient
    const ribW = 16;
    for (let x = 0; x < w; x += ribW) {
      const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
      g.addColorStop(0, '#555f61');
      g.addColorStop(0.5, '#bdc3c7');
      g.addColorStop(1, '#4a5355');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, ribW, h);
    }

    const tex = this.toTexture(canvas, 2, 2);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Terracotta roof tiles
   */
  getTerracottaTiles() {
    const key = 'terracotta_tiles';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    ctx.fillStyle = '#b33927';
    ctx.fillRect(0, 0, w, h);

    // Horizontal curved tile rows
    const tileH = 20;
    const tileW = 24;

    for (let y = 0; y < h; y += tileH) {
      for (let x = 0; x < w; x += tileW) {
        const g = ctx.createLinearGradient(x, y, x + tileW, y);
        g.addColorStop(0, '#78281f');
        g.addColorStop(0.5, '#d9534f');
        g.addColorStop(1, '#641e16');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, tileW - 2, tileH - 3);

        // Tile edge drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x, y + tileH - 3, tileW, 3);
      }
    }

    const tex = this.toTexture(canvas, 4, 4);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Lead dome patina (Ottoman mosque domes)
   */
  getLeadDomePatina() {
    const key = 'lead_patina';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Blue-gray weathered lead sheets
    ctx.fillStyle = '#4a5b68';
    ctx.fillRect(0, 0, w, h);

    // Radial seam ribs
    ctx.strokeStyle = '#2c3a44';
    ctx.lineWidth = 3;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      // Soft highlight next to rib
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x + 2, 0, 8, h);
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Clean matte dark urban asphalt (#282c32) with fine natural aggregate speckle and subtle wear.
   */
  getAsphalt() {
    const key = 'asphalt';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Clean matte dark urban asphalt base (#282c32)
    ctx.fillStyle = '#282c32';
    ctx.fillRect(0, 0, w, h);

    // Fine natural mineral aggregate grain speckle
    for (let i = 0; i < 9000; i++) {
      const lum = Math.floor(34 + Math.random() * 26);
      ctx.fillStyle = `rgb(${lum},${lum + 1},${lum + 3})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.2, 1.2);
    }

    // Subtle realistic surface wear (soft diffuse variation, NO loud stripes)
    for (let i = 0; i < 600; i++) {
      const lum = Math.floor(45 + Math.random() * 15);
      ctx.fillStyle = `rgba(${lum},${lum},${lum},0.12)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
    }

    // Fine bitumen micro-texture
    ctx.fillStyle = 'rgba(15, 23, 42, 0.15)';
    for (let i = 0; i < 1200; i++) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.0);
    }

    const tex = this.toTexture(canvas, 8, 8);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Crisp, clean smooth matte architectural concrete sidewalk (#d6dae0)
   * with subtle fine mineral grain and faint straight expansion joints (NO diagonal/herringbone lines).
   */
  getPaverSidewalk() {
    const key = 'paver_sidewalk';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Smooth matte architectural concrete base
    ctx.fillStyle = '#d6dae0';
    ctx.fillRect(0, 0, w, h);

    // Very subtle fine concrete mineral grain noise
    for (let i = 0; i < 5000; i++) {
      const lum = Math.floor(205 + Math.random() * 22);
      ctx.fillStyle = `rgba(${lum},${lum + 1},${lum + 3},0.35)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.2, 1.2);
    }
    for (let i = 0; i < 2200; i++) {
      const darkLum = Math.floor(180 + Math.random() * 18);
      ctx.fillStyle = `rgba(${darkLum},${darkLum + 2},${darkLum + 4},0.20)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.0);
    }

    // Soft faint straight concrete expansion joints (clean modular rectangular slabs)
    const slabW = 128;
    const slabH = 128;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += slabW) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += slabH) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const tex = this.toTexture(canvas, 4, 4);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Lawn grass
   */
  getGrass() {
    const key = 'grass';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    ctx.fillStyle = '#27ae60';
    ctx.fillRect(0, 0, w, h);

    // Blade color noise
    for (let i = 0; i < 4000; i++) {
      const g = Math.floor(130 + Math.random() * 70);
      ctx.fillStyle = `rgb(30,${g},45)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }

    const tex = this.toTexture(canvas, 6, 6);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Zebra crosswalk stripes
   */
  getZebraCrosswalk() {
    const key = 'zebra_crosswalk';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Asphalt ground
    ctx.fillStyle = '#1e272e';
    ctx.fillRect(0, 0, w, h);

    // White zebra stripes across width
    const stripeW = 32;
    const gap = 24;
    ctx.fillStyle = '#f5f6fa';

    for (let x = 12; x < w - 12; x += stripeW + gap) {
      ctx.fillRect(x, 16, stripeW, h - 32);
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Basketball or Football sports court
   */
  getSportsCourt(kind = 'basketball') {
    const key = `court_${kind}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (kind === 'football') {
      // Lush turf green
      ctx.fillStyle = '#218c74';
      ctx.fillRect(0, 0, w, h);

      // Alternating turf mowing bands
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      for (let x = 0; x < w; x += 64) {
        ctx.fillRect(x, 0, 32, h);
      }

      // White regulation markings
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.strokeRect(16, 16, w - 32, h - 32);

      // Halfway line & center circle
      ctx.beginPath();
      ctx.moveTo(w / 2, 16);
      ctx.lineTo(w / 2, h - 16);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 40, 0, Math.PI * 2);
      ctx.stroke();

      // Penalty areas
      ctx.strokeRect(16, (h - 120) / 2, 60, 120);
      ctx.strokeRect(w - 76, (h - 120) / 2, 60, 120);
    } else {
      // Basketball acrylic court (blue perimeter, terracotta key/center)
      ctx.fillStyle = '#2980b9';
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#d35400';
      ctx.fillRect(24, 24, w - 48, h - 48);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.strokeRect(24, 24, w - 48, h - 48);

      // Half court line & center circle
      ctx.beginPath();
      ctx.moveTo(w / 2, 24);
      ctx.lineTo(w / 2, h - 24);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 36, 0, Math.PI * 2);
      ctx.stroke();

      // Key / 3-point lines on left and right
      ctx.strokeRect(24, (h - 80) / 2, 70, 80);
      ctx.strokeRect(w - 94, (h - 80) / 2, 70, 80);
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Turkish Flag (geometric construction according to Turkish Flag Law No. 2893)
   */
  getTurkishFlag() {
    const key = 'turkish_flag';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 600, h = 400; // 3:2 ratio
    const { canvas, ctx } = this.createCanvas(w, h);

    // Flag red
    ctx.fillStyle = '#e30a17';
    ctx.fillRect(0, 0, w, h);

    // Crescent (Hilal)
    const G = h;
    const A = G / 2; // distance from hoist to center of outer circle
    const B = G / 2; // radius of outer circle = 0.5 G -> diameter = G
    const C = 0.0625 * G; // distance between center of outer and inner circle
    const D = 0.4 * G; // diameter of inner circle = 0.4 G -> radius = 0.2 G
    const R_outer = B / 2; // radius
    const R_inner = D / 2;

    const cx_outer = A;
    const cy = G / 2;
    const cx_inner = cx_outer + C;

    // Draw outer white circle
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx_outer, cy, R_outer, 0, Math.PI * 2);
    ctx.fill();

    // Clip inner red circle
    ctx.fillStyle = '#e30a17';
    ctx.beginPath();
    ctx.arc(cx_inner, cy, R_inner, 0, Math.PI * 2);
    ctx.fill();

    // Five-pointed Star (Yıldız)
    // Star center: distance from center of inner circle to star circle center = 1/3 G = 0.333 G
    const starCenterX = cx_inner + 0.333 * G;
    const starCenterY = cy;
    const starRadius = 0.125 * G; // radius of circle circumscribing star tips

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    // One tip points directly at the crescent center (-x axis)
    const startAngle = Math.PI; // pointing towards -X
    for (let i = 0; i < 5; i++) {
      const angle = startAngle + (i * 4 * Math.PI) / 5;
      const x = starCenterX + starRadius * Math.cos(angle);
      const y = starCenterY + starRadius * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Crisp Park Path (Warm decomposed granite / stabilized gravel with subtle stone speckles)
   */
  getParkPathTexture() {
    const key = 'park_path';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Warm earth stone base
    ctx.fillStyle = '#d6cfc2';
    ctx.fillRect(0, 0, w, h);

    // Natural stone fleck variation
    for (let i = 0; i < 1800; i++) {
      const rx = Math.random() * w;
      const ry = Math.random() * h;
      const rad = 0.8 + Math.random() * 2.2;
      const shade = Math.random();
      ctx.fillStyle = shade > 0.6 ? '#ede8dc' : (shade > 0.3 ? '#b8ae9c' : '#9c917f');
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = this.toTexture(canvas, 4, 4);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Architectural Travertine Plaza Pavers
   */
  getTravertinePlaza() {
    const key = 'travertine_plaza';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Travertine stone slab base
    ctx.fillStyle = '#e2dcd0';
    ctx.fillRect(0, 0, w, h);

    // Paver grid lines
    ctx.strokeStyle = '#c5bcaa';
    ctx.lineWidth = 3;
    const grid = 64;
    for (let x = 0; x <= w; x += grid) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += grid) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Subtle stone veins
    ctx.fillStyle = 'rgba(180, 168, 150, 0.12)';
    for (let i = 0; i < 300; i++) {
      ctx.fillRect(Math.random() * w, Math.random() * h, Math.random() * 16 + 4, 2);
    }

    const tex = this.toTexture(canvas, 2, 2);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Modern Glazed Commercial Retail Storefront (Podium & Mixed-Use Base)
   */
  getCommercialStorefront(isNight = false) {
    const key = `storefront_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, w, h);
    }

    // Modern floor-to-ceiling boutique glazing bays
    const bays = 4;
    const bayW = w / bays;
    for (let i = 0; i < bays; i++) {
      const bx = i * bayW + 8;
      const bw = bayW - 16;
      const by = 24;
      const bh = h - 48;

      if (isNight) {
        // Warm interior showcase lighting
        const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(0.5, '#fde047');
        grad.addColorStop(1, '#eab308');
        ctx.fillStyle = grad;
        ctx.fillRect(bx, by, bw, bh);
      } else {
        // Deep modern glass with sky/environment gradient
        const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
        grad.addColorStop(0, '#334155');
        grad.addColorStop(0.3, '#1e293b');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(bx, by, bw, bh);

        // Crisp reflective diagonal glare
        ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + bw * 0.6, by);
        ctx.lineTo(bx + bw * 0.2, by + bh);
        ctx.lineTo(bx, by + bh);
        ctx.closePath();
        ctx.fill();
      }

      // Anthracite architectural mullions
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4;
      ctx.strokeRect(bx, by, bw, bh);
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * 3 Distinct Industrial & Logistics Hall Facade Variants:
   * Variant 0: Corrugated slate logistics warehouse with high loading-bay doors & clerestory strip
   * Variant 1: Clean-tech modern white precast + teal architectural ribbon fascia
   * Variant 2: Dark industrial steel + warm amber safety stripe & sawtooth clerestory
   */
  getIndustrialVariantFacade(variant = 0, isNight = false) {
    const v = Math.abs(variant % 3);
    const key = `industrial_var_${v}_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (v === 0) {
      // Variant 0: Corrugated slate logistics warehouse with high loading bay
      if (isNight) {
        ctx.fillStyle = '#0a0f1d';
        ctx.fillRect(0, 0, w, h);
      } else {
        // Lower precast concrete dock (bottom 30%)
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(0, h * 0.70, w, h * 0.30);

        // Precast concrete expansion joints
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        for (let x = 0; x < w; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, h * 0.70);
          ctx.lineTo(x, h);
          ctx.stroke();
        }

        // Upper corrugated slate grey sandwich cladding
        ctx.fillStyle = '#475569';
        ctx.fillRect(0, 0, w, h * 0.70);
        for (let x = 0; x < w; x += 16) {
          const ribGrad = ctx.createLinearGradient(x, 0, x + 16, 0);
          ribGrad.addColorStop(0, '#334155');
          ribGrad.addColorStop(0.5, '#64748b');
          ribGrad.addColorStop(1, '#1e293b');
          ctx.fillStyle = ribGrad;
          ctx.fillRect(x, 0, 16, h * 0.70);
        }
      }

      // 2 High industrial sectional overhead loading bay doors
      const doorW = 160, doorH = 150;
      [50, 300].forEach(dx => {
        const dy = h - doorH - 12;
        if (isNight) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(dx, dy, doorW, doorH);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.strokeRect(dx, dy, doorW, doorH);
        } else {
          ctx.fillStyle = '#334155';
          ctx.fillRect(dx, dy, doorW, doorH);
          // Horizontal slats
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 2;
          for (let y = dy; y < dy + doorH; y += 18) {
            ctx.beginPath();
            ctx.moveTo(dx, y);
            ctx.lineTo(dx + doorW, y);
            ctx.stroke();
          }
          // Yellow safety rubber bumper perimeter
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 3;
          ctx.strokeRect(dx, dy, doorW, doorH);
        }
      });

      // Clerestory ribbon windows near roof
      const cY = 32, cH = 54;
      if (isNight) {
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(24, cY, w - 48, cH);
      } else {
        const gGrad = ctx.createLinearGradient(0, cY, 0, cY + cH);
        gGrad.addColorStop(0, '#334155');
        gGrad.addColorStop(0.4, '#1e293b');
        gGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = gGrad;
        ctx.fillRect(24, cY, w - 48, cH);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(24, cY, w - 48, cH);
        for (let x = 24; x < w - 48; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, cY);
          ctx.lineTo(x, cY + cH);
          ctx.stroke();
        }
      }
    } else if (v === 1) {
      // Variant 1: Clean-tech modern white precast + teal architectural ribbon fascia
      if (isNight) {
        ctx.fillStyle = '#060911';
        ctx.fillRect(0, 0, w, h);
      } else {
        // Crisp clean-tech off-white architectural precast
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(0, 0, w, h);

        // Modular panel seams
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        for (let y = 0; y < h; y += 96) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        for (let x = 0; x < w; x += 128) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }

        // Bold teal architectural ribbon fascia band
        ctx.fillStyle = '#0d9488';
        ctx.fillRect(0, h * 0.40, w, 28);
        ctx.fillStyle = '#14b8a6';
        ctx.fillRect(0, h * 0.40 + 24, w, 4);
      }

      // Clean glazed corporate entrance bay
      const gX = 40, gW = w - 80, gY = h * 0.52, gH = h * 0.42;
      if (isNight) {
        ctx.fillStyle = '#dcfce7';
        ctx.fillRect(gX, gY, gW, gH);
      } else {
        const cGrad = ctx.createLinearGradient(0, gY, 0, gY + gH);
        cGrad.addColorStop(0, '#334155');
        cGrad.addColorStop(0.35, '#1e293b');
        cGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = cGrad;
        ctx.fillRect(gX, gY, gW, gH);

        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 3;
        ctx.strokeRect(gX, gY, gW, gH);
        for (let x = gX; x < gX + gW; x += 64) {
          ctx.beginPath();
          ctx.moveTo(x, gY);
          ctx.lineTo(x, gY + gH);
          ctx.stroke();
        }
      }
    } else {
      // Variant 2: Dark industrial steel + warm amber safety stripe
      if (isNight) {
        ctx.fillStyle = '#0b0f19';
        ctx.fillRect(0, 0, w, h);
      } else {
        // Deep anthracite steel cladding
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);

        // Vertical ribbing
        for (let x = 0; x < w; x += 12) {
          ctx.fillStyle = x % 24 === 0 ? '#334155' : '#0f172a';
          ctx.fillRect(x, 0, 6, h);
        }

        // High-visibility diagonal hazard / amber safety stripe
        ctx.fillStyle = '#d97706';
        ctx.fillRect(0, h * 0.72, w, 18);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(0, h * 0.72 + 14, w, 4);
      }

      // Heavy industrial loading dock
      const dX = 80, dW = w - 160, dY = h * 0.45, dH = h * 0.45;
      if (isNight) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(dX, dY, dW, dH);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3;
        ctx.strokeRect(dX, dY, dW, dH);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(dX, dY, dW, dH);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 4;
        ctx.strokeRect(dX, dY, dW, dH);
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Realistic Industrial & Warehouse Cladding (default variant 0)
   */
  getIndustrialFacade(isNight = false) {
    return this.getIndustrialVariantFacade(0, isNight);
  }

  /**
   * 4 Classic Turkish Ground-Floor Shopfront Variations (Bakkal/Market, Fırın/Cafe, Banka/Tech, Butik/Çarşı)
   * High-contrast architectural glazing, refined muted slate-blue glass, single top fascia signboard banner,
   * dark marble plinth base, and warm interior showcases at night.
   */
  getTurkishShopfront(variant = 0, isNight = false) {
    const v = Math.abs(variant % 4);
    const key = `turkish_shopfront_${v}_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Style configs for 4 bold commercial variants
    const styles = [
      // 0: Eczane / Süpermarket (Bold Emerald Green fascia banner + illuminated vitrine)
      { frame: '#059669', banner: '#047857', base: '#f8fafc', accent: '#065f46', glow: '#dcfce7', title: 'ECZANE · MARKET' },
      // 1: Fırın / Pastane / Cafe (Rich Terracotta / Warm Espresso fascia + warm golden display)
      { frame: '#c2410c', banner: '#9a3412', base: '#fef3c7', accent: '#7c2d12', glow: '#fed7aa', title: 'FIRIN · PASTANESİ' },
      // 2: Banka / Finans (Deep Navy Blue fascia + silver/white display trim)
      { frame: '#1e3a8a', banner: '#172554', base: '#f1f5f9', accent: '#1e40af', glow: '#e0e7ff', title: 'BANKA · ŞUBE' },
      // 3: Butik / Çarşı / Moda (Warm Amber / Charcoal Boutique fascia + warm interior showcase)
      { frame: '#d97706', banner: '#b45309', base: '#fffbeb', accent: '#92400e', glow: '#fef08a', title: 'BUTİK · MODA' }
    ];

    const st = styles[v];

    if (isNight) {
      ctx.fillStyle = '#060911';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Masonry / Plaster storefront surround
      ctx.fillStyle = st.base;
      ctx.fillRect(0, 0, w, h);
    }

    // 1. Single Top Fascia Banner along top 20% (height 96px)
    const bannerH = 96;
    ctx.fillStyle = st.banner;
    ctx.fillRect(0, 0, w, bannerH);

    // Architectural metallic accent trim below banner
    ctx.fillStyle = isNight ? '#fde047' : '#ffffff';
    ctx.fillRect(0, bannerH - 4, w, 4);

    // Signboard typography (clean bold Turkish lettering)
    ctx.fillStyle = isNight ? '#fef08a' : '#ffffff';
    ctx.font = '900 28px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.title, w / 2, bannerH * 0.48);

    // 2. Bottom Marble Plinth / Kickplate (bottom 10%, height 52px)
    const plinthH = 52;
    const plinthY = h - plinthH;
    ctx.fillStyle = isNight ? '#0a0e17' : '#1e293b';
    ctx.fillRect(0, plinthY, w, plinthH);

    // Subtle granite vein line on plinth
    if (!isNight) {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, plinthY, w, plinthH);
    }

    // 3. Tall Dark-Framed Display Vitrines + Central Glazed Entrance Door (middle 70%)
    const vitrineY = bannerH + 8;
    const vitrineH = plinthY - vitrineY - 8;
    const vitrineW = (w - 44) * 0.38;
    const doorW = (w - 44) * 0.24;

    const drawBay = (bx, bw, isDoor = false) => {
      if (isNight) {
        // Warmly illuminated interior showcase
        const grad = ctx.createLinearGradient(bx, vitrineY, bx, vitrineY + vitrineH);
        grad.addColorStop(0, st.glow);
        grad.addColorStop(0.5, '#fef08a');
        grad.addColorStop(1, '#f59e0b');
        ctx.fillStyle = grad;
        ctx.fillRect(bx, vitrineY, bw, vitrineH);

        // Dark charcoal aluminum frame outline
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx, vitrineY, bw, vitrineH);

        // Internal transom bar
        ctx.beginPath();
        ctx.moveTo(bx, vitrineY + vitrineH * 0.26);
        ctx.lineTo(bx + bw, vitrineY + vitrineH * 0.26);
        ctx.stroke();
      } else {
        // Muted realistic dark slate-blue glass (NEVER cyan!)
        const glassGrad = ctx.createLinearGradient(bx, vitrineY, bx, vitrineY + vitrineH);
        glassGrad.addColorStop(0, '#334155');
        glassGrad.addColorStop(0.32, '#1e293b');
        glassGrad.addColorStop(1, '#090d16');
        ctx.fillStyle = glassGrad;
        ctx.fillRect(bx, vitrineY, bw, vitrineH);

        // Crisp reflective glare
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.beginPath();
        ctx.moveTo(bx, vitrineY);
        ctx.lineTo(bx + bw * 0.55, vitrineY);
        ctx.lineTo(bx + bw * 0.18, vitrineY + vitrineH);
        ctx.lineTo(bx, vitrineY + vitrineH);
        ctx.closePath();
        ctx.fill();

        // Dark charcoal aluminum commercial mullion frame
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx, vitrineY, bw, vitrineH);

        // Horizontal transom bar
        ctx.beginPath();
        ctx.moveTo(bx, vitrineY + vitrineH * 0.26);
        ctx.lineTo(bx + bw, vitrineY + vitrineH * 0.26);
        ctx.stroke();

        // If door: vertical handle & kickplate
        if (isDoor) {
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(bx + bw * 0.8, vitrineY + vitrineH * 0.45);
          ctx.lineTo(bx + bw * 0.8, vitrineY + vitrineH * 0.65);
          ctx.stroke();
        }
      }
    };

    drawBay(14, vitrineW, false);
    drawBay(14 + vitrineW + 8, doorW, true);
    drawBay(14 + vitrineW + doorW + 16, vitrineW, false);

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Striped Canvas Awning Texture (Terracotta/Cream, Espresso/Beige, Emerald/White, Navy/Cream)
   */
  getStripedAwning(variant = 0) {
    const v = Math.abs(variant % 4);
    const key = `striped_awning_${v}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 256, h = 256;
    const { canvas, ctx } = this.createCanvas(w, h);

    const palette = [
      { c0: '#c2410c', c1: '#fffbeb' }, // Terracotta / Cream
      { c0: '#78350f', c1: '#fde68a' }, // Espresso / Beige
      { c0: '#059669', c1: '#ffffff' }, // Emerald / White
      { c0: '#1e3a8a', c1: '#f1f5f9' }  // Navy / Cream
    ];

    const pal = palette[v];
    const stripeW = 32;

    for (let x = 0; x < w; x += stripeW * 2) {
      ctx.fillStyle = pal.c0;
      ctx.fillRect(x, 0, stripeW, h);
      ctx.fillStyle = pal.c1;
      ctx.fillRect(x + stripeW, 0, stripeW, h);
    }

    // Canvas fabric weave overlay
    ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1);
    }

    const tex = this.toTexture(canvas, 2, 2);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Agricultural furrowed soil & olive grove terrain texture
   */
  getAgricultureFurrows() {
    const key = 'agri_furrows';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Warm Mediterranean olive earth base
    ctx.fillStyle = '#657d38';
    ctx.fillRect(0, 0, w, h);

    // Parallel plowed furrows
    const furrowStep = 24;
    for (let y = 0; y < h; y += furrowStep) {
      const grad = ctx.createLinearGradient(0, y, 0, y + furrowStep);
      grad.addColorStop(0, '#4b5e29');
      grad.addColorStop(0.5, '#788e40');
      grad.addColorStop(1, '#3e4e22');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, w, furrowStep);
    }

    // Subtle soil stipple
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    for (let i = 0; i < 400; i++) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
    }

    const tex = this.toTexture(canvas, 4, 4);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Asphalt with crisp white parking bay lines
   */
  getParkingAsphalt() {
    const key = 'parking_asphalt';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Dark asphalt base
    ctx.fillStyle = '#26292d';
    ctx.fillRect(0, 0, w, h);

    // Asphalt aggregate speckle
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let i = 0; i < 500; i++) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }

    // Crisp white parking stall lines
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;

    // Driving lane divider
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Top parking stalls
    const stallW = 64;
    for (let x = 0; x <= w; x += stallW) {
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, h / 2 - 16);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x, h / 2 + 16);
      ctx.lineTo(x, h - 16);
      ctx.stroke();
    }

    const tex = this.toTexture(canvas, 2, 2);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Residential Sparse: Warm Aegean cream/lime stucco + wooden shuttered windows + rustic stone base
   */
  getResidentialSparseFacade(isNight = false) {
    return this.getResidentialPaletteFacade(0, isNight);
  }

  /**
   * Residential Low: Soft Mediterranean warm sand/apricot plaster + recessed terracotta balconies + white trim
   */
  getResidentialLowFacade(isNight = false) {
    return this.getResidentialPaletteFacade(1, isNight);
  }

  /**
   * Residential Medium: Variant 0 warm taupe/champagne stucco; Variant 1 sage-grey modern plaster
   */
  getResidentialMediumFacade(variant = 0, isNight = false) {
    return this.getResidentialPaletteFacade((variant % 2 === 0) ? 3 : 4, isNight);
  }

  /**
   * Residential High: Contemporary cool ivory architectural precast + wide balcony ribbons
   */
  getResidentialHighFacade(isNight = false) {
    return this.getResidentialPaletteFacade(2, isNight);
  }

  /**
   * Residential Dev: Terracotta-brick & ivory architectural precast
   */
  getResidentialDevFacade(isNight = false) {
    return this.getResidentialPaletteFacade(5, isNight);
  }

  /**
   * Mixed-Use Upper: Sleek contemporary warm champagne/cream composite cladding + dark bronze mullions
   */
  getMixedUseUpperFacade(isNight = false) {
    return this.getResidentialPaletteFacade(3, isNight);
  }

  /**
   * Clinical Hospital Facade: Pure white & sky-blue ribbon windows + bold Red-Cross medical emblem strip
   */
  getHealthHospitalFacade(isNight = false) {
    const key = `health_hospital_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#080c14';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Clinical pure white plaster / precast panels
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);

      // Hospital sky-blue horizontal accent bands
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h * 0.33, w, 10);
      ctx.fillRect(0, h * 0.66, w, 10);
      ctx.fillRect(0, h - 20, w, 20);

      // Upper floor Red-Cross medical emblem badge
      const crossCx = w * 0.5;
      const crossCy = 36;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(crossCx, crossCy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Red cross
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(crossCx - 5, crossCy - 16, 10, 32);
      ctx.fillRect(crossCx - 16, crossCy - 5, 32, 10);
    }

    // Wide horizontal clinical ribbon windows
    const floors = 3;
    const floorH = h / floors;
    for (let f = 0; f < floors; f++) {
      const fy = f * floorH + 30;
      const fh = floorH - 56;

      if (isNight) {
        // Bright hospital ward / emergency lighting
        const g = ctx.createLinearGradient(16, fy, 16, fy + fh);
        g.addColorStop(0, '#f8fafc');
        g.addColorStop(1, '#e0f2fe');
        ctx.fillStyle = g;
        ctx.fillRect(16, fy, w - 32, fh);
      } else {
        const gGrad = ctx.createLinearGradient(16, fy, 16, fy + fh);
        gGrad.addColorStop(0, '#334155');
        gGrad.addColorStop(0.3, '#1e293b');
        gGrad.addColorStop(1, '#0c1a2e');
        ctx.fillStyle = gGrad;
        ctx.fillRect(16, fy, w - 32, fh);

        // White clinical mullions
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.strokeRect(16, fy, w - 32, fh);
        const colW = (w - 32) / 6;
        for (let c = 1; c < 6; c++) {
          ctx.beginPath();
          ctx.moveTo(16 + c * colW, fy);
          ctx.lineTo(16 + c * colW, fy + fh);
          ctx.stroke();
        }
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Sports Hall: Architectural white/silver ribbed steel & clerestory glass arena cladding
   */
  getSportsHallFacade(isNight = false) {
    const key = `sports_hall_${isNight}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    if (isNight) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
    } else {
      // White/silver ribbed steel facade
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, w, h);

      // Vertical corrugated ribs
      const ribW = 16;
      for (let x = 0; x < w; x += ribW) {
        const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
        g.addColorStop(0, '#cbd5e1');
        g.addColorStop(0.5, '#ffffff');
        g.addColorStop(1, '#94a3b8');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, ribW, h);
      }

      // Athletic navy blue foundation plinth
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(0, h - 44, w, 44);
    }

    // High clerestory arena ribbon window
    const winY = h * 0.14;
    const winH = h * 0.28;

    if (isNight) {
      const g = ctx.createLinearGradient(16, winY, 16, winY + winH);
      g.addColorStop(0, '#fef08a');
      g.addColorStop(1, '#f59e0b');
      ctx.fillStyle = g;
      ctx.fillRect(16, winY, w - 32, winH);
    } else {
      const gGrad = ctx.createLinearGradient(16, winY, 16, winY + winH);
      gGrad.addColorStop(0, '#334155');
      gGrad.addColorStop(0.35, '#1e293b');
      gGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = gGrad;
      ctx.fillRect(16, winY, w - 32, winH);

      // Steel truss frame mullions
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4;
      ctx.strokeRect(16, winY, w - 32, winH);
      for (let x = 16; x < w - 32; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, winY);
        ctx.lineTo(x, winY + winH);
        ctx.stroke();
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Stadium Football Pitch: Crisp emerald pitch with white regulation markings
   */
  getStadiumPitchTexture() {
    const key = 'stadium_pitch';
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 384;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Lush turf emerald green base
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 0, w, h);

    // Alternating lawn mowing strips
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    const stripeW = 42;
    for (let x = 0; x < w; x += stripeW * 2) {
      ctx.fillRect(x, 0, stripeW, h);
    }

    // White regulation football markings
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;

    const pad = 24;
    const pw = w - pad * 2;
    const ph = h - pad * 2;

    // Touchlines and goal lines
    ctx.strokeRect(pad, pad, pw, ph);

    // Halfway line
    const midX = w / 2;
    ctx.beginPath();
    ctx.moveTo(midX, pad);
    ctx.lineTo(midX, pad + ph);
    ctx.stroke();

    // Center circle & center spot
    ctx.beginPath();
    ctx.arc(midX, h / 2, 46, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(midX, h / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    // Penalty boxes (Left & Right)
    const penW = 76;
    const penH = 160;
    const penY = (h - penH) / 2;
    ctx.strokeRect(pad, penY, penW, penH);
    ctx.strokeRect(pad + pw - penW, penY, penW, penH);

    // Goal boxes (Left & Right)
    const goalW = 32;
    const goalH = 80;
    const goalY = (h - goalH) / 2;
    ctx.strokeRect(pad, goalY, goalW, goalH);
    ctx.strokeRect(pad + pw - goalW, goalY, goalW, goalH);

    // Penalty spots
    ctx.beginPath();
    ctx.arc(pad + 52, h / 2, 3.5, 0, Math.PI * 2);
    ctx.arc(pad + pw - 52, h / 2, 3.5, 0, Math.PI * 2);
    ctx.fill();

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Crisp Rooftop Hospital H-Helipad Disc Texture
   */
  getHelipadTexture() {
    const key = 'hospital_helipad';
    if (this.cache.has(key)) return this.cache.get(key);

    const s = 256;
    const { canvas, ctx } = this.createCanvas(s, s);
    const c = s / 2;

    // Concrete deck
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, s, s);

    // Outer white safety border
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(c, c, 120, 0, Math.PI * 2);
    ctx.fill();

    // Bold Medical Red safety ring
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(c, c, 110, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright white landing zone
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(c, c, 90, 0, Math.PI * 2);
    ctx.fill();

    // Crisp bold red 'H'
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(c - 44, c - 54, 20, 108);
    ctx.fillRect(c + 24, c - 54, 20, 108);
    ctx.fillRect(c - 32, c - 10, 64, 20);

    const tex = this.toTexture(canvas, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Procedural Facade Bump Map:
   * Recessed low-elevation dark window panes (~#202020) vs.
   * Higher-elevation rough stucco/stone piers, lintels, and sills (~#e0e0e0 to #ffffff).
   */
  getFacadeBumpMap(variant = 0) {
    const key = `facade_bump_${variant}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Base wall pier elevation: mid-high grey (#b0b0b0)
    ctx.fillStyle = '#b0b0b0';
    ctx.fillRect(0, 0, w, h);

    // Stucco mineral micro-relief noise
    for (let i = 0; i < 4000; i++) {
      const v = Math.floor(165 + Math.random() * 25);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
    }

    const isGlassTower = (variant === 'glass_tower');
    const floors = isGlassTower ? 6 : (variant === 'residential_high' || variant === 'residential_dev' ? 4 : 3);
    const winPerFloor = isGlassTower ? 6 : 4;
    const plinthY = isGlassTower ? h : h * 0.78;
    const upperH = plinthY;
    const floorH = upperH / floors;
    const colW = w / winPerFloor;

    // Plinth rustication courses
    if (!isGlassTower) {
      ctx.fillStyle = '#c0c0c0';
      ctx.fillRect(0, plinthY, w, h - plinthY);
      ctx.strokeStyle = '#505050';
      ctx.lineWidth = 3;
      for (let y = plinthY; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    // Windows & sills across floors
    for (let f = 0; f < floors; f++) {
      const fy = f * floorH;
      // Protruding floor cornice trim (#f0f0f0)
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(0, (f + 1) * floorH - 6, w, 6);

      for (let c = 0; c < winPerFloor; c++) {
        const wx = c * colW + 28;
        const wy = fy + 20;
        const ww = colW - 56;
        const wh = floorH - 44;

        // Protruding lintel / surround & stone sill (#ffffff = high elevation)
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
        ctx.fillRect(wx - 8, wy + wh, ww + 16, 7);

        // Recessed window glass pane (#222222 = deep recessed elevation)
        ctx.fillStyle = '#222222';
        ctx.fillRect(wx, wy, ww, wh);

        // Protruding mullion (#d0d0d0)
        ctx.fillStyle = '#d0d0d0';
        ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }

  /**
   * Procedural Facade Roughness Map:
   * Low roughness glossy dark window panes (~#252525 = roughness ~0.15) vs.
   * High roughness matte stucco/stone piers, sills, and trims (~#dedede = roughness ~0.88).
   */
  getFacadeRoughnessMap(variant = 0) {
    const key = `facade_roughness_${variant}`;
    if (this.cache.has(key)) return this.cache.get(key);

    const w = 512, h = 512;
    const { canvas, ctx } = this.createCanvas(w, h);

    // Wall stucco: high roughness matte plaster (#dedede)
    ctx.fillStyle = '#dedede';
    ctx.fillRect(0, 0, w, h);

    // Plaster grain variation
    for (let i = 0; i < 3000; i++) {
      const v = Math.floor(210 + Math.random() * 30);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
    }

    const isGlassTower = (variant === 'glass_tower');
    const floors = isGlassTower ? 6 : (variant === 'residential_high' || variant === 'residential_dev' ? 4 : 3);
    const winPerFloor = isGlassTower ? 6 : 4;
    const plinthY = isGlassTower ? h : h * 0.78;
    const upperH = plinthY;
    const floorH = upperH / floors;
    const colW = w / winPerFloor;

    // Plinth stone roughness (#cccccc)
    if (!isGlassTower) {
      ctx.fillStyle = '#cccccc';
      ctx.fillRect(0, plinthY, w, h - plinthY);
    }

    // Windows
    for (let f = 0; f < floors; f++) {
      const fy = f * floorH;
      // Stone trims (#b8b8b8)
      ctx.fillStyle = '#b8b8b8';
      ctx.fillRect(0, (f + 1) * floorH - 6, w, 6);

      for (let c = 0; c < winPerFloor; c++) {
        const wx = c * colW + 28;
        const wy = fy + 20;
        const ww = colW - 56;
        const wh = floorH - 44;

        // Window surround & sill: medium-rough (#b0b0b0)
        ctx.fillStyle = '#b0b0b0';
        ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 10);
        ctx.fillRect(wx - 8, wy + wh, ww + 16, 7);

        // Highly reflective / smooth glossy window glass (#282828 = roughness ~0.16)
        ctx.fillStyle = '#282828';
        ctx.fillRect(wx, wy, ww, wh);

        // Metal mullion / frame (#606060 = roughness ~0.38)
        ctx.fillStyle = '#606060';
        ctx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      }
    }

    const tex = this.toTexture(canvas, 1, 1);
    this.cache.set(key, tex);
    return tex;
  }
}

export const textureGen = new TextureGenerator();
