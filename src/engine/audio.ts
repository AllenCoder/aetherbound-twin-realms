import { BiomeId } from './types';

interface BiomeMusicProfile {
  scale: number[];
  bassRoot: number;
  tempoMs: number;
  padType: OscillatorType;
  leadType: OscillatorType;
  filterFreq: number;
}

const BIOME_PROFILES: Record<BiomeId | 'boss' | 'title', BiomeMusicProfile> = {
  title: {
    scale: [220, 261.63, 293.66, 329.63, 392.0, 440, 523.25, 659.25],
    bassRoot: 110,
    tempoMs: 520,
    padType: 'triangle',
    leadType: 'sine',
    filterFreq: 1400,
  },
  sanctum: {
    scale: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25],
    bassRoot: 130.81,
    tempoMs: 540,
    padType: 'sine',
    leadType: 'triangle',
    filterFreq: 1500,
  },
  glade: {
    scale: [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99],
    bassRoot: 146.83,
    tempoMs: 460,
    padType: 'triangle',
    leadType: 'sine',
    filterFreq: 1700,
  },
  sunken: {
    scale: [220.0, 246.94, 261.63, 329.63, 392.0, 440.0, 493.88, 587.33],
    bassRoot: 110.0,
    tempoMs: 580,
    padType: 'sine',
    leadType: 'sine',
    filterFreq: 1100,
  },
  ember: {
    scale: [196.0, 207.65, 246.94, 261.63, 293.66, 329.63, 392.0, 440.0],
    bassRoot: 98.0,
    tempoMs: 360,
    padType: 'sawtooth',
    leadType: 'triangle',
    filterFreq: 950,
  },
  astral: {
    scale: [246.94, 293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 739.99],
    bassRoot: 123.47,
    tempoMs: 440,
    padType: 'triangle',
    leadType: 'sine',
    filterFreq: 1900,
  },
  boss: {
    scale: [146.83, 164.81, 174.61, 220.0, 233.08, 293.66, 329.63, 349.23],
    bassRoot: 73.42,
    tempoMs: 240,
    padType: 'sawtooth',
    leadType: 'sawtooth',
    filterFreq: 1650,
  },
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicInterval: number | null = null;
  private stepIdx = 0;
  private currentTheme: BiomeId | 'boss' | 'title' = 'title';
  public muted = false;
  public masterVolume = 0.68;
  public musicVolume = 0.42;
  public sfxVolume = 0.78;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
      this.musicGain.gain.value = this.musicVolume;
      this.sfxGain.gain.value = this.sfxVolume;

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer();
      this.startMusicLoop();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = this.ctx.sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.05);
    }
  }

  setTheme(theme: BiomeId | 'boss' | 'title'): void {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;
    this.stepIdx = 0;
    if (this.ctx) {
      this.startMusicLoop();
    }
  }

  private startMusicLoop(): void {
    if (this.musicInterval !== null) {
      window.clearInterval(this.musicInterval);
    }
    const profile = BIOME_PROFILES[this.currentTheme];
    this.musicInterval = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.muted || this.ctx.state !== 'running') return;
      this.playMusicBeat(profile);
    }, profile.tempoMs);
  }

  private playMusicBeat(profile: BiomeMusicProfile): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const step = this.stepIdx++;
    const isBoss = this.currentTheme === 'boss';

    // Warm harmonic pad every 4 beats
    if (step % 4 === 0) {
      const chordOffsets = [0, 2, 4];
      const rootShift = (Math.floor(step / 8) % 4) === 2 ? 1 : 0;
      for (const offset of chordOffsets) {
        const freq = profile.scale[(offset + rootShift) % profile.scale.length] * 0.5;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = profile.padType;
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(profile.filterFreq * 0.7, now);

        const dur = (profile.tempoMs / 1000) * 4.2;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(isBoss ? 0.045 : 0.036, now + 0.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + dur + 0.05);
      }
    }

    // Bass pulse on beat 0 & 2 (or every beat in boss mode)
    if (step % 2 === 0 || isBoss) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const bassNotes = [1, 1, 1.125, 0.889];
      const mult = bassNotes[Math.floor(step / 4) % bassNotes.length];
      osc.type = isBoss ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(profile.bassRoot * mult, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isBoss ? 420 : 280, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(isBoss ? 0.11 : 0.075, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (isBoss ? 0.22 : 0.48));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.52);
    }

    // Ethereal melodic arpeggio motif
    const pattern = isBoss
      ? [0, 3, 4, 2, 5, 4, 7, 3]
      : [0, 2, 4, 5, 4, 7, 5, 2, 3, 5, 6, 4, 2, 1, 4, 0];
    if (isBoss || step % 2 === 1 || Math.random() < 0.65) {
      const idx = pattern[step % pattern.length];
      const freq = profile.scale[idx % profile.scale.length];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = profile.leadType;
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(profile.filterFreq, now);

      const dur = (profile.tempoMs / 1000) * (isBoss ? 0.9 : 1.8);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(isBoss ? 0.055 : 0.045, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
  }

  playSlash(comboStep = 0): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const pitch = 1 + comboStep * 0.16;

    // Whoosh noise
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900 * pitch, now);
      filter.frequency.exponentialRampToValueAtTime(280 * pitch, now + 0.14);
      filter.Q.value = 1.6;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.17);
    }

    // Metallic solar blade ring
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(190 * pitch, now + 0.13);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playStarCast(comboStep = 0): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = 660 + comboStep * 130;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 0.7, now + 0.18);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playHit(crit = false): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = crit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(crit ? 260 : 170, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + (crit ? 0.16 : 0.1));
    gain.gain.setValueAtTime(crit ? 0.32 : 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (crit ? 0.17 : 0.11));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);

    if (crit) {
      this.playTone(980, 1480, 0.14, 0.12, 'sine');
    }
  }

  playDash(): void {
    if (!this.ctx || !this.sfxGain || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.14);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.16);
  }

  playParry(): void {
    this.playTone(720, 1440, 0.22, 0.2, 'triangle');
    this.playTone(1080, 2160, 0.28, 0.14, 'sine');
  }

  playFrostNova(): void {
    this.playTone(880, 220, 0.32, 0.22, 'triangle');
    this.playTone(1320, 1760, 0.25, 0.12, 'sine');
  }

  playSynergyBurst(): void {
    this.playTone(180, 62, 0.42, 0.34, 'sawtooth');
    this.playTone(523.25, 1046.5, 0.38, 0.18, 'triangle');
    this.playTone(659.25, 1318.5, 0.42, 0.14, 'sine');
  }

  playUltimate(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
    notes.forEach((f, idx) => {
      setTimeout(() => {
        this.playTone(f, f * 1.5, 0.65, 0.16, 'triangle');
      }, idx * 55);
    });
    this.playTone(110, 42, 0.9, 0.38, 'sawtooth');
  }

  playPuzzleSolved(): void {
    const chord = [440, 554.37, 659.25, 880];
    chord.forEach((f, i) => {
      setTimeout(() => this.playTone(f, f, 0.45, 0.14, 'sine'), i * 85);
    });
  }

  playChestOpen(): void {
    const fanfare = [523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((f, i) => {
      setTimeout(() => this.playTone(f, f * 1.02, 0.36, 0.16, 'triangle'), i * 75);
    });
  }

  playUiClick(confirm = true): void {
    this.playTone(confirm ? 620 : 420, confirm ? 860 : 320, 0.08, 0.1, 'sine');
  }

  playDamagePlayer(): void {
    this.playTone(150, 58, 0.24, 0.28, 'sawtooth');
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    type: OscillatorType
  ): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (startFreq !== endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}
