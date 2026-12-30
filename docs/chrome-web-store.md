# Chrome Web Store

What goes in each field of the [dashboard](https://chrome.google.com/webstore/devconsole), and how to publish a version.

## Publish a version

1. Raise the version in `Cargo.toml` and `package.json`. The store refuses one that is not higher.
2. `cargo xtask check`, then `cargo xtask package`. It leaves `nahual-<version>.zip` and `nahual-setup.exe` in `dist/`.
3. Create the release `v<version>` on GitHub with **that same** `nahual-setup.exe`. The extension carries its SHA-256 and refuses any other, also one compiled again from the same code.
4. Check that `https://github.com/illien-dev/nahual/releases/download/v<version>/nahual-setup.exe` downloads without signing in.
5. Upload the zip and submit it for review.

If the pictures changed: `cargo xtask isolated node scripts/screenshots.mjs`.

## Store listing

- **Category:** Tools
- **Homepage URL:** https://nahual.illien.dev
- **Support URL:** https://github.com/illien-dev/nahual/issues
- **Mature content:** no
- **Store icon:** `brand/store/chrome-icon-128.png`
- **Small promo tile:** `brand/store/chrome-promo-440x280.png`
- **Marquee promo tile:** `brand/store/chrome-marquee-1400x560.png`
- **Localized screenshots:** `brand/store/screenshot-en-1.png` to `5` in English, `screenshot-es-1.png` to `5` in Spanish
- **Global screenshots:** the English ones. They are for every other language
- **Official URL:** empty until the site is verified in Google Search Console

The name and the short description come from `extension/_locales/`.

### Description, English

```text
Point at any image and two buttons appear: copy and download. Choose the format and the quality once, and from then on it is one click.

DOWNLOAD
• PNG, JPG, WebP, AVIF, GIF, TIFF, BMP or ICO, or the original file untouched.
• SVG when the original is an SVG.

COPY
• PNG, ready to paste into a chat, a document or a design. SVG when the original is an SVG.
• To copy as JPG, WebP, AVIF, GIF, TIFF, BMP or ICO you need the helper, a free and optional app for Windows 10 (version 1809) or later, 64 bits. Browsers do not let extensions copy those formats. The helper is not needed for downloads.

KNOW WHAT YOU ARE TAKING
• Nahual reads the file and tells you its real format, even when its name says another.
• You see how much the result will weigh before you copy or download it.

YOUR WAY
• Choose the corner where the buttons appear and the smallest image they appear on.
• Turn it off on the sites where you do not want it.
• Alt + C copies and Alt + S downloads the image under the pointer.
• In English and Spanish.

PRIVATE
• Images are converted on your computer. There is no account, no server and no statistics.

GOOD TO KNOW
• An animated GIF turned into another format keeps its first frame.
• Transparent areas are filled with white in JPG.
• The installer of the helper is downloaded from GitHub only when you ask for it. It is not signed yet, so Windows may ask you to confirm.

Nahual is open source: https://github.com/illien-dev/nahual
```

### Description, Spanish

```text
Apunta a cualquier imagen y aparecen dos botones: copiar y descargar. Elige una vez el formato y la calidad, y después basta con un clic.

DESCARGA
• PNG, JPG, WebP, AVIF, GIF, TIFF, BMP o ICO, o el archivo original intacto.
• SVG cuando el original es SVG.

COPIA
• PNG, listo para pegar en un chat, un documento o un diseño. SVG cuando el original es SVG.
• Para copiar en JPG, WebP, AVIF, GIF, TIFF, BMP o ICO necesitas el asistente, una aplicación gratuita y opcional para Windows 10 (versión 1809) o posterior, de 64 bits. Los navegadores no permiten que una extensión copie esos formatos. Para descargar no hace falta.

DESCUBRE QUÉ TE LLEVAS
• Nahual lee el archivo y te dice su formato real, aunque su nombre diga otro.
• Ves cuánto pesará el resultado antes de copiarlo o descargarlo.

A TU MANERA
• Elige la esquina donde aparecen los botones y el tamaño mínimo de las imágenes.
• Apágalo en los sitios donde no lo quieras.
• Alt + C copia y Alt + S descarga la imagen que está bajo el cursor.
• En español e inglés.

PRIVADO
• Las imágenes se convierten en tu equipo. No hay cuentas, ni servidor, ni estadísticas.

CONVIENE SABER
• Un GIF animado convertido a otro formato conserva su primer fotograma.
• En JPG, las zonas transparentes se rellenan de blanco.
• El instalador del asistente se descarga de GitHub solo cuando lo pides. Todavía no está firmado, así que Windows puede pedirte confirmación.

Nahual es de código abierto: https://github.com/illien-dev/nahual
```

## Privacy

**Single purpose**

```text
Copy or download the image the user points at, in the format and quality they choose.
```

**storage**

```text
Saves the user's settings: format and quality for copying and downloading, position of the buttons, minimum image size, language and the sites where the extension is off. It also remembers which download is the installer of the optional helper, so that it is not downloaded twice.
```

**scripting**

```text
Registers the small script that notices when the pointer is over an image, leaving out the sites the user turned off, and loads the buttons in a page only when the first image is pointed at.
```

**downloads**

```text
Saves the image when the user presses the download button. It also saves the installer of the optional Windows helper when the user asks to install it.
```

**downloads.open**

```text
Opens the installer of the optional Windows helper after its download, only when the user presses "Open installer". Nothing else is opened.
```

**clipboardWrite**

```text
Puts the image on the clipboard when the user presses the copy button or its keyboard shortcut. The extension never reads the clipboard.
```

**nativeMessaging**

```text
Browsers only let extensions copy PNG and SVG images. The optional helper for Windows receives the converted image from the extension and puts it on the clipboard as a JPG, WebP, AVIF, GIF, TIFF, BMP or ICO file. Everything else works without it. The user installs it from the settings: the installer comes from the GitHub releases of this project and the extension checks its SHA-256 before saving it. The helper does not use the network, only accepts messages from this extension and runs only while it copies.
```

**offscreen**

```text
Converts images in a hidden document, because a service worker cannot create the Worker that does the conversion. The document closes after 30 seconds without use.
```

**declarativeNetRequestWithHostAccess**

```text
Many sites only serve an image when the request says which page shows it. While the extension requests the image the user pointed at, a temporary session rule sets the Referer header on that request, as the browser does. The rule only applies to requests made by the extension itself and is removed right after.
```

**Host permission**

```text
The buttons have to appear on any image of any page the user visits, and images are often served from a different domain than the page. The extension requests only the image the user points at, to know its format and size and to convert it on the user's computer. Nothing is sent to the developer or to anyone else. The user can turn the extension off site by site.
```

**Remote code:** no, I am not using remote code. The WebAssembly module is in the package.

**Data usage:** mark only **Website content**. The policy also asks to declare what is processed without leaving the computer, and the extension reads images from the page. Mark the three certifications.

**Privacy policy:** https://nahual.illien.dev/privacy/

## Distribution

Free, public, all regions.

## Test instructions

```text
No account is needed. Open any page with images, for example https://nahual.illien.dev, and point at a picture: the buttons appear in its corner. The arrow opens the formats and the quality. The settings are in the icon of the extension.

The helper is optional and only for Windows. In the settings, press "Install" under "When copying". The page downloads the installer from https://github.com/illien-dev/nahual/releases, whose source code is in crates/helper of the same repository.
```
