// Uniforms shared by every material, and the photo textures of the ground.
import * as THREE from 'three';
import {
  detailNormalPixels,
  detailPixels,
  NOISE_SIZE,
  noiseNormalPixels,
  noisePixels,
  soilNormalPixels,
  soilPixels,
} from '../core/noise-textures.js';

function dataTexture(data, n = NOISE_SIZE) {
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
}

export function uniform(v) {
  return { value: v };
}

export const uniforms = {
  uTime: uniform(0),
  uWet: uniform(0),
  uRain: uniform(0),
  uRainLevel: uniform(0),
  uWind: uniform(0.4),
  uZenith: uniform(new THREE.Vector3(0.3, 0.5, 0.8)),
  uHorizon: uniform(new THREE.Vector3(0.8, 0.9, 0.95)),
  uSun: uniform(new THREE.Vector3(1, 0.9, 0.7)),
  uSunDirection: uniform(new THREE.Vector3(0.3, 0.7, 0.5).normalize()),
  uCloud: uniform(0.4),
  uFlash: uniform(0),
  uNight: uniform(0),
  uHeadlights: uniform(0),
  uTree: uniform(new THREE.Vector3(0.1, 0.15, 0.1)),
  uHill: uniform(new THREE.Vector3(0.2, 0.35, 0.3)),
  uHaze: uniform(0.5),
  uLuminance: uniform(1),
  uGroundBounce: uniform(new THREE.Vector3(0, 0, 0)),
  uGroundTint: uniform(new THREE.Vector3(0.07, 0.06, 0.04)),
  uVolcanic: uniform(0),
  uWakes: uniform(Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, -99, 0))),
  uTexture: uniform(dataTexture(noisePixels)),
  uNoise: uniform(dataTexture(noiseNormalPixels)),
  uDetail: uniform(dataTexture(detailPixels, 512)),
  uDetailNormal: uniform(dataTexture(detailNormalPixels, 512)),
  uSoilDetail: uniform(dataTexture(soilPixels, 512)),
  uSoilNormal: uniform(dataTexture(soilNormalPixels, 512)),
  uShadowStrength: uniform(1),
  uRoadHalfWidth: uniform(4),
  uPreviousFrame: uniform(null),
  uPreviousViewProjection: uniform(new THREE.Matrix4()),
  uReflections: uniform(0),
  // Coarse shadows of distant trees (far-shadows.js); uFarShadow = enabled, bias, sample width, cloud shadow.
  uFarShadowMap: uniform(null),
  uFarShadowMatrix: uniform(new THREE.Matrix4()),
  uFarShadow: uniform(new THREE.Vector4()),
  // Sky backdrop (sky-backdrop.js); uHaze = sky haze, mountain haze per km, limestone, cloud drift.
  uClouds: uniform(null),
  uClouds2: uniform(null),
  uCloudMix: uniform(0),
  uHills: uniform(null),
  uBackdropOn: uniform(0),
  uBackdrop: uniform(new THREE.Vector4(0.012, 0.06, 0, 0)),
  uFogTint: uniform(1),
  uCloudLight: uniform(new THREE.Vector3(1, 1, 1)),
  uCloudAmbient: uniform(new THREE.Vector3(0.5, 0.6, 0.7)),
};

const PHOTO_MEANS = [
  [0.0568, 0.0419, 0.0104],
  [0.0922, 0.0645, 0.044],
  [0.3463, 0.199, 0.1019],
  [0.1518, 0.1028, 0.0651],
  [0.2161, 0.1667, 0.1394],
];
const PHOTOS = ['grass', 'litter', 'cracks', 'rock', 'planks'];

function layeredTexture(d, n) {
  const texture = new THREE.DataArrayTexture(d, n, n, 5);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = n > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = n > 1;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
}

function flatLayers(f) {
  const d = new Uint8Array(20);
  for (let i = 0; i < 5; i++) {
    d.set([...f(i), 255], i * 4);
  }

  return layeredTexture(d, 1);
}

uniforms.uPhotos = uniform(flatLayers(i => PHOTO_MEANS[i].map(v => Math.round(Math.pow(v, 1 / 2.2) * 255))));
uniforms.uPhotoNormals = uniform(flatLayers(() => [128, 128, 255]));

export const photoImages = {};

export function loadGroundPhotos(q, onProgress) {
  const names = [...PHOTOS, ...PHOTOS.map(f => f + '-normal'), 'bark', 'moss', 'planks-gray'];
  let n = 0;
  let ok = 0;
  return Promise.all(
    names.map(
      k =>
        new Promise(resolve => {
          const image = new Image();
          image.onload = () => {
            photoImages[k] = image;
            ok++;
            onProgress(++n / names.length);
            resolve();
          };

          image.onerror = () => {
            onProgress(++n / names.length);
            resolve();
          };

          image.src = `assets/images/${k}.jpg`;
        })
    )
  ).then(() => {
    const pack = (sfx, size) => {
      if (!PHOTOS.every(f => photoImages[f + sfx])) {
        return null;
      }

      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const d = new Uint8Array(size * size * 20);

      PHOTOS.forEach((f, i) => {
        ctx.drawImage(photoImages[f + sfx], 0, 0, size, size);
        d.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
      });

      return layeredTexture(d, size);
    };

    const a = pack('', q > 1 ? 1024 : 512);
    const b = pack('-normal', q > 2 ? 1024 : 512);

    if (a && b) {
      uniforms.uPhotos.value = a;
      uniforms.uPhotoNormals.value = b;
    }

    for (const f of PHOTOS) {
      delete photoImages[f];
      delete photoImages[f + '-normal'];
    }

    return ok;
  });
}
