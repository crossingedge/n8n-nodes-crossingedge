import { describe, expect, it } from 'vitest';
import {
	checkExists,
	create,
	remove,
	sign,
	Store,
	subscriptionFor,
	verifySignature,
	TRIGGERS,
} from '../nodes/shared/hooks';
import { clientFor } from './helpers';

const URL = 'https://n8n.example.com/webhook/abc';

describe('subscription choices', () => {
	it('maps each trigger to its events', () => {
		expect(subscriptionFor('newContact')).toEqual({
			events: ['record.created'],
			objects: ['contacts'],
		});
		expect(subscriptionFor('newCompany')).toEqual({
			events: ['record.created'],
			objects: ['companies'],
		});
		expect(subscriptionFor('newDeal')).toEqual({ events: ['record.created'], objects: ['deals'] });
		expect(subscriptionFor('recordUpdated')).toEqual({ events: ['record.updated'] });
		expect(subscriptionFor('recordUpdated', 'deals')).toEqual({
			events: ['record.updated'],
			objects: ['deals'],
		});
		expect(subscriptionFor('dealWon').events).toEqual(['deal.won']);
		expect(subscriptionFor('anyEvent').events).toHaveLength(22);
		expect(Object.keys(TRIGGERS)).toHaveLength(15);
	});

	it('does not narrow other triggers by a picked record kind', () => {
		expect(subscriptionFor('dealWon', 'contacts')).toEqual({ events: ['deal.won'] });
	});
});

describe('webhook lifecycle', () => {
	it('create subscribes and keeps the id and secret', async () => {
		const { client, seen } = clientFor([{ status: 201, body: { id: 'wh_1', secret: 'whsec_x' } }]);
		const store: Store = {};
		await create(client, store, URL, { events: ['record.created'], objects: ['contacts'] });
		expect(store).toEqual({ subscriptionId: 'wh_1', secret: 'whsec_x' });
		expect(seen[0]).toMatchObject({
			method: 'POST',
			path: '/hooks/subscribe',
			body: { url: URL, events: ['record.created'], objects: ['contacts'] },
		});
		expect(seen[0].headers?.['X-CrossingEdge-Client']).toBe('n8n');
	});

	it('create fails when no secret comes back', async () => {
		const { client } = clientFor([{ status: 201, body: { id: 'wh_1' } }]);
		await expect(create(client, {}, URL, { events: ['deal.won'] })).rejects.toThrow(
			/did not return a subscription/,
		);
	});

	it('checkExists is false with nothing stored, without asking', async () => {
		const { client, seen } = clientFor([{}]);
		expect(await checkExists(client, {}, URL, ['deal.won'])).toBe(false);
		expect(seen).toHaveLength(0);
	});

	it('checkExists is true when the subscription is there for this address and these events', async () => {
		const { client, seen } = clientFor([{ body: { id: 'wh_1', url: URL, events: ['deal.won'] } }]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await checkExists(client, store, URL, ['deal.won'])).toBe(true);
		expect(seen[0]).toMatchObject({ method: 'GET', path: '/hooks/wh_1' });
		expect(store.secret).toBe('s');
	});

	it('checkExists is false on 404 and forgets the old one', async () => {
		const { client } = clientFor([{ status: 404, body: { error: { code: 'not_found' } } }]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await checkExists(client, store, URL, ['deal.won'])).toBe(false);
		expect(store).toEqual({});
	});

	it('checkExists returns false on another address and deletes nothing', async () => {
		const { client, seen } = clientFor([
			{
				body: { id: 'wh_1', url: 'https://n8n.example.com/webhook-test/abc', events: ['deal.won'] },
			},
			{ status: 204 },
		]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await checkExists(client, store, URL, ['deal.won'])).toBe(false);
		expect(seen).toHaveLength(1);
		expect(seen.some((r) => r.method === 'DELETE')).toBe(false);
	});

	it('checkExists returns false on other events and deletes nothing', async () => {
		const { client, seen } = clientFor([{ body: { id: 'wh_1', url: URL, events: ['deal.lost'] } }]);
		expect(await checkExists(client, { subscriptionId: 'wh_1' }, URL, ['deal.won'])).toBe(false);
		expect(seen.map((r) => r.method)).toEqual(['GET']);
	});

	it('delete leaves a subscription alone when it belongs to another address', async () => {
		const { client, seen } = clientFor([
			{ body: { id: 'wh_1', url: 'https://n8n.example.com/webhook/other', events: ['deal.won'] } },
		]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await remove(client, store, URL)).toBe(true);
		expect(seen.map((r) => r.method)).toEqual(['GET']);
	});

	it('delete removes the one made for this address', async () => {
		const { client, seen } = clientFor([
			{ body: { id: 'wh_1', url: URL, events: ['deal.won'] } },
			{ status: 204 },
		]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await remove(client, store, URL)).toBe(true);
		expect(seen.map((r) => r.method)).toEqual(['GET', 'DELETE']);
		expect(store).toEqual({});
	});

	it('checkExists passes other errors on', async () => {
		const { client } = clientFor([{ status: 500, body: { error: { message: 'Boom' } } }]);
		await expect(checkExists(client, { subscriptionId: 'wh_1' }, URL, [])).rejects.toThrow('Boom');
	});

	it('delete removes the subscription', async () => {
		const { client, seen } = clientFor([{ status: 204 }]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await remove(client, store)).toBe(true);
		expect(seen[0]).toMatchObject({ method: 'DELETE', path: '/hooks/wh_1' });
		expect(store).toEqual({});
	});

	it('delete counts 404 as done', async () => {
		const { client } = clientFor([{ status: 404, body: { error: { code: 'not_found' } } }]);
		const store: Store = { subscriptionId: 'wh_1', secret: 's' };
		expect(await remove(client, store)).toBe(true);
		expect(store).toEqual({});
	});

	it('delete fails on other errors', async () => {
		const { client } = clientFor([{ status: 500, body: {} }]);
		await expect(remove(client, { subscriptionId: 'wh_1' })).rejects.toThrow();
	});
});

describe('signature', () => {
	const secret = 'whsec_test';
	const body = '{"id":"evt_1","type":"deal.won"}';
	const ts = '1800000000';
	const headersFor = (signature: string, timestamp = ts) => ({
		'x-crossingedge-signature': signature,
		'x-crossingedge-timestamp': timestamp,
	});

	it('matches the format the server sends', () => {
		// HMAC-SHA256("whsec_test", "1800000000.{...}")
		expect(sign(secret, ts, body)).toMatch(/^v1=[0-9a-f]{64}$/);
	});

	it('accepts a good signature', () => {
		expect(
			verifySignature({
				secret,
				headers: headersFor(sign(secret, ts, body)),
				rawBody: body,
				nowSeconds: 1800000010,
			}),
		).toEqual({ ok: true });
	});

	it('rejects a bad signature, a changed body, a wrong secret and missing headers', () => {
		const good = sign(secret, ts, body);
		const now = 1800000010;
		expect(
			verifySignature({
				secret,
				headers: headersFor('v1=' + '0'.repeat(64)),
				rawBody: body,
				nowSeconds: now,
			}),
		).toMatchObject({ ok: false });
		expect(
			verifySignature({ secret, headers: headersFor(good), rawBody: body + ' ', nowSeconds: now }),
		).toMatchObject({ ok: false });
		expect(
			verifySignature({
				secret: 'other',
				headers: headersFor(good),
				rawBody: body,
				nowSeconds: now,
			}),
		).toMatchObject({ ok: false });
		expect(verifySignature({ secret, headers: {}, rawBody: body, nowSeconds: now })).toMatchObject({
			ok: false,
		});
		expect(
			verifySignature({ secret, headers: headersFor('short'), rawBody: body, nowSeconds: now }),
		).toMatchObject({ ok: false });
		expect(
			verifySignature({
				secret: undefined,
				headers: headersFor(good),
				rawBody: body,
				nowSeconds: now,
			}),
		).toMatchObject({ ok: false });
	});

	it('rejects an old send', () => {
		expect(
			verifySignature({
				secret,
				headers: headersFor(sign(secret, ts, body)),
				rawBody: body,
				nowSeconds: 1800001000,
			}),
		).toMatchObject({ ok: false, why: 'Signature is too old.' });
	});
});
