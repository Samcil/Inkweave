---
tags:
  - maths/series
  - formula
  - exam/revision
status: learning
---

# Fourier series

**Big picture.** Any reasonable repeating signal (a musical note, a heartbeat on an [[ECG basics|ECG]], a square wave in a circuit) is a sum of sine and cosine waves at whole-number multiples of one base frequency. A Fourier series finds how much of each harmonic is present.

For $f$ with period $2\pi$:

$$
f(x) = \frac{a_0}{2} + \sum_{n=1}^{\infty}\big(a_n\cos nx + b_n\sin nx\big)
$$

$$
a_n = \frac{1}{\pi}\int_{-\pi}^{\pi} f(x)\cos nx\,dx,
\qquad
b_n = \frac{1}{\pi}\int_{-\pi}^{\pi} f(x)\sin nx\,dx
$$

The formulas work because sines and cosines of different frequencies are *orthogonal*: $\int_{-\pi}^{\pi}\sin mx\,\sin nx\,dx = 0$ when $m \ne n$.

## Worked example: square wave

Let $f(x) = 1$ on $(0, \pi)$ and $-1$ on $(-\pi, 0)$. It is odd, so every $a_n = 0$, and

$$
b_n = \frac{2}{\pi}\int_0^{\pi}\sin nx\,dx = \frac{2}{n\pi}\big(1 - \cos n\pi\big) =
\begin{cases} \dfrac{4}{n\pi} & n \text{ odd} \\[4pt] 0 & n \text{ even} \end{cases}
$$

$$
f(x) = \frac{4}{\pi}\left(\sin x + \frac{\sin 3x}{3} + \frac{\sin 5x}{5} + \cdots\right)
$$

Near each jump the partial sums overshoot by about 9% of the jump however many terms you take (the Gibbs phenomenon).

## A second example needing parts

For $f(x) = x$ on $(-\pi, \pi)$, [[Integration by parts]] gives $b_n = \dfrac{2(-1)^{n+1}}{n}$, so $x = 2\left(\sin x - \frac{\sin 2x}{2} + \frac{\sin 3x}{3} - \cdots\right)$.

## Connections

- Complex form: $f(x) = \sum c_n e^{inx}$, using $e^{i\theta} = \cos\theta + i\sin\theta$ from [[Taylor series]].
- Physics: standing [[Waves]] on a string are exactly these harmonics.
- Medicine: ECG machines filter by frequency, which only makes sense once a signal is seen as a sum of frequencies.
