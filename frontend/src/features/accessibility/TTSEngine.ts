export class TTSEngine {
  private synth: SpeechSynthesis | null = null;
  private voice: SpeechSynthesisVoice | null = null;
  private rate: number = 1.0;
  private pitch: number = 1.0;
  private volume: number = 1.0;
  private enabled: boolean = true;
  private lastText: string = "";

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this.synth = window.speechSynthesis;
      this.initVoices();
    }
  }

  private initVoices() {
    if (!this.synth) return;
    const loadVoices = () => {
      const voices = this.synth?.getVoices() || [];
      this.voice =
        voices.find((v) => v.name.includes("Google") && v.lang.startsWith("en")) ||
        voices.find((v) => v.lang.startsWith("en")) ||
        voices[0] ||
        null;
    };

    loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = loadVoices;
    }
  }

  public getVoices(): SpeechSynthesisVoice[] {
    return this.synth ? this.synth.getVoices() : [];
  }

  public setConfig(rate: number, pitch: number, voiceURI?: string, volume?: number, enabled?: boolean) {
    this.rate = Math.max(0.5, Math.min(2.0, rate));
    this.pitch = Math.max(0.5, Math.min(2.0, pitch));
    if (typeof volume === "number") {
      this.volume = Math.max(0, Math.min(1, volume));
    }
    if (typeof enabled === "boolean") {
      this.enabled = enabled;
    }
    if (voiceURI && voiceURI !== "default" && this.synth) {
      const selected = this.synth.getVoices().find((v) => v.voiceURI === voiceURI);
      if (selected) this.voice = selected;
    }
  }

  public speak(text: string, onEnd?: () => void, onError?: (e: Event) => void) {
    if (!this.synth || !this.enabled || !text.trim()) return;
    if (this.synth.speaking) {
      this.synth.cancel();
    }
    this.lastText = text;
    const utterance = new SpeechSynthesisUtterance(text);
    if (this.voice) utterance.voice = this.voice;
    utterance.rate = this.rate;
    utterance.pitch = this.pitch;
    utterance.volume = this.volume;
    if (onEnd) utterance.onend = onEnd;
    if (onError) utterance.onerror = onError;
    this.synth.speak(utterance);
  }

  public repeat() {
    if (this.lastText) {
      this.speak(this.lastText);
    }
  }

  public stop() {
    this.synth?.cancel();
  }
}

export const tts = new TTSEngine();
