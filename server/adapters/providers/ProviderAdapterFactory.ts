import type { AgentConnection, IntegrationType } from '../../../src/types/nexus';
import type { AgentAdapter } from '../types';
import { SimulatedAgentAdapter } from '../mock/SimulatedAgentAdapter';
import { RealAdapterContract } from '../cli/CliAdapterContract';

export interface ProviderDescriptor {
  providerKey: string;
  displayName: string;
  supportedIntegrations: IntegrationType[];
  supportsMultipleConnections: boolean;
  defaultStreamingFormat: 'jsonl' | 'sse' | 'json' | 'ipc';
  desktopImplementationStatus: 'planned_desktop_bridge' | 'contract_ready';
}

const KNOWN_PROVIDERS: ProviderDescriptor[] = [
  {
    providerKey: 'openai',
    displayName: 'OpenAI',
    supportedIntegrations: ['CLI', 'API', 'SDK'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'sse',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'anthropic',
    displayName: 'Anthropic',
    supportedIntegrations: ['CLI', 'API', 'MCP'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'jsonl',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'deepseek',
    displayName: 'DeepSeek',
    supportedIntegrations: ['API', 'SDK', 'Custom'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'sse',
    desktopImplementationStatus: 'contract_ready',
  },
  {
    providerKey: 'alibaba',
    displayName: 'Alibaba Cloud',
    supportedIntegrations: ['CLI', 'API'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'jsonl',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'google',
    displayName: 'Google',
    supportedIntegrations: ['CLI', 'API', 'MCP'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'sse',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'github',
    displayName: 'GitHub',
    supportedIntegrations: ['Extension', 'CLI', 'API'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'jsonl',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'anysphere',
    displayName: 'Anysphere',
    supportedIntegrations: ['Extension', 'MCP'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'ipc',
    desktopImplementationStatus: 'planned_desktop_bridge',
  },
  {
    providerKey: 'zhipu',
    displayName: 'Zhipu AI',
    supportedIntegrations: ['API', 'SDK'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'sse',
    desktopImplementationStatus: 'contract_ready',
  },
  {
    providerKey: 'custom',
    displayName: 'Custom Provider',
    supportedIntegrations: ['CLI', 'API', 'SDK', 'MCP', 'Extension', 'Custom'],
    supportsMultipleConnections: true,
    defaultStreamingFormat: 'json',
    desktopImplementationStatus: 'contract_ready',
  },
];

export function normalizeProviderKey(providerName: string): string {
  const lower = providerName.toLowerCase();
  if (lower.includes('openai')) return 'openai';
  if (lower.includes('anthropic') || lower.includes('claude')) return 'anthropic';
  if (lower.includes('deepseek')) return 'deepseek';
  if (lower.includes('alibaba') || lower.includes('qwen')) return 'alibaba';
  if (lower.includes('google') || lower.includes('gemini')) return 'google';
  if (lower.includes('github')) return 'github';
  if (lower.includes('anysphere') || lower.includes('cursor')) return 'anysphere';
  if (lower.includes('zhipu') || lower.includes('glm')) return 'zhipu';
  return 'custom';
}

export function listProviderDescriptors(): ProviderDescriptor[] {
  return [...KNOWN_PROVIDERS];
}

/**
 * Instantiates an isolated AgentAdapter bound to a single connection instance (agent.id).
 * Allows multiple connections and models from the exact same provider (e.g., OpenAI Codex +
 * ChatGPT + OpenAI o3-mini) to run concurrently with independent sessions and metrics.
 */
export function createAdapterInstanceForConnection(agent: AgentConnection): AgentAdapter {
  if (agent.isSimulated || agent.adapterType === 'mock') {
    return new SimulatedAgentAdapter();
  }
  const type =
    agent.adapterType === 'cli' ||
    agent.adapterType === 'api' ||
    agent.adapterType === 'sdk' ||
    agent.adapterType === 'custom'
      ? agent.adapterType
      : agent.integrationType === 'CLI'
        ? 'cli'
        : agent.integrationType === 'API'
          ? 'api'
          : agent.integrationType === 'SDK'
            ? 'sdk'
            : 'custom';
  return new RealAdapterContract(type);
}
