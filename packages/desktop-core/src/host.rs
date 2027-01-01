//! Window operations belong to the shell. The gateway validates the caller
//! and the services own authorization, expiry and cancellation.
use crate::{local_runtime::DesktopMode, notifications::Action};
use anyhow::Result;
use axum::{
    http::{HeaderValue, StatusCode},
    response::Response,
};
use futures_util::future::BoxFuture;
use std::{path::PathBuf, sync::Arc};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

#[derive(Clone, PartialEq, Eq)]
pub struct Scope {
    pub team_id: String,
    pub cookie: HeaderValue,
}

pub enum WindowAction {
    Drag,
    ToggleMaximize,
    ZoomIn,
}

pub enum Request {
    Icon(Option<String>),
    Notification(Action, CancellationToken),
    #[cfg(target_os = "linux")]
    Microphone(bool, CancellationToken),
    #[cfg(not(target_os = "macos"))]
    EmergencyShortcut(bool, CancellationToken),
}

#[cfg(not(target_os = "macos"))]
pub struct TransferPrompt {
    pub message: String,
    pub once: &'static str,
    pub folder: Option<&'static str>,
    pub deny: &'static str,
}

#[cfg(not(target_os = "macos"))]
pub enum TransferChoice {
    Once,
    ShareFolder,
}

pub type Host = Arc<dyn DesktopHost>;

pub trait DesktopHost: Send + Sync {
    fn resources(&self) -> Option<PathBuf>;
    fn show(&self);
    fn restart(&self);
    fn window(&self, action: WindowAction) -> StatusCode;
    fn request(&self, request: Request) -> BoxFuture<'_, Response>;
    fn folders(&self, start: Option<PathBuf>) -> BoxFuture<'_, Result<Vec<PathBuf>, StatusCode>>;
    fn export(&self, indonesian: bool) -> BoxFuture<'_, Result<Option<PathBuf>, StatusCode>>;
    fn observe_scope(&self) -> Option<watch::Receiver<Option<Scope>>>;
    fn set_scope(&self, scope: Option<Scope>);
    fn clear_notifications(&self);
    fn refresh(&self);
    fn set_mode(&self, mode: DesktopMode);
    fn hud_html(&self) -> &'static str;
    fn set_lease(&self, active: bool, session_id: Option<String>, title: Option<String>);
    fn panic_stop(&self);
    fn control_active(&self) -> bool;

    #[cfg(not(target_os = "macos"))]
    fn inactive(&self) -> bool;
    #[cfg(not(target_os = "macos"))]
    fn display_event(&self, name: &'static str);
    #[cfg(not(target_os = "macos"))]
    fn consent(&self, message: String, indonesian: bool) -> BoxFuture<'_, Result<()>>;
    #[cfg(not(target_os = "macos"))]
    fn can_verify_owner(&self) -> BoxFuture<'_, bool>;
    #[cfg(not(target_os = "macos"))]
    fn verify_owner(&self, message: String) -> BoxFuture<'_, bool>;
    #[cfg(not(target_os = "macos"))]
    fn confirm_transfer(&self, prompt: TransferPrompt) -> BoxFuture<'_, Result<TransferChoice>>;
}
