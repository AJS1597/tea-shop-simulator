import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export interface RenderOptions {
  /** Extra shutter scale for motion blur (0 = default half-frame shutter). */
  motion: number;
  /** Reset temporal history after a camera cut or mode change. */
  reset?: boolean;
  reduceMotion?: boolean;
  time?: number;
}

const FS_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Temporal anti-aliasing plus camera motion blur.
 * Reconstructs world position from depth, reprojects it into the previous frame
 * to get a per-pixel velocity, blurs the current frame along that velocity, and
 * blends with clamped history so edges converge without ghosting.
 */
const TEMPORAL_FRAGMENT = /* glsl */ `
  uniform sampler2D tCurrent;
  uniform sampler2D tDepth;
  uniform sampler2D tHistory;
  uniform mat4 uInvProj;
  uniform mat4 uCamWorld;
  uniform mat4 uPrevViewProj;
  uniform vec2 uResolution;
  uniform float uReset;
  uniform float uShutter;
  uniform float uMaxBlur;
  uniform float uBlend;
  varying vec2 vUv;

  vec3 currentAt(vec2 uv) {
    return min(texture2D(tCurrent, uv).rgb, vec3(24.0));
  }

  void main() {
    vec2 uv = vUv;
    float depth = texture2D(tDepth, uv).x;
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 viewPos = uInvProj * ndc;
    viewPos /= viewPos.w;
    vec4 worldPos = uCamWorld * viewPos;
    vec4 prevClip = uPrevViewProj * worldPos;
    vec2 prevUv = (prevClip.xy / max(abs(prevClip.w), 1e-4)) * 0.5 + 0.5;
    // Handle w sign so points behind the previous camera do not stretch.
    if (prevClip.w <= 0.0) prevUv = uv;
    vec2 velocity = uv - prevUv;
    if (depth >= 0.99999) velocity = vec2(0.0);
    float vLen = length(velocity);
    if (vLen > uMaxBlur) velocity *= uMaxBlur / max(vLen, 1e-5);

    // Velocity-based motion blur along the camera movement.
    vec3 cur;
    float pixVel = vLen * uResolution.x;
    if (uShutter > 0.001 && uReset < 0.5 && pixVel * uShutter > 0.75) {
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      for (int i = 0; i < 6; i++) {
        float t = float(i) / 5.0 - 0.5;
        float w = 1.0 - abs(t) * 0.65;
        vec2 suv = clamp(uv + velocity * uShutter * t, vec2(0.0), vec2(1.0));
        acc += currentAt(suv) * w;
        wsum += w;
      }
      cur = acc / wsum;
    } else {
      cur = currentAt(uv);
    }

    if (uReset > 0.5 || uBlend <= 0.001) {
      gl_FragColor = vec4(cur, 1.0);
      return;
    }

    // Clamp the history to the local 3x3 neighbourhood so moving objects leave no trails.
    vec2 tx = 1.0 / uResolution;
    vec3 cmin = cur;
    vec3 cmax = cur;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0) continue;
        vec3 s = currentAt(uv + vec2(float(x), float(y)) * tx);
        cmin = min(cmin, s);
        cmax = max(cmax, s);
      }
    }
    vec3 hist = texture2D(tHistory, clamp(prevUv, vec2(0.0), vec2(1.0))).rgb;
    bool offscreen = prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0;
    if (offscreen) hist = cur;
    hist = clamp(hist, cmin - 0.015, cmax + 0.015);
    float keep = uBlend * exp(-pixVel * 0.03);
    vec3 outCol = mix(cur, hist, clamp(keep, 0.0, 0.9));
    gl_FragColor = vec4(outCol, 1.0);
  }
`;

const BLOOM_PREFILTER_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(tDiffuse, vUv + texel * vec2(-0.5, -0.5)).rgb;
    c += texture2D(tDiffuse, vUv + texel * vec2(0.5, -0.5)).rgb;
    c += texture2D(tDiffuse, vUv + texel * vec2(-0.5, 0.5)).rgb;
    c += texture2D(tDiffuse, vUv + texel * vec2(0.5, 0.5)).rgb;
    c *= 0.25;
    c = min(c, vec3(14.0));
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(threshold, threshold + 0.65, luma);
    gl_FragColor = vec4(c * soft, 1.0);
  }
`;

const BLOOM_BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uTexel;
  uniform vec2 uDirection;
  varying vec2 vUv;

  void main() {
    vec2 off = uTexel * uDirection;
    vec3 c = texture2D(tInput, vUv).rgb * 0.227027;
    c += texture2D(tInput, vUv + off * 1.384615).rgb * 0.316216;
    c += texture2D(tInput, vUv - off * 1.384615).rgb * 0.316216;
    c += texture2D(tInput, vUv + off * 3.230769).rgb * 0.070270;
    c += texture2D(tInput, vUv - off * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const FINAL_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom0;
  uniform sampler2D tBloom1;
  uniform sampler2D tBloom2;
  uniform sampler2D tBloom3;
  uniform sampler2D tBloom4;
  uniform float uBloom;
  uniform float uExposure;
  uniform float uTime;
  uniform float uGrain;
  uniform float uVignette;
  uniform float uAberration;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 acesToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(hi, lo, step(c, vec3(0.0031308)));
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float radius = dot(centered, centered);
    vec2 fringe = centered * radius * uAberration;

    vec3 scene;
    scene.r = texture2D(tScene, vUv + fringe).r;
    scene.g = texture2D(tScene, vUv).g;
    scene.b = texture2D(tScene, vUv - fringe).b;

    vec3 bloom = texture2D(tBloom0, vUv).rgb * 0.32;
    bloom += texture2D(tBloom1, vUv).rgb * 0.26;
    bloom += texture2D(tBloom2, vUv).rgb * 0.20;
    bloom += texture2D(tBloom3, vUv).rgb * 0.14;
    bloom += texture2D(tBloom4, vUv).rgb * 0.08;
    vec3 col = scene + bloom * uBloom;

    // Cinematic ACES filmic tone mapping with a fixed exposure.
    col *= uExposure;
    col = acesToneMap(col);
    col = linearToSrgb(col);

    // Gentle film grade: warm highlights, cool shadows, slightly richer colour.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.1);
    col = (col - 0.5) * 1.1 + 0.5;
    col += vec3(0.012, 0.006, -0.008) * smoothstep(0.55, 1.0, luma);
    col += vec3(-0.006, 0.002, 0.01) * (1.0 - smoothstep(0.0, 0.35, luma));

    col *= 1.0 - smoothstep(0.08, 0.62, radius) * uVignette;
    float n = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 47.0) - 0.5;
    col += n * uGrain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

interface BloomLevel {
  a: THREE.WebGLRenderTarget;
  b: THREE.WebGLRenderTarget;
}

const BLOOM_LEVELS = 5;

/**
 * Rendering pipeline:
 *  HDR scene target -> temporal AA + velocity motion blur -> 5-level bloom ->
 *  ACES tone mapping, sRGB output, film grade, vignette and grain.
 */
export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private sceneTarget: THREE.WebGLRenderTarget;
  private depthTex: THREE.DepthTexture;
  private history: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private historyIndex = 0;
  private historyValid = false;
  private blooms: BloomLevel[] = [];

  private temporalMat: THREE.ShaderMaterial;
  private prefilterMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private finalMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  private frameIndex = 0;
  private prevViewProj = new THREE.Matrix4();
  private viewProj = new THREE.Matrix4();
  private savedProj = new THREE.Matrix4();
  private savedProjInv = new THREE.Matrix4();
  private tmpV2 = new THREE.Vector2();

  width = 1;
  height = 1;
  private scenePixelW = 0;
  private scenePixelH = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;

    this.depthTex = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.depthTex.format = THREE.DepthFormat;
    this.depthTex.minFilter = THREE.NearestFilter;
    this.depthTex.magFilter = THREE.NearestFilter;

    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    this.sceneTarget.depthTexture = this.depthTex;

    const historyOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    };
    this.history = [
      new THREE.WebGLRenderTarget(1, 1, historyOpts),
      new THREE.WebGLRenderTarget(1, 1, historyOpts),
    ];
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.blooms.push({
        a: new THREE.WebGLRenderTarget(1, 1, historyOpts),
        b: new THREE.WebGLRenderTarget(1, 1, historyOpts),
      });
    }

    this.temporalMat = new THREE.ShaderMaterial({
      name: 'TemporalAA',
      uniforms: {
        tCurrent: { value: this.sceneTarget.texture },
        tDepth: { value: this.depthTex },
        tHistory: { value: this.history[0].texture },
        uInvProj: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uReset: { value: 1 },
        uShutter: { value: 0 },
        uMaxBlur: { value: 0.035 },
        uBlend: { value: 0.88 },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: TEMPORAL_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.prefilterMat = new THREE.ShaderMaterial({
      name: 'BloomPrefilter',
      uniforms: {
        tDiffuse: { value: this.history[0].texture },
        texel: { value: new THREE.Vector2(1, 1) },
        threshold: { value: 1.0 },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: BLOOM_PREFILTER_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      name: 'BloomBlur',
      uniforms: {
        tInput: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2() },
        uDirection: { value: new THREE.Vector2() },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: BLOOM_BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.finalMat = new THREE.ShaderMaterial({
      name: 'FinalGrade',
      uniforms: {
        tScene: { value: this.history[0].texture },
        tBloom0: { value: this.blooms[0]!.a.texture },
        tBloom1: { value: this.blooms[1]!.a.texture },
        tBloom2: { value: this.blooms[2]!.a.texture },
        tBloom3: { value: this.blooms[3]!.a.texture },
        tBloom4: { value: this.blooms[4]!.a.texture },
        uBloom: { value: 0.24 },
        uExposure: { value: 0.94 },
        uTime: { value: 0 },
        uGrain: { value: 0.005 },
        uVignette: { value: 0.28 },
        uAberration: { value: 0.007 },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: FINAL_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new FullScreenQuad(this.finalMat);
  }

  reset(): void {
    this.historyValid = false;
  }

  /**
   * The canvas keeps its full size and only the offscreen scene target changes
   * with the render scale. Resizing the visible canvas would clear it for one
   * frame and flash the page background through.
   */
  setSize(width: number, height: number, pixelRatio: number, renderScale = 1): void {
    const pw = Math.max(1, Math.floor(width * pixelRatio));
    const ph = Math.max(1, Math.floor(height * pixelRatio));
    const rw = Math.max(1, Math.floor(pw * renderScale));
    const rh = Math.max(1, Math.floor(ph * renderScale));
    if (rw === this.scenePixelW && rh === this.scenePixelH) return;
    this.scenePixelW = rw;
    this.scenePixelH = rh;
    this.width = rw;
    this.height = rh;

    this.sceneTarget.setSize(rw, rh);
    this.history[0].setSize(rw, rh);
    this.history[1].setSize(rw, rh);
    this.temporalMat.uniforms.uResolution.value.set(rw, rh);
    this.prefilterMat.uniforms.texel.value.set(1 / rw, 1 / rh);

    for (let i = 0; i < BLOOM_LEVELS; i++) {
      const div = 2 ** (i + 1);
      const bw = Math.max(1, Math.floor(rw / div));
      const bh = Math.max(1, Math.floor(rh / div));
      this.blooms[i]!.a.setSize(bw, bh);
      this.blooms[i]!.b.setSize(bw, bh);
    }
    this.historyValid = false;
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    const renderer = this.renderer;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  private drawBlur(input: THREE.Texture, texelX: number, texelY: number, dx: number, dy: number, target: THREE.WebGLRenderTarget): void {
    this.blurMat.uniforms.tInput.value = input;
    this.blurMat.uniforms.uTexel.value.set(texelX, texelY);
    this.blurMat.uniforms.uDirection.value.set(dx, dy);
    this.draw(this.blurMat, target);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, _dt: number, opts: RenderOptions): void {
    const renderer = this.renderer;
    const rw = this.width;
    const rh = this.height;
    const isPersp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
    const temporal = isPersp && !opts.reduceMotion && !opts.reset && this.historyValid;

    // Save and jitter the projection matrix for sub-pixel temporal sampling.
    this.savedProj.copy(camera.projectionMatrix);
    this.savedProjInv.copy(camera.projectionMatrixInverse);
    this.frameIndex = (this.frameIndex + 1) % 64;
    if (temporal) {
      const jx = (halton(this.frameIndex + 1, 2) - 0.5) * 2 / rw;
      const jy = (halton(this.frameIndex + 1, 3) - 0.5) * 2 / rh;
      camera.projectionMatrix.elements[8] += jx;
      camera.projectionMatrix.elements[9] += jy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }

    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // 1. Render the scene in linear HDR with a depth texture.
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);

    // Restore the projection so raycasts and the next frame use a clean camera.
    camera.projectionMatrix.copy(this.savedProj);
    camera.projectionMatrixInverse.copy(this.savedProjInv);

    // 2. Temporal AA + velocity motion blur.
    const readIdx = this.historyIndex;
    const writeIdx = 1 - this.historyIndex;
    const tu = this.temporalMat.uniforms;
    tu.tHistory.value = this.history[readIdx]!.texture;
    tu.uInvProj.value.copy(camera.projectionMatrixInverse);
    tu.uCamWorld.value.copy(camera.matrixWorld);
    tu.uPrevViewProj.value.copy(this.prevViewProj);
    tu.uReset.value = temporal ? 0 : 1;
    tu.uShutter.value = temporal ? Math.max(0.35, Math.min(0.85, 0.5 + opts.motion * 0.25)) : 0;
    tu.uBlend.value = isPersp && !opts.reduceMotion ? 0.88 : 0;
    this.draw(this.temporalMat, this.history[writeIdx]!);
    this.historyIndex = writeIdx;
    const lit = this.history[writeIdx]!.texture;

    // 3. Multi-level subtle bloom from the resolved HDR image.
    this.prefilterMat.uniforms.tDiffuse.value = lit;
    this.draw(this.prefilterMat, this.blooms[0]!.a);
    const l0 = this.blooms[0]!;
    this.drawBlur(l0.a.texture, 1 / l0.a.width, 1 / l0.a.height, 1, 0, l0.b);
    this.drawBlur(l0.b.texture, 1 / l0.b.width, 1 / l0.b.height, 0, 1, l0.a);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const prev = this.blooms[i - 1]!;
      const cur = this.blooms[i]!;
      this.drawBlur(prev.a.texture, 1 / prev.a.width, 1 / prev.a.height, 1, 0, cur.b);
      this.drawBlur(cur.b.texture, 1 / cur.b.width, 1 / cur.b.height, 0, 1, cur.a);
    }

    // 4. Composite bloom, tone map with ACES, encode sRGB and apply film grade.
    const fu = this.finalMat.uniforms;
    fu.tScene.value = lit;
    fu.uBloom.value = opts.reduceMotion ? 0.16 : 0.24;
    fu.uExposure.value = renderer.toneMappingExposure;
    fu.uTime.value = opts.time ?? 0;
    fu.uGrain.value = opts.reduceMotion ? 0.0015 : 0.005;
    fu.uVignette.value = 0.28;
    fu.uAberration.value = opts.reduceMotion ? 0 : 0.007;
    this.draw(this.finalMat, null);

    // Remember this frame's view-projection for reprojection next frame.
    this.prevViewProj.copy(this.viewProj);
    this.historyValid = isPersp;
    void this.tmpV2;
  }

  dispose(): void {
    this.temporalMat.dispose();
    this.prefilterMat.dispose();
    this.blurMat.dispose();
    this.finalMat.dispose();
    this.quad.dispose();
    this.sceneTarget.dispose();
    this.depthTex.dispose();
    this.history[0].dispose();
    this.history[1].dispose();
    for (const level of this.blooms) {
      level.a.dispose();
      level.b.dispose();
    }
  }
}
