# @zha303050/n8n-nodes-suwayomi

Automate Suwayomi WebUI actions and data loads in n8n.

> [!NOTE]
> The development package targets self-hosted n8n 2.49.7 on Node.js 24+.

## Features

The Suwayomi node provides 37 operations across nine resources.

- **Library** loads manga from a selected category and controls or reads the shared library updater.
- **Updates and History** load recent chapter updates or reading activity with optional time windows.
- **Browse** loads sources, popular manga, and latest manga, and searches a source using its filter form.
- **Manga** loads details or chapters, refreshes both from the source, and manages library membership and category selection.
- **Chapters** marks chapters read or unread, adds or removes bookmarks, queues downloads, removes queue entries, and deletes downloaded files.
- **Export CBZ** streams an already downloaded chapter into a binary field and supports a configurable size limit and timeout.
- **Downloads** returns one queue snapshot containing the downloader state and queue entries, including an empty queue, and supports start, pause, retry, clear, and reorder actions.
- **Categories** loads, creates, edits, deletes, and reorders categories, with reordering based on a target category.
- **Backup** creates and downloads a `.tachibk` file into `binary.data` with optional control over the backup contents.
- **Custom API Call** opens n8n HTTP Request with the Suwayomi API credential for REST or a GraphQL JSON POST to the instance URL plus `/api/graphql`.

## References

- [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server)
- [Suwayomi-WebUI](https://github.com/Suwayomi/Suwayomi-WebUI)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)
