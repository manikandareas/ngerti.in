//! A channel gets only the owner's public description of a live operation.
//! Never open or persist the Bot's own transcript to discover a request.
use super::*;

pub(super) fn channel_card(api: &Workspace, team: &str, sid: &str, bot: &str) -> Option<Value> {
    for key in [team, sid, bot] {
        id(&json!(key)).ok()?;
    }
    let data = api
        .get(&format!(
            "/agent/conversations/{sid}/agents/{bot}/permissions/live-control?teamId={team}"
        ))
        .ok()?;
    if data["kind"] != "computer" {
        return None;
    }
    let wait = id(&data["waitId"]).ok()?;
    let action = data["action"].as_str()?;
    let app = data["app"].as_str()?;
    let card = json!({
        "channel":sid,
        "bot":bot,
        "request":{"toolCallId":wait,"approvalId":wait,"liveControl":true},
        "tool":{"toolName":"local_cua","toolCallId":wait,"input":{
            "title":format!("{action} · {app}"),"app":{"app":app,"action":action}
        }}
    });
    verify_approval(&card["tool"], &card["request"], true).ok()?;
    Some(card)
}

impl State {
    pub(super) fn channel_control(&mut self, card: Option<Value>) {
        if !self.turn.admitted || self.chat["kind"] != "channel" || !self.can_respond() {
            return;
        }
        if let Some(card) = &card
            && (card["channel"] != self.chat["sessionId"]
                || card["bot"].as_str() != self.turn.responder.as_deref()
                || card["request"]["approvalId"].as_str() == self.turn.answered_control.as_deref())
        {
            return;
        }
        if card != self.approval {
            self.approval = card;
            if self.approval.is_some() {
                platform::notify(self);
            }
        }
    }
}

pub(super) fn control_decision(
    chat: &Value,
    team: &str,
    card: &Value,
    approved: bool,
) -> Result<(String, Value)> {
    let tool = &card["tool"];
    let request = &card["request"];
    verify_approval(tool, request, approved)?;
    ensure!(
        tool["toolName"] == "local_cua"
            && request["liveControl"] == true
            && chat["teamId"] == team
            && chat["readOnly"] != true
            && tool["toolCallId"] == request["approvalId"],
        "Unverified Computer Use permission"
    );
    let sid = id(&chat["sessionId"])?;
    let wait = id(&request["approvalId"])?;
    let team = id(&json!(team))?.to_owned();
    let target = if chat["kind"] == "channel" {
        let bot = id(&card["bot"])?;
        ensure!(
            card["channel"] == sid
                && chat["agentSessionIds"]
                    .as_array()
                    .is_some_and(|members| members.iter().any(|member| member == bot)),
            "The selected Bot is no longer in this channel"
        );
        format!("{sid}/agents/{bot}")
    } else {
        ensure!(
            chat["isOwner"] == true && card["channel"].is_null(),
            "Expected an owner request"
        );
        sid.to_owned()
    };
    Ok((
        format!("/agent/conversations/{target}/permissions/{wait}?teamId={team}"),
        json!({"decision":if approved {"approved"} else {"rejected"},"liveControl":true}),
    ))
}
