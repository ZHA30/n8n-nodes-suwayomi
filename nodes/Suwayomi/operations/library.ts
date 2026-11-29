import {
	Client,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	type RecordData,
} from '../transport';
import { list, listOffset, order } from '../pagination';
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
	webUiBooleanSetting,
	stateFilter,
	write,
	type Parameter,
} from '../shared';
import { categories, categoryId, validateCategories } from './category';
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
	const sortOptions = object(p('sort', {}));
	const options = object(p('options', {}));
	if (operation === 'loadCategory') {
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
		const id = categoryId(p('categoryId'));
		const [category] = validateCategories(await categories(client), [id], true);
		filter.categoryId = category.isDefaultCategory ? { isNull: true } : { equalTo: id };
		const sort = choice(
			sortOptions.sortBy ?? 'TITLE',
			[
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
		const direction = choice(sortOptions.sortDirection ?? 'ASC', ['ASC', 'DESC'], 'sort direction');
		const localSort = !['TITLE', 'IN_LIBRARY_AT'].includes(sort);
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
		const offset = listOffset(p('pagination', {}), limit);
		const result = await list(
			client,
			'mangas',
			'Manga',
			client.mangaFields(`${mangaStats} categories { nodes { ${categoryFields} } }`),
			localSort ? Infinity : limit,
			{},
			filter,
			{
				offset: localSort ? 0 : offset,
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
		return (localSort ? result.slice(offset, offset + limit) : result).map(mangaOutput);
	}
	if (operation === 'loadUpdateStatus') return [await updateStatus(client)];
	if (['updateLibrary', 'updateCategory', 'stopUpdate'].includes(operation)) {
		const outcome = receipt();
		if (operation !== 'stopUpdate') {
			const ids = operation === 'updateCategory' ? [categoryId(p('categoryId'))] : undefined;
			if (ids) validateCategories(await categories(client), ids, true);
			const current = await updateStatus(client);
			if (object(current.jobsInfo).isRunning)
				throw new SuwayomiError(
					'A shared library update is running; stop it before starting another update',
				);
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
		const inLibrary = operation === 'addManga';
		const outcome = receipt([id]);
		const mangaSelection = `manga { ${client.mangaFields()} categories { nodes { ${categoryFields} } } }`;
		let manga = await getManga(client, id, `categories { nodes { ${categoryFields} } }`);
		const currentIds = records(object(manga.categories).nodes)
			.filter((category) => !category.isDefaultCategory)
			.map((category) => positiveId(category.id));
		const patch: RecordData = {};
		if (inLibrary) {
			const assignment = choice(
				p('categoryAssignment', 'defaults'),
				['defaults', 'select'],
				'category assignment',
			);
			const all = await categories(client);
			const selection = p('categoryIds', []);
			if (assignment === 'select' && !Array.isArray(selection))
				throw new SuwayomiError('Select categories or leave the selection empty');
			const ids =
				assignment === 'select' && Array.isArray(selection)
					? [...new Set(selection.map(positiveId))]
					: all
							.filter((category) => category.default && !category.isDefaultCategory)
							.map((category) => positiveId(category.id));
			validateCategories(all, ids);
			const add = ids.filter((categoryId) => !currentIds.includes(categoryId));
			if (add.length) patch.addToCategories = add;
			if (assignment === 'select') {
				const remove = currentIds.filter((categoryId) => !ids.includes(categoryId));
				if (remove.length) patch.removeFromCategories = remove;
			}
		} else if (
			currentIds.length &&
			(await webUiBooleanSetting(client, 'removeMangaFromCategories'))
		) {
			patch.clearCategories = true;
		}
		try {
			if (object(manga.user).inLibrary !== inLibrary) {
				const payload = await write(
					client,
					'updateManga',
					{ id, patch: { inLibrary } },
					mangaSelection,
					outcome,
					[id],
				);
				manga = object(payload.manga);
			}
			if (Object.keys(patch).length) {
				const payload = await write(
					client,
					'updateMangaCategories',
					{ id, patch },
					mangaSelection,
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
