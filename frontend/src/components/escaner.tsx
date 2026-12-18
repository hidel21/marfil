"use client";

import clsx from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Flashlight, FlashlightOff, RefreshCw, SwitchCamera } from "lucide-react";
import { Boton } from "./ui";

/**
 * El lector de códigos por cámara: QR y de barras (EAN, UPC, Code 128...).
 *
 * Usa la API nativa `BarcodeDetector` cuando el navegador la trae (Chrome en Android y
 * macOS) y, si no, la misma API implementada sobre ZXing en WebAssembly. El `.wasm` se
 * sirve desde la propia app (`/zxing/`, ver `scripts/copiar-wasm.mjs`): ningún CDN se
 * entera de qué escanea la tienda, y el mostrador no depende de un tercero.
 *
 * La cámara solo existe en contexto seguro (HTTPS o localhost). En producción Render da
 * HTTPS; si alguien abre la app por IP en la red local, el lector lo explica en vez de
 * quedarse en negro.
 */

export const FORMATOS = [
  "qr_code",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "code_93",
  "itf",
  "codabar",
  "data_matrix",
] as const;

type Detectado = { rawValue: string; format: string };
type Detector = { detect: (fuente: HTMLVideoElement) => Promise<Detectado[]> };

/**
 * Una etiqueta que sigue en el cuadro no cuenta dos veces: para volver a leer el mismo
 * código tiene que haber desaparecido de la cámara al menos este tiempo. Así contar
 * seis latas iguales es pasar seis latas, y no dejar una quieta frente al lente.
 */
const AUSENCIA_MS = 900;
const INTERVALO_MS = 140;

let detectorCompartido: Promise<Detector> | null = null;

async function crearDetector(): Promise<Detector> {
  type Nativo = {
    new (o: { formats: string[] }): Detector;
    getSupportedFormats: () => Promise<string[]>;
  };
  const nativo = (globalThis as unknown as { BarcodeDetector?: Nativo }).BarcodeDetector;
  if (nativo) {
    try {
      const soportados = await nativo.getSupportedFormats();
      // Sin EAN-13 o sin QR el nativo no sirve para una tienda: mejor ZXing.
      if (soportados.includes("ean_13") && soportados.includes("qr_code")) {
        return new nativo({ formats: FORMATOS.filter((f) => soportados.includes(f)) });
      }
    } catch {
      // Algunos Chrome de escritorio exponen la clase pero fallan al usarla.
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  prepareZXingModule({
    overrides: {
      locateFile: (ruta: string, prefijo: string) =>
        ruta.endsWith(".wasm") ? `/zxing/${ruta}` : prefijo + ruta,
    },
  });
  return new BarcodeDetector({ formats: [...FORMATOS] }) as unknown as Detector;
}

function obtenerDetector() {
  detectorCompartido ??= crearDetector().catch((e) => {
    detectorCompartido = null;
    throw e;
  });
  return detectorCompartido;
}

/** Un «bip» corto y una vibración: en el mostrador no se mira la pantalla al escanear. */
export function avisarLectura(bien = true) {
  try {
    navigator.vibrate?.(bien ? 50 : [80, 60, 80]);
    const Contexto =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Contexto) return;
    const ctx = new Contexto();
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = bien ? 1250 : 320;
    vol.gain.setValueAtTime(0.0001, ctx.currentTime);
    vol.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.01);
    vol.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (bien ? 0.12 : 0.3));
    osc.connect(vol).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (bien ? 0.13 : 0.32));
    osc.onended = () => void ctx.close();
  } catch {
    // El sonido es un extra: si el navegador no lo permite, la lectura sigue valiendo.
  }
}

type Estado =
  | { tipo: "apagado" }
  | { tipo: "iniciando" }
  | { tipo: "leyendo" }
  | { tipo: "error"; mensaje: string };

function mensajeDeError(e: unknown): string {
  const nombre = (e as { name?: string })?.name;
  if (nombre === "NotAllowedError" || nombre === "SecurityError")
    return "No diste permiso para usar la cámara. Actívalo en el candado de la barra de direcciones y vuelve a intentar.";
  if (nombre === "NotFoundError" || nombre === "OverconstrainedError")
    return "No encontramos una cámara en este equipo. Puedes escribir el código o usar una lectora USB.";
  if (nombre === "NotReadableError")
    return "La cámara está ocupada por otra aplicación. Ciérrala y vuelve a intentar.";
  return "No pudimos encender el lector. Puedes escribir el código o usar una lectora USB.";
}

export function Escaner({
  onCodigo,
  pausado = false,
  className,
}: {
  /** Se llama una vez por lectura (el mismo código, solo si salió del cuadro y volvió). */
  onCodigo: (codigo: string, formato: string) => void;
  /** Deja la cámara encendida pero deja de leer (p.ej. con un formulario abierto). */
  pausado?: boolean;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const flujo = useRef<MediaStream | null>(null);
  const ultimo = useRef<{ codigo: string; vistoEn: number }>({ codigo: "", vistoEn: 0 });
  const pausadoRef = useRef(pausado);
  const onCodigoRef = useRef(onCodigo);
  const [estado, setEstado] = useState<Estado>({ tipo: "apagado" });
  const [linterna, setLinterna] = useState<boolean | null>(null);
  const [camaras, setCamaras] = useState<MediaDeviceInfo[]>([]);
  const [camara, setCamara] = useState<string | undefined>(undefined);
  const [destello, setDestello] = useState(0);

  useEffect(() => {
    pausadoRef.current = pausado;
  }, [pausado]);
  useEffect(() => {
    onCodigoRef.current = onCodigo;
  }, [onCodigo]);

  const apagar = useCallback(() => {
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
    if (video.current) video.current.srcObject = null;
    setLinterna(null);
    setEstado({ tipo: "apagado" });
  }, []);

  const encender = useCallback(
    async (dispositivo?: string) => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setEstado({
          tipo: "error",
          mensaje:
            "La cámara solo funciona con una conexión segura (https). Abre el sistema desde su dirección https o usa una lectora USB.",
        });
        return;
      }
      flujo.current?.getTracks().forEach((t) => t.stop());
      setEstado({ tipo: "iniciando" });
      try {
        const [stream] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: dispositivo
              ? { deviceId: { exact: dispositivo }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          }),
          obtenerDetector(),
        ]);
        flujo.current = stream;
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play().catch(() => undefined);
        }
        const pista = stream.getVideoTracks()[0];
        const capacidades = (pista?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setLinterna(capacidades.torch ? false : null);
        setCamara(pista?.getSettings().deviceId);
        const dispositivos = await navigator.mediaDevices.enumerateDevices();
        setCamaras(dispositivos.filter((d) => d.kind === "videoinput"));
        setEstado({ tipo: "leyendo" });
      } catch (e) {
        flujo.current?.getTracks().forEach((t) => t.stop());
        flujo.current = null;
        setEstado({ tipo: "error", mensaje: mensajeDeError(e) });
      }
    },
    [],
  );

  // El bucle de lectura: un fotograma cada ~140 ms, nunca dos detecciones a la vez.
  useEffect(() => {
    if (estado.tipo !== "leyendo") return;
    let vivo = true;
    let temporizador: number | undefined;
    const leer = async () => {
      if (!vivo) return;
      const v = video.current;
      // En pausa se sigue mirando, pero sin avisar: así la etiqueta que quedó frente a
      // la cámara mientras se llenaba un formulario sigue «vista» y no se cuenta otra
      // vez al reanudar. Una pausa no es una ausencia.
      if (v && v.readyState >= 2) {
        try {
          const detector = await obtenerDetector();
          const hallados = await detector.detect(v);
          const primero = hallados.find((h) => h.rawValue?.trim());
          if (primero && vivo) {
            const codigo = primero.rawValue.trim();
            const ahora = performance.now();
            const repetido = ultimo.current.codigo === codigo && ahora - ultimo.current.vistoEn < AUSENCIA_MS;
            ultimo.current = { codigo, vistoEn: ahora };
            if (!repetido && !pausadoRef.current) {
              setDestello((n) => n + 1);
              onCodigoRef.current(codigo, primero.format);
            }
          }
        } catch {
          // Un fotograma que no se pudo leer no es un error: se intenta con el siguiente.
        }
      }
      if (vivo) temporizador = window.setTimeout(leer, INTERVALO_MS);
    };
    void leer();
    return () => {
      vivo = false;
      window.clearTimeout(temporizador);
    };
  }, [estado.tipo]);

  // Al salir de la pantalla la cámara se apaga: la luz verde no puede quedar prendida.
  useEffect(() => apagar, [apagar]);

  const alternarLinterna = async () => {
    const pista = flujo.current?.getVideoTracks()[0];
    if (!pista || linterna === null) return;
    try {
      await pista.applyConstraints({ advanced: [{ torch: !linterna } as MediaTrackConstraintSet] });
      setLinterna(!linterna);
    } catch {
      setLinterna(null);
    }
  };

  const siguienteCamara = () => {
    if (camaras.length < 2) return;
    const i = camaras.findIndex((c) => c.deviceId === camara);
    const siguiente = camaras[(i + 1) % camaras.length];
    if (siguiente) void encender(siguiente.deviceId);
  };

  const encendida = estado.tipo === "leyendo" || estado.tipo === "iniciando";

  return (
    <div className={clsx("overflow-hidden rounded-2xl border border-borde bg-navegacion", className)}>
      <div className="relative aspect-[4/3] w-full sm:aspect-video">
        <video
          ref={video}
          playsInline
          muted
          className={clsx("absolute inset-0 size-full object-cover", !encendida && "opacity-0")}
        />

        {encendida && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            {/* El marco guía: ancho para códigos de barras, alto suficiente para un QR. */}
            <div
              key={destello}
              className={clsx(
                "relative h-[46%] w-[72%] rounded-2xl border-2 border-white/85 shadow-[0_0_0_9999px_rgba(10,11,16,0.38)]",
                destello > 0 && "animate-[lectura_0.45s_ease-out]",
              )}
            >
              {estado.tipo === "leyendo" && !pausado && (
                <span className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded-full bg-[#2dd4bf]" />
              )}
            </div>
            <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-white">
              {estado.tipo === "iniciando"
                ? "Encendiendo la cámara…"
                : pausado
                  ? "Lector en pausa"
                  : "Apunta al código dentro del recuadro"}
            </p>
          </div>
        )}

        {!encendida && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">
            <div className="max-w-sm">
              <span className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-white/10">
                {estado.tipo === "error" ? <CameraOff className="size-7" /> : <Camera className="size-7" />}
              </span>
              {estado.tipo === "error" ? (
                <p className="text-sm text-white/85">{estado.mensaje}</p>
              ) : (
                <p className="text-sm text-white/80">
                  Usa la cámara del teléfono o de la computadora para leer códigos QR y de barras.
                </p>
              )}
              <Boton className="mt-4" onClick={() => void encender()}>
                {estado.tipo === "error" ? <RefreshCw className="size-4" /> : <Camera className="size-4" />}
                {estado.tipo === "error" ? "Intentar de nuevo" : "Encender cámara"}
              </Boton>
            </div>
          </div>
        )}
      </div>

      {encendida && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-3 py-2">
          <div className="flex gap-2">
            {linterna !== null && (
              <button
                type="button"
                onClick={() => void alternarLinterna()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-white/85 hover:bg-white/10"
              >
                {linterna ? <FlashlightOff className="size-4" /> : <Flashlight className="size-4" />}
                {linterna ? "Apagar luz" : "Luz"}
              </button>
            )}
            {camaras.length > 1 && (
              <button
                type="button"
                onClick={siguienteCamara}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-white/85 hover:bg-white/10"
              >
                <SwitchCamera className="size-4" />
                Cambiar cámara
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={apagar}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-white/85 hover:bg-white/10"
          >
            <CameraOff className="size-4" />
            Apagar cámara
          </button>
        </div>
      )}
    </div>
  );
}
