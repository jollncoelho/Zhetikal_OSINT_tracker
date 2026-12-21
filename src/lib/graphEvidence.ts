import type { Edge } from '@xyflow/react';
import { buildArtifact, sha512 } from './capture';
import {
  admiraltyCode,
  admiraltyColor,
  readAdmiralty,
  type EntityData,
  type EntityNode,
  type RelationData,
} from '../types';
import type { EvidenceArtifact, MetadataResponse } from '../types/investigation';

/**
 * Adresse stable d'une entité du graphe dans le dossier de preuves.
 * Elle sert de clé de rapprochement : synchroniser deux fois la même entité ne
 * doit pas créer deux preuves jumelles.
 */
export function graphEntityTargetUrl(graphCaseId: string, nodeId: string): string {
  return `ghostint://graph/${graphCaseId}/${nodeId}`;
}

/** Identifiant stable : une entité = une pièce, mise à jour plutôt que dupliquée. */
export function graphEntityArtifactId(graphCaseId: string, nodeId: string): string {
  return `graph-entity-${graphCaseId}-${nodeId}`;
}

interface BuildParams {
  evidenceCaseId: string;
  graphCaseId: string;
  node: EntityNode;
  edges: Edge[];
  nodeLabels: Map<string, string>;
  /** Libellés traduits de la cotation, pour un constat lisible dans le rapport. */
  gradeLabels?: { source: string; credibility: string };
  /** Pièce existante : on garde sa date de première capture. */
  existing?: EvidenceArtifact;
}

interface GraphSnapshot {
  label: string;
  entityType: string;
  fields: Record<string, unknown>;
  notes: string;
  admiralty: string;
  relations: string[];
}

function snapshotOf(node: EntityNode, edges: Edge[], nodeLabels: Map<string, string>): GraphSnapshot {
  const data = node.data as EntityData;
  const grade = readAdmiralty(data.admiralty);
  const relations = edges
    .filter((edge) => edge.source === node.id || edge.target === node.id)
    .map((edge) => {
      const otherId = edge.source === node.id ? edge.target : edge.source;
      const detail = (edge.data ?? {}) as Partial<RelationData>;
      return [
        detail.relation ?? 'related',
        nodeLabels.get(otherId) ?? otherId,
        String(detail.confidence ?? ''),
        String(detail.source ?? ''),
        String(detail.observedAt ?? ''),
      ].join('|');
    })
    .sort();
  return {
    label: String(data.label ?? node.id).trim() || node.id,
    entityType: String(data.entityType ?? ''),
    fields: (data.fields ?? {}) as Record<string, unknown>,
    notes: String(data.notes ?? ''),
    admiralty: grade ? admiraltyCode(grade) : '',
    relations,
  };
}

/**
 * Empreinte du constat : elle ne change que si l'analyste modifie l'entité,
 * sa cotation ou ses liens. Sert à décider si une pièce doit être réécrite.
 */
export function graphEntityFingerprint(node: EntityNode, edges: Edge[], nodeLabels: Map<string, string>): string {
  return JSON.stringify(snapshotOf(node, edges, nodeLabels));
}

/**
 * Transforme une entité du graphe en constat local horodaté.
 *
 * Ce n'est volontairement pas une vérification indépendante : c'est un
 * **constat** (type, libellé, champs, cotation de l'analyste, relations et
 * date) qui entre dans la chaîne de conservation avec une empreinte SHA-512,
 * comme une capture. L'identifiant est stable pour que la cotation modifiée
 * remplace l'ancienne version au lieu d'en créer une deuxième.
 */
export async function buildGraphEntityArtifact({
  evidenceCaseId,
  graphCaseId,
  node,
  edges,
  nodeLabels,
  gradeLabels,
  existing,
}: BuildParams): Promise<EvidenceArtifact> {
  const data = node.data as EntityData;
  const snapshot = snapshotOf(node, edges, nodeLabels);
  const grade = readAdmiralty(data.admiralty);
  const targetUrl = graphEntityTargetUrl(graphCaseId, node.id);
  const fingerprint = JSON.stringify(snapshot);

  const gradeLine = grade
    ? `Cotation : ${admiraltyCode(grade)} — ${gradeLabels?.source ?? grade.source} · ${gradeLabels?.credibility ?? String(grade.credibility)}`
    : 'Cotation : non renseignée';

  const lines = [
    `Type : ${snapshot.entityType}`,
    `Libellé : ${snapshot.label}`,
    gradeLine,
    ...Object.entries(snapshot.fields)
      .filter(([key]) => !key.startsWith('_'))
      .map(([key, value]) => `${key} : ${String(value)}`),
    ...(snapshot.relations.length
      ? ['', 'Relations :', ...snapshot.relations.map((item) => `- ${item.replaceAll('|', ' · ')}`)]
      : []),
    ...(snapshot.notes ? ['', 'Notes :', snapshot.notes] : []),
  ];
  const text = lines.join('\n');
  const url = typeof snapshot.fields.url === 'string' && snapshot.fields.url.trim() ? snapshot.fields.url.trim() : '';

  const metadata: MetadataResponse = {
    finalUrl: url || targetUrl,
    title: snapshot.label,
    status: 0,
    contentType: 'text/plain',
    html: text,
    meta: {
      entityType: snapshot.entityType,
      graphCaseId,
      nodeId: node.id,
      graphFingerprint: fingerprint,
      admiralty: grade ? admiraltyCode(grade) : '',
      admiraltySource: grade?.source ?? '',
      admiraltyCredibility: grade ? String(grade.credibility) : '',
      admiraltySourceLabel: grade ? (gradeLabels?.source ?? grade.source) : '',
      admiraltyCredibilityLabel: grade ? (gradeLabels?.credibility ?? String(grade.credibility)) : '',
      admiraltyColor: grade ? admiraltyColor(grade) : '',
      firstCapturedAt: existing?.captured_at ?? '',
      ...Object.fromEntries(
        Object.entries(snapshot.fields)
          .filter(([key]) => !key.startsWith('_'))
          .map(([key, value]) => [key, String(value)])
      ),
    },
    links: url ? [url] : [],
    text: lines,
    textContent: text,
    screenshotDataUrl: '',
    bytes: new Blob([text]).size,
  };

  const artifact = await buildArtifact(
    evidenceCaseId,
    { targetUrl, notes: [gradeLine, snapshot.notes].filter(Boolean).join('\n') },
    metadata,
    'graph-entity'
  );

  // Une pièce de graphe n'est pas une capture d'écran : on la présente comme
  // une note datée, avec un identifiant et une empreinte stables.
  artifact.id = graphEntityArtifactId(graphCaseId, node.id);
  artifact.artifact_type = 'text_note';
  artifact.title = `${snapshot.label} · ${snapshot.entityType}`;
  artifact.captured_at = existing?.captured_at ?? artifact.captured_at;
  artifact.created_at = existing?.created_at ?? artifact.created_at;
  artifact.sha512 = await sha512(`${targetUrl}|${fingerprint}|${text}`);
  if (existing) artifact.meta.syncedAt = new Date().toISOString();
  return artifact;
}
