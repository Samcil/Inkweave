// A LaTeX subset written by hand: parse maths into the composer's boxes.
// Pure. Lenient on purpose: an agent's LaTeX should always produce ink, so
// unknown commands are written out by name and unbalanced braces are closed.
import { empty, fence, frac, lines, matrix, row, scripts, shift, sqrt, under, type Box, type Composer, type Pt } from "./compose";

type Token =
  | { t: "cmd"; v: string }
  | { t: "char"; v: string }
  | { t: "{" | "}" | "^" | "_" | "&" | "newline" };

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === "\\") {
      const next = src[i + 1];
      if (next === "\\") {
        out.push({ t: "newline" });
        i += 2;
      } else if (next !== undefined && /[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
        out.push({ t: "cmd", v: src.slice(i + 1, j) });
        i = j;
      } else {
        out.push({ t: "cmd", v: next ?? "" });
        i += 2;
      }
    } else if (c === "{" || c === "}" || c === "^" || c === "_" || c === "&") {
      out.push({ t: c });
      i++;
    } else if (/\s/.test(c)) i++;
    else {
      const ch = String.fromCodePoint(src.codePointAt(i)!);
      out.push({ t: "char", v: ch });
      i += ch.length;
    }
  }
  return out;
}

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ",
  vartheta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", rho: "ρ",
  varrho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
/** Relations and binary operators: written with space either side. */
const OPERATORS: Record<string, string> = {
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
  equiv: "≡", propto: "∝", in: "∈", to: "→", rightarrow: "→", longrightarrow: "→", mapsto: "→", implies: "→",
  Rightarrow: "→", sim: "~", gets: "←", lt: "<", gt: ">",
};
const SYMBOLS: Record<string, string> = {
  infty: "∞", partial: "∂", nabla: "∇", exists: "∃", therefore: "∴", circ: "°", degree: "°", prime: "'",
  ldots: "...", dots: "...", cdots: "···", "{": "{", "}": "}", "%": "%", $: "$", "#": "#", "&": "&", _: "_", "|": "|",
};
const FUNCTIONS = new Set([
  "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
  "log", "ln", "lg", "exp", "det", "dim", "ker", "deg", "arg", "gcd", "Pr", "lim", "max", "min", "sup", "inf",
]);
/** Functions whose subscript goes underneath. */
const LIMIT_FUNCTIONS = new Set(["lim", "max", "min", "sup", "inf", "Pr", "det", "gcd"]);
const BIG: Record<string, "∑" | "∏" | "∫"> = { sum: "∑", prod: "∏", int: "∫", oint: "∫", iint: "∫", iiint: "∫" };
const SPACES: Record<string, number> = { ",": 0.17, ":": 0.22, ";": 0.28, " ": 0.45, quad: 1, qqquad: 2, qquad: 2, "!": 0 };
const STYLE_WRAPPERS = new Set(["mathbf", "mathbb", "mathcal", "mathit", "boldsymbol", "mathsf", "mathfrak", "displaystyle", "bm"]);
const TEXT_WRAPPERS = new Set(["text", "textrm", "textit", "textbf", "mbox"]);
const UPRIGHT_WRAPPERS = new Set(["mathrm", "operatorname"]);
const ACCENTS = new Set(["bar", "overline", "vec", "overrightarrow", "hat", "widehat", "tilde", "widetilde", "dot", "ddot", "underline"]);
const DELIMS: Record<string, string> = {
  "(": "(", ")": ")", "[": "[", "]": "]", "|": "|", ".": ".", "\\{": "{", "\\}": "}", "\\lbrace": "{", "\\rbrace": "}",
  "\\lvert": "|", "\\rvert": "|", "\\vert": "|", "\\|": "|", "\\Vert": "|", "\\langle": "(", "\\rangle": ")",
  "\\lbrack": "[", "\\rbrack": "]",
};

type Kind = "ord" | "op" | "open";
type Atom = { box: Box; kind: Kind; big?: "∑" | "∏" | "∫"; count?: number; limits?: boolean };

export type MathResult = {
  box: Box;
  /** Commands the parser did not know; they were written out by name. */
  unknown: string[];
};

/** Parse LaTeX maths (no $ delimiters needed) into a box at cap height `size`. */
export function layoutLatex(c: Composer, latex: string, size: number): MathResult {
  const src = latex.trim().replace(/^\$\$?|\$\$?$/g, "").replace(/^\\\[|\\\]$/g, "");
  const tokens = tokenize(src);
  const unknown = new Set<string>();
  let pos = 0;
  const peek = () => tokens[pos];
  const scriptSize = (s: number) => Math.max(size * 0.42, s * 0.65);

  const glyphs = (str: string, s: number) => c.math(str, s);

  /** One mandatory argument: a group, or a single token. */
  function argument(s: number): Box {
    const tok = peek();
    if (!tok) return empty();
    if (tok.t === "{") {
      pos++;
      const b = expr(s, new Set(["}"]));
      if (peek()?.t === "}") pos++;
      return b;
    }
    const a = atom(s);
    return a ? a.box : empty();
  }

  /** Raw text of a braced group (for \text and environment names). */
  function rawGroup(): string {
    if (peek()?.t !== "{") return "";
    pos++;
    let depth = 1;
    let out = "";
    while (pos < tokens.length) {
      const tok = tokens[pos++];
      if (tok.t === "{") depth++;
      if (tok.t === "}" && --depth === 0) break;
      out += tok.t === "char" ? tok.v : tok.t === "cmd" ? (tok.v.length === 1 ? tok.v : `\\${tok.v} `) : tok.t === "newline" ? " " : tok.t;
    }
    return out;
  }

  function delimiter(): string {
    const tok = tokens[pos++];
    if (!tok) return ".";
    const key = tok.t === "char" ? tok.v : tok.t === "cmd" ? `\\${tok.v}` : "";
    return DELIMS[key] ?? ".";
  }

  function accent(body: Box, name: string, s: number): Box {
    const y = -body.h - s * 0.18;
    const w = body.w;
    let mark: Pt[][];
    if (name === "underline") mark = [[{ x: 0, y: body.d + s * 0.15 }, { x: w, y: body.d + s * 0.15 }]];
    else if (name === "vec" || name === "overrightarrow")
      mark = [[{ x: 0, y }, { x: w, y }], [{ x: w - s * 0.2, y: y - s * 0.12 }, { x: w, y }, { x: w - s * 0.2, y: y + s * 0.12 }]];
    else if (name === "hat" || name === "widehat")
      mark = [[{ x: w * 0.2, y: y + s * 0.05 }, { x: w / 2, y: y - s * 0.15 }, { x: w * 0.8, y: y + s * 0.05 }]];
    else if (name === "tilde" || name === "widetilde")
      mark = [Array.from({ length: 9 }, (_, i) => ({ x: w * (0.15 + (0.7 * i) / 8), y: y - Math.sin((i / 8) * 2 * Math.PI) * s * 0.07 }))];
    else if (name === "dot") mark = [[{ x: w / 2, y }]];
    else if (name === "ddot") mark = [[{ x: w * 0.35, y }], [{ x: w * 0.65, y }]];
    else mark = [[{ x: 0, y }, { x: w, y }]]; // bar, overline
    return { ...body, h: name === "underline" ? body.h : body.h + s * 0.3, d: name === "underline" ? body.d + s * 0.2 : body.d, strokes: [...body.strokes, ...mark] };
  }

  function forall(s: number): Box {
    const h = s,
      w = s * 0.7;
    return { w: w + s * 0.2, h, d: 0, strokes: [[{ x: s * 0.1, y: -h }, { x: s * 0.1 + w / 2, y: 0 }, { x: s * 0.1 + w, y: -h }], [{ x: s * 0.1 + w * 0.22, y: -h * 0.45 }, { x: s * 0.1 + w * 0.78, y: -h * 0.45 }]] };
  }

  function approx(s: number): Box {
    const t = glyphs("~", s);
    return { ...t, strokes: [...shift(t, 0, -s * 0.12).strokes, ...shift(t, 0, s * 0.12).strokes] };
  }

  /** \begin{name} ... \end{name}: rows split by \\, cells by &. */
  function environment(s: number): Box {
    const name = rawGroup().trim();
    if (name === "array") rawGroup(); // column spec
    const rows: Box[][] = [[]];
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.t === "cmd" && tok.v === "end") {
        pos++;
        rawGroup();
        break;
      }
      if (tok.t === "&") {
        pos++;
        continue;
      }
      if (tok.t === "newline") {
        pos++;
        rows.push([]);
        continue;
      }
      rows[rows.length - 1].push(expr(s, new Set(["&", "newline", "\\end"])));
    }
    while (rows.length > 1 && !rows[rows.length - 1].length) rows.pop();
    const base = name.replace(/\*$/, "");
    if (base === "aligned" || base === "align" || base === "gathered" || base === "split" || base === "eqnarray")
      return lines(rows.map((r) => row(r)), s);
    if (base === "cases") return fence(matrix(rows, s, ""), s, "{", ".");
    const brackets: Record<string, string> = { pmatrix: "(", bmatrix: "[", Bmatrix: "{", vmatrix: "|", Vmatrix: "|" };
    return matrix(rows, s, brackets[base] ?? "");
  }

  function command(name: string, s: number): Atom | undefined {
    if (name in GREEK) return { box: glyphs(GREEK[name], s), kind: "ord" };
    if (name in OPERATORS) return { box: glyphs(OPERATORS[name], s), kind: "op" };
    if (name === "approx") return { box: approx(s), kind: "op" };
    if (name === "forall") return { box: forall(s), kind: "ord" };
    if (name in SYMBOLS) return { box: glyphs(SYMBOLS[name], s), kind: "ord" };
    if (name in SPACES) return { box: empty(SPACES[name] * s), kind: "ord" };
    if (name in BIG) {
      const count = name === "iint" ? 2 : name === "iiint" ? 3 : 1;
      return { box: empty(), kind: "ord", big: BIG[name], count };
    }
    if (FUNCTIONS.has(name)) return { box: glyphs(name, s), kind: "ord", limits: LIMIT_FUNCTIONS.has(name) };
    if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") {
      const num = argument(s);
      const den = argument(s);
      return { box: frac(num, den, s), kind: "ord" };
    }
    if (name === "binom") {
      const n = argument(s);
      const k = argument(s);
      return { box: fence(matrix([[n], [k]], s, ""), s, "("), kind: "ord" };
    }
    if (name === "sqrt") {
      let index: Box | undefined;
      if (peek()?.t === "char" && (peek() as { v: string }).v === "[") {
        pos++;
        index = expr(scriptSize(scriptSize(s)), new Set(["]"]));
        if (peek()?.t === "char") pos++;
      }
      return { box: sqrt(argument(s), s, index), kind: "ord" };
    }
    if (name === "left") {
      const open = delimiter();
      const body = expr(s, new Set(["\\right"]));
      let close = ".";
      if (peek()?.t === "cmd") {
        pos++;
        close = delimiter();
      }
      return { box: fence(body, s, open, close), kind: "ord" };
    }
    if (name === "right") return { box: empty(), kind: "ord" }; // unmatched
    if (name === "big" || name === "Big" || name === "bigg" || name === "Bigg" || name === "bigl" || name === "bigr" || name === "Bigl" || name === "Bigr") {
      const d = delimiter();
      return { box: d === "." ? empty() : glyphs(d, s * 1.3), kind: "ord" };
    }
    if (name === "begin") return { box: environment(s), kind: "ord" };
    if (TEXT_WRAPPERS.has(name)) return { box: c.text(rawGroup(), s * 0.9), kind: "ord" };
    if (UPRIGHT_WRAPPERS.has(name)) return { box: glyphs(rawGroup().replace(/\\/g, ""), s), kind: "ord", limits: name === "operatorname" };
    if (STYLE_WRAPPERS.has(name)) return { box: peek()?.t === "{" ? argument(s) : empty(), kind: "ord" };
    if (ACCENTS.has(name)) return { box: accent(argument(s), name, s), kind: "ord" };
    if (name === "not") {
      const next = atom(s);
      const b = next?.box ?? glyphs("=", s);
      return { box: { ...b, strokes: [...b.strokes, [{ x: b.w * 0.3, y: s * 0.1 }, { x: b.w * 0.7, y: -s * 0.9 }]] }, kind: next?.kind ?? "op" };
    }
    unknown.add(name);
    return { box: glyphs(name, s), kind: "ord" };
  }

  function atom(s: number): Atom | undefined {
    const tok = tokens[pos++];
    if (!tok) return undefined;
    if (tok.t === "{") {
      const b = expr(s, new Set(["}"]));
      if (peek()?.t === "}") pos++;
      return { box: b, kind: "ord" };
    }
    if (tok.t === "cmd") return command(tok.v, s);
    if (tok.t === "char") {
      const ch = tok.v === "-" ? "−" : tok.v === "*" ? "·" : tok.v;
      if ("=<>+−±×÷≤≥≠→".includes(ch)) return { box: glyphs(ch, s), kind: "op" };
      if (ch === "(" || ch === "[") return { box: glyphs(ch, s), kind: "open" };
      if (ch === "," || ch === ";") return { box: row([glyphs(ch, s), empty(s * 0.25)]), kind: "ord" };
      if (ch === "~") return { box: empty(s * 0.45), kind: "ord" };
      return { box: glyphs(ch, s), kind: "ord" };
    }
    return { box: empty(), kind: "ord" }; // stray ^ _ & handled by callers
  }

  /** Atoms until a stop token (not consumed). */
  function expr(s: number, stop: ReadonlySet<string>): Box {
    const parts: Box[] = [];
    let prev: Kind | undefined;
    while (pos < tokens.length) {
      const tok = peek();
      const key = tok.t === "cmd" ? `\\${tok.v}` : tok.t === "char" ? tok.v : tok.t;
      if (stop.has(key)) break;
      if (tok.t === "}" || tok.t === "newline" || tok.t === "&") {
        pos++; // stray at this level
        continue;
      }
      let a: Atom | undefined;
      if (tok.t === "^" || tok.t === "_") a = { box: empty(), kind: "ord" }; // script with no base
      else a = atom(s);
      if (!a) break;
      let upper: Box | undefined, lower: Box | undefined;
      while (peek() && (peek().t === "^" || peek().t === "_")) {
        const t = tokens[pos++].t;
        const b = argument(scriptSize(s));
        if (t === "^") upper = b;
        else lower = b;
      }
      let box = a.box;
      if (a.big) {
        const one = c.bigop(a.big, s, lower, upper);
        box = a.count && a.count > 1 ? row([...Array(a.count - 1)].map(() => c.bigop("∫", s)).concat(one), -s * 0.2) : one;
      } else if (a.limits && lower) box = scripts(under(a.box, lower, s), upper);
      else if (upper || lower) box = scripts(a.box, upper, lower);
      // Operators get space either side, except a leading or post-operator
      // minus or plus, which is unary.
      const unary = prev === undefined || prev === "op" || prev === "open";
      if (a.kind === "op" && !unary) box = row([empty(s * 0.25), box, empty(s * 0.25)]);
      parts.push(box);
      prev = a.kind;
      // Space after a big operator or function name, before its argument.
      if (a.big || (tok.t === "cmd" && FUNCTIONS.has(tok.v))) parts.push(empty(s * 0.15));
    }
    return row(parts);
  }

  const rows: Box[] = [];
  for (;;) {
    rows.push(expr(size, new Set(["newline"])));
    if (pos >= tokens.length) break;
    pos++; // the line break
  }
  const box = rows.length > 1 ? lines(rows, size, size * 0.9) : rows[0];
  return { box, unknown: [...unknown] };
}
