---
tags:
  - medicine/physiology
  - formula
  - exam/revision
status: learning
---

# Acid–base balance

**Big picture.** Enzymes work only in a narrow pH range, so the body holds arterial pH near 7.40. The main buffer is bicarbonate and carbon dioxide; the lungs set $P_{\text{CO}_2}$ within minutes and the kidneys set bicarbonate over days. Reading a blood gas is working out which one has moved first.

## Henderson–Hasselbalch

For any weak acid $\text{HA} \rightleftharpoons \text{H}^+ + \text{A}^-$, taking $\log_{10}$ of the equilibrium constant (see [[Exponentials and logarithms]]) gives

$$
\text{pH} = \text{p}K_a + \log_{10}\frac{[\text{A}^-]}{[\text{HA}]}
$$

For the bicarbonate buffer, the acid is dissolved CO₂, which by Henry's law is proportional to its partial pressure (see [[Ideal gas law]]):

$$
\text{pH} = 6.1 + \log_{10}\frac{[\text{HCO}_3^-]}{0.23 \times P_{\text{CO}_2}}
\qquad (\text{HCO}_3^- \text{ in mmol L}^{-1},\ P_{\text{CO}_2} \text{ in kPa})
$$

(With $P_{\text{CO}_2}$ in mmHg the factor is 0.03.)

## Worked examples

**Normal.** $[\text{HCO}_3^-] = 24$ mmol L⁻¹, $P_{\text{CO}_2} = 5.3$ kPa:

$$
\text{pH} = 6.1 + \log_{10}\frac{24}{1.22} = 6.1 + \log_{10}19.7 = 6.1 + 1.29 = 7.39
$$

**Acute CO₂ retention.** $P_{\text{CO}_2} = 8.0$ kPa with bicarbonate still 24 mmol L⁻¹:

$$
\text{pH} = 6.1 + \log_{10}\frac{24}{1.84} = 6.1 + 1.12 = 7.22
$$

an uncompensated respiratory acidosis. Over days the kidneys retain bicarbonate and pull the pH back towards normal.

## Reading a blood gas

Typical adult arterial ranges: pH 7.35–7.45, $P_{\text{a}}\text{CO}_2$ 4.7–6.0 kPa, bicarbonate 22–26 mmol L⁻¹ (check the local laboratory).

| Primary disturbance | pH | Primary change | Compensation |
| --- | --- | --- | --- |
| Respiratory acidosis | ↓ | $P_{\text{CO}_2}$ ↑ | HCO₃⁻ ↑ (kidneys, days) |
| Respiratory alkalosis | ↑ | $P_{\text{CO}_2}$ ↓ | HCO₃⁻ ↓ (kidneys, days) |
| Metabolic acidosis | ↓ | HCO₃⁻ ↓ | $P_{\text{CO}_2}$ ↓ (breathing, minutes) |
| Metabolic alkalosis | ↑ | HCO₃⁻ ↑ | $P_{\text{CO}_2}$ ↑ (limited) |

In a metabolic acidosis, the anion gap $= [\text{Na}^+] - ([\text{Cl}^-] + [\text{HCO}_3^-])$ separates added acid (raised gap, e.g. lactate, ketones) from bicarbonate loss (normal gap). Reference ranges vary by laboratory.

## Connections

The kidney side of the story (acid excretion, bicarbonate reclaim) is in [[Renal clearance]].
