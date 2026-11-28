# @zha303050/n8n-nodes-suwayomi

Automate Suwayomi sources, manga libraries, chapters, categories, and download requests in n8n.

> [!NOTE]
> This initial source package targets self-hosted n8n 2.49.7 on Node.js 24 or later, uses the Suwayomi-Server `4081b05` API as its reference, and has not been published to npm or verified against a live Suwayomi instance.

> [!WARNING]
> Source browsing updates cached manga records, Refresh can return `status: "partial"` with stored data and errors, and download requests share the server queue and files across accounts.

## Features

Use one Suwayomi action node to discover sources, search manga, manage a library, organize categories, update reading progress, and request downloads.

- **Sources**: List installed sources by name or language, select them from a searchable list or by their exact string ID, and inspect typed filters with zero-based positions and up to four nested groups.
- **Manga**: Get stored details, list the current account’s library, browse Search/Popular/Latest source results, add or remove library membership, refresh details or chapters, and add/remove/replace/clear categories.
- **Chapters**: Read stored chapters by manga and read/bookmark/download flags, update selected user fields, enqueue or dequeue download requests, and delete the account’s downloaded copy.
- **Categories**: List the current account’s categories or create a category with an optional position and default-for-new-manga flag.
- **Queue**: Get one `{ state, queue }` object for the server’s shared queue, including chapter references, position, progress, tries, and error messages when supported by the server.
- **Authentication**: Set the instance Base URL including any deployment subpath, select None for `NONE`, UI Login with username/password for `UI_LOGIN`, or Basic Auth for legacy `BASIC_AUTH`, with cookie-based `SIMPLE_LOGIN` unsupported.
- **Credential testing**: Test an authenticated category query rather than public server information, with UI Login tokens held only in the current execution’s memory and refreshed before expiry.
- **Data**: List and search operations emit one item per result with upstream pairing, empty lists emit no items, object and mutation operations emit one item, and user state is consistently nested under `user` for both modern and legacy API fields.
- **Scalar values**: Source IDs and all GraphQL `LongString` values remain strings, timestamps retain upstream units, null values and unknown page counts are preserved, and `url` or image paths may be server-relative.
- **Pagination**: Database lists follow server cursors except sources, which use SQL offsets to handle unloaded extensions, while source searches deduplicate by manga ID and fail on the configurable page budget or three pages without new results.
- **Partial refresh**: Refresh returns `{ status, manga, chapters, errors }`, where `partial` means fetching failed or only partly completed and returned data may be stale, so route `status` through an IF node before notifying or writing downstream.
- **Writes**: Updates send only selected fields including `false` and `0`, read status does not reset page position, page position is clamped by Suwayomi’s known page count, and reading progress changes may trigger configured KOReader synchronization.
- **Downloads**: Enqueue/dequeue return `{ status: "processed", chapter, downloadStatus }` rather than claiming download completion, require `DOWNLOAD_CHAPTERS`, and may leave shared work in the queue when another account still requests it.
- **Deletion**: Delete Downloaded Copy clears this account’s download intent and status, but Suwayomi removes the underlying file only if no other user still requests it.
- **Categories and retries**: Category changes validate the account’s visible categories, Clear returns manga to the built-in uncategorized grouping, and writes are never automatically retried because an error or timeout can follow a completed server-side change.
- **Source filters**: Supply an array such as `[{ "position": 0, "checkBoxState": false }]` in Search → Options → Filter Changes only after inspecting Source → Get Filters, and reload positions after extension updates.
- **Workflow example**: Connect Schedule Trigger → Suwayomi Manga/Get Library → Suwayomi Chapter/Get Many with Manga ID `={{ $json.id }}` and Read `false` → your notification node to report stored unread chapters.
- **Errors**: Normal failures stop execution or follow n8n’s On Error setting with the original input pairing, paginated failures do not emit incomplete successful lists for that input, and successful earlier writes are not rolled back.
- **Scope**: This package provides actions without a Trigger, arbitrary GraphQL operations, extension installation, tracking administration, backup import/export, page-image downloads, or global queue controls.
- **Local installation**: Run `npm ci && npm test && npm run lint && npm pack` in this repository, install the resulting tarball into your isolated n8n user directory’s `nodes` folder with npm, and restart n8n to load the package.
- **Development**: Run `npm run dev -- --external-n8n` with the n8n node CLI, use the same isolated user folder for n8n, and run `npm test` for API contract, authentication, pagination, error, and pairing checks against the local simulator.

## References

- [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server)
- [Suwayomi-WebUI](https://github.com/Suwayomi/Suwayomi-WebUI)
- [n8n community node installation](https://docs.n8n.io/integrations/community-nodes/installation/)
