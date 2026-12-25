/**
 * Switches that follow from the graphics quality. Materials and meshes read them while they are being
 * built, so they have to be set before a stage is loaded.
 */
export const renderOptions = {
  /** Second texture scale and more reflection steps in the shaders. */
  fineDetail: false,
  /** Coarse shadow map for trees far from the car (needs WebGL 2). */
  farShadows: false,
  /** Smooth leaf edges through alpha-to-coverage (needs a multisampled target). */
  smoothEdges: false,
  /** Set when better models finish loading late; the next stage rebuilds its object types. */
  assetsChanged: false,
  /** Size of the image in pixels: { w, h }. */
  viewport: null,
};
