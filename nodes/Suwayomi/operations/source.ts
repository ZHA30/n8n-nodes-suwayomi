import { Client, object, sourceId, SuwayomiError, type RecordData } from '../transport';
import { getFilters, list, search } from '../pagination';
import { formChanges } from '../sourceFilters';
import { choice, escapeLike, mangaOutput, present, sourceFields, type Parameter } from '../shared';
export async function sourceAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	if (operation === 'getSources') {
		const filters = object(p('filters', {}));
		const options = object(p('options', {}));
		const filter: RecordData = {};
		if (present(filters.name)) filter.name = { includesInsensitive: escapeLike(filters.name) };
		if (present(filters.language)) filter.lang = { equalTo: String(filters.language) };
		if (present(filters.contentWarning))
			filter.contentWarning = {
				equalTo: choice(filters.contentWarning, ['SAFE', 'MIXED', 'NSFW'], 'content warning'),
			};
		return (
			await list(client, 'sources', 'Source', sourceFields, limit, {}, filter, {
				maxPages: options.maxPages as number | undefined,
			})
		).map((source) => ({ ...source, sourceId: sourceId(source.id) }));
	}
	const id = sourceId(p('sourceId'));
	if (operation === 'getSource') {
		const { data } = await client.graphql(
			`query SuwayomiSource($id: LongString!) { source(id: $id) { ${sourceFields} } }`,
			{ id },
		);
		return [{ ...object(data.source), sourceId: id }];
	}
	throw new SuwayomiError('Unsupported source operation');
}
export async function browseSource(
	client: Client,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	const id = sourceId(p('sourceId'));
	const browseType = choice(
		p('browseType', 'popular'),
		['popular', 'latest', 'search'],
		'browse mode',
	);
	const options = { ...object(p('options', {})) };
	let definitions: RecordData[] | undefined;
	if (browseType === 'search') {
		const mode = choice(p('filterMode', 'form'), ['form', 'json'], 'filter input mode');
		if (mode === 'form') {
			definitions = await getFilters(client, id);
			options.filterChanges = formChanges(id, definitions, p('sourceFilters', { value: {} }));
		} else options.filterChanges = p('filterChanges', '[]');
	}
	return (
		await search(
			client,
			id,
			browseType === 'latest' ? 'LATEST' : browseType === 'popular' ? 'POPULAR' : 'SEARCH',
			browseType === 'search' ? p('query', '') : '',
			options,
			limit,
			definitions,
		)
	).map(mangaOutput);
}
