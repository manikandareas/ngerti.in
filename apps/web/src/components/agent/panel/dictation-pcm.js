// WebKitGTK can supply a microphone without an installed MediaRecorder encoder.
// Average samples into 16 kHz mono PCM so a ten-minute take stays below 20 MB.
class DictationProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Int16Array(2048)
    this.used = 0
    this.partial = 0
    this.count = 0
    this.phase = 0
    this.finished = false
    this.port.onmessage = () => {
      this.finished = true
      this.flush()
      this.port.postMessage(null)
    }
  }

  flush() {
    if (!this.used) return
    const data = this.samples.slice(0, this.used).buffer
    this.port.postMessage(data, [data])
    this.used = 0
  }

  process(inputs) {
    if (this.finished) return false
    const input = inputs[0]?.[0]
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.partial += input[i]
      this.count++
      this.phase += 16000
      if (this.phase < sampleRate) continue
      this.phase -= sampleRate
      this.samples[this.used++] = Math.max(
        -32768,
        Math.min(32767, (this.partial / this.count) * 32768),
      )
      this.partial = this.count = 0
      if (this.used === this.samples.length) this.flush()
    }
    return true
  }
}

registerProcessor('dictation-pcm', DictationProcessor)
