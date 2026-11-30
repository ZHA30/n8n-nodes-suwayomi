import type {
	IAuthenticate,
	ICredentialType,
	IHttpRequestHelper,
	INodeProperties,
	Icon,
} from 'n8n-workflow';
import { accessTokenExpiresAt, Client, SuwayomiError } from '../nodes/Suwayomi/transport';

// n8n refreshes cached preAuthentication credentials on this status. Suwayomi's
// GraphQL endpoint reports an expired token inside HTTP 200, so check before sending.
class ExpiredAccessTokenError extends SuwayomiError {
	readonly response = { status: 401 };
	constructor() {
		super('Suwayomi access token expired; authentication must be renewed');
	}
}

export class SuwayomiApi implements ICredentialType {
	name = 'suwayomiApi';
	displayName = 'Suwayomi API';
	icon: Icon = {
		light: 'file:../nodes/Suwayomi/suwayomi-official.svg',
		dark: 'file:../nodes/Suwayomi/suwayomi-official.svg',
	};
	documentationUrl = 'https://github.com/Suwayomi/Suwayomi-Server';
	preAuthentication = async function (
		this: IHttpRequestHelper,
		credentials: Parameters<NonNullable<ICredentialType['preAuthentication']>>[0],
	) {
		if (credentials.authentication !== 'uiLogin') return {};
		const client = new Client((options) => this.helpers.httpRequest(options), {
			baseUrl: String(credentials.baseUrl ?? ''),
			authentication: 'uiLogin',
			username: String(credentials.username ?? ''),
			password: String(credentials.password ?? ''),
		});
		return { accessToken: await client.accessTokenForRequest() };
	};

	authenticate: IAuthenticate = async (credentials, request) => {
		// HTTP Request uses uri and the legacy redirect fields, while the modern helper uses url.
		const options = request as typeof request & {
			uri?: string;
			followRedirect?: boolean;
			followAllRedirects?: boolean;
		};
		const base = new URL(String(credentials.baseUrl));
		const destination = new URL(options.uri ?? options.url, options.baseURL);
		const path = base.pathname.replace(/\/+$/, '');
		if (
			!['http:', 'https:'].includes(base.protocol) ||
			base.username ||
			base.password ||
			base.search ||
			base.hash ||
			destination.origin !== base.origin ||
			destination.username ||
			destination.password ||
			(destination.pathname !== path && !destination.pathname.startsWith(`${path}/`))
		)
			throw new SuwayomiError('Request URL must stay within the configured Suwayomi instance');

		const mode = credentials.authentication;
		if (mode === 'none') return request;
		if (mode === 'uiLogin') {
			let expiresAt = 0;
			try {
				expiresAt = accessTokenExpiresAt(credentials.accessToken);
			} catch {
				// Missing or malformed cached tokens must also go through preAuthentication.
			}
			if (Date.now() >= expiresAt) throw new ExpiredAccessTokenError();
		}
		const authorization =
			mode === 'basicAuth'
				? `Basic ${Buffer.from(`${credentials.username ?? ''}:${credentials.password ?? ''}`).toString('base64')}`
				: `Bearer ${credentials.accessToken ?? ''}`;
		if (mode !== 'basicAuth' && (mode !== 'uiLogin' || !credentials.accessToken))
			throw new SuwayomiError(
				'Suwayomi authentication is unavailable; check the credential settings',
			);

		const headers = Object.fromEntries(
			Object.entries(request.headers ?? {}).filter(
				([name]) => name.toLowerCase() !== 'authorization',
			),
		);
		return {
			...options,
			headers: { ...headers, Authorization: authorization },
			disableFollowRedirect: true,
			followRedirect: false,
			followAllRedirects: false,
		};
	};

	properties: INodeProperties[] = [
		{
			displayName: 'Access Token',
			name: 'accessToken',
			type: 'hidden',
			typeOptions: { expirable: true, password: true },
			default: '',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'https://suwayomi.example.com',
			description: 'Instance URL including any deployment subpath, without /api/graphql',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'options',
			default: 'uiLogin',
			options: [
				{
					name: 'UI Login',
					value: 'uiLogin',
					description: 'Username and password for UI_LOGIN mode',
				},
				{ name: 'None', value: 'none', description: 'Server running in NONE mode' },
				{
					name: 'Basic Auth (Legacy)',
					value: 'basicAuth',
					description: 'Deprecated Suwayomi BASIC_AUTH mode',
				},
			],
		},
		{
			displayName: 'Username',
			name: 'username',
			type: 'string',
			default: '',
			required: true,
			displayOptions: { show: { authentication: ['uiLogin', 'basicAuth'] } },
		},
		{
			displayName: 'Password',
			name: 'password',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			displayOptions: { show: { authentication: ['uiLogin', 'basicAuth'] } },
		},
	];
}
