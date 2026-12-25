import * as THREE from 'three';
import { createCanvas } from './canvas.js';

/** Texture from an image. `shrink` scales large images down by a whole factor to save memory. */
export function createTexture(image, shrink = 1, { color = true, flipY = true, anisotropy = 8 } = {}) {
  let source = image;
  if (shrink > 1) {
    const [canvas, ctx] = createCanvas((image.naturalWidth / shrink) | 0, (image.naturalHeight / shrink) | 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    source = canvas;
  }
  const texture = new THREE.Texture(source);
  texture.flipY = flipY;
  if (color) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
