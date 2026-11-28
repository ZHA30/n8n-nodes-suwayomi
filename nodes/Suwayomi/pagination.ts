import {
	Client,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	type RecordData,
} from './transport';

export const sourceFields = 'id name displayName lang iconUrl supportsLatest isConfigurable';
export const categoryFields =
	'id name order default isDefaultCategory includeInUpdate includeInDownload';
export async function list(
	client: Client,
	root: string,
	type: string,
	selection: string,
	limit: number,
	condition: RecordData = {},
	filter: RecordData = {},
): Promise<RecordData[]> {
	const result: RecordData[] = [];
	let cursor: string | undefined;
	let offset = 0;
	let total = Infinity;
	const seen = new Set<string>();
	const cursors = new Set<string>();
	while (result.length < limit && offset < total) {
		const size = Math.min(100, limit - result.length);
		// Sources can be filtered out after SQL pagination when an extension cannot load.
		const variables = {
			first: size,
			...(root === 'sources' ? { offset } : { after: cursor }),
			condition,
			filter,
		};
		const { data } = await client.graphql(
			`query SuwayomiList($first: Int!, $offset: Int, $after: Cursor, $condition: ${type}ConditionInput, $filter: ${type}FilterInput) { ${root}(first: $first, offset: $offset, after: $after, condition: $condition, filter: $filter) { nodes { ${selection} } totalCount pageInfo { hasNextPage endCursor } } }`,
			variables,
		);
		const connection = object(data[root]);
		const nodes = records(connection.nodes);
		const info = object(connection.pageInfo);
		for (const record of nodes) {
			const id = String(record.id);
			if (!seen.has(id)) {
				result.push(record);
				seen.add(id);
			}
		}
		if (result.length >= limit) break;
		if (root === 'sources') {
			if (typeof connection.totalCount !== 'number' || connection.totalCount < 0)
				throw new SuwayomiError('Suwayomi returned an invalid source count');
			total = Math.min(total, connection.totalCount);
			offset += size;
		} else {
			if (info.hasNextPage === false) break;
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
	return result.slice(0, limit);
}
const filterLeaves = (depth: number): string =>
	`__typename ... on HeaderFilter { name } ... on SeparatorFilter { name } ... on TextFilter { name textDefault: default } ... on CheckBoxFilter { name checkBoxDefault: default } ... on TriStateFilter { name triStateDefault: default } ... on SelectFilter { name values selectDefault: default } ... on SortFilter { name values sortDefault: default { index ascending } } ... on GroupFilter { name ${depth ? `filters { ${filterLeaves(depth - 1)} }` : ''} }`;
export async function getFilters(client: Client, id: string): Promise<RecordData[]> {
	const { data } = await client.graphql(
		`query SuwayomiFilters($id: LongString!) { source(id: $id) { filters { ${filterLeaves(4)} } } }`,
		{ id },
	);
	const walk = (value: unknown): RecordData[] =>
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
			const defaultValue =
				textDefault ?? checkBoxDefault ?? triStateDefault ?? selectDefault ?? sortDefault;
			return {
				...rest,
				type: __typename,
				position,
				...(defaultValue !== undefined ? { default: defaultValue } : {}),
				...(f.filters ? { filters: walk(f.filters) } : {}),
			};
		});
	return walk(object(data.source).filters);
}
export function validateChanges(value: unknown, definitions: RecordData[]): RecordData[] {
	const changes = records(typeof value === 'string' ? JSON.parse(value) : value);
	const used = new Set<number>();
	return changes.map((change) => {
		const position = change.position;
		if (
			typeof position !== 'number' ||
			!Number.isInteger(position) ||
			position < 0 ||
			position >= definitions.length ||
			used.has(position)
		)
			throw new SuwayomiError(
				'Filter positions must be unique valid zero-based indices; reload Source → Get Filters after an extension update',
			);
		used.add(position);
		const definition = definitions[position];
		const keys: Record<string, string> = {
			TextFilter: 'textState',
			SelectFilter: 'selectState',
			CheckBoxFilter: 'checkBoxState',
			TriStateFilter: 'triState',
			SortFilter: 'sortState',
			GroupFilter: 'groupChange',
		};
		const key = keys[String(definition.type)];
		if (
			!key ||
			Object.keys(change).some((k) => k !== 'position' && k !== key) ||
			change[key] == null
		)
			throw new SuwayomiError(
				`Invalid change for source filter ${position} (${String(definition.type)})`,
			);
		const state = change[key];
		if (
			(key === 'textState' && typeof state !== 'string') ||
			(key === 'checkBoxState' && typeof state !== 'boolean') ||
			(key === 'triState' && !['IGNORE', 'INCLUDE', 'EXCLUDE'].includes(String(state)))
		)
			throw new SuwayomiError(`Invalid value for source filter ${position}`);
		if (key === 'selectState' || key === 'sortState') {
			const sort = key === 'sortState' ? object(state) : undefined;
			const index = sort ? sort.index : state;
			if (
				typeof index !== 'number' ||
				!Number.isInteger(index) ||
				index < 0 ||
				index >= (definition.values as unknown[]).length ||
				(sort &&
					(typeof sort.ascending !== 'boolean' ||
						Object.keys(sort).some((k) => !['index', 'ascending'].includes(k))))
			)
				throw new SuwayomiError(`Invalid selection for source filter ${position}`);
		}
		if (key === 'groupChange')
			return { position, groupChange: validateChanges([state], records(definition.filters))[0] };
		return change;
	});
}
export async function search(
	client: Client,
	id: unknown,
	browseType: unknown,
	query: unknown,
	options: RecordData,
	limit: number,
): Promise<RecordData[]> {
	const source = sourceId(id);
	if (!['SEARCH', 'POPULAR', 'LATEST'].includes(String(browseType)))
		throw new SuwayomiError('Select a supported browse type');
	const start = positiveId(options.startPage ?? 1);
	const maxPages = positiveId(options.maxPages ?? 100);
	if (maxPages > 10000) throw new SuwayomiError('Maximum Pages cannot exceed 10000');
	let filters: RecordData[] | undefined;
	if (browseType === 'SEARCH' && options.filterChanges !== undefined)
		filters = validateChanges(options.filterChanges, await getFilters(client, source));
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
	for (let index = 0; index < maxPages; index++) {
		const payload = await client.mutate(
			'fetchSourceManga',
			{
				source,
				type: browseType,
				page: start + index,
				...(browseType === 'SEARCH'
					? { query: String(query ?? ''), ...(filters ? { filters } : {}) }
					: {}),
			},
			`hasNextPage mangas { ${client.mangaFields()} }`,
		);
		const nodes = records(payload.mangas);
		let added = 0;
		for (const record of nodes)
			if (!seen.has(String(record.id))) {
				seen.add(String(record.id));
				result.push(record);
				added++;
			}
		if (result.length >= limit) return result.slice(0, limit);
		if (payload.hasNextPage === false) return result;
		if (payload.hasNextPage !== true)
			throw new SuwayomiError('Suwayomi returned an invalid source pagination flag');
		emptyPages = added ? 0 : emptyPages + 1;
		if (emptyPages >= 3)
			throw new SuwayomiError(
				'Source search returned three pages without new results; check the source extension',
			);
	}
	throw new SuwayomiError(
		'Source search reached Maximum Pages before completion; raise the page budget or reduce the requested results',
	);
}
