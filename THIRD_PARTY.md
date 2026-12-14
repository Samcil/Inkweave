# Offline handwriting recognition

## Attribution

The training data is [UJI Pen Characters (Version 2)](https://doi.org/10.24432/C5FG8S) by F. Prat, M. Castro, D. Llorens, A. Marzal and J. Vilar (2008), published by the [UCI Machine Learning Repository](https://archive.ics.uci.edu/dataset/177/uji+pen+characters+version+2) under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

Inkweave selected ASCII letters and digits, augmented the training strokes, extracted geometric features, fitted a neural network and quantized its weights. The plugin bundles these derived weights in `src/recognition/weights.ts`. No original training samples are distributed. Retain this attribution when redistributing the weights.

## Measurements

The official writer split for these 62 classes includes 4,960 training examples from 40 writers and 2,480 test examples from 20 different writers. Each writer supplied two examples per class. The TypeScript classifier ranked the correct character as follows on the untouched test examples.

| Measure                     | Correct |   Rate |
| --------------------------- | ------: | -----: |
| First choice, exact case    |   1,883 | 75.93% |
| First choice, ignoring case |   2,185 | 88.10% |
| First three, exact case     |   2,337 | 94.23% |
| First five, exact case      |   2,393 | 96.49% |

One cloud Linux run using Node 24.22.3 averaged 0.20 ms per glyph including feature extraction and ranking. Tablet performance may differ. These are measurements for isolated letters and digits with known boundaries. Words, segmentation, cursive, mathematical notation and device accuracy have no such guarantee. Similar shapes such as I, l and 1 remain ambiguous.

## Reproduction

The plugin runs offline. Only maintainers evaluating or retraining the classifier need the archive. On Linux with Node 24, npm, Python 3.12, curl and unzip, start at the repository root.

```sh
npm ci
curl -fsSL 'https://archive.ics.uci.edu/static/public/177/uji+pen+characters+version+2.zip' -o /tmp/uji2.zip
unzip -p /tmp/uji2.zip ujipenchars2.txt | npx tsx scripts/train-features.ts --evaluate
```

To regenerate the weights, use a separate Python environment.

```sh
python3 -m venv /tmp/inkweave-train
/tmp/inkweave-train/bin/python -m pip install numpy==2.3.5 scipy==1.17.0 scikit-learn==1.8.0
/tmp/inkweave-train/bin/python scripts/train.py /tmp/uji2.zip
unzip -p /tmp/uji2.zip ujipenchars2.txt | npx tsx scripts/train-features.ts --evaluate
```

The training script verifies the archive checksum and uses the same TypeScript feature extractor as the plugin. It makes six affine variants of each training sample, learns a 354–128–62 network with one rectified hidden layer and stores signed 8-bit weights with a scale per output unit. Training uses fixed seeds and a 35-epoch budget, so a warning about reaching the iteration limit is expected. Floating-point libraries and CPU differences can affect retraining.
