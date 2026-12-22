# Image Copy: especificación

Fecha: 22 de diciembre de 2026. Estado: pendiente de aprobación.
Diseño visual aprobado: https://claude.ai/artifact/R4HUDx46Vxw7GWVuzbQTue (páginas «Español» e «Inglés»). Si este documento y el diseño visual se contradicen en algo que se ve, manda el diseño, salvo lo que la sección 14 cambia a propósito.

«Image Copy» es un nombre provisional. Todos los identificadores con el nombre salen de una sola constante por lenguaje, para poder cambiarlo.

## 1. Qué es y por qué

Una extensión para navegadores Chromium. Al pasar el cursor por una imagen aparece un botón para copiarla o descargarla en el formato y la calidad que la persona quiera, sin abrir otra herramienta. Un asistente opcional para Windows permite copiarla como archivo JPG, WebP, etc., algo que el navegador no permite a una extensión.

Quien la usa no quiere pensar en formatos: configura una vez y después solo copia o descarga. Quien la programa quiere poder demostrar, con medidas, que es ligera y rápida.

## 2. Objetivos y límites

**Objetivos**
- Copiar con un clic en PNG, sin pérdida por defecto.
- Descargar en PNG, JPG, WebP, AVIF, GIF, TIFF, BMP o ICO, o el archivo original intacto.
- Mostrar siempre el formato original, separado de lo que entrega cada botón.
- Formato y calidad por defecto, por separado para copiar y descargar.
- Inglés por defecto; español si el navegador está en español; cambio manual en los ajustes.
- Instalar el asistente en tres clics, sin permisos de administrador.
- Extensión, asistente e instalador en un solo repositorio.
- Presupuestos de peso y tiempo que se comprueban en cada cambio.

**Fuera de esta versión:** Mac y Linux para el asistente, Firefox y Safari, publicar en la Chrome Web Store, firmar el instalador, editar o redimensionar imágenes, copiar varias a la vez, capturar `<canvas>`, vídeo o `<svg>` escrito dentro de la página, y copiar SVG como SVG.

**Sería un fracaso aunque funcione:** que navegar se note más lento con la extensión instalada; que un botón diga un formato y entregue otro; que instalar el asistente exija seguir instrucciones; que una imagen salga del equipo.

## 3. Decidido por el usuario

- Un solo repositorio con todo, incluidos `CLAUDE.md` y `AGENTS.md`.
- Asistente e instalador en Rust. Extensión con la tecnología de mayor rendimiento y menor peso, Rust donde convenga.
- El asistente es opcional. Primero Windows, después Mac.
- Instalación lo más sencilla posible.
- Inglés por defecto, español por detección, opción manual.
- El diseño visual enlazado arriba.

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

- `ClipboardItem.supports` acepta `image/png`, `image/svg+xml`, texto, HTML y formatos `web …`, que solo leen las aplicaciones preparadas. No acepta JPG, WebP ni AVIF.
- Chromium decodifica el PNG y entrega píxeles al sistema. **Optimizar el peso de un PNG antes de copiarlo no sirve**; reducir colores sí cambia lo que se pega.
- Desde Chrome 157 el service worker de una extensión con `clipboardWrite` puede escribir en el portapapeles sin foco ni gesto. La versión estable actual es 159.
- El codificador del navegador produce PNG, JPG y WebP. AVIF, GIF, TIFF, BMP e ICO los tenemos que producir nosotros.
- Los documentos offscreen no pueden tener el foco.
- WebAssembly en una extensión MV3 requiere `'wasm-unsafe-eval'` en la CSP de sus páginas.
- `downloads.open` exige su propio permiso y un gesto de la persona.
- Mensajería nativa: 64 MiB por mensaje hacia el asistente, 1 MB por mensaje de vuelta. En Windows se registra en `HKCU\Software\Google\Chrome\NativeMessagingHosts`; Chromium sin marca también lee esa clave.
- En Win32, `OpenClipboard(NULL)` seguido de `EmptyClipboard` hace fallar `SetClipboardData`: hace falta una ventana propia.
- `imagequant` es GPL-3.0: descartado. `quantette` (MIT/Apache-2.0), `oxipng` (MIT), `ravif` (BSD-3-Clause) y `gif` (MIT/Apache-2.0) son compatibles.

En el equipo del usuario el navegador es **Brave 159**; Chrome no está en sus rutas habituales. Brave es, por tanto, el navegador principal de prueba. Por eso los textos visibles dicen «navegador», no «Chrome».

## 6. Arquitectura

```
página web                extensión                             Windows
┌───────────────┐  URL   ┌──────────────────────────┐ mensajes ┌────────────────────┐
│ content.js    │───────▶│ service worker           │─────────▶│ image-copy-helper  │
│ detecta hover │◀───────│ descarga, decodifica,    │ nativos  │ .exe               │
│ botón y panel │ estado │ codifica, copia, guarda  │          │ archivo al         │
└───────────────┘        └───────┬──────────────────┘          │ portapapeles       │
                                 │ al usarlos                  └────────────────────┘
                         codec.wasm · avif.wasm (Rust)
```

| Pieza | Responsabilidad | Tecnología |
|---|---|---|
| `content` | Un oyente de `pointerover`; decide qué imagen hay bajo el cursor. Es lo único presente en todas las páginas | TypeScript |
| `ui` | Botón, etiqueta del original y panel. El service worker lo inyecta la primera vez que hace falta en una pestaña | TypeScript, shadow DOM cerrado, `popover="manual"` |
| `worker` | Descargar, reconocer el formato, convertir, copiar, guardar, hablar con el asistente | TypeScript |
| `popup` | Ajustes | HTML y TypeScript |
| `install` | Página que descarga y abre el instalador y detecta el final | HTML y TypeScript |
| `codec` | PNG optimizado y con menos colores, GIF, TIFF, BMP, ICO | Rust a WebAssembly |
| `codec-avif` | AVIF, en módulo aparte por su peso | Rust a WebAssembly |
| `helper` | Asistente e instalador en un solo ejecutable | Rust, `windows-sys` |

La extensión no lleva dependencias de ejecución en npm. Los módulos WebAssembly exponen funciones C sobre memoria lineal, sin `wasm-bindgen` ni código puente. Versión mínima de Chromium: 157.

**Permisos:** acceso a todos los sitios, `storage`, `scripting`, `downloads`, `downloads.open`, `clipboardWrite`, `nativeMessaging` y `offscreen` (solo para SVG). El acceso a todos los sitios es inevitable: el botón debe aparecer en cualquier página.

## 7. Comportamiento de la extensión

### Detectar la imagen
- Cuentan `<img>` (también en `<picture>`, con la fuente que se está viendo), `<input type="image">` y fondos CSS con `url()`. Si algo transparente tapa la imagen, se busca debajo del cursor.
- También en iframes y en shadow DOM abierto.
- Se ignoran las imágenes cuyo lado menor, tal como se ve, mida menos que el límite de los ajustes (48 px).
- El botón aparece tras 80 ms sobre la imagen y se va 150 ms después de salir de ella y del botón. Con el panel abierto se queda. Al desplazar la página se cierran ambos. `Escape` y pulsar fuera cierran el panel.
- El botón va en la esquina elegida, dentro de la imagen. Si no cabe, sale en versión corta (copiar y flecha) a un lado, donde haya sitio.

### Formato original
- Se reconoce por los primeros bytes del archivo, nunca por la extensión de la URL. El service worker pide solo los primeros 4 KB (`Range`) y de ahí saca formato, medidas y peso.
- El botón no espera: la etiqueta «Original …» aparece cuando llega el dato y nunca muestra una suposición.

### Obtener la imagen
1. El service worker la descarga con las cookies del sitio.
2. Si falla, lo intenta `content` desde la página; cubre sitios que exigen referente y URLs `blob:`.
3. Si también falla, el botón muestra «Bloqueada» y «Abrir», que la abre en otra pestaña.

La última imagen descargada se guarda en memoria para no repetir la descarga. Nada se guarda en disco.

### Copiar
- **PNG:** siempre como imagen, a través del navegador, con o sin asistente, porque se pega en más programas. Sin pérdida no se optimiza (sección 5); con «Equilibrada» y «Ligera» se reducen colores.
- **Otro formato o «Formato original»:** requiere el asistente y se copia como archivo.
- Sin asistente, los demás formatos aparecen desactivados, con «Otros formatos necesitan el asistente» e «Instalar».

### Descargar
Con el formato y la calidad por defecto, o los del panel. «Formato original» guarda los bytes sin tocar. El nombre sale de la URL, limpio de caracteres no válidos, con la extensión del formato entregado; si no hay nombre útil, `image`.

### Formatos y calidad

| Formato | Codificador | Calidad |
|---|---|---|
| PNG | `oxipng` | Sin pérdida; Equilibrada: 256 colores; Ligera: 64 colores, ambas con difuminado |
| JPG | Navegador | 10–100. La transparencia pasa a blanco |
| WebP | Navegador | 10–100 |
| AVIF | `ravif` | 10–100 |
| GIF | `gif` + `quantette` | Sin ajuste, 256 colores, primer fotograma |
| TIFF | Propio, compresión Deflate | Sin ajuste, sin pérdida |
| BMP | Propio, 24 bits | Sin ajuste. La transparencia pasa a blanco |
| ICO | Propio, PNG dentro | Sin ajuste, 256 × 256 px, proporción conservada |

- Los GIF animados solo conservan la animación con «Formato original».
- Un PNG que se descarga como PNG sin pérdida se optimiza desde sus propios bytes, para no perder perfil de color ni profundidad.
- En las demás conversiones el color pasa a sRGB y se aplica la orientación EXIF.
- Un SVG se convierte a su tamaño en pantalla multiplicado por la densidad de píxeles.
- En el panel, elegir el mismo formato que el original pone la calidad en 100 y entrega el archivo sin recomprimir.

### Panel
Como en el diseño. El peso que muestra es **real**: codifica de verdad con las opciones elegidas, 150 ms después del último cambio, y reutiliza ese resultado al pulsar el botón. Un cambio nuevo cancela el cálculo anterior. «Usar por defecto a partir de ahora» guarda la elección al copiar o descargar: siempre para descargar, y también para copiar si ese formato se puede copiar.

### Ajustes
Se guardan en `storage.sync`. Valores iniciales: copiar PNG sin pérdida; descargar PNG sin pérdida; calidad 85 en formatos con pérdida; esquina superior derecha; 48 px; idioma automático; activa en todos los sitios. Al terminar de instalar el asistente, «Al copiar» pasa a «Formato original».

Desactivar un sitio lo excluye del registro del script: ahí no se carga nada.

### Teclado
`Alt+C` copia y `Alt+S` descarga la imagen bajo el cursor, con los valores por defecto. Se declaran como comandos del navegador, que la persona puede cambiar.

### Idioma
Automático: español si el idioma del navegador empieza por `es`; inglés en cualquier otro caso. Los textos van en un diccionario propio, porque `chrome.i18n` no permite cambiar de idioma a mano. `_locales` solo traduce el nombre y la descripción de la extensión.

### Errores
«No se pudo copiar» con «Reintentar» si falla la conversión o el portapapeles. Si el asistente ya no responde, se marca como no instalado, «Al copiar» vuelve a PNG y se muestra el error; nunca se copia otro formato en silencio.

## 8. Asistente

- El navegador lo abre para cada copia y se cierra al terminar. **No queda nada en memoria ni arranca con Windows.**
- Recibe un saludo, un inicio (nombre, formato, tamaño), trozos en base64 y un final. Responde con éxito o un código de error. Límite: 256 MB por imagen.
- Guarda el archivo en `%LOCALAPPDATA%\ImageCopyHelper\clip\` y lo pone en el portapapeles como archivo copiado (`CF_HDROP`, efecto «copiar»). En cada uso borra los de más de 24 horas, salvo el último.
- Si otra aplicación tiene el portapapeles abierto, reintenta durante 100 ms.
- **Seguridad:** solo acepta el identificador de nuestra extensión; el formato debe ser uno de los conocidos y coincidir con los primeros bytes; el nombre se limpia y nunca se acepta una ruta; no usa la red ni ejecuta nada.

La extensión lo detecta con el saludo al abrir los ajustes y, en la página de instalación, una vez por segundo.

## 9. Instalador

**Recorrido:** «Instalar» en los ajustes abre la página y empieza la descarga; «Abrir instalador» lo abre; «Instalar» termina. La página cambia sola a «Listo».

- El mismo ejecutable decide qué es: si lo abre el navegador, es el asistente; si lo abre una persona, es el instalador.
- Se copia a `%LOCALAPPDATA%\Programs\ImageCopyHelper\` y se registra en `HKCU` para Chrome y Brave, para Edge, y en «Aplicaciones instaladas» de Windows. No pide elevación.
- Ventana propia con Win32 y Direct2D, con teclado, lector de pantalla y escalado por monitor. Fuente del sistema. Español si Windows está en español; si no, inglés.
- Estados: instalar, instalando, listo, error y ya instalado. Con una versión más nueva se muestra «Instalar» y sustituye a la anterior.
- Desinstalar borra archivos, registro y la carpeta `clip`. `--silent` y `--uninstall` existen para las pruebas y para Windows.
- Windows 10 1809 o posterior, 64 bits.

**Origen de la descarga:** la versión publicada baja el instalador de una dirección fija por versión y comprueba su SHA-256, incluido en la extensión, antes de guardarlo. La versión de desarrollo lo lleva dentro. Sin firma digital, el navegador o Windows pueden avisar; se acepta en esta versión.

## 10. Rendimiento

Objetivos iniciales. La primera medición real fija el límite de cada uno; a partir de ahí, empeorar más de un 5 % hace fallar la comprobación. Si un objetivo inicial no se alcanza, se informa con el dato antes de aceptarlo.

| Medida | Objetivo inicial |
|---|---|
| `content.js`, lo que carga cada página | ≤ 6 KB minificado |
| Ejecución de `content.js` al cargar una página | ≤ 1 ms |
| Coste de cada `pointerover` | ≤ 0,1 ms (p95) |
| `ui.js`, primera vez en una pestaña | ≤ 25 KB minificado |
| `codec.wasm` | ≤ 400 KB |
| `avif.wasm` | ≤ 1,5 MB |
| Copiar como PNG una imagen de 2400 × 1800 ya descargada | ≤ 300 ms |
| Descargar esa imagen como PNG sin pérdida | ≤ 3 s |
| Instalador y asistente | ≤ 500 KB |
| Asistente: del último byte al portapapeles, imagen de 1 MB | ≤ 20 ms |
| Memoria del asistente sin usarse | 0 |

Los tamaños se comprueban en cada cambio, en CI. Los tiempos se miden en el equipo de desarrollo con un comando que guarda el resultado en `docs/performance.md`, porque las máquinas de CI varían demasiado.

## 11. Pruebas

- **Rust:** unitarias por codificador, decodificando el resultado con otra biblioteca; entradas aleatorias para el reconocimiento de formatos y el protocolo.
- **Extensión:** Playwright con Chromium 157 o posterior contra un servidor local con imágenes de otro dominio, sitio que exige referente, HTTP, CSP estricta, iframe, shadow DOM, `srcset`, fondo CSS, SVG, GIF animado, `data:` y `blob:`. Se comprueba el portapapeles real y los bytes de cada descarga.
- **Asistente:** se ejecuta el binario con mensajes reales y se lee el portapapeles; incluye formatos falsos, nombres con rutas y mensajes cortados.
- **Instalador:** instalar, actualizar y desinstalar en CI sin dejar archivos ni claves.
- **A mano, antes de dar por buena la versión:** recorrido completo en Brave y pegado de un WebP en el Explorador, Gmail, WhatsApp Web y Word.

## 12. Repositorio

```
image-copy/
├─ extension/        TypeScript, manifest, textos, iconos
├─ crates/
│  ├─ codec/         PNG, GIF, TIFF, BMP, ICO
│  ├─ codec-avif/    AVIF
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

**Primero, pruebas desechables.** Cada una puede cambiar una pieza:

1. Copiar un PNG desde el service worker en Brave, con la página sin foco. Si falla: documento offscreen o la propia página.
2. Peso y tiempo de `ravif` en WebAssembly. Si supera el objetivo, se informa con el dato antes de seguir.
3. Descargar desde el service worker un resultado de 50 MB. Si falla: documento offscreen.
4. Que Brave encuentre el asistente en la clave de Chrome. Si no: su propia clave.
5. Pegar un WebP copiado como archivo en los programas de la sección 11. El resultado se documenta.

**Después:** andamiaje, CI, `CLAUDE.md` y `AGENTS.md` → codificadores → extensión completa en PNG y descargas → asistente → instalador y página → medición y empaquetado. La extensión queda utilizable antes de empezar el asistente.

## 14. Decisiones mías, para revisar

1. **Fuente del sistema** en lugar de Figtree en la extensión: evita cargar una fuente en cada pestaña. El aspecto cambia un poco respecto al diseño.
2. **PNG siempre se copia como imagen**, incluso con el asistente instalado.
3. El peso del panel es real, no una estimación.
4. Pasar el cursor pide hasta 4 KB al sitio de la imagen, para no mostrar un formato supuesto.
5. AVIF va en un módulo aparte que solo se carga al elegirlo.
6. Nombre y carpeta provisionales: `image-copy`.

## 15. A criterio de quien construye

Estructura interna de los módulos, nombres, formato exacto de los mensajes, parámetros de `oxipng` y velocidad de `ravif` dentro de los objetivos, límite de píxeles por imagen, herramienta de empaquetado de TypeScript y configuración de CI.
