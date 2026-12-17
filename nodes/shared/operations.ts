import { Client, clean, toNumber } from './client';
import { findCompanies, findContacts, findDeals } from './search';

type Obj = Record<string, unknown>;

/** Reads one input of the step. The node gives this from its settings. */
export type Get = (name: string) => unknown;

/** A mistake in what the person filled in, said in plain words. */
export class InputError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'InputError';
	}
}

const extras = (get: Get): Obj => clean((get('additionalFields') as Obj | undefined) ?? {});

const ABOUT = ['contactId', 'companyId', 'dealId'] as const;

/** The records an activity is about, as the API wants them. */
const aboutOf = (input: Obj): Obj => {
	const out: Obj = {};
	for (const k of ABOUT) {
		const n = toNumber(input[k]);
		// 0 is how an empty number looks in n8n.
		if (n !== undefined && !Number.isNaN(n) && n !== 0) out[k] = n;
	}
	return out;
};

const withoutAbout = (input: Obj): Obj => {
	const rest = { ...input };
	for (const k of ABOUT) delete rest[k];
	return rest;
};

/** Numbers that are left at 0 in n8n mean "not given". */
const nonZero = (v: unknown): number | undefined => {
	const n = toNumber(v);
	return n === undefined || Number.isNaN(n) || n === 0 ? undefined : n;
};

const saved = (made: unknown, id: unknown, created: boolean): Obj => {
	const out = (made && typeof made === 'object' ? (made as Obj) : {}) as Obj;
	return { ...out, id: out.id ?? id, created };
};

async function contactCreateOrUpdate(client: Client, get: Get): Promise<Obj> {
	const input = clean({ firstName: get('firstName'), ...extras(get) });
	const [existing] = await findContacts(client, input);
	if (existing) {
		const done = await client.request('PATCH', `/contacts/${existing.id}`, { body: input });
		return saved(done, existing.id, false);
	}
	return saved(await client.request('POST', '/contacts', { body: input }), undefined, true);
}

async function companyCreateOrUpdate(client: Client, get: Get): Promise<Obj> {
	const input = clean({ name: get('name'), ...extras(get) });
	const [existing] = await findCompanies(client, input);
	if (existing) {
		const done = await client.request('PATCH', `/companies/${existing.id}`, { body: input });
		return saved(done, existing.id, false);
	}
	return saved(await client.request('POST', '/companies', { body: input }), undefined, true);
}

async function dealCreateOrUpdate(client: Client, get: Get): Promise<Obj> {
	const { dealId, companyId, contactId, amount, ...rest } = extras(get);
	const body = clean({
		name: get('name'),
		...rest,
		amount: toNumber(amount),
		companyIds: nonZero(companyId) ? [nonZero(companyId)] : undefined,
		contactIds: nonZero(contactId) ? [nonZero(contactId)] : undefined,
	});
	const id = nonZero(dealId);
	if (id) {
		return saved(await client.request('PATCH', `/deals/${id}`, { body }), id, false);
	}
	const found = await findDeals(client, body);
	if (found.length > 1) {
		throw new InputError(
			`${found.length} deals are called "${String(body.name)}". Fill in the Deal ID to say which one to update.`,
		);
	}
	if (found.length === 1) {
		return saved(
			await client.request('PATCH', `/deals/${found[0].id}`, { body }),
			found[0].id,
			false,
		);
	}
	return saved(await client.request('POST', '/deals', { body }), undefined, true);
}

async function taskCreate(client: Client, get: Get): Promise<unknown> {
	const input = extras(get);
	const body = { subject: get('subject'), ...clean(withoutAbout(input)), ...aboutOf(input) };
	return client.request('POST', '/tasks', { body });
}

async function noteAdd(client: Client, get: Get): Promise<unknown> {
	const input = extras(get);
	const about = aboutOf(input);
	if (!Object.keys(about).length) {
		throw new InputError('Say which contact, company or deal the note is about.');
	}
	return client.request('POST', '/actions/log_activity', {
		body: {
			type: 'note',
			body: get('body'),
			...about,
			...(input.private ? { private: true } : {}),
		},
	});
}

async function activityLog(client: Client, get: Get): Promise<unknown> {
	const input = extras(get);
	const { durationMinutes, ...rest } = withoutAbout(input);
	return client.request('POST', '/actions/log_activity', {
		body: clean({
			type: get('type'),
			...rest,
			durationMinutes: nonZero(durationMinutes),
			...aboutOf(input),
		}),
	});
}

async function conversationMessageAdd(client: Client, get: Get): Promise<Obj> {
	const input = extras(get);
	const channel = get('channel');
	const whatsapp = !channel || channel === 'whatsapp';
	const body = whatsapp
		? clean({
				source: get('source'),
				businessNumber: get('businessNumber'),
				phone: get('phone'),
				direction: get('direction'),
				messageId: get('messageId'),
				...input,
			})
		: clean({
				channel,
				source: get('source'),
				handle: get('handle'),
				phone: get('phone'),
				email: get('email'),
				direction: get('direction'),
				messageId: get('messageId'),
				...input,
			});
	if (!whatsapp && !body.handle && !body.phone && !body.email) {
		throw new InputError('Say who the customer is: a handle, a phone or an email.');
	}
	if (!body.text && !body.mediaUrl) {
		throw new InputError('Give the message text or a link to the photo, file or voice note.');
	}
	const out = (await client.request('POST', '/conversations/messages', { body })) as Obj;
	const chat = out?.chat && typeof out.chat === 'object' ? (out.chat as Obj) : null;
	return {
		messageId: body.messageId,
		added: !!out?.added,
		already: !!out?.already,
		...(chat ? { chatId: chat.id, chatName: chat.name } : {}),
	};
}

const tryParse = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

async function runAction(client: Client, get: Get): Promise<unknown> {
	const raw = get('details');
	let parsed: unknown = {};
	if (typeof raw === 'string' && raw.trim()) {
		parsed = tryParse(raw);
		if (parsed === undefined) {
			throw new InputError('The details are not valid JSON. Check the brackets and quotes.');
		}
	} else if (raw && typeof raw === 'object') {
		parsed = raw;
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new InputError('The details must be a JSON object, like {"id": 12}.');
	}
	const out = await client.request(
		'POST',
		`/actions/${encodeURIComponent(String(get('action')))}`,
		{
			body: parsed,
		},
	);
	return Array.isArray(out) ? { results: out } : out;
}

/** What each find returns: every match, one item each. */
export type Result = unknown | unknown[];

export const OPERATIONS: Record<string, (client: Client, get: Get) => Promise<Result>> = {
	'contact:createOrUpdate': contactCreateOrUpdate,
	'contact:find': (c, g) => findContacts(c, { email: g('email'), phone: g('phone') }),
	'company:createOrUpdate': companyCreateOrUpdate,
	'company:find': (c, g) => findCompanies(c, { domain: g('domain'), name: g('name') }),
	'deal:createOrUpdate': dealCreateOrUpdate,
	'deal:find': (c, g) => findDeals(c, { name: g('name') }),
	'task:create': taskCreate,
	'note:add': noteAdd,
	'activity:log': activityLog,
	'conversationMessage:add': conversationMessageAdd,
	'action:run': runAction,
};

export async function runOperation(
	client: Client,
	resource: string,
	operation: string,
	get: Get,
): Promise<Result> {
	const run = OPERATIONS[`${resource}:${operation}`];
	if (!run) throw new InputError(`Crossing Edge does not have "${operation}" for ${resource}.`);
	return run(client, get);
}
