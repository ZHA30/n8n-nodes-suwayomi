import { Client, object, positiveId, records, SuwayomiError, type RecordData } from '../transport';
import {
	afterWrite,
	categoryFields,
	chapterOutput,
	choice,
	getManga,
	mangaOutput,
	mangaStats,
	receipt,
	write,
	writeFailure,
	type Parameter,
} from '../shared';
import { categories, validateCategories } from './category';
import { chapterAction } from './chapter';
import { libraryAction } from './library';
export async function mangaAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit = 1,
): Promise<RecordData[]> {
	const id = positiveId(p('mangaId'));
	if (operation === 'addToLibrary' || operation === 'removeFromLibrary')
		return libraryAction(
			client,
			operation === 'addToLibrary' ? 'addManga' : 'removeManga',
			p,
			limit,
		);
	if (operation === 'getChapters') return chapterAction(client, operation, p, limit);
	if (operation === 'get') {
		const include = p('include', []) as string[];
		if (
			!Array.isArray(include) ||
			include.some((v) => !['categories', 'statistics', 'reading'].includes(v))
		)
			throw new SuwayomiError('Select valid Include fields');
		const extra = [
			include.includes('categories') ? `categories { nodes { ${categoryFields} } }` : '',
			include.includes('statistics') ? mangaStats : '',
			include.includes('reading')
				? 'user { firstUnreadChapter { id name } latestReadChapter { id name } lastReadChapter { id name user { lastReadAt } } }'
				: '',
		].join(' ');
		return [mangaOutput(await getManga(client, id, extra))];
	}
	if (operation === 'refresh') {
		const scope = choice(p('refreshScope', 'both'), ['both', 'manga', 'chapters'], 'refresh scope');
		const outcome = receipt([id]);
		let response;
		try {
			response = await client.graphql(
				`mutation SuwayomiAction($input: FetchMangaAndChaptersInput!) { fetchMangaAndChapters(input: $input) { manga { ${client.mangaFields()} } chapters { ${client.chapterFields()} } } }`,
				{ input: { id, fetchManga: scope !== 'chapters', fetchChapters: scope !== 'manga' } },
				true,
			);
		} catch (error) {
			writeFailure(error, outcome, [id]);
		}
		const { data, errors } = response;
		if (!data.fetchMangaAndChapters)
			writeFailure(
				new SuwayomiError(String(errors[0]?.message ?? 'Suwayomi did not return refresh data'), {
					writeUnknown: !errors.length || errors.some((error) => Array.isArray(error.path)),
				}),
				outcome,
				[id],
			);
		(outcome.completedSteps as string[]).push('fetchMangaAndChapters');
		try {
			const result = object(data.fetchMangaAndChapters);
			return [
				{
					status: errors.length ? 'partial' : 'success',
					mangaId: id,
					manga: mangaOutput(object(result.manga)),
					chapters: records(result.chapters).map(chapterOutput),
					errors,
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	if (operation === 'changeCategories') {
		const value = p('categoryIds', []);
		if (!Array.isArray(value))
			throw new SuwayomiError('Select categories or leave the selection empty');
		const ids = [...new Set(value.map(positiveId))];
		validateCategories(await categories(client), ids);
		const current = await getManga(client, id, `categories { nodes { ${categoryFields} } }`);
		const assigned = records(object(current.categories).nodes).map((category) =>
			positiveId(category.id),
		);
		if (assigned.length === ids.length && assigned.every((categoryId) => ids.includes(categoryId)))
			return [
				{
					...receipt([id]),
					mangaId: id,
					manga: mangaOutput(current),
					reason: 'Categories already match the selection',
				},
			];
		const patch = { clearCategories: true, ...(ids.length ? { addToCategories: ids } : {}) };
		const outcome = receipt([id]);
		const payload = await write(
			client,
			'updateMangaCategories',
			{ id, patch },
			`manga { ${client.mangaFields()} categories { nodes { ${categoryFields} } } }`,
			outcome,
			[id],
		);
		try {
			return [
				{
					...outcome,
					mangaId: id,
					status: 'success',
					processedIds: [id],
					manga: mangaOutput(object(payload.manga)),
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	throw new SuwayomiError('Unsupported manga operation');
}
