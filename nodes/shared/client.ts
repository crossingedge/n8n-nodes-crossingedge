import { createHash } from 'crypto';

export const API_BASE = 'https://api.crossingedge.com/v1';
export const API_ROOT = 'https://api.crossingedge.com';
export const CLIENT_NAME = 'n8n';

export interface HttpRequest {
	method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
	path: string;
	qs?: Record<string, string | number>;
	body?: unknown;
	headers?: Record<string, string>;
}

export interface HttpResponse {
	status: number;
	headers: Record<string, string | string[] | undefined>;
	body: unknown;
}

/** Sends one request. The node gives one that signs in with the saved key. */
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;

export class CrossingEdgeError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: string,
		readonly retryAfter?: number,
	) {
		super(message);
		this.name = 'CrossingEdgeError';
	}
}

export interface ClientOptions {
	transport: Transport;
	/** Set only when there is one run to tie a write to. Without it no Idempotency-Key is sent. */
	executionId?: string;
	/** The node and its run in this execution (a node inside Loop Over Items runs many times). */
	nodeId?: string;
	runIndex?: number;
	itemIndex?: number;
	sleep: (ms: number) => Promise<void>;
}

export interface CallOptions {
	qs?: Record<string, string | number>;
	body?: unknown;
}

const asObject = (v: unknown): Record<string, unknown> =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const headerOf = (headers: HttpResponse['headers'], name: string): string => {
	const found = Object.entries(headers ?? {}).find(([k]) => k.toLowerCase() === name);
	const value = found?.[1];
	return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
};

/** The result of a call: answers wrap it in { data }, and the hook routes do not. */
export const unwrap = (body: unknown): unknown => {
	const obj = asObject(body);
	return obj.data !== undefined ? obj.data : body;
};

export interface KeyParts {
	executionId?: string;
	nodeId?: string;
	runIndex?: number;
	itemIndex?: number;
}

/**
 * One key per write: this execution, this node, this run of it, this item, and this exact
 * request. A retry of the same write repeats the key; any other write gets its own.
 */
export const idempotencyKey = (
	parts: KeyParts,
	method: string,
	path: string,
	body: unknown,
): string | undefined => {
	const { executionId, nodeId, runIndex, itemIndex } = parts;
	if (!executionId || !nodeId || runIndex === undefined || itemIndex === undefined)
		return undefined;
	const bodyHash = createHash('sha256')
		.update(JSON.stringify(body ?? null))
		.digest('hex');
	return createHash('sha256')
		.update([executionId, nodeId, runIndex, itemIndex, method, path, bodyHash].join('\n'))
		.digest('hex');
};

const MAX_AUTO_WAIT_SECONDS = 60;

export class Client {
	constructor(private readonly options: ClientOptions) {}

	/** One call. Waits once on 429 as told, then gives the answer whatever it is. */
	async call(
		method: HttpRequest['method'],
		path: string,
		opts: CallOptions = {},
	): Promise<HttpResponse> {
		const headers: Record<string, string> = {
			'X-CrossingEdge-Client': CLIENT_NAME,
			'Content-Type': 'application/json',
		};
		if ((method === 'POST' || method === 'PATCH') && !path.startsWith('/hooks')) {
			const key = idempotencyKey(this.options, method, path, opts.body);
			if (key) headers['Idempotency-Key'] = key;
		}
		const send = () =>
			this.options.transport({ method, path, qs: opts.qs, body: opts.body, headers });
		let response = await send();
		if (
			response.status === 429 &&
			asObject(asObject(response.body).error).code !== 'too_many_subscriptions'
		) {
			const wait = this.retryAfter(response);
			if (wait <= MAX_AUTO_WAIT_SECONDS) {
				await this.options.sleep(wait * 1000);
				response = await send();
			}
		}
		return response;
	}

	private retryAfter(response: HttpResponse): number {
		return Math.max(1, parseInt(headerOf(response.headers, 'retry-after'), 10) || 60);
	}

	/** One call whose answer must be a success: the result, or a plain error. */
	async request(
		method: HttpRequest['method'],
		path: string,
		opts: CallOptions = {},
	): Promise<unknown> {
		const response = await this.call(method, path, opts);
		if (response.status < 400) return unwrap(response.body);
		throw this.errorFor(response);
	}

	errorFor(response: HttpResponse): CrossingEdgeError {
		const err = asObject(asObject(response.body).error);
		const code = typeof err.code === 'string' ? err.code : 'error';
		const text =
			typeof err.message === 'string' && err.message
				? err.message
				: `Crossing Edge answered ${response.status}.`;
		if (response.status === 401) {
			return new CrossingEdgeError(
				'Crossing Edge did not accept that API key. Make a new key in Settings and connect again.',
				401,
				code,
			);
		}
		if (response.status === 429 && code !== 'too_many_subscriptions') {
			const seconds = this.retryAfter(response);
			return new CrossingEdgeError(
				`Crossing Edge asked to slow down. Try again in ${seconds} seconds.`,
				429,
				code,
				seconds,
			);
		}
		return new CrossingEdgeError(text, response.status, code);
	}
}

/** Drop empty inputs before sending. */
export const clean = (obj: Record<string, unknown>): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== ''),
	);

export const toNumber = (v: unknown): number | undefined =>
	v === undefined || v === null || v === '' ? undefined : Number(v);

export const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');
