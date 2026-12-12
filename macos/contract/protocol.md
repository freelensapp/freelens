# Sidecar protocol

Version 1. The Swift app and the sidecar (the headless Electron main process) use this protocol. The types are in `packages/core/src/main/native-bridge/protocol.ts`. The sample frames are in `macos/contract/fixtures/`. The TypeScript tests and the Swift tests decode the same files.

## Channels

- Control channel: a WebSocket on `127.0.0.1`. It carries request channels, message channels and subscriptions.
- Proxy: the existing freelens-proxy. It carries the Kubernetes API, watches and shells. It is not part of this protocol, except for the handshake data.

## Handshake over the pipe

The Swift app starts the sidecar with an inherited pipe on file descriptor 3. The sidecar writes one line of JSON (`handshake-pipe.json`), then closes the pipe. The sidecar never puts the tokens in argv, in the environment, or in a log.

| Field                           | Meaning                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`                          | Always `sidecar-ready`.                                                                                                                     |
| `protocolVersion`               | Integer. The app refuses a version it does not know.                                                                                        |
| `control.host`                  | Always `127.0.0.1`.                                                                                                                         |
| `control.port`, `control.token` | The control channel port and a random token of at least 32 bytes, base64url without padding (at least 43 characters). Ports are 1 to 65535. |
| `proxy.port`, `proxy.token`     | The freelens-proxy port and its bearer token.                                                                                               |
| `proxy.certificateSha256`       | Lowercase hex SHA-256 of the DER proxy certificate. The app pins it.                                                                        |

## Connection and authentication

1. The app opens `ws://127.0.0.1:<port>/` with the header `Authorization: Bearer <control.token>`.
2. The sidecar compares the token in constant time. It answers a missing or wrong token with HTTP 401 and does not upgrade. It refuses a connection from an address that is not loopback with HTTP 403.
3. The app sends `hello`. The sidecar answers `ready`. Before `ready`, the sidecar closes the socket with code 4400 for any other frame. After `ready`, an invalid frame gets an `error` frame and the socket stays open.
4. One client at a time. A second authenticated connection closes the first with code 4409.

## Frames

Each frame is one WebSocket text message with one JSON object. Each frame has `v` (integer, 1) and `type`. A frame has at most 16 MiB. Unknown fields are ignored. An unknown `type`, or a frame sent in the wrong direction (for example `ready` from the app), gets an `error` frame with code `unknown-frame`.

| Type           | Direction      | Fields                                                                                                                                                                               |
| -------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hello`        | app to sidecar | `clientName`, `clientVersion`, `protocolVersion`                                                                                                                                     |
| `ready`        | sidecar to app | `protocolVersion`, `sidecarVersion`, `capabilities`                                                                                                                                  |
| `request`      | app to sidecar | `id`, `channel`, `payload`                                                                                                                                                           |
| `response`     | sidecar to app | `id`, `ok`, then `payload` when `ok` is true, or `error` when false                                                                                                                  |
| `message`      | app to sidecar | `channel`, `payload` (no answer)                                                                                                                                                     |
| `subscribe`    | app to sidecar | `id`, `channel`                                                                                                                                                                      |
| `subscribed`   | sidecar to app | `id`                                                                                                                                                                                 |
| `unsubscribe`  | app to sidecar | `id`                                                                                                                                                                                 |
| `event`        | sidecar to app | `id` (the subscription), `channel`, `payload`                                                                                                                                        |
| `ping`, `pong` | both           | `nonce`. The receiver answers `pong` with the same nonce.                                                                                                                            |
| `error`        | sidecar to app | `id` (optional) and `error`. With `id`, it answers a failed `subscribe` (for example `channel-not-found`, `duplicate-id`). Without `id`, it answers a frame that has no usable `id`. |

Messages from the sidecar to the app (for example connection updates and protocol routes) use subscriptions: the app sends `subscribe` with the name of the message channel, and the sidecar sends each message on that channel as one `event` frame with the `id` of the subscription. The `message` frame never goes from the sidecar to the app.

`channel` is the name of an existing request channel or message channel. `payload` is any JSON value. `id` is a string chosen by the app, unique among the open requests and subscriptions of the connection. The sidecar answers each `request` with exactly one `response`, in any order. The sidecar answers each `subscribe` with either `subscribed` or `error` with the same `id`.

## Errors

An error has `code` (string), `message` (string, safe to show) and optional `details` (JSON). The codes:

| Code                  | Meaning                                                                   |
| --------------------- | ------------------------------------------------------------------------- |
| `bad-frame`           | The frame is not valid JSON, or a field is missing or has the wrong type. |
| `unknown-frame`       | The `type` is not known.                                                  |
| `unsupported-version` | The `v` or `protocolVersion` is not supported.                            |
| `channel-not-found`   | No handler for the channel.                                               |
| `handler-failed`      | The handler threw. `message` has the error message.                       |
| `duplicate-id`        | The `id` is already in use.                                               |
| `unauthorized`        | Reserved for later use. HTTP 401 is used at the upgrade.                  |

## Close codes

| Code | Meaning                                                                            |
| ---- | ---------------------------------------------------------------------------------- |
| 1000 | Normal close.                                                                      |
| 4400 | A frame other than `hello` was sent before `ready`, or the first frame is invalid. |
| 4401 | Version not supported.                                                             |
| 4409 | Replaced by a newer connection.                                                    |
| 4500 | The sidecar is stopping.                                                           |

## Versioning

`protocolVersion` is an integer. A change that an old reader cannot ignore (a new required field, a changed meaning) raises it. New optional fields and new `capabilities` do not. The sidecar and the app are built together, so each one refuses a version it does not know.
