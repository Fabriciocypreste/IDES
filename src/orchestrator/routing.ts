import type {
  AgentConnection,
  CollaborationMode,
  MemoryEntry,
  PermissionKey,
  ProjectRule,
} from '../types/nexus';
import type { MessageType } from '../protocols/agentProtocol';

export interface ParsedMentionsResult {
  mentionedAgentIds: string[];
  isBroadcastAll: boolean;
  excludedNonParticipants: string[];
  rawTokens: string[];
}

export interface PlannedTurn {
  stepIndex: number;
  round: number;
  agentId: string;
  recipientIds: string[];
  messageType: MessageType;
  directive: string;
  roleLabel: string;
  dependsOnAgentId?: string;
}

export interface LoopCheckResult {
  allowed: boolean;
  reason?: string;
}

const BROADCAST_ALIASES = new Set(['todos', 'all', 'everyone', 'team', 'equipe']);

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]/g, '');
}

/**
 * Parses @mentions from user or agent message text.
 * Strictly scopes resolved recipients to active conversation participants.
 */
export function parseMentions(
  content: string,
  participantIds: string[],
  allAgents: AgentConnection[]
): ParsedMentionsResult {
  const regex = /@([a-zA-Z0-9À-ÿ_-]+)/g;
  const rawTokens: string[] = [];
  const participantSet = new Set(participantIds);
  const mentionedSet = new Set<string>();
  const excludedSet = new Set<string>();
  let isBroadcastAll = false;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const raw = match[1];
    rawTokens.push(raw);
    const norm = normalizeToken(raw);

    if (BROADCAST_ALIASES.has(norm)) {
      isBroadcastAll = true;
      for (const pid of participantIds) {
        mentionedSet.add(pid);
      }
      continue;
    }

    const matchedAgent = allAgents.find((agent) => {
      const slugNorm = normalizeToken(agent.slug);
      const nameNorm = normalizeToken(agent.name);
      const shortWords = agent.name.split(/\s+/).map(normalizeToken);
      return (
        slugNorm === norm ||
        nameNorm === norm ||
        shortWords.includes(norm) ||
        (norm === 'copilot' && slugNorm.includes('copilot')) ||
        (norm === 'codex' && slugNorm.includes('codex')) ||
        (norm === 'qwen' && slugNorm.includes('qwen')) ||
        (norm === 'claude' && slugNorm.includes('claude')) ||
        (norm === 'gemini' && slugNorm.includes('gemini')) ||
        (norm === 'roo' && slugNorm.includes('roo')) ||
        (norm === 'antigravity' && slugNorm.includes('antigravity'))
      );
    });

    if (matchedAgent) {
      if (participantSet.has(matchedAgent.id)) {
        mentionedSet.add(matchedAgent.id);
      } else {
        excludedSet.add(matchedAgent.name);
      }
    }
  }

  return {
    mentionedAgentIds: Array.from(mentionedSet),
    isBroadcastAll,
    excludedNonParticipants: Array.from(excludedSet),
    rawTokens,
  };
}

/**
 * Deterministic loop prevention & round boundary enforcement.
 */
export function checkLoopAndLimits(params: {
  currentRound: number;
  maxRounds: number;
  edgeCounts: Map<string, number>;
  senderId: string;
  recipientId: string;
  maxEdgeRepeats?: number;
}): LoopCheckResult {
  const { currentRound, maxRounds, edgeCounts, senderId, recipientId, maxEdgeRepeats = 2 } = params;

  if (senderId === recipientId) {
    return { allowed: false, reason: 'Self-routing prevented to avoid infinite loop.' };
  }
  if (currentRound > maxRounds) {
    return { allowed: false, reason: `Max collaboration rounds (${maxRounds}) reached.` };
  }
  const edgeKey = `${senderId}->${recipientId}`;
  const count = edgeCounts.get(edgeKey) ?? 0;
  if (count >= maxEdgeRepeats) {
    return { allowed: false, reason: `Loop guard halted repeated handoff (${edgeKey}).` };
  }
  return { allowed: true };
}

/**
 * Plans deterministic multi-agent collaboration turns based on the selected mode,
 * active participants, optional leader, @mentions, and maxRounds limit.
 */
export function planCollaborationTurns(params: {
  mode: CollaborationMode;
  participantIds: string[];
  allAgents: AgentConnection[];
  leaderAgentId: string | null;
  content: string;
  maxRounds: number;
  explicitTargetIds?: string[];
}): { turns: PlannedTurn[]; parsedMentions: ParsedMentionsResult } {
  const { mode, participantIds, allAgents, leaderAgentId, content, maxRounds, explicitTargetIds } = params;

  const activeAgents = participantIds
    .map((id) => allAgents.find((a) => a.id === id))
    .filter((a): a is AgentConnection => Boolean(a && a.enabled));

  const parsedMentions = parseMentions(content, activeAgents.map((a) => a.id), allAgents);

  if (activeAgents.length === 0 || maxRounds <= 0) {
    return { turns: [], parsedMentions };
  }

  // Pick leader (explicitly chosen leader if in active participants, else first active agent)
  const leader =
    (leaderAgentId ? activeAgents.find((a) => a.id === leaderAgentId) : null) ?? activeAgents[0];

  // Determine initial targeted agents
  const explicitSet = new Set(
    (explicitTargetIds ?? []).filter((id) => activeAgents.some((a) => a.id === id))
  );
  let orderedTargets: AgentConnection[];
  if (parsedMentions.mentionedAgentIds.length > 0 && !parsedMentions.isBroadcastAll) {
    orderedTargets = parsedMentions.mentionedAgentIds
      .map((id) => activeAgents.find((a) => a.id === id)!)
      .filter(Boolean);
  } else if (explicitSet.size > 0) {
    orderedTargets = activeAgents.filter((a) => explicitSet.has(a.id));
  } else {
    orderedTargets = [...activeAgents];
  }

  const turns: PlannedTurn[] = [];
  const capTurns = (list: PlannedTurn[]) => list.slice(0, Math.max(1, maxRounds));

  switch (mode) {
    case 'conversation': {
      // Targeted agents respond in sequence; if >=2 agents and not single-target mention, second builds on first
      orderedTargets.forEach((agent, idx) => {
        const prev = idx > 0 ? orderedTargets[idx - 1] : undefined;
        turns.push({
          stepIndex: idx,
          round: idx + 1,
          agentId: agent.id,
          recipientIds: ['user', ...activeAgents.filter((a) => a.id !== agent.id).map((a) => a.id)],
          messageType: idx === 0 ? 'agent_response' : 'proposal',
          directive:
            idx === 0
              ? 'Respond directly to the user request with technical analysis and invite peer input.'
              : `Complement and refine the perspective from ${prev?.name ?? 'peer'} based on your specialty.`,
          roleLabel: idx === 0 ? 'Primary Responder' : 'Collaborator',
          dependsOnAgentId: prev?.id,
        });
      });
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'team': {
      // Leader assigns tasks to specialists -> specialists execute -> leader summarizes
      const specialists = activeAgents.filter((a) => a.id !== leader.id);
      turns.push({
        stepIndex: 0,
        round: 1,
        agentId: leader.id,
        recipientIds: specialists.length > 0 ? specialists.map((s) => s.id) : ['user'],
        messageType: 'task_assignment',
        directive: 'Decompose the request into clear responsibilities and delegate to participating specialists.',
        roleLabel: 'Team Coordinator',
      });
      specialists.forEach((spec, idx) => {
        turns.push({
          stepIndex: idx + 1,
          round: idx + 2,
          agentId: spec.id,
          recipientIds: [leader.id, 'user'],
          messageType: 'task_result',
          directive: `Execute your assigned slice aligned with your specialty (${spec.specialty}).`,
          roleLabel: spec.specialty,
          dependsOnAgentId: leader.id,
        });
      });
      if (specialists.length > 0 && maxRounds >= specialists.length + 2) {
        turns.push({
          stepIndex: specialists.length + 1,
          round: specialists.length + 2,
          agentId: leader.id,
          recipientIds: ['user'],
          messageType: 'final_consensus',
          directive: 'Consolidate all specialist outputs into an integrated delivery plan.',
          roleLabel: 'Team Coordinator',
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'debate': {
      // Agent A proposes -> Agent B critiques -> Agent C (or A) counters -> Leader synthesizes conclusion
      const proposer = orderedTargets[0] ?? activeAgents[0];
      const challengers = activeAgents.filter((a) => a.id !== proposer.id);
      turns.push({
        stepIndex: 0,
        round: 1,
        agentId: proposer.id,
        recipientIds: challengers.map((c) => c.id),
        messageType: 'proposal',
        directive: 'Present a concrete architectural proposal with trade-offs and measurable rationale.',
        roleLabel: 'Proposer',
      });
      challengers.forEach((challenger, idx) => {
        turns.push({
          stepIndex: idx + 1,
          round: idx + 2,
          agentId: challenger.id,
          recipientIds: [proposer.id, 'user'],
          messageType: 'critique',
          directive: `Challenge assumptions in ${proposer.name}'s proposal, highlight risks, and propose an alternative.`,
          roleLabel: 'Challenger',
          dependsOnAgentId: proposer.id,
        });
      });
      if (challengers.length > 0 && maxRounds >= challengers.length + 2) {
        turns.push({
          stepIndex: challengers.length + 1,
          round: challengers.length + 2,
          agentId: leader.id,
          recipientIds: ['user', ...activeAgents.filter((a) => a.id !== leader.id).map((a) => a.id)],
          messageType: 'final_consensus',
          directive: 'Synthesize the debate arguments, unresolved tensions, and final recommended direction.',
          roleLabel: 'Debate Moderator',
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'review': {
      // Author implements -> Reviewer audits -> Optional follow-up fix
      const author = orderedTargets[0] ?? activeAgents[0];
      const reviewers = orderedTargets.length > 1
        ? orderedTargets.slice(1)
        : activeAgents.filter((a) => a.id !== author.id);

      turns.push({
        stepIndex: 0,
        round: 1,
        agentId: author.id,
        recipientIds: reviewers.length > 0 ? reviewers.map((r) => r.id) : ['user'],
        messageType: reviewers.length > 0 ? 'review_request' : 'agent_response',
        directive: 'Draft the implementation with code/diff and explicitly request critical peer review.',
        roleLabel: 'Implementer',
      });

      reviewers.forEach((rev, idx) => {
        turns.push({
          stepIndex: idx + 1,
          round: idx + 2,
          agentId: rev.id,
          recipientIds: [author.id, 'user'],
          messageType: 'critique',
          directive: `Perform a thorough code & security audit on ${author.name}'s implementation.`,
          roleLabel: 'Code Reviewer (Read-Only)',
          dependsOnAgentId: author.id,
        });
      });

      if (reviewers.length > 0 && maxRounds >= reviewers.length + 2) {
        turns.push({
          stepIndex: reviewers.length + 1,
          round: reviewers.length + 2,
          agentId: author.id,
          recipientIds: ['user', ...reviewers.map((r) => r.id)],
          messageType: 'task_result',
          directive: 'Address review findings, provide refined diff, and note remaining trade-offs.',
          roleLabel: 'Implementer (Revision)',
          dependsOnAgentId: reviewers[reviewers.length - 1].id,
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'battle': {
      // Contestants solve independently -> Evaluator compares in a structured matrix
      const evaluator = leader;
      const contestants = activeAgents.length > 2
        ? activeAgents.filter((a) => a.id !== evaluator.id)
        : activeAgents;

      contestants.forEach((contender, idx) => {
        turns.push({
          stepIndex: idx,
          round: idx + 1,
          agentId: contender.id,
          recipientIds: [evaluator.id, 'user'],
          messageType: 'proposal',
          directive: 'Solve the problem independently without copying peers. Emphasize performance, clarity, and maintainability.',
          roleLabel: `Contender #${idx + 1}`,
        });
      });

      if (maxRounds >= contestants.length + 1) {
        turns.push({
          stepIndex: contestants.length,
          round: contestants.length + 1,
          agentId: evaluator.id,
          recipientIds: ['user', ...contestants.map((c) => c.id)],
          messageType: 'final_consensus',
          directive: 'Evaluate all independent solutions across correctness, complexity, security, and DX in a comparison table.',
          roleLabel: 'Evaluator',
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'consensus': {
      // All selected agents submit proposals -> Leader consolidates recommendation + explicit divergences
      orderedTargets.forEach((agent, idx) => {
        turns.push({
          stepIndex: idx,
          round: idx + 1,
          agentId: agent.id,
          recipientIds: activeAgents.filter((a) => a.id !== agent.id).map((a) => a.id),
          messageType: 'proposal',
          directive: 'Contribute an independent recommendation with explicit risks and conditions.',
          roleLabel: 'Advisor',
        });
      });
      if (activeAgents.length > 1 && maxRounds >= orderedTargets.length + 1) {
        turns.push({
          stepIndex: orderedTargets.length,
          round: orderedTargets.length + 1,
          agentId: leader.id,
          recipientIds: ['user'],
          messageType: 'final_consensus',
          directive: 'Produce a consolidated recommendation clearly documenting agreements and divergences.',
          roleLabel: 'Consensus Chair',
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'autonomous': {
      // Plan -> Execute -> Verify -> Human Approval Request before sensitive mutation
      const planner = leader;
      const executor = activeAgents.find((a) => a.id !== planner.id) ?? planner;
      const verifier = activeAgents.find((a) => a.id !== planner.id && a.id !== executor.id) ?? planner;

      turns.push({
        stepIndex: 0,
        round: 1,
        agentId: planner.id,
        recipientIds: [executor.id],
        messageType: 'task_assignment',
        directive: 'Outline bounded multi-step execution plan respecting project permissions and budget limits.',
        roleLabel: 'Autonomous Planner',
      });
      if (maxRounds >= 2) {
        turns.push({
          stepIndex: 1,
          round: 2,
          agentId: executor.id,
          recipientIds: [verifier.id],
          messageType: 'task_result',
          directive: 'Prepare concrete artifact/diff for step execution without violating write-lock or permission gates.',
          roleLabel: 'Autonomous Executor',
          dependsOnAgentId: planner.id,
        });
      }
      if (maxRounds >= 3) {
        turns.push({
          stepIndex: 2,
          round: 3,
          agentId: verifier.id,
          recipientIds: ['user'],
          messageType: 'approval_request',
          directive: 'Pause execution and request explicit human authorization before applying file/git mutations.',
          roleLabel: 'Safety & Approval Gate',
          dependsOnAgentId: executor.id,
        });
      }
      if (maxRounds >= 4) {
        turns.push({
          stepIndex: 3,
          round: 4,
          agentId: executor.id,
          recipientIds: ['user', planner.id],
          messageType: 'task_result',
          directive: 'Resume after explicit human approval, confirm authorized delivery, and summarize applied changes.',
          roleLabel: 'Post-Approval Execution',
          dependsOnAgentId: verifier.id,
        });
      }
      return { turns: capTurns(turns), parsedMentions };
    }

    case 'meeting': {
      // Technical meeting: read-only, no file modifications allowed
      orderedTargets.forEach((agent, idx) => {
        turns.push({
          stepIndex: idx,
          round: idx + 1,
          agentId: agent.id,
          recipientIds: ['user', ...activeAgents.filter((a) => a.id !== agent.id).map((a) => a.id)],
          messageType: idx === orderedTargets.length - 1 ? 'final_consensus' : 'agent_response',
          directive: 'Participate in read-only technical design meeting. Do not propose direct file writes.',
          roleLabel: idx === 0 ? 'Meeting Lead (Read-Only)' : 'Technical Attendee (Read-Only)',
        });
      });
      return { turns: capTurns(turns), parsedMentions };
    }
  }
}

export interface AgentRoutingIntent {
  fromAgentId: string;
  targetAgentId: string;
  messageType: MessageType;
  intentKind: 'review' | 'critique' | 'help';
  requestedPermission: PermissionKey;
  directive: string;
  roleLabel: string;
}

export interface AgentRoutingExtractionResult {
  intents: AgentRoutingIntent[];
  blockedEscalations: Array<{ targetAgentId: string; targetAgentName: string; requestedPermission: PermissionKey; reason: string }>;
  excludedNonParticipants: string[];
}

function inferRequestedPermission(content: string): PermissionKey {
  const lower = content.toLowerCase();
  if (/\b(aplique|aplicar|escrev|modifiq|alterar arquivo|write_files|patch direto|gravar no disco)\b/.test(lower)) {
    return 'write_files';
  }
  if (/\b(execute o comando|rodar comando|run_commands|terminal|shell)\b/.test(lower)) {
    return 'run_commands';
  }
  if (/\b(commit|push|merge|branch|git)\b/.test(lower) && /\b(faça|execute|aplique|realize)\b/.test(lower)) {
    return 'git';
  }
  return 'chat_only';
}

function inferHandoffKind(content: string): { intentKind: 'review' | 'critique' | 'help'; messageType: MessageType } {
  const lower = content.toLowerCase();
  if (/\b(revis|audit|inspecion|avali|seguran|bordas|edge case|review)\b/.test(lower)) {
    return { intentKind: 'review', messageType: 'critique' };
  }
  if (/\b(critic|desafi|contest|alternativa|compar|debate)\b/.test(lower)) {
    return { intentKind: 'critique', messageType: 'critique' };
  }
  return { intentKind: 'help', messageType: 'help_request' };
}

/**
 * Extracts dynamic agent-to-agent routing intents when a participating agent mentions
 * another active participant to request review, critique, or specialized help.
 * Enforces strict participant scoping and least-privilege permission boundaries.
 */
export function extractAgentRoutingIntents(params: {
  content: string;
  senderAgent: AgentConnection;
  participantIds: string[];
  allAgents: AgentConnection[];
  projectPermissions: PermissionKey[];
}): AgentRoutingExtractionResult {
  const { content, senderAgent, participantIds, allAgents, projectPermissions } = params;
  const parsed = parseMentions(content, participantIds, allAgents);
  const requestedPermission = inferRequestedPermission(content);
  const { intentKind, messageType } = inferHandoffKind(content);

  const intents: AgentRoutingIntent[] = [];
  const blockedEscalations: AgentRoutingExtractionResult['blockedEscalations'] = [];

  for (const targetId of parsed.mentionedAgentIds) {
    if (targetId === senderAgent.id) continue;
    const targetAgent = allAgents.find((a) => a.id === targetId);
    if (!targetAgent || !targetAgent.enabled) continue;

    // Verify target agent's permissions under strict no-elevation rule
    const permCheck = enforcePermissionBoundary({
      targetAgentPermissions: targetAgent.permissions,
      projectPermissions,
      requestedAction: requestedPermission,
      elevatedByPeerMessage: true,
    });

    if (!permCheck.granted) {
      blockedEscalations.push({
        targetAgentId: targetAgent.id,
        targetAgentName: targetAgent.name,
        requestedPermission,
        reason: permCheck.reason,
      });

      // Fallback: if the target agent still has chat_only, allow a safe read-only advisory response
      const chatFallback = enforcePermissionBoundary({
        targetAgentPermissions: targetAgent.permissions,
        projectPermissions,
        requestedAction: 'chat_only',
        elevatedByPeerMessage: true,
      });
      if (!chatFallback.granted) continue;

      intents.push({
        fromAgentId: senderAgent.id,
        targetAgentId: targetAgent.id,
        messageType: 'critique',
        intentKind: 'review',
        requestedPermission: 'chat_only',
        directive: `Peer ${senderAgent.name} requested '${requestedPermission}' which was blocked by least-privilege policy. Provide read-only technical review instead (${targetAgent.specialty}).`,
        roleLabel: `Handoff Restrito (${targetAgent.specialty})`,
      });
      continue;
    }

    intents.push({
      fromAgentId: senderAgent.id,
      targetAgentId: targetAgent.id,
      messageType,
      intentKind,
      requestedPermission,
      directive:
        intentKind === 'review'
          ? `Perform peer review requested by ${senderAgent.name} focusing on ${targetAgent.specialty}.`
          : intentKind === 'critique'
            ? `Critically evaluate ${senderAgent.name}'s output and propose improvements (${targetAgent.specialty}).`
            : `Respond to peer help request from ${senderAgent.name} leveraging ${targetAgent.specialty}.`,
      roleLabel:
        intentKind === 'review'
          ? `Revisão Dinâmica (${targetAgent.specialty})`
          : intentKind === 'critique'
            ? `Avaliação Dinâmica (${targetAgent.specialty})`
            : `Apoio Dinâmico (${targetAgent.specialty})`,
    });
  }

  return {
    intents,
    blockedEscalations,
    excludedNonParticipants: parsed.excludedNonParticipants,
  };
}

/**
 * Security invariant: an agent-to-agent message can NEVER elevate target agent permissions.
 * Effective permissions are strictly the intersection of the target agent's granted permissions
 * and the project's allowed permissions.
 */
export function enforcePermissionBoundary(params: {
  targetAgentPermissions: PermissionKey[];
  projectPermissions: PermissionKey[];
  requestedAction: PermissionKey;
  elevatedByPeerMessage?: boolean;
}): { granted: boolean; reason: string } {
  const { targetAgentPermissions, projectPermissions, requestedAction, elevatedByPeerMessage } = params;

  const hasAgentPerm = targetAgentPermissions.includes(requestedAction);
  const hasProjectPerm = projectPermissions.includes(requestedAction);

  if (elevatedByPeerMessage && !hasAgentPerm) {
    return {
      granted: false,
      reason: `Blocked privilege escalation: peer agent message cannot grant '${requestedAction}'.`,
    };
  }
  if (!hasAgentPerm) {
    return {
      granted: false,
      reason: `Agent lacks permission '${requestedAction}'.`,
    };
  }
  if (!hasProjectPerm) {
    return {
      granted: false,
      reason: `Project workspace restricts permission '${requestedAction}'.`,
    };
  }
  return { granted: true, reason: 'Permission verified under least-privilege policy.' };
}

/**
 * Context isolation guard: returns ONLY memory items and rules belonging to the specified projectId.
 */
export function isolateProjectContext(
  projectId: string,
  allMemory: MemoryEntry[],
  projectRules: ProjectRule[]
): { memory: MemoryEntry[]; rules: ProjectRule[] } {
  return {
    memory: allMemory.filter((entry) => entry.projectId === projectId),
    rules: projectRules.map((r) => ({ ...r })),
  };
}
