import { readFileSync } from 'node:fs';

// jsdom has no layout, so these guard the CSS rules that keep the category
// row whole on phones (Gayatri's test, 9 Dec: circles cut in half) and the
// Combos heading readable. Checked in a real browser at 360, 390 and 1440 px.
const css = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Maroon menu layout CSS', () => {
  const modern = css('../MenuModern.css');

  it('never lets the scrolling menu column shrink its children', () => {
    expect(modern).toMatch(/\.menu-container > \* \{ flex-shrink: 0; \}/);
  });

  it('keeps the category row tall enough for circles and names', () => {
    expect(modern).toMatch(/\.menu-container \.selection-row \{[^}]*min-height: 104px;[^}]*overflow-y: visible;/);
    expect(modern).toMatch(/\.menu-container \.selection \{ flex: 0 0 68px; min-height: 92px; \}/);
  });

  it('colours the Combos heading in the dark ink, not the global gold', () => {
    const combo = css('../../components/ComboBuilder/ComboBuilder.css');
    expect(combo).toMatch(/\.menu-container \.combo-section h2 \{ color: var\(--mx-ink\);/);
  });
});
