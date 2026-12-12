import { describe, expect, it } from 'vitest';
import { CrossingEdgeError } from '../nodes/shared/client';
import { clientFor } from './helpers';

describe('client', () => {
	it('says it is n8n on every request', async () => {
		const { client, seen } = clientFor([{ body: { data: { ok: true } } }]);
		expect(await client.request('GET', '/me')).toEqual({ ok: true });
		expect(seen[0].headers?.['X-CrossingEdge-Client']).toBe('n8n');
	});

	it('sends an Idempotency-Key tied to the execution and item for writes', async () => {
		const a = clientFor([{ body: { data: { id: 1 } } }], {
			executionId: '77',
			nodeId: 'node_a',
			runIndex: 0,
			itemIndex: 0,
		});
		await a.client.request('POST', '/contacts', { body: { firstName: 'Ada' } });
		const key = a.seen[0].headers?.['Idempotency-Key'];
		expect(key).toMatch(/^[0-9a-f]{64}$/);

		const same = clientFor([{}], {
			executionId: '77',
			nodeId: 'node_a',
			runIndex: 0,
			itemIndex: 0,
		});
		await same.client.request('POST', '/contacts', { body: { firstName: 'Ada' } });
		expect(same.seen[0].headers?.['Idempotency-Key']).toBe(key);

		const nextItem = clientFor([{}], {
			executionId: '77',
			nodeId: 'node_a',
			runIndex: 0,
			itemIndex: 1,
		});
		await nextItem.client.request('POST', '/contacts', {});
		expect(nextItem.seen[0].headers?.['Idempotency-Key']).not.toBe(key);
	});

	it('sends no Idempotency-Key without an execution, on reads, or on hook calls', async () => {
		const none = clientFor([{}]);
		await none.client.request('POST', '/contacts', {});
		expect(none.seen[0].headers?.['Idempotency-Key']).toBeUndefined();

		const read = clientFor([{}], {
			executionId: '77',
			nodeId: 'node_a',
			runIndex: 0,
			itemIndex: 0,
		});
		await read.client.request('GET', '/contacts');
		await read.client.request('POST', '/hooks/subscribe', {});
		expect(read.seen[0].headers?.['Idempotency-Key']).toBeUndefined();
		expect(read.seen[1].headers?.['Idempotency-Key']).toBeUndefined();
	});

	it('waits as told on 429 and tries again once', async () => {
		const { client, seen, slept } = clientFor([
			{
				status: 429,
				headers: { 'retry-after': '7' },
				body: { error: { code: 'rate_limited', message: 'Slow down' } },
			},
			{ body: { data: { id: 5 } } },
		]);
		expect(await client.request('GET', '/contacts')).toEqual({ id: 5 });
		expect(slept).toEqual([7000]);
		expect(seen).toHaveLength(2);
	});

	it('gives a clear error when it is still told to wait', async () => {
		const { client } = clientFor([
			{ status: 429, headers: { 'Retry-After': '60' }, body: { error: { code: 'rate_limited' } } },
		]);
		await expect(client.request('GET', '/contacts')).rejects.toMatchObject({
			status: 429,
			retryAfter: 60,
			message: 'Crossing Edge asked to slow down. Try again in 60 seconds.',
		});
	});

	it('does not wait for a very long Retry-After', async () => {
		const { client, slept } = clientFor([
			{ status: 429, headers: { 'retry-after': '3600' }, body: {} },
		]);
		await expect(client.request('GET', '/contacts')).rejects.toBeInstanceOf(CrossingEdgeError);
		expect(slept).toEqual([]);
	});

	it('treats too_many_subscriptions as a plain error', async () => {
		const { client, slept, seen } = clientFor([
			{
				status: 429,
				body: {
					error: { code: 'too_many_subscriptions', message: 'This key has 50 subscriptions' },
				},
			},
		]);
		await expect(client.request('POST', '/hooks/subscribe', {})).rejects.toMatchObject({
			status: 429,
			message: 'This key has 50 subscriptions',
		});
		expect(slept).toEqual([]);
		expect(seen).toHaveLength(1);
	});

	it('says plainly when the key is not accepted', async () => {
		const { client } = clientFor([
			{ status: 401, body: { error: { code: 'invalid_key', message: 'nope' } } },
		]);
		await expect(client.request('GET', '/me')).rejects.toThrow(/did not accept that API key/);
	});

	it('passes the server message through for other errors', async () => {
		const { client } = clientFor([
			{ status: 400, body: { error: { code: 'invalid_parameter', message: 'Pick a stage' } } },
		]);
		await expect(client.request('POST', '/deals', {})).rejects.toMatchObject({
			status: 400,
			message: 'Pick a stage',
		});
	});

	describe('idempotency key identity', () => {
		const keyOf = async (
			extra: { executionId?: string; itemIndex?: number; nodeId?: string; runIndex?: number },
			body: unknown = { firstName: 'Ada' },
			path = '/contacts',
		) => {
			const c = clientFor([{}], extra);
			await c.client.request('POST', path, { body });
			return c.seen[0].headers?.['Idempotency-Key'];
		};
		const base = { executionId: '77', itemIndex: 0, nodeId: 'node_a', runIndex: 0 };

		it('is the same for the same node, run, item and body (a retry)', async () => {
			expect(await keyOf(base)).toBe(await keyOf({ ...base }));
		});

		it('differs between two Crossing Edge nodes in one workflow', async () => {
			expect(await keyOf(base)).not.toBe(await keyOf({ ...base, nodeId: 'node_b' }));
		});

		it('differs between two runs of one node in one execution (Loop Over Items)', async () => {
			expect(await keyOf(base)).not.toBe(await keyOf({ ...base, runIndex: 1 }));
		});

		it('differs when the body differs', async () => {
			expect(await keyOf(base)).not.toBe(await keyOf(base, { firstName: 'Bo' }));
		});

		it('sends none without a node to tie it to', async () => {
			expect(await keyOf({ executionId: '77', itemIndex: 0 })).toBeUndefined();
		});
	});
});
