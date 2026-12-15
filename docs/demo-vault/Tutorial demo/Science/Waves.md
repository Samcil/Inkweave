---
tags:
  - science/physics
  - formula
  - exam/revision
status: learning
---

# Waves

**Big picture.** A wave carries energy from place to place without carrying the material with it. Each point of the medium does [[Simple harmonic motion]]; the wave is the pattern of those oscillations, shifted in time from one point to the next.

## Travelling waves

$$
y(x, t) = A\sin(kx - \omega t), \qquad k = \frac{2\pi}{\lambda}, \quad \omega = 2\pi f
$$

$$
v = f\lambda = \frac{\omega}{k}
$$

All of these satisfy the wave equation

$$
\frac{\partial^2 y}{\partial t^2} = v^2\,\frac{\partial^2 y}{\partial x^2}
$$

## Superposition and standing waves

The wave equation is linear, so waves add. Two equal waves travelling in opposite directions make a standing wave, $y = 2A\sin(kx)\cos(\omega t)$, with fixed nodes. On a string of length $L$ fixed at both ends only whole numbers of half-wavelengths fit:

$$
\lambda_n = \frac{2L}{n}, \qquad f_n = \frac{n\,v}{2L}, \quad n = 1, 2, 3, \dots
$$

These harmonics are exactly the terms of a [[Fourier series]]: any shape you pluck is a sum of them, and the mix of harmonics is what makes a violin sound different from a flute.

## Worked example

A string 0.65 m long carries waves at $v = 286\ \text{m s}^{-1}$. The fundamental is

$$
f_1 = \frac{286}{2 \times 0.65} = 220\ \text{Hz}
$$

and the next harmonics are 440 Hz and 660 Hz.

## Connections

- Pressure waves in arteries follow each heartbeat: see [[Cardiac cycle]].
- An [[ECG basics|ECG]] is a periodic electrical signal, so it can be analysed and filtered harmonic by harmonic.
