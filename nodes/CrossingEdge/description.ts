import type { INodeProperties } from 'n8n-workflow';

const show = (resource: string, operation?: string, channel?: string[]) => ({
	show: {
		resource: [resource],
		...(operation ? { operation: [operation] } : {}),
		...(channel ? { channel } : {}),
	},
});

const WHATSAPP = ['whatsapp'];
const NEW_SOURCES = ['instagram', 'imessage', 'direct'];

const more = (
	resource: string,
	operation: string,
	options: INodeProperties[],
): INodeProperties => ({
	displayName: 'Additional Fields',
	name: 'additionalFields',
	type: 'collection',
	placeholder: 'Add Field',
	default: {},
	displayOptions: show(resource, operation),
	options,
});

const text = (displayName: string, name: string, description = ''): INodeProperties => ({
	displayName,
	name,
	type: 'string',
	default: '',
	...(description ? { description } : {}),
});

const num = (displayName: string, name: string, description = ''): INodeProperties => ({
	displayName,
	name,
	type: 'number',
	default: 0,
	...(description ? { description } : {}),
});

const owner = text('Owner', 'owner', 'A team member, by email or name');
const country = [text('Country', 'country'), text('State', 'state'), text('City', 'city')];

/** Which contact, company or deal a task, note or activity is about. */
const about = [
	num('Contact ID', 'contactId', 'The contact it is about. Leave at 0 to skip.'),
	num('Company ID', 'companyId', 'The company it is about. Leave at 0 to skip.'),
	num('Deal ID', 'dealId', 'The deal it is about. Leave at 0 to skip.'),
];

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Activity', value: 'activity' },
			{ name: 'Any Action', value: 'action' },
			{ name: 'Company', value: 'company' },
			{ name: 'Contact', value: 'contact' },
			{ name: 'Conversation Message', value: 'conversationMessage' },
			{ name: 'Deal', value: 'deal' },
			{ name: 'Note', value: 'note' },
			{ name: 'Task', value: 'task' },
		],
		default: 'contact',
	},

	// Contact
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('contact'),
		options: [
			{
				name: 'Create or Update',
				value: 'createOrUpdate',
				action: 'Create or update a contact',
				description: 'Add a contact, or update the one that already has this email or phone',
			},
			{
				name: 'Find',
				value: 'find',
				action: 'Find a contact',
				description: 'Find a contact by email or phone',
			},
		],
		default: 'createOrUpdate',
	},
	{
		...text('First Name', 'firstName'),
		required: true,
		displayOptions: show('contact', 'createOrUpdate'),
	},
	more('contact', 'createOrUpdate', [
		text('Last Name', 'lastName'),
		text(
			'Email',
			'email',
			'A contact needs an email or a phone. An existing contact with this email is updated.',
		),
		text('Phone', 'phone', 'With country code'),
		text('Job Title', 'jobTitle'),
		text('Status', 'status', 'One of your lifecycle statuses, for example New or Qualified'),
		text('Source', 'source', 'Where they came from'),
		text('LinkedIn Link', 'linkedin'),
		...country,
		owner,
		text(
			'Company Name',
			'companyName',
			'Links the company with this exact name, and makes it if there is none',
		),
	]),
	{
		...text('Email', 'email', 'Match on this email. Fill in this or the phone.'),
		displayOptions: show('contact', 'find'),
	},
	{
		...text('Phone', 'phone', 'Match on this phone, with country code. Any spelling works.'),
		displayOptions: show('contact', 'find'),
	},

	// Company
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('company'),
		options: [
			{
				name: 'Create or Update',
				value: 'createOrUpdate',
				action: 'Create or update a company',
				description: 'Add a company, or update the one with the same domain or name',
			},
			{
				name: 'Find',
				value: 'find',
				action: 'Find a company',
				description: 'Find a company by website domain or name',
			},
		],
		default: 'createOrUpdate',
	},
	{ ...text('Name', 'name'), required: true, displayOptions: show('company', 'createOrUpdate') },
	more('company', 'createOrUpdate', [
		text(
			'Domain',
			'domain',
			'For example acme.com. A company with this domain is updated instead of added twice.',
		),
		text('Industry', 'industry'),
		text('Company Size', 'companySize'),
		text('Phone', 'phone'),
		text('LinkedIn Link', 'linkedin'),
		...country,
		owner,
	]),
	{
		...text('Domain', 'domain', 'For example acme.com. Used first when filled in.'),
		displayOptions: show('company', 'find'),
	},
	{
		...text('Name', 'name', 'The full company name, used when there is no domain'),
		displayOptions: show('company', 'find'),
	},

	// Deal
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('deal'),
		options: [
			{
				name: 'Create or Update',
				value: 'createOrUpdate',
				action: 'Create or update a deal',
				description: 'Add a deal, or update the one with the same name',
			},
			{
				name: 'Find',
				value: 'find',
				action: 'Find a deal',
				description: 'Find a deal by its name',
			},
		],
		default: 'createOrUpdate',
	},
	{
		...text('Deal Name', 'name', 'If two deals share this name, fill in the Deal ID'),
		required: true,
		displayOptions: show('deal'),
	},
	more('deal', 'createOrUpdate', [
		num(
			'Deal ID',
			'dealId',
			'Fill this in to update that deal. Left at 0: the deal with exactly this name is updated, or a new one is added.',
		),
		num('Amount', 'amount'),
		text('Close Date', 'closeDate', 'Like 2026-12-31'),
		text('Pipeline', 'pipeline', 'By name'),
		text('Stage', 'stage', 'By name'),
		text('Source', 'source'),
		text('Next Step', 'nextStep'),
		text('Description', 'description'),
		owner,
		num('Company ID', 'companyId', 'From a Find Company step'),
		num('Contact ID', 'contactId', 'From a Find Contact step'),
	]),

	// Task
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('task'),
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create a task',
				description: 'Add a task, call, meeting or reminder to do',
			},
		],
		default: 'create',
	},
	{
		...text('What Needs Doing', 'subject'),
		required: true,
		displayOptions: show('task', 'create'),
	},
	more('task', 'create', [
		text(
			'Due',
			'due',
			'Date and time, like 2026-12-31T17:00:00+05:30. Left empty: tomorrow at 9 AM.',
		),
		{
			displayName: 'Priority',
			name: 'priority',
			type: 'options',
			default: 'Medium',
			options: [
				{ name: 'Low', value: 'Low' },
				{ name: 'Medium', value: 'Medium' },
				{ name: 'High', value: 'High' },
			],
		},
		{
			displayName: 'Kind',
			name: 'kind',
			type: 'options',
			default: 'other',
			options: ['call', 'meeting', 'email', 'message', 'other'].map((v) => ({
				name: v[0].toUpperCase() + v.slice(1),
				value: v,
			})),
		},
		text(
			'Owner',
			'assignee',
			'A team member, by email or name. Left empty: the person who made the API key.',
		),
		text('Details', 'body'),
		...about,
	]),

	// Note
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('note'),
		options: [
			{
				name: 'Add',
				value: 'add',
				action: 'Add a note',
				description: 'Add a note to a contact, company or deal',
			},
		],
		default: 'add',
	},
	{
		...text('Note', 'body'),
		required: true,
		typeOptions: { rows: 4 },
		displayOptions: show('note', 'add'),
	},
	more('note', 'add', [
		...about,
		{
			displayName: 'Only Me',
			name: 'private',
			type: 'boolean',
			default: false,
			description: 'Whether only the person who made the API key can see it',
		},
	]),

	// Activity
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('activity'),
		options: [
			{
				name: 'Log',
				value: 'log',
				action: 'Log an activity',
				description: 'Record a call, meeting, email or message that happened',
			},
		],
		default: 'log',
	},
	{
		displayName: 'What Happened',
		name: 'type',
		type: 'options',
		required: true,
		default: 'call',
		options: ['call', 'meeting', 'email', 'message'].map((v) => ({
			name: v[0].toUpperCase() + v.slice(1),
			value: v,
		})),
		displayOptions: show('activity', 'log'),
	},
	more('activity', 'log', [
		text('Short Title', 'subject'),
		text('Details', 'body'),
		text('When', 'at', 'Date and time. Left empty: now.'),
		num('Minutes', 'durationMinutes', 'How long the call or meeting took'),
		...about,
	]),

	// Conversation message
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('conversationMessage'),
		options: [
			{
				name: 'Add',
				value: 'add',
				action: 'Add a conversation message',
				description:
					'Put one message from another app into the chats in Crossing Edge: WhatsApp, Instagram, iMessage or Direct Messages. The same message ID is never added twice.',
			},
		],
		default: 'add',
	},
	{
		displayName: 'Channel',
		name: 'channel',
		type: 'options',
		default: 'whatsapp',
		options: [
			{ name: 'WhatsApp', value: 'whatsapp' },
			{ name: 'Instagram', value: 'instagram' },
			{ name: 'iMessage', value: 'imessage' },
			{ name: 'Direct Messages', value: 'direct' },
		],
		displayOptions: show('conversationMessage', 'add'),
	},
	{
		...text('App It Comes From', 'source', 'The name of the app, like your chat tool'),
		required: true,
		displayOptions: show('conversationMessage', 'add', WHATSAPP),
	},
	{
		...text('App It Comes From', 'source', 'The app that carried it, like ManyChat or LinkedIn.'),
		displayOptions: show('conversationMessage', 'add', NEW_SOURCES),
	},
	{
		...text(
			'Your Business Number',
			'businessNumber',
			'Your own WhatsApp number in that app, with country code',
		),
		required: true,
		displayOptions: show('conversationMessage', 'add', WHATSAPP),
	},
	{
		...text('Customer Handle', 'handle', 'Their handle on that app, like @priya.nair.'),
		displayOptions: show('conversationMessage', 'add', NEW_SOURCES),
	},
	{
		...text('Customer Phone', 'phone', 'With country code. Any spelling works.'),
		required: true,
		displayOptions: show('conversationMessage', 'add', WHATSAPP),
	},
	{
		...text('Customer Phone', 'phone', 'With country code. Any spelling works.'),
		displayOptions: show('conversationMessage', 'add', NEW_SOURCES),
	},
	{
		...text('Customer Email', 'email'),
		displayOptions: show('conversationMessage', 'add', NEW_SOURCES),
	},
	{
		displayName: 'Who Wrote It',
		name: 'direction',
		type: 'options',
		required: true,
		default: 'in',
		options: [
			{ name: 'The Customer Wrote', value: 'in' },
			{ name: 'Your Business Wrote', value: 'out' },
		],
		displayOptions: show('conversationMessage', 'add'),
	},
	{
		...text(
			'Message ID',
			'messageId',
			'Its own ID in that app. It keeps a repeat from being added twice.',
		),
		required: true,
		displayOptions: show('conversationMessage', 'add'),
	},
	more('conversationMessage', 'add', [
		text('Customer Name', 'name'),
		{ ...text('Message', 'text', 'Needed unless there is a media link'), typeOptions: { rows: 3 } },
		text('When It Was Sent', 'at', 'Date and time. Left empty: now.'),
		text('Photo, File or Voice Note Link', 'mediaUrl', 'A public https link, up to 25 MB'),
	]),

	// Any action
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('action'),
		options: [
			{
				name: 'Run',
				value: 'run',
				action: 'Run any action',
				description: 'Run any other Crossing Edge action',
			},
		],
		default: 'run',
	},
	{
		displayName: 'Action Name or ID',
		name: 'action',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getActions' },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show('action', 'run'),
	},
	{
		displayName: 'Details (JSON)',
		name: 'details',
		type: 'json',
		default: '{}',
		description: 'What the action takes, as a JSON object. The API reference lists each one.',
		displayOptions: show('action', 'run'),
	},
];
