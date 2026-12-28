import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pbrMaterial, vertexColorPbrMaterial, type PbrOptions, type SurfaceKind } from './materials';

/**
 * Shared geometry and modelling helpers used by the detailed prop builders.
 * Every geometry is cached, and finished models are baked into one mesh per
 * material so extra visual detail costs very few draw calls at runtime.
 */

const geoCache = new Map<string, THREE.BufferGeometry>();
const QUAD_UVS = [0, 0, 1, 0, 1, 1, 0, 1];

function n(v: number): string {
  return (Math.round(v * 1000) / 1000).toString();
}

function cacheGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export function rboxGeo(w: number, h: number, d: number, r = 0.025, seg?: number): THREE.BufferGeometry {
  const rr = Math.max(0.001, Math.min(r, Math.min(w, h, d) * 0.48));
  // Soft cushions keep a smooth two-segment bevel; small trim pieces use one segment.
  const sg = seg ?? (Math.min(w, h, d) > 0.12 && r > 0.045 ? 2 : 1);
  return cacheGeo(`rb:${n(w)}:${n(h)}:${n(d)}:${n(rr)}:${sg}`, () => new RoundedBoxGeometry(w, h, d, sg, rr));
}

export function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  return cacheGeo(`b:${n(w)}:${n(h)}:${n(d)}`, () => new THREE.BoxGeometry(w, h, d));
}

export function cylGeo(rt: number, rb: number, h: number, seg = 20, open = false): THREE.BufferGeometry {
  return cacheGeo(`c:${n(rt)}:${n(rb)}:${n(h)}:${seg}:${open ? 1 : 0}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open));
}

export function sphGeo(r: number, ws = 12, hs = 8, phiStart = 0, phiLen = Math.PI * 2, thetaStart = 0, thetaLen = Math.PI): THREE.BufferGeometry {
  return cacheGeo(
    `s:${n(r)}:${ws}:${hs}:${n(phiStart)}:${n(phiLen)}:${n(thetaStart)}:${n(thetaLen)}`,
    () => new THREE.SphereGeometry(r, ws, hs, phiStart, phiLen, thetaStart, thetaLen),
  );
}

export function latheGeo(profile: number[][], seg = 20): THREE.BufferGeometry {
  const key = `l:${seg}:${profile.map((p) => `${n(p[0]!)}/${n(p[1]!)}`).join(',')}`;
  return cacheGeo(key, () => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r!, y!)), seg));
}

export function torusGeo(r: number, tube: number, radial = 6, tubular = 18, arc = Math.PI * 2): THREE.BufferGeometry {
  return cacheGeo(`t:${n(r)}:${n(tube)}:${radial}:${tubular}:${n(arc)}`, () => new THREE.TorusGeometry(r, tube, radial, tubular, arc));
}

export function capsuleGeo(r: number, len: number, seg = 8): THREE.BufferGeometry {
  return cacheGeo(`p:${n(r)}:${n(len)}:${seg}`, () => new THREE.CapsuleGeometry(r, len, 4, seg));
}

export function tubeGeo(points: [number, number, number][], radius: number, radial = 6, seg = 18, closed = false): THREE.BufferGeometry {
  const key = `u:${n(radius)}:${radial}:${seg}:${closed ? 1 : 0}:${points.map((p) => p.map(n).join('/')).join(',')}`;
  return cacheGeo(
    key,
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), closed, 'centripetal'),
        seg,
        radius,
        radial,
        closed,
      ),
  );
}

export function leafGeo(aspect = 0.45): THREE.BufferGeometry {
  return cacheGeo(`leaf:${n(aspect)}`, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(aspect, 0.22, aspect, 0.72, 0, 1);
    s.bezierCurveTo(-aspect, 0.72, -aspect, 0.22, 0, 0);
    const g = new THREE.ShapeGeometry(s, 5);
    g.computeVertexNormals();
    return g;
  });
}

export function discGeo(r: number, seg = 28): THREE.BufferGeometry {
  return cacheGeo(`d:${n(r)}:${seg}`, () => new THREE.CircleGeometry(r, seg));
}

export interface Place {
  surface?: SurfaceKind;
  mat?: PbrOptions;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  cast?: boolean;
  receive?: boolean;
  noShadow?: boolean;
  renderOrder?: number;
  keep?: boolean;
}

function resolveMaterial(color: string | number | THREE.Material, place: Place): THREE.Material {
  if (color instanceof THREE.Material) return color;
  const { surface, mat, ...rest } = place;
  const options: PbrOptions = { ...(mat ?? {}) };
  if (surface) options.surface = surface;
  return pbrMaterial(color, options);
}

export function attach(parent: THREE.Object3D, geo: THREE.BufferGeometry, material: string | number | THREE.Material, place: Place = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, resolveMaterial(material, place));
  const p = place;
  if (p.sx !== undefined || p.sy !== undefined || p.sz !== undefined) {
    mesh.scale.set(p.sx ?? 1, p.sy ?? p.sx ?? 1, p.sz ?? p.sx ?? 1);
  }
  mesh.rotation.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
  if (p.cast !== undefined) mesh.castShadow = p.cast;
  if (p.receive !== undefined) mesh.receiveShadow = p.receive;
  if (p.noShadow) mesh.userData.noShadow = true;
  if (p.renderOrder !== undefined) mesh.renderOrder = p.renderOrder;
  if (p.keep) mesh.userData.keepSeparate = true;
  parent.add(mesh);
  return mesh;
}

export function rbox(parent: THREE.Object3D, w: number, h: number, d: number, r: number, color: string | number | THREE.Material, x: number, y: number, z: number, place: Place = {}): THREE.Mesh {
  const m = attach(parent, rboxGeo(w, h, d, r), color, place);
  m.position.set(x, y, z);
  return m;
}

export function box(parent: THREE.Object3D, w: number, h: number, d: number, color: string | number | THREE.Material, x: number, y: number, z: number, place: Place = {}): THREE.Mesh {
  const m = attach(parent, boxGeo(w, h, d), color, place);
  m.position.set(x, y, z);
  return m;
}

export function cyl(parent: THREE.Object3D, rt: number, rb: number, h: number, color: string | number | THREE.Material, x: number, y: number, z: number, seg = 20, place: Place = {}): THREE.Mesh {
  const m = attach(parent, cylGeo(rt, rb, h, seg), color, place);
  m.position.set(x, y, z);
  return m;
}

export function sph(parent: THREE.Object3D, r: number, color: string | number | THREE.Material, x: number, y: number, z: number, ws = 12, hs = 8, place: Place = {}): THREE.Mesh {
  const m = attach(parent, sphGeo(r, ws, hs), color, place);
  m.position.set(x, y, z);
  return m;
}

export function lathe(parent: THREE.Object3D, profile: number[][], color: string | number | THREE.Material, x: number, y: number, z: number, seg = 20, place: Place = {}): THREE.Mesh {
  const m = attach(parent, latheGeo(profile, seg), color, place);
  m.position.set(x, y, z);
  return m;
}

export function torus(parent: THREE.Object3D, r: number, tube: number, color: string | number | THREE.Material, x: number, y: number, z: number, place: Place = {}, radial = 6, tubular = 18, arc = Math.PI * 2): THREE.Mesh {
  const m = attach(parent, torusGeo(r, tube, radial, tubular, arc), color, place);
  m.position.set(x, y, z);
  return m;
}

export function ring(parent: THREE.Object3D, r: number, tubeR: number, color: string | number | THREE.Material, x: number, y: number, z: number, place: Place = {}, radial = 6, tubular = 18): THREE.Mesh {
  const m = torus(parent, r, tubeR, color, x, y, z, place, radial, tubular);
  m.rotation.x = Math.PI / 2;
  return m;
}

export function tube(parent: THREE.Object3D, points: [number, number, number][], radius: number, color: string | number | THREE.Material, place: Place = {}, seg = 18, radial = 6, closed = false): THREE.Mesh {
  return attach(parent, tubeGeo(points, radius, radial, seg, closed), color, place);
}

export function capsule(parent: THREE.Object3D, r: number, len: number, color: string | number | THREE.Material, x: number, y: number, z: number, place: Place = {}, seg = 8): THREE.Mesh {
  const m = attach(parent, capsuleGeo(r, len, seg), color, place);
  m.position.set(x, y, z);
  return m;
}

export function leaf(parent: THREE.Object3D, length: number, width: number, color: string | number | THREE.Material, x: number, y: number, z: number, ry = 0, rz = 0, rx = 0, place: Place = {}): THREE.Mesh {
  const aspect = Math.max(0.12, Math.min(0.85, width / Math.max(0.001, length)));
  const m = attach(parent, leafGeo(aspect), color, { ...place, mat: { side: THREE.DoubleSide, ...(place.mat ?? {}) } });
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz, 'YXZ');
  m.scale.setScalar(length);
  return m;
}

/**
 * Merges static child meshes by material. Plain standard materials are merged
 * across colours using vertex colours, cutting draw calls on dense props. Keeps
 * glass, decals and other transparent parts separate for correct blending.
 */
export function bakeStatic(root: THREE.Group, chunkSize = 0): THREE.Group {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const chunkTmp = new THREE.Vector3();
  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      cast: boolean;
      receive: boolean;
      renderOrder: number;
      vc: boolean;
      geos: THREE.BufferGeometry[];
      meshes: THREE.Mesh[];
    }
  >();
  const rel = new THREE.Matrix4();

  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material;
    if (Array.isArray(material)) return;
    const isContact = material.name === 'contact-shadow';
    if ((material.transparent && !isContact) || material.name === 'glass') return;
    if (o.userData.keepSeparate) return;
    if (o.userData.noShadow && !isContact) return;
    if (!o.geometry.getAttribute('position') || !o.geometry.getAttribute('normal')) return;

    const vcKey = !isContact && material.userData.vcKey ? String(material.userData.vcKey) : '';
    const vc = vcKey !== '' && (material as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
    const matKey = vc ? `vc:${vcKey}` : material.uuid;
    rel.multiplyMatrices(rootInv, o.matrixWorld);
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(rel);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    // Every merged geometry needs one uv per vertex; mergeGeometries concatenates
    // attributes blindly, so a short uv buffer makes the whole draw call invalid.
    const posCount = g.getAttribute('position').count;
    const uvAttr = g.getAttribute('uv');
    if (!uvAttr || uvAttr.count !== posCount) {
      const uvArr = new Float32Array(posCount * 2);
      const srcPos = o.geometry.getAttribute('position');
      if (!uvAttr && srcPos && srcPos.count === 4) {
        // Flat quad panels keep their 0..1 layout across the triangulated faces.
        const order = (o.geometry.index ? o.geometry.index.array : [0, 1, 2, 3]) as ArrayLike<number>;
        for (let i = 0; i < posCount; i++) {
          const s = order[i % order.length]!;
          uvArr[i * 2] = QUAD_UVS[s * 2]!;
          uvArr[i * 2 + 1] = QUAD_UVS[s * 2 + 1]!;
        }
      } else if (uvAttr && uvAttr.count > 0) {
        for (let i = 0; i < posCount; i++) {
          const s = i % uvAttr.count;
          uvArr[i * 2] = uvAttr.getX(s);
          uvArr[i * 2 + 1] = uvAttr.getY(s);
        }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    }
    if (vc) {
      const col = (material as THREE.MeshStandardMaterial).color;
      const count = g.getAttribute('position').count;
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = col.r;
        arr[i * 3 + 1] = col.g;
        arr[i * 3 + 2] = col.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    // Optional spatial chunks let the camera frustum cull distant merged geometry.
    let chunkKey = '';
    if (chunkSize > 0) {
      g.computeBoundingBox();
      g.boundingBox?.getCenter(chunkTmp);
      chunkKey = `${Math.floor(chunkTmp.x / chunkSize)}:${Math.floor(chunkTmp.z / chunkSize)}`;
    }
    const key = `${matKey}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${o.renderOrder}${chunkKey ? `|${chunkKey}` : ''}`;
    let b = buckets.get(key);
    if (!b) {
      b = { material, cast: o.castShadow, receive: o.receiveShadow, renderOrder: o.renderOrder, vc, geos: [], meshes: [] };
      buckets.set(key, b);
    }
    b.geos.push(g);
    b.meshes.push(o);
  });

  const remove = new Set<THREE.Mesh>();
  const mergedMeshes: THREE.Mesh[] = [];
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) {
      b.geos.forEach((g) => g.dispose());
      continue;
    }
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const outMat = b.vc ? vertexColorPbrMaterial(b.material as THREE.MeshStandardMaterial) : b.material;
    const mesh = new THREE.Mesh(merged, outMat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.renderOrder = b.renderOrder;
    mesh.name = `baked:${outMat.name}`;
    mesh.userData.baked = true;
    // Small trims keep their contact shadow but skip the sun shadow pass.
    if (mesh.castShadow && merged.boundingBox) {
      const size = new THREE.Vector3();
      merged.boundingBox.getSize(size);
      if (Math.max(size.x, size.y, size.z) < 0.6) mesh.castShadow = false;
    }
    mergedMeshes.push(mesh);
    b.meshes.forEach((m) => remove.add(m));
  }

  for (const m of remove) m.removeFromParent();
  for (const m of mergedMeshes) root.add(m);

  // Drop helper groups that no longer hold any renderable child.
  const prune = (o: THREE.Object3D): void => {
    for (let i = o.children.length - 1; i >= 0; i--) {
      const child = o.children[i]!;
      if (child instanceof THREE.Mesh || child instanceof THREE.Sprite || child instanceof THREE.Light || child instanceof THREE.LineSegments) continue;
      const hadChildren = child.children.length > 0;
      prune(child);
      if (hadChildren && child.children.length === 0) o.remove(child);
    }
  };
  prune(root);
  return root;
}
