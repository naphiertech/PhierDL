use std::collections::BTreeMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;

use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use phierdl_engine::{
    AddDownloadRequest, DownloadEngine, DownloadStatus, EngineError, RefreshLinkRequest,
};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::Mutex as AsyncMutex;
use tokio_util::sync::CancellationToken;
use tracing::{error, info};
use url::Url;

const FORBIDDEN_REQUEST_HEADERS: &[&str] = &[
    "host",
    "content-length",
    "transfer-encoding",
    "connection",
    "keep-alive",
    "proxy-connection",
    "te",
    "trailer",
    "upgrade",
    "range",
];

/// Callback invoked when the loopback bridge receives a handoff that requires UI confirmation.
pub type HandoffCallback = Arc<dyn Fn(BrowserHandoffPayload) + Send + Sync>;

#[derive(Clone)]
struct BridgeState {
    engine: Arc<DownloadEngine>,
    on_handoff: Option<HandoffCallback>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    ok: bool,
    version: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeAddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub file_size: Option<u64>,
    pub mime: Option<String>,
    pub cookies: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    pub expected_checksum: Option<String>,
    pub queue_id: Option<String>,
    pub source: Option<String>,
    #[serde(default)]
    pub force_confirm: bool,
    #[serde(default)]
    pub is_media: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeRefreshRequest {
    pub url: String,
    pub cookies: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

/// Typed browser handoff payload forwarded to the desktop UI for confirmation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserHandoffPayload {
    pub url: String,
    pub filename: Option<String>,
    pub file_size: Option<u64>,
    pub mime: Option<String>,
    pub referer: Option<String>,
    pub headers: BTreeMap<String, String>,
    pub expected_checksum: Option<String>,
    pub queue_id: Option<String>,
    pub source: String,
    #[serde(default)]
    pub is_media: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeDownloadResponse {
    accepted: bool,
    mode: &'static str,
    id: String,
    status: DownloadStatus,
    filename: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeAcceptedResponse {
    accepted: bool,
    mode: &'static str,
}

#[derive(Debug, Serialize)]
struct BridgeErrorBody {
    error: String,
}

/// Builds the authenticated `127.0.0.1` loopback HTTP router without a UI confirmation handler
/// (all valid requests enqueue directly via the engine).
pub fn build_bridge_router(engine: Arc<DownloadEngine>) -> Router {
    build_bridge_router_with_handoff(engine, None)
}

/// Builds the authenticated `127.0.0.1` loopback HTTP router with an optional confirmation handler.
/// When `on_handoff` is provided and confirmation is required (`forceConfirm` or
/// `!settings.auto_start_browser_downloads`), `POST /api/v1/downloads` returns `202 Accepted`
/// and invokes `on_handoff` instead of starting the download immediately.
pub fn build_bridge_router_with_handoff(
    engine: Arc<DownloadEngine>,
    on_handoff: Option<HandoffCallback>,
) -> Router {
    let state = BridgeState { engine, on_handoff };

    let authed_api = Router::new()
        .route("/api/v1/downloads", post(handle_add_download))
        .route("/api/v1/downloads/{id}/refresh", post(handle_refresh_link))
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            bearer_auth_middleware,
        ));

    Router::new()
        .route("/health", get(handle_health))
        .merge(authed_api)
        .layer(middleware::from_fn(extension_cors_middleware))
        .with_state(state)
}

async fn bearer_auth_middleware(
    State(state): State<BridgeState>,
    req: Request,
    next: Next,
) -> Response {
    if req.method() == Method::OPTIONS {
        return next.run(req).await;
    }
    let expected = state.engine.get_settings().loopback_auth_token;
    if !is_authorized(req.headers(), &expected) {
        return error_response(StatusCode::UNAUTHORIZED, "unauthorized");
    }
    next.run(req).await
}

async fn extension_cors_middleware(req: Request, next: Next) -> Response {
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(ToOwned::to_owned);

    let allowed_origin = origin.filter(|o| is_allowed_extension_origin(o));

    if req.method() == Method::OPTIONS {
        let mut resp = StatusCode::NO_CONTENT.into_response();
        apply_cors_headers(resp.headers_mut(), allowed_origin.as_deref());
        return resp;
    }

    let mut resp = next.run(req).await;
    apply_cors_headers(resp.headers_mut(), allowed_origin.as_deref());
    resp
}

fn is_allowed_extension_origin(origin: &str) -> bool {
    let Ok(parsed) = Url::parse(origin) else {
        return false;
    };
    let valid_scheme = matches!(
        parsed.scheme(),
        "chrome-extension" | "moz-extension" | "edge-extension"
    );
    valid_scheme
        && parsed.host_str().is_some_and(|h| !h.is_empty())
        && (parsed.path().is_empty() || parsed.path() == "/")
        && parsed.query().is_none()
        && parsed.fragment().is_none()
}

fn apply_cors_headers(headers: &mut HeaderMap, allowed_origin: Option<&str>) {
    headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    if let Some(origin) = allowed_origin
        && let Ok(val) = HeaderValue::from_str(origin)
    {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Authorization, Content-Type"),
        );
    }
}

async fn handle_health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        version: env!("CARGO_PKG_VERSION"),
    })
}

fn validate_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| "invalid HTTP or HTTPS URL".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("only http and https URLs are supported".to_string());
    }
    if parsed.host_str().is_none_or(str::is_empty) {
        return Err("URL must include a valid host".to_string());
    }
    Ok(trimmed.to_string())
}

async fn handle_add_download(
    State(state): State<BridgeState>,
    Json(body): Json<BridgeAddDownloadRequest>,
) -> Response {
    let url = match validate_http_url(&body.url) {
        Ok(valid) => valid,
        Err(msg) => return error_response(StatusCode::BAD_REQUEST, &msg),
    };

    let merged_headers = match merge_browser_headers(
        body.headers,
        body.cookies.as_deref(),
        body.referer.as_deref(),
        body.user_agent.as_deref(),
    ) {
        Ok(h) => h,
        Err(msg) => return error_response(StatusCode::BAD_REQUEST, &msg),
    };

    let settings = state.engine.get_settings();
    let is_media = body
        .is_media
        .unwrap_or_else(|| phierdl_engine::is_media_site_url(&url));
    let requires_confirmation =
        body.force_confirm || is_media || !settings.auto_start_browser_downloads;

    if requires_confirmation
        && let Some(on_handoff) = &state.on_handoff
    {
        let payload = BrowserHandoffPayload {
            url,
            filename: body
                .filename
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            file_size: body.file_size,
            mime: body
                .mime
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            referer: body
                .referer
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            headers: merged_headers,
            expected_checksum: body
                .expected_checksum
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            queue_id: body
                .queue_id
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            source: body
                .source
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "intercept".to_string()),
            is_media,
        };

        on_handoff(payload);
        return (
            StatusCode::ACCEPTED,
            Json(BridgeAcceptedResponse {
                accepted: true,
                mode: "confirm",
            }),
        )
            .into_response();
    }

    let req = AddDownloadRequest {
        url,
        filename: body.filename,
        headers: merged_headers,
        expected_checksum: body.expected_checksum,
        queue_id: body.queue_id,
        kind: if is_media {
            phierdl_engine::DownloadKind::Media
        } else {
            phierdl_engine::DownloadKind::Http
        },
        ..AddDownloadRequest::default()
    };

    match state.engine.add_download(req).await {
        Ok(record) => (
            StatusCode::CREATED,
            Json(BridgeDownloadResponse {
                accepted: true,
                mode: "started",
                id: record.id,
                status: record.status,
                filename: record.filename,
            }),
        )
            .into_response(),
        Err(err) => map_engine_error(err),
    }
}

async fn handle_refresh_link(
    State(state): State<BridgeState>,
    Path(id): Path<String>,
    Json(body): Json<BridgeRefreshRequest>,
) -> Response {
    let merged_headers = match merge_browser_headers(
        body.headers,
        body.cookies.as_deref(),
        body.referer.as_deref(),
        body.user_agent.as_deref(),
    ) {
        Ok(h) => h,
        Err(msg) => return error_response(StatusCode::BAD_REQUEST, &msg),
    };

    let req = RefreshLinkRequest {
        url: body.url,
        headers: merged_headers,
    };

    match state.engine.refresh_download_link(&id, req).await {
        Ok(record) => (
            StatusCode::OK,
            Json(BridgeDownloadResponse {
                accepted: true,
                mode: "started",
                id: record.id,
                status: record.status,
                filename: record.filename,
            }),
        )
            .into_response(),
        Err(err) => map_engine_error(err),
    }
}

fn merge_browser_headers(
    headers: BTreeMap<String, String>,
    cookies: Option<&str>,
    referer: Option<&str>,
    user_agent: Option<&str>,
) -> Result<BTreeMap<String, String>, String> {
    let mut validated = BTreeMap::new();
    for (key, value) in headers {
        let trimmed_key = key.trim();
        let lower = trimmed_key.to_ascii_lowercase();
        if FORBIDDEN_REQUEST_HEADERS.contains(&lower.as_str()) {
            return Err(format!("header '{key}' is not allowed"));
        }
        if HeaderName::from_bytes(trimmed_key.as_bytes()).is_err() {
            return Err(format!("invalid header name '{key}'"));
        }
        if HeaderValue::from_str(&value).is_err() {
            return Err(format!("invalid header value for '{key}'"));
        }
        upsert_header_case_insensitive(&mut validated, trimmed_key, &value);
    }

    if let Some(c) = cookies.map(str::trim).filter(|s| !s.is_empty()) {
        if HeaderValue::from_str(c).is_err() {
            return Err("invalid Cookie header value".to_string());
        }
        upsert_header_case_insensitive(&mut validated, "Cookie", c);
    }
    if let Some(r) = referer.map(str::trim).filter(|s| !s.is_empty()) {
        if HeaderValue::from_str(r).is_err() {
            return Err("invalid Referer header value".to_string());
        }
        upsert_header_case_insensitive(&mut validated, "Referer", r);
    }
    if let Some(ua) = user_agent.map(str::trim).filter(|s| !s.is_empty()) {
        if HeaderValue::from_str(ua).is_err() {
            return Err("invalid User-Agent header value".to_string());
        }
        upsert_header_case_insensitive(&mut validated, "User-Agent", ua);
    }
    Ok(validated)
}

fn upsert_header_case_insensitive(map: &mut BTreeMap<String, String>, name: &str, value: &str) {
    map.retain(|k, _| !k.eq_ignore_ascii_case(name));
    if HeaderName::from_bytes(name.as_bytes()).is_ok() {
        map.insert(name.to_string(), value.to_string());
    }
}

fn is_authorized(headers: &HeaderMap, expected_token: &str) -> bool {
    let expected = expected_token.trim();
    if expected.is_empty() {
        return false;
    }
    let Some(raw) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let Some(provided) = raw.strip_prefix("Bearer ") else {
        return false;
    };
    constant_time_eq(provided.trim().as_bytes(), expected.as_bytes())
}

fn constant_time_eq(provided: &[u8], expected: &[u8]) -> bool {
    let max_len = provided.len().max(expected.len());
    let mut diff = provided.len() ^ expected.len();
    for i in 0..max_len {
        let a = provided.get(i).copied().unwrap_or(0);
        let b = expected.get(i).copied().unwrap_or(0);
        diff |= usize::from(a ^ b);
    }
    std::hint::black_box(diff) == 0
}

fn map_engine_error(err: EngineError) -> Response {
    let status = match &err {
        EngineError::NotFound(_) => StatusCode::NOT_FOUND,
        EngineError::InvalidUrl(_)
        | EngineError::InvalidHeader(_)
        | EngineError::InvalidDestination(_)
        | EngineError::InvalidQueue(_)
        | EngineError::InvalidChecksum(_) => StatusCode::BAD_REQUEST,
        EngineError::DuplicateFile { .. } | EngineError::InvalidTransition { .. } => {
            StatusCode::CONFLICT
        }
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    error_response(status, &err.to_string())
}

fn error_response(status: StatusCode, message: &str) -> Response {
    (
        status,
        Json(BridgeErrorBody {
            error: message.to_string(),
        }),
    )
        .into_response()
}

struct RunningBridge {
    port: u16,
    cancel: CancellationToken,
}

/// Manages the lifecycle of the `127.0.0.1` loopback HTTP server, supporting live port changes.
pub struct BridgeController {
    engine: Arc<DownloadEngine>,
    on_handoff: Option<HandoffCallback>,
    running: AsyncMutex<Option<RunningBridge>>,
}

impl BridgeController {
    pub fn new(engine: Arc<DownloadEngine>, on_handoff: Option<HandoffCallback>) -> Self {
        Self {
            engine,
            on_handoff,
            running: AsyncMutex::new(None),
        }
    }

    /// Binds and serves strictly on `127.0.0.1:<port>`. Serializes transitions and cancels any prior listener.
    pub async fn start_or_restart(&self, port: u16) -> Result<(), String> {
        let mut guard = self.running.lock().await;
        if guard.as_ref().is_some_and(|r| r.port == port) {
            return Ok(());
        }

        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
        let listener = TcpListener::bind(addr)
            .await
            .map_err(|e| format!("failed to bind loopback bridge on 127.0.0.1:{port}: {e}"))?;

        let cancel = CancellationToken::new();
        let task_cancel = cancel.clone();
        if let Some(old) = guard.replace(RunningBridge { port, cancel }) {
            old.cancel.cancel();
        }
        drop(guard);

        let router =
            build_bridge_router_with_handoff(Arc::clone(&self.engine), self.on_handoff.clone());
        info!(port, "loopback HTTP bridge listening on 127.0.0.1:{port}");

        tokio::spawn(async move {
            let server = axum::serve(listener, router).with_graceful_shutdown(async move {
                task_cancel.cancelled().await;
            });
            if let Err(err) = server.await {
                error!(port, error = %err, "loopback HTTP bridge exited with error");
            }
        });

        Ok(())
    }

    pub async fn shutdown(&self) {
        if let Some(prev) = self.running.lock().await.take() {
            prev.cancel.cancel();
        }
    }
}
