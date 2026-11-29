import {
	Client,
	bool,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	type RecordData,
} from './transport';
export { categoryFields, sourceFields } from './shared';
export type Order = { by: string; byType: string };
export function listOffset(pagination: unknown, pageSize: number): number {
	const page = object(pagination).page;
	if (page === undefined) return 0;
	const offset = (positiveId(page) - 1) * pageSize;
	if (!Number.isSafeInteger(offset) || offset > 2147483647)
		throw new SuwayomiError('Page and Page Size exceed the supported offset', {
			parameterError: true,
		});
	return offset;
}

export type ListOptions = {
	offset?: number;
	order?: Order[];
	maxPages?: number;
	accept?: (record: RecordData) => boolean;
};
export function order(by = 'ID', direction = 'ASC'): Order[] {
	if (!['ASC', 'DESC'].includes(direction)) throw new SuwayomiError('Select a sort direction');
	return [{ by, byType: direction }, ...(by === 'ID' ? [] : [{ by: 'ID', byType: direction }])];
}
export async function list(
	client: Client,
	root: string,
	type: string,
	selection: string,
	limit: number,
	condition: RecordData = {},
	filter: RecordData = {},
	options: ListOptions = {},
): Promise<RecordData[]> {
	const result: RecordData[] = [];
	const maxPages = positiveId(options.maxPages ?? 1000);
	let cursor: string | undefined;
	let remainingToSkip = options.accept ? (options.offset ?? 0) : 0;
	let offset = options.accept ? 0 : (options.offset ?? 0);
	let total = Infinity;
	const seen = new Set<string>();
	const cursors = new Set<string>();
	for (let page = 0; page < maxPages; page++) {
		const size = options.accept ? 100 : Math.min(100, limit - result.length);
		const { data } = await client.graphql(
			`query SuwayomiList($first: Int!, $offset: Int, $after: Cursor, $condition: ${type}ConditionInput, $filter: ${type}FilterInput, $order: [${type}OrderInput!]) { ${root}(first: $first, offset: $offset, after: $after, condition: $condition, filter: $filter, order: $order) { nodes { ${selection} } ${root === 'sources' ? 'totalCount' : ''} pageInfo { hasNextPage endCursor } } }`,
			{
				first: size,
				...(root === 'sources' || (cursor === undefined && offset > 0)
					? { offset }
					: { after: cursor }),
				condition,
				filter,
				order: options.order ?? order(),
			},
		);
		const connection = object(data[root]);
		const nodes = records(connection.nodes);
		const info = object(connection.pageInfo);
		for (const record of nodes) {
			const id = String(record.id);
			if (!seen.has(id)) {
				seen.add(id);
				if (!options.accept || options.accept(record)) {
					if (remainingToSkip > 0) remainingToSkip--;
					else result.push(record);
				}
			}
		}
		if (result.length >= limit) return result.slice(0, limit);
		if (root === 'sources') {
			if (typeof connection.totalCount !== 'number' || connection.totalCount < 0)
				throw new SuwayomiError('Suwayomi returned an invalid source count');
			total = Math.min(total, connection.totalCount);
			offset += size;
			if (offset >= total) return result;
		} else {
			if (info.hasNextPage === false) return result;
			if (
				info.hasNextPage !== true ||
				!nodes.length ||
				typeof info.endCursor !== 'string' ||
				cursors.has(info.endCursor)
			)
				throw new SuwayomiError('Suwayomi pagination did not advance');
			cursor = info.endCursor;
			cursors.add(cursor);
		}
	}
	throw new SuwayomiError(
		'Database query reached Maximum Pages; increase the page budget or narrow the filters',
	);
}
const filterLeaves = (depth: number): string =>
	`__typename ... on HeaderFilter { name } ... on SeparatorFilter { name } ... on TextFilter { name textDefault: default } ... on CheckBoxFilter { name checkBoxDefault: default } ... on TriStateFilter { name triStateDefault: default } ... on SelectFilter { name values selectDefault: default } ... on SortFilter { name values sortDefault: default { index ascending } } ... on GroupFilter { name ${depth ? `filters { ${filterLeaves(depth - 1)} }` : ''} }`;
export async function getFilters(client: Client, id: string): Promise<RecordData[]> {
	const { data } = await client.graphql(
		`query SuwayomiFilters($id: LongString!) { source(id: $id) { filters { ${filterLeaves(4)} } } }`,
		{ id },
	);
	const walk = (value: unknown, parent: number[] = []): RecordData[] =>
		records(value).map((f, position) => {
			const {
				__typename,
				textDefault,
				checkBoxDefault,
				triStateDefault,
				selectDefault,
				sortDefault,
				...rest
			} = f;
			if (__typename === 'GroupFilter' && !Array.isArray(f.filters))
				throw new SuwayomiError('Source filters exceed the supported nesting depth (4 groups)');
			const path = [...parent, position];
			const defaultValue =
				textDefault ?? checkBoxDefault ?? triStateDefault ?? selectDefault ?? sortDefault;
			return {
				...rest,
				type: __typename,
				path,
				...(defaultValue !== undefined ? { default: defaultValue } : {}),
				...(f.filters ? { filters: walk(f.filters, path) } : {}),
			};
		});
	return walk(object(data.source).filters);
}
export function validateChanges(value: unknown, definitions: RecordData[]): RecordData[] {
	const input = typeof value === 'string' ? JSON.parse(value) : value;
	if (!Array.isArray(input))
		throw new SuwayomiError('Filter Changes must be an array of path, type, and value objects');
	const changes = records(input);
	const used = new Set<string>();
	return changes.map((change) => {
		if (
			Object.keys(change).some((key) => !['path', 'type', 'value'].includes(key)) ||
			!Array.isArray(change.path) ||
			!change.path.length
		)
			throw new SuwayomiError(
				'Each filter change needs path, type, and value; refresh the source filter form',
			);
		const path = change.path;
		const key = JSON.stringify(path);
		if (used.has(key)) throw new SuwayomiError('Filter changes must use unique complete paths');
		used.add(key);
		let siblings = definitions;
		let definition: RecordData | undefined;
		path.forEach((position, index) => {
			if (
				typeof position !== 'number' ||
				!Number.isInteger(position) ||
				position < 0 ||
				position >= siblings.length
			)
				throw new SuwayomiError(
					'Invalid filter path; refresh the source filter form after an extension update',
				);
			definition = siblings[position];
			if (index < path.length - 1) {
				if (definition.type !== 'GroupFilter')
					throw new SuwayomiError('Filter path crosses a non-group filter');
				siblings = records(definition.filters);
			}
		});
		const types: Record<string, [string, string]> = {
			TextFilter: ['text', 'textState'],
			CheckBoxFilter: ['checkbox', 'checkBoxState'],
			SelectFilter: ['select', 'selectState'],
			TriStateFilter: ['triState', 'triState'],
			SortFilter: ['sort', 'sortState'],
		};
		const mapping = definition && types[String(definition.type)];
		if (!mapping || mapping[0] !== change.type || change.value == null)
			throw new SuwayomiError(
				'Filter type does not match its path; refresh the source filter form',
			);
		const state = change.value;
		if (
			(change.type === 'text' && typeof state !== 'string') ||
			(change.type === 'checkbox' && typeof state !== 'boolean') ||
			(change.type === 'triState' && !['IGNORE', 'INCLUDE', 'EXCLUDE'].includes(String(state)))
		)
			throw new SuwayomiError('Invalid source filter value');
		if (change.type === 'select' || change.type === 'sort') {
			const sort = change.type === 'sort' ? object(state) : undefined;
			const index = sort ? sort.index : state;
			if (
				typeof index !== 'number' ||
				!Number.isInteger(index) ||
				index < 0 ||
				index >= (definition!.values as unknown[]).length ||
				(sort &&
					(typeof sort.ascending !== 'boolean' ||
						Object.keys(sort).some((k) => !['index', 'ascending'].includes(k))))
			)
				throw new SuwayomiError('Invalid source filter selection');
		}
		let compiled: RecordData = { position: path.at(-1), [mapping[1]]: state };
		for (let i = path.length - 2; i >= 0; i--)
			compiled = { position: path[i], groupChange: compiled };
		return compiled;
	});
}
export async function search(
	client: Client,
	id: unknown,
	browseType: string,
	query: unknown,
	options: RecordData,
	limit: number,
	definitions?: RecordData[],
): Promise<RecordData[]> {
	const source = sourceId(id);
	const excludeLibrary =
		options.excludeLibrary === undefined ? false : bool(options.excludeLibrary);
	if (!['SEARCH', 'POPULAR', 'LATEST'].includes(browseType))
		throw new SuwayomiError('Select a supported browse type');
	const sourcePage = options.sourcePage === undefined ? undefined : positiveId(options.sourcePage);
	const start = sourcePage ?? positiveId(options.startPage ?? 1);
	const maxPages = positiveId(options.maxPages ?? 100);
	if (maxPages > 10000) throw new SuwayomiError('Maximum Pages cannot exceed 10000');
	let filters: RecordData[] | undefined;
	if (browseType === 'SEARCH' && options.filterChanges !== undefined)
		filters = validateChanges(
			options.filterChanges,
			definitions ?? (await getFilters(client, source)),
		);
	if (browseType === 'LATEST') {
		const { data } = await client.graphql(
			'query SuwayomiSource($id: LongString!) { source(id: $id) { supportsLatest } }',
			{ id: source },
		);
		if (!object(data.source).supportsLatest)
			throw new SuwayomiError('This source does not support Latest');
	}
	const result: RecordData[] = [];
	const seen = new Set<string>();
	let emptyPages = 0;
	for (let page = 0; page < maxPages; page++) {
		const payload = await client.mutate(
			'fetchSourceManga',
			{
				source,
				type: browseType,
				page: start + page,
				...(browseType === 'SEARCH'
					? { query: String(query ?? ''), ...(filters ? { filters } : {}) }
					: {}),
			},
			`hasNextPage mangas { ${client.mangaFields()} }`,
		);
		let added = 0;
		for (const record of records(payload.mangas)) {
			if (!seen.has(String(record.id))) {
				seen.add(String(record.id));
				added++;
				if (!excludeLibrary || !object(record.user).inLibrary) result.push(record);
			}
		}
		if (result.length >= limit) return result.slice(0, limit);
		if (sourcePage !== undefined || payload.hasNextPage === false) return result;
		if (payload.hasNextPage !== true)
			throw new SuwayomiError('Suwayomi returned an invalid source pagination flag');
		emptyPages = added ? 0 : emptyPages + 1;
		if (emptyPages >= 3)
			throw new SuwayomiError(
				'Source search returned three pages without new results; check the source extension',
			);
	}
	throw new SuwayomiError(
		'Source search reached Maximum Pages before completion; increase the page budget or reduce the requested results',
	);
}
