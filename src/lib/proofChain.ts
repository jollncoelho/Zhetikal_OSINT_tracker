import type { Edge } from '@xyflow/react';
import type { RelationData } from '../types';

export interface ProofStep {
  edgeId: string;
  fromId: string;
  toId: string;
  relation: string;
  confidence: number;
  source?: string;
  observedAt?: string;
}

export interface ProofPath {
  nodeIds: string[];
  edgeIds: string[];
  steps: ProofStep[];
}

interface Neighbour {
  to: string;
  edge: Edge;
}

/**
 * Plus court chemin entre deux entités, en parcourant les liens dans les deux
 * sens. Une arête n'a pas de flèche d'analyse : « A mentionne B » se lit aussi
 * comme « B est mentionné par A » quand on remonte une chaîne de preuve.
 *
 * Le parcours est déterministe (ordre des arêtes du dossier), ce qui compte
 * pour qu'un même dossier produise toujours la même chaîne.
 */
export function findProofPath(
  nodes: { id: string }[],
  edges: Edge[],
  sourceId: string,
  targetId: string
): ProofPath | null {
  const existing = new Set(nodes.map((node) => node.id));
  if (!existing.has(sourceId) || !existing.has(targetId)) return null;
  if (sourceId === targetId) {
    return { nodeIds: [sourceId], edgeIds: [], steps: [] };
  }

  const adjacency = new Map<string, Neighbour[]>();
  for (const edge of edges) {
    if (!existing.has(edge.source) || !existing.has(edge.target)) continue;
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
    adjacency.get(edge.source)!.push({ to: edge.target, edge });
    adjacency.get(edge.target)!.push({ to: edge.source, edge });
  }

  const queue = [sourceId];
  const visited = new Set([sourceId]);
  const parent = new Map<string, { from: string; edge: Edge }>();
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    if (current === targetId) break;
    for (const neighbour of adjacency.get(current) ?? []) {
      if (visited.has(neighbour.to)) continue;
      visited.add(neighbour.to);
      parent.set(neighbour.to, { from: current, edge: neighbour.edge });
      queue.push(neighbour.to);
    }
  }

  if (!visited.has(targetId)) return null;

  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  const steps: ProofStep[] = [];
  let cursor = targetId;
  while (cursor !== sourceId) {
    const link = parent.get(cursor);
    if (!link) return null;
    const data = (link.edge.data ?? {}) as Partial<RelationData>;
    nodeIds.push(cursor);
    edgeIds.push(link.edge.id);
    steps.push({
      edgeId: link.edge.id,
      fromId: link.from,
      toId: cursor,
      relation: data.relation ?? 'related',
      confidence: typeof data.confidence === 'number' ? data.confidence : 0,
      source: data.source,
      observedAt: data.observedAt,
    });
    cursor = link.from;
  }
  nodeIds.push(sourceId);
  nodeIds.reverse();
  edgeIds.reverse();
  steps.reverse();

  return { nodeIds, edgeIds, steps };
}

/** Rend la chaîne sous forme de texte, prête à être copiée dans un rapport. */
export function formatProofPath(
  path: ProofPath,
  labels: Map<string, string>,
  relationLabel: (relation: string) => string
): string {
  const lines: string[] = [];
  path.nodeIds.forEach((nodeId, index) => {
    if (index > 0) {
      const step = path.steps[index - 1];
      lines.push(
        `  ↓ ${relationLabel(step.relation)} · ${Math.round(step.confidence * 100)}%` +
          (step.source ? ` · ${step.source}` : '') +
          (step.observedAt ? ` · ${step.observedAt.slice(0, 10)}` : '')
      );
    }
    lines.push(`${index + 1}. ${labels.get(nodeId) ?? nodeId}`);
  });
  return lines.join('\n');
}
