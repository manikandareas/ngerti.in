use super::*;
use futures_util::StreamExt;
use zbus::{Connection, Proxy, zvariant::Value};

const NAME: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";

async fn service(connection: Connection) -> zbus::Result<(Proxy<'static>, Vec<String>)> {
    let proxy = Proxy::new_owned(connection, NAME, PATH, NAME).await?;
    let features: Vec<String> = proxy.call("GetCapabilities", &()).await?;
    Ok((proxy, features))
}

pub(super) async fn permission(_: bool) -> &'static str {
    let Ok(connection) = Connection::session().await else {
        return "unsupported";
    };
    match service(connection).await {
        Ok((_, features)) if features.iter().any(|x| x == "actions") => "granted",
        _ => "unsupported",
    }
}

pub(super) async fn deliver(
    title: String,
    body: String,
    sent: oneshot::Sender<()>,
    cancel: CancellationToken,
) -> anyhow::Result<bool> {
    deliver_on(Connection::session().await?, title, body, sent, cancel).await
}

async fn deliver_on(
    connection: Connection,
    title: String,
    body: String,
    sent: oneshot::Sender<()>,
    cancel: CancellationToken,
) -> anyhow::Result<bool> {
    let (proxy, features) = service(connection).await?;
    anyhow::ensure!(
        features.iter().any(|x| x == "actions"),
        "Actionable notifications unavailable"
    );
    let mut actions = proxy.receive_signal("ActionInvoked").await?;
    let mut closed = proxy.receive_signal("NotificationClosed").await?;
    let body = if features.iter().any(|x| x == "body-markup") {
        escape(&body)
    } else {
        body
    };
    if cancel.is_cancelled() {
        return Ok(false);
    }
    let hints = HashMap::from([("transient", Value::from(true))]);
    let number: u32 = proxy
        .call(
            "Notify",
            &(
                "Ngertiin",
                0u32,
                "Ngertiin",
                title,
                body,
                vec!["default", "Open"],
                hints,
                -1i32,
            ),
        )
        .await?;
    let _ = sent.send(());
    let open = loop {
        tokio::select! {
            biased;
            _=cancel.cancelled()=>break false,
            msg=actions.next()=>{
                let Some(msg)=msg else{break false};
                if let Ok((id,key))=msg.body().deserialize::<(u32,String)>()
                    && id==number && key=="default" {break true}
            }
            msg=closed.next()=>{
                let Some(msg)=msg else{break false};
                if let Ok((id,_))=msg.body().deserialize::<(u32,u32)>() && id==number {return Ok(false)}
            }
        }
    };
    let _ = tokio::time::timeout(
        Duration::from_secs(2),
        proxy.call::<_, _, ()>("CloseNotification", &(number,)),
    )
    .await;
    Ok(open)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        process::Stdio,
        sync::{
            Arc,
            atomic::{AtomicU32, Ordering},
        },
    };
    use tokio::io::AsyncBufReadExt;
    use zbus::{connection::Builder, zvariant::OwnedValue};

    struct Desktop(Arc<AtomicU32>);

    #[zbus::interface(name = "org.freedesktop.Notifications")]
    impl Desktop {
        fn get_capabilities(&self) -> Vec<&str> {
            vec!["actions", "body-markup"]
        }

        #[allow(clippy::too_many_arguments)]
        fn notify(
            &self,
            name: &str,
            replaces: u32,
            _icon: &str,
            title: &str,
            body: &str,
            actions: Vec<String>,
            hints: HashMap<String, OwnedValue>,
            _timeout: i32,
        ) -> u32 {
            assert_eq!(name, "Ngertiin");
            assert_eq!(replaces, 0);
            assert_eq!(title, "Reply");
            assert_eq!(body, "&lt;message&gt;");
            assert_eq!(actions, ["default", "Open"]);
            assert!(bool::try_from(hints.get("transient").unwrap()).unwrap());
            93
        }
        fn close_notification(&self, id: u32) {
            assert_eq!(id, 93);
            self.0.fetch_add(1, Ordering::Relaxed);
        }
    }

    #[tokio::test]
    async fn test_notification_delivery_on_private_bus() -> anyhow::Result<()> {
        // Never publish a test notification on the running desktop.
        let mut daemon = tokio::process::Command::new("dbus-daemon")
            .args(["--session", "--nofork", "--print-address=1"])
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let address = tokio::io::BufReader::new(daemon.stdout.take().unwrap())
            .lines()
            .next_line()
            .await?
            .unwrap();
        let count = Arc::new(AtomicU32::new(0));
        let bus = Builder::address(address.as_str())?
            .name(NAME)?
            .serve_at(PATH, Desktop(count.clone()))?
            .build()
            .await?;
        let client = Builder::address(address.as_str())?.build().await?;
        for mode in ["open", "close", "clear"] {
            let (sent, receipt) = oneshot::channel();
            let cancel = CancellationToken::new();
            let task = tokio::spawn(deliver_on(
                client.clone(),
                "Reply".into(),
                "<message>".into(),
                sent,
                cancel.clone(),
            ));
            tokio::time::timeout(Duration::from_secs(5), receipt).await??;
            bus.emit_signal(
                None::<&str>,
                PATH,
                NAME,
                "ActionInvoked",
                &(94u32, "default"),
            )
            .await?;
            match mode {
                "open" => {
                    bus.emit_signal(
                        None::<&str>,
                        PATH,
                        NAME,
                        "ActionInvoked",
                        &(93u32, "default"),
                    )
                    .await?
                }
                "close" => {
                    bus.emit_signal(
                        None::<&str>,
                        PATH,
                        NAME,
                        "NotificationClosed",
                        &(93u32, 2u32),
                    )
                    .await?
                }
                _ => cancel.cancel(),
            }
            assert_eq!(
                tokio::time::timeout(Duration::from_secs(5), task).await???,
                mode == "open"
            );
        }
        assert_eq!(count.load(Ordering::Relaxed), 2);
        daemon.kill().await?;
        Ok(())
    }
}
