// @vitest-environment jsdom
// jsdom's DOMParser, like browsers', never runs scripts or loads resources while parsing.
import { describe, it, expect } from 'vitest';
import { sanitizeHtml, sanitizeDeck } from '../render/sanitize';

describe('sanitizer (security boundary for published decks)', () => {
  it('removes scripts, handlers and javascript: links', () => {
    const out = sanitizeHtml('<p onclick="x()" onmouseover="y()">hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">l</a><iframe src="//evil"></iframe><style>p{}</style></p>');
    expect(out).not.toMatch(/script|onclick|onmouseover|onerror|javascript|iframe|<img|<style/i);
    expect(out).toContain('hi');
  });
  it('keeps safe formatting and links', () => {
    const out = sanitizeHtml('<p><b>bold</b> <span style="color: red; position: fixed">c</span> <a href="https://a.com">a</a></p>');
    expect(out).toContain('<b>bold</b>');
    expect(out).toMatch(/color: red/);
    expect(out).not.toMatch(/position/);
    expect(out).toMatch(/href="https:\/\/a.com"/);
    expect(out).toMatch(/rel="noopener noreferrer"/);
  });
  it('drops url() in styles', () => {
    expect(sanitizeHtml('<p><span style="background-color: url(javascript:x)">a</span></p>')).not.toMatch(/url/);
  });
  it('sanitizes every html field and link url in a deck', () => {
    const d = { slides: [{ elements: [{ text: { html: '<script>x</script><p>ok</p>' }, link: { kind: 'url', url: 'javascript:alert(1)' } }] }] };
    sanitizeDeck(d);
    expect(JSON.stringify(d)).not.toMatch(/script|javascript/);
  });
  it('keeps only well-formed interaction values (they reach CSS)', () => {
    const d = { slides: [{ elements: [{ interactions: [
      { id: 'a', trigger: 'hover', effect: 'glow', duration: 300, amount: '1px) url(//evil', color: 'red) url(//evil' },
      { id: 'b', trigger: 'nope', effect: 'x;y', duration: 1e9, dx: 40, color: '#ff0000' },
    ] }] }] };
    sanitizeDeck(d);
    const [a, b] = d.slides[0].elements[0].interactions as Record<string, unknown>[];
    expect(JSON.stringify(d)).not.toMatch(/url|evil/);
    expect(a.amount).toBeUndefined();
    expect(a.color).toBeUndefined();
    expect(b).toMatchObject({ trigger: 'hover', effect: 'lift', duration: 60000, dx: 40, color: '#ff0000' });
  });
  it('wraps loose text in paragraphs', () => {
    expect(sanitizeHtml('plain text')).toBe('<p>plain text</p>');
    expect(sanitizeHtml('')).toBe('<p><br></p>');
  });
});

