---
tags:
  - medicine/cardiology
  - exam/revision
  - formula
status: learning
---

# ECG basics

**Big picture.** The electrocardiogram records, from the skin, the voltage changes made as a wave of depolarisation spreads through the heart and then recovers. Each wave on the trace matches an electrical event, and the [[Cardiac cycle]] follows a fraction of a second later.

## The waves

- **P wave:** atrial depolarisation.
- **PR interval:** start of P to start of QRS; the delay at the atrioventricular node.
- **QRS complex:** ventricular depolarisation (atrial repolarisation is hidden inside it).
- **ST segment and T wave:** ventricular repolarisation.
- **QT interval:** start of QRS to end of T; the whole ventricular electrical cycle.

## Reading the paper

At the standard speed of 25 mm s⁻¹ and gain of 10 mm mV⁻¹:

- 1 small square (1 mm) = 0.04 s; 1 large square (5 mm) = 0.20 s.
- 10 mm of height = 1 mV.

| Measure | Usual adult range |
| --- | --- |
| PR interval | 0.12–0.20 s (3–5 small squares) |
| QRS duration | under 0.12 s (3 small squares) |
| Heart rate | 60–100 beats min⁻¹ at rest |

## Heart rate

For a regular rhythm, rate $= 300 / (\text{large squares between R waves})$. For an irregular rhythm, count the QRS complexes on a 10 s strip and multiply by 6.

## Correcting QT for rate (Bazett)

$$
\text{QTc} = \frac{\text{QT}}{\sqrt{\text{RR}}} \qquad (\text{RR in seconds})
$$

**Worked example.** R waves are 4 large squares apart, so the rate is $300/4 = 75$ beats min⁻¹ and $\text{RR} = 0.80$ s. With QT = 0.36 s,

$$
\text{QTc} = \frac{0.36}{\sqrt{0.80}} = \frac{0.36}{0.894} = 0.40\ \text{s}
$$

Bazett over-corrects at fast rates and under-corrects at slow ones; other formulas (Fridericia, Framingham) exist.

## Signals and filtering

An ECG is a repeating signal, so it can be described as a sum of frequencies ([[Fourier series]], [[Waves]]). Diagnostic machines pass roughly 0.05–150 Hz; monitor modes cut the low frequencies harder to steady the baseline, which can distort the ST segment.

Practise on the printed trace in `Handouts/ECG and pharmacokinetics handout.pdf`.

## In my handwriting

Margin notes from the annotated handout (page 5 of the notebook):

![[Lecture notebook#^iw-g8m4o1]]
