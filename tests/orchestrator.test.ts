import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkLoopAndLimits,
  enforcePermissionBoundary,
  isolateProjectContext,
  parseMentions,
  planCollaborationTurns,
} from '../src/orchestrator/routing';
import { validateProtocolMessage } from '../src/protocols/agentProtocol';
import { redactSecrets, validateCommandInput, validateSafePath } from '../server/security/guard';
import { createSeedState } from '../server/persistence/seed';

const seed = createSeedState();

test('parseMentions resolves @Codex and @DeepSeek only for selected room participants', () => {
  const participants = ['agent-codex', 'agent-deepseek'];
  const result = parseMentions(
    '@Codex implemente a solução e @DeepSeek revise. @Qwen fique de fora.',
    participants,
    seed.agents
  );

  assert.deepEqual(result.mentionedAgentIds, ['agent-codex', 'agent-deepseek']);
  assert.equal(result.isBroadcastAll, false);
  assert.deepEqual(result.excludedNonParticipants, ['Qwen Code']);
});

test('parseMentions handles @todos broadcast strictly to active participants', () => {
  const participants = ['agent-codex', 'agent-qwen'];
  const result = parseMentions('@todos discutam a estratégia de cache', participants, seed.agents);

  assert.equal(result.isBroadcastAll, true);
  assert.deepEqual(result.mentionedAgentIds, ['agent-codex', 'agent-qwen']);
});

test('planCollaborationTurns schedules Review Mode as review_request -> critique -> revision within maxRounds', () => {
  const { turns } = planCollaborationTurns({
    mode: 'review',
    participantIds: ['agent-codex', 'agent-deepseek'],
    allAgents: seed.agents,
    leaderAgentId: 'agent-codex',
    content: '@Codex implemente cache LRU e @DeepSeek revise',
    maxRounds: 3,
  });

  assert.equal(turns.length, 3);
  assert.equal(turns[0].agentId, 'agent-codex');
  assert.equal(turns[0].messageType, 'review_request');
  assert.equal(turns[1].agentId, 'agent-deepseek');
  assert.equal(turns[1].messageType, 'critique');
  assert.equal(turns[2].agentId, 'agent-codex');
  assert.equal(turns[2].messageType, 'task_result');
});

test('planCollaborationTurns schedules Battle Mode with independent contenders plus Evaluator final_consensus', () => {
  const { turns } = planCollaborationTurns({
    mode: 'battle',
    participantIds: ['agent-claude', 'agent-codex', 'agent-qwen'],
    allAgents: seed.agents,
    leaderAgentId: 'agent-claude',
    content: 'Compare duas arquiteturas de fila assíncrona',
    maxRounds: 4,
  });

  assert.equal(turns.length, 3);
  assert.equal(turns[0].agentId, 'agent-codex');
  assert.equal(turns[0].messageType, 'proposal');
  assert.equal(turns[1].agentId, 'agent-qwen');
  assert.equal(turns[1].messageType, 'proposal');
  assert.equal(turns[2].agentId, 'agent-claude');
  assert.equal(turns[2].messageType, 'final_consensus');
});

test('planCollaborationTurns enforces Autonomous Mode approval_request gate and maxRounds cap', () => {
  const { turns } = planCollaborationTurns({
    mode: 'autonomous',
    participantIds: ['agent-claude', 'agent-codex', 'agent-deepseek'],
    allAgents: seed.agents,
    leaderAgentId: 'agent-claude',
    content: 'Atualizar política de cache e aplicar patch',
    maxRounds: 3,
  });

  assert.equal(turns.length, 3);
  assert.equal(turns[2].messageType, 'approval_request');

  const capped = planCollaborationTurns({
    mode: 'debate',
    participantIds: ['agent-claude', 'agent-codex', 'agent-deepseek', 'agent-qwen'],
    allAgents: seed.agents,
    leaderAgentId: 'agent-claude',
    content: 'Debater SQLite vs JSON',
    maxRounds: 2,
  });
  assert.equal(capped.turns.length, 2);
});

test('checkLoopAndLimits blocks self-routing, repeated handoff loops, and exceeded maxRounds', () => {
  const edgeCounts = new Map<string, number>();

  const selfCheck = checkLoopAndLimits({
    currentRound: 1,
    maxRounds: 4,
    edgeCounts,
    senderId: 'agent-codex',
    recipientId: 'agent-codex',
  });
  assert.equal(selfCheck.allowed, false);

  const roundCap = checkLoopAndLimits({
    currentRound: 5,
    maxRounds: 4,
    edgeCounts,
    senderId: 'agent-codex',
    recipientId: 'agent-deepseek',
  });
  assert.equal(roundCap.allowed, false);

  edgeCounts.set('agent-codex->agent-deepseek', 2);
  const loopBlocked = checkLoopAndLimits({
    currentRound: 3,
    maxRounds: 4,
    edgeCounts,
    senderId: 'agent-codex',
    recipientId: 'agent-deepseek',
  });
  assert.equal(loopBlocked.allowed, false);
});

test('enforcePermissionBoundary prevents peer agent messages from elevating permissions', () => {
  const blocked = enforcePermissionBoundary({
    targetAgentPermissions: ['chat_only', 'read_files'],
    projectPermissions: ['chat_only', 'read_files', 'write_files'],
    requestedAction: 'write_files',
    elevatedByPeerMessage: true,
  });
  assert.equal(blocked.granted, false);
  assert.match(blocked.reason, /privilege escalation/i);

  const projectRestricted = enforcePermissionBoundary({
    targetAgentPermissions: ['chat_only', 'read_files', 'write_files'],
    projectPermissions: ['chat_only', 'read_files'],
    requestedAction: 'write_files',
  });
  assert.equal(projectRestricted.granted, false);

  const allowed = enforcePermissionBoundary({
    targetAgentPermissions: ['chat_only', 'read_files'],
    projectPermissions: ['chat_only', 'read_files'],
    requestedAction: 'read_files',
  });
  assert.equal(allowed.granted, true);
});

test('isolateProjectContext strictly prevents memory leakage across projects', () => {
  const uniplus = seed.projects.find((p) => p.id === 'proj-uniplus')!;
  const isolated = isolateProjectContext('proj-uniplus', seed.memory, uniplus.permanentRules);

  assert.ok(isolated.memory.length > 0);
  assert.ok(isolated.memory.every((m) => m.projectId === 'proj-uniplus'));
  assert.equal(
    isolated.memory.some((m) => m.projectId === 'proj-btv'),
    false
  );
});

test('security guards redact secrets, reject destructive shell commands, and confine paths', () => {
  const redacted = redactSecrets('Token sk-secretkey1234567890 must never leak');
  assert.equal(redacted.includes('sk-secretkey1234567890'), false);
  assert.match(redacted, /\[REDACTED_CREDENTIAL\]/);

  assert.equal(validateCommandInput('rm -rf /').valid, false);
  assert.equal(validateCommandInput('git status --short').valid, true);

  assert.equal(validateSafePath('/workspace/uniplus', '../btv/secrets.env').valid, false);
  assert.equal(validateSafePath('/workspace/uniplus', 'src/cache/ScopedWorkspaceCache.ts').valid, true);

  const validMsg = validateProtocolMessage(seed.messages[0]);
  assert.equal(validMsg.valid, true);
});
