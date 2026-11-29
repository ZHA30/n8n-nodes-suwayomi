// Focused simulator derived from Suwayomi-Server 4081b05 Kotlin contracts.
// This is not an upstream schema or a claim of live-server compatibility.
const { buildSchema, graphql } = require('graphql');
const { createServer } = require('node:http');
const source = {
	id: '9223372036854775807',
	name: 'Fixture',
	displayName: 'Fixture English',
	lang: 'en',
	supportsLatest: true,
	isConfigurable: false,
	contentWarning: 'SAFE',
	filters: [],
};
const category = {
	id: 2,
	name: 'Reading',
	order: 1,
	default: true,
	isDefaultCategory: false,
	includeInUpdate: 'UNSET',
	includeInDownload: 'UNSET',
};
const defaultCategory = {
	...category,
	id: 4,
	name: 'Default',
	order: 0,
	default: false,
	isDefaultCategory: true,
};
const manga = (id = 7) => ({
	id,
	sourceId: source.id,
	title: `Manga ${id}`,
	url: `/manga/${id}`,
	initialized: true,
	genre: [],
	status: 'ONGOING',
	lastFetchedAt: '1730000000',
	chaptersLastFetchedAt: '1730000000',
	user: {
		inLibrary: true,
		inLibraryAt: '1730000000',
		downloadCount: 0,
		unreadCount: 2,
		bookmarkCount: 0,
		lastReadChapter: null,
		firstUnreadChapter: null,
		latestReadChapter: null,
	},
	chapters: { totalCount: 2 },
	hasDuplicateChapters: false,
	latestUploadedChapter: null,
	latestFetchedChapter: null,
	categories: connection([category]),
});
const chapter = (id = 11) => ({
	id,
	mangaId: 7,
	name: `Chapter ${id}`,
	url: `/chapter/${id}`,
	chapterNumber: id - 10,
	uploadDate: '1730000000',
	fetchedAt: '1730000000',
	sourceOrder: id,
	pageCount: 10,
	scanlator: null,
	user: {
		isRead: false,
		isBookmarked: false,
		lastPageRead: 0,
		lastReadAt: '0',
		isDownloaded: false,
	},
	manga: { id: 7, title: 'Manga 7', sourceId: source.id },
});
function makeSchema() {
	const types = ['Manga', 'Chapter', 'Source', 'Category'];
	const plural = {
		Manga: 'mangas',
		Chapter: 'chapters',
		Source: 'sources',
		Category: 'categories',
	};
	const queryFields = types
		.map(
			(t) =>
				`${plural[t]}(first:Int,offset:Int,after:Cursor,condition:${t}ConditionInput,filter:${t}FilterInput,order:[${t}OrderInput!]):${t}NodeList!`,
		)
		.join('\n');
	const schema = `
scalar LongString
scalar Cursor
enum SortOrder { ASC DESC }
enum MangaOrderBy { ID TITLE IN_LIBRARY_AT LAST_FETCHED_AT }
enum ChapterOrderBy { ID SOURCE_ORDER NAME UPLOAD_DATE CHAPTER_NUMBER LAST_READ_AT FETCHED_AT }
enum CategoryOrderBy { ID ORDER NAME }
enum SourceOrderBy { ID NAME LANG }
enum MangaStatus { UNKNOWN ONGOING COMPLETED LICENSED PUBLISHING_FINISHED CANCELLED ON_HIATUS }
enum ContentWarning { SAFE MIXED NSFW }
enum IncludeOrExclude { UNSET INCLUDE EXCLUDE }
type MangaUserType { inLibrary:Boolean! inLibraryAt:LongString! downloadCount:Int! unreadCount:Int! bookmarkCount:Int! lastReadChapter:ChapterType firstUnreadChapter:ChapterType latestReadChapter:ChapterType }
type ChapterUserType { isRead:Boolean! isBookmarked:Boolean! lastPageRead:Int! lastReadAt:LongString! isDownloaded:Boolean! }
type MangaType { id:Int! sourceId:LongString! title:String! url:String! realUrl:String thumbnailUrl:String initialized:Boolean! author:String artist:String description:String genre:[String!]! status:MangaStatus! lastFetchedAt:LongString chaptersLastFetchedAt:LongString user:MangaUserType! categories:CategoryNodeList! chapters:ChapterNodeList! hasDuplicateChapters:Boolean! latestUploadedChapter:ChapterType latestFetchedChapter:ChapterType }
type ChapterType { id:Int! mangaId:Int! url:String! realUrl:String name:String! chapterNumber:Float! uploadDate:LongString! fetchedAt:LongString! scanlator:String sourceOrder:Int! pageCount:Int! user:ChapterUserType! manga:MangaType! }
type SourceType { id:LongString! name:String! displayName:String! lang:String! homeUrl:String iconUrl:String supportsLatest:Boolean! isConfigurable:Boolean! contentWarning:ContentWarning! filters:[Filter!]! }
type CategoryType { id:Int! name:String! order:Int! default:Boolean! isDefaultCategory:Boolean! includeInUpdate:IncludeOrExclude! includeInDownload:IncludeOrExclude! }
type DownloadType { state:String! progress:Float! tries:Int! position:Int! errorMessage:String chapter:ChapterType! manga:MangaType! }
type DownloadStatus { state:String! queue:[DownloadType!]! }
type PageInfo { hasNextPage:Boolean! endCursor:Cursor }
input IntFilterInput { equalTo:Int in:[Int!] isNull:Boolean greaterThanOrEqualTo:Int lessThan:Int }
input LongFilterInput { equalTo:LongString in:[LongString!] notEqualToAll:[LongString!] isNull:Boolean greaterThanOrEqualTo:LongString lessThan:LongString }
input DoubleFilterInput { greaterThanOrEqualTo:Float lessThanOrEqualTo:Float }
input BooleanFilterInput { equalTo:Boolean }
input StringFilterInput { equalTo:String includesInsensitive:String notIn:[String!] isNull:Boolean }
input MangaStatusFilterInput { equalTo:MangaStatus }
input ContentWarningFilterInput { equalTo:ContentWarning }
input MangaConditionInput { id:Int inLibrary:Boolean sourceId:LongString }
input MangaFilterInput { id:IntFilterInput inLibrary:BooleanFilterInput sourceId:LongFilterInput status:MangaStatusFilterInput title:StringFilterInput categoryId:IntFilterInput }
input ChapterConditionInput { mangaId:Int isRead:Boolean isBookmarked:Boolean isDownloaded:Boolean }
input ChapterFilterInput { name:StringFilterInput id:IntFilterInput mangaId:IntFilterInput isRead:BooleanFilterInput isBookmarked:BooleanFilterInput isDownloaded:BooleanFilterInput inLibrary:BooleanFilterInput fetchedAt:LongFilterInput lastReadAt:LongFilterInput chapterNumber:DoubleFilterInput scanlator:StringFilterInput or:[ChapterFilterInput!] }
input SourceConditionInput { lang:String }
input SourceFilterInput { name:StringFilterInput lang:StringFilterInput contentWarning:ContentWarningFilterInput }
input CategoryConditionInput { id:Int }
input CategoryFilterInput { id:IntFilterInput }
type UpdaterJobsInfoType { isRunning:Boolean! totalJobs:Int! finishedJobs:Int! skippedCategoriesCount:Int! skippedMangasCount:Int! }
type CategoryUpdateType { status:String! category:CategoryType! }
type MangaUpdateType { status:String! manga:MangaType! }
type LibraryUpdateStatus { jobsInfo:UpdaterJobsInfoType! categoryUpdates:[CategoryUpdateType!]! mangaUpdates:[MangaUpdateType!]! }
type LastUpdateTimestampPayload { timestamp:LongString! }
type GlobalMetaType { value:String! }
input MetaConditionInput { key:String }
type GlobalMetaNodeList { nodes:[GlobalMetaType!]! }
type Query {
meta(key:String!):GlobalMetaType!
metas(first:Int,condition:MetaConditionInput):GlobalMetaNodeList!
manga(id:Int!):MangaType! chapter(id:Int!):ChapterType! source(id:LongString!):SourceType! downloadStatus:DownloadStatus! libraryUpdateStatus:LibraryUpdateStatus! lastUpdateTimestamp:LastUpdateTimestampPayload!
${queryFields}
}
enum TriState { IGNORE INCLUDE EXCLUDE }
type HeaderFilter { name:String! }
type SeparatorFilter { name:String! }
type TextFilter { name:String! default:String! }
type CheckBoxFilter { name:String! default:Boolean! }
type SelectFilter { name:String! values:[String!]! default:Int! }
type TriStateFilter { name:String! default:TriState! }
type SortSelection { index:Int! ascending:Boolean! }
type SortFilter { name:String! values:[String!]! default:SortSelection }
type GroupFilter { name:String! filters:[Filter!]! }
union Filter = HeaderFilter | SeparatorFilter | TextFilter | CheckBoxFilter | SelectFilter | TriStateFilter | SortFilter | GroupFilter
input SortSelectionInput { index:Int! ascending:Boolean! }
input FilterChangeInput { position:Int! textState:String checkBoxState:Boolean selectState:Int triState:TriState sortState:SortSelectionInput groupChange:FilterChangeInput }
enum FetchSourceMangaType { SEARCH POPULAR LATEST }
input FetchSourceMangaInput { source:LongString! type:FetchSourceMangaType! page:Int! query:String filters:[FilterChangeInput!] }
type FetchSourceMangaPayload { mangas:[MangaType!]! hasNextPage:Boolean! }
input LoginInput { username:String! password:String! }
type LoginPayload { accessToken:String! refreshToken:String! }
input RefreshTokenInput { refreshToken:String! }
type RefreshTokenPayload { accessToken:String! }
input UpdateMangaPatchInput { inLibrary:Boolean }
input UpdateMangaInput { id:Int! patch:UpdateMangaPatchInput! }
type UpdateMangaPayload { manga:MangaType! }
input UpdateMangaCategoriesPatchInput { clearCategories:Boolean addToCategories:[Int!] removeFromCategories:[Int!] }
input UpdateMangaCategoriesInput { id:Int! patch:UpdateMangaCategoriesPatchInput! }
input UpdateChapterPatchInput { isRead:Boolean isBookmarked:Boolean lastPageRead:Int }
input UpdateChapterInput { id:Int! patch:UpdateChapterPatchInput! }
input UpdateChaptersInput { ids:[Int!]! patch:UpdateChapterPatchInput! }
type UpdateChapterPayload { chapter:ChapterType! }
type UpdateChaptersPayload { chapters:[ChapterType!]! }
input FetchMangaAndChaptersInput { id:Int! fetchManga:Boolean! fetchChapters:Boolean! }
type FetchMangaAndChaptersPayload { manga:MangaType! chapters:[ChapterType!]! }
input CreateCategoryInput { name:String! order:Int default:Boolean includeInUpdate:IncludeOrExclude includeInDownload:IncludeOrExclude }
input UpdateCategoryPatchInput { name:String default:Boolean includeInUpdate:IncludeOrExclude includeInDownload:IncludeOrExclude }
input UpdateCategoryInput { id:Int! patch:UpdateCategoryPatchInput! }
input UpdateCategoryOrderInput { id:Int! position:Int! }
input DeleteCategoryInput { categoryId:Int! }
type CategoryPayload { category:CategoryType! }
type DeleteCategoryPayload { category:CategoryType mangas:[MangaType!]! }
type CategoryOrderPayload { categories:[CategoryType!]! }
input UpdateLibraryInput { categories:[Int!] }
type UpdateLibraryPayload { updateStatus:LibraryUpdateStatus! }
input UpdateStopInput { clientMutationId:String }
type UpdateStopPayload { clientMutationId:String }
type DownloadPayload { downloadStatus:DownloadStatus! }
input ReorderChapterDownloadInput { chapterId:Int! to:Int! }
${['Start', 'Stop', 'Clear'].map((t) => `input ${t}DownloaderInput { clientMutationId:String }`).join('\n')}
${['EnqueueChapterDownload', 'DequeueChapterDownload', 'DeleteDownloadedChapter'].map((t) => `input ${t}Input { id:Int! }\ninput ${t}sInput { ids:[Int!]! }`).join('\n')}
type DeleteDownloadedChapterPayload { chapters:ChapterType! }
type DeleteDownloadedChaptersPayload { chapters:[ChapterType!]! }
input PartialBackupFlagsInput {
includeCategories:Boolean includeChapters:Boolean includeClientData:Boolean includeHistory:Boolean
includeManga:Boolean includeServerSettings:Boolean includeTracking:Boolean
}
input CreateBackupInput { clientMutationId:String flags:PartialBackupFlagsInput }
type CreateBackupPayload { url:String! }
type Mutation {
createBackup(input:CreateBackupInput):CreateBackupPayload!
login(input:LoginInput!):LoginPayload! refreshToken(input:RefreshTokenInput!):RefreshTokenPayload!
fetchSourceManga(input:FetchSourceMangaInput!):FetchSourceMangaPayload
updateManga(input:UpdateMangaInput!):UpdateMangaPayload
updateChapter(input:UpdateChapterInput!):UpdateChapterPayload
updateChapters(input:UpdateChaptersInput!):UpdateChaptersPayload
updateMangaCategories(input:UpdateMangaCategoriesInput!):UpdateMangaPayload
fetchMangaAndChapters(input:FetchMangaAndChaptersInput!):FetchMangaAndChaptersPayload
createCategory(input:CreateCategoryInput!):CategoryPayload
updateCategory(input:UpdateCategoryInput!):CategoryPayload
deleteCategory(input:DeleteCategoryInput!):DeleteCategoryPayload
updateCategoryOrder(input:UpdateCategoryOrderInput!):CategoryOrderPayload
updateLibrary(input:UpdateLibraryInput!):UpdateLibraryPayload
updateStop(input:UpdateStopInput!):UpdateStopPayload
reorderChapterDownload(input:ReorderChapterDownloadInput!):DownloadPayload
${['start', 'stop', 'clear'].map((t) => `${t}Downloader(input:${t[0].toUpperCase() + t.slice(1)}DownloaderInput!):DownloadPayload`).join('\n')}
${['enqueueChapterDownload', 'dequeueChapterDownload'].flatMap((t) => [`${t}(input:${t[0].toUpperCase() + t.slice(1)}Input!):DownloadPayload`, `${t}s(input:${t[0].toUpperCase() + t.slice(1)}sInput!):DownloadPayload`]).join('\n')}
deleteDownloadedChapter(input:DeleteDownloadedChapterInput!):DeleteDownloadedChapterPayload
deleteDownloadedChapters(input:DeleteDownloadedChaptersInput!):DeleteDownloadedChaptersPayload
}
`;
	return buildSchema(
		schema +
			types
				.map(
					(t) =>
						`\ntype ${t}NodeList { nodes:[${t}Type!]! totalCount:Int! pageInfo:PageInfo! }\ninput ${t}OrderInput { by:${t}OrderBy! byType:SortOrder }`,
				)
				.join(''),
	);
}
function connection(nodes) {
	return {
		nodes,
		totalCount: nodes.length,
		pageInfo: { hasNextPage: false, endCursor: nodes.length ? String(nodes.at(-1).id) : null },
	};
}
function compare(a, b) {
	if (a == null) a = 0;
	if (b == null) b = 0;
	return a < b ? -1 : a > b ? 1 : 0;
}
const fieldMap = {
	SOURCE_ORDER: 'sourceOrder',
	CHAPTER_NUMBER: 'chapterNumber',
	UPLOAD_DATE: 'uploadDate',
	FETCHED_AT: 'fetchedAt',
	LAST_READ_AT: 'lastReadAt',
	IN_LIBRARY_AT: 'inLibraryAt',
	LAST_FETCHED_AT: 'lastFetchedAt',
};
function read(record, key) {
	return record[key] ?? record.user?.[key];
}
function matches(record, filter = {}) {
	return Object.entries(filter).every(([key, value]) => {
		if (key === 'or') return value.some((f) => matches(record, f));
		let actual = read(record, key);
		if (key === 'inLibrary' && actual === undefined) actual = record.manga?.user?.inLibrary ?? true;
		if (key === 'categoryId') {
			const ids =
				record.categories?.nodes.filter((c) => !c.isDefaultCategory).map((c) => c.id) ?? [];
			return value.isNull ? !ids.length : ids.includes(value.equalTo);
		}
		if (!value || typeof value !== 'object') return actual === value;
		return Object.entries(value).every(([op, wanted]) => {
			if (op === 'equalTo') return actual === wanted;
			if (op === 'isNull') return (actual == null) === wanted;
			if (op === 'in') return wanted.includes(actual);
			if (op === 'notIn' || op === 'notEqualToAll') return !wanted.includes(actual);
			if (op === 'greaterThanOrEqualTo') return Number(actual) >= Number(wanted);
			if (op === 'lessThanOrEqualTo') return Number(actual) <= Number(wanted);
			if (op === 'lessThan') return Number(actual) < Number(wanted);
			if (op === 'includesInsensitive')
				return String(actual ?? '')
					.toLowerCase()
					.includes(wanted.replace(/\\([\\%_])/g, '$1').toLowerCase());
			throw Error(`Unhandled fixture filter ${op}`);
		});
	});
}
function page(nodes, args = {}) {
	const orders = args.order?.length ? args.order : [{ by: 'ID', byType: 'ASC' }];
	const sorted = nodes
		.filter((n) => matches(n, args.condition) && matches(n, args.filter))
		.sort((a, b) => {
			for (const o of [...orders, { by: 'ID', byType: 'ASC' }]) {
				const key = fieldMap[o.by] ?? o.by.toLowerCase();
				const c = compare(read(a, key), read(b, key));
				if (c) return c * (o.byType === 'DESC' ? -1 : 1);
			}
			return 0;
		});
	let remaining = sorted;
	if (args.after) {
		const c = JSON.parse(Buffer.from(args.after, 'base64url').toString());
		const o = orders[0];
		const key = fieldMap[o.by] ?? o.by.toLowerCase();
		remaining = sorted.filter(
			(n) =>
				(compare(read(n, key), c.value) || compare(n.id, c.id)) * (o.byType === 'DESC' ? -1 : 1) >
				0,
		);
	}
	const result = remaining.slice(
		args.offset ?? 0,
		(args.offset ?? 0) + (args.first ?? remaining.length),
	);
	const last = result.at(-1);
	const key = fieldMap[orders[0].by] ?? orders[0].by.toLowerCase();
	return {
		nodes: result,
		totalCount: sorted.length,
		pageInfo: {
			hasNextPage: last ? last.id !== sorted.at(-1)?.id : false,
			endCursor: last
				? Buffer.from(JSON.stringify({ id: last.id, value: read(last, key) })).toString('base64url')
				: null,
		},
	};
}
function fixture({
	overrides = {},
	mangas = [manga()],
	chapters = [chapter(11), chapter(12)],
	categoryList = [defaultCategory, category],
	downloads = [],
} = {}) {
	categoryList = structuredClone(categoryList);
	const calls = [];
	const schema = makeSchema();
	const storedMangas = new Map(mangas.map((m) => [m.id, structuredClone(m)]));
	const storedChapters = new Map(chapters.map((c) => [c.id, structuredClone(c)]));
	const queue = { state: 'STOPPED', queue: structuredClone(downloads) };
	const update = {
		jobsInfo: {
			isRunning: false,
			totalJobs: 0,
			finishedJobs: 0,
			skippedCategoriesCount: 0,
			skippedMangasCount: 0,
		},
		categoryUpdates: [],
		mangaUpdates: [],
	};
	const getManga = (id) => {
		const m = storedMangas.get(id);
		if (!m) throw Error('Manga does not exist');
		return m;
	};
	const getChapter = (id) => {
		const c = storedChapters.get(id);
		if (!c) throw Error('Chapter does not exist');
		return c;
	};
	const changeChapter = ({ input }) => {
		const c = getChapter(input.id);
		Object.assign(c.user, input.patch);
		if (input.patch.lastPageRead !== undefined)
			c.user.lastReadAt = String(Math.floor(Date.now() / 1000));
		return { chapter: c };
	};
	const roots = {
		metas: () => ({ nodes: [] }),
		manga: ({ id }) => getManga(id),
		chapter: ({ id }) => getChapter(id),
		source: () => source,
		mangas: (args) => page([...storedMangas.values()], args),
		chapters: (args) => page([...storedChapters.values()], args),
		sources: (args) => page([source], args),
		categories: (args) => page(categoryList, args),
		downloadStatus: () => queue,
		libraryUpdateStatus: () => update,
		lastUpdateTimestamp: () => ({ timestamp: '1730000000000' }),
		login: () => ({ accessToken: token(), refreshToken: 'fixture-refresh-token' }),
		refreshToken: () => ({ accessToken: token() }),
		fetchSourceManga: () => ({ mangas: [getManga(7)], hasNextPage: false }),
		updateManga: ({ input }) => {
			const m = getManga(input.id);
			Object.assign(m.user, input.patch);
			if (input.patch.inLibrary) m.user.inLibraryAt = String(Math.floor(Date.now() / 1000));
			return { manga: m };
		},
		updateChapter: changeChapter,
		updateChapters: ({ input }) => ({
			chapters: input.ids.map((id) => changeChapter({ input: { id, patch: input.patch } }).chapter),
		}),
		updateMangaCategories: ({ input }) => {
			const m = getManga(input.id);
			let ids = m.categories.nodes.map((c) => c.id);
			if (input.patch.clearCategories) ids = [];
			if (input.patch.removeFromCategories)
				ids = ids.filter((id) => !input.patch.removeFromCategories.includes(id));
			ids = [...new Set([...ids, ...(input.patch.addToCategories ?? [])])];
			m.categories = connection(categoryList.filter((c) => ids.includes(c.id)));
			return { manga: m };
		},
		fetchMangaAndChapters: ({ input }) => ({
			manga: getManga(input.id),
			chapters: [...storedChapters.values()].filter((c) => c.mangaId === input.id),
		}),
		createCategory: ({ input }) => {
			const c = { ...category, ...input, id: Math.max(...categoryList.map((c) => c.id)) + 1 };
			categoryList.push(c);
			return { category: c };
		},
		updateCategory: ({ input }) => {
			const c = categoryList.find((c) => c.id === input.id);
			Object.assign(c, input.patch);
			return { category: c };
		},
		deleteCategory: ({ input }) => {
			const i = categoryList.findIndex((c) => c.id === input.categoryId);
			return { category: categoryList.splice(i, 1)[0], mangas: [] };
		},
		updateCategoryOrder: () => ({ categories: categoryList }),
		updateLibrary: () => ({ updateStatus: update }),
		createBackup: () => ({ url: '/api/graphql/files/backup/token' }),
		updateStop: () => ({ clientMutationId: null }),
		reorderChapterDownload: ({ input }) => {
			const i = queue.queue.findIndex((q) => q.chapter.id === input.chapterId);
			queue.queue.splice(input.to, 0, ...queue.queue.splice(i, 1));
			queue.queue.forEach((q, i) => (q.position = i));
			return { downloadStatus: queue };
		},
		...overrides,
	};
	for (const action of ['enqueue', 'dequeue'])
		for (const plural of [false, true]) {
			const name = `${action}ChapterDownload${plural ? 's' : ''}`;
			roots[name] = ({ input }) => {
				for (const id of input.ids ?? [input.id]) {
					const c = getChapter(id);
					if (action === 'enqueue' && !queue.queue.some((q) => q.chapter.id === id))
						queue.queue.push({
							state: 'QUEUED',
							progress: 0,
							tries: 0,
							position: queue.queue.length,
							chapter: c,
							manga: getManga(c.mangaId),
						});
					if (action === 'dequeue') queue.queue = queue.queue.filter((q) => q.chapter.id !== id);
				}
				return { downloadStatus: queue };
			};
		}
	for (const plural of [false, true])
		roots[`deleteDownloadedChapter${plural ? 's' : ''}`] = ({ input }) => {
			const chapters = (input.ids ?? [input.id]).map((id) => getChapter(id));
			chapters.forEach((c) => (c.user.isDownloaded = false));
			return { chapters: plural ? chapters : chapters[0] };
		};
	for (const action of ['start', 'stop', 'clear'])
		roots[`${action}Downloader`] = () => {
			queue.state = action === 'start' ? 'STARTED' : 'STOPPED';
			if (action === 'clear') queue.queue = [];
			return { downloadStatus: queue };
		};
	Object.assign(roots, overrides);
	return {
		calls,
		schema,
		roots,
		storedMangas,
		storedChapters,
		request: async (options) => {
			calls.push(options);
			if (
				options.method === 'GET' &&
				new URL(options.url).pathname.endsWith('/api/graphql/files/backup/token')
			) {
				return {
					statusCode: 200,
					headers: { 'content-disposition': 'attachment; filename="Suwayomi.tachibk"' },
					body: require('node:stream').Readable.from([
						require('node:zlib').gzipSync('backup fixture'),
					]),
				};
			}
			if (
				options.method === 'GET' &&
				/\/chapter\/\d+\/download$/.test(new URL(options.url).pathname)
			) {
				return {
					statusCode: 200,
					headers: { 'content-disposition': 'attachment; filename="Chapter.cbz"' },
					body: require('node:stream').Readable.from([archive]),
				};
			}
			return graphql({
				schema,
				source: options.body.query,
				variableValues: options.body.variables,
				operationName: options.body.operationName,
				rootValue: roots,
			});
		},
	};
}
// A valid ZIP containing one stored page, generated with the ZIP local/central headers.
// Tests verify the received archive byte-for-byte and independently open it with Python zipfile.
const archive = Buffer.from(
	'UEsDBBQAAAAAAAg4fV1TFTiaDQAAAA0AAAAHAAAAMDAxLmpwZ2ZpeHR1cmUtaW1hZ2VQSwECFAMUAAAAAAAIOH1dUxU4mg0AAAANAAAABwAAAAAAAAAAAAAAgAEAAAAAMDAxLmpwZ1BLBQYAAAAAAQABADUAAAAyAAAAAAA=',
	'base64',
);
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
module.exports = {
	fixture,
	connection,
	page,
	manga,
	chapter,
	source,
	category,
	defaultCategory,
	token,
	serveFixture,
	archive,
};
if (require.main === module)
	serveFixture(Number(process.argv[2] || 45679)).then(({ port }) =>
		console.log(`Suwayomi API simulator: http://127.0.0.1:${port}`),
	);
