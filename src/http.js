// -----------------------------------------------------------------------------
// The only network access of the integration: one HTTPS GET to the Join API,
// on node:https with the certificate verified by an authority for the name
// of the API (Node's defaults, never turned off). A deadline for the whole
// exchange, a size cap on the answer (checked chunk by chunk), no redirect
// followed (the URL holds the key), no connection reused (`agent: false`).
//
// The path of the request holds the API key: it is written only on a TLS
// connection whose certificate was verified, and it is never part of an
// error. `sent` turns true once TLS is up (the request leaves then): a
// failure before it is "nothing sent", after it "sent, without confirmation".
//
// Resolves { status, headers, body } for any status; rejects a JoinError for
// the transport failures, whose message never holds the URL.
// -----------------------------------------------------------------------------

import https from 'node:https';
import { USER_AGENT } from './constants.js';

export const CODES = {
  CERTIFICATE: 'certificate',
  BAD_ANSWER: 'bad_answer',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  TOO_LARGE: 'too_large',
};

export class JoinError extends Error {
  constructor(code, message, { notSent = false } = {}) {
    super(message);
    this.name = 'JoinError';
    this.code = code;
    this.notSent = notSent;
  }
}

const CERT_CODES =
  /^(CERT_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_|ERR_TLS_CERT_ALTNAME_INVALID$|HOSTNAME_MISMATCH$)/;

function transportError(err, sent) {
  const code = String(err?.code ?? '');
  if (CERT_CODES.test(code)) {
    return new JoinError(CODES.CERTIFICATE, `Certificate refused (${code})`, { notSent: true });
  }
  if (code.startsWith('HPE_') || code === 'EPROTO' || code.startsWith('ERR_SSL')) {
    return new JoinError(CODES.BAD_ANSWER, `Not the expected protocol (${code})`, {
      notSent: !sent,
    });
  }
  // Only a short code, never err.message (a library may quote the request).
  return new JoinError(
    CODES.UNREACHABLE,
    /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'Connection failed',
    { notSent: !sent },
  );
}

/**
 * @param {{ host: string, port: number, path: string, tls?: object }} target
 *   `tls`: extra TLS options for the tests only (a local CA and server name).
 * @param {{ timeout: number, maxBytes: number, onSent?: () => void }} options
 */
export function getJson({ host, port, path, tls = {} }, { timeout, maxBytes, onSent }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let sent = false;
    let req = null;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        req?.destroy();
        reject(error);
      } else {
        resolve(value);
      }
    };
    const timer = setTimeout(
      () =>
        finish(
          new JoinError(CODES.TIMEOUT, `No answer within ${Math.round(timeout / 1000)} s`, {
            notSent: !sent,
          }),
        ),
      timeout,
    );

    try {
      req = https.request(
        {
          method: 'GET',
          host,
          port,
          path,
          agent: false,
          servername: host,
          ...tls,
          // Never weakened, whatever `tls` holds.
          rejectUnauthorized: true,
          headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
              finish(new JoinError(CODES.TOO_LARGE, `Answer above ${maxBytes} bytes`));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () =>
            finish(null, {
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
          res.on('error', (err) => finish(transportError(err, sent)));
        },
      );
      req.on('socket', (socket) =>
        socket.once('secureConnect', () => {
          // The certificate was verified (rejectUnauthorized): the request leaves now.
          if (settled || socket.authorized !== true) return;
          sent = true;
          onSent?.();
        }),
      );
      req.on('error', (err) => finish(transportError(err, sent)));
      req.end();
    } catch (err) {
      // https.request throws synchronously on a value it refuses: a failure,
      // never a crash (and never its message, which may quote the path).
      finish(transportError(err, false));
    }
  });
}
