import type {
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import {
	checkExists,
	create,
	remove,
	Store,
	subscriptionFor,
	verifySignature,
} from '../shared/hooks';
import { clientFor, toNodeError } from '../shared/transport';

const subscription = (ctx: IHookFunctions) =>
	subscriptionFor(
		ctx.getNodeParameter('trigger') as string,
		(ctx.getNodeParameter('options', {}) as { recordKind?: string }).recordKind,
	);

const run = async <T>(ctx: IHookFunctions, work: () => Promise<T>): Promise<T> => {
	try {
		return await work();
	} catch (error) {
		throw toNodeError(ctx.getNode(), error);
	}
};

export class CrossingEdgeTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Crossing Edge Trigger',
		name: 'crossingEdgeTrigger',
		icon: { light: 'file:crossingedge.svg', dark: 'file:crossingedge.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["trigger"]}}',
		description: 'Starts a workflow when something happens in Crossing Edge',
		defaults: { name: 'Crossing Edge Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'crossingEdgeApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'trigger',
				type: 'options',
				required: true,
				default: 'newContact',
				options: [
					{
						name: 'Any Event',
						value: 'anyEvent',
						description: 'Every kind of event Crossing Edge sends',
					},
					{ name: 'Deal Lost', value: 'dealLost' },
					{ name: 'Deal Stage Changed', value: 'dealStageChanged' },
					{ name: 'Deal Won', value: 'dealWon' },
					{ name: 'Email Received', value: 'emailReceived' },
					{ name: 'Email Sent', value: 'emailSent' },
					{ name: 'Meeting Booked', value: 'meetingBooked' },
					{ name: 'Meeting Summary Ready', value: 'meetingSummaryReady' },
					{ name: 'New Company', value: 'newCompany' },
					{ name: 'New Contact', value: 'newContact' },
					{ name: 'New Deal', value: 'newDeal' },
					{ name: 'New Task', value: 'newTask' },
					{ name: 'Note Added', value: 'noteAdded' },
					{ name: 'Record Updated', value: 'recordUpdated' },
					{ name: 'Task Completed', value: 'taskCompleted' },
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { trigger: ['recordUpdated'] } },
				options: [
					{
						displayName: 'Kind of Record',
						name: 'recordKind',
						type: 'options',
						default: 'contacts',
						description:
							'Only hear about this kind of record. Leave it out to hear about every kind.',
						options: [
							{ name: 'Companies', value: 'companies' },
							{ name: 'Contacts', value: 'contacts' },
							{ name: 'Deals', value: 'deals' },
						],
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const store = this.getWorkflowStaticData('node') as Store;
				return run(this, () =>
					checkExists(
						clientFor(this),
						store,
						this.getNodeWebhookUrl('default') as string,
						subscription(this).events,
					),
				);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const store = this.getWorkflowStaticData('node') as Store;
				await run(this, () =>
					create(
						clientFor(this),
						store,
						this.getNodeWebhookUrl('default') as string,
						subscription(this),
					),
				);
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const store = this.getWorkflowStaticData('node') as Store;
				return run(this, () =>
					remove(clientFor(this), store, this.getNodeWebhookUrl('default') as string),
				);
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const store = this.getWorkflowStaticData('node') as Store;
		const req = this.getRequestObject();
		const raw = (req as { rawBody?: Buffer | string }).rawBody;
		const rawBody = raw !== undefined ? raw.toString() : JSON.stringify(req.body);
		const verdict = verifySignature({
			secret: store.secret,
			headers: req.headers,
			rawBody,
			nowSeconds: Math.floor(Date.now() / 1000),
		});
		if (!verdict.ok) {
			// Not from Crossing Edge: say no, and do not start the workflow.
			this.getResponseObject().status(401).send('Signature check failed');
			return { noWebhookResponse: true };
		}
		return { workflowData: [this.helpers.returnJsonArray(req.body as never)] };
	}
}
