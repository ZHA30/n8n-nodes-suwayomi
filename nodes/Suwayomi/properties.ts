import type { INodeProperties } from 'n8n-workflow';
const show = (resource: string, operation: string[], extra: Record<string, unknown[]> = {}) => ({
	show: { resource: [resource], action: operation, ...extra },
});
type Action = [name: string, value: string, action: string];
export const operations: Record<string, Action[]> = {
	library: [
		['Load Category', 'loadCategory', 'Load a library category'],
		['Load Update Status', 'loadUpdateStatus', 'Load library update status'],
		['Update Library', 'updateLibrary', 'Update the library'],
		['Update Category', 'updateCategory', 'Update a library category'],
		['Stop Update', 'stopUpdate', 'Stop the library update'],
	],
	updates: [['Load Updates', 'loadUpdates', 'Load recent chapter updates']],
	history: [['Load History', 'loadHistory', 'Load reading history']],
	browse: [
		['Load Sources', 'loadSources', 'Load available sources'],
		['Load Popular', 'loadPopular', 'Load popular manga from a source'],
		['Load Latest', 'loadLatest', 'Load latest manga from a source'],
		['Search Source', 'searchSource', 'Search for manga in a source'],
	],
	manga: [
		['Load Details', 'loadDetails', 'Load manga details'],
		['Load Chapters', 'loadChapters', 'Load chapters of a manga'],
		['Refresh', 'refresh', 'Refresh a manga and its chapters'],
		['Add to Library', 'addToLibrary', 'Add a manga to the library'],
		['Remove from Library', 'removeFromLibrary', 'Remove a manga from the library'],
		['Set Categories', 'setCategories', 'Set manga categories'],
	],
	chapters: [
		['Mark Read', 'markRead', 'Mark chapters as read'],
		['Mark Unread', 'markUnread', 'Mark chapters as unread'],
		['Bookmark', 'bookmark', 'Bookmark chapters'],
		['Remove Bookmark', 'removeBookmark', 'Remove chapter bookmarks'],
		['Download', 'download', 'Add chapters to the download queue'],
		['Remove from Download Queue', 'removeFromQueue', 'Remove chapters from the download queue'],
		['Delete Downloaded Files', 'deleteDownloadedFiles', 'Delete downloaded chapter files'],
		['Export CBZ', 'exportCbz', 'Export a downloaded chapter as CBZ'],
	],
	categories: [
		['Load Categories', 'loadCategories', 'Load categories'],
		['Create Category', 'createCategory', 'Create a category'],
		['Edit Category', 'editCategory', 'Edit a category'],
		['Delete Category', 'deleteCategory', 'Delete a category'],
		['Reorder Categories', 'reorderCategories', 'Reorder categories'],
	],
	downloads: [
		['Load Queue', 'loadQueue', 'Load the download queue'],
		['Start Downloads', 'startDownloads', 'Start downloads'],
		['Pause Downloads', 'pauseDownloads', 'Pause downloads'],
		['Retry Failed Downloads', 'retryFailed', 'Retry failed downloads'],
		['Clear Queue', 'clearQueue', 'Clear the download queue'],
		['Reorder Queue', 'reorderQueue', 'Reorder a download queue item'],
	],
	backup: [['Create Backup', 'createBackup', 'Create and download a Suwayomi backup']],
};
const names: Record<string, string> = {
	library: 'Library',
	updates: 'Updates',
	history: 'History',
	browse: 'Browse',
	manga: 'Manga',
	chapters: 'Chapters',
	categories: 'Categories',
	downloads: 'Downloads',
	backup: 'Backup',
};
export const chapterActions = operations.chapters.map(([, operation]) => operation);
export const listActions = [
	'loadCategory',
	'loadUpdates',
	'loadHistory',
	'loadSources',
	'loadChapters',
	'loadCategories',
];
const sourcePageActions = ['loadPopular', 'loadLatest', 'searchSource'];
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
			name: 'action',
			type: 'options',
			noDataExpression: true,
			default: 'loadCategory',
			displayOptions: { show: { resource: [resource] } },
			options: actions.map(([name, value, action]) => ({ name, value, action })),
		};
		property.default = actions[0][1];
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
			['createBackup'],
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
				action: ['loadPopular', 'loadLatest', 'searchSource'],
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
				[
					'loadDetails',
					'loadChapters',
					'refresh',
					'setCategories',
					'addToLibrary',
					'removeFromLibrary',
				],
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
		...options('Selection', 'chapterSelection', [
			['One Chapter', 'single'],
			['Chapter IDs', 'multiple'],
		]),
		displayOptions: show(
			'chapters',
			chapterActions.filter((action) => action !== 'exportCbz'),
		),
	},
	...[
		{ actions: ['exportCbz'], selection: {} as Record<string, unknown[]> },
		{
			actions: chapterActions.filter((action) => action !== 'exportCbz'),
			selection: { chapterSelection: ['single', undefined] },
		},
	].flatMap(({ actions, selection }): INodeProperties[] => [
		{
			...propertiesMangaLocator(),
			displayOptions: show('chapters', actions, {
				'/chapterId.mode': ['list'],
				...selection,
			}),
		},
		{
			displayName: 'Chapter',
			name: 'chapterId',
			type: 'resourceLocator',
			default: { mode: 'list', value: '' },
			required: true,
			displayOptions: show('chapters', actions, selection),
			modes: [
				{
					displayName: 'From Manga',
					name: 'list',
					type: 'list',
					typeOptions: { searchListMethod: 'searchChapters', searchable: true },
				},
				{ displayName: 'By ID', name: 'id', type: 'string', placeholder: '11' },
			],
			typeOptions: { loadOptionsDependsOn: ['mangaId.value'] },
		},
	]),
	{
		displayName:
			'Marking chapters as read resets their reading position. Automatic download deletion and tracking updates are handled in WebUI.',
		name: 'markReadNotice',
		type: 'notice',
		default: '',
		displayOptions: show('chapters', ['markRead']),
	},
	{
		...text('Chapter IDs', 'chapterIds', 'Comma-separated chapter IDs to submit together'),
		required: true,
		displayOptions: show(
			'chapters',
			chapterActions.filter((action) => action !== 'exportCbz'),
			{ chapterSelection: ['multiple'] },
		),
	},
	{
		...categoryOption(),
		required: true,
		displayOptions: show('library', ['loadCategory', 'updateCategory']),
	},
	{
		...categoryOption('Category', 'categoryId', 'getAssignableCategories'),
		required: true,
		displayOptions: show('categories', ['editCategory', 'deleteCategory', 'reorderCategories']),
	},
	{
		...categoryOption('Target Category', 'targetCategoryId', 'getAssignableCategories'),
		required: true,
		displayOptions: show('categories', ['reorderCategories']),
	},
	{
		...text('Name', 'name'),
		required: true,
		displayOptions: show('categories', ['createCategory', 'editCategory']),
	},
	{
		...boolean(
			'Default for New Manga',
			'defaultCategory',
			false,
			'Whether this category is selected by default when adding manga',
		),
		displayOptions: show('categories', ['createCategory']),
	},
	{
		...options('Default for New Manga', 'editDefaultCategory', [
			['Keep Current Setting', 'keep'],
			['Enable', 'enable'],
			['Disable', 'disable'],
		]),
		displayOptions: show('categories', ['editCategory']),
	},
	...(
		[
			['Chapter', 'queueChapterId'],
			['Target Chapter', 'targetChapterId'],
		] as const
	).map(([label, key]) => ({
		displayName: label,
		name: key,
		type: 'options' as const,
		default: '',
		typeOptions: { loadOptionsMethod: 'getQueuedChapters' },
		description:
			key === 'targetChapterId'
				? 'Move the selected chapter to this chapter’s current position in the queue'
				: 'Choose a queued chapter or enter its ID using an expression',
		required: true,
		displayOptions: show('downloads', ['reorderQueue']),
	})),
	{
		...text('Query', 'query', 'Leave empty to search using only source filters'),
		displayOptions: show('browse', ['searchSource']),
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
		displayOptions: show('browse', ['searchSource']),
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
		...options('Category Assignment', 'categoryAssignment', [
			['Use Default Categories', 'defaults'],
			['Select Categories', 'select'],
		]),
		displayOptions: show('manga', ['addToLibrary']),
	},
	{
		...categorySelect('manga', ['addToLibrary'], 'getAssignableCategories', {
			categoryAssignment: ['select'],
		}),
		required: false,
		description:
			'The complete category selection, or leave empty to add the manga as uncategorized',
	},
	{
		...categorySelect('manga', ['setCategories'], 'getAssignableCategories'),
		required: false,
		description: 'The complete category selection; leave empty to make the manga uncategorized',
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
		'chapters',
		['exportCbz'],
	),
	{
		...text('Put Output File in Field', 'binaryProperty', 'Binary field for the exported CBZ file'),
		default: 'data',
		required: true,
		displayOptions: show('chapters', ['exportCbz']),
	},
	{
		displayName:
			'Exports an existing complete chapter download as CBZ without marking it as read. Download the chapter first if needed.',
		name: 'archiveNotice',
		type: 'notice',
		default: '',
		displayOptions: show('chapters', ['exportCbz']),
	},
	{
		displayName: 'Pagination',
		name: 'pagination',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { action: listActions } },
		options: [
			{
				...number('Page Size', 'limit', 1, 50),
				description:
					'Records per page. Defaults to 50 when Page is set. Leave both fields unset to retrieve all matching records.',
			},
			{
				...number('Page', 'page', 1, 1),
				description: 'Page number after filtering and sorting. The first page is 1.',
			},
		],
	},
	collection(
		'Pagination',
		'pagination',
		[
			{
				...number('Source Page', 'sourcePage', 1, 1),
				description:
					'Fetch this single page from the source. Leave unset to follow all source pages.',
			},
		],
		'browse',
		sourcePageActions,
	),

	collection(
		'Sort',
		'sort',
		[
			options(
				'Sort By',
				'sortBy',
				[
					['Date Added', 'IN_LIBRARY_AT'],
					['Last Read', 'LAST_READ'],
					['Latest Fetched Chapter', 'LATEST_FETCHED'],
					['Latest Uploaded Chapter', 'LATEST_UPLOADED'],
					['Alphabetically', 'TITLE'],
					['Total Chapters', 'TOTAL_CHAPTERS'],
					['Unread Chapters', 'UNREAD_COUNT'],
				],
				'TITLE',
			),
			options('Sort Direction', 'sortDirection', [
				['Ascending', 'ASC'],
				['Descending', 'DESC'],
			]),
		],
		'library',
		['loadCategory'],
	),
	collection(
		'Sort',
		'sort',
		[
			options(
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
			options(
				'Sort Direction',
				'sortDirection',
				[
					['Ascending', 'ASC'],
					['Descending', 'DESC'],
				],
				'DESC',
			),
		],
		'manga',
		['loadChapters'],
	),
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
		['loadSources'],
	),
	collection(
		'Filters',
		'filters',
		[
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
		['loadCategory'],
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
		['loadChapters'],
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
			[resource === 'updates' ? 'loadUpdates' : 'loadHistory'],
		),
	),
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
		],
		'browse',
		['loadPopular', 'loadLatest', 'searchSource'],
	),
	{
		displayName:
			'This controls the shared server updater, including updates started by other users.',
		name: 'updaterNotice',
		type: 'notice',
		default: '',
		displayOptions: show('library', ['updateLibrary', 'updateCategory', 'stopUpdate']),
	},
	{
		displayName:
			'This controls the shared server download queue. Clearing the queue does not delete downloaded files.',
		name: 'downloadNotice',
		type: 'notice',
		default: '',
		displayOptions: show('downloads', [
			'startDownloads',
			'pauseDownloads',
			'clearQueue',
			'reorderQueue',
		]),
	},
	{
		displayName:
			'Reads stored chapters. Refresh the manga first to fetch chapters from its source.',
		name: 'chapterNotice',
		type: 'notice',
		default: '',
		displayOptions: show('manga', ['loadChapters']),
	},
];
