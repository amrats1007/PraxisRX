// The audio graph runs at the WAV sample rate and mixes the input to one channel.
class MessageAudioProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions: { maxSamples } }) {
    super();
    this.pcm = new DataView(new ArrayBuffer(maxSamples * 2));
    this.samples = 0;
    this.port.onmessage = () => this.finish();
  }

  finish() {
    if (!this.pcm) return;
    const buffer = this.pcm.buffer;
    this.pcm = null;
    this.port.postMessage({ buffer, bytes: this.samples * 2 }, [buffer]);
  }

  process(inputs) {
    if (!this.pcm) return false;
    const channel = inputs[0][0];
    if (!channel) return true;
    const count = Math.min(
      channel.length,
      this.pcm.byteLength / 2 - this.samples,
    );
    for (let i = 0; i < count; i++) {
      const sample = Math.max(-1, Math.min(1, channel[i]));
      this.pcm.setInt16(
        (this.samples + i) * 2,
        sample * (sample < 0 ? 32768 : 32767),
        true,
      );
    }
    this.samples += count;
    if (this.samples * 2 === this.pcm.byteLength) this.finish();
    // Leave the output silent so the mic is never monitored through the speakers.
    return true;
  }
}

registerProcessor("message-audio", MessageAudioProcessor);
