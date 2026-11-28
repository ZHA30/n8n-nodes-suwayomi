import {
	Client,
	object,
	positiveId,
	records,
	sourceId,
	SuwayomiError,
	type RecordData,
} from '../transport';
import {
	afterWrite,
	chapterOutput,
	choice,
	integer,
	present,
	receipt,
	write,
	type Parameter,
} from '../shared';
import { chapterWrites } from './chapter';
export async function queue(client: Client, detailed = true): Promise<RecordData> {
	const { data } = await client.graphql(
		`query SuwayomiQueue { downloadStatus { state queue { ${detailed ? client.downloadFields() : 'state'} } } }`,
	);
	return object(data.downloadStatus);
}
export function queueSummary(status: RecordData): RecordData {
	const items = records(status.queue);
	const countsByState: Record<string, number> = {
		QUEUED: 0,
		DOWNLOADING: 0,
		FINISHED: 0,
		ERROR: 0,
	};
	for (const item of items) {
		const state = choice(item.state, Object.keys(countsByState), 'download state');
		countsByState[state]++;
	}
	return {
		state: status.state,
		queueCount: items.length,
		countsByState,
		observedAt: new Date().toISOString(),
	};
}
export async function downloadAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	if (operation === 'getQueue') {
		const view = choice(p('queueOutput', 'items'), ['items', 'summary'], 'queue output');
		operation = view === 'summary' ? 'getStatus' : 'getMany';
	}
	if (operation === 'getStatus') return [queueSummary(await queue(client, false))];
	if (operation === 'getMany' || operation === 'retryFailed') {
		const filters = object(p('filters', {}));
		const state =
			operation === 'retryFailed'
				? 'ERROR'
				: present(filters.state)
					? choice(filters.state, ['QUEUED', 'DOWNLOADING', 'FINISHED', 'ERROR'], 'download state')
					: undefined;
		const mangaId = present(filters.mangaId) ? positiveId(filters.mangaId) : undefined;
		const source = present(filters.sourceId) ? sourceId(filters.sourceId) : undefined;
		const status = await queue(client);
		const items = records(status.queue).filter(
			(item) =>
				(!state || item.state === state) &&
				(!mangaId || object(item.manga).id === mangaId) &&
				(!source || object(item.manga).sourceId === source),
		);
		if (operation === 'getMany')
			return items.slice(0, limit).map((item) => ({
				...item,
				chapterId: positiveId(object(item.chapter).id),
				mangaId: positiveId(object(item.manga).id),
				chapter: chapterOutput(object(item.chapter)),
			}));
		if (!items.length) return [{ ...receipt(), reason: 'No failed downloads matched the filters' }];
		return [
			await chapterWrites(
				client,
				items.map((item) => positiveId(object(item.chapter).id)),
				'download',
			),
		];
	}
	const outcome = receipt();
	if (['start', 'stop', 'clear'].includes(operation)) {
		const name =
			operation === 'start'
				? 'startDownloader'
				: operation === 'stop'
					? 'stopDownloader'
					: 'clearDownloader';
		const payload = await write(
			client,
			name,
			{},
			'downloadStatus { state queue { state } }',
			outcome,
		);
		try {
			return [{ ...outcome, status: 'success', ...queueSummary(object(payload.downloadStatus)) }];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	if (operation === 'move') {
		const id = positiveId(p('chapterId'));
		const position = integer(p('position'), 0, 'position');
		outcome.requestedIds = [id];
		outcome.chapterId = id;
		const current = await queue(client);
		const items = records(current.queue);
		const index = items.findIndex((item) => object(item.chapter).id === id);
		if (index === -1) return [{ ...outcome, reason: 'Chapter is no longer in the shared queue' }];
		if (position >= items.length)
			throw new SuwayomiError('Position exceeds the current shared queue length');
		if (index === position)
			return [{ ...outcome, reason: 'Chapter is already at this position', position }];
		const payload = await write(
			client,
			'reorderChapterDownload',
			{ chapterId: id, to: position },
			'downloadStatus { state queue { position chapter { id } } }',
			outcome,
			[id],
		);
		try {
			const observed = records(object(payload.downloadStatus).queue).find(
				(item) => object(item.chapter).id === id,
			);
			return [
				{
					...outcome,
					status: observed ? 'success' : 'noOp',
					processedIds: observed ? [id] : [],
					requestedPosition: position,
					position: observed?.position ?? null,
					reason: observed
						? 'Observed position after the move'
						: 'Chapter left the queue during the move',
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	throw new SuwayomiError('Unsupported download operation');
}
