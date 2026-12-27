import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export interface RenderOptions {
  /** Motion-blur shutter scale. Zero disables sampling. */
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

const COPY_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0);
  }
`;

const TAA_FRAGMENT = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tDepth;
  uniform sampler2D tHistory;
  uniform mat4 invViewProjection;
  uniform mat4 prevViewProjection;
  uniform vec2 resolution;
  uniform float resetHistory;
  varying vec2 vUv;

  void main() {
    vec3 current = texture2D(tScene, vUv).rgb;
    float depth = texture2D(tDepth, vUv).x;
    vec2 texel = 1.0 / resolution;

    // Never temporally accumulate the sky dome or the far plane.
    if (resetHistory > 0.5 || depth >= 0.99999) {
      gl_FragColor = vec4(current, 1.0);
      return;
    }

    vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 world = invViewProjection * clip;
    world /= world.w;
    vec4 prevClip = prevViewProjection * world;
    if (prevClip.w <= 0.0001) {
      gl_FragColor = vec4(current, 1.0);
      return;
    }
    vec2 prevUv = prevClip.xy / prevClip.w * 0.5 + 0.5;
    if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
      gl_FragColor = vec4(current, 1.0);
      return;
    }

    // Clamp the history colour to the local neighbourhood to suppress ghosting.
    vec3 c0 = texture2D(tScene, vUv + texel * vec2(-1.0, -1.0)).rgb;
    vec3 c1 = texture2D(tScene, vUv + texel * vec2(1.0, -1.0)).rgb;
    vec3 c2 = texture2D(tScene, vUv + texel * vec2(-1.0, 1.0)).rgb;
    vec3 c3 = texture2D(tScene, vUv + texel * vec2(1.0, 1.0)).rgb;
    vec3 lo = min(current, min(min(c0, c1), min(c2, c3)));
    vec3 hi = max(current, max(max(c0, c1), max(c2, c3)));
    vec3 history = texture2D(tHistory, prevUv).rgb;
    history = clamp(history, lo, hi);

    float velocity = length(vUv - prevUv);
    float blend = clamp(0.16 + velocity * 6.0, 0.16, 0.55);
    gl_FragColor = vec4(mix(history, current, blend), 1.0);
  }
`;

const MOTION_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform mat4 invViewProjection;
  uniform mat4 prevViewProjection;
  uniform float strength;
  varying vec2 vUv;

  void main() {
    vec3 center = texture2D(tDiffuse, vUv).rgb;
    if (strength <= 0.0001) {
      gl_FragColor = vec4(center, 1.0);
      return;
    }
    float depth = texture2D(tDepth, vUv).x;
    if (depth >= 0.99999) {
      gl_FragColor = vec4(center, 1.0);
      return;
    }

    vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 world = invViewProjection * clip;
    world /= world.w;
    vec4 prevClip = prevViewProjection * world;
    if (prevClip.w <= 0.0001) {
      gl_FragColor = vec4(center, 1.0);
      return;
    }
    vec2 prevUv = prevClip.xy / prevClip.w * 0.5 + 0.5;
    vec2 velocity = (vUv - prevUv) * strength;
    float speed = length(velocity);
    if (speed < 0.00015) {
      gl_FragColor = vec4(center, 1.0);
      return;
    }
    // Limit the blur to a physically plausible 180-degree shutter at high speeds.
    velocity *= min(1.0, 0.035 / speed);

    vec3 sum = vec3(0.0);
    const int SAMPLES = 6;
    for (int i = 0; i < SAMPLES; i++) {
      float t = float(i) / float(SAMPLES - 1) - 0.5;
      vec2 suv = clamp(vUv + velocity * t, vec2(0.001), vec2(0.999));
      sum += texture2D(tDiffuse, suv).rgb;
    }
    gl_FragColor = vec4(sum / float(SAMPLES), 1.0);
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

    // Subtle lens chromatic aberration at the edges.
    vec3 col;
    col.r = texture2D(tDiffuse, vUv + fringe).r;
    col.g = texture2D(tDiffuse, vUv).g;
    col.b = texture2D(tDiffuse, vUv - fringe).b;

    // Gentle cinematic grade: warm highlights, cool shadows, slightly richer colour.
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.1);
    col = (col - 0.5) * 1.035 + 0.5;
    col += vec3(0.012, 0.006, -0.008) * smoothstep(0.55, 1.0, luma);
    col += vec3(-0.006, 0.002, 0.01) * (1.0 - smoothstep(0.0, 0.35, luma));

    // Filmic vignette and fine animated grain.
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

class TemporalAAPass extends Pass {
  readonly uniforms = {
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tHistory: { value: null as THREE.Texture | null },
    invViewProjection: { value: new THREE.Matrix4() },
    prevViewProjection: { value: new THREE.Matrix4() },
    resolution: { value: new THREE.Vector2(1, 1) },
    resetHistory: { value: 1 },
  };
  private material: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private copyMaterial: THREE.ShaderMaterial;
  private copyQuad: FullScreenQuad;
  private historyTarget: THREE.WebGLRenderTarget;

  constructor(historyTarget: THREE.WebGLRenderTarget) {
    super();
    this.historyTarget = historyTarget;
    this.needsSwap = true;
    this.material = new THREE.ShaderMaterial({
      name: 'TemporalAAPass',
      uniforms: this.uniforms,
      vertexShader: FS_VERTEX,
      fragmentShader: TAA_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.copyMaterial = new THREE.ShaderMaterial({
      name: 'HistoryCopyPass',
      uniforms: { tDiffuse: { value: null } },
      vertexShader: FS_VERTEX,
      fragmentShader: COPY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.copyQuad = new FullScreenQuad(this.copyMaterial);
  }

  setSize(width: number, height: number): void {
    this.uniforms.resolution.value.set(Math.max(1, width), Math.max(1, height));
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
  ): void {
    const previousTarget = renderer.getRenderTarget();
    this.uniforms.tHistory.value = this.historyTarget.texture;
    this.quad.material = this.material;
    renderer.setRenderTarget(writeBuffer);
    this.quad.render(renderer);

    this.copyMaterial.uniforms.tDiffuse.value = writeBuffer.texture;
    this.copyQuad.material = this.copyMaterial;
    renderer.setRenderTarget(this.historyTarget);
    this.copyQuad.render(renderer);
    renderer.setRenderTarget(previousTarget);
  }

  dispose(): void {
    this.material.dispose();
    this.copyMaterial.dispose();
    this.quad.dispose();
    this.copyQuad.dispose();
  }
}

class MotionBlurPass extends Pass {
  readonly uniforms = {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    invViewProjection: { value: new THREE.Matrix4() },
    prevViewProjection: { value: new THREE.Matrix4() },
    strength: { value: 0 },
  };
  private material: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  constructor() {
    super();
    this.needsSwap = true;
    this.material = new THREE.ShaderMaterial({
      name: 'MotionBlurPass',
      uniforms: this.uniforms,
      vertexShader: FS_VERTEX,
      fragmentShader: MOTION_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.material;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}

const GradeShader = {
  name: 'CinematicGradePass',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    grain: { value: 0.008 },
    vignette: { value: 0.32 },
    aberration: { value: 0.012 },
  },
  vertexShader: FS_VERTEX,
  fragmentShader: GRADE_FRAGMENT,
};

const halton2 = [0.5, 0.25, 0.75, 0.125, 0.625, 0.375, 0.875, 0.0625, 0.5625, 0.3125, 0.8125, 0.1875, 0.6875, 0.4375, 0.9375, 0.03125];
const halton3 = [0.3333, 0.6667, 0.1111, 0.4444, 0.7778, 0.2222, 0.5556, 0.8889, 0.037, 0.3704, 0.7037, 0.1481, 0.4815, 0.8148, 0.2593, 0.5926];

export class PostFX {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private sceneTarget: THREE.WebGLRenderTarget;
  private depthTexture: THREE.DepthTexture;
  private historyTarget: THREE.WebGLRenderTarget;
  private scenePass: RenderScenePass;
  private taaPass: TemporalAAPass;
  private motionPass: MotionBlurPass;
  private bloomPass: UnrealBloomPass;
  private outputPass: OutputPass;
  private gradePass: ShaderPass;
  private historyValid = false;
  private frameIndex = 0;
  private savedProjection = new THREE.Matrix4();
  private currentViewProjection = new THREE.Matrix4();
  private inverseViewProjection = new THREE.Matrix4();
  private previousViewProjection = new THREE.Matrix4();
  width = 1;
  height = 1;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    this.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.depthTexture.format = THREE.DepthFormat;
    this.depthTexture.minFilter = THREE.NearestFilter;
    this.depthTexture.magFilter = THREE.NearestFilter;
    this.sceneTarget.depthTexture = this.depthTexture;

    this.historyTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });

    this.composer = new EffectComposer(renderer);
    this.composer.renderToScreen = true;

    this.scenePass = new RenderScenePass(this.sceneTarget);
    this.composer.addPass(this.scenePass);

    this.taaPass = new TemporalAAPass(this.historyTarget);
    this.taaPass.uniforms.tScene.value = this.sceneTarget.texture;
    this.taaPass.uniforms.tDepth.value = this.depthTexture;
    this.composer.addPass(this.taaPass);

    this.motionPass = new MotionBlurPass();
    this.motionPass.uniforms.tDepth.value = this.depthTexture;
    this.composer.addPass(this.motionPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.38, 1.12);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);
  }

  reset(): void {
    this.historyValid = false;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const pw = Math.max(1, Math.floor(width * pixelRatio));
    const ph = Math.max(1, Math.floor(height * pixelRatio));
    this.width = pw;
    this.height = ph;

    this.depthTexture.image.width = pw;
    this.depthTexture.image.height = ph;
    this.depthTexture.needsUpdate = true;
    this.sceneTarget.setSize(pw, ph);
    this.historyTarget.setSize(pw, ph);

    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.taaPass.setSize(pw, ph);
    this.historyValid = false;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number, opts: RenderOptions): void {
    const pw = this.width;
    const ph = this.height;

    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.savedProjection.copy(camera.projectionMatrix);

    // Sub-pixel Halton jitter gives the temporal resolve real anti-aliasing detail.
    const index = this.frameIndex % halton2.length;
    const jx = (halton2[index] - 0.5) * 2 / pw;
    const jy = (halton3[index] - 0.5) * 2 / ph;
    const e = camera.projectionMatrix.elements;
    if (camera instanceof THREE.PerspectiveCamera) {
      e[8] -= jx;
      e[9] -= jy;
    } else if (camera instanceof THREE.OrthographicCamera) {
      e[12] += jx;
      e[13] += jy;
    }

    this.currentViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.inverseViewProjection.copy(this.currentViewProjection).invert();

    const reset = !this.historyValid || opts.reset === true;
    if (reset) {
      this.previousViewProjection.copy(this.currentViewProjection);
    }

    this.taaPass.uniforms.invViewProjection.value.copy(this.inverseViewProjection);
    this.taaPass.uniforms.prevViewProjection.value.copy(this.previousViewProjection);
    this.taaPass.uniforms.resetHistory.value = reset ? 1 : 0;

    this.motionPass.uniforms.invViewProjection.value.copy(this.inverseViewProjection);
    this.motionPass.uniforms.prevViewProjection.value.copy(this.previousViewProjection);
    this.motionPass.uniforms.strength.value = opts.reduceMotion ? 0 : opts.motion;

    const gradeUniforms = this.gradePass.uniforms;
    gradeUniforms.time.value = opts.time ?? 0;
    gradeUniforms.grain.value = opts.reduceMotion ? 0.003 : 0.008;

    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    this.composer.render(dt);

    camera.projectionMatrix.copy(this.savedProjection);
    camera.projectionMatrixInverse.copy(this.savedProjection).invert();

    this.previousViewProjection.copy(this.currentViewProjection);
    this.historyValid = true;
    this.frameIndex = (this.frameIndex + 1) % 16;
  }

  dispose(): void {
    this.scenePass.dispose?.();
    this.taaPass.dispose();
    this.motionPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.gradePass.dispose();
    this.sceneTarget.dispose();
    this.depthTexture.dispose();
    this.historyTarget.dispose();
    this.composer.dispose();
  }
}
