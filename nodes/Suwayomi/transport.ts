import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';

export type Request = (options: IHttpRequestOptions) => Promise<unknown>;
export type Credentials = {
	baseUrl: string;
	authentication: string;
	username?: string;
	password?: string;
};
export type RecordData = Record<string, unknown>;
// Context-free service errors are converted to n8n errors at execute(), or returned by the credential tester.
export class SuwayomiError extends Error {
	constructor(
		message: string,
		readonly details: RecordData = {},
	) {
		super(message);
	}
}
export function object(value: unknown): RecordData {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new SuwayomiError('Suwayomi returned an invalid response');
	return value as RecordData;
}
export function records(value: unknown): RecordData[] {
	if (!Array.isArray(value)) throw new SuwayomiError('Suwayomi returned an invalid list');
	return value.map(object);
}
export function positiveId(value: unknown): number {
	const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
	if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 2147483647)
		throw new SuwayomiError('Enter a positive 32-bit integer ID');
	return id;
}
export function sourceId(value: unknown): string {
	if (
		typeof value !== 'string' ||
		!/^-?\d+$/.test(value) ||
		BigInt(value) < -9223372036854775808n ||
		BigInt(value) > 9223372036854775807n
	)
		throw new SuwayomiError('Enter the source ID as a 64-bit integer string');
	return value;
}
export class Client {
	readonly endpoint: string;
	private accessToken = '';
	private refreshToken = '';
	private expiresAt = 0;
	private ready = false;
	private capabilities = new Map<string, Set<string>>();
	constructor(
		private readonly request: Request,
		private readonly credentials: Credentials,
	) {
		let url: URL;
		try {
			url = new URL(credentials.baseUrl);
		} catch {
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError('Enter a valid Suwayomi instance URL');
		}
		if (
			!['http:', 'https:'].includes(url.protocol) ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		)
			throw new SuwayomiError(
				'Use an HTTP(S) instance URL without embedded credentials, query, or fragment',
			);
		this.endpoint = `${url.toString().replace(/\/+$/, '')}/api/graphql`;
		if (!['none', 'uiLogin', 'basicAuth'].includes(credentials.authentication))
			throw new SuwayomiError('Select a supported authentication mode');
	}
	private clean(message: string): string {
		let result = message.split(/\r?\n/)[0].slice(0, 500);
		for (const secret of [
			this.credentials.password,
			this.credentials.username,
			this.accessToken,
			this.refreshToken,
		])
			if (secret) result = result.split(secret).join('[redacted]');
		return result;
	}
	private headers(auth: boolean): Record<string, string> {
		const headers: Record<string, string> = {};
		if (auth && this.credentials.authentication === 'basicAuth')
			headers.Authorization = `Basic ${Buffer.from(`${this.credentials.username ?? ''}:${this.credentials.password ?? ''}`).toString('base64')}`;
		if (auth && this.credentials.authentication === 'uiLogin' && this.accessToken)
			headers.Authorization = `Bearer ${this.accessToken}`;
		return headers;
	}
	private async send(
		query: string,
		variables: RecordData = {},
		auth = true,
	): Promise<{ data: RecordData; errors: RecordData[] }> {
		let raw: unknown;
		try {
			raw = await this.request({
				method: 'POST',
				url: this.endpoint,
				body: { query, variables },
				headers: this.headers(auth),
				json: true,
				timeout: 60000,
				disableFollowRedirect: true,
			});
		} catch (error) {
			const e = error as {
				statusCode?: number;
				response?: { status?: number; statusCode?: number };
				code?: string;
			};
			const status = e.statusCode ?? e.response?.status ?? e.response?.statusCode;
			// Credential tests have no node instance; the caller performs the n8n error conversion.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError(
				status === 401
					? 'Authentication rejected; check the authentication mode and credentials'
					: status === 403
						? 'Permission denied by Suwayomi or its reverse proxy'
						: `Suwayomi request failed${status ? ` (HTTP ${status})` : ''}; check connectivity and server logs (a write may already have completed)`,
				{ httpCode: status ? String(status) : undefined },
			);
		}
		const response = object(raw);
		const errors =
			response.errors === undefined
				? []
				: records(response.errors).map((error) => ({
						message: this.clean(String(error.message ?? 'GraphQL operation failed')),
						...(Array.isArray(error.path) ? { path: error.path } : {}),
					}));
		const data = response.data == null ? {} : object(response.data);
		if (!response.data && !errors.length)
			throw new SuwayomiError(
				'Expected a GraphQL response; check the instance URL and deployment subpath',
			);
		return { data, errors };
	}
	private check(errors: RecordData[]): void {
		if (errors.length) throw new SuwayomiError(String(errors[0].message), { errors });
	}
	private setToken(token: unknown): void {
		if (typeof token !== 'string' || !token)
			throw new SuwayomiError('Suwayomi did not return an access token');
		this.accessToken = token;
		try {
			const decoded = object(JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()));
			this.expiresAt = Number(decoded.exp) * 1000;
		} catch {
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError('Suwayomi returned an invalid access token');
		}
		if (!Number.isFinite(this.expiresAt))
			throw new SuwayomiError('Suwayomi returned an access token without an expiry');
	}
	private async authenticate(): Promise<void> {
		if (this.credentials.authentication !== 'uiLogin') return;
		if (!this.accessToken) {
			const { data, errors } = await this.send(
				'mutation SuwayomiLogin($input: LoginInput!) { login(input: $input) { accessToken refreshToken } }',
				{ input: { username: this.credentials.username, password: this.credentials.password } },
				false,
			);
			this.check(errors);
			const login = object(data.login);
			if (typeof login.refreshToken !== 'string' || !login.refreshToken)
				throw new SuwayomiError('Suwayomi did not return a refresh token');
			this.refreshToken = login.refreshToken;
			this.setToken(login.accessToken);
		} else if (Date.now() >= this.expiresAt - 30000) {
			const { data, errors } = await this.send(
				'mutation SuwayomiRefreshToken($input: RefreshTokenInput!) { refreshToken(input: $input) { accessToken } }',
				{ input: { refreshToken: this.refreshToken } },
				false,
			);
			this.check(errors);
			this.setToken(object(data.refreshToken).accessToken);
		}
	}
	async graphql(
		query: string,
		variables: RecordData = {},
		allowPartial = false,
	): Promise<{ data: RecordData; errors: RecordData[] }> {
		await this.authenticate();
		const response = await this.send(query, variables);
		if (!allowPartial) this.check(response.errors);
		return response;
	}
	async initialize(): Promise<void> {
		if (this.ready) return;
		// GraphQL Java's good-faith introspection guard permits only one __type per request.
		for (const [type, name] of [
			['manga', 'MangaType'],
			['chapter', 'ChapterType'],
			['download', 'DownloadType'],
		]) {
			const { data } = await this.graphql(
				'query SuwayomiCapabilities($name: String!) { __type(name: $name) { fields { name } } }',
				{ name },
			);
			this.capabilities.set(
				type,
				new Set(records(object(data.__type).fields).map((f) => String(f.name))),
			);
		}
		this.ready = true;
	}
	mangaFields(): string {
		const user = 'inLibrary inLibraryAt';
		return `id sourceId url realUrl title thumbnailUrl initialized author artist description genre status lastFetchedAt chaptersLastFetchedAt ${this.capabilities.get('manga')?.has('user') ? `user { ${user} }` : user}`;
	}
	chapterFields(): string {
		const user = 'isRead isBookmarked lastPageRead lastReadAt isDownloaded';
		return `id mangaId url realUrl name chapterNumber uploadDate fetchedAt scanlator sourceOrder pageCount ${this.capabilities.get('chapter')?.has('user') ? `user { ${user} }` : user}`;
	}
	downloadFields(): string {
		return `state progress tries position ${this.capabilities.get('download')?.has('errorMessage') ? 'errorMessage' : ''} chapter { id mangaId }`;
	}
	async mutate(name: string, input: RecordData, selection: string): Promise<RecordData> {
		const type = `${name[0].toUpperCase()}${name.slice(1)}Input`;
		const { data } = await this.graphql(
			`mutation SuwayomiAction($input: ${type}!) { ${name}(input: $input) { ${selection} } }`,
			{ input },
		);
		return object(data[name]);
	}
	async test(): Promise<void> {
		await this.graphql('query SuwayomiCredentialTest { categories(first: 1) { nodes { id } } }');
	}
}
export function normalizeManga(record: RecordData): IDataObject {
	const { inLibrary, inLibraryAt, ...rest } = record;
	return { ...rest, user: record.user ?? { inLibrary, inLibraryAt } } as IDataObject;
}
export function normalizeChapter(record: RecordData): IDataObject {
	const { isRead, isBookmarked, lastPageRead, lastReadAt, isDownloaded, ...rest } = record;
	return {
		...rest,
		user: record.user ?? { isRead, isBookmarked, lastPageRead, lastReadAt, isDownloaded },
	} as IDataObject;
}

export function bool(value: unknown): boolean {
	if (typeof value !== 'boolean') throw new SuwayomiError('Enter a boolean value');
	return value;
}
