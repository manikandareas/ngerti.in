//! Account-owned Code actions. The server resolves the checkout and admits the same turn as the app.
use crate::cli::{row, Ctx};
use crate::{config, render::clean};
use anyhow::{bail, Context, Result};
use clap::Subcommand;
use serde_json::{json, Value};
use std::io::Read;
use uuid::Uuid;

#[derive(Subcommand)]
pub enum CodeCommand {
    /// List registered projects with their Computer and unique ID.
    Projects,
    /// List the 100 most recently active Code tasks.
    List {
        #[arg(long)]
        project: Option<String>,
    },
    /// Open a Code task in the browser. With --json, print the link without opening it.
    Open { task: String },
    /// Show checkout, run and held queue state without printing private messages.
    Status { task: String },
    /// Stop the current run and hold queued messages.
    Stop { task: String },
    /// Release the held queue. Use --revision from status to reject stale intent.
    Resume {
        task: String,
        #[arg(long)]
        revision: Option<u64>,
    },
    /// Start in a registered project or follow up in a task. Reads stdin without PROMPT.
    Send {
        prompt: Option<String>,
        /// Registered ID from code projects. Requires --agent.
        #[arg(long, conflicts_with = "task", requires = "agent")]
        project: Option<String>,
        /// Existing Code task ID. Preserves the checkout, model and billing connection.
        #[arg(long)]
        task: Option<String>,
        /// Runtime ID on the project Computer (see agents).
        #[arg(long, requires = "project", alias = "runtime")]
        agent: Option<String>,
        /// Explicit provider connection for a new task.
        #[arg(long, requires = "project")]
        connection: Option<String>,
        /// Use a new isolated worktree instead of the registered root.
        #[arg(long, requires = "project", conflicts_with = "checkout")]
        worktree: bool,
        /// Starting reference for the new worktree.
        #[arg(long, requires = "worktree")]
        base: Option<String>,
        /// Select an existing checkout by absolute path on the project Computer.
        #[arg(long, requires = "project")]
        checkout: Option<String>,
        /// Stable UUID for this send. Use the same value to retry after a lost response.
        #[arg(long)]
        request_id: Option<String>,
    },
}

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    row[key].as_str().unwrap_or_default()
}

async fn task_status(ctx: &Ctx, task: &str) -> Result<Value> {
    ctx.api
        .code_tasks(&ctx.team_id(), None, Some(task))
        .await?
        .into_iter()
        .find(|row| row["sessionId"] == task)
        .context("Choose a current Code task.")
}

fn task_link(team: &str, task: &str) -> Result<String> {
    let origin = std::env::var("NGERTIIN_WEB_URL").unwrap_or_else(|_| config::api_url());
    let mut url = url::Url::parse(&origin)?;
    if !matches!(url.scheme(), "https" | "http") {
        bail!("Set NGERTIIN_WEB_URL to the web app URL.")
    }
    if url.host_str() == Some("127.0.0.1") && url.port() == Some(8332) && std::env::var_os("NGERTIIN_WEB_URL").is_none()
    {
        url.set_port(Some(8331)).map_err(|_| anyhow::anyhow!("Invalid local web URL."))?;
    }
    url.set_query(None);
    url.set_fragment(None);
    url.path_segments_mut()
        .map_err(|_| anyhow::anyhow!("Invalid web app URL."))?
        .clear()
        .extend(["teams", team, "agent", task]);
    Ok(url.to_string())
}

pub async fn run(ctx: &Ctx, command: CodeCommand) -> Result<()> {
    let team = ctx.team_id();
    match command {
        CodeCommand::Projects => {
            let projects: Vec<_> = ctx
                .api
                .projects(&team)
                .await?
                .into_iter()
                .filter(|p| p["archivedAt"].is_null())
                .map(|p| {
                    json!({
                        "id":p["id"],"name":p["name"],"deviceId":p["computer"]["deviceId"],"revision":p["revision"]
                    })
                })
                .collect();
            if ctx.json {
                ctx.print_json(&json!(projects));
            } else {
                for p in projects {
                    row(false, &[text(&p, "name"), text(&p, "deviceId"), text(&p, "id")]);
                }
            }
        }
        CodeCommand::List { project } => {
            let tasks = ctx.api.code_tasks(&team, project.as_deref(), None).await?;
            if ctx.json {
                ctx.print_json(&json!(tasks));
            } else {
                for task in tasks {
                    row(
                        false,
                        &[text(&task, "sessionId"), text(&task, "title"), text(&task["workspace"], "projectId")],
                    );
                }
            }
        }
        CodeCommand::Open { task } => {
            task_status(ctx, &task).await?;
            let url = task_link(&team, &task)?;
            if ctx.json {
                ctx.print_json(&json!({"sessionId":task,"url":url}));
            } else {
                println!("{url}");
                open::that(url).context("Open the printed task URL in your browser.")?;
            }
        }
        CodeCommand::Status { task } => {
            let status = task_status(ctx, &task).await?;
            if ctx.json {
                ctx.print_json(&status);
            } else {
                row(
                    false,
                    &[
                        &task,
                        text(&status, "title"),
                        text(&status["workspace"], "state"),
                        text(&status["workspace"]["computer"], "deviceId"),
                    ],
                );
                println!(
                    "Running {} · queued {} · held {} · revision {}",
                    status["running"], status["queued"], status["held"], status["revision"]
                );
            }
        }
        CodeCommand::Stop { task } => {
            let status = task_status(ctx, &task).await?;
            let result = if status["held"] == true && status["running"] == false {
                json!({"status":"held"})
            } else {
                ctx.api.cancel_runtime(&team, &task).await?
            };
            if ctx.json {
                ctx.print_json(&result);
            } else {
                row(false, &[&task, text(&result, "status")]);
            }
        }
        CodeCommand::Resume { task, revision } => {
            let status = task_status(ctx, &task).await?;
            if status["held"] != true {
                bail!("This queue is already active.")
            }
            let rev = revision.or_else(|| status["revision"].as_u64()).context("Refresh the task before resuming.")?;
            let result = ctx.api.resume_queue(&team, &task, rev).await?;
            if ctx.json {
                ctx.print_json(&result);
            } else {
                println!("Resumed the queue for {}", clean(&task));
            }
        }
        CodeCommand::Send { prompt, project, task, agent, connection, worktree, base, checkout, request_id } => {
            if project.is_none() && task.is_none() {
                bail!("Choose --project ID --agent ID for a new Code task, or --task ID to follow up.");
            }
            let mut prompt = prompt.unwrap_or_default();
            if prompt == "-" || prompt.is_empty() {
                prompt.clear();
                std::io::stdin().read_to_string(&mut prompt)?;
            }
            if prompt.trim().is_empty() {
                bail!("Pass a prompt or pipe one on stdin.")
            }
            let id = request_id
                .map(|value| Uuid::parse_str(&value))
                .transpose()
                .context("Use a UUID for --request-id.")?
                .unwrap_or_else(Uuid::new_v4)
                .to_string();
            let (mut body, session) = if let Some(task) = task {
                let status = task_status(ctx, &task).await?;
                let workspace = status["workspace"]["workspaceId"].as_str().context("Wait for a ready checkout.")?;
                (json!({"target":"task","sessionId":task,"workspaceId":workspace}), task)
            } else {
                let project = project.context("Select a registered project with --project.")?;
                if Uuid::parse_str(&project).is_err() {
                    bail!("Choose an active project ID from ngertiin code projects.");
                }
                let record = match ctx.api.project(&team, &project).await {
                    Ok(record) if record["archivedAt"].is_null() && record["unregisteredAt"].is_null() => record,
                    Ok(_) => bail!("Choose an active project ID from ngertiin code projects."),
                    Err(err) if err.status == 404 => {
                        bail!("Choose an active project ID from ngertiin code projects.")
                    }
                    Err(err) => return Err(err.into()),
                };
                let selection = if let Some(path) = checkout {
                    json!({"mode":"existing","path":path})
                } else if worktree {
                    let mut selection = json!({"mode":"worktree"});
                    if let Some(reference) = base {
                        selection["baseRef"] = json!(reference);
                    }
                    selection
                } else {
                    json!({"mode":"root"})
                };
                let mut request = json!({"target":"project","projectId":project,"projectRevision":record["revision"],"runtimeId":agent,"selection":selection});
                if let Some(connection) = connection {
                    request["providerConnectionId"] = json!(connection);
                }
                (request, id.clone())
            };
            body["operationId"] = json!(id);
            body["prompt"] = json!(prompt.trim());
            let result = ctx
                .api
                .code_send(&team, &body)
                .await
                .with_context(|| format!("Send request {id} (use the same --request-id to retry)"))?;
            let status = result["status"]
                .as_str()
                .context("Check the task before retrying. No delivery receipt was returned.")?;
            if ctx.json {
                ctx.print_json(&json!({"requestId":id,"sessionId":session,"status":status}));
            } else {
                row(false, &[status, &session, "request", &id]);
            }
        }
    }
    Ok(())
}
