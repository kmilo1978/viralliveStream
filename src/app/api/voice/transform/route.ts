import { NextRequest, NextResponse } from "next/server";

const VOICE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

function clampUnit(raw: FormDataEntryValue | null, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

export async function POST(req: NextRequest) {
  try {
    const headerKey = req.headers.get("x-elevenlabs-key")?.trim() || "";
    const envKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
    const apiKey = headerKey || envKey;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "Falta configurar tu API Key de ElevenLabs (en Configuración -> APIs de IA / Voz IA o en .env.local).",
        },
        { status: 401 },
      );
    }

    const formData = await req.formData();
    const audioFile = formData.get("audio");
    const voiceIdRaw = String(formData.get("voiceId") ?? "").trim();

    if (!voiceIdRaw) {
      return NextResponse.json(
        { error: "Debes escoger una voz antes de transformar el audio." },
        { status: 400 },
      );
    }

    if (!VOICE_ID_RE.test(voiceIdRaw)) {
      return NextResponse.json({ error: "Voice ID invalido." }, { status: 400 });
    }

    if (!(audioFile instanceof File) || audioFile.size === 0) {
      return NextResponse.json(
        { error: "Graba o adjunta un clip de audio valido." },
        { status: 400 },
      );
    }

    if (audioFile.size > 15 * 1024 * 1024) {
      return NextResponse.json({ error: "El clip de audio supera 15 MB." }, { status: 400 });
    }

    const stability = clampUnit(formData.get("stability"), 0.5);
    const similarityBoost = clampUnit(formData.get("similarityBoost"), 0.8);

    const upstreamForm = new FormData();
    upstreamForm.append("audio", audioFile);
    upstreamForm.append("model_id", "eleven_multilingual_sts_v2");
    upstreamForm.append(
      "voice_settings",
      JSON.stringify({
        stability,
        similarity_boost: similarityBoost,
      }),
    );

    const res = await fetch(
      `https://api.elevenlabs.io/v1/speech-to-speech/${encodeURIComponent(voiceIdRaw)}?optimize_streaming_latency=3&output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
        },
        body: upstreamForm,
        signal: AbortSignal.timeout(25000),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return NextResponse.json(
        { error: `ElevenLabs respondio ${res.status}: ${detail || "error externo"}` },
        { status: 502 },
      );
    }

    const audioBuffer = await res.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": res.headers.get("content-type") || "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error transformando voz con Speech-to-Speech.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
