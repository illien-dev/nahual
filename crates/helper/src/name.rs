//! Everything that carries the product name. The extension has its own copy in `extension/src/shared/name.ts`.

pub const NAME: &str = "Nahual";
/// How the browser finds this program.
pub const HOST: &str = "nahual.helper";
/// The extension's address, fixed by the `key` in its manifest.
pub const ORIGIN: &str = "chrome-extension://mehiagkbkcdeillagmjacjfkgnfdegig/";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
