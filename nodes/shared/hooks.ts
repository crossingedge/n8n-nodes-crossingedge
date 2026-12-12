import { createHmac, timingSafeEqual } from 'crypto';
import { Client, CrossingEdgeError } from './client';

/** The events Crossing Edge sends, and which trigger listens to which. */
export const ALL_EVENTS = [
	'record.created',
	'record.updated',
	'record.deleted',
	'record.merged',
	'record.owner_changed',
	'record.linked',
	'record.unlinked',
	'deal.stage_changed',
	'deal.won',
	'deal.lost',
	'contact.status_changed',
	'task.created',
	'task.completed',
	'activity.logged',
	'note.added',
	'email.received',
	'email.sent',
	'telegram.received',
	'telegram.sent',
	'meeting.booked',
	'meeting.summary_ready',
	'import.finished',
];

export interface TriggerChoice {
	events: string[];
	/** The kind of record this trigger is fixed to, if any. */
	object?: 'contacts' | 'companies' | 'deals';
}

export const TRIGGERS: Record<string, TriggerChoice> = {
	newContact: { events: ['record.created'], object: 'contacts' },
	newCompany: { events: ['record.created'], object: 'companies' },
	newDeal: { events: ['record.created'], object: 'deals' },
	recordUpdated: { events: ['record.updated'] },
	dealStageChanged: { events: ['deal.stage_changed'] },
	dealWon: { events: ['deal.won'] },
	dealLost: { events: ['deal.lost'] },
	newTask: { events: ['task.created'] },
	taskCompleted: { events: ['task.completed'] },
	noteAdded: { events: ['note.added'] },
	emailReceived: { events: ['email.received'] },
	emailSent: { events: ['email.sent'] },
	meetingBooked: { events: ['meeting.booked'] },
	meetingSummaryReady: { events: ['meeting.summary_ready'] },
	anyEvent: { events: ALL_EVENTS },
};

/** What to subscribe to for a choice. Record Updated may be narrowed to one kind of record. */
export const subscriptionFor = (
	trigger: string,
	pickedObject?: string,
): { events: string[]; objects?: string[] } => {
	const choice = TRIGGERS[trigger];
	if (!choice) throw new Error(`Crossing Edge does not have a trigger called "${trigger}".`);
	const object =
		choice.object ?? (trigger === 'recordUpdated' && pickedObject ? pickedObject : undefined);
	return { events: choice.events, ...(object ? { objects: [object] } : {}) };
};

/** What a trigger keeps between runs. */
export interface Store {
	subscriptionId?: string;
	secret?: string;
}

const sameSet = (a: string[], b: string[]): boolean =>
	a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

/** Is this node's subscription still there, and still for this address and these events? */
export async function checkExists(
	client: Client,
	store: Store,
	webhookUrl: string,
	events: string[],
): Promise<boolean> {
	if (!store.subscriptionId) return false;
	const response = await client.call('GET', `/hooks/${encodeURIComponent(store.subscriptionId)}`);
	if (response.status === 404) {
		delete store.subscriptionId;
		delete store.secret;
		return false;
	}
	if (response.status >= 400) throw client.errorFor(response);
	const found = ((response.body as Record<string, unknown>)?.data ?? response.body) as {
		url?: string;
		events?: string[];
	};
	if (found?.url === webhookUrl && sameSet(found.events ?? [], events)) return true;
	// Made for another address (the test one) or other events. It may be the live one, so it is
	// left alone: say it is not there, and create makes this run's own.
	return false;
}

export async function create(
	client: Client,
	store: Store,
	webhookUrl: string,
	subscription: { events: string[]; objects?: string[] },
): Promise<void> {
	const made = (await client.request('POST', '/hooks/subscribe', {
		body: { url: webhookUrl, ...subscription },
	})) as { id?: string; secret?: string };
	if (!made?.id || !made?.secret) {
		throw new CrossingEdgeError(
			'Crossing Edge did not return a subscription. Try again.',
			502,
			'bad_answer',
		);
	}
	store.subscriptionId = made.id;
	store.secret = made.secret;
}

/**
 * Switch off the subscription this lifecycle made. When the address is given, one made for
 * another address is left alone. Already gone counts as done.
 */
export async function remove(client: Client, store: Store, webhookUrl?: string): Promise<boolean> {
	if (!store.subscriptionId) return true;
	const path = `/hooks/${encodeURIComponent(store.subscriptionId)}`;
	if (webhookUrl) {
		const found = await client.call('GET', path);
		if (found.status === 404) {
			delete store.subscriptionId;
			delete store.secret;
			return true;
		}
		if (found.status >= 400) throw client.errorFor(found);
		const url = ((found.body as Record<string, unknown>)?.data ?? found.body) as { url?: string };
		if (url?.url !== webhookUrl) return true;
	}
	const response = await client.call('DELETE', path);
	if (response.status >= 400 && response.status !== 404) throw client.errorFor(response);
	delete store.subscriptionId;
	delete store.secret;
	return true;
}

export const SIGNATURE_HEADER = 'x-crossingedge-signature';
export const TIMESTAMP_HEADER = 'x-crossingedge-timestamp';
/** Old sends are refused so a captured one cannot be played back later. */
export const MAX_AGE_SECONDS = 600;

const first = (v: string | string[] | undefined): string =>
	Array.isArray(v) ? (v[0] ?? '') : (v ?? '');

/** `v1=<hex HMAC-SHA256 of "timestamp.body">`, the same signature Crossing Edge sends. */
export const sign = (secret: string, timestamp: string, body: string): string =>
	`v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;

export function verifySignature(input: {
	secret: string | undefined;
	headers: Record<string, string | string[] | undefined>;
	rawBody: string;
	nowSeconds: number;
}): { ok: true } | { ok: false; why: string } {
	if (!input.secret) return { ok: false, why: 'No secret saved for this trigger.' };
	const timestamp = first(input.headers[TIMESTAMP_HEADER]);
	const given = first(input.headers[SIGNATURE_HEADER]);
	if (!timestamp || !given) return { ok: false, why: 'Missing signature.' };
	const age = Math.abs(input.nowSeconds - Number(timestamp));
	if (!Number.isFinite(age) || age > MAX_AGE_SECONDS)
		return { ok: false, why: 'Signature is too old.' };
	const want = Buffer.from(sign(input.secret, timestamp, input.rawBody));
	const have = Buffer.from(given);
	if (want.length !== have.length || !timingSafeEqual(want, have)) {
		return { ok: false, why: 'Signature does not match.' };
	}
	return { ok: true };
}
