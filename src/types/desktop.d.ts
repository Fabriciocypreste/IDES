import type { LocalAgentBridgeContract } from '../../desktop/bridge/LocalAgentBridge';

declare global {
  interface Window {
    nexusDesktop?: LocalAgentBridgeContract;
  }
}

export {};
