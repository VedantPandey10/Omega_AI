export class TTSEngine {
  private synth: SpeechSynthesis;
  private voice: SpeechSynthesisVoice | null = null;
  private rate: number = 1.0;
  private pitch: number = 1.0;

  constructor() {
    this.synth = window.speechSynthesis;
    this.initVoices();
  }

  private initVoices() {
    const loadVoices = () => {
      const voices = this.synth.getVoices();
      // Prefer Google or Microsoft English voices
      this.voice = voices.find(v => v.name.includes("Google") && v.lang.startsWith("en")) || 
                   voices.find(v => v.lang.startsWith("en")) || 
                   voices[0] || null;
    };

    loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = loadVoices;
    }
  }

  public setConfig(rate: number, pitch: number, voiceURI?: string) {
    this.rate = rate;
    this.pitch = pitch;
    if (voiceURI) {
      const voices = this.synth.getVoices();
      const selected = voices.find(v => v.voiceURI === voiceURI);
      if (selected) this.voice = selected;
    }
  }

  public speak(text: string, onEnd?: () => void, onError?: (e: Event) => void) {
    if (this.synth.speaking) {
      this.synth.cancel();
    }
    
    if (text !== '') {
      const utterance = new SpeechSynthesisUtterance(text);
      if (this.voice) utterance.voice = this.voice;
      utterance.rate = this.rate;
      utterance.pitch = this.pitch;
      
      if (onEnd) utterance.onend = onEnd;
      if (onError) utterance.onerror = onError;
      
      this.synth.speak(utterance);
    }
  }

  public stop() {
    this.synth.cancel();
  }
}

export const tts = new TTSEngine();
