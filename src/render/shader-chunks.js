// Changes to three.js shader chunks: fog in the colour of the sky, soft sun shadows from far trees and
// clouds.
import * as THREE from 'three';
import { GLSL_SKY } from './glsl.js';

// Fog takes the colour of the sky in the view direction.
const chunks = THREE.ShaderChunk;

// Spotlights and headlights arrive almost parallel to the ground: small slopes in the normal map must not
// create black speckles.
chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
  /(getSpotLightInfo\( spotLight[\s\S]*?RE_Direct\( directLight, geometryPosition, )geometryNormal,/,
  '$1normalize(mix(nonPerturbedNormal,geometryNormal,.42)+directLight.direction*.06),'
);
chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(
  /(vDirectionalShadowCoord\[ i \] \) : 1\.0;\s*#endif)/,
  `$1
	#if defined( FAR_SHADOWS ) && defined( USE_FOG )
	{ float dk=1.;
	#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
	if(receiveShadow){ vec2 sc=abs(vDirectionalShadowCoord[ i ].xy/vDirectionalShadowCoord[ i ].w-.5); dk=smoothstep(.43,.495,max(sc.x,sc.y)); }
	#endif
	gCh=mix(1.,farShade(cameraPosition+vFogDir),dk)*cloudShade(cameraPosition+vFogDir); directLight.color*=gCh; }
	#endif`
);
chunks.fog_pars_vertex = /* glsl */ `
  #ifdef USE_FOG
  varying vec3 vFogDir;
  #endif
`;
chunks.fog_vertex = /* glsl */ `
  #ifdef USE_FOG
  vFogDir = mvPosition.xyz * mat3(viewMatrix);
  #endif
`;
chunks.fog_pars_fragment = /* glsl */ `
  #ifdef USE_FOG
  varying vec3 vFogDir;
  uniform float fogDensity;
  float gCh = 1.0; // sunlight that reaches this point (0 shaded, 1 lit)
  ${GLSL_SKY}
  #ifdef FAR_SHADOWS
  uniform highp sampler2DShadow uFarShadowMap;
  uniform highp mat4 uFarShadowMatrix;
  uniform highp vec4 uFarShadow;
  float farShade(vec3 w) {
    if (uFarShadow.x < 0.01) return 1.0;
    vec3 q = (uFarShadowMatrix * vec4(w, 1.0)).xyz;
    float e = max(abs(q.x - 0.5), abs(q.y - 0.5));
    if (e > 0.5 || q.z > 1.0) return 1.0;
    q.z -= uFarShadow.y;
  #ifdef FINE_DETAIL
    vec2 o = vec2(uFarShadow.z, -uFarShadow.z);
    float s = (texture(uFarShadowMap, q + vec3(o.xx, 0.0)) + texture(uFarShadowMap, q + vec3(o.xy, 0.0))
      + texture(uFarShadowMap, q + vec3(o.yx, 0.0)) + texture(uFarShadowMap, q + vec3(o.yy, 0.0))) * 0.25;
  #else
    float s = texture(uFarShadowMap, q);
  #endif
    return mix(1.0, s, uFarShadow.x * smoothstep(0.5, 0.42, e));
  }

  float cloudShade(vec3 w) {
    return uFarShadow.w < 0.01 ? 1.0 : mix(1.0,
      smoothstep(0.34, 0.6, texture2D(uTexture, (w.xz - uSunDirection.xz / max(uSunDirection.y, 0.2) * w.y)
        * 0.0013 + uTime * vec2(0.0011, 0.0007)).r), uFarShadow.w);
  }
  #endif
  vec3 doFog(vec3 c) {
    float l = length(vFogDir);
    float f = 1.0 - exp(-pow(fogDensity * l, 1.35));
    vec3 d = vFogDir / max(l, 0.001);
    d.y = max(d.y, 0.0) * 0.5 + 0.015;
    return mix(c, skyBase(normalize(d)) * uFogTint, f);
  }
  #endif
`;
chunks.fog_fragment = /* glsl */ `
  #ifdef USE_FOG
  gl_FragColor.rgb = doFog(gl_FragColor.rgb);
  #endif
`;
