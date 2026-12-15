---
tags:
  - maths/calculus
  - formula
  - exam/revision
status: mastered
---

# Derivatives

**Big picture.** A derivative measures how fast one quantity changes as another changes: the gradient of a curve at a single point. Speed is the derivative of position; the rate of a reaction is the derivative of concentration.

## Definition

The gradient of the chord from $x$ to $x + h$ is $\dfrac{f(x+h) - f(x)}{h}$. Let the chord shrink to a point:

$$
f'(x) = \frac{df}{dx} = \lim_{h \to 0} \frac{f(x+h) - f(x)}{h}
$$

If this limit exists, $f$ is *differentiable* at $x$. Differentiable implies continuous, but not the reverse: $|x|$ is continuous at $0$ and has no derivative there.

## Rules you will use constantly

- Linearity: $(af + bg)' = af' + bg'$
- [[Power rule]]: $\frac{d}{dx}x^n = nx^{n-1}$
- Product rule: $(uv)' = u'v + uv'$ (run backwards, it gives [[Integration by parts]])
- [[Chain rule]]: $\frac{d}{dx}f(g(x)) = f'(g(x))\,g'(x)$
- $\frac{d}{dx}e^x = e^x$ and $\frac{d}{dx}\ln x = \frac{1}{x}$ (see [[Exponentials and logarithms]])

## Worked example (first principles)

Differentiate $f(x) = x^2$.

$$
\frac{(x+h)^2 - x^2}{h} = \frac{2xh + h^2}{h} = 2x + h \;\longrightarrow\; 2x \quad (h \to 0)
$$

So $f'(x) = 2x$; at $x = 3$ the gradient is $6$.

## Going further

Higher derivatives $f''$, $f'''$, … measure curvature and feed [[Taylor series]]. Equations that relate a function to its own derivatives, such as $\ddot{x} = -\omega^2 x$ in [[Simple harmonic motion]], are differential equations.
