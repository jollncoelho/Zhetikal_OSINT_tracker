/* ------------------------------------------------------------------ *
 * Moteur de transforms — le geste qui manquait au graphe.
 *
 * Un transform part d'une entité, interroge une source publique, et rend des
 * **pistes** qui seront déposées dans le graphe par le store. Aucune piste
 * n'entre sans preuve positive : une absence reste une absence, et un résultat
 * ambigu garde une confiance faible avec la mention « à corréler ».
 *
 * tout est local par défaut : aucun appel serveur Ghostint n'est fait ici.
 * ------------------------------------------------------------------ */

import type { TransformFinding } from '../types';
import { runAutoInvestigation } from './autoInvestigationService';

export interface TransformTarget {
  id: string;
  label: string;
  entityType: string;
  fields?: Record<string, unknown>;
}

export interface TransformDefinition {
  id: string;
  labelKey: string;
  descriptionKey: string;
  entityTypes: string[];
  run: (target: TransformTarget, signal: AbortSignal) => Promise<TransformFinding[]>;
}

/** `fetch` sans signal peut rester ouvert indéfiniment — on borne toujours. */
async function boundedText(url: string, signal: AbortSignal, timeoutMs = 15_000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    if (signal.aborted) controller.abort();
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/plain, text/markdown;q=0.9, */*;q=0.5' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function hostnameOf(raw: string): string | null {
  const url = normalizeUrl(raw);
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function dedupe(findings: TransformFinding[]): TransformFinding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.type}:${finding.label.trim().toLowerCase()}`;
    if (!finding.label.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Pseudo → profils publics via les collecteurs directs de l'enquête auto. */
async function enrichUsername(
  target: TransformTarget,
  signal: AbortSignal
): Promise<TransformFinding[]> {
  const result = await runAutoInvestigation(target.label, undefined, signal, { deepScan: false });
  return dedupe(
    result.findings
      .filter((finding) => finding.key !== 'root')
      .map((finding) => ({
        key: finding.key,
        type: finding.type,
        label: finding.label,
        url: finding.url,
        fields: finding.fields,
        notes: finding.notes,
        confidence: finding.confidence,
      }))
  );
}

/**
 * URL → e-mails et domaines mentionnés dans la page.
 * Le lecteur public sert de repli quand le site refuse une requête directe :
 * on ne lit que du texte, et on ne garde que des motifs non ambigus.
 */
async function extractFromUrl(
  target: TransformTarget,
  signal: AbortSignal
): Promise<TransformFinding[]> {
  const url = normalizeUrl(target.label);
  if (!url) return [];
  const host = hostnameOf(url);
  const text = await boundedText(`https://r.jina.ai/${url}`, signal);

  const findings: TransformFinding[] = [];
  if (host) {
    findings.push({
      key: `host-${host}`,
      type: 'domain',
      label: host,
      confidence: 0.8,
      notes: `Hôte de l'URL analysée : ${url}`,
      fields: { url, origine: 'hote-url' },
    });
  }

  const emails = new Set<string>();
  const domains = new Set<string>();
  const emailPattern = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
  let match: RegExpExecArray | null;
  while ((match = emailPattern.exec(text))) {
    const email = match[0].toLowerCase();
    const domain = match[1].toLowerCase();
    if (domain.split('.').length < 2) continue;
    emails.add(email);
    domains.add(domain);
    if (emails.size >= 25) break;
  }
  for (const email of emails) {
    findings.push({
      key: `email-${email}`,
      type: 'email',
      label: email,
      confidence: 0.45,
      notes: 'Adresse mentionnée dans la page — à corréler avant exploitation.',
      fields: { page: url, origine: 'lecture-page' },
    });
  }
  for (const domain of domains) {
    if (domain === host) continue;
    findings.push({
      key: `domain-${domain}`,
      type: 'domain',
      label: domain,
      confidence: 0.3,
      notes: 'Domaine associé à une adresse e-mail trouvée sur la page.',
      fields: { page: url, origine: 'email-page' },
    });
  }
  return dedupe(findings);
}

/** E-mail → domaine du nom de domaine : déduction locale, aucun réseau. */
async function emailToDomain(target: TransformTarget): Promise<TransformFinding[]> {
  const at = target.label.lastIndexOf('@');
  const domain = at > 0 ? target.label.slice(at + 1).trim().toLowerCase() : '';
  if (!domain.includes('.') || /\s/.test(domain)) return [];
  return [{
    key: `domain-${domain}`,
    type: 'domain',
    label: domain,
    confidence: 0.9,
    notes: 'Nom de domaine lu dans l’adresse e-mail.',
    fields: { email: target.label, origine: 'deduction-locale' },
  }];
}

/** URL → hôte : déduction locale, aucun réseau. */
async function urlToDomain(target: TransformTarget): Promise<TransformFinding[]> {
  const host = hostnameOf(target.label);
  if (!host) return [];
  return [{
    key: `domain-${host}`,
    type: 'domain',
    label: host,
    confidence: 0.9,
    notes: 'Hôte lu dans l’URL.',
    fields: { url: target.label, origine: 'deduction-locale' },
  }];
}

export const TRANSFORMS: TransformDefinition[] = [
  {
    id: 'username-enrich',
    labelKey: 'transform.usernameEnrich',
    descriptionKey: 'transform.usernameEnrichDesc',
    entityTypes: ['username'],
    run: enrichUsername,
  },
  {
    id: 'url-extract',
    labelKey: 'transform.urlExtract',
    descriptionKey: 'transform.urlExtractDesc',
    entityTypes: ['url'],
    run: extractFromUrl,
  },
  {
    id: 'email-domain',
    labelKey: 'transform.emailDomain',
    descriptionKey: 'transform.emailDomainDesc',
    entityTypes: ['email'],
    run: emailToDomain,
  },
  {
    id: 'url-domain',
    labelKey: 'transform.urlDomain',
    descriptionKey: 'transform.urlDomainDesc',
    entityTypes: ['url'],
    run: urlToDomain,
  },
];

export function transformsFor(entityType: string): TransformDefinition[] {
  return TRANSFORMS.filter((definition) => definition.entityTypes.includes(entityType));
}

export function getTransform(id: string): TransformDefinition | undefined {
  return TRANSFORMS.find((definition) => definition.id === id);
}
