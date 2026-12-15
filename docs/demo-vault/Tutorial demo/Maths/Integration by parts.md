---
tags:
  - maths/calculus
  - formula
  - exam/revision
status: learning
---

# Integration by parts

**Big picture.** The product rule says $(uv)' = u'v + uv'$. Integrate both sides and rearrange, and you can trade an integral you cannot do for one you can. It is the product rule from [[Derivatives]] run backwards, just as substitution is the [[Chain rule]] run backwards.

$$
\int u\,\frac{dv}{dx}\,dx = uv - \int v\,\frac{du}{dx}\,dx
\qquad\text{and}\qquad
\int_a^b u\,v'\,dx = \big[uv\big]_a^b - \int_a^b u'\,v\,dx
$$

## Choosing $u$

Pick $u$ so that it gets *simpler* when differentiated, and $dv$ so that it is easy to integrate. A rough order of preference for $u$ is **LIATE**: logarithms, inverse trig, algebraic (powers), trig, exponentials.

## Worked example

Find $\displaystyle\int x\,e^{x}\,dx$.

Let $u = x$ (so $u' = 1$) and $v' = e^x$ (so $v = e^x$):

$$
\int x e^{x}\,dx = x e^{x} - \int e^{x}\,dx = x e^{x} - e^{x} + C = (x - 1)e^{x} + C
$$

Check by differentiating: $\frac{d}{dx}\big[(x-1)e^x\big] = e^x + (x-1)e^x = x e^x$. ✔

## Where it turns up

- **Fourier coefficients** of $f(x) = x$ need $\int x \sin nx\,dx$: see [[Fourier series]].
- **Mean residence time** in [[Pharmacokinetics]]: with $C(t) = C_0 e^{-kt}$,
  $$\int_0^\infty t\,C_0 e^{-kt}\,dt = \frac{C_0}{k^2}, \qquad \text{so}\qquad \frac{\int_0^\infty t\,C\,dt}{\int_0^\infty C\,dt} = \frac{1}{k}.$$
- **Repeated parts** for $\int x^2 e^x\,dx$, and the "loop" trick for $\int e^x \sin x\,dx$, where the original integral reappears and you solve for it.
