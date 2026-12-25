// Loads the assets and opens the menu.
import { translate, translatePage } from '../core/i18n.js';
import { clamp } from '../core/math.js';
import { CARS } from '../physics/cars.js';
import { loadGroundPhotos } from '../render/uniforms.js';
import { STAGES } from '../track/stages.js';
import { loadNature } from '../world/nature-assets.js';
import { loadProps } from '../world/prop-assets.js';
import { prepareCar } from './cars.js';
import { updatePadLayout } from './controls.js';
import { startWithSnapshot } from './host.js';
import { loadStage } from './loading.js';
import { frame } from './loop.js';
import { drawMenu } from './menu.js';
import { initRenderer, updateView } from './renderer.js';
import { settings } from './settings.js';
import { state } from './state.js';
import { $, wait } from './utils.js';

// Menu choices that survive when the page is replaced by a new version.
const MENU_CHOICES = ['car', 'paint', 'stage', 'weather', 'timeOfDay', 'mode', 'level', 'tab'];

/** The start and finish boards are painted with these fonts, so they have to be there first. */
function loadFonts() {
  if (!document.fonts) {
    return Promise.resolve();
  }

  const fonts = ['600', '700', '800', 'italic 800'].map(style =>
    document.fonts.load(`${style} 40px "Saira Extra Condensed"`)
  );
  return Promise.race([Promise.all(fonts).catch(() => {}), wait(4000)]);
}

/** Ground photos, plants and props. Slow connections continue without them after a while. */
function loadScenery() {
  const { quality } = state;
  const progress = { photos: 0, nature: 0, props: 0 };
  const report = part => value => {
    progress[part] = value;
    const total = progress.photos * 0.4 + progress.nature * 0.3 + progress.props * 0.3;
    $('loading-bar').style.width = total * 100 + '%';
  };

  const photoLevel = quality.detailDistance > 40 ? 3 : quality.post ? 2 : 1;
  const simple = quality.shadow === 0;
  return Promise.all([
    Promise.race([loadGroundPhotos(photoLevel, report('photos')), wait(12000)]),
    Promise.race([loadNature(simple, report('nature')), wait(30000)]),
    Promise.race([loadProps(simple, report('props')), wait(30000)]),
  ]);
}

async function boot(snapshot) {
  translatePage();
  for (const name of MENU_CHOICES) {
    if (snapshot?.[name] != null) {
      settings[name] = snapshot[name];
    }
  }

  try {
    initRenderer();
  } catch (error) {
    $('loading-text').textContent = translate(
      'This device or browser does not support 3D graphics (WebGL). Try the latest Chrome.'
    );
    console.error(error);
    return;
  }

  const fonts = loadFonts();
  prepareCar(CARS[settings.car].id, settings.paint);
  $('loading-text').textContent = translate('Loading photo textures…');
  await loadScenery();
  await fonts;
  await loadStage(clamp(settings.stage | 0, 0, STAGES.length - 1));

  $('loading').style.opacity = '';
  $('loading').className = 'layer compact';
  $('loading').hidden = true;
  state.screen = 'menu';
  $('menu').hidden = false;
  updatePadLayout();
  drawMenu();
  updateView();
  state.ready = true;
  requestAnimationFrame(frame);
}

startWithSnapshot(() => Object.fromEntries(MENU_CHOICES.map(name => [name, settings[name]])), boot);
