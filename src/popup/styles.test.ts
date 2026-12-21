import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('popup dashboard styles', () => {
  it('keeps the Safari popup wide enough and scrollable', () => {
    const styles = readFileSync('src/popup/styles.css', 'utf8');
    expect(styles).toMatch(/html\.safari,\s*html\.safari body\s*\{[^}]*min-width:\s*400px/);
    expect(styles).toMatch(/html\.safari,\s*html\.safari body\s*\{[^}]*overflow-y:\s*auto/);
    expect(styles).toMatch(/html\s*\{[^}]*width:\s*400px/);
    expect(styles).toMatch(/html\s*\{[^}]*height:\s*560px/);
  });

  it('renders the compact site summary and two-column stats', () => {
    const styles = readFileSync('src/popup/styles.css', 'utf8');
    expect(styles).toMatch(/\.stat-grid\s*\{[^}]*grid-template-columns/);
    expect(styles).toMatch(/\.site-summary\s*\{[^}]*min-height/);
    expect(styles).toMatch(/\.dash-more\s*\{/);
    expect(styles).toContain('--background: #171c2b');
    expect(styles).toContain('--accent: #e45b4f');
  });
});
