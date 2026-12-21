import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  ConnectionMode,
  ConnectionLineType,
  useStore,
  useReactFlow,
  type NodeTypes,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
  type Connection,
} from '@xyflow/react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { CaseData, EntityData, EntityNode, RelationData } from '../types';
import { admiraltyCode, readAdmiralty } from '../types';
import NotePanel from './NotePanel';
import EntityNodeComponent from './EntityNode';
import SocialNodeComponent from './SocialNode';
import CustomEdge from './CustomEdge';
import GraphHud from './GraphHud';
import EdgeInspector from './EdgeInspector';
import TransformMenu from './TransformMenu';
import ProofChainPanel from './ProofChainPanel';
import { findProofPath, type ProofPath } from '../lib/proofChain';
import { GraphFilterProvider } from './GraphFilter';
import { matchesQuery } from '../lib/graphFilter';
import { useToast } from './Toast';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../theme/ThemeContext';

const nodeTypes: NodeTypes = {
  entity: EntityNodeComponent as NodeTypes['entity'],
  social: SocialNodeComponent as NodeTypes['social'],
};

const edgeTypes = {
  custom: CustomEdge,
};

function FlowExporter({
  activeCase,
  nodes,
  edges,
  onRegisterExportPng,
  onRegisterExportPdf,
}: {
  activeCase: CaseData | null;
  nodes: EntityNode[];
  edges: Edge[];
  onRegisterExportPng: (fn: () => Promise<void>) => void;
  onRegisterExportPdf: (fn: () => Promise<void>) => void;
}) {
  const toast = useToast();
  const { t } = useLanguage();

  const captureViewport = useCallback(async (): Promise<string> => {
    const element = document.querySelector('.react-flow') as HTMLElement | null;
    if (!element) {
      throw new Error('Graphique non trouvé');
    }    await new Promise(resolve => setTimeout(resolve, 300));
    return toPng(element, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: 'var(--cyber-black)',
      width: element.offsetWidth,
      height: element.offsetHeight,
      style: { transform: 'none', margin: '0' },
      filter: (node) => {
        if (node instanceof Element) {
          if (node.classList.contains('react-flow__controls')) return false;
          if (node.classList.contains('react-flow__minimap')) return false;
          if (node.classList.contains('react-flow__panel')) return false;
          if (node.tagName === 'BUTTON') return false;
        }
        return true;
      },
    });
  }, []);

  useEffect(() => {
    const exportPng = async () => {
      if (!activeCase) {
        toast.warning(t('toast.noActiveCase'));
        return;
      }
      try {
        const dataUrl = await captureViewport();
        const link = document.createElement('a');
        link.download = `${activeCase.name.replace(/\s+/g, '_')}_graph.png`;
        link.href = dataUrl;
        link.click();
        toast.success(t('toast.exportedPng'), activeCase.name);
      } catch (err) {
        console.error("Erreur export PNG:", err);
        toast.error(t('toast.exportFailed'), (err as Error).message);
      }
    };

    const exportPdf = async () => {
      if (!activeCase) {
        toast.warning(t('toast.noActiveCase'));
        return;
      }
      try {
        // Capturer le graphe
        const element = document.querySelector('.react-flow') as HTMLElement | null;
        if (!element) throw new Error('Graphique non trouvé');
        await new Promise(resolve => setTimeout(resolve, 300));
        const graphImage = await toPng(element, {
          cacheBust: true,
          pixelRatio: 2,
          backgroundColor: 'var(--cyber-black)',
          width: element.offsetWidth,
          height: element.offsetHeight,
          style: { transform: 'none', margin: '0' },
          filter: (node) => {
            if (node instanceof Element) {
              if (node.classList.contains('react-flow__controls')) return false;
              if (node.classList.contains('react-flow__minimap')) return false;
              if (node.classList.contains('react-flow__panel')) return false;
              if (node.tagName === 'BUTTON') return false;
            }
            return true;
          },
        });

        // Créer le PDF
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = 15;
        
        // ========== PAGE 1: COUVERTURE + GRAPHE ==========
        // En-tête bleu
        pdf.setFillColor(30, 58, 138);
        pdf.rect(0, 0, pageWidth, 25, 'F');
        
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(16);
        pdf.setFont('helvetica', 'bold');
        pdf.text("Rapport d'Investigation OSINT", margin, 15);
        
        let y = 35;
        pdf.setTextColor(0, 0, 0);
        pdf.setFontSize(14);
        pdf.setFont('helvetica', 'bold');
        pdf.text(activeCase.name, margin, y);
        y += 8;
        
        pdf.setFontSize(10);
        pdf.setFont('helvetica', 'normal');
        pdf.text(`Dossier: ${activeCase.name}`, margin, y);
        y += 15;
        
        // Image du graphe
        const imgWidth = pageWidth - (margin * 2);
        const imgHeight = (element.offsetHeight / element.offsetWidth) * imgWidth;
        pdf.addImage(graphImage, 'PNG', margin, y, imgWidth, Math.min(imgHeight, 100));
        y += Math.min(imgHeight, 100) + 10;
        
        // Légende
        pdf.setFontSize(8);
        pdf.setTextColor(100, 100, 100);
        pdf.text(`Graphe d'investigation — ${nodes.length} entités, ${edges.length} liens`, pageWidth / 2, y, { align: 'center' });
        y += 15;
        
        // Tableau statistiques
        pdf.setFillColor(30, 58, 138);
        pdf.rect(margin, y, pageWidth - (margin * 2), 8, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(9);
        pdf.setFont('helvetica', 'bold');
        pdf.text('Statistique', margin + 2, y + 5);
        pdf.text('Valeur', pageWidth / 2, y + 5);
        pdf.text('Dossier', pageWidth - margin - 2, y + 5, { align: 'right' });
        
        y += 10;
        pdf.setTextColor(0, 0, 0);
        pdf.setFont('helvetica', 'normal');
        
        pdf.setFillColor(240, 240, 250);
        pdf.rect(margin, y, pageWidth - (margin * 2), 7, 'F');
        pdf.text('Entités', margin + 2, y + 5);
        pdf.setFont('helvetica', 'bold');
        pdf.text(String(nodes.length), pageWidth / 2, y + 5);
        pdf.setFont('helvetica', 'normal');
        pdf.text(activeCase.name, pageWidth - margin - 2, y + 5, { align: 'right' });
        y += 7;
        
        pdf.text('Liens', margin + 2, y + 5);
        pdf.setFont('helvetica', 'bold');
        pdf.text(String(edges.length), pageWidth / 2, y + 5);
        pdf.setFont('helvetica', 'normal');
        y += 7;
        
        pdf.text('Date', margin + 2, y + 5);
        pdf.setFont('helvetica', 'bold');
        pdf.text(new Date().toLocaleDateString('fr-FR'), pageWidth / 2, y + 5);
        pdf.setFont('helvetica', 'normal');
        y += 15;
        
        // Nom de la personne
        const personNode = nodes.find(n => (n.data as EntityData).entityType === 'person');
        if (personNode) {
          pdf.setFontSize(9);
          pdf.setFont('helvetica', 'italic');
          pdf.text(`Nom: ${(personNode.data as EntityData).label}`, margin, y);
        }
        
        // ========== PAGE 2+: LISTE DÉTAILLÉE DES ENTITÉS ==========
        pdf.addPage();
        y = margin;
        
        // Titre de la page 2
        pdf.setFillColor(30, 58, 138);
        pdf.rect(0, 0, pageWidth, 15, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(12);
        pdf.setFont('helvetica', 'bold');
        pdf.text('Détail des Entités', margin, 10);
        
        y = 22;
        pdf.setTextColor(0, 0, 0);
        pdf.setFontSize(10);
        pdf.setFont('helvetica', 'bold');

        /* Légende de cotation, uniquement si le dossier contient au moins une
           entité cotée : un rapport qui affiche « B2 » sans dire ce que cela
           veut dire ne sert à personne. */
        const gradedNodes = nodes.filter((node) => readAdmiralty((node.data as EntityData).admiralty));
        if (gradedNodes.length > 0) {
          pdf.setFontSize(8);
          pdf.setFont('helvetica', 'italic');
          pdf.text(
            `Cote amirauté (entre crochets) : fiabilité de la source A (fiable) à F (non évaluable) x crédibilité de l'information 1 (confirmée) à 6 (non évaluable). ${gradedNodes.length} entité(s) cotée(s).`,
            margin,
            y
          );
          y += 6;
          pdf.setFontSize(10);
          pdf.setFont('helvetica', 'bold');
        }
        
        // Grouper les entités par type
        const entitiesByType: Record<string, EntityNode[]> = {};
        nodes.forEach(node => {
          const type = (node.data as EntityData).entityType || 'other';
          if (!entitiesByType[type]) {
            entitiesByType[type] = [];
          }
          entitiesByType[type].push(node);
        });
        
        // Afficher chaque type d'entité
        Object.entries(entitiesByType).forEach(([type, typeNodes]) => {
          // Vérifier si on a besoin d'une nouvelle page
          if (y > pageHeight - 30) {
            pdf.addPage();
            y = margin;
          }
          
          // Titre de la section
          pdf.setFillColor(230, 230, 240);
          pdf.rect(margin, y - 3, pageWidth - (margin * 2), 7, 'F');
          pdf.setFont('helvetica', 'bold');
          pdf.setTextColor(30, 58, 138);
          pdf.text(`${type.charAt(0).toUpperCase() + type.slice(1)} (${typeNodes.length})`, margin + 2, y + 2);
          y += 10;
          
          // Liste des entités de ce type
          pdf.setFont('helvetica', 'normal');
          pdf.setTextColor(0, 0, 0);
          pdf.setFontSize(8);
          
          typeNodes.forEach(node => {
            if (y > pageHeight - 15) {
              pdf.addPage();
              y = margin;
            }
            
            const data = node.data as EntityData;
            const grade = readAdmiralty(data.admiralty);
            pdf.setFont('helvetica', 'bold');
            pdf.text(`• ${data.label}${grade ? `   [${admiraltyCode(grade)}]` : ''}`, margin + 5, y);
            y += 4;
            
            pdf.setFont('helvetica', 'normal');
            if (data.notes) {
              const splitNotes = pdf.splitTextToSize(data.notes, pageWidth - (margin * 2) - 10);
              pdf.text(splitNotes, margin + 7, y);
              y += splitNotes.length * 4;
            }
            
            // Afficher les champs personnalisés s'ils existent
            if (data.fields) {
              Object.entries(data.fields).forEach(([key, value]) => {
                if (y > pageHeight - 10) {
                  pdf.addPage();
                  y = margin;
                }
                pdf.text(`  ${key}: ${value}`, margin + 7, y);
                y += 4;
              });
            }
            
            y += 3;
          });
          
          y += 5;
        });
        
        // Sauvegarder le PDF
        pdf.save(`${activeCase.name.replace(/\s+/g, '_')}_rapport.pdf`);
        toast.success(t('toast.exportedPdf'), activeCase.name);
      } catch (err) {
        console.error("Erreur export PDF:", err);
        toast.error(t('toast.exportFailed'), (err as Error).message);
      }
    };

    onRegisterExportPng(exportPng);
    onRegisterExportPdf(exportPdf);
  }, [activeCase, captureViewport, onRegisterExportPng, onRegisterExportPdf, nodes, edges, toast, t]);

  return null;
}

interface InfoTabProps {
  nodes: EntityNode[];
  edges: Edge[];
  selectedEdgeId: string | null;
  selectedNodeId: string | null;
  notePanelOpen: boolean;
  activeCase: CaseData | null;
  onNodesChange: OnNodesChange<EntityNode>;
  onEdgesChange: OnEdgesChange;
  onConnect: (connection: Connection) => void;
  onEdgeClick: (e: React.MouseEvent, edge: Edge) => void;
  onNodeClick: (e: React.MouseEvent, node: Node) => void;
  onPaneClick: () => void;
  onSetNotePanelOpen: (open: boolean) => void;
  onSetSelectedNodeId: (id: string | null) => void;
  onSetSelectedEdgeId: (id: string | null) => void;
  updateNodeData: (nodeId: string, data: Partial<EntityData>) => void;
  updateEdgeData: (edgeId: string, data: Partial<RelationData>) => void;
  updateCaseNotes: (notes: string) => void;
  updateCaseTitle: (title: string) => void;
  onRegisterExportPng: (fn: () => Promise<void>) => void;
  onRegisterExportPdf: (fn: () => Promise<void>) => void;
}

/**
 * Cadre le graphe à l'ouverture, centré, sans jamais dépasser 50 %.
 *
 * Sans ce réglage, React Flow démarre à son viewport par défaut — zoom 1 (100 %)
 * ancré sur le coin supérieur gauche — donc un dossier dont les nœuds sont
 * posés autour de l'origine apparaît décentré vers le haut à gauche, et un
 * dossier étalé sort de l'écran.
 *
 * `fitView` avec `maxZoom` donne les deux comportements d'un coup : un petit
 * graphe est plafonné à 50 %, un grand graphe descend plus bas pour tenir
 * entièrement, et le centre du cadrage est toujours le centre des nœuds.
 *
 * Le point délicat est le *moment*. Nos nœuds sont des composants React dont
 * les dimensions viennent du DOM : appeler `fitView` avant qu'elles soient
 * mesurées cadrerait des boîtes de taille nulle, donc un zoom infini ramené au
 * plafond de 50 % — et un graphe large déborderait quand même. On attend donc
 * que chaque nœud ait une largeur et une hauteur réelles.
 */
function InitialViewport({ maxZoom = 0.5 }: { maxZoom?: number }) {
  const { fitView } = useReactFlow();
  const fitted = useRef(false);

  const allMeasured = useStore((state) => {
    const nodes = state.nodes;
    if (nodes.length === 0) return false;
    return nodes.every((node) => {
      const internal = state.nodeLookup?.get(node.id);
      const width = internal?.measured?.width ?? node.measured?.width ?? node.width ?? 0;
      const height = internal?.measured?.height ?? node.measured?.height ?? node.height ?? 0;
      return width > 0 && height > 0;
    });
  });

  const fit = useCallback(() => {
    if (fitted.current) return;
    fitted.current = true;
    void fitView({ padding: 0.25, maxZoom, duration: 0 });
  }, [fitView, maxZoom]);

  useEffect(() => {
    if (allMeasured) fit();
  }, [allMeasured, fit]);

  // Filet de sécurité : un nœud masqué ou une mesure qui n'aboutit jamais ne
  // doit pas laisser l'analyste devant un canevas vide à 100 %.
  useEffect(() => {
    const timer = setTimeout(fit, 1200);
    return () => clearTimeout(timer);
  }, [fit]);

  return null;
}

export default function InfoTab({
  nodes,
  edges,
  selectedEdgeId,
  selectedNodeId,
  notePanelOpen,
  activeCase,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onEdgeClick,
  onNodeClick,
  onPaneClick,
  onSetNotePanelOpen,
  onSetSelectedNodeId,
  onSetSelectedEdgeId,
  updateNodeData,
  updateEdgeData,
  updateCaseNotes,
  updateCaseTitle,
  onRegisterExportPng,
  onRegisterExportPdf,
}: InfoTabProps) {
  const selectedNode = (nodes.find((n) => n.id === selectedNodeId) as EntityNode | undefined) ?? null;
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) ?? null : null;
  const { t } = useLanguage();
  const { entityTone } = useTheme();

  const [filter, setFilter] = useState('');
  const canvasRef = useRef<HTMLDivElement>(null);
  const [transformMenu, setTransformMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);

  const [proofActive, setProofActive] = useState(false);
  const [proofSourceId, setProofSourceId] = useState<string | null>(null);
  const [proofTargetId, setProofTargetId] = useState<string | null>(null);
  const [proofPath, setProofPath] = useState<ProofPath | null>(null);
  const [proofNoPath, setProofNoPath] = useState(false);

  const resetProof = useCallback(() => {
    setProofSourceId(null);
    setProofTargetId(null);
    setProofPath(null);
    setProofNoPath(false);
  }, []);

  const toggleProof = useCallback(() => {
    setProofActive((active) => {
      if (active) resetProof();
      return !active;
    });
    setTransformMenu(null);
  }, [resetProof]);

  const pickProofNode = useCallback((nodeId: string) => {
    if (!proofSourceId) {
      setProofSourceId(nodeId);
      setProofTargetId(null);
      setProofPath(null);
      setProofNoPath(false);
      return;
    }
    setProofTargetId(nodeId);
    const path = findProofPath(nodes, edges, proofSourceId, nodeId);
    setProofPath(path);
    setProofNoPath(!path);
  }, [proofSourceId, nodes, edges]);

  const handleProofNodeClick = useCallback((nodeId: string) => {
    if (proofActive) pickProofNode(nodeId);
  }, [proofActive, pickProofNode]);

  /** Les listes du panneau évitent de devoir cliquer des nœuds minuscules. */
  const handleSelectSource = useCallback((id: string) => {
    setProofSourceId(id || null);
    setProofTargetId(null);
    setProofPath(null);
    setProofNoPath(false);
  }, []);

  const handleSelectTarget = useCallback((id: string) => {
    if (!id) {
      setProofTargetId(null);
      setProofPath(null);
      setProofNoPath(false);
      return;
    }
    if (!proofSourceId) {
      setProofSourceId(id);
      setProofTargetId(null);
      setProofPath(null);
      setProofNoPath(false);
      return;
    }
    setProofTargetId(id);
    const path = findProofPath(nodes, edges, proofSourceId, id);
    setProofPath(path);
    setProofNoPath(!path);
  }, [proofSourceId, nodes, edges]);

  const openTransformMenu = useCallback((nodeId: string, clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    setTransformMenu({
      nodeId,
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0),
    });
  }, []);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent).detail ?? {};
      if (typeof detail.id !== 'string') return;
      openTransformMenu(detail.id, Number(detail.x) || 0, Number(detail.y) || 0);
    };
    window.addEventListener('entity-open-transforms', handleOpen);
    return () => window.removeEventListener('entity-open-transforms', handleOpen);
  }, [openTransformMenu]);

  const matchCount = useMemo(
    () =>
      filter.trim()
        ? nodes.filter((node) => matchesQuery(node.data as EntityData, filter)).length
        : nodes.length,
    [nodes, filter],
  );

  const proofNodeIds = useMemo(() => new Set(proofPath?.nodeIds ?? []), [proofPath]);
  const proofEdgeIds = useMemo(() => new Set(proofPath?.edgeIds ?? []), [proofPath]);
  const displayNodes = useMemo(() => {
    if (!proofActive) return nodes;
    return nodes.map((node) => ({
      ...node,
      className: proofPath
        ? (proofNodeIds.has(node.id) ? 'ghost-proof-on' : 'ghost-proof-dim')
        : 'ghost-proof-picking',
    }));
  }, [nodes, proofActive, proofPath, proofNodeIds]);
  const displayEdges = useMemo(
    () => proofPath
      ? edges.map((edge) => ({
          ...edge,
          className: proofEdgeIds.has(edge.id) ? 'ghost-proof-on' : 'ghost-proof-dim',
        }))
      : edges,
    [edges, proofPath, proofEdgeIds]
  );

  return (
    <div className="flex-1 flex overflow-hidden min-h-0">
      <div ref={canvasRef} className="relative flex-1 react-flow-canvas-wrapper min-w-0">
        <GraphFilterProvider value={filter}>
          <ReactFlow
            nodes={displayNodes}
            edges={displayEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onEdgeClick={onEdgeClick}
            onNodeClick={(event, node) => {
              handleProofNodeClick(node.id);
              onNodeClick(event, node);
            }}
            onPaneClick={() => { setTransformMenu(null); onPaneClick(); }}
            onNodeContextMenu={(event, node) => {
              event.preventDefault();
              openTransformMenu(node.id, event.clientX, event.clientY);
            }}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            connectionMode={ConnectionMode.Loose}
            connectionLineType={ConnectionLineType.Bezier}
            /* Rayon d'accroche de la cible : 36 px autour de la poignée, au
               lieu des 20 px par défaut. Relâcher « à peu près » sur la bonne
               poignée suffit, ce qui était le principal grief du geste. */
            connectionRadius={36}
            defaultEdgeOptions={{ type: 'custom' }}
            proOptions={{ hideAttribution: true }}
            /* React Flow plafonne le dézoom à 0,5 par défaut : un dossier étalé
               ne pouvait donc jamais tenir entier, quel que soit le cadrage. */
            minZoom={0.15}
            className="bg-cyber-black"
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--cyber-border)" />
            {/* Remonté à chaque changement de dossier : ouvrir un autre dossier
                recadre, mais ajouter un nœud ne bouge pas la vue en cours. */}
            <InitialViewport
              key={activeCase?.id ?? 'aucun-dossier'}
              maxZoom={activeCase?.origin === 'auto' ? 1 : 0.5}
            />
            <Controls showInteractive={false} className="!border-cyber-border !rounded-xl !overflow-hidden" />
            <MiniMap
              nodeColor={(node) => {
                const color = (node.data as EntityData)?.color;
                return color ? entityTone(color) : 'var(--cyber-border)';
              }}
              maskColor="rgb(var(--cyber-black-rgb) / 0.8)"
              className="!border-cyber-border !rounded-xl"
            />
            <FlowExporter
              activeCase={activeCase}
              nodes={nodes}
              edges={edges}
              onRegisterExportPng={onRegisterExportPng}
              onRegisterExportPdf={onRegisterExportPdf}
            />
          </ReactFlow>
          {transformMenu && (() => {
            const node = nodes.find((item) => item.id === transformMenu.nodeId) as EntityNode | undefined;
            if (!node) return null;
            return (
              <TransformMenu
                node={node}
                x={transformMenu.x}
                y={transformMenu.y}
                onClose={() => setTransformMenu(null)}
              />
            );
          })()}
          {proofActive && (
            <ProofChainPanel
              nodes={nodes}
              path={proofPath}
              picking={!proofSourceId ? 'source' : proofPath || proofNoPath ? null : 'target'}
              sourceId={proofSourceId}
              targetId={proofTargetId}
              noPath={proofNoPath}
              onSelectSource={handleSelectSource}
              onSelectTarget={handleSelectTarget}
              onRestart={resetProof}
              onClose={() => { setProofActive(false); resetProof(); }}
            />
          )}
        </GraphFilterProvider>

        <GraphHud
          nodes={nodes}
          edgeCount={edges.length}
          filter={filter}
          onFilterChange={setFilter}
          showEdgeHint={!selectedEdge}
          proofActive={proofActive}
          onToggleProof={toggleProof}
        />

        {filter.trim() && matchCount === 0 && (
          <div className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2 rounded-lg border border-cyber-red/40 bg-cyber-dark/90 px-3 py-1.5 text-[11px] text-cyber-red">
            {t('hud.noMatch')}
          </div>
        )}

        {selectedEdge && (
          <EdgeInspector
            edge={selectedEdge}
            onChange={(data) => updateEdgeData(selectedEdge.id, data)}
            onDelete={() => {
              window.dispatchEvent(new CustomEvent('edge-delete', { detail: { id: selectedEdge.id } }));
            }}
            onClose={() => onSetSelectedEdgeId(null)}
          />
        )}
      </div>

      {notePanelOpen && (
        <NotePanel
          selectedNode={selectedNode}
          caseNotes={activeCase?.caseNotes ?? ''}
          caseTitle={activeCase?.caseTitle ?? ''}
          caseDescription={activeCase?.description}
          onUpdateEntityNotes={(id, notes) => updateNodeData(id, { notes })}
          onUpdateCaseNotes={updateCaseNotes}
          onUpdateCaseTitle={updateCaseTitle}
          onClose={() => { onSetNotePanelOpen(false); onSetSelectedNodeId(null); }}
        />
      )}
    </div>
  );
}