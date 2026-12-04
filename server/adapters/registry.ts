import type { AgentConnection } from '../../src/types/nexus';
import type { AgentAdapter } from './types';
import {
  createAdapterInstanceForConnection,
  listProviderDescriptors,
  normalizeProviderKey,
  type ProviderDescriptor,
} from './providers/ProviderAdapterFactory';

interface CachedConnectionAdapter {
  providerKey: string;
  model: string;
  isSimulated: boolean;
  adapterType: AgentConnection['adapterType'];
  instance: AgentAdapter;
}

/**
 * Multi-instance AdapterRegistry.
 * Keyed by connection ID (`agent.id`) rather than provider singleton so multiple connections
 * and models from the same provider operate with complete session & lifecycle isolation.
 */
export class AdapterRegistry {
  private connectionAdapters = new Map<string, CachedConnectionAdapter>();
  private customProviderFactories = new Map<string, (agent: AgentConnection) => AgentAdapter>();

  registerProviderFactory(providerKey: string, factory: (agent: AgentConnection) => AgentAdapter): void {
    this.customProviderFactories.set(providerKey.toLowerCase(), factory);
  }

  resolve(agent: AgentConnection): AgentAdapter {
    const providerKey = normalizeProviderKey(agent.provider);
    const cached = this.connectionAdapters.get(agent.id);

    if (
      cached &&
      cached.providerKey === providerKey &&
      cached.model === agent.model &&
      cached.isSimulated === agent.isSimulated &&
      cached.adapterType === agent.adapterType
    ) {
      return cached.instance;
    }

    const rawProviderKey = agent.provider.trim().toLowerCase();
    const customFactory = !agent.isSimulated
      ? this.customProviderFactories.get(rawProviderKey) ?? this.customProviderFactories.get(providerKey)
      : undefined;
    const instance = customFactory ? customFactory(agent) : createAdapterInstanceForConnection(agent);

    this.connectionAdapters.set(agent.id, {
      providerKey,
      model: agent.model,
      isSimulated: agent.isSimulated,
      adapterType: agent.adapterType,
      instance,
    });
    return instance;
  }

  invalidate(agentId: string): void {
    this.connectionAdapters.delete(agentId);
  }

  getActiveInstanceCount(): number {
    return this.connectionAdapters.size;
  }

  listProviders(): ProviderDescriptor[] {
    return listProviderDescriptors();
  }
}

export const adapterRegistry = new AdapterRegistry();
