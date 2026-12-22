// Audio processors used while recording.
//  - pcm-source: plays raw 32-bit float stereo PCM (48 kHz) that arrives in messages (the one-app capture).
//  - leveler:    keeps the loudness steady (slow auto-gain towards a fixed level), so quiet and loud
//                parts of a song, and different songs, end up at the same volume for a video.
class PcmSource extends AudioWorkletProcessor {
  constructor() {
    super();
    this.q = []; this.off = 0; this.avail = 0; this.playing = false;
    this.port.onmessage = (e) => {
      const u = e.data; if (!u || !u.byteLength) return;
      const f = new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength - (u.byteLength % 8)));
      this.q.push(f); this.avail += f.length / 2;
      if (this.avail > 24000) { while (this.avail > 2400 && this.q.length > 1) { this.avail -= (this.q[0].length - this.off) / 2; this.q.shift(); this.off = 0; } }   // fell behind: skip ahead
    };
  }
  process(_i, outputs) {
    const o = outputs[0], L = o[0], R = o[1] || o[0], n = L.length;
    if (!this.playing && this.avail >= 960) this.playing = true;
    for (let i = 0; i < n; i++) {
      if (this.playing && this.q.length) {
        const f = this.q[0]; L[i] = f[this.off]; R[i] = f[this.off + 1]; this.off += 2; this.avail--;
        if (this.off >= f.length) { this.q.shift(); this.off = 0; }
      } else { L[i] = 0; R[i] = 0; this.playing = false; }
    }
    return true;
  }
}
registerProcessor('pcm-source', PcmSource);

class Leveler extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const o = (opts && opts.processorOptions) || {};
    this.target = Math.pow(10, (o.targetDb ?? -14) / 10);   // mean-square target
    this.ms = this.target; this.gain = 1;
    this.dt = 128 / sampleRate;
    this.aUp = 1 - Math.exp(-this.dt / 0.2); this.aDown = 1 - Math.exp(-this.dt / 0.7);
    this.gDown = 1 - Math.exp(-this.dt / 0.1); this.gUp = 1 - Math.exp(-this.dt / 0.7);
    this.warm = Math.round(1.5 / this.dt);   // settle quickly in the first moments of a recording
    this.wUp = 1 - Math.exp(-this.dt / 0.12);
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || !inp.length) return true;
    const n = inp[0].length; let sum = 0;
    for (let c = 0; c < inp.length; c++) for (let i = 0; i < n; i++) sum += inp[c][i] * inp[c][i];
    const blk = sum / (n * inp.length);
    this.ms += (blk - this.ms) * (blk > this.ms ? this.aUp : this.aDown);
    let g = this.gain;
    if (this.ms > 1e-6) {                                    // louder than about -60 dBFS: adjust; otherwise hold (don't boost noise)
      const want = Math.min(12, Math.max(0.2, Math.sqrt(this.target / this.ms)));
      g += (want - g) * (want < g ? this.gDown : (this.warm > 0 ? this.wUp : this.gUp));
      if (this.warm > 0) this.warm--;
    }
    const g0 = this.gain; this.gain = g;
    for (let c = 0; c < out.length; c++) {
      const a = inp[c] || inp[0], b = out[c];
      for (let i = 0; i < n; i++) b[i] = a[i] * (g0 + (g - g0) * (i / n));
    }
    return true;
  }
}
registerProcessor('leveler', Leveler);
