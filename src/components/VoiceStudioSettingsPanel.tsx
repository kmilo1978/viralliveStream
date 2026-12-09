"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dashicon } from "@/components/Dashicons";
import type { ElevenLabsVoiceSummary } from "@/app/api/voice/status/route";
import {
  LiveVoiceFxEngine,
  LOCAL_VOICE_PRESETS,
  type LocalVoiceFxPreset,
} from "@/lib/voice-fx";
import {
  DEFAULT_STUDIO_VOICE_SETTINGS,
  DEFAULT_VOICE_LANGUAGES,
  VOICE_STUDIO_SECTIONS,
  getStoredElevenLabsKey,
  loadStudioVoiceSettings,
  saveStudioVoiceSettings,
  type StudioVoiceSettings,
  type VoiceAgeGroupFilter,
  type VoiceGenderFilter,
  type VoiceSectionId,
} from "@/lib/voice-config";

interface VoiceStudioSettingsPanelProps {
  externalApiKey?: string;
  onSyncExternalApiKey?: (key: string) => void;
  onVoiceSettingsChanged?: (settings: StudioVoiceSettings) => void;
  onProcessedAudioStream?: (stream: MediaStream | null) => void;
}

export function VoiceStudioSettingsPanel({
  externalApiKey,
  onSyncExternalApiKey,
  onVoiceSettingsChanged,
  onProcessedAudioStream,
}: VoiceStudioSettingsPanelProps) {
  const [settings, setSettings] = useState<StudioVoiceSettings>(DEFAULT_STUDIO_VOICE_SETTINGS);
  const [apiKeyInput, setApiKeyInput] = useState<string>("");
  const [showKey, setShowKey] = useState(false);

  const [voices, setVoices] = useState<ElevenLabsVoiceSummary[]>([]);
  const [keySource, setKeySource] = useState<"none" | "server_env" | "client_settings">("none");
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loadingVoices, setLoadingVoices] = useState(false);

  const [voiceSearch, setVoiceSearch] = useState("");
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);

  // Agregar nuevo idioma personalizado
  const [showAddLanguage, setShowAddLanguage] = useState(false);
  const [newLangLabel, setNewLangLabel] = useState("");
  const [newLangCode, setNewLangCode] = useState("");

  // Escoger voz por API / Voice ID directo
  const [apiVoiceIdInput, setApiVoiceIdInput] = useState("");
  const [apiVoiceNameInput, setApiVoiceNameInput] = useState("");
  const [apiSelecting, setApiSelecting] = useState(false);
  const [showApiSnippet, setShowApiSnippet] = useState(false);
  const [copiedApiSnippet, setCopiedApiSnippet] = useState(false);

  // Estado de prueba de voz con micrófono o archivo (solo prueba la voz seleccionada por el usuario)
  const [testVoiceId, setTestVoiceId] = useState<string>("");
  const [recordingSample, setRecordingSample] = useState(false);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [sampleOriginalUrl, setSampleOriginalUrl] = useState<string | null>(null);
  const [sampleTransformedUrl, setSampleTransformedUrl] = useState<string | null>(null);
  const [transformLoading, setTransformLoading] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [feedbackErr, setFeedbackErr] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const settingsRef = useRef<StudioVoiceSettings>(DEFAULT_STUDIO_VOICE_SETTINGS);

  // Efectos rápidos locales Web Audio (sin costo ni latencia de API)
  const localFxEngineRef = useRef<LiveVoiceFxEngine | null>(null);
  const [localFxActive, setLocalFxActive] = useState(false);
  const [localFxPreset, setLocalFxPreset] = useState<LocalVoiceFxPreset>("radio");
  const [localFxMonitor, setLocalFxMonitor] = useState(false);
  const [localFxStatus, setLocalFxStatus] = useState<string | null>(null);

  const toggleLocalFx = async () => {
    setLocalFxStatus(null);
    if (localFxActive && localFxEngineRef.current) {
      localFxEngineRef.current.stop();
      localFxEngineRef.current = null;
      setLocalFxActive(false);
      onProcessedAudioStream?.(null);
      setLocalFxStatus("Efecto de audio local detenido.");
      return;
    }
    try {
      const engine = new LiveVoiceFxEngine();
      const out = await engine.start(localFxPreset, localFxMonitor);
      localFxEngineRef.current = engine;
      setLocalFxActive(true);
      onProcessedAudioStream?.(out);
      setLocalFxStatus("✓ Efecto local activo y conectado al stream en vivo.");
    } catch (err) {
      setLocalFxStatus(
        err instanceof Error ? `No se pudo abrir micrófono: ${err.message}` : "Error iniciando audio local.",
      );
    }
  };

  const persistSettings = useCallback(
    (updater: (prev: StudioVoiceSettings) => StudioVoiceSettings) => {
      const next = updater(settingsRef.current);
      settingsRef.current = next;
      setSettings(next);
      saveStudioVoiceSettings(next);
      onVoiceSettingsChanged?.(next);
    },
    [onVoiceSettingsChanged],
  );

  const fetchVoicesStatus = useCallback(
    async (opts?: {
      overrideKey?: string;
      language?: string;
      gender?: VoiceGenderFilter;
      ageGroup?: VoiceAgeGroupFilter;
      search?: string;
    }) => {
      setLoadingVoices(true);
      setStatusError(null);
      const keyToUse = (opts?.overrideKey ?? getStoredElevenLabsKey()).trim();
      const current = settingsRef.current;
      const params = new URLSearchParams();
      params.set("language", opts?.language ?? current.selectedLanguage ?? "all");
      params.set("gender", opts?.gender ?? current.genderFilter ?? "all");
      params.set("ageGroup", opts?.ageGroup ?? current.ageGroupFilter ?? "all");
      if (opts?.search) params.set("search", opts.search);
      params.set("includeShared", "1");

      try {
        const res = await fetch(`/api/voice/status?${params.toString()}`, {
          method: "GET",
          headers: keyToUse ? { "x-elevenlabs-key": keyToUse } : {},
        });
        const data = (await res.json()) as {
          elevenLabsConfigured?: boolean;
          keySource?: "none" | "server_env" | "client_settings";
          voices?: ElevenLabsVoiceSummary[];
          error?: string;
        };
        setConfigured(Boolean(data.elevenLabsConfigured));
        setKeySource(data.keySource || "none");
        if (Array.isArray(data.voices)) {
          setVoices(data.voices);
        }
        if (data.error) {
          setStatusError(data.error);
        }
      } catch (err) {
        setConfigured(false);
        setStatusError(err instanceof Error ? err.message : "No se pudo consultar ElevenLabs.");
      } finally {
        setLoadingVoices(false);
      }
    },
    [],
  );

  useEffect(() => {
    const loaded = loadStudioVoiceSettings();
    settingsRef.current = loaded;
    setSettings(loaded);
    setTestVoiceId(loaded.defaultVoiceId || "");
    const initialKey = externalApiKey?.trim() || getStoredElevenLabsKey();
    setApiKeyInput(initialKey);
    void fetchVoicesStatus({
      overrideKey: initialKey,
      language: loaded.selectedLanguage,
      gender: loaded.genderFilter,
      ageGroup: loaded.ageGroupFilter,
    });

    return () => {
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      localFxEngineRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof externalApiKey === "string" && externalApiKey !== apiKeyInput) {
      setApiKeyInput(externalApiKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalApiKey]);

  const allLanguages = useMemo(
    () => [...DEFAULT_VOICE_LANGUAGES, ...(settings.customLanguages || [])],
    [settings.customLanguages],
  );

  const handleSaveKeyAndSync = () => {
    const clean = apiKeyInput.trim();
    try {
      localStorage.setItem("elevenlabs_api_key", clean);
    } catch {}
    onSyncExternalApiKey?.(clean);
    void fetchVoicesStatus({ overrideKey: clean, search: voiceSearch });
  };

  const handleFilterChange = (patch: {
    language?: string;
    gender?: VoiceGenderFilter;
    ageGroup?: VoiceAgeGroupFilter;
  }) => {
    persistSettings((prev) => ({
      ...prev,
      ...(patch.language !== undefined ? { selectedLanguage: patch.language } : {}),
      ...(patch.gender !== undefined ? { genderFilter: patch.gender } : {}),
      ...(patch.ageGroup !== undefined ? { ageGroupFilter: patch.ageGroup } : {}),
    }));
    void fetchVoicesStatus({
      overrideKey: apiKeyInput.trim() || getStoredElevenLabsKey(),
      language: patch.language ?? settingsRef.current.selectedLanguage,
      gender: patch.gender ?? settingsRef.current.genderFilter,
      ageGroup: patch.ageGroup ?? settingsRef.current.ageGroupFilter,
      search: voiceSearch,
    });
  };

  const handleAddCustomLanguage = () => {
    const label = newLangLabel.trim();
    const code = newLangCode.trim().toLowerCase().replace(/[^a-z-]/g, "").slice(0, 8);
    if (!label || !code) {
      setFeedbackErr("Escribe el nombre del idioma (ej. Árabe) y su código (ej. ar).");
      return;
    }
    const exists = allLanguages.some((l) => l.code.toLowerCase() === code);
    if (exists) {
      setFeedbackErr(`El idioma con código "${code}" ya está en la lista.`);
      return;
    }
    setFeedbackErr(null);
    persistSettings((prev) => ({
      ...prev,
      customLanguages: [...prev.customLanguages, { code, label, isCustom: true }],
      selectedLanguage: code,
    }));
    setNewLangLabel("");
    setNewLangCode("");
    setShowAddLanguage(false);
    setFeedbackMsg(`✓ Idioma "${label} (${code})" agregado y seleccionado.`);
    void fetchVoicesStatus({
      overrideKey: apiKeyInput.trim() || getStoredElevenLabsKey(),
      language: code,
      search: voiceSearch,
    });
  };

  const handleRemoveCustomLanguage = (code: string) => {
    persistSettings((prev) => ({
      ...prev,
      customLanguages: prev.customLanguages.filter((l) => l.code !== code),
      selectedLanguage: prev.selectedLanguage === code ? "all" : prev.selectedLanguage,
    }));
  };

  const selectedTestVoiceObj = useMemo(
    () => voices.find((v) => v.voice_id === testVoiceId) || null,
    [testVoiceId, voices],
  );

  // Escoger voz vía backend /api/voice/selection (importa automáticamente si viene de shared-voices)
  const handleChooseVoiceAsDefault = async (voice: ElevenLabsVoiceSummary) => {
    setFeedbackErr(null);
    setFeedbackMsg(null);
    const keyToUse = apiKeyInput.trim() || getStoredElevenLabsKey();
    setApiSelecting(true);
    try {
      const res = await fetch("/api/voice/selection", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(keyToUse ? { "x-elevenlabs-key": keyToUse } : {}),
        },
        body: JSON.stringify({
          voiceId: voice.voice_id,
          voiceName: voice.name,
          publicUserId: voice.public_user_id || undefined,
          language: settingsRef.current.selectedLanguage,
          gender: settingsRef.current.genderFilter,
          ageGroup: settingsRef.current.ageGroupFilter,
          scopeMode: settingsRef.current.scopeMode,
          enabledSections: settingsRef.current.enabledSections,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        selection?: { defaultVoiceId?: string; defaultVoiceName?: string };
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "No se pudo seleccionar la voz vía API.");
      }

      const finalId = data.selection?.defaultVoiceId || voice.voice_id;
      const finalName = data.selection?.defaultVoiceName || voice.name;
      setTestVoiceId(finalId);
      persistSettings((prev) => ({
        ...prev,
        defaultVoiceId: finalId,
        defaultVoiceName: finalName,
      }));
      setFeedbackMsg(`✓ "${finalName}" seleccionada por ti como voz activa del estudio.`);
    } catch (err) {
      setFeedbackErr(err instanceof Error ? err.message : "Error seleccionando voz.");
    } finally {
      setApiSelecting(false);
    }
  };

  const handleSelectVoiceByApiId = async () => {
    const cleanId = apiVoiceIdInput.trim();
    if (!cleanId) {
      setFeedbackErr("Pega un Voice ID de ElevenLabs válido.");
      return;
    }
    setFeedbackErr(null);
    setFeedbackMsg(null);
    const keyToUse = apiKeyInput.trim() || getStoredElevenLabsKey();
    setApiSelecting(true);
    try {
      const res = await fetch("/api/voice/selection", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(keyToUse ? { "x-elevenlabs-key": keyToUse } : {}),
        },
        body: JSON.stringify({
          voiceId: cleanId,
          voiceName: apiVoiceNameInput.trim() || undefined,
          language: settingsRef.current.selectedLanguage,
          gender: settingsRef.current.genderFilter,
          ageGroup: settingsRef.current.ageGroupFilter,
          scopeMode: settingsRef.current.scopeMode,
          enabledSections: settingsRef.current.enabledSections,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        selection?: { defaultVoiceId?: string; defaultVoiceName?: string };
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Error configurando Voice ID por API.");
      }
      const finalId = data.selection?.defaultVoiceId || cleanId;
      const finalName = data.selection?.defaultVoiceName || apiVoiceNameInput.trim() || cleanId;
      setTestVoiceId(finalId);
      persistSettings((prev) => ({
        ...prev,
        defaultVoiceId: finalId,
        defaultVoiceName: finalName,
      }));
      setApiVoiceIdInput("");
      setApiVoiceNameInput("");
      setFeedbackMsg(`✓ Voz "${finalName}" (${finalId}) asignada vía API.`);
    } catch (err) {
      setFeedbackErr(err instanceof Error ? err.message : "No se pudo asignar el Voice ID por API.");
    } finally {
      setApiSelecting(false);
    }
  };

  const handleClearDefaultVoice = async () => {
    setFeedbackErr(null);
    setFeedbackMsg(null);
    await fetch("/api/voice/selection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
    persistSettings((prev) => ({
      ...prev,
      defaultVoiceId: "",
      defaultVoiceName: "",
      enabled: false,
    }));
    setFeedbackMsg("Selección de voz limpiada. Ninguna voz queda puesta por defecto.");
  };

  const handleTogglePreviewUrl = (voice: ElevenLabsVoiceSummary) => {
    if (!voice.preview_url) return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
      if (previewingVoiceId === voice.voice_id) {
        setPreviewingVoiceId(null);
        return;
      }
    }
    const audio = new Audio(voice.preview_url);
    previewAudioRef.current = audio;
    setPreviewingVoiceId(voice.voice_id);
    audio.onended = () => setPreviewingVoiceId(null);
    audio.onerror = () => setPreviewingVoiceId(null);
    void audio.play().catch(() => setPreviewingVoiceId(null));
  };

  const stopRecordingSample = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    setRecordingSample(false);
  }, []);

  const startRecordingSample = async () => {
    setFeedbackErr(null);
    setFeedbackMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      mediaStreamRef.current = stream;
      const chunks: BlobPart[] = [];
      const rec = new MediaRecorder(stream);
      mediaRecorderRef.current = rec;

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size > 0) {
          const ext = blob.type.includes("mp4") ? "mp4" : "webm";
          const file = new File([blob], `prueba-voz.${ext}`, { type: blob.type });
          setSampleFile(file);
          setSampleOriginalUrl((old) => {
            if (old) URL.revokeObjectURL(old);
            return URL.createObjectURL(blob);
          });
          setSampleTransformedUrl((old) => {
            if (old) URL.revokeObjectURL(old);
            return null;
          });
          setFeedbackMsg("Audio grabado. Selecciona una voz en la lista y pulsa «Probar transformación».");
        }
      };

      setRecordedSeconds(0);
      setRecordingSample(true);
      rec.start();

      recordTimerRef.current = window.setInterval(() => {
        setRecordedSeconds((s) => {
          if (s + 1 >= 8) {
            stopRecordingSample();
            return 8;
          }
          return s + 1;
        });
      }, 1000);
    } catch (err) {
      setFeedbackErr(
        err instanceof Error
          ? `No se pudo abrir el micrófono para la prueba: ${err.message}`
          : "No se pudo acceder al micrófono.",
      );
    }
  };

  const handleRunVoiceTest = async () => {
    setFeedbackErr(null);
    setFeedbackMsg(null);
    const targetVoiceId = testVoiceId || settings.defaultVoiceId;
    if (!targetVoiceId) {
      setFeedbackErr("Primero haz clic sobre una voz en la lista (o ingrésala por API) para probarla.");
      return;
    }
    if (!sampleFile) {
      setFeedbackErr("Primero graba unos segundos con tu micrófono o selecciona un clip de audio.");
      return;
    }
    const keyToUse = apiKeyInput.trim() || getStoredElevenLabsKey();
    setTransformLoading(true);
    try {
      const form = new FormData();
      form.append("audio", sampleFile);
      form.append("voiceId", targetVoiceId);
      form.append("stability", String(settings.stability));
      form.append("similarityBoost", String(settings.similarityBoost));

      const res = await fetch("/api/voice/transform", {
        method: "POST",
        headers: keyToUse ? { "x-elevenlabs-key": keyToUse } : {},
        body: form,
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Error ElevenLabs HTTP ${res.status}`);
      }

      const outBlob = await res.blob();
      setSampleTransformedUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(outBlob);
      });
      setFeedbackMsg(
        `✓ Prueba lista con "${selectedTestVoiceObj?.name || targetVoiceId}". Escucha abajo el antes y el después.`,
      );
    } catch (err) {
      setFeedbackErr(err instanceof Error ? err.message : "No se pudo transformar el audio.");
    } finally {
      setTransformLoading(false);
    }
  };

  const handleToggleSection = (secId: VoiceSectionId) => {
    persistSettings((prev) => ({
      ...prev,
      enabledSections: {
        ...prev.enabledSections,
        [secId]: !prev.enabledSections[secId],
      },
    }));
  };

  const apiOrigin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3005";
  const apiSamplePayload = JSON.stringify(
    {
      voiceId: testVoiceId || "VOICE_ID_DE_ELEVENLABS",
      voiceName: selectedTestVoiceObj?.name || "Nombre de Voz",
      language: settings.selectedLanguage === "all" ? "es" : settings.selectedLanguage,
      gender: settings.genderFilter,
      ageGroup: settings.ageGroupFilter,
      scopeMode: settings.scopeMode,
      enabled: true,
    },
    null,
    2,
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* BLOQUE 0: VOZ EN VIVO SIN LATENCIA — VOICEMOD (RECOMENDADO) & EFECTOS LOCALES GRATIS */}
      <div className="studio-dock-card">
        <div className="studio-dock-card-header">
          <div className="studio-dock-header-info">
            <h3 className="studio-dock-header-title">
              <Dashicon name="microphone" size={16} /> Cambio de Voz en Vivo sin Retraso (Voicemod &amp; Efectos Locales)
            </h3>
            <p className="studio-dock-header-subtitle">
              Para transmisiones en directo sin desfase con tus labios ni costo por minuto, abre Voicemod en tu PC o usa los filtros gratuitos del navegador.
            </p>
          </div>
          <span className="studio-dock-status-badge active-green">
            <span className="studio-dock-status-dot" />
            <span>0 ms de latencia</span>
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14 }}>
          {/* Tarjeta Voicemod */}
          <div
            style={{
              background: "#151624",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: 12,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div>
              <strong style={{ fontSize: "0.86rem", color: "#FFFFFF" }}>
                Opción A (Recomendada en Vivo): Voicemod en tu PC
              </strong>
              <ol style={{ margin: "8px 0 0 0", paddingLeft: 18, fontSize: "0.75rem", color: "#CBD5E1", lineHeight: 1.55 }}>
                <li>Pulsa <strong>Abrir Voicemod</strong> (o descárgalo gratis si aún no lo tienes).</li>
                <li>Dentro de Voicemod, enciende el cambiador y escoge tu voz (hombre, mujer, personaje, etc.).</li>
                <li>En la barra debajo del monitor de <strong>CAM</strong>, selecciona <strong>Micrófono (Voicemod)</strong> en el menú <code>Mic:</code>.</li>
              </ol>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a
                href="voicemod://"
                className="studio-action-button primary"
                style={{ minHeight: 38, padding: "6px 14px", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.78rem" }}
              >
                <Dashicon name="external" size={14} />
                <span>Abrir Voicemod</span>
              </a>
              <a
                href="https://www.voicemod.net/"
                target="_blank"
                rel="noopener noreferrer"
                className="studio-action-button"
                style={{ minHeight: 38, padding: "6px 12px", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.76rem" }}
              >
                <span>Descargar Voicemod</span>
              </a>
            </div>
          </div>

          {/* Tarjeta Efectos Locales Gratis Web Audio */}
          <div
            style={{
              background: "#151624",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: 12,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <strong style={{ fontSize: "0.86rem", color: "#FFFFFF" }}>
                Opción B (Sin instalar nada): Filtros Rápidos del Navegador
              </strong>
              <select
                aria-label="Perfil de filtro de voz local"
                value={localFxPreset}
                onChange={(e) => {
                  const next = e.target.value as LocalVoiceFxPreset;
                  setLocalFxPreset(next);
                  localFxEngineRef.current?.applyPreset(next);
                }}
                style={{
                  background: "#0D0E15",
                  border: "1px solid rgba(255,255,255,0.14)",
                  borderRadius: 8,
                  color: "#FFFFFF",
                  padding: "8px 10px",
                  fontSize: "0.78rem",
                }}
              >
                {LOCAL_VOICE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.description}
                  </option>
                ))}
              </select>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.74rem", color: "#CBD5E1", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={localFxMonitor}
                  onChange={(e) => {
                    setLocalFxMonitor(e.target.checked);
                    localFxEngineRef.current?.setMonitor(e.target.checked);
                  }}
                />
                <span>Escuchar mi filtro local (usar audífonos)</span>
              </label>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`studio-action-button ${localFxActive ? "primary" : ""}`}
                onClick={() => void toggleLocalFx()}
                style={{ minHeight: 36, padding: "6px 14px", fontSize: "0.76rem" }}
              >
                <span>{localFxActive ? "Apagar filtro local" : "Encender filtro local"}</span>
              </button>
              {localFxStatus && (
                <span style={{ fontSize: "0.72rem", color: "#94A3B8" }}>{localFxStatus}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* BLOQUE 1: CONEXIÓN ELEVENLABS & ACTIVACIÓN GENERAL (SIN VOZ POR DEFECTO IMPUESTA) */}
      <div className="studio-dock-card">
        <div className="studio-dock-card-header">
          <div className="studio-dock-header-info">
            <h3 className="studio-dock-header-title">
              <Dashicon name="microphone" size={16} /> Voz IA en Vivo (ElevenLabs Speech-to-Speech)
            </h3>
            <p className="studio-dock-header-subtitle">
              Filtra por idioma, género y edad (hombre, mujer, niños o adulto), prueba cualquier voz con tu micrófono o escógela directamente vía API. No imponemos ninguna voz por defecto hasta que tú la elijas.
            </p>
          </div>
          <span className={`studio-dock-status-badge ${configured ? "active-green" : ""}`}>
            <span className="studio-dock-status-dot" />
            <span>
              {configured === null
                ? "Verificando..."
                : configured
                ? keySource === "server_env"
                  ? "Conectado (.env.local)"
                  : "Conectado (Ajustes)"
                : "Falta API Key"}
            </span>
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
            gap: 14,
            marginTop: 4,
          }}
        >
          {/* Clave API de ElevenLabs */}
          <div
            style={{
              background: "#151624",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: 12,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <strong style={{ fontSize: "0.86rem", color: "#FFFFFF" }}>
              1. Clave de ElevenLabs (xi-api-key)
            </strong>
            <span style={{ fontSize: "0.74rem", color: "#94A3B8", lineHeight: 1.4 }}>
              Conecta tu clave para buscar en vivo miles de voces en la API oficial por idioma, hombre, mujer, niños o adulto.
            </span>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type={showKey ? "text" : "password"}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                aria-label="Clave API de ElevenLabs"
                style={{
                  flex: "1 1 180px",
                  minWidth: 0,
                  background: "#0D0E15",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  borderRadius: 8,
                  padding: "9px 12px",
                  color: "#FFFFFF",
                  fontSize: "0.8rem",
                }}
              />
              <button
                type="button"
                className="studio-action-button"
                onClick={() => setShowKey((s) => !s)}
                style={{ minHeight: 38, padding: "6px 12px" }}
              >
                <span>{showKey ? "Ocultar" : "Ver"}</span>
              </button>
              <button
                type="button"
                className="studio-action-button primary"
                onClick={handleSaveKeyAndSync}
                disabled={loadingVoices}
                style={{ minHeight: 38, padding: "6px 14px" }}
              >
                <span>{loadingVoices ? "Sincronizando..." : "Guardar y Buscar API"}</span>
              </button>
            </div>

            {statusError && (
              <span style={{ fontSize: "0.75rem", color: "#FCA5A5" }}>
                ⚠ {statusError}
              </span>
            )}
          </div>

          {/* Control Maestro de Voz Elegida por el Usuario */}
          <div
            style={{
              background: "#151624",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              borderRadius: 12,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <div>
                <strong style={{ fontSize: "0.86rem", color: "#FFFFFF" }}>
                  2. Activar Cambio de Voz IA en Vivo
                </strong>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.74rem", color: "#94A3B8" }}>
                    Voz elegida:{" "}
                    {settings.defaultVoiceId ? (
                      <strong style={{ color: "#4ADE80" }}>{settings.defaultVoiceName}</strong>
                    ) : (
                      <strong style={{ color: "#FBBF24" }}>Ninguna seleccionada</strong>
                    )}
                  </span>
                  {settings.defaultVoiceId && (
                    <button
                      type="button"
                      onClick={() => void handleClearDefaultVoice()}
                      style={{
                        background: "transparent",
                        border: "1px solid rgba(255,255,255,0.16)",
                        borderRadius: 6,
                        color: "#CBD5E1",
                        fontSize: "0.68rem",
                        padding: "2px 8px",
                        cursor: "pointer",
                      }}
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.enabled}
                disabled={!settings.defaultVoiceId}
                title={
                  settings.defaultVoiceId
                    ? "Encender o apagar voz IA en vivo"
                    : "Primero elige una voz de la lista o vía API"
                }
                onClick={() =>
                  persistSettings((prev) => ({ ...prev, enabled: !prev.enabled }))
                }
                style={{
                  minWidth: 68,
                  height: 34,
                  borderRadius: 999,
                  border: settings.enabled
                    ? "1px solid #22C55E"
                    : "1px solid rgba(255,255,255,0.18)",
                  background: settings.enabled ? "rgba(34, 197, 94, 0.22)" : "#0D0E15",
                  color: settings.enabled ? "#4ADE80" : "#CBD5E1",
                  fontWeight: 800,
                  fontSize: "0.76rem",
                  cursor: settings.defaultVoiceId ? "pointer" : "not-allowed",
                  opacity: settings.defaultVoiceId ? 1 : 0.5,
                  padding: "0 12px",
                }}
              >
                {settings.enabled ? "ON" : "OFF"}
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.76rem", color: "#CBD5E1", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={settings.monitorLocal}
                  onChange={(e) =>
                    persistSettings((prev) => ({ ...prev, monitorLocal: e.target.checked }))
                  }
                />
                <span>Escuchar mi voz transformada (audífonos)</span>
              </label>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.75rem", color: "#94A3B8" }}>
                <span>Bloque en vivo:</span>
                <select
                  value={settings.chunkDurationMs}
                  onChange={(e) =>
                    persistSettings((prev) => ({
                      ...prev,
                      chunkDurationMs: Number(e.target.value) || 2400,
                    }))
                  }
                  style={{
                    background: "#0D0E15",
                    border: "1px solid rgba(255,255,255,0.14)",
                    borderRadius: 8,
                    color: "#FFFFFF",
                    padding: "4px 8px",
                    fontSize: "0.75rem",
                  }}
                >
                  <option value={1800}>1.8 s (Más rápido)</option>
                  <option value={2400}>2.4 s (Equilibrado)</option>
                  <option value={3200}>3.2 s (Frases largas)</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* BLOQUE 2: IDIOMAS (AGREGABLES) + GÉNERO (HOMBRE/MUJER) + EDAD (NIÑOS/ADULTO) */}
      <div className="studio-dock-card">
        <div className="studio-dock-card-header">
          <div className="studio-dock-header-info">
            <h3 className="studio-dock-header-title">
              <Dashicon name="translation" size={16} /> Filtros de Voz por Idioma, Género y Edad
            </h3>
            <p className="studio-dock-header-subtitle">
              Escoge idioma (o agrega nuevos idiomas), hombre o mujer, y niños o adulto para consultar directamente la API de ElevenLabs.
            </p>
          </div>
          <button
            type="button"
            className="studio-action-button"
            onClick={() => setShowAddLanguage((v) => !v)}
            style={{ minHeight: 34, padding: "6px 12px", fontSize: "0.76rem" }}
          >
            <span>{showAddLanguage ? "Cerrar" : "+ Agregar Idioma"}</span>
          </button>
        </div>

        {/* Panel opcional para agregar un nuevo idioma */}
        {showAddLanguage && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              alignItems: "center",
              padding: 12,
              marginBottom: 12,
              background: "#0D0E15",
              borderRadius: 10,
              border: "1px solid rgba(236, 72, 153, 0.35)",
            }}
          >
            <input
              type="text"
              value={newLangLabel}
              onChange={(e) => setNewLangLabel(e.target.value)}
              placeholder="Nombre del idioma (ej. Árabe, Ruso, Catalán)"
              style={{
                flex: "1 1 200px",
                background: "#151624",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 8,
                padding: "8px 10px",
                color: "#FFFFFF",
                fontSize: "0.78rem",
              }}
            />
            <input
              type="text"
              value={newLangCode}
              onChange={(e) => setNewLangCode(e.target.value)}
              placeholder="Código ISO (ej. ar, ru, ca)"
              style={{
                flex: "0 1 150px",
                background: "#151624",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 8,
                padding: "8px 10px",
                color: "#FFFFFF",
                fontSize: "0.78rem",
              }}
            />
            <button
              type="button"
              className="studio-action-button primary"
              onClick={handleAddCustomLanguage}
              style={{ minHeight: 36, padding: "6px 14px", fontSize: "0.78rem" }}
            >
              <span>Agregar</span>
            </button>
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          {/* Idioma */}
          <div style={{ background: "#151624", borderRadius: 10, padding: 12, border: "1px solid rgba(255,255,255,0.06)" }}>
            <span style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "#CBD5E1", marginBottom: 8 }}>
              Idioma
            </span>
            <select
              aria-label="Seleccionar idioma de voz"
              value={settings.selectedLanguage}
              onChange={(e) => handleFilterChange({ language: e.target.value })}
              style={{
                width: "100%",
                background: "#0D0E15",
                border: "1px solid rgba(255,255,255,0.14)",
                borderRadius: 8,
                color: "#FFFFFF",
                padding: "8px 10px",
                fontSize: "0.8rem",
              }}
            >
              <option value="all">Todos los idiomas</option>
              {allLanguages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} ({lang.code}) {lang.isCustom ? "· Personalizado" : ""}
                </option>
              ))}
            </select>
            {settings.customLanguages.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {settings.customLanguages.map((cl) => (
                  <span
                    key={cl.code}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: "0.68rem",
                      background: "#0D0E15",
                      border: "1px solid rgba(255,255,255,0.14)",
                      borderRadius: 6,
                      padding: "2px 7px",
                      color: "#E2E8F0",
                    }}
                  >
                    {cl.label} ({cl.code})
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomLanguage(cl.code)}
                      style={{ background: "transparent", border: "none", color: "#FCA5A5", cursor: "pointer", padding: 0, fontSize: "0.72rem" }}
                      title="Quitar idioma"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Género: Hombre / Mujer */}
          <div style={{ background: "#151624", borderRadius: 10, padding: 12, border: "1px solid rgba(255,255,255,0.06)" }}>
            <span style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "#CBD5E1", marginBottom: 8 }}>
              Género (Hombre / Mujer)
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "female", label: "Mujer" },
                  { id: "male", label: "Hombre" },
                ] as const
              ).map((g) => {
                const active = settings.genderFilter === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => handleFilterChange({ gender: g.id })}
                    style={{
                      padding: "8px 6px",
                      borderRadius: 8,
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: active ? "rgba(236, 72, 153, 0.14)" : "#0D0E15",
                      border: active ? "1.5px solid #EC4899" : "1px solid rgba(255,255,255,0.1)",
                      color: "#FFFFFF",
                    }}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Etapa / Edad: Niños / Adulto */}
          <div style={{ background: "#151624", borderRadius: 10, padding: 12, border: "1px solid rgba(255,255,255,0.06)" }}>
            <span style={{ display: "block", fontSize: "0.74rem", fontWeight: 700, color: "#CBD5E1", marginBottom: 8 }}>
              Edad (Niños / Adulto)
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "child", label: "Niños" },
                  { id: "adult", label: "Adulto" },
                ] as const
              ).map((ag) => {
                const active = settings.ageGroupFilter === ag.id;
                return (
                  <button
                    key={ag.id}
                    type="button"
                    onClick={() => handleFilterChange({ ageGroup: ag.id })}
                    style={{
                      padding: "8px 6px",
                      borderRadius: 8,
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      background: active ? "rgba(236, 72, 153, 0.14)" : "#0D0E15",
                      border: active ? "1.5px solid #EC4899" : "1px solid rgba(255,255,255,0.1)",
                      color: "#FFFFFF",
                    }}
                  >
                    {ag.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* BLOQUE 3: ALCANCE — ¿EN QUÉ SECCIONES SE USA? (TODAS VS INDIVIDUAL) */}
      <div className="studio-dock-card">
        <div className="studio-dock-card-header">
          <div className="studio-dock-header-info">
            <h3 className="studio-dock-header-title">
              <Dashicon name="admin-generic" size={16} /> ¿En qué secciones usar la voz seleccionada?
            </h3>
            <p className="studio-dock-header-subtitle">
              Elige si la voz que escojas se aplica en todo el estudio o solo en cabinas puntuales.
            </p>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
          <button
            type="button"
            onClick={() => persistSettings((prev) => ({ ...prev, scopeMode: "all" }))}
            style={{
              textAlign: "left",
              padding: 14,
              borderRadius: 12,
              cursor: "pointer",
              background: settings.scopeMode === "all" ? "rgba(236, 72, 153, 0.12)" : "#151624",
              border:
                settings.scopeMode === "all"
                  ? "1.5px solid #EC4899"
                  : "1px solid rgba(255, 255, 255, 0.08)",
              color: "#FFFFFF",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "0.86rem" }}>Todas las secciones</strong>
              <span style={{ fontSize: "0.72rem", color: settings.scopeMode === "all" ? "#F472B6" : "#64748B", fontWeight: 700 }}>
                {settings.scopeMode === "all" ? "SELECCIONADO" : "Global"}
              </span>
            </div>
            <p style={{ margin: "6px 0 0 0", fontSize: "0.74rem", color: "#94A3B8", lineHeight: 1.4 }}>
              Tu voz elegida sonará automáticamente en CAM, TRY ON, DÚO, CLIPS y TIKTOK.
            </p>
          </button>

          <button
            type="button"
            onClick={() => persistSettings((prev) => ({ ...prev, scopeMode: "individual" }))}
            style={{
              textAlign: "left",
              padding: 14,
              borderRadius: 12,
              cursor: "pointer",
              background: settings.scopeMode === "individual" ? "rgba(236, 72, 153, 0.12)" : "#151624",
              border:
                settings.scopeMode === "individual"
                  ? "1.5px solid #EC4899"
                  : "1px solid rgba(255, 255, 255, 0.08)",
              color: "#FFFFFF",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "0.86rem" }}>Individual (Elegir secciones)</strong>
              <span style={{ fontSize: "0.72rem", color: settings.scopeMode === "individual" ? "#F472B6" : "#64748B", fontWeight: 700 }}>
                {settings.scopeMode === "individual" ? "SELECCIONADO" : "Por cabina"}
              </span>
            </div>
            <p style={{ margin: "6px 0 0 0", fontSize: "0.74rem", color: "#94A3B8", lineHeight: 1.4 }}>
              Actívala solo donde la necesites y mantén tu voz natural en las demás secciones.
            </p>
          </button>
        </div>

        {settings.scopeMode === "individual" && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 10,
              marginTop: 12,
              padding: 14,
              background: "#0D0E15",
              borderRadius: 12,
              border: "1px solid rgba(255,255,255,0.06)",
            }}
          >
            {VOICE_STUDIO_SECTIONS.map((sec) => {
              const active = Boolean(settings.enabledSections[sec.id]);
              return (
                <label
                  key={sec.id}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: 10,
                    borderRadius: 10,
                    cursor: "pointer",
                    background: active ? "rgba(34, 197, 94, 0.08)" : "#151624",
                    border: active
                      ? "1px solid rgba(34, 197, 94, 0.4)"
                      : "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => handleToggleSection(sec.id)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#FFFFFF" }}>
                      {sec.label}
                    </div>
                    <div style={{ fontSize: "0.71rem", color: "#94A3B8", marginTop: 2 }}>
                      {sec.description}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* BLOQUE 4: CABINA DE PRUEBA + CATÁLOGO DE VOCES + SELECCIÓN DIRECTA POR API */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        {/* Columna A: Probar Voz + Escoger vía API */}
        <div className="studio-dock-card">
          <div className="studio-dock-card-header">
            <div className="studio-dock-header-info">
              <h3 className="studio-dock-header-title">
                <Dashicon name="controls-play" size={16} /> Cabina de Prueba &amp; Selección por API
              </h3>
              <p className="studio-dock-header-subtitle">
                Prueba una voz grabando con tu micrófono o selecciona cualquier voz directamente por su ID vía API.
              </p>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div
              style={{
                background: "#151624",
                borderRadius: 10,
                padding: 12,
                border: "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <span style={{ fontSize: "0.74rem", color: "#94A3B8" }}>
                Voz seleccionada para probar:
              </span>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 4 }}>
                <strong style={{ fontSize: "0.9rem", color: selectedTestVoiceObj ? "#FFFFFF" : "#FBBF24" }}>
                  {selectedTestVoiceObj
                    ? selectedTestVoiceObj.name
                    : testVoiceId
                    ? testVoiceId
                    : "Haz clic en una voz de la lista →"}
                </strong>
                {selectedTestVoiceObj && settings.defaultVoiceId !== selectedTestVoiceObj.voice_id && (
                  <button
                    type="button"
                    className="studio-action-button"
                    disabled={apiSelecting}
                    onClick={() => void handleChooseVoiceAsDefault(selectedTestVoiceObj)}
                    style={{ minHeight: 30, padding: "4px 10px", fontSize: "0.74rem" }}
                  >
                    <span>Elegir esta voz</span>
                  </button>
                )}
              </div>
            </div>

            {/* Grabación / subida */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {!recordingSample ? (
                <button
                  type="button"
                  className="studio-action-button primary"
                  onClick={() => void startRecordingSample()}
                  style={{ flex: "1 1 170px", minHeight: 40 }}
                >
                  <Dashicon name="microphone" size={15} />
                  <span>Grabar mi voz (máx 8 s)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecordingSample}
                  style={{
                    flex: "1 1 170px",
                    minHeight: 40,
                    borderRadius: 10,
                    border: "1px solid #EF4444",
                    background: "rgba(239, 68, 68, 0.18)",
                    color: "#FCA5A5",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  ⏹ Detener grabación ({recordedSeconds}s / 8s)
                </button>
              )}

              <label
                className="studio-action-button"
                style={{ minHeight: 40, padding: "8px 12px", cursor: "pointer" }}
              >
                <span>Subir MP3/WAV</span>
                <input
                  type="file"
                  accept="audio/*"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    if (!f) return;
                    setSampleFile(f);
                    setSampleOriginalUrl((old) => {
                      if (old) URL.revokeObjectURL(old);
                      return URL.createObjectURL(f);
                    });
                    setSampleTransformedUrl(null);
                  }}
                />
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={{ fontSize: "0.74rem", color: "#CBD5E1" }}>
                Estabilidad: {Math.round(settings.stability * 100)}%
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.stability}
                  onChange={(e) =>
                    persistSettings((prev) => ({ ...prev, stability: Number(e.target.value) }))
                  }
                  style={{ width: "100%", marginTop: 4 }}
                />
              </label>
              <label style={{ fontSize: "0.74rem", color: "#CBD5E1" }}>
                Similitud de timbre: {Math.round(settings.similarityBoost * 100)}%
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.similarityBoost}
                  onChange={(e) =>
                    persistSettings((prev) => ({
                      ...prev,
                      similarityBoost: Number(e.target.value),
                    }))
                  }
                  style={{ width: "100%", marginTop: 4 }}
                />
              </label>
            </div>

            <button
              type="button"
              className="studio-action-button"
              onClick={() => void handleRunVoiceTest()}
              disabled={transformLoading || !sampleFile || !configured || !(testVoiceId || settings.defaultVoiceId)}
              style={{
                minHeight: 42,
                borderColor: configured && sampleFile && (testVoiceId || settings.defaultVoiceId) ? "#EC4899" : undefined,
                opacity: transformLoading || !sampleFile || !configured || !(testVoiceId || settings.defaultVoiceId) ? 0.6 : 1,
              }}
            >
              <span>
                {transformLoading
                  ? "Transformando audio en ElevenLabs..."
                  : "Probar transformación con ElevenLabs"}
              </span>
            </button>

            {sampleOriginalUrl && (
              <div style={{ background: "#0D0E15", padding: 10, borderRadius: 10 }}>
                <span style={{ display: "block", fontSize: "0.72rem", color: "#94A3B8", marginBottom: 4 }}>
                  Tu voz original ({sampleFile?.name}):
                </span>
                <audio controls src={sampleOriginalUrl} style={{ width: "100%", height: 34 }} />
              </div>
            )}

            {sampleTransformedUrl && (
              <div
                style={{
                  background: "rgba(34, 197, 94, 0.08)",
                  border: "1px solid rgba(34, 197, 94, 0.35)",
                  padding: 10,
                  borderRadius: 10,
                }}
              >
                <span style={{ display: "block", fontSize: "0.72rem", color: "#4ADE80", fontWeight: 700, marginBottom: 4 }}>
                  Resultado con ElevenLabs ({selectedTestVoiceObj?.name || testVoiceId}):
                </span>
                <audio controls src={sampleTransformedUrl} style={{ width: "100%", height: 34 }} />
              </div>
            )}

            {/* Selección directa de voz por medio de API */}
            <div
              style={{
                marginTop: 4,
                padding: 12,
                borderRadius: 10,
                background: "#0D0E15",
                border: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: "0.8rem", color: "#FFFFFF" }}>
                  Escoger voz por medio de API (Voice ID / Endpoint)
                </strong>
                <button
                  type="button"
                  onClick={() => setShowApiSnippet((s) => !s)}
                  style={{
                    background: "transparent",
                    border: "1px solid rgba(255,255,255,0.14)",
                    borderRadius: 6,
                    color: "#94A3B8",
                    fontSize: "0.68rem",
                    padding: "2px 8px",
                    cursor: "pointer",
                  }}
                >
                  {showApiSnippet ? "Ocultar API" : "Ver Endpoint API"}
                </button>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <input
                  type="text"
                  value={apiVoiceIdInput}
                  onChange={(e) => setApiVoiceIdInput(e.target.value)}
                  placeholder="Voice ID de ElevenLabs"
                  style={{
                    flex: "1 1 140px",
                    background: "#151624",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 8,
                    padding: "7px 10px",
                    color: "#FFFFFF",
                    fontSize: "0.76rem",
                  }}
                />
                <input
                  type="text"
                  value={apiVoiceNameInput}
                  onChange={(e) => setApiVoiceNameInput(e.target.value)}
                  placeholder="Nombre (opcional)"
                  style={{
                    flex: "1 1 110px",
                    background: "#151624",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 8,
                    padding: "7px 10px",
                    color: "#FFFFFF",
                    fontSize: "0.76rem",
                  }}
                />
                <button
                  type="button"
                  className="studio-action-button"
                  disabled={apiSelecting}
                  onClick={() => void handleSelectVoiceByApiId()}
                  style={{ minHeight: 34, padding: "6px 12px", fontSize: "0.75rem" }}
                >
                  <span>{apiSelecting ? "Aplicando..." : "Elegir vía API"}</span>
                </button>
              </div>

              {showApiSnippet && (
                <div style={{ marginTop: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <code style={{ fontSize: "0.7rem", color: "#93C5FD" }}>
                      POST {apiOrigin}/api/voice/selection
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(apiSamplePayload);
                        setCopiedApiSnippet(true);
                        setTimeout(() => setCopiedApiSnippet(false), 2000);
                      }}
                      style={{
                        background: "transparent",
                        border: "1px solid rgba(255,255,255,0.14)",
                        borderRadius: 6,
                        color: "#CBD5E1",
                        fontSize: "0.68rem",
                        padding: "2px 8px",
                        cursor: "pointer",
                      }}
                    >
                      {copiedApiSnippet ? "Copiado" : "Copiar JSON"}
                    </button>
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: 8,
                      borderRadius: 8,
                      background: "#07080D",
                      color: "#CBD5E1",
                      fontSize: "0.68rem",
                      overflowX: "auto",
                    }}
                  >
                    {apiSamplePayload}
                  </pre>
                </div>
              )}
            </div>

            {feedbackErr && (
              <p style={{ margin: 0, fontSize: "0.76rem", color: "#FCA5A5" }}>{feedbackErr}</p>
            )}
            {feedbackMsg && (
              <p style={{ margin: 0, fontSize: "0.76rem", color: "#4ADE80" }}>{feedbackMsg}</p>
            )}
          </div>
        </div>

        {/* Columna B: Catálogo de Voces filtradas desde API */}
        <div className="studio-dock-card">
          <div className="studio-dock-card-header">
            <div className="studio-dock-header-info">
              <h3 className="studio-dock-header-title">
                <Dashicon name="admin-users" size={16} /> Voces Disponibles ({voices.length})
              </h3>
              <p className="studio-dock-header-subtitle">
                Busca en tu cuenta o en la biblioteca de ElevenLabs según el idioma, género y edad elegidos.
              </p>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input
              type="text"
              value={voiceSearch}
              onChange={(e) => setVoiceSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void fetchVoicesStatus({
                    overrideKey: apiKeyInput.trim() || getStoredElevenLabsKey(),
                    search: voiceSearch,
                  });
                }
              }}
              placeholder="Buscar por nombre, acento o estilo (ej. niño, locutor)..."
              aria-label="Buscar voz de ElevenLabs"
              style={{
                flex: 1,
                minWidth: 0,
                background: "#0D0E15",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 8,
                padding: "9px 12px",
                color: "#FFFFFF",
                fontSize: "0.8rem",
              }}
            />
            <button
              type="button"
              className="studio-action-button"
              disabled={loadingVoices}
              onClick={() =>
                void fetchVoicesStatus({
                  overrideKey: apiKeyInput.trim() || getStoredElevenLabsKey(),
                  search: voiceSearch,
                })
              }
              style={{ minHeight: 38, padding: "6px 12px", fontSize: "0.76rem" }}
            >
              <span>{loadingVoices ? "Buscando..." : "Buscar API"}</span>
            </button>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              maxHeight: 420,
              overflowY: "auto",
              paddingRight: 4,
            }}
          >
            {voices.length === 0 ? (
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: "#151624",
                  border: "1px dashed rgba(255,255,255,0.16)",
                  color: "#CBD5E1",
                  fontSize: "0.78rem",
                  lineHeight: 1.5,
                }}
              >
                {!configured
                  ? "No hay voces en esta categoría dentro del catálogo base sin clave. Conecta tu API Key de ElevenLabs arriba y pulsa «Guardar y Buscar API» para cargar voces reales de niños, adultos e idiomas desde la biblioteca oficial."
                  : "No se encontraron voces en ElevenLabs con estos filtros. Prueba otro idioma o término de búsqueda."}
              </div>
            ) : (
              voices.map((voice) => {
                const isSelected = Boolean(settings.defaultVoiceId) && voice.voice_id === settings.defaultVoiceId;
                const isTesting = voice.voice_id === testVoiceId;
                const genderText =
                  voice.labels?.gender === "female"
                    ? "Mujer"
                    : voice.labels?.gender === "male"
                    ? "Hombre"
                    : voice.labels?.gender || "";
                const ageText = voice.labels?.age || "";
                const langText = voice.languages.slice(0, 3).join(", ");
                const tags = [genderText, ageText, langText].filter(Boolean).join(" · ");

                return (
                  <div
                    key={`${voice.source}-${voice.voice_id}`}
                    onClick={() => setTestVoiceId(voice.voice_id)}
                    style={{
                      background: isSelected
                        ? "rgba(236, 72, 153, 0.1)"
                        : isTesting
                        ? "#1B1D30"
                        : "#151624",
                      border: isSelected
                        ? "1.5px solid #EC4899"
                        : isTesting
                        ? "1px solid rgba(255,255,255,0.28)"
                        : "1px solid rgba(255,255,255,0.06)",
                      borderRadius: 10,
                      padding: "10px 12px",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.84rem", color: "#FFFFFF" }}>{voice.name}</strong>
                        {isSelected && (
                          <span
                            style={{
                              fontSize: "0.66rem",
                              fontWeight: 800,
                              color: "#4ADE80",
                              background: "rgba(34, 197, 94, 0.14)",
                              padding: "2px 6px",
                              borderRadius: 6,
                            }}
                          >
                            ELEGIDA
                          </span>
                        )}
                        {voice.source === "library" && (
                          <span
                            style={{
                              fontSize: "0.64rem",
                              color: "#93C5FD",
                              background: "rgba(59, 130, 246, 0.12)",
                              padding: "2px 6px",
                              borderRadius: 6,
                            }}
                          >
                            API Biblioteca
                          </span>
                        )}
                        {tags && (
                          <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>{tags}</span>
                        )}
                      </div>
                      {voice.description && (
                        <p style={{ margin: "3px 0 0 0", fontSize: "0.72rem", color: "#94A3B8", lineHeight: 1.35 }}>
                          {voice.description}
                        </p>
                      )}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {voice.preview_url && (
                        <button
                          type="button"
                          className="studio-action-button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePreviewUrl(voice);
                          }}
                          style={{ minHeight: 30, padding: "4px 10px", fontSize: "0.72rem" }}
                        >
                          <span>{previewingVoiceId === voice.voice_id ? "Pausar" : "Muestra"}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={apiSelecting}
                        className={`studio-action-button ${isSelected ? "primary" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleChooseVoiceAsDefault(voice);
                        }}
                        style={{ minHeight: 30, padding: "4px 10px", fontSize: "0.72rem" }}
                      >
                        <span>{isSelected ? "Activa" : "Elegir"}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
