// HTML snippets shared by the menu and the dialogs.
import { translate } from '../core/i18n.js';

/** Translates the values of an object and keeps its keys. */
export function translateValues(labels) {
  return Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, translate(label)]));
}

/**
 * A row of buttons of which one is chosen. A click is recognised by `data-<name>="<key>"`.
 * @param {Object<string, string>} options key -> label that is already translated
 */
export function optionButtons(options, current, name, className = '') {
  const buttons = Object.entries(options).map(
    ([key, label]) => `<button data-${name}="${key}" aria-pressed="${key === current}">${label}</button>`
  );
  return `<div class="options ${className}">${buttons.join('')}</div>`;
}

export function fieldLabel(text) {
  return `<p class="field-label">${translate(text)}</p>`;
}

export function actionButton(action, label, className = 'btn') {
  return `<button class="${className}" data-action="${action}">${label}</button>`;
}
