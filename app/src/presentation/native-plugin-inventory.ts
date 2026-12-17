import { pluginClients, type NativePlugin } from '../core/plugins/model.js';
import { matchesSearchText } from '../core/resources/search.js';

export function nativePluginActivation({ enabled }: NativePlugin): 'Enabled' | 'Disabled' | undefined {
  return enabled === undefined ? undefined : enabled ? 'Enabled' : 'Disabled';
}

export function nativePluginScopeLabel({ client, scope }: NativePlugin): string | undefined {
  return scope || (client === 'copilot' ? 'profile' : undefined);
}

export function matchesInstalledPlugin(plugin: NativePlugin, query: string): boolean {
  return matchesSearchText(query, [
    'plugin',
    plugin.id,
    plugin.client,
    pluginClients[plugin.client],
    plugin.marketplace,
    nativePluginScopeLabel(plugin),
    plugin.version,
    plugin.description,
    plugin.status,
    nativePluginActivation(plugin),
  ]);
}
