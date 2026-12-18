// Copia los motores de códigos (zxing-wasm) a public/zxing/ antes de compilar.
//
// Por defecto `barcode-detector` y `zxing-wasm` descargan su .wasm de un CDN (jsDelivr)
// la primera vez que se usan. Servirlos desde la propia app evita depender de un
// tercero en el mostrador, funciona detrás de un firewall y no le cuenta a nadie qué
// escanea la tienda. La versión queda fijada por package-lock, así que el .wasm siempre
// coincide con su JS.
//
//   zxing_reader.wasm  el lector (cámara)              ~0,9 MB, se carga al escanear
//   zxing_writer.wasm  el generador (etiquetas)        ~0,5 MB, se carga al imprimir
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const destino = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "zxing");
mkdirSync(destino, { recursive: true });
for (const archivo of ["reader/zxing_reader.wasm", "writer/zxing_writer.wasm"]) {
  const origen = require.resolve(`zxing-wasm/${archivo}`);
  copyFileSync(origen, join(destino, archivo.split("/")[1]));
}
console.log(`zxing (lector y generador) -> ${destino}`);
