//! `nk-dev <cmd>` with JSON args on stdin: prints the tool's JSON result.
//! Only for tests of the UI in a browser; the app itself calls `tools::tool`.
use std::io::Read;

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let cmd = std::env::args().nth(1).unwrap_or_default();
    let mut input = String::new();
    let _ = std::io::stdin().read_to_string(&mut input);
    let args = serde_json::from_str(&input).unwrap_or(serde_json::Value::Null);
    match nunchaku_lib::tools::dispatch(&cmd, args).await {
        Ok(v) => println!("{}", serde_json::json!({ "ok": v })),
        Err(e) => println!("{}", serde_json::json!({ "err": e })),
    }
}
