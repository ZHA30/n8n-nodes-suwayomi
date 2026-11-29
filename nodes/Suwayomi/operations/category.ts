import {
	Client,
	bool,
	object,
	positiveId,
	records,
	SuwayomiError,
	type RecordData,
} from '../transport';
import { list, listOffset, order } from '../pagination';
import { afterWrite, categoryFields, choice, receipt, write, type Parameter } from '../shared';
export function categoryId(value: unknown): number {
	return value === 0 || value === '0' ? 0 : positiveId(value);
}

export async function categories(
	client: Client,
	maxPages = 1000,
	limit = Infinity,
	offset = 0,
): Promise<RecordData[]> {
	return (
		await list(
			client,
			'categories',
			'Category',
			categoryFields,
			limit,
			{},
			{},
			{ order: order('ORDER'), maxPages, offset },
		)
	).map((category) => ({ ...category, categoryId: categoryId(category.id) }));
}
export function validateCategories(
	all: RecordData[],
	ids: number[],
	allowDefault = false,
): RecordData[] {
	return ids.map((id) => {
		const target = all.find((category) => category.id === id);
		if (!target || (!allowDefault && target.isDefaultCategory))
			throw new SuwayomiError(
				'Choose categories owned by this account; the built-in category cannot be assigned, renamed, moved, or deleted',
			);
		return target;
	});
}
export async function categoryAction(
	client: Client,
	operation: string,
	p: Parameter,
	limit: number,
): Promise<RecordData[]> {
	const options = object(p('options', {}));
	if (operation === 'loadCategories')
		return categories(
			client,
			positiveId(options.maxPages ?? 1000),
			limit,
			listOffset(p('pagination', {}), limit),
		);
	const all = await categories(client);
	const outcome = receipt();
	if (operation === 'createCategory' || operation === 'editCategory') {
		const name = String(p('name', '')).trim();
		if (!name || name.toLowerCase() === 'default')
			throw new SuwayomiError('Enter a valid category name');
		const patch: RecordData = { name };
		let input: RecordData = patch;
		if (operation === 'editCategory') {
			const id = positiveId(p('categoryId'));
			validateCategories(all, [id]);
			const defaultSetting = choice(
				p('editDefaultCategory', 'keep'),
				['keep', 'enable', 'disable'],
				'default category setting',
			);
			if (defaultSetting !== 'keep') patch.default = defaultSetting === 'enable';
			if (all.some((c) => c.id !== id && c.name === name))
				throw new SuwayomiError('A category with this name already exists');
			input = { id, patch };
			outcome.requestedIds = [id];
		} else {
			if (all.some((c) => c.name === name))
				throw new SuwayomiError('A category with this name already exists');
			patch.default = bool(p('defaultCategory', false));
		}
		const payload = await write(
			client,
			operation === 'createCategory' ? 'createCategory' : 'updateCategory',
			input,
			`category { ${categoryFields} }`,
			outcome,
			outcome.requestedIds as number[],
		);
		try {
			const category = object(payload.category);
			return [
				{
					...outcome,
					status: 'success',
					processedIds: [positiveId(category.id)],
					categoryId: positiveId(category.id),
					category,
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	const id = positiveId(p('categoryId'));
	validateCategories(all, [id]);
	outcome.requestedIds = [id];
	if (operation === 'deleteCategory') {
		const payload = await write(
			client,
			'deleteCategory',
			{ categoryId: id },
			`category { ${categoryFields} } mangas { id }`,
			outcome,
			[id],
		);
		try {
			if (!payload.category) throw new SuwayomiError('Suwayomi did not confirm category deletion');
			return [
				{
					...outcome,
					status: 'success',
					processedIds: [id],
					categoryId: id,
					category: object(payload.category),
					affectedMangaIds: records(payload.mangas).map((m) => m.id),
				},
			];
		} catch (error) {
			afterWrite(error, outcome);
		}
	}
	if (operation === 'reorderCategories') {
		const targetId = positiveId(p('targetCategoryId'));
		validateCategories(all, [targetId]);
		if (targetId === id) return [{ ...outcome, categoryId: id }];
		const position =
			all.filter((c) => !c.isDefaultCategory).findIndex((c) => c.id === targetId) + 1;
		const payload = await write(
			client,
			'updateCategoryOrder',
			{ id, position },
			`categories { ${categoryFields} }`,
			outcome,
			[id],
		);
		return [
			{
				...outcome,
				status: 'success',
				processedIds: [id],
				categoryId: id,
				categories: payload.categories,
			},
		];
	}
	throw new SuwayomiError('Unsupported category operation');
}
