---
tags:
  - medicine/pharmacology
  - formula
  - exam/revision
status: learning
---

# Pharmacokinetics

**Big picture.** Pharmacokinetics is what the body does to a drug: absorption, distribution, metabolism and excretion. For most drugs at normal doses, elimination is **first order**: a constant *fraction* is removed per unit time, exactly like a first-order reaction in [[Reaction kinetics]]. Two numbers, volume of distribution and clearance, then predict the whole concentration curve.

## One-compartment model after an IV bolus

$$
C(t) = C_0\,e^{-kt}, \qquad C_0 = \frac{\text{Dose}}{V_d}, \qquad k = \frac{CL}{V_d}
$$

$$
t_{1/2} = \frac{\ln 2}{k} = \frac{0.693\,V_d}{CL}
$$

- $V_d$ (volume of distribution): the volume that would hold the whole dose at the plasma concentration. It is apparent, not anatomical, and can exceed body volume for drugs that bind to tissue.
- $CL$ (clearance): the volume of plasma cleared of drug per unit time. Total clearance is the sum of renal, hepatic and other routes (see [[Renal clearance]]).

The half-life follows from [[Exponentials and logarithms]]; notice it depends on *both* $V_d$ and $CL$.

## Area under the curve

Integrating the curve:

$$
\text{AUC} = \int_0^\infty C_0 e^{-kt}\,dt = \frac{C_0}{k} = \frac{\text{Dose}}{CL}
$$

and with [[Integration by parts]] the mean residence time is $1/k$.

## Worked example

A drug has $V_d = 40$ L and $CL = 4$ L h⁻¹. Then $k = 4/40 = 0.1$ h⁻¹ and $t_{1/2} = 0.693/0.1 = 6.9$ h. A 400 mg IV bolus gives $C_0 = 400/40 = 10$ mg L⁻¹, falling to $10e^{-1.2} = 3.0$ mg L⁻¹ after 12 h.

## Dosing to a target

- Steady state is reached after about 4–5 half-lives (94–97%), whatever the dose.
- Maintenance dose rate $= CL \times C_{ss}$; loading dose $= V_d \times C_{ss}$ (divide each by the bioavailability $F$ for oral doses).

## When it is not first order

When elimination enzymes saturate, the rate becomes constant (zero order): ethanol at most drinking levels, and phenytoin and high-dose aspirin near or above the usual range. Small dose increases can then cause large rises in concentration.

## In my handwriting

The same model, written out in the lecture (page 4 of the notebook):

![[Lecture notebook#^iw-l3h4d3]]
