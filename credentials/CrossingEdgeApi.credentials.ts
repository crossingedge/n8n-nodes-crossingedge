import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class CrossingEdgeApi implements ICredentialType {
	name = 'crossingEdgeApi';

	displayName = 'Crossing Edge API';

	icon = {
		light: 'file:crossingedge.svg',
		dark: 'file:crossingedge.dark.svg',
	} as const;

	documentationUrl = 'https://github.com/crossingedge/n8n-nodes-crossingedge#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'In Crossing Edge, open Settings, then Integrations, then API, and make a key. It starts with ce_live_. The key can do what the person who made it can do.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
				'X-CrossingEdge-Client': 'n8n',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.crossingedge.com/v1',
			url: '/me',
		},
	};
}
