"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Tags } from "lucide-react";
import { Boton, Campo, Cargando, Input, Insignia, Tarjeta, Titulo, Vacio } from "@/components/ui";
import { type AtributoProducto, useAtributos, useGuardarAtributo } from "@/hooks/datos";
import { FalloApi } from "@/lib/api";

/**
 * Los atributos de los productos: talla, color y los que el negocio necesite después.
 *
 * Son un catálogo y no columnas fijas para que agregar «Material» o «Largo» no requiera
 * tocar el sistema. Los valores son sugerencias: al crear un producto se puede escribir
 * otro, y el catálogo solo unifica la grafía («verde esmeralda» → «Verde esmeralda»).
 */

/** Los valores se editan como texto: uno por coma, que es como se dicen en voz alta. */
const aTexto = (valores: string[]) => valores.join(", ");
const aLista = (texto: string) =>
  texto
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

export default function Atributos() {
  const atributos = useAtributos(true);
  const [nuevo, setNuevo] = useState(false);

  return (
    <>
      <Titulo
        detalle="Cada combinación de atributos es una variante con su propio stock. El orden es también el del nombre: «Vestido Lino · M · Negro»."
        accion={
          <Boton onClick={() => setNuevo(!nuevo)}>
            <Plus className="size-4" />
            Nuevo atributo
          </Boton>
        }
      >
        Atributos de producto
      </Titulo>

      {nuevo && <FormularioNuevo alCerrar={() => setNuevo(false)} />}

      {atributos.isLoading ? (
        <Cargando que="Cargando atributos" />
      ) : !atributos.data?.length ? (
        <Vacio titulo="Todavía no hay atributos" detalle="Crea el primero: por ejemplo, Talla." />
      ) : (
        <div className="space-y-3">
          {atributos.data.map((a) => (
            <FilaAtributo key={a.id} atributo={a} />
          ))}
        </div>
      )}
    </>
  );
}

function FormularioNuevo({ alCerrar }: { alCerrar: () => void }) {
  const guardar = useGuardarAtributo();
  const [nombre, setNombre] = useState("");
  const [valores, setValores] = useState("");

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await guardar.mutateAsync({ nombre: nombre.trim(), valores: aLista(valores) });
      toast.success(`Atributo ${nombre.trim()} creado`, {
        description: "Ya aparece al crear un producto.",
      });
      alCerrar();
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo crear", { description: fallo?.sugerencia });
    }
  }

  return (
    <Tarjeta className="mb-5">
      <form onSubmit={enviar} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
        <Campo etiqueta="Nombre" requerido>
          <Input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Ej. Material"
            minLength={2}
            maxLength={60}
            required
            autoFocus
          />
        </Campo>
        <Campo etiqueta="Valores sugeridos" ayuda="Separados por coma. Se pueden ampliar después.">
          <Input
            value={valores}
            onChange={(e) => setValores(e.target.value)}
            placeholder="Ej. Lino, Seda, Algodón"
          />
        </Campo>
        <Boton type="submit" disabled={guardar.isPending || nombre.trim().length < 2}>
          Crear
        </Boton>
      </form>
    </Tarjeta>
  );
}

function FilaAtributo({ atributo }: { atributo: AtributoProducto }) {
  const guardar = useGuardarAtributo();
  const [nombre, setNombre] = useState(atributo.nombre);
  const [valores, setValores] = useState(aTexto(atributo.valores));
  const [orden, setOrden] = useState(String(atributo.orden));

  const cambio =
    nombre.trim() !== atributo.nombre ||
    aTexto(aLista(valores)) !== aTexto(atributo.valores) ||
    Number(orden) !== atributo.orden;

  async function aplicar(cuerpo: Partial<AtributoProducto>, aviso: string) {
    try {
      await guardar.mutateAsync({ id: atributo.id, ...cuerpo });
      toast.success(aviso);
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo guardar", { description: fallo?.sugerencia });
    }
  }

  return (
    <Tarjeta className={atributo.activo ? undefined : "opacity-70"}>
      <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,2fr)_6rem_auto] lg:items-end">
        <span className="grid size-11 place-items-center rounded-xl bg-acento-suave text-marca">
          <Tags className="size-5" />
        </span>
        <Campo etiqueta="Nombre">
          <Input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} />
        </Campo>
        <Campo etiqueta="Valores sugeridos">
          <Input value={valores} onChange={(e) => setValores(e.target.value)} />
        </Campo>
        <Campo etiqueta="Orden">
          <Input type="number" min="0" max="1000" value={orden} onChange={(e) => setOrden(e.target.value)} />
        </Campo>
        <div className="flex flex-wrap items-center gap-2">
          {cambio && (
            <Boton
              disabled={guardar.isPending || nombre.trim().length < 2}
              onClick={() =>
                aplicar(
                  { nombre: nombre.trim(), valores: aLista(valores), orden: Number(orden) || 0 },
                  `${nombre.trim()} actualizado`,
                )
              }
            >
              Guardar
            </Boton>
          )}
          <Boton
            variante="secundario"
            disabled={guardar.isPending}
            title={
              atributo.activo
                ? "Deja de pedirse al crear productos. Los que ya lo tienen lo conservan."
                : "Vuelve a pedirse al crear productos."
            }
            onClick={() =>
              aplicar(
                { activo: !atributo.activo },
                atributo.activo ? `${atributo.nombre} desactivado` : `${atributo.nombre} reactivado`,
              )
            }
          >
            {atributo.activo ? "Desactivar" : "Reactivar"}
          </Boton>
        </div>
      </div>
      <p className="mt-2 text-xs text-texto-suave">
        Clave <span className="font-mono">{atributo.clave}</span>
        {!atributo.activo && (
          <>
            {" "}
            · <Insignia tono="neutro">desactivado</Insignia>
          </>
        )}
      </p>
    </Tarjeta>
  );
}
