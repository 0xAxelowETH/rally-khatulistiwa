// Settings dialog.
import { setLanguage, translate, translatePage } from '../core/i18n.js';
import { renderOptions } from '../core/render-options.js';
import { refreshMaterials } from '../render/materials.js';
import { PostProcessing } from '../render/post-processing.js';
import { updatePadLayout } from './controls.js';
import { CREDITS } from './credits.js';
import { probeFull } from './lighting.js';
import { loadStage, setProgress, waitForShaders, warmUp } from './loading.js';
import { resetAdaptiveQuality } from './adaptive-quality.js';
import { draw } from './loop.js';
import { drawMenu } from './menu.js';
import { QUALITY_PRESETS } from './quality.js';
import { resize } from './renderer.js';
import { DAMAGE_EFFECT } from './rules.js';
import { saveSettings, settings } from './settings.js';
import { unlockAudio } from './sound.js';
import { state } from './state.js';
import { $, touch, wait } from './utils.js';
import { fieldLabel, optionButtons, translateValues } from './widgets.js';

const ON_OFF = { 1: 'On', '': 'Off' };
const LANGUAGES = { en: 'English', id: 'Indonesia' };

/** Switches are stored as booleans; their buttons carry '1' or an empty string. */
const switchValue = value => (value ? '1' : '');

function volumeSlider(name, label) {
  return `
    <label>
      ${translate(label)}
      <input type="range" id="volume-${name}" min="0" max="1.2" step=".05" value="${settings.volume[name]}" />
    </label>`;
}

function choice(label, options, current, name, className = 'two-columns') {
  return fieldLabel(label) + optionButtons(translateValues(options), current, name, className);
}

function drawSettings() {
  const qualities = { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' };
  const damageLevels = { cosmetic: 'Looks only', medium: 'Medium', realistic: 'Realistic' };
  const keyboardHelp = translate(
    'Keyboard: arrows or WASD, space for handbrake, C camera, R reset to track, Esc pause. A gamepad works too.'
  );

  $('settings-body').innerHTML = `
    ${choice('Language', LANGUAGES, settings.language, 'language')}
    ${volumeSlider('engine', 'Engine sound')}
    ${volumeSlider('tyres', 'Tyre and road sound')}
    ${volumeSlider('nature', 'Nature sound')}
    ${choice('Co-driver voice', ON_OFF, switchValue(settings.coDriver), 'codriver')}
    ${choice('On-screen steering', { buttons: 'Buttons', slide: 'Slide' }, settings.steer, 'steer')}
    ${choice('Throttle', { '': 'Press', 1: 'Automatic' }, switchValue(settings.autoThrottle), 'auto')}
    ${choice('Brake hints', ON_OFF, switchValue(settings.brakeCue), 'cue')}
    ${choice('Damage affects driving', damageLevels, settings.damage, 'damage', '')}
    ${choice('Graphics quality', qualities, settings.quality, 'quality', 'four-columns')}
    <details class="details">
      <summary>${translate('Credits')}</summary>
      ${translate(CREDITS)}
    </details>
    ${touch ? '' : `<p class="details">${keyboardHelp}</p>`}`;
}

$('settings-dialog').oninput = event => {
  const k = event.target.id.slice(7);
  if (k in settings.volume) {
    settings.volume[k] = +event.target.value;
    unlockAudio();

    if (state.audio) {
      state.audio.setVolume(k, settings.volume[k]);
    }

    saveSettings();
  }
};

let qualityBefore;

$('settings-body').onclick = event => {
  const b = event.target.closest('button');
  if (!b) {
    return;
  }

  const dataset = b.dataset;
  if (dataset.language && dataset.language !== settings.language) {
    settings.language = setLanguage(dataset.language);
    translatePage();

    if (state.screen === 'menu') {
      drawMenu();
    }
    if (state.race) {
      state.race.shownNotes = state.race.shownDamage = null;
    }
  }

  if ('steer' in dataset) {
    settings.steer = dataset.steer;
  }
  if ('auto' in dataset) {
    settings.autoThrottle = !!dataset.auto;
  }

  if ('codriver' in dataset) {
    settings.coDriver = !!dataset.codriver;
  }
  if ('cue' in dataset) {
    settings.brakeCue = !!dataset.cue;
  }

  if ('quality' in dataset) {
    settings.quality = dataset.quality;
  }

  if ('damage' in dataset) {
    settings.damage = dataset.damage;
    if (state.player) {
      state.player.damageEffect = DAMAGE_EFFECT[settings.damage];
    }

    if (state.rival) {
      state.rival.damageEffect = DAMAGE_EFFECT[settings.damage];
    }
  }

  drawSettings();
  updatePadLayout();
  saveSettings();
};

function openSettings() {
  qualityBefore = settings.quality;
  drawSettings();
  $('settings-dialog').hidden = false;
}

$('btn-settings').onclick = () => {
  unlockAudio();
  openSettings();
};

$('btn-pause-settings').onclick = openSettings;

$('btn-settings-done').onclick = async () => {
  $('settings-dialog').hidden = true;
  if (settings.quality !== qualityBefore) {
    const big = Math.min(screen.width, screen.height) > 700;
    Object.assign(
      state.quality,
      QUALITY_PRESETS[settings.quality === 'auto' ? (touch && !big ? 'medium' : 'high') : settings.quality]
    );
    state.pixelRatio = Math.min(devicePixelRatio || 1, state.quality.dpr);
    resetAdaptiveQuality();
    state.renderer.shadowMap.enabled = state.lights.sun.castShadow = state.quality.shadow > 0;

    if (state.quality.shadow) {
      state.lights.sun.shadow.mapSize.set(state.quality.shadow, state.quality.shadow);
      if (state.lights.sun.shadow.map) {
        state.lights.sun.shadow.map.dispose();
        state.lights.sun.shadow.map = null;
      }
    }

    if (state.post && state.post.highDetail !== state.quality.detailDistance > 40) {
      state.post.dispose();
      state.post = new PostProcessing(state.renderer, 4, state.quality.detailDistance > 40);
    }

    renderOptions.fineDetail = state.quality.detailDistance > 40;
    renderOptions.farShadows = state.renderer.capabilities.isWebGL2 && state.quality.shadow > 0;
    renderOptions.smoothEdges = !!(state.post && state.quality.post);
    refreshMaterials();
    resize();
    state.lensOverlay.mode(state.post && state.quality.post);

    if (state.screen === 'menu') {
      $('loading').className = 'layer compact';
      await loadStage(settings.stage);
    } else if (state.world) {
      $('loading').className = 'layer';
      $('loading').hidden = false;
      $('loading-text').textContent = translate('Preparing the graphics…');
      setProgress(0.5);
      state.holdFrames++;

      try {
        await wait(30);
        await waitForShaders();
      } finally {
        state.holdFrames--;
        $('loading').hidden = true;
      }

      probeFull();
      warmUp();

      if (state.race && state.race.paused) {
        draw();
      }
    }
  }
};
