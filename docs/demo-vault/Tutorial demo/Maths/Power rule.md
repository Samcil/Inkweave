---
tags:
  - maths/calculus
  - formula
  - exam/revision
status: mastered
---

# Power rule

**Big picture.** Most functions met early are built from powers of $x$, so one rule differentiates them all without going back to the limit in [[Derivatives]].

$$
\frac{d}{dx}\,x^n = n\,x^{n-1}
$$

It holds for every real $n$ (for $x > 0$ when $n$ is not an integer).

## Why it works (positive integer $n$)

Expand with the binomial theorem:

$$
(x+h)^n = x^n + n x^{n-1} h + \binom{n}{2} x^{n-2} h^2 + \dots + h^n
$$

Subtract $x^n$, divide by $h$, and every term except $n x^{n-1}$ still contains $h$, so it vanishes as $h \to 0$.

## Worked example

Differentiate $y = 3x^4 - 5\sqrt{x} + \dfrac{2}{x}$.

Rewrite as powers first: $y = 3x^4 - 5x^{1/2} + 2x^{-1}$. Then

$$
\frac{dy}{dx} = 12x^3 - \tfrac{5}{2}x^{-1/2} - 2x^{-2} = 12x^3 - \frac{5}{2\sqrt{x}} - \frac{2}{x^2}
$$

## Common slips

- $\frac{d}{dx}\frac{1}{x^2}$ is $-2x^{-3}$, not $\frac{1}{2x}$.
- The rule needs a *constant* power. $2^x$ and $x^x$ are not power functions: see [[Exponentials and logarithms]].
- Composite powers such as $(3x+1)^5$ need the [[Chain rule]]: $15(3x+1)^4$.

Integration reverses it: $\int x^n\,dx = \dfrac{x^{n+1}}{n+1} + C$ for $n \neq -1$, and $\int x^{-1}\,dx = \ln|x| + C$.
