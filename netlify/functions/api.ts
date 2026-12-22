import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApiApp } from '../../server.ts';

interface NetlifyEvent {
  httpMethod?: string;
  path?: string;
  rawUrl?: string;
  rawQuery?: string;
  queryStringParameters?: Record<string, string | undefined> | null;
  multiValueQueryStringParameters?: Record<string, string[] | undefined> | null;
  headers?: Record<string, string | undefined> | null;
  multiValueHeaders?: Record<string, string[] | undefined> | null;
  body?: string | null;
  isBase64Encoded?: boolean;
}

interface NetlifyContext {
  callbackWaitsForEmptyEventLoop?: boolean;
}

interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  multiValueHeaders?: Record<string, string[]>;
  body: string;
  isBase64Encoded?: boolean;
}

let serverPromise: Promise<{ server: http.Server; port: number }> | null = null;

function ensureInternalServer(): Promise<{ server: http.Server; port: number }> {
  if (!serverPromise) {
    serverPromise = new Promise((resolve, reject) => {
      try {
        const app = createApiApp();
        const server = http.createServer(app);
        server.on('error', (err) => {
          serverPromise = null;
          reject(err);
        });
        server.listen(0, '127.0.0.1', () => {
          server.unref();
          const addr = server.address() as AddressInfo | null;
          if (!addr || typeof addr === 'string') {
            reject(new Error('Failed to bind internal API server port.'));
            return;
          }
          resolve({ server, port: addr.port });
        });
      } catch (err) {
        serverPromise = null;
        reject(err);
      }
    });
  }
  return serverPromise;
}

function normalizeApiPath(event: NetlifyEvent): string {
  let reqPath = event.path || '/';
  const fnPrefix = '/.netlify/functions/api';
  if (reqPath.startsWith(fnPrefix)) {
    reqPath = reqPath.slice(fnPrefix.length) || '/';
  }
  if (!reqPath.startsWith('/')) {
    reqPath = `/${reqPath}`;
  }
  if (reqPath === '/') {
    reqPath = '/api';
  } else if (!reqPath.startsWith('/api/') && reqPath !== '/api') {
    reqPath = `/api${reqPath}`;
  }

  let query = '';
  if (event.rawQuery && event.rawQuery.length > 0) {
    query = event.rawQuery.startsWith('?') ? event.rawQuery : `?${event.rawQuery}`;
  } else if (event.multiValueQueryStringParameters) {
    const params = new URLSearchParams();
    for (const [key, values] of Object.entries(event.multiValueQueryStringParameters)) {
      if (!values) continue;
      for (const value of values) {
        params.append(key, value);
      }
    }
    const qs = params.toString();
    if (qs) query = `?${qs}`;
  } else if (event.queryStringParameters) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(event.queryStringParameters)) {
      if (value !== undefined) params.append(key, value);
    }
    const qs = params.toString();
    if (qs) query = `?${qs}`;
  }

  return `${reqPath}${query}`;
}

export async function handler(
  event: NetlifyEvent,
  context: NetlifyContext = {}
): Promise<NetlifyResponse> {
  context.callbackWaitsForEmptyEventLoop = false;

  const { port } = await ensureInternalServer();
  const method = (event.httpMethod || 'GET').toUpperCase();
  const targetPath = normalizeApiPath(event);

  const reqHeaders: Record<string, string | string[]> = {};
  if (event.headers) {
    for (const [key, val] of Object.entries(event.headers)) {
      if (val === undefined) continue;
      const lower = key.toLowerCase();
      if (lower === 'host' || lower === 'connection' || lower === 'content-length') continue;
      reqHeaders[lower] = val;
    }
  }

  let bodyBuffer: Buffer | undefined;
  if (event.body && method !== 'GET' && method !== 'HEAD') {
    bodyBuffer = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64')
      : Buffer.from(event.body, 'utf8');
    reqHeaders['content-length'] = String(bodyBuffer.length);
  }

  return new Promise<NetlifyResponse>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: targetPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          const outBuffer = Buffer.concat(chunks);
          const headers: Record<string, string> = {};
          const multiValueHeaders: Record<string, string[]> = {};

          for (const [key, val] of Object.entries(res.headers)) {
            if (val === undefined) continue;
            const lower = key.toLowerCase();
            if (
              lower === 'transfer-encoding' ||
              lower === 'content-encoding' ||
              lower === 'connection'
            ) {
              continue;
            }
            if (Array.isArray(val)) {
              multiValueHeaders[lower] = val;
              headers[lower] = val.join(', ');
            } else {
              headers[lower] = String(val);
            }
          }

          const contentType = headers['content-type'] || '';
          const isBinary =
            /^(image|audio|video|font)\/|application\/(octet-stream|pdf|zip)/i.test(contentType);

          const response: NetlifyResponse = {
            statusCode: res.statusCode || 200,
            headers,
            body: isBinary ? outBuffer.toString('base64') : outBuffer.toString('utf8'),
            isBase64Encoded: isBinary,
          };
          if (Object.keys(multiValueHeaders).length > 0) {
            response.multiValueHeaders = multiValueHeaders;
          }
          resolve(response);
        });
      }
    );

    req.on('error', reject);
    if (bodyBuffer) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}
