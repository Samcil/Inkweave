---
tags:
  - maths/calculus
  - formula
  - exam/revision
status: revised
---

# Chain rule

**Big picture.** When one quantity depends on a second, which depends on a third, the rates multiply. If $y$ changes 3 times as fast as $u$, and $u$ changes 2 times as fast as $x$, then $y$ changes 6 times as fast as $x$.

$$
\frac{dy}{dx} = \frac{dy}{du}\cdot\frac{du}{dx}
\qquad\text{or}\qquad
\frac{d}{dx}\,f\big(g(x)\big) = f'\big(g(x)\big)\,g'(x)
$$

Differentiate the outside function (leaving the inside alone), then multiply by the derivative of the inside.

## Worked examples

1. $y = \sin(x^2)$. Outside $\sin u$, inside $u = x^2$:
   $$\frac{dy}{dx} = \cos(x^2)\cdot 2x$$
2. $y = (3x + 1)^5$. With the [[Power rule]] on the outside:
   $$\frac{dy}{dx} = 5(3x+1)^4 \cdot 3 = 15(3x+1)^4$$
3. $C(t) = C_0 e^{-kt}$, the decay curve in [[Reaction kinetics]] and [[Pharmacokinetics]]:
   $$\frac{dC}{dt} = C_0 e^{-kt}\cdot(-k) = -k\,C(t)$$
   The rate of loss is proportional to what is left: that is what *first order* means.

## Running it backwards

Every differentiation rule gives an integration rule:

- The chain rule backwards is **integration by substitution**: $\int f'(g(x))\,g'(x)\,dx = f(g(x)) + C$.
- The product rule backwards is [[Integration by parts]].

## Going further

In several variables the chain rule becomes a sum over paths: if $z = f(x, y)$ with $x(t)$ and $y(t)$, then $\dfrac{dz}{dt} = \dfrac{\partial f}{\partial x}\dfrac{dx}{dt} + \dfrac{\partial f}{\partial y}\dfrac{dy}{dt}$. Back-propagation in neural networks is this rule applied many times.

## In my handwriting

From the calculus refresher (page 1 of the notebook):

![[Lecture notebook#^iw-pw6p7k]]
