import type {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { API_ROOT } from '../shared/client';
import { runOperation } from '../shared/operations';
import { clientFor, toNodeError } from '../shared/transport';
import { properties } from './description';

export class CrossingEdge implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Crossing Edge',
		name: 'crossingEdge',
		icon: { light: 'file:crossingedge.svg', dark: 'file:crossingedge.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Add and find contacts, companies and deals, and log work in Crossing Edge',
		defaults: { name: 'Crossing Edge' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'crossingEdgeApi', required: true }],
		properties,
	};

	methods = {
		loadOptions: {
			/** Everything Crossing Edge can do, from its public API reference. */
			async getActions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				let spec: { paths?: Record<string, { post?: { summary?: string } }> };
				try {
					spec = (await this.helpers.httpRequest({
						method: 'GET',
						url: `${API_ROOT}/openapi.json`,
						json: true,
					})) as typeof spec;
				} catch (error) {
					throw new NodeOperationError(
						this.getNode(),
						'Could not load the list of actions from Crossing Edge. Check your connection and try again.',
						{ description: (error as Error).message },
					);
				}
				return Object.entries(spec.paths ?? {})
					.filter(([path]) => path.startsWith('/actions/'))
					.map(([path, ops]) => {
						const value = path.slice('/actions/'.length);
						return { name: ops.post?.summary || value, value };
					})
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const client = clientFor(this, {
					executionId: this.getExecutionId(),
					nodeId: this.getNode().id,
					runIndex: this.getWorkflowDataProxy(i).$thisRunIndex,
					itemIndex: i,
				});
				const result = await runOperation(client, resource, operation, (name) =>
					this.getNodeParameter(name, i, name === 'additionalFields' ? {} : ''),
				);
				// A find that finds nothing gives no items, as n8n's own nodes do: the branch stops there.
				// "Always Output Data" in the node's settings keeps it going with one empty item.
				out.push(
					...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(result as never), {
						itemData: { item: i },
					}),
				);
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw toNodeError(this.getNode(), error, i);
			}
		}
		return [out];
	}
}
