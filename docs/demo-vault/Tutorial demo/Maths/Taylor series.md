---
tags:
  - maths/series
  - formula
  - exam/revision
status: learning
---

# Taylor series

**Big picture.** Near a chosen point, a smooth function looks like a polynomial. Match the value, the slope, the curvature and so on (all the [[Derivatives]]) and the polynomial gets better and better. This is how calculators compute $\sin$ and $e^x$, and why physicists write $\sin\theta \approx \theta$.

$$
f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}\,(x-a)^n
= f(a) + f'(a)(x-a) + \frac{f''(a)}{2!}(x-a)^2 + \cdots
$$

With $a = 0$ it is called a Maclaurin series.

## Series to know

$$
e^{x} = 1 + x + \frac{x^2}{2!} + \frac{x^3}{3!} + \cdots
\qquad
\sin x = x - \frac{x^3}{3!} + \frac{x^5}{5!} - \cdots
\qquad
\cos x = 1 - \frac{x^2}{2!} + \frac{x^4}{4!} - \cdots
$$

$$
\ln(1+x) = x - \frac{x^2}{2} + \frac{x^3}{3} - \cdots \quad (-1 < x \le 1)
$$

## Worked example

Estimate $e^{0.1}$ with four terms:

$$
1 + 0.1 + \frac{0.01}{2} + \frac{0.001}{6} = 1.105167
$$

The true value is $1.105171\ldots$; the error is close to the next term, $0.1^4/24 \approx 4\times10^{-6}$.

## Why it matters

- **Small angles.** $\sin\theta \approx \theta$ turns the pendulum equation into [[Simple harmonic motion]].
- **Euler's formula.** Putting $x = i\theta$ into $e^x$ and grouping real and imaginary terms gives $e^{i\theta} = \cos\theta + i\sin\theta$, the bridge to [[Fourier series]].
- **Local versus global.** A Taylor series is built from one point and may converge only nearby; a [[Fourier series]] is built from a whole period and suits repeating signals.

## Going further

The remainder after the $x^n$ term is $R_n = \dfrac{f^{(n+1)}(\xi)}{(n+1)!}(x-a)^{n+1}$ for some $\xi$ between $a$ and $x$, which bounds the error. Smooth is not enough: $e^{-1/x^2}$ (with value 0 at 0) has every derivative zero at $0$, so its Maclaurin series is $0$ yet the function is not.

## In my handwriting

Written out in the lecture, with the small-angle step (page 3 of the notebook):

![[Lecture notebook#^iw-ii6cm6]]
