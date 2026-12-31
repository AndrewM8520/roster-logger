// Keeps '7 am' together, so a line never ends with the 7
const together = child => (typeof child === 'string' ? child.replace(/(\d) (am|pm)\b/g, '$1\u00a0$2') : child);

// Builds elements. Text always goes in as text, so nothing in a PDF can become part of the page.
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key === 'value') element.value = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false).map(together));
  return element;
}
