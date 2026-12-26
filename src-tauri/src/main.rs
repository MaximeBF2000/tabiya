#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use serde_json::Value;
use std::sync::Arc;
use tabiya_core::Host;
use tauri::{Emitter, Manager, State};

#[tauri::command]
async fn call(core: State<'_, Arc<Host>>, cmd: String, args: Value) -> Result<Value, String> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || core.call(&cmd, &args)).await.map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let h = app.handle().clone();
            let res = app.path().resource_dir()?.join("resources");
            // Tests point this at a scratch folder so they never touch real progress.
            let data = match std::env::var_os("TABIYA_DATA") { Some(d) => d.into(), None => app.path().app_data_dir()? };
            let core = Host::new(res, data, Box::new(move |ev, v| { let _ = h.emit(ev, v); }));
            app.manage(Arc::new(core));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![call])
        .run(tauri::generate_context!())
        .expect("could not start Tabiya");
}
