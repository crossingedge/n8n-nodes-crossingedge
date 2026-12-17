import { describe, expect, it } from 'vitest';
import { runOperation } from '../nodes/shared/operations';
import { clientFor, getter } from './helpers';

const rows = (key: string, list: unknown[]) => ({ body: { data: { [key]: list } } });

describe('find contact', () => {
	it('finds by exact email first', async () => {
		const { client, seen } = clientFor([
			rows('contacts', [
				{ id: 1, email: 'ADA@acme.com' },
				{ id: 2, email: 'ada@acme.com.au' },
			]),
		]);
		const out = await runOperation(
			client,
			'contact',
			'find',
			getter({ email: 'ada@acme.com', phone: '+1 555 000 1111' }),
		);
		expect(out).toEqual([{ id: 1, email: 'ADA@acme.com' }]);
		expect(seen).toHaveLength(1);
		expect(seen[0].qs).toMatchObject({ query: 'ada@acme.com', limit: 100 });
	});

	it('tries the phone, digits only, when the email finds nobody', async () => {
		const { client, seen } = clientFor([
			rows('contacts', []),
			rows('contacts', [
				{ id: 9, phone: '+91 98123-45678' },
				{ id: 10, phone: '+91 90000 00000' },
			]),
		]);
		const out = await runOperation(
			client,
			'contact',
			'find',
			getter({ email: 'x@acme.com', phone: '(+91) 9812345678' }),
		);
		expect(out).toEqual([{ id: 9, phone: '+91 98123-45678' }]);
		expect(seen).toHaveLength(2);
		expect(seen[1].qs).toMatchObject({ query: '919812345678' });
	});

	it('tries the last 10 digits when all the digits find nobody', async () => {
		const { client, seen } = clientFor([
			rows('contacts', []),
			rows('contacts', [{ id: 21, phone: '9812345678' }]),
		]);
		const out = await runOperation(client, 'contact', 'find', getter({ phone: '+91 98123 45678' }));
		expect(out).toEqual([{ id: 21, phone: '9812345678' }]);
		expect(seen.map((r) => r.qs.query)).toEqual(['919812345678', '9812345678']);
	});

	it('finds nobody without an email or phone', async () => {
		const { client, seen } = clientFor([{}]);
		expect(await runOperation(client, 'contact', 'find', getter({}))).toEqual([]);
		expect(seen).toHaveLength(0);
	});
});

describe('create or update contact', () => {
	it('updates the contact that has the email', async () => {
		const { client, seen } = clientFor([
			rows('contacts', [{ id: 4, email: 'ada@acme.com' }]),
			{ body: { data: { id: 4, name: 'Ada' } } },
		]);
		const out = await runOperation(
			client,
			'contact',
			'createOrUpdate',
			getter({
				firstName: 'Ada',
				additionalFields: { email: 'ada@acme.com', jobTitle: 'CTO', city: '' },
			}),
		);
		expect(out).toEqual({ id: 4, name: 'Ada', created: false });
		expect(seen[1]).toMatchObject({
			method: 'PATCH',
			path: '/contacts/4',
			body: { firstName: 'Ada', email: 'ada@acme.com', jobTitle: 'CTO' },
		});
	});

	it('adds a new contact when nobody matches', async () => {
		const { client, seen } = clientFor([
			rows('contacts', []),
			{ status: 201, body: { data: { id: 8 } } },
		]);
		const out = await runOperation(
			client,
			'contact',
			'createOrUpdate',
			getter({ firstName: 'Bo', additionalFields: { email: 'bo@acme.com' } }),
		);
		expect(out).toEqual({ id: 8, created: true });
		expect(seen[1]).toMatchObject({ method: 'POST', path: '/contacts' });
	});
});

describe('create or update company', () => {
	it('matches the exact domain', async () => {
		const { client, seen } = clientFor([
			rows('records', [
				{ id: 1, domain: 'www.acme.com.au' },
				{ id: 2, domain: 'https://www.acme.com/' },
			]),
			{ body: { data: { id: 2 } } },
		]);
		const out = await runOperation(
			client,
			'company',
			'createOrUpdate',
			getter({ name: 'Acme Co', additionalFields: { domain: 'acme.com' } }),
		);
		expect(out).toMatchObject({ id: 2, created: false });
		expect(seen[1]).toMatchObject({ method: 'PATCH', path: '/companies/2' });
	});

	it('adds one when the name is not exact', async () => {
		const { client } = clientFor([
			rows('records', [{ id: 3, name: 'Acme Corporation' }]),
			{ body: { data: { id: 11 } } },
		]);
		const out = await runOperation(
			client,
			'company',
			'createOrUpdate',
			getter({ name: 'Acme', additionalFields: {} }),
		);
		expect(out).toMatchObject({ id: 11, created: true });
	});
});

describe('create or update deal', () => {
	const input = {
		name: 'Acme rollout',
		additionalFields: { amount: 500000, stage: 'Proposal', companyId: 301, contactId: 0 },
	};

	it('updates the deal with the given id', async () => {
		const { client, seen } = clientFor([{ body: { data: { id: 55 } } }]);
		const out = await runOperation(
			client,
			'deal',
			'createOrUpdate',
			getter({ name: 'Acme rollout', additionalFields: { dealId: 55, amount: 10 } }),
		);
		expect(out).toEqual({ id: 55, created: false });
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({
			method: 'PATCH',
			path: '/deals/55',
			body: { name: 'Acme rollout', amount: 10 },
		});
	});

	it('updates the one deal with exactly that name', async () => {
		const { client, seen } = clientFor([
			rows('records', [
				{ id: 7, name: 'acme rollout' },
				{ id: 8, name: 'Acme rollout 2' },
			]),
			{ body: { data: { id: 7 } } },
		]);
		const out = await runOperation(client, 'deal', 'createOrUpdate', getter(input));
		expect(out).toMatchObject({ id: 7, created: false });
		expect(seen[1]).toMatchObject({
			method: 'PATCH',
			path: '/deals/7',
			body: { name: 'Acme rollout', amount: 500000, stage: 'Proposal', companyIds: [301] },
		});
		expect((seen[1].body as Record<string, unknown>).contactIds).toBeUndefined();
	});

	it('creates when there is no match', async () => {
		const { client, seen } = clientFor([
			rows('records', []),
			{ status: 201, body: { data: { id: 90 } } },
		]);
		const out = await runOperation(client, 'deal', 'createOrUpdate', getter(input));
		expect(out).toEqual({ id: 90, created: true });
		expect(seen[1]).toMatchObject({ method: 'POST', path: '/deals' });
	});

	it('asks for the deal id when two or more match', async () => {
		const { client, seen } = clientFor([
			rows('records', [
				{ id: 7, name: 'Acme rollout' },
				{ id: 8, name: 'Acme rollout' },
			]),
		]);
		await expect(runOperation(client, 'deal', 'createOrUpdate', getter(input))).rejects.toThrow(
			'2 deals are called "Acme rollout". Fill in the Deal ID to say which one to update.',
		);
		expect(seen).toHaveLength(1);
	});
});

describe('other actions', () => {
	it('creates a task about a contact', async () => {
		const { client, seen } = clientFor([{ body: { data: { id: 'act_1' } } }]);
		await runOperation(
			client,
			'task',
			'create',
			getter({
				subject: 'Call back',
				additionalFields: { priority: 'High', contactId: 201, dealId: 0 },
			}),
		);
		expect(seen[0]).toMatchObject({
			method: 'POST',
			path: '/tasks',
			body: { subject: 'Call back', priority: 'High', contactId: 201 },
		});
	});

	it('adds a note through log_activity', async () => {
		const { client, seen } = clientFor([{ body: { data: { id: 'act_2' } } }]);
		await runOperation(
			client,
			'note',
			'add',
			getter({ body: 'Wants 40 seats', additionalFields: { dealId: 101, private: true } }),
		);
		expect(seen[0]).toMatchObject({
			path: '/actions/log_activity',
			body: { type: 'note', body: 'Wants 40 seats', dealId: 101, private: true },
		});
	});

	it('refuses a note about nothing', async () => {
		const { client, seen } = clientFor([{}]);
		await expect(
			runOperation(client, 'note', 'add', getter({ body: 'x', additionalFields: {} })),
		).rejects.toThrow(/which contact, company or deal/);
		expect(seen).toHaveLength(0);
	});

	it('logs an activity', async () => {
		const { client, seen } = clientFor([{ body: { data: { id: 'act_3' } } }]);
		await runOperation(
			client,
			'activity',
			'log',
			getter({
				type: 'call',
				additionalFields: { durationMinutes: 15, subject: 'Intro', companyId: 301 },
			}),
		);
		expect(seen[0].body).toEqual({
			type: 'call',
			subject: 'Intro',
			durationMinutes: 15,
			companyId: 301,
		});
	});

	it('adds a conversation message and says what happened', async () => {
		const { client, seen } = clientFor([
			{
				status: 201,
				body: {
					data: { added: true, already: false, chat: { id: 'chat_1', name: 'Ada Lovelace' } },
				},
			},
		]);
		const out = await runOperation(
			client,
			'conversationMessage',
			'add',
			getter({
				source: 'Chatapp',
				businessNumber: '+919800000000',
				phone: '+919812345678',
				direction: 'in',
				messageId: 'm_1',
				additionalFields: { text: 'Hello', name: 'Ada Lovelace', at: '' },
			}),
		);
		expect(out).toEqual({
			messageId: 'm_1',
			added: true,
			already: false,
			chatId: 'chat_1',
			chatName: 'Ada Lovelace',
		});
		expect(seen[0]).toMatchObject({
			path: '/conversations/messages',
			body: {
				source: 'Chatapp',
				phone: '+919812345678',
				direction: 'in',
				messageId: 'm_1',
				text: 'Hello',
			},
		});
	});

	it('needs text or a media link for a conversation message', async () => {
		const { client } = clientFor([{}]);
		await expect(
			runOperation(
				client,
				'conversationMessage',
				'add',
				getter({
					source: 'G',
					businessNumber: '1',
					phone: '2',
					direction: 'in',
					messageId: 'm',
					additionalFields: {},
				}),
			),
		).rejects.toThrow(/text or a link/);
	});

	describe('conversation message channels', () => {
		const add = async (values: Record<string, unknown>) => {
			const { client, seen } = clientFor([{ status: 201, body: { data: { added: true } } }]);
			const out = await runOperation(
				client,
				'conversationMessage',
				'add',
				getter({ direction: 'in', messageId: 'm_2', additionalFields: { text: hello }, ...values }),
			);
			return { out, seen };
		};
		const hello = 'Hello';
		const whatsapp = {
			source: 'Chatapp',
			businessNumber: '+919800000000',
			phone: '+919812345678',
		};

		it('a flow saved with no channel sends the WhatsApp body, whole', async () => {
			const { seen } = await add({ ...whatsapp, handle: '@stale', email: 'stale@example.com' });
			expect(seen[0].body).toEqual({
				...whatsapp,
				direction: 'in',
				messageId: 'm_2',
				text: hello,
			});
		});

		it('WhatsApp chosen on purpose sends the same body, with no channel, handle or email', async () => {
			const { seen } = await add({
				...whatsapp,
				channel: 'whatsapp',
				handle: '@stale',
				email: 'stale@example.com',
			});
			expect(seen[0].body).toEqual({
				...whatsapp,
				direction: 'in',
				messageId: 'm_2',
				text: hello,
			});
		});

		it('Instagram with only a handle', async () => {
			const { seen } = await add({ channel: 'instagram', handle: '@priya.nair' });
			expect(seen[0].body).toEqual({
				channel: 'instagram',
				handle: '@priya.nair',
				direction: 'in',
				messageId: 'm_2',
				text: hello,
			});
		});

		it('iMessage with only a phone', async () => {
			const { seen } = await add({ channel: 'imessage', phone: '+919812345678' });
			expect(seen[0].body).toMatchObject({ channel: 'imessage', phone: '+919812345678' });
		});

		it('Direct messages with an email and a source', async () => {
			const { seen } = await add({
				channel: 'direct',
				email: 'ada@example.com',
				source: 'LinkedIn',
			});
			expect(seen[0].body).toMatchObject({
				channel: 'direct',
				email: 'ada@example.com',
				source: 'LinkedIn',
			});
		});

		it('a new source never sends a stale business number', async () => {
			const { seen } = await add({
				channel: 'instagram',
				handle: '@priya.nair',
				businessNumber: '+919800000000',
			});
			expect(seen[0].body).not.toHaveProperty('businessNumber');
		});

		it('a new source with nobody named is refused and nothing is sent', async () => {
			const { client, seen } = clientFor([{}]);
			await expect(
				runOperation(
					client,
					'conversationMessage',
					'add',
					getter({
						channel: 'direct',
						direction: 'in',
						messageId: 'm',
						additionalFields: { text: hello },
					}),
				),
			).rejects.toThrow('Say who the customer is: a handle, a phone or an email.');
			expect(seen).toHaveLength(0);
		});

		it('a new source still needs text or a media link', async () => {
			const { client } = clientFor([{}]);
			await expect(
				runOperation(
					client,
					'conversationMessage',
					'add',
					getter({
						channel: 'instagram',
						handle: '@a',
						direction: 'in',
						messageId: 'm',
						additionalFields: {},
					}),
				),
			).rejects.toThrow(/text or a link/);
		});
	});

	it('runs any action with JSON details', async () => {
		const { client, seen } = clientFor([{ body: { data: { id: 12 } } }]);
		const out = await runOperation(
			client,
			'action',
			'run',
			getter({ action: 'update_contact', details: '{"id": 12, "status": "Qualified"}' }),
		);
		expect(out).toEqual({ id: 12 });
		expect(seen[0]).toMatchObject({
			path: '/actions/update_contact',
			body: { id: 12, status: 'Qualified' },
		});
	});

	it('says plainly when the JSON is bad', async () => {
		const { client } = clientFor([{}]);
		await expect(
			runOperation(client, 'action', 'run', getter({ action: 'a', details: '{oops' })),
		).rejects.toThrow(/not valid JSON/);
		await expect(
			runOperation(client, 'action', 'run', getter({ action: 'a', details: '[1]' })),
		).rejects.toThrow(/must be a JSON object/);
	});
});
