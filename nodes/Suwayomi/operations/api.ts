import type { IHttpRequestOptions } from 'n8n-workflow';
import { Client, object, SuwayomiError, type RecordData } from '../transport';
import { choice, type Parameter } from '../shared';
function jsonValue(value: unknown, label: string): unknown {
	let parsed;
	try {
		parsed = typeof value === 'string' ? JSON.parse(value) : value;
	} catch {
		// execute() converts parameter errors using the current node and item index.
		// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
		throw new SuwayomiError(`${label} must contain valid JSON`, { parameterError: true });
	}
	return parsed;
}
function jsonObject(value: unknown, label: string): RecordData {
	const parsed = jsonValue(value, label);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
		throw new SuwayomiError(`${label} must be a JSON object`);
	return object(parsed);
}
export async function apiAction(client: Client, p: Parameter): Promise<RecordData[]> {
	const protocol = choice(p('apiProtocol', 'graphql'), ['graphql', 'rest'], 'API protocol');
	if (protocol === 'graphql') {
		const query = String(p('graphqlQuery', '')).trim();
		if (!query) throw new SuwayomiError('Enter a GraphQL query or mutation');
		const variables = jsonObject(p('variables', '{}'), 'Variables');
		const options = object(p('options', {}));
		const { data } = await client.graphql(
			query,
			variables,
			false,
			options.operationName ? String(options.operationName) : undefined,
		);
		return [{ data }];
	}
	const method = choice(
		p('httpMethod', 'GET'),
		['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
		'HTTP method',
	);
	const query = jsonObject(p('queryParameters', '{}'), 'Query Parameters');
	const body = method === 'GET' ? undefined : jsonValue(p('requestBody', '{}'), 'Body');
	return [
		{
			data: await client.requestApi(
				method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
				String(p('path', '')),
				query,
				body as IHttpRequestOptions['body'],
			),
		},
	];
}
