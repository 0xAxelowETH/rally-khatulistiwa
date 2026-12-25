// Compiles shaders while the loading screen is up.
import * as THREE from 'three';

// Compiles shaders while the loading screen is up, so that objects first seen mid-race cause no hitch.
// three.js uses a single depth material for all shadows and therefore looks the program up again whenever
// the kind of object changes; here every kind has its own material.
const SHADOW_MATERIALS = new Map();

function getMeshKind(o) {
  return o.isSkinnedMesh ? 's' : o.isInstancedMesh ? (o.instanceColor ? 'c' : 'i') : 'm';
}

function assignShadowMaterial(o) {
  const material = o.material;
  if (o.customDepthMaterial || !material || Array.isArray(material)) {
    return;
  }

  const t = material.alphaTest > 0 && (material.map || material.alphaMap);
  const k = getMeshKind(o) + (t ? material.uuid : '');
  let d = SHADOW_MATERIALS.get(k);

  if (!d) {
    SHADOW_MATERIALS.set(k, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })));
    if (t) {
      d.alphaTest = material.alphaTest;
      d.map = material.map;
      d.alphaMap = material.alphaMap;

      material.addEventListener('dispose', () => {
        d.dispose();
        SHADOW_MATERIALS.delete(k);
      });
    }
  }

  o.customDepthMaterial = d;
}

export function precompileShaders(r, scene, cam) {
  const map = new Map();
  const kd = new Map();

  scene.traverse(o => {
    const material = o.material;
    if (!material || Array.isArray(material)) {
      return;
    }

    const c = o.geometry && o.geometry.attributes && o.geometry.attributes.color;
    const k = material.uuid + getMeshKind(o) + (c ? c.itemSize : 0);

    if (!map.has(k)) {
      map.set(k, o);
    }

    if (o.isMesh && (o.castShadow || o.userData.cast)) {
      assignShadowMaterial(o);
      const customDepthMaterial = o.customDepthMaterial;

      if (customDepthMaterial && !kd.has(customDepthMaterial)) {
        kd.set(customDepthMaterial, o);
      }
    }
  });

  r.compile({ traverse: f => map.forEach(f), traverseVisible() {} }, cam, scene);
  return [...kd.values()];
}
