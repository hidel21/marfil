"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { FalloApi } from "@/lib/api";
import { useSesion } from "@/hooks/sesion";
import { Marca } from "@/components/marca";
import { Aviso, Boton, Campo, Input, Tarjeta, InputClave } from "@/components/ui";

export default function Login() {
  const { entrar } = useSesion();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<FalloApi | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const sesion = await entrar(email, password);
      router.push(sesion.debe_cambiar_password ? "/ajustes/mi-clave" : "/dashboard");
    } catch (err) {
      setError(err instanceof FalloApi ? err : new FalloApi(0, {}));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden p-4 sm:p-6">
      <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-acento-suave blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-24 size-96 rounded-full bg-marca/10 blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="mx-auto mb-5 overflow-hidden rounded-3xl bg-navegacion shadow-sm">
          <div className="flex justify-center px-6 py-8">
            <Marca fondo="oscuro" tamano="md" />
          </div>
          <div className="franja-marca h-1" />
        </div>
        <Tarjeta className="w-full p-6 sm:p-7">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-marca-suave text-marca"><LockKeyhole className="size-5" /></div>
          <div><h1 className="marca-titulo text-2xl">Te damos la bienvenida</h1><p className="text-sm text-texto-suave">Ingresa para gestionar tu inventario.</p></div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <Campo etiqueta="Correo" requerido>
            <Input
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
            />
          </Campo>
          <Campo etiqueta="Contraseña" requerido>
            <InputClave
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Campo>

          {error && (
            <Aviso tono="critico" titulo={error.mensaje}>
              {error.sugerencia}
            </Aviso>
          )}

          <Boton type="submit" className="w-full" disabled={enviando}>
            {enviando ? "Entrando…" : "Entrar"}
          </Boton>
        </form>

        <p className="mt-4 text-center text-xs text-texto-suave">
          ¿Primera vez?{" "}
          <Link href="/activar" className="text-marca underline">
            Activa tu cuenta con el código
          </Link>
        </p>
        </Tarjeta>
        <p className="mt-4 text-center text-xs text-texto-suave">Acceso privado · Hideldev Stock</p>
      </div>
    </main>
  );
}
