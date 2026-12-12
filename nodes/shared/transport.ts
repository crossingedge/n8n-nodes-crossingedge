import type { IAllExecuteFunctions, INode, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';
import { API_BASE, Client, CrossingEdgeError, HttpRequest, HttpResponse } from './client';
import { InputError } from './operations';

export const CREDENTIAL = 'crossingEdgeApi';

type Context = IAllExecuteFunctions;

/** Sends each request with the saved key. Failures come back as answers, so the client can read them. */
export const clientFor = (
	ctx: Context,
	options: {
		executionId?: string;
		nodeId?: string;
		runIndex?: number;
		itemIndex?: number;
	} = {},
): Client =>
	new Client({
		...options,
		sleep,
		transport: async (req: HttpRequest): Promise<HttpResponse> => {
			const response = (await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL, {
				method: req.method,
				url: `${API_BASE}${req.path}`,
				qs: req.qs,
				body: req.body as JsonObject | undefined,
				headers: req.headers,
				json: true,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			})) as { statusCode: number; headers: Record<string, string>; body: unknown };
			return { status: response.statusCode, headers: response.headers, body: response.body };
		},
	});

/** Our own errors, as the errors n8n shows. */
export const toNodeError = (node: INode, error: unknown, itemIndex?: number): Error => {
	if (error instanceof CrossingEdgeError) {
		return new NodeApiError(node, { message: error.message, code: error.code } as JsonObject, {
			message: error.message,
			httpCode: String(error.status),
			itemIndex,
		});
	}
	if (error instanceof InputError) {
		return new NodeOperationError(node, error.message, { itemIndex });
	}
	return error instanceof Error ? error : new Error(String(error));
};
