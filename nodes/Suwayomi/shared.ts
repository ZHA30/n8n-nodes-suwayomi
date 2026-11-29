import { Client, object, positiveId, records, SuwayomiError, type RecordData } from './transport';

export type Parameter = (name: string, fallback?: unknown) => unknown;
export const categoryFields =
	'id name order default isDefaultCategory includeInUpdate includeInDownload';
export const sourceFields =
	'id name displayName lang homeUrl iconUrl supportsLatest isConfigurable contentWarning';
export const userStats = 'downloadCount unreadCount bookmarkCount';
export const mangaStats = `chapters { totalCount } hasDuplicateChapters user { ${userStats} lastReadChapter { id user { lastReadAt } } } latestUploadedChapter { id uploadDate } latestFetchedChapter { id fetchedAt }`;

export function choice(value: unknown, values: string[], label = 'option'): string {
	if (typeof value !== 'string' || !values.includes(value))
		throw new SuwayomiError(`Select a valid ${label}`);
	return value;
}
export function integer(value: unknown, minimum = 0, label = 'value'): number {
	const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
	if (
		typeof number !== 'number' ||
		!Number.isInteger(number) ||
		number < minimum ||
		number > 2147483647
	)
		throw new SuwayomiError(`Enter a ${label} between ${minimum} and 2147483647`);
	return number;
}
export function present(value: unknown): boolean {
	return value !== undefined && value !== null && value !== '';
}
export function escapeLike(value: unknown): string {
	return String(value).replace(/[\\%_]/g, '\\$&');
}
export async function webUiBooleanSetting(client: Client, setting: string): Promise<boolean> {
	const { data } = await client.graphql(
		'query SuwayomiWebUiSetting($condition: MetaConditionInput!) { metas(first: 1, condition: $condition) { nodes { value } } }',
		{ condition: { key: `webUI_${setting}` } },
	);
	return records(object(data.metas).nodes)[0]?.value === 'true';
}
export function iso(value: unknown, milliseconds = false): string | null {
	if (value == null || value === '0' || value === 0) return null;
	if ((typeof value !== 'string' && typeof value !== 'number') || !/^-?\d+$/.test(String(value)))
		throw new SuwayomiError('Suwayomi returned an invalid timestamp');
	const timestamp = Number(value) * (milliseconds ? 1 : 1000);
	if (!Number.isSafeInteger(timestamp) || !Number.isFinite(new Date(timestamp).getTime()))
		throw new SuwayomiError('Suwayomi returned an out-of-range timestamp');
	return new Date(timestamp).toISOString();
}
export function mangaOutput(record: RecordData): RecordData {
	const user = object(record.user);
	return {
		...record,
		mangaId: positiveId(record.id),
		lastFetchedAtIso: iso(record.lastFetchedAt),
		chaptersLastFetchedAtIso: iso(record.chaptersLastFetchedAt),
		user: { ...user, inLibraryAtIso: iso(user.inLibraryAt) },
	};
}
export function chapterOutput(record: RecordData): RecordData {
	const user = object(record.user);
	return {
		...record,
		chapterId: positiveId(record.id),
		fetchedAtIso: iso(record.fetchedAt),
		uploadDateIso: iso(record.uploadDate),
		user: { ...user, lastReadAtIso: iso(user.lastReadAt) },
	};
}
export function timeWindow(filters: RecordData): RecordData {
	const parse = (value: unknown): number => {
		if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value))
			throw new SuwayomiError('Use a date and time with an explicit timezone');
		const time = Date.parse(value);
		if (!Number.isFinite(time)) throw new SuwayomiError('Enter a valid date and time');
		return Math.ceil(time / 1000);
	};
	const since = present(filters.since) ? parse(filters.since) : undefined;
	const until = present(filters.until) ? parse(filters.until) : undefined;
	if (since !== undefined && until !== undefined && since >= until)
		throw new SuwayomiError('Until must be later than Since');
	return {
		...(since !== undefined ? { greaterThanOrEqualTo: String(since) } : {}),
		...(until !== undefined ? { lessThan: String(until) } : {}),
	};
}
export function stateFilter(value: unknown): boolean | undefined {
	if (value === undefined || value === 'any') return undefined;
	return choice(value, ['yes', 'no'], 'state filter') === 'yes';
}
export function receipt(ids: number[] = []): RecordData {
	return {
		status: 'noOp',
		requestedIds: ids,
		processedIds: [],
		skipped: [],
		unknownIds: [],
		results: [],
		completedSteps: [],
	};
}
export async function write(
	client: Client,
	name: string,
	input: RecordData,
	selection: string,
	outcome: RecordData,
	ids: number[] = [],
): Promise<RecordData> {
	try {
		const data = await client.mutate(name, input, selection);
		(outcome.completedSteps as string[]).push(name);
		return data;
	} catch (error) {
		writeFailure(error, outcome, ids);
	}
}
export function writeFailure(error: unknown, outcome: RecordData, ids: number[] = []): never {
	const failure =
		error instanceof SuwayomiError ? error : new SuwayomiError('Suwayomi write failed');
	const unknown = failure.details.writeUnknown === true;
	const skipped = (outcome.skipped as RecordData[]).map((entry) => entry.id);
	throw new SuwayomiError(failure.message, {
		...failure.details,
		writeOutcome: {
			...outcome,
			status: unknown
				? 'unknown'
				: (outcome.completedSteps as string[]).length
					? 'partial'
					: 'failed',
			unknownIds: unknown ? ids : [],
			unprocessedIds: (outcome.requestedIds as number[]).filter(
				(id) =>
					!(outcome.processedIds as number[]).includes(id) &&
					!skipped.includes(id) &&
					(!unknown || !ids.includes(id)),
			),
		},
	});
}
export function afterWrite(error: unknown, outcome: RecordData): never {
	const failure =
		error instanceof SuwayomiError
			? error
			: new SuwayomiError('Unable to read the result after writing');
	if (failure.details.writeOutcome) throw failure;
	throw new SuwayomiError(failure.message, {
		...failure.details,
		writeOutcome: { ...outcome, status: 'partial' },
	});
}
export async function getManga(client: Client, id: number, extra = ''): Promise<RecordData> {
	const { data } = await client.graphql(
		`query SuwayomiManga($id: Int!) { manga(id: $id) { ${client.mangaFields(extra)} } }`,
		{ id },
	);
	return object(data.manga);
}
export async function getChapter(client: Client, id: number): Promise<RecordData> {
	const { data } = await client.graphql(
		`query SuwayomiChapter($id: Int!) { chapter(id: $id) { ${client.chapterFields()} } }`,
		{ id },
	);
	return object(data.chapter);
}
