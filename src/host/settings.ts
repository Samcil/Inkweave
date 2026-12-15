// Settings: validated at the boundary (data.json can be edited or synced
// from an older version), with a small settings tab.
import { PluginSettingTab, Setting, type App } from "obsidian";
import { DEFAULT_INPUT, barrelMode, type InputPrefs } from "../engine/input";
import { validatePrefs } from "../engine/prefs";
import { DEFAULT_PREFS, type EditorPrefs } from "../engine/tools";
import type InkweavePlugin from "./main";
import { PROVIDERS, PROVIDER_IDS, validProvider, type ProviderId } from "../core/providers";
import { DEFAULT_RECOGNITION, readKey, writeKey, type RecognitionSettings } from "./recognizer";

export type Settings = {
  prefs: EditorPrefs;
  input: InputPrefs;
  /** Open notebook files in the ink view automatically. */
  autoOpen: boolean;
  /** How ink is read: keys are not here (they live in secret storage). */
  recognition: RecognitionSettings;
};

export const DEFAULT_SETTINGS: Settings = { prefs: DEFAULT_PREFS, input: DEFAULT_INPUT, autoOpen: true, recognition: DEFAULT_RECOGNITION };

export function validateSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Settings>;
  const i = (r.input ?? {}) as Partial<InputPrefs>;
  const prefs = validatePrefs(r.prefs);
  const input: InputPrefs = {
    fingerDraws: ["auto", "always", "never"].includes(i.fingerDraws as string) ? (i.fingerDraws as InputPrefs["fingerDraws"]) : DEFAULT_INPUT.fingerDraws,
    palmSize: typeof i.palmSize === "number" && i.palmSize >= 20 && i.palmSize <= 200 ? i.palmSize : DEFAULT_INPUT.palmSize,
    tapGestures: typeof i.tapGestures === "boolean" ? i.tapGestures : DEFAULT_INPUT.tapGestures,
    barrel: barrelMode(i.barrel),
    pressure: ["light", "normal", "firm", "off"].includes(i.pressure as string) ? (i.pressure as InputPrefs["pressure"]) : DEFAULT_INPUT.pressure,
  };
  return {
    prefs,
    input,
    autoOpen: typeof r.autoOpen === "boolean" ? r.autoOpen : true,
    recognition: {
      text: (r.recognition as Partial<RecognitionSettings> | undefined)?.text === "ai" ? "ai" : "google",
      ai: validProvider((r.recognition as Partial<RecognitionSettings> | undefined)?.ai),
    },
  };
}

export class InkweaveSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: InkweavePlugin) {
    super(app, plugin);
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    new Setting(containerEl)
      .setName("Open notebooks in the ink view")
      .setDesc("Notes with `inkweave: notebook` in their properties open for writing. Use the view menu to see the Markdown.")
      .addToggle((t) => t.setValue(s.autoOpen).onChange((autoOpen) => this.plugin.updateSettings({ autoOpen })));
    new Setting(containerEl).setName("Pen").setHeading();
    new Setting(containerEl)
      .setName("Side button")
      .setDesc("Hold to erase (as in Samsung Notes): while the pen's side button is held the eraser is your tool; touch down to erase and lift the pen to get your tool back. Tap to keep it: tap the page with the button held (or press it quickly in the air, on pens that report that) to pick up the eraser; the next tap puts it down. On Samsung tablets, turn off Settings → Advanced features → S Pen → Air command → \"Open Air command with Pen button\" first, or Samsung opens its menu instead.")
      .addDropdown((d) =>
        d
          .addOptions({ hold: "Hold or tap for the eraser", none: "Do nothing" })
          .setValue(s.input.barrel)
          .onChange((v) => this.plugin.updateSettings({ input: { ...this.plugin.settings.input, barrel: v as InputPrefs["barrel"] } })),
      );
    new Setting(containerEl)
      .setName("Finger drawing")
      .setDesc("Until a pen is used, fingers draw. After that, fingers scroll and zoom.")
      .addDropdown((d) =>
        d
          .addOptions({ auto: "Until a pen is used", always: "Always", never: "Never" })
          .setValue(s.input.fingerDraws)
          .onChange((v) => this.plugin.updateSettings({ input: { ...this.plugin.settings.input, fingerDraws: v as InputPrefs["fingerDraws"] } })),
      );
    new Setting(containerEl)
      .setName("Pen pressure")
      .setDesc("How hard you write. Light makes a soft touch draw full lines; Off draws every stroke at its set width. Only new ink changes.")
      .addDropdown((d) =>
        d
          .addOptions({ light: "Light touch", normal: "Normal", firm: "Firm", off: "Off (even width)" })
          .setValue(s.input.pressure)
          .onChange((v) => this.plugin.updateSettings({ input: { ...this.plugin.settings.input, pressure: v as InputPrefs["pressure"] } })),
      );
    new Setting(containerEl)
      .setName("Tap gestures")
      .setDesc("Two-finger tap to undo, three-finger tap to redo.")
      .addToggle((t) =>
        t.setValue(s.input.tapGestures).onChange((tapGestures) => this.plugin.updateSettings({ input: { ...this.plugin.settings.input, tapGestures } })),
      );
    new Setting(containerEl)
      .setName("Palm size")
      .setDesc("Touches wider than this many pixels are ignored as a resting palm.")
      .addSlider((sl) =>
        sl
          .setLimits(20, 120, 2)
          .setValue(s.input.palmSize)
          .setDynamicTooltip()
          .onChange((palmSize) => this.plugin.updateSettings({ input: { ...this.plugin.settings.input, palmSize } })),
      );
    new Setting(containerEl).setName("Handwriting recognition").setHeading();
    const rec = s.recognition;
    const setRec = (r: Partial<RecognitionSettings>) => this.plugin.updateSettings({ recognition: { ...this.plugin.settings.recognition, ...r } });
    const setAi = (a: Partial<RecognitionSettings["ai"]>) => setRec({ ai: { ...this.plugin.settings.recognition.ai, ...a } });
    new Setting(containerEl)
      .setName("Handwriting to text")
      .setDesc(
        "Free needs no key: the selected strokes (their coordinates, not a picture) go to Google's handwriting service, the one behind its handwriting keyboards, and the words come back. " +
          "It needs an internet connection. Or read text with your AI provider below.",
      )
      .addDropdown((d) =>
        d
          .addOptions({ google: "Free (Google handwriting, no key)", ai: "My AI provider" })
          .setValue(rec.text)
          .onChange((v) => setRec({ text: v as RecognitionSettings["text"] })),
      );
    const ai = rec.ai;
    new Setting(containerEl)
      .setName("AI provider")
      .setDesc("Reads ink as LaTeX ('To LaTeX'), and as text if chosen above. Only the selected ink is sent, as a picture, billed to your key.")
      .addDropdown((d) =>
        d
          .addOptions(Object.fromEntries(PROVIDER_IDS.map((p) => [p, PROVIDERS[p].label])))
          .setValue(ai.provider)
          .onChange((v) => {
            setAi({ provider: v as ProviderId, model: "", baseUrl: "" });
            this.display();
          }),
      );
    const meta = PROVIDERS[ai.provider];
    new Setting(containerEl)
      .setName("Model")
      .setDesc(meta.model ? `Leave empty for ${meta.model}.` : "The model name your provider lists, one that can read images.")
      .addText((t) => t.setPlaceholder(meta.model || "model name").setValue(ai.model).onChange((model) => setAi({ model })));
    if (ai.provider !== "anthropic")
      new Setting(containerEl)
        .setName("Address")
        .setDesc(ai.provider === "openai" ? "Leave empty for OpenAI. For others give their API base, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1 for Ollama." : "Leave empty for Google's.")
        .addText((t) => t.setPlaceholder(meta.baseUrl).setValue(ai.baseUrl).onChange((baseUrl) => setAi({ baseUrl })));
    new Setting(containerEl)
      .setName(`${meta.label.split(" (")[0]} API key`)
      .setDesc(
        (meta.keyOptional ? "Optional for a local server. " : "") +
          "Stored in Obsidian's secret storage (or on this device only on older Obsidian), never in the synced settings file.",
      )
      .addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.autocomplete = "off";
        t.setPlaceholder(meta.keyHint)
          .setValue(readKey(this.app, ai.provider))
          .onChange((v) => writeKey(this.app, v, ai.provider));
      });
    new Setting(containerEl)
      .setName("Pen probe")
      .setDesc("See exactly what your tablet reports for pressure, hover and the side button.")
      .addButton((b) => b.setButtonText("Open probe").onClick(() => this.plugin.openProbe()));
  }
}
