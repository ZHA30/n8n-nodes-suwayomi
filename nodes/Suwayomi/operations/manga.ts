import { Client, object, positiveId, records, SuwayomiError, type RecordData } from '../transport';
import {
	afterWrite,
	categoryFields,
	chapterOutput,
	getManga,
	mangaOutput,
	mangaStats,
	receipt,
	write,
	writeFailure,
	type Parameter,
} from '../shared';
import { categories, validateCategories } from './category';
import { loadChapters } from './chapter';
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
	if (operation === 'loadChapters') return loadChapters(client, p, limit);
	if (operation === 'loadDetails') {
		const fields = `categories { nodes { ${categoryFields} } } ${mangaStats} user { firstUnreadChapter { id name } }`;
		return [mangaOutput(await getManga(client, id, fields))];
	}
	if (operation === 'refresh') {
		const outcome = receipt([id]);
		let response;
		try {
			response = await client.graphql(
				`mutation SuwayomiAction($input: FetchMangaAndChaptersInput!) { fetchMangaAndChapters(input: $input) { manga { ${client.mangaFields()} } chapters { ${client.chapterFields()} } } }`,
				{ input: { id, fetchManga: true, fetchChapters: true } },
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
	if (operation === 'setCategories') {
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
