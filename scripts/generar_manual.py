"""Genera el manual de uso de Zafiro Shop en PDF.

    python scripts/generar_manual.py

Vive en el repo y no en un scratchpad porque el manual **envejece con la app**: cada
pantalla nueva lo desactualiza, y regenerarlo tiene que ser un comando, no volver a
escribirlo. Cuando cambie una pantalla, se edita la seccion correspondiente aca abajo.

Dos detalles de fpdf2 que cuesta descubrir:

- Las fuentes internas son latin-1 y parten el documento en la primera "o" acentuada,
  asi que se usa DejaVu Sans. **No hay DejaVuSans-Oblique** en la mayoria de las
  distribuciones: no se registra cursiva y el enfasis va en negrita.
- `footer()` corre al cerrar la pagina, cuando la portada ya dejo de ser la actual;
  por eso se detecta con `page_no() == 1` y no con una bandera.
"""

from __future__ import annotations

from pathlib import Path

from fpdf import FPDF, XPos, YPos

RAIZ = Path(__file__).resolve().parent.parent
FUENTES = Path("/usr/share/fonts/truetype/dejavu")
LOGO = RAIZ / "frontend" / "public" / "brand" / "zafiro-gema.png"
SALIDA = RAIZ / "docs" / "Manual-Zafiro-Shop.pdf"

TINTA = (28, 27, 31)  # Carbón
SUAVE = (110, 104, 96)
ACENTO = (11, 93, 75)  # Verde esmeralda
CHAMPAN = (184, 155, 106)
ESMERALDA_NOCHE = (7, 61, 50)
VINO = (107, 30, 46)
CREMA = (246, 241, 234)  # Marfil
BORDE = (228, 218, 203)
ALERTA = (107, 30, 46)  # Vinotinto
CREMA_ALERTA = (247, 234, 237)

URL = "https://zafiro-shop.onrender.com"
FECHA = "Diciembre de 2026"


class Manual(FPDF):
    def __init__(self) -> None:
        super().__init__(format="A4", unit="mm")
        self.set_auto_page_break(True, margin=22)
        self.add_font("DejaVu", "", str(FUENTES / "DejaVuSans.ttf"))
        self.add_font("DejaVu", "B", str(FUENTES / "DejaVuSans-Bold.ttf"))
        self.set_margins(20, 20, 20)

    @property
    def ancho_util(self) -> float:
        return self.w - self.l_margin - self.r_margin

    def footer(self) -> None:
        if self.page_no() == 1:
            return
        self.set_y(-16)
        self.set_font("DejaVu", "", 7.5)
        self.set_text_color(*SUAVE)
        self.cell(0, 5, "Zafiro Shop  ·  Manual de uso", align="L")
        self.set_x(-30)
        self.cell(10, 5, str(self.page_no() - 1), align="R")

    # -------------------------------------------------------------------- bloques
    def h1(self, numero: str, texto: str) -> None:
        self.add_page()
        self.set_font("DejaVu", "B", 9)
        self.set_text_color(*ACENTO)
        self.cell(0, 6, numero, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_font("DejaVu", "B", 19)
        self.set_text_color(*TINTA)
        self.multi_cell(0, 8.5, texto, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(1.5)
        self.set_draw_color(*ACENTO)
        self.set_line_width(0.7)
        self.line(self.l_margin, self.get_y(), self.l_margin + 26, self.get_y())
        self.ln(5)

    def h2(self, texto: str) -> None:
        if self.get_y() > 235:
            self.add_page()
        self.ln(2.5)
        self.set_font("DejaVu", "B", 12)
        self.set_text_color(*TINTA)
        self.multi_cell(0, 6.5, texto, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(1)

    def p(self, texto: str) -> None:
        self.set_font("DejaVu", "", 9.6)
        self.set_text_color(*TINTA)
        self.multi_cell(0, 5.3, texto, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(2)

    def pasos(self, items: list[str]) -> None:
        for i, texto in enumerate(items, 1):
            if self.get_y() > 258:
                self.add_page()
            y = self.get_y()
            self.set_fill_color(*ACENTO)
            self.set_text_color(255, 255, 255)
            self.set_font("DejaVu", "B", 8)
            self.ellipse(self.l_margin, y + 0.4, 5, 5, style="F")
            self.set_xy(self.l_margin, y + 1.1)
            self.cell(5, 3.6, str(i), align="C")
            self.set_xy(self.l_margin + 8, y)
            self.set_font("DejaVu", "", 9.6)
            self.set_text_color(*TINTA)
            self.multi_cell(
                self.ancho_util - 8, 5.3, texto, align="L",
                new_x=XPos.LMARGIN, new_y=YPos.NEXT,
            )
            self.ln(1.6)
        self.ln(1)

    def vinetas(self, items: list[tuple[str, str]]) -> None:
        for titulo, cuerpo in items:
            if self.get_y() > 255:
                self.add_page()
            y = self.get_y()
            self.set_fill_color(*ACENTO)
            self.rect(self.l_margin + 0.6, y + 2, 1.6, 1.6, style="F")
            self.set_xy(self.l_margin + 6, y)
            ancho = self.ancho_util - 6
            self.set_font("DejaVu", "B", 9.6)
            self.set_text_color(*TINTA)
            self.multi_cell(ancho, 5.3, titulo, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            if cuerpo:
                self.set_x(self.l_margin + 6)
                self.set_font("DejaVu", "", 9.6)
                self.set_text_color(*SUAVE)
                self.multi_cell(ancho, 5.1, cuerpo, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            self.ln(1.8)
        self.ln(0.5)

    def nota(self, titulo: str, cuerpo: str, alerta: bool = False) -> None:
        ancho = self.ancho_util
        self.set_font("DejaVu", "", 9.3)
        # Se mide el texto ya maquetado: estimarlo por ancho de cadena dejaba los
        # recuadros con un blanco de sobra al pie.
        lineas = self.multi_cell(ancho - 12, 4.9, cuerpo, dry_run=True, output="LINES")
        alto = 3.4 + 4.6 + len(lineas) * 4.9 + 3.6
        if self.get_y() + alto > 266:
            self.add_page()
        y0 = self.get_y()
        self.set_fill_color(*(CREMA_ALERTA if alerta else CREMA))
        self.set_draw_color(*(ALERTA if alerta else BORDE))
        self.set_line_width(0.2)
        self.rect(self.l_margin, y0, ancho, alto, style="DF")
        self.set_fill_color(*(ALERTA if alerta else ACENTO))
        self.rect(self.l_margin, y0, 1.4, alto, style="F")
        self.set_xy(self.l_margin + 6, y0 + 3.4)
        self.set_font("DejaVu", "B", 9.3)
        self.set_text_color(*(ALERTA if alerta else ACENTO))
        self.cell(0, 4.6, titulo, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_x(self.l_margin + 6)
        self.set_font("DejaVu", "", 9.3)
        self.set_text_color(*TINTA)
        self.multi_cell(ancho - 12, 4.9, cuerpo, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_y(y0 + alto + 4)

    def tabla(self, cabeceras: list[str], filas: list[list[str]], pesos: list[float]) -> None:
        ancho = self.ancho_util
        anchos = [ancho * peso for peso in pesos]
        if self.get_y() + 12 + len(filas) * 7 > 268:
            self.add_page()
        self.set_font("DejaVu", "B", 8.6)
        self.set_fill_color(*TINTA)
        self.set_text_color(255, 255, 255)
        for w, texto in zip(anchos, cabeceras):
            self.cell(w, 7.5, "  " + texto, fill=True)
        self.ln(7.5)
        self.set_font("DejaVu", "", 8.8)
        for i, fila in enumerate(filas):
            altos = [
                len(self.multi_cell(w - 4, 4.6, celda, dry_run=True, output="LINES"))
                for w, celda in zip(anchos, fila)
            ]
            alto = max(altos) * 4.6 + 3.4
            if self.get_y() + alto > 270:
                self.add_page()
            y0 = self.get_y()
            x = self.l_margin
            self.set_fill_color(*(CREMA if i % 2 == 0 else (255, 255, 255)))
            self.rect(x, y0, ancho, alto, style="F")
            for w, celda in zip(anchos, fila):
                self.set_xy(x + 2, y0 + 1.7)
                self.set_text_color(*TINTA)
                self.multi_cell(w - 4, 4.6, celda, align="L")
                x += w
            self.set_draw_color(*BORDE)
            self.set_line_width(0.1)
            self.line(self.l_margin, y0 + alto, self.l_margin + ancho, y0 + alto)
            self.set_y(y0 + alto)
        self.ln(4)

    def cubierta(self) -> None:
        """Como la portada de la propuesta de identidad: esmeralda noche y la gema."""
        self.add_page()
        self.set_fill_color(*ESMERALDA_NOCHE)
        self.rect(0, 0, self.w, self.h, style="F")
        self.set_fill_color(*VINO)
        self.rect(0, self.h - 6, self.w, 6, style="F")
        self.set_draw_color(*CHAMPAN)
        self.set_line_width(0.25)
        self.rect(9, 9, self.w - 18, self.h - 24)
        if LOGO.exists():
            self.image(str(LOGO), x=(self.w - 46) / 2, y=48, w=46)

        def centrado(y: float, alto: float, texto: str) -> None:
            # Vuelve a x=0 en cada linea: tras un cell con new_x=LMARGIN el cursor
            # queda en el margen y el centrado sale corrido.
            self.set_xy(0, y)
            self.cell(self.w, alto, texto, align="C")

        self.set_font("DejaVu", "", 34)
        self.set_char_spacing(9)
        self.set_text_color(*CREMA)
        centrado(104, 14, "ZAFIRO")
        self.set_char_spacing(4)
        self.set_font("DejaVu", "", 10)
        self.set_text_color(*CHAMPAN)
        centrado(120, 6, "SHOP")
        self.set_char_spacing(0)
        self.set_draw_color(*CHAMPAN)
        self.set_line_width(0.4)
        self.line(self.w / 2 - 32, 123, self.w / 2 - 12, 123)
        self.line(self.w / 2 + 12, 123, self.w / 2 + 32, 123)
        self.set_font("DejaVu", "B", 20)
        self.set_text_color(*CREMA)
        centrado(146, 10, "Manual de uso")
        self.set_font("DejaVu", "", 10.5)
        self.set_text_color(*CHAMPAN)
        centrado(158, 6, "Para la administradora de la tienda")
        self.set_font("DejaVu", "", 9)
        self.set_text_color(*CREMA)
        centrado(250, 5, URL)
        centrado(255, 5, FECHA)


def construir() -> Path:
    pdf = Manual()
    pdf.cubierta()

    # ----------------------------------------------------------------------- 1
    pdf.h1("PASO 1", "Tu primer día")
    pdf.p(
        "Zafiro Shop se usa desde el navegador, sin instalar nada. Funciona igual en el "
        "teléfono y en la computadora. La dirección es siempre la misma:"
    )
    pdf.set_font("DejaVu", "B", 11)
    pdf.set_text_color(*ACENTO)
    pdf.multi_cell(0, 6, URL, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(3)
    pdf.pasos([
        "Entra con tu correo y la contraseña que te dieron.",
        "El sistema te va a pedir que elijas una contraseña nueva. Hazlo: desde ese "
        "momento solo tú la conoces.",
        "Llegas al Inicio. Arriba tienes los dos botones que vas a usar todos los días: "
        "«Nueva venta» y «Registrar pago».",
    ])
    pdf.nota(
        "Guarda la página en tu teléfono",
        "En el navegador del teléfono, toca el menú y elige «Agregar a la pantalla de "
        "inicio». Te queda un ícono con la gema de Zafiro, como una aplicación.",
    )
    pdf.h2("Si la primera vez del día tarda")
    pdf.p(
        "Si nadie entró en un rato, la primera carga puede tardar hasta un minuto. No es "
        "una falla: el sistema se estaba «despertando». Espera y después va rápido."
    )

    # ----------------------------------------------------------------------- 2
    pdf.h1("PASO 2", "Cómo está organizado")
    pdf.p(
        "En la computadora el menú está a la izquierda. En el teléfono está abajo: "
        "Inicio, Vender, Cobrar, Caja y «Más», que abre todo lo demás."
    )
    pdf.tabla(
        ["Grupo", "Qué hay", "Para qué"],
        [
            ["Día a día", "Inicio, Nueva venta, Registrar pago, Por cobrar, Caja",
             "Lo que haces todos los días."],
            ["Tienda", "Prendas, Clientas, Compras de mercancía, Gastos",
             "Lo que vendes, a quién, lo que compras y lo que gastas."],
            ["Cómo va", "Ventas y cobros, Ganancias, Descargar reportes",
             "Para mirar cómo va el negocio."],
            ["Configuración", "Cómo te pagan, tus precios, tallas y colores…",
             "Lo que se arregla una vez y casi no se toca."],
        ],
        [0.2, 0.42, 0.38],
    )
    pdf.p(
        "En el Inicio ves cuánto vendiste y cuánto te pagaron este mes, cuánto te deben, "
        "y avisos cuando algo necesita tu atención (pagos por verificar, prendas sin "
        "costo o por agotarse). Toca el aviso y te lleva a donde hay que resolverlo."
    )

    # ----------------------------------------------------------------------- 3
    pdf.h1("PASO 3", "Deja tu tienda lista")
    pdf.p(
        "La primera vez, el Inicio te muestra una guía «Deja tu tienda lista» con cuatro "
        "pasos. Cada uno se marca solo cuando lo terminas. Vale la pena hacerlos antes "
        "de la primera venta."
    )
    pdf.vinetas([
        ("1. Configura cómo te pagan",
         "Banco, cédula, teléfono y titular del pago móvil. Salen en los recordatorios "
         "que les mandas a tus clientas. Sin esto no se pueden preparar."),
        ("2. Revisa tus precios",
         "Cuánto le ganas a cada prenda cuando te pagan en bolívares y cuando te pagan en "
         "dólares. Escribes el porcentaje (por ejemplo 70) y el sistema te muestra a "
         "cuánto se vendería una prenda de $10."),
        ("3. Agrega tus primeras prendas",
         "Con su talla, color, lo que te costaron y cuántas tienes. Lo explica el paso 4."),
        ("4. Anota el dinero con el que empiezas",
         "En Caja, «Dinero que tenía al empezar». Así la caja muestra lo que de verdad "
         "tienes."),
    ])
    pdf.nota(
        "Los precios vienen con valores de otra tienda",
        "Ganancia de 70 % en dólares y 120 % en bolívares sobre lo que te costó la prenda. "
        "Cámbialos por los tuyos antes de vender.",
        alerta=True,
    )

    # ----------------------------------------------------------------------- 4
    pdf.h1("PASO 4", "Tus prendas")
    pdf.p(
        "Menú Tienda → Prendas. Cada talla y cada color es una prenda aparte, con sus "
        "propias unidades: el vestido de lino talla S y el talla M son dos cosas "
        "distintas en tu estante. El nombre se arma solo: «Vestido Lino · M · Verde "
        "esmeralda»."
    )
    pdf.h2("Cargar una prenda")
    pdf.pasos([
        "Toca «Nueva prenda».",
        "Escribe qué prenda es (Vestido Lino) y, si quieres, la categoría (Vestidos).",
        "Escribe cuánto te costó. Con eso el sistema calcula el precio de venta.",
        "Elige la talla y el color. Si el que necesitas no está en la lista, escríbelo.",
        "Escribe cuántas tienes ahora.",
        "Mira abajo cómo se va a llamar y toca «Guardar».",
    ])
    pdf.nota(
        "Para cargar varias tallas o colores del mismo modelo",
        "Usa «Guardar y agregar otra talla o color»: se queda el modelo, la categoría y "
        "el costo, y solo cambias la talla o el color de la siguiente.",
    )
    pdf.h2("Cambiar las unidades")
    pdf.p(
        "Cada prenda tiene «Cambiar unidades». Escribe cuántas hay ahora y por qué cambia "
        "(por ejemplo «conté el inventario»). Las ventas y las compras las suman o restan "
        "solas: esto es para cuando cuentas y no coincide."
    )
    pdf.h2("Ocultar una prenda")
    pdf.p(
        "«Ocultar del catálogo» hace que deje de aparecer al vender. No se borra: sus ventas "
        "siguen ahí. Si te equivocas, el aviso trae «Deshacer»; y con «Mostrar también las "
        "ocultas» la puedes volver a ofrecer."
    )
    pdf.p(
        "Las prendas que guardaste sin costo aparecen en «Prendas sin costo». Mientras no "
        "lo cargues, no tienen precio."
    )
    pdf.h2("Agregar otros datos")
    pdf.p(
        "Talla y color vienen de entrada. En Configuración → «Tallas, colores y más» puedes "
        "agregar otros (material, largo, estilo), cambiar sus valores y el orden en que "
        "aparecen en el nombre."
    )

    # ----------------------------------------------------------------------- 5
    pdf.h1("PASO 5", "Vender")
    pdf.p("Botón «Nueva venta» del Inicio, o «Vender» abajo en el teléfono. Son cuatro pasos:")
    pdf.pasos([
        "¿Cómo te paga? En bolívares o en dólares/USDT. Va primero porque de eso depende "
        "el precio.",
        "¿Qué se lleva? Escribe el nombre de la prenda y elígela. El precio aparece solo; "
        "puedes cambiar la cantidad.",
        "¿Quién compra? Elige a la clienta. Si es nueva, toca «Nueva clienta» y escribe "
        "su nombre y su teléfono, sin salir de la venta.",
        "¿Cómo queda esta venta? «Pagó todo», «Pagó una parte» o «Paga después». Si pagó, "
        "elige con qué pagó y, en pago móvil, el número de referencia. Si debe algo, "
        "elige el día en que va a pagar.",
    ])
    pdf.p(
        "A la derecha (o abajo, en el teléfono) ves el resumen: el total en dólares y en "
        "bolívares con la tasa BCV del día, lo que queda debiendo y cuándo. Toca «Guardar "
        "venta y pago» y listo: la venta y el pago quedan guardados juntos."
    )
    pdf.nota(
        "Si la clienta ya debe algo",
        "Al elegirla aparece un aviso con lo que debe. Míralo antes de darle más crédito.",
    )
    pdf.h2("Si el sistema te avisa del precio")
    pdf.p(
        "Si cobras distinto del precio configurado, aparece un aviso con tres salidas: "
        "usar el precio configurado, cambiar arriba cómo te paga (a veces es eso), o dejar "
        "tu precio escribiendo por qué (clienta frecuente, promoción). Nada se prohíbe; "
        "solo te pide que lo hagas a propósito."
    )
    pdf.p(
        "Si no hay unidades suficientes, el sistema te deja marcar que es una venta por "
        "encargo y la prenda llega después."
    )

    # ----------------------------------------------------------------------- 6
    pdf.h1("PASO 6", "Cobrar")
    pdf.p("Cuando una clienta te paga algo que debía: «Registrar pago» (o «Cobrar» en el teléfono).")
    pdf.pasos([
        "Elige quién pagó. Al lado de cada nombre ves cuánto debe.",
        "Si tiene varias compras pendientes, elige cuál está pagando. Si tiene una sola, "
        "se elige sola.",
        "Elige con qué pagó y escribe cuánto. En bolívares ves la tasa BCV de ese día; si "
        "acordaron otra, toca «Usar otra tasa».",
        "Si te pagó otro día, cambia la fecha. Escribe la referencia si fue pago móvil.",
        "Revisa a la derecha cuánto quedará debiendo y toca «Registrar pago».",
    ])
    pdf.nota(
        "Si te pagó de más",
        "El sistema no lo acepta en silencio: te avisa cuánto sobra. Corrige el monto, o "
        "registra lo que debía en esa compra y el resto en otra compra suya.",
    )

    # ----------------------------------------------------------------------- 7
    pdf.h1("PASO 7", "Quién te debe")
    pdf.p(
        "Menú → Por cobrar. Arriba ves cuánto te deben en total y cuántas clientas tienen "
        "atraso. Abajo, una tarjeta por clienta con lo que debe, desde cuándo y su último "
        "pago. Puedes buscarla por nombre o filtrar: Todas, Con atraso, Vencen pronto."
    )
    pdf.vinetas([
        ("Registrar pago", "Abre el cobro con esa clienta ya elegida."),
        ("Recordar por WhatsApp", "Prepara el mensaje con lo que debe y tus datos de pago. "
         "Tocas «Abrir en WhatsApp» y lo envías tú."),
        ("Ver sus compras", "Cada compra con lo que falta, sus pagos y la opción de anularla."),
    ])
    pdf.p(
        "«Vence pronto» quiere decir que le toca pagar en los próximos 3 días: es el mejor "
        "momento para recordarle. Si una clienta no tiene teléfono, la tarjeta te ofrece "
        "«Agregar su teléfono»."
    )

    # ----------------------------------------------------------------------- 8
    pdf.h1("PASO 8", "Verificar los pagos en el banco")
    pdf.p(
        "Un pago anotado no siempre es un pago que llegó. En Caja (o en Configuración → "
        "Pagos por verificar) están los pagos que todavía no comparaste con tu cuenta. El "
        "número rojo del menú dice cuántos faltan."
    )
    pdf.pasos([
        "Abre la app de tu banco al lado.",
        "Marca los pagos que sí ves en tu cuenta y toca «Confirmar».",
        "Si uno no llegó, toca «Rechazar» y escribe por qué. La clienta vuelve a deberlo.",
    ])

    # ----------------------------------------------------------------------- 9
    pdf.h1("PASO 9", "Tu caja")
    pdf.p(
        "Menú → Caja. Sube con cada pago de tus clientas y baja con cada compra de "
        "mercancía y cada gasto. Todo eso aparece solo."
    )
    pdf.vinetas([
        ("Saldo registrado", "Todo lo que entró menos lo que salió, en dólares."),
        ("Confirmado", "La parte que ya comprobaste en el banco."),
        ("Por verificar", "Pagos anotados que todavía no comprobaste (paso 8)."),
    ])
    pdf.p("Lo único que anotas tú, con los botones de arriba:")
    pdf.vinetas([
        ("Puse dinero en la tienda", "Por ejemplo, plata tuya para comprar mercancía."),
        ("Saqué dinero para mí", "Lo que te llevas."),
        ("Dinero que tenía al empezar", "Una sola vez, al comenzar a usar el sistema."),
        ("Corregir el saldo", "Si cuentas la plata y no coincide con lo anotado."),
    ])
    pdf.p(
        "Abajo ves cada movimiento con cuánto quedó después, y puedes elegir «Este mes» o "
        "«Mes pasado». También ves lo que entró y salió en cada moneda."
    )

    # ---------------------------------------------------------------------- 10
    pdf.h1("PASO 10", "Compras de mercancía y gastos")
    pdf.p(
        "Compras de mercancía: cuando compras prendas para vender. Cada línea suma "
        "unidades a la prenda y anota lo que pagaste o lo que quedaste debiendo al "
        "proveedor."
    )
    pdf.p(
        "Gastos: lo que cuesta mantener la tienda (publicidad, envíos, empaques). Toca "
        "«Anotar un gasto», elige si lo pagaste en bolívares o en dólares y escribe el "
        "monto: en bolívares, el sistema lo convierte con la tasa BCV del día."
    )

    # ---------------------------------------------------------------------- 11
    pdf.h1("PASO 11", "Corregir un error")
    pdf.p(
        "Todo se puede corregir, y nada se borra: queda lo que pasó y su corrección. "
        "Siempre te pide un motivo corto, para que dentro de un mes se entienda qué pasó."
    )
    pdf.h2("Anular un pago")
    pdf.p(
        "En Por cobrar → Ver sus compras → Ver pagos, cada pago tiene «Anular este pago». "
        "Te pregunta por qué:"
    )
    pdf.vinetas([
        ("Lo cargué mal", "El monto o la clienta estaban equivocados. Se corrige en la "
         "fecha original del pago."),
        ("Le devolví la plata hoy", "Una devolución de verdad, con fecha de hoy."),
    ])
    pdf.h2("Un pago cargado a la clienta equivocada")
    pdf.pasos([
        "Anula el pago en la clienta equivocada, eligiendo «Lo cargué mal».",
        "Vuelve a registrarlo en la clienta correcta, con la misma fecha y monto.",
        "Deja el número de referencia vacío y escríbelo en «Agregar una nota»: el pago "
        "anulado ya lo tiene, y el sistema no deja repetirlo.",
    ])
    pdf.h2("Anular una venta")
    pdf.p(
        "En Por cobrar → Ver sus compras → «Anular venta». Las prendas vuelven al "
        "inventario. Si la venta ya tiene pagos, primero hay que anularlos."
    )
    pdf.p("En Caja, lo que anotaste tú (dinero que pusiste o sacaste) también se puede anular.")

    # ---------------------------------------------------------------------- 12
    pdf.h1("PASO 12", "Cómo va la tienda")
    pdf.vinetas([
        ("Ventas y cobros", "Cuánto vendiste y cuánto te pagaron en las fechas que elijas, "
         "por prenda, clienta o forma de pago."),
        ("Ganancias", "Lo que vendiste, menos lo que te costaron las prendas y los gastos. "
         "También cuánto debes a proveedores y cuánto valen tus prendas."),
        ("Descargar reportes", "Archivos que se abren en Excel, y el recibo en PDF de cada "
         "pago para enviárselo a la clienta."),
    ])

    # ---------------------------------------------------------------------- 13
    pdf.h1("PASO 13", "Si algo no funciona")
    pdf.tabla(
        ["Lo que ves", "Qué hacer"],
        [
            ["«No pudimos cargar…»", "Es la conexión. Revisa tu internet y toca «Volver a "
             "intentar». Lo que ya estaba guardado no se perdió."],
            ["Tarda mucho la primera vez del día", "Espera hasta un minuto: el sistema se "
             "estaba despertando."],
            ["«La sesión expiró»", "Vuelve a entrar con tu correo y contraseña."],
            ["Un aviso rojo al guardar", "Léelo: dice qué falta o qué está mal y cómo "
             "seguir. No se guardó nada a medias."],
            ["No sabes si se guardó", "Antes de repetirlo, mira en Por cobrar o en Caja si "
             "ya aparece. Así no queda cargado dos veces."],
        ],
        [0.34, 0.66],
    )

    # ---------------------------------------------------------------------- 14
    pdf.h1("PASO 14", "Cuidados básicos")
    pdf.vinetas([
        ("Tu contraseña es solo tuya", "No la compartas. Si alguien te ayuda en la tienda, "
         "créale su propia cuenta en Configuración → Personas con acceso."),
        ("En un teléfono prestado", "Cierra sesión al terminar (botón al final del menú)."),
        ("Una vez por semana", "Verifica los pagos en el banco y mira quién tiene atraso."),
        ("Para cambiar la contraseña", "Configuración → Mi contraseña."),
    ])
    pdf.set_font("DejaVu", "", 9.3)
    pdf.set_text_color(*SUAVE)
    pdf.ln(2)
    pdf.multi_cell(
        0, 5.2,
        "Ante cualquier duda, pregunta a quien te ayuda con el sistema antes de improvisar. "
        "Es más rápido preguntar que deshacer.",
        new_x=XPos.LMARGIN, new_y=YPos.NEXT,
    )

    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    pdf.output(str(SALIDA))
    return SALIDA


if __name__ == "__main__":
    print(f"  generado: {construir()}")
