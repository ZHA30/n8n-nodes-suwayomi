import type { IHttpRequestOptions } from 'n8n-workflow';
// Node's built-in stream keeps self-hosted archive exports out of execution memory.
// eslint-disable-next-line @n8n/community-nodes/no-restricted-imports
import { Readable } from 'node:stream';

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
		operationName?: string,
	): Promise<{ data: RecordData; errors: RecordData[] }> {
		let raw: unknown;
		try {
			raw = await this.request({
				method: 'POST',
				url: this.endpoint,
				body: { query, variables, ...(operationName ? { operationName } : {}) },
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
				{
					httpCode: status ? String(status) : undefined,
					writeUnknown: auth && /\bmutation\b/.test(query) && status !== 401 && status !== 403,
				},
			);
		}
		try {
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
		} catch (error) {
			if (error instanceof SuwayomiError && auth && /\bmutation\b/.test(query))
				error.details.writeUnknown = true;
			// No node context exists here; execute() wraps service errors with itemIndex.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw error;
		}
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
		operationName?: string,
	): Promise<{ data: RecordData; errors: RecordData[] }> {
		await this.authenticate();
		const response = await this.send(query, variables, true, operationName);
		if (!allowPartial && response.errors.length) {
			throw new SuwayomiError(String(response.errors[0].message), {
				errors: response.errors,
				writeUnknown:
					/\bmutation\b/.test(query) &&
					(response.errors.some((error) => Array.isArray(error.path)) ||
						Object.values(response.data).some((value) => value != null)),
			});
		}
		return response;
	}
	mangaFields(extra = ''): string {
		return `id sourceId url realUrl title thumbnailUrl initialized author artist description genre status lastFetchedAt chaptersLastFetchedAt user { inLibrary inLibraryAt } ${extra}`;
	}
	chapterFields(extra = ''): string {
		return `id mangaId url realUrl name chapterNumber uploadDate fetchedAt scanlator sourceOrder pageCount user { isRead isBookmarked lastPageRead lastReadAt isDownloaded } ${extra}`;
	}
	downloadFields(): string {
		return `state progress tries position errorMessage chapter { ${this.chapterFields()} } manga { id title sourceId }`;
	}
	instanceUrl(path: string): string {
		const base = new URL(this.endpoint.slice(0, -'api/graphql'.length));
		if (!/^\/api\//.test(path) || /[\\?#]/.test(path))
			throw new SuwayomiError('Suwayomi returned an invalid API path');
		const url = new URL(path.slice(1), base);
		if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}api/`))
			throw new SuwayomiError('Suwayomi returned an API path outside the configured instance');
		return url.toString();
	}
	async archive(
		id: number,
		maxBytes: number,
		timeout: number,
	): Promise<{
		stream: Readable;
		fileName: string;
	}> {
		return this.downloadFile({
			path: `/api/v1/chapter/${id}/download`,
			qs: { markAsRead: false },
			fallbackName: `chapter-${id}.cbz`,
			extension: '.cbz',
			label: 'Chapter archive',
			signature: Buffer.from([0x50, 0x4b, 3, 4]),
			format: 'a CBZ/ZIP archive',
			maxBytes,
			timeout,
		});
	}
	async backup(flags: Record<string, boolean>): Promise<{ stream: Readable; fileName: string }> {
		const input = Object.keys(flags).length ? { flags } : {};
		const { url } = await this.mutate('createBackup', input, 'url');
		if (typeof url !== 'string' || !url)
			throw new SuwayomiError('Suwayomi did not return a backup download path');
		return this.downloadFile({
			path: url,
			fallbackName: 'suwayomi-backup.tachibk',
			extension: '.tachibk',
			label: 'Backup file',
			signature: Buffer.from([0x1f, 0x8b, 0x08]),
			format: 'a gzip-compressed backup',
			maxBytes: Infinity,
			timeout: 120000,
		});
	}
	private async downloadFile({
		path, qs, fallbackName, extension, label, signature, format, maxBytes, timeout,
	}: {
		path: string;
		qs?: IHttpRequestOptions['qs'];
		fallbackName: string;
		extension: string;
		label: string;
		signature: Buffer;
		format: string;
		maxBytes: number;
		timeout: number;
	}): Promise<{ stream: Readable; fileName: string }> {
		const url = this.instanceUrl(path);
		await this.authenticate();
		let raw: unknown;
		try {
			raw = await this.request({
				method: 'GET',
				url,
				...(qs ? { qs } : {}),
				headers: this.headers(true),
				encoding: 'stream',
				returnFullResponse: true,
				timeout,
				disableFollowRedirect: true,
			});
		} catch (error) {
			const failure = error as { statusCode?: number; response?: { status?: number } };
			const status = failure.statusCode ?? failure.response?.status;
			// execute() wraps this error; do not expose transport configuration or credentials.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError(
				`${label} request failed${status ? ` (HTTP ${status})` : ''}; check account permissions`,
			);
		}
		const response = object(raw);
		const source = response.body;
		if (!(source instanceof Readable))
			throw new SuwayomiError(`Suwayomi did not return a file stream for ${label.toLowerCase()}`);
		const headers = object(response.headers ?? {});
		const status = Number(response.statusCode);
		if (status !== 200 || Number(headers['content-length']) > maxBytes) {
			source.destroy();
			throw new SuwayomiError(
				status !== 200
					? `${label} request did not return HTTP 200`
					: `${label} exceeds Maximum File Size`,
			);
		}
		const disposition = String(headers['content-disposition'] ?? '');
		let fileName = /filename="([^"]+)"/i.exec(disposition)?.[1] ?? fallbackName;
		const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
		if (encoded) {
			try {
				fileName = decodeURIComponent(encoded);
			} catch {
				/* Keep the fallback filename. */
			}
		}
		fileName = Array.from(fileName, (character) =>
			character.charCodeAt(0) < 32 ? '_' : character,
		).join('');
		fileName = fileName
			.replace(/[\\/<>:"|?*]/g, '_')
			.replace(/^\.+/, '')
			.trim()
			.slice(0, 180);
		if (!fileName) fileName = fallbackName;
		if (!fileName.toLowerCase().endsWith(extension)) fileName += extension;
		const stream = Readable.from(
			(async function* () {
				let bytes = 0;
				let prefix = Buffer.alloc(0);
				// A cancellable timer closes stalled streams; this target lacks sleepWithAbort.
				// eslint-disable-next-line @n8n/community-nodes/no-restricted-globals
				const timer = setTimeout(
					() =>
						source.destroy(
							new SuwayomiError(
								`${label} transfer timed out; check connectivity`,
							),
						),
					timeout,
				);
				try {
					for await (const rawChunk of source) {
						const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
						bytes += chunk.length;
						if (bytes > maxBytes)
							throw new SuwayomiError(`${label} exceeds Maximum File Size`);
						if (prefix.length < signature.length) {
							prefix = Buffer.concat([prefix, chunk]);
							if (prefix.length < signature.length) continue;
							if (!prefix.subarray(0, signature.length).equals(signature))
								throw new SuwayomiError(`Suwayomi did not return ${format}`);
							yield prefix;
						} else yield chunk;
					}
					if (bytes < signature.length)
						throw new SuwayomiError(`Suwayomi returned an empty or invalid ${label.toLowerCase()}`);
					const expected = Number(headers['content-length']);
					if (Number.isFinite(expected) && expected >= 0 && bytes !== expected)
						throw new SuwayomiError(`${label} transfer was incomplete; retry the export`);
				} catch (error) {
					// Stream failures can contain authenticated request details; keep the public message safe.
					throw error instanceof SuwayomiError
						? error
						: new SuwayomiError(
								`${label} transfer failed; check connectivity and retry the export`,
							);
				} finally {
					// eslint-disable-next-line @n8n/community-nodes/no-restricted-globals
					clearTimeout(timer);
					source.destroy();
				}
			})(),
		);
		stream.once('close', () => source.destroy());
		return { stream, fileName };
	}
	async mutate(name: string, input: RecordData, selection: string): Promise<RecordData> {
		const type = `${name[0].toUpperCase()}${name.slice(1)}Input`;
		const { data } = await this.graphql(
			`mutation SuwayomiAction($input: ${type}!) { ${name}(input: $input) { ${selection} } }`,
			{ input },
		);
		try {
			return object(data[name]);
		} catch {
			// The mutation returned, but its payload cannot confirm the result.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError(
				'Suwayomi did not return a valid mutation payload; check the server before retrying',
				{ writeUnknown: true },
			);
		}
	}
	async requestApi(
		method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
		path: string,
		query: RecordData = {},
		body?: IHttpRequestOptions['body'],
	): Promise<unknown> {
		const base = new URL(this.endpoint.slice(0, -'api/graphql'.length));
		if (
			!path.startsWith('/') ||
			path.startsWith('//') ||
			path.includes('\\') ||
			path.includes('?') ||
			path.includes('#')
		)
			throw new SuwayomiError(
				'Enter an API path such as /api/v1/settings; use Query Parameters for query values',
			);
		const url = new URL(path.slice(1), base);
		if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
			throw new SuwayomiError('The API path must stay within the configured Suwayomi instance');
		await this.authenticate();
		try {
			return await this.request({
				method,
				url: url.toString(),
				qs: query as IHttpRequestOptions['qs'],
				...(body !== undefined ? { body } : {}),
				headers: this.headers(true),
				json: true,
				timeout: 60000,
				disableFollowRedirect: true,
			});
		} catch (error) {
			const failure = error as {
				statusCode?: number;
				response?: { status?: number; statusCode?: number };
			};
			const status = failure.statusCode ?? failure.response?.status ?? failure.response?.statusCode;
			// execute() supplies the node context; never expose the HTTP helper's request configuration.
			// eslint-disable-next-line @n8n/community-nodes/require-node-api-error
			throw new SuwayomiError(
				`Suwayomi API call failed${status ? ` (HTTP ${status})` : ''}; check the endpoint and account permissions`,
				{
					httpCode: status ? String(status) : undefined,
					writeUnknown: method !== 'GET' && status !== 401 && status !== 403,
				},
			);
		}
	}
	async test(): Promise<void> {
		await this.graphql('query SuwayomiCredentialTest { categories(first: 1) { nodes { id } } }');
	}
}

export function bool(value: unknown): boolean {
	if (typeof value !== 'boolean') throw new SuwayomiError('Enter a boolean value');
	return value;
}
