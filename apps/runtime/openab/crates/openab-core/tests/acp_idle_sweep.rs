//! The timer sweep must spare a session whose agent-initiated turn is still live
//! (NUPS-1237). Such a turn holds no connection lock and leaves `last_active`
//! frozen at the last client prompt, so age alone would reap it mid-turn.

use openab_core::acp::SessionPool;
use openab_core::config::AgentConfig;
use std::collections::HashMap;

// Run the same disposable ACP child on NTFS and POSIX filesystems.
// The leading newline separates the test harness prefix from JSON-RPC.
#[test]
#[ignore = "spawned by the idle sweep test"]
fn checkout_agent() {
    use serde_json::{json, Value};
    use std::io::{BufRead, Write};
    if std::env::var("OPENAB_CHECKOUT_FIXTURE").as_deref() != Ok("1") {
        return;
    }
    println!();
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let input: Value = serde_json::from_str(&line).unwrap();
        let result = match input["method"].as_str() {
            Some("initialize") => json!({
                "agentInfo":{"name":"fake","version":"0"},
                "agentCapabilities":{"loadSession":true}
            }),
            Some("session/new") => json!({"sessionId":format!("sess_fake_{}", std::process::id())}),
            Some("session/load") => json!({}),
            _ => continue,
        };
        println!(
            "{}",
            json!({"jsonrpc":"2.0","id":input["id"],"result":result})
        );
        std::io::stdout().flush().unwrap();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sweep_spares_live_agent_turns_and_reaps_idle_sessions() {
    let tmp = tempfile::tempdir().expect("tempdir");
    std::env::set_var("HOME", tmp.path());
    let script = std::env::current_exe().expect("test binary");
    let config = AgentConfig {
        command: script.to_string_lossy().into_owned(),
        args: ["--ignored", "--nocapture", "--exact", "checkout_agent"]
            .map(String::from)
            .to_vec(),
        working_dir: tmp.path().to_string_lossy().into_owned(),
        env: HashMap::from([("OPENAB_CHECKOUT_FIXTURE".into(), "1".into())]),
        inherit_env: vec![],
        command_explicit: true,
    };
    let pool = SessionPool::new(config, 3, 60, HashMap::new());

    let path = tmp.path().join("Checkout 雪");
    let workdir = path.to_str().unwrap();
    std::fs::create_dir(&path).unwrap();
    for key in ["acp:relaying", "acp:awaiting", "acp:idle"] {
        pool.get_or_create(key, Some(workdir), &[], None)
            .await
            .expect("create session");
    }
    let activity = |key: &'static str| {
        let pool = &pool;
        async move {
            pool.with_connection(key, |conn| {
                Box::pin(async move { Ok(conn.activity_handle()) })
            })
            .await
            .expect("activity handle")
        }
    };
    activity("acp:relaying").await.mark_agent_relay();
    activity("acp:awaiting").await.begin_agent_permission_wait();

    // An explicit release is scoped to a single idle, resumable checkout.
    // An activity signal must protect it even between prompts.
    for key in ["acp:relaying", "acp:awaiting"] {
        assert!(pool.release_checkout(key, workdir).await.is_err());
    }
    let native_session = || async {
        pool.with_connection("acp:idle", |conn| {
            Box::pin(async move { Ok(conn.acp_session_id.clone().unwrap()) })
        })
        .await
        .unwrap()
    };
    let before = native_session().await;
    assert!(pool
        .release_checkout("acp:idle", tmp.path().to_str().unwrap())
        .await
        .is_err());
    assert_eq!(before, native_session().await);
    pool.release_checkout("acp:idle", workdir).await.unwrap();
    assert_eq!(
        pool.execution_snapshot("acp:idle").await["state"],
        "dormant"
    );
    assert!(!pool
        .get_or_create("acp:idle", Some(workdir), &[], None)
        .await
        .unwrap());
    assert_eq!(before, native_session().await);

    // A zero TTL makes every session past the cutoff.
    pool.cleanup_idle(0).await;

    let connected = |key: &'static str| {
        let pool = &pool;
        async move {
            pool.with_connection(key, |_| Box::pin(async { Ok(()) }))
                .await
                .is_ok()
        }
    };
    assert!(
        connected("acp:relaying").await,
        "a relaying agent turn must survive the sweep"
    );
    assert!(
        connected("acp:awaiting").await,
        "a turn parked on a permission must survive the sweep"
    );
    assert!(
        !connected("acp:idle").await,
        "an idle session must be reaped"
    );
}
