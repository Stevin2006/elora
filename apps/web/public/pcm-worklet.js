// Microphone to PCM16 mono 16 kHz in 40 ms frames, averaging input samples when the device runs faster.
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.at = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(640); this.len = 0; }
  process([input]) {
    const mono = input[0];
    if (!mono) return true;
    for (const s of mono) {
      this.sum += s; this.n++; this.at++;
      if (this.at >= this.step) {
        this.at -= this.step;
        const v = Math.max(-1, Math.min(1, this.sum / this.n));
        this.out[this.len++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        this.sum = 0; this.n = 0;
        if (this.len === 640) { this.port.postMessage(this.out.buffer, [this.out.buffer]); this.out = new Int16Array(640); this.len = 0; }
      }
    }
    return true;
  }
}
registerProcessor("pcm-capture", PcmCapture);
