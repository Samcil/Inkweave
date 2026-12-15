---
tags:
  - science/physics
  - formula
  - exam/revision
status: revised
---

# Simple harmonic motion

**Big picture.** Pull almost anything slightly away from a stable equilibrium and it is pushed back with a force proportional to the displacement. The result is a pure sine-wave oscillation whose period does not depend on how big the swing is. Springs, pendulums, vibrating molecules and the bounce of a car on its suspension all behave this way for small displacements.

## The equation

Hooke's law $F = -kx$ with Newton's second law $m\ddot{x} = F$ gives the differential equation

$$
\ddot{x} = -\omega^2 x, \qquad \omega = \sqrt{\frac{k}{m}}
$$

whose general solution is

$$
x(t) = A\cos(\omega t + \varphi), \qquad T = \frac{2\pi}{\omega} = 2\pi\sqrt{\frac{m}{k}}
$$

Check it: differentiating twice with the [[Chain rule]] gives $\ddot{x} = -\omega^2 A\cos(\omega t + \varphi) = -\omega^2 x$.

## The pendulum, via Taylor series

For a pendulum of length $L$ the exact equation is $\ddot\theta = -\dfrac{g}{L}\sin\theta$, which is not SHM. The [[Taylor series]] $\sin\theta = \theta - \theta^3/6 + \cdots$ gives $\sin\theta \approx \theta$ for small angles (the error is under 1% up to about 14°), so

$$
\ddot\theta \approx -\frac{g}{L}\,\theta \quad\Longrightarrow\quad T = 2\pi\sqrt{\frac{L}{g}}
$$

## Worked example

A 1.00 m pendulum with $g = 9.81\ \text{m s}^{-2}$:

$$
T = 2\pi\sqrt{\frac{1.00}{9.81}} = 2\pi \times 0.319 = 2.01\ \text{s}
$$

## Energy

Energy swaps between kinetic and potential but the total is constant: $E = \tfrac12 kA^2 = \tfrac12 m v^2 + \tfrac12 k x^2$, so the speed is greatest at the centre, $v_{\max} = \omega A$.

## Going further

Add damping, $\ddot{x} + 2\gamma\dot{x} + \omega_0^2 x = 0$, and the oscillation decays like $e^{-\gamma t}$ (see [[Exponentials and logarithms]]). Couple many oscillators along a line and you get [[Waves]].
