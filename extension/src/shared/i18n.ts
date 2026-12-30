/** The texts of the button and its panel. Every page loads them, so the ones of the settings are apart, in pages.ts. */
const en = {
  copyAs: 'Copy as',
  saveAs: 'Download as',
  copying: 'Copying as',
  saving: 'Downloading as',
  copied: 'Copied as',
  saved: 'Downloaded as',
  copy: 'Copy',
  save: 'Download',
  original: 'Original',
  more: 'More formats and quality',
  panel: 'Formats and quality',
  format: 'Format',
  quality: 'Quality',
  lossless: 'Lossless',
  balanced: 'Balanced',
  light: 'Small',
  keep: 'Use as my default from now on',
  measuring: 'Calculating size',
  same: 'same as the original',
  less: 'smaller than the original',
  larger: 'larger than the original',
  times: '× the original',
  percent: '%',
  decimal: '.',
  noteGif: 'GIF stores up to 256 colors.',
  noteIco: 'Exported at 256 × 256 px.',
  noteAlpha: 'Transparent areas are saved as white.',
  noteIntact: 'This is the original file, not recompressed.',
  copyFailed: 'Couldn’t copy',
  saveFailed: 'Couldn’t download',
  tooLarge: 'Image is too large',
  noHelper: 'The helper isn’t responding',
  retry: 'Try again',
  blocked: 'Blocked',
  open: 'Open',
}

export type Strings = typeof en

const es: Strings = {
  copyAs: 'Copiar en',
  saveAs: 'Descargar en',
  copying: 'Copiando en',
  saving: 'Descargando en',
  copied: 'Copiado en',
  saved: 'Descargado en',
  copy: 'Copiar',
  save: 'Descargar',
  original: 'Original',
  more: 'Más formatos y calidad',
  panel: 'Formatos y calidad',
  format: 'Formato',
  quality: 'Calidad',
  lossless: 'Sin pérdida',
  balanced: 'Equilibrada',
  light: 'Ligera',
  keep: 'Usar por defecto a partir de ahora',
  measuring: 'Calculando el peso',
  same: 'igual que el original',
  less: 'menos que el original',
  larger: 'más que el original',
  times: ' veces el original',
  percent: '\u00a0%',
  decimal: ',',
  noteGif: 'GIF guarda 256 colores como máximo.',
  noteIco: 'Se exporta a 256 × 256 px.',
  noteAlpha: 'Las zonas transparentes se guardan en blanco.',
  noteIntact: 'Es el archivo original, sin recomprimir.',
  copyFailed: 'No se pudo copiar',
  saveFailed: 'No se pudo descargar',
  tooLarge: 'La imagen es demasiado grande',
  noHelper: 'El asistente no responde',
  retry: 'Reintentar',
  blocked: 'Bloqueada',
  open: 'Abrir',
}

export const dictionaries = { en, es }
export type Language = 'auto' | keyof typeof dictionaries

/** English unless the browser speaks Spanish or the user chose a language. */
export const spoken = (language: Language, browser: string) => (language !== 'auto' ? language : /^es(-|$)/i.test(browser) ? 'es' : 'en')

const decimal = (n: number, t: Strings) => n.toFixed(1).replace('.', t.decimal)

export const sizeText = (bytes: number, t: Strings) =>
  bytes >= 999_500 ? `${decimal(bytes / 1e6, t)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`

export function compareText(ratio: number, t: Strings): string {
  const percent = `${Math.round(Math.abs(ratio - 1) * 100)}${t.percent}`
  if (Math.abs(ratio - 1) < 0.03) return t.same
  if (ratio < 1) return `${percent} ${t.less}`
  return ratio < 2 ? `${percent} ${t.larger}` : decimal(ratio, t) + t.times
}
