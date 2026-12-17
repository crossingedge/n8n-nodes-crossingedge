import { createHmac } from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import { CrossingEdge } from '../nodes/CrossingEdge/CrossingEdge.node';
import { CrossingEdgeTrigger } from '../nodes/CrossingEdgeTrigger/CrossingEdgeTrigger.node';
import { CrossingEdgeApi } from '../credentials/CrossingEdgeApi.credentials';

type Call = {
	method: string;
	url: string;
	qs?: unknown;
	body?: unknown;
	headers?: Record<string, string>;
};

/** A pretend n8n: the pieces of `this` the nodes use, with Crossing Edge answering from a list. */
const pretend = (
	answers: Array<{ statusCode?: number; body?: unknown; headers?: Record<string, string> }>,
	params: Record<string, unknown>,
) => {
	const calls: Call[] = [];
	let i = 0;
	const http = vi.fn(async (_cred: string, req: Call) => {
		calls.push(req);
		const a = answers[Math.min(i++, answers.length - 1)];
		return { statusCode: 200, headers: {}, body: {}, ...a };
	});
	const staticData: Record<string, unknown> = {};
	const ctx = {
		getNode: () => ({
			name: 'Crossing Edge',
			type: 'crossingEdge',
			typeVersion: 1,
			id: 'n1',
			position: [0, 0],
			parameters: {},
		}),
		getNodeParameter: (name: string, _i?: number, fallback?: unknown) => {
			if (name in params) return params[name];
			// Real n8n throws for a parameter that is not set when no fallback is given.
			if (fallback === undefined) throw new Error(`Could not get parameter "${name}"`);
			return fallback;
		},
		getWorkflowDataProxy: () => ({ $thisRunIndex: 0 }),
		getInputData: () => [{ json: {} }, { json: {} }],
		getExecutionId: () => 'exec_9',
		continueOnFail: () => false,
		getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/abc',
		getWorkflowStaticData: () => staticData,
		helpers: {
			httpRequestWithAuthentication: {
				call: (_t: unknown, cred: string, req: Call) => http(cred, req),
			},
			returnJsonArray: (d: unknown) => (Array.isArray(d) ? d : [d]).map((json) => ({ json })),
			constructExecutionMetaData: (d: unknown[], meta: unknown) =>
				d.map((x) => ({ ...(x as object), pairedItem: (meta as { itemData: unknown }).itemData })),
		},
	};
	return { ctx, calls, staticData, http };
};

/** Hook functions read a parameter as (name, fallback), with no item index. */
const pretendHook = (...args: Parameters<typeof pretend>) => {
	const made = pretend(...args);
	const params = args[1];
	made.ctx.getNodeParameter = ((name: string, fallback?: unknown) => {
		if (name in params) return params[name];
		if (fallback === undefined) throw new Error(`Could not get parameter "${name}"`);
		return fallback;
	}) as never;
	return made;
};

describe('credentials', () => {
	it('signs in with a Bearer key and tests with GET /me', () => {
		const c = new CrossingEdgeApi();
		expect(c.name).toBe('crossingEdgeApi');
		expect(c.properties[0]).toMatchObject({ name: 'apiKey', typeOptions: { password: true } });
		expect(JSON.stringify(c.authenticate)).toContain('Bearer {{$credentials.apiKey}}');
		expect(JSON.stringify(c.authenticate)).toContain('"X-CrossingEdge-Client":"n8n"');
		expect(c.test?.request).toMatchObject({
			baseURL: 'https://api.crossingedge.com/v1',
			url: '/me',
		});
	});
});

describe('Crossing Edge action node', () => {
	it('creates a contact for each item and keys each write to the run and item', async () => {
		const { ctx, calls } = pretend(
			[
				{ body: { data: { contacts: [] } } },
				{ statusCode: 201, body: { data: { id: 8 } } },
				{ body: { data: { contacts: [] } } },
				{ statusCode: 201, body: { data: { id: 9 } } },
			],
			{
				resource: 'contact',
				operation: 'createOrUpdate',
				firstName: 'Ada',
				additionalFields: { email: 'ada@acme.com' },
			},
		);
		const out = await new CrossingEdge().execute.call(ctx as never);
		expect(out[0].map((x) => x.json)).toEqual([
			{ id: 8, created: true },
			{ id: 9, created: true },
		]);
		const posts = calls.filter((c) => c.method === 'POST');
		expect(posts[0].url).toBe('https://api.crossingedge.com/v1/contacts');
		expect(posts[0].headers?.['X-CrossingEdge-Client']).toBe('n8n');
		expect(posts[0].headers?.['Idempotency-Key']).toMatch(/^[0-9a-f]{64}$/);
		expect(posts[0].headers?.['Idempotency-Key']).not.toBe(posts[1].headers?.['Idempotency-Key']);
	});

	it('adds a conversation message', async () => {
		const { ctx, calls } = pretend(
			[
				{
					statusCode: 201,
					body: { data: { added: true, already: false, chat: { id: 'c1', name: 'Ada' } } },
				},
			],
			{
				resource: 'conversationMessage',
				operation: 'add',
				source: 'Chatapp',
				businessNumber: '+919800000000',
				phone: '+919812345678',
				direction: 'in',
				messageId: 'm_1',
				additionalFields: { text: 'Hi' },
			},
		);
		const out = await new CrossingEdge().execute.call(ctx as never);
		expect(out[0][0].json).toEqual({
			messageId: 'm_1',
			added: true,
			already: false,
			chatId: 'c1',
			chatName: 'Ada',
		});
		expect(calls[0].url).toBe('https://api.crossingedge.com/v1/conversations/messages');
	});

	it('gives one item per match on a find, and no items when nothing matches, as n8n nodes do', async () => {
		const found = pretend([{ body: { data: { records: [{ id: 1, name: 'Acme rollout' }] } } }], {
			resource: 'deal',
			operation: 'find',
			name: 'Acme rollout',
		});
		const out = await new CrossingEdge().execute.call(found.ctx as never);
		expect(out[0].map((x) => x.json)).toEqual([
			{ id: 1, name: 'Acme rollout' },
			{ id: 1, name: 'Acme rollout' },
		]);
		const none = pretend([{ body: { data: { records: [] } } }], {
			resource: 'deal',
			operation: 'find',
			name: 'Nope',
		});
		const nothing = await new CrossingEdge().execute.call(none.ctx as never);
		expect(nothing[0]).toEqual([]);
	});

	it('turns an API failure into a node error with the plain message', async () => {
		const { ctx } = pretend(
			[
				{
					statusCode: 400,
					body: { error: { code: 'invalid_parameter', message: 'Pick a stage' } },
				},
			],
			{
				resource: 'task',
				operation: 'create',
				subject: 'x',
				additionalFields: {},
			},
		);
		await expect(new CrossingEdge().execute.call(ctx as never)).rejects.toMatchObject({
			name: 'NodeApiError',
			message: 'Pick a stage',
		});
	});

	it('turns a mistake in the inputs into a node error', async () => {
		const { ctx } = pretend([{}], {
			resource: 'note',
			operation: 'add',
			body: 'x',
			additionalFields: {},
		});
		await expect(new CrossingEdge().execute.call(ctx as never)).rejects.toMatchObject({
			name: 'NodeOperationError',
			message: expect.stringContaining('which contact, company or deal'),
		});
	});

	it('the conversation message fields change with the channel', () => {
		const props = new CrossingEdge().description.properties.filter(
			(p) =>
				(p.displayOptions?.show?.resource as string[] | undefined)?.[0] === 'conversationMessage' &&
				p.name !== 'operation',
		);
		const shownFor = (name: string) =>
			props
				.filter((p) => p.name === name)
				.map((p) => ({ channels: p.displayOptions?.show?.channel, required: !!p.required }));
		expect(props[0]).toMatchObject({ name: 'channel', type: 'options', default: 'whatsapp' });
		expect((props[0] as { options: Array<{ name: string; value: string }> }).options).toEqual([
			{ name: 'WhatsApp', value: 'whatsapp' },
			{ name: 'Instagram', value: 'instagram' },
			{ name: 'iMessage', value: 'imessage' },
			{ name: 'Direct Messages', value: 'direct' },
		]);
		const others = ['instagram', 'imessage', 'direct'];
		expect(shownFor('businessNumber')).toEqual([{ channels: ['whatsapp'], required: true }]);
		expect(shownFor('handle')).toEqual([{ channels: others, required: false }]);
		expect(shownFor('email')).toEqual([{ channels: others, required: false }]);
		expect(shownFor('phone')).toEqual([
			{ channels: ['whatsapp'], required: true },
			{ channels: others, required: false },
		]);
		expect(shownFor('source')).toEqual([
			{ channels: ['whatsapp'], required: true },
			{ channels: others, required: false },
		]);
		expect(shownFor('direction')).toEqual([{ channels: undefined, required: true }]);
	});

	it('lists every resource', () => {
		const r = new CrossingEdge().description.properties.find((p) => p.name === 'resource') as {
			options: Array<{ value: string }>;
		};
		expect(r.options.map((o) => o.value).sort()).toEqual([
			'action',
			'activity',
			'company',
			'contact',
			'conversationMessage',
			'deal',
			'note',
			'task',
		]);
	});
});

describe('parameters that are not set', () => {
	it('reads an unset optional parameter with a default, as real n8n needs', async () => {
		const { ctx } = pretend(
			[{ body: { data: { contacts: [{ id: 1, email: 'ada@acme.com' }] } } }],
			{
				resource: 'contact',
				operation: 'find',
				email: 'ada@acme.com',
			},
		);
		const out = await new CrossingEdge().execute.call(ctx as never);
		expect(out[0][0].json).toMatchObject({ id: 1 });
	});
});

describe('idempotency across nodes and runs', () => {
	const keysFor = async (nodeId: string, runIndex: number) => {
		const { ctx, calls } = pretend([{ statusCode: 201, body: { data: { id: 1 } } }], {
			resource: 'task',
			operation: 'create',
			subject: 'Call back',
			additionalFields: {},
		});
		const node = ctx.getNode();
		Object.assign(ctx, {
			getNode: () => ({ ...node, id: nodeId }),
			getWorkflowDataProxy: () => ({ $thisRunIndex: runIndex }),
		});
		await new CrossingEdge().execute.call(ctx as never);
		return calls.map((c) => c.headers?.['Idempotency-Key']);
	};

	it('gives two nodes, and two runs of one node, different keys, and a retry the same', async () => {
		const a0 = await keysFor('node_a', 0);
		expect(a0[0]).toMatch(/^[0-9a-f]{64}$/);
		expect(await keysFor('node_a', 0)).toEqual(a0);
		expect(await keysFor('node_b', 0)).not.toEqual(a0);
		expect(await keysFor('node_a', 1)).not.toEqual(a0);
		expect(a0[0]).not.toBe(a0[1]);
	});
});

describe('action list', () => {
	it('says plainly when the list cannot be loaded', async () => {
		const ctx = {
			getNode: () => ({
				name: 'Crossing Edge',
				type: 'crossingEdge',
				typeVersion: 1,
				id: 'n1',
				position: [0, 0],
				parameters: {},
			}),
			helpers: {
				httpRequest: async () => {
					throw new Error('socket hang up');
				},
			},
		};
		await expect(
			new CrossingEdge().methods.loadOptions.getActions.call(ctx as never),
		).rejects.toMatchObject({
			name: 'NodeOperationError',
			message: expect.stringContaining('list of actions'),
		});
	});
});

describe('Crossing Edge trigger node record kind', () => {
	it('narrows Record Updated to the chosen kind of record', async () => {
		const { ctx, calls } = pretendHook([{ statusCode: 201, body: { id: 'wh_2', secret: 's' } }], {
			trigger: 'recordUpdated',
			options: { recordKind: 'deals' },
		});
		await new CrossingEdgeTrigger().webhookMethods.default.create.call(ctx as never);
		expect(calls[0].body).toMatchObject({ events: ['record.updated'], objects: ['deals'] });
	});

	it('hears every kind when none is chosen', async () => {
		const { ctx, calls } = pretendHook([{ statusCode: 201, body: { id: 'wh_2', secret: 's' } }], {
			trigger: 'recordUpdated',
		});
		await new CrossingEdgeTrigger().webhookMethods.default.create.call(ctx as never);
		expect((calls[0].body as Record<string, unknown>).objects).toBeUndefined();
	});
});

describe('Crossing Edge trigger node', () => {
	const URL = 'https://n8n.example.com/webhook/abc';

	it('subscribes on create and keeps the id and secret', async () => {
		const { ctx, calls, staticData } = pretendHook(
			[{ statusCode: 201, body: { id: 'wh_1', secret: 'whsec_x' } }],
			{ trigger: 'newDeal' },
		);
		const ok = await new CrossingEdgeTrigger().webhookMethods.default.create.call(ctx as never);
		expect(ok).toBe(true);
		expect(calls[0]).toMatchObject({
			method: 'POST',
			url: 'https://api.crossingedge.com/v1/hooks/subscribe',
			body: { url: URL, events: ['record.created'], objects: ['deals'] },
		});
		expect(staticData).toMatchObject({ subscriptionId: 'wh_1', secret: 'whsec_x' });
	});

	it('checkExists asks for the stored subscription and is false on 404', async () => {
		const { ctx, calls, staticData } = pretendHook(
			[{ statusCode: 404, body: { error: { code: 'not_found' } } }],
			{ trigger: 'dealWon' },
		);
		staticData.subscriptionId = 'wh_1';
		expect(
			await new CrossingEdgeTrigger().webhookMethods.default.checkExists.call(ctx as never),
		).toBe(false);
		expect(calls[0]).toMatchObject({
			method: 'GET',
			url: 'https://api.crossingedge.com/v1/hooks/wh_1',
		});
	});

	it('delete removes it, and 404 is fine', async () => {
		const { ctx, calls, staticData } = pretendHook(
			[
				{ body: { id: 'wh_1', url: 'https://n8n.example.com/webhook/abc', events: ['deal.won'] } },
				{ statusCode: 404, body: {} },
			],
			{ trigger: 'dealWon' },
		);
		staticData.subscriptionId = 'wh_1';
		expect(await new CrossingEdgeTrigger().webhookMethods.default.delete.call(ctx as never)).toBe(
			true,
		);
		expect(calls[1]).toMatchObject({
			method: 'DELETE',
			url: 'https://api.crossingedge.com/v1/hooks/wh_1',
		});
		expect(staticData.subscriptionId).toBeUndefined();
	});

	const arrive = (body: unknown, headers: Record<string, string>, secret = 'whsec_x') => {
		const { ctx, staticData } = pretendHook([{}], { trigger: 'dealWon' });
		staticData.secret = secret;
		const sent: { status?: number; text?: string } = {};
		const res = {
			status: (s: number) => ((sent.status = s), res),
			send: (t: string) => ((sent.text = t), res),
			end: () => res,
		};
		const raw = JSON.stringify(body);
		Object.assign(ctx, {
			getRequestObject: () => ({ body, rawBody: Buffer.from(raw), headers }),
			getResponseObject: () => res,
			getHeaderData: () => headers,
		});
		return { ctx, sent, raw };
	};
	const signed = (raw: string, secret: string, ts: string) =>
		'v1=' + createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');

	it('passes a correctly signed event on as the item', async () => {
		const event = { id: 'evt_1', type: 'deal.won', record: { id: 101 } };
		const ts = String(Math.floor(Date.now() / 1000));
		const { raw } = arrive(event, {}, 'whsec_x');
		const headers = {
			'x-crossingedge-timestamp': ts,
			'x-crossingedge-signature': signed(raw, 'whsec_x', ts),
		};
		const again = arrive(event, headers);
		const out = await new CrossingEdgeTrigger().webhook.call(again.ctx as never);
		expect(out.workflowData?.[0][0].json).toEqual(event);
	});

	it('refuses a bad signature and does not start the workflow', async () => {
		const ts = String(Math.floor(Date.now() / 1000));
		const bad = arrive(
			{ id: 'evt_1' },
			{ 'x-crossingedge-timestamp': ts, 'x-crossingedge-signature': 'v1=' + '0'.repeat(64) },
		);
		const out = await new CrossingEdgeTrigger().webhook.call(bad.ctx as never);
		expect(out.workflowData).toBeUndefined();
		expect(out.noWebhookResponse).toBe(true);
		expect(bad.sent.status).toBe(401);
	});

	it('refuses an event with no signature', async () => {
		const bad = arrive({ id: 'evt_1' }, {});
		const out = await new CrossingEdgeTrigger().webhook.call(bad.ctx as never);
		expect(out.workflowData).toBeUndefined();
		expect(bad.sent.status).toBe(401);
	});

	it('offers all fifteen triggers', () => {
		const t = new CrossingEdgeTrigger().description.properties.find(
			(p) => p.name === 'trigger',
		) as { options: unknown[] };
		expect(t.options).toHaveLength(15);
	});
});
