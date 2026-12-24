/**
 * Original synthesized soundscape for 《熄灯以前》.
 * No recorded voice, samples, music, or third-party audio is loaded.
 * All sources are oscillators and a locally generated noise buffer.
 */
export class Soundscape {
  constructor() {
    this.ctx = null;
    this.nodes = null;
    this.playing = false;
    this.muted = false;
    this.started = false;
  }

  static isSupported() {
    return Boolean(window.AudioContext || window.webkitAudioContext);
  }

  async ensure() {
    if (!Soundscape.isSupported()) {
      throw new Error('Web Audio is not supported in this browser.');
    }
    if (!this.ctx) this.#build();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  #build() {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.8;

    const monitor = ctx.createGain();
    monitor.gain.value = 0.0001;
    master.connect(monitor);
    monitor.connect(ctx.destination);

    // Locally generated noise bed. Deterministic so every load sounds the same.
    const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 4), ctx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    let seed = 0x2f6e2b1;
    for (let i = 0; i < channel.length; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      channel[i] = ((seed / 4294967296) * 2 - 1) * 0.7;
    }

    const makeLoop = () => {
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      return source;
    };

    // Sea: low-passed noise with slow swells.
    const seaSource = makeLoop();
    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 420;
    seaFilter.Q.value = 0.35;
    const seaGain = ctx.createGain();
    seaGain.gain.value = 0.11;
    seaSource.connect(seaFilter).connect(seaGain).connect(master);
    const seaLfo = ctx.createOscillator();
    seaLfo.type = 'sine';
    seaLfo.frequency.value = 0.068;
    const seaLfoGain = ctx.createGain();
    seaLfoGain.gain.value = 0.045;
    seaLfo.connect(seaLfoGain).connect(seaGain.gain);
    seaSource.start();
    seaLfo.start();

    // Air: a narrow band of noise above the sea.
    const windSource = makeLoop();
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 760;
    windFilter.Q.value = 0.55;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.018;
    windSource.connect(windFilter).connect(windGain).connect(master);
    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.047;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.008;
    windLfo.connect(windLfoGain).connect(windGain.gain);
    windSource.start();
    windLfo.start();

    // Lighthouse machinery: a quiet, slow throb.
    const motor = ctx.createOscillator();
    motor.type = 'sine';
    motor.frequency.value = 49;
    const motorGain = ctx.createGain();
    motorGain.gain.value = 0.010;
    motor.connect(motorGain).connect(master);
    motor.start();

    // Two non-verbal "voiceprints". They never form words.
    const makeTone = (frequencies, type) => {
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      frequencies.forEach((frequency, index) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = frequency;
        const oscGain = ctx.createGain();
        oscGain.gain.value = index === 0 ? 0.6 : 0.25;
        osc.connect(oscGain).connect(gain);
        osc.start();
      });
      gain.connect(master);
      return gain;
    };

    const lanTone = makeTone([659.25, 987.77], 'sine');
    const shenTone = makeTone([146.83, 220], 'triangle');

    // A low signal horn that swells at selected visual thresholds.
    const fog = ctx.createOscillator();
    fog.type = 'sine';
    fog.frequency.value = 87;
    const fogSecond = ctx.createOscillator();
    fogSecond.type = 'triangle';
    fogSecond.frequency.value = 174;
    const fogGain = ctx.createGain();
    fogGain.gain.value = 0.0001;
    const fogSecondGain = ctx.createGain();
    fogSecondGain.gain.value = 0.18;
    fog.connect(fogGain);
    fogSecond.connect(fogSecondGain).connect(fogGain);
    fogGain.connect(master);
    fog.start();
    fogSecond.start();

    this.nodes = {
      master,
      monitor,
      seaGain,
      windGain,
      lanTone,
      shenTone,
      fogGain,
    };
    this.started = true;
  }

  #monitorTarget() {
    return this.playing && !this.muted ? 0.66 : 0.0001;
  }

  #updateMonitor() {
    if (!this.ctx || !this.nodes) return;
    const target = this.#monitorTarget();
    this.nodes.monitor.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.#updateMonitor();
  }

  setPlaying(playing) {
    this.playing = Boolean(playing);
    this.#updateMonitor();
  }

  update(t, activeSpeakers, playing) {
    if (!this.ctx || !this.nodes) return;
    if (this.playing !== Boolean(playing)) this.setPlaying(playing);

    const now = this.ctx.currentTime;
    const lanActive = activeSpeakers.includes('lan');
    const shenActive = activeSpeakers.includes('shen');
    this.nodes.lanTone.gain.setTargetAtTime(lanActive ? 0.017 : 0.0001, now, 0.11);
    this.nodes.shenTone.gain.setTargetAtTime(shenActive ? 0.013 : 0.0001, now, 0.11);

    const hornTimes = [0.7, 47, 103, 178];
    let horn = 0;
    for (const start of hornTimes) {
      if (t >= start && t <= start + 3.2) {
        const p = (t - start) / 3.2;
        horn = Math.max(horn, Math.sin(Math.PI * p) ** 2);
      }
    }
    this.nodes.fogGain.gain.setTargetAtTime(horn * 0.038, now, 0.12);
  }

  blip(speaker) {
    if (!this.ctx || !this.nodes || !this.playing) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = speaker === 'lan' ? 783.99 : 392;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(gain).connect(this.nodes.master);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  createRecordingDestination() {
    if (!this.ctx || !this.nodes) return null;
    const destination = this.ctx.createMediaStreamDestination();
    this.nodes.master.connect(destination);
    return {
      stream: destination.stream,
      dispose: () => {
        try {
          this.nodes.master.disconnect(destination);
        } catch (error) {
          // The destination may already be disconnected during teardown.
        }
        destination.stream.getTracks().forEach((track) => track.stop());
      },
    };
  }
}
