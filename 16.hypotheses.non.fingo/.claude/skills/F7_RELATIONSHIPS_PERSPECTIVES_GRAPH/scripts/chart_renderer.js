/**
 * Self-contained SVG renderer for F7_RELATIONSHIPS_PERSPECTIVES_GRAPH.
 *
 * Template: this folder's own mathematical foundation for relationships between perspectives,
 * section 11.1 ("Relacoes nao lineares e interacoes"), the figure right above its own caption
 * ("Figura -- Modelo linear versus alternativa nao linear: curvas de demonstracao, nao dados do
 * Human 7ph" / "Figure -- Linear model versus nonlinear alternative: demonstration curves, not
 * Human 7ph data"). That caption is explicit that ITS OWN figure is a conceptual demonstration,
 * never real data -- a different situation from every other figure in this folder, where the
 * document's own illustration was fictitious but this project's own real version is not. Here,
 * "different functional flexibility" is a general mathematical idea, not a study-specific
 * empirical fact, so this module draws TWO deliberately different cards:
 *
 *   renderRealFitCard         -- F7_RELATIONSHIPS_PERSPECTIVES's own REAL, fitted ADDITIVE_LINEAR
 *                                (and, when available, LINEAR_WITH_INTERACTION) relationship for
 *                                one real study -- every point a real GDX_HNF_RELMODEL_VALUE row.
 *   renderFlexibilityDemoCard -- the SAME kind of "low/medium/high flexibility" comparison the
 *                                document's own figure shows, but kept exactly as illustrative as
 *                                that figure's own caption insists -- never claimed to be fitted
 *                                to this or any study's real data.
 *
 * Follows this repo's existing dataviz-skill-derived house style (see this folder's own
 * F1_GDX_SKILL_MFS_GRAPH/scripts/chart_renderer.js): same validated categorical palette and
 * chrome tokens, 2px lines, hairline solid gridlines, a legend, hover tooltips, a table-view
 * fallback, light+dark theme via CSS custom properties. Duplicated here (not require()'d from a
 * sibling skill) because each GRAPH skill in this folder is its own close-to-self-contained unit,
 * same convention every other GRAPH skill here already follows.
 */

const PALETTE = {
  categorical: {
    light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'],
    dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
  },
  chrome: {
    light: { surface: '#fcfcfb', page: '#f9f9f7', ink: '#0b0b0b', inkSecondary: '#52514e', muted: '#898781', grid: '#e1e0d9', axis: '#c3c2b7' },
    dark: { surface: '#1a1a19', page: '#0d0d0d', ink: '#ffffff', inkSecondary: '#c3c2b7', muted: '#898781', grid: '#2c2c2a', axis: '#383835' },
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 1; max += 1; }
  const range = max - min;
  const step = Math.pow(10, Math.floor(Math.log10(range / count)));
  const err = (count * step) / range;
  let niceStep = step;
  if (err <= 0.15) niceStep = step * 10;
  else if (err <= 0.35) niceStep = step * 5;
  else if (err <= 0.75) niceStep = step * 2;
  const niceMin = Math.floor(min / niceStep) * niceStep;
  const niceMax = Math.ceil(max / niceStep) * niceStep;
  const ticks = [];
  for (let t = niceMin; t <= niceMax + niceStep / 2; t += niceStep) ticks.push(Math.round(t * 1000) / 1000);
  return ticks;
}

function fmt(n, digits = 3) {
  return (n === null || n === undefined) ? '—' : Number(n).toFixed(digits);
}

function pageShell({ title, description, metaLines, bodyHtml, script = '', extraStyle = '' }) {
  const metaHtml = (metaLines || []).map((l) => esc(l)).join('<br>');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px 24px 48px;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    background: var(--page); color: var(--ink);
    display: flex; flex-direction: column; align-items: center;
  }
  .viz-root {
    color-scheme: light;
    --surface: ${PALETTE.chrome.light.surface}; --page: ${PALETTE.chrome.light.page};
    --ink: ${PALETTE.chrome.light.ink}; --ink-secondary: ${PALETTE.chrome.light.inkSecondary};
    --muted: ${PALETTE.chrome.light.muted}; --grid: ${PALETTE.chrome.light.grid}; --axis: ${PALETTE.chrome.light.axis};
    width: 100%; max-width: 1040px;
  }
  @media (prefers-color-scheme: dark) {
    :root:where(:not([data-theme="light"])) .viz-root {
      color-scheme: dark;
      --surface: ${PALETTE.chrome.dark.surface}; --page: ${PALETTE.chrome.dark.page};
      --ink: ${PALETTE.chrome.dark.ink}; --ink-secondary: ${PALETTE.chrome.dark.inkSecondary};
      --muted: ${PALETTE.chrome.dark.muted}; --grid: ${PALETTE.chrome.dark.grid}; --axis: ${PALETTE.chrome.dark.axis};
    }
  }
  :root[data-theme="dark"] .viz-root {
    color-scheme: dark;
    --surface: ${PALETTE.chrome.dark.surface}; --page: ${PALETTE.chrome.dark.page};
    --ink: ${PALETTE.chrome.dark.ink}; --ink-secondary: ${PALETTE.chrome.dark.inkSecondary};
    --muted: ${PALETTE.chrome.dark.muted}; --grid: ${PALETTE.chrome.dark.grid}; --axis: ${PALETTE.chrome.dark.axis};
  }
  body { background: var(--page); color: var(--ink); }
  h1 { font-size: 19px; font-weight: 600; margin: 0 0 4px; color: var(--ink); }
  .subtitle { font-size: 13px; color: var(--ink-secondary); margin: 0 0 10px; max-width: 760px; line-height: 1.5; }
  .meta { font-size: 11.5px; color: var(--muted); margin: 0 0 18px; max-width: 760px; line-height: 1.6; }
  .toggle-row { display: flex; justify-content: flex-end; margin: 0 2px 10px; width: 100%; }
  .toggle-btn {
    font: inherit; font-size: 12px; color: var(--ink-secondary); background: transparent;
    border: 1px solid var(--grid); border-radius: 6px; padding: 5px 10px; cursor: pointer;
  }
  .toggle-btn:hover { border-color: var(--axis); color: var(--ink); }
  .chart-card {
    background: var(--surface); border-radius: 12px; padding: 18px 20px 14px;
    border: 1px solid var(--grid); overflow-x: auto; margin-bottom: 18px; width: 100%;
  }
  .chart-card.demo { border-style: dashed; }
  .card-title { font-size: 14px; font-weight: 600; color: var(--ink); margin: 0 0 2px; }
  .card-subtitle { font-size: 12px; color: var(--muted); margin: 0 0 10px; line-height: 1.5; }
  .demo-badge {
    display: inline-block; font-size: 10.5px; font-weight: 600; letter-spacing: 0.02em;
    color: var(--ink); background: var(--grid); border-radius: 4px; padding: 2px 6px; margin-left: 6px;
  }
  svg { display: block; max-width: 100%; height: auto; font-family: inherit; }
  .axis-label { fill: var(--muted); font-size: 11px; }
  .grid-line { stroke: var(--grid); stroke-width: 1; }
  .baseline { stroke: var(--axis); stroke-width: 1; }
  .legend { display: flex; flex-wrap: wrap; gap: 14px; margin: 10px 2px 4px; font-size: 12px; color: var(--ink-secondary); }
  .legend-item { display: flex; align-items: center; gap: 6px; }
  .legend-swatch { width: 16px; height: 0; border-top: 2px solid; flex: none; }
  .legend-swatch.dashed { border-top-style: dashed; }
  .legend-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .tooltip {
    position: fixed; pointer-events: none; background: var(--ink); color: var(--surface);
    font-size: 12px; padding: 6px 9px; border-radius: 6px; line-height: 1.45;
    opacity: 0; transform: translate(-50%, -100%); transition: opacity 0.08s;
    z-index: 10; white-space: nowrap;
  }
  table.data-table { border-collapse: collapse; font-size: 12px; width: 100%; margin-top: 10px; display: none; }
  table.data-table.visible { display: table; }
  table.data-table th, table.data-table td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--grid); font-variant-numeric: tabular-nums; }
  table.data-table th { color: var(--muted); font-weight: 600; }
  table.data-table td { color: var(--ink-secondary); }
  .chart-svg.hidden-by-table { display: none; }
  .empty-note { font-size: 13px; color: var(--muted); padding: 8px 2px 4px; }
  ${extraStyle}
</style>
</head>
<body>
<div class="viz-root">
  <h1>${esc(title)}</h1>
  <p class="subtitle">${description}</p>
  ${metaHtml ? `<p class="meta">${metaHtml}</p>` : ''}
  <div class="toggle-row"><button class="toggle-btn" id="toggle-view">Show tables</button></div>
  ${bodyHtml}
</div>
<div class="tooltip" id="tooltip"></div>
<script>
  const tooltip = document.getElementById('tooltip');
  function showTip(evt, html) {
    tooltip.innerHTML = html;
    tooltip.style.left = evt.clientX + 'px';
    tooltip.style.top = (evt.clientY - 10) + 'px';
    tooltip.style.opacity = '1';
  }
  function hideTip() { tooltip.style.opacity = '0'; }
  document.getElementById('toggle-view').addEventListener('click', function () {
    const svgEls = document.querySelectorAll('.chart-svg');
    const tableEls = document.querySelectorAll('.data-table');
    const showingTable = tableEls.length ? !tableEls[0].classList.contains('visible') : false;
    svgEls.forEach(function (el) { el.classList.toggle('hidden-by-table', showingTable); });
    tableEls.forEach(function (el) { el.classList.toggle('visible', showingTable); });
    this.textContent = showingTable ? 'Show charts' : 'Show tables';
  });
  ${script}
</script>
</body>
</html>`;
}

/**
 * The real-fit card: a scatter of real points plus the real fitted line, for one
 * GDX_HNF_RELMODEL_RUN that was actually fit. Two modes, chosen by the caller based on real
 * predictor count:
 *   mode 'single-predictor' -- x is the single real perspective composite (algebraically
 *     recovered from FITTED_VALUE and the run's own real intercept/coefficient -- both already
 *     real, frozen numbers, no re-reading of GDX_HNF_FEATURE_VALUE needed), y is the real
 *     outcome; the real fitted line is y = intercept + coefficient*x.
 *   mode 'fitted-vs-actual' -- x is the real FITTED_VALUE, y is the real OUTCOME_VALUE (works
 *     for any predictor count); the reference line is the 45-degree "perfect fit" diagonal.
 *
 * points: [{ personId, x, y }]; line: { slope, intercept } (already real, fitted numbers).
 */
function renderRealFitCard({ titleLine, subtitle, xLabel, yLabel, points, line, lineLabel, r2, cardId, mode = 'light' }) {
  const color = PALETTE.categorical[mode][0];
  const lineColor = PALETTE.categorical[mode][1];
  const n = points.length;

  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const xTicksRaw = niceTicks(Math.min(...xs), Math.max(...xs), 5);
  const yTicksRaw = niceTicks(Math.min(...ys), Math.max(...ys), 5);
  const xMin = xTicksRaw[0], xMax = xTicksRaw[xTicksRaw.length - 1];
  const yMin = yTicksRaw[0], yMax = yTicksRaw[yTicksRaw.length - 1];

  const W = 900, H = 340, marginL = 64, marginR = 24, marginT = 14, marginB = 52;
  const plotW = W - marginL - marginR, plotH = H - marginT - marginB;
  const xAt = (x) => marginL + ((x - xMin) / (xMax - xMin)) * plotW;
  const yAt = (y) => marginT + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  const gridSvg = yTicksRaw.map((t) => `<line class="grid-line" x1="${marginL}" x2="${W - marginR}" y1="${yAt(t).toFixed(2)}" y2="${yAt(t).toFixed(2)}"/>
    <text class="axis-label" x="${marginL - 8}" y="${(yAt(t) + 4).toFixed(2)}" text-anchor="end">${fmt(t, 2)}</text>`).join('\n');
  const xTicksSvg = xTicksRaw.map((t) => `<text class="axis-label" x="${xAt(t).toFixed(2)}" y="${H - marginB + 20}" text-anchor="middle">${fmt(t, 2)}</text>`).join('\n');

  const lineX1 = xMin, lineX2 = xMax;
  const lineSvg = `<line x1="${xAt(lineX1).toFixed(2)}" y1="${yAt(line.intercept + line.slope * lineX1).toFixed(2)}" x2="${xAt(lineX2).toFixed(2)}" y2="${yAt(line.intercept + line.slope * lineX2).toFixed(2)}" stroke="${lineColor}" stroke-width="2.5" stroke-linecap="round"/>`;

  const pointsSvg = points.map((p) => {
    const x = xAt(p.x).toFixed(2), y = yAt(p.y).toFixed(2);
    const tip = `Person #${esc(p.personId)}<br>${esc(xLabel)} = ${fmt(p.x)}<br>${esc(yLabel)} = ${fmt(p.y)}`;
    return `<circle data-tip="${tip}" class="dep-mark" cx="${x}" cy="${y}" r="3.5" fill="${color}" opacity="0.75"/>
      <circle data-tip="${tip}" class="dep-hit" cx="${x}" cy="${y}" r="9" fill="${color}" opacity="0"/>`;
  }).join('\n');

  const legendSvg = `
    <div class="legend">
      <div class="legend-item"><span class="legend-dot" style="background:${color}"></span>Real complete-case person (n=${n})</div>
      <div class="legend-item"><span class="legend-swatch" style="border-color:${lineColor}"></span>${esc(lineLabel)}</div>
    </div>`;

  const tableRows = points.map((p) => `<tr><td>#${esc(p.personId)}</td><td>${fmt(p.x)}</td><td>${fmt(p.y)}</td></tr>`).join('');

  const bodyHtml = `
    <div class="chart-card">
      <p class="card-title">${esc(titleLine)}</p>
      <p class="card-subtitle">${esc(subtitle)}${r2 !== null && r2 !== undefined ? ` &middot; R&sup2; = ${fmt(r2, 4)}` : ''}</p>
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titleLine)}">
        ${gridSvg}
        <line class="baseline" x1="${marginL}" x2="${W - marginR}" y1="${(marginT + plotH).toFixed(2)}" y2="${(marginT + plotH).toFixed(2)}"/>
        ${lineSvg}
        ${pointsSvg}
        ${xTicksSvg}
        <text class="axis-label" x="${(marginL + plotW / 2).toFixed(2)}" y="${H - 4}" text-anchor="middle">${esc(xLabel)}</text>
        <text class="axis-label" x="18" y="${marginT + 10}" transform="rotate(-90 18 ${marginT + 10})" text-anchor="end">${esc(yLabel)}</text>
      </svg>
      ${legendSvg}
      <table class="data-table" id="${cardId}-table"><thead><tr><th>Person</th><th>${esc(xLabel)}</th><th>${esc(yLabel)}</th></tr></thead>
        <tbody>${tableRows}</tbody></table>
    </div>`;

  return bodyHtml;
}

function emptyRealCard({ titleLine, reason }) {
  return `
    <div class="chart-card">
      <p class="card-title">${esc(titleLine)}</p>
      <p class="empty-note">Not plotted: ${esc(reason)}</p>
    </div>`;
}

/**
 * The flexibility-demonstration card: three illustrative curves of increasing flexibility over a
 * generic domain -- EXACTLY as illustrative as the document's own figure this card is modeled on
 * (its own caption: "demonstration curves, not Human 7ph data"). Never claims to be fitted to any
 * real study; the "demo" badge and dashed card border make this visually unmistakable even
 * without reading the caption.
 */
function renderFlexibilityDemoCard({ cardId, mode = 'light' }) {
  const colors = PALETTE.categorical[mode];
  const curves = [
    { label: 'Low flexibility (linear)', fn: (x) => 0.6 * x },
    { label: 'Medium flexibility (polynomial)', fn: (x) => 0.15 * x * x + 0.3 * x - 0.2 },
    { label: 'High flexibility (non-parametric-like)', fn: (x) => 0.8 * Math.sin(1.3 * x) + 0.1 * x },
  ];
  const xDomain = [-3, 3];
  const STEPS = 160;
  const allY = [];
  const sampled = curves.map((c) => {
    const pts = [];
    for (let i = 0; i <= STEPS; i++) {
      const x = xDomain[0] + (xDomain[1] - xDomain[0]) * (i / STEPS);
      const y = c.fn(x);
      pts.push([x, y]);
      allY.push(y);
    }
    return pts;
  });

  const yTicks = niceTicks(Math.min(...allY) * 1.1, Math.max(...allY) * 1.1, 5);
  const yMin = yTicks[0], yMax = yTicks[yTicks.length - 1];

  const W = 900, H = 320, marginL = 56, marginR = 24, marginT = 14, marginB = 44;
  const plotW = W - marginL - marginR, plotH = H - marginT - marginB;
  const xAt = (x) => marginL + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * plotW;
  const yAt = (y) => marginT + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  const gridSvg = yTicks.map((t) => `<line class="grid-line" x1="${marginL}" x2="${W - marginR}" y1="${yAt(t).toFixed(2)}" y2="${yAt(t).toFixed(2)}"/>
    <text class="axis-label" x="${marginL - 8}" y="${(yAt(t) + 4).toFixed(2)}" text-anchor="end">${fmt(t, 2)}</text>`).join('\n');
  const xTickVals = [-3, -2, -1, 0, 1, 2, 3];
  const xTicksSvg = xTickVals.map((t) => `<text class="axis-label" x="${xAt(t).toFixed(2)}" y="${H - marginB + 20}" text-anchor="middle">${t}</text>`).join('\n');

  const curvesSvg = sampled.map((pts, i) => {
    const color = colors[i % colors.length];
    const points = pts.map(([x, y]) => `${xAt(x).toFixed(2)},${yAt(y).toFixed(2)}`).join(' ');
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('\n');

  const legendSvg = `
    <div class="legend">
      ${curves.map((c, i) => `<div class="legend-item"><span class="legend-swatch" style="border-color:${colors[i % colors.length]}"></span>${esc(c.label)}</div>`).join('')}
    </div>`;

  const bodyHtml = `
    <div class="chart-card demo">
      <p class="card-title">Functions of different flexibility <span class="demo-badge">DEMONSTRATION -- NOT DATA</span></p>
      <p class="card-subtitle">Illustrative curves only, over a generic input -- never fitted to this or any real study. A more flexible curve is not automatically a better or more valid model; see this run's own GENERAL_NONLINEAR note.</p>
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Demonstration: functions of different flexibility, not real data">
        ${gridSvg}
        <line class="baseline" x1="${marginL}" x2="${W - marginR}" y1="${(marginT + plotH).toFixed(2)}" y2="${(marginT + plotH).toFixed(2)}"/>
        ${curvesSvg}
        ${xTicksSvg}
        <text class="axis-label" x="${(marginL + plotW / 2).toFixed(2)}" y="${H - 4}" text-anchor="middle">generic input (illustrative, not a real perspective score)</text>
        <text class="axis-label" x="14" y="${marginT + 10}" transform="rotate(-90 14 ${marginT + 10})" text-anchor="end">generic output (illustrative)</text>
      </svg>
      ${legendSvg}
    </div>`;

  return bodyHtml;
}

function hookTooltips() {
  return `
    document.querySelectorAll('.dep-hit').forEach(function (el) {
      el.addEventListener('mouseenter', function (e) { showTip(e, el.getAttribute('data-tip')); });
      el.addEventListener('mousemove', function (e) { showTip(e, el.getAttribute('data-tip')); });
      el.addEventListener('mouseleave', hideTip);
    });`;
}

module.exports = { esc, niceTicks, fmt, pageShell, renderRealFitCard, emptyRealCard, renderFlexibilityDemoCard, hookTooltips, PALETTE };
