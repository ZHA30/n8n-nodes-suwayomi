import {
	Client,
	bool,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	type RecordData,
} from '../transport';
import { list, order } from '../pagination';
import {
	afterWrite,
	categoryFields,
	choice,
	escapeLike,
	getManga,
	iso,
	mangaOutput,
	mangaStats,
	present,
	receipt,
	selectedIds,
	stateFilter,
	write,
	type Parameter,
} from '../shared';
import { categories, validateCategories } from './category';
const updateFields =
	'jobsInfo { isRunning totalJobs finishedJobs skippedCategoriesCount skippedMangasCount } categoryUpdates { status category { id name } } mangaUpdates { status manga { id title } }';
export async function updateStatus(client: Client): Promise<RecordData> {
	const { data } = await client.graphql(
		`query SuwayomiUpdateStatus { libraryUpdateStatus { ${updateFields} } lastUpdateTimestamp { timestamp } }`,
	);
	const timestamp = object(data.lastUpdateTimestamp).timestamp;
	return {
		...object(data.libraryUpdateStatus),
		lastUpdateTimestamp: timestamp,
		lastUpdateAtIso: iso(timestamp, true),
		observedAt: new Date().toISOString(),
	};
}
export async function libraryAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	const options = object(p('options', {}));
	if (operation === 'getManga') {
		const filters = object(p('filters', {}));
		const filter: RecordData = { inLibrary: { equalTo: true } };
		if (present(filters.title)) filter.title = { includesInsensitive: escapeLike(filters.title) };
		if (present(filters.sourceId)) filter.sourceId = { equalTo: sourceId(filters.sourceId) };
		if (present(filters.status))
			filter.status = {
				equalTo: choice(
					filters.status,
					[
						'UNKNOWN',
						'ONGOING',
						'COMPLETED',
						'LICENSED',
						'PUBLISHING_FINISHED',
						'CANCELLED',
						'ON_HIATUS',
					],
					'manga status',
				),
			};
		if (present(filters.categoryId)) {
			const id = positiveId(filters.categoryId);
			const [category] = validateCategories(await categories(client), [id], true);
			filter.categoryId = category.isDefaultCategory ? { isNull: true } : { equalTo: id };
		}
		const sort = choice(
			p('sortBy', 'TITLE'),
			[
				'ID',
				'TITLE',
				'IN_LIBRARY_AT',
				'UNREAD_COUNT',
				'LAST_READ',
				'LATEST_UPLOADED',
				'LATEST_FETCHED',
				'TOTAL_CHAPTERS',
			],
			'sort field',
		);
		const direction = choice(p('sortDirection', 'ASC'), ['ASC', 'DESC'], 'sort direction');
		const localSort = !['ID', 'TITLE', 'IN_LIBRARY_AT'].includes(sort);
		const checks = [
			'hasUnread',
			'hasRead',
			'hasDownloaded',
			'hasBookmarked',
			'hasDuplicateChapters',
		]
			.map((key) => [key, stateFilter(filters[key])] as const)
			.filter(([, value]) => value !== undefined);
		const accept = (manga: RecordData): boolean => {
			const user = object(manga.user);
			return checks.every(([key, expected]) => {
				const counts: Record<string, unknown> = {
					hasUnread: user.unreadCount,
					hasRead: Number(object(manga.chapters).totalCount) - Number(user.unreadCount),
					hasDownloaded: user.downloadCount,
					hasBookmarked: user.bookmarkCount,
				};
				return (
					(key === 'hasDuplicateChapters'
						? manga.hasDuplicateChapters === true
						: Number(counts[key]) > 0) === expected
				);
			});
		};
		const result = await list(
			client,
			'mangas',
			'Manga',
			client.mangaFields(`${mangaStats} categories { nodes { ${categoryFields} } }`),
			localSort ? Infinity : limit,
			{},
			filter,
			{
				order: order(localSort ? 'ID' : sort, localSort ? 'ASC' : direction),
				maxPages: positiveId(options.maxPages ?? 1000),
				...(checks.length ? { accept } : {}),
			},
		);
		if (localSort) {
			const key = (m: RecordData): number => {
				const user = object(m.user);
				if (sort === 'UNREAD_COUNT') return Number(user.unreadCount);
				if (sort === 'TOTAL_CHAPTERS') return Number(object(m.chapters).totalCount);
				if (sort === 'LAST_READ')
					return user.lastReadChapter
						? Number(object(object(user.lastReadChapter).user).lastReadAt)
						: 0;
				const field = sort === 'LATEST_UPLOADED' ? 'latestUploadedChapter' : 'latestFetchedChapter';
				return m[field]
					? Number(object(m[field])[sort === 'LATEST_UPLOADED' ? 'uploadDate' : 'fetchedAt'])
					: 0;
			};
			result.sort(
				(a, b) => (key(a) - key(b) || Number(a.id) - Number(b.id)) * (direction === 'ASC' ? 1 : -1),
			);
		}
		return result.slice(0, limit).map(mangaOutput);
	}
	if (operation === 'getUpdateStatus') return [await updateStatus(client)];
	if (operation === 'startUpdate' || operation === 'stopUpdate') {
		const outcome = receipt();
		if (operation === 'startUpdate') {
			const scope = choice(
				p('updateScope', 'entireLibrary'),
				['entireLibrary', 'categories'],
				'update scope',
			);
			const ids = scope === 'categories' ? selectedIds(p('categoryIds')) : undefined;
			if (ids) validateCategories(await categories(client), ids, true);
			const policy = choice(
				options.ifRunning ?? 'error',
				['error', 'restart'],
				'running update policy',
			);
			const current = await updateStatus(client);
			if (object(current.jobsInfo).isRunning && policy === 'error')
				throw new SuwayomiError('A shared library update is running; wait or select Restart');
			const payload = await write(
				client,
				'updateLibrary',
				ids ? { categories: ids } : {},
				`updateStatus { ${updateFields} }`,
				outcome,
			);
			return [
				{
					...outcome,
					status: 'accepted',
					scope,
					requestedCategoryIds: ids ?? [],
					updateStatus: payload.updateStatus,
				},
			];
		}
		await write(client, 'updateStop', {}, 'clientMutationId', outcome);
		try {
			return [{ ...outcome, status: 'accepted', updateStatus: await updateStatus(client) }];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	if (operation === 'addManga' || operation === 'removeManga') {
		const id = positiveId(p('mangaId'));
		const assignment =
			operation === 'addManga'
				? choice(
						p('categoryAssignment', 'defaults'),
						['defaults', 'select', 'keep'],
						'category assignment',
					)
				: 'keep';
		let ids: number[] = [];
		if (assignment !== 'keep') {
			const all = await categories(client);
			ids =
				assignment === 'select'
					? selectedIds(p('categoryIds'))
					: all.filter((c) => c.default && !c.isDefaultCategory).map((c) => positiveId(c.id));
			validateCategories(all, ids);
		}
		const clear =
			operation === 'removeManga' && options.clearCategories !== undefined
				? bool(options.clearCategories)
				: false;
		const outcome = receipt([id]);
		let manga = await getManga(client, id, `categories { nodes { ${categoryFields} } }`);
		const currentIds = records(object(manga.categories).nodes).map((c) => c.id);
		ids = ids.filter((categoryId) => !currentIds.includes(categoryId));
		const inLibrary = operation === 'addManga';
		try {
			if (object(manga.user).inLibrary !== inLibrary) {
				const payload = await write(
					client,
					'updateManga',
					{ id, patch: { inLibrary } },
					`manga { ${client.mangaFields()} }`,
					outcome,
					[id],
				);
				manga = object(payload.manga);
			}
			if (ids.length || (clear && currentIds.length)) {
				const payload = await write(
					client,
					'updateMangaCategories',
					{ id, patch: clear ? { clearCategories: true } : { addToCategories: ids } },
					`manga { ${client.mangaFields()} categories { nodes { ${categoryFields} } } }`,
					outcome,
					[id],
				);
				manga = object(payload.manga);
			}
			return [
				{
					...outcome,
					status: (outcome.completedSteps as string[]).length ? 'success' : 'noOp',
					mangaId: id,
					processedIds: [id],
					manga: mangaOutput(manga),
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	throw new SuwayomiError('Unsupported library operation');
}
