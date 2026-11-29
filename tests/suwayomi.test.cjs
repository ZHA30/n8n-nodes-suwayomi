const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getNodeParameters, getNodeParametersIssues } = require('n8n-workflow');
const { Suwayomi } = require('../dist/nodes/Suwayomi/Suwayomi.node');
const { SuwayomiApi } = require('../dist/credentials/SuwayomiApi.credentials');
const { Client, sourceId } = require('../dist/nodes/Suwayomi/transport');
const { properties, operations } = require('../dist/nodes/Suwayomi/properties');
const {
	list,
	order,
	search,
	validateChanges,
	getFilters,
} = require('../dist/nodes/Suwayomi/pagination');
const { iso, timeWindow } = require('../dist/nodes/Suwayomi/shared');
const {
	fixture,
	connection,
	manga,
	chapter,
	source,
	category,
	defaultCategory,
	token,
	serveFixture,
	archive,
} = require('./fixture.cjs');
const cred = { baseUrl: 'http://127.0.0.1:4567', authentication: 'none' };
const base = {
	resource: 'manga',
	operation: 'get',
	returnAll: false,
	limit: 50,
	sourceId: { mode: 'id', value: source.id },
	mangaId: { mode: 'id', value: '7' },
	chapterId: 11,
	categoryId: 2,
};
const node = new Suwayomi();
function normalize(parameters) {
	return getNodeParameters(
		properties,
		parameters,
		true,
		false,
		{ typeVersion: 1 },
		node.description,
	);
}
function run(
	parameters,
	api = fixture(),
	{ count = 1, continueOnFail = false, credentials = cred, normalizeForm = false } = {},
) {
	const context = {
		getInputData: () => Array.from({ length: count }, () => ({ json: {} })),
		getCredentials: async () => credentials,
		getNodeParameter: (name, index, fallback, options) => {
			const raw = typeof parameters === 'function' ? parameters(index) : parameters;
			const p = normalizeForm ? normalize(raw) : raw;
			const value = p[name] ?? fallback;
			return options?.extractValue && value && typeof value === 'object' ? value.value : value;
		},
		getNode: () => ({ name: 'Suwayomi', type: 'CUSTOM.suwayomi', typeVersion: 1, parameters: {} }),
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequest: api.request,
			prepareBinaryData: async (stream, fileName, mimeType) => {
				const chunks = [];
				for await (const chunk of stream) chunks.push(chunk);
				return { data: Buffer.concat(chunks).toString('base64'), fileName, mimeType };
			},
		},
	};
	return node.execute.call(context);
}
const p = (resource, operation, extra = {}) => {
	const parameters = { ...base, resource, operation, ...extra };
	if (typeof parameters.chapterId === 'number')
		parameters.chapterId = { mode: 'id', value: String(parameters.chapterId) };
	return parameters;
};
const writes = (api, name) => api.calls.filter((c) => c.body.query.includes(`${name}(input:`));
const download = (id = 11, position = 0, state = 'ERROR') => ({
	state,
	progress: 0,
	tries: 1,
	position,
	errorMessage: 'Failed',
	chapter: chapter(id),
	manga: manga(),
});

test('all 34 actions use valid GraphQL contracts and real n8n parameter normalization', async (t) => {
	assert.equal(Object.values(operations).flat().length, 34);
	for (const [resource, actions] of Object.entries(operations))
		for (const [, operation] of actions)
			await t.test(`${resource}/${operation}`, async () => {
				const m = manga();
				if (operation === 'addToLibrary') {
					m.user.inLibrary = false;
					m.categories = connection([]);
				}
				const chapters = [chapter(11), chapter(12)];
				chapters[0].user.lastReadAt = '1730000000';
				if (['deleteDownload', 'exportCbz'].includes(operation))
					chapters[0].user.isDownloaded = true;
				const api = fixture({ mangas: [m], chapters, downloads: [download(11), download(12, 1)] });
				const extra = {
					updateFields:
						resource === 'category' ? { name: 'Changed' } : { isRead: false, lastPageRead: 0 },
					name: 'New',
					categoryIds: [2],
					position: resource === 'category' ? 1 : 1,
					chapterId: 11,
					include: ['categories', 'statistics', 'reading'],
					graphqlQuery: 'query { categories(first: 1) { nodes { id } } }',
				};
				const params = p(resource, operation, extra);
				const normalized = normalize(params);
				assert.equal(
					getNodeParametersIssues(
						properties,
						{ name: 'Test', type: 'CUSTOM.suwayomi', typeVersion: 1, parameters: normalized },
						node.description,
					),
					null,
				);
				const [items] = await run(params, api, { normalizeForm: true });
				assert.ok(items.length >= 1);
				for (const item of items) {
					assert.deepEqual(item.pairedItem, { item: 0 });
					assert.equal(item.error, undefined);
				}
			});
});
test('backup export downloads the original gzip file through the instance subpath', async () => {
	const api = fixture();
	const [items] = await run({ resource: 'backup' }, api, {
		credentials: { ...cred, baseUrl: cred.baseUrl + '/suwayomi' },
		normalizeForm: true,
	});
	assert.deepEqual(api.calls.map(({ url, method }) => [url, method]), [
		[cred.baseUrl + '/suwayomi/api/graphql', 'POST'],
		[cred.baseUrl + '/suwayomi/api/graphql/files/backup/token', 'GET'],
	]);
	assert.deepEqual(api.calls[0].body.variables, { input: {} });
	assert.equal(api.calls[1].disableFollowRedirect, true);
	const { binary, json } = items[0];
	assert.equal(json.fileName, 'Suwayomi.tachibk');
	assert.equal(binary.data.fileName, json.fileName);
	assert.equal(binary.data.mimeType, 'application/gzip');
	assert.equal(require('node:zlib').gunzipSync(Buffer.from(binary.data.data, 'base64')).toString(), 'backup fixture');
});

test('backup content options preserve explicit false and omit unset flags', async () => {
	const api = fixture();
	const backupContents = { includeChapters: false, includeHistory: true, includeServerSettings: false };
	await run({ resource: 'backup', backupContents }, api, { normalizeForm: true });
	assert.deepEqual(api.calls[0].body.variables, { input: { flags: backupContents } });
});

test('new nodes default to the library and old operation aliases are removed', () => {
	assert.equal(normalize({}).resource, 'library');
	for (const resource of Object.keys(operations)) {
		const n = normalize({ resource });
		assert.ok(operations[resource].some(([, op]) => op === n.operation));
	}
	assert.equal(
		operations.manga.some(([, op]) =>
			['getLibrary', 'search', 'addManga', 'removeManga', 'setCategories'].includes(op),
		),
		false,
	);
});
test('hidden source filter values are removed for popular and latest in actual parameter normalization', () => {
	for (const browseType of ['popular', 'latest']) {
		const n = normalize(
			p('browse', 'browseSource', {
				browseType,
				query: 'hidden',
				options: { filterChanges: 'bad json', maxPages: 2, startPage: 1 },
			}),
		);
		assert.equal(n.query, undefined);
		assert.equal(n.filterChanges, undefined);
		assert.equal(n.sourceFilters, undefined);
		assert.equal(n.options.maxPages, 2);
	}
});
test('empty update fields stay empty and false/zero survive save normalization', () => {
	assert.deepEqual(normalize(p('chapter', 'update', { updateFields: {} })).updateFields, {});
	assert.deepEqual(
		normalize(p('chapter', 'update', { updateFields: { isRead: false, lastPageRead: 0 } }))
			.updateFields,
		{ isRead: false, lastPageRead: 0 },
	);
});
test('Browse modes route to the source API and ignore hidden search parameters', async () => {
	for (const browseType of ['popular', 'latest', 'search']) {
		const api = fixture();
		const [items] = await run(p('browse', 'browseSource', {
			browseType,
			query: browseType === 'search' ? '' : 'hidden query',
			filterMode: browseType === 'search' ? 'json' : 'invalid hidden mode',
			filterChanges: browseType === 'search' ? '[]' : 'invalid hidden JSON',
			sourceFilters: { value: { stale: true } },
		}), api);
		assert.equal(items[0].json.mangaId, 7);
		const input = writes(api, 'fetchSourceManga')[0].body.variables.input;
		assert.equal(input.type, browseType.toUpperCase());
		assert.equal(input.query ?? '', '');
		if (browseType !== 'search') assert.equal(input.filters, undefined);
	}
});
test('queue summary hides item controls and ignores stale filters and invalid limits', async () => {
	const parameters = p('download', 'getQueue', {
		queueOutput: 'summary', limit: 0, returnAll: false,
		filters: { state: 'invalid', mangaId: 0, sourceId: 'invalid' },
	});
	const normalized = normalize(parameters);
	for (const name of ['filters', 'limit', 'returnAll']) assert.equal(normalized[name], undefined);
	const api = fixture({ downloads: [download(11), download(12, 1, 'QUEUED')] });
	const [[item]] = await run(parameters, api);
	assert.equal(item.json.queueCount, 2);
	assert.equal(item.json.countsByState.ERROR, 1);
	assert.equal(item.json.countsByState.QUEUED, 1);
});
test('Change Categories replaces the final selection, deduplicates IDs and permits uncategorized', async () => {
	const extraCategory = { ...category, id: 3, name: 'Finished' };
	const api = fixture({ categoryList: [category, extraCategory, defaultCategory] });
	const parameters = p('manga', 'changeCategories', { categoryIds: [3, 3], categoryMode: 'add' });
	const normalized = normalize(parameters);
	assert.equal(normalized.categoryMode, undefined);
	const [[changed]] = await run(parameters, api, { normalizeForm: true });
	assert.equal(changed.json.status, 'success');
	assert.deepEqual(writes(api, 'updateMangaCategories')[0].body.variables.input.patch,
		{ clearCategories: true, addToCategories: [3] });
	assert.deepEqual(changed.json.manga.categories.nodes.map((c) => c.id), [3]);
	const [[cleared]] = await run(p('manga', 'changeCategories', { categoryIds: [] }), api,
		{ normalizeForm: true });
	assert.equal(cleared.json.status, 'success');
	assert.deepEqual(writes(api, 'updateMangaCategories')[1].body.variables.input.patch,
		{ clearCategories: true });
	assert.deepEqual(cleared.json.manga.categories.nodes, []);
	const [[unchanged]] = await run(p('manga', 'changeCategories', { categoryIds: [] }), api);
	assert.equal(unchanged.json.status, 'noOp');
	assert.equal(writes(api, 'updateMangaCategories').length, 2);
	await assert.rejects(() => run(p('manga', 'changeCategories', { categoryIds: [999] }), api),
		/owned by this account/i);
	assert.equal(writes(api, 'updateMangaCategories').length, 2);
});
test('removed resource splits and action names fail before making requests', async () => {
	for (const [resource, operation] of [
		['source', 'getMany'], ['sourceManga', 'search'], ['sourceManga', 'filter'],
		['library', 'addManga'], ['library', 'removeManga'], ['category', 'getManga'],
		['manga', 'setCategories'], ['download', 'getStatus'], ['download', 'getMany'],
		['chapter', 'requestDownload'], ['chapter', 'exportArchive'],
	]) {
		const api = fixture();
		await assert.rejects(() => run(p(resource, operation), api), /Unsupported resource or operation/);
		assert.equal(api.calls.length, 0);
	}
});
test('UI Login authenticates once, preserves input linking, and does not introspect', async () => {
	const api = fixture();
	const [items] = await run(p('manga', 'get'), api, {
		count: 2,
		credentials: { ...cred, authentication: 'uiLogin', username: 'alice', password: 'secret' },
	});
	assert.equal(writes(api, 'login').length, 1);
	assert.equal(api.calls[0].headers.Authorization, undefined);
	assert.match(api.calls[1].headers.Authorization, /^Bearer /);
	assert.equal(
		api.calls.some((c) => c.body.query.includes('__type')),
		false,
	);
	assert.equal(items.length, 2);
	assert.deepEqual(items[1].pairedItem, { item: 1 });
	assert.equal(JSON.stringify(items).includes('secret'), false);
});
test('expiring tokens refresh before another request without repeating login', async () => {
	const api = fixture({
		overrides: { login: () => ({ accessToken: token(1), refreshToken: 'refresh' }) },
	});
	const client = new Client(api.request, {
		...cred,
		authentication: 'uiLogin',
		username: 'alice',
		password: 'secret',
	});
	await client.test();
	await client.test();
	assert.equal(writes(api, 'refreshToken').length, 1);
	assert.equal(writes(api, 'refreshToken')[0].headers.Authorization, undefined);
});
test('None and Basic Auth retain subpaths and disable redirects', async () => {
	const api = fixture();
	await new Client(api.request, {
		...cred,
		baseUrl: 'https://example.test/suwayomi///',
		authentication: 'basicAuth',
		username: 'user',
		password: 'secret',
	}).test();
	assert.equal(api.calls[0].url, 'https://example.test/suwayomi/api/graphql');
	assert.equal(
		api.calls[0].headers.Authorization,
		`Basic ${Buffer.from('user:secret').toString('base64')}`,
	);
	assert.equal(api.calls[0].disableFollowRedirect, true);
});
test('credential testing uses an authenticated query through the supported n8n helper', async () => {
	const api = fixture({
		overrides: {
			categories: () => {
				throw Error('Unauthorized');
			},
		},
	});
	const result = await node.methods.credentialTest.testSuwayomi.call(
		{
			helpers: {
				request: async (options) => {
					assert.equal(options.followRedirect, false);
					return api.request(options);
				},
			},
		},
		{ data: cred },
	);
	assert.equal(result.status, 'Error');
	assert.match(result.message, /Unauthorized/);
	assert.equal(new SuwayomiApi().name, 'suwayomiApi');
});
test('exact source IDs accept local and negative values and reject unsafe JS numbers', () => {
	for (const id of [source.id, '0', '-1']) assert.equal(sourceId(id), id);
	for (const id of [Number(source.id), '9223372036854775808', '1.2', ''])
		assert.throws(() => sourceId(id));
});
test('database cursor ordering keeps duplicate timestamps across multiple descending pages', async () => {
	const chapters = Array.from({ length: 225 }, (_, i) => chapter(i + 1));
	const api = fixture({ chapters });
	const rows = await list(
		new Client(api.request, cred),
		'chapters',
		'Chapter',
		'id fetchedAt',
		Infinity,
		{},
		{},
		{ order: order('FETCHED_AT', 'DESC') },
	);
	assert.equal(rows.length, 225);
	assert.deepEqual(
		rows.map((c) => c.id),
		Array.from({ length: 225 }, (_, i) => 225 - i),
	);
	const calls = api.calls;
	assert.deepEqual(calls[1].body.variables.order, [
		{ by: 'FETCHED_AT', byType: 'DESC' },
		{ by: 'ID', byType: 'DESC' },
	]);
	assert.ok(!calls[0].body.query.includes('totalCount'));
});
test('local library filters apply before Limit and continue beyond nonmatching pages', async () => {
	const mangas = Array.from({ length: 125 }, (_, i) => ({
		...manga(i + 1),
		user: { ...manga().user, unreadCount: i >= 120 ? 1 : 0 },
	}));
	const api = fixture({ mangas });
	const [items] = await run(
		p('library', 'getManga', { limit: 3, sortBy: 'ID', filters: { hasUnread: 'yes' } }),
		api,
	);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[121, 122, 123],
	);
});
test('local library sorts scan all candidates before selecting top results', async () => {
	const mangas = Array.from({ length: 125 }, (_, i) => ({
		...manga(i + 1),
		user: { ...manga().user, unreadCount: i },
	}));
	const [items] = await run(
		p('library', 'getManga', { limit: 2, sortBy: 'UNREAD_COUNT', sortDirection: 'DESC' }),
		fixture({ mangas }),
	);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[125, 124],
	);
});
test('default category uses its actual row ID while category zero is not a magic alias', async () => {
	const m = manga();
	m.categories = connection([]);
	const api = fixture({ mangas: [m] });
	await run(p('library', 'getManga', { filters: { categoryId: 4 } }), api);
	const call = api.calls.find((c) => c.body.query.includes('mangas(first:'));
	assert.deepEqual(call.body.variables.filter.categoryId, { isNull: true });
	await assert.rejects(
		() => run(p('library', 'getManga', { filters: { categoryId: 0 } })),
		/positive 32-bit/,
	);
});
test('optional library fields can be omitted without parsing empty IDs', async () => {
	const [items] = await run(
		p('library', 'getManga', { filters: { categoryId: '', sourceId: null } }),
	);
	assert.equal(items.length, 1);
});
test('database page budget and repeated cursors fail without emitting truncated lists', async () => {
	const chapters = Array.from({ length: 101 }, (_, i) => chapter(i + 1));
	await assert.rejects(
		() =>
			run(
				p('manga', 'getChapters', { returnAll: true, options: { maxPages: 1 } }),
				fixture({ chapters }),
			),
		/Maximum Pages/,
	);
	const api = fixture({
		overrides: {
			mangas: () => ({
				nodes: [manga()],
				totalCount: 2,
				pageInfo: { hasNextPage: true, endCursor: 'same' },
			}),
		},
	});
	await assert.rejects(
		() => run(p('library', 'getManga', { returnAll: true }), api),
		/did not advance/,
	);
});
test('source SQL offsets advance by requested rows after an empty unloaded-extension page', async () => {
	const offsets = [];
	const api = fixture({
		overrides: {
			sources: ({ offset, first }) => {
				offsets.push(offset);
				return {
					nodes: offset === 0 ? [] : [source],
					totalCount: first + 1,
					pageInfo: { hasNextPage: false, endCursor: null },
				};
			},
		},
	});
	const rows = await list(new Client(api.request, cred), 'sources', 'Source', 'id', 1);
	assert.equal(rows[0].id, source.id);
	assert.deepEqual(offsets, [0, 1]);
});
test('same-group filter leaves compile independently while exact duplicate paths fail', () => {
	const definitions = [
		{ type: 'GroupFilter', filters: [{ type: 'TextFilter' }, { type: 'CheckBoxFilter' }] },
		{ type: 'SelectFilter', values: ['a'] },
	];
	const changes = [
		{ path: [0, 0], type: 'text', value: '' },
		{ path: [0, 1], type: 'checkbox', value: false },
		{ path: [1], type: 'select', value: 0 },
	];
	assert.deepEqual(validateChanges(changes, definitions), [
		{ position: 0, groupChange: { position: 0, textState: '' } },
		{ position: 0, groupChange: { position: 1, checkBoxState: false } },
		{ position: 1, selectState: 0 },
	]);
	assert.throws(
		() => validateChanges([changes[0], changes[0]], definitions),
		/unique complete paths/,
	);
	assert.throws(
		() => validateChanges([{ path: [1], type: 'select', value: 1 }], definitions),
		/Invalid source filter selection/,
	);
	assert.throws(
		() => validateChanges([{ path: [0], type: 'text', value: 'x' }], definitions),
		/type does not match/,
	);
});
test('Get Filters keeps headers and full paths and nested defaults including zero and false', async () => {
	const api = fixture({
		overrides: {
			source: () => ({
				...source,
				filters: [
					{ __typename: 'HeaderFilter', name: 'Header' },
					{
						__typename: 'GroupFilter',
						name: 'Options',
						filters: [
							{ __typename: 'SelectFilter', name: 'Select', values: ['a'], default: 0 },
							{ __typename: 'CheckBoxFilter', name: 'Checkbox', default: false },
						],
					},
				],
			}),
		},
	});
	const filters = await getFilters(new Client(api.request, cred), source.id);
	assert.deepEqual(filters[1].filters[0].path, [1, 0]);
	assert.equal(filters[1].filters[1].default, false);
});
test('source pages excluded by library membership are not mistaken for pagination stalling', async () => {
	let pages = 0;
	const api = fixture({
		overrides: {
			fetchSourceManga: ({ input }) => {
				pages++;
				return {
					mangas: [{ ...manga(input.page), user: { ...manga().user, inLibrary: input.page < 4 } }],
					hasNextPage: true,
				};
			},
		},
	});
	const rows = await search(
		new Client(api.request, cred),
		source.id,
		'POPULAR',
		'hidden',
		{ excludeLibrary: true, maxPages: 5, filterChanges: 'invalid' },
		1,
	);
	assert.equal(rows[0].id, 4);
	assert.equal(pages, 4);
	assert.equal(writes(api, 'fetchSourceManga')[0].body.variables.input.filters, undefined);
});
test('source search has page budgets, deduplication, and capability checks for latest', async () => {
	const api = fixture({
		overrides: { fetchSourceManga: () => ({ mangas: [], hasNextPage: true }) },
	});
	await assert.rejects(
		() => search(new Client(api.request, cred), source.id, 'SEARCH', '', {}, Infinity),
		/three pages/,
	);
	assert.equal(writes(api, 'fetchSourceManga').length, 3);
	const unsupported = fixture({
		overrides: { source: () => ({ ...source, supportsLatest: false }) },
	});
	await assert.rejects(
		() => run(p('browse', 'browseSource', { browseType: 'latest' }), unsupported),
		/does not support Latest/,
	);
	assert.equal(writes(unsupported, 'fetchSourceManga').length, 0);
});
test('adding existing manga preserves library date and does not repeat membership mutation', async () => {
	const api = fixture();
	const before = api.storedMangas.get(7).user.inLibraryAt;
	const [items] = await run(p('manga', 'addToLibrary'), api);
	assert.equal(items[0].json.status, 'noOp');
	assert.equal(writes(api, 'updateManga').length, 0);
	assert.equal(api.storedMangas.get(7).user.inLibraryAt, before);
});
test('new library membership applies account default categories separately', async () => {
	const m = manga();
	m.user.inLibrary = false;
	m.categories = connection([]);
	const api = fixture({ mangas: [m] });
	const [items] = await run(p('manga', 'addToLibrary'), api);
	assert.equal(writes(api, 'updateManga').length, 1);
	assert.deepEqual(writes(api, 'updateMangaCategories')[0].body.variables.input.patch, {
		addToCategories: [2],
	});
	assert.equal(items[0].json.manga.user.inLibrary, true);
});
test('category validation happens before library writes and partial membership is disclosed', async () => {
	const m = manga();
	m.user.inLibrary = false;
	m.categories = connection([]);
	const bad = fixture({ mangas: [m] });
	await assert.rejects(
		() =>
			run(p('manga', 'addToLibrary', { categoryAssignment: 'select', categoryIds: [999] }), bad),
		/owned by this account/,
	);
	assert.equal(writes(bad, 'updateManga').length, 0);
	const api = fixture({
		mangas: [m],
		overrides: {
			updateMangaCategories: () => {
				throw Error('Category operation failed');
			},
		},
	});
	const [items] = await run(p('manga', 'addToLibrary'), api, { continueOnFail: true });
	assert.ok(items[0].error);
	assert.equal(items[0].json.details.writeOutcome.status, 'unknown');
	assert.deepEqual(items[0].json.details.writeOutcome.completedSteps, ['updateManga']);
	assert.equal(api.storedMangas.get(7).user.inLibrary, true);
});
test('remove library membership only clears categories when explicitly requested', async () => {
	for (const clear of [false, true]) {
		const api = fixture();
		await run(p('manga', 'removeFromLibrary', { options: { clearCategories: clear } }), api);
		assert.equal(writes(api, 'updateMangaCategories').length, clear ? 1 : 0);
		assert.equal(writes(api, 'deleteDownloadedChapters').length, 0);
	}
});
test('updates use discovery time and current library membership, not upload date or added time', async () => {
	const a = chapter(11);
	a.fetchedAt = '1730000001';
	a.uploadDate = '1';
	const b = chapter(12);
	b.fetchedAt = '1729999999';
	const api = fixture({ chapters: [a, b] });
	const [items] = await run(
		p('updates', 'getMany', {
			filters: { since: '2024-10-27T03:33:20Z', until: '2024-10-27T03:33:22Z' },
		}),
		api,
	);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[11],
	);
	const call = api.calls[0];
	assert.deepEqual(call.body.variables.filter.inLibrary, { equalTo: true });
	assert.equal(call.body.variables.filter.inLibraryAt, undefined);
	assert.equal(items[0].json.manga.title, 'Manga 7');
});
test('history includes partially read nonlibrary manga and excludes zero timestamps', async () => {
	const a = chapter(11);
	a.user.lastPageRead = 3;
	a.user.lastReadAt = '1730000000';
	a.manga = { ...manga(), user: { ...manga().user, inLibrary: false } };
	const api = fixture({ chapters: [a, chapter(12)] });
	const [items] = await run(p('history', 'getMany'), api);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[11],
	);
	assert.equal(items[0].json.user.isRead, false);
	assert.equal(api.calls[0].body.variables.filter.inLibrary, undefined);
});
test('timestamps use explicit seconds/milliseconds and timezone-aware half-open windows', () => {
	assert.equal(iso('1730000000'), iso('1730000000000', true));
	assert.equal(iso('0'), null);
	assert.throws(() => iso('invalid'));
	assert.deepEqual(timeWindow({ since: '2024-10-27T03:33:20Z', until: '2024-10-27T03:33:21Z' }), {
		greaterThanOrEqualTo: '1730000000',
		lessThan: '1730000001',
	});
	assert.throws(() => timeWindow({ since: '2024-10-27 03:33:20' }), /timezone/);
	assert.throws(
		() => timeWindow({ since: '2024-10-28T00:00:00Z', until: '2024-10-27T00:00:00Z' }),
		/Until/,
	);
});
test('entire update omits categories, rejects an active updater, and selected categories cannot be empty', async () => {
	const api = fixture();
	const [items] = await run(p('library', 'startUpdate'), api);
	assert.deepEqual(writes(api, 'updateLibrary')[0].body.variables.input, {});
	assert.equal(items[0].json.status, 'accepted');
	assert.equal(items[0].json.jobId, undefined);
	const running = fixture({
		overrides: {
			libraryUpdateStatus: () => ({
				jobsInfo: {
					isRunning: true,
					totalJobs: 1,
					finishedJobs: 0,
					skippedCategoriesCount: 0,
					skippedMangasCount: 0,
				},
				categoryUpdates: [],
				mangaUpdates: [],
			}),
		},
	});
	await assert.rejects(() => run(p('library', 'startUpdate'), running), /running/);
	assert.equal(writes(running, 'updateLibrary').length, 0);
	await run(p('library', 'startUpdate', { options: { ifRunning: 'restart' } }), running);
	assert.equal(writes(running, 'updateLibrary').length, 1);
	await assert.rejects(
		() => run(p('library', 'startUpdate', { updateScope: 'categories', categoryIds: [] })),
		/at least one category/,
	);
});
test('default category can be updated by scope but cannot be explicitly assigned', async () => {
	const api = fixture();
	await run(p('library', 'startUpdate', { updateScope: 'categories', categoryIds: [4] }), api);
	assert.deepEqual(writes(api, 'updateLibrary')[0].body.variables.input.categories, [4]);
	await assert.rejects(() => run(p('manga', 'changeCategories', { categoryIds: [4] })), /built-in/);
});
test('Refresh reports old data with source errors but never accepts a missing payload', async () => {
	const api = fixture();
	const request = api.request;
	api.request = async (options) =>
		options.body.query.includes('fetchMangaAndChapters')
			? {
					data: { fetchMangaAndChapters: { manga: manga(), chapters: [chapter()] } },
					errors: [{ message: 'Source fetch failed\nprivate stack' }],
				}
			: request(options);
	const [items] = await run(p('manga', 'refresh'), api);
	assert.equal(items[0].json.status, 'partial');
	assert.equal(items[0].json.errors[0].message, 'Source fetch failed');
	assert.deepEqual(api.calls, []);
	await assert.rejects(
		() =>
			run(p('manga', 'refresh'), {
				request: async () => ({
					data: { fetchMangaAndChapters: null },
					errors: [{ message: 'Actual source failure' }],
				}),
			}),
		/Actual source failure/,
	);
});
test('chapter updates preserve false/zero and pure read flags do not invent timestamps', async () => {
	const api = fixture();
	await run(p('chapter', 'update', { updateFields: { isRead: false, lastPageRead: 0 } }), api);
	assert.deepEqual(writes(api, 'updateChapters')[0].body.variables.input.patch, {
		isRead: false,
		lastPageRead: 0,
	});
	assert.ok(Number(api.storedChapters.get(11).user.lastReadAt) > 0);
	const other = fixture();
	await run(p('chapter', 'update', { updateFields: { isRead: true } }), other);
	assert.equal(other.storedChapters.get(11).user.lastReadAt, '0');
	await assert.rejects(
		() => run(p('chapter', 'update', { updateFields: {} })),
		/at least one Update Field/,
	);
});
test('chapter writes accept one ID per input and discard removed bulk form fields', async () => {
	for (const [operation, mutation] of [
		['update', 'updateChapters'],
		['download', 'enqueueChapterDownloads'],
		['cancelDownload', 'dequeueChapterDownloads'],
		['deleteDownload', 'deleteDownloadedChapters'],
	]) {
		const chapters = [chapter(11), chapter(12)];
		if (operation === 'deleteDownload')
			chapters.forEach((c) => {
				c.user.isDownloaded = true;
			});
		const api = fixture({ chapters });
		const parameters = p('chapter', operation, {
			chapterId: 11,
			target: 'many',
			chapterIds: { entries: [{ id: 12 }] },
			updateFields: { isRead: true },
		});
		const form = normalize(parameters);
		assert.equal(form.target, undefined);
		assert.equal(form.chapterIds, undefined);
		await run(parameters, api);
		assert.deepEqual(writes(api, mutation)[0].body.variables.input.ids, [11]);
	}
	for (const operation of ['updateMany', 'markPreviousRead', 'getPages']) {
		const api = fixture();
		await assert.rejects(
			() => run(p('chapter', operation), api),
			/Unsupported resource or operation/,
		);
		assert.equal(api.calls.length, 0);
	}
});
test('separate chapter input items each write their own ID and preserve item linking', async () => {
	const api = fixture({ chapters: [chapter(11), chapter(12)] });
	const [items] = await run(
		(index) => p('chapter', 'update', { chapterId: 11 + index, updateFields: { isRead: true } }),
		api,
		{ count: 2, normalizeForm: true },
	);
	assert.deepEqual(
		writes(api, 'updateChapters').map((call) => call.body.variables.input.ids),
		[[11], [12]],
	);
	assert.deepEqual(
		items.map((item) => item.pairedItem),
		[{ item: 0 }, { item: 1 }],
	);
	assert.deepEqual(
		items.map((item) => item.json.processedIds),
		[[11], [12]],
	);
});
test('single chapter update checks existence and reports uncertain writes without retry', async () => {
	const missing = fixture();
	await assert.rejects(
		() => run(p('chapter', 'update', { chapterId: 99, updateFields: { isRead: true } }), missing),
		/no longer exist/,
	);
	assert.equal(writes(missing, 'updateChapters').length, 0);
	const api = fixture();
	const request = api.request;
	let mutations = 0;
	api.request = async (options) => {
		if (options.body.query.includes('updateChapters(input:')) {
			mutations++;
			throw Error('timeout');
		}
		return request(options);
	};
	const [items] = await run(p('chapter', 'update', { updateFields: { isRead: true } }), api, {
		continueOnFail: true,
	});
	const outcome = items[0].json.details.writeOutcome;
	assert.equal(outcome.status, 'unknown');
	assert.deepEqual(outcome.processedIds, []);
	assert.deepEqual(outcome.unknownIds, [11]);
	assert.equal(mutations, 1);
});
test('download requests are accepted and cancel may leave shared queue work', async () => {
	const api = fixture();
	const [items] = await run(p('chapter', 'download'), api);
	assert.equal(items[0].json.status, 'accepted');
	assert.equal(items[0].json.results[0].user.isDownloaded, false);
	const shared = fixture({
		overrides: {
			dequeueChapterDownloads: () => ({
				downloadStatus: { state: 'STARTED', queue: [download()] },
			}),
		},
	});
	const [cancel] = await run(p('chapter', 'cancelDownload'), shared);
	assert.equal(cancel[0].json.status, 'success');
});
test('bookmarked downloads are skipped unless explicitly included', async () => {
	const c = chapter();
	c.user.isDownloaded = true;
	c.user.isBookmarked = true;
	for (const include of [false, true]) {
		const api = fixture({ chapters: [c] });
		const [items] = await run(
			p('chapter', 'deleteDownload', { options: { includeBookmarked: include } }),
			api,
		);
		assert.equal(writes(api, 'deleteDownloadedChapters').length, include ? 1 : 0);
		assert.equal(items[0].json.status, include ? 'success' : 'noOp');
	}
});
test('download status emits an empty snapshot while queue listing emits zero items', async () => {
	const [status] = await run(p('download', 'getQueue', { queueOutput: 'summary' }));
	assert.equal(status.length, 1);
	assert.equal(status[0].json.queueCount, 0);
	assert.equal(status[0].json.state, 'STOPPED');
	assert.deepEqual((await run(p('download', 'getQueue')))[0], []);
	assert.equal((await run(p('download', 'retryFailed')))[0][0].json.status, 'noOp');
});
test('download filtering precedes Limit and retry selects only errors', async () => {
	const api = fixture({ downloads: [download(11, 0, 'QUEUED'), download(12, 1, 'ERROR')] });
	const [items] = await run(
		p('download', 'getQueue', { limit: 1, filters: { state: 'ERROR' } }),
		api,
	);
	assert.equal(items[0].json.chapter.id, 12);
	await run(p('download', 'retryFailed'), api);
	assert.deepEqual(writes(api, 'enqueueChapterDownloads')[0].body.variables.input.ids, [12]);
});
test('category positions are one-based and download positions are zero-based', async () => {
	await assert.rejects(() => run(p('category', 'move', { position: 0 })), /between 1/);
	await assert.rejects(() => run(p('category', 'delete', { categoryId: 4 })), /built-in/);
	const api = fixture({ downloads: [download(11), download(12, 1)] });
	await run(p('download', 'move', { chapterId: 12, position: 0 }), api);
	assert.deepEqual(writes(api, 'reorderChapterDownload')[0].body.variables.input, {
		chapterId: 12,
		to: 0,
	});
});
test('built-in category permits inclusion settings but protects identity and default flags', async () => {
	await assert.rejects(
		() => run(p('category', 'update', { categoryId: 4, updateFields: { name: 'Rename' } })),
		/only supports/,
	);
	const api = fixture();
	await run(
		p('category', 'update', { categoryId: 4, updateFields: { includeInUpdate: 'EXCLUDE' } }),
		api,
	);
	assert.deepEqual(writes(api, 'updateCategory')[0].body.variables.input.patch, {
		includeInUpdate: 'EXCLUDE',
	});
});
test('multi-input errors preserve pairing and successful later items', async () => {
	const [items] = await run((i) => p('manga', 'get', { mangaId: i ? 7 : 0 }), fixture(), {
		count: 2,
		continueOnFail: true,
	});
	assert.ok(items[0].error);
	assert.deepEqual(items[0].pairedItem, { item: 0 });
	assert.equal(items[1].json.id, 7);
	assert.deepEqual(items[1].pairedItem, { item: 1 });
});
test('GraphQL and HTTP errors redact credentials and unsafe credential URLs are rejected', async () => {
	const client = new Client(
		async () => ({ errors: [{ message: 'secret alice\nprivate details' }] }),
		{ ...cred, username: 'alice', password: 'secret' },
	);
	await assert.rejects(
		() => client.test(),
		(e) => {
			assert.equal(e.message.includes('secret'), false);
			assert.equal(e.message.includes('alice'), false);
			assert.equal(e.message.includes('private'), false);
			return true;
		},
	);
	for (const baseUrl of [
		'https://user:pass@example.com',
		'https://example.com?token=secret',
		'file:///tmp/a',
	])
		assert.throws(() => new Client(async () => {}, { ...cred, baseUrl }));
});
test('HTTP simulator exercises actual JSON transport and source scalar values', async () => {
	const { server, port } = await serveFixture();
	try {
		const client = new Client(
			async (options) => {
				const response = await fetch(options.url, {
					method: options.method,
					headers: { ...options.headers, 'content-type': 'application/json' },
					body: JSON.stringify(options.body),
				});
				return response.json();
			},
			{ ...cred, baseUrl: `http://127.0.0.1:${port}` },
		);
		const result = await list(client, 'sources', 'Source', 'id name', 50);
		assert.equal(result[0].id, source.id);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
});

test('GraphQL resolver failure after writing is unknown even with a null payload', async () => {
	const api = fixture({
		overrides: {
			updateChapters: () => {
				throw Error('Resolver failed after committing');
			},
		},
	});
	const [items] = await run(p('chapter', 'update', { updateFields: { isRead: true } }), api, {
		continueOnFail: true,
	});
	assert.equal(items[0].json.details.writeOutcome.status, 'unknown');
	assert.deepEqual(items[0].json.details.writeOutcome.unknownIds, [11]);
});
test('GraphQL validation errors are unprocessed, not reported as a completed write', async () => {
	const api = fixture();
	const request = api.request;
	api.request = async (options) =>
		options.body.query.includes('updateChapters(input:')
			? { errors: [{ message: 'Schema validation failed' }] }
			: request(options);
	const [items] = await run(p('chapter', 'update', { updateFields: { isRead: true } }), api, {
		continueOnFail: true,
	});
	assert.equal(items[0].json.details.writeOutcome.status, 'failed');
	assert.deepEqual(items[0].json.details.writeOutcome.unprocessedIds, [11]);
	assert.deepEqual(items[0].json.details.writeOutcome.unknownIds, []);
});
test('Refresh timeouts preserve an unknown outcome and are never retried', async () => {
	let calls = 0;
	const api = {
		request: async () => {
			calls++;
			throw Error('timeout');
		},
	};
	const [items] = await run(p('manga', 'refresh'), api, { continueOnFail: true });
	assert.equal(items[0].json.details.writeOutcome.status, 'unknown');
	assert.equal(calls, 1);
});
test('malformed mutation payloads cannot be reported as known failures', async () => {
	const api = fixture();
	const request = api.request;
	api.request = async (options) =>
		options.body.query.includes('updateChapters(input:')
			? { data: { updateChapters: null } }
			: request(options);
	const [items] = await run(p('chapter', 'update', { updateFields: { isRead: true } }), api, {
		continueOnFail: true,
	});
	assert.equal(items[0].json.details.writeOutcome.status, 'unknown');
});
test('excluded scanlators preserve unassigned chapters and ignore exact-case mismatches', async () => {
	const chapters = [
		chapter(11),
		{ ...chapter(12), scanlator: 'Group A' },
		{ ...chapter(13), scanlator: 'group a' },
	];
	const [items] = await run(
		p('manga', 'getChapters', {
			filters: { excludedScanlators: { entries: [{ name: 'Group A' }] } },
			sortDirection: 'ASC',
		}),
		fixture({ chapters }),
	);
	assert.deepEqual(
		items.map((i) => i.json.id),
		[11, 13],
	);
});
test('category option methods distinguish assignable and built-in categories', async () => {
	const api = fixture();
	const context = { getCredentials: async () => cred, helpers: { httpRequest: api.request } };
	const all = await node.methods.loadOptions.getCategories.call(context);
	const assignable = await node.methods.loadOptions.getAssignableCategories.call(context);
	assert.deepEqual(
		all.map((c) => c.value),
		[4, 2],
	);
	assert.deepEqual(
		assignable.map((c) => c.value),
		[2],
	);
});

test('removing the last optional scanlator filter row restores an unfiltered list', async () => {
	for (const excludedScanlators of [{}, { entries: [] }]) {
		const [items] = await run(
			p('manga', 'getChapters', { filters: { excludedScanlators } }),
			fixture(),
			{ normalizeForm: true },
		);
		assert.equal(items.length, 2);
	}
});

const { filterFields, formChanges } = require('../dist/nodes/Suwayomi/sourceFilters');
const filterSource = {
	...source,
	filters: [
		{ __typename: 'HeaderFilter', name: 'Header' },
		{
			__typename: 'GroupFilter',
			name: 'Genres',
			filters: [
				{ __typename: 'TriStateFilter', name: 'Action', default: 'IGNORE' },
				{ __typename: 'CheckBoxFilter', name: 'Completed', default: false },
			],
		},
		{ __typename: 'SelectFilter', name: 'Type', values: ['All', 'Series'], default: 0 },
		{ __typename: 'TextFilter', name: 'Author', default: '' },
		{
			__typename: 'SortFilter',
			name: 'Order',
			values: ['Title', 'Updated'],
			default: { index: 0, ascending: true },
		},
	],
};
test('manga locator loads actual IDs and rejects missing/zero IDs before calling the server', async () => {
	const api = fixture();
	const choices = await node.methods.listSearch.searchMangas.call(
		{ getCredentials: async () => cred, helpers: { httpRequest: api.request } },
		'Manga',
	);
	assert.deepEqual(choices.results, [{ name: 'Manga 7', value: 7 }]);
	const [items] = await run(
		p('manga', 'get', { mangaId: { mode: 'list', value: choices.results[0].value } }),
		api,
		{ normalizeForm: true },
	);
	assert.equal(items[0].json.id, 7);
	for (const mangaId of [0, { mode: 'id', value: '0' }, { mode: 'list', value: '' }]) {
		const failed = fixture();
		await assert.rejects(
			() => run(p('manga', 'get', { mangaId }), failed),
			(e) => {
				assert.equal(e.name, 'NodeOperationError');
				assert.match(e.message, /Select a manga/);
				return true;
			},
		);
		assert.equal(failed.calls.length, 0);
	}
});
test('source selector displays the actual source name without language suffixes', async () => {
	const api = fixture();
	const choices = await node.methods.listSearch.searchSources.call({
		getCredentials: async () => cred,
		helpers: { httpRequest: api.request },
	});
	assert.equal(choices.results[0].name, source.name);
	assert.equal(choices.results[0].value, source.id);
});
test('dynamic source form exposes text, checkbox, select, tri-state and sort with source defaults', async () => {
	const api = fixture({ overrides: { source: () => filterSource } });
	const fields = await node.methods.resourceMapping.getSourceFilterFields.call({
		getCredentials: async () => cred,
		getNodeParameter: () => source.id,
		helpers: { httpRequest: api.request },
	});
	assert.deepEqual(
		fields.fields.map((f) => f.displayName),
		[
			'Genres / Action',
			'Genres / Completed',
			'Type',
			'Author',
			'Order / Sort By',
			'Order / Ascending',
		],
	);
	assert.equal(fields.fields[0].type, 'options');
	assert.equal(fields.fields[0].defaultValue, 'IGNORE');
	assert.equal(fields.fields[1].defaultValue, false);
	assert.equal(fields.fields[2].defaultValue, 0);
	assert.equal(fields.fields[3].defaultValue, '');
	assert.equal(fields.fields[5].defaultValue, true);
	const definitions = await getFilters(new Client(api.request, cred), source.id);
	const values = Object.fromEntries(fields.fields.map((f) => [f.id, f.defaultValue]));
	values[fields.fields[0].id] = 'INCLUDE';
	values[fields.fields[1].id] = false;
	values[fields.fields[2].id] = 0;
	values[fields.fields[5].id] = false;
	const [items] = await run(
		p('browse', 'browseSource', {
			browseType: 'search',
			sourceFilters: { mappingMode: 'defineBelow', value: values, schema: fields.fields },
		}),
		api,
		{ normalizeForm: true },
	);
	assert.equal(items[0].json.id, 7);
	assert.equal(items[0].json.filters, undefined);
	const input = writes(api, 'fetchSourceManga')[0].body.variables.input;
	assert.equal(input.query, '');
	assert.deepEqual(input.filters, [
		{ position: 1, groupChange: { position: 0, triState: 'INCLUDE' } },
		{ position: 1, groupChange: { position: 1, checkBoxState: false } },
		{ position: 2, selectState: 0 },
		{ position: 3, textState: '' },
		{ position: 4, sortState: { index: 0, ascending: false } },
	]);
	assert.equal(
		api.calls.filter((c) => c.body.query.includes('query SuwayomiFilters')).length,
		3,
		'schema load, explicit test definition read, and execution each fetch definitions once',
	);
});
test('changing source or changing filter definitions rejects stale form values before browsing', async () => {
	const api = fixture({ overrides: { source: () => filterSource } });
	const definitions = await getFilters(new Client(api.request, cred), source.id);
	const fields = filterFields(source.id, definitions).fields;
	const mapping = { value: { [fields[0].id]: 'INCLUDE' } };
	assert.throws(() => formChanges('123', definitions, mapping), /changed/);
	assert.throws(
		() =>
			formChanges(
				source.id,
				[...definitions, { type: 'TextFilter', name: 'New', path: [5], default: '' }],
				mapping,
			),
		/changed/,
	);
	await assert.rejects(
		() =>
			run(
				p('browse', 'browseSource', {
					browseType: 'search',
					sourceFilters: { value: { stale: true } },
				}),
				api,
			),
		/changed/,
	);
	assert.equal(writes(api, 'fetchSourceManga').length, 0);
});
test('form fields removed by the user are omitted and empty-filter sources still execute', async () => {
	const api = fixture({ overrides: { source: () => filterSource } });
	const definitions = await getFilters(new Client(api.request, cred), source.id);
	const fields = filterFields(source.id, definitions).fields;
	assert.deepEqual(
		formChanges(source.id, definitions, {
			value: { [fields[1].id]: false },
			schema: [{ ...fields[1], removed: true }],
		}),
		[],
	);
	const [items] = await run(p('browse', 'browseSource', { browseType: 'search' }), fixture(), {
		normalizeForm: true,
	});
	assert.equal(items[0].json.id, 7);
});
test('advanced JSON filtering returns manga and is hidden on popular/latest operations', async () => {
	const api = fixture({ overrides: { source: () => filterSource } });
	const [items] = await run(
		p('browse', 'browseSource', {
			browseType: 'search',
			filterMode: 'json',
			filterChanges: [{ path: [1, 1], type: 'checkbox', value: false }],
			sourceFilters: { value: { stale: true } },
		}),
		api,
		{ normalizeForm: true },
	);
	assert.equal(items[0].json.id, 7);
	assert.deepEqual(writes(api, 'fetchSourceManga')[0].body.variables.input.filters, [
		{ position: 1, groupChange: { position: 1, checkBoxState: false } },
	]);
});
test('custom GraphQL supports variables, named operations and direct mutation results', async () => {
	const api = fixture();
	const [items] = await run(
		p('api', 'request', {
			apiProtocol: 'graphql',
			graphqlQuery:
				'query First { categories { nodes { id } } } query Second($id: Int!) { manga(id: $id) { id title } }',
			variables: { id: 7 },
			options: { operationName: 'Second' },
		}),
		api,
		{ normalizeForm: true },
	);
	assert.deepEqual({ ...items[0].json.data.manga }, { id: 7, title: 'Manga 7' });
	const [mutated] = await run(
		p('api', 'request', {
			graphqlQuery:
				'mutation Custom($input: UpdateChapterInput!) { updateChapter(input: $input) { chapter { id user { isRead } } } }',
			variables: JSON.stringify({ input: { id: 11, patch: { isRead: true } } }),
		}),
		api,
	);
	assert.equal(mutated[0].json.data.updateChapter.chapter.user.isRead, true);
	assert.deepEqual(mutated[0].pairedItem, { item: 0 });
});
test('custom REST reuses UI Login, preserves subpaths, query/body JSON and disables redirects', async () => {
	const api = fixture();
	const original = api.request;
	const rest = [];
	api.request = async (options) => {
		if (options.url.endsWith('/api/graphql')) return original(options);
		rest.push(options);
		return { result: true };
	};
	const [items] = await run(
		p('api', 'request', {
			apiProtocol: 'rest',
			httpMethod: 'PATCH',
			path: '/api/v1/example',
			queryParameters: { flag: 'yes' },
			requestBody: { enabled: false, count: 0 },
		}),
		api,
		{
			credentials: {
				...cred,
				baseUrl: 'https://example.test/suwayomi',
				authentication: 'uiLogin',
				username: 'alice',
				password: 'secret',
			},
			normalizeForm: true,
		},
	);
	assert.equal(writes(api, 'login').length, 1);
	assert.equal(rest[0].url, 'https://example.test/suwayomi/api/v1/example');
	assert.match(rest[0].headers.Authorization, /^Bearer /);
	assert.equal(rest[0].disableFollowRedirect, true);
	assert.deepEqual(rest[0].qs, { flag: 'yes' });
	assert.deepEqual(rest[0].body, { enabled: false, count: 0 });
	assert.equal(items[0].json.data.result, true);
});
test('custom API rejects external paths and bad JSON before using credentials and never retries', async () => {
	for (const path of ['https://evil.test', '//evil.test', '/../outside', '/api/v1/x?token=value']) {
		const api = fixture();
		await assert.rejects(() =>
			run(p('api', 'request', { apiProtocol: 'rest', path }), api, {
				credentials: { ...cred, baseUrl: 'https://example.test/suwayomi' },
			}),
		);
		assert.equal(api.calls.length, 0);
	}
	const api = fixture();
	await assert.rejects(
		() =>
			run(
				p('api', 'request', {
					graphqlQuery: 'query { categories { nodes { id } } }',
					variables: 'bad json',
				}),
				api,
			),
		/Variables must contain valid JSON/,
	);
	assert.equal(api.calls.length, 0);
	let calls = 0;
	await assert.rejects(
		() =>
			run(
				p('api', 'request', { apiProtocol: 'rest', httpMethod: 'POST', path: '/api/v1/example' }),
				{
					request: async () => {
						calls++;
						throw Error('timeout secret');
					},
				},
			),
		/API call failed/,
	);
	assert.equal(calls, 1);
});
test('changing filter input mode removes hidden form or JSON values and default booleans remain correct', () => {
	const form = normalize(
		p('browse', 'browseSource', {
			browseType: 'search',
			filterMode: 'form',
			filterChanges: 'invalid',
		}),
	);
	assert.equal(form.filterChanges, undefined);
	assert.equal(form.sourceFilters.mappingMode, 'defineBelow');
	const raw = normalize(
		p('browse', 'browseSource', {
			browseType: 'search',
			filterMode: 'json',
			sourceFilters: { value: { stale: true } },
		}),
	);
	assert.equal(raw.sourceFilters, undefined);
});

test('custom REST bodies support arrays and preserve explicit false and zero', async () => {
	for (const body of [[11, 12], false, 0]) {
		let seen;
		await run(
			p('api', 'request', {
				apiProtocol: 'rest',
				httpMethod: 'POST',
				path: '/api/v1/example',
				requestBody: JSON.stringify(body),
			}),
			{
				request: async (options) => {
					seen = options.body;
					return { ok: true };
				},
			},
		);
		assert.deepEqual(seen, body);
	}
});

test('Export CBZ uses authenticated streaming, custom binary fields and preserves exact archive bytes', async () => {
	const { spawnSync } = require('node:child_process');
	for (const authentication of ['none', 'basicAuth', 'uiLogin']) {
		const c = chapter();
		c.user.isDownloaded = true;
		const api = fixture({ chapters: [c] });
		const [items] = await run(p('chapter', 'exportCbz', { binaryProperty: 'comic' }), api, {
			credentials: {
				baseUrl: 'https://suwayomi.example/sub',
				authentication,
				username: 'alice',
				password: 'secret',
			},
			normalizeForm: true,
		});
		const output = items[0];
		assert.deepEqual(Buffer.from(output.binary.comic.data, 'base64'), archive);
		assert.equal(output.binary.comic.mimeType, 'application/vnd.comicbook+zip');
		assert.equal(output.binary.comic.fileName, 'Chapter.cbz');
		assert.deepEqual(output.pairedItem, { item: 0 });
		assert.equal(output.json.chapterId, 11);
		const call = api.calls.find((entry) => entry.method === 'GET');
		assert.equal(call.url, 'https://suwayomi.example/sub/api/v1/chapter/11/download');
		assert.deepEqual(call.qs, { markAsRead: false });
		assert.equal(call.disableFollowRedirect, true);
		assert.equal(call.encoding, 'stream');
		assert.equal(call.timeout, 120000);
		assert.equal(Boolean(call.headers.Authorization), authentication !== 'none');
		assert.equal(api.storedChapters.get(11).user.isRead, false);
	}
	const opened = spawnSync(
		'python3',
		[
			'-c',
			'import io,sys,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); assert z.read("001.jpg")==b"fixture-image"; assert z.testzip() is None',
		],
		{ input: archive },
	);
	assert.equal(opened.status, 0, opened.stderr.toString());
});
test('Export CBZ rejects unavailable downloads and invalid fields before starting a file transfer', async () => {
	const api = fixture();
	await assert.rejects(() => run(p('chapter', 'exportCbz'), api), /not downloaded.*Download/);
	assert.equal(
		api.calls.some((call) => call.method === 'GET'),
		false,
	);
	for (const field of ['', '__proto__', 'constructor', 'nested.file']) {
		const api = fixture();
		await assert.rejects(
			() => run(p('chapter', 'exportCbz', { binaryProperty: field }), api),
			/binary field name/,
		);
		assert.equal(api.calls.length, 0);
	}
});
function archiveFixture(response) {
	const c = chapter();
	c.user.isDownloaded = true;
	const api = fixture({ chapters: [c] });
	const request = api.request;
	api.request = (options) => (options.method === 'GET' ? response(options) : request(options));
	return api;
}
test('Export CBZ sanitizes filenames, supports split ZIP signatures and verifies response length', async () => {
	const { Readable } = require('node:stream');
	const api = archiveFixture(async () => ({
		statusCode: 200,
		headers: {
			'content-length': String(archive.length),
			'content-disposition': "attachment; filename*=UTF-8''..%2F%E7%AB%A0%E8%8A%82.cbz",
		},
		body: Readable.from([archive.subarray(0, 1), archive.subarray(1, 3), archive.subarray(3)]),
	}));
	const [items] = await run(p('chapter', 'exportCbz'), api);
	assert.equal(items[0].binary.data.fileName, '_章节.cbz');
	assert.deepEqual(Buffer.from(items[0].binary.data.data, 'base64'), archive);
});
test('Export CBZ aborts oversized, truncated, non-ZIP, redirected and failed streams without successful output', async () => {
	const { Readable } = require('node:stream');
	for (const [response, pattern] of [
		[{ statusCode: 302, headers: {}, body: Readable.from([archive]) }, /HTTP 200/],
		[
			{ statusCode: 200, headers: { 'content-length': '1048577' }, body: Readable.from([archive]) },
			/Maximum File Size/,
		],
		[
			{ statusCode: 200, headers: {}, body: Readable.from([archive, Buffer.alloc(1048576)]) },
			/Maximum File Size/,
		],
		[
			{
				statusCode: 200,
				headers: { 'content-length': String(archive.length + 1) },
				body: Readable.from([archive]),
			},
			/incomplete/,
		],
		[
			{ statusCode: 200, headers: {}, body: Readable.from([Buffer.from('<html>login</html>')]) },
			/CBZ\/ZIP/,
		],
		[{ statusCode: 200, headers: {}, body: Readable.from([]) }, /empty or invalid/],
		[
			{
				statusCode: 200,
				headers: {},
				body: Readable.from(
					(async function* () {
						yield archive.subarray(0, 4);
						throw Error('secret-token');
					})(),
				),
			},
			/transfer failed/,
		],
	]) {
		const api = archiveFixture(async () => response);
		const [items] = await run(p('chapter', 'exportCbz', { options: { maxFileSize: 1 } }), api, {
			continueOnFail: true,
		});
		assert.match(items[0].json.error, pattern);
		assert.equal(items[0].binary, undefined);
		assert.equal(JSON.stringify(items).includes('secret-token'), false);
		assert.equal(response.body.destroyed, true);
	}
});
test('archive files retain the correct input association for two different chapters', async () => {
	const chapters = [chapter(11), chapter(12)];
	chapters.forEach((c) => {
		c.user.isDownloaded = true;
	});
	for (const operation of ['exportCbz']) {
		const api = fixture({ chapters });
		const [items] = await run((index) => p('chapter', operation, { chapterId: index + 11 }), api, {
			count: 2,
		});
		for (const item of items) assert.equal(item.json.chapterId, item.pairedItem.item + 11);
		assert.equal(items.length, 2);
	}
});

test('Export CBZ enforces transfer timeout and redacts initial HTTP failures', async () => {
	const { Readable } = require('node:stream');
	const source = new Readable({ read() {} });
	const client = new Client(async () => ({ statusCode: 200, headers: {}, body: source }), cred);
	const result = await client.archive(11, 1048576, 20);
	await assert.rejects(async () => {
		for await (const chunk of result.stream) void chunk;
	}, /timed out/);
	assert.equal(source.destroyed, true);
	const api = archiveFixture(async () => {
		const error = Error('secret-token');
		error.statusCode = 401;
		throw error;
	});
	const [items] = await run(p('chapter', 'exportCbz'), api, { continueOnFail: true });
	assert.match(items[0].json.error, /HTTP 401/);
	assert.equal(JSON.stringify(items).includes('secret-token'), false);
	assert.equal(items[0].binary, undefined);
});

test('manga chapter browsing is reachable from Manga, ordered like WebUI, and rejects missing parents', async () => {
	assert.equal(
		operations.chapter.some(([, op]) => op === 'getMany'),
		false,
	);
	const api = fixture();
	const params = normalize(p('manga', 'getChapters'));
	assert.equal(params.sortDirection, 'DESC');
	assert.equal(params.limit, 50);
	assert.equal(params.mangaId.value, '7');
	const [items] = await run(params, api);
	assert.deepEqual(
		items.map((item) => item.json.chapterId),
		[12, 11],
	);
	assert.ok(items.every((item) => item.json.mangaId === 7));
	await assert.rejects(
		() => run(p('manga', 'getChapters', { mangaId: { mode: 'id', value: '999' } })),
		/does not exist/,
	);
	await assert.rejects(() => run(p('chapter', 'getMany')), /Unsupported resource or operation/);
});
test('chapter selection displays the parent only in list mode and rejects stale manga/chapter pairs', async () => {
	const listMode = p('chapter', 'get', { chapterId: { mode: 'list', value: 11 } });
	const normalized = normalize(listMode);
	assert.equal(normalized.mangaId.value, '7');
	assert.equal(normalized.chapterId.value, 11);
	assert.equal(
		getNodeParametersIssues(
			properties,
			{ name: 'Test', type: 'CUSTOM.suwayomi', typeVersion: 1, parameters: normalized },
			node.description,
		),
		null,
	);
	const byId = normalize(p('chapter', 'get'));
	assert.equal(byId.mangaId, undefined);
	assert.equal(byId.chapterId.mode, 'id');
	const [items] = await run(listMode, fixture(), { normalizeForm: true });
	assert.equal(items[0].json.chapterId, 11);
	const api = fixture();
	await assert.rejects(
		() =>
			run(
				p('chapter', 'download', {
					mangaId: { mode: 'id', value: 8 },
					chapterId: { mode: 'list', value: 11 },
				}),
				api,
				{ normalizeForm: true },
			),
		/another manga/,
	);
	assert.equal(writes(api, 'enqueueChapterDownloads').length, 0);
	await assert.rejects(
		() => run(p('chapter', 'get', { chapterId: { mode: 'id', value: '' } })),
		/Choose a chapter/,
	);
});
test('chapter options search and pagination stay within the selected manga and show scanlator context', async () => {
	const chapters = Array.from({ length: 52 }, (_, i) => ({
		...chapter(i + 1),
		mangaId: 7,
		scanlator: i === 51 ? 'Group A' : null,
	}));
	chapters.push({ ...chapter(99), mangaId: 8 });
	const api = fixture({ chapters });
	let parent = 7;
	const context = {
		getNodeParameter: () => parent,
		getCredentials: async () => cred,
		getNode: () => ({ name: 'Test' }),
		helpers: { httpRequest: api.request },
	};
	const first = await node.methods.listSearch.searchChapters.call(context);
	assert.equal(first.results.length, 50);
	assert.equal(first.results[0].value, 52);
	assert.match(first.results[0].description, /Group A/);
	assert.equal(first.paginationToken, '50');
	const next = await node.methods.listSearch.searchChapters.call(
		context,
		'',
		first.paginationToken,
	);
	assert.deepEqual(
		next.results.map((item) => item.value),
		[2, 1],
	);
	const filtered = await node.methods.listSearch.searchChapters.call(context, 'Chapter 52');
	assert.deepEqual(
		filtered.results.map((item) => item.value),
		[52],
	);
	parent = 8;
	const other = await node.methods.listSearch.searchChapters.call(context);
	assert.deepEqual(
		other.results.map((item) => item.value),
		[99],
	);
	parent = '';
	assert.deepEqual(await node.methods.listSearch.searchChapters.call(context), { results: [] });
});
test('explicit IDs survive browsing, refresh and writes so downstream chapter operations share one mapping', async () => {
	const api = fixture();
	for (const parameters of [
		p('manga', 'get'),
		p('manga', 'refresh'),
		p('library', 'getManga'),
		p('manga', 'addToLibrary'),
		p('manga', 'changeCategories', { categoryIds: [2] }),
	]) {
		const [[item]] = await run(parameters, api);
		assert.equal(item.json.mangaId, 7);
	}
	const [[written]] = await run(p('chapter', 'update', { updateFields: { isRead: true } }), api);
	assert.equal(written.json.chapterId, 11);
	assert.equal(written.json.mangaId, 7);
	const [[sourceItem]] = await run(p('browse', 'getSources'), api);
	assert.equal(sourceItem.json.sourceId, source.id);
	const [[categoryItem]] = await run(p('category', 'getMany'), api);
	assert.equal(categoryItem.json.categoryId, categoryItem.json.id);
	const results = [];
	for (const parameters of [
		p('library', 'getManga'),
		p('library', 'getManga', { filters: { hasUnread: 'yes' } }),
	]) {
		const [[item]] = await run(parameters, api);
		results.push(Object.keys(item.json).sort());
		assert.ok(item.json.categories);
		assert.ok(item.json.chapters);
		assert.equal(typeof item.json.user.unreadCount, 'number');
	}
	assert.deepEqual(results[0], results[1]);
});
test('chapter download snapshots distinguish account files from shared queue progress', async () => {
	const api = fixture({ downloads: [download(11, 0, 'DOWNLOADING')] });
	const [[plain]] = await run(p('chapter', 'get'), api);
	assert.equal(plain.json.downloadStatus, undefined);
	const [[item]] = await run(p('chapter', 'get', { includeDownloadStatus: true }), api, {
		normalizeForm: true,
	});
	assert.equal(item.json.downloadStatus.isDownloaded, false);
	assert.equal(item.json.downloadStatus.sharedQueue.state, 'DOWNLOADING');
	assert.equal(item.json.downloadStatus.sharedQueue.progress, 0);
	const [[absent]] = await run(
		p('chapter', 'get', { chapterId: 12, includeDownloadStatus: true }),
		api,
	);
	assert.equal(absent.json.downloadStatus.sharedQueue, null);
	assert.equal(absent.json.downloadStatus.isDownloaded, false);
});
test('browse-to-chapter-to-download-to-archive uses IDs from each actual upstream result', async () => {
	const c = chapter(11);
	c.user.isDownloaded = true;
	const api = fixture({ chapters: [c] });
	const [[categoryItem]] = await run(p('category', 'getMany', { limit: 1, filters: {} }), api);
	const chosenCategoryId = categoryItem.json.categoryId === 4 ? 2 : categoryItem.json.categoryId;
	const [[mangaItem]] = await run(
		p('library', 'getManga', { filters: { categoryId: chosenCategoryId } }),
		api,
	);
	const [[refreshed]] = await run(
		p('manga', 'refresh', { mangaId: { mode: 'id', value: mangaItem.json.mangaId } }),
		api,
	);
	const [[chapterItem]] = await run(
		p('manga', 'getChapters', {
			mangaId: { mode: 'id', value: refreshed.json.mangaId },
			filters: { isDownloaded: 'yes' },
		}),
		api,
	);
	const [[file]] = await run(
		p('chapter', 'exportCbz', { chapterId: chapterItem.json.chapterId }),
		api,
	);
	assert.deepEqual(Buffer.from(file.binary.data.data, 'base64'), archive);
	assert.equal(file.json.chapterId, chapterItem.json.chapterId);
});
