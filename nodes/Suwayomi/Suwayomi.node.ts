import { filterFields } from './sourceFilters';
import { getFilters } from './pagination';
import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type ICredentialTestFunctions,
	type ICredentialsDecrypted,
	type ICredentialDataDecryptedObject,
	type IDataObject,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodeListSearchResult,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { backupFlags, listActions, properties, operations } from './properties';
import { sourceFields, escapeLike, getChapter } from './shared';
import { categories, categoryAction } from './operations/category';
import { chapterAction, exportCbz } from './operations/chapter';
import { downloadAction, queue } from './operations/download';
import { libraryAction } from './operations/library';
import { mangaAction } from './operations/manga';
import { loadSources, browseSource } from './operations/source';
import { activityAction } from './operations/activity';
import {
	Client,
	bool,
	object,
	positiveId,
	sourceId,
	records,
	SuwayomiError,
	type Credentials,
} from './transport';

function credentials(data: ICredentialDataDecryptedObject): Credentials {
	return {
		baseUrl: String(data.baseUrl ?? ''),
		authentication: String(data.authentication ?? 'uiLogin'),
		username: String(data.username ?? ''),
		password: String(data.password ?? ''),
	};
}
function createClient(
	context: IExecuteFunctions | ILoadOptionsFunctions,
	data: ICredentialDataDecryptedObject,
): Client {
	return new Client((options) => context.helpers.httpRequest(options), credentials(data));
}
export class Suwayomi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Suwayomi',
		name: 'suwayomi',
		icon: { light: 'file:suwayomi-official.svg', dark: 'file:suwayomi-official.svg' },
		group: ['input', 'output'],
		version: 1,
		subtitle: '={{$parameter["action"] + ": " + $parameter["resource"]}}',
		description:
			'Manage Suwayomi libraries, updates, history, sources, chapters, downloads, and backups',
		defaults: { name: 'Suwayomi' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'suwayomiApi', required: true, testedBy: 'testSuwayomi' }],
		properties,
		codex: {
			categories: ['Miscellaneous'],
			alias: ['Tachidesk', 'Manga', 'Library', 'History', 'Updates'],
			resources: {
				primaryDocumentation: [{ url: 'https://github.com/ZHA30/n8n-nodes-suwayomi#readme' }],
			},
		},
		usableAsTool: true,
	};
	methods = {
		credentialTest: {
			async testSuwayomi(
				this: ICredentialTestFunctions,
				credential: ICredentialsDecrypted<ICredentialDataDecryptedObject>,
			) {
				try {
					const client = new Client(
						(options) => {
							const { url, ...rest } = options;
							delete rest.disableFollowRedirect;
							// CredentialTestContext exposes only the legacy request helper in n8n 2.49.7.
							// eslint-disable-next-line @n8n/community-nodes/no-deprecated-workflow-functions
							return this.helpers.request({
								...rest,
								uri: url,
								followRedirect: false,
								followAllRedirects: false,
							});
						},
						credentials(credential.data ?? {}),
					);
					await client.test();
					return {
						status: 'OK' as const,
						message: 'Connected to Suwayomi and authenticated successfully',
					};
				} catch (error) {
					return {
						status: 'Error' as const,
						message:
							error instanceof SuwayomiError ? error.message : 'Unable to connect to Suwayomi',
					};
				}
			},
		},
		loadOptions: {
			async getQueuedChapters(this: ILoadOptionsFunctions) {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				const status = await queue(client);
				return records(status.queue).map((item) => {
					const chapter = object(item.chapter);
					const manga = object(item.manga);
					const id = positiveId(chapter.id);
					return {
						name: `${String(manga.title)} — ${String(chapter.name)}`,
						value: id,
						description: `Chapter ID: ${id}`,
					};
				});
			},
			async getAssignableCategories(this: ILoadOptionsFunctions) {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				return (await categories(client))
					.filter((c) => !c.isDefaultCategory)
					.map((c) => ({ name: String(c.name), value: Number(c.id) }));
			},
			async getCategories(this: ILoadOptionsFunctions) {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				return (await categories(client)).map((c) => ({
					name: String(c.name),
					value: Number(c.id),
					description: c.isDefaultCategory
						? 'Built-in category for uncategorized manga'
						: `ID: ${String(c.id)}`,
				}));
			},
		},
		resourceMapping: {
			async getSourceFilterFields(this: ILoadOptionsFunctions) {
				const value = this.getNodeParameter('sourceId', undefined, { extractValue: true });
				if (!value) return { fields: [] };
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				const id = sourceId(value);
				return filterFields(id, await getFilters(client, id));
			},
		},
		listSearch: {
			async searchChapters(
				this: ILoadOptionsFunctions,
				filter = '',
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const value = this.getNodeParameter('mangaId', undefined, { extractValue: true });
				if (!value) return { results: [] };
				const mangaId = positiveId(value);
				const offset = paginationToken ? Number(paginationToken) : 0;
				if (!Number.isSafeInteger(offset) || offset < 0)
					throw new NodeOperationError(this.getNode(), 'Invalid chapter list position');
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				const { data } = await client.graphql(
					'query SuwayomiChapterOptions($offset: Int!, $condition: ChapterConditionInput!, $filter: ChapterFilterInput) { chapters(first: 50, offset: $offset, condition: $condition, filter: $filter, order: [{by: SOURCE_ORDER, byType: DESC}, {by: ID, byType: DESC}]) { nodes { id name chapterNumber scanlator } totalCount } }',
					{
						offset,
						condition: { mangaId },
						filter: filter ? { name: { includesInsensitive: escapeLike(filter) } } : {},
					},
				);
				const connection = object(data.chapters);
				return {
					results: records(connection.nodes).map((chapter) => ({
						name: String(chapter.name),
						value: positiveId(chapter.id),
						description: `#${String(chapter.chapterNumber)}${chapter.scanlator ? ` · ${String(chapter.scanlator)}` : ''} · ID: ${String(chapter.id)}`,
					})),
					...(offset + 50 < Number(connection.totalCount)
						? { paginationToken: String(offset + 50) }
						: {}),
				};
			},
			async searchMangas(
				this: ILoadOptionsFunctions,
				filter = '',
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				const offset = paginationToken ? Number(paginationToken) : 0;
				if (!Number.isSafeInteger(offset) || offset < 0)
					throw new NodeOperationError(this.getNode(), 'Invalid manga list position');
				const { data } = await client.graphql(
					'query SuwayomiMangaOptions($offset: Int!, $filter: MangaFilterInput) { mangas(first: 50, offset: $offset, filter: $filter) { nodes { id title } totalCount } }',
					{ offset, filter: filter ? { title: { includesInsensitive: escapeLike(filter) } } : {} },
				);
				const connection = object(data.mangas);
				return {
					results: records(connection.nodes).map((m) => ({
						name: String(m.title),
						value: positiveId(m.id),
					})),
					...(offset + 50 < Number(connection.totalCount)
						? { paginationToken: String(offset + 50) }
						: {}),
				};
			},
			async searchSources(
				this: ILoadOptionsFunctions,
				filter = '',
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				const offset = paginationToken ? Number(paginationToken) : 0;
				if (!Number.isSafeInteger(offset) || offset < 0)
					throw new NodeOperationError(this.getNode(), 'Invalid source list position');
				const { data } = await client.graphql(
					`query SuwayomiSourceOptions($offset: Int!, $filter: SourceFilterInput) { sources(first: 50, offset: $offset, filter: $filter) { nodes { ${sourceFields} } totalCount } }`,
					{ offset, filter: filter ? { name: { includesInsensitive: escapeLike(filter) } } : {} },
				);
				const connection = object(data.sources);
				return {
					results: records(connection.nodes).map((s) => ({
						name: String(s.name),
						description: `ID: ${String(s.id)}`,
						value: String(s.id),
					})),
					...(offset + 50 < Number(connection.totalCount)
						? { paginationToken: String(offset + 50) }
						: {}),
				};
			},
		},
	};
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const output: INodeExecutionData[] = [];
		let client: Client | undefined;
		for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
			try {
				const resource = String(this.getNodeParameter('resource', itemIndex));
				const operation = String(this.getNodeParameter('action', itemIndex));
				const param = (name: string, fallback?: unknown) =>
					this.getNodeParameter(name, itemIndex, fallback as never);
				const emit = (value: unknown) =>
					output.push({ json: object(value) as IDataObject, pairedItem: { item: itemIndex } });
				if (!operations[resource]?.some(([, value]) => value === operation))
					throw new NodeOperationError(this.getNode(), 'Unsupported resource or operation', {
						itemIndex,
					});
				const pagination = listActions.includes(operation) ? object(param('pagination', {})) : {};
				const limit =
					pagination.limit === undefined && pagination.page === undefined
						? Infinity
						: positiveId(pagination.limit ?? 50);
				client ??= createClient(this, await this.getCredentials('suwayomiApi'));
				const p = (name: string, fallback?: unknown): unknown => {
					if (name === 'chapterId') {
						const value = this.getNodeParameter(name, itemIndex, fallback as never, {
							extractValue: true,
						});
						try {
							return positiveId(value);
						} catch {
							throw new NodeOperationError(
								this.getNode(),
								'Choose a chapter or enter its positive chapter ID',
								{ itemIndex },
							);
						}
					}
					if (name === 'mangaId') {
						const value = this.getNodeParameter(name, itemIndex, fallback as never, {
							extractValue: true,
						});
						try {
							return positiveId(value);
						} catch {
							throw new NodeOperationError(
								this.getNode(),
								'Select a manga or enter its positive 32-bit ID; 0 is not a valid manga ID',
								{ itemIndex },
							);
						}
					}
					return name === 'sourceId' && resource === 'browse'
						? this.getNodeParameter(name, itemIndex, fallback as never, { extractValue: true })
						: param(name, fallback);
				};
				let results;
				const chapterSelection =
					resource === 'chapters' &&
					(operation === 'exportCbz' || param('chapterSelection', 'single') === 'single')
						? param('chapterId', null)
						: undefined;
				if (
					chapterSelection &&
					typeof chapterSelection === 'object' &&
					'mode' in chapterSelection &&
					chapterSelection.mode === 'list'
				) {
					const chapter = await getChapter(client, positiveId(p('chapterId')));
					if (chapter.mangaId !== p('mangaId'))
						throw new NodeOperationError(
							this.getNode(),
							'The selected chapter belongs to another manga; select the chapter again',
							{ itemIndex },
						);
				}
				if (resource === 'chapters' && operation === 'exportCbz') {
					const item = await exportCbz(client, p, this);
					output.push({ ...item, pairedItem: { item: itemIndex } });
					continue;
				}
				if (resource === 'backup') {
					const contents = object(param('backupContents', {}));
					const flags: Record<string, boolean> = {};
					for (const [, key] of backupFlags) {
						if (contents[key] !== undefined) flags[key] = bool(contents[key]);
					}
					const { stream, fileName } = await client.backup(flags);
					try {
						const binary = await this.helpers.prepareBinaryData(
							stream,
							fileName,
							'application/gzip',
						);
						output.push({
							json: { fileName },
							binary: { data: binary },
							pairedItem: { item: itemIndex },
						});
					} finally {
						stream.destroy();
					}
					continue;
				}
				switch (resource) {
					case 'browse':
						results =
							operation === 'loadSources'
								? await loadSources(client, p, limit)
								: await browseSource(client, operation, p, limit);
						break;
					case 'library':
						results = await libraryAction(client, operation, p, limit);
						break;
					case 'manga':
						results = await mangaAction(client, operation, p, limit);
						break;
					case 'chapters':
						results = await chapterAction(client, operation, p);
						break;
					case 'categories':
						results = await categoryAction(client, operation, p, limit);
						break;
					case 'downloads':
						results = await downloadAction(client, operation, p);
						break;
					default:
						results = await activityAction(client, resource, p, limit);
				}
				for (const result of results) emit(result);
			} catch (error) {
				const failure =
					error instanceof SuwayomiError
						? error
						: new SuwayomiError('Suwayomi operation failed; check the parameters and server logs');
				const nodeError =
					error instanceof NodeOperationError || error instanceof NodeApiError
						? error
						: error instanceof SyntaxError || failure.details.parameterError
							? new NodeOperationError(this.getNode(), failure.message, { itemIndex })
							: new NodeApiError(
									this.getNode(),
									{ message: failure.message, ...failure.details } as never,
									{
										message: failure.message,
										itemIndex,
										...(failure.details.writeOutcome || failure.details.writeUnknown
											? {
													description:
														'Some writes may already have completed. Inspect writeOutcome in the error details before retrying.',
												}
											: {}),
									},
								);
				if (!this.continueOnFail()) throw nodeError;
				output.push({
					json: {
						error: nodeError.message,
						...(failure.details.writeOutcome || failure.details.writeUnknown
							? { details: { writeOutcome: failure.details.writeOutcome } as IDataObject }
							: {}),
					},
					error: nodeError,
					pairedItem: { item: itemIndex },
				});
			}
		}
		return [output];
	}
}
