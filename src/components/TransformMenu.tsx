import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader, Sparkles, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../store/useStore';
import { transformsFor, type TransformDefinition } from '../services/transforms';
import type { EntityData, EntityNode as EntityNodeType } from '../types';
import { useToast } from './Toast';

interface Props {
  node: EntityNodeType;
  /** Coordonnées locales au canvas, pas celles de la fenêtre. */
  x: number;
  y: number;
  onClose: () => void;
}

/**
 * Menu de transforms d'une entité — le geste Maltego-like du tracker.
 * Chaque transform rend des pistes ; le store les insère d'un bloc avec leur
 * provenance. Rien n'est ajouté sur une absence ou une erreur technique.
 */
export default function TransformMenu({ node, x, y, onClose }: Props) {
  const { t } = useLanguage();
  const toast = useToast();
  const addTransformResults = useStore((state) => state.addTransformResults);
  const [runningId, setRunningId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as globalThis.Node)) onClose();
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [onClose]);

  const definitions = transformsFor((node.data as EntityData).entityType);

  const run = useCallback(async (definition: TransformDefinition) => {
    if (runningId) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunningId(definition.id);
    try {
      const data = node.data as EntityData;
      const findings = await definition.run(
        {
          id: node.id,
          label: String(data.label ?? '').trim(),
          entityType: String(data.entityType ?? ''),
          fields: data.fields,
        },
        controller.signal
      );
      const added = addTransformResults(node.id, findings, {
        transformId: definition.id,
        source: t(definition.labelKey),
        observedAt: new Date().toISOString(),
      });
      if (added > 0) toast.success(t('transform.done'), String(added));
      else toast.info(t('transform.none'));
      onClose();
    } catch (cause) {
      if (!controller.signal.aborted) {
        toast.error(t('transform.error'), (cause as Error)?.message ?? '');
      }
    } finally {
      setRunningId(null);
      controllerRef.current = null;
    }
  }, [addTransformResults, node, onClose, runningId, t, toast]);

  return (
    <div
      ref={menuRef}
      data-testid="transform-menu"
      className="absolute z-[60] w-[300px] rounded-xl border border-cyber-border bg-cyber-dark/95 p-2 shadow-2xl backdrop-blur-sm"
      style={{ left: Math.max(8, x), top: Math.max(8, y) }}
      onMouseDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-cyber-border px-2 pb-2">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-cyber-cyan">
          <Sparkles size={13} />
          <span>{t('transform.title')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('transform.close')}
          title={t('transform.close')}
          className="rounded p-1 text-cyber-text-dim transition hover:bg-cyber-panel hover:text-cyber-text"
        >
          <X size={13} />
        </button>
      </div>
      <p className="px-2 py-2 text-[10px] leading-4 text-cyber-text-dim">
        {t('transform.hint')} <span className="font-mono">{(node.data as EntityData).label}</span>
      </p>
      <div className="space-y-1">
        {definitions.length === 0 && (
          <p className="px-2 py-3 text-[11px] text-cyber-text-dim">{t('transform.empty')}</p>
        )}
        {definitions.map((definition) => (
          <button
            key={definition.id}
            type="button"
            data-testid={`transform-${definition.id}`}
            disabled={runningId !== null}
            onClick={() => void run(definition)}
            className="flex w-full items-start gap-2 rounded-lg border border-transparent px-2 py-2 text-left transition hover:border-cyber-cyan/30 hover:bg-cyber-cyan/10 disabled:opacity-60"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-cyber-cyan/10 text-cyber-cyan">
              {runningId === definition.id ? <Loader size={12} className="animate-spin" /> : <Sparkles size={12} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold text-cyber-text">{t(definition.labelKey)}</span>
              <span className="mt-0.5 block text-[10px] leading-4 text-cyber-text-dim">{t(definition.descriptionKey)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
