---
tags:
  - maths
  - tools
---

# Latex Suite snippets

Latex Suite expands short triggers into LaTeX as you type, so typed maths keeps up with handwriting. These are default snippets in version 1.14.7; most expand on their own, and <kbd>Tab</kbd> jumps to the next blank.

| Type | You get | Notes |
| --- | --- | --- |
| `dm` | a `$$ … $$` display block | Type it in normal text. `mk` gives inline `$ … $` instead. |
| `x/` | `\frac{x}{}` | Auto-fraction: type the denominator, then <kbd>Tab</kbd> to leave. `x/y` then <kbd>Tab</kbd> gives `\frac{x}{y}`. |
| `xsr` | `x^{2}` | `cb` gives `^{3}`; `sq` gives `\sqrt{}`. |
| `dint` | `\int_{0}^{1} \, dx` | Definite integral; <kbd>Tab</kbd> moves through lower limit, upper limit, integrand and variable. |
| `@t` | `\theta` | Greek letters: `@a` α, `@l` λ, `@o` ω; short names such as `pi` and `mu` just work. |

Inside a matrix, `align` or `cases` environment, <kbd>Tab</kbd> inserts `&` and <kbd>Enter</kbd> inserts `\\`.

## Try it

Type `dm`, then `dint`, then fill the blanks to get the area under a decay curve from [[Exponentials and logarithms]]:

$$
\int_{0}^{\infty} C_0 e^{-kt} \, dt = \frac{C_0}{k}
$$

Then handwrite the same integral on an Inkweave page and compare. See also [[Maths index]].
