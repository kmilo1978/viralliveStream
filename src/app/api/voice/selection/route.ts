import { NextRequest, NextResponse } from "next/server";
import {
  DEFAULT_STUDIO_VOICE_SETTINGS,
  type StudioVoiceSettings,
  type VoiceAgeGroupFilter,
  type VoiceGenderFilter,
  type VoiceScopeMode,
  type VoiceSectionId,
} from "@/lib/voice-config";

const VOICE_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

interface GlobalVoiceStore {
  __viralliveVoiceSelection?: StudioVoiceSettings;
}

function getStore(): StudioVoiceSettings {
  const g = globalThis as unknown as GlobalVoiceStore;
  if (!g.__viralliveVoiceSelection) {
    g.__viralliveVoiceSelection = { ...DEFAULT_STUDIO_VOICE_SETTINGS };
  }
  return g.__viralliveVoiceSelection;
}

function setStore(next: StudioVoiceSettings): void {
  const g = globalThis as unknown as GlobalVoiceStore;
  g.__viralliveVoiceSelection = next;
}

/**
 * GET /api/voice/selection
 * Devuelve la configuración actual de voz elegida vía API o consulta un Voice ID en ElevenLabs.
 */
export async function GET(req: NextRequest) {
  const lookupId = req.nextUrl.searchParams.get("voiceId")?.trim() || "";
  const headerKey = req.headers.get("x-elevenlabs-key")?.trim() || "";
  const envKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
  const apiKey = headerKey || envKey;

  if (lookupId && VOICE_ID_RE.test(lookupId) && apiKey) {
    try {
      const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(lookupId)}`, {
        headers: { "xi-api-key": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return NextResponse.json(
          { ok: false, error: `No se encontró el Voice ID ${lookupId} en ElevenLabs (HTTP ${res.status}).` },
          { status: res.status },
        );
      }
      const voice = (await res.json()) as {
        voice_id?: string;
        name?: string;
        category?: string;
        description?: string;
        preview_url?: string;
        labels?: Record<string, string>;
      };
      return NextResponse.json({ ok: true, voice });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Error consultando ElevenLabs." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    selection: getStore(),
  });
}

/**
 * POST /api/voice/selection
 * Permite escoger una voz (o importarla desde la biblioteca pública de ElevenLabs),
 * ajustar idioma/género/edad y definir si aplica a todas las secciones o de forma individual.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      clear?: boolean;
      voiceId?: string;
      voiceName?: string;
      publicUserId?: string;
      language?: string;
      gender?: VoiceGenderFilter;
      ageGroup?: VoiceAgeGroupFilter;
      scopeMode?: VoiceScopeMode;
      enabledSections?: Partial<Record<VoiceSectionId, boolean>>;
      enabled?: boolean;
      stability?: number;
      similarityBoost?: number;
      monitorLocal?: boolean;
    };

    const current = getStore();

    if (body.clear) {
      const cleared: StudioVoiceSettings = {
        ...current,
        defaultVoiceId: "",
        defaultVoiceName: "",
        enabled: false,
      };
      setStore(cleared);
      return NextResponse.json({ ok: true, selection: cleared });
    }

    const headerKey = req.headers.get("x-elevenlabs-key")?.trim() || "";
    const envKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
    const apiKey = headerKey || envKey;

    let finalVoiceId = (body.voiceId ?? current.defaultVoiceId).trim();
    let finalVoiceName = (body.voiceName ?? current.defaultVoiceName).trim();

    if (body.voiceId && !VOICE_ID_RE.test(finalVoiceId)) {
      return NextResponse.json({ ok: false, error: "Voice ID inválido." }, { status: 400 });
    }

    // Si la voz proviene de la biblioteca pública de ElevenLabs, agregarla automáticamente a la cuenta vía API
    if (body.publicUserId && finalVoiceId && apiKey) {
      const addRes = await fetch(
        `https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(body.publicUserId)}/${encodeURIComponent(finalVoiceId)}`,
        {
          method: "POST",
          headers: {
            "xi-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            new_name: finalVoiceName || `Voz-${finalVoiceId.slice(0, 6)}`,
            bookmarked: true,
          }),
          signal: AbortSignal.timeout(8000),
        },
      );

      if (addRes.ok) {
        const added = (await addRes.json()) as { voice_id?: string };
        if (added.voice_id) finalVoiceId = added.voice_id;
      }
    } else if (finalVoiceId && !finalVoiceName && apiKey) {
      // Resolver el nombre real directamente desde la API de ElevenLabs
      try {
        const infoRes = await fetch(
          `https://api.elevenlabs.io/v1/voices/${encodeURIComponent(finalVoiceId)}`,
          {
            headers: { "xi-api-key": apiKey },
            cache: "no-store",
            signal: AbortSignal.timeout(6000),
          },
        );
        if (infoRes.ok) {
          const info = (await infoRes.json()) as { name?: string };
          if (info.name) finalVoiceName = info.name;
        }
      } catch {}
    }

    const next: StudioVoiceSettings = {
      ...current,
      defaultVoiceId: finalVoiceId,
      defaultVoiceName: finalVoiceName || (finalVoiceId ? `Voz ${finalVoiceId.slice(0, 8)}` : ""),
      selectedLanguage: body.language ?? current.selectedLanguage,
      genderFilter: body.gender ?? current.genderFilter,
      ageGroupFilter: body.ageGroup ?? current.ageGroupFilter,
      scopeMode: body.scopeMode ?? current.scopeMode,
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      stability: typeof body.stability === "number" ? body.stability : current.stability,
      similarityBoost:
        typeof body.similarityBoost === "number" ? body.similarityBoost : current.similarityBoost,
      monitorLocal:
        typeof body.monitorLocal === "boolean" ? body.monitorLocal : current.monitorLocal,
      enabledSections: {
        ...current.enabledSections,
        ...(body.enabledSections || {}),
      },
    };

    setStore(next);
    return NextResponse.json({ ok: true, selection: next });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Error seleccionando voz vía API." },
      { status: 500 },
    );
  }
}
