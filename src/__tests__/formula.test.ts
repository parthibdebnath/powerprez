// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { evalToken, parseNumber, formatValue, resolveHtml, renameInHtml, namesIn, tokensIn, cleanName } from '../engine/formula';
import { live, makeScope, inputFields } from '../engine/live';
import { answerHtml, shownAnswer } from '../render/live';
import type { Variable } from '../model/types';

const scope = (o: Record<string, string | null>) => (n: string) => (n in o ? o[n] : undefined);
const ev = (src: string, o: Record<string, string | null> = {}) => evalToken(src, scope(o));

describe('formulas', () => {
  it('does arithmetic with precedence', () => {
    expect(ev('1 + 2 * 3').text).toBe('7');
    expect(ev('(1 + 2) * 3').text).toBe('9');
    expect(ev('2 ^ 3 ^ 2').text).toBe('512');
    expect(ev('-2 ^ 2').text).toBe('-4');
    expect(ev('10 / 4').text).toBe('2.5');
    expect(ev('7 mod 3').text).toBe('1');
    expect(ev('200 * 15%').text).toBe('30');
    expect(ev('3 × 4 − 2 ÷ 2').text).toBe('11');
  });
  it('works out the guessing game', () => {
    const o = { guess: '$1,200', price: '1000' };
    expect(ev('pctoff(guess, price) | 0.0%', o).text).toBe('20.0%');
    expect(ev('pctchange(guess, price) | +0%', o).text).toBe('+20%');
    expect(ev('pctchange(900, price) | +0%', o).text).toBe('-10%');
    expect(ev('accuracy(guess, price) | 0%', o).text).toBe('80%');
    expect(ev('guess - price | $#,##0', o).text).toBe('$200');
    expect(ev('if(pctoff(guess, price) < 10, "So close!", "Not quite")', o).text).toBe('Not quite');
    expect(ev('if(guess > price, "too high", "too low")', o).text).toBe('too high');
    expect(ev('closest(price, 900, 1150, 1300)', o).text).toBe('900');
  });
  it('shows a dash until an answer is entered, and never errors on it', () => {
    const r = ev('pctoff(guess, 10)', { guess: null });
    expect(r).toEqual({ text: '—', missing: true });
    expect(ev('guess ?? "waiting…"', { guess: null }).text).toBe('waiting…');
    expect(ev('ifmissing(guess * 2, 0)', { guess: null }).text).toBe('0');
    expect(ev('filled(guess)', { guess: null }).text).toBe('0');
    expect(ev('filled(guess)', { guess: '3' }).text).toBe('1');
    // only the branch taken is worked out
    expect(ev('if(filled(guess), guess * 2, "–")', { guess: null }).text).toBe('–');
  });
  it('reports problems instead of throwing', () => {
    expect(ev('1 / 0').error).toMatch(/zero/);
    expect(ev('gues + 1', { guess: '1' }).error).toMatch(/no value called/);
    expect(ev('foo(1)').error).toMatch(/no function/);
    expect(ev('(1 + 2').error).toBeTruthy();
    expect(ev('"abc').error).toMatch(/quote/);
    expect(ev('name * 2', { name: 'Sam' }).error).toMatch(/isn't a number/);
    expect(ev('1 +').error).toBeTruthy();
    expect(ev('').error).toBeTruthy();
    expect(ev('('.repeat(200) + '1' + ')'.repeat(200)).error).toBeTruthy();
    expect(ev('1'.repeat(700)).error).toMatch(/too long/);
  });
  it('joins and compares text', () => {
    expect(ev('"Hi " + name', { name: 'Sam' }).text).toBe('Hi Sam');
    expect(ev('upper(name)', { name: 'Sam' }).text).toBe('SAM');
    expect(ev('name = "sam"', { name: 'Sam ' }).text).toBe('1');
    expect(ev('ordinal(22)').text).toBe('22nd');
    expect(ev('ordinal(13)').text).toBe('13th');
    expect(ev('stars(3)').text).toBe('★★★☆☆');
    expect(ev('plural(2, "guess", "guesses")').text).toBe('guesses');
  });
  it('reads numbers the way people type them', () => {
    expect(parseNumber('1,250')).toBe(1250);
    expect(parseNumber('$49.99')).toBe(49.99);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('1.5k')).toBe(1500);
    expect(parseNumber('2m')).toBe(2e6);
    expect(parseNumber('40%')).toBe(40);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('12,5')).toBe(12.5);
    expect(parseNumber('€ 1 200')).toBe(1200);
    expect(parseNumber('-$5')).toBe(-5);
    expect(parseNumber('(20)')).toBe(-20);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('1.2.3')).toBeNull();
    expect(parseNumber('.')).toBeNull();
    expect(parseNumber('$')).toBeNull();
  });
  it('formats numbers', () => {
    expect(formatValue(1234.567)).toBe('1,234.6');
    expect(formatValue(12.345)).toBe('12.35');
    expect(formatValue(0.1 + 0.2)).toBe('0.3');
    expect(formatValue(-0)).toBe('0');
    expect(formatValue(1234.5, '$#,##0.00')).toBe('$1,234.50');
    expect(formatValue(-12.34, '+0.0%')).toBe('-12.3%');
    expect(formatValue(12.34, '+0.0%')).toBe('+12.3%');
    expect(formatValue(0, '+0')).toBe('0');
    expect(formatValue(2.5, '0.##')).toBe('2.5');
    expect(formatValue(2, '0.##')).toBe('2');
    expect(formatValue(1.005, '0.00')).toBe('1.01');
    expect(formatValue(7, '0 pts')).toBe('7 pts');
    expect(formatValue('Sam', 'upper')).toBe('SAM');
  });
  it('resolves formulas in rich text, escaping the result', () => {
    const s = scope({ name: '<b>x</b>', a: '2' });
    expect(resolveHtml('<p>Hi {{ name }}!</p>', s)).toBe('<p>Hi &lt;b&gt;x&lt;/b&gt;!</p>');
    expect(resolveHtml('<p>{{ a &lt; 3 }}</p>', s)).toBe('<p>1</p>');
    expect(resolveHtml('<p>{{<b> a </b>* 2}}</p>', s)).toBe('<p>4</p>');
    expect(resolveHtml('<p>{{ zz }}</p>', s, { editor: true })).toContain('lv-err');
    expect(resolveHtml('<p>{{ zz }}</p>', s)).toBe('<p>—</p>');
    expect(resolveHtml('<p>no formulas</p>', s)).toBe('<p>no formulas</p>');
    expect(tokensIn('<p>{{ a &gt; 1 }} and {{b}}</p>')).toEqual(['a > 1', 'b']);
  });
  it('renames a value in formulas, leaving quoted text alone', () => {
    expect(renameInHtml('<p>{{ guess + guess2 }} {{ "guess" + guess }} guess</p>', 'guess', 'g')).toBe('<p>{{ g + guess2 }} {{ "guess" + g }} guess</p>');
    expect(namesIn('pctoff(guess, price) + guess')).toEqual(['guess', 'price']);
    expect(cleanName('my guess!')).toBe('my_guess');
    expect(cleanName('2nd')).toBe('v_2nd');
    expect(cleanName('if')).toBe('if_');
  });
});

describe('answers during the show', () => {
  const vars: Variable[] = [{ id: 'g', name: 'guess', value: '50' }, { id: 'p', name: 'price', value: '80' }];
  const inputs = new Map([['g', 1]]);
  beforeEach(() => { localStorage.clear(); live.open('deck-test', { fresh: true }); });
  it('uses previews while editing and answers in the show', () => {
    expect(evalToken('guess', makeScope(vars, false, inputs)).text).toBe('50');
    expect(evalToken('guess', makeScope(vars, true, inputs)).missing).toBe(true);
    live.set('g', '100');
    expect(evalToken('pctoff(guess, price) | 0%', makeScope(vars, true, inputs)).text).toBe('25%');
    expect(evalToken('price', makeScope(vars, true, inputs)).text).toBe('80');
  });
  it('keeps answers across a restart, and a fresh start forgets them', () => {
    live.set('g', '7');
    live.open('other');
    live.open('deck-test');
    expect(live.get('g')).toBe('7');
    live.open('deck-test', { fresh: true });
    expect(live.get('g')).toBeUndefined();
  });
  it('ignores damaged saved answers', () => {
    localStorage.setItem('pp-live:bad', '{nope');
    live.open('bad');
    expect(live.all()).toEqual({});
    localStorage.setItem('pp-live:old', JSON.stringify({ t: Date.now() - 13 * 3600e3, values: { g: '1' } }));
    live.open('old');
    expect(live.all()).toEqual({});
  });
  it('notifies only on real changes', () => {
    let n = 0;
    const un = live.subscribe(() => n++);
    live.set('g', '1'); live.set('g', '1'); live.replace({ g: '1' }); live.replace({ g: '2', x: { evil: 1 } as unknown as string });
    un();
    expect(n).toBe(2);
    expect(live.all()).toEqual({ g: '2' });
  });
  it('shows an answer in the field with its formatting', () => {
    expect(shownAnswer({ varId: 'g', kind: 'number', format: '$#,##0' }, '1200.4')).toBe('$1,200');
    expect(shownAnswer({ varId: 'g', kind: 'number', format: '$#,##0' }, 'oops')).toBe('oops');
    expect(answerHtml('<p style="text-align: center"><span style="color: red">Type a guess</span></p>', '<5>')).toBe('<p style="text-align: center"><span style="color: red">&lt;5&gt;</span></p>');
    expect(answerHtml('', 'x')).toBe('<p>x</p>');
  });
  it('finds the answer fields of a deck', () => {
    const deck = { slides: [{ elements: [{ id: 'a', type: 'text', input: { varId: 'g', kind: 'number' } }, { id: 'gr', type: 'group', children: [{ id: 'b', type: 'shape', input: { varId: 'g', kind: 'number' } }] }] }] } as never;
    expect(inputFields(deck).get('g')).toEqual([{ slide: 0, elId: 'a' }, { slide: 0, elId: 'b' }]);
  });
});

describe('edge cases from stress testing', () => {
  it('rounds halves away from zero, negative ones too', () => {
    expect(ev('2.5 | 0').text).toBe('3');
    expect(ev('-2.5 | 0').text).toBe('-3');
    expect(ev('round(-2.5)').text).toBe('-3');
    expect(ev('-0.5 | #').text).toBe('-1');
    expect(ev('1.005 | 0.00').text).toBe('1.01');
    expect(ev('-1.005 | 0.00').text).toBe('-1.01');
    expect(ev('pctchange(97.5, 100) | +0%').text).toBe('-3%');
    expect(ev('0.1 + 0.2').text).toBe('0.3');
  });
  it('reads Indian digit grouping and scientific notation', () => {
    expect(parseNumber('22,00,000')).toBe(2200000);
    expect(parseNumber('1,50,00,000')).toBe(15000000);
    expect(parseNumber('₹22,00,000')).toBe(2200000);
    expect(parseNumber('1e5')).toBe(100000);
    expect(parseNumber('2.5E-3')).toBe(0.0025);
    expect(parseNumber('-1e3')).toBe(-1000);
    // unchanged
    expect(parseNumber('1,250')).toBe(1250);
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('12,34,567')).toBe(1234567);
    expect(parseNumber('1,23,4567')).toBeNull();
    expect(parseNumber('e5')).toBeNull();
  });
  it('shows huge numbers in full, not as 1e+21', () => {
    expect(ev('1e21 | 0').text).toBe('1000000000000000000000');
    expect(ev('1e21 | #,##0').text).toBe('1,000,000,000,000,000,000,000');
    expect(ev('1e21').text).toBe('1,000,000,000,000,000,000,000');
    expect(ev('1000.5').text).toBe('1,000.5');
    expect(ev('100').text).toBe('100');
  });
  it('says what went wrong: by zero, or too big', () => {
    expect(ev('1 / 0').error).toBe('divides by zero');
    expect(ev('0 / 0').error).toBe('divides by zero');
    expect(ev('10 mod 0').error).toBe('divides by zero');
    expect(ev('pctoff(5, 0)').error).toBe('divides by zero');
    expect(ev('pctoff(0, 0)').error).toBe('divides by zero');
    expect(ev('accuracy(5, 0)').error).toBe('divides by zero');
    expect(ev('2 ^ 2000').error).toBe('the number is too big');
    expect(ev('pctoff(2200000, guess) | #,##0.0%', { guess: '9' }).text).toBe('24,444,344.4%');
  });
  it('renames a value however its formulas capitalise it', () => {
    expect(renameInHtml('<p>{{ Guess + GUESS + guess + "guess" + guesses }}</p>', 'guess', 'answer'))
      .toBe('<p>{{ answer + answer + answer + "guess" + guesses }}</p>');
  });
});
