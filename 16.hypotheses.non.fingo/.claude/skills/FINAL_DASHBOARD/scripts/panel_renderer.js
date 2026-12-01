/**
 * Self-contained HTML/CSS renderer for FINAL_DASHBOARD.
 *
 * Unlike every other GRAPH skill in this folder (one or two SVG charts per page), this is a
 * multi-card "mission control" panel: one stat card per function layer (F1-F7), a perspectives
 * strip, a pipeline-status strip, and a footer with the consolidated pipeline equation and a
 * symbol legend. No chart math is needed here, so this module trades the SVG axis/tick machinery
 * every other chart_renderer.js in this folder carries for plain HTML/CSS stat chips -- but it
 * reuses the exact same categorical palette, chrome tokens and light/dark theme wiring as this
 * folder's own house style (see F1_GDX_SKILL_MFS_GRAPH/scripts/chart_renderer.js), duplicated here
 * rather than require()'d from a sibling skill for the same reason every GRAPH skill here already
 * does that: each skill stays a close-to-self-contained unit.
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

function fmt(n, digits = 3) {
  return (n === null || n === undefined || Number.isNaN(n)) ? '—' : Number(n).toFixed(digits);
}

function pageShell({ title, description, metaLines, bodyHtml, extraStyle = '' }) {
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
    width: 100%; max-width: 1280px;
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
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; color: var(--ink); text-align: center; }
  h2 { font-size: 14px; font-weight: 600; margin: 28px 0 10px; color: var(--ink); width: 100%; }
  .subtitle { font-size: 13px; color: var(--ink-secondary); margin: 0 0 10px; max-width: 920px; line-height: 1.5; text-align: center; }
  .meta { font-size: 11.5px; color: var(--muted); margin: 0 0 18px; max-width: 920px; line-height: 1.6; text-align: center; }

  .perspectives-row { display: flex; flex-wrap: wrap; gap: 10px; width: 100%; margin-bottom: 4px; }
  .perspective-chip {
    background: var(--surface); border: 1px solid var(--grid); border-radius: 999px;
    padding: 6px 14px; font-size: 12.5px; color: var(--ink-secondary); display: flex; gap: 6px; align-items: baseline;
  }
  .perspective-chip b { color: var(--ink); font-weight: 600; }
  .perspective-chip.absent { opacity: 0.45; font-style: italic; }

  .function-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    gap: 14px; width: 100%;
  }
  .fn-card {
    background: var(--surface); border-radius: 12px; padding: 16px 18px; border: 1px solid var(--grid);
    display: flex; flex-direction: column; gap: 8px;
  }
  .fn-card.unavailable { border-style: dashed; opacity: 0.8; }
  .fn-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .fn-code {
    font-size: 11px; font-weight: 700; letter-spacing: 0.04em; color: var(--surface);
    background: var(--fn-color, var(--axis)); border-radius: 5px; padding: 2px 7px;
  }
  .fn-title { font-size: 13.5px; font-weight: 600; color: var(--ink); margin: 0; }
  .fn-formula {
    font-family: "Cambria Math", Cambria, "Times New Roman", serif; font-size: 13.5px; color: var(--ink);
    background: var(--page); border-radius: 6px; padding: 8px 10px; line-height: 1.5;
  }
  .fn-desc { font-size: 12px; color: var(--ink-secondary); line-height: 1.5; margin: 0; }
  .fn-stats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
  .fn-stat {
    font-size: 11.5px; color: var(--ink-secondary); background: var(--page); border: 1px solid var(--grid);
    border-radius: 6px; padding: 4px 8px;
  }
  .fn-stat b { color: var(--ink); font-variant-numeric: tabular-nums; }
  .fn-note { font-size: 11px; color: var(--muted); line-height: 1.5; margin: 2px 0 0; }
  .fn-unavailable-note { font-size: 12px; color: var(--muted); font-style: italic; }

  .pipeline-strip { display: flex; flex-wrap: wrap; align-items: center; width: 100%; gap: 0; }
  .pipeline-step { display: flex; align-items: center; gap: 10px; }
  .pipeline-dot {
    width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    font-size: 12px; font-weight: 700; color: #fff; flex: none;
  }
  .pipeline-dot.done { background: #1baf7a; }
  .pipeline-dot.pending { background: var(--muted); }
  .pipeline-label { font-size: 12px; color: var(--ink-secondary); white-space: nowrap; }
  .pipeline-label b { color: var(--ink); }
  .pipeline-arrow { color: var(--muted); margin: 0 10px; font-size: 14px; }

  .footer-grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: 16px; width: 100%; }
  @media (max-width: 760px) { .footer-grid { grid-template-columns: 1fr; } }
  .footer-card { background: var(--surface); border: 1px solid var(--grid); border-radius: 12px; padding: 16px 18px; }
  .footer-card .card-title { font-size: 13px; font-weight: 600; margin: 0 0 8px; color: var(--ink); }
  .equation-line { font-family: "Cambria Math", Cambria, "Times New Roman", serif; font-size: 13px; color: var(--ink); margin: 0 0 6px; }
  .legend-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .legend-table td { padding: 3px 6px; color: var(--ink-secondary); vertical-align: top; }
  .legend-table td:first-child { font-family: "Cambria Math", Cambria, "Times New Roman", serif; color: var(--ink); white-space: nowrap; }
  .scope-note { font-size: 11.5px; color: var(--muted); line-height: 1.6; margin: 10px 2px 0; max-width: 1280px; }
  ${extraStyle}
</style>
</head>
<body>
<div class="viz-root">
  <h1>${esc(title)}</h1>
  <p class="subtitle">${description}</p>
  ${metaHtml ? `<p class="meta">${metaHtml}</p>` : ''}
  ${bodyHtml}
</div>
</body>
</html>`;
}

/**
 * One F1-F7 stat card. `stats` is an array of {label, value} already-formatted strings (real
 * numbers from this study's own latest run of that layer) -- empty/omitted when `run` is null,
 * in which case the card renders as "not available" with `unavailableReason` instead of inventing
 * placeholder numbers.
 */
function renderFunctionCard({ code, color, title, formula, description, stats, note, unavailableReason }) {
  if (unavailableReason) {
    return `
    <div class="fn-card unavailable">
      <div class="fn-head"><span class="fn-code" style="--fn-color:${color}">${esc(code)}</span></div>
      <p class="fn-title">${esc(title)}</p>
      <div class="fn-formula">${formula}</div>
      <p class="fn-desc">${esc(description)}</p>
      <p class="fn-unavailable-note">Not available for this study: ${esc(unavailableReason)}</p>
    </div>`;
  }
  const statsHtml = (stats || []).map((s) => `<span class="fn-stat">${esc(s.label)}: <b>${esc(s.value)}</b></span>`).join('');
  return `
    <div class="fn-card">
      <div class="fn-head"><span class="fn-code" style="--fn-color:${color}">${esc(code)}</span></div>
      <p class="fn-title">${esc(title)}</p>
      <div class="fn-formula">${formula}</div>
      <p class="fn-desc">${esc(description)}</p>
      <div class="fn-stats">${statsHtml}</div>
      ${note ? `<p class="fn-note">${esc(note)}</p>` : ''}
    </div>`;
}

/** perspectives: [{ symbol, nameEn, featureCount }] already present for this study's latest F1
 * run; allKnown: [{ symbol, nameEn }] every GDX_HNF_PERSPECTIVE row, so a perspective with no real
 * data today is shown dimmed rather than silently omitted. */
function renderPerspectivesRow(perspectives, allKnown) {
  const present = new Map(perspectives.map((p) => [p.symbol, p]));
  const chips = allKnown.map((p) => {
    const real = present.get(p.symbol);
    if (real) return `<span class="perspective-chip"><b>${esc(p.symbol)}</b> ${esc(p.nameEn)} — ${real.featureCount} feature(s)</span>`;
    return `<span class="perspective-chip absent"><b>${esc(p.symbol)}</b> ${esc(p.nameEn)} — no real data this study</span>`;
  }).join('');
  return `<div class="perspectives-row">${chips}</div>`;
}

/** steps: [{ code, label, done }] in F1..F7 order -- `done` means a real run already exists for
 * this study at that layer, read back from the database, never assumed. */
function renderPipelineStrip(steps) {
  const items = steps.map((s, i) => {
    const dot = `<span class="pipeline-dot ${s.done ? 'done' : 'pending'}">${s.done ? '✓' : esc(s.code)}</span>`;
    const label = `<span class="pipeline-label"><b>${esc(s.code)}</b> ${esc(s.label)}</span>`;
    const arrow = i < steps.length - 1 ? '<span class="pipeline-arrow">→</span>' : '';
    return `<div class="pipeline-step">${dot}${label}</div>${arrow}`;
  }).join('');
  return `<div class="pipeline-strip">${items}</div>`;
}

module.exports = { esc, fmt, pageShell, renderFunctionCard, renderPerspectivesRow, renderPipelineStrip, PALETTE };
