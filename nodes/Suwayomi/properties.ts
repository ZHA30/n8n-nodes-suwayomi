import type { INodeProperties } from 'n8n-workflow';
const show = (resource: string, operation: string[], extra: Record<string, unknown[]> = {}) => ({
	show: { resource: [resource], operation, ...extra },
});
type Action = [name: string, value: string, action: string];
export const operations: Record<string, Action[]> = {
	library: [
		['Get Manga', 'getManga', 'Get manga from the library'],
		['Get Update Status', 'getUpdateStatus', 'Get the library update status'],
		['Update Library', 'startUpdate', 'Update the library'],
		['Stop Update', 'stopUpdate', 'Stop the library update'],
	],
	updates: [['Get Updates', 'getMany', 'Get chapter updates']],
	history: [['Get History', 'getMany', 'Get reading history']],
	browse: [
		['Get Sources', 'getSources', 'Get available sources'],
		['Get Source', 'getSource', 'Get a source'],
		['Browse Source', 'browseSource', 'Browse manga in a source'],
	],
	manga: [
		['Get', 'get', 'Get a manga'],
		['Get Chapters', 'getChapters', 'Get chapters of a manga'],
		['Refresh', 'refresh', 'Refresh a manga and chapters'],
		['Add to Library', 'addToLibrary', 'Add a manga to the library'],
		['Remove from Library', 'removeFromLibrary', 'Remove a manga from the library'],
		['Change Categories', 'changeCategories', 'Change manga categories'],
	],
	chapter: [
		['Get', 'get', 'Get a chapter'],
		['Update', 'update', 'Update chapter reading state and bookmark'],
		['Download', 'download', 'Download a chapter'],
		['Cancel Download', 'cancelDownload', 'Cancel a chapter download'],
		['Delete Download', 'deleteDownload', 'Delete a chapter download'],
		['Export CBZ', 'exportCbz', 'Export a downloaded chapter as CBZ'],
	],
	category: [
		['Get Categories', 'getMany', 'Get categories'],
		['Create', 'create', 'Create a category'],
		['Update', 'update', 'Update a category'],
		['Delete', 'delete', 'Delete a category'],
		['Move', 'move', 'Move a category'],
	],
	download: [
		['Get Queue', 'getQueue', 'Get the download queue'],
		['Start', 'start', 'Start downloads'],
		['Stop', 'stop', 'Stop downloads'],
		['Retry Failed', 'retryFailed', 'Retry failed downloads'],
		['Clear Queue', 'clear', 'Clear the download queue'],
		['Move', 'move', 'Move a download queue item'],
	],
	backup: [['Export', 'export', 'Export a Suwayomi backup']],
	api: [['Execute', 'request', 'Make a custom Suwayomi API call']],
};
const names: Record<string, string> = {
	library: 'Library',
	updates: 'Updates',
	history: 'History',
	browse: 'Browse',
	manga: 'Manga',
	chapter: 'Chapter',
	category: 'Categories',
	download: 'Download Queue',
	backup: 'Backup',
	api: 'Custom API Call',
};
const options = (
	displayName: string,
	name: string,
	values: [string, string][],
	defaultValue = values[0][1],
): INodeProperties => ({
	displayName,
	name,
	type: 'options',
	default: defaultValue,
	options: values.map(([label, value]) => ({ name: label, value })),
});
const text = (displayName: string, name: string, description?: string): INodeProperties => ({
	displayName,
	name,
	type: 'string',
	default: '',
	...(description ? { description } : {}),
});
const number = (
	displayName: string,
	name: string,
	minimum = 1,
	defaultValue = 0,
): INodeProperties => ({
	displayName,
	name,
	type: 'number',
	default: defaultValue,
	typeOptions: { minValue: minimum, numberPrecision: 0 },
});
const boolean = (
	displayName: string,
	name: string,
	defaultValue: boolean,
	description: string,
): INodeProperties => {
	const property: INodeProperties = {
		displayName,
		name,
		type: 'boolean',
		default: false,
		description,
	};
	property.default = defaultValue;
	return property;
};
const collection = (
	displayName: string,
	name: string,
	children: INodeProperties[],
	resource: string,
	ops: string[],
	extra: Record<string, unknown[]> = {},
): INodeProperties => ({
	displayName,
	name,
	type: 'collection',
	placeholder: `Add ${displayName === 'Filters' ? 'Filter' : displayName === 'Update Fields' ? 'Field' : 'Option'}`,
	default: {},
	displayOptions: show(resource, ops, extra),
	options: children,
});
const triState = (displayName: string, name: string): INodeProperties =>
	options(displayName, name, [
		['Any', 'any'],
		['Yes', 'yes'],
		['No', 'no'],
	]);
const categoryOption = (
	displayName = 'Category',
	name = 'categoryId',
	method = 'getCategories',
): INodeProperties => ({
	displayName,
	name,
	type: 'options',
	default: '',
	typeOptions: { loadOptionsMethod: method },
	description: 'Choose a category from the list, or specify its ID using an expression',
});
const categorySelect = (
	resource: string,
	ops: string[],
	method: string,
	extra: Record<string, unknown[]> = {},
): INodeProperties => ({
	displayName: 'Categories',
	name: 'categoryIds',
	type: 'multiOptions',
	default: [],
	required: true,
	typeOptions: { loadOptionsMethod: method },
	displayOptions: show(resource, ops, extra),
	description: 'Choose categories from the list, or specify their IDs using an expression',
});
const maxPages = (defaultValue = 1000): INodeProperties => ({
	...number('Maximum Pages', 'maxPages', 1, defaultValue),
	description: 'Fail if this page budget is exhausted before the requested results are complete',
});
const listShow = {
	show: {
		resource: Object.keys(operations),
		operation: ['getMany', 'getChapters', 'getManga', 'getSources', 'browseSource'],
	},
};
const pageOptions = (resource: string) =>
	collection('Options', 'options', [maxPages()], resource, ['getMany']);
const includePolicy = (label: string, name: string) =>
	options(label, name, [
		['Use Server Rules', 'UNSET'],
		['Include', 'INCLUDE'],
		['Exclude', 'EXCLUDE'],
	]);
const categoryFields = (update: boolean): INodeProperties[] => [
	...(update ? [text('Name', 'name')] : []),
	boolean(
		'Default for New Manga',
		'default',
		false,
		'Whether this category is automatically selected when manga are added',
	),
	includePolicy('Include in Download', 'includeInDownload'),
	includePolicy('Include in Update', 'includeInUpdate'),
	...(!update ? [number('Position', 'position', 1, 1)] : []),
];
const downloadFilters = [
	number('Manga ID', 'mangaId'),
	text('Source ID', 'sourceId', 'Exact source ID as a string'),
];
function propertiesMangaLocator(): INodeProperties {
	return {
		displayName: 'Manga',
		name: 'mangaId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchMangas', searchable: true },
			},
			{ displayName: 'By ID', name: 'id', type: 'string', placeholder: '7' },
		],
		description: 'Select the manga whose chapters you want to choose from',
	};
}
export const backupFlags = [
	['Categories', 'includeCategories'],
	['Chapters', 'includeChapters'],
	['Client Data', 'includeClientData'],
	['History', 'includeHistory'],
	['Library Entries', 'includeManga'],
	['Server Settings', 'includeServerSettings'],
	['Tracking', 'includeTracking'],
] as const;

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		default: 'library',
		options: Object.keys(operations).map((value) => ({ name: names[value], value })),
	},
	...Object.entries(operations).map(([resource, actions]): INodeProperties => {
		const property: INodeProperties = {
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			default: 'getMany',
			displayOptions: { show: { resource: [resource] } },
			options: actions.map(([name, value, action]) => ({ name, value, action })),
		};
		if (resource === 'library') property.default = 'getManga';
		if (resource === 'browse') property.default = 'getSources';
		if (resource === 'download') property.default = 'getQueue';
		if (resource === 'manga' || resource === 'chapter') property.default = 'get';
		if (resource === 'backup') property.default = 'export';
		if (resource === 'api') property.default = 'request';
		return property;
	}),
	{
		...collection(
			'Backup Contents',
			'backupContents',
			backupFlags.map(([label, key]) =>
				boolean(
					label,
					key,
					true,
					key === 'includeServerSettings'
						? 'Whether to include server settings, which requires permission to manage settings'
						: `Whether to include ${label.toLowerCase()}`,
				),
			),
			'backup',
			['export'],
		),
		description: 'Suwayomi uses its defaults for any contents you leave unset',
	},
	{
		displayName: 'Source',
		name: 'sourceId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: {
			show: {
				resource: ['browse'],
				operation: ['getSource', 'browseSource'],
			},
		},
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchSources', searchable: true },
			},
			{ displayName: 'By ID', name: 'id', type: 'string', placeholder: '1234567890123456789' },
		],
		description: 'Source IDs are exact 64-bit integer strings; local source is 0',
	},
	...(
		[
			[
				'manga',
				['get', 'getChapters', 'refresh', 'changeCategories', 'addToLibrary', 'removeFromLibrary'],
			],
		] as [string, string[]][]
	).map(
		([resource, ops]): INodeProperties => ({
			displayName: 'Manga',
			name: 'mangaId',
			type: 'resourceLocator',
			default: { mode: 'list', value: '' },
			required: true,
			displayOptions: show(resource, ops),
			modes: [
				{
					displayName: 'From List',
					name: 'list',
					type: 'list',
					typeOptions: { searchListMethod: 'searchMangas', searchable: true },
				},
				{
					displayName: 'By ID',
					name: 'id',
					type: 'string',
					placeholder: '7',
					validation: [
						{
							type: 'regex',
							properties: {
								regex: '^[1-9][0-9]*$',
								errorMessage: 'Enter a positive manga ID; 0 is not valid',
							},
						},
					],
				},
			],
			description: 'Choose stored manga or enter its ID; source IDs and manga IDs are different',
		}),
	),
	{
		...propertiesMangaLocator(),
		displayOptions: show(
			'chapter',
			['get', 'update', 'download', 'cancelDownload', 'deleteDownload', 'exportCbz'],
			{ '/chapterId.mode': ['list'] },
		),
	},
	...['chapter', 'download'].map(
		(resource): INodeProperties => ({
			displayName: 'Chapter',
			name: 'chapterId',
			type: 'resourceLocator',
			default: { mode: resource === 'chapter' ? 'list' : 'id', value: '' },
			required: true,
			displayOptions: show(
				resource,
				resource === 'chapter'
					? ['get', 'update', 'download', 'cancelDownload', 'deleteDownload', 'exportCbz']
					: ['move'],
			),
			modes: [
				...(resource === 'chapter'
					? [
							{
								displayName: 'From Manga',
								name: 'list',
								type: 'list' as const,
								typeOptions: { searchListMethod: 'searchChapters', searchable: true },
							},
						]
					: []),
				{ displayName: 'By ID', name: 'id', type: 'string', placeholder: '11' },
			],
			typeOptions: { loadOptionsDependsOn: ['mangaId.value'] },
			description: 'Choose a chapter of the selected manga, or enter its positive chapter ID',
		}),
	),
	{
		...categoryOption(),
		required: true,
		displayOptions: show('category', ['update', 'delete', 'move']),
	},
	{ ...text('Name', 'name'), required: true, displayOptions: show('category', ['create']) },
	{
		...number('Position', 'position', 1, 1),
		required: true,
		displayOptions: show('category', ['move']),
		description: 'One-based position among ordinary categories',
	},
	{
		...number('Position', 'position', 0, 0),
		required: true,
		displayOptions: show('download', ['move']),
		description: 'Zero-based position in the shared server queue',
	},
	{
		...options('Browse', 'browseType', [
			['Popular', 'popular'],
			['Latest', 'latest'],
			['Search', 'search'],
		]),
		displayOptions: show('browse', ['browseSource']),
	},
	{
		...options('Output', 'queueOutput', [
			['Queue Items', 'items'],
			['Summary', 'summary'],
		]),
		displayOptions: show('download', ['getQueue']),
		description:
			'Items returns one item per queue entry; Summary returns one snapshot even when the queue is empty',
	},
	{
		...text('Query', 'query', 'Leave empty to search using only source filters'),
		displayOptions: show('browse', ['browseSource'], { browseType: ['search'] }),
	},
	{
		...options('Filter Input', 'filterMode', [
			['From Source Form', 'form'],
			['JSON', 'json'],
		]),
		displayOptions: show('browse', ['browseSource'], { browseType: ['search'] }),
	},
	{
		displayName: 'Source Filters',
		name: 'sourceFilters',
		type: 'resourceMapper',
		default: {
			mappingMode: 'defineBelow',
			value: null,
			matchingColumns: [],
			schema: [],
			attemptToConvertTypes: false,
			convertFieldsToString: false,
		},
		displayOptions: show('browse', ['browseSource'], {
			browseType: ['search'],
			filterMode: ['form'],
		}),
		typeOptions: {
			loadOptionsDependsOn: ['sourceId.value'],
			resourceMapper: {
				resourceMapperMethod: 'getSourceFilterFields',
				mode: 'add',
				valuesLabel: 'Filter Values',
				fieldWords: { singular: 'filter', plural: 'filters' },
				addAllFields: true,
				supportAutoMap: false,
				allowEmptyValues: true,
				hideNoDataError: true,
			},
		},
		description:
			'Fields and choices are loaded from the selected source; refresh after extension updates',
	},
	{
		displayName: 'Filter Changes',
		name: 'filterChanges',
		type: 'json',
		default: '[]',
		displayOptions: show('browse', ['browseSource'], {
			browseType: ['search'],
			filterMode: ['json'],
		}),
		description:
			'Array of {path, type, value}; paths use zero-based positions in the source filter tree',
	},
	{
		...options('Category Assignment', 'categoryAssignment', [
			['Use Default Categories', 'defaults'],
			['Select Categories', 'select'],
			['Keep Categories', 'keep'],
		]),
		displayOptions: show('manga', ['addToLibrary']),
	},
	categorySelect('manga', ['addToLibrary'], 'getAssignableCategories', {
		categoryAssignment: ['select'],
	}),
	{
		...options('Scope', 'updateScope', [
			['Entire Library', 'entireLibrary'],
			['Selected Categories', 'categories'],
		]),
		displayOptions: show('library', ['startUpdate']),
		description:
			'Starting an update resets the shared updater; selected categories still follow manga eligibility rules',
	},
	categorySelect('library', ['startUpdate'], 'getCategories', { updateScope: ['categories'] }),
	{
		...options('Scope', 'refreshScope', [
			['Metadata and Chapters', 'both'],
			['Metadata', 'manga'],
			['Chapters', 'chapters'],
		]),
		displayOptions: show('manga', ['refresh']),
		description:
			'Fetch from the source; stored data and source errors can be returned with partial status',
	},
	{
		...categorySelect('manga', ['changeCategories'], 'getAssignableCategories'),
		required: false,
		description: 'The complete category selection; leave empty to make the manga uncategorized',
	},
	{
		displayName: 'Include',
		name: 'include',
		type: 'multiOptions',
		default: [],
		displayOptions: show('manga', ['get']),
		options: [
			{ name: 'Categories', value: 'categories' },
			{ name: 'Reading Relations', value: 'reading' },
			{ name: 'Statistics', value: 'statistics' },
		],
	},
	collection(
		'Options',
		'options',
		[
			{
				...number('Maximum File Size (MiB)', 'maxFileSize', 1, 100),
				description: 'Stop the transfer if the actual archive exceeds this size',
			},
			{
				...number('Request Timeout (Seconds)', 'timeout', 1, 120),
				description: 'Timeout for the archive HTTP request',
			},
		],
		'chapter',
		['exportCbz'],
	),
	{
		...text('Put Output File in Field', 'binaryProperty', 'Binary field for the exported CBZ file'),
		default: 'data',
		required: true,
		displayOptions: show('chapter', ['exportCbz']),
	},
	{
		displayName:
			'Exports an existing complete chapter download as CBZ without marking it as read. Download the chapter first if needed.',
		name: 'archiveNotice',
		type: 'notice',
		default: '',
		displayOptions: show('chapter', ['exportCbz']),
	},
	collection(
		'Update Fields',
		'updateFields',
		[
			boolean('Bookmarked', 'isBookmarked', false, 'Whether the chapter is bookmarked'),
			boolean(
				'Read',
				'isRead',
				true,
				'Whether the chapter is read; this alone does not record a reading timestamp or reset progress',
			),
			{
				...number('Last Page Read', 'lastPageRead', 0, 0),
				description:
					'Zero-based page index; even 0 records reading history and may trigger configured KOReader sync',
			},
		],
		'chapter',
		['update'],
	),
	{
		...boolean(
			'Return All',
			'returnAll',
			false,
			'Whether to return all results or only up to a given limit',
		),
		displayOptions: listShow,
	},
	{
		...number('Limit', 'limit', 1, 50),
		displayOptions: { show: { ...listShow.show, returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		...boolean('Return All', 'returnAll', false, 'Whether to return all queue items'),
		displayOptions: show('download', ['getQueue'], { queueOutput: ['items'] }),
	},
	{
		...number('Limit', 'limit', 1, 50),
		displayOptions: show('download', ['getQueue'], { queueOutput: ['items'], returnAll: [false] }),
	},
	{
		...options(
			'Sort By',
			'sortBy',
			[
				['Date Added', 'IN_LIBRARY_AT'],
				['ID', 'ID'],
				['Last Read', 'LAST_READ'],
				['Latest Fetched Chapter', 'LATEST_FETCHED'],
				['Latest Uploaded Chapter', 'LATEST_UPLOADED'],
				['Alphabetically', 'TITLE'],
				['Total Chapters', 'TOTAL_CHAPTERS'],
				['Unread Chapters', 'UNREAD_COUNT'],
			],
			'TITLE',
		),
		displayOptions: show('library', ['getManga']),
		description:
			'Statistics and related-chapter sorts scan all matching manga before applying Limit',
	},
	{
		...options(
			'Sort By',
			'sortBy',
			[
				['By Chapter Number', 'CHAPTER_NUMBER'],
				['By Date Fetched', 'FETCHED_AT'],
				['By Source', 'SOURCE_ORDER'],
				['By Upload Date', 'UPLOAD_DATE'],
			],
			'SOURCE_ORDER',
		),
		displayOptions: show('manga', ['getChapters']),
		description: 'Limit counts chapter entries, including separate scanlator versions',
	},
	{
		...options('Sort Direction', 'sortDirection', [
			['Ascending', 'ASC'],
			['Descending', 'DESC'],
		]),
		default: 'DESC',
		displayOptions: {
			show: { resource: ['manga'], operation: ['getChapters'] },
		},
	},
	{
		...options('Sort Direction', 'sortDirection', [
			['Ascending', 'ASC'],
			['Descending', 'DESC'],
		]),
		displayOptions: show('library', ['getManga']),
	},
	{
		...boolean(
			'Include Download Status',
			'includeDownloadStatus',
			false,
			'Whether to include the shared queue state alongside this account download status',
		),
		displayOptions: show('chapter', ['get']),
	},
	collection(
		'Filters',
		'filters',
		[
			text('Name Contains', 'name'),
			text('Language', 'language', 'Source language code, such as en or zh'),
			options('Content Warning', 'contentWarning', [
				['Safe', 'SAFE'],
				['Mixed', 'MIXED'],
				['NSFW', 'NSFW'],
			]),
		],
		'browse',
		['getSources'],
	),
	collection(
		'Filters',
		'filters',
		[
			categoryOption(),
			triState('Has Bookmarked Chapters', 'hasBookmarked'),
			triState('Has Downloaded Chapters', 'hasDownloaded'),
			triState('Has Duplicate Chapters', 'hasDuplicateChapters'),
			triState('Has Read Chapters', 'hasRead'),
			triState('Has Unread Chapters', 'hasUnread'),
			text('Source ID', 'sourceId', 'Exact source ID as a string'),
			options('Status', 'status', [
				['Unknown', 'UNKNOWN'],
				['Ongoing', 'ONGOING'],
				['Completed', 'COMPLETED'],
				['Licensed', 'LICENSED'],
				['Publishing Finished', 'PUBLISHING_FINISHED'],
				['Cancelled', 'CANCELLED'],
				['On Hiatus', 'ON_HIATUS'],
			]),
			text('Title Contains', 'title'),
		],
		'library',
		['getManga'],
	),
	collection(
		'Filters',
		'filters',
		[
			{
				...number('Chapter Number From', 'chapterFrom', -1, 0),
				typeOptions: { numberPrecision: 4 },
			},
			{ ...number('Chapter Number To', 'chapterTo', -1, 0), typeOptions: { numberPrecision: 4 } },
			{
				displayName: 'Excluded Scanlators',
				name: 'excludedScanlators',
				type: 'fixedCollection',
				default: {},
				typeOptions: { multipleValues: true },
				placeholder: 'Add Scanlator',
				options: [
					{
						displayName: 'Scanlator',
						name: 'entries',
						values: [
							text(
								'Name',
								'name',
								'Exact scanlator name; chapters without a scanlator are retained',
							),
						],
					},
				],
			},
			triState('Bookmarked', 'isBookmarked'),
			triState('Downloaded', 'isDownloaded'),
			options('Read Status', 'isRead', [
				['Any', 'any'],
				['Read', 'yes'],
				['Unread', 'no'],
			]),
		],
		'manga',
		['getChapters'],
	),
	...['updates', 'history'].map((resource) =>
		collection(
			'Filters',
			'filters',
			[
				...(resource === 'history'
					? [
							boolean(
								'Library Only',
								'libraryOnly',
								false,
								'Whether to include only chapters of manga currently in this account library',
							),
						]
					: [
							options('Read Status', 'isRead', [
								['Any', 'any'],
								['Read', 'yes'],
								['Unread', 'no'],
							]),
						]),
				number('Manga ID', 'mangaId'),
				{
					...text(
						'Since',
						'since',
						'Inclusive timestamp with timezone, for example 2026-11-01T00:00:00+08:00',
					),
					type: 'dateTime' as const,
				},
				{
					...text('Until', 'until', 'Exclusive timestamp with timezone'),
					type: 'dateTime' as const,
				},
			],
			resource,
			['getMany'],
		),
	),
	collection(
		'Filters',
		'filters',
		[
			...downloadFilters,
			options('State', 'state', [
				['Queued', 'QUEUED'],
				['Downloading', 'DOWNLOADING'],
				['Finished', 'FINISHED'],
				['Error', 'ERROR'],
			]),
		],
		'download',
		['getQueue'],
		{ queueOutput: ['items'] },
	),
	collection('Filters', 'filters', downloadFilters, 'download', ['retryFailed']),
	...['category', 'history', 'updates'].map(pageOptions),
	collection('Options', 'options', [maxPages()], 'library', ['getManga']),
	collection('Options', 'options', [maxPages()], 'browse', ['getSources']),
	collection('Options', 'options', [maxPages()], 'manga', ['getChapters']),
	collection(
		'Options',
		'options',
		[
			{
				...boolean(
					'Exclude Library Manga',
					'excludeLibrary',
					false,
					'Whether to exclude manga already in this account library',
				),
			},
			maxPages(100),
			number('Start Page', 'startPage', 1, 1),
		],
		'browse',
		['browseSource'],
	),
	collection(
		'Options',
		'options',
		[
			boolean(
				'Clear Categories',
				'clearCategories',
				false,
				'Whether to clear category assignments after removing library membership',
			),
		],
		'manga',
		['removeFromLibrary'],
	),
	collection(
		'Options',
		'options',
		[
			options('If Update Is Running', 'ifRunning', [
				['Error', 'error'],
				['Restart', 'restart'],
			]),
		],
		'library',
		['startUpdate'],
	),
	collection(
		'Options',
		'options',
		[
			boolean(
				'Include Bookmarked',
				'includeBookmarked',
				false,
				'Whether to also remove downloaded copies of bookmarked chapters',
			),
		],
		'chapter',
		['deleteDownload'],
	),
	collection('Additional Fields', 'additionalFields', categoryFields(false), 'category', [
		'create',
	]),
	collection('Update Fields', 'updateFields', categoryFields(true), 'category', ['update']),
	{
		...options('API Protocol', 'apiProtocol', [
			['GraphQL', 'graphql'],
			['REST', 'rest'],
		]),
		displayOptions: show('api', ['request']),
	},
	{
		...text('Query or Mutation', 'graphqlQuery'),
		typeOptions: { rows: 8 },
		required: true,
		displayOptions: show('api', ['request'], { apiProtocol: ['graphql'] }),
		description: 'GraphQL document executed with the selected Suwayomi credentials',
	},
	{
		displayName: 'Variables',
		name: 'variables',
		type: 'json',
		default: '{}',
		displayOptions: show('api', ['request'], { apiProtocol: ['graphql'] }),
	},
	collection(
		'Options',
		'options',
		[
			text(
				'Operation Name',
				'operationName',
				'Required when the document contains multiple operations',
			),
		],
		'api',
		['request'],
	),
	{
		...options('Method', 'httpMethod', [
			['GET', 'GET'],
			['POST', 'POST'],
			['PUT', 'PUT'],
			['PATCH', 'PATCH'],
			['DELETE', 'DELETE'],
		]),
		displayOptions: show('api', ['request'], { apiProtocol: ['rest'] }),
	},
	{
		...text(
			'Path',
			'path',
			'Relative to the configured instance, including /api; deployment subpaths are preserved',
		),
		required: true,
		placeholder: '/api/v1/settings',
		displayOptions: show('api', ['request'], { apiProtocol: ['rest'] }),
	},
	{
		displayName: 'Query Parameters',
		name: 'queryParameters',
		type: 'json',
		default: '{}',
		displayOptions: show('api', ['request'], { apiProtocol: ['rest'] }),
	},
	{
		displayName: 'Body',
		name: 'requestBody',
		type: 'json',
		default: '{}',
		displayOptions: show('api', ['request'], {
			apiProtocol: ['rest'],
			httpMethod: ['POST', 'PUT', 'PATCH', 'DELETE'],
		}),
	},
	{
		displayName:
			'This controls the shared server updater, including updates started by other users.',
		name: 'updaterNotice',
		type: 'notice',
		default: '',
		displayOptions: show('library', ['startUpdate', 'stopUpdate']),
	},
	{
		displayName:
			'This controls the shared server download queue. Clearing the queue does not delete downloaded files.',
		name: 'downloadNotice',
		type: 'notice',
		default: '',
		displayOptions: show('download', ['start', 'stop', 'clear', 'move']),
	},
	{
		displayName:
			'Reads stored chapters. Refresh the manga first to fetch chapters from its source.',
		name: 'chapterNotice',
		type: 'notice',
		default: '',
		displayOptions: show('manga', ['getChapters']),
	},
];
