import {
	Client,
	bool,
	object,
	positiveId,
	records,
	SuwayomiError,
	type RecordData,
} from '../transport';
import { list, order } from '../pagination';
import type { IExecuteFunctions, INodeExecutionData, IDataObject } from 'n8n-workflow';
import {
	afterWrite,
	chapterOutput,
	choice,
	getChapter,
	getManga,
	integer,
	present,
	receipt,
	stateFilter,
	write,
	type Parameter,
} from '../shared';

export async function exportCbz(
	client: Client,
	p: Parameter,
	context: IExecuteFunctions,
): Promise<INodeExecutionData> {
	const id = positiveId(p('chapterId'));
	const field = p('binaryProperty', 'data');
	if (
		typeof field !== 'string' ||
		!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field) ||
		['__proto__', 'constructor', 'prototype'].includes(field)
	)
		throw new SuwayomiError('Enter a binary field name using letters, numbers, and underscores', {
			parameterError: true,
		});
	const options = object(p('options', {}));
	const maxBytes = positiveId(options.maxFileSize ?? 100) * 1024 * 1024;
	const timeout = positiveId(options.timeout ?? 120) * 1000;
	if (timeout > 3600000)
		throw new SuwayomiError('Request Timeout must not exceed 3600 seconds', {
			parameterError: true,
		});
	const chapter = await getChapter(client, id);
	if (!object(chapter.user).isDownloaded)
		throw new SuwayomiError(
			'Chapter is not downloaded for this account; use Download, wait for completion, then export again',
		);
	const { stream, fileName } = await client.archive(id, maxBytes, timeout);
	try {
		const binary = await context.helpers.prepareBinaryData(
			stream,
			fileName,
			'application/vnd.comicbook+zip',
		);
		return {
			json: {
				chapterId: id,
				mangaId: positiveId(chapter.mangaId),
				chapter: chapterOutput(chapter) as IDataObject,
				fileName,
			},
			binary: { [field]: binary },
		};
	} finally {
		stream.destroy();
	}
}

export async function targets(client: Client, ids: number[]): Promise<RecordData[]> {
	const found: RecordData[] = [];
	for (let i = 0; i < ids.length; i += 100) {
		const chunk = ids.slice(i, i + 100);
		found.push(
			...(await list(
				client,
				'chapters',
				'Chapter',
				client.chapterFields(),
				Infinity,
				{},
				{ id: { in: chunk } },
			)),
		);
	}
	const byId = new Map(found.map((c) => [c.id, c]));
	const missing = ids.filter((id) => !byId.has(id));
	if (missing.length)
		throw new SuwayomiError(
			`Chapter IDs no longer exist: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''}; refresh the manga and select chapters again`,
		);
	return ids.map((id) => byId.get(id)!);
}
export async function chapterWrites(
	client: Client,
	ids: number[],
	action: string,
	patch: RecordData = {},
	includeBookmarked = false,
): Promise<RecordData> {
	const chapters = await targets(client, ids);
	const outcome = receipt(ids);
	const candidates = chapters.filter((c) => {
		const user = object(c.user);
		const reason =
			action === 'deleteDownload' && !includeBookmarked && user.isBookmarked
				? 'Bookmarked chapter excluded'
				: action === 'deleteDownload' && !user.isDownloaded
					? 'No downloaded copy for this account'
					: action === 'download' && user.isDownloaded
						? 'Already downloaded for this account'
						: action === 'update' &&
							  Object.entries(patch).every(
									([key, value]) => key !== 'lastPageRead' && user[key] === value,
							  )
							? 'Selected fields already match'
							: undefined;
		if (reason) (outcome.skipped as RecordData[]).push({ id: c.id, reason });
		return !reason;
	});
	const candidateIds = candidates.map((c) => positiveId(c.id));
	for (let start = 0; start < candidateIds.length; start += 100) {
		const chunk = candidateIds.slice(start, start + 100);
		const name =
			action === 'update'
				? 'updateChapters'
				: action === 'download'
					? 'enqueueChapterDownloads'
					: action === 'cancelDownload'
						? 'dequeueChapterDownloads'
						: 'deleteDownloadedChapters';
		const selection =
			action === 'update' || action === 'deleteDownload'
				? `chapters { ${client.chapterFields()} }`
				: 'downloadStatus { state }';
		const payload = await write(
			client,
			name,
			{ ids: chunk, ...(action === 'update' ? { patch } : {}) },
			selection,
			outcome,
			chunk,
		);
		try {
			const results =
				action === 'update' || action === 'deleteDownload'
					? records(payload.chapters)
					: await targets(client, chunk);
			const missing = chunk.filter((id) => !results.some((c) => c.id === id));
			if (missing.length)
				throw new SuwayomiError('Suwayomi did not return all requested chapter results', {
					missingIds: missing,
				});
			const byId = new Map(results.map((c) => [c.id, c]));
			(outcome.results as RecordData[]).push(...chunk.map((id) => chapterOutput(byId.get(id)!)));
			(outcome.processedIds as number[]).push(...chunk);
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	return {
		...outcome,
		...(ids.length === 1 ? { chapterId: ids[0], mangaId: positiveId(chapters[0].mangaId) } : {}),
		status: candidateIds.length ? (action === 'download' ? 'accepted' : 'success') : 'noOp',
	};
}
export async function chapterAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	if (operation === 'get') {
		const chapter = chapterOutput(await getChapter(client, positiveId(p('chapterId'))));
		if (!bool(p('includeDownloadStatus', false))) return [chapter];
		const { data } = await client.graphql(
			'query SuwayomiChapterDownloadStatus { downloadStatus { state queue { state progress tries errorMessage chapter { id } } } }',
		);
		const status = object(data.downloadStatus);
		const entry = records(status.queue).find((item) => object(item.chapter).id === chapter.id);
		return [
			{
				...chapter,
				downloadStatus: {
					isDownloaded: object(chapter.user).isDownloaded,
					downloaderState: status.state,
					sharedQueue: entry
						? {
								state: entry.state,
								progress: entry.progress,
								tries: entry.tries,
								errorMessage: entry.errorMessage,
							}
						: null,
					observedAt: new Date().toISOString(),
				},
			},
		];
	}
	if (operation === 'getChapters') {
		const mangaId = positiveId(p('mangaId'));
		await getManga(client, mangaId);
		const filters = object(p('filters', {}));
		const filter: RecordData = {};
		for (const key of ['isRead', 'isDownloaded', 'isBookmarked']) {
			const state = stateFilter(filters[key]);
			if (state !== undefined) filter[key] = { equalTo: state };
		}
		const bounds: RecordData = {};
		for (const [key, op] of [
			['chapterFrom', 'greaterThanOrEqualTo'],
			['chapterTo', 'lessThanOrEqualTo'],
		]) {
			if (present(filters[key])) {
				if (typeof filters[key] !== 'number' || !Number.isFinite(filters[key]))
					throw new SuwayomiError('Enter a finite chapter number');
				bounds[op] = filters[key];
			}
		}
		if (
			present(filters.chapterFrom) &&
			present(filters.chapterTo) &&
			Number(filters.chapterFrom) > Number(filters.chapterTo)
		)
			throw new SuwayomiError('Chapter Number To must not be less than From');
		if (Object.keys(bounds).length) filter.chapterNumber = bounds;
		const excluded =
			filters.excludedScanlators === undefined
				? []
				: records(object(filters.excludedScanlators).entries ?? []).map((entry) => {
						if (typeof entry.name !== 'string' || !entry.name.trim())
							throw new SuwayomiError('Enter each excluded scanlator name');
						return entry.name;
					});
		if (excluded.length)
			filter.or = [{ scanlator: { isNull: true } }, { scanlator: { notIn: excluded } }];
		const options = object(p('options', {}));
		return (
			await list(
				client,
				'chapters',
				'Chapter',
				client.chapterFields(),
				limit,
				{ mangaId },
				filter,
				{
					order: order(
						choice(
							p('sortBy', 'SOURCE_ORDER'),
							['SOURCE_ORDER', 'CHAPTER_NUMBER', 'UPLOAD_DATE', 'FETCHED_AT'],
							'sort field',
						),
						choice(p('sortDirection', 'DESC'), ['ASC', 'DESC'], 'sort direction'),
					),
					maxPages: positiveId(options.maxPages ?? 1000),
				},
			)
		).map(chapterOutput);
	}
	if (operation === 'update') {
		const ids = [positiveId(p('chapterId'))];
		const fields = object(p('updateFields', {}));
		const patch: RecordData = {};
		for (const key of ['isRead', 'isBookmarked'])
			if (fields[key] !== undefined) patch[key] = bool(fields[key]);
		if (fields.lastPageRead !== undefined)
			patch.lastPageRead = integer(fields.lastPageRead, 0, 'page index');
		if (!Object.keys(patch).length) throw new SuwayomiError('Add at least one Update Field');
		return [await chapterWrites(client, ids, 'update', patch)];
	}
	if (['download', 'cancelDownload', 'deleteDownload'].includes(operation)) {
		const ids = [positiveId(p('chapterId'))];
		const options = object(p('options', {}));
		return [
			await chapterWrites(
				client,
				ids,
				operation,
				{},
				operation === 'deleteDownload' && options.includeBookmarked !== undefined
					? bool(options.includeBookmarked)
					: false,
			),
		];
	}
	throw new SuwayomiError('Unsupported chapter operation');
}
