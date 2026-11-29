mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::Tasks::default())
        .invoke_handler(tauri::generate_handler![
            commands::repository_snapshot,
            commands::history_page,
            commands::file_diff,
            commands::commit_files,
            commands::create_commit,
            commands::fetch_remote,
            commands::push_remote,
            commands::cancel_operation,
            commands::configure_identity,
            commands::switch_branch,
            commands::create_branch,
            commands::pull_remote
        ])
        .run(tauri::generate_context!())
        .expect("SpinelGit could not start");
}
