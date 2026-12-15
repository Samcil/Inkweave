---
tags:
  - science/chemistry
  - science/physics
  - formula
status: learning
---

# Entropy

**Big picture.** Heat flows from hot to cold, gases spread out and ice melts in a warm room, never the reverse on their own. Entropy counts how many microscopic arrangements are consistent with what we see; processes go in the direction that increases the total, because that outcome is overwhelmingly more likely.

## Two definitions that agree

Statistical (Boltzmann), with $W$ the number of microstates:

$$
S = k_B \ln W
$$

Thermodynamic (Clausius), for heat added reversibly at temperature $T$:

$$
\Delta S = \frac{q_{\text{rev}}}{T}
$$

**Second law:** the entropy of an isolated system never decreases, $\Delta S_{\text{universe}} \ge 0$.

## Worked example

One mole of ideal gas expands isothermally to twice its volume. With the [[Ideal gas law]] and $\Delta S = nR\ln(V_2/V_1)$:

$$
\Delta S = 1 \times 8.314 \times \ln 2 = 5.76\ \text{J K}^{-1}
$$

The logarithm (see [[Exponentials and logarithms]]) appears because doubling the volume doubles the positions open to *each* molecule, multiplying $W$ by $2^{N_A}$.

## Gibbs energy: the chemist's version

At constant temperature and pressure a reaction is spontaneous when

$$
\Delta G = \Delta H - T\Delta S < 0
$$

and the standard change fixes the equilibrium constant, $\Delta G^\circ = -RT\ln K$. Spontaneous does not mean fast: that is [[Reaction kinetics]].

## Going further

Living things keep low internal entropy by exporting heat and waste; ATP hydrolysis ($\Delta G \approx -50$ kJ mol⁻¹ under cellular conditions) drives otherwise unfavourable reactions such as pumping ions against their gradients.
