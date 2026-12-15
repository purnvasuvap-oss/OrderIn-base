import { describe, it, expect } from 'vitest';
import { parseCsv, statementHtml } from '../platformDues';

const CSV = [
  'Statement,Platform charge owed to OrderIn',
  'Restaurant,"Spice ""Hub"", Hyd"',
  'Restaurant ID,r1',
  'Month,2026-12',
  '',
  'Date,Order,Paid by,Order total,Platform charge,Tax on Platform charge,Amount owed,Status',
  '2026-12-01,ORD-1,Cash,106.00,5.00,0.90,5.90,owed',
  '',
  ',,,,,Total,5.90,',
  ',,,,,Still owed,5.90,',
].join('\n') + '\n';

describe('platform charge statement as PDF', () => {
  it('reads the CSV back, quotes included', () => {
    const rows = parseCsv(CSV);
    expect(rows[1]).toEqual(['Restaurant', 'Spice "Hub", Hyd']);
    expect(rows[6]).toEqual(['2026-12-01', 'ORD-1', 'Cash', '106.00', '5.00', '0.90', '5.90', 'owed']);
  });

  it('prints the same lines and totals, escaped', () => {
    const html = statementHtml(CSV, 'platform-charges-r1-2026-12');
    expect(html).toContain('<h1>Platform charge owed to OrderIn</h1>');
    expect(html).toContain('<dd>Spice &quot;Hub&quot;, Hyd</dd>');
    expect(html).toContain('<td>ORD-1</td>');
    expect(html).toContain('<td class="n">5.90</td>');
    expect(html).toContain('Still owed');
    expect(html).not.toContain('GST');
    expect(statementHtml('Statement,<script>x</script>\n', 't')).not.toContain('<script>x');
  });
});
