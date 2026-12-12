import { Client, HttpRequest, HttpResponse, Transport } from '../nodes/shared/client';

export type Reply = Partial<HttpResponse> | ((req: HttpRequest) => Partial<HttpResponse>);

/** A fake Crossing Edge: answers each request from a list, in order, and remembers what was asked. */
export const fake = (replies: Reply[]) => {
	const seen: HttpRequest[] = [];
	let i = 0;
	const transport: Transport = async (req) => {
		seen.push(req);
		const reply = replies[Math.min(i++, replies.length - 1)];
		const r = typeof reply === 'function' ? reply(req) : reply;
		return { status: 200, headers: {}, body: {}, ...r };
	};
	return { transport, seen };
};

export const clientFor = (
	replies: Reply[],
	extra: { executionId?: string; itemIndex?: number; nodeId?: string; runIndex?: number } = {},
) => {
	const f = fake(replies);
	const slept: number[] = [];
	const client = new Client({
		transport: f.transport,
		sleep: async (ms) => {
			slept.push(ms);
		},
		...extra,
	});
	return { client, seen: f.seen, slept };
};

export const getter = (values: Record<string, unknown>) => (name: string) => values[name];
