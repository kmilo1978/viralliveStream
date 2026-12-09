# Arquitectura UX y Navegación Limpia — Virallive Stream (`spike-v0`)

**Fecha de actualización:** 2026-12-09  
**Objetivo:** Eliminar funcionalidades repetidas, separar claramente la **operación en vivo** de la **configuración única**, y ofrecer una navegación limpia, intuitiva y sin ruido visual.

---

## 1. Principio Rector de UX (3 Zonas Claras)

1. **Cabinas en Vivo (`CAM`, `TRY ON`, `DÚO`, `CLIPS`, `TIKTOK`)**:  
   Solo controles rápidos de 1 clic necesarios mientras transmites (cámara, micrófono, formato, interruptores `ON/OFF` de capas en pantalla, fondos y chat).
2. **Preparación & Automatización (`EXPLORE`, `CREATE`, `PRO`)**:  
   Herramientas para preparar contenido o programar automatizaciones antes de salir al aire, **sin repetir** el chat de cabina ni paneles de ajustes.
3. **Centro Único de Configuración (`AJUSTES`)**:  
   Credenciales técnicas, voz, transmisión RTMP/OBS, finanzas y documentación — configurados **una sola vez** en 5 apartados únicos sin duplicados.

---

## 2. Qué se unificó y qué duplicados se eliminaron

| Área | Antes (Duplicado) | Ahora (Unificado y Limpio) |
| :--- | :--- | :--- |
| **Voz (Voicemod, Local y ElevenLabs)** | Repetida en 3 lugares (`AJUSTES -> Voz IA`, `AJUSTES -> Voz & Finanzas` con otro conector ElevenLabs viejo, y `PRO -> Voz IA & Finanzas COP`). | **Un único apartado:** `AJUSTES -> Voz (En Vivo & IA)` con:<br>1. **Voicemod en Vivo (0 ms):** botón `Abrir Voicemod` (`voicemod://`), descarga y guía en 3 pasos + micrófono `selectedAudioId` conectado al directo.<br>2. **Filtros Locales Gratis (Web Audio):** Natural, Radio, Robot, Eco, Grave.<br>3. **ElevenLabs IA:** prueba con micrófono, idiomas agregables, género/edad, alcance global o por cabina y API `/api/voice/selection`. |
| **Finanzas y Consumo** | Mezclada con los controles de voz dentro de `Voz & Finanzas` (en `AJUSTES` y `PRO`). | **Apartado propio:** `AJUSTES -> Finanzas & Consumo` con la calculadora COP y el historial de consumo (`mode="finance_only"`). |
| **WhatsApp Técnico vs En Vivo** | Tokens de Webhook / Evolution / Meta Cloud API visibles dentro del dock derecho en vivo y duplicados en `AJUSTES -> WhatsApp & Agente IA`. | En el dock derecho de **CAM** (`dockMode={true}`) quedan solo controles rápidos (`ON/OFF`, número, mensaje, QR) y un acceso directo a `AJUSTES`. Toda la configuración técnica de APIs y Webhooks vive en `AJUSTES -> APIs & WhatsApp`. |
| **Transmisión, OBS y Videollamadas** | Repartida entre `AJUSTES -> Go Live`, `AJUSTES -> OBS Studio`, un banner grande debajo del monitor y dos botones llamados igual (`WhatsApp`) en la guía. | **Un único apartado:** `AJUSTES -> Transmisión & OBS` (Go Live RTMP + WebSocket OBS + URLs `/obs-overlay` y `/obs-stage` + Guía con etiquetas claras `WhatsApp Desktop` y `WhatsApp Web`). Debajo del monitor solo queda un botón compacto `Zoom / OBS`. |
| **Módulos PRO** | 5 subpestañas (2 repetían el chat en vivo y el panel de voz/finanzas). | Solo **3 subpestañas reales**: `Playlist Streaming (Loop 24/7)`, `Schedule or Go Live` y `OBS Studio & Alertas V2`. |
| **Monitor & Pie de página** | Botón `CONFIGURACIÓN` repetido encima del monitor + 7 enlaces de navegación duplicados en el footer. | Botón renombrado a **`Redes & Formato`**; pie de página limpio solo con marca y canales sociales compatibles. |

---

## 3. Mejoras de Estabilidad Aplicadas en Cabina

* **Sin salto automático a `OBS Virtual Camera`:** Si abres una segunda ventana mientras la primera ya usa la webcam física (`USB2.0 HD UVC WebCam`), la segunda ventana ya no cae en la pantalla del logo tachado de OBS; muestra la tarjeta de espera con el aviso claro indicando que la webcam está ocupada en otra pestaña/app. (`OBS Virtual Camera` solo se abre si el usuario la selecciona manualmente).
* **Micrófono conectado por defecto (`includeAudio = true`):** Permite que **`Micrófono (Voicemod)`** o el micrófono físico seleccionado en `Mic:` viaje realmente al stream en vivo (con respaldo automático solo de video si no hay micrófono, y cediendo el control a ElevenLabs cuando Voz IA está activa en esa sección).
* **Retorno limpio a `CAM` desde `PRO`, `AJUSTES` o `TIKTOK`:** Al desmontarse y volver a montarse el monitor `<video>`, el stream activo se re-enlaza automáticamente sin pantalla negra y restaura el formato `16:9` al salir de `TIKTOK`.
