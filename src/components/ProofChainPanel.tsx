import { useMemo } from 'react';
import { ArrowDown, Check, Copy, GitBranch, RotateCw, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { formatProofPath, type ProofPath } from '../lib/proofChain';
import type { EntityData, EntityNode } from '../types';
import { useToast } from './Toast';

interface Props {
  nodes: EntityNode[];
  path: ProofPath | null;
  picking: 'source' | 'target' | null;
  sourceId: string | null;
  noPath: boolean;
  onRestart: () => void;
  onClose: () => void;
}

/**
 * Chaîne de preuve : du point de départ au résultat, en sauts documentés.
 * Le panneau ne modifie jamais le graphe — il ne fait que lire les liens et
 * leur provenance, puis met en avant le plus court chemin.
 */
export default function ProofChainPanel({
  nodes,
  path,
  picking,
  sourceId,
  noPath,
  onRestart,
  onClose,
}: Props) {
  const { t } = useLanguage();
  const toast = useToast();
  const labels = useMemo(
    () => new Map(nodes.map((node) => [
      node.id,
      String((node.data as EntityData).label ?? node.id),
    ])),
    [nodes]
  );

  const labelFor = (id: string) =>
    id === sourceId ? `${labels.get(id) ?? id} · ${t('proof.origin')}` : labels.get(id) ?? id;

  const copy = async () => {
    if (!path) return;
    const text = [
      t('proof.title'),
      formatProofPath(path, labels, (relation) => t(`relation.${relation}`)),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('proof.copied'));
    } catch {
      toast.error(t('proof.copyFailed'));
    }
  };

  return (
    <div
      data-testid="proof-chain-panel"
      className="absolute right-3 top-[52px] z-[25] flex max-h-[calc(100%-72px)] w-[330px] flex-col overflow-hidden rounded-xl border border-cyber-border bg-cyber-dark/95 shadow-2xl backdrop-blur-sm"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-cyber-border px-3 py-2">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-cyber-cyan">
          <GitBranch size={13} />
          <span>{t('proof.title')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title={t('proof.close')}
          aria-label={t('proof.close')}
          className="rounded p-1 text-cyber-text-dim transition hover:bg-cyber-panel hover:text-cyber-text"
        >
          <X size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-3 py-3">
        {picking === 'source' && (
          <p className="rounded-lg border border-cyber-cyan/30 bg-cyber-cyan/10 px-3 py-2 text-[11px] leading-5 text-cyber-cyan">
            {t('proof.pickSource')}
          </p>
        )}
        {picking === 'target' && (
          <div className="space-y-2">
            <p className="rounded-lg border border-cyber-cyan/30 bg-cyber-cyan/10 px-3 py-2 text-[11px] leading-5 text-cyber-cyan">
              {t('proof.pickTarget')}
            </p>
            <p className="font-mono text-[10px] text-cyber-text-dim">
              {t('proof.origin')} : {labels.get(sourceId ?? '') ?? '—'}
            </p>
          </div>
        )}
        {noPath && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-200">
            {t('proof.noPath')}
          </p>
        )}
        {path && (
          <ol className="space-y-2" data-testid="proof-steps">
            {path.nodeIds.map((nodeId, index) => {
              const step = index > 0 ? path.steps[index - 1] : null;
              return (
                <li key={nodeId}>
                  {step && (
                    <div className="ml-2 flex items-center gap-1.5 py-1 text-[10px] text-cyber-text-dim">
                      <ArrowDown size={11} />
                      <span>{t(`relation.${step.relation}`)}</span>
                      <span className="font-mono">{Math.round(step.confidence * 100)}%</span>
                      {step.source && (
                        <span className="min-w-0 truncate font-mono opacity-70" title={step.source}>
                          · {step.source}
                        </span>
                      )}
                      {step.observedAt && (
                        <span className="font-mono opacity-60">{step.observedAt.slice(0, 10)}</span>
                      )}
                    </div>
                  )}
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${
                      index === 0 || index === path.nodeIds.length - 1
                        ? 'border-cyber-cyan/40 bg-cyber-cyan/10'
                        : 'border-cyber-border bg-cyber-panel/50'
                    }`}
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-cyber-black/60 font-mono text-[9px] text-cyber-cyan">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words text-[11px] font-semibold text-cyber-text">
                      {labelFor(nodeId)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {path && (
          <div className="mt-3 flex items-center gap-1.5 border-t border-cyber-border pt-3 text-[10px] font-mono text-cyber-text-dim">
            <Check size={11} className="text-cyber-green" />
            {path.steps.length} {t('proof.hops')}
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-cyber-border px-3 py-2">
        <button
          type="button"
          onClick={onRestart}
          className="flex items-center gap-1.5 rounded-lg border border-cyber-border px-2.5 py-1.5 text-[10px] text-cyber-text-dim transition hover:border-cyber-cyan/50 hover:text-cyber-cyan"
        >
          <RotateCw size={11} /> {t('proof.restart')}
        </button>
        {path && (
          <button
            type="button"
            onClick={() => void copy()}
            className="flex items-center gap-1.5 rounded-lg bg-cyber-cyan px-2.5 py-1.5 text-[10px] font-semibold text-cyber-black transition hover:bg-cyan-300"
          >
            <Copy size={11} /> {t('proof.copy')}
          </button>
        )}
      </div>
    </div>
  );
}
