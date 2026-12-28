// Real refraction for the glass UI: an SVG displacement map bends whatever is behind each pane (Chromium: backdrop-filter:url()).
// Other browsers keep the plain blurred-glass look from ui.css.
export function initGlass(): void {
  const isChromium = /Chrome|CriOS|Edg/.test(navigator.userAgent) && !/Firefox/.test(navigator.userAgent);
  if (!isChromium) return;
  const N = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d');
  if (!c) return;
  const img = c.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const nx = (x / (N - 1)) * 2 - 1, ny = (y / (N - 1)) * 2 - 1;
      const e = Math.min(1, Math.max(0, (Math.max(Math.abs(nx), Math.abs(ny)) - 0.55) / 0.45)); // 0 in the middle, 1 at the rim
      const k = e * e * (3 - 2 * e);
      const i = (y * N + x) * 4;
      img.data[i] = 128 - nx * k * 127; // R -> x shift: rim samples from further inside = lens-like bend
      img.data[i + 1] = 128 - ny * k * 127; // G -> y shift
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;pointer-events:none';
  svg.innerHTML = `<filter id="lg" primitiveUnits="objectBoundingBox" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
    <feImage href="${cv.toDataURL()}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" scale="0.3" xChannelSelector="R" yChannelSelector="G"/></filter>
    <filter id="lgp" primitiveUnits="objectBoundingBox" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
    <feImage href="${cv.toDataURL()}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="m"/>
    <feDisplacementMap in="SourceGraphic" in2="m" scale="0.06" xChannelSelector="R" yChannelSelector="G"/></filter>`; // big panels: gentler bend
  document.body.appendChild(svg);
  document.body.classList.add('refract');
}