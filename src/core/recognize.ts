// Handwriting recognition: what we ask for and how the answer becomes
// Markdown. The model call itself lives in the host (it needs the network);
// this part is pure so the clean-up rules are tested.
export type RecognizeKind = "text" | "math";

export const RECOGNIZE_SYSTEM =
  "You transcribe handwriting from an image of a notebook page excerpt. " +
  "Reply with the transcription only: no preamble, no explanation, no code fences.";

export function recognizePrompt(kind: RecognizeKind): string {
  return kind === "math"
    ? "Transcribe the handwritten mathematics as LaTeX for a display block. Keep the author's steps and line breaks " +
        "(use aligned with \\\\ between lines when there are several). Do not wrap it in $ or $$. " +
        "If a symbol is unclear, choose the reading that makes the mathematics consistent."
    : "Transcribe the handwritten text exactly, keeping line breaks and list structure. Write any mathematics inline as $...$. " +
        "Mark a word you cannot read as [?].";
}

/** Strip wrappers a model sometimes adds despite the prompt. */
export function cleanResult(raw: string, kind: RecognizeKind): string {
  let s = raw.trim();
  const fence = /^```[a-zA-Z]*\n([\s\S]*?)\n```$/.exec(s);
  if (fence) s = fence[1].trim();
  if (kind === "math") {
    const display = /^\$\$([\s\S]*)\$\$$/.exec(s) ?? /^\\\[([\s\S]*)\\\]$/.exec(s);
    if (display) s = display[1].trim();
    else if (/^\$[^$]+\$$/.test(s)) s = s.slice(1, -1).trim();
  }
  return s;
}

/** The Markdown inserted into the note: maths as a display block, text as written. */
export function toMarkdown(text: string, kind: RecognizeKind): string {
  return kind === "math" ? `$$\n${text}\n$$` : text;
}
