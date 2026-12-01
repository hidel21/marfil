"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { Check, Pencil, Phone, PhoneOff, UserPlus, X } from "lucide-react";
import { Dinero } from "@/components/dinero";
import {
  Aviso,
  Boton,
  Campo,
  Cargando,
  Input,
  Select,
  Tarjeta,
  Insignia,
  Tabla,
  Td,
  Th,
  Titulo,
  Vacio, ErrorCarga } from "@/components/ui";
import {
  useClientes,
  useCrearCliente,
  useEditarCliente,
  useGuardarTelefono,
} from "@/hooks/datos";
import { FalloApi } from "@/lib/api";
import { contar, telefonoLegible } from "@/lib/formato";
import { tonoPorMora } from "@/lib/semaforo";
import type { Cliente } from "@/lib/tipos";

/**
 * Clientes, y sobre todo: la carga de teléfonos.
 *
 * Es la pantalla que desbloquea la cobranza por WhatsApp. Ninguna fuente del negocio
 * tenía un teléfono —ni la base, ni el Excel original, ni el auditado—, así que hasta
 * que estos 14 números se carguen no se puede reclamar nada. Por eso el teléfono se
 * edita en la propia fila y no en una ficha aparte: son catorce, se hacen de una
 * sentada.
 */
export default function PaginaClientes() {
  return (
    <Suspense fallback={<Cargando />}>
      <Clientes />
    </Suspense>
  );
}

function Clientes() {
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [soloSinTelefono, setSoloSinTelefono] = useState(
    params.get("sin_telefono") === "1",
  );
  const [soloConDeuda, setSoloConDeuda] = useState(params.get("con_deuda") === "1");

  const clientes = useClientes({
    q: q.trim() || undefined,
    sin_telefono: soloSinTelefono || undefined,
    con_deuda: soloConDeuda || undefined,
  });

  // `null` = el formulario está cerrado; `0` = alta; un id = edición de ese cliente.
  const [editando, setEditando] = useState<number | null>(null);

  const filas = clientes.data ?? [];
  const pendientes = filas.filter((c) => !c.telefono_e164 && Number(c.deuda_usd) > 0);

  return (
    <>
      <Titulo detalle="Con su teléfono le puedes recordar sus pagos por WhatsApp.">
        Clientes
      </Titulo>

      <div className="mb-4">
        {editando === null ? (
          <Boton onClick={() => setEditando(0)}>
            <UserPlus className="size-4" />
            Nuevo cliente
          </Boton>
        ) : (
          <FormularioCliente
            cliente={editando ? filas.find((c) => c.id === editando) : undefined}
            onCerrar={() => setEditando(null)}
          />
        )}
      </div>

      {pendientes.length > 0 && (
        <div className="mb-5">
          <Aviso
            tono="critico"
            titulo={`${contar(pendientes.length, "cliente")} con deuda y sin teléfono`}
          >
            Es lo único que falta para poder cobrarles por WhatsApp. Se edita en la
            misma fila.
          </Aviso>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          placeholder="Buscar por nombre o alias…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={soloSinTelefono}
            onChange={(e) => setSoloSinTelefono(e.target.checked)}
          />
          Sin teléfono
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={soloConDeuda}
            onChange={(e) => setSoloConDeuda(e.target.checked)}
          />
          Con deuda
        </label>
      </div>

      {clientes.isError ? (
        <ErrorCarga que="las clientas" onReintentar={() => clientes.refetch()} />
      ) : clientes.isLoading ? (
        <Cargando que="Cargando clientas" />
      ) : filas.length === 0 ? (
        <Vacio titulo="No encontramos a esa clienta" />
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th>Clienta</Th>
              <Th>Teléfono</Th>
              <Th className="text-right">Debe</Th>
              <Th className="text-right">Atraso</Th>
              <Th className="text-right">Compras</Th>
              <Th>Notas</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {filas.map((c) => (
              <FilaCliente
                key={c.id}
                cliente={c}
                onEditar={() => setEditando(c.id)}
              />
            ))}
          </tbody>
        </Tabla>
      )}
    </>
  );
}

function FilaCliente({
  cliente: c,
  onEditar,
}: {
  cliente: Cliente;
  onEditar: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const guardar = useGuardarTelefono();

  async function onGuardar() {
    try {
      const r = await guardar.mutateAsync({ id: c.id, telefono: valor });
      toast.success(`${c.nombre} ya se puede notificar`, {
        description: telefonoLegible(
          (r as { telefono_e164?: string } | undefined)?.telefono_e164 ?? valor,
        ),
      });
      setEditando(false);
      setValor("");
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo guardar", {
        description: fallo?.sugerencia,
      });
    }
  }

  const deuda = Number(c.deuda_usd);

  return (
    <tr className="hover:bg-fondo/60">
      <Td>
        <div className="flex items-center gap-2">
          <span className="font-medium">{c.nombre}</span>
          {c.es_socio && <Insignia tono="marca">socia</Insignia>}
        </div>
        {c.alias && c.alias.length > 1 && (
          <span
            className="text-xs text-texto-suave"
            title="Grafías con las que aparece en el histórico"
          >
            {c.alias.join(" · ")}
          </span>
        )}
      </Td>

      <Td>
        {editando ? (
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              placeholder="0412-1234567"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onGuardar();
                if (e.key === "Escape") setEditando(false);
              }}
              className="w-36"
            />
            <Boton
              onClick={onGuardar}
              disabled={guardar.isPending || valor.length < 7}
              className="px-2 py-1"
            >
              <Check className="size-4" />
            </Boton>
          </div>
        ) : c.telefono_e164 ? (
          <button
            onClick={() => {
              setValor(telefonoLegible(c.telefono_e164));
              setEditando(true);
            }}
            className="flex items-center gap-1 text-xs tabular hover:underline"
          >
            <Phone className="size-3 text-ok" />
            {telefonoLegible(c.telefono_e164)}
          </button>
        ) : (
          <button
            onClick={() => setEditando(true)}
            className="flex items-center gap-1"
            title="Cargar el teléfono"
          >
            <Insignia tono={deuda > 0 ? "critico" : "neutro"}>
              <PhoneOff className="size-3" />
              cargar
            </Insignia>
          </button>
        )}
      </Td>

      <Td className="text-right">
        {deuda > 0 ? <Dinero valor={c.deuda_usd} /> : <span className="text-texto-suave">—</span>}
      </Td>
      <Td className="text-right">
        {c.dias_mora_maximo > 0 ? (
          <Insignia tono={tonoPorMora(c.dias_mora_maximo)}>
            {c.dias_mora_maximo} d
          </Insignia>
        ) : (
          <span className="text-texto-suave">—</span>
        )}
      </Td>
      <Td className="text-right tabular">{c.compras}</Td>
      <Td className="max-w-xs text-xs text-texto-suave">
        {c.notas && (
          <span title={c.notas}>
            {c.notas.length > 60 ? `${c.notas.slice(0, 60)}…` : c.notas}
          </span>
        )}
      </Td>
      <Td className="text-right">
        <button
          onClick={onEditar}
          title={`Editar ${c.nombre}`}
          aria-label={`Editar ${c.nombre}`}
          className="text-texto-suave hover:text-marca"
        >
          <Pencil className="size-4" />
        </button>
      </Td>
    </tr>
  );
}


/**
 * Alta y corrección de un cliente en el mismo formulario.
 *
 * Sin `cliente` es un alta; con él, una edición. Son el mismo conjunto de campos y
 * las mismas validaciones del servidor, así que separarlos en dos componentes solo
 * duplicaría el manejo de errores.
 *
 * El nombre es lo único obligatorio: obligar a cargar el teléfono en el alta llevaría
 * a inventarlo, y un número inventado es peor que uno ausente —el recordatorio se va
 * a un desconocido.
 */
function FormularioCliente({
  cliente,
  onCerrar,
}: {
  cliente?: Cliente;
  onCerrar: () => void;
}) {
  const crear = useCrearCliente();
  const editar = useEditarCliente();
  const [nombre, setNombre] = useState(cliente?.nombre ?? "");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState(cliente?.email ?? "");
  const [nivel, setNivel] = useState(cliente?.nivel_precio ?? "publico");
  const [plazo, setPlazo] = useState(
    cliente?.plazo_credito_dias != null ? String(cliente.plazo_credito_dias) : "",
  );
  const [notas, setNotas] = useState(cliente?.notas ?? "");

  const guardando = crear.isPending || editar.isPending;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const datos = {
      nombre: nombre.trim(),
      ...(telefono.trim() ? { telefono: telefono.trim() } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      nivel_precio: nivel,
      ...(plazo ? { plazo_credito_dias: Number(plazo) } : {}),
      ...(notas.trim() ? { notas: notas.trim() } : {}),
    };
    try {
      if (cliente) {
        await editar.mutateAsync({ id: cliente.id, ...datos });
        toast.success(`${datos.nombre} actualizado`);
      } else {
        await crear.mutateAsync(datos);
        toast.success(`${datos.nombre} agregado`);
      }
      onCerrar();
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo guardar", {
        description: fallo?.sugerencia,
      });
    }
  }

  return (
    <Tarjeta>
      <form onSubmit={enviar} className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="font-semibold">
            {cliente ? `Editar ${cliente.nombre}` : "Nuevo cliente"}
          </p>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="text-texto-suave hover:text-texto"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Campo etiqueta="Nombre" requerido>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} required minLength={2} />
          </Campo>
          <Campo
            etiqueta="Teléfono"
            ayuda={cliente?.telefono_e164 ? "Déjalo vacío para conservar el actual" : "Con código de país"}
          >
            <Input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder={cliente?.telefono_e164 ?? "0414 1234567"}
            />
          </Campo>
          <Campo etiqueta="Correo">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Campo>
          <Campo etiqueta="Qué precio paga" ayuda="Casi siempre «Precio normal».">
            <Select value={nivel} onChange={(e) => setNivel(e.target.value)}>
              <option value="publico">Precio normal</option>
              <option value="team">Precio de equipo (con descuento)</option>
              <option value="revendedor">Precio de revendedora</option>
            </Select>
          </Campo>
          <Campo etiqueta="Días para pagar a crédito" ayuda="Vacío: 15 días, el plazo de siempre.">
            <Input
              type="number"
              min={0}
              max={365}
              value={plazo}
              onChange={(e) => setPlazo(e.target.value)}
            />
          </Campo>
          <Campo etiqueta="Notas">
            <Input value={notas} onChange={(e) => setNotas(e.target.value)} />
          </Campo>
        </div>

        <div className="flex gap-2">
          <Boton type="submit" disabled={guardando || nombre.trim().length < 2}>
            {guardando ? "Guardando…" : cliente ? "Guardar cambios" : "Agregar cliente"}
          </Boton>
        </div>
      </form>
    </Tarjeta>
  );
}
