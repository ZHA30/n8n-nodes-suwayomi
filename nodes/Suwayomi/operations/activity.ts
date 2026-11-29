import { Client, bool, object, positiveId, type RecordData } from '../transport';
import { list, listOffset } from '../pagination';
import { chapterOutput, present, stateFilter, timeWindow, type Parameter } from '../shared';
export async function activityAction(
	client: Client,
	resource: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	const filters = object(p('filters', {}));
	const options = object(p('options', {}));
	const updates = resource === 'updates';
	const filter: RecordData = updates
		? { inLibrary: { equalTo: true } }
		: { lastReadAt: { isNull: false, notEqualToAll: ['0'] } };
	const field = updates ? 'fetchedAt' : 'lastReadAt';
	filter[field] = { ...((filter[field] as RecordData) ?? {}), ...timeWindow(filters) };
	if (present(filters.mangaId)) filter.mangaId = { equalTo: positiveId(filters.mangaId) };
	if (updates) {
		const read = stateFilter(filters.isRead);
		if (read !== undefined) filter.isRead = { equalTo: read };
	} else if (filters.libraryOnly !== undefined && bool(filters.libraryOnly))
		filter.inLibrary = { equalTo: true };
	return (
		await list(
			client,
			'chapters',
			'Chapter',
			client.chapterFields('manga { id title sourceId }'),
			limit,
			{},
			filter,
			{
				order: [updates ? 'FETCHED_AT' : 'LAST_READ_AT', 'SOURCE_ORDER', 'ID'].map((by) => ({
					by,
					byType: 'DESC',
				})),
				offset: listOffset(p('pagination', {}), limit),
				maxPages: positiveId(options.maxPages ?? 1000),
			},
		)
	).map(chapterOutput);
}
