import { useMemo, useState } from 'react';
import { ArrowDown, Check, Copy, Eye, EyeOff, GitBranch, RotateCw, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { formatProofPath, type ProofPath } from '../lib/proofChain';
import type { EntityData, EntityNode } from '../types';
import { useToast } from './Toast';

interface Props {
  nodes: EntityNode[];
  path: ProofPath | null;
  picking: 'source' | 'target' | null;
  sourceId: string | null;
  targetId: string | null;
  noPath: boolean;
  onSelectSource: (id: string) => void;
  onSelectTarget: (id: string) => void;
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
  targetId,
  noPath,
  onSelectSource,
  onSelectTarget,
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

  const [showText, setShowText] = useState(false);

  const reportText = useMemo(
    () => path
      ? [t('proof.title'), formatProofPath(path, labels, (relation) => t(`relation.${relation}`))].join('\n')
      : '',
    [path, labels, t]
  );

  const copy = async () => {
    if (!reportText) return;
    try {
      await navigator.clipboard.writeText(reportText);
      // On montre le texte copié : sinon l'utilisateur ne sait pas où il est.
      setShowText(true);
      toast.success(t('proof.copied'));
    } catch {
      setShowText(true);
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

      <div className="border-b border-cyber-border px-3 py-2.5">
        <p className="text-[11px] leading-5 text-cyber-text-dim">{t('proof.help')}</p>
      </div>

      {/* Deux listes utilisables sans toucher au graphe : sur un dossier de
          19 entités, cliquez les nœuds au millimètre n'était pas agréable. */}
      <div className="space-y-2 border-b border-cyber-border px-3 py-3">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-cyber-text-dim">
            1 · {t('proof.start')}
          </span>
          <select
            data-testid="proof-source-select"
            value={sourceId ?? ''}
            onChange={(event) => onSelectSource(event.target.value)}
            className="input-cyber h-8 w-full text-[11px]"
          >
            <option value="">{t('proof.chooseEntity')}</option>
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>{labels.get(node.id) ?? node.id}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-cyber-text-dim">
            2 · {t('proof.result')}
          </span>
          <select
            data-testid="proof-target-select"
            value={targetId ?? ''}
            onChange={(event) => onSelectTarget(event.target.value)}
            className="input-cyber h-8 w-full text-[11px]"
          >
            <option value="">{t('proof.chooseEntity')}</option>
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>{labels.get(node.id) ?? node.id}</option>
            ))}
          </select>
        </label>
        <p className="pt-1 text-[10px] leading-4 text-cyber-text-dim/80">{t('proof.sameList')}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-3 py-3">
        {picking && (
          <p className="mb-3 rounded-lg border border-cyber-cyan/30 bg-cyber-cyan/10 px-3 py-2 text-[11px] leading-5 text-cyber-cyan">
            {picking === 'source' ? t('proof.pickSource') : t('proof.pickTarget')}
          </p>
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
        {showText && reportText && (
          <div className="mt-3 rounded-lg border border-cyber-border bg-cyber-black/60 p-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-cyber-cyan">
                {t('proof.reportText')}
              </span>
              <button
                type="button"
                onClick={() => void copy()}
                className="rounded p-1 text-cyber-text-dim transition hover:bg-cyber-cyan/10 hover:text-cyber-cyan"
                title={t('proof.copy')}
                aria-label={t('proof.copy')}
              >
                <Copy size={11} />
              </button>
            </div>
            <pre
              data-testid="proof-report-text"
              className="max-h-52 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-5 text-cyber-text"
            >{reportText}</pre>
            <p className="mt-1.5 text-[10px] leading-4 text-cyber-text-dim">{t('proof.copyHelp')}</p>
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
            data-testid="proof-toggle-text"
            onClick={() => setShowText((value) => !value)}
            className="flex items-center gap-1.5 rounded-lg border border-cyber-border px-2.5 py-1.5 text-[10px] text-cyber-text-dim transition hover:border-cyber-cyan/50 hover:text-cyber-cyan"
          >
            {showText ? <EyeOff size={11} /> : <Eye size={11} />}
            {showText ? t('proof.hideText') : t('proof.showText')}
          </button>
        )}
        {path && (
          <button
            type="button"
            onClick={() => void copy()}
            title={t('proof.copyHelp')}
            className="flex items-center gap-1.5 rounded-lg bg-cyber-cyan px-2.5 py-1.5 text-[10px] font-semibold text-cyber-black transition hover:bg-cyan-300"
          >
            <Copy size={11} /> {t('proof.copyForReport')}
          </button>
        )}
      </div>
    </div>
  );
}
