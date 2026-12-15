---
tags:
  - maths/functions
  - formula
  - exam/revision
status: revised
---

# Exponentials and logarithms

**Big picture.** Whenever something changes at a rate proportional to how much of it there is, you get an exponential: compound interest, bacterial growth, radioactive decay, first-order reactions and drug elimination. Logarithms undo exponentials and turn multiplication into addition, which is why pH and decibels use them.

## Key facts

$$
\frac{d}{dx}e^{x} = e^{x}, \qquad \frac{d}{dx}\ln x = \frac{1}{x}, \qquad \ln(ab) = \ln a + \ln b, \qquad \log_{10} x = \frac{\ln x}{\ln 10}
$$

## Exponential decay

The differential equation $\dfrac{dy}{dt} = -k y$ (with $k > 0$) has solution

$$
y(t) = y_0\,e^{-kt}
$$

Separate the variables: $\int \frac{dy}{y} = -k\int dt$, so $\ln y = -kt + c$. Differentiating back uses the [[Chain rule]].

**Half-life.** Set $y = y_0/2$: $e^{-kt_{1/2}} = \tfrac12$, so

$$
t_{1/2} = \frac{\ln 2}{k} \approx \frac{0.693}{k}
$$

It does not depend on $y_0$: every half-life halves what is left, whatever the starting amount.

## Worked example

A drug is eliminated with $k = 0.1\ \text{h}^{-1}$. Then $t_{1/2} = 0.693/0.1 = 6.9$ h, and after 24 h the fraction left is $e^{-2.4} \approx 0.091$, about 9%.

Taking logs makes the curve a straight line, $\ln y = \ln y_0 - kt$, so the gradient of a semi-log plot gives $k$. Used in [[Reaction kinetics]], [[Pharmacokinetics]] and the $\log_{10}$ of [[Acid-base balance]]; the series $e^x = \sum x^n/n!$ is in [[Taylor series]].
