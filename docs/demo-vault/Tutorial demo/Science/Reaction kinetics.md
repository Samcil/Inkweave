---
tags:
  - science/chemistry
  - formula
  - exam/revision
status: revised
---

# Reaction kinetics

**Big picture.** Thermodynamics says whether a reaction *can* happen; kinetics says how *fast*. The rate usually depends on concentration in a simple way, and the commonest case, first order, is the same mathematics as drug elimination in [[Pharmacokinetics]].

## Rate laws

For $\text{A} \to \text{products}$, $\text{rate} = -\dfrac{d[\text{A}]}{dt} = k[\text{A}]^n$, where $n$ (the order) is found by experiment, not from the equation.

| Order | Rate | Integrated form | Half-life |
| --- | --- | --- | --- |
| 0 | $k$ | $[\text{A}] = [\text{A}]_0 - kt$ | $[\text{A}]_0 / 2k$ |
| 1 | $k[\text{A}]$ | $[\text{A}] = [\text{A}]_0\,e^{-kt}$ | $\ln 2 / k$ |
| 2 | $k[\text{A}]^2$ | $\dfrac{1}{[\text{A}]} = \dfrac{1}{[\text{A}]_0} + kt$ | $1 / k[\text{A}]_0$ |

## Deriving first order

Separate the variables and integrate:

$$
\int_{[\text{A}]_0}^{[\text{A}]} \frac{d[\text{A}]}{[\text{A}]} = -k\int_0^t dt
\quad\Longrightarrow\quad
\ln\frac{[\text{A}]}{[\text{A}]_0} = -kt
$$

So a plot of $\ln[\text{A}]$ against $t$ is a straight line of gradient $-k$, and the half-life is constant (see [[Exponentials and logarithms]]).

## Worked example

A first-order reaction has $k = 0.0231\ \text{min}^{-1}$. Then

$$
t_{1/2} = \frac{0.693}{0.0231} = 30.0\ \text{min}
$$

After 90 min (three half-lives) the fraction left is $(\tfrac12)^3 = \tfrac18$, or 12.5%.

## Temperature: the Arrhenius equation

$$
k = A\,e^{-E_a/RT}
$$

with $R$ from the [[Ideal gas law]]. Plotting $\ln k$ against $1/T$ gives a line of gradient $-E_a/R$.

## Going further

Enzymes saturate: at high substrate concentration the rate tends to a maximum and becomes zero order (Michaelis–Menten). The same happens to alcohol and, at high doses, phenytoin in the body: see [[Pharmacokinetics]]. The equilibrium constant links to [[Entropy]] through $\Delta G^\circ = -RT\ln K$.
