import { Client, object, positiveId, records, SuwayomiError, type RecordData } from '../transport';
import { afterWrite, chapterOutput, choice, receipt, write, type Parameter } from '../shared';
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
): Promise<RecordData[]> {
	if (operation === 'loadQueue') {
		const status = await queue(client);
		const items = records(status.queue).map((item) => ({
			...item,
			chapterId: positiveId(object(item.chapter).id),
			mangaId: positiveId(object(item.manga).id),
			chapter: chapterOutput(object(item.chapter)),
		}));
		return [{ ...queueSummary(status), queue: items }];
	}
	if (operation === 'retryFailed') {
		const status = await queue(client);
		const items = records(status.queue).filter((item) => item.state === 'ERROR');
		if (!items.length) return [{ ...receipt(), reason: 'No failed downloads' }];
		return [
			await chapterWrites(
				client,
				items.map((item) => positiveId(object(item.chapter).id)),
				'download',
			),
		];
	}
	const outcome = receipt();
	if (['startDownloads', 'pauseDownloads', 'clearQueue'].includes(operation)) {
		const name =
			operation === 'startDownloads'
				? 'startDownloader'
				: operation === 'pauseDownloads'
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
	if (operation === 'reorderQueue') {
		const id = positiveId(p('queueChapterId'));
		const targetId = positiveId(p('targetChapterId'));
		outcome.requestedIds = [id];
		outcome.chapterId = id;
		const current = await queue(client);
		const items = records(current.queue);
		const index = items.findIndex((item) => object(item.chapter).id === id);
		if (index === -1) return [{ ...outcome, reason: 'Chapter is no longer in the shared queue' }];
		const position = items.findIndex((item) => object(item.chapter).id === targetId);
		if (position === -1) throw new SuwayomiError('Target chapter is no longer in the shared queue');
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
