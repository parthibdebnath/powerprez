// ============================================================================
// Live values: formulas inside text, like  {{ pctoff(guess, price) | 0.0% }}.
//
// A small, self-contained expression language (no eval: shared decks are untrusted input).
// Values are numbers, text, or "missing" (an input nobody has filled in yet); anything
// computed from a missing value is missing too, and shows as a dash during the show.
//
//   numbers 12  3.5  1e3      text "abc" 'abc'      names guess  price_2
//   + - * / ^   mod  %       12% = 0.12 (a % sign after a value)
//   = == != < <= > >=   and or not   a ?? b (b when a is missing)
//   functions: see FUNCS below
//   | pattern   number format after a bar:  0  0.0  #,##0.00  $0.00  +0.0%  0.0 pts
// ============================================================================

export type Val = number | string | null;

export class FormulaError extends Error {}

const MAX_LEN = 600;
const MAX_DEPTH = 40;
const MAX_TEXT = 400;

// ---------- Tokens ----------

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

const OPS = ['??', '==', '!=', '<=', '>=', '<>', '&&', '||', '+', '-', '*', '/', '^', '%', '(', ')', ',', '<', '>', '=', '!', '×', '÷', '−'];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new FormulaError(`unexpected “${c}”`);
      out.push({ t: 'num', v: Number(m[0].replace(/_/g, '')) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'" || c === '“' || c === '‘') {
      const close = c === '“' ? '”' : c === '‘' ? '’' : c;
      const j = src.indexOf(close, i + 1);
      if (j < 0) throw new FormulaError('text is missing its closing quote');
      out.push({ t: 'str', v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    const id = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new FormulaError(`unexpected “${c}”`);
    out.push({ t: 'op', v: op === '×' ? '*' : op === '÷' ? '/' : op === '−' ? '-' : op === '<>' ? '!=' : op });
    i += op.length;
  }
  return out;
}

// ---------- Syntax tree ----------

type Node =
  | { k: 'lit'; v: Val }
  | { k: 'var'; name: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: string; args: Node[] };

const WORD_OPS: Record<string, string> = { and: '&&', or: '||', not: '!', mod: 'mod' };

function parse(src: string): Node {
  if (src.length > MAX_LEN) throw new FormulaError('formula is too long');
  const toks = lex(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => { const k = toks[p]; return !!k && ((k.t === 'op' && k.v === v) || (k.t === 'id' && WORD_OPS[k.v.toLowerCase()] === v)); };
  const eat = (v: string) => { if (isOp(v)) { p++; return true; } return false; };
  const expect = (v: string) => { if (!eat(v)) throw new FormulaError(peek() ? `expected “${v}”` : `missing “${v}”`); };
  const deeper = <T,>(f: () => T): T => { if (++depth > MAX_DEPTH) throw new FormulaError('formula is nested too deeply'); try { return f(); } finally { depth--; } };

  // lowest → highest: ?? , or , and , not , comparison , + - , * / mod , unary - , ^ , postfix %
  const coalesce = (): Node => { let a = or(); while (eat('??')) a = { k: 'bin', op: '??', a, b: or() }; return a; };
  const or = (): Node => { let a = and(); while (eat('||')) a = { k: 'bin', op: '||', a, b: and() }; return a; };
  const and = (): Node => { let a = not(); while (eat('&&')) a = { k: 'bin', op: '&&', a, b: not() }; return a; };
  const not = (): Node => (eat('!') ? deeper(() => ({ k: 'un', op: '!', a: not() })) : cmp());
  const cmp = (): Node => {
    let a = add();
    for (;;) {
      const op = ['==', '!=', '<=', '>=', '<', '>', '='].find((o) => isOp(o));
      if (!op) return a;
      p++;
      a = { k: 'bin', op: op === '=' ? '==' : op, a, b: add() };
    }
  };
  const add = (): Node => {
    let a = mul();
    for (;;) {
      if (eat('+')) a = { k: 'bin', op: '+', a, b: mul() };
      else if (eat('-')) a = { k: 'bin', op: '-', a, b: mul() };
      else return a;
    }
  };
  const mul = (): Node => {
    let a = unary();
    for (;;) {
      if (eat('*')) a = { k: 'bin', op: '*', a, b: unary() };
      else if (eat('/')) a = { k: 'bin', op: '/', a, b: unary() };
      else if (eat('mod')) a = { k: 'bin', op: 'mod', a, b: unary() };
      else return a;
    }
  };
  const unary = (): Node => {
    if (eat('-')) return deeper(() => ({ k: 'un', op: '-', a: unary() }));
    if (eat('+')) return deeper(() => unary());
    return pow();
  };
  const pow = (): Node => {
    const a = postfix();
    if (eat('^')) return deeper(() => ({ k: 'bin', op: '^', a, b: unary() }));
    return a;
  };
  const postfix = (): Node => {
    let a = primary();
    while (isOp('%')) { p++; a = { k: 'bin', op: '/', a, b: { k: 'lit', v: 100 } }; }
    return a;
  };
  const primary = (): Node => {
    const k = peek();
    if (!k) throw new FormulaError('formula ends too soon');
    if (k.t === 'num') { p++; return { k: 'lit', v: k.v }; }
    if (k.t === 'str') { p++; return { k: 'lit', v: k.v.slice(0, MAX_TEXT) }; }
    if (eat('(')) { const e = deeper(coalesce); expect(')'); return e; }
    if (k.t === 'id') {
      p++;
      const low = k.v.toLowerCase();
      if (low === 'true') return { k: 'lit', v: 1 };
      if (low === 'false') return { k: 'lit', v: 0 };
      if (low === 'blank' || low === 'missing') return { k: 'lit', v: null };
      if (eat('(')) {
        if (!FUNCS[low]) throw new FormulaError(`there's no function called “${k.v}”`);
        const args: Node[] = [];
        if (!eat(')')) {
          do args.push(deeper(coalesce)); while (eat(','));
          expect(')');
        }
        return { k: 'call', fn: low, args };
      }
      return { k: 'var', name: k.v };
    }
    throw new FormulaError(`unexpected “${k.v}”`);
  };

  const e = coalesce();
  if (p < toks.length) { const k = toks[p]; throw new FormulaError(`unexpected “${k.t === 'num' ? k.v : k.t === 'str' ? '"' + k.v + '"' : k.v}”`); }
  return e;
}

// ---------- Evaluation ----------

export type Scope = (name: string) => Val | undefined;

/** Thrown when a value needed for the answer hasn't been entered yet. */
class Missing extends Error {}

const num = (v: Val): number => {
  if (v === null) throw new Missing();
  if (typeof v === 'number') return v;
  const n = parseNumber(v);
  if (n === null) throw new FormulaError(`“${v.slice(0, 24)}” isn't a number`);
  return n;
};
const truthy = (v: Val) => (typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : !!v && !/^(false|no|0)$/i.test(v.trim()));
const finite = (n: number) => {
  if (!Number.isFinite(n)) throw new FormulaError(Number.isNaN(n) ? 'not a number' : 'the number is too big');
  return n;
};
/** Divide, saying so when it's by zero (rather than "too big" or "not a number"). */
const over = (b: number) => { if (b === 0) throw new FormulaError('divides by zero'); return b; };

type Fn = (args: Val[], lazy: Node[], scope: Scope, ev: (n: Node) => Val) => Val;
const nums = (f: (xs: number[]) => number, min = 1): Fn => (a) => {
  if (a.length < min) throw new FormulaError(`needs at least ${min} value${min > 1 ? 's' : ''}`);
  return finite(f(a.map(num)));
};
const arity = (n: number, f: (...xs: number[]) => number): Fn => (a) => {
  if (a.length !== n) throw new FormulaError(`needs ${n} value${n > 1 ? 's' : ''}`);
  return finite(f(...a.map(num)));
};
const roundTo = (x: number, d = 0) => {
  const k = 10 ** Math.max(-12, Math.min(12, Math.round(d)));
  if (Math.abs(x) * k >= 2 ** 52) return x; // already whole at this precision
  // halves go away from zero (2.5 → 3, −2.5 → −3); the nudge keeps 1.005 → 1.01
  const r = Math.round(Math.abs(x) * k * (1 + Number.EPSILON)) / k;
  return x < 0 ? -r : r;
};

/** Lazily-evaluated functions (only the branch taken is computed, so a missing value in the other is fine). */
const LAZY = new Set(['if', 'ifmissing', 'filled']);

export const FUNCS: Record<string, Fn> = {
  abs: arity(1, Math.abs),
  round: (a) => { if (a.length < 1 || a.length > 2) throw new FormulaError('round(x, digits)'); return finite(roundTo(num(a[0]), a[1] == null ? 0 : num(a[1]))); },
  floor: arity(1, Math.floor),
  ceil: arity(1, Math.ceil),
  sqrt: arity(1, Math.sqrt),
  pow: arity(2, (a, b) => a ** b),
  min: nums((x) => Math.min(...x)),
  max: nums((x) => Math.max(...x)),
  sum: nums((x) => x.reduce((s, v) => s + v, 0)),
  avg: nums((x) => x.reduce((s, v) => s + v, 0) / x.length),
  average: nums((x) => x.reduce((s, v) => s + v, 0) / x.length),
  clamp: arity(3, (x, lo, hi) => Math.min(Math.max(x, lo), hi)),
  /** a as a percentage of b. */
  pct: arity(2, (a, b) => (a / over(b)) * 100),
  /** How far a is from b, in percent of b (always positive): how far off a guess was. */
  pctoff: arity(2, (a, b) => (Math.abs(a - b) / Math.abs(over(b))) * 100),
  /** Change from b to a, in percent of b (negative when a is lower). */
  pctchange: arity(2, (a, b) => ((a - b) / Math.abs(over(b))) * 100),
  pctdiff: arity(2, (a, b) => ((a - b) / Math.abs(over(b))) * 100),
  /** Accuracy in percent: 100 for an exact guess, 0 when off by 100 % or more. */
  accuracy: arity(2, (a, b) => Math.max(0, 100 - (Math.abs(a - b) / Math.abs(over(b))) * 100)),
  diff: arity(2, (a, b) => Math.abs(a - b)),
  /** The value (of the rest) closest to the first one. */
  closest: (a) => {
    if (a.length < 2) throw new FormulaError('closest(target, a, b, …)');
    const t = num(a[0]);
    let best = num(a[1]);
    for (const v of a.slice(2)) { const n = num(v); if (Math.abs(n - t) < Math.abs(best - t)) best = n; }
    return best;
  },
  if: (_a, lazy, _s, ev) => {
    if (lazy.length < 2 || lazy.length > 3) throw new FormulaError('if(condition, then, otherwise)');
    const c = ev(lazy[0]);
    if (c === null) throw new Missing();
    return truthy(c) ? ev(lazy[1]) : lazy[2] ? ev(lazy[2]) : '';
  },
  /** ifmissing(x, fallback): x, or the fallback while x hasn't been entered. */
  ifmissing: (_a, lazy, _s, ev) => {
    if (lazy.length !== 2) throw new FormulaError('ifmissing(value, fallback)');
    try { return ev(lazy[0]); } catch (e) { if (e instanceof Missing) return ev(lazy[1]); throw e; }
  },
  /** filled(x): 1 once x has been entered, otherwise 0. */
  filled: (_a, lazy, _s, ev) => {
    if (lazy.length !== 1) throw new FormulaError('filled(value)');
    try { const v = ev(lazy[0]); return v === null || v === '' ? 0 : 1; } catch (e) { if (e instanceof Missing) return 0; throw e; }
  },
  /** Text helpers */
  upper: (a) => text(a[0]).toUpperCase(),
  lower: (a) => text(a[0]).toLowerCase(),
  len: (a) => text(a[0]).length,
  text: (a) => (a.length > 1 ? formatValue(a[0], text(a[1])) : text(a[0])),
  num: (a) => num(a[0]),
  /** plural(n, "guess", "guesses") */
  plural: (a) => (Math.abs(num(a[0])) === 1 ? text(a[1] ?? '') : text(a[2] ?? text(a[1] ?? '') + 's')),
  /** Ordinal: 1st 2nd 3rd… */
  ordinal: (a) => {
    const n = Math.round(num(a[0]));
    const m = Math.abs(n) % 100, s = m >= 11 && m <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][Math.abs(n) % 10] || 'th';
    return `${n}${s}`;
  },
  /** Repeat a symbol n times (stars, bars): stars(4) → ★★★★ */
  repeat: (a) => text(a[0]).repeat(Math.max(0, Math.min(60, Math.round(num(a[1] ?? 1))))),
  stars: (a) => { const n = Math.max(0, Math.min(10, Math.round(num(a[0])))); const of = Math.max(n, Math.min(10, Math.round(num(a[1] ?? 5)))); return '★'.repeat(n) + '☆'.repeat(of - n); },
};

function text(v: Val): string {
  if (v === null) throw new Missing();
  return typeof v === 'number' ? formatNumber(v) : v;
}

function evaluate(node: Node, scope: Scope): Val {
  const ev = (n: Node): Val => evaluate(n, scope);
  switch (node.k) {
    case 'lit': return node.v;
    case 'var': {
      const v = scope(node.name);
      if (v === undefined) throw new FormulaError(`no value called “${node.name}”`);
      if (v === null || v === '') throw new Missing();
      return v;
    }
    case 'un': {
      if (node.op === '-') return -num(ev(node.a));
      return truthy(ev(node.a)) ? 0 : 1;
    }
    case 'bin': {
      if (node.op === '??') {
        try { const v = ev(node.a); if (v !== null && v !== '') return v; } catch (e) { if (!(e instanceof Missing)) throw e; }
        return ev(node.b);
      }
      if (node.op === '&&') return truthy(ev(node.a)) && truthy(ev(node.b)) ? 1 : 0;
      if (node.op === '||') return truthy(ev(node.a)) || truthy(ev(node.b)) ? 1 : 0;
      const a = ev(node.a), b = ev(node.b);
      if (a === null || b === null) throw new Missing();
      switch (node.op) {
        case '+': {
          const na = typeof a === 'number' ? a : parseNumber(a), nb = typeof b === 'number' ? b : parseNumber(b);
          if (na !== null && nb !== null) return finite(na + nb);
          return (text(a) + text(b)).slice(0, MAX_TEXT); // joining text
        }
        case '-': return finite(num(a) - num(b));
        case '*': return finite(num(a) * num(b));
        case '/': { const x = num(a); return finite(x / over(num(b))); }
        case 'mod': { const x = num(a); return finite(x % over(num(b))); }
        case '^': return finite(num(a) ** num(b));
      }
      // comparisons: numbers when both read as numbers, text otherwise (case-insensitive)
      const na = typeof a === 'number' ? a : parseNumber(a), nb = typeof b === 'number' ? b : parseNumber(b);
      const both = na !== null && nb !== null;
      const x: number | string = both ? na! : String(a).trim().toLowerCase();
      const y: number | string = both ? nb! : String(b).trim().toLowerCase();
      const eq = both ? Math.abs((x as number) - (y as number)) < 1e-9 : x === y;
      switch (node.op) {
        case '==': return eq ? 1 : 0;
        case '!=': return eq ? 0 : 1;
        case '<': return !eq && x < y ? 1 : 0;
        case '<=': return eq || x < y ? 1 : 0;
        case '>': return !eq && x > y ? 1 : 0;
        case '>=': return eq || x > y ? 1 : 0;
      }
      throw new FormulaError(`unknown operator ${node.op}`);
    }
    case 'call': {
      const f = FUNCS[node.fn];
      if (LAZY.has(node.fn)) return f([], node.args, scope, ev);
      return f(node.args.map(ev), node.args, scope, ev);
    }
  }
}

/** Names a formula reads. */
export function namesIn(src: string): string[] {
  try {
    const out = new Set<string>();
    const walk = (n: Node) => {
      if (n.k === 'var') out.add(n.name);
      else if (n.k === 'un') walk(n.a);
      else if (n.k === 'bin') { walk(n.a); walk(n.b); }
      else if (n.k === 'call') n.args.forEach(walk);
    };
    walk(parseCached(src));
    return [...out];
  } catch { return []; }
}

const parsed = new Map<string, Node | FormulaError>();
function parseCached(src: string): Node {
  let n = parsed.get(src);
  if (!n) {
    try { n = parse(src); } catch (e) { n = e instanceof FormulaError ? e : new FormulaError('can’t read this formula'); }
    if (parsed.size > 500) parsed.clear();
    parsed.set(src, n);
  }
  if (n instanceof FormulaError) throw n;
  return n;
}

// ---------- Numbers in and out ----------

/**
 * Read a number the way people type it: "1,250", "$49.99", "  -3.5 ", "1.5k", "2m", "40%" (→ 40),
 * "1.234,5" (comma decimals). Returns null when it isn't a number.
 */
export function parseNumber(raw: string): number | null {
  let s = String(raw).trim().replace(/[\s  ']/g, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/^[-−–]/, () => { neg = !neg; return ''; });
  s = s.replace(/^\+/, '');
  s = s.replace(/^(?:[$€£¥₹₩₽¢]|[A-Z]{3}|[A-Z]?\$)/, '');
  s = s.replace(/^[-−–]/, () => { neg = !neg; return ''; });
  s = s.replace(/(?:[$€£¥₹₩₽¢%]|[A-Z]{3})$/, '');
  let mult = 1;
  const suf = /([kKmMbB]|bn|mn)$/.exec(s);
  if (suf && /\d/.test(s.slice(0, -suf[1].length))) {
    const u = suf[1].toLowerCase();
    mult = u === 'k' ? 1e3 : u === 'm' || u === 'mn' ? 1e6 : 1e9;
    s = s.slice(0, -suf[1].length);
  }
  // scientific notation: 1e5, 2.5E-3
  if (/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(s)) { const n = Number(s) * mult; return Number.isFinite(n) ? (neg ? -n : n) : null; }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // both: whichever comes last is the decimal mark
    s = lastDot > lastComma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (lastComma >= 0) {
    // only commas: thousands when every group after the first has three digits ("1,250", "12,000,000")
    // Indian lakh/crore grouping too ("22,00,000", "1,50,00,000")
    s = /^\d{1,3}(,\d{3})+$/.test(s) || /^\d{1,2}(,\d{2})+,\d{3}$/.test(s) ? s.replace(/,/g, '') : (s.split(',').length === 2 ? s.replace(',', '.') : '');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : '';
  }
  if (!s || s === '.') return null;
  const n = Number(s) * mult;
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** Like toFixed, without switching to 1e+21 for big numbers. */
function fixed(n: number, d: number): string {
  if (Math.abs(n) < 1e21) return n.toFixed(d);
  return n.toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: d, maximumFractionDigits: d });
}

function group(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Default look: up to two decimals, thousands separated. */
export function formatNumber(n: number): string {
  if (Object.is(n, -0)) n = 0;
  const r = roundTo(n, Math.abs(n) >= 100 ? 1 : 2);
  const [i, d] = fixed(Math.abs(r), Math.abs(n) >= 100 ? 1 : 2).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').split('.');
  return (r < 0 ? '-' : '') + group(i) + (d ? '.' + d : '');
}

/**
 * Format with a pattern: digits come from the 0/#/, run, everything else is shown as written.
 * "0.0" one decimal · "#,##0" thousands · "$0.00" · "0%" (the number is not multiplied) ·
 * "+0.0" always show the sign · "0.##" up to two decimals.
 */
export function formatValue(v: Val, pattern?: string): string {
  if (v === null) return '';
  const pat = (pattern || '').trim();
  if (typeof v === 'string') {
    const n = pat ? parseNumber(v) : null;
    if (n === null) {
      if (/^upper$/i.test(pat)) return v.toUpperCase();
      if (/^lower$/i.test(pat)) return v.toLowerCase();
      return v;
    }
    v = n;
  }
  if (!pat) return formatNumber(v);
  const m = /[#0,]*[#0](?:\.[#0]+)?|\.[#0]+/.exec(pat);
  if (!m) return pat.replace(/^\+/, '') + formatNumber(v);
  let pre = pat.slice(0, m.index), post = pat.slice(m.index + m[0].length);
  const sign = pre.includes('+');
  pre = pre.replace('+', '');
  const [ip, dp = ''] = m[0].split('.');
  const minD = (dp.match(/0/g) || []).length, maxD = dp.length;
  const r = roundTo(v, maxD);
  let s = fixed(Math.abs(r), maxD);
  if (maxD > minD) {
    // trim optional (#) decimals
    let [a, b = ''] = s.split('.');
    while (b.length > minD && b.endsWith('0')) b = b.slice(0, -1);
    s = b ? `${a}.${b}` : a;
  }
  let [a, b] = s.split('.');
  const minInt = (ip.match(/0/g) || []).length;
  if (minInt === 0 && a === '0' && b) a = '';
  else a = a.padStart(minInt, '0');
  if (ip.includes(',')) a = group(a);
  const body = b !== undefined ? `${a}.${b}` : a;
  const isZero = Number(s) === 0;
  const sg = r < 0 && !isZero ? '-' : sign && !isZero ? '+' : sign ? '±' : '';
  post = post.replace(/^"(.*)"$/, '$1');
  return (sg === '±' ? '' : sg) + pre.replace(/^"(.*)"$/, '$1') + body + post;
}

// ---------- Text with formulas ----------

export interface Evaluated {
  /** What to show. */
  text: string;
  /** The answer needs a value that hasn't been entered yet. */
  missing?: boolean;
  /** Why the formula couldn't be worked out (for the editor). */
  error?: string;
}

/** Split "expr | pattern" (a bar outside quotes). */
export function splitFormat(src: string): [string, string | undefined] {
  let q: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === q || (q === '“' && c === '”')) q = null; continue; }
    if (c === '"' || c === "'" || c === '“') q = c;
    else if (c === '|' && src[i + 1] !== '|') return [src.slice(0, i), src.slice(i + 1)];
    else if (c === '|') i++;
  }
  return [src, undefined];
}

/** Work out one {{ … }} token. */
export function evalToken(src: string, scope: Scope, dash = '—'): Evaluated {
  const [expr, pattern] = splitFormat(src);
  if (!expr.trim()) return { text: '', error: 'empty formula' };
  try {
    const v = evaluate(parseCached(expr.trim()), scope);
    return { text: formatValue(v, pattern).slice(0, MAX_TEXT) };
  } catch (e) {
    if (e instanceof Missing) return { text: dash, missing: true };
    if (e instanceof FormulaError) return { text: dash, error: e.message };
    if (e instanceof RangeError) return { text: dash, error: 'formula is too complex' };
    return { text: dash, error: 'can’t work this out' };
  }
}

export const TOKEN_RE = /\{\{([\s\S]*?)\}\}/g;

const decode = (s: string) => s
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const hasTokens = (html: string) => html.includes('{{');

/** Formulas in a text's HTML, decoded. */
export function tokensIn(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(TOKEN_RE)) out.push(decode(m[1]).trim());
  return out;
}

/**
 * Replace every {{ … }} in rich-text HTML with its value. In the editor an unworkable formula
 * shows its problem (marked so it stands out); in the show it shows a dash.
 */
export function resolveHtml(html: string, scope: Scope, opts: { editor?: boolean } = {}): string {
  if (!hasTokens(html)) return html;
  return html.replace(TOKEN_RE, (_m, inner: string) => {
    // tags inside a token (formatting applied to part of it) are dropped, kept balanced by dropping both ends
    const r = evalToken(decode(inner), scope);
    if (r.error && opts.editor) return `<span class="lv-err" title="${escape(r.error).replace(/"/g, '&quot;')}">⚠ ${escape(r.error)}</span>`;
    return escape(r.text);
  });
}

/** Rename a value inside every formula of an HTML text (outside quoted text). */
export function renameInHtml(html: string, from: string, to: string): string {
  if (!hasTokens(html) || from === to) return html;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_(])`, 'giu');
  return html.replace(TOKEN_RE, (_m, inner: string) => {
    // only touch unquoted parts
    const parts = inner.split(/("[^"]*"|'[^']*'|&quot;[\s\S]*?&quot;|“[^”]*”)/);
    return '{{' + parts.map((p, i) => (i % 2 ? p : p.replace(re, `$1${to}`))).join('') + '}}';
  });
}

/** A valid value name. */
export const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;
export const RESERVED = new Set(['and', 'or', 'not', 'mod', 'true', 'false', 'blank', 'missing', ...Object.keys(FUNCS)]);
export function cleanName(s: string): string {
  let n = s.trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
  if (!n) return '';
  if (/^\p{N}/u.test(n)) n = 'v_' + n;
  if (RESERVED.has(n.toLowerCase())) n += '_';
  return n.slice(0, 32);
}
