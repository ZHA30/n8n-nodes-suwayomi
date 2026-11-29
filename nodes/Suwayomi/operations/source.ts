import { Client, object, sourceId, type RecordData } from '../transport';
import { getFilters, list, listOffset, search } from '../pagination';
import { formChanges } from '../sourceFilters';
import { choice, escapeLike, mangaOutput, present, sourceFields, type Parameter } from '../shared';
export async function loadSources(
	client: Client,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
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
			offset: listOffset(p('pagination', {}), limit),
			maxPages: options.maxPages as number | undefined,
		})
	).map((source) => ({ ...source, sourceId: sourceId(source.id) }));
}
export async function browseSource(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	const id = sourceId(p('sourceId'));
	const browseType =
		operation === 'loadLatest' ? 'LATEST' : operation === 'loadPopular' ? 'POPULAR' : 'SEARCH';
	const options: RecordData = {
		...object(p('options', {})),
		sourcePage: object(p('pagination', {})).sourcePage,
	};
	const definitions = browseType === 'SEARCH' ? await getFilters(client, id) : undefined;
	if (definitions)
		options.filterChanges = formChanges(id, definitions, p('sourceFilters', { value: {} }));
	return (
		await search(
			client,
			id,
			browseType,
			browseType === 'SEARCH' ? p('query', '') : '',
			options,
			limit,
			definitions,
		)
	).map(mangaOutput);
}
