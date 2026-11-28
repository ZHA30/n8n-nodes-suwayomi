import type { ICredentialType, INodeProperties, Icon } from 'n8n-workflow';
export class SuwayomiApi implements ICredentialType {
	name = 'suwayomiApi';
	displayName = 'Suwayomi API';
	icon: Icon = {
		light: 'file:../nodes/Suwayomi/suwayomi-official.svg',
		dark: 'file:../nodes/Suwayomi/suwayomi-official.svg',
	};
	documentationUrl = 'https://github.com/Suwayomi/Suwayomi-Server';
	properties: INodeProperties[] = [
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'https://suwayomi.example.com',
			description: 'Instance URL including any deployment subpath, without /api/graphql',
		},
		{
			displayName: 'Authentication',
			name: 'authentication',
			type: 'options',
			default: 'uiLogin',
			options: [
				{
					name: 'UI Login',
					value: 'uiLogin',
					description: 'Username and password for UI_LOGIN mode',
				},
				{ name: 'None', value: 'none', description: 'Server running in NONE mode' },
				{
					name: 'Basic Auth (Legacy)',
					value: 'basicAuth',
					description: 'Deprecated Suwayomi BASIC_AUTH mode',
				},
			],
		},
		{
			displayName: 'Username',
			name: 'username',
			type: 'string',
			default: '',
			required: true,
			displayOptions: { show: { authentication: ['uiLogin', 'basicAuth'] } },
		},
		{
			displayName: 'Password',
			name: 'password',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			displayOptions: { show: { authentication: ['uiLogin', 'basicAuth'] } },
		},
	];
}
