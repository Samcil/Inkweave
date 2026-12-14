import { alphabet, features, Glyph } from "./features";
import { layers } from "./weights";

function unpack() {
  return layers.map(({ weights, scale, bias }) => {
    const bytes = atob(weights);
    const codes = new Int8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) codes[i] = bytes.charCodeAt(i);
    return { codes, scale, bias };
  });
}
let network: ReturnType<typeof unpack> | undefined;

// Return relative softmax scores for reranking. These are not calibrated
// confidence estimates and assume the input contains one letter or digit.
export function rank(strokes: Glyph) {
  const vector = features(strokes);
  if (!vector) return [];
  let input = vector;
  const model = (network ??= unpack());
  for (let i = 0; i < model.length; i++) {
    const { codes, scale, bias } = model[i];
    const output = new Float32Array(bias.length);
    let k = 0;
    for (let j = 0; j < output.length; j++) {
      let sum = 0;
      for (let m = 0; m < input.length; m++) sum += input[m] * codes[k++];
      const value = sum * scale[j] + bias[j];
      output[j] = i === 0 ? Math.max(0, value) : value;
    }
    input = output;
  }
  const max = Math.max(...input);
  const scores = Array.from(input, (s) => Math.exp(s - max));
  const total = scores.reduce((a, b) => a + b, 0);
  return scores
    .map((s, i) => ({ label: alphabet[i], probability: s / total }))
    .sort((a, b) => b.probability - a.probability);
}

export function classify(strokes: Glyph): string[] {
  return rank(strokes).map((r) => r.label);
}
