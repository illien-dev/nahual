use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;

pub struct Strings {
  pub product: &'static str,
  pub ready: &'static str,
  pub ready_text: &'static str,
  pub ready_note: &'static str,
  pub install: &'static str,
  pub working: &'static str,
  pub done: &'static str,
  pub done_text: &'static str,
  pub error: &'static str,
  pub not_removed: &'static str,
  pub error_text: &'static str,
  pub retry: &'static str,
  pub installed: &'static str,
  pub version: &'static str,
  pub remove: &'static str,
  pub removed: &'static str,
  pub removed_text: &'static str,
  pub close: &'static str,
  pub minimize: &'static str,
}

const EN: Strings = Strings {
  product: "Nahual helper",
  ready: "Install the helper",
  ready_text: "Copy images from your browser\nas JPG, WebP and other formats.",
  ready_note: "Just for your user. No administrator permission needed.",
  install: "Install",
  working: "Installing",
  done: "All set",
  done_text: "Go back to your browser:\nyou can now copy in any format.",
  error: "Couldn’t install",
  not_removed: "Couldn’t remove",
  error_text: "The helper is in use.\nClose your browser and try again.",
  retry: "Try again",
  installed: "The helper is already installed",
  version: "Version",
  remove: "Remove",
  removed: "The helper was removed",
  removed_text: "You can still copy images as PNG from your browser.",
  close: "Close",
  minimize: "Minimize",
};

const ES: Strings = Strings {
  product: "Asistente de Nahual",
  ready: "Instalar el asistente",
  ready_text: "Copia imágenes desde tu navegador\nen JPG, WebP y otros formatos.",
  ready_note: "Solo para tu usuario. No pide permisos de administrador.",
  install: "Instalar",
  working: "Instalando",
  done: "Listo",
  done_text: "Vuelve al navegador:\nya puedes copiar en cualquier formato.",
  error: "No se pudo instalar",
  not_removed: "No se pudo quitar",
  error_text: "El asistente está en uso.\nCierra el navegador e inténtalo otra vez.",
  retry: "Reintentar",
  installed: "El asistente ya está instalado",
  version: "Versión",
  remove: "Quitar",
  removed: "El asistente se ha quitado",
  removed_text: "Puedes seguir copiando imágenes en PNG desde el navegador.",
  close: "Cerrar",
  minimize: "Minimizar",
};

/// Spanish when Windows is in Spanish, English otherwise.
pub fn strings() -> &'static Strings {
  const SPANISH: u16 = 0x0a;
  if unsafe { GetUserDefaultUILanguage() } & 0x3ff == SPANISH { &ES } else { &EN }
}
