# Nahual: especificación

Fecha: 22 de diciembre de 2026. Estado: aprobada por el usuario, con SVG y el nombre añadidos a petición suya.
Diseño visual aprobado: https://claude.ai/artifact/R4HUDx46Vxw7GWVuzbQTue (páginas «Español» e «Inglés»). Si este documento y el diseño visual se contradicen en algo que se ve, manda el diseño, salvo lo que la sección 14 cambia a propósito.

El nombre viene del nahual mesoamericano: quien cambia de forma y sigue siendo el mismo, como la imagen que cambia de formato. Todos los identificadores con el nombre salen de una sola constante por lenguaje, para poder cambiarlo.

## 1. Qué es y por qué

Una extensión para navegadores Chromium. Al pasar el cursor por una imagen aparece un botón para copiarla o descargarla en el formato y la calidad que la persona quiera, sin abrir otra herramienta. Un asistente opcional para Windows permite copiarla como archivo JPG, WebP, etc., algo que el navegador no permite a una extensión.

Quien la usa no quiere pensar en formatos: configura una vez y después solo copia o descarga. Quien la programa quiere poder demostrar, con medidas, que es ligera y rápida.

## 2. Objetivos y límites

**Objetivos**
- Copiar con un clic en PNG, sin pérdida por defecto.
- Descargar en PNG, JPG, WebP, AVIF, GIF, TIFF, BMP o ICO, o el archivo original intacto.
- Copiar y descargar como SVG cuando el original es SVG.
- Mostrar siempre el formato original, separado de lo que entrega cada botón.
- Formato y calidad por defecto, por separado para copiar y descargar.
- Inglés por defecto; español si el navegador está en español; cambio manual en los ajustes.
- Instalar el asistente en tres clics, sin permisos de administrador.
- Extensión, asistente e instalador en un solo repositorio.
- Presupuestos de peso y tiempo que se comprueban en cada cambio.

**Fuera de esta versión:** Mac y Linux para el asistente, Firefox y Safari, firmar el instalador, editar o redimensionar imágenes, copiar varias a la vez y capturar `<canvas>`, vídeo o `<svg>` escrito dentro de la página.

**Sería un fracaso aunque funcione:** que navegar se note más lento con la extensión instalada; que un botón diga un formato y entregue otro; que instalar el asistente exija seguir instrucciones; que una imagen salga del equipo.

## 3. Decidido por el usuario

- Un solo repositorio con todo, incluidos `CLAUDE.md` y `AGENTS.md`.
- Asistente e instalador en Rust. Extensión con la tecnología de mayor rendimiento y menor peso, Rust donde convenga.
- El asistente es opcional. Primero Windows, después Mac.
- Instalación lo más sencilla posible.
- Inglés por defecto, español por detección, opción manual.
- El diseño visual enlazado arriba.
- SVG es un formato válido siempre que sea posible.
- Ningún control genérico del navegador: listas, deslizadores, casillas y globos de ayuda son propios. `tests/unit/controls.test.ts` lo comprueba.
- Sin el asistente, los demás formatos de copia se ven en su propio grupo y llevan a instalarlo con ese formato ya elegido.

## 4. Enfoques considerados

**Extensión**

| Enfoque | A favor | En contra |
|---|---|---|
| **A. TypeScript sin librerías para la página; Rust/WebAssembly solo para codificar, cargado al usarlo (elegido)** | En cada página se carga un archivo de pocos KB. Rust trabaja donde hay cómputo real | Dos lenguajes |
| B. Todo en Rust con `wasm-bindgen` | Un solo lenguaje | Chrome exige JavaScript en la página; WebAssembly no toca el DOM sin pasar por JavaScript. Cada pestaña cargaría el módulo y su puente |
| C. Framework de interfaz (React, Svelte) | Desarrollo cómodo | Peso y memoria en cada pestaña para un botón y un panel |

**Instalador**

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Un solo `.exe` en Rust que es instalador y asistente (elegido)** | Una descarga, un binario, la ventana del diseño | Hay que escribir registro y desinstalación |
| B. NSIS, Inno Setup o MSI | Piezas ya hechas | Otra cadena de herramientas, más peso, asistentes de varios pasos |

## 5. Restricciones comprobadas

Revisadas el 22 de diciembre de 2026 en el código de Chromium y la documentación oficial.

- `ClipboardItem.supports` acepta `image/png`, `image/svg+xml`, texto, HTML y formatos `web …`, que solo leen las aplicaciones preparadas. No acepta JPG, WebP ni AVIF. SVG solo se puede escribir desde un documento, no desde el service worker.
- Chromium decodifica el PNG y entrega píxeles al sistema. **Optimizar el peso de un PNG antes de copiarlo no sirve**; reducir colores sí cambia lo que se pega.
- Desde Chrome 157 el service worker de una extensión con `clipboardWrite` puede escribir en el portapapeles sin foco ni gesto. La versión estable actual es 159.
- El codificador de imágenes del navegador produce PNG, JPG y WebP. GIF, TIFF, BMP e ICO los tenemos que producir nosotros.
- El navegador también trae un codificador AV1 (`VideoEncoder`). Un fotograma AV1 dentro de un contenedor AVIF propio es un AVIF válido: no hace falta ninguna biblioteca.
- Los documentos offscreen no pueden tener el foco: no sirven para escribir en el portapapeles con `navigator.clipboard`.
- Un service worker no puede crear `Worker`. Una codificación dentro de él bloquearía todas las pestañas y no se podría cancelar.
- Las descargas hechas desde un content script siguen las reglas CORS de la página, aunque la extensión tenga permiso sobre el sitio.
- `declarativeNetRequest` puede poner la cabecera `Referer` solo a las peticiones de la propia extensión.
- Las exclusiones de sitios se comprueban por marco: un iframe de otro dominio no queda excluido.
- WebAssembly en una extensión MV3 requiere `'wasm-unsafe-eval'` en la CSP de sus páginas.
- `downloads.open` exige su propio permiso y un gesto de la persona.
- Mensajería nativa: 64 MiB por mensaje hacia el asistente, 1 MB por mensaje de vuelta. En Windows se registra en `HKCU\Software\Google\Chrome\NativeMessagingHosts`; Chromium sin marca también lee esa clave.
- En Win32, `OpenClipboard(NULL)` seguido de `EmptyClipboard` hace fallar `SetClipboardData`: hace falta una ventana propia.
- `imagequant` es GPL-3.0: descartado. `oxipng` (MIT) y `gif` (MIT/Apache-2.0) son compatibles. `quantette` no admite transparencia: la reducción de colores es propia.
- `windows-sys` no incluye Direct2D; sí GDI+.

En el equipo del usuario el navegador es **Brave 159**; Chrome no está en sus rutas habituales. Brave es, por tanto, el navegador principal de prueba. Por eso los textos visibles dicen «navegador», no «Chrome».

## 6. Arquitectura

```
página web             extensión                                     Windows
┌──────────────┐  URL  ┌─────────────────────────┐ mensajes nativos ┌───────────────────┐
│ content.js   │──────▶│ service worker          │─────────────────▶│ nahual-helper     │
│ detecta hover│◀──────│ coordina, reconoce el   │                  │ .exe              │
│ botón y panel│ estado│ formato, copia, guarda  │                  │ archivo al        │
└──────────────┘       └───────────┬─────────────┘                  │ portapapeles      │
                                   │ solo al convertir              └───────────────────┘
                       ┌───────────▼─────────────┐
                       │ motor (offscreen+Worker)│
                       │ descarga, decodifica,   │
                       │ codifica                │
                       │ codec.wasm (Rust)       │
                       └─────────────────────────┘
```

| Pieza | Responsabilidad | Tecnología |
|---|---|---|
| `content` | Un oyente de `pointerover`; decide qué imagen hay bajo el cursor. Es lo único presente en todas las páginas | TypeScript |
| `ui` | Botón, etiqueta del original y panel. El service worker lo inyecta la primera vez que hace falta en una pestaña | TypeScript, shadow DOM cerrado, `popover="manual"` |
| `worker` | Coordinar: reconocer el formato, escribir en el portapapeles, guardar, hablar con el asistente. Nunca codifica | TypeScript |
| `engine` | Descargar la imagen, decodificarla y codificarla. JPG, WebP y AVIF con los codificadores del navegador; el resto con `codec`. Documento offscreen con `Worker` que se pueden terminar al instante. Se crea al usarlo y se cierra tras 30 s sin uso | TypeScript |
| `popup` | Ajustes | HTML y TypeScript |
| `install` | Página que descarga y abre el instalador y detecta el final | HTML y TypeScript |
| `codec` | PNG optimizado y con menos colores, GIF, TIFF, BMP, ICO | Rust a WebAssembly |
| `helper` | Asistente e instalador en un solo ejecutable | Rust, `windows-sys` |

La extensión no lleva dependencias de ejecución en npm. `codec` expone funciones C sobre memoria lineal, sin `wasm-bindgen`. Versión mínima de Chromium: 157.

**Permisos:** acceso a todos los sitios, `storage`, `scripting`, `downloads`, `downloads.open`, `clipboardWrite`, `nativeMessaging`, `offscreen` y `declarativeNetRequestWithHostAccess` (solo para el `Referer` de nuestras descargas). El acceso a todos los sitios es inevitable: el botón debe aparecer en cualquier página.

## 7. Comportamiento de la extensión

### Detectar la imagen
- Cuentan `<img>` (también en `<picture>`, con la fuente que se está viendo), `<input type="image">` y fondos CSS con `url()`. Si algo transparente tapa la imagen, se busca debajo del cursor.
- También en iframes y en shadow DOM abierto.
- Se ignoran las imágenes cuyo lado menor, tal como se ve, mida menos que el límite de los ajustes (48 px).
- El botón aparece tras 80 ms sobre la imagen y se va 150 ms después de salir de ella y del botón. Con el panel abierto se queda. Al desplazar la página se cierran ambos. `Escape` y pulsar fuera cierran el panel.
- El botón va en la esquina elegida, dentro de la imagen. Si no cabe, sale en versión corta (copiar y flecha) a un lado, donde haya sitio.

### Formato original
- Se reconoce por los primeros bytes del archivo, nunca por la extensión de la URL. El service worker lee los primeros 4 KB (`Range`) y de ahí saca formato y peso. Las medidas las da la propia página, que ya tiene la imagen cargada.
- «Original» es **el archivo que se está viendo**: las peticiones llevan la misma cabecera `Accept` que usa el navegador para imágenes, para que un servidor que elige formato entregue el mismo.
- El botón no espera: la etiqueta «Original …» aparece cuando llega el dato y nunca muestra una suposición.

### Obtener la imagen
1. La extensión la descarga con las cookies del sitio y la página como `Referer`.
2. Si falla, o si es una URL `blob:`, lo intenta `content` desde la página.
3. Si también falla, el botón muestra «Bloqueada» y «Abrir», que la abre en otra pestaña.

La última imagen queda en memoria mientras el motor siga abierto, para no repetir la descarga. Nada se guarda en disco.

### Copiar
- **PNG:** siempre como imagen, a través del navegador, con o sin asistente, porque se pega en más programas. Sin pérdida no se optimiza (sección 5); con «Equilibrada» y «Ligera» se reducen colores.
- **Otro formato:** requiere el asistente y se copia solo como archivo. No se añade una copia PNG para los programas que no aceptan archivos: pegarían un formato distinto del que dice el botón.
- **«Formato original»:** si el original es PNG, se copia como imagen y el botón dice PNG. SVG sigue la regla siguiente. Cualquier otro, incluido el GIF animado, se copia como archivo intacto con el asistente.
- **SVG:** con el asistente se copia el archivo `.svg` intacto y, a la vez, el SVG como `image/svg+xml` para los programas que pegan vectores. Sin asistente se copia solo lo segundo, desde la página o, si la página no lo permite, desde un iframe de la extensión con el foco. En los dos casos lo que se pega es SVG.
- Sin asistente, los demás formatos aparecen desactivados, con «Otros formatos necesitan el asistente» e «Instalar». En Mac y Linux dice «Por ahora, solo en Windows» y no hay botón.

### Descargar
Con el formato y la calidad por defecto, o los del panel. «Formato original» guarda los bytes sin tocar. El nombre sale de la URL, limpio de caracteres no válidos, con la extensión del formato entregado; si no hay nombre útil, `image`.

### Formatos y calidad

| Formato | Codificador | Calidad |
|---|---|---|
| PNG | `oxipng` | Sin pérdida; Equilibrada: 256 colores; Ligera: 64 colores, ambas con difuminado |
| JPG | Navegador | 10–100. La transparencia pasa a blanco |
| WebP | Navegador | 10–100 |
| AVIF | AV1 del navegador, 4:4:4, y contenedor propio | 10–100 |
| GIF | `gif` y reducción de colores propia | Sin ajuste, 256 colores, primer fotograma |
| TIFF | Propio, compresión Deflate | Sin ajuste, sin pérdida |
| BMP | Propio, 24 bits | Sin ajuste. La transparencia pasa a blanco |
| ICO | Propio, PNG dentro | Sin ajuste, 256 × 256 px, proporción conservada |
| SVG | Ninguno: el archivo original | Sin ajuste. Solo si el original es SVG |

**SVG solo se ofrece cuando el original es SVG.** Una foto o cualquier imagen de píxeles no tiene trazos que recuperar: guardarla con extensión `.svg` sería una imagen de píxeles disfrazada. En el panel, SVG ocupa una primera fila a todo el ancho con la marca «original»; con cualquier otro original no aparece. No está en las listas de formato por defecto de los ajustes, porque «Formato original» ya lo cubre.

**Cuando el original ya está en el formato pedido**

| Caso | Resultado |
|---|---|
| «Formato original» al descargar | Los bytes intactos |
| JPG, WebP, AVIF, GIF, TIFF, BMP, ICO o SVG, por defecto o en el panel | Los bytes intactos; recomprimir solo perdería calidad |
| Lo mismo, bajando la calidad en el panel | Se recomprime a esa calidad |
| PNG «Sin pérdida» al descargar | Se optimiza desde sus propios bytes: mismos píxeles, perfil de color y profundidad |
| PNG «Equilibrada» o «Ligera» | Se reducen colores |

- Los GIF animados solo conservan la animación cuando se entregan intactos.
- En las demás conversiones el color pasa a sRGB y se aplica la orientación EXIF.
- Un SVG pasado a otro formato se convierte a su tamaño en pantalla multiplicado por la densidad de píxeles.
- En el panel, elegir el formato del original pone la calidad en 100, que significa intacto.

### Panel
Como en el diseño. El peso que muestra es **real**: codifica de verdad con las opciones elegidas, 150 ms después del último cambio, y reutiliza ese resultado al pulsar el botón. Un cambio nuevo termina el cálculo anterior. «Usar por defecto a partir de ahora» guarda la elección al copiar o descargar: siempre para descargar, y también para copiar si ese formato se puede copiar.

### Ajustes
Se guardan en `storage.sync`, salvo «Al copiar» y el estado del asistente, que son de cada equipo (`storage.local`) porque el asistente también lo es. Valores iniciales: copiar PNG sin pérdida; descargar PNG sin pérdida; calidad 85 en formatos con pérdida; esquina superior derecha; 48 px; idioma automático; activa en todos los sitios. Al terminar de instalar el asistente, «Al copiar» pasa a «Formato original».

Desactivar un sitio lo excluye del registro del script: en sus páginas no se carga nada. Los iframes de otros dominios sí reciben `content.js`, que al primer uso comprueba el sitio principal y deja de escuchar.

### Identidad
- Colores y logo de `brand/`. La paleta está una sola vez en `shared/palette.css`, clara y oscura; el instalador tiene su copia en `window.rs` y una prueba comprueba que coinciden y que todo texto se lee (4,5:1; líneas y controles, 3:1).
- El cempasúchil es solo superficie, con obsidiana encima. Para texto y líneas sobre claro se usa su versión oscura, `--strong`.
- **El logo cambia de forma.** Dormido es una luna llena; despierto, media luna se ha vuelto animal. Despierta al abrir los ajustes y el panel de formatos, y se duerme si la extensión se desactiva en ese sitio. En la página de instalación y en el instalador, despierta cuando el asistente queda instalado.
- Tarda 0,7 s, no retrasa nada y no aparece en el botón sobre la imagen. Sin animaciones en el sistema, pasa directamente a la forma final.

### Teclado
`Alt+C` copia y `Alt+S` descarga la imagen bajo el cursor, con los valores por defecto. Se declaran como comandos del navegador, que la persona puede cambiar.

### Idioma
Automático: español si el idioma del navegador empieza por `es`; inglés en cualquier otro caso. Los textos van en un diccionario propio, porque `chrome.i18n` no permite cambiar de idioma a mano. `_locales` solo traduce el nombre y la descripción de la extensión.

### Errores
«No se pudo copiar» con «Reintentar» si falla la conversión o el portapapeles. Si el asistente ya no responde, se marca como no instalado, «Al copiar» vuelve a PNG y se muestra el error; nunca se copia otro formato en silencio.

## 8. Asistente

- El navegador lo abre para cada copia y se cierra al terminar. **No queda nada en memoria ni arranca con Windows.**
- Recibe un saludo, un inicio (nombre, formato, tamaño), trozos en base64 y un final. Responde con éxito o un código de error. Límite: 256 MB por imagen.
- Guarda el archivo en `%LOCALAPPDATA%\Nahual\clip\` y lo pone en el portapapeles como archivo copiado (`CF_HDROP`, efecto «copiar»). En cada uso borra los de más de 24 horas, salvo el último.
- Si otra aplicación tiene el portapapeles abierto, reintenta durante 100 ms.
- **Seguridad:** solo acepta el identificador de nuestra extensión; el formato debe ser uno de los conocidos y coincidir con los primeros bytes; el nombre se limpia y nunca se acepta una ruta; no usa la red ni ejecuta nada.

La extensión lo detecta con el saludo al abrir los ajustes y, en la página de instalación, una vez por segundo.

## 9. Instalador

**Recorrido:** «Instalar» en los ajustes abre la página y empieza la descarga; «Abrir instalador» lo abre; «Instalar» termina. La página cambia sola a «Listo».

- El mismo ejecutable decide qué es: si lo abre el navegador, es el asistente; si lo abre una persona, es el instalador.
- Se copia a `%LOCALAPPDATA%\Programs\Nahual\` y se registra en `HKCU` para Chrome y Brave, para Edge, y en «Aplicaciones instaladas» de Windows. No pide elevación.
- Ventana dibujada entera por Nahual con GDI+, también la barra superior, en claro u oscuro según Windows. Debajo siguen siendo controles de Windows: teclado y lector de pantalla los da el sistema. El recuadro central es el logo animado; si instalar tarda más de 0,3 s, muestra espera. Escalado por monitor. Fuente del sistema. Español si Windows está en español; si no, inglés.
- Antes de esa ventana, Windows puede mostrar su propio aviso para archivos descargados. Ningún programa puede cambiarlo; con firma digital muestra el nombre del editor.
- Estados: instalar, instalando, listo, error y ya instalado. Con una versión más nueva se muestra «Instalar» y sustituye a la anterior.
- Desinstalar borra archivos, registro y la carpeta `clip`. `--silent` y `--uninstall` existen para las pruebas y para Windows.
- Windows 10 1809 o posterior, 64 bits.

**Origen de la descarga:** el instalador es un archivo de cada versión publicada en GitHub (decidido por el usuario el 29 de diciembre de 2026). No va dentro de la extensión: un ingeniero de Chromium pide que las de la tienda no lleven ejecutables y hay al menos una retirada que su autor atribuye a eso. La extensión lleva el SHA-256 del instalador compilado con ella y no guarda ningún otro. Instalarlo necesita internet. Sin firma digital, el navegador o Windows pueden avisar; se acepta en esta versión.

## 10. Rendimiento

Objetivos iniciales. La primera medición real fija el límite de cada uno; a partir de ahí, empeorar más de un 5 % hace fallar la comprobación. Si un objetivo inicial no se alcanza, se informa con el dato antes de aceptarlo.

| Medida | Objetivo inicial |
|---|---|
| `content.js`, lo que carga cada página | ≤ 6 KB minificado |
| Ejecución de `content.js` al cargar una página | ≤ 1 ms |
| Coste de cada `pointerover` | ≤ 0,1 ms (p95) |
| `ui.js`, primera vez en una pestaña | ≤ 25 KB minificado |
| `codec.wasm` | ≤ 400 KB |
| Copiar como PNG una imagen de 2400 × 1800 ya descargada | ≤ 300 ms |
| Convertir esa imagen a AVIF | ≤ 200 ms |
| Descargar esa imagen como PNG sin pérdida | ≤ 3 s |
| Instalador y asistente | ≤ 500 KB |
| Asistente: del último byte al portapapeles, imagen de 1 MB | ≤ 20 ms |
| Terminar una conversión en curso | ≤ 50 ms |
| Memoria del asistente sin usarse | 0 |
| Memoria del motor tras 30 s sin uso | 0 |

Los tamaños se comprueban en cada cambio, en CI. Los tiempos se miden en el equipo de desarrollo con un comando que guarda el resultado en `docs/performance.md`, porque las máquinas de CI varían demasiado.

## 11. Pruebas

- **Rust:** unitarias por codificador, decodificando el resultado con otra biblioteca; entradas aleatorias para el reconocimiento de formatos y el protocolo.
- **Extensión:** Playwright con Chromium 157 o posterior contra un servidor local con imágenes de otro dominio, sitio que exige referente, HTTP, CSP estricta, iframe, shadow DOM, `srcset`, fondo CSS, SVG, GIF animado, `data:`, `blob:` y servidor que elige formato según `Accept`. Se comprueba el portapapeles real y los bytes de cada descarga.
- **Asistente:** se ejecuta el binario con mensajes reales y se lee el portapapeles; incluye formatos falsos, nombres con rutas y mensajes cortados.
- **Instalador:** instalar, actualizar y desinstalar en CI sin dejar archivos ni claves.
- **A mano, antes de dar por buena la versión:** recorrido completo en Brave y pegado de un WebP en el Explorador, Gmail, WhatsApp Web y Word.

## 12. Repositorio

```
nahual/
├─ extension/        TypeScript, manifest, textos, iconos
├─ crates/
│  ├─ codec/         PNG, GIF, TIFF, BMP, ICO
│  ├─ helper/        asistente e instalador
│  └─ xtask/         compilar, comprobar, medir y empaquetar
├─ tests/e2e/
├─ docs/
├─ .github/workflows/
├─ CLAUDE.md
├─ AGENTS.md         idéntico a CLAUDE.md
└─ README.md
```

- `cargo xtask build | check | measure | package` son los únicos comandos que hay que recordar. `package` deja en `dist/` la extensión y el instalador.
- Código, commits y documentación técnica en inglés, como en los demás repositorios del usuario; commits convencionales.
- `CLAUDE.md` y `AGENTS.md` se escriben al final del andamiaje, cuando los comandos existan, y solo con lo que no se deduce del código.

## 13. Orden y riesgos

**Pruebas desechables, hechas el 22 de diciembre de 2026 en Brave 159:**

| Prueba | Resultado |
|---|---|
| Copiar un PNG desde el service worker | Funciona, 1 ms |
| AVIF | `ravif` descartado: Kaspersky borra uno de los programas que genera al compilar, y pesaba. El AV1 del navegador convierte 2400 × 1800 en 40–100 ms, también con transparencia, pidiendo codificación por software: con la de la tarjeta gráfica Brave se cierra en 4:2:0 y tarda 4 s la primera vez |
| Pasar 50 MB del motor a la descarga | Funciona, 11 ms |
| Brave encuentra el asistente en la clave de Chrome | Sí |
| Pegar un WebP copiado como archivo en una página | Llega el archivo intacto, como lo recibirían Gmail o WhatsApp Web. No probado con cuentas reales ni en Word, que no está instalado |
| `Referer` añadido | Desbloquea la imagen protegida |
| Copiar SVG sin asistente | Funciona desde la página en HTTPS y desde el iframe en HTTP |

Con esto, «Al copiar» pasa a «Formato original» al instalar el asistente. El portapapeles de un navegador sin ventana está aislado del de Windows: las pruebas automáticas no tocan el de la persona.

**Después:** andamiaje, CI, `CLAUDE.md` y `AGENTS.md` → codificadores → extensión completa en PNG y descargas → asistente → instalador y página → medición y empaquetado. La extensión queda utilizable antes de empezar el asistente.

## 14. Decisiones mías, para revisar

1. **Fuente del sistema** en lugar de Figtree en la extensión: evita cargar una fuente en cada pestaña. El aspecto cambia un poco respecto al diseño.
2. **PNG siempre se copia como imagen**, incluso con el asistente instalado.
3. **Si la imagen ya está en el formato pedido, se entrega intacta**, aunque la calidad por defecto sea 85.
4. **«Al copiar» pasa a «Formato original» al instalar el asistente**: la prueba de pegado salió bien en una página web.
5. **El nombre en la tienda dice «copia y guarda imágenes»**, no «en cualquier formato»: sin el asistente solo se copia en PNG, o SVG si el original lo es.
6. «Al copiar» se guarda en cada equipo; el resto de ajustes se sincroniza.
7. Para descargar imágenes protegidas, la extensión dice al servidor desde qué página se ven, como hace el navegador.
8. El peso del panel es real, no una estimación.
9. Pasar el cursor pide unos KB al sitio de la imagen, para no mostrar un formato supuesto.
10. El `<svg>` escrito dentro de la página sigue fuera de esta versión: depende de los estilos de la página y copiarlo fielmente es otro trabajo.

## 15. A criterio de quien construye

Estructura interna de los módulos, nombres, formato exacto de los mensajes, parámetros de `oxipng` y límite de píxeles por imagen, herramienta de empaquetado de TypeScript y configuración de CI.
