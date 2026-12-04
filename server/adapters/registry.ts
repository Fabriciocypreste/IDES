import type { AgentConnection } from '../../src/types/nexus';
import type { AgentAdapter } from './types';
import { SimulatedAgentAdapter } from './mock/SimulatedAgentAdapter';
import { RealAdapterContract } from './cli/CliAdapterContract';

class AdapterRegistry {
  private adapters = new Map<AgentAdapter['adapterType'], AgentAdapter>();

  constructor() {
    this.register(new SimulatedAgentAdapter());
    this.register(new RealAdapterContract('cli'));
    this.register(new RealAdapterContract('api'));
    this.register(new RealAdapterContract('sdk'));
    this.register(new RealAdapterContract('custom'));
  }

  register(adapter: AgentAdapter): void {
    this.adapters.set(adapter.adapterType, adapter);
  }

  resolve(agent: AgentConnection): AgentAdapter {
    if (agent.isSimulated || agent.adapterType === 'mock') {
      return this.adapters.get('mock')!;
    }
    return this.adapters.get(agent.adapterType) ?? this.adapters.get('custom')!;
  }
}

export const adapterRegistry = new AdapterRegistry();
