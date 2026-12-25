// Language of the interface. The code uses English texts; other languages are looked up in a dictionary.
import { INDONESIAN } from './locale-id.js';

const DICTIONARIES = { en: null, id: INDONESIAN };

export let language = 'en';

/** Changes the language and returns it. */
export function setLanguage(value) {
  language = value in DICTIONARIES ? value : 'en';
  return language;
}

/** Text in the current language; `{name}` is replaced by `values.name`. */
export function translate(text, values) {
  let result = DICTIONARIES[language]?.[text] ?? text;
  for (const name in values) {
    result = result.replace(`{${name}}`, values[name]);
  }
  return result;
}

/** Number with the decimal separator of the current language. */
export function formatDecimal(value) {
  return language === 'id' ? String(value).replace('.', ',') : String(value);
}

const originalText = new WeakMap();
const originalLabel = new WeakMap();

/** The line breaks of the HTML file are not part of a text. */
const withoutIndentation = html =>
  html
    .replace(/\s+/g, ' ')
    .replace(/ ?<br> ?/g, '<br>')
    .trim();

/** Translates the fixed texts of the page: elements with `data-i18n`, and every aria-label. */
export function translatePage(root = document) {
  document.documentElement.lang = language;
  for (const element of root.querySelectorAll('[data-i18n]')) {
    if (!originalText.has(element)) {
      originalText.set(element, withoutIndentation(element.innerHTML));
    }
    element.innerHTML = translate(originalText.get(element));
  }
  for (const element of root.querySelectorAll('[aria-label]')) {
    if (!originalLabel.has(element)) {
      originalLabel.set(element, element.getAttribute('aria-label'));
    }
    element.setAttribute('aria-label', translate(originalLabel.get(element)));
  }
}
