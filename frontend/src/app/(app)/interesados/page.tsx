"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Ban, Download, Mail, MessageCircle, RotateCcw, Search } from "lucide-react";
import { Boton, Cargando, ErrorCarga, Input, Insignia, Tabla, Tarjeta, Td, Th, Titulo, Vacio } from "@/components/ui";
import { useActualizarInteresado, useInteresados } from "@/hooks/datos";
import { useSesion } from "@/hooks/sesion";
import { api, FalloApi } from "@/lib/api";
import { fechaHora, relativo } from "@/lib/formato";
import type { Interesado } from "@/lib/tipos";

/**
 * Interesados: quién se registró para probar la demo.
 *
 * Cada fila es una persona que dejó sus datos y aceptó que la contacten. «Entradas»
 * cuenta cuántas veces abrió la demo; bloquear le corta el acceso (y la ficha con la que
 * volvía sin el formulario). La cuenta demo no llega acá: el servidor se lo niega.
 */
export default function Interesados() {
  const { yo } = useSesion();
  const [buscar, setBuscar] = useState("");
  const lista = useInteresados(buscar.trim(), Boolean(yo && !yo.es_demo));
  const actualizar = useActualizarInteresado();

  async function exportar() {
    try {
      const archivo = await api.descargar("/interesados/exportar.csv");
      const url = URL.createObjectURL(archivo.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = archivo.nombre;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof FalloApi ? e.mensaje : "No pudimos descargarlo");
    }
  }

  async function cambiarAcceso(i: Interesado) {
    try {
      await actualizar.mutateAsync({ id: i.id, bloqueado: !i.bloqueado });
      toast.success(i.bloqueado ? `${i.nombre} puede volver a entrar` : `${i.nombre} ya no puede entrar a la demo`);
    } catch (e) {
      toast.error(e instanceof FalloApi ? e.mensaje : "No se pudo cambiar");
    }
  }

  if (yo?.es_demo) return <Vacio titulo="Esta pantalla no está disponible en la demo." />;

  const r = lista.data?.resumen;
  return (
    <>
      <Titulo
        detalle="Quién se registró para probar la demo y aceptó que lo contactes."
        accion={
          <Boton variante="secundario" onClick={exportar}>
            <Download className="size-4" />
            Exportar CSV
          </Boton>
        }
      >
        Interesados
      </Titulo>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["En total", r?.total],
          ["Últimos 7 días", r?.semana],
          ["Últimas 24 horas", r?.hoy],
          ["Volvieron a entrar", r?.volvieron],
        ].map(([etiqueta, valor]) => (
          <Tarjeta key={String(etiqueta)}>
            <p className="text-sm text-texto-suave">{etiqueta}</p>
            <p className="marca-titulo mt-1 text-3xl font-semibold">{valor ?? "—"}</p>
          </Tarjeta>
        ))}
      </div>

      <label className="relative mb-4 block">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
        <Input className="pl-10" placeholder="Buscar por nombre, correo, negocio o WhatsApp" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </label>

      {lista.isLoading ? (
        <Cargando que="Cargando interesados" />
      ) : lista.isError ? (
        <ErrorCarga que="los interesados" onReintentar={() => void lista.refetch()} />
      ) : !lista.data?.interesados.length ? (
        <Vacio titulo={buscar ? "Nadie coincide con esa búsqueda." : "Todavía no se registra nadie."} detalle="Cuando alguien pida la demo desde el sitio, aparece aquí." />
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th>Persona</Th>
              <Th>Negocio</Th>
              <Th>Contacto</Th>
              <Th>Se registró</Th>
              <Th className="text-right">Entradas</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {lista.data.interesados.map((i) => (
              <tr key={i.id} className={i.bloqueado ? "opacity-60" : undefined}>
                <Td>
                  <p className="font-medium">{i.nombre}</p>
                  <p className="text-xs text-texto-suave">
                    {i.pais}
                    {i.origen ? ` · llegó por ${i.origen}` : ""}
                  </p>
                  {i.bloqueado && <Insignia tono="critico">Bloqueado</Insignia>}
                </Td>
                <Td>
                  <p>{i.negocio}</p>
                  <p className="text-xs text-texto-suave">{i.tipo_negocio}</p>
                </Td>
                <Td>
                  <div className="flex flex-col gap-1">
                    <a className="inline-flex items-center gap-1.5 text-marca hover:underline" href={`https://wa.me/${i.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="size-3.5" />
                      {i.whatsapp}
                    </a>
                    <a className="inline-flex items-center gap-1.5 text-marca hover:underline" href={`mailto:${i.correo}`}>
                      <Mail className="size-3.5" />
                      {i.correo}
                    </a>
                  </div>
                </Td>
                <Td>
                  <p title={fechaHora(i.creado_at)}>{relativo(i.creado_at)}</p>
                  {i.ultima_entrada_at && <p className="text-xs text-texto-suave">última vez {relativo(i.ultima_entrada_at)}</p>}
                </Td>
                <Td className="text-right tabular-nums">{i.entradas}</Td>
                <Td className="text-right">
                  <Boton variante="fantasma" onClick={() => cambiarAcceso(i)} disabled={actualizar.isPending} title={i.bloqueado ? "Devolverle el acceso" : "Quitarle el acceso a la demo"}>
                    {i.bloqueado ? <RotateCcw className="size-4" /> : <Ban className="size-4" />}
                    {i.bloqueado ? "Desbloquear" : "Bloquear"}
                  </Boton>
                </Td>
              </tr>
            ))}
          </tbody>
        </Tabla>
      )}
    </>
  );
}
