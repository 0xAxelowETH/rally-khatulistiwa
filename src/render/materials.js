// Connects materials to the shared uniforms and patches their shaders.
import * as THREE from 'three';
import { renderOptions } from '../core/render-options.js';
import { uniforms } from './uniforms.js';

/**
 * Dust and smoke write their density to the alpha channel (1 = uncovered) so that ambient occlusion of the
 * objects behind is not drawn over the dust.
 */
export const FADE_BLENDING = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

// Every material goes through here: it connects the shared uniforms and applies the shader patch.
const MATERIALS = new Set();

function setQualityDefines(m, ready) {
  if (ready) {
    ready(m);
  }

  if (m.isMeshLambertMaterial || m.isMeshStandardMaterial) {
    const d = { ...m.defines };
    delete d.FAR_SHADOWS;
    delete d.FINE_DETAIL;

    if (renderOptions.farShadows) {
      d.FAR_SHADOWS = 1;
    }
    if (renderOptions.fineDetail) {
      d.FINE_DETAIL = 1;
    }

    m.defines = d;
  }
}

/** Called after the graphics quality changes. */
export function refreshMaterials() {
  for (const [m, ready] of MATERIALS) {
    setQualityDefines(m, ready);
    m.needsUpdate = true;
  }
}

export function patchMaterial(m, patch, key, extra, ready) {
  const entry = [m, ready];
  MATERIALS.add(entry);
  m.addEventListener('dispose', () => MATERIALS.delete(entry));
  setQualityDefines(m, ready);

  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, extra || {});
    if (patch) {
      patch(shader);
    }

    // Headlights must not wash out the road and banners.
    if (m.isMeshLambertMaterial) {
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <common>',
        '#include <common>\nuniform float uHeadlights;'
      );
      replaceInShader(
        shader,
        'fragmentShader',
        '#include <opaque_fragment>',
        /* glsl */ `
          {
            float l = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
            float e = max(l - 0.55, 0.0);
            outgoingLight *= mix(1.0, (min(l, 0.55) + e / (1.0 + e * 1.7)) / max(l, 0.001), uHeadlights);
          }

          #include <opaque_fragment>
        `
      );
    }
  };

  m.customProgramCacheKey = () => (key || 'base') + (renderOptions.smoothEdges ? 'h' : '');
  return m;
}

/**
 * Replaces the first occurrence of `search` in one stage of a shader. White space is ignored, so the
 * snippets can be laid out freely.
 */
export function replaceInShader(shader, stage, search, replacement) {
  const tokens = search.match(/\w+|[^\s\w]/g).map(token => token.replace(/\W/g, '\\$&'));
  const pattern = new RegExp(tokens.join('\\s*'));
  if (!pattern.test(shader[stage])) {
    console.warn('Shader patch not applied:', search.slice(0, 80));
    return;
  }
  shader[stage] = shader[stage].replace(pattern, () => replacement);
}
