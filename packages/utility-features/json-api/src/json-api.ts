/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { stringify } from "node:querystring";
import { EventEmitter } from "@freelensapp/event-emitter";
import { isObject, isString, json } from "@freelensapp/utilities";
import { merge } from "es-toolkit/compat";

import type { Logger } from "@freelensapp/logger";
import type { PartialDeep, ValueOf } from "@freelensapp/type-fest";
import type { Defaulted } from "@freelensapp/utilities";

import type { Patch } from "rfc6902";

import type { Fetch, FetchMethod, FetchRequestInit as RequestInit, FetchResponse as Response } from "./fetch";

export interface JsonApiData {}

export interface JsonApiError {
  code?: number;
  message?: string;
  errors?: { id: string; title: string; status?: number }[];
}

export interface KubeJsonApiErrorCause {
  reason: string;
  message: string;
  field: string;
}

export interface KubeJsonApiErrorDetails {
  name: string;
  group: string;
  kind: string;
  causes: KubeJsonApiErrorCause[];
}

export interface KubeJsonApiError {
  kind: "Status";
  apiVersion: "v1";
  metadata: object;
  status: string;
  message: string;
  reason: string;
  details: KubeJsonApiErrorDetails;
  code: number;
}

export interface JsonApiParams<D> {
  data?: PartialDeep<D, { recurseIntoArrays: true }>; // request body
}

export interface JsonApiLog {
  method: FetchMethod;
  reqUrl: string;
  reqInit: RequestInit;
  /** The status of the response. */
  status?: number;
  /** The length of the response body, as `String#length` counts it. */
  bodyLength?: number;
  /** The data of a successful response. `writeLog` does not log it. */
  data?: any;
  /** The error a failed response rejects with. `writeLog` does not log it. */
  error?: any;
}

export type GetRequestOptions = () => Promise<RequestInit>;

export interface JsonApiConfig {
  apiBase: string;
  serverAddress: string;
  /**
   * @deprecated Has no effect: `JsonApi` never reads it. Kept so that a config
   * that sets it still compiles; it will be removed in the next major release.
   */
  debug?: boolean;
  getRequestOptions?: GetRequestOptions;
}

export type QueryParam =
  string | number | boolean | null | undefined | readonly string[] | readonly number[] | readonly boolean[];
export type QueryParams = Partial<Record<string, QueryParam | undefined>>;

/**
 * Serializes query parameters, leaving out the ones that are `undefined` or `null`.
 *
 * `stringify` of `node:querystring` writes those as an empty value (`previous=`), and the
 * Kubernetes API server reads an empty boolean parameter as `true`, so an optional field left
 * unset would turn its option on.
 */
export function stringifyQuery(query: QueryParams): string {
  const defined = Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null),
  );

  return stringify(defined as QueryParams);
}

export type ParamsAndQuery<Params, Query> =
  ValueOf<Query> extends QueryParam ? Params & { query?: Query } : Params & { query?: undefined };

export interface JsonApiDependencies {
  fetch: Fetch;
  readonly logger: Logger;
}

/**
 * Whether a `content-type` names JSON: `application/json`, or a type with the `+json` suffix such
 * as `application/merge-patch+json`. Parameters such as `charset` do not count.
 */
function isJsonContentType(contentType: string): boolean {
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();

  return mediaType === "application/json" || mediaType.endsWith("+json");
}

type ParsedBody = { callWasSuccessful: true; response: unknown } | { callWasSuccessful: false };

/**
 * Reads a response body by its `content-type`:
 *
 * - an empty body is `{}`, whatever the type;
 * - a JSON type is parsed, and a body that does not parse fails;
 * - any other type is the text as it is;
 * - without a type, the body is parsed when it parses, and is the text otherwise.
 */
function parseBody(text: string, contentType: string | null): ParsedBody {
  if (!text) {
    return { callWasSuccessful: true, response: {} };
  }

  if (!contentType) {
    const parsed = json.parse(text);

    return { callWasSuccessful: true, response: parsed.callWasSuccessful ? parsed.response : text };
  }

  if (isJsonContentType(contentType)) {
    const parsed = json.parse(text);

    return parsed.callWasSuccessful ? parsed : { callWasSuccessful: false };
  }

  return { callWasSuccessful: true, response: text };
}

const invalidJsonExcerptLength = 200;

/**
 * The start of a body that does not parse, for a failed status only. Such a body is usually the
 * error page of a proxy or a load balancer, whose text says what went wrong. A successful one is
 * data cut off in transfer, which may hold the contents of a Secret, so it is never quoted.
 */
function invalidJsonExcerpt(text: string, status: number): string {
  if (status >= 200 && status < 300) {
    return "";
  }

  const excerpt = text.slice(0, invalidJsonExcerptLength);

  return `: ${excerpt}${text.length > invalidJsonExcerptLength ? "…" : ""}`;
}

/**
 * The largest response body `parseResponse` reads, in bytes.
 *
 * A safety net, not a tuning knob: no view can use a body this large. A body near the string
 * limit of V8 either decodes to an empty string without an error, or crashes the renderer in a
 * fatal check, so a body over this limit fails well before it gets there. Pagination bounds a
 * list by its number of items and does not change this limit.
 */
const maxResponseBodyBytes = 256 * 1024 * 1024;
const maxResponseBodySize = "256 MiB";

type ReadBodyResult = { tooLarge: false; text: string } | { tooLarge: true };

/**
 * Reads a response body as UTF-8 text, as `Response#text()` does, unless it is larger than
 * `maxResponseBodyBytes`. A `content-length` over the limit fails before anything is read, and a
 * body without one fails once the bytes read exceed it. Either way the body is cancelled, which
 * stops the transfer. A response without a body stream, such as a 204 or a test double, is
 * read with `text()`.
 */
async function readBody(res: Response): Promise<ReadBodyResult> {
  const contentLength = Number(res.headers.get("content-length"));

  if (contentLength > maxResponseBodyBytes) {
    res.body?.cancel().catch(() => {});

    return { tooLarge: true };
  }

  if (!res.body) {
    return { tooLarge: false, text: await res.text() };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    bytes += value.byteLength;

    if (bytes > maxResponseBodyBytes) {
      reader.cancel().catch(() => {});

      return { tooLarge: true };
    }

    // `stream: true` keeps the start of a character split between two chunks for the next one.
    text += decoder.decode(value, { stream: true });
  }

  return { tooLarge: false, text: text + decoder.decode() };
}

export class JsonApiErrorParsed {
  isUsedForNotification = false;

  constructor(
    private error: JsonApiError | DOMException | KubeJsonApiError,
    private messages: string[],
    private readonly responseStatus?: number,
  ) {}

  get isAborted() {
    return this.error.code === DOMException.ABORT_ERR;
  }

  /**
   * The HTTP status of the response the error was made from, or `undefined` for an error made
   * without one.
   */
  get status(): number | undefined {
    return this.responseStatus;
  }

  /**
   * The code of the error: the `code` of the Kubernetes `Status` in the body of the response, or
   * the HTTP status of the response when its body carries no numeric `code`, such as the text of
   * the error page of a proxy or an empty body.
   */
  get code(): number | undefined {
    const code = isObject(this.error) ? this.error.code : undefined;

    return typeof code === "number" ? code : this.status;
  }

  toString() {
    return this.messages.join("\n");
  }
}

function isKubeStatus(value: object): value is { kind: "Status"; code: number } {
  return "kind" in value && value.kind === "Status" && "code" in value && typeof value.code === "number";
}

/**
 * The HTTP status code of a failed request, from any of the shapes a request rejects with:
 *
 * - a `JsonApiErrorParsed`, by its `code`;
 * - the Kubernetes `Status` object a GET answered 403 rejects with, by its `code`;
 * - an `Error` whose `cause`, or the `cause` of that cause, is one of the above, as the `Error`
 *   a `KubeObjectStore` reports a failed load with.
 *
 * Anything else gives `undefined`: the error of a request that got no answer, an aborted
 * request, and the text of a 403 body that is not a `Status`.
 */
export function getStatusCode(error: unknown): number | undefined {
  const seen = new Set<object>();
  let current = error;

  while (isObject(current) && !seen.has(current)) {
    seen.add(current);

    if (current instanceof JsonApiErrorParsed) {
      return current.isAborted ? undefined : current.code;
    }

    if (isKubeStatus(current)) {
      return current.code;
    }

    if (!(current instanceof Error)) {
      return undefined;
    }

    current = current.cause;
  }

  return undefined;
}

export class JsonApi<Data = JsonApiData, Params extends JsonApiParams<Data> = JsonApiParams<Data>> {
  static readonly reqInitDefault = {
    headers: {
      "content-type": "application/json",
    },
  };

  protected readonly reqInit: Defaulted<RequestInit, keyof (typeof JsonApi)["reqInitDefault"]>;

  static readonly configDefault: Partial<JsonApiConfig> = {};

  constructor(
    protected readonly dependencies: JsonApiDependencies,
    public readonly config: JsonApiConfig,
    reqInit?: RequestInit,
  ) {
    this.config = Object.assign({}, JsonApi.configDefault, config);
    this.reqInit = merge({}, JsonApi.reqInitDefault, reqInit);
    this.parseResponse = this.parseResponse.bind(this);
    this.getRequestOptions = config.getRequestOptions ?? (() => Promise.resolve({}));
  }

  public readonly onData = new EventEmitter<[Data, Response]>();

  public readonly onError = new EventEmitter<[JsonApiErrorParsed, Response]>();

  private readonly getRequestOptions: GetRequestOptions;

  async getResponse<Query>(
    path: string,
    params?: ParamsAndQuery<Params, Query>,
    init: RequestInit = {},
  ): Promise<Response> {
    let reqUrl = `${this.config.serverAddress}${this.config.apiBase}${path}`;
    // No keep-alive agent is supplied: undici pools per dispatcher and Chromium
    // pools on its own, so neither client needs one per request.
    const reqInit = merge({ method: "GET" }, this.reqInit, await this.getRequestOptions(), init);
    const { query } = params ?? {};
    const queryString = query ? stringifyQuery(query as unknown as QueryParams) : "";

    if (queryString) {
      reqUrl += (reqUrl.includes("?") ? "&" : "?") + queryString;
    }

    return this.dependencies.fetch(reqUrl, reqInit);
  }

  get<OutData = Data, Query = QueryParams>(
    path: string,
    params?: ParamsAndQuery<Params, Query>,
    reqInit: RequestInit = {},
  ) {
    return this.request<OutData, Query>(path, params, { ...reqInit, method: "GET" });
  }

  post<OutData = Data, Query = QueryParams>(
    path: string,
    params?: ParamsAndQuery<Params, Query>,
    reqInit: RequestInit = {},
  ) {
    return this.request<OutData, Query>(path, params, { ...reqInit, method: "POST" });
  }

  put<OutData = Data, Query = QueryParams>(
    path: string,
    params?: ParamsAndQuery<Params, Query>,
    reqInit: RequestInit = {},
  ) {
    return this.request<OutData, Query>(path, params, { ...reqInit, method: "PUT" });
  }

  patch<OutData = Data, Query = QueryParams>(
    path: string,
    params?: ParamsAndQuery<Omit<Params, "data">, Query> & { data?: Patch | PartialDeep<Data> },
    reqInit: RequestInit = {},
  ) {
    return this.request<OutData, Query>(path, params, { ...reqInit, method: "PATCH" });
  }

  del<OutData = Data, Query = QueryParams>(
    path: string,
    params?: ParamsAndQuery<Params, Query>,
    reqInit: RequestInit = {},
  ) {
    return this.request<OutData, Query>(path, params, { ...reqInit, method: "DELETE" });
  }

  protected async request<OutData, Query = QueryParams>(
    path: string,
    params: (ParamsAndQuery<Omit<Params, "data">, Query> & { data?: unknown }) | undefined,
    init: Defaulted<RequestInit, "method">,
  ) {
    let reqUrl = `${this.config.serverAddress}${this.config.apiBase}${path}`;
    const reqInit = merge({}, this.reqInit, await this.getRequestOptions(), init);
    const { data, query } = params || {};

    if (data && !reqInit.body) {
      reqInit.body = JSON.stringify(data);
    }

    const queryString = query ? stringifyQuery(query as unknown as QueryParams) : "";

    if (queryString) {
      reqUrl += (reqUrl.includes("?") ? "&" : "?") + queryString;
    }
    const infoLog: JsonApiLog = {
      method: reqInit.method,
      reqUrl,
      reqInit,
    };

    const res = await this.dependencies.fetch(reqUrl, reqInit);

    return (await this.parseResponse(res, infoLog)) as OutData;
  }

  protected async parseResponse(res: Response, log: JsonApiLog): Promise<Data> {
    const { status } = res;

    const read = await readBody(res);

    if (read.tooLarge) {
      const message = `Response with status ${status} was not read, because its body is larger than the limit of ${maxResponseBodySize}`;
      const error = new JsonApiErrorParsed({ code: status, message }, [message], status);

      this.onError.emit(error, res);
      this.writeLog({ ...log, status, error });

      throw error;
    }

    const { text } = read;
    const responseLog: JsonApiLog = { ...log, status, bodyLength: text.length };
    const body = parseBody(text, res.headers.get("content-type"));

    if (!body.callWasSuccessful) {
      const message = `Response with status ${status} has a JSON content type, but its body of ${text.length} characters is not valid JSON${invalidJsonExcerpt(text, status)}`;
      const error = new JsonApiErrorParsed({ code: status, message }, [message], status);

      this.onError.emit(error, res);
      this.writeLog({ ...responseLog, error });

      throw error;
    }

    const data = body.response as Data;

    if (status >= 200 && status < 300) {
      this.onData.emit(data, res);
      this.writeLog({ ...responseLog, data });

      return data;
    }

    if (log.method === "GET" && res.status === 403) {
      this.writeLog({ ...responseLog, error: data });

      throw data;
    }

    const error = new JsonApiErrorParsed(data as JsonApiError, this.parseError(data, res), status);

    this.onError.emit(error, res);
    this.writeLog({ ...responseLog, error });

    throw error;
  }

  protected parseError(error: unknown, res: Response): string[] {
    if (isString(error)) {
      return [error];
    }

    if (!isObject(error)) {
      return [];
    }

    const { errors, message } = error as { errors?: { title: string }[]; message?: string };

    if (Array.isArray(errors)) {
      return errors.map((error) => error.title);
    }

    if (isString(message)) {
      return [message];
    }

    return [res.statusText || "Error!"];
  }

  /**
   * Logs a response by its method, URL, status and body length, never by its body or its
   * error: the logger formats everything it is given before it decides whether to write it,
   * so a body passed to it is serialized in full even when nothing logs `debug`.
   */
  protected writeLog(log: JsonApiLog) {
    const { method, reqUrl, status, bodyLength } = log;

    this.dependencies.logger.debug(`[JSON-API] request ${method} ${reqUrl}`, { status, bodyLength });
  }
}
