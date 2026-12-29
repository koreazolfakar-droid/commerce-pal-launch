use std::time::Duration;

use futures_util::TryStreamExt;
use reqwest::{Client, Response};
use serde::de::DeserializeOwned;
use thiserror::Error;

pub const MAX_UPSTREAM_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const UPSTREAM_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const UPSTREAM_REQUEST_TIMEOUT: Duration = Duration::from_secs(15);

pub fn build_http_client() -> Client {
    Client::builder()
        .connect_timeout(UPSTREAM_CONNECT_TIMEOUT)
        .timeout(UPSTREAM_REQUEST_TIMEOUT)
        .build()
        .expect("fixed reqwest client settings must be valid")
}

pub async fn read_bounded_json<T: DeserializeOwned>(
    response: Response,
    max_bytes: usize,
) -> Result<T, UpstreamResponseError> {
    if response
        .content_length()
        .is_some_and(|length| length > max_bytes as u64)
    {
        return Err(UpstreamResponseError::TooLarge { limit: max_bytes });
    }

    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    while let Some(chunk) = stream
        .try_next()
        .await
        .map_err(UpstreamResponseError::Read)?
    {
        if body.len().saturating_add(chunk.len()) > max_bytes {
            return Err(UpstreamResponseError::TooLarge { limit: max_bytes });
        }
        body.extend_from_slice(&chunk);
    }

    serde_json::from_slice(&body).map_err(UpstreamResponseError::Json)
}

#[derive(Debug, Error)]
pub enum UpstreamResponseError {
    #[error("upstream response exceeded the configured {limit}-byte limit")]
    TooLarge { limit: usize },
    #[error("upstream response could not be read")]
    Read(#[source] reqwest::Error),
    #[error("upstream response was not valid JSON")]
    Json(#[source] serde_json::Error),
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::TcpListener,
        thread,
    };

    use reqwest::Client;
    use serde_json::Value;

    use super::{UpstreamResponseError, read_bounded_json};

    fn serve_once(response: &'static [u8]) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback listener");
        let address = listener.local_addr().expect("read loopback address");
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept local request");
            let mut request = [0_u8; 2048];
            let _ = stream.read(&mut request);
            let _ = stream.write_all(response);
        });
        (format!("http://{address}"), server)
    }

    #[tokio::test]
    async fn rejects_oversized_content_length_before_json_parsing() {
        let (url, server) = serve_once(
            b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\n12345678",
        );
        let response = Client::new().get(url).send().await.expect("local response");
        let error = read_bounded_json::<Value>(response, 4)
            .await
            .expect_err("oversized response must be rejected");
        server.join().expect("loopback server exits");
        assert!(matches!(
            error,
            UpstreamResponseError::TooLarge { limit: 4 }
        ));
    }

    #[tokio::test]
    async fn rejects_chunked_response_when_stream_crosses_limit() {
        let (url, server) = serve_once(
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n4\r\n1234\r\n4\r\n5678\r\n0\r\n\r\n",
        );
        let response = Client::new().get(url).send().await.expect("local response");
        let error = read_bounded_json::<Value>(response, 6)
            .await
            .expect_err("chunked body must be rejected at the limit");
        server.join().expect("loopback server exits");
        assert!(matches!(
            error,
            UpstreamResponseError::TooLarge { limit: 6 }
        ));
    }

    #[tokio::test]
    async fn accepts_valid_json_at_exact_byte_limit() {
        let (url, server) = serve_once(
            b"HTTP/1.1 200 OK\r\nContent-Length: 7\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{\"a\":1}",
        );
        let response = Client::new().get(url).send().await.expect("local response");
        let value = read_bounded_json::<Value>(response, 7)
            .await
            .expect("body at the limit is accepted");
        server.join().expect("loopback server exits");
        assert_eq!(value, serde_json::json!({ "a": 1 }));
    }
}
