export type VoiceScopeMode = "all" | "individual";

export type VoiceSectionId = "CAM" | "TRY_ON" | "DUO" | "CLIPS" | "TIKTOK_LIVE";

export type VoiceGenderFilter = "all" | "female" | "male";

export type VoiceAgeGroupFilter = "all" | "child" | "adult";

export interface VoiceLanguageOption {
  code: string;
  label: string;
  isCustom?: boolean;
}

export const DEFAULT_VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: "es", label: "Español" },
  { code: "en", label: "Inglés" },
  { code: "pt", label: "Portugués" },
  { code: "fr", label: "Francés" },
  { code: "it", label: "Italiano" },
  { code: "de", label: "Alemán" },
  { code: "ja", label: "Japonés" },
  { code: "ko", label: "Coreano" },
  { code: "zh", label: "Chino" },
];

export interface VoiceSectionMeta {
  id: VoiceSectionId;
  label: string;
  description: string;
}

export const VOICE_STUDIO_SECTIONS: VoiceSectionMeta[] = [
  {
    id: "CAM",
    label: "CAM (Cabina Principal)",
    description: "Transmisión en vivo principal con cámara o avatar.",
  },
  {
    id: "TRY_ON",
    label: "TRY ON (Probador Virtual)",
    description: "Modelado y ventas de ropa en tiempo real.",
  },
  {
    id: "DUO",
    label: "DÚO (Pantalla Dividida)",
    description: "Transmisiones con invitado o co-anfitrión.",
  },
  {
    id: "CLIPS",
    label: "CLIPS (Videos Pregrabados)",
    description: "Locución o doblaje en vivo sobre clips.",
  },
  {
    id: "TIKTOK_LIVE",
    label: "TIKTOK (Live Shopping 9:16)",
    description: "Cabina vertical de ventas y carrito en vivo.",
  },
];

export interface StudioVoiceSettings {
  enabled: boolean;
  defaultVoiceId: string;
  defaultVoiceName: string;
  selectedLanguage: string; // "all" o código ISO (ej. "es", "en")
  customLanguages: VoiceLanguageOption[];
  genderFilter: VoiceGenderFilter;
  ageGroupFilter: VoiceAgeGroupFilter;
  stability: number;
  similarityBoost: number;
  scopeMode: VoiceScopeMode;
  enabledSections: Record<VoiceSectionId, boolean>;
  chunkDurationMs: number;
  monitorLocal: boolean;
}

export const VOICE_SETTINGS_STORAGE_KEY = "virallive.voiceSettings.v2";
export const VOICE_SETTINGS_EVENT = "virallive-voice-settings-updated";

export const DEFAULT_STUDIO_VOICE_SETTINGS: StudioVoiceSettings = {
  enabled: false,
  defaultVoiceId: "",
  defaultVoiceName: "",
  selectedLanguage: "all",
  customLanguages: [],
  genderFilter: "all",
  ageGroupFilter: "all",
  stability: 0.5,
  similarityBoost: 0.8,
  scopeMode: "all",
  enabledSections: {
    CAM: false,
    TRY_ON: false,
    DUO: false,
    CLIPS: false,
    TIKTOK_LIVE: false,
  },
  chunkDurationMs: 2400,
  monitorLocal: false,
};

export function loadStudioVoiceSettings(): StudioVoiceSettings {
  if (typeof window === "undefined") return DEFAULT_STUDIO_VOICE_SETTINGS;
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<StudioVoiceSettings>;
    return {
      ...DEFAULT_STUDIO_VOICE_SETTINGS,
      ...parsed,
      customLanguages: Array.isArray(parsed.customLanguages) ? parsed.customLanguages : [],
      enabledSections: {
        ...DEFAULT_STUDIO_VOICE_SETTINGS.enabledSections,
        ...(parsed.enabledSections || {}),
      },
    };
  } catch {
    return DEFAULT_STUDIO_VOICE_SETTINGS;
  }
}

export function saveStudioVoiceSettings(next: StudioVoiceSettings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(VOICE_SETTINGS_EVENT, { detail: next }));
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredElevenLabsKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem("elevenlabs_api_key")?.trim() || "";
  } catch {
    return "";
  }
}

export function isVoiceSectionId(tab: string): tab is VoiceSectionId {
  return (
    tab === "CAM" ||
    tab === "TRY_ON" ||
    tab === "DUO" ||
    tab === "CLIPS" ||
    tab === "TIKTOK_LIVE"
  );
}

export function isVoiceEnabledForSection(
  settings: StudioVoiceSettings,
  activeTab: string,
): boolean {
  if (!settings.enabled) return false;
  if (!settings.defaultVoiceId.trim()) return false;
  if (!isVoiceSectionId(activeTab)) return false;
  if (settings.scopeMode === "all") return true;
  return Boolean(settings.enabledSections[activeTab]);
}
