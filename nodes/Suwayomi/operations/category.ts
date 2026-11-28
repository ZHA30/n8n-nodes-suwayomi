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
import {
	afterWrite,
	categoryFields,
	choice,
	integer,
	receipt,
	write,
	type Parameter,
} from '../shared';
export async function categories(
	client: Client,
	maxPages = 1000,
	limit = Infinity,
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
			{ order: order('ORDER'), maxPages },
		)
	).map((category) => ({ ...category, categoryId: positiveId(category.id) }));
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
	if (operation === 'getMany')
		return categories(client, positiveId(options.maxPages ?? 1000), limit);
	const fields = object(p(operation === 'create' ? 'additionalFields' : 'updateFields', {}));
	const all = await categories(client);
	const outcome = receipt();
	if (operation === 'create' || operation === 'update') {
		const patch: RecordData = {};
		if (operation === 'create' || fields.name !== undefined) {
			const name = String(operation === 'create' ? p('name') : fields.name).trim();
			if (!name) throw new SuwayomiError('Enter a category name');
			if (name.toLowerCase() === 'default')
				throw new SuwayomiError('Default is reserved for the built-in category');
			patch.name = name;
		}
		if (fields.default !== undefined) patch.default = bool(fields.default);
		for (const key of ['includeInUpdate', 'includeInDownload'])
			if (fields[key] !== undefined)
				patch[key] = choice(fields[key], ['UNSET', 'INCLUDE', 'EXCLUDE'], key);
		if (operation === 'create' && fields.position !== undefined) {
			patch.order = positiveId(fields.position);
			if (Number(patch.order) > all.filter((c) => !c.isDefaultCategory).length + 1)
				throw new SuwayomiError('Position exceeds the number of categories plus one');
		}
		if (!Object.keys(patch).length) throw new SuwayomiError('Add at least one Update Field');
		let input: RecordData = patch;
		if (operation === 'update') {
			const id = positiveId(p('categoryId'));
			const [target] = validateCategories(all, [id], true);
			if (target.isDefaultCategory && (patch.name !== undefined || patch.default !== undefined))
				throw new SuwayomiError(
					'The built-in category only supports update and download inclusion settings',
				);
			if (patch.name !== undefined && all.some((c) => c.id !== id && c.name === patch.name))
				throw new SuwayomiError('A category with this name already exists');
			input = { id, patch };
			outcome.requestedIds = [id];
		} else if (all.some((c) => c.name === patch.name))
			throw new SuwayomiError('A category with this name already exists');
		const payload = await write(
			client,
			operation === 'create' ? 'createCategory' : 'updateCategory',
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
	if (operation === 'delete') {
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
	if (operation === 'move') {
		const position = integer(p('position'), 1, 'position');
		if (position > all.filter((c) => !c.isDefaultCategory).length)
			throw new SuwayomiError('Position exceeds the number of ordinary categories');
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
