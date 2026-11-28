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
import { properties } from './properties';
import { categoryFields, getFilters, list, search, sourceFields } from './pagination';
import {
	Client,
	normalizeChapter,
	normalizeManga,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	bool,
	type Credentials,
	type RecordData,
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
function escapeLike(value: unknown): string {
	return String(value).replace(/[\\%_]/g, '\\$&');
}
export class Suwayomi implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Suwayomi',
		name: 'suwayomi',
		icon: { light: 'file:suwayomi-official.svg', dark: 'file:suwayomi-official.svg' },
		group: ['input', 'output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage Suwayomi manga, chapters, sources, categories, and download requests',
		defaults: { name: 'Suwayomi' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'suwayomiApi', required: true, testedBy: 'testSuwayomi' }],
		properties,
		codex: {
			categories: ['Miscellaneous'],
			alias: ['Tachidesk', 'Manga'],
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
			async getCategories(this: ILoadOptionsFunctions) {
				const client = createClient(this, await this.getCredentials('suwayomiApi'));
				return (await list(client, 'categories', 'Category', categoryFields, Infinity)).map(
					(c) => ({
						name: String(c.name),
						value: Number(c.id),
						description: c.isDefaultCategory
							? 'Built-in category for uncategorized manga'
							: `ID: ${String(c.id)}`,
					}),
				);
			},
		},
		listSearch: {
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
						name: `${String(s.displayName)} (${String(s.lang)})`,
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
				const operation = String(this.getNodeParameter('operation', itemIndex));
				const param = (name: string, fallback?: unknown) =>
					this.getNodeParameter(name, itemIndex, fallback as never);
				const emit = (value: unknown) =>
					output.push({ json: object(value) as IDataObject, pairedItem: { item: itemIndex } });
				const listOperation = ['getMany', 'getLibrary', 'search'].includes(operation);
				const limit = listOperation
					? param('returnAll')
						? Infinity
						: positiveId(param('limit'))
					: 1;
				client ??= createClient(this, await this.getCredentials('suwayomiApi'));
				await client.initialize();
				if (resource === 'source') {
					if (operation === 'getFilters') {
						const id = sourceId(
							this.getNodeParameter('sourceId', itemIndex, undefined, { extractValue: true }),
						);
						emit({ sourceId: id, filters: await getFilters(client, id) });
					} else if (operation === 'getMany') {
						const filters = object(param('filters', {}));
						for (const s of await list(
							client,
							'sources',
							'Source',
							sourceFields,
							limit,
							filters.language ? { lang: String(filters.language) } : {},
							filters.name ? { name: { includesInsensitive: escapeLike(filters.name) } } : {},
						))
							emit(s);
					} else
						throw new NodeOperationError(this.getNode(), 'Unsupported source operation', {
							itemIndex,
						});
				} else if (resource === 'manga') {
					if (operation === 'search') {
						const id = this.getNodeParameter('sourceId', itemIndex, undefined, {
							extractValue: true,
						});
						for (const m of await search(
							client,
							id,
							param('browseType'),
							param('query', ''),
							object(param('searchOptions', {})),
							limit,
						))
							emit(normalizeManga(m));
					} else if (operation === 'getLibrary') {
						const filters = object(param('filters', {}));
						const condition: RecordData = { inLibrary: true };
						if (filters.sourceId != null && filters.sourceId !== '')
							condition.sourceId = sourceId(filters.sourceId);
						const filter: RecordData = {};
						if (filters.title) filter.title = { includesInsensitive: escapeLike(filters.title) };
						if (filters.categoryId != null && filters.categoryId !== '') {
							const id =
								typeof filters.categoryId === 'string' && /^\d+$/.test(filters.categoryId)
									? Number(filters.categoryId)
									: filters.categoryId;
							if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 2147483647)
								throw new NodeOperationError(
									this.getNode(),
									'Category ID must be a nonnegative 32-bit integer',
									{ itemIndex },
								);
							// Older servers expose the built-in category as 0; newer servers give it a row ID.
							const categories =
								id === 0
									? []
									: await list(client, 'categories', 'Category', 'id isDefaultCategory', 1, { id });
							const isDefault =
								id === 0 ||
								categories.some(
									(category) => category.id === id && category.isDefaultCategory === true,
								);
							// The default category has no CategoryManga relation; match WebUI's null filter.
							filter.categoryId = isDefault ? { isNull: true } : { equalTo: id };
						}
						for (const m of await list(
							client,
							'mangas',
							'Manga',
							client.mangaFields(),
							limit,
							condition,
							filter,
						))
							emit(normalizeManga(m));
					} else {
						const id = positiveId(param('mangaId'));
						if (operation === 'get') {
							const { data } = await client.graphql(
								`query SuwayomiManga($id: Int!) { manga(id: $id) { ${client.mangaFields()} } }`,
								{ id },
							);
							emit(normalizeManga(object(data.manga)));
						} else if (operation === 'addToLibrary' || operation === 'removeFromLibrary') {
							const data = await client.mutate(
								'updateManga',
								{ id, patch: { inLibrary: operation === 'addToLibrary' } },
								`manga { ${client.mangaFields()} }`,
							);
							emit(normalizeManga(object(data.manga)));
						} else if (operation === 'refresh') {
							const scope = param('refreshScope');
							if (!['both', 'manga', 'chapters'].includes(String(scope)))
								throw new NodeOperationError(this.getNode(), 'Select a valid refresh scope', {
									itemIndex,
								});
							const { data, errors } = await client.graphql(
								`mutation SuwayomiRefresh($input: FetchMangaAndChaptersInput!) { fetchMangaAndChapters(input: $input) { manga { ${client.mangaFields()} } chapters { ${client.chapterFields()} } } }`,
								{
									input: { id, fetchManga: scope !== 'chapters', fetchChapters: scope !== 'manga' },
								},
								true,
							);
							if (!data.fetchMangaAndChapters && errors.length)
								throw new NodeApiError(
									this.getNode(),
									{ message: String(errors[0].message) },
									{ itemIndex },
								);
							const result = object(data.fetchMangaAndChapters);
							if (errors.length && !result.manga)
								throw new NodeApiError(
									this.getNode(),
									{ message: String(errors[0].message) },
									{ itemIndex },
								);
							emit({
								status: errors.length ? 'partial' : 'success',
								manga: normalizeManga(object(result.manga)),
								chapters: records(result.chapters).map(normalizeChapter),
								errors,
							});
						} else if (operation === 'setCategories') {
							const mode = String(param('categoryMode'));
							if (!['add', 'remove', 'replace', 'clear'].includes(mode))
								throw new NodeOperationError(this.getNode(), 'Select a category mode', {
									itemIndex,
								});
							const values = mode === 'clear' ? [] : param('categoryIds');
							if (!Array.isArray(values) || (mode !== 'clear' && !values.length))
								throw new NodeOperationError(
									this.getNode(),
									'Select at least one category, or use Clear',
									{ itemIndex },
								);
							const ids = [...new Set(values.map(positiveId))];
							if (ids.length) {
								const categories = await list(
									client,
									'categories',
									'Category',
									categoryFields,
									Infinity,
								);
								for (const categoryId of ids) {
									const target = categories.find((c) => c.id === categoryId);
									if (!target || target.isDefaultCategory)
										throw new NodeOperationError(
											this.getNode(),
											'Choose existing categories owned by this account; use Clear to return a manga to the built-in category',
											{ itemIndex },
										);
								}
							}
							const patch = {
								...(mode === 'clear' || mode === 'replace' ? { clearCategories: true } : {}),
								...(mode === 'remove'
									? { removeFromCategories: ids }
									: mode !== 'clear'
										? { addToCategories: ids }
										: {}),
							};
							const data = await client.mutate(
								'updateMangaCategories',
								{ id, patch },
								`manga { ${client.mangaFields()} categories { nodes { ${categoryFields} } } }`,
							);
							emit(normalizeManga(object(data.manga)));
						} else
							throw new NodeOperationError(this.getNode(), 'Unsupported manga operation', {
								itemIndex,
							});
					}
				} else if (resource === 'chapter') {
					if (operation === 'getMany') {
						const condition: RecordData = { mangaId: positiveId(param('mangaId')) };
						const filters = object(param('filters', {}));
						for (const key of ['isRead', 'isBookmarked', 'isDownloaded'])
							if (filters[key] !== undefined) condition[key] = bool(filters[key]);
						for (const c of await list(
							client,
							'chapters',
							'Chapter',
							client.chapterFields(),
							limit,
							condition,
						))
							emit(normalizeChapter(c));
					} else {
						const id = positiveId(param('chapterId'));
						if (operation === 'get') {
							const { data } = await client.graphql(
								`query SuwayomiChapter($id: Int!) { chapter(id: $id) { ${client.chapterFields()} } }`,
								{ id },
							);
							emit(normalizeChapter(object(data.chapter)));
						} else if (operation === 'update') {
							const fields = object(param('updateFields', {}));
							const patch: RecordData = {};
							for (const key of ['isRead', 'isBookmarked'])
								if (fields[key] !== undefined) patch[key] = bool(fields[key]);
							if (fields.lastPageRead !== undefined) {
								const page = Number(fields.lastPageRead);
								if (!Number.isInteger(page) || page < 0 || page > 2147483647)
									throw new NodeOperationError(
										this.getNode(),
										'Last Page Read must be a nonnegative 32-bit integer',
										{ itemIndex },
									);
								patch.lastPageRead = page;
							}
							if (!Object.keys(patch).length)
								throw new NodeOperationError(this.getNode(), 'Add at least one Update Field', {
									itemIndex,
								});
							const data = await client.mutate(
								'updateChapter',
								{ id, patch },
								`chapter { ${client.chapterFields()} }`,
							);
							emit(normalizeChapter(object(data.chapter)));
						} else if (operation === 'enqueueDownload' || operation === 'dequeueDownload') {
							// The server silently skips stale IDs when enqueueing, so verify the target first.
							await client.graphql(
								'query SuwayomiDownloadTarget($id: Int!) { chapter(id: $id) { id } }',
								{ id },
							);
							const data = await client.mutate(
								operation === 'enqueueDownload'
									? 'enqueueChapterDownload'
									: 'dequeueChapterDownload',
								{ id },
								`downloadStatus { state queue { ${client.downloadFields()} } }`,
							);
							const { data: chapterData } = await client.graphql(
								`query SuwayomiDownloadResult($id: Int!) { chapter(id: $id) { ${client.chapterFields()} } }`,
								{ id },
							);
							emit({
								status: 'processed',
								chapter: normalizeChapter(object(chapterData.chapter)),
								downloadStatus: object(data.downloadStatus),
							});
						} else if (operation === 'deleteDownload') {
							// The singular API unusually names its one ChapterType result "chapters".
							const data = await client.mutate(
								'deleteDownloadedChapter',
								{ id },
								`chapters { ${client.chapterFields()} }`,
							);
							emit(normalizeChapter(object(data.chapters)));
						} else
							throw new NodeOperationError(this.getNode(), 'Unsupported chapter operation', {
								itemIndex,
							});
					}
				} else if (resource === 'category') {
					if (operation === 'getMany')
						for (const c of await list(client, 'categories', 'Category', categoryFields, limit))
							emit(c);
					else if (operation === 'create') {
						const name = String(param('name')).trim();
						if (!name)
							throw new NodeOperationError(this.getNode(), 'Enter a category name', { itemIndex });
						const fields = object(param('categoryFields', {}));
						const data = await client.mutate(
							'createCategory',
							{
								name,
								...(fields.default !== undefined ? { default: bool(fields.default) } : {}),
								...(fields.order !== undefined ? { order: positiveId(fields.order) } : {}),
							},
							`category { ${categoryFields} }`,
						);
						emit(data.category);
					} else
						throw new NodeOperationError(this.getNode(), 'Unsupported category operation', {
							itemIndex,
						});
				} else if (resource === 'download' && operation === 'getQueue') {
					const { data } = await client.graphql(
						`query SuwayomiQueue { downloadStatus { state queue { ${client.downloadFields()} } } }`,
					);
					emit(object(data.downloadStatus));
				} else
					throw new NodeOperationError(this.getNode(), 'Unsupported resource or operation', {
						itemIndex,
					});
			} catch (error) {
				const failure =
					error instanceof SuwayomiError
						? error
						: new SuwayomiError(
								error instanceof SyntaxError
									? 'Enter valid JSON for Filter Changes'
									: 'Suwayomi operation failed; check the parameters and server logs',
							);
				const nodeError =
					error instanceof NodeOperationError || error instanceof NodeApiError
						? error
						: error instanceof SyntaxError
							? new NodeOperationError(this.getNode(), failure.message, { itemIndex })
							: new NodeApiError(
									this.getNode(),
									{ message: failure.message, ...failure.details } as never,
									{ message: failure.message, itemIndex },
								);
				if (!this.continueOnFail()) throw nodeError;
				output.push({
					json: { error: nodeError.message },
					error: nodeError,
					pairedItem: { item: itemIndex },
				});
			}
		}
		return [output];
	}
}
