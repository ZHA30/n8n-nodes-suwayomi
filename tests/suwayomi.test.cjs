const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse, visit } = require('graphql');
const { Suwayomi } = require('../dist/nodes/Suwayomi/Suwayomi.node');
const { SuwayomiApi } = require('../dist/credentials/SuwayomiApi.credentials');
const { Client, sourceId } = require('../dist/nodes/Suwayomi/transport');
const { list, search, validateChanges } = require('../dist/nodes/Suwayomi/pagination');
const {
	fixture,
	connection,
	manga,
	chapter,
	source,
	token,
	serveFixture,
} = require('./fixture.cjs');
const cred = { baseUrl: 'http://127.0.0.1:4567', authentication: 'none' };
function run(
	parameters,
	api = fixture(),
	{ count = 1, continueOnFail = false, credentials = cred } = {},
) {
	const node = new Suwayomi();
	const context = {
		getInputData: () => Array.from({ length: count }, () => ({ json: {} })),
		getCredentials: async () => credentials,
		getNodeParameter: (name, index, fallback, options) => {
			const p = typeof parameters === 'function' ? parameters(index) : parameters;
			const value = p[name] ?? fallback;
			return options?.extractValue && value && typeof value === 'object' ? value.value : value;
		},
		getNode: () => ({ name: 'Suwayomi', type: 'suwayomi', typeVersion: 1, parameters: {} }),
		continueOnFail: () => continueOnFail,
		helpers: { httpRequest: api.request },
	};
	return node.execute.call(context);
}
const base = {
	returnAll: false,
	limit: 50,
	sourceId: { mode: 'id', value: source.id },
	mangaId: 7,
	chapterId: 11,
};
test('every action executes queries validated against the Kotlin API contract fixture', async (t) => {
	const actions = {
		source: { getMany: {}, getFilters: {} },
		manga: {
			get: {},
			getLibrary: {},
			search: { browseType: 'SEARCH', query: 'title' },
			addToLibrary: {},
			removeFromLibrary: {},
			refresh: { refreshScope: 'both' },
			setCategories: { categoryMode: 'replace', categoryIds: [2] },
		},
		chapter: {
			get: {},
			getMany: {},
			update: { updateFields: { isRead: false, lastPageRead: 0 } },
			enqueueDownload: {},
			dequeueDownload: {},
			deleteDownload: {},
		},
		category: {
			getMany: {},
			create: { name: 'New', categoryFields: { default: false, order: 1 } },
		},
		download: { getQueue: {} },
	};
	for (const [resource, operations] of Object.entries(actions))
		for (const [operation, extra] of Object.entries(operations))
			await t.test(`${resource}/${operation}`, async () => {
				const api = fixture();
				const [items] = await run({ ...base, resource, operation, ...extra }, api);
				assert.equal(items.length, 1);
				assert.deepEqual(items[0].pairedItem, { item: 0 });
				assert.ok(!items[0].error);
			});
});
test('UI_LOGIN uses one login per execution, Bearer only on authenticated requests, and does not output tokens', async () => {
	const api = fixture();
	const [items] = await run({ ...base, resource: 'manga', operation: 'get' }, api, {
		count: 2,
		credentials: { ...cred, authentication: 'uiLogin', username: 'alice', password: 'secret' },
	});
	assert.equal(api.calls.filter((r) => r.body.query.includes('mutation SuwayomiLogin')).length, 1);
	assert.equal(api.calls[0].headers.Authorization, undefined);
	assert.match(api.calls[1].headers.Authorization, /^Bearer /);
	assert.equal(items.length, 2);
	assert.equal(JSON.stringify(items).includes('secret'), false);
	assert.equal(JSON.stringify(items).includes('fixture-refresh'), false);
});
test('short-lived access tokens refresh in memory without repeating login', async () => {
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
	assert.equal(api.calls.filter((r) => r.body.query.includes('SuwayomiRefreshToken')).length, 1);
	assert.equal(
		api.calls.find((r) => r.body.query.includes('SuwayomiRefreshToken')).headers.Authorization,
		undefined,
	);
});
test('None never logs in; Basic uses the header and JSON; deployment subpaths are retained', async () => {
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
test('credential test requires an authenticated query, not public server info', async () => {
	const api = fixture({
		overrides: {
			categories: () => {
				throw Error('Unauthorized');
			},
		},
	});
	const result = await new Suwayomi().methods.credentialTest.testSuwayomi.call(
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
test('legacy root flags and modern user fields normalize to the same output', async () => {
	const p = { ...base, resource: 'chapter', operation: 'get' };
	// Compare the JSON contract; GraphQL's in-process executor uses null-prototype objects.
	assert.deepEqual(
		JSON.parse(JSON.stringify((await run(p, fixture({ legacy: true })))[0][0].json)),
		JSON.parse(JSON.stringify((await run(p))[0][0].json)),
	);
});
test('capability discovery respects GraphQL Java single-__type request limits', async () => {
	for (const legacy of [false, true]) {
		const api = fixture({ legacy });
		const request = api.request;
		let probes = 0;
		api.request = async (options) => {
			let introspections = 0;
			visit(parse(options.body.query), {
				Field(field) {
					if (field.name.value === '__type') introspections++;
				},
			});
			if (introspections > 1)
				return {
					errors: [
						{
							message:
								'This request is not asking for introspection in good faith - Query.__type is present too often!',
						},
					],
				};
			if (introspections) probes++;
			return request(options);
		};
		const [items] = await run({ ...base, resource: 'manga', operation: 'get' }, api, { count: 2 });
		assert.equal(items.length, 2);
		assert.equal(items[0].json.id, 7);
		assert.equal(items[0].json.user.inLibrary, true);
		assert.equal(probes, 3, 'discover each type once per execution, not once per input');
	}
});
test('64-bit source IDs remain strings; unsafe numbers and out-of-range strings are rejected', () => {
	assert.equal(sourceId(source.id), source.id);
	assert.equal(sourceId('-1'), '-1');
	for (const invalid of [Number(source.id), '9223372036854775808', '1.2', ''])
		assert.throws(() => sourceId(invalid));
});
test('library filtering maps category zero and the actual default category ID to uncategorized', async () => {
	for (const categoryId of [0, '0', 4]) {
		const api = fixture({
			overrides: {
				categories: () => connection([{ id: 4, isDefaultCategory: true }]),
			},
		});
		await run(
			{ ...base, resource: 'manga', operation: 'getLibrary', filters: { categoryId } },
			api,
		);
		const query = api.calls.find((call) => call.body.query.includes('mangas(first:'));
		assert.deepEqual(query.body.variables.filter.categoryId, { isNull: true });
		assert.deepEqual(query.body.variables.condition, { inLibrary: true });
	}
});
test('library filtering preserves ordinary IDs and ignores empty optional filters', async () => {
	for (const filters of [
		{ categoryId: 2 },
		{ categoryId: '2' },
		{ categoryId: '', sourceId: '' },
		{ categoryId: null, sourceId: null },
		{},
	]) {
		const api = fixture();
		await run({ ...base, resource: 'manga', operation: 'getLibrary', filters }, api);
		const query = api.calls.find((call) => call.body.query.includes('mangas(first:'));
		assert.deepEqual(
			query.body.variables.filter,
			Number(filters.categoryId) === 2 ? { categoryId: { equalTo: 2 } } : {},
		);
		assert.deepEqual(query.body.variables.condition, { inLibrary: true });
	}
});
test('cursor pagination uses endCursor, honors total limit, and preserves exact ID fields', async () => {
	const api = fixture({
		overrides: {
			mangas: ({ after }) =>
				after
					? connection([manga(8), manga(9)])
					: {
							...connection([manga(7)]),
							totalCount: 3,
							pageInfo: { hasNextPage: true, endCursor: '7' },
						},
		},
	});
	const client = new Client(api.request, cred);
	await client.initialize();
	assert.equal((await list(client, 'mangas', 'Manga', client.mangaFields(), 2)).length, 2);
	assert.equal(api.calls.at(-1).body.variables.after, '7');
	assert.equal(api.calls.at(-1).body.variables.first, 1);
});
test('repeated cursors fail instead of looping or reporting truncated success', async () => {
	const api = fixture({
		overrides: {
			mangas: () => ({
				...connection([manga()]),
				pageInfo: { hasNextPage: true, endCursor: 'same' },
			}),
		},
	});
	const client = new Client(api.request, cred);
	await client.initialize();
	await assert.rejects(
		list(client, 'mangas', 'Manga', client.mangaFields(), Infinity),
		/pagination did not advance/,
	);
});
test('source SQL pages can be empty after missing extensions are filtered out', async () => {
	const api = fixture({
		overrides: {
			sources: ({ offset }) => ({ ...connection(offset ? [source] : []), totalCount: 101 }),
		},
	});
	const result = await list(
		new Client(api.request, cred),
		'sources',
		'Source',
		'id name',
		Infinity,
	);
	assert.equal(result.length, 1);
	assert.equal(api.calls[1].body.variables.offset, 100);
});
test('source search preserves source ID, ignores hidden query/filter values for Popular, and caps pages', async () => {
	const api = fixture({
		overrides: {
			fetchSourceManga: ({ input }) => ({ mangas: [manga(input.page)], hasNextPage: true }),
		},
	});
	const c = new Client(api.request, cred);
	await c.initialize();
	await assert.rejects(
		search(
			c,
			source.id,
			'POPULAR',
			'hidden',
			{ maxPages: 2, filterChanges: 'invalid hidden JSON' },
			Infinity,
		),
		/Maximum Pages/,
	);
	const input = api.calls.at(-1).body.variables.input;
	assert.equal(input.source, source.id);
	assert.equal(input.query, undefined);
	assert.equal(input.filters, undefined);
});
test('empty source pages continue within a bound and Latest is checked before search', async () => {
	const api = fixture({
		overrides: {
			fetchSourceManga: ({ input }) => ({
				mangas: input.page === 1 ? [] : [manga()],
				hasNextPage: input.page === 1,
			}),
		},
	});
	const c = new Client(api.request, cred);
	await c.initialize();
	assert.equal((await search(c, source.id, 'SEARCH', '', {}, Infinity)).length, 1);
	const noLatest = fixture({ overrides: { source: () => ({ ...source, supportsLatest: false }) } });
	await assert.rejects(
		search(new Client(noLatest.request, cred), source.id, 'LATEST', '', {}, Infinity),
		/does not support/,
	);
	assert.equal(noLatest.calls.length, 1);
});
test('filter validation preserves false/zero, enforces source types, and rejects stale positions', () => {
	const defs = [
		{ type: 'CheckBoxFilter' },
		{ type: 'SelectFilter', values: ['A'] },
		{ type: 'GroupFilter', filters: [{ type: 'TextFilter' }] },
	];
	const changes = [
		{ position: 0, checkBoxState: false },
		{ position: 1, selectState: 0 },
		{ position: 2, groupChange: { position: 0, textState: '' } },
	];
	assert.deepEqual(validateChanges(changes, defs), changes);
	for (const invalid of [
		[{ position: 4, textState: 'x' }],
		[{ position: 0, checkBoxState: 'false' }],
		[{ position: 1, selectState: 1 }],
		[{ position: 0, textState: 'wrong' }],
	])
		assert.throws(() => validateChanges(invalid, defs));
});
test('chapter updates send only selected fields, including false and zero', async () => {
	const api = fixture();
	const [items] = await run(
		{
			...base,
			resource: 'chapter',
			operation: 'update',
			updateFields: { isRead: false, isBookmarked: false, lastPageRead: 0 },
		},
		api,
	);
	assert.deepEqual(api.calls.at(-1).body.variables.input.patch, {
		isRead: false,
		isBookmarked: false,
		lastPageRead: 0,
	});
	assert.equal(items[0].json.user.isRead, false);
	await assert.rejects(
		run({ ...base, resource: 'chapter', operation: 'update', updateFields: {} }),
		/at least one/,
	);
});
test('multi-input errors preserve pairing and do not discard a successful later item', async () => {
	const api = fixture({
		overrides: {
			chapter: ({ id }) => {
				if (id === 11) throw Error('Forbidden');
				return chapter(id);
			},
		},
	});
	const [items] = await run(
		(i) => ({ ...base, resource: 'chapter', operation: 'get', chapterId: 11 + i }),
		api,
		{ count: 2, continueOnFail: true },
	);
	assert.match(items[0].json.error, /Forbidden/);
	assert.ok(items[0].error);
	assert.equal(items[1].json.id, 12);
	assert.deepEqual(
		items.map((i) => i.pairedItem),
		[{ item: 0 }, { item: 1 }],
	);
});
test('Refresh explicitly reports partial data and sanitizes source error stacks', async () => {
	const api = fixture();
	const request = api.request;
	api.request = async (options) => {
		const response = await request(options);
		if (options.body.query.includes('mutation SuwayomiRefresh('))
			response.errors = [
				{ message: 'Source failed\nstack secrets', path: ['fetchMangaAndChapters'] },
			];
		return response;
	};
	const [items] = await run(
		{ ...base, resource: 'manga', operation: 'refresh', refreshScope: 'both' },
		api,
	);
	assert.equal(items[0].json.status, 'partial');
	assert.equal(items[0].json.errors[0].message, 'Source failed');
	assert.equal(items[0].json.manga.id, 7);
});
test('Refresh without payload throws the actual error instead of accepting an empty response', async () => {
	const api = fixture({
		overrides: {
			fetchMangaAndChapters: () => {
				throw Error('No source');
			},
		},
	});
	await assert.rejects(
		run({ ...base, resource: 'manga', operation: 'refresh', refreshScope: 'both' }, api),
		/No source/,
	);
});
test('download requests are processed, not claimed as completed, and writes are never automatically retried', async () => {
	const api = fixture();
	const [items] = await run({ ...base, resource: 'chapter', operation: 'enqueueDownload' }, api);
	assert.equal(items[0].json.status, 'processed');
	assert.equal(items[0].json.chapter.user.isDownloaded, false);
	let writes = 0;
	const failing = fixture();
	const request = failing.request;
	failing.request = async (options) => {
		if (options.body.query.includes('enqueueChapterDownload')) {
			writes++;
			throw Error('timeout with secret');
		}
		return request(options);
	};
	await assert.rejects(
		run({ ...base, resource: 'chapter', operation: 'enqueueDownload' }, failing),
		/may already have completed/,
	);
	assert.equal(writes, 1);
});
test('category replacement validates ownership and cannot explicitly target built-in category', async () => {
	await assert.rejects(
		run({
			...base,
			resource: 'manga',
			operation: 'setCategories',
			categoryMode: 'replace',
			categoryIds: [99],
		}),
		/owned by this account/,
	);
	const api = fixture();
	await run(
		{
			...base,
			resource: 'manga',
			operation: 'setCategories',
			categoryMode: 'clear',
			categoryIds: [99],
		},
		api,
	);
	assert.deepEqual(api.calls.at(-1).body.variables.input.patch, { clearCategories: true });
});
test('HTTP errors and GraphQL errors redact credentials, and URLs cannot redirect credentials', async () => {
	const api = fixture({
		overrides: {
			login: () => {
				throw Error('secret\r\nstack');
			},
		},
	});
	await assert.rejects(
		new Client(api.request, {
			...cred,
			authentication: 'uiLogin',
			username: 'alice',
			password: 'secret',
		}).test(),
		(e) => e.message === '[redacted]',
	);
	for (const url of [
		'file:///tmp/test',
		'https://user:pw@example.test',
		'https://example.test/?token=x',
	])
		assert.throws(() => new Client(api.request, { ...cred, baseUrl: url }));
});
test('local HTTP simulator exercises JSON transport with a real server response', async () => {
	const { server, port } = await serveFixture();
	try {
		const client = new Client(
			async ({ url, body, headers }) => {
				const r = await fetch(url, {
					method: 'POST',
					headers: { 'content-type': 'application/json', ...headers },
					body: JSON.stringify(body),
					redirect: 'manual',
				});
				return r.json();
			},
			{ ...cred, baseUrl: `http://127.0.0.1:${port}` },
		);
		await client.initialize();
		await client.test();
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
});
