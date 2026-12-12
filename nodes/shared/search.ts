import { Client, digits, unwrap } from './client';

type Row = Record<string, unknown>;

const listOf = (data: unknown, keys: string[]): Row[] => {
	if (Array.isArray(data)) return data as Row[];
	const obj = (data ?? {}) as Record<string, unknown>;
	for (const k of keys) if (Array.isArray(obj[k])) return obj[k] as Row[];
	return [];
};

const lower = (v: unknown): string =>
	String(v ?? '')
		.trim()
		.toLowerCase();
export const domainOf = (v: unknown): string =>
	lower(v)
		.replace(/^[a-z]+:\/\//, '')
		.replace(/^www\./, '')
		.replace(/[/?#].*$/, '');

const phoneMatches = (rows: Row[], phone: string): Row[] => {
	const want = digits(phone);
	return rows.filter((r) => {
		const have = digits(r.phone);
		return (
			have !== '' &&
			want !== '' &&
			(have === want ||
				(want.length >= 10 && have.length >= 10 && have.slice(-10) === want.slice(-10)))
		);
	});
};

const query = async (client: Client, path: string, q: string): Promise<unknown> =>
	unwrap(await client.request('GET', path, { qs: { query: q, limit: 100 } }));

/** Contacts matching an email (exact), then, when that finds nobody, a phone (same digits). */
export async function findContacts(
	client: Client,
	input: { email?: unknown; phone?: unknown },
): Promise<Row[]> {
	const email = input.email ? String(input.email) : '';
	const phone = input.phone ? String(input.phone) : '';
	if (email) {
		const data = await query(client, '/contacts', email);
		const found = listOf(data, ['contacts', 'results']).filter(
			(r) => lower(r.email) === lower(email),
		);
		if (found.length || !phone) return found;
	}
	if (!phone) return [];
	// The search matches plain digits, not "+91 98123 ..." as typed: try all the digits, then the last 10.
	const all = digits(phone);
	for (const q of [...new Set([all, all.slice(-10)])].filter(Boolean)) {
		const data = await query(client, '/contacts', q);
		const found = phoneMatches(listOf(data, ['contacts', 'results']), phone);
		if (found.length) return found;
	}
	return [];
}

export async function findCompanies(
	client: Client,
	input: { domain?: unknown; name?: unknown },
): Promise<Row[]> {
	const domain = input.domain ? domainOf(input.domain) : '';
	const name = input.name ? String(input.name) : '';
	const q = domain || name;
	if (!q) return [];
	const rows = listOf(await query(client, '/companies', q), ['records', 'companies', 'results']);
	return domain
		? rows.filter((r) => domainOf(r.domain) === domain)
		: rows.filter((r) => lower(r.name) === lower(name));
}

export async function findDeals(client: Client, input: { name?: unknown }): Promise<Row[]> {
	const name = input.name ? String(input.name) : '';
	if (!name) return [];
	const rows = listOf(await query(client, '/deals', name), ['records', 'deals', 'results']);
	return rows.filter((r) => lower(r.name) === lower(name));
}
