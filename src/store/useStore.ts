import { create } from 'zustand';
import { devtools, persist } from 'zustand/middleware';
import { applyNodeChanges, applyEdgeChanges } from '@xyflow/react';
import type {
  CaseData, EntityData, EntityNode, MapPin, PinLink, RelationData,
  TransformFinding, TransformMeta,
} from '../types';
import { DEFAULT_CONFIDENCE, DEFAULT_RELATION, ENTITY_COLORS, ENTITY_ICON_NAMES } from '../types';
import type { Edge } from '@xyflow/react';

interface AppState {
  cases: CaseData[];
  activeCaseId: string | null;
  nodes: EntityNode[];
  edges: Edge[];
  lastSaved: string | null;
  analystName: string;
  setAnalystName: (name: string) => void;

  createCase: (name: string, description: string) => string;
  /**
   * Crée un dossier et y dépose d'un bloc les résultats d'une enquête auto.
   * Les écritures séparées (createCase + addEntity + onConnect) laissaient un
   * dossier vide visible si le navigateur persistait entre deux appels.
   */
  createAutoCase: (payload: {
    name: string;
    description: string;
    notes?: string;
    findings: {
      key: string;
      type: string;
      label: string;
      url: string;
      fields: Record<string, unknown>;
      notes: string;
      confidence: number;
      photoUrl?: string | null;
    }[];
  }) => string;
  switchCase: (id: string) => void;
  deleteCase: (id: string) => void;
  updateCase: (id: string, name: string, description: string, updates?: Partial<CaseData>) => void;
  closeCase: () => void;

  addEntity: (type: string, label: string, extra?: Partial<EntityData>) => string;
  /**
   * Dépose les résultats d'un transform dans le dossier actif, en une seule
   * mutation : nœuds, arêtes et provenance arrivent ensemble, ou pas du tout.
   * Renvoie le nombre de nœuds réellement ajoutés (les doublons sont ignorés).
   */
  addTransformResults: (
    sourceNodeId: string,
    findings: TransformFinding[],
    meta: TransformMeta
  ) => number;
  updateNodeData: (nodeId: string, data: Partial<EntityData>) => void;
  deleteNode: (nodeId: string) => void;

  onConnect: (connection: any) => void;
  deleteEdge: (edgeId: string) => void;
  updateEdgeData: (edgeId: string, data: Partial<RelationData>) => void;
  onNodesChange: (changes: any) => void;
  onEdgesChange: (changes: any) => void;

  clearCanvas: () => void;
  /**
   * Remplace d'un bloc le contenu du dossier actif (entités, liens, points de
   * carte). Utilisé par la restauration d'un point de restauration : les
   * mutateurs habituels ajoutent ou modifient, aucun ne sait réécrire l'état.
   */
  replaceCaseContent: (content: {
    nodes: EntityNode[];
    edges: Edge[];
    locations?: MapPin[];
    pinLinks?: PinLink[];
  }) => void;
  saveProgress: () => void;
  exportCase: () => string;
  importCase: (json: string) => boolean;
  updateCaseNotes: (notes: string) => void;
  updateCaseTitle: (title: string) => void;

  addPin: (pin: Omit<MapPin, 'id'>) => string;
  updatePin: (id: string, updates: Partial<MapPin>) => void;
  deletePin: (id: string) => void;
  addPinLink: (link: Omit<PinLink, 'id'>) => string;
  removePinLink: (id: string) => void;
}

/* `ENTITY_ICONS` vivait ici en double de `ENTITY_ICON_NAMES` (types.ts), et les
   deux avaient divergé : tout nouveau type d'entité retombait sur l'icône
   « Globe » parce que seule la copie locale était lue. On n'en garde qu'une. */

export const useStore = create<AppState>()(
  devtools(
    persist(
      (set, get) => ({
        cases: [],
        activeCaseId: null,
        nodes: [],
        edges: [],
        lastSaved: null,
        analystName: '',
        setAnalystName: (name) => set({ analystName: name }),

        createCase: (name, description) => {
          const id = crypto.randomUUID();
          const newCase: CaseData = {
            id,
            name,
            description,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            nodes: [],
            edges: [],
            locations: [],
            pinLinks: [],
            caseNotes: '',
            caseTitle: '',
          };
          set((state) => ({
            cases: [...state.cases, newCase],
            activeCaseId: id,
            nodes: [],
            edges: [],
          }));
          return id;
        },

        createAutoCase: ({ name, description, notes, findings }) => {
          const id = crypto.randomUUID();
          // Disposition en étoile : la saisie au centre, chaque compte trouvé
          // sur un cercle. React Flow recadrera via <InitialViewport> quand
          // activeCaseId change, inutile de deviner le zoom ici.
          const center = { x: 420, y: 300 };
          const radius = 300;
          const ids = new Map<string, string>();
          const nodes: EntityNode[] = findings.map((finding, index) => {
            const nodeId = crypto.randomUUID();
            ids.set(finding.key, nodeId);
            const isRoot = finding.key === 'root' || index === 0;
            const angle = isRoot
              ? 0
              : ((index - 1) * 2 * Math.PI) / Math.max(1, findings.length - 1);
            return {
              id: nodeId,
              type: 'entity',
              position: isRoot
                ? center
                : {
                    x: center.x + Math.cos(angle) * radius,
                    y: center.y + Math.sin(angle) * radius,
                  },
              data: {
                entityType: finding.type,
                label: finding.label,
                notes: finding.notes,
                color: (ENTITY_COLORS as Record<string, string>)[finding.type] || '#10b981',
                icon: (ENTITY_ICON_NAMES as Record<string, string>)[finding.type] || 'Globe',
                fields: {
                  ...finding.fields,
                  ...(finding.url ? { url: finding.url } : {}),
                },
                ...(finding.photoUrl ? { photoUrl: finding.photoUrl } : {}),
              } as EntityData,
            };
          });

          const edges: Edge[] = findings
            .filter((finding) => finding.key !== 'root')
            .flatMap((finding) => {
              const source = ids.get('root');
              const target = ids.get(finding.key);
              if (!source || !target) return [];
              return [{
                id: crypto.randomUUID(),
                source,
                target,
                sourceHandle: 'right',
                targetHandle: 'left',
                type: 'custom',
                animated: false,
                data: {
                  relation: 'alias',
                  confidence: Math.max(0.15, Math.min(0.9, finding.confidence)),
                },
              }];
            });

          const newCase: CaseData = {
            id,
            name,
            description,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            nodes,
            edges,
            locations: [],
            pinLinks: [],
            caseNotes: notes ?? '',
            caseTitle: '',
            origin: 'auto',
          };
          set((state) => ({
            cases: [...state.cases, newCase],
            activeCaseId: id,
            nodes,
            edges,
          }));
          return id;
        },

        switchCase: (id) => {
          const caseData = get().cases.find((c) => c.id === id);
          if (!caseData) return;
          set({
            activeCaseId: id,
            nodes: caseData.nodes,
            edges: caseData.edges,
          });
        },

        deleteCase: (id) => {
          set((state) => {
            const newCases = state.cases.filter((c) => c.id !== id);
            let newActiveId = state.activeCaseId;
            let newNodes: EntityNode[] = [];
            let newEdges: Edge[] = [];
            if (state.activeCaseId === id) {
              newActiveId = newCases.length > 0 ? newCases[0].id : null;
              if (newActiveId) {
                const activeCase = newCases.find((c) => c.id === newActiveId);
                newNodes = activeCase?.nodes || [];
                newEdges = activeCase?.edges || [];
              }
            }
            return {
              cases: newCases,
              activeCaseId: newActiveId,
              nodes: newNodes,
              edges: newEdges,
            };
          });
        },

        updateCase: (id, name, description, updates = {}) => {
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === id ? { ...c, name, description, ...updates } : c
            ),
          }));
        },

        closeCase: () => {
          set({ activeCaseId: null, nodes: [], edges: [] });
        },

        addEntity: (type, label, extra = {}) => {
          const id = crypto.randomUUID();
          const newNode: EntityNode = {
            id,
            type: 'entity',
            position: { x: Math.random() * 400 + 100, y: Math.random() * 400 + 100 },
            data: {
              entityType: type,
              label,
              notes: '',
              color: (ENTITY_COLORS as Record<string, string>)[type] || '#10b981',
              icon: (ENTITY_ICON_NAMES as Record<string, string>)[type] || 'Globe',
              ...extra,
            } as EntityData,
          };
          set((state) => {
            if (!state.activeCaseId) return state;
            const updatedCases = state.cases.map((c) =>
              c.id === state.activeCaseId
                ? { ...c, nodes: [...c.nodes, newNode] }
                : c
            );
            return {
              cases: updatedCases,
              nodes: [...state.nodes, newNode],
            };
          });
          return id;
        },

        addTransformResults: (sourceNodeId, findings, meta) => {
          const state = get();
          const activeCaseId = state.activeCaseId;
          if (!activeCaseId) return 0;
          const source = state.nodes.find((node) => node.id === sourceNodeId);
          if (!source) return 0;

          const seen = new Set(
            state.nodes.map((node) => {
              const data = node.data as EntityData;
              return `${data.entityType}:${String(data.label ?? '').trim().toLowerCase()}`;
            })
          );
          const addedNodes: EntityNode[] = [];
          const addedEdges: Edge[] = [];
          const radius = 340;

          findings.forEach((finding, index) => {
            const label = String(finding.label ?? '').trim();
            if (!label) return;
            const key = `${finding.type}:${label.toLowerCase()}`;
            if (seen.has(key)) return;
            seen.add(key);

            const id = crypto.randomUUID();
            const angle = (index * 2 * Math.PI) / Math.max(1, findings.length);
            addedNodes.push({
              id,
              type: 'entity',
              position: {
                x: source.position.x + 280 + Math.cos(angle) * radius,
                y: source.position.y + Math.sin(angle) * radius,
              },
              data: {
                entityType: finding.type,
                label,
                notes: finding.notes ?? '',
                color: (ENTITY_COLORS as Record<string, string>)[finding.type] || '#10b981',
                icon: (ENTITY_ICON_NAMES as Record<string, string>)[finding.type] || 'Globe',
                fields: {
                  ...(finding.fields ?? {}),
                  ...(finding.url ? { url: finding.url } : {}),
                  _source: meta.source,
                  _observedAt: meta.observedAt,
                  _transform: meta.transformId,
                },
              } as EntityData,
            });
            addedEdges.push({
              id: crypto.randomUUID(),
              source: sourceNodeId,
              target: id,
              sourceHandle: 'right',
              targetHandle: 'left',
              type: 'custom',
              animated: false,
              data: {
                relation: 'related',
                confidence: Math.max(0.1, Math.min(0.85, finding.confidence)),
                source: meta.source,
                observedAt: meta.observedAt,
                transform: meta.transformId,
              },
            });
          });

          if (addedNodes.length === 0) return 0;
          set((current) => ({
            nodes: [...current.nodes, ...addedNodes],
            edges: [...current.edges, ...addedEdges],
            cases: current.cases.map((item) =>
              item.id === activeCaseId
                ? {
                    ...item,
                    nodes: [...item.nodes, ...addedNodes],
                    edges: [...item.edges, ...addedEdges],
                  }
                : item
            ),
          }));
          return addedNodes.length;
        },

        updateNodeData: (nodeId, data) => {
          set((state) => ({
            nodes: state.nodes.map((n) =>
              n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n
            ),
          }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? {
                      ...c,
                      nodes: c.nodes.map((n) =>
                        n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n
                      ),
                    }
                  : c
              ),
            }));
          }
        },

        deleteNode: (nodeId) => {
          set((state) => ({
            nodes: state.nodes.filter((n) => n.id !== nodeId),
            edges: state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
          }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? {
                      ...c,
                      nodes: c.nodes.filter((n) => n.id !== nodeId),
                      edges: c.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
                    }
                  : c
              ),
            }));
          }
        },

        onConnect: (connection) => {
          const edge: Edge = {
            id: crypto.randomUUID(),
            source: connection.source,
            target: connection.target,
            sourceHandle: connection.sourceHandle,
            targetHandle: connection.targetHandle,
            type: 'custom',
            animated: false,
            data: { relation: DEFAULT_RELATION, confidence: DEFAULT_CONFIDENCE },
          };
          set((state) => ({ edges: [...state.edges, edge] }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? { ...c, edges: [...c.edges, edge] }
                  : c
              ),
            }));
          }
        },

        updateEdgeData: (edgeId, data) => {
          const patch = (edge: Edge): Edge => {
            if (edge.id !== edgeId) return edge;
            const current = (edge.data ?? {}) as Partial<RelationData>;
            return {
              ...edge,
              data: {
                relation: current.relation ?? DEFAULT_RELATION,
                confidence: current.confidence ?? DEFAULT_CONFIDENCE,
                ...data,
              },
            };
          };
          set((state) => ({ edges: state.edges.map(patch) }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId ? { ...c, edges: c.edges.map(patch) } : c
              ),
            }));
          }
        },

        deleteEdge: (edgeId) => {
          set((state) => ({ edges: state.edges.filter((e) => e.id !== edgeId) }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? { ...c, edges: c.edges.filter((e) => e.id !== edgeId) }
                  : c
              ),
            }));
          }
        },

        onNodesChange: (changes) => {
          set((state) => ({ nodes: applyNodeChanges(changes, state.nodes) }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? { ...c, nodes: applyNodeChanges(changes, c.nodes) }
                  : c
              ),
            }));
          }
        },

        onEdgesChange: (changes) => {
          set((state) => ({ edges: applyEdgeChanges(changes, state.edges) }));
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? { ...c, edges: applyEdgeChanges(changes, c.edges) }
                  : c
              ),
            }));
          }
        },

        clearCanvas: () => {
          set({ nodes: [], edges: [] });
          const activeCaseId = get().activeCaseId;
          if (activeCaseId) {
            set((state) => ({
              cases: state.cases.map((c) =>
                c.id === activeCaseId
                  ? { ...c, nodes: [], edges: [], locations: [], pinLinks: [] }
                  : c
              ),
            }));
          }
        },

        replaceCaseContent: (content) => {
          const activeCaseId = get().activeCaseId;
          if (!activeCaseId) return;
          const nodes = content.nodes ?? [];
          const edges = content.edges ?? [];
          set((state) => ({
            nodes,
            edges,
            cases: state.cases.map((c) =>
              c.id === activeCaseId
                ? {
                    ...c,
                    nodes,
                    edges,
                    locations: content.locations ?? c.locations ?? [],
                    pinLinks: content.pinLinks ?? c.pinLinks ?? [],
                    updatedAt: new Date().toISOString(),
                  }
                : c
            ),
          }));
        },

        saveProgress: () => {
          const state = get();
          const caseData = state.cases.find((c) => c.id === state.activeCaseId);
          if (!caseData) return;
          const json = JSON.stringify(caseData, null, 2);
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${caseData.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.json`;
          a.click();
          URL.revokeObjectURL(url);
          set({ lastSaved: new Date().toISOString() });
        },

        exportCase: () => {
          const state = get();
          const caseData = state.cases.find((c) => c.id === state.activeCaseId);
          if (!caseData) return '';
          const json = JSON.stringify(caseData, null, 2);
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${caseData.name.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.json`;
          a.click();
          URL.revokeObjectURL(url);
          return json;
        },

        importCase: (json) => {
          try {
            const caseData = JSON.parse(json) as CaseData;
            if (!caseData || typeof caseData !== 'object' || !Array.isArray(caseData.nodes)) {
              throw new Error('Structure de dossier invalide');
            }
            set((state) => ({
              cases: [...state.cases, caseData],
            }));
            return true;
          } catch (e) {
            console.error('Invalid JSON', e);
            return false;
          }
        },

        updateCaseNotes: (notes) => {
          const activeCaseId = get().activeCaseId;
          if (!activeCaseId) return;
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === activeCaseId ? { ...c, caseNotes: notes } : c
            ),
          }));
        },

        updateCaseTitle: (title) => {
          const activeCaseId = get().activeCaseId;
          if (!activeCaseId) return;
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === activeCaseId ? { ...c, caseTitle: title } : c
            ),
          }));
        },

        addPin: (pin) => {
          const id = crypto.randomUUID();
          set((state) => {
            if (!state.activeCaseId) return state;
            const updatedCases = state.cases.map((c) =>
              c.id === state.activeCaseId
                ? { ...c, locations: [...(c.locations || []), { ...pin, id }] }
                : c
            );
            return { cases: updatedCases };
          });
          return id;
        },

        updatePin: (id, updates) => {
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === state.activeCaseId
                ? {
                    ...c,
                    locations: (c.locations || []).map((p) =>
                      p.id === id ? { ...p, ...updates } : p
                    ),
                  }
                : c
            ),
          }));
        },

        deletePin: (id) => {
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === state.activeCaseId
                ? { ...c, locations: (c.locations || []).filter((p) => p.id !== id) }
                : c
            ),
          }));
        },

        addPinLink: (link) => {
          const id = crypto.randomUUID();
          set((state) => {
            if (!state.activeCaseId) return state;
            const updatedCases = state.cases.map((c) =>
              c.id === state.activeCaseId
                ? { ...c, pinLinks: [...(c.pinLinks || []), { ...link, id }] }
                : c
            );
            return { cases: updatedCases };
          });
          return id;
        },

        removePinLink: (id) => {
          set((state) => ({
            cases: state.cases.map((c) =>
              c.id === state.activeCaseId
                ? { ...c, pinLinks: (c.pinLinks || []).filter((l) => l.id !== id) }
                : c
            ),
          }));
        },
      }),
      { name: 'ghostint-storage' }
    )
  )
);