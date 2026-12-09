import { NextRequest, NextResponse } from "next/server";

export interface ElevenLabsVoiceSummary {
  voice_id: string;
  public_user_id?: string | null;
  source: "account" | "library" | "reference";
  name: string;
  category: string;
  description: string;
  preview_url: string | null;
  labels: Record<string, string>;
  languages: string[];
}

const DEFAULT_REFERENCE_VOICES: ElevenLabsVoiceSummary[] = [
  {
    voice_id: "21m00Tcm4TlvDq8ikWAM",
    source: "reference",
    name: "Rachel",
    category: "premade",
    description: "Voz femenina adulta, cálida y clara (compatible multilingüe).",
    preview_url: null,
    labels: { gender: "female", age: "adult", accent: "american", use_case: "narration" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "EXAVITQu4vr4xnSDxMaL",
    source: "reference",
    name: "Bella",
    category: "premade",
    description: "Voz femenina adulta suave y cercana para ventas o estilo de vida.",
    preview_url: null,
    labels: { gender: "female", age: "young", accent: "american", use_case: "conversational" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "AZnzlk1XvdvUeBnXmlld",
    source: "reference",
    name: "Domi",
    category: "premade",
    description: "Voz femenina adulta enérgica y expresiva para directos dinámicos.",
    preview_url: null,
    labels: { gender: "female", age: "young", accent: "american", use_case: "energetic" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "pNInz6obpgDQGcFmaJgB",
    source: "reference",
    name: "Adam",
    category: "premade",
    description: "Voz masculina adulta profunda estilo locutor.",
    preview_url: null,
    labels: { gender: "male", age: "middle_aged", accent: "american", use_case: "narration" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "ErXwobaYiN019PkySvjV",
    source: "reference",
    name: "Antoni",
    category: "premade",
    description: "Voz masculina adulta amigable y conversacional.",
    preview_url: null,
    labels: { gender: "male", age: "young", accent: "american", use_case: "conversational" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "TxGEqnHWrfWFTfGW9XjX",
    source: "reference",
    name: "Josh",
    category: "premade",
    description: "Voz masculina adulta joven, clara y directa.",
    preview_url: null,
    labels: { gender: "male", age: "young", accent: "american", use_case: "casual" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
  {
    voice_id: "yoZ06aMxZJJ28mfd3POQ",
    source: "reference",
    name: "Sam",
    category: "premade",
    description: "Voz masculina adulta neutra y ágil para tutoriales y clips.",
    preview_url: null,
    labels: { gender: "male", age: "young", accent: "american", use_case: "narration" },
    languages: ["es", "en", "pt", "fr", "it", "de"],
  },
];

function matchesFilters(
  v: ElevenLabsVoiceSummary,
  language: string,
  gender: string,
  ageGroup: string,
  search: string,
): boolean {
  const labelValues = Object.values(v.labels || {}).join(" ").toLowerCase();
  const fullText = `${v.name} ${v.description} ${v.category} ${labelValues}`.toLowerCase();

  if (gender !== "all") {
    const g = (v.labels?.gender || "").toLowerCase();
    if (g && g !== gender) return false;
    if (!g && !fullText.includes(gender === "female" ? "female" : "male")) return false;
  }

  if (ageGroup === "child") {
    const isChild = /\b(child|children|kid|kids|boy|girl|niñ[oa]s?|infantil|toddler)\b/i.test(
      fullText,
    );
    if (!isChild) return false;
  } else if (ageGroup === "adult") {
    const isChild = /\b(child|children|kid|kids|niñ[oa]s?|infantil|toddler)\b/i.test(fullText);
    if (isChild) return false;
  }

  if (language !== "all") {
    const langLower = language.toLowerCase();
    if (
      v.languages.length > 0 &&
      !v.languages.some((l) => l.toLowerCase().startsWith(langLower))
    ) {
      return false;
    }
  }

  if (search) {
    if (!fullText.includes(search.toLowerCase())) return false;
  }

  return true;
}

export async function GET(req: NextRequest) {
  const headerKey = req.headers.get("x-elevenlabs-key")?.trim() || "";
  const envKey = process.env.ELEVENLABS_API_KEY?.trim() || "";
  const activeKey = headerKey || envKey;

  const sp = req.nextUrl.searchParams;
  const language = sp.get("language")?.trim() || "all";
  const gender = sp.get("gender")?.trim() || "all";
  const ageGroup = sp.get("ageGroup")?.trim() || "all";
  const search = sp.get("search")?.trim() || "";
  const includeShared = sp.get("includeShared") === "1";

  if (!activeKey) {
    const filteredRef = DEFAULT_REFERENCE_VOICES.filter((v) =>
      matchesFilters(v, language, gender, ageGroup, search),
    );
    return NextResponse.json({
      ok: true,
      provider: "elevenlabs-s2s",
      elevenLabsConfigured: false,
      keySource: "none",
      defaultVoiceId: "",
      voices: filteredRef,
    });
  }

  const startedAt = Date.now();
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/voices", {
      method: "GET",
      headers: { "xi-api-key": activeKey },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return NextResponse.json({
        ok: false,
        provider: "elevenlabs-s2s",
        elevenLabsConfigured: false,
        keySource: headerKey ? "client_settings" : "server_env",
        defaultVoiceId: "",
        latencyMs,
        error: `ElevenLabs rechazó la clave (HTTP ${res.status}): ${detail.slice(0, 180) || "verifica tu xi-api-key"}`,
        voices: DEFAULT_REFERENCE_VOICES.filter((v) =>
          matchesFilters(v, language, gender, ageGroup, search),
        ),
      });
    }

    const payload = (await res.json()) as {
      voices?: Array<{
        voice_id?: string;
        name?: string;
        category?: string;
        description?: string | null;
        preview_url?: string | null;
        labels?: Record<string, string>;
        verified_languages?: Array<{ language?: string }>;
      }>;
    };

    const accountVoices: ElevenLabsVoiceSummary[] = (payload.voices || [])
      .filter((v) => v.voice_id && v.name)
      .map((v) => {
        const langs = (v.verified_languages || [])
          .map((vl) => vl.language || "")
          .filter(Boolean);
        if (v.labels?.language && !langs.includes(v.labels.language)) {
          langs.push(v.labels.language);
        }
        return {
          voice_id: String(v.voice_id),
          source: "account",
          name: String(v.name),
          category: String(v.category || "premade"),
          description: String(v.description || "").trim(),
          preview_url: v.preview_url || null,
          labels: v.labels || {},
          languages: langs,
        };
      });

    let combined = accountVoices.filter((v) =>
      matchesFilters(v, language, gender, ageGroup, search),
    );

    // Si solicita la biblioteca pública de ElevenLabs (por idioma, hombre/mujer o niños/adulto)
    if (includeShared || language !== "all" || gender !== "all" || ageGroup !== "all" || search) {
      const libParams = new URLSearchParams();
      libParams.set("page_size", "25");
      if (language !== "all") libParams.set("language", language);
      if (gender !== "all") libParams.set("gender", gender);
      if (ageGroup === "child") {
        libParams.set("age", "young");
        libParams.set("search", search ? `${search} child` : "child");
      } else if (ageGroup === "adult") {
        libParams.set("age", "middle_aged");
        if (search) libParams.set("search", search);
      } else if (search) {
        libParams.set("search", search);
      }

      try {
        const libRes = await fetch(
          `https://api.elevenlabs.io/v1/shared-voices?${libParams.toString()}`,
          {
            method: "GET",
            headers: { "xi-api-key": activeKey },
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          },
        );
        if (libRes.ok) {
          const libJson = (await libRes.json()) as {
            voices?: Array<{
              public_owner_id?: string;
              voice_id?: string;
              name?: string;
              category?: string;
              description?: string | null;
              preview_url?: string | null;
              gender?: string | null;
              age?: string | null;
              accent?: string | null;
              language?: string | null;
              use_case?: string | null;
            }>;
          };

          const existingIds = new Set(combined.map((v) => v.voice_id));
          const libraryVoices: ElevenLabsVoiceSummary[] = (libJson.voices || [])
            .filter((lv) => lv.voice_id && lv.name && !existingIds.has(String(lv.voice_id)))
            .map((lv) => ({
              voice_id: String(lv.voice_id),
              public_user_id: lv.public_owner_id || null,
              source: "library",
              name: String(lv.name),
              category: String(lv.category || "shared"),
              description: String(lv.description || "").trim(),
              preview_url: lv.preview_url || null,
              labels: {
                ...(lv.gender ? { gender: lv.gender } : {}),
                ...(lv.age ? { age: lv.age } : {}),
                ...(lv.accent ? { accent: lv.accent } : {}),
                ...(lv.use_case ? { use_case: lv.use_case } : {}),
              },
              languages: lv.language ? [lv.language] : [],
            }));

          combined = [...combined, ...libraryVoices];
        }
      } catch {
        // Si falla el listado público, continuamos con las voces de cuenta sin romper
      }
    }

    return NextResponse.json({
      ok: true,
      provider: "elevenlabs-s2s",
      elevenLabsConfigured: true,
      keySource: headerKey ? "client_settings" : "server_env",
      defaultVoiceId: "",
      latencyMs,
      voices: combined,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      provider: "elevenlabs-s2s",
      elevenLabsConfigured: false,
      keySource: headerKey ? "client_settings" : "server_env",
      defaultVoiceId: "",
      error: err instanceof Error ? err.message : "No se pudo conectar con ElevenLabs.",
      voices: DEFAULT_REFERENCE_VOICES,
    });
  }
}
