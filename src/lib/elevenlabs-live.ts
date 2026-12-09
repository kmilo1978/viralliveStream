export type ElevenLabsLiveState =
  | "stopped"
  | "listening"
  | "transforming"
  | "speaking"
  | "error";

export interface ElevenLabsLiveOptions {
  voiceId: string;
  stability: number;
  similarityBoost: number;
  chunkDurationMs: number;
  monitorLocal: boolean;
  deviceId?: string;
  apiKey?: string;
  onStateChange?: (state: ElevenLabsLiveState, detail?: string) => void;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

/**
 * Motor en tiempo real para ElevenLabs Speech-to-Speech por flujo continuo de bloques cortos.
 * Captura el micrófono, omite silencios para cuidar saldo y reproduce el audio neuronal
 * en cola dentro de un MediaStream de salida listo para WebRTC / OBS.
 */
export class ElevenLabsLiveVoiceEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destNode: MediaStreamAudioDestinationNode | null = null;
  private monitorGain: GainNode | null = null;
  private micStream: MediaStream | null = null;
  private options: ElevenLabsLiveOptions;

  private running = false;
  private cycleTimer: number | null = null;
  private activeRecorder: MediaRecorder | null = null;
  private nextPlaybackTime = 0;
  private peakRmsDuringChunk = 0;
  private meterTimer: number | null = null;
  private pendingChain: Promise<void> = Promise.resolve();

  constructor(options: ElevenLabsLiveOptions) {
    this.options = { ...options };
  }

  async start(): Promise<MediaStream> {
    this.stop();
    const constraints: MediaStreamConstraints = {
      audio: this.options.deviceId
        ? {
            deviceId: { ideal: this.options.deviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
      video: false,
    };

    const mic = await navigator.mediaDevices.getUserMedia(constraints);
    this.micStream = mic;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    this.sourceNode = ctx.createMediaStreamSource(mic);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.sourceNode.connect(this.analyser);

    this.destNode = ctx.createMediaStreamDestination();
    this.monitorGain = ctx.createGain();
    this.monitorGain.gain.value = this.options.monitorLocal ? 0.9 : 0;
    this.monitorGain.connect(ctx.destination);

    this.running = true;
    this.nextPlaybackTime = ctx.currentTime;
    this.options.onStateChange?.("listening", "Micrófono conectado. Habla para transformar.");

    this.startRmsSampler();
    this.scheduleNextChunk();

    return this.destNode.stream;
  }

  getOutputStream(): MediaStream | null {
    return this.destNode?.stream ?? null;
  }

  updateOptions(next: Partial<ElevenLabsLiveOptions>): void {
    this.options = { ...this.options, ...next };
    if (this.monitorGain && this.ctx && typeof next.monitorLocal === "boolean") {
      this.monitorGain.gain.setTargetAtTime(
        next.monitorLocal ? 0.9 : 0,
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  stop(): void {
    this.running = false;
    if (this.cycleTimer !== null) {
      window.clearTimeout(this.cycleTimer);
      this.cycleTimer = null;
    }
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.activeRecorder && this.activeRecorder.state !== "inactive") {
      try {
        this.activeRecorder.stop();
      } catch {}
    }
    this.activeRecorder = null;
    try {
      this.sourceNode?.disconnect();
    } catch {}
    this.sourceNode = null;
    this.analyser = null;
    this.destNode = null;
    this.monitorGain = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.options.onStateChange?.("stopped");
  }

  private startRmsSampler(): void {
    if (!this.analyser) return;
    const data = new Uint8Array(this.analyser.fftSize);
    this.meterTimer = window.setInterval(() => {
      if (!this.analyser || !this.running) return;
      this.analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const norm = (data[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / data.length);
      if (rms > this.peakRmsDuringChunk) {
        this.peakRmsDuringChunk = rms;
      }
    }, 60);
  }

  private scheduleNextChunk(): void {
    if (!this.running || !this.micStream) return;
    const mime = pickSupportedRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(this.micStream, { mimeType: mime })
        : new MediaRecorder(this.micStream);
    } catch {
      this.options.onStateChange?.("error", "Tu navegador no soporta MediaRecorder para audio.");
      return;
    }

    const parts: BlobPart[] = [];
    this.peakRmsDuringChunk = 0;
    this.activeRecorder = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) parts.push(ev.data);
    };

    recorder.onstop = () => {
      const hadSpeech = this.peakRmsDuringChunk >= 0.015;
      const chunkBlob = new Blob(parts, { type: mime || "audio/webm" });

      if (this.running) {
        this.scheduleNextChunk();
      }

      if (!this.running || !hadSpeech || chunkBlob.size < 1024) {
        return;
      }

      this.pendingChain = this.pendingChain.then(() => this.processChunk(chunkBlob));
    };

    recorder.start();
    const ms = Math.min(4500, Math.max(1400, this.options.chunkDurationMs || 2400));
    this.cycleTimer = window.setTimeout(() => {
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {}
      }
    }, ms);
  }

  private async processChunk(blob: Blob): Promise<void> {
    if (!this.running || !this.ctx || !this.destNode) return;
    try {
      this.options.onStateChange?.("transforming", "Convirtiendo voz con ElevenLabs...");
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      const file = new File([blob], `live-chunk.${ext}`, {
        type: blob.type || "audio/webm",
      });

      const form = new FormData();
      form.append("audio", file);
      form.append("voiceId", this.options.voiceId);
      form.append("stability", String(this.options.stability));
      form.append("similarityBoost", String(this.options.similarityBoost));

      const headers: Record<string, string> = {};
      if (this.options.apiKey?.trim()) {
        headers["x-elevenlabs-key"] = this.options.apiKey.trim();
      }

      const res = await fetch("/api/voice/transform", {
        method: "POST",
        headers,
        body: form,
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        this.options.onStateChange?.(
          "error",
          errPayload.error || `Error ElevenLabs HTTP ${res.status}`,
        );
        return;
      }

      const arrayBuf = await res.arrayBuffer();
      if (!this.running || !this.ctx || !this.destNode || !this.monitorGain) return;

      const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
      const src = this.ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(this.destNode);
      src.connect(this.monitorGain);

      const now = this.ctx.currentTime;
      const startAt = Math.max(now + 0.02, this.nextPlaybackTime);
      this.nextPlaybackTime = startAt + decoded.duration;
      src.start(startAt);
      this.options.onStateChange?.("speaking", "Transmitiendo voz IA en vivo");

      src.onended = () => {
        if (this.running && this.ctx && this.ctx.currentTime >= this.nextPlaybackTime - 0.05) {
          this.options.onStateChange?.("listening", "Escuchando micrófono...");
        }
      };
    } catch (err) {
      if (this.running) {
        this.options.onStateChange?.(
          "error",
          err instanceof Error ? err.message : "Error enviando bloque de voz.",
        );
      }
    }
  }
}
