import { createHash } from 'node:crypto';
import type { ResourceMapperField, ResourceMapperFields } from 'n8n-workflow';
import { object, records, SuwayomiError, type RecordData } from './transport';

type Leaf = { definition: RecordData; label: string; path: number[]; key: string };
function leaves(source: string, definitions: RecordData[]): Leaf[] {
	const signature = createHash('sha256')
		.update(JSON.stringify({ source, definitions }))
		.digest('hex')
		.slice(0, 16);
	const walk = (items: RecordData[], parents: string[] = []): Leaf[] =>
		items.flatMap((definition) => {
			const label = [...parents, String(definition.name)].join(' / ');
			if (definition.type === 'GroupFilter')
				return walk(records(definition.filters), [...parents, String(definition.name)]);
			if (['HeaderFilter', 'SeparatorFilter'].includes(String(definition.type))) return [];
			const path = definition.path as number[];
			return [{ definition, label, path, key: `f_${signature}_${path.join('_')}` }];
		});
	return walk(definitions);
}
export function filterFields(source: string, definitions: RecordData[]): ResourceMapperFields {
	const fields: ResourceMapperField[] = [];
	for (const { definition, label, key } of leaves(source, definitions)) {
		const base = {
			displayName: label,
			defaultMatch: false,
			canBeUsedToMatch: false,
			required: false,
			display: true,
		};
		if (definition.type === 'SortFilter') {
			const selection = definition.default == null ? {} : object(definition.default);
			fields.push({
				...base,
				id: `${key}_index`,
				displayName: `${label} / Sort By`,
				type: 'options',
				options: (definition.values as string[]).map((name, value) => ({ name, value })),
				defaultValue: (selection.index as number) ?? null,
				removed: selection.index === undefined,
			});
			fields.push({
				...base,
				id: `${key}_ascending`,
				displayName: `${label} / Ascending`,
				type: 'boolean',
				defaultValue: (selection.ascending as boolean) ?? true,
				removed: selection.index === undefined,
			});
		} else if (definition.type === 'SelectFilter') {
			fields.push({
				...base,
				id: key,
				type: 'options',
				options: (definition.values as string[]).map((name, value) => ({ name, value })),
				defaultValue: definition.default as number,
			});
		} else if (definition.type === 'TriStateFilter') {
			fields.push({
				...base,
				id: key,
				type: 'options',
				options: [
					{ name: 'Ignore', value: 'IGNORE' },
					{ name: 'Include', value: 'INCLUDE' },
					{ name: 'Exclude', value: 'EXCLUDE' },
				],
				defaultValue: definition.default as string,
			});
		} else if (definition.type === 'CheckBoxFilter' || definition.type === 'TextFilter') {
			fields.push({
				...base,
				id: key,
				type: definition.type === 'CheckBoxFilter' ? 'boolean' : 'string',
				defaultValue: definition.default as string | boolean,
			});
		} else throw new SuwayomiError('This source returned an unsupported filter type');
	}
	return {
		fields,
		...(!fields.length
			? {
					emptyFieldsNotice:
						'This source has no configurable filters; execution will use its defaults',
				}
			: {}),
	};
}
export function formChanges(
	source: string,
	definitions: RecordData[],
	mapping: unknown,
): RecordData[] {
	const config = object(mapping);
	if (config.mappingMode !== undefined && config.mappingMode !== 'defineBelow')
		throw new SuwayomiError(
			'Define source filter values in the form; automatic input mapping is not supported',
		);
	const values = config.value == null ? {} : object(config.value);
	const fields = filterFields(source, definitions).fields;
	const allowed = new Set(fields.map((field) => field.id));
	for (const key of Object.keys(values)) {
		if (!allowed.has(key))
			throw new SuwayomiError(
				'Source or filter definitions changed; refresh the filter fields and select values again',
			);
	}
	const removed = new Set(
		config.schema === undefined
			? []
			: records(config.schema)
					.filter((field) => field.removed)
					.map((field) => field.id),
	);
	const supplied = (key: string) =>
		!removed.has(key) && values[key] !== undefined && values[key] !== null;
	return leaves(source, definitions).flatMap(({ definition, path, key }) => {
		if (definition.type === 'SortFilter') {
			if (!supplied(`${key}_index`) && !supplied(`${key}_ascending`)) return [];
			const fallback = definition.default == null ? {} : object(definition.default);
			const index = supplied(`${key}_index`) ? values[`${key}_index`] : fallback.index;
			if (index === undefined)
				throw new SuwayomiError('Select a sort field before setting its direction');
			return [
				{
					path,
					type: 'sort',
					value: {
						index,
						ascending: supplied(`${key}_ascending`)
							? values[`${key}_ascending`]
							: (fallback.ascending ?? true),
					},
				},
			];
		}
		const types: Record<string, string> = {
			TextFilter: 'text',
			CheckBoxFilter: 'checkbox',
			SelectFilter: 'select',
			TriStateFilter: 'triState',
		};
		return supplied(key)
			? [{ path, type: types[String(definition.type)], value: values[key] }]
			: [];
	});
}
