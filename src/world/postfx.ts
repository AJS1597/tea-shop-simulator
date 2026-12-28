import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export interface RenderOptions {
  /** Kept for callers; the lightweight chain does not sample motion blur. */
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

const PREFILTER_FRAGMENT = /* glsl */ `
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
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(threshold, threshold + 0.65, luma);
    // Clamp very hot fireflies so the bloom stays soft.
    c = min(c, vec3(6.0));
    gl_FragColor = vec4(c * soft, 1.0);
  }
`;

const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 direction;
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
    c += texture2D(tDiffuse, vUv + direction * 1.3846153846).rgb * 0.3162162162;
    c += texture2D(tDiffuse, vUv - direction * 1.3846153846).rgb * 0.3162162162;
    c += texture2D(tDiffuse, vUv + direction * 3.2307692308).rgb * 0.0702702703;
    c += texture2D(tDiffuse, vUv - direction * 3.2307692308).rgb * 0.0702702703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float bloomStrength;
  varying vec2 vUv;

  void main() {
    vec3 scene = texture2D(tScene, vUv).rgb;
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    gl_FragColor = vec4(scene + bloom * bloomStrength, 1.0);
  }
`;

const GRADE_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float time;
  uniform float grain;
  uniform float vignette;
  uniform float aberration;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float radius = dot(centered, centered);
    vec2 fringe = centered * radius * aberration;

    vec3 col;
    col.r = texture2D(tDiffuse, vUv + fringe).r;
    col.g = texture2D(tDiffuse, vUv).g;
    col.b = texture2D(tDiffuse, vUv - fringe).b;

    // Gentle film grade: warm highlights, cool shadows, slightly richer colour.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.12);
    col = (col - 0.5) * 1.07 + 0.5;
    col += vec3(0.012, 0.006, -0.008) * smoothstep(0.55, 1.0, luma);
    col += vec3(-0.006, 0.002, 0.01) * (1.0 - smoothstep(0.0, 0.35, luma));

    col *= 1.0 - smoothstep(0.08, 0.62, radius) * vignette;
    float n = hash(vUv * vec2(1920.0, 1080.0) + fract(time) * 47.0) - 0.5;
    col += n * grain;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

class RenderScenePass extends Pass {
  private target: THREE.WebGLRenderTarget;
  scene: THREE.Scene | null = null;
  camera: THREE.Camera | null = null;

  constructor(target: THREE.WebGLRenderTarget) {
    super();
    this.target = target;
    this.needsSwap = false;
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (!this.scene || !this.camera) return;
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = previousAutoClear;
    renderer.setRenderTarget(previousTarget);
  }
}

/** Small half-resolution bloom followed by a single scene-plus-bloom composite. */
class SoftBloomPass extends Pass {
  private prefilterMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compositeMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private bloomA: THREE.WebGLRenderTarget;
  private bloomB: THREE.WebGLRenderTarget;

  constructor(sceneTarget: THREE.WebGLRenderTarget) {
    super();
    this.needsSwap = true;
    this.prefilterMat = new THREE.ShaderMaterial({
      name: 'SoftBloomPrefilter',
      uniforms: {
        tDiffuse: { value: sceneTarget.texture },
        texel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        threshold: { value: 0.92 },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: PREFILTER_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      name: 'SoftBloomBlur',
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        direction: { value: new THREE.Vector2() },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeMat = new THREE.ShaderMaterial({
      name: 'SoftBloomComposite',
      uniforms: {
        tScene: { value: sceneTarget.texture },
        tBloom: { value: null as THREE.Texture | null },
        bloomStrength: { value: 0.42 },
      },
      vertexShader: FS_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.prefilterMat);
    const options: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    };
    this.bloomA = new THREE.WebGLRenderTarget(1, 1, options);
    this.bloomB = new THREE.WebGLRenderTarget(1, 1, options);
  }

  setSize(width: number, height: number): void {
    const bw = Math.max(1, Math.floor(width * 0.5));
    const bh = Math.max(1, Math.floor(height * 0.5));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
    this.prefilterMat.uniforms.texel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  setStrength(strength: number): void {
    this.compositeMat.uniforms.bloomStrength.value = strength;
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    const texelX = 1 / Math.max(1, this.bloomA.width);
    const texelY = 1 / Math.max(1, this.bloomA.height);

    // Bright pass into half-res buffer A.
    this.draw(renderer, this.prefilterMat, this.bloomA);
    // Two small separable blur passes (H, V) make a wide soft glow at low cost.
    for (let pass = 0; pass < 2; pass++) {
      this.blurMat.uniforms.tDiffuse.value = this.bloomA.texture;
      this.blurMat.uniforms.direction.value.set(texelX * (pass === 0 ? 1 : 1.35), 0);
      this.draw(renderer, this.blurMat, this.bloomB);
      this.blurMat.uniforms.tDiffuse.value = this.bloomB.texture;
      this.blurMat.uniforms.direction.value.set(0, texelY * (pass === 0 ? 1 : 1.35));
      this.draw(renderer, this.blurMat, this.bloomA);
    }

    this.compositeMat.uniforms.tBloom.value = this.bloomA.texture;
    this.draw(renderer, this.compositeMat, writeBuffer);
    renderer.autoClear = previousAutoClear;
    renderer.setRenderTarget(previousTarget);
  }

  dispose(): void {
    this.prefilterMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
    this.quad.dispose();
    this.bloomA.dispose();
    this.bloomB.dispose();
  }
}

const GradeShader = {
  name: 'CinematicGradePass',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    grain: { value: 0.006 },
    vignette: { value: 0.32 },
    aberration: { value: 0.008 },
  },
  vertexShader: FS_VERTEX,
  fragmentShader: GRADE_FRAGMENT,
};

export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private sceneTarget: THREE.WebGLRenderTarget;
  private scenePass: RenderScenePass;
  private bloomPass: SoftBloomPass;
  private outputPass: OutputPass;
  private gradePass: ShaderPass;
  width = 1;
  height = 1;
  private scenePixelW = 0;
  private scenePixelH = 0;
  private fullPixelW = 0;
  private fullPixelH = 0;
  private lastRatio = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 4,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });

    this.composer = new EffectComposer(renderer);
    this.composer.renderToScreen = true;

    this.scenePass = new RenderScenePass(this.sceneTarget);
    this.composer.addPass(this.scenePass);

    this.bloomPass = new SoftBloomPass(this.sceneTarget);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);
  }

  reset(): void {
    // No temporal history to clear in this chain.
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

    if (pw !== this.fullPixelW || ph !== this.fullPixelH || pixelRatio !== this.lastRatio) {
      this.fullPixelW = pw;
      this.fullPixelH = ph;
      this.lastRatio = pixelRatio;
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
    }
    // The composer resize above also calls each pass's setSize, so set the
    // scene-sized bloom buffers after it.
    if (rw !== this.scenePixelW || rh !== this.scenePixelH) {
      this.scenePixelW = rw;
      this.scenePixelH = rh;
      this.width = rw;
      this.height = rh;
      this.sceneTarget.setSize(rw, rh);
      this.bloomPass.setSize(rw, rh);
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera, _dt: number, opts: RenderOptions): void {
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    this.bloomPass.setStrength(opts.reduceMotion ? 0.3 : 0.42);

    const gradeUniforms = this.gradePass.uniforms;
    gradeUniforms.time.value = opts.time ?? 0;
    gradeUniforms.grain.value = opts.reduceMotion ? 0.002 : 0.006;

    this.composer.render(_dt);
  }

  dispose(): void {
    this.scenePass.dispose?.();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.gradePass.dispose();
    this.sceneTarget.dispose();
    this.composer.dispose();
  }
}
