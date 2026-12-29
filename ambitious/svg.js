export function svg(name, attributes) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attributes))
    el.setAttribute(k, String(v));
  return el;
}
