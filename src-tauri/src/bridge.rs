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

#[derive(Clone)]
struct BridgeState {
    engine: Arc<DownloadEngine>,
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
    pub cookies: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    pub expected_checksum: Option<String>,
    pub queue_id: Option<String>,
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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeDownloadResponse {
    id: String,
    status: DownloadStatus,
    filename: String,
}

#[derive(Debug, Serialize)]
struct BridgeErrorBody {
    error: String,
}

/// Builds the authenticated `127.0.0.1` loopback HTTP router for browser extension handoff.
pub fn build_bridge_router(engine: Arc<DownloadEngine>) -> Router {
    let state = BridgeState { engine };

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

async fn handle_add_download(
    State(state): State<BridgeState>,
    Json(body): Json<BridgeAddDownloadRequest>,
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

    let req = AddDownloadRequest {
        url: body.url,
        filename: body.filename,
        headers: merged_headers,
        expected_checksum: body.expected_checksum,
        queue_id: body.queue_id,
        ..AddDownloadRequest::default()
    };

    match state.engine.add_download(req).await {
        Ok(record) => (
            StatusCode::CREATED,
            Json(BridgeDownloadResponse {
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
    mut headers: BTreeMap<String, String>,
    cookies: Option<&str>,
    referer: Option<&str>,
    user_agent: Option<&str>,
) -> Result<BTreeMap<String, String>, String> {
    for key in headers.keys() {
        let lower = key.trim().to_ascii_lowercase();
        if FORBIDDEN_REQUEST_HEADERS.contains(&lower.as_str()) {
            return Err(format!("header '{key}' is not allowed"));
        }
    }

    if let Some(c) = cookies.map(str::trim).filter(|s| !s.is_empty()) {
        upsert_header_case_insensitive(&mut headers, "Cookie", c);
    }
    if let Some(r) = referer.map(str::trim).filter(|s| !s.is_empty()) {
        upsert_header_case_insensitive(&mut headers, "Referer", r);
    }
    if let Some(ua) = user_agent.map(str::trim).filter(|s| !s.is_empty()) {
        upsert_header_case_insensitive(&mut headers, "User-Agent", ua);
    }
    Ok(headers)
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
    running: AsyncMutex<Option<RunningBridge>>,
}

impl BridgeController {
    pub fn new(engine: Arc<DownloadEngine>) -> Self {
        Self {
            engine,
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

        let router = build_bridge_router(Arc::clone(&self.engine));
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
