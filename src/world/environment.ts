import * as THREE from 'three';

export interface HdriEnvironment {
  background: THREE.DataTexture;
  envMap: THREE.Texture;
  dispose: () => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function noise2(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return mix(mix(a, b, u), mix(c, d, u), v);
}

function fbm(x: number, y: number): number {
  return noise2(x, y) * 0.55 + noise2(x * 2.07 + 3.1, y * 2.07 - 1.7) * 0.28 + noise2(x * 4.1, y * 4.1) * 0.17;
}

/**
 * Builds a compact, procedural high dynamic range equirectangular image and
 * pre-filters it with Three's PMREM generator for image-based lighting and
 * reflections. Keeping the HDR image procedural avoids network requests and
 * keeps the single-file build self-contained.
 */
export function createHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  sunDirection: THREE.Vector3,
): HdriEnvironment {
  const width = 1024;
  const height = 512;
  const data = new Uint16Array(width * height * 4);
  const sun = sunDirection.clone().normalize();

  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / height;
    const theta = (fy - 0.5) * Math.PI;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / width;
      const phi = (fx - 0.5) * Math.PI * 2;
      const dx = cosTheta * Math.cos(phi);
      const dy = sinTheta;
      const dz = cosTheta * Math.sin(phi);

      // Linear-light HDR sky: soft teal zenith, warm low sun horizon and green ground bounce.
      const up = clamp01(dy);
      const horizonMix = Math.pow(1 - up, 9.0) * 0.86;
      let r = mix(0.23, 1.16, horizonMix);
      let g = mix(0.52, 0.84, horizonMix);
      let b = mix(0.98, 0.58, horizonMix);

      if (dy < 0) {
        const down = clamp01(-dy / 0.32);
        r = mix(r, 0.34, down);
        g = mix(g, 0.29, down);
        b = mix(b, 0.23, down);
      }

      // Soft high-altitude cloud deck, kept brighter than the sky so it reads in reflections.
      // The detail noise follows the sky dome (it uses dy) so clouds stay soft and
      // rounded near the horizon instead of stretching into vertical streaks.
      if (dy > 0.01) {
        const cloudBase = fbm(dx * 2.4 + dz * 0.8 + 4.2, dy * 4.2 + dz * 1.2 - dx * 0.8 + 1.7);
        const cloudDetail = fbm(dx * 6.1 - dz * 2.0 + 1.1, dy * 7.8 + dz * 2.4 + 3.4);
        const shape = cloudBase * 0.76 + cloudDetail * 0.24;
        const cloud = smoothstep(0.52, 0.74, shape) * smoothstep(0.015, 0.16, dy) * (1 - smoothstep(0.58, 0.98, dy));
        const cloudLight = 0.84 + 0.36 * smoothstep(-0.1, 0.6, dz * 0.6 + dx * 0.4);
        r = mix(r, 1.32 * cloudLight, cloud * 0.74);
        g = mix(g, 1.26 * cloudLight, cloud * 0.74);
        b = mix(b, 1.2 * cloudLight, cloud * 0.74);
      }

      // HDR sun disk and atmospheric glow aligned with the directional key light.
      const sunDot = dx * sun.x + dy * sun.y + dz * sun.z;
      const sunDisk = smoothstep(0.9988, 0.99965, sunDot);
      const sunGlow = Math.pow(Math.max(0, sunDot), 80) * 2.2 + Math.pow(Math.max(0, sunDot), 9) * 0.32;
      r += sunDisk * 30 + sunGlow * 0.95;
      g += sunDisk * 23 + sunGlow * 0.76;
      b += sunDisk * 14 + sunGlow * 0.48;

      const i = (y * width + x) * 4;
      data[i] = THREE.DataUtils.toHalfFloat(Math.min(r, 60));
      data[i + 1] = THREE.DataUtils.toHalfFloat(Math.min(g, 60));
      data[i + 2] = THREE.DataUtils.toHalfFloat(Math.min(b, 60));
      data[i + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }

  const background = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  background.name = 'procedural-hdri';
  background.mapping = THREE.EquirectangularReflectionMapping;
  background.colorSpace = THREE.LinearSRGBColorSpace;
  background.minFilter = THREE.LinearFilter;
  background.magFilter = THREE.LinearFilter;
  background.generateMipmaps = false;
  background.wrapS = THREE.RepeatWrapping;
  background.wrapT = THREE.ClampToEdgeWrapping;
  background.flipY = false;
  background.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(background);
  pmrem.dispose();

  return {
    background,
    envMap: target.texture,
    dispose: () => {
      target.dispose();
      background.dispose();
    },
  };
}
