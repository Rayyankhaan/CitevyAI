import * as THREE from 'three';

export interface GeoHub {
  id: string;
  label: string;
  lat: number;
  lon: number;
  color: string;
}

export const GLOBAL_AI_HUBS: GeoHub[] = [
  { id: 'sf', label: 'San Francisco', lat: 37.77, lon: -122.41, color: '#22d3ee' },
  { id: 'nyc', label: 'New York', lat: 40.71, lon: -74.0, color: '#5278ff' },
  { id: 'lon', label: 'London', lat: 51.5, lon: -0.12, color: '#38bdf8' },
  { id: 'fra', label: 'Frankfurt', lat: 50.11, lon: 8.68, color: '#8b5cf6' },
  { id: 'dxb', label: 'Dubai', lat: 25.2, lon: 55.27, color: '#22d3ee' },
  { id: 'blr', label: 'Bengaluru', lat: 12.97, lon: 77.59, color: '#38bdf8' },
  { id: 'sin', label: 'Singapore', lat: 1.35, lon: 103.82, color: '#22d3ee' },
  { id: 'tok', label: 'Tokyo', lat: 35.68, lon: 139.69, color: '#8b5cf6' },
  { id: 'syd', label: 'Sydney', lat: -33.86, lon: 151.2, color: '#5278ff' },
  { id: 'gru', label: 'São Paulo', lat: -23.55, lon: -46.63, color: '#38bdf8' },
  { id: 'yyz', label: 'Toronto', lat: 43.65, lon: -79.38, color: '#60a5fa' },
  { id: 'icn', label: 'Seoul', lat: 37.56, lon: 126.97, color: '#a78bfa' },
];

export const HUB_LINKS: [number, number][] = [
  [0, 1], // SF -> NYC
  [1, 2], // NYC -> London
  [2, 3], // London -> Frankfurt
  [3, 4], // Frankfurt -> Dubai
  [4, 5], // Dubai -> Bengaluru
  [5, 6], // Bengaluru -> Singapore
  [6, 7], // Singapore -> Tokyo
  [7, 0], // Tokyo -> SF
  [1, 9], // NYC -> São Paulo
  [6, 8], // Singapore -> Sydney
  [2, 10], // London -> Toronto
  [7, 11], // Tokyo -> Seoul
];

/**
 * Converts latitude/longitude (degrees) to a 3D point on a sphere of given radius.
 * Matches Three.js SphereGeometry UV mapping (U=0 at -180 lon, U=0.5 at 0 lon).
 */
export function latLonToVector3(
  latDeg: number,
  lonDeg: number,
  radius: number,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - latDeg);
  const theta = THREE.MathUtils.degToRad(lonDeg + 180);
  const sinPhi = Math.sin(phi);
  out.set(
    -radius * sinPhi * Math.cos(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.sin(theta)
  );
  return out;
}

// Simplified, geographically faithful continental polygons [lon, lat]
const CONTINENT_POLYGONS: [number, number][][] = [
  // North & Central America
  [
    [-168, 65], [-160, 71], [-140, 70], [-125, 71], [-105, 68], [-94, 70],
    [-82, 64], [-78, 53], [-66, 60], [-55, 52], [-60, 46], [-70, 42],
    [-76, 35], [-81, 25], [-84, 30], [-90, 29], [-97, 26], [-96, 19],
    [-88, 21], [-83, 10], [-78, 8], [-82, 9], [-92, 15], [-105, 20],
    [-112, 28], [-117, 32], [-124, 41], [-125, 49], [-136, 58], [-152, 60],
    [-165, 61],
  ],
  // Greenland
  [
    [-55, 60], [-42, 60], [-30, 68], [-18, 76], [-24, 82], [-50, 82],
    [-68, 77], [-55, 68],
  ],
  // South America
  [
    [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-40, -22], [-48, -28], [-53, -34], [-62, -41], [-67, -50], [-69, -55],
    [-74, -52], [-73, -42], [-71, -30], [-70, -18], [-77, -12], [-81, -5],
    [-79, 2],
  ],
  // Europe (Western, Central, Southern, Eastern)
  [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [9, 57],
    [13, 55], [19, 55], [22, 60], [28, 60], [32, 69], [44, 68], [58, 69],
    [60, 56], [52, 48], [40, 46], [35, 45], [29, 41], [24, 38], [19, 40],
    [16, 38], [12, 42], [9, 44], [4, 43], [-2, 37],
  ],
  // Scandinavia
  [
    [5, 59], [6, 62], [14, 68], [20, 70], [29, 71], [31, 69], [24, 65],
    [21, 60], [17, 57], [12, 56], [10, 59],
  ],
  // UK & Ireland
  [
    [-6, 50], [-2, 50], [1.5, 52], [-1, 55], [-5, 58], [-7, 57], [-5, 53],
  ],
  [
    [-10, 52], [-6, 52], [-6, 55], [-9, 55],
  ],
  // Africa
  [
    [-17, 15], [-16, 22], [-10, 31], [-5, 36], [10, 37], [12, 33], [22, 32],
    [32, 31], [38, 22], [43, 12], [51, 12], [45, 2], [40, -10], [35, -24],
    [28, -33], [19, -34], [15, -26], [12, -14], [9, 4], [2, 6], [-8, 5],
    [-15, 11],
  ],
  // Madagascar
  [
    [44, -25], [47, -25], [50, -15], [49, -12], [44, -18],
  ],
  // Asia & Middle East
  [
    [28, 41], [36, 36], [34, 31], [36, 28], [43, 13], [54, 17], [59, 22],
    [56, 26], [50, 29], [58, 25], [67, 24], [73, 19], [77, 8], [81, 15],
    [88, 22], [94, 18], [98, 13], [103, 2], [104, 10], [109, 14], [108, 21],
    [117, 24], [122, 31], [120, 38], [126, 39], [129, 35], [129, 42],
    [136, 45], [141, 53], [150, 60], [162, 60], [176, 66], [165, 70],
    [135, 72], [105, 76], [85, 73], [60, 69], [58, 56], [48, 46], [40, 44],
    [35, 42],
  ],
  // Japan
  [
    [130, 31], [134, 34], [140, 36], [142, 41], [145, 44], [141, 45],
    [138, 39], [132, 34],
  ],
  // Borneo / Sumatra / Java / Philippines highlights
  [
    [95, 5], [100, 1], [106, -6], [104, -7], [97, 0],
  ],
  [
    [109, -3], [117, -3], [118, 5], [114, 6], [109, 1],
  ],
  [
    [120, 14], [124, 18], [126, 8], [122, 7],
  ],
  // Australia
  [
    [114, -22], [122, -17], [130, -12], [136, -12], [142, -11], [145, -15],
    [153, -26], [150, -37], [141, -38], [136, -35], [129, -32], [121, -34],
    [115, -34], [113, -26],
  ],
  // New Zealand
  [
    [167, -46], [173, -41], [178, -37], [174, -35], [171, -43],
  ],
  // Antarctica subtle polar rim
  [
    [-180, -72], [-120, -73], [-60, -66], [-30, -74], [30, -70], [90, -68],
    [150, -71], [180, -72], [180, -89], [-180, -89],
  ],
];

const CITY_LIGHT_COORDS: { lon: number; lat: number; radius: number; intensity: number }[] = [
  { lon: -122.4, lat: 37.8, radius: 5, intensity: 1.0 },
  { lon: -118.2, lat: 34.0, radius: 5, intensity: 0.9 },
  { lon: -74.0, lat: 40.7, radius: 7, intensity: 1.0 },
  { lon: -87.6, lat: 41.8, radius: 5, intensity: 0.85 },
  { lon: -79.4, lat: 43.6, radius: 4, intensity: 0.8 },
  { lon: -80.2, lat: 25.7, radius: 4, intensity: 0.75 },
  { lon: -99.1, lat: 19.4, radius: 5, intensity: 0.85 },
  { lon: -46.6, lat: -23.5, radius: 6, intensity: 0.95 },
  { lon: -58.4, lat: -34.6, radius: 4, intensity: 0.8 },
  { lon: -0.1, lat: 51.5, radius: 6, intensity: 1.0 },
  { lon: 2.3, lat: 48.8, radius: 5, intensity: 0.95 },
  { lon: 8.7, lat: 50.1, radius: 6, intensity: 0.95 },
  { lon: 13.4, lat: 52.5, radius: 4, intensity: 0.85 },
  { lon: 12.5, lat: 41.9, radius: 4, intensity: 0.8 },
  { lon: -3.7, lat: 40.4, radius: 4, intensity: 0.8 },
  { lon: 37.6, lat: 55.7, radius: 5, intensity: 0.85 },
  { lon: 31.2, lat: 30.0, radius: 5, intensity: 0.85 },
  { lon: 3.4, lat: 6.5, radius: 4, intensity: 0.75 },
  { lon: 28.0, lat: -26.2, radius: 4, intensity: 0.75 },
  { lon: 55.3, lat: 25.2, radius: 5, intensity: 0.95 },
  { lon: 72.8, lat: 19.0, radius: 5, intensity: 0.95 },
  { lon: 77.2, lat: 28.6, radius: 5, intensity: 0.9 },
  { lon: 77.6, lat: 13.0, radius: 5, intensity: 1.0 },
  { lon: 103.8, lat: 1.35, radius: 5, intensity: 1.0 },
  { lon: 100.5, lat: 13.7, radius: 4, intensity: 0.8 },
  { lon: 106.8, lat: -6.2, radius: 4, intensity: 0.8 },
  { lon: 116.4, lat: 39.9, radius: 6, intensity: 0.95 },
  { lon: 121.5, lat: 31.2, radius: 6, intensity: 1.0 },
  { lon: 114.2, lat: 22.3, radius: 5, intensity: 0.9 },
  { lon: 127.0, lat: 37.5, radius: 5, intensity: 0.95 },
  { lon: 139.7, lat: 35.7, radius: 6, intensity: 1.0 },
  { lon: 151.2, lat: -33.8, radius: 5, intensity: 0.9 },
  { lon: 144.9, lat: -37.8, radius: 4, intensity: 0.8 },
];

function lonToX(lon: number, width: number): number {
  return ((lon + 180) / 360) * width;
}

function latToY(lat: number, height: number): number {
  return ((90 - lat) / 180) * height;
}

function drawContinentPaths(ctx: CanvasRenderingContext2D, width: number, height: number) {
  for (const poly of CONTINENT_POLYGONS) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
      const x = lonToX(lon, width);
      const y = latToY(lat, height);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

export interface EarthTextureBundle {
  albedoMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  cloudMap: THREE.CanvasTexture;
  solarPanelMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createEarthTextures(maxAnisotropy: number): EarthTextureBundle {
  const width = 1024;
  const height = 512;

  // 1. Albedo Canvas (Midnight Ocean + Topographic Continents + Subtle Graticule)
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const aCtx = albedoCanvas.getContext('2d')!;

  const oceanGrad = aCtx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, '#07142e');
  oceanGrad.addColorStop(0.2, '#06112b');
  oceanGrad.addColorStop(0.5, '#07183b');
  oceanGrad.addColorStop(0.8, '#06112b');
  oceanGrad.addColorStop(1, '#081736');
  aCtx.fillStyle = oceanGrad;
  aCtx.fillRect(0, 0, width, height);

  // Subtle oceanic bathymetry bands
  for (let i = 0; i < 42; i++) {
    const cx = ((i * 193) % width);
    const cy = ((i * 97) % height);
    const rad = 60 + (i % 5) * 28;
    const g = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    g.addColorStop(0, 'rgba(30, 64, 175, 0.14)');
    g.addColorStop(1, 'rgba(7, 24, 59, 0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }

  // Faint lat/lon telemetry grid
  aCtx.strokeStyle = 'rgba(82, 120, 255, 0.08)';
  aCtx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) {
    const x = lonToX(lon, width);
    aCtx.beginPath();
    aCtx.moveTo(x, 0);
    aCtx.lineTo(x, height);
    aCtx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = latToY(lat, height);
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(width, y);
    aCtx.stroke();
  }

  // Continental shelf halo
  aCtx.save();
  aCtx.fillStyle = 'rgba(34, 211, 238, 0.09)';
  aCtx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  aCtx.lineWidth = 6;
  aCtx.lineJoin = 'round';
  drawContinentPaths(aCtx, width, height);
  aCtx.restore();

  // Continents body
  const landGrad = aCtx.createLinearGradient(0, 0, 0, height);
  landGrad.addColorStop(0, '#1e3a6e');
  landGrad.addColorStop(0.25, '#163164');
  landGrad.addColorStop(0.5, '#193b75');
  landGrad.addColorStop(0.8, '#152d5c');
  landGrad.addColorStop(1, '#233f73');
  aCtx.fillStyle = landGrad;
  aCtx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
  aCtx.lineWidth = 1.6;
  aCtx.lineJoin = 'round';
  drawContinentPaths(aCtx, width, height);

  // Subtle terrain micro-speckle on land
  aCtx.fillStyle = 'rgba(125, 211, 252, 0.06)';
  for (let i = 0; i < 650; i++) {
    const px = ((i * 317 + 41) % width);
    const py = ((i * 179 + 23) % height);
    aCtx.fillRect(px, py, 2, 1);
  }

  // 2. Emissive Night Lights Map
  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = width;
  emissiveCanvas.height = height;
  const eCtx = emissiveCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, width, height);

  // Subtle continent coastline rim glow on night side
  eCtx.fillStyle = 'rgba(8, 22, 54, 0.35)';
  eCtx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  eCtx.lineWidth = 1.2;
  eCtx.lineJoin = 'round';
  drawContinentPaths(eCtx, width, height);

  for (const city of CITY_LIGHT_COORDS) {
    const cx = lonToX(city.lon, width);
    const cy = latToY(city.lat, height);
    const r = city.radius * 3.2;
    const g = eCtx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
    g.addColorStop(0, `rgba(186, 230, 253, ${city.intensity})`);
    g.addColorStop(0.35, `rgba(56, 189, 248, ${city.intensity * 0.65})`);
    g.addColorStop(0.7, `rgba(139, 92, 246, ${city.intensity * 0.25})`);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    eCtx.fillStyle = g;
    eCtx.beginPath();
    eCtx.arc(cx, cy, r, 0, Math.PI * 2);
    eCtx.fill();

    // Scattered warm urban sub-nodes around hub
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2 + city.lon * 0.1;
      const dist = (k % 2 === 0 ? 0.45 : 0.72) * r * 0.65;
      eCtx.fillStyle = k % 2 === 0 ? 'rgba(251, 191, 36, 0.65)' : 'rgba(34, 211, 238, 0.7)';
      eCtx.fillRect(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, 1.8, 1.8);
    }
  }

  // 3. Roughness Map (Oceans glossy ~0.28, Continents matte ~0.78)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#484848'; // ~0.28 roughness for oceans
  rCtx.fillRect(0, 0, width, height);
  rCtx.fillStyle = '#c8c8c8'; // ~0.78 roughness for landmasses
  rCtx.strokeStyle = '#a0a0a0';
  rCtx.lineWidth = 2;
  drawContinentPaths(rCtx, width, height);

  // 4. Bump Map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, width, height);
  bCtx.fillStyle = '#b8b8b8';
  bCtx.strokeStyle = '#707070';
  bCtx.lineWidth = 2;
  drawContinentPaths(bCtx, width, height);

  // 5. Cloud / Atmospheric Veil Map
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = width;
  cloudCanvas.height = height;
  const cCtx = cloudCanvas.getContext('2d')!;
  cCtx.clearRect(0, 0, width, height);
  for (let i = 0; i < 95; i++) {
    const cx = (i * 167 + 30) % width;
    const cy = 45 + ((i * 73) % (height - 90));
    const rx = 38 + (i % 6) * 18;
    const ry = 8 + (i % 4) * 5;
    const g = cCtx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    g.addColorStop(0, 'rgba(186, 230, 253, 0.16)');
    g.addColorStop(0.5, 'rgba(147, 197, 253, 0.07)');
    g.addColorStop(1, 'rgba(147, 197, 253, 0)');
    cCtx.save();
    cCtx.translate(cx, cy);
    cCtx.rotate(((i % 7) - 3) * 0.08);
    cCtx.scale(1, ry / rx);
    cCtx.fillStyle = g;
    cCtx.beginPath();
    cCtx.arc(0, 0, rx, 0, Math.PI * 2);
    cCtx.fill();
    cCtx.restore();
  }

  // 6. Satellite Solar Array Cell Texture
  const solarCanvas = document.createElement('canvas');
  solarCanvas.width = 256;
  solarCanvas.height = 128;
  const sCtx = solarCanvas.getContext('2d')!;
  const sGrad = sCtx.createLinearGradient(0, 0, 256, 128);
  sGrad.addColorStop(0, '#0f2354');
  sGrad.addColorStop(0.5, '#17377d');
  sGrad.addColorStop(1, '#102659');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 128);
  sCtx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
  sCtx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    sCtx.beginPath();
    sCtx.moveTo(x, 0);
    sCtx.lineTo(x, 128);
    sCtx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    sCtx.beginPath();
    sCtx.moveTo(0, y);
    sCtx.lineTo(256, y);
    sCtx.stroke();
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = maxAnisotropy;

  const cloudMap = new THREE.CanvasTexture(cloudCanvas);
  cloudMap.colorSpace = THREE.SRGBColorSpace;
  cloudMap.anisotropy = maxAnisotropy;

  const solarPanelMap = new THREE.CanvasTexture(solarCanvas);
  solarPanelMap.colorSpace = THREE.SRGBColorSpace;
  solarPanelMap.anisotropy = maxAnisotropy;

  return {
    albedoMap,
    emissiveMap,
    roughnessMap,
    bumpMap,
    cloudMap,
    solarPanelMap,
    dispose: () => {
      albedoMap.dispose();
      emissiveMap.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
      cloudMap.dispose();
      solarPanelMap.dispose();
    },
  };
}
