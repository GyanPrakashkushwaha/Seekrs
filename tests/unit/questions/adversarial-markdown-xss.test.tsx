import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownViewer } from '@/components/questions/MarkdownViewer';

describe('Tier 5 Adversarial Markdown XSS Probes', () => {
  it('blocks <script>, <img onerror>, <svg onload>, <iframe>, <details ontoggle>, and dangerous URI schemes', () => {
    const hostileMarkdown = [
      '# Security Audit',
      '',
      '<script>window.__xss=1</script>',
      '',
      '<img src="x" onerror="window.__xss=2" alt="bad-img" />',
      '',
      '<svg onload="window.__xss=3"><circle cx="10" cy="10" r="5" /></svg>',
      '',
      '<iframe src="https://evil.example.com/frame"></iframe>',
      '',
      '<details open ontoggle="window.__xss=4"><summary>Expand</summary>Hidden</details>',
      '',
      '<a href="javascript:alert(1)">Raw JS Anchor</a>',
      '',
      '[Upper JS](JAVASCRIPT:alert(1))',
      '',
      '[Data URI](data:text/html,<script>alert(1)</script>)',
      '',
      '[VBScript URI](vbscript:msgbox(1))',
      '',
      '[Entity JS](&#106;avascript:alert(1))',
      '',
      '[Safe HTTPS](https://example.com/docs)',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={hostileMarkdown} />);

    expect(screen.getByRole('heading', { name: 'Security Audit' })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(container.querySelector('[onload]')).toBeNull();
    expect(container.querySelector('[ontoggle]')).toBeNull();

    for (const label of ['Upper JS', 'Data URI', 'VBScript URI', 'Entity JS']) {
      const el = screen.queryByText(label);
      const anchor = el?.closest('a');
      if (anchor) {
        const href = (anchor.getAttribute('href') ?? '').toLowerCase();
        expect(href).not.toContain('javascript:');
        expect(href).not.toContain('data:');
        expect(href).not.toContain('vbscript:');
      }
    }

    const safeLink = screen.getByRole('link', { name: 'Safe HTTPS' });
    expect(safeLink).toHaveAttribute('href', 'https://example.com/docs');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
