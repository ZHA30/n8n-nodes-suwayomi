// Focused API contract fixture derived from Suwayomi-Server 4081b05 Kotlin types;
// it is a simulator, not an upstream server or a claim of release compatibility.
const { buildSchema, graphql } = require('graphql');
const { createServer } = require('node:http');
const source = {
	id: '9223372036854775807',
	name: 'Fixture',
	displayName: 'Fixture English',
	lang: 'en',
	supportsLatest: true,
	isConfigurable: false,
	filters: [],
};
const manga = (id = 7) => ({
	id,
	sourceId: source.id,
	title: `Manga ${id}`,
	url: `/manga/${id}`,
	initialized: true,
	genre: [],
	status: 'ONGOING',
	user: { inLibrary: true, inLibraryAt: '1730000000' },
});
const chapter = (id = 11) => ({
	id,
	mangaId: 7,
	name: `Chapter ${id}`,
	url: `/chapter/${id}`,
	chapterNumber: 1.5,
	uploadDate: '1730000000000',
	fetchedAt: '1730000000',
	sourceOrder: 0,
	pageCount: 10,
	user: {
		isRead: false,
		isBookmarked: false,
		lastPageRead: 0,
		lastReadAt: '0',
		isDownloaded: false,
	},
});
const category = {
	id: 2,
	name: 'Reading',
	order: 1,
	default: false,
	isDefaultCategory: false,
	includeInUpdate: 'UNSET',
	includeInDownload: 'UNSET',
};
function makeSchema(legacy = false) {
	const fieldsM = legacy ? 'inLibrary: Boolean! inLibraryAt: LongString!' : 'user: MangaUserType!';
	const fieldsC = legacy
		? 'isRead: Boolean! isBookmarked: Boolean! lastPageRead: Int! lastReadAt: LongString! isDownloaded: Boolean!'
		: 'user: ChapterUserType!';
	return buildSchema(`
 scalar LongString
 scalar Cursor
 type MangaUserType { inLibrary: Boolean! inLibraryAt: LongString! }
 type ChapterUserType { isRead: Boolean! isBookmarked: Boolean! lastPageRead: Int! lastReadAt: LongString! isDownloaded: Boolean! }
 type MangaType { id: Int! sourceId: LongString! title: String! url: String! realUrl: String thumbnailUrl: String initialized: Boolean! author: String artist: String description: String genre: [String!]! status: String! lastFetchedAt: LongString chaptersLastFetchedAt: LongString ${fieldsM} categories: CategoryNodeList! }
 type ChapterType { id: Int! mangaId: Int! url: String! realUrl: String name: String! chapterNumber: Float! uploadDate: LongString! fetchedAt: LongString! scanlator: String sourceOrder: Int! pageCount: Int! ${fieldsC} }
 type SourceType { id: LongString! name: String! displayName: String! lang: String! iconUrl: String supportsLatest: Boolean! isConfigurable: Boolean! filters: [Filter!]! }
 type CategoryType { id: Int! name: String! order: Int! default: Boolean! isDefaultCategory: Boolean! includeInUpdate: String! includeInDownload: String! }
 type DownloadType { state: String! progress: Float! tries: Int! position: Int! ${legacy ? '' : 'errorMessage: String'} chapter: ChapterType! }
 type DownloadStatus { state: String! queue: [DownloadType!]! }
 type PageInfo { hasNextPage: Boolean! endCursor: Cursor }
 type MangaNodeList { nodes: [MangaType!]! totalCount: Int! pageInfo: PageInfo! }
 type ChapterNodeList { nodes: [ChapterType!]! totalCount: Int! pageInfo: PageInfo! }
 type SourceNodeList { nodes: [SourceType!]! totalCount: Int! pageInfo: PageInfo! }
 type CategoryNodeList { nodes: [CategoryType!]! totalCount: Int! pageInfo: PageInfo! }
 input IntFilterInput { equalTo: Int isNull: Boolean }
 input StringFilterInput { includesInsensitive: String }
 input MangaConditionInput { inLibrary: Boolean sourceId: LongString }
 input MangaFilterInput { title: StringFilterInput categoryId: IntFilterInput }
 input ChapterConditionInput { mangaId: Int isRead: Boolean isBookmarked: Boolean isDownloaded: Boolean }
 input ChapterFilterInput { id: IntFilterInput }
 input SourceConditionInput { lang: String }
 input SourceFilterInput { name: StringFilterInput }
 input CategoryConditionInput { id: Int }
 input CategoryFilterInput { id: IntFilterInput }
 type Query {
  manga(id: Int!): MangaType! chapter(id: Int!): ChapterType! source(id: LongString!): SourceType! downloadStatus: DownloadStatus!
  mangas(first: Int, offset: Int, after: Cursor, condition: MangaConditionInput, filter: MangaFilterInput): MangaNodeList!
  chapters(first: Int, offset: Int, after: Cursor, condition: ChapterConditionInput, filter: ChapterFilterInput): ChapterNodeList!
  sources(first: Int, offset: Int, after: Cursor, condition: SourceConditionInput, filter: SourceFilterInput): SourceNodeList!
  categories(first: Int, offset: Int, after: Cursor, condition: CategoryConditionInput, filter: CategoryFilterInput): CategoryNodeList!
 }
 enum TriState { IGNORE INCLUDE EXCLUDE }
 type HeaderFilter { name: String! }
 type SeparatorFilter { name: String! }
 type TextFilter { name: String! default: String! }
 type CheckBoxFilter { name: String! default: Boolean! }
 type SelectFilter { name: String! values: [String!]! default: Int! }
 type TriStateFilter { name: String! default: TriState! }
 type SortSelection { index: Int! ascending: Boolean! }
 type SortFilter { name: String! values: [String!]! default: SortSelection }
 type GroupFilter { name: String! filters: [Filter!]! }
 union Filter = HeaderFilter | SeparatorFilter | TextFilter | CheckBoxFilter | SelectFilter | TriStateFilter | SortFilter | GroupFilter
 input SortSelectionInput { index: Int! ascending: Boolean! }
 input FilterChangeInput { position: Int! textState: String checkBoxState: Boolean selectState: Int triState: TriState sortState: SortSelectionInput groupChange: FilterChangeInput }
 enum FetchSourceMangaType { SEARCH POPULAR LATEST }
 input FetchSourceMangaInput { source: LongString! type: FetchSourceMangaType! page: Int! query: String filters: [FilterChangeInput!] }
 type FetchSourceMangaPayload { mangas: [MangaType!]! hasNextPage: Boolean! }
 input LoginInput { username: String! password: String! }
 type LoginPayload { accessToken: String! refreshToken: String! }
 input RefreshTokenInput { refreshToken: String! }
 type RefreshTokenPayload { accessToken: String! }
 input UpdateMangaPatchInput { inLibrary: Boolean }
 input UpdateMangaInput { id: Int! patch: UpdateMangaPatchInput! }
 type UpdateMangaPayload { manga: MangaType! }
 input UpdateMangaCategoriesPatchInput { clearCategories: Boolean addToCategories: [Int!] removeFromCategories: [Int!] }
 input UpdateMangaCategoriesInput { id: Int! patch: UpdateMangaCategoriesPatchInput! }
 input UpdateChapterPatchInput { isRead: Boolean isBookmarked: Boolean lastPageRead: Int }
 input UpdateChapterInput { id: Int! patch: UpdateChapterPatchInput! }
 type UpdateChapterPayload { chapter: ChapterType! }
 input FetchMangaAndChaptersInput { id: Int! fetchManga: Boolean! fetchChapters: Boolean! }
 type FetchMangaAndChaptersPayload { manga: MangaType! chapters: [ChapterType!]! }
 input EnqueueChapterDownloadInput { id: Int! }
 input DequeueChapterDownloadInput { id: Int! }
 input DeleteDownloadedChapterInput { id: Int! }
 type DownloadPayload { downloadStatus: DownloadStatus! }
 type DeleteDownloadedChapterPayload { chapters: ChapterType! }
 input CreateCategoryInput { name: String! order: Int default: Boolean }
 type CreateCategoryPayload { category: CategoryType! }
 type Mutation {
  login(input: LoginInput!): LoginPayload! refreshToken(input: RefreshTokenInput!): RefreshTokenPayload!
  fetchSourceManga(input: FetchSourceMangaInput!): FetchSourceMangaPayload
  updateManga(input: UpdateMangaInput!): UpdateMangaPayload
  updateChapter(input: UpdateChapterInput!): UpdateChapterPayload
  updateMangaCategories(input: UpdateMangaCategoriesInput!): UpdateMangaPayload
  fetchMangaAndChapters(input: FetchMangaAndChaptersInput!): FetchMangaAndChaptersPayload
  enqueueChapterDownload(input: EnqueueChapterDownloadInput!): DownloadPayload
  dequeueChapterDownload(input: DequeueChapterDownloadInput!): DownloadPayload
  deleteDownloadedChapter(input: DeleteDownloadedChapterInput!): DeleteDownloadedChapterPayload
  createCategory(input: CreateCategoryInput!): CreateCategoryPayload
 }
 `);
}
function connection(nodes) {
	return {
		nodes,
		totalCount: nodes.length,
		pageInfo: { hasNextPage: false, endCursor: nodes.length ? String(nodes.at(-1).id) : null },
	};
}
function fixture({ legacy = false, overrides = {} } = {}) {
	const calls = [];
	const schema = makeSchema(legacy);
	const transform = (record) => (legacy ? { ...record, ...record.user } : record);
	const queue = { state: 'STOPPED', queue: [] };
	const roots = {
		manga: ({ id }) => transform(manga(id)),
		chapter: ({ id }) => transform(chapter(id)),
		source: () => source,
		mangas: () => connection([transform(manga())]),
		chapters: () => connection([transform(chapter())]),
		sources: () => connection([source]),
		categories: () => connection([category]),
		downloadStatus: () => queue,
		login: () => ({ accessToken: token(), refreshToken: 'fixture-refresh-token' }),
		refreshToken: () => ({ accessToken: token() }),
		fetchSourceManga: () => ({ mangas: [transform(manga())], hasNextPage: false }),
		updateManga: ({ input }) => ({
			manga: transform({ ...manga(input.id), user: { ...manga().user, ...input.patch } }),
		}),
		updateChapter: ({ input }) => ({
			chapter: transform({ ...chapter(input.id), user: { ...chapter().user, ...input.patch } }),
		}),
		updateMangaCategories: () => ({
			manga: { ...transform(manga()), categories: connection([category]) },
		}),
		fetchMangaAndChapters: () => ({ manga: transform(manga()), chapters: [transform(chapter())] }),
		enqueueChapterDownload: () => ({ downloadStatus: queue }),
		dequeueChapterDownload: () => ({ downloadStatus: queue }),
		deleteDownloadedChapter: () => ({ chapters: transform(chapter()) }),
		createCategory: ({ input }) => ({ category: { ...category, ...input } }),
		...overrides,
	};
	return {
		calls,
		schema,
		roots,
		request: async (options) => {
			calls.push(options);
			return graphql({
				schema,
				source: options.body.query,
				variableValues: options.body.variables,
				rootValue: roots,
			});
		},
	};
}
function token(seconds = 600) {
	return `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + seconds })).toString('base64url')}.fixture`;
}
async function serveFixture(port = 0) {
	const api = fixture();
	const server = createServer(async (req, res) => {
		if (req.url !== '/api/graphql' || req.method !== 'POST') {
			res.writeHead(404);
			res.end();
			return;
		}
		let body = '';
		for await (const chunk of req) body += chunk;
		const response = await api.request({ body: JSON.parse(body), headers: req.headers });
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify(response));
	});
	await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
	return { server, api, port: server.address().port };
}
module.exports = { fixture, connection, manga, chapter, source, category, token, serveFixture };
if (require.main === module)
	serveFixture(Number(process.argv[2] || 45679)).then(({ port }) =>
		console.log(`Suwayomi API simulator: http://127.0.0.1:${port}`),
	);
